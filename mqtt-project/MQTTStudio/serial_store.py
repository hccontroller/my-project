"""从 MQTT 消息中识别 SN / IMEI / ICCID，并去重保存到本地 SQLite 数据表。"""

from __future__ import annotations

import json
import os
import re
import shutil
import sqlite3
import sys
from pathlib import Path

FIELDS = ("SN", "IMEI", "ICCID")

# JSON 键名归一化后匹配，尽量覆盖设备上报常见变体，同时避免 SENSOR 之类误判
_SN_KEYS = {
    "SN", "SERIAL", "SERIALNO", "SERIALNUMBER", "SNCODE", "SNNO", "SNID",
    "DEVICESN", "PRODUCTSN", "MODULESN", "BARCODE", "BARCODEID",
}


def _normalize_key(key: object) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(key).upper())


def _is_sn_key(key: str) -> bool:
    if "SENSOR" in key or "CONSIGN" in key or "DESIGN" in key:
        return False
    if key in _SN_KEYS:
        return True
    if key.endswith("SN") and len(key) <= 16:
        return True
    return key.startswith("SN") and len(key) <= 12


def _is_imei_key(key: str) -> bool:
    return "IMEI" in key


def _is_iccid_key(key: str) -> bool:
    return "ICCID" in key or key in {"SIMNO", "SIMCARDNO", "SIMCARD"}


def _clean_value(value: object) -> str:
    if value is None or isinstance(value, (dict, list, bool)):
        return ""
    if isinstance(value, (int, float)):
        text = str(value)
    else:
        text = str(value).strip().strip("\"'")
    text = text.strip()
    if not text or text.lower() in ("null", "none", "undefined", "unknown", ""):
        return ""
    return text[:128]


def _fill(result: dict[str, str], field: str, value: object) -> bool:
    """仅在字段为空时写入，返回是否补齐了该字段。"""
    text = _clean_value(value)
    if text and not result[field]:
        result[field] = text
        return True
    return False


def _from_object(value: object, result: dict[str, str]) -> None:
    """递归遍历 JSON 对象，抓取键名中含序列号关键字的值。"""
    if isinstance(value, dict):
        for key, item in value.items():
            norm = _normalize_key(key)
            # 用 if 而非 elif：复合键（如 "sn_iccid"）可同时补齐多个字段
            if _is_sn_key(norm):
                _fill(result, "SN", item)
            if _is_iccid_key(norm):
                _fill(result, "ICCID", item)
            if _is_imei_key(norm):
                _fill(result, "IMEI", item)
            if isinstance(item, (dict, list)):
                _from_object(item, result)
            elif isinstance(item, str):
                # 字符串值里可能嵌着 "SN:xxx IMEI:yyy"，即便已有其他字段也要继续尝试
                _from_text(item, result)
    elif isinstance(value, list):
        for item in value:
            _from_object(item, result)
    elif isinstance(value, str):
        _from_text(value, result)


# 分隔符覆盖 : = ： # （合宙等设备常用 # 分隔，如 SN#HC65104G2612031B）
_SEP = r"[:=：#]"
_TEXT_PATTERNS = {
    "SN": re.compile(
        r"(?:\bSN\b|\bSERIAL(?:NO|NUMBER)?\b|\bSNCODE\b)\s*" + _SEP + r"?\s*[\"']?([A-Za-z0-9][A-Za-z0-9._-]{0,63})",
        re.I,
    ),
    "IMEI": re.compile(r"\bIMEI\b\s*" + _SEP + r"?\s*[\"']?([0-9]{8,20})", re.I),
    # ICCID 可能含字母（如 898607B81026D0232423），用字母数字混合
    "ICCID": re.compile(r"\bICCID\b\s*" + _SEP + r"?\s*[\"']?([A-Za-z0-9]{10,25})", re.I),
}


def _from_text(text: str, result: dict[str, str]) -> None:
    for field, pattern in _TEXT_PATTERNS.items():
        if result[field]:
            continue
        match = pattern.search(text)
        if match:
            result[field] = match.group(1)

    # 兼容 "SN:xxx,IMEI=yyy" 之外的紧凑格式：中文冒号、空格分隔、key="value"
    # 逐字段补全：即便 IMEI 已识别，也要继续找 SN / ICCID
    if not all(result.values()):
        loose = re.compile(
            r"(?:SN|SERIAL(?:NO|NUMBER)?|IMEI|ICCID)\s*" + _SEP + r"?\s*[\"']?([A-Za-z0-9][A-Za-z0-9._-]{5,})",
            re.I,
        )
        for match in loose.finditer(text):
            prefix = text[max(0, match.start() - 12):match.start()].upper()
            if "ICCID" in prefix:
                _fill(result, "ICCID", match.group(1))
            elif "IMEI" in prefix:
                _fill(result, "IMEI", match.group(1))
            elif "SN" in prefix or "SERIAL" in prefix:
                _fill(result, "SN", match.group(1))
            if all(result.values()):
                break


def extract_serials(content: str, hex_text: str = "") -> dict[str, str]:
    """从文本 / JSON / Hex 中提取 SN、IMEI、ICCID，未找到的字段为空字符串。"""
    result = dict.fromkeys(FIELDS, "")
    if not content and not hex_text:
        return result

    def scan(text: str) -> bool:
        if not text:
            return False
        try:
            parsed = json.loads(text)
        except (ValueError, TypeError):
            parsed = None
        if isinstance(parsed, (dict, list)):
            _from_object(parsed, result)
        else:
            _from_text(text, result)
            if not any(result.values()):
                for match in re.finditer(r"\{[^{}]+\}", text):
                    try:
                        nested = json.loads(match.group(0))
                    except ValueError:
                        continue
                    if isinstance(nested, dict):
                        _from_object(nested, result)
                    if any(result.values()):
                        break
        return any(result.values())

    scan(content)

    # 字段没填满时，尝试从原始 Hex 载荷解码（二进制上报常见）
    if not all(result.values()) and hex_text:
        for candidate in _decode_hex_candidates(hex_text):
            scan(candidate)
            if all(result.values()):
                break

    # 兜底：关键字写法特殊时，按 IMEI/ICCID 的号段特征提取裸号码
    # IMEI 通常为 86 开头的 15 位，ICCID 为 89 开头的 19/20 位
    if not all(result.values()):
        all_text = content + " " + " ".join(_decode_hex_candidates(hex_text))
        if not result["IMEI"]:
            match = re.search(r"(?<!\d)(86\d{13})(?!\d)", all_text)
            if match:
                result["IMEI"] = match.group(1)
        if not result["ICCID"]:
            match = re.search(r"(?<!\d)(89\d{17,18})(?!\d)", all_text)
            if match:
                result["ICCID"] = match.group(1)
    return result


def _decode_hex_candidates(hex_text: str) -> list[str]:
    """把 Hex 串还原成可读文本，供关键字匹配。"""
    candidates: list[str] = []
    try:
        raw = bytes.fromhex(hex_text.replace(" ", "").replace("\n", "").strip())
    except (ValueError, TypeError):
        return candidates
    for encoding in ("utf-8", "latin-1"):
        decoded = raw.decode(encoding, errors="ignore")
        if decoded.strip():
            candidates.append(decoded)
    # 有些上报是 ASCII 码十六进制串，再解一层
    compact = "".join(c for c in candidates[0].split() if c.isalnum()) if candidates else ""
    if compact and len(compact) % 2 == 0:
        try:
            deeper = bytes.fromhex(compact).decode("utf-8", errors="ignore")
            if deeper.strip():
                candidates.append(deeper)
        except (ValueError, TypeError):
            pass
    return candidates


def default_db_path() -> Path:
    """固定放在用户数据目录，源码运行与各版本 exe 共用同一份数据。"""
    if sys.platform == "win32":
        base = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support"
    else:
        base = Path(os.environ.get("XDG_DATA_HOME") or (Path.home() / ".local" / "share"))
    return base / "MQTTStudio" / "serials.db"


class SerialStore:
    """本地数据表：SN / IMEI / ICCID，按序列号去重。"""

    def __init__(self, db_path: str | Path | None = None):
        self.db_path = Path(db_path) if db_path else default_db_path()
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(self.db_path))
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL")
        self._create_table()
        self._migrate_legacy()

    def _migrate_legacy(self) -> None:
        """把旧版本散落在程序目录的 serials.db 合并到统一位置，避免换版本后看不到历史数据。"""
        candidates = []
        if getattr(sys, "frozen", False):
            exe_dir = Path(sys.executable).resolve().parent
            candidates.extend([
                exe_dir / "serials.db",
                exe_dir.parent.parent / "serials.db",
            ])
        candidates.append(Path(__file__).resolve().parent / "serials.db")
        seen: set[Path] = set()
        existing = {(r["SN"], r["IMEI"], r["ICCID"]) for r in self.rows()}
        for candidate in candidates:
            try:
                resolved = candidate.resolve()
            except OSError:
                continue
            if resolved in seen or resolved == self.db_path.resolve() or not candidate.exists():
                continue
            seen.add(resolved)
            try:
                source = sqlite3.connect(str(candidate))
                source.row_factory = sqlite3.Row
                tables = {r[0] for r in source.execute("SELECT name FROM sqlite_master WHERE type='table'")}
                if "serial_devices" not in tables:
                    source.close()
                    continue
                legacy = [dict(r) for r in source.execute("SELECT * FROM serial_devices")]
                source.close()
            except Exception:
                continue
            for row in legacy:
                key = (row.get("SN", ""), row.get("IMEI", ""), row.get("ICCID", ""))
                if not any(key) or key in existing:
                    continue
                result = self.upsert(
                    {"SN": key[0], "IMEI": key[1], "ICCID": key[2]},
                    row.get("source_topic") or "",
                    row.get("first_seen") or "",
                )
                if result:
                    self._conn.execute(
                        "UPDATE serial_devices SET hit_count=?, first_seen=?, last_seen=?, source_topic=? WHERE id=?",
                        (
                            row.get("hit_count", 1),
                            row.get("first_seen", ""),
                            row.get("last_seen", ""),
                            row.get("source_topic") or "",
                            result[1],
                        ),
                    )
                    self._conn.commit()
                    existing.add(key)

    def _create_table(self) -> None:
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS serial_devices (
                id           INTEGER PRIMARY KEY AUTOINCREMENT,
                SN           TEXT NOT NULL DEFAULT '',
                IMEI         TEXT NOT NULL DEFAULT '',
                ICCID        TEXT NOT NULL DEFAULT '',
                first_seen   TEXT NOT NULL DEFAULT '',
                last_seen    TEXT NOT NULL DEFAULT '',
                source_topic TEXT NOT NULL DEFAULT '',
                hit_count    INTEGER NOT NULL DEFAULT 1
            )
            """
        )
        self._conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_serial_sn ON serial_devices(SN)"
        )
        self._conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_serial_imei ON serial_devices(IMEI)"
        )
        self._conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_serial_iccid ON serial_devices(ICCID)"
        )
        self._conn.commit()

    def upsert(self, serials: dict[str, str], topic: str = "", seen: str = "") -> tuple[str, int, list[str]] | None:
        """已存在则更新变化/空字段并刷新命中信息，不存在则插入新记录。

        返回 (action, id, changed)：action 为 added / changed / updated，
        changed 为发生值变化的字段名列表。
        """
        values = {field: str(serials.get(field, "") or "").strip() for field in FIELDS}
        if not any(values.values()):
            return None

        clauses, params = [], []
        for field in FIELDS:
            if values[field]:
                clauses.append(f'({field} = ? AND {field} != "")')
                params.append(values[field])
        row = None
        if clauses:
            row = self._conn.execute(
                f"SELECT * FROM serial_devices WHERE {' OR '.join(clauses)} ORDER BY id LIMIT 1",
                params,
            ).fetchone()

        stamp = seen or datetime_now()
        if row is not None:
            updates = {"last_seen": stamp, "hit_count": row["hit_count"] + 1}
            changed: list[str] = []
            for field in FIELDS:
                old = str(row[field] or "").strip()
                if values[field] and values[field] != old:
                    updates[field] = values[field]
                    changed.append(field)
            if topic:
                updates["source_topic"] = topic
            assignments = ", ".join(f"{name} = ?" for name in updates)
            self._conn.execute(
                f"UPDATE serial_devices SET {assignments} WHERE id = ?",
                [*updates.values(), row["id"]],
            )
            self._conn.commit()
            return ("changed" if changed else "updated"), int(row["id"]), changed

        cursor = self._conn.execute(
            "INSERT INTO serial_devices (SN, IMEI, ICCID, first_seen, last_seen, source_topic, hit_count) "
            "VALUES (?, ?, ?, ?, ?, ?, 1)",
            (values["SN"], values["IMEI"], values["ICCID"], stamp, stamp, topic or ""),
        )
        self._conn.commit()
        added_fields = [field for field in FIELDS if values[field]]
        return "added", int(cursor.lastrowid), added_fields

    def rows(self, keyword: str = "") -> list[dict]:
        sql = "SELECT * FROM serial_devices"
        params: list[str] = []
        if keyword:
            sql += " WHERE SN LIKE ? OR IMEI LIKE ? OR ICCID LIKE ? OR source_topic LIKE ?"
            params = [f"%{keyword}%"] * 4
        sql += " ORDER BY id DESC"
        return [dict(row) for row in self._conn.execute(sql, params).fetchall()]

    def count(self) -> int:
        return int(self._conn.execute("SELECT COUNT(*) FROM serial_devices").fetchone()[0])

    def delete(self, row_id: int) -> None:
        self._conn.execute("DELETE FROM serial_devices WHERE id = ?", (row_id,))
        self._conn.commit()

    def clear(self) -> None:
        self._conn.execute("DELETE FROM serial_devices")
        self._conn.execute("DELETE FROM sqlite_sequence WHERE name = 'serial_devices'")
        self._conn.commit()

    def close(self) -> None:
        try:
            self._conn.close()
        except Exception:
            pass


def datetime_now() -> str:
    from datetime import datetime

    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def dump_raw_message(topic: str, text: str, hex_text: str) -> None:
    """把收到的每条报文原样追加到本地文件，便于排查序列号识别问题。

    只保留最近 300 行，避免日志无限增长。文件在数据目录下 raw_messages.log。
    """
    try:
        path = default_db_path().parent / "raw_messages.log"
        from datetime import datetime
        stamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        line = f"[{stamp}] topic={topic!r} text={text!r} hex={hex_text!r}\n"
        with open(path, "a", encoding="utf-8") as fh:
            fh.write(line)
        # 超过 300 行时裁剪，只留最后 300 行
        with open(path, "r", encoding="utf-8", errors="ignore") as fh:
            lines = fh.readlines()
        if len(lines) > 300:
            with open(path, "w", encoding="utf-8") as fh:
                fh.writelines(lines[-300:])
    except Exception:
        pass

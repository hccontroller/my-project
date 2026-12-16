"""
银行流水读取（xlsx / xls / csv）
------------------------------------------------------------------
每家银行导出的列名不同，因此采用「可配置列映射」：
首次使用时由用户在界面指定哪列是日期、金额、对方户名，
映射保存到配置，下次同格式流水自动套用。

也提供自动猜测常见列名，减少手工配置。

增强：
- 收入/支出分列时自动取非空的一侧
- 文件名不再强依赖关键词，目录下所有表格都尝试解析
- 每条流水带来源文件，便于界面核对
"""
import os
import csv
import re
from datetime import datetime, date

from openpyxl import load_workbook

# 常见列名关键词，用于自动识别
HINTS = {
    'date': ['交易日期', '记账日期', '交易时间', '日期', '时间', 'date'],
    # 单一金额列
    'amount': ['交易金额', '发生额', '本币金额', '金额', 'amount'],
    # 收入 / 支出 分列（银行最常见）。同时命中时两列都记录，逐行取非空一侧
    'income': ['收入金额', '贷方发生额', '贷方金额', '入账金额', '收款金额', '收入', 'credit'],
    'expense': ['支出金额', '借方发生额', '借方金额', '出账金额', '付款金额', '支出', 'debit'],
    'party': ['对方户名', '对方名称', '对方账户名称', '交易对手', '对方', '收款人', '付款人', '户名'],
    'direction': ['收付', '借贷', '收支', '方向', '收入/支出'],
    # 对方户名为空时（如手续费）用摘要兜底
    'summary': ['摘要', '用途', '附言', '备注'],
}


def _find_header_row(rows):
    """找出真正的表头行索引。

    银行导出的 CSV/Excel 常在表头前加几行账户元数据
    （账号、户名、网点号、币种…），不能简单取第 1 行。
    用「命中列名关键词数」打分，选命中最多的行；
    若都不命中，则退化为非空单元格最多的一行（通常就是表头）。
    """
    best_i, best_score = 0, -1
    for i, r in enumerate(rows[:20]):
        cells = [str(v).strip() for v in r if v is not None and str(v).strip()]
        if not cells:
            continue
        hit = 0
        for c in cells:
            cl = c.lower()
            for words in HINTS.values():
                if any(w in cl for w in words):
                    hit += 1
                    break
        score = hit * 100 + len(cells)
        if score > best_score:
            best_score, best_i = score, i
    return best_i


def read_table(path):
    """读取表格，返回 (headers, rows[list[list]])."""
    ext = os.path.splitext(path)[1].lower()
    if ext in ('.csv', '.txt'):
        for enc in ('utf-8-sig', 'gbk', 'gb18030', 'utf-8'):
            try:
                with open(path, encoding=enc, newline='') as f:
                    rows = list(csv.reader(f))
                break
            except UnicodeDecodeError:
                continue
        else:
            raise ValueError('无法识别 CSV 编码')
    elif ext in ('.xlsx', '.xlsm'):
        wb = load_workbook(path, data_only=True, read_only=True)
        ws = wb.active
        rows = list(ws.iter_rows(values_only=True))
        wb.close()
    elif ext == '.xls':
        raise ValueError('不支持老版 .xls，请另存为 .xlsx 或 .csv')
    else:
        raise ValueError('不支持的文件格式: ' + ext)

    if not rows:
        return [], []
    hi = _find_header_row(rows)
    headers = ['' if v is None else str(v).strip() for v in rows[hi]]
    body = [list(r) for r in rows[hi + 1:] if any(v is not None and str(v).strip() for v in r)]
    return headers, body


def guess_mapping(headers):
    """根据表头猜测列映射。

    返回 {'date':idx, 'amount':idx|None, 'income':idx|None, 'expense':idx|None,
          'party':idx, 'direction':idx|None}。
    """
    result = {}
    for key, words in HINTS.items():
        found = None
        for i, h in enumerate(headers):
            hl = str(h).lower().strip()
            if any(w in hl for w in words):
                found = i
                break
        result[key] = found
    # 若同时命中「金额」与「收入/支出」的同一列，去重
    for side in ('income', 'expense'):
        if result.get(side) is not None and result.get(side) == result.get('amount'):
            result['amount'] = None
    return result


def _norm_date(v):
    if isinstance(v, (datetime, date)):
        return v.strftime('%Y-%m-%d')
    s = str(v or '').strip()
    m = re.search(r'(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})', s)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if 2000 <= y <= 2100 and 1 <= mo <= 12 and 1 <= d <= 31:
            return '%04d-%02d-%02d' % (y, mo, d)
    # 20260315 紧凑写法
    m = re.search(r'(\d{4})(\d{2})(\d{2})', s)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if 2000 <= y <= 2100 and 1 <= mo <= 12 and 1 <= d <= 31:
            return '%04d-%02d-%02d' % (y, mo, d)
    return None


def _norm_amount(v):
    """返回绝对值金额；空值返回 None。支持 (123.45) 负数写法。"""
    if v is None:
        return None
    if isinstance(v, (int, float)):
        f = float(v)
        return abs(f) if f else None
    # OCR 常把 , 识别成「，」，. 识别成「．」，需归一化
    s = str(v).strip()
    for a, b in [('，', ','), ('．', '.'), ('。', '.'), ('：', ':'),
                 ('¥', ''), ('￥', ''), (',', '')]:
        s = s.replace(a, b)
    if not s or s in ('-', '—', '--'):
        return None
    s = s.replace('(', '-').replace(')', '').replace('（', '-').replace('）', '')
    try:
        f = float(s)
        return abs(f) if f else None
    except Exception:
        return None


def parse_bank_file(path, mapping=None):
    """读取流水并返回标准化记录列表。

    返回 [{'date','amount','party','raw','file','direction_hint'}]，按配置映射。
    income/expense 分列时逐行取非空一侧的金额。
    """
    headers, rows = read_table(path)
    if not headers:
        return []
    mp = mapping or guess_mapping(headers)
    di, pi = mp.get('date'), mp.get('party')
    ai = mp.get('amount')
    ii, ei = mp.get('income'), mp.get('expense')
    if di is None or pi is None or (ai is None and ii is None and ei is None):
        raise ValueError('列映射不完整，请在设置里指定日期/金额/对方户名列')

    base = os.path.basename(path)
    out = []
    si = mp.get('summary')
    for r in rows:
        d = _norm_date(r[di] if di is not None and di < len(r) else None)
        party = str(r[pi] if pi is not None and pi < len(r) else '').strip()
        # 手续费等交易对方户名为空，用摘要代替，避免整行丢失
        if not party and si is not None and si < len(r):
            party = str(r[si]).strip()
        if d is None or not party:
            continue

        a = None
        hint = ''
        if ai is not None:
            a = _norm_amount(r[ai] if ai < len(r) else None)
        if a is None and (ii is not None or ei is not None):
            vin = _norm_amount(r[ii]) if ii is not None and ii < len(r) else None
            vout = _norm_amount(r[ei]) if ei is not None and ei < len(r) else None
            if vin is not None:
                a, hint = vin, '收'
            elif vout is not None:
                a, hint = vout, '支'
        if a is None:
            continue
        summary = str(r[si]).strip() if (si is not None and si < len(r)) else ''
        out.append({'date': d, 'amount': round(a, 2), 'party': party,
                    'summary': summary,
                    'file': base, 'direction_hint': str(mp.get('direction') or hint)})
    return out


def find_bank_files(directory):
    """列出目录下所有候选表格文件。

    不再强依赖文件名关键词：只要有 日期/金额/对方户名 三类列,
    就当作银行流水。发票清单之类的表格会在解析阶段自动被排除。
    """
    exts = ('.xlsx', '.xlsm', '.csv')
    files = []
    for root, dirs, names in os.walk(directory):
        base = os.path.basename(root)
        # 发票目录里的「发票批量下载情况统计.xlsx」不是流水，跳过
        if base in ('进项票', '销项票', '进项', '销项'):
            continue
        for n in names:
            if n.startswith('~$'):
                continue
            if '发票批量下载情况统计' in n:
                continue
            if n.lower().endswith(exts):
                files.append(os.path.join(root, n))
    # 文件名像流水的排前面，方便界面优先核对
    def score(f):
        n = os.path.basename(f)
        return 0 if re.search(r'流水|明细|对账|交易|bank|statement', n, re.I) else 1
    return sorted(files, key=score)


def find_bank_pdfs(directory, own_company=None):
    """找出可能是银行流水的 PDF（排除数电票发票 PDF）。

    数电票文件名以 dzfp_ 开头，或位于「进项票/销项票」目录；
    其余 PDF 都当作流水候选，交由 pdf_bank 解析。
    """
    out = []
    for root, dirs, names in os.walk(directory):
        # 跳过发票专用目录
        base = os.path.basename(root)
        if base in ('进项票', '销项票', '进项', '销项'):
            continue
        for n in names:
            if not n.lower().endswith('.pdf'):
                continue
            if n.startswith('dzfp_'):
                continue
            out.append(os.path.join(root, n))
    return out


def inspect_file(path):
    """诊断单个表格：表头、猜测映射、可解析行数。供界面显示。"""
    info = {'file': os.path.basename(path), 'path': path, 'headers': [],
            'mapping': None, 'rows': 0, 'error': None, 'samples': []}
    try:
        hs, rows = read_table(path)
        info['headers'] = hs[:20]
        mp = guess_mapping(hs)
        info['mapping'] = mp
        info['rows'] = len(rows)
        parsed = parse_bank_file(path, mp)
        info['parsed'] = len(parsed)
        info['samples'] = parsed[:3]
    except Exception as e:
        info['error'] = str(e)
    return info


if __name__ == '__main__':
    import sys
    hs, rs = read_table(sys.argv[1])
    print('表头:', hs[:12])
    print('行数:', len(rs))
    print('猜测映射:', guess_mapping(hs))
    print('解析出流水:', len(parse_bank_file(sys.argv[1])))

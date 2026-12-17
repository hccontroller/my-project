# -*- coding: utf-8 -*-
"""
本地客户档案库（SQLite，零外部依赖）
------------------------------------
以「客户名称」为索引，保存：
  1) 甲方开票 / 联系信息
  2) 该客户用过的产品型号、设备名称（技术参数）、单价、单位

生成合同成功后自动写入；界面也可单独保存档案。
"""
import os
import sqlite3
import datetime
import threading

BASE = os.path.dirname(os.path.abspath(__file__))
DB_DIR = os.path.join(BASE, 'data')
DB_PATH = os.path.join(DB_DIR, 'customers.db')

_LOCK = threading.Lock()

BUYER_FIELDS = ('agent', 'address', 'bank', 'account', 'tax_no', 'phone', 'fax')


def _now():
    return datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')


def _connect():
    os.makedirs(DB_DIR, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with _LOCK:
        conn = _connect()
        try:
            conn.executescript('''
                CREATE TABLE IF NOT EXISTS customers (
                    name       TEXT PRIMARY KEY,
                    agent      TEXT DEFAULT '',
                    address    TEXT DEFAULT '',
                    bank       TEXT DEFAULT '',
                    account    TEXT DEFAULT '',
                    tax_no     TEXT DEFAULT '',
                    phone      TEXT DEFAULT '',
                    fax        TEXT DEFAULT '',
                    created_at TEXT,
                    updated_at TEXT
                );
                CREATE TABLE IF NOT EXISTS customer_products (
                    id         INTEGER PRIMARY KEY AUTOINCREMENT,
                    customer   TEXT NOT NULL,
                    model      TEXT NOT NULL,
                    name       TEXT DEFAULT '',
                    unit_price REAL,
                    unit       TEXT DEFAULT '台',
                    updated_at TEXT,
                    UNIQUE(customer, model)
                );
                CREATE INDEX IF NOT EXISTS idx_cp_customer
                    ON customer_products(customer);
                CREATE INDEX IF NOT EXISTS idx_cp_model
                    ON customer_products(model);
            ''')
            conn.commit()
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# 客户
# ---------------------------------------------------------------------------
def list_customers(keyword='', limit=200):
    """返回客户名称列表，支持模糊搜索，最近更新的排前面"""
    kw = '%' + (keyword or '').strip() + '%'
    with _LOCK:
        conn = _connect()
        try:
            rows = conn.execute(
                'SELECT name FROM customers WHERE name LIKE ? '
                'ORDER BY updated_at DESC, name LIMIT ?', (kw, limit)
            ).fetchall()
            return [r['name'] for r in rows]
        finally:
            conn.close()


def get_customer(name):
    """返回客户完整档案（含历史产品）；不存在返回 None"""
    name = (name or '').strip()
    if not name:
        return None
    with _LOCK:
        conn = _connect()
        try:
            row = conn.execute('SELECT * FROM customers WHERE name = ?', (name,)).fetchone()
            if not row:
                return None
            buyer = {f: (row[f] or '') for f in BUYER_FIELDS}
            prows = conn.execute(
                'SELECT model, name, unit_price, unit, updated_at '
                'FROM customer_products WHERE customer = ? '
                'ORDER BY updated_at DESC, id DESC', (name,)
            ).fetchall()
            products = [{
                'model': p['model'],
                'name': p['name'] or '',
                'price': p['unit_price'],
                'unit': p['unit'] or '台',
                'updated_at': p['updated_at'],
            } for p in prows]
            return {
                'name': row['name'],
                'buyer': buyer,
                'products': products,
                'created_at': row['created_at'],
                'updated_at': row['updated_at'],
            }
        finally:
            conn.close()


def save_customer(name, buyer=None, products=None):
    """新增或更新客户档案 + 本次用到的产品型号，返回 {existed, products}"""
    name = (name or '').strip()
    if not name:
        raise ValueError('客户名称不能为空')
    buyer = buyer or {}
    products = products or []
    now = _now()

    with _LOCK:
        conn = _connect()
        try:
            existed = conn.execute(
                'SELECT 1 FROM customers WHERE name = ?', (name,)
            ).fetchone() is not None

            vals = [str(buyer.get(f) or '') for f in BUYER_FIELDS]
            if existed:
                conn.execute(
                    'UPDATE customers SET agent=?, address=?, bank=?, account=?, '
                    'tax_no=?, phone=?, fax=?, updated_at=? WHERE name=?',
                    vals + [now, name]
                )
            else:
                conn.execute(
                    'INSERT INTO customers (name, agent, address, bank, account, '
                    'tax_no, phone, fax, created_at, updated_at) '
                    'VALUES (?,?,?,?,?,?,?,?,?,?)',
                    [name] + vals + [now, now]
                )

            saved = 0
            for p in products:
                model = str(p.get('model') or '').strip()
                if not model:
                    continue
                pname = str(p.get('name') or '').strip()
                raw_price = p.get('price')
                try:
                    price = float(raw_price) if raw_price not in (None, '') else None
                except (TypeError, ValueError):
                    price = None
                unit = str(p.get('unit') or '台').strip() or '台'
                conn.execute(
                    'INSERT INTO customer_products '
                    '(customer, model, name, unit_price, unit, updated_at) '
                    'VALUES (?,?,?,?,?,?) '
                    'ON CONFLICT(customer, model) DO UPDATE SET '
                    'name=excluded.name, unit_price=excluded.unit_price, '
                    'unit=excluded.unit, updated_at=excluded.updated_at',
                    (name, model, pname, price, unit, now)
                )
                saved += 1
            conn.commit()
            return {'existed': existed, 'products': saved}
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# 产品型号
# ---------------------------------------------------------------------------
def lookup_product(customer, model):
    """按型号查单价/技术参数：优先本客户档案，其次全局其他客户同型号"""
    model = (model or '').strip()
    customer = (customer or '').strip()
    if not model:
        return None
    with _LOCK:
        conn = _connect()
        try:
            row = conn.execute(
                'SELECT customer, model, name, unit_price, unit '
                'FROM customer_products WHERE model = ? AND customer = ?',
                (model, customer)
            ).fetchone()
            source = 'customer'
            if not row:
                row = conn.execute(
                    'SELECT customer, model, name, unit_price, unit '
                    'FROM customer_products WHERE model = ? '
                    'ORDER BY updated_at DESC LIMIT 1', (model,)
                ).fetchone()
                source = 'global'
            if not row:
                return None
            return {
                'model': row['model'],
                'name': row['name'] or '',
                'price': row['unit_price'],
                'unit': row['unit'] or '台',
                'source': source,
                'from_customer': row['customer'],
            }
        finally:
            conn.close()


def suggest_models(customer, keyword='', limit=30):
    """型号联想：本客户历史型号优先，其次其他客户同型号；按型号去重"""
    customer = (customer or '').strip()
    kw = '%' + (keyword or '').strip() + '%'
    with _LOCK:
        conn = _connect()
        try:
            rows = conn.execute(
                'SELECT customer, model, name, unit_price, unit, updated_at '
                'FROM customer_products '
                'WHERE model LIKE ? OR name LIKE ? '
                'ORDER BY CASE WHEN customer = ? THEN 0 ELSE 1 END, '
                'updated_at DESC, id DESC LIMIT 100',
                (kw, kw, customer)
            ).fetchall()
            seen, out = set(), []
            for r in rows:
                key = r['model']
                if key in seen:
                    continue
                seen.add(key)
                out.append({
                    'model': r['model'],
                    'name': r['name'] or '',
                    'price': r['unit_price'],
                    'unit': r['unit'] or '台',
                    'customer': r['customer'],
                    'is_own': r['customer'] == customer,
                })
                if len(out) >= limit:
                    break
            return out
        finally:
            conn.close()


def get_stats():
    with _LOCK:
        conn = _connect()
        try:
            c = conn.execute('SELECT COUNT(*) AS n FROM customers').fetchone()['n']
            p = conn.execute('SELECT COUNT(*) AS n FROM customer_products').fetchone()['n']
            return {'customers': c, 'products': p}
        finally:
            conn.close()

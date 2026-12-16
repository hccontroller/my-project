"""
发票 PDF 解析（数电票）
------------------------------------------------------------------
数电票 PDF 的文本层是「标签区 + 值区」两段式：
前半段固定标签，后半段依次是：发票号码、开票日期、购买方名称、
购买方税号、销售方名称、销售方税号、金额、税额、大写、价税合计小写。

关键设计：
- 发票号码、对方名称优先从文件名提取（dzfp_号码_对方名_时间.pdf），最可靠
- 金额支持红字发票（负数）
- 识别红冲票并提取「被红冲蓝字数电发票号码」，扫描时与蓝字票成对过滤
"""
import os
import re
import glob
from datetime import datetime

from pypdf import PdfReader

DEFAULT_OWN_COMPANY = '赤峰恒邦电子科技有限公司'

# 金额：支持负号、千分位
AMOUNT_RE = re.compile(r'¥\s*(-?[\d,]+\.\d{2})')
# 红字票正文中的「被红冲蓝字数电发票号码：XXXX...」
RED_REF_RE = re.compile(r'被红冲[^\d]{0,30}(\d{20})')


def _to_float(s):
    try:
        return float(s.replace(',', ''))
    except Exception:
        return 0.0


def _join_parts(parts):
    """拼接跨行字段：中文直接相连，英文/数字之间补空格。"""
    out = ''
    for p in parts:
        p = str(p or '').strip()
        if not p:
            continue
        if out and (not re.search(r'[\u4e00-\u9fff]$', out) or not re.match(r'[\u4e00-\u9fff]', p)):
            out += ' '
        out += p
    return re.sub(r'\s{2,}', ' ', out).strip()


def _clean_item_name(s):
    """去掉发票项目名称前缀，如 *电子元件*面板 → 面板。"""
    return re.sub(r'^\*[^*]{1,20}\*', '', str(s or '').strip()).strip()


def _num(s):
    m = re.search(r'-?\d+(?:\.\d+)?', str(s or '').replace(',', ''))
    return float(m.group(0)) if m else None


def extract_invoice_items(page):
    """按 PDF 文字坐标提取发票明细行。

    数电票明细区的列宽固定，表头与数据的 x 坐标稳定；普通 extract_text()
    会把「数量」和「单价」粘在一起（如 3001.1221122112211），因此这里用
    visitor_text 取绝对坐标，按列 assigning，再按 y 聚类成行。
    返回 [{name, spec, unit, qty, unit_price, amount, tax_rate}]。
    """
    chunks = []

    def visit(text, cm, tm, font_dict, font_size):
        s = text.strip()
        if not s:
            return
        x = tm[4] * cm[0] + tm[5] * cm[2] + cm[4]
        y = tm[4] * cm[1] + tm[5] * cm[3] + cm[5]
        chunks.append((x, y, s))

    try:
        page.extract_text(visitor_text=visit)
    except Exception:
        return []

    head = next((c for c in chunks if c[0] > 5 and '项目名称' in c[2].replace(' ', '')), None)
    if not head:
        return []
    hy = head[1]

    def _hx(key):
        found = [c[0] for c in chunks
                 if abs(c[1] - hy) < 4 and key in c[2].replace(' ', '')]
        return found[0] if found else None

    spec_x = _hx('规格型号') or 119.4
    unit_x = _hx('单位') or 190.0
    qty_x = _hx('数量') or 263.7
    amount_x = _hx('金额') or 406.8
    rate_x = _hx('税率') or 446.5
    tax_x = _hx('税额') or 551.4

    name_max = spec_x - 20
    spec_max = unit_x - 15
    unit_max = qty_x - 15
    qty_max = qty_x + 27
    price_max = amount_x - 25
    amount_max = rate_x - 15
    rate_max = tax_x - 40

    # 明细区下边界：合计行之上
    totals = [c[1] for c in chunks if c[1] < hy - 5 and
              (c[2] in ('合', '计') or '价税合计' in c[2])]
    min_y = max(totals) + 4 if totals else 60

    candidates = [c for c in chunks if min_y < c[1] < hy - 5]
    if not candidates:
        return []

    # 按 y 聚类（同一行的 y 差通常在 1pt 内）
    rows = []
    for c in sorted(candidates, key=lambda z: (-z[1], z[0])):
        if not rows or abs(rows[-1]['y'] - c[1]) > 3:
            rows.append({'y': c[1], 'chunks': []})
        rows[-1]['chunks'].append(c)

    parsed = []
    for row in rows:
        name, spec, unit = [], [], ''
        qty_s, price_s, amount_s, rate_s, tax_s = '', '', '', '', ''
        for x, y, s in row['chunks']:
            if x < name_max:
                name.append(s)
            elif x < spec_max:
                spec.append(s)
            elif x < unit_max:
                unit = s
            elif x < qty_max:
                qty_s += s
            elif x < price_max:
                price_s += s
            elif x < amount_max:
                amount_s += s
            elif x < rate_max:
                rate_s += s
            else:
                tax_s += s
        parsed.append({
            'y': row['y'], 'name': name, 'spec': spec, 'unit': unit,
            'qty': _num(qty_s), 'price': _num(price_s), 'amount': _num(amount_s),
            'rate': rate_s,
        })

    items = []
    for i, row in enumerate(parsed):
        qty, price, amount = row['qty'], row['price'], row['amount']
        name, spec = list(row['name']), list(row['spec'])

        if qty is None or qty <= 0:
            # 折扣/折让行通常没有数量：并入上一条明细的金额，保证明细合计=发票金额
            if amount is not None and items:
                items[-1]['amount'] = round(items[-1]['amount'] + amount, 2)
                continue
            if amount is None and price is None:
                # 纯名称续行，跳过（会在下一条明细里统一并入）
                continue
            qty = 1.0

        # 跨行名称/规格：只取没有数值列、且紧跟本行的续行
        for cont in parsed:
            if not (row['y'] - 22 <= cont['y'] < row['y'] - 5):
                continue
            if cont['qty'] is not None or cont['price'] is not None or cont['amount'] is not None:
                continue
            for s in cont['name']:
                if not any(k in s for k in ('收款人', '复核人', '开票人', '支付渠道', '交易单号')):
                    name.append(s)
            spec.extend(cont['spec'])

        if amount is None:
            amount = qty * price if price is not None else 0.0
        if price is None:
            price = amount / qty if qty else 0.0

        items.append({
            'name': _clean_item_name(_join_parts(name)),
            'spec': _join_parts(spec),
            'unit': row['unit'] or '个',
            'qty': round(qty, 4),
            'unit_price': round(price, 6),
            'amount': round(amount, 2),
            'tax_rate': row['rate'] or '',
        })
    return items


def parse_invoice_pdf(path, own_company=DEFAULT_OWN_COMPANY):
    """解析单张数电票 PDF，返回结构化字典；失败返回 None。"""
    try:
        page = PdfReader(path).pages[0]
        text = page.extract_text() or ''
    except Exception:
        return None
    # 部分数电票 PDF 的标题是「电 子 发 票 （ 普 通 发 票 ）」，字间带空格，
    # 直接判断 '发票' in text 会把整张票漏掉；先去掉所有空白再判断。
    if '发票' not in re.sub(r'\s+', '', text):
        return None

    name = os.path.basename(path)

    # 发票号码：文件名优先（20 位），其次正文
    m = re.search(r'(\d{20})', name) or re.search(r'(\d{20})', text)
    if not m:
        return None
    invoice_no = m.group(1)

    # 对方名称：文件名第二段（dzfp_号码_对方名_时间.pdf）
    party = ''
    parts = name.replace('.pdf', '').split('_')
    if len(parts) >= 3:
        party = parts[2].strip()
    if not party:
        # 兜底：从正文第一行看起来像公司名的
        for line in [l.strip() for l in text.split('\n') if l.strip()]:
            if re.search(r'(公司|厂|店|中心|合作社|个体|商行)' , line):
                party = line
                break

    def _valid_date(y, m, d):
        return 2000 <= y <= 2100 and 1 <= m <= 12 and 1 <= d <= 31

    # 开票日期：优先用文件名末尾的 _YYYYMMDDhhmmss（下载时生成，最可靠）
    date = None
    tm = re.search(r'_(\d{4})(\d{2})(\d{2})\d{6}', name)
    if tm and _valid_date(int(tm.group(1)), int(tm.group(2)), int(tm.group(3))):
        date = '%s-%s-%s' % (tm.group(1), tm.group(2), tm.group(3))
    if not date:
        dm = re.search(r'(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日', text)
        if dm and _valid_date(int(dm.group(1)), int(dm.group(2)), int(dm.group(3))):
            date = '%04d-%02d-%02d' % (int(dm.group(1)), int(dm.group(2)), int(dm.group(3)))

    # 所有 ¥ 金额（含红字负数）
    amounts = [_to_float(x) for x in AMOUNT_RE.findall(text)]

    # 价税合计：取「圆整/元整」那一行的 ¥，兜底取绝对值最大的
    total = None
    lines = [l.strip() for l in text.split('\n') if l.strip()]
    for i, line in enumerate(lines):
        if '圆整' in line or '元整' in line:
            for follow in [line] + lines[i + 1:i + 3]:
                mm = AMOUNT_RE.search(follow)
                if mm:
                    total = _to_float(mm.group(1))
                    break
        if total is not None:
            break
    if total is None and amounts:
        total = max(amounts, key=abs)

    # 金额 / 税额：合计行是两个 ¥（不含税金额、税额），
    # 价税合计是随后「大写」行的第三个 ¥。旧逻辑取最后两个，
    # 结果把价税合计塞进税额、把税额塞进不含税金额，这里按 total 剔除后取前两个。
    amount, tax = 0.0, 0.0
    if total is not None and len(amounts) >= 3:
        parts = [a for a in amounts if abs(abs(a) - abs(total)) > 0.01]
        if len(parts) >= 2:
            amount, tax = parts[0], parts[1]
        elif len(parts) == 1:
            amount, tax = parts[0], round(abs(total) - abs(parts[0]), 2)
    elif len(amounts) >= 2:
        amount, tax = amounts[-2], amounts[-1]

    red_match = RED_REF_RE.search(text)
    red_reference = red_match.group(1) if red_match and red_match.group(1) != invoice_no else ''
    is_red = bool(re.search(r'红字|被红冲|（负数）', text)) or (total is not None and total < 0)

    # 购买方 / 销售方：值区在号码行之后，顺序为
    # 号码 → 日期 → 购买方名称 → 购买方税号 → 销售方名称 → 销售方税号
    buyer, seller = '', ''
    ni = next((k for k, l in enumerate(lines) if re.fullmatch(r'\d{20}', l)), -1)
    if ni >= 0:
        def _company_at(idx):
            if 0 <= idx < len(lines) and re.search(r'(公司|厂|店|中心|合作社|个体|商行|事务所)', lines[idx]):
                return lines[idx]
            return ''
        buyer = _company_at(ni + 2)
        seller = _company_at(ni + 4)
    # 文件名兜底：若正文没识别出，则按对方名称补全购销方
    own = own_company or DEFAULT_OWN_COMPANY
    if not buyer and not seller and party:
        if own and own in party:
            buyer, seller = party, own
        else:
            buyer, seller = own, party

    return {
        'invoice_no': invoice_no,
        'date': date,
        'party': party,
        'buyer': buyer,
        'seller': seller,
        'amount': round(total or 0, 2),
        'tax_amount': round(tax, 2),
        'net_amount': round(amount, 2),
        'is_red': is_red,
        'red_reference': red_reference,
        'items': extract_invoice_items(page),
        'file': path,
    }


def classify_direction(inv, own_company=DEFAULT_OWN_COMPANY):
    """判断发票方向：本公司是购买方→进项，是销售方→销项。
    返回 '进项' / '销项' / None（无法判断）。"""
    own = own_company or DEFAULT_OWN_COMPANY
    buyer, seller = inv.get('buyer') or '', inv.get('seller') or ''
    # 本公司是购买方 → 我们买入 → 进项；本公司是销售方 → 我们卖出 → 销项
    if own in buyer and own not in seller:
        return '进项'
    if own in seller and own not in buyer:
        return '销项'
    return None


def scan_invoice_dir(directory, own_company=DEFAULT_OWN_COMPANY):
    """扫描目录下所有数电票 PDF（含子目录），返回解析结果。"""
    files = glob.glob(os.path.join(directory, '**', '*.pdf'), recursive=True)
    out = []
    for f in files:
        if not os.path.basename(f).startswith('dzfp_'):
            continue
        info = parse_invoice_pdf(f, own_company)
        if info:
            out.append(info)
    return out


def _name_key(s):
    s = str(s or '')
    for w in ['有限公司', '有限责任公司', '股份有限公司', '公司', '厂', '店',
              '商行', '中心', '合作社', '（', '）', '(', ')', ' ', '　']:
        s = s.replace(w, '')
    return s.lower()


def _date_or_none(s):
    try:
        return datetime.strptime(s, '%Y-%m-%d').date()
    except Exception:
        return None


def filter_red_pairs(jin, chu):
    """扫描阶段过滤红字发票及其红冲的蓝字发票（原地修改两个列表）。

    配对优先级：
    1. 红字票正文「被红冲蓝字数电发票号码」精确命中 → 最可靠
    2. 兜底：同方向 + 金额相同 + 对方名称一致 + 蓝字日期不晚于红字日期，
       取最接近红字日期的一张（红冲不可能针对未来开具的蓝字票）

    返回 (jin, chu, removed)；removed 为过滤明细，供界面提示。
    被过滤的票不进入扫描结果，因此不会显示、上传或归档。
    """
    removed = []
    for kind, rows in (('进项', jin), ('销项', chu)):
        red_ids = {id(r) for r in rows
                   if r.get('is_red') or float(r.get('amount') or 0) < 0}
        if not red_ids:
            continue
        reds = [r for r in rows if id(r) in red_ids]
        blue_pool = [r for r in rows if id(r) not in red_ids]
        used_blue, drop_ids = set(), set(red_ids)

        for red in reds:
            pair, why = None, ''
            ref = red.get('red_reference') or ''
            if ref:
                pair = next((b for b in blue_pool
                             if id(b) not in used_blue and b.get('invoice_no') == ref), None)
                if pair:
                    why = '被红冲蓝字发票号码'

            if pair is None:
                amt = abs(float(red.get('amount') or 0))
                rdate = _date_or_none(red.get('date') or '')
                rparty = _name_key(red.get('party') or red.get('seller') or red.get('buyer'))
                cands = []
                if amt > 0:
                    for b in blue_pool:
                        if id(b) in used_blue:
                            continue
                        if abs(abs(float(b.get('amount') or 0)) - amt) > 0.01:
                            continue
                        bdate = _date_or_none(b.get('date') or '')
                        if rdate and bdate and bdate > rdate:
                            continue
                        bparty = _name_key(b.get('party') or b.get('seller') or b.get('buyer'))
                        if rparty and bparty and not (rparty in bparty or bparty in rparty):
                            continue
                        cands.append((bool(rparty and bparty), bdate or datetime.min.date(), b))
                if cands:
                    cands.sort(key=lambda x: (x[0], x[1]), reverse=True)
                    pair = cands[0][2]
                    why = '金额+对方+日期匹配'

            detail = {
                'kind': kind,
                'red_no': red.get('invoice_no'), 'red_date': red.get('date'),
                'red_amount': red.get('amount'), 'red_party': red.get('party'),
                'blue_no': None, 'blue_date': None, 'blue_amount': None,
                'blue_party': None, 'reason': why or '未找到对应蓝字票',
            }
            if pair is not None:
                used_blue.add(id(pair))
                drop_ids.add(id(pair))
                detail.update({
                    'blue_no': pair.get('invoice_no'), 'blue_date': pair.get('date'),
                    'blue_amount': pair.get('amount'), 'blue_party': pair.get('party'),
                })
            removed.append(detail)

        rows[:] = [r for r in rows if id(r) not in drop_ids]

    return jin, chu, removed


if __name__ == '__main__':
    import sys
    rows = scan_invoice_dir(sys.argv[1] if len(sys.argv) > 1 else '.')
    print('解析出', len(rows), '张发票')
    for r in rows[:5]:
        print(r['invoice_no'], r['date'], r['amount'], '红字' if r['is_red'] else '', r['party'][:24])

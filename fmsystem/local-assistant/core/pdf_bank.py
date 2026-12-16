"""
银行流水 PDF 解析（扫描件 / 文本层两种）
------------------------------------------------------------------
银行导出的对账单 PDF 分两类：
1) 文本型（网银导出）：有文字层，pypdf 直接 extract_text 即可；
2) 扫描型（纸质盖章扫描）：纯图片，需 OCR。

本模块统一入口 extract_pdf_rows(path)：
- 先试文本层；无文字层则转图片 + OCR；
- OCR 用 rapidocr_onnxruntime（自带模型、可打包进 exe），延迟加载；
- 解析结果按坐标聚类还原表格行，适配工行/建行等常见列布局。

返回标准化流水行：[{'date','party','amount','direction_hint','file','raw'}]
"""
import os
import re
import tempfile

from . import bank as bankmod

# 表头关键词：用于判断列含义 & 旋转校正
HEADERS = {
    'date': ['日期', '交易日期', '记账日期', '交易日'],
    'party': ['对方户名', '对方名称', '对方账户', '交易对手', '对方', '户名'],
    'debit': ['借方发生额', '借方金额', '支出金额', '支出', '付款金额', '借方'],
    'credit': ['贷方发生额', '贷方金额', '收入金额', '收入', '收款金额', '贷方'],
    'summary': ['摘要', '用途', '附言'],
    'balance': ['余额'],
}

# OCR 常把 - 识别成「一」「－」「—」，把 . 识别成「．」，把 , 识别成「，」
DATE_RE = re.compile(r'(\d{4})[-/年.一－—](\d{1,2})[-/月.一－—](\d{1,2})')
DATE_SHORT_RE = re.compile(r'(?<!\d)(\d{1,2})[-/月.一－—](\d{1,2})(?!\d)')
DEFAULT_YEAR = None  # 由 PDF 页眉的“2026年”注入；未注入时用当年


def _norm_date(s, year=None):
    """兼容 11-02、2026-11-02、2026/11/2、11月02日 等。"""
    s = str(s or '').strip()
    m = DATE_RE.search(s)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    else:
        m = DATE_SHORT_RE.search(s)
        if not m:
            return None
        mo, d = int(m.group(1)), int(m.group(2))
        y = year or DEFAULT_YEAR or __import__('datetime').date.today().year
    if not (2000 <= y <= 2100 and 1 <= mo <= 12 and 1 <= d <= 31):
        return None
    return '%04d-%02d-%02d' % (y, mo, d)


def _amount(s):
    return bankmod._norm_amount(s)


def _ocr_engine():
    """延迟加载 OCR 引擎。

    优先用 Windows 系统自带中文 OCR（无需打包模型、最稳）；
    不可用再退回 rapidocr（需安装 rapidocr_onnxruntime）。
    """
    try:
        from .win_ocr import available, WinOcrEngine
        if available():
            return WinOcrEngine()
    except Exception:
        pass
    try:
        from rapidocr_onnxruntime import RapidOCR
        return RapidOCR()
    except Exception:
        raise RuntimeError(
            '未找到可用的 OCR 引擎。请使用中文版 Windows 10/11（自带中文 OCR），'
            '或把银行流水从 PDF 另存为 Excel（xlsx/csv）后放到共享目录。')


def _pdf_to_images(path, scale=3.0):
    """PDF 每页转 PIL.Image 列表。"""
    import pypdfium2 as pdfium
    pdf = pdfium.PdfDocument(path)
    imgs = []
    for page in pdf:
        imgs.append(page.render(scale=scale).to_pil().convert('RGB'))
    return imgs


def _ocr_image(pil_img, engine):
    """OCR 一张图片，返回 [(x_center, y_center, text, score)]。"""
    # rapidocr 接受 numpy 数组
    import numpy as np
    arr = np.array(pil_img)
    res, _ = engine(arr)
    out = []
    if not res:
        return out
    for item in res:
        if len(item) == 4 and not isinstance(item[0], (list, tuple)):
            # Windows OCR: (x, y, text, score)
            x, y, txt, score = item
            out.append((x, y, str(txt).strip(), float(score)))
        else:
            # rapidocr: (box, txt, score)
            box, txt, score = item
            xs = [p[0] for p in box]
            ys = [p[1] for p in box]
            out.append((sum(xs) / 4.0, sum(ys) / 4.0, str(txt).strip(), float(score)))
    return out


def _best_rotation(pil_img, engine):
    """尝试 0/90/180/270 度，选表头关键词命中最多的角度。

    返回 (rotated_pil, ocr_items)。
    """
    best = None
    for deg in (0, 90, 270, 180):
        im = pil_img.rotate(deg, expand=True) if deg else pil_img
        items = _ocr_image(im, engine)
        # 去空格后匹配（Windows OCR 把汉字拆成单字，词间带空格）
        text = ''.join(t[2].replace(' ', '') for t in items)
        score = sum(1 for words in HEADERS.values() if any(w in text for w in words))
        # 同分时优先文字多（信息量大）的方向
        score2 = len(items)
        if best is None or (score, score2) > best[0]:
            best = ((score, score2), deg, im, items)
    _, deg, im, items = best
    return im, items


def _cluster_rows(items, y_tol=14):
    """按 y 坐标聚类成表格行。返回 [[(x,y,text,score),...], ...] 按 y 排序。"""
    if not items:
        return []
    rows = []
    for it in sorted(items, key=lambda t: t[1]):
        placed = False
        for row in rows:
            if abs(row[0][1] - it[1]) <= y_tol:
                row.append(it)
                placed = True
                break
        if not placed:
            rows.append([it])
    for row in rows:
        row.sort(key=lambda t: t[0])
    return sorted(rows, key=lambda r: sum(t[1] for t in r) / len(r))


def _group_cells(row, cell_width=70):
    """把同一表格行的 word 按 x 聚类成单元格，返回 [(x_center, joined_text)]。"""
    if not row:
        return []
    cells = []
    for x, y, text, score in sorted(row, key=lambda t: t[0]):
        placed = False
        for c in cells:
            if abs(c[0] - x) <= cell_width:
                c[1].append((x, text))
                c[0] = sum(p[0] for p in c[1]) / len(c[1])
                placed = True
                break
        if not placed:
            cells.append([x, [(x, text)]])
    out = []
    for c in cells:
        parts = sorted(c[1], key=lambda t: t[0])
        out.append((c[0], ''.join(p[1] for p in parts)))
    return out


def _find_columns(header_row):
    """从表头行推断各列的 x 中心。返回 {key: x}。

    兼容两种 OCR：整词（rapidocr）与单字（Windows OCR）——
    先把同行 word 聚类成单元格，再匹配表头关键词。
    """
    cols = {}
    cells = _group_cells(header_row)
    for x, text in cells:
        for key, words in HEADERS.items():
            if key in cols:
                continue
            if any(w in text for w in words):
                cols[key] = x
                break
    return cols


def _nearest_text(row, x, max_dist=90):
    """取该列单元格文字：合并 x 在 [x-max_dist, x+max_dist] 的所有 word。

    Windows OCR 把汉字拆成单字 word，需按 x 排序后拼接成完整文字。
    """
    if not row:
        return ''
    hits = [(rx, text) for rx, ry, text, score in row if abs(rx - x) <= max_dist]
    if not hits:
        return ''
    hits.sort(key=lambda t: t[0])
    return ''.join(t[1] for t in hits)


def parse_ocr_items(items, file_name='', year=None):
    """把 OCR 结果还原成流水记录列表。"""
    rows = _cluster_rows(items)
    if not rows:
        return [], {'rows': 0, 'columns': {}, 'reason': 'OCR未识别出文字'}
    if not year:
        head_text = ' '.join(t[2] for t in items[:40])
        ym = re.search(r'(20\d{2})\s*年', head_text)
        if ym:
            year = int(ym.group(1))

    # 找表头行：命中关键词最多的一行
    hdr_idx, hdr_cols, hdr_hit = -1, {}, 0
    for i, row in enumerate(rows):
        cols = _find_columns(row)
        hit = len(cols)
        if hit > hdr_hit:
            hdr_idx, hdr_cols, hdr_hit = i, cols, hit
    if hdr_hit < 2:
        return [], {'rows': len(rows), 'columns': hdr_cols,
                    'reason': '未识别到表头（命中%d列）' % hdr_hit}

    # 每列取值半径：取该列与左右相邻列的中点作为边界。
    # 对方户名列往往比表头文字宽，用边界能完整取到公司名。
    xs = sorted(hdr_cols.items(), key=lambda kv: kv[1])  # [(key, x), ...]
    boundaries = {}
    for i, (key, x) in enumerate(xs):
        left = (xs[i - 1][1] + x) / 2 if i > 0 else 0
        right = (x + xs[i + 1][1]) / 2 if i < len(xs) - 1 else x + 400
        boundaries[key] = (left, right)

    def cell_text(row, key):
        if key not in hdr_cols:
            return ''
        left, right = boundaries[key]
        hits = [(rx, text) for rx, ry, text, score in row if left <= rx <= right]
        hits.sort(key=lambda t: t[0])
        return ''.join(t[1] for t in hits)

    out = []
    for row in rows[hdr_idx + 1:]:
        d = _norm_date(cell_text(row, 'date'), year=year)
        party = cell_text(row, 'party')
        debit = _amount(cell_text(row, 'debit')) if 'debit' in hdr_cols else None
        credit = _amount(cell_text(row, 'credit')) if 'credit' in hdr_cols else None
        if not d:
            continue
        # 借方/贷方取非空一侧
        if credit is not None and credit > 0:
            amount, hint = credit, '贷方/收入'
        elif debit is not None and debit > 0:
            amount, hint = debit, '借方/支出'
        else:
            continue
        party = party.strip(' ／/、|,，。:：-—　')
        summary = cell_text(row, 'summary').strip(' ／/、|,，。:：-—　') if 'summary' in hdr_cols else ''
        out.append({'date': d, 'party': party, 'amount': round(amount, 2),
                    'summary': summary,
                    'direction_hint': hint, 'file': file_name, 'raw': ' | '.join(t[2] for t in row)})
    return out, {'rows': len(rows), 'columns': list(hdr_cols.keys()), 'reason': ''}


def parse_text_layer(text, file_name=''):
    """文本型 PDF：按行解析（列间多用空格/制表分隔）。"""
    ym = re.search(r'(20\d{2})\s*年', text or '')
    year = int(ym.group(1)) if ym else None
    out = []
    for line in (text or '').splitlines():
        d = _norm_date(line, year=year)
        if not d:
            continue
        # 金额：所有带小数点的数字
        nums = [float(x.replace(',', '')) for x in re.findall(r'-?[\d,]+\.\d{2}', line)]
        if not nums:
            continue
        # 最后一个通常是余额，取倒数第二/三作为借贷
        amounts = [abs(n) for n in nums if abs(n) > 0]
        if not amounts:
            continue
        amount = amounts[-1] if len(amounts) == 1 else amounts[-2]
        party = re.sub(r'^[\d\-/\.\s年月日]+', '', line.strip())
        party = re.split(r'\s{2,}|\t', party)[0].strip()[:40]
        out.append({'date': d, 'party': party, 'amount': round(amount, 2),
                    'direction_hint': '', 'file': file_name, 'raw': line.strip()[:120]})
    return out


def extract_pdf_rows(path, engine=None):
    """统一入口：解析银行流水 PDF，返回 (rows, diag)。"""
    file_name = os.path.basename(path)
    diag = {'file': file_name, 'type': '', 'parsed': 0, 'reason': '', 'pages': 0}

    # 1) 先试文本层
    try:
        from pypdf import PdfReader
        text = '\n'.join((p.extract_text() or '') for p in PdfReader(path).pages)
    except Exception as e:
        text = ''
    if len(text.strip()) > 50:
        rows = parse_text_layer(text, file_name)
        if rows:
            diag.update({'type': '文本层', 'parsed': len(rows)})
            return rows, diag

    # 2) 扫描件：转图片 + OCR
    try:
        imgs = _pdf_to_images(path)
    except Exception as e:
        diag['reason'] = 'PDF转图片失败：%s' % e
        return [], diag
    diag['pages'] = len(imgs)
    if engine is None:
        try:
            engine = _ocr_engine()
        except Exception as e:
            diag['reason'] = 'OCR引擎未安装：%s（请安装 rapidocr_onnxruntime）' % e
            return [], diag
    diag['type'] = 'OCR扫描件'

    all_rows, all_diag = [], []
    for im in imgs:
        rot, items = _best_rotation(im, engine)
        rows, d = parse_ocr_items(items, file_name)
        all_rows += rows
        all_diag.append(d)
    diag['parsed'] = len(all_rows)
    diag['reason'] = '；'.join(d.get('reason', '') for d in all_diag if d.get('reason'))
    return all_rows, diag


if __name__ == '__main__':
    import sys
    rows, diag = extract_pdf_rows(sys.argv[1])
    print('DIAG:', diag)
    for r in rows[:20]:
        print(r['date'], r['party'][:20], r['amount'], r['direction_hint'])

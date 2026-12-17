# -*- coding: utf-8 -*-
"""
合同生成引擎
------------
以 template/合同模板.xls 为底稿，通过 WPS 表格 / Excel 的 COM 自动化接口
填入界面提交的数据，另存为一份全新的 .xls 合同。

采用「打开模板 -> 只改单元格的值 -> 另存为新文件」的方式，因此原模板中的
公章图片、边框、合并单元格、行高列宽、打印设置等 100% 保留，
生成的文件与手工在 WPS 里改出来的完全一致。
"""
import os
import re
import json
import datetime
import threading
import atexit

import pythoncom
import win32com.client as win32

BASE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = os.path.join(BASE, 'template', '合同模板.xls')
CONFIG_FILE = os.path.join(BASE, 'config.json')

# 模板明细区固定为第 6~12 行（7 行预留位），合计行紧随其后
DETAIL_FIRST_ROW = 6
DETAIL_ROWS_IN_TEMPLATE = 7
DETAIL_LAST_ROW_IN_TEMPLATE = 12
TOTAL_ROW_IN_TEMPLATE = 13

_COM_LOCK = threading.Lock()
_app = None


def load_config():
    with open(CONFIG_FILE, 'r', encoding='utf-8') as f:
        return json.load(f)


# ---------------------------------------------------------------------------
# COM 应用实例（全局复用，避免每次生成都重启 WPS）
# ---------------------------------------------------------------------------
def _ensure_com():
    try:
        pythoncom.CoInitialize()
    except Exception:
        pass


def _create_app():
    _ensure_com()
    last_err = None
    for prog in ('KET.Application', 'Excel.Application'):
        try:
            app = win32.DispatchEx(prog)
            app.Visible = False
            app.DisplayAlerts = False
            try:
                app.AskToUpdateLinks = False
            except Exception:
                pass
            return app
        except Exception as e:      # noqa: BLE001
            last_err = e
    raise RuntimeError(
        '未能启动 WPS 表格 / Excel 组件，无法生成 .xls 合同。'
        '请确认本机已安装 WPS 或 Microsoft Excel。原始错误：%s' % last_err
    )


def _get_app():
    global _app
    if _app is None:
        _app = _create_app()
    return _app


def _drop_app():
    global _app
    if _app is not None:
        try:
            _app.Quit()
        except Exception:
            pass
        _app = None


atexit.register(_drop_app)


# ---------------------------------------------------------------------------
# 文本拼装：抬头两行是 A:H 合并的长文本，靠空格把右侧字段推到固定列位，
# 因此必须按原模板的对齐位置补空格，不能整格覆盖后丢掉编号 / 日期。
# ---------------------------------------------------------------------------
def _pad(left, target_col, right):
    spaces = target_col - len(left)
    return left + ' ' * max(2, spaces) + right


def build_a3(customer, contract_no):
    """A3: 甲方（订货方） + 合同编号（原模板「合同编号」从第 57 个字符开始）"""
    left = ' 甲方（订货方）：' + customer
    return _pad(left, 57, '合同编号：' + contract_no)


def build_a4(supplier_name, date_text):
    """A4: 乙方（供货方） + 合同日期（原模板「合同日期」从第 53 个字符开始）"""
    left = ' 乙方（供货方）：' + supplier_name
    return _pad(left, 53, '合同日期：' + date_text) + ' ' * 42


# 签章区标签（保持原模板的空格写法与尾部换行）
BUYER_LABELS = {
    21: ('授权经办人：', ''),
    22: ('地   址：', ''),
    23: ('开 户 行：', ''),
    24: ('帐 号：', ''),
    25: ('税   号：', ''),
    26: ('电   话：', ''),
    27: ('传   真：', ''),
}
SUPPLIER_LABELS = {
    20: (' 乙  方（签章）：', '\n'),
    21: ('授权经办人：', ''),
    22: ('地  址：', '\n'),
    23: ('开户行：', '\n'),
    24: ('帐 号：', ''),
    25: ('税  号：', '\n'),
    26: ('电  话：', ''),
    27: ('传  真：', '\n'),
}
SUPPLIER_KEYS = {
    20: 'name', 21: 'agent', 22: 'address', 23: 'bank',
    24: 'account', 25: 'tax_no', 26: 'phone', 27: 'fax',
}


def _safe_filename(s):
    return re.sub(r'[\\/:*?"<>|\r\n\t]', '', str(s or '')).strip()


def _date_compact(date_text):
    digits = re.sub(r'\D', '', str(date_text or ''))
    return digits[:8] if len(digits) >= 8 else datetime.date.today().strftime('%Y%m%d')


def _amount_label(total):
    """金额转成适合文件名的简短文本：5994 / 5994.5 / 5994.55（去掉无意义的小数尾零）。"""
    try:
        s = ('%.2f' % float(total)).rstrip('0').rstrip('.')
    except (TypeError, ValueError):
        s = ''
    return s or '0'


def _unique_path(out_dir, filename):
    path = os.path.join(out_dir, filename)
    stem, ext = os.path.splitext(filename)
    i = 2
    while os.path.exists(path):
        path = os.path.join(out_dir, '%s-%d%s' % (stem, i, ext))
        i += 1
    return path


def _normalize(data, cfg):
    """合并默认值、清洗明细行、计算金额。"""
    defaults = cfg.get('defaults', {})
    out = dict(data or {})

    customer = str(out.get('customer') or '').strip()
    if not customer:
        raise ValueError('请填写客户名称')

    date_text = str(out.get('date') or '').strip() or \
        '%d年%02d月%02d日' % (datetime.date.today().year,
                             datetime.date.today().month,
                             datetime.date.today().day)
    contract_no = str(out.get('contract_no') or '').strip() or \
        '%s-%s0001' % (defaults.get('contract_no_prefix', 'HC'),
                       _date_compact(date_text))

    raw_items = out.get('items') or []
    items = []
    for it in raw_items:
        model = str(it.get('model') or '').strip()
        name = str(it.get('name') or '').strip()
        price_raw = str(it.get('price') or '').strip()
        qty_raw = str(it.get('qty') or '').strip()
        if not any([model, name, price_raw, qty_raw]):
            continue
        try:
            price = float(price_raw or 0)
            qty = float(qty_raw or 0)
        except ValueError:
            raise ValueError('单价和数量必须是数字')
        items.append({
            'model': model,
            'name': name,
            'price': price,
            'qty': qty,
            'unit': str(it.get('unit') or defaults.get('unit', '台')).strip() or '台',
            'amount': round(price * qty, 2),
        })
    if not items:
        raise ValueError('请至少填写一行产品明细')

    supplier = dict(cfg.get('supplier', {}))
    supplier.update({k: v for k, v in (out.get('supplier') or {}).items() if v is not None})

    terms = dict(cfg.get('terms', {}))
    terms.update({k: v for k, v in (out.get('terms') or {}).items() if v is not None})

    buyer = out.get('buyer') or {}

    out.update({
        'customer': customer,
        'date': date_text,
        'contract_no': contract_no,
        'items': items,
        'supplier': supplier,
        'terms': terms,
        'buyer': buyer,
        'remark': str(out.get('remark') or defaults.get('remark', '')).strip(),
        'delivery': str(out.get('delivery') or defaults.get('delivery', '')).strip(),
        'total': round(sum(i['amount'] for i in items), 2),
    })
    return out


# ---------------------------------------------------------------------------
# 主生成流程
# ---------------------------------------------------------------------------
def generate_contract(data, cfg=None, out_dir=None):
    """生成合同，返回 {path, filename, size, total, item_count, date, customer}"""
    cfg = cfg or load_config()
    d = _normalize(data, cfg)

    out_dir = out_dir or cfg.get('defaults', {}).get('output_dir') \
        or os.path.join(BASE, 'output')
    try:
        os.makedirs(out_dir, exist_ok=True)
    except Exception:
        out_dir = os.path.join(BASE, 'output')
        os.makedirs(out_dir, exist_ok=True)

    # 文件名：客户名称 + 签订日期 + 合同金额（金额与合同内合计一致）
    # 例：西安秦威仪表厂20261123_金额5994元.xls
    filename = '%s%s_金额%s元.xls' % (
        _safe_filename(d['customer']),
        _date_compact(d['date']),
        _amount_label(d['total']),
    )
    out_path = _unique_path(out_dir, filename)

    with _COM_LOCK:
        try:
            _generate_with_com(d, out_path)
        except Exception:
            # COM 实例可能已失效，丢弃后让下次请求重建
            _drop_app()
            raise

    return {
        'path': out_path,
        'filename': os.path.basename(out_path),
        'size': os.path.getsize(out_path),
        'total': d['total'],
        'item_count': len(d['items']),
        'date': d['date'],
        'customer': d['customer'],
    }


def _generate_with_com(d, out_path):
    app = _get_app()
    wb = app.Workbooks.Open(TEMPLATE, 0, False)
    try:
        sh = wb.Worksheets(1)
        items = d['items']
        n = len(items)
        need = max(0, n - DETAIL_ROWS_IN_TEMPLATE)   # 需要额外插入的行数
        off = need                                   # 插行点以下所有固定行的偏移量
        last_row = DETAIL_FIRST_ROW + n - 1          # 明细最后一行
        total_row = TOTAL_ROW_IN_TEMPLATE + off      # 合计行（模板固定 13 行）
        clear_end = DETAIL_LAST_ROW_IN_TEMPLATE + off  # 清空整个预留明细区

        # 1) 明细行不够时，在第 12 行前插入新行（继承上方行的格式与边框）
        if need:
            for _ in range(need):
                sh.Rows(12).Insert()
            # 显式把第 11 行的格式刷到新插入的行，保证表格线一致
            try:
                sh.Rows(11).Copy()
                sh.Rows('12:%d' % (11 + need)).PasteSpecial(Paste=-4122)  # xlPasteFormats
                app.CutCopyMode = False
            except Exception:
                pass

        # 2) 清空模板自带的示例数据与公式（保留单元格格式）
        #    注意：H7 属于 H7:H12 合并区，不能对它单独 ClearContents，
        #    直接走第 6 步的整格赋值覆盖即可（空值也会清掉旧备注）
        sh.Range('A6:G%d' % clear_end).ClearContents()

        # 3) 填写产品明细
        for idx, it in enumerate(items):
            r = DETAIL_FIRST_ROW + idx
            sh.Range('A%d' % r).Value = idx + 1
            sh.Range('B%d' % r).Value = it['model']        # 产品名称列 -> 实际为设备型号
            sh.Range('C%d' % r).Value = it['name']         # 技术参数列 -> 实际为设备名称
            sh.Range('D%d' % r).Value = it['price']
            sh.Range('E%d' % r).Value = it['qty']
            sh.Range('F%d' % r).Value = it['unit']
            sh.Range('G%d' % r).Formula = '=D%d*E%d' % (r, r)

        # 4) 合计：修正原模板 SUM(G6:G8) 只算 3 行的问题，按实际明细行数汇总
        sh.Range('C%d' % total_row).Formula = '=SUM(G%d:G%d)' % (DETAIL_FIRST_ROW, last_row)

        # 5) 抬头（甲方 / 合同编号 / 乙方 / 合同日期）
        sh.Range('A3').Value = build_a3(d['customer'], d['contract_no'])
        sh.Range('A4').Value = build_a4(d['supplier'].get('name', ''), d['date'])

        # 6) 备注、供货周期、固定条款（插行后这些行整体下移 off 行）
        sh.Range('H7').Value = d['remark']
        sh.Range('A%d' % (14 + off)).Value = '供货周期及货款：' + d['delivery']
        t = d['terms']
        for row, key in ((15, 'transport'), (16, 'acceptance'), (17, 'warranty'),
                         (18, 'legal1'), (19, 'legal2')):
            if t.get(key):
                sh.Range('A%d' % (row + off)).Value = t[key]

        # 7) 签章区：甲方（客户）信息
        sh.Range('A%d' % (20 + off)).Value = '甲   方（签章）：' + d['customer']
        buyer = d['buyer']
        for row, (label, tail) in BUYER_LABELS.items():
            key = {21: 'agent', 22: 'address', 23: 'bank', 24: 'account',
                   25: 'tax_no', 26: 'phone', 27: 'fax'}[row]
            sh.Range('A%d' % (row + off)).Value = label + str(buyer.get(key) or '') + tail

        # 8) 签章区：乙方（供方）固定信息，可在界面「更多设置」中修改
        sup = d['supplier']
        for row, (label, tail) in SUPPLIER_LABELS.items():
            value = str(sup.get(SUPPLIER_KEYS[row]) or '')
            # 账号 / 税号等长数字按文本写入，避免被转成科学计数法
            cell = sh.Range('D%d' % (row + off))
            if SUPPLIER_KEYS[row] in ('account', 'tax_no', 'phone') and value:
                cell.NumberFormat = '@'
            cell.Value = label + value + tail

        # 9) 重算公式后另存为新的 .xls（FileFormat=56 = Excel 97-2003 .xls）
        try:
            app.Calculate()
        except Exception:
            pass
        wb.SaveAs(out_path, FileFormat=56)
    finally:
        try:
            wb.Close(False)
        except Exception:
            pass

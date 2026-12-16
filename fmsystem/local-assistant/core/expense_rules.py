"""
从银行流水中识别公司费用项（按设计的五类费用）
------------------------------------------------------------------
五类费用（config.js EXPENSE_CATEGORIES）：
  主业务成本 / 工资成本 / 银行成本 / 税费成本 / 其它成本

本模块只识别「支出」流水里、摘要/对方户名含明确关键词的交易：
  工资成本 ← 工资、薪、劳务、社保、公积金、代发
  银行成本 ← 手续费、工本费、年费、账户管理、网银、转账费
  税费成本 ← 税、国库、税务、增值税、所得税、城建、教育附加
  主业务成本 ← 运费、快递、物流、包装、电费、水费、房租、平台佣金

关键约束：
- 只取支出方向（借方/支出），收入流水不识别为费用
- 已被发票匹配占用的流水（matched=True）跳过，避免同一笔既算发票又算费用
- 每条费用带 source='银行流水'，category 可人工在界面修改
"""
import re

# 类别 → 关键词（命中任意一个即归入该类）；顺序即优先级
RULES = [
    ('工资成本', ['工资', '薪', '劳务', '社保', '公积金', '代发', '养老保险', '医疗保险']),
    ('税费成本', ['税', '国库', '税务', '增值税', '所得税', '城建', '教育附加', '滞纳金']),
    ('银行成本', ['手续费', '工本费', '年费', '账户管理', '网银', '转账费', '汇费', '短信费',
                  '回单', '管理费']),
    ('主业务成本', ['运费', '快递', '物流', '包装', '电费', '水费', '房租', '平台佣金', '佣金',
                    '推广费', '广告费']),
]

CATEGORIES = ['主业务成本', '工资成本', '银行成本', '税费成本', '其它成本']


def _is_expense_direction(b):
    """判断是否支出流水。direction_hint 可能是 '支'/'借方/支出' 或CSV的 '支'。"""
    hint = str(b.get('direction_hint') or '')
    # CSV: 收入=收/贷, 支出=支/借; PDF: 贷方/收入, 借方/支出
    if any(k in hint for k in ('支', '借')):
        return True
    if any(k in hint for k in ('收', '贷')):
        return False
    # 无方向信息时不过滤（如文本层PDF），靠关键词本身区分
    return True


def classify(text):
    """返回 (category, keyword)；无匹配返回 (None, None)。"""
    s = str(text or '')
    for cat, words in RULES:
        for w in words:
            if w in s:
                return cat, w
    return None, None


def mark_expense_rows(bank_rows):
    """给费用类流水打标（is_expense/category），供发票匹配时跳过。
    必须在 matcher.match_invoices 之前调用，避免小额手续费被误匹配成发票付款。
    """
    for b in bank_rows:
        if not _is_expense_direction(b):
            continue
        text = '%s %s' % (b.get('summary') or '', b.get('party') or '')
        cat, kw = classify(text)
        if cat:
            b['is_expense'] = True
            b['expense_category'] = cat
            b['expense_keyword'] = kw
    return bank_rows


def recognize_expenses(bank_rows):
    """从银行流水识别费用项，返回费用记录列表。"""
    out = []
    for b in bank_rows:
        if not b.get('is_expense'):
            continue
        cat, kw = b.get('expense_category'), b.get('expense_keyword')
        # 生成稳定 key，便于上传去重
        key = '%s|%s|%s|%s' % (b.get('date'), b.get('party'), b.get('amount'), kw)
        b['expense_key'] = key  # 费用区人工改类别/渠道时，据此同步回流水
        b['channel'] = '对公'   # 银行流水支出默认对公
        out.append({
            'date': b.get('date'),
            'party': b.get('party') or '',
            'summary': b.get('summary') or '',
            'amount': round(abs(b.get('amount') or 0), 2),
            'category': cat,
            'keyword': kw,
            'channel': '对公',  # 银行流水支出默认对公
            'source': '银行流水',
            'file': b.get('file') or '',
            'expense_key': key,
            'note': '银行流水识别：%s（%s）' % (cat, kw),
        })
    return out


def summarize(expenses):
    s = {c: 0 for c in CATEGORIES}
    s['金额'] = 0.0
    for e in expenses:
        cat = e.get('category') if e.get('category') in s else '其它成本'
        s[cat] = s.get(cat, 0) + 1
        s['金额'] += abs(e.get('amount') or 0)
    s['金额'] = round(s['金额'], 2)
    return s


if __name__ == '__main__':
    import sys
    from . import bank
    rows = []
    for p in sys.argv[1:]:
        rows += bank.parse_bank_file(p)
    exps = recognize_expenses(rows)
    print('识别费用', len(exps), summarize(exps))
    for e in exps:
        print(e['date'], e['category'], e['party'], e['amount'])

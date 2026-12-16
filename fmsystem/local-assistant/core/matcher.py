"""
发票 vs 银行流水 对账与渠道判定
------------------------------------------------------------------
判定规则（用户设计，2026-12-04 调整）：
- 三要素匹配：金额 + 日期 + 对方名称
- 匹配上 → 判定「对公」
- 没匹配上 → 默认判定「淘宝」（可在界面人工改为现金/微信/淘宝/对公）
- 金额相同但名称/日期均不符、一对多 → judge 仍给默认渠道，但打 flag「异常」提醒人工核实
- judge 永远是四渠道之一（现金/微信/淘宝/对公），可直接作为上传的 chosen_channel

增强：
- 金额同时比对价税合计与净金额（银行常按不含税或含税入账）
- 名称相似度放宽，兼容简称/别名
- 日期容差可配置（默认 7 天）
- 每条结果带 candidates 诊断：列出最接近的流水及差异原因
- 每条流水带 matched 标记，界面可对照显示

所有结果必须人工确认后才入账；本模块只做判定，不写云端。
"""
from datetime import datetime


def _parse_date(s):
    try:
        return datetime.strptime(s, '%Y-%m-%d').date()
    except Exception:
        return None


def _name_norm(s):
    s = str(s or '')
    for w in ['有限公司', '有限责任公司', '股份有限公司', '（普通合伙企业）',
              '（个体工商户）', '公司', '厂', '店', '商行', '中心', '合作社',
              '（）', '()', ' ', '　']:
        s = s.replace(w, '')
    return ''.join(ch for ch in s if '\u4e00' <= ch <= '\u9fff' or ch.isalnum()).lower()


def _name_score(a, b):
    """对方名称相似度 0~1。"""
    na, nb = _name_norm(a), _name_norm(b)
    if not na or not nb:
        return 0
    if na == nb:
        return 1.0
    if na in nb or nb in na:
        return 0.85
    common = sum(1 for c in set(na) if c in nb)
    return round(common / max(len(set(na)), 1) * 0.7, 3)


def _invoice_amounts(inv):
    """发票可能对应的金额口径：价税合计、净金额、税额（去重）。"""
    vals = []
    for k in ('amount', 'net_amount', 'tax_amount'):
        v = abs(float(inv.get(k) or 0))
        if v > 0:
            v = round(v, 2)
            if v not in vals:
                vals.append(v)
    return vals


def match_invoices(invoices, bank_rows, day_tolerance=7, amount_tolerance=0.01,
                   name_threshold=0.30, used=None, reset_marks=True):
    """对发票逐条匹配银行流水，返回判定后的结果列表。

    同时在每条流水上写入 matched / matched_invoice / judge 字段（原地修改），
    供界面展示「哪条流水被哪张发票占用」。

    进项、销项要共用同一批流水：调用方传入同一个 used 集合，并让销项那次
    reset_marks=False，避免第二次调用把进项已打好的匹配标记清空。
    """
    if used is None:
        used = set()
    if reset_marks:
        for b in bank_rows:
            b['matched'] = False
            b['matched_invoice'] = None
            b.pop('judge', None)

    results = []
    for inv in invoices:
        amounts = _invoice_amounts(inv)
        ia = amounts[0] if amounts else 0
        idt = _parse_date(inv.get('date') or '')
        party = inv.get('party') or ''
        item = dict(inv)
        # 判定默认「淘宝」；匹配上流水后改为「对公」。异常只做标记，不改变渠道值。
        item.update({'channel': '淘宝', 'judge': '淘宝', 'flag': '', 'match_note': '',
                     'bank_date': None, 'bank_party': None, 'bank_amount': None,
                     'candidates': []})

        candidates = []
        for idx, b in enumerate(bank_rows):
            if idx in used or b.get('is_expense'):
                continue  # 费用类流水（工资/手续费/税费）不参与发票匹配
            ba = abs(b.get('amount') or 0)
            bdt = _parse_date(b.get('date') or '')
            diff = min(abs(x - ba) for x in amounts) if amounts else abs(ba)
            day_diff = abs((idt - bdt).days) if idt and bdt else None
            ns = _name_score(party, b.get('party') or '')
            candidates.append({
                'idx': idx, 'ns': ns, 'day_diff': day_diff,
                'amount_diff': round(diff, 2), 'bank': b,
            })

        # 诊断：列出金额最接近的 3 条（即便最终没匹配上）
        near = sorted(candidates, key=lambda c: c['amount_diff'])[:3]
        def reason_of(c):
            why = []
            if c['amount_diff'] > amount_tolerance:
                why.append('金额差 %.2f' % c['amount_diff'])
            if c['day_diff'] is not None and c['day_diff'] > day_tolerance:
                why.append('日期差 %s 天' % c['day_diff'])
            if c['ns'] < name_threshold:
                why.append('名称不符')
            return '、'.join(why) or '符合'
        for c in near:
            b = c['bank']
            item['candidates'].append({
                'date': b.get('date'), 'party': b.get('party'),
                'amount': b.get('amount'), 'file': b.get('file'),
                'name_score': c['ns'], 'day_diff': c['day_diff'],
                'amount_diff': c['amount_diff'],
                'reason': reason_of(c),
            })

        # 真正候选：金额一致
        okay = [c for c in candidates if c['amount_diff'] <= amount_tolerance]
        # 日期不一致的降权，名称不一致的降权，但都保留供人工判断
        def rank(c):
            name_ok = 1 if c['ns'] >= name_threshold else 0
            date_ok = 1 if (c['day_diff'] is not None and c['day_diff'] <= day_tolerance) else 0
            # 名称+日期都对最高；只有其对次之；都不对最低
            return (name_ok + date_ok, c['ns'], -(c['day_diff'] if c['day_diff'] is not None else 999))
        okay.sort(key=rank, reverse=True)

        if not okay:
            item['match_note'] = '银行流水无匹配，默认淘宝' + (
                '（最近：%s ¥%s，%s）' % (
                    near[0]['bank'].get('date'), near[0]['bank'].get('amount'),
                    reason_of(near[0]))
                if near else '（未读到银行流水）')
        elif len(okay) > 1 and rank(okay[0]) == rank(okay[1]):
            item['flag'] = '异常'
            item['match_note'] = '一对多：%d 条流水金额相符，需人工核实' % len(okay)
        else:
            c = okay[0]
            b = c['bank']
            name_ok = c['ns'] >= name_threshold
            date_ok = c['day_diff'] is not None and c['day_diff'] <= day_tolerance
            item['judge'] = '对公'
            item['channel'] = '对公'
            item['bank_date'] = b.get('date')
            item['bank_party'] = b.get('party')
            item['bank_amount'] = b.get('amount')
            notes = []
            if not name_ok:
                notes.append('名称相似度低(%.2f)' % c['ns'])
            if not date_ok:
                notes.append('日期差%s天' % (c['day_diff'] if c['day_diff'] is not None else '?'))
            item['match_note'] = ('匹配流水：%s %s%s' % (
                b.get('date'), b.get('party'),
                '' if not notes else '（%s，请复核）' % '，'.join(notes)))
            if not name_ok and not date_ok:
                # 名称、日期都不符，只是金额碰巧相同 → 不可信，不占用流水。
                # 否则这张票会把真正对应的流水占掉，且把流水判成「淘宝」，
                # 导致银行流水栏出现不该有的淘宝渠道。
                item['flag'] = '异常'
                item['judge'] = '淘宝'  # 发票侧回退默认，仍提醒人工核实
                item['channel'] = '淘宝'
                item['match_note'] = '金额相同但名称/日期均不符，未占用流水，需人工核实'
                item['bank_date'] = None
                item['bank_party'] = None
                item['bank_amount'] = None
                results.append(item)
                continue
            used.add(c['idx'])
            b['matched'] = True
            b['matched_invoice'] = inv.get('invoice_no')
            # 银行流水本身走对公账户，匹配上就固定判「对公」，
            # 不跟发票的淘宝/微信/现金回退判定走
            b['judge'] = '对公'

        results.append(item)

    return results


def match_groups(invoices, bank_rows, used=None, day_tolerance=45,
                 amount_tolerance=0.01):
    """逐条匹配后的补充：识别「多笔付款→一张票」「一笔付款→多张票」「多对多」。

    规则：按对方名称分组，只取仍未匹配的发票与流水；若两边合计金额相等，
    就认定为一个合并组，双方均判「对公」并占用流水。
    返回合并组明细，供界面展示和上传时合并成一条记录。
    """
    if used is None:
        used = set()

    buckets = {}
    for inv in invoices:
        if inv.get('judge') == '对公' and inv.get('bank_date'):
            continue  # 已逐条匹配成功
        key = _name_norm(inv.get('party') or '')
        if key:
            buckets.setdefault(key, {'invoices': [], 'banks': []})['invoices'].append(inv)
    for idx, b in enumerate(bank_rows):
        if b.get('matched') or b.get('is_expense') or idx in used:
            continue
        key = _name_norm(b.get('party') or '')
        if key:
            buckets.setdefault(key, {'invoices': [], 'banks': []})['banks'].append((idx, b))

    groups = []
    for key, bucket in buckets.items():
        invs, banks = bucket['invoices'], bucket['banks']
        if not invs or not banks:
            continue
        if len(invs) == 1 and len(banks) == 1:
            continue  # 一对一不成立时才需要汇总匹配
        inv_total = round(sum(abs(float(x.get('amount') or 0)) for x in invs), 2)
        bank_total = round(sum(abs(float(x.get('amount') or 0)) for _, x in banks), 2)
        if abs(inv_total - bank_total) > amount_tolerance:
            continue

        # 日期跨度限制，避免把隔了几个月的同名人票据误合并
        dates = [_parse_date(x.get('date') or '') for x in invs]
        dates += [_parse_date(x.get('date') or '') for _, x in banks]
        dates = [d for d in dates if d]
        if len(dates) >= 2:
            span = max(dates) - min(dates)
            if span.days > day_tolerance:
                continue

        nos = sorted(str(x.get('invoice_no') or '') for x in invs)
        group_key = 'HB-%s-%d' % (nos[0][-12:] or 'GROUP', len(nos))
        party = invs[0].get('party') or banks[0][1].get('party') or ''
        if len(invs) > 1 and len(banks) == 1:
            kind = '一笔付款对应多张票'
        elif len(invs) == 1 and len(banks) > 1:
            kind = '多笔付款对应一张票'
        else:
            kind = '多笔付款对应多张票'
        note = '%s：%d 笔付款合计 ¥%.2f ↔ %d 张发票合计 ¥%.2f' % (
            kind, len(banks), bank_total, len(invs), inv_total)

        detail = {
            'group_key': group_key, 'kind': kind, 'party': party,
            'invoice_count': len(invs), 'bank_count': len(banks),
            'invoice_total': inv_total, 'bank_total': bank_total,
            'invoices': [{'invoice_no': x.get('invoice_no'), 'date': x.get('date'),
                          'amount': x.get('amount')} for x in invs],
            'banks': [{'date': x.get('date'), 'party': x.get('party'),
                       'amount': x.get('amount')} for _, x in banks],
            'note': note,
        }

        for inv in invs:
            inv['group_key'] = group_key
            inv['judge'] = '对公'
            inv['channel'] = '对公'
            inv['flag'] = ''  # 汇总匹配成功，原「异常」提醒解除
            inv['match_note'] = note
            inv['bank_date'] = None
            inv['bank_party'] = party
            inv['bank_amount'] = bank_total
        for idx, b in banks:
            used.add(idx)
            b['matched'] = True
            b['matched_invoice'] = group_key
            b['judge'] = '对公'
            b['group_key'] = group_key
            b['match_note'] = note
        groups.append(detail)

    return groups


def summarize(results):
    s = {'对公': 0, '淘宝': 0, '微信': 0, '现金': 0, '异常': 0, '金额': 0.0}
    for r in results:
        j = r.get('judge') or '淘宝'
        s[j] = s.get(j, 0) + 1
        if r.get('flag') == '异常':
            s['异常'] = s.get('异常', 0) + 1
        s['金额'] += abs(r.get('amount') or 0)
    s['金额'] = round(s['金额'], 2)
    return s

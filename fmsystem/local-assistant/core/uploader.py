"""
云端上传
------------------------------------------------------------------
本地助手把判定后的结构化数据上传到云平台 confirmations 表，
云平台只做人工确认与记账。

认证：用管理员账号密码调用 /v1/signin 换 access_token，
随后带 x-wb-webapp-access-key + Bearer token 写 REST。
账号密码只保存在本机配置文件，不上传。
"""
import hashlib
import json
import requests

DEFAULT_ENDPOINT = 'https://fin-track.app.workbuddy.host'
DEFAULT_KEY = 'wbpk_rNZPVYNgRskLvhsFqZDcuF_ZF4uY1LJk5cAqHEy58ihozUQMlqQS63a'

# 云平台账号体系只认邮箱；admin 是管理员邮箱的别名（与网页端一致）
ADMIN_ALIAS = 'admin'
ADMIN_EMAIL = 'hccontroller@126.com'

# 缺票挂账只针对银行流水（对公）部分：
# - 银行流水有款、未匹配到发票 → 支出「待补票」/ 收入「待开票」
# - 发票侧不做挂账识别：未匹配发票仍按原判定上传到进项/销项组
# 只有银行流水挂账记录写 pending_status，云端自动录单页据此进入「缺票挂账」组。


def pending_status_for_bank(b):
    if b.get('matched') or b.get('is_expense'):
        return None
    hint = str(b.get('direction_hint') or '')
    if any(w in hint for w in ('收', '贷', 'credit', 'Credit', 'in', 'IN')):
        return '待开票'
    return '待补票'


def normalize_items(rows):
    """把发票明细整理成可上传的 JSON 数组（名称/规格/单位/数量/单价/金额）。"""
    out = []
    for r in rows:
        for it in (r.get('items') or []):
            name = str(it.get('name') or '').strip()
            if not name:
                continue
            try:
                qty = abs(float(it.get('qty') or 0))
                price = abs(float(it.get('unit_price') or 0))
                amount = abs(float(it.get('amount') or 0))
            except (TypeError, ValueError):
                continue
            if qty <= 0:
                continue
            out.append({
                'name': name,
                'spec': str(it.get('spec') or '').strip(),
                'unit': str(it.get('unit') or '个').strip() or '个',
                'qty': round(qty, 4),
                'unit_price': round(price, 6),
                'amount': round(amount, 2),
            })
    return out


def bank_pending_no(b):
    """给未匹配流水生成稳定的虚拟单号，用于云端去重和追溯。"""
    raw = '%s|%s|%s' % (b.get('date') or '', b.get('party') or '',
                        abs(float(b.get('amount') or 0)))
    return 'DZ-' + hashlib.md5(raw.encode('utf-8')).hexdigest()[:16].upper()


def normalize_username(u):
    if not u:
        return u
    return ADMIN_EMAIL if u.strip().lower() == ADMIN_ALIAS else u.strip()


class CloudUploader:
    def __init__(self, endpoint=DEFAULT_ENDPOINT, publishable_key=DEFAULT_KEY,
                 username='', password=''):
        self.endpoint = endpoint.rstrip('/')
        self.key = publishable_key
        self.username = normalize_username(username)
        self.password = password
        self.token = None
        self.session = requests.Session()

    @property
    def _headers(self):
        h = {'x-wb-webapp-access-key': self.key, 'Content-Type': 'application/json'}
        if self.token:
            h['Authorization'] = 'Bearer ' + self.token
        return h

    def login(self):
        if not self.username or not self.password:
            raise ValueError('请先配置云平台账号和密码')
        r = self.session.post(self.endpoint + '/.cloud/auth/v1/signin',
                              headers=self._headers,
                              json={'username': self.username, 'password': self.password},
                              timeout=20)
        data = r.json() if r.status_code < 400 else {}
        if r.status_code >= 400 or not data.get('access_token'):
            msg = data.get('error_description') or data.get('message') or ('HTTP ' + str(r.status_code))
            raise RuntimeError('登录失败：' + msg)
        self.token = data['access_token']
        return True

    def _ensure(self):
        if not self.token:
            self.login()

    def upload_batch(self, batch, results, kind, uploaded_no=None):
        """上传一批判定结果到 confirmations。
        返回 (成功条数, 错误信息列表)。
        """
        self._ensure()
        errors = []
        ok = 0
        existing = set(uploaded_no or [])
        existing_map = uploaded_no if isinstance(uploaded_no, dict) else {}

        # 多笔付款/多张票的汇总匹配组：同组合并成一条确认单上传，
        # 金额为合计，备注写明组内票据与流水，避免云端重复建单。
        grouped, plain = {}, []
        for r in results:
            gk = r.get('group_key')
            if gk:
                grouped.setdefault(gk, []).append(r)
            else:
                plain.append(r)

        def _payload(no, party, amount, tax, date, judge, channel, note,
                     pending_status=None, items=None):
            return {'no': no, 'party': party, 'amount': amount, 'tax': tax,
                    'date': date, 'judge': judge, 'channel': channel, 'note': note,
                    'pending_status': pending_status, 'items': items or []}

        payloads = []
        for gk, members in grouped.items():
            amount = round(sum(abs(float(m.get('amount') or 0)) for m in members), 2)
            tax = round(sum(abs(float(m.get('tax_amount') or 0)) for m in members), 2)
            dates = sorted(m.get('date') or '' for m in members if m.get('date'))
            nos = [m.get('invoice_no') or '' for m in members]
            note = '合并记录（%d张）：%s；合计 ¥%.2f' % (len(members), '+'.join(nos), amount)
            detail = members[0].get('match_note') or ''
            payloads.append(_payload(
                gk, members[0].get('party') or '', amount, tax,
                dates[0] if dates else None, '对公', '对公',
                (note + '；' + detail)[:200], items=normalize_items(members)))
        for r in plain:
            # 发票侧不做挂账：未匹配流水的发票仍按进项/销项正常上传
            payloads.append(_payload(
                r.get('invoice_no'), r.get('party') or '',
                abs(r.get('amount') or 0), abs(r.get('tax_amount') or 0),
                r.get('date'), r.get('judge') or '其它', r.get('channel'),
                (r.get('match_note') or '')[:200], items=normalize_items([r])))

        def _backfill_items(no, items):
            """旧确认单已存在时补写明细，避免用户先清空才能看到产品明细。"""
            cid = existing_map.get(no)
            if not cid or not items:
                return
            try:
                self.session.patch(
                    self.endpoint + '/.cloud/database/rest/confirmations',
                    headers=self._headers,
                    params={'id': 'eq.' + str(cid)},
                    json={'items': json.dumps(items, ensure_ascii=False)},
                    timeout=20)
            except Exception:
                pass  # 补写失败不影响本次上传统计

        for p in payloads:
            no = p['no']
            row = {
                'batch': batch,
                'doc_type': kind,  # 进项 / 销项
                'invoice_no': no,
                'party_name': p['party'],
                'amount': p['amount'],
                'tax_amount': p['tax'],
                'invoice_date': p['date'],
                'judge': p['judge'],
                'chosen_channel': p['channel'],
                'status': '待确认',
                'note': p['note'],
                'operator_name': '本地助手',
            }
            if p.get('items'):
                row['items'] = json.dumps(p['items'], ensure_ascii=False)
            if p.get('pending_status'):
                row['pending_status'] = p['pending_status']
            if no and no in existing:
                # 同号发票已存在：已确认的复活为待确认（可重新走确认流程），
                # 仍待确认的只补写明细、不重复新增。
                info = existing_map.get(no) or {}
                if info.get('status') == '已确认' and info.get('id'):
                    patch = dict(row)
                    patch.pop('doc_type', None)  # 分组字段保持不变
                    if self._revive_confirmed(info['id'], patch):
                        ok += 1
                    else:
                        _backfill_items(no, p['items'])
                else:
                    _backfill_items(no, p['items'])
                continue
            try:
                resp = self.session.post(
                    self.endpoint + '/.cloud/database/rest/confirmations',
                    headers=self._headers, json=row, timeout=20)
                if resp.status_code >= 400:
                    errors.append('%s: %s' % (no, resp.text[:120]))
                else:
                    ok += 1
                    existing.add(no)
            except Exception as e:
                errors.append('%s: %s' % (no, e))
        return ok, errors

    def _revive_confirmed(self, cid, patch):
        """把已确认的历史确认单复活为待确认，并刷新本次上传的字段与明细。"""
        try:
            resp = self.session.patch(
                self.endpoint + '/.cloud/database/rest/confirmations',
                headers=self._headers,
                params={'id': 'eq.' + str(cid)},
                json=patch, timeout=20)
            return resp.status_code < 400
        except Exception:
            return False

    def upload_unmatched_bank(self, batch, bank_rows, uploaded_no=None):
        """把未匹配发票的银行流水单独上传为缺票挂账确认单。

        支出流水 → 待补票（款已付、票未到）
        收入流水 → 待开票（款已收、票未开）
        费用流水/已匹配流水不上传。虚拟单号保证重复上传不会新增记录。
        返回 (成功条数, 错误信息列表)。
        """
        self._ensure()
        errors = []
        ok = 0
        existing = set(uploaded_no or [])
        existing_map = uploaded_no if isinstance(uploaded_no, dict) else {}
        for b in bank_rows:
            pend = pending_status_for_bank(b)
            if not pend:
                continue
            no = bank_pending_no(b)
            row = {
                'batch': batch,
                'doc_type': '挂账',
                'invoice_no': no,
                'party_name': b.get('party') or '',
                'amount': abs(b.get('amount') or 0),
                'tax_amount': 0,
                'invoice_date': b.get('date'),
                'judge': '对公',
                'chosen_channel': '对公',
                'pending_status': pend,
                'status': '待确认',
                'note': ('银行流水未匹配发票，本地识别为%s；' % pend +
                         str(b.get('summary') or '') + ' ' + (b.get('file') or ''))[:200],
                'operator_name': '本地助手',
            }
            if no in existing:
                info = existing_map.get(no) or {}
                # 已确认的挂账单复活为待确认；仍待确认的跳过
                if info.get('status') == '已确认' and info.get('id'):
                    patch = dict(row)
                    patch.pop('doc_type', None)
                    if self._revive_confirmed(info['id'], patch):
                        ok += 1
                continue
            try:
                resp = self.session.post(
                    self.endpoint + '/.cloud/database/rest/confirmations',
                    headers=self._headers, json=row, timeout=20)
                if resp.status_code >= 400:
                    errors.append('%s: %s' % (no, resp.text[:120]))
                else:
                    ok += 1
                    existing.add(no)
            except Exception as e:
                errors.append('%s: %s' % (no, e))
        return ok, errors

    def upload_expenses(self, batch, expenses):
        """上传识别出的费用项到 confirmations（doc_type=费用）。
        返回 (成功条数, 错误信息列表)。
        """
        self._ensure()
        errors = []
        ok = 0
        for e in expenses:
            row = {
                'batch': batch,
                'doc_type': '费用',
                'invoice_no': None,
                'party_name': e.get('party') or e.get('summary') or '',
                'amount': abs(e.get('amount') or 0),
                'tax_amount': 0,
                'invoice_date': e.get('date'),
                'judge': e.get('channel') or '对公',
                'chosen_channel': e.get('channel') or '对公',
                'expense_category': e.get('category') or '其它成本',
                'status': '待确认',
                'note': (e.get('note') or '')[:200],
                'operator_name': '本地助手',
            }
            try:
                resp = self.session.post(
                    self.endpoint + '/.cloud/database/rest/confirmations',
                    headers=self._headers, json=row, timeout=20)
                if resp.status_code >= 400:
                    errors.append('%s: %s' % (e.get('expense_key'), resp.text[:120]))
                else:
                    ok += 1
            except Exception as ex:
                errors.append('%s: %s' % (e.get('expense_key'), ex))
        return ok, errors

    def existing_invoice_nos(self):
        """读取已上传的发票号码 → {id, status}，用于去重、明细补写与已确认单复活。"""
        self._ensure()
        try:
            r = self.session.get(self.endpoint + '/.cloud/database/rest/confirmations',
                                 headers=self._headers,
                                 params={'select': 'id,invoice_no,status', 'limit': '1000'}, timeout=20)
            if r.status_code >= 400:
                return {}
            out = {}
            for x in r.json():
                no = x.get('invoice_no')
                if no:
                    out[no] = {'id': x.get('id'), 'status': x.get('status') or ''}
            return out
        except Exception:
            return {}

"""
本地助手 HTTP 服务
------------------------------------------------------------------
双击 exe 后在本机启动一个小型 HTTP 服务，并自动打开浏览器。
前端界面（web/）通过 API 调用核心模块，完成：扫描、解析、对账、
归档、上传、打印。所有数据只在本机处理，只有上传时才连接云端。
"""
import os
import json
import sys
import webbrowser
import threading
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse

from . import invoice, bank, matcher, archiver, printer, uploader, expense_rules
from .store import Store
from .paths import resource_dir, writable_dir

WEB_DIR = os.path.join(resource_dir(), 'web')
DATA_DIR = writable_dir()


class Handler(BaseHTTPRequestHandler):
    store = None

    def log_message(self, fmt, *args):
        pass  # 静默

    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _file(self, path):
        if not os.path.exists(path):
            self.send_error(404)
            return
        ext = os.path.splitext(path)[1].lower()
        mime = {'.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
                '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon'}.get(ext, 'application/octet-stream')
        with open(path, 'rb') as f:
            body = f.read()
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        p = urlparse(self.path).path
        if p in ('/', '/index.html'):
            return self._file(os.path.join(WEB_DIR, 'index.html'))
        if p.startswith('/static/'):
            # p 形如 /static/style.css → web/static/style.css
            return self._file(os.path.join(WEB_DIR, p.lstrip('/')))
        if p == '/api/config':
            return self._json(self.store.config)
        if p == '/api/results':
            sc = self.store.state.get('scan', {})
            return self._json({'进项': sc.get('进项', []), '销项': sc.get('销项', []),
                               '费用': sc.get('费用', []),
                               '银行流水': sc.get('银行流水', []),
                               '银行诊断': sc.get('银行诊断', []),
                               '红字过滤': sc.get('红字过滤', []),
                               '合并匹配': sc.get('合并匹配', [])})
        if p == '/api/state':
            return self._json({'lastScan': self.store.state.get('lastScan'),
                               'history': self.store.state.get('history', [])[:20]})
        if p == '/api/printers':
            return self._json({'printers': printer.list_printers(),
                               'sumatra': printer.find_sumatra(self.store.config.get('sumatraDir', ''))})
        self.send_error(404)

    def do_POST(self):
        p = urlparse(self.path).path
        length = int(self.headers.get('Content-Length', 0))
        try:
            data = json.loads(self.rfile.read(length) or b'{}')
        except Exception:
            return self._json({'ok': False, 'error': '请求格式错误'}, 400)

        try:
            if p == '/api/config':
                self.store.config.update(data)
                self.store.save()
                return self._json({'ok': True})

            elif p == '/api/scan':
                directory = data.get('directory') or self.store.config.get('directory')
                if not directory or not os.path.isdir(directory):
                    return self._json({'ok': False, 'error': '目录不存在：' + str(directory)})
                own = self.store.config.get('ownCompany', invoice.DEFAULT_OWN_COMPANY)
                jin_dir = os.path.join(directory, '进项票')
                chu_dir = os.path.join(directory, '销项票')
                if os.path.isdir(jin_dir) and os.path.isdir(chu_dir):
                    # 标准结构：进项票/ 销项票/ 两个子目录
                    invs_jin = invoice.scan_invoice_dir(jin_dir, own)
                    invs_chu = invoice.scan_invoice_dir(chu_dir, own)
                else:
                    # 平铺结构：所有发票放一起，按购销方自动分类
                    all_invs = invoice.scan_invoice_dir(directory, own)
                    invs_jin, invs_chu = [], []
                    for iv in all_invs:
                        d = invoice.classify_direction(iv, own)
                        if d == '进项':
                            invs_jin.append(iv)
                        elif d == '销项':
                            invs_chu.append(iv)
                        # 判断不了的跳过，界面上提示

                # 红字发票与其红冲的蓝字发票成对过滤：不显示、不上传、不归档
                invs_jin, invs_chu, red_removed = invoice.filter_red_pairs(invs_jin, invs_chu)

                bank_files = bank.find_bank_files(directory)
                mp = self.store.config.get('bankMapping')
                bank_rows = []
                bank_diag = []
                for bf in bank_files:
                    info = bank.inspect_file(bf) if not mp else None
                    try:
                        rows = bank.parse_bank_file(bf, mp)
                        bank_rows += rows
                        if info is None:
                            info = {'file': os.path.basename(bf), 'headers': [],
                                    'mapping': mp, 'rows': 0, 'error': None}
                        info['parsed'] = len(rows)
                        info['samples'] = rows[:3]
                    except Exception as e:
                        if info is None:
                            info = {'file': os.path.basename(bf), 'headers': [],
                                    'mapping': mp, 'rows': 0, 'error': str(e)}
                        else:
                            info['error'] = str(e)
                    bank_diag.append(info)

                # 银行流水 PDF（扫描件走 OCR / 文本层直读）
                from . import pdf_bank
                pdf_files = bank.find_bank_pdfs(directory)
                pdf_cache = self.store.state.setdefault('pdfBankCache', {})
                engine = None
                for pf in pdf_files:
                    key = pf + '|' + str(int(os.path.getmtime(pf)))
                    cached = pdf_cache.get(key)
                    if cached is not None:
                        rows, diag = cached.get('rows', []), dict(cached.get('diag', {}))
                        diag['cached'] = True
                    else:
                        try:
                            if engine is None:
                                engine = pdf_bank._ocr_engine()
                            rows, diag = pdf_bank.extract_pdf_rows(pf, engine=engine)
                            pdf_cache[key] = {'rows': rows, 'diag': diag}
                            # 只保留最近 20 个缓存
                            if len(pdf_cache) > 20:
                                first = next(iter(pdf_cache))
                                pdf_cache.pop(first, None)
                        except Exception as e:
                            rows, diag = [], {'file': os.path.basename(pf),
                                              'type': 'PDF', 'parsed': 0, 'reason': str(e)}
                    bank_rows += rows
                    diag['file'] = os.path.basename(pf)
                    diag['samples'] = rows[:3]
                    bank_diag.append(diag)

                # 先识别费用流水并打标，避免费用（如小额手续费）被误匹配成发票付款
                expense_rules.mark_expense_rows(bank_rows)
                # 进项和销项共用同一批流水：共享已占用集合，且销项那次不重置标记，
                # 否则进项匹配好的流水会被第二次调用清空，界面误显示「未匹配」
                used_bank = set()
                j1 = matcher.match_invoices(invs_jin, bank_rows, used=used_bank)
                j2 = matcher.match_invoices(invs_chu, bank_rows, used=used_bank,
                                            reset_marks=False)
                # 逐条匹配后补充汇总匹配：多笔付款→一张票、一笔付款→多张票、多对多
                g1 = matcher.match_groups(j1, bank_rows, used=used_bank)
                g2 = matcher.match_groups(j2, bank_rows, used=used_bank)
                groups = g1 + g2
                expenses = expense_rules.recognize_expenses(bank_rows)
                self.store.state['scan'] = {
                    '进项': j1, '销项': j2, '费用': expenses,
                    '银行流水': bank_rows, '银行诊断': bank_diag,
                    '红字过滤': red_removed, '合并匹配': groups,
                }
                self.store.state['lastScan'] = {
                    'time': __import__('datetime').datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
                    '进项': len(j1), '销项': len(j2), '流水': len(bank_rows),
                    '费用': len(expenses),
                    'bankFiles': [os.path.basename(x) for x in bank_files]
                }
                self.store.save()
                return self._json({'ok': True, 'summary': {
                    '进项': matcher.summarize(j1), '销项': matcher.summarize(j2),
                    '费用': expense_rules.summarize(expenses),
                    '红字过滤': len(red_removed)},
                    'lastScan': self.store.state['lastScan'],
                    'bankFiles': [os.path.basename(x) for x in bank_files],
                    'bankRows': len(bank_rows),
                    'bankDiag': bank_diag,
                    'redRemoved': red_removed})

            elif p == '/api/set-judge':
                # 人工修改发票判定渠道（现金/微信/淘宝/对公）
                kind = data.get('kind')  # 进项 / 销项 / 费用
                key = data.get('key')    # invoice_no 或 expense_key
                value = data.get('value')
                if value not in ('现金', '微信', '淘宝', '对公'):
                    return self._json({'ok': False, 'error': '渠道值无效'}, 400)
                sc = self.store.state.get('scan', {})
                row = None
                if kind in ('进项', '销项'):
                    row = next((x for x in sc.get(kind, []) if x.get('invoice_no') == key), None)
                elif kind == '费用':
                    row = next((x for x in sc.get('费用', []) if x.get('expense_key') == key), None)
                if not row:
                    return self._json({'ok': False, 'error': '未找到对应记录'}, 404)
                row['judge'] = value
                row['channel'] = value
                if kind == '费用':
                    row['manual_channel'] = True
                    for b in sc.get('银行流水', []):
                        if b.get('expense_key') == key:
                            b['judge'] = value
                            b['channel'] = value
                else:
                    row['manual_judge'] = True
                    row['match_note'] = (row.get('match_note') or '') + ' [人工改为%s]' % value
                    # 银行流水固定对公，不随发票渠道改动而变
                self.store.save()
                return self._json({'ok': True})

            elif p == '/api/set-expense-category':
                # 人工修改费用类别（五类之一）
                key = data.get('key')
                value = data.get('value')
                if value not in expense_rules.CATEGORIES:
                    return self._json({'ok': False, 'error': '费用类别无效'}, 400)
                row = next((x for x in self.store.state.get('scan', {}).get('费用', [])
                            if x.get('expense_key') == key), None)
                if not row:
                    return self._json({'ok': False, 'error': '未找到对应费用'}, 404)
                row['category'] = value
                row['manual_category'] = True
                for b in self.store.state.get('scan', {}).get('银行流水', []):
                    if b.get('expense_key') == key:
                        b['expense_category'] = value
                self.store.save()
                return self._json({'ok': True})

            elif p == '/api/pick-dir':
                from .dialog import pick_directory
                path = pick_directory(data.get('initial', ''))
                return self._json({'ok': True, 'path': path})

            elif p == '/api/bank-preview':
                directory = data.get('directory') or self.store.config.get('directory')
                files = bank.find_bank_files(directory)
                out = []
                for f in files:
                    try:
                        info = bank.inspect_file(f)
                        out.append(info)
                    except Exception as e:
                        out.append({'file': os.path.basename(f), 'error': str(e)})
                return self._json({'ok': True, 'files': out})

            elif p == '/api/archive':
                results = self.store.state.get('scan', {})
                target = data.get('archiveRoot') or self.store.config.get('archiveRoot')
                if not target:
                    return self._json({'ok': False, 'error': '请先设置归档根目录'})
                mode = self.store.config.get('archiveMode', 'move')
                count = 0
                details = []
                errors = []
                for kind in ('进项', '销项'):
                    for r in results.get(kind, []):
                        if data.get('selected') and r.get('invoice_no') not in data['selected']:
                            continue
                        src = r.get('file') or ''
                        try:
                            archived = archiver.archive_invoice(r, target, kind, mode)
                            if archived:
                                count += 1
                                details.append({
                                    'kind': kind,
                                    'judge': r.get('judge') or '',
                                    'invoice_no': r.get('invoice_no') or '',
                                    'company': r.get('party') or r.get('seller') or r.get('buyer') or '',
                                    'date': r.get('date') or '',
                                    'amount': r.get('amount') or 0,
                                    'source': src,
                                    'dir': os.path.dirname(archived),
                                    'target': archived
                                })
                            else:
                                errors.append({'kind': kind, 'source': src,
                                               'invoice_no': r.get('invoice_no') or '',
                                               'judge': r.get('judge') or '',
                                               'company': r.get('party') or r.get('seller') or r.get('buyer') or '',
                                               'date': r.get('date') or '',
                                               'amount': r.get('amount') or 0,
                                               'error': '源文件不存在或无需归档'})
                        except Exception as e:
                            errors.append({'kind': kind, 'source': src,
                                           'invoice_no': r.get('invoice_no') or '',
                                           'company': r.get('party') or r.get('seller') or r.get('buyer') or '',
                                           'date': r.get('date') or '',
                                           'error': str(e)})
                return self._json({'ok': True, 'count': count, 'details': details, 'errors': errors[:30]})

            elif p == '/api/upload':
                username = self.store.config.get('username', '')
                password = self.store.config.get('password', '')
                up = uploader.CloudUploader(username=username, password=password)
                results = self.store.state.get('scan', {})
                batch = __import__('datetime').datetime.now().strftime('%Y%m%d_%H%M%S')
                total, errs = 0, []
                # 先读云端已有单号：重复上传同一批数据时不再新增确认单
                existing = up.existing_invoice_nos()
                for kind in ('进项', '销项'):
                    rows = results.get(kind, [])
                    if data.get('selected'):
                        rows = [r for r in rows if r.get('invoice_no') in data['selected']]
                    if rows:
                        # 每次登录一次即可
                        ok, e = up.upload_batch(batch, rows, kind, existing)
                        total += ok
                        errs += e
                        pass  # 同一实例复用已登录的 token
                # 费用项一起上传
                expenses = results.get('费用', [])
                if expenses:
                    ok, e = up.upload_expenses(batch, expenses)
                    total += ok
                    errs += e
                # 缺票挂账只对银行流水（对公）识别：
                # 未匹配到发票的流水（款已付/已收但无票）在这里生成挂账单；
                # 发票侧不做挂账，未匹配发票仍按进项/销项正常上传。
                unmatched_banks = [b for b in results.get('银行流水', [])
                                   if not b.get('matched') and not b.get('is_expense')]
                if unmatched_banks:
                    ok, e = up.upload_unmatched_bank(batch, unmatched_banks, existing)
                    total += ok
                    errs += e
                self.store.state.setdefault('history', []).insert(0, {
                    'time': batch, 'count': total, 'errors': len(errs)})
                self.store.save()
                return self._json({'ok': True, 'count': total, 'errors': errs[:10]})

            elif p == '/api/print-status':
                printed = printer.load_printed(DATA_DIR)
                status = {}
                paths = data.get('paths') or []
                for f in paths:
                    if isinstance(f, str):
                        name = os.path.basename(f)
                        status[name] = name in printed
                return self._json({'ok': True, 'printed': status,
                                   'queue': printer.printer_queue_count(data.get('printer') or '')})

            elif p == '/api/print':
                paths = data.get('paths')
                if isinstance(paths, list) and paths:
                    # 归档页直接传归档后的 PDF 绝对路径，无需再按目录收集
                    files = [f for f in paths if isinstance(f, str) and os.path.isfile(f)]
                else:
                    directory = data.get('directory')
                    files = printer.collect_pdfs(directory, recursive=data.get('recursive', False))
                    if data.get('selected'):
                        files = [f for f in files if os.path.basename(f) in data['selected']]
                printed = printer.load_printed(DATA_DIR)
                todo = [f for f in files if os.path.basename(f) not in printed]
                skipped = len(files) - len(todo)
                if data.get('includePrinted'):
                    todo = files
                    skipped = 0
                sumatra = printer.find_sumatra(self.store.config.get('sumatraDir', ''))
                printername = data.get('printer') or ''
                ok, fail = 0, []
                queue_warnings, wait_seconds = [], 0.0
                for f in todo:
                    # 打印前先等队列清空，确保上一份已经从打印队列完成
                    qok, qmsg, qwait = printer.wait_queue_empty(printername)
                    wait_seconds += qwait or 0
                    if qmsg:
                        queue_warnings.append(qmsg)
                    if not qok:
                        fail.append(os.path.basename(f) + ': ' + qmsg)
                        break
                    good, msg = printer.print_pdf(sumatra, printername, f, data.get('copies', 1))
                    if not good:
                        fail.append(os.path.basename(f) + ': ' + msg)
                        continue
                    # 提交后再等任务进入并离开队列，才打印下一份
                    pok, pmsg, pwait = printer.wait_queue_cleared(printername)
                    wait_seconds += pwait or 0
                    if pmsg:
                        queue_warnings.append(pmsg)
                    if not pok:
                        fail.append(os.path.basename(f) + ': ' + pmsg)
                        continue
                    ok += 1
                    printed.add(os.path.basename(f))
                printer.save_printed(DATA_DIR, printed)
                return self._json({'ok': True, 'printed': ok, 'failed': fail[:10],
                                   'total': len(files), 'skipped': skipped,
                                   'sumatra': bool(sumatra),
                                   'queueWarnings': queue_warnings[:5],
                                   'waited': round(wait_seconds, 1)})

            elif p == '/api/print-list':
                directory = data.get('directory')
                files = printer.collect_pdfs(directory, recursive=data.get('recursive', False))
                printed = printer.load_printed(DATA_DIR)
                return self._json({'ok': True, 'files': [
                    {'name': os.path.basename(f), 'path': f, 'printed': os.path.basename(f) in printed}
                    for f in files]})

            else:
                return self._json({'ok': False, 'error': '未知接口'}, 404)

        except Exception as e:
            return self._json({'ok': False, 'error': str(e)}, 500)


def start_server(port=8765, open_browser=True):
    Handler.store = Store(DATA_DIR)
    srv = ThreadingHTTPServer(('127.0.0.1', port), Handler)
    url = 'http://127.0.0.1:%d/' % port
    if open_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    print('本地助手已启动：' + url)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()

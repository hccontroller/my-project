"""
逐张静默打印（A5 纵向、内容居上）
------------------------------------------------------------------
发票原始 PDF 是 210×140mm 横向；打印前先转成 A5(148×210mm) 纵向页面，
按比例缩放后贴到页面顶部，保持发票原排版不变。

Windows 上 PDF 静默打印使用随程序附带的便携版 SumatraPDF：
  SumatraPDF.exe -print-to "打印机名" -silent -print-settings "paper=A5,noscale,Nx" 文件.pdf

打印流程严格逐张：
  1) 读打印机队列，为空才提交当前这一张；
  2) 当前这一张提交后等待任务进入并离开队列；
  3) 队列为空后才打印下一张。
SumatraPDF 命令行会阻塞到假脱机完成，避免一次性把多份任务丢给打印机。

已打印记录保存在本地 JSON，避免重复打印。
"""
import os
import sys
import json
import glob
import time
import shutil
import tempfile
import subprocess

from pypdf import PdfReader, PdfWriter, PageObject, Transformation

STATE_FILE = 'printed.json'
QUEUE_POLL_SEC = 0.5
QUEUE_GRACE_SEC = 3.0
QUEUE_TIMEOUT_SEC = 180

# A5 纵向 148×210mm，内容贴顶部，左右与顶部留 3mm
A5_WIDTH_MM = 148.0
A5_HEIGHT_MM = 210.0
PRINT_MARGIN_MM = 3.0
MM_TO_PT = 72.0 / 25.4


def bundled_sumatra():
    """返回随程序附带的便携版 SumatraPDF 路径（源目录 / exe 同目录 / 解包目录）。"""
    candidates = []
    try:
        from .paths import resource_dir
        res = resource_dir()
        candidates += [os.path.join(res, 'tools', 'SumatraPDF.exe'),
                       os.path.join(res, 'SumatraPDF.exe')]
    except Exception:
        pass
    if getattr(sys, 'frozen', False):
        candidates.append(os.path.join(os.path.dirname(sys.executable), 'SumatraPDF.exe'))
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    candidates.append(os.path.join(here, 'tools', 'SumatraPDF.exe'))
    for c in candidates:
        if c and os.path.exists(c):
            return c
    return None


def find_sumatra(extra_dir=None):
    candidates = []
    if extra_dir:
        candidates.append(os.path.join(extra_dir, 'SumatraPDF.exe'))
    bundled = bundled_sumatra()
    if bundled:
        candidates.append(bundled)
    # 常见安装位置
    for p in [r'C:\Program Files\SumatraPDF\SumatraPDF.exe',
              r'C:\Program Files (x86)\SumatraPDF\SumatraPDF.exe']:
        candidates.append(p)
    # PATH 中查找
    for path_dir in os.environ.get('PATH', '').split(os.pathsep):
        candidates.append(os.path.join(path_dir, 'SumatraPDF.exe'))
    for c in candidates:
        if c and os.path.exists(c):
            return c
    return None


def _run_ps(command, timeout=20):
    """执行 PowerShell，按 UTF-8 安全解码（中文打印机名不会乱码/抛异常）。"""
    try:
        out = subprocess.run(['powershell', '-NoProfile', '-Command', command],
                             capture_output=True, timeout=timeout)
        return out.stdout.decode('utf-8', errors='replace')
    except Exception:
        return ''


def list_printers():
    """列出本机打印机名称。"""
    cmd = ("[Console]::OutputEncoding=[Text.UTF8Encoding]::new(); "
           "Get-Printer | Select-Object -ExpandProperty Name")
    return [x.strip() for x in _run_ps(cmd, 20).splitlines() if x.strip()]


def load_printed(config_dir):
    path = os.path.join(config_dir, STATE_FILE)
    try:
        with open(path, encoding='utf-8') as f:
            return set(json.load(f))
    except Exception:
        return set()


def save_printed(config_dir, printed):
    path = os.path.join(config_dir, STATE_FILE)
    try:
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(sorted(printed), f, ensure_ascii=False, indent=2)
    except Exception:
        pass


def collect_pdfs(directory, recursive=False):
    pattern = os.path.join(directory, '**', '*.pdf') if recursive else os.path.join(directory, '*.pdf')
    return sorted(glob.glob(pattern, recursive=recursive))


def prepare_a5_portrait(src_path, work_dir=None):
    """把发票 PDF 转成 A5 纵向、内容按比例缩放并贴顶部，返回临时 PDF 路径。

    原发票是 210×140mm 横向版式：保持原排版，只做缩放与位置调整。
    临时文件与原文件同名，便于已打印记录按文件名保持一致。
    """
    reader = PdfReader(src_path)
    writer = PdfWriter()
    page_w = A5_WIDTH_MM * MM_TO_PT
    page_h = A5_HEIGHT_MM * MM_TO_PT
    margin = PRINT_MARGIN_MM * MM_TO_PT
    for page in reader.pages:
        sw = float(page.mediabox.width)
        sh = float(page.mediabox.height)
        rot = int(page.get('/Rotate', 0) or 0) % 360
        if rot in (90, 270):
            sw, sh = sh, sw
        scale = min((page_w - 2 * margin) / sw, (page_h - 2 * margin) / sh)
        nw, nh = sw * scale, sh * scale
        x = (page_w - nw) / 2.0
        y = page_h - margin - nh  # 从底部坐标算，贴顶部
        blank = PageObject.create_blank_page(width=page_w, height=page_h)
        blank.merge_transformed_page(page, Transformation().scale(scale).translate(x, y))
        writer.add_page(blank)
    if not work_dir:
        work_dir = tempfile.mkdtemp(prefix='jxca-a5print-')
    os.makedirs(work_dir, exist_ok=True)
    out = os.path.join(work_dir, os.path.basename(src_path))
    with open(out, 'wb') as f:
        writer.write(f)
    return out


def print_pdf(sumatra, printer, pdf_path, copies=1):
    """按 A5 纵向居上版式静默打印单个 PDF，返回 (成功, 信息)。"""
    tmp_dir = None
    target = pdf_path
    try:
        tmp_dir = tempfile.mkdtemp(prefix='jxca-a5print-')
        target = prepare_a5_portrait(pdf_path, tmp_dir)
    except Exception:
        # 转换失败时仍尽量打印原 PDF（由打印机按原版式处理）
        if tmp_dir and os.path.isdir(tmp_dir):
            shutil.rmtree(tmp_dir, ignore_errors=True)
        tmp_dir = None
        target = pdf_path
    try:
        if not sumatra or not os.path.exists(sumatra):
            # 兜底：系统默认程序（会弹窗，且异步提交）
            try:
                os.startfile(target, 'print')
                return True, '已提交系统打印（非静默）'
            except Exception as e:
                return False, str(e)
        settings = ['paper=A5', 'noscale', '%dx' % max(1, int(copies or 1))]
        args = [sumatra, '-print-to', printer, '-silent',
                '-print-settings', ','.join(settings), target]
        r = subprocess.run(args, capture_output=True, timeout=120)
        if r.returncode == 0:
            return True, 'ok'
        msg = r.stderr.decode('utf-8', errors='replace') or r.stdout.decode('utf-8', errors='replace')
        return False, msg[:200] or '打印失败'
    except Exception as e:
        return False, str(e)
    finally:
        # SumatraPDF 命令行是阻塞的，返回时假脱机已完成，可安全清理临时文件
        if tmp_dir and os.path.isdir(tmp_dir):
            shutil.rmtree(tmp_dir, ignore_errors=True)


def _ps_quote(value):
    return "'" + str(value or '').replace("'", "''") + "'"


def default_printer_name():
    """读取 Windows 默认打印机名称；失败时返回空串。"""
    cmd = ("[Console]::OutputEncoding=[Text.UTF8Encoding]::new(); "
           "$ErrorActionPreference='Stop'; "
           "try { $p = Get-CimInstance Win32_Printer | Where-Object { $_.Default -eq $true } | "
           "Select-Object -First 1 -ExpandProperty Name } "
           "catch { $p = Get-WmiObject Win32_Printer | Where-Object { $_.Default -eq $true } | "
           "Select-Object -First 1 -ExpandProperty Name }; "
           "if ($p) { Write-Output $p }")
    for line in _run_ps(cmd, 10).splitlines():
        if line.strip():
            return line.strip()
    return ''


def printer_queue_count(printer=None):
    """读取指定打印机（留空=默认打印机）当前打印队列任务数；不可读取时返回 None。"""
    name = printer or default_printer_name()
    if not name:
        return 0
    cmd = ("[Console]::OutputEncoding=[Text.UTF8Encoding]::new(); "
           "$ErrorActionPreference='Stop'; $p = " + _ps_quote(name) + "; "
           "try { @(Get-PrintJob -PrinterName $p -ErrorAction Stop).Count } "
           "catch { Write-Output (-1) }")
    for line in _run_ps(cmd, 10).splitlines():
        s = line.strip()
        if s.lstrip('-').isdigit():
            n = int(s)
            return n if n >= 0 else None
    return None


def wait_queue_empty(printer=None, timeout=QUEUE_TIMEOUT_SEC, poll=QUEUE_POLL_SEC):
    """打印前等待队列清空，返回 (是否继续, 提示, 等待秒数)。"""
    waited = 0.0
    while True:
        n = printer_queue_count(printer)
        if n is None:
            return True, '打印队列不可读取，已跳过队列等待', waited
        if n == 0:
            return True, '', waited
        if waited >= timeout:
            return False, '等待打印队列清空超时（剩余 %d 项）' % n, waited
        time.sleep(poll)
        waited += poll


def wait_queue_cleared(printer=None, grace=QUEUE_GRACE_SEC,
                       timeout=QUEUE_TIMEOUT_SEC, poll=QUEUE_POLL_SEC):
    """提交打印后等待任务真正进入并离开队列，返回 (是否继续, 提示, 等待秒数)。"""
    deadline = time.monotonic() + grace
    seen = False
    while time.monotonic() < deadline:
        n = printer_queue_count(printer)
        if n is None:
            return True, '打印队列不可读取，未等待队列清空', 0
        if n > 0:
            seen = True
            break
        time.sleep(poll)
    if not seen:
        return True, '', grace
    waited = 0.0
    while True:
        n = printer_queue_count(printer)
        if n is None:
            return True, '打印队列不可读取，未等待队列清空', waited
        if n == 0:
            return True, '', waited
        if waited >= timeout:
            return False, '等待打印队列清空超时（剩余 %d 项）' % n, waited
        time.sleep(poll)
        waited += poll

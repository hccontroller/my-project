"""
路径处理：兼容「源码运行」与「PyInstaller 打包后运行」
------------------------------------------------------------------
打包成 exe 后：
- 只读资源（web/ 目录）被解压到临时目录 sys._MEIPASS
- 可写数据（配置、已打印记录）必须放在 exe 所在目录，否则重启即丢失
"""
import os
import sys


def is_frozen():
    return getattr(sys, 'frozen', False)


def base_dir():
    """程序根目录：源码时是项目目录，打包时是 exe 所在目录。"""
    if is_frozen():
        return os.path.dirname(os.path.abspath(sys.executable))
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def resource_dir():
    """只读资源目录（web）。"""
    if is_frozen():
        return getattr(sys, '_MEIPASS', base_dir())
    return base_dir()


def writable_dir():
    """可写数据目录：exe 同目录下的 .assistant 文件夹。"""
    d = os.path.join(base_dir(), '.assistant')
    try:
        os.makedirs(d, exist_ok=True)
        return d
    except Exception:
        # exe 放在只读目录（如 Program Files）时，退回用户目录
        d = os.path.join(os.path.expanduser('~'), '.jxc_assistant')
        os.makedirs(d, exist_ok=True)
        return d

"""
原生目录选择对话框
------------------------------------------------------------------
浏览器出于安全限制无法读取本地路径，所以「浏览」按钮调用 Windows
系统自带的目录选择 API（SHBrowseForFolder）弹窗，让用户像普通桌面
软件一样选目录。

纯 ctypes 实现，不依赖第三方库，打包进 exe 后可直接用。
"""
import os
import ctypes
from ctypes import wintypes


class BROWSEINFOW(ctypes.Structure):
    _fields_ = [
        ('hwndOwner', wintypes.HWND),
        ('pidlRoot', ctypes.c_void_p),
        ('pszDisplayName', ctypes.c_wchar_p),
        ('lpszTitle', ctypes.c_wchar_p),
        ('ulFlags', wintypes.UINT),
        ('lpfn', ctypes.c_void_p),
        ('lParam', wintypes.LPARAM),
        ('iImage', ctypes.c_int),
    ]


# Browse 回调类型：设置初始目录
BFFCALLBACK = ctypes.WINFUNCTYPE(wintypes.LPARAM, wintypes.HWND,
                                 wintypes.UINT, wintypes.LPARAM, wintypes.LPARAM)

BIF_RETURNONLYFSDIRS = 0x00000001
BIF_NEWDIALOGSTYLE = 0x00000040
BFFM_INITIALIZED = 1
BFFM_SETSELECTIONW = 0x0467


def _setup_prototypes():
    # 必须显式声明 restype/argtypes：默认 int 会截断 64 位指针导致崩溃
    sh = ctypes.windll.shell32
    sh.SHBrowseForFolderW.argtypes = [ctypes.POINTER(BROWSEINFOW)]
    sh.SHBrowseForFolderW.restype = ctypes.c_void_p
    sh.SHGetPathFromIDListW.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p]
    sh.SHGetPathFromIDListW.restype = wintypes.BOOL


_setup_prototypes()


def pick_directory(initial=''):
    """弹出系统目录选择框；返回选中路径，用户取消或失败返回空串。"""
    if os.name != 'nt':
        return ''
    pidl = None
    com_inited = False
    try:
        shell32 = ctypes.windll.shell32
        ole32 = ctypes.windll.ole32
        ole32.CoInitialize(None)
        com_inited = True

        display = ctypes.create_unicode_buffer(260)
        bi = BROWSEINFOW()
        # 归属前台窗口，确保对话框弹在浏览器前面而不是被挡住
        bi.hwndOwner = ctypes.windll.user32.GetForegroundWindow()
        bi.pidlRoot = None
        bi.pszDisplayName = ctypes.cast(display, ctypes.c_wchar_p)
        bi.lpszTitle = '请选择目录'
        bi.ulFlags = BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE
        bi.iImage = 0
        bi.lParam = 0
        bi.lpfn = None

        # 用回调把初始目录定位过去
        init = str(initial or '')
        if init and os.path.isdir(init):
            def on_init(hwnd, msg, lp, data):
                if msg == BFFM_INITIALIZED:
                    ctypes.windll.user32.SendMessageW(
                        hwnd, BFFM_SETSELECTIONW, 1, ctypes.c_wchar_p(init))
                return 0
            cb = BFFCALLBACK(on_init)
            bi.lpfn = ctypes.cast(cb, ctypes.c_void_p)
            bi.lParam = 0
            holder = cb  # 防止回调被垃圾回收
        else:
            holder = None

        pidl = shell32.SHBrowseForFolderW(ctypes.byref(bi))
        if not pidl:
            return ''
        path = ctypes.create_unicode_buffer(1024)
        if shell32.SHGetPathFromIDListW(pidl, path):
            return path.value
        return ''
    except Exception:
        return ''
    finally:
        if pidl:
            try:
                ctypes.windll.ole32.CoTaskMemFree(pidl)
            except Exception:
                pass
        if com_inited:
            try:
                ctypes.windll.ole32.CoUninitialize()
            except Exception:
                pass

"""
进销存本地助手 · 程序入口
------------------------------------------------------------------
双击 exe 后：启动本机 HTTP 服务 → 自动打开浏览器进入操作界面。
关闭方式：任务栏右下角托盘图标右键退出，或关闭弹出的黑色控制台窗口。
"""
import os
import sys
import socket
import threading
import webbrowser

# 打包后确保能找到 core 包
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from core.paths import writable_dir
from core.server import start_server
import core.uploader as uploader


def pick_port(preferred=8765):
    """端口被占用时自动换一个，避免多开或冲突时启动失败。"""
    for port in [preferred] + list(range(preferred + 1, preferred + 20)):
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            s.bind(('127.0.0.1', port))
            s.close()
            return port
        except OSError:
            s.close()
    return 0


def main():
    # 让上传的云端地址/公钥可通过同目录的 cloud.json 覆盖（便于将来换云）
    cfg = os.path.join(writable_dir(), 'cloud.json')
    if os.path.exists(cfg):
        try:
            import json
            with open(cfg, encoding='utf8') as f:
                c = json.load(f)
            if c.get('endpoint'):
                uploader.DEFAULT_ENDPOINT = c['endpoint'].rstrip('/')
            if c.get('key'):
                uploader.DEFAULT_KEY = c['key']
        except Exception:
            pass

    port = pick_port()
    if not port:
        print('无法找到可用端口，请关闭其它程序后重试')
        sys.exit(1)
    url = 'http://127.0.0.1:%d/' % port
    print('=' * 52)
    print('  进销存本地助手 已启动')
    print('  操作界面：' + url)
    print('  关闭：直接关闭本窗口')
    print('=' * 52)
    threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    start_server(port=port, open_browser=False)


if __name__ == '__main__':
    main()

"""
本地归档
------------------------------------------------------------------
按「进项/销项 × 对公/其它 × 月份」三级目录归档发票 PDF。
归档以本地判定为准；人工在云端改渠道不影响归档（职责不同）。
"""
import os
import shutil
import re
from datetime import datetime


def _month_of(date_str):
    if date_str and re.match(r'\d{4}-\d{2}', date_str):
        return date_str[:7]
    return datetime.now().strftime('%Y-%m')


def archive_invoice(result, root, kind, mode='move'):
    """归档单张发票，返回目标路径。
    kind: '进项' 或 '销项'
    mode: 'move' 移动 / 'copy' 复制
    """
    sub = '对公' if result.get('judge') == '对公' else '其它'
    if result.get('judge') == '异常':
        sub = '异常'
    month = _month_of(result.get('date'))
    target_dir = os.path.join(root, kind, sub, month)
    os.makedirs(target_dir, exist_ok=True)

    src = result.get('file')
    if not src or not os.path.exists(src):
        return None
    name = os.path.basename(src)
    target = os.path.join(target_dir, name)
    # 同名不覆盖：加序号
    if os.path.exists(target) and os.path.abspath(target) != os.path.abspath(src):
        stem, ext = os.path.splitext(name)
        i = 2
        while os.path.exists(os.path.join(target_dir, '%s_%d%s' % (stem, i, ext))):
            i += 1
        target = os.path.join(target_dir, '%s_%d%s' % (stem, i, ext))

    if os.path.abspath(src) != os.path.abspath(target):
        if mode == 'copy':
            shutil.copy2(src, target)
        else:
            shutil.move(src, target)
    return target

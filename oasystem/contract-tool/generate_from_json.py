# -*- coding: utf-8 -*-
"""
从云端「合同管理」模块导出的合同数据 JSON，生成 100% 保真的 .xls 合同。
用法：
  1) 在云端合同管理页点「导出数据（本地保真）」，下载 合同数据_xxx.json
  2) 把该 JSON 放到本目录（contract-tool/）下
  3) 双击「从JSON生成合同.bat」，或在命令行运行：
       python generate_from_json.py "合同数据_xxx.json"
  不传文件名时，自动选择本目录中最新的 合同数据_*.json。

生成后会自动归档客户开票信息与型号单价到本地 customers.db，
并在浏览器打开输出文件夹，方便取走 .xls 正式合同。
"""
import os
import sys
import json
import glob
import datetime

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE)

from contract_generator import load_config, generate_contract  # noqa: E402
from database import init_db, save_customer  # noqa: E402


def pick_json(arg):
    if arg:
        p = arg if os.path.isabs(arg) else os.path.join(BASE, arg)
        if not os.path.isfile(p):
            raise SystemExit('找不到文件：%s' % p)
        return p
    files = glob.glob(os.path.join(BASE, '合同数据_*.json'))
    if not files:
        raise SystemExit(
            '本目录下没有找到「合同数据_*.json」。\n'
            '请先在云端合同管理页点「导出数据（本地保真）」，把下载的 JSON 放到本目录后再运行。'
        )
    return max(files, key=os.path.getmtime)


def main():
    path = pick_json(sys.argv[1] if len(sys.argv) > 1 else None)
    with open(path, 'r', encoding='utf-8') as f:
        data = json.load(f)

    cfg = load_config()
    out_dir = data.get('_output_dir') or cfg.get('defaults', {}).get('output_dir')

    # 生成保真 .xls（走本机 WPS/Excel COM，公章与排版 100% 保留）
    result = generate_contract(data, cfg=cfg, out_dir=out_dir)

    # 归档到本地客户档案库（云端导出的信息同步沉淀到本地）
    try:
        init_db()
        save_customer(data.get('customer'), data.get('buyer') or {}, data.get('items') or [])
        archived = '已归档本地客户档案'
    except Exception as e:  # noqa: BLE001
        archived = '本地归档跳过：%s' % e

    print('=' * 56)
    print('  合同已生成（100% 保真，含公章与原排版）')
    print('  文件：%s' % result['filename'])
    print('  路径：%s' % result['path'])
    print('  合计：%.2f 元 · %d 项产品' % (result['total'], result['item_count']))
    print('  %s' % archived)
    print('=' * 56)

    # 尝试打开输出文件夹
    try:
        if os.path.isdir(os.path.dirname(result['path'])):
            os.startfile(os.path.dirname(result['path']))
    except Exception:
        pass


if __name__ == '__main__':
    main()

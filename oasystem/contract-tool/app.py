# -*- coding: utf-8 -*-
"""合同自动生成系统 —— 本地 Web 服务"""
import os
import uuid
import datetime
import webbrowser
import threading

from flask import Flask, render_template, jsonify, request, send_file

from contract_generator import BASE, load_config, generate_contract
from database import (init_db, list_customers, get_customer, save_customer,
                      lookup_product, suggest_models, get_stats)

app = Flask(__name__, template_folder='web', static_folder='web',
            static_url_path='/static')
# 关闭模板缓存：修改 web/index.html 后刷新页面即可生效，无需重启服务
app.config['TEMPLATES_AUTO_RELOAD'] = True
app.jinja_env.auto_reload = True

# 生成完成的文件登记，下载接口只认这里的 token，避免任意文件读取
DOWNLOADS = {}

# 初始化本地客户档案库（建表，幂等）
init_db()


@app.route('/')
def index():
    return render_template('index.html')


@app.route('/api/init')
def api_init():
    """返回界面初始化所需的配置与默认值"""
    cfg = load_config()
    today = datetime.date.today()
    date_text = '%d年%02d月%02d日' % (today.year, today.month, today.day)
    compact = today.strftime('%Y%m%d')
    prefix = cfg.get('defaults', {}).get('contract_no_prefix', 'HC')

    # 按输出目录中当天已有的同前缀合同数，自动递增 4 位序号
    out_dir = cfg.get('defaults', {}).get('output_dir', '')
    seq = 1
    try:
        if os.path.isdir(out_dir):
            seq += sum(1 for f in os.listdir(out_dir)
                       if f.lower().endswith('.xls') and compact in f)
    except Exception:
        pass
    contract_no = '%s-%s%04d' % (prefix, compact, seq)

    stats = get_stats()
    return jsonify({
        'config': cfg,
        'defaults': {
            'date': date_text,
            'contract_no': contract_no,
            'remark': cfg.get('defaults', {}).get('remark', ''),
            'delivery': cfg.get('defaults', {}).get('delivery', ''),
            'unit': cfg.get('defaults', {}).get('unit', '台'),
            'output_dir': out_dir,
        },
        'stats': stats,
    })


# ---------------------------------------------------------------------------
# 客户档案 / 产品价目接口
# ---------------------------------------------------------------------------
@app.route('/api/customers')
def api_customers():
    """客户名称联想（q 为空时返回全部）"""
    q = request.args.get('q', '').strip()
    return jsonify({'ok': True, 'customers': list_customers(q),
                    'total': get_stats()['customers']})


@app.route('/api/customer')
def api_customer():
    """按客户名称查完整档案：甲方信息 + 历史产品型号"""
    name = request.args.get('name', '').strip()
    c = get_customer(name)
    return jsonify({'ok': c is not None, 'customer': c})


@app.route('/api/customer/save', methods=['POST'])
def api_customer_save():
    """手动保存 / 更新客户档案"""
    try:
        d = request.get_json(force=True, silent=True) or {}
        r = save_customer(d.get('name'), d.get('buyer') or {},
                          d.get('products') or d.get('items') or [])
        return jsonify({'ok': True, 'is_new': not r['existed'],
                        'products': r['products']})
    except ValueError as e:
        return jsonify({'ok': False, 'error': str(e)}), 400
    except Exception as e:            # noqa: BLE001
        return jsonify({'ok': False, 'error': str(e)}), 500


@app.route('/api/product')
def api_product():
    """按型号查单价 / 技术参数（本客户优先，其次全局）"""
    customer = request.args.get('customer', '').strip()
    model = request.args.get('model', '').strip()
    p = lookup_product(customer, model)
    return jsonify({'ok': p is not None, 'product': p})


@app.route('/api/models')
def api_models():
    """型号联想，供明细行自动补全"""
    customer = request.args.get('customer', '').strip()
    q = request.args.get('q', '').strip()
    return jsonify({'ok': True, 'models': suggest_models(customer, q)})


@app.route('/api/stats')
def api_stats():
    return jsonify({'ok': True, **get_stats()})


# ---------------------------------------------------------------------------
# 生成合同
# ---------------------------------------------------------------------------
@app.route('/api/generate', methods=['POST'])
def api_generate():
    try:
        data = request.get_json(force=True, silent=True) or {}
        cfg = load_config()
        out_dir = data.pop('_output_dir', None) or \
            cfg.get('defaults', {}).get('output_dir')
        result = generate_contract(data, cfg=cfg, out_dir=out_dir)

        # 生成成功后自动归档：客户信息 + 本次使用的产品型号/单价/技术参数
        # 归档失败不影响已生成的合同，仅在结果中标注
        try:
            arc = save_customer(data.get('customer'), data.get('buyer') or {},
                                data.get('items') or [])
            result['archive'] = {'saved': True, 'is_new': not arc['existed'],
                                 'products': arc['products']}
        except Exception as ae:      # noqa: BLE001
            result['archive'] = {'saved': False, 'error': str(ae)}

        token = uuid.uuid4().hex
        DOWNLOADS[token] = result['path']
        result['download_url'] = '/api/download?token=' + token
        result['ok'] = True
        return jsonify(result)
    except ValueError as e:
        return jsonify({'ok': False, 'error': str(e)}), 400
    except Exception as e:            # noqa: BLE001
        return jsonify({'ok': False, 'error': '生成失败：%s' % e}), 500


@app.route('/api/download')
def api_download():
    token = request.args.get('token', '')
    path = DOWNLOADS.get(token)
    if not path or not os.path.isfile(path):
        return '文件不存在或已失效', 404
    return send_file(path, as_attachment=True,
                     download_name=os.path.basename(path),
                     mimetype='application/vnd.ms-excel')


@app.route('/api/health')
def api_health():
    return jsonify({'ok': True, 'template': os.path.isfile(
        os.path.join(BASE, 'template', '合同模板.xls')),
        'stats': get_stats()})


def main():
    url = 'http://127.0.0.1:5000'
    stats = get_stats()
    print('=' * 56)
    print('  合同自动生成系统已启动')
    print('  浏览器打开： %s' % url)
    print('  客户档案库： %d 家客户 / %d 个型号' %
          (stats['customers'], stats['products']))
    print('  按 Ctrl+C 可停止服务')
    print('=' * 56)
    if not os.environ.get('CONTRACT_NO_BROWSER'):
        threading.Timer(1.2, lambda: webbrowser.open(url)).start()
    # threaded=False：让 COM 调用始终在同一线程，避免跨线程 apartment 问题
    app.run(host='127.0.0.1', port=5000, debug=False, threaded=False)


if __name__ == '__main__':
    main()

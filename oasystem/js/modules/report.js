/**
 * 销售报表模块
 * - 选择客户（或全部客户），按时间范围 / 结账状态筛选
 * - 统计卡片、月度销售趋势、结账结构、按设备型号汇总、发货明细
 * - 支持导出当前筛选结果为 CSV
 */
(function (global) {
  'use strict';
  const OA = global.OA;

  const state = {
    shipments: [],
    customers: [],
    customer: '',
    period: 'all',      // all | year | last12 | custom
    from: '',
    to: '',
    settled: 'all',     // all | settled | unsettled
    loaded: false
  };

  const icon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><rect x="7" y="10" width="3" height="8" rx="1"/><rect x="12" y="6" width="3" height="12" rx="1"/><rect x="17" y="13" width="3" height="5" rx="1"/></svg>';

  /* ---------- 渲染骨架 ---------- */
  function render() {
    return `
    <div class="module" id="report-module">
      <div class="page-head">
        <div>
          <h1>销售报表</h1>
          <p>按客户统计销售情况：笔数、金额、结账结构、型号分布与趋势</p>
        </div>
        <div class="head-actions">
          <button class="btn btn-ghost" id="btn-export-report">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>
            导出 CSV
          </button>
          <button class="btn btn-ghost btn-sm" id="btn-refresh-report" title="刷新数据">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/></svg>
          </button>
        </div>
      </div>

      <div class="panel report-filter">
        <div class="filter-row">
          <div class="filter-field filter-customer">
            <label>选择客户</label>
            <select class="select" id="report-customer"></select>
          </div>
          <div class="filter-field">
            <label>时间范围</label>
            <div class="segmented" id="report-period">
              <button class="seg active" data-value="all">全部</button>
              <button class="seg" data-value="year">本年</button>
              <button class="seg" data-value="last12">近12月</button>
              <button class="seg" data-value="custom">自定义</button>
            </div>
          </div>
          <div class="filter-field">
            <label>结账状态</label>
            <div class="segmented" id="report-settled">
              <button class="seg active" data-value="all">全部</button>
              <button class="seg" data-value="settled">已结账</button>
              <button class="seg" data-value="unsettled">未结账</button>
            </div>
          </div>
        </div>
        <div class="custom-range" id="custom-range" style="display:none">
          <label>从 <input type="date" class="input" id="report-from"></label>
          <span>至</span>
          <label><input type="date" class="input" id="report-to"></label>
        </div>
      </div>

      <div class="report-subject" id="report-subject">正在加载数据…</div>

      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-icon blue"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/></svg></div>
          <div class="stat-body"><span class="stat-label">发货笔数</span><strong class="stat-value" id="rp-count">0</strong><span class="stat-sub">笔</span></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon amber"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg></div>
          <div class="stat-body"><span class="stat-label">销售总额</span><strong class="stat-value" id="rp-total">¥0.00</strong></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon green"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><path d="M22 4L12 14.01l-3-3"/></svg></div>
          <div class="stat-body"><span class="stat-label">已结账金额</span><strong class="stat-value" id="rp-settled">¥0.00</strong></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon red"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg></div>
          <div class="stat-body"><span class="stat-label">未结账金额</span><strong class="stat-value" id="rp-unsettled">¥0.00</strong></div>
        </div>
      </div>

      <div class="report-grid">
        <div class="panel chart-panel">
          <div class="panel-head"><h2>月度销售趋势</h2><span class="panel-note" id="trend-note">按发货月份统计</span></div>
          <div class="chart-body" id="trend-chart"></div>
        </div>
        <div class="panel chart-panel">
          <div class="panel-head"><h2>结账结构</h2><span class="panel-note">金额占比</span></div>
          <div class="chart-body chart-center" id="settled-chart"></div>
        </div>
      </div>

      <div class="panel report-table-panel">
        <div class="panel-head"><h2>按设备型号汇总</h2><span class="panel-note" id="model-note">共 0 个型号</span></div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>设备型号</th><th class="ta-right">发货笔数</th><th class="ta-right">数量</th><th class="ta-right">平均单价</th><th class="ta-right">销售金额</th><th style="width:180px">占比</th></tr></thead>
            <tbody id="model-body"></tbody>
          </table>
          <div class="empty" id="model-empty" style="display:none"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/></svg><p>暂无数据</p><span>当前筛选条件下没有发货记录</span></div>
        </div>
      </div>

      <div class="panel report-table-panel">
        <div class="panel-head"><h2>发货明细</h2><span class="panel-note" id="detail-note">共 0 条</span></div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>发货日期</th><th>设备型号</th><th class="ta-right">单价</th><th class="ta-right">数量</th><th class="ta-right">总价</th><th>状态</th><th>备注</th></tr></thead>
            <tbody id="detail-body"></tbody>
          </table>
          <div class="empty" id="detail-empty" style="display:none"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/></svg><p>暂无明细</p><span>当前筛选条件下没有发货记录</span></div>
        </div>
      </div>
    </div>`;
  }

  /* ---------- 事件 ---------- */
  function mount(root) {
    OA.$('#report-customer', root).addEventListener('change', function () {
      state.customer = this.value; renderReport();
    });

    OA.$('#report-period', root).addEventListener('click', function (e) {
      const btn = e.target.closest('.seg');
      if (!btn) return;
      OA.$$('.seg', this).forEach(function (s) { s.classList.remove('active'); });
      btn.classList.add('active');
      state.period = btn.dataset.value;
      OA.$('#custom-range', root).style.display = state.period === 'custom' ? '' : 'none';
      renderReport();
    });

    OA.$('#report-settled', root).addEventListener('click', function (e) {
      const btn = e.target.closest('.seg');
      if (!btn) return;
      OA.$$('.seg', this).forEach(function (s) { s.classList.remove('active'); });
      btn.classList.add('active');
      state.settled = btn.dataset.value;
      renderReport();
    });

    OA.$('#report-from', root).addEventListener('change', function () { state.from = this.value; renderReport(); });
    OA.$('#report-to', root).addEventListener('change', function () { state.to = this.value; renderReport(); });

    OA.$('#btn-refresh-report', root).addEventListener('click', loadAll);
    OA.$('#btn-export-report', root).addEventListener('click', exportReport);

    loadAll();
  }

  function loadAll() {
    cloud.database.from('shipments').select('*').order('ship_date', { ascending: false }).order('created_at', { ascending: false }).then(function (res) {
      if (res.error) throw res.error;
      state.shipments = res.data || [];
      state.customers = Array.from(new Set(state.shipments.map(function (s) { return s.customer_name; }).filter(Boolean))).sort();
      state.loaded = true;
      buildCustomerOptions();
      renderReport();
    }).catch(function (error) {
      state.loaded = false;
      OA.toast('加载报表数据失败：' + OA.dbError(error), 'error');
      OA.$('#report-subject').textContent = '数据加载失败，请点击刷新重试';
    });
  }

  function buildCustomerOptions() {
    const el = OA.$('#report-customer');
    if (!el) return;
    const prev = state.customer;
    el.innerHTML = '<option value="">全部客户</option>' + state.customers.map(function (c) {
      return '<option value="' + OA.esc(c) + '">' + OA.esc(c) + '</option>';
    }).join('');
    if (prev && state.customers.indexOf(prev) !== -1) el.value = prev;
    else if (state.customers.length) { el.value = state.customers[0]; state.customer = state.customers[0]; }
    else { el.value = ''; state.customer = ''; }
    if (state.customer) {
      const own = new Set(state.shipments.filter(function (s) { return s.customer_name === state.customer; }).map(dateKey)).size;
      el.options[el.selectedIndex].textContent = state.customer + '（' + own + ' 笔）';
    }
  }

  /* ---------- 筛选 ---------- */
  function dateRange() {
    const now = new Date();
    const fmt = function (d) {
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    };
    if (state.period === 'year') return { from: now.getFullYear() + '-01-01', to: fmt(now) };
    if (state.period === 'last12') {
      const from = new Date(now.getFullYear(), now.getMonth() - 11, 1);
      return { from: fmt(from), to: fmt(now) };
    }
    if (state.period === 'custom') return { from: state.from || '', to: state.to || '' };
    return { from: '', to: '' };
  }

  function filtered() {
    const range = dateRange();
    return state.shipments.filter(function (s) {
      if (state.customer && s.customer_name !== state.customer) return false;
      if (state.settled === 'settled' && !s.settled) return false;
      if (state.settled === 'unsettled' && s.settled) return false;
      const d = String(s.ship_date || '').slice(0, 10);
      if (range.from && d < range.from) return false;
      if (range.to && d > range.to) return false;
      return true;
    });
  }

  /* ---------- 分组：同一客户 + 同一销售日期算一笔 ---------- */
  function dateKey(s) {
    return String(s.ship_date || s.created_at || '').slice(0, 10) || '-';
  }

  function groupKey(s) {
    return (s.customer_name || '') + '|' + dateKey(s);
  }

  function groupRows(rows) {
    const map = {};
    const order = [];
    rows.forEach(function (s) {
      const k = groupKey(s);
      if (!map[k]) { map[k] = []; order.push(k); }
      map[k].push(s);
    });
    return order.map(function (k) {
      const list = map[k];
      return { key: k, date: dateKey(list[0]), rows: list };
    });
  }

  /* ---------- 报表渲染 ---------- */
  function renderReport() {
    if (!state.loaded) return;
    const rows = filtered();
    const groups = groupRows(rows);
    const total = sum(rows.map(function (s) { return s.total_price; }));
    const settledRows = rows.filter(function (s) { return s.settled; });
    const unsettledRows = rows.filter(function (s) { return !s.settled; });
    const settledAmt = sum(settledRows.map(function (s) { return s.total_price; }));
    const unsettledAmt = sum(unsettledRows.map(function (s) { return s.total_price; }));

    // 标题
    const periodLabel = { all: '全部时间', year: '本年', last12: '近 12 个月', custom: '自定义时间' }[state.period];
    const settledLabel = { all: '全部状态', settled: '已结账', unsettled: '未结账' }[state.settled];
    OA.$('#report-subject').innerHTML = '<strong>' + (state.customer ? OA.esc(state.customer) : '全部客户') + '</strong> · ' +
      OA.esc(periodLabel) + ' · ' + OA.esc(settledLabel) + '　<span>共 ' + groups.length + ' 笔' +
      (rows.length !== groups.length ? '（' + rows.length + ' 项明细）' : '') + '</span>';

    OA.$('#rp-count').textContent = groups.length;
    OA.$('#rp-total').textContent = OA.money(total);
    OA.$('#rp-settled').textContent = OA.money(settledAmt);
    OA.$('#rp-unsettled').textContent = OA.money(unsettledAmt);

    renderTrend(rows);
    renderSettledChart(settledAmt, unsettledAmt);
    renderModels(rows, total);
    renderDetails(rows);

    OA.$('#btn-export-report').disabled = rows.length === 0;
  }

  function sum(arr) {
    return arr.reduce(function (a, v) { return a + Number(v || 0); }, 0);
  }

  function monthKey(s) {
    const d = String(s.ship_date || s.created_at || '').slice(0, 7);
    return /^\d{4}-\d{2}$/.test(d) ? d : '未知';
  }

  function renderTrend(rows) {
    const map = {};
    rows.forEach(function (s) {
      const k = monthKey(s);
      if (!map[k]) map[k] = { amount: 0, keys: {} };
      map[k].amount += Number(s.total_price || 0);
      map[k].keys[groupKey(s)] = true;
    });
    Object.keys(map).forEach(function (k) { map[k].count = Object.keys(map[k].keys).length; });
    const keys = Object.keys(map).filter(function (k) { return k !== '未知'; }).sort();
    if (map['未知']) keys.push('未知');
    const max = Math.max.apply(null, keys.map(function (k) { return map[k].amount; }).concat([0]));
    const el = OA.$('#trend-chart');
    OA.$('#trend-note').textContent = keys.length ? keys.length + ' 个月' : '按发货月份统计';
    if (!keys.length) { el.innerHTML = '<div class="chart-empty">暂无趋势数据</div>'; return; }

    el.innerHTML = '<div class="chart-bars">' + keys.map(function (k) {
      const v = map[k];
      const h = max > 0 ? Math.max(3, Math.round(v.amount / max * 100)) : 3;
      const label = k === '未知' ? '未知' : (Number(k.slice(5)) + '月');
      return '<div class="bar-item" title="' + OA.esc(k) + '：' + OA.money(v.amount) + '，' + v.count + ' 笔">' +
        '<div class="bar-value">' + compactMoney(v.amount) + '</div>' +
        '<div class="bar-track"><div class="bar-fill" style="height:' + h + '%"></div></div>' +
        '<div class="bar-label">' + OA.esc(label) + '</div>' +
        '<div class="bar-year">' + (k === '未知' ? '' : OA.esc(k.slice(0, 4))) + '</div>' +
        '</div>';
    }).join('') + '</div>';
  }

  function compactMoney(v) {
    const n = Number(v || 0);
    if (Math.abs(n) >= 10000) return '¥' + (n / 10000).toFixed(1) + '万';
    return '¥' + Math.round(n).toLocaleString('zh-CN');
  }

  function renderSettledChart(settledAmt, unsettledAmt) {
    const total = settledAmt + unsettledAmt;
    const pct = total > 0 ? settledAmt / total : 0;
    const C = 2 * Math.PI * 46;
    const dash = (pct * C).toFixed(2) + ' ' + C.toFixed(2);
    OA.$('#settled-chart').innerHTML =
      '<div class="donut-wrap">' +
        '<svg viewBox="0 0 120 120" class="donut">' +
          '<circle cx="60" cy="60" r="46" fill="none" stroke="#eef1f7" stroke-width="12"/>' +
          (total > 0 ? '<circle cx="60" cy="60" r="46" fill="none" stroke="var(--green)" stroke-width="12" stroke-linecap="round" stroke-dasharray="' + dash + '" transform="rotate(-90 60 60)"/>' : '') +
          '<text x="60" y="57" text-anchor="middle" class="donut-pct">' + Math.round(pct * 100) + '%</text>' +
          '<text x="60" y="72" text-anchor="middle" class="donut-sub">已结账</text>' +
        '</svg>' +
      '</div>' +
      '<div class="donut-legend">' +
        '<div class="legend-item"><span class="legend-dot green"></span><div><span>已结账</span><strong>' + OA.money(settledAmt) + '</strong></div></div>' +
        '<div class="legend-item"><span class="legend-dot amber"></span><div><span>未结账</span><strong>' + OA.money(unsettledAmt) + '</strong></div></div>' +
        '<div class="legend-item total"><span class="legend-dot"></span><div><span>合计</span><strong>' + OA.money(total) + '</strong></div></div>' +
      '</div>';
  }

  function renderModels(rows, total) {
    const map = {};
    rows.forEach(function (s) {
      const k = s.device_model || '（未填型号）';
      if (!map[k]) map[k] = { keys: {}, qty: 0, amount: 0 };
      map[k].keys[groupKey(s)] = true;
      map[k].qty += Number(s.quantity || 0);
      map[k].amount += Number(s.total_price || 0);
    });
    Object.keys(map).forEach(function (k) { map[k].count = Object.keys(map[k].keys).length; });
    const items = Object.keys(map).map(function (k) { return { model: k, data: map[k] }; })
      .sort(function (a, b) { return b.data.amount - a.data.amount; });
    OA.$('#model-note').textContent = '共 ' + items.length + ' 个型号';
    OA.$('#model-empty').style.display = items.length ? 'none' : '';
    OA.$('#model-body').innerHTML = items.map(function (it) {
      const d = it.data;
      const pct = total > 0 ? d.amount / total * 100 : 0;
      const avg = d.qty > 0 ? d.amount / d.qty : 0;
      return '<tr>' +
        '<td><strong>' + OA.esc(it.model) + '</strong></td>' +
        '<td class="ta-right">' + d.count + '</td>' +
        '<td class="ta-right">' + OA.num(d.qty) + '</td>' +
        '<td class="ta-right">' + OA.money(avg) + '</td>' +
        '<td class="ta-right"><strong class="amount">' + OA.money(d.amount) + '</strong></td>' +
        '<td><div class="share-cell"><div class="share-bar"><div class="share-fill" style="width:' + pct.toFixed(1) + '%"></div></div><span>' + pct.toFixed(1) + '%</span></div></td>' +
        '</tr>';
    }).join('');
  }

  function renderDetails(rows) {
    const groups = groupRows(rows);
    OA.$('#detail-note').textContent = '共 ' + groups.length + ' 笔' + (rows.length !== groups.length ? ' · ' + rows.length + ' 项明细' : '');
    OA.$('#detail-empty').style.display = rows.length ? 'none' : '';
    OA.$('#detail-body').innerHTML = groups.map(function (g) {
      return g.rows.map(function (s, i) {
        return '<tr' + (i === 0 ? ' class="detail-group-start"' : '') + '>' +
          (i === 0 ? '<td class="nowrap detail-date-cell" rowspan="' + g.rows.length + '">' + OA.esc(g.date) + '</td>' : '') +
          '<td>' + OA.esc(s.device_model || '-') + '</td>' +
          '<td class="ta-right">' + OA.money(s.unit_price) + '</td>' +
          '<td class="ta-right">' + OA.num(s.quantity) + '</td>' +
          '<td class="ta-right"><strong class="amount">' + OA.money(s.total_price) + '</strong></td>' +
          '<td>' + (s.settled ? '<span class="pill green">已结账</span>' : '<span class="pill amber">未结账</span>') + '</td>' +
          '<td class="muted">' + OA.esc(s.remark || '-') + '</td>' +
          '</tr>';
      }).join('');
    }).join('');
  }

  /* ---------- 导出 ---------- */
  function exportReport() {
    const rows = filtered();
    if (!rows.length) { OA.toast('当前筛选没有数据可导出', 'error'); return; }
    const head = ['发货日期', '客户名称', '设备型号', '设备单价', '设备数量', '设备总价', '结账状态', '备注'];
    const escCsv = function (v) {
      const s = String(v == null ? '' : v);
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const lines = [head].concat(rows.map(function (s) {
      return [
        s.ship_date || '', s.customer_name || '', s.device_model || '',
        Number(s.unit_price || 0).toFixed(2), Number(s.quantity || 0),
        Number(s.total_price || 0).toFixed(2), s.settled ? '已结账' : '未结账', s.remark || ''
      ];
    }));
    const csv = '\uFEFF' + lines.map(function (r) { return r.map(escCsv).join(','); }).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = (state.customer || '全部客户') + '_销售报表_' + OA.today() + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    OA.toast('报表已导出');
  }

  OA.registerModule({
    id: 'report',
    name: '销售报表',
    desc: '按客户统计销售情况',
    icon: icon,
    render: render,
    mount: mount
  });
})(window);

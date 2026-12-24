/**
 * 销售管理模块
 * - 客户单价：每个客户独立维护「设备型号 -> 单价」
 * - 发货记录：记录客户未结账的发货，输入型号自动带出该客户单价，总价自动计算
 * 新增其他模块可参照本文件结构：render() 返回 HTML，mount(root) 绑定事件并加载数据。
 */
(function (global) {
  'use strict';
  const OA = global.OA;

  // 模块内部状态
  const state = {
    prices: [],      // 全部客户单价
    shipments: [],   // 全部发货记录
    activeTab: 'shipments',
    settledFilter: 'unsettled', // unsettled | settled | all
    customerFilter: '',
    priceCustomerFilter: '',
    editingGroup: null,        // 正在编辑的整笔订单明细数组（null 表示新增）
    selectedOrderKeys: {},     // 勾选用于生成分享报表的订单 key 集合（客户 + 日期）
    importType: 'shipments',   // shipments | prices
    importRows: []             // 解析并校验后的待导入数据
  };
  let lastGroups = []; // 最近一次渲染的合并分组（供行操作按钮按索引取用）

  // 常用快递公司选项
  const COURIERS = ['顺丰速运', '京东物流', '中通快递', '圆通速递', '申通快递', '韵达快递', '极兔速递', '邮政EMS', '德邦快递', '安能物流', '跨越速运', '其他'];

  // 导入列定义：key -> { label, aliases, required }
  const IMPORT_FIELDS = {
    shipments: [
      { key: 'ship_date',    label: '发货日期', aliases: ['发货日期', '日期', 'date', 'ship_date', '发货时间'] },
      { key: 'customer_name',label: '客户名称', aliases: ['客户名称', '客户', 'customer_name', 'customer', '客户名'], required: true },
      { key: 'device_model', label: '设备型号', aliases: ['设备型号', '型号', 'device_model', 'model', '设备型号名称'] },
      { key: 'unit_price',   label: '设备单价', aliases: ['设备单价', '单价', 'unit_price', 'price', '价格'] },
      { key: 'quantity',     label: '设备数量', aliases: ['设备数量', '数量', 'quantity', 'qty', '台数'] },
      { key: 'total_price',  label: '设备总价', aliases: ['设备总价', '总价', 'total_price', 'total', '金额'] },
      { key: 'settled',      label: '结账状态', aliases: ['结账状态', '结算状态', '是否已结账', 'settled', 'status', '状态'] },
      { key: 'courier',      label: '快递公司', aliases: ['快递公司', '快递', '物流公司', 'courier'] },
      { key: 'tracking_no',  label: '快递单号', aliases: ['快递单号', '运单号', '单号', 'tracking_no', 'tracking'] },
      { key: 'remark',       label: '备注',     aliases: ['备注', 'remark', 'note', '说明'] }
    ],
    prices: [
      { key: 'customer_name',label: '客户名称', aliases: ['客户名称', '客户', 'customer_name', 'customer', '客户名'], required: true },
      { key: 'device_model', label: '设备型号', aliases: ['设备型号', '型号', 'device_model', 'model'], required: true },
      { key: 'unit_price',   label: '设备单价', aliases: ['设备单价', '单价', 'unit_price', 'price', '价格'], required: true },
      { key: 'remark',       label: '备注',     aliases: ['备注', 'remark', 'note', '说明'] }
    ]
  };
  const TEMPLATE_SAMPLE = {
    shipments: [
      ['发货日期', '客户名称', '设备型号', '设备单价', '设备数量', '设备总价', '结账状态', '快递公司', '快递单号', '备注'],
      ['2026-12-16', '示例客户', 'MODEL-A', '1200', '2', '2400', '未结账', '顺丰速运', 'SF1234567890', '示例数据，可删除']
    ],
    prices: [
      ['客户名称', '设备型号', '设备单价', '备注'],
      ['示例客户', 'MODEL-A', '1200', '示例数据，可删除']
    ]
  };

  /* ---------- 图标 ---------- */
  const icon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg>';

  /* ---------- 渲染 ---------- */
  function render() {
    return `
    <div class="module" id="sales-module">
      <div class="page-head">
        <div>
          <h1>销售管理</h1>
          <p>记录客户未结账的发货明细，按客户独立维护设备型号单价</p>
        </div>
        <div class="head-actions">
          <button class="btn btn-ghost" id="btn-import">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>
            导入数据
          </button>
          <button class="btn btn-primary" id="btn-add-shipment">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
            新增发货记录
          </button>
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-icon amber"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/><path d="M3 6h18M16 10a4 4 0 01-8 0"/></svg></div>
          <div class="stat-body"><span class="stat-label">未结账记录</span><strong class="stat-value" id="stat-count">0</strong><span class="stat-sub">笔</span></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon red"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg></div>
          <div class="stat-body"><span class="stat-label">未结账金额</span><strong class="stat-value" id="stat-amount">¥0.00</strong></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon blue"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></svg></div>
          <div class="stat-body"><span class="stat-label">客户数量</span><strong class="stat-value" id="stat-customers">0</strong><span class="stat-sub">家</span></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon green"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><path d="M22 4L12 14.01l-3-3"/></svg></div>
          <div class="stat-body"><span class="stat-label">累计发货金额</span><strong class="stat-value" id="stat-total">¥0.00</strong></div>
        </div>
      </div>

      <div class="panel">
        <div class="tabs">
          <button class="tab active" data-tab="shipments">发货记录</button>
          <button class="tab" data-tab="prices">客户单价 <span class="tab-badge" id="price-tab-count">0</span></button>
        </div>

        <!-- 发货记录 -->
        <div class="tab-panel" id="panel-shipments">
          <div class="toolbar">
            <div class="segmented" id="settled-filter">
              <button class="seg active" data-value="unsettled">未结账</button>
              <button class="seg" data-value="settled">已结账</button>
              <button class="seg" data-value="all">全部</button>
            </div>
            <div class="toolbar-right">
              <select class="select" id="filter-customer"><option value="">全部客户</option></select>
              <div class="search-box">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.3-4.3"/></svg>
                <input type="text" id="search-shipment" placeholder="搜索客户 / 型号 / 快递单号">
              </div>
              <button class="btn btn-primary btn-sm" id="btn-gen-report" disabled title="勾选订单后生成可转发给客户的报表">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/></svg>
                生成报表
              </button>
              <button class="btn btn-ghost btn-sm" id="btn-refresh" title="刷新数据">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/></svg>
              </button>
            </div>
          </div>
          <div class="table-wrap">
            <table class="table ship-table">
              <thead>
                <tr>
                  <th class="ta-center ship-check-cell"><input type="checkbox" id="ship-all" title="全选当前列表" aria-label="全选当前列表"></th>
                  <th>发货日期</th><th>客户名称</th><th>设备型号</th>
                  <th class="ta-right">单价</th><th class="ta-right">数量</th><th class="ta-right">总价</th>
                  <th>状态</th><th>快递信息</th><th>备注</th><th class="ta-center">操作</th>
                </tr>
              </thead>
              <tbody id="shipment-body"></tbody>
            </table>
            <div class="empty" id="shipment-empty" style="display:none">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><path d="M22 4L12 14.01l-3-3"/></svg>
              <p>暂无发货记录</p><span>点击「新增发货记录」开始记录</span>
            </div>
          </div>
        </div>

        <!-- 客户单价 -->
        <div class="tab-panel" id="panel-prices" style="display:none">
          <div class="toolbar">
            <div class="toolbar-note">每个客户独立维护设备型号单价，发货时输入型号将自动带出对应价格</div>
            <div class="toolbar-right">
              <select class="select" id="filter-price-customer"><option value="">全部客户</option></select>
              <button class="btn btn-primary btn-sm" id="btn-add-price">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
                新增单价
              </button>
            </div>
          </div>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr><th>客户名称</th><th>设备型号</th><th class="ta-right">单价</th><th>备注</th><th class="ta-center">操作</th></tr>
              </thead>
              <tbody id="price-body"></tbody>
            </table>
            <div class="empty" id="price-empty" style="display:none">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M20 7h-9M14 17H5M17 14l3-3-3-3M7 10l-3 3 3 3"/></svg>
              <p>暂无客户单价</p><span>点击「新增单价」维护客户型号价格</span>
            </div>
          </div>
        </div>
      </div>

      ${shipmentModal()}
      ${priceModal()}
      ${importModal()}
      ${shareModal()}
    </div>`;
  }

  function shareModal() {
    return `
    <div class="modal" id="report-share-modal">
      <div class="modal-dialog">
        <div class="modal-head">
          <h2>报表已生成</h2>
          <button class="icon-btn" data-close aria-label="关闭"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button>
        </div>
        <div class="modal-body">
          <p class="share-tip">复制下方链接发给客户，客户无需登录即可在手机或电脑上查看报表。</p>
          <div class="share-link-row">
            <input type="text" class="input" id="share-link-input" readonly>
            <button type="button" class="btn btn-primary" id="btn-copy-share">复制链接</button>
          </div>
          <div class="share-meta" id="share-meta"></div>
          <div class="share-actions">
            <button type="button" class="btn btn-ghost btn-sm" id="btn-open-share">打开预览</button>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-native-share" style="display:none">系统分享</button>
          </div>
          <p class="share-warn">提示：知道链接的人都可以查看，请只转发给对应客户。</p>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-ghost" data-close>关闭</button>
        </div>
      </div>
    </div>`;
  }

  function shipmentModal() {
    return `
    <div class="modal" id="shipment-modal">
      <div class="modal-dialog modal-lg">
        <div class="modal-head">
          <h2 id="shipment-modal-title">新增发货记录</h2>
          <button class="icon-btn" data-close aria-label="关闭"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button>
        </div>
        <div class="modal-body">
          <div class="form-grid batch-common">
            <div class="field">
              <label>客户名称 <span class="req">*</span></label>
              <input type="text" class="input" id="f-customer" list="customer-list" placeholder="选择或输入客户名称">
              <datalist id="customer-list"></datalist>
            </div>
            <div class="field">
              <label>发货日期</label>
              <input type="date" class="input" id="f-date">
            </div>
            <div class="field">
              <label>快递公司</label>
              <select class="select" id="f-courier"></select>
            </div>
            <div class="field">
              <label>快递单号</label>
              <input type="text" class="input" id="f-tracking" placeholder="选填，填写快递运单号">
            </div>
            <div class="field field-full">
              <label>备注（本批共用）</label>
              <input type="text" class="input" id="f-remark" placeholder="选填，如订单号、收货人等">
            </div>
            <div class="field field-full">
              <label class="checkbox-line"><input type="checkbox" id="f-settled"> 本批记录标记为已结账</label>
            </div>
          </div>

          <div class="batch-section">
            <div class="batch-section-head">
              <strong>发货明细</strong>
              <span id="batch-hint">可一次录入多个型号，输入型号自动带出该客户单价</span>
            </div>
            <datalist id="model-list"></datalist>
            <div class="batch-table-wrap">
              <table class="batch-table">
                <thead><tr>
                  <th>设备型号 <span class="req">*</span></th>
                  <th>单价 ¥</th>
                  <th>数量</th>
                  <th>总价 ¥</th>
                  <th>操作</th>
                </tr></thead>
                <tbody id="shipment-lines"></tbody>
              </table>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-add-line">＋ 添加一行</button>
          </div>

          <div class="batch-summary" id="batch-summary"></div>
          <div class="form-error" id="shipment-error" style="display:none"></div>
        </div>
        <div class="modal-foot">
          <button class="btn btn-ghost" data-close>取消</button>
          <button class="btn btn-primary" id="btn-save-shipment">保存全部</button>
        </div>
      </div>
    </div>`;
  }

  function lineHtml() {
    return `<tr class="shipment-line">
      <td>
        <input type="text" class="input line-input" data-field="model" list="model-list" placeholder="输入型号">
        <span class="line-hint"></span>
      </td>
      <td><input type="number" class="input line-input" data-field="price" step="0.01" min="0" placeholder="0.00"></td>
      <td><input type="number" class="input line-input" data-field="qty" step="1" min="1" value="1"></td>
      <td><input type="text" class="input line-input line-total" data-field="total" value="0.00" readonly></td>
      <td class="ta-center"><button type="button" class="link-btn danger" data-act="remove-line">删除</button></td>
    </tr>`;
  }

  // 填充快递公司下拉，已保存但不在预设列表里的值自动追加为选项
  function fillCourierSelect(value) {
    const el = OA.$('#f-courier');
    if (!el) return;
    const list = COURIERS.slice();
    if (value && list.indexOf(value) === -1) list.push(value);
    el.innerHTML = '<option value="">请选择快递公司</option>' + list.map(function (c) {
      return '<option value="' + OA.esc(c) + '">' + OA.esc(c) + '</option>';
    }).join('');
    el.value = value && list.indexOf(value) !== -1 ? value : '';
  }

  function priceModal() {
    return `
    <div class="modal" id="price-modal">
      <div class="modal-dialog modal-sm">
        <div class="modal-head">
          <h2 id="price-modal-title">新增客户单价</h2>
          <button class="icon-btn" data-close aria-label="关闭"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button>
        </div>
        <form id="price-form" class="modal-body form-grid" autocomplete="off">
          <div class="field field-full">
            <label>客户名称 <span class="req">*</span></label>
            <input type="text" class="input" id="p-customer" list="customer-list-2" placeholder="选择或输入客户名称" required>
            <datalist id="customer-list-2"></datalist>
          </div>
          <div class="field field-full">
            <label>设备型号 <span class="req">*</span></label>
            <input type="text" class="input" id="p-model" placeholder="输入设备型号" required>
          </div>
          <div class="field field-full">
            <label>设备单价 <span class="req">*</span></label>
            <div class="input-prefix"><span>¥</span><input type="number" class="input" id="p-price" step="0.01" min="0" placeholder="0.00" required></div>
          </div>
          <div class="field field-full">
            <label>备注</label>
            <input type="text" class="input" id="p-remark" placeholder="选填">
          </div>
          <div class="form-error" id="price-error" style="display:none"></div>
        </form>
        <div class="modal-foot">
          <button class="btn btn-ghost" data-close>取消</button>
          <button class="btn btn-primary" id="btn-save-price">保存</button>
        </div>
      </div>
    </div>`;
  }

  function importModal() {
    return `
    <div class="modal" id="import-modal">
      <div class="modal-dialog modal-lg">
        <div class="modal-head">
          <h2>从本地文件导入</h2>
          <button class="icon-btn" data-close aria-label="关闭"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button>
        </div>
        <div class="modal-body">
          <div class="import-step">
            <div class="step-label"><span class="step-num">1</span> 选择导入类型</div>
            <div class="segmented" id="import-type">
              <button class="seg active" data-value="shipments">发货记录</button>
              <button class="seg" data-value="prices">客户单价</button>
            </div>
          </div>
          <div class="import-step">
            <div class="step-label"><span class="step-num">2</span> 下载模板并按格式填写</div>
            <button class="link-btn" id="btn-download-template">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>
              下载 CSV 模板
            </button>
            <div class="template-hint" id="template-hint"></div>
          </div>
          <div class="import-step">
            <div class="step-label"><span class="step-num">3</span> 选择本地文件（.xlsx / .xls / .csv）</div>
            <label class="dropzone" id="import-dropzone">
              <input type="file" id="import-file" accept=".xlsx,.xls,.csv" hidden>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>
              <strong id="import-file-name">点击选择文件，或将文件拖到此处</strong>
              <span>支持 Excel 与 CSV，首行为表头</span>
            </label>
          </div>
          <div class="import-preview" id="import-preview" style="display:none">
            <div class="preview-head">
              <strong>数据预览</strong>
              <span id="import-preview-summary"></span>
            </div>
            <div class="preview-scroll"><table class="table" id="import-preview-table"></table></div>
          </div>
          <div class="form-error" id="import-error" style="display:none"></div>
        </div>
        <div class="modal-foot">
          <button class="btn btn-ghost" data-close>取消</button>
          <button class="btn btn-primary" id="btn-do-import" disabled>确认导入</button>
        </div>
      </div>
    </div>`;
  }

  /* ---------- 挂载事件 ---------- */
  function mount(root) {
    state.activeTab = 'shipments';

    // Tab 切换
    OA.$$('.tab', root).forEach(function (tab) {
      tab.addEventListener('click', function () {
        OA.$$('.tab', root).forEach(function (t) { t.classList.remove('active'); });
        tab.classList.add('active');
        state.activeTab = tab.dataset.tab;
        OA.$('#panel-shipments', root).style.display = state.activeTab === 'shipments' ? '' : 'none';
        OA.$('#panel-prices', root).style.display = state.activeTab === 'prices' ? '' : 'none';
      });
    });

    OA.bindModalClose(OA.$('#shipment-modal', root));
    OA.bindModalClose(OA.$('#price-modal', root));
    OA.bindModalClose(OA.$('#import-modal', root));
    OA.bindModalClose(OA.$('#report-share-modal', root));

    // 发货记录勾选：全选当前列表 / 生成分享报表
    OA.$('#ship-all', root).addEventListener('change', function () {
      if (this.checked) lastGroups.forEach(function (g) { state.selectedOrderKeys[g.key] = true; });
      else state.selectedOrderKeys = {};
      renderShipments();
    });
    OA.$('#btn-gen-report', root).addEventListener('click', generateShareReport);
    OA.$('#btn-copy-share', root).addEventListener('click', function () {
      const input = OA.$('#share-link-input', root);
      if (input) copyText(input.value, input);
    });
    OA.$('#btn-open-share', root).addEventListener('click', function () {
      const input = OA.$('#share-link-input', root);
      if (input && input.value) window.open(input.value, '_blank');
    });
    OA.$('#btn-native-share', root).addEventListener('click', function () {
      const input = OA.$('#share-link-input', root);
      if (!input || !navigator.share) return;
      const meta = OA.$('#share-meta', root).textContent;
      navigator.share({ title: '发货对账单', text: meta, url: input.value }).catch(function () {});
    });

    // 必须包一层：直接传 openShipmentModal 会把 Event 对象当成 existing 记录，误入编辑模式
    OA.$('#btn-add-shipment', root).addEventListener('click', function () { openShipmentModal(); });
    OA.$('#btn-add-price', root).addEventListener('click', function () { openPriceModal(null); });
    OA.$('#btn-refresh', root).addEventListener('click', loadAll);
    OA.$('#btn-import', root).addEventListener('click', openImportModal);

    // 结账筛选
    OA.$('#settled-filter', root).addEventListener('click', function (e) {
      const btn = e.target.closest('.seg');
      if (!btn) return;
      OA.$$('.seg', this).forEach(function (s) { s.classList.remove('active'); });
      btn.classList.add('active');
      state.settledFilter = btn.dataset.value;
      renderShipments();
    });

    OA.$('#filter-customer', root).addEventListener('change', function () {
      state.customerFilter = this.value; renderShipments();
    });
    OA.$('#search-shipment', root).addEventListener('input', function () { renderShipments(); });
    OA.$('#filter-price-customer', root).addEventListener('change', function () {
      state.priceCustomerFilter = this.value; renderPrices();
    });

    // 批量发货表单：客户联动 + 明细行事件委托
    const fCustomer = OA.$('#f-customer', root);
    fCustomer.addEventListener('input', function () { buildModelList(); refreshAllLines(); });
    fCustomer.addEventListener('change', function () { buildModelList(); refreshAllLines(); });

    const linesWrap = OA.$('#shipment-lines', root);
    linesWrap.addEventListener('input', function (e) {
      const input = e.target.closest('[data-field]');
      if (!input) return;
      const row = input.closest('.shipment-line');
      if (input.dataset.field === 'model') {
        delete row.dataset.priceManual;
        autoPriceLine(row);
      } else if (input.dataset.field === 'price') {
        row.dataset.priceManual = '1';
        recalcLine(row);
      } else if (input.dataset.field === 'qty') {
        recalcLine(row);
      }
    });
    linesWrap.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-act="remove-line"]');
      if (!btn) return;
      if (OA.$$('.shipment-line', linesWrap).length <= 1) { OA.toast('至少保留一行明细', 'error'); return; }
      btn.closest('.shipment-line').remove();
      updateBatchSummary();
    });
    OA.$('#btn-add-line', root).addEventListener('click', function () { addLine(true); });

    OA.$('#btn-save-shipment', root).addEventListener('click', saveShipment);
    OA.$('#btn-save-price', root).addEventListener('click', savePrice);

    // 导入相关事件
    OA.$('#import-type', root).addEventListener('click', function (e) {
      const btn = e.target.closest('.seg');
      if (!btn) return;
      OA.$$('.seg', this).forEach(function (s) { s.classList.remove('active'); });
      btn.classList.add('active');
      state.importType = btn.dataset.value;
      resetImportFile();
      updateTemplateHint();
    });
    OA.$('#btn-download-template', root).addEventListener('click', downloadTemplate);
    const fileInput = OA.$('#import-file', root);
    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files[0]) handleImportFile(fileInput.files[0]);
    });
    const dropzone = OA.$('#import-dropzone', root);
    ['dragenter', 'dragover'].forEach(function (evt) {
      dropzone.addEventListener(evt, function (e) { e.preventDefault(); dropzone.classList.add('dragover'); });
    });
    ['dragleave', 'drop'].forEach(function (evt) {
      dropzone.addEventListener(evt, function (e) { e.preventDefault(); dropzone.classList.remove('dragover'); });
    });
    dropzone.addEventListener('drop', function (e) {
      const files = e.dataTransfer && e.dataTransfer.files;
      if (files && files[0]) handleImportFile(files[0]);
    });
    OA.$('#btn-do-import', root).addEventListener('click', doImport);

    loadAll();
  }

  /* ---------- 数据加载 ---------- */
  function loadAll() {
    Promise.all([
      cloud.database.from('customer_prices').select('*').order('customer_name', { ascending: true }).order('device_model', { ascending: true }),
      cloud.database.from('shipments').select('*').order('ship_date', { ascending: false }).order('created_at', { ascending: false }),
      OA.customerDB ? OA.customerDB.reload().catch(function () { return null; }) : Promise.resolve(null)
    ]).then(function (results) {
      if (results[0].error) throw results[0].error;
      if (results[1].error) throw results[1].error;
      state.prices = results[0].data || [];
      state.shipments = results[1].data || [];
      renderAll();
    }).catch(function (error) {
      OA.toast('加载数据失败：' + OA.dbError(error), 'error');
      // 即使失败也渲染空状态
      state.prices = []; state.shipments = []; renderAll();
    });
  }

  function renderAll() {
    buildCustomerOptions();
    renderShipments();
    renderPrices();
    renderStats();
  }

  /* ---------- 统计 ---------- */
  function renderStats() {
    const unsettled = state.shipments.filter(function (s) { return !s.settled; });
    const sum = function (arr) { return arr.reduce(function (a, s) { return a + Number(s.total_price || 0); }, 0); };
    OA.$('#stat-count').textContent = unsettled.length;
    OA.$('#stat-amount').textContent = OA.money(sum(unsettled));
    const customers = new Set(state.shipments.map(function (s) { return s.customer_name; })
      .concat(state.prices.map(function (p) { return p.customer_name; })));
    OA.$('#stat-customers').textContent = customers.size;
    OA.$('#stat-total').textContent = OA.money(sum(state.shipments));
    OA.$('#price-tab-count').textContent = state.prices.length;
  }

  /* ---------- 客户下拉（统一客户库优先，兼容历史发货/单价里的名字） ---------- */
  function allCustomers() {
    const set = new Set();
    // 统一客户档案为准
    if (OA.customerDB) OA.customerDB.snapshot().forEach(function (c) { if (c.name) set.add(c.name); });
    // 历史数据兜底：即使客户还没建档也保留，避免下拉丢失
    state.prices.forEach(function (p) { if (p.customer_name) set.add(p.customer_name); });
    state.shipments.forEach(function (s) { if (s.customer_name) set.add(s.customer_name); });
    return Array.from(set).sort();
  }
  function buildCustomerOptions() {
    const customers = allCustomers();
    ['#filter-customer', '#filter-price-customer'].forEach(function (sel) {
      const el = OA.$(sel);
      if (!el) return;
      const current = el.value;
      el.innerHTML = '<option value="">全部客户</option>' + customers.map(function (c) {
        return '<option value="' + OA.esc(c) + '">' + OA.esc(c) + '</option>';
      }).join('');
      el.value = current;
    });
    ['#customer-list', '#customer-list-2'].forEach(function (sel) {
      const el = OA.$(sel);
      if (el) el.innerHTML = customers.map(function (c) {
        return '<option value="' + OA.esc(c) + '"></option>';
      }).join('');
    });
  }
  function buildModelList() {
    const customer = OA.$('#f-customer').value.trim();
    const list = OA.$('#model-list');
    const models = state.prices.filter(function (p) {
      return customer && p.customer_name === customer;
    }).map(function (p) { return p.device_model; });
    list.innerHTML = Array.from(new Set(models)).map(function (m) {
      return '<option value="' + OA.esc(m) + '"></option>';
    }).join('');
  }
  function addLine(focus) {
    const tbody = OA.$('#shipment-lines');
    if (!tbody) return;
    tbody.insertAdjacentHTML('beforeend', lineHtml());
    const row = tbody.lastElementChild;
    recalcLine(row);
    if (focus) row.querySelector('[data-field="model"]').focus();
  }

  function autoPriceLine(row) {
    const customer = OA.$('#f-customer').value.trim();
    const model = row.querySelector('[data-field="model"]').value.trim();
    const hint = row.querySelector('.line-hint');
    const match = state.prices.find(function (p) {
      return p.customer_name === customer && p.device_model === model;
    });
    const priceInput = row.querySelector('[data-field="price"]');
    if (match) {
      if (!row.dataset.priceManual) priceInput.value = Number(match.unit_price).toFixed(2);
      hint.textContent = '已自动带出单价';
      hint.className = 'line-hint ok';
    } else if (customer && model) {
      hint.textContent = '该客户此型号暂无单价，可手动填写';
      hint.className = 'line-hint warn';
    } else {
      hint.textContent = '';
      hint.className = 'line-hint';
    }
    recalcLine(row);
  }

  function recalcLine(row) {
    const price = Number(row.querySelector('[data-field="price"]').value || 0);
    const qty = Number(row.querySelector('[data-field="qty"]').value || 0);
    row.querySelector('[data-field="total"]').value = (price * qty).toFixed(2);
    updateBatchSummary();
  }

  function refreshAllLines() {
    OA.$$('.shipment-line').forEach(autoPriceLine);
    updateBatchSummary();
  }

  function updateBatchSummary() {
    let count = 0, qty = 0, amount = 0;
    OA.$$('.shipment-line').forEach(function (row) {
      if (!row.querySelector('[data-field="model"]').value.trim()) return;
      count++;
      qty += Number(row.querySelector('[data-field="qty"]').value || 0);
      amount += Number(row.querySelector('[data-field="total"]').value || 0);
    });
    const sumEl = OA.$('#batch-summary');
    if (sumEl) sumEl.innerHTML =
      '<span>有效明细 <strong>' + count + '</strong> 行</span>' +
      '<span>合计数量 <strong>' + OA.num(qty) + '</strong></span>' +
      '<span>合计金额 <strong>' + OA.money(amount) + '</strong></span>';
    const saveBtn = OA.$('#btn-save-shipment');
    if (saveBtn && !saveBtn.disabled) saveBtn.textContent = '保存全部（' + count + ' 条）';
  }

  /* ---------- 发货记录表格 ---------- */
  // 将「同一客户 + 同一发货日期」的多条记录合并为一个分组展示
  function groupShipments(rows) {
    const map = new Map();
    rows.forEach(function (s) {
      const sdate = String(s.ship_date || '').slice(0, 10);
      const key = String(s.customer_name || '') + '\u0000' + sdate;
      let g = map.get(key);
      if (!g) {
        g = { key: key, customer_name: s.customer_name, ship_date: sdate, items: [], qty: 0, total: 0, remarks: [], anySettled: false, allSettled: true };
        map.set(key, g);
      }
      g.items.push(s);
      g.qty += Number(s.quantity || 0);
      g.total += Number(s.total_price || 0);
      if (s.settled) g.anySettled = true; else g.allSettled = false;
      if (s.remark && g.remarks.indexOf(s.remark) === -1) g.remarks.push(s.remark);
    });
    return Array.from(map.values()).map(function (g) { g.total = Math.round(g.total * 100) / 100; return g; });
  }

  function isoToCN(s) {
    const m = String(s || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return '';
    return m[1] + '年' + String(m[2]).padStart(2, '0') + '月' + String(m[3]).padStart(2, '0') + '日';
  }

  // 整笔订单的快递信息（同笔合并展示，去重）
  function groupExpressHtml(g) {
    const cs = [], ts = [];
    g.items.forEach(function (s) {
      const c = String(s.courier || '').trim();
      const t = String(s.tracking_no || '').trim();
      if (c && cs.indexOf(c) === -1) cs.push(c);
      if (t && ts.indexOf(t) === -1) ts.push(t);
    });
    if (!cs.length && !ts.length) return '<span class="muted">-</span>';
    return (cs.length ? '<div class="ship-express-name">' + OA.esc(cs.join(' / ')) + '</div>' : '') +
      (ts.length ? '<div class="ship-express-no">' + OA.esc(ts.join(' / ')) + '</div>' : '');
  }

  function renderShipments() {
    const keyword = (OA.$('#search-shipment') ? OA.$('#search-shipment').value : '').trim().toLowerCase();
    let rows = state.shipments.filter(function (s) {
      if (state.settledFilter === 'unsettled' && s.settled) return false;
      if (state.settledFilter === 'settled' && !s.settled) return false;
      if (state.customerFilter && s.customer_name !== state.customerFilter) return false;
      if (keyword) {
        const hay = [s.customer_name, s.device_model, s.remark, s.courier, s.tracking_no].join(' ').toLowerCase();
        if (hay.indexOf(keyword) === -1) return false;
      }
      return true;
    });
    const groups = groupShipments(rows);
    lastGroups = groups;
    const body = OA.$('#shipment-body');
    let html = '';
    groups.forEach(function (g, gi) {
      const n = g.items.length;
      const remarkText = g.remarks.join('；') || '-';
      const checked = !!state.selectedOrderKeys[g.key];
      const expressHtml = groupExpressHtml(g);
      g.items.forEach(function (s, i) {
        html += '<tr' + (i === 0 ? ' class="ship-group-start"' + (checked ? ' ship-checked' : '') : '') + '>' +
          (i === 0 ? '<td class="ta-center ship-check-cell" rowspan="' + n + '"><input type="checkbox" class="ship-check" data-gidx="' + gi + '"' + (checked ? ' checked' : '') + ' aria-label="选择这笔订单"></td>' : '') +
          (i === 0 ? '<td class="nowrap detail-date-cell" rowspan="' + n + '">' + OA.esc(g.ship_date) + '</td>' : '') +
          (i === 0 ? '<td class="ship-customer-cell" rowspan="' + n + '"><strong>' + OA.esc(g.customer_name) + '</strong>' + (n > 1 ? ' <span class="group-badge">' + n + ' 项</span>' : '') + '</td>' : '') +
          '<td>' + OA.esc(s.device_model || '-') + '</td>' +
          '<td class="ta-right">' + OA.money(s.unit_price) + '</td>' +
          '<td class="ta-right">' + OA.num(s.quantity) + '</td>' +
          '<td class="ta-right"><strong class="amount">' + OA.money(s.total_price) + '</strong></td>' +
          '<td>' + (s.settled ? '<span class="pill green">已结账</span>' : '<span class="pill amber">未结账</span>') + '</td>' +
          (i === 0 ? '<td class="ship-express-cell" rowspan="' + n + '">' + expressHtml + '</td>' : '') +
          '<td class="muted">' + OA.esc(s.remark || remarkText) + '</td>' +
          (i === 0 ? '<td class="ta-center ship-action-cell" rowspan="' + n + '"><div class="row-actions">' +
            '<button class="link-btn" data-act="to-contract" data-gidx="' + gi + '">生成合同</button>' +
            '<button class="link-btn" data-act="edit-group" data-gidx="' + gi + '">编辑</button>' +
            (g.allSettled ? '' : '<button class="link-btn ok" data-act="settle-group" data-gidx="' + gi + '">结账</button>') +
            '<button class="link-btn danger" data-act="del-group" data-gidx="' + gi + '">删除</button>' +
          '</div></td>' : '') +
        '</tr>';
      });
    });
    body.innerHTML = html;
    OA.$('#shipment-empty').style.display = groups.length ? 'none' : '';
    OA.$$('[data-act]', body).forEach(function (btn) {
      btn.addEventListener('click', function () {
        const act = btn.dataset.act;
        const g = btn.dataset.gidx != null ? lastGroups[Number(btn.dataset.gidx)] : null;
        if (act === 'edit-group' && g) openShipmentModal(g.items);
        if (act === 'settle-group' && g) settleGroup(g);
        if (act === 'del-group' && g) deleteGroup(g);
        if (act === 'to-contract' && g) generateContractFromGroup(g);
      });
    });
    OA.$$('.ship-check', body).forEach(function (cb) {
      cb.addEventListener('change', function () {
        const g = lastGroups[Number(cb.dataset.gidx)];
        if (!g) return;
        if (cb.checked) state.selectedOrderKeys[g.key] = true;
        else delete state.selectedOrderKeys[g.key];
        const tr = cb.closest('tr');
        if (tr) tr.classList.toggle('ship-checked', cb.checked);
        updateReportButton();
      });
    });
    updateReportButton();
  }

  function selectedGroups() {
    return lastGroups.filter(function (g) { return !!state.selectedOrderKeys[g.key]; });
  }

  function updateReportButton() {
    const n = selectedGroups().length;
    const btn = OA.$('#btn-gen-report');
    if (btn) {
      btn.disabled = n === 0;
      btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/></svg>生成报表' + (n ? '（' + n + '）' : '');
    }
    const all = OA.$('#ship-all');
    if (all) {
      all.disabled = lastGroups.length === 0;
      all.checked = lastGroups.length > 0 && n === lastGroups.length;
      all.indeterminate = n > 0 && n < lastGroups.length;
    }
  }

  function copyText(text, input) {
    const done = function () { OA.toast('链接已复制，可直接发给客户'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(input, done); });
    } else {
      fallbackCopy(input, done);
    }
  }

  function fallbackCopy(input, done) {
    if (!input) { OA.toast('复制失败，请手动复制链接', 'error'); return; }
    input.focus();
    input.select();
    input.setSelectionRange(0, input.value.length);
    try {
      if (document.execCommand('copy')) done();
      else OA.toast('复制失败，请手动复制链接', 'error');
    } catch (e) {
      OA.toast('复制失败，请手动复制链接', 'error');
    }
  }

  function makeShareToken() {
    const arr = new Uint8Array(12);
    if (global.crypto && global.crypto.getRandomValues) global.crypto.getRandomValues(arr);
    else for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
    return Array.prototype.map.call(arr, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  // 勾选订单 → 生成客户可查看的分享报表（数据快照存入 shared_reports）
  function generateShareReport() {
    const groups = selectedGroups();
    if (!groups.length) { OA.toast('请先勾选要生成报表的订单', 'error'); return; }
    const btn = OA.$('#btn-gen-report');
    if (btn) btn.disabled = true;

    const supplier = OA.CONTRACT_SUPPLIER || { name: '赤峰恒邦电子科技有限公司', phone: '0476-2864212', address: '内蒙古赤峰市松山区五金机电城二期' };
    const names = [];
    groups.forEach(function (g) {
      if (g.customer_name && names.indexOf(g.customer_name) === -1) names.push(g.customer_name);
    });
    const primary = names.length === 1 ? names[0] : '';
    let customer = null;
    if (primary && OA.customerDB) {
      const rec = OA.customerDB.snapshot().find(function (c) { return c.name === primary; });
      if (rec) customer = {
        name: rec.name || '', contact: rec.contact || '', company: rec.company || '',
        phone: rec.phone || '', address: rec.address || ''
      };
    }

    let qty = 0, amount = 0, settledAmount = 0, itemCount = 0;
    const payloadGroups = groups.map(function (g) {
      let gSettled = 0;
      const items = g.items.map(function (s) {
        const total = Number(s.total_price || 0);
        if (s.settled) gSettled += total;
        itemCount++;
        return {
          model: s.device_model || '',
          unit_price: Number(s.unit_price || 0),
          quantity: Number(s.quantity || 0),
          total_price: total,
          courier: s.courier || '',
          tracking_no: s.tracking_no || '',
          remark: s.remark || ''
        };
      });
      qty += Number(g.qty || 0);
      amount += Number(g.total || 0);
      settledAmount += gSettled;
      return {
        ship_date: g.ship_date,
        customer_name: g.customer_name || '',
        status: g.allSettled ? '已结清' : (g.anySettled ? '部分结清' : '待结清'),
        qty: Number(g.qty || 0),
        total: Number(g.total || 0),
        items: items
      };
    });
    amount = Math.round(amount * 100) / 100;
    settledAmount = Math.round(settledAmount * 100) / 100;

    const payload = {
      v: 1,
      title: '发货对账单',
      generated_at: OA.today(),
      supplier: {
        name: supplier.name || '', agent: supplier.agent || '',
        phone: supplier.phone || '', address: supplier.address || ''
      },
      customers: names,
      customer: customer,
      groups: payloadGroups,
      totals: {
        orders: payloadGroups.length,
        items: itemCount,
        qty: qty,
        amount: amount,
        settledAmount: settledAmount,
        unsettledAmount: Math.round((amount - settledAmount) * 100) / 100
      }
    };

    const token = makeShareToken();
    cloud.database.from('shared_reports').insert({
      token: token,
      title: payload.title,
      customer_name: primary || names.join('、'),
      payload: payload
    }).select().then(function (res) {
      if (res.error) throw res.error;
      showShareModal(token, payload);
      groups.forEach(function (g) { delete state.selectedOrderKeys[g.key]; });
      renderShipments();
    }).catch(function (error) {
      if (btn) btn.disabled = false;
      updateReportButton();
      OA.toast('生成报表失败：' + OA.dbError(error), 'error');
    });
  }

  // 分享链接必须保留当前访问凭据（sharecode），否则其它电脑打开会被拦截为“链接不完整”
  function buildShareUrl(token) {
    const u = new URL('share.html', location.href);
    const params = new URLSearchParams(location.search);
    params.set('t', token);
    u.search = params.toString();
    return u.href;
  }

  function showShareModal(token, payload) {
    const url = buildShareUrl(token);
    OA.$('#share-link-input').value = url;
    OA.$('#share-meta').textContent = (payload.customers.join('、') || '全部客户') + ' · ' +
      payload.totals.orders + ' 笔订单 · ' + payload.totals.items + ' 项产品 · 合计 ' + OA.money(payload.totals.amount) +
      (payload.totals.unsettledAmount > 0 ? ' · 待结清 ' + OA.money(payload.totals.unsettledAmount) : '');
    const nativeBtn = OA.$('#btn-native-share');
    if (nativeBtn) nativeBtn.style.display = (navigator.share ? '' : 'none');
    OA.openModal(OA.$('#report-share-modal'));
  }

  // 整笔订单结账：把组内尚未结账的记录全部标记为已结账
  function settleGroup(g) {
    const pending = g.items.filter(function (s) { return !s.settled; });
    if (!pending.length) { OA.toast('该订单已结账'); return; }
    Promise.all(pending.map(function (s) {
      return cloud.database.from('shipments').update({ settled: true }).eq('id', Number(s.id)).select();
    })).then(function (resList) {
      const errRes = resList.find(function (r) { return r && r.error; });
      if (errRes) throw errRes.error;
      OA.toast(pending.length > 1 ? '已将该订单 ' + pending.length + ' 项明细标记为结账' : '已标记为结账');
      loadAll();
    }).catch(function (error) { OA.toast('操作失败：' + OA.dbError(error), 'error'); });
  }

  // 整笔订单删除：删除组内全部记录
  function deleteGroup(g) {
    const ids = g.items.map(function (s) { return Number(s.id); });
    const msg = ids.length > 1
      ? '确定删除「' + g.customer_name + ' · ' + g.ship_date + '」这整笔订单共 ' + ids.length + ' 项明细吗？该操作不可撤销。'
      : '确定删除这条发货记录吗？该操作不可撤销。';
    if (!confirm(msg)) return;
    Promise.all(ids.map(function (id) {
      return cloud.database.from('shipments').delete().eq('id', id).select();
    })).then(function (resList) {
      const errRes = resList.find(function (r) { return r && r.error; });
      if (errRes) throw errRes.error;
      OA.toast(ids.length > 1 ? '已删除整笔订单（' + ids.length + ' 项）' : '记录已删除');
      loadAll();
    }).catch(function (error) { OA.toast('删除失败：' + OA.dbError(error), 'error'); });
  }

  // 根据合并分组生成合同：把客户、发货日期、明细型号/单价/数量带入合同模块
  function generateContractFromGroup(g) {
    if (typeof OA.contractFromSales !== 'function') {
      OA.toast('合同模块尚未加载，请刷新页面重试', 'error');
      return;
    }
    const customer = g.customer_name || '';
    const items = g.items.map(function (s) {
      const meta = state.prices.find(function (p) {
        return p.customer_name === customer && p.device_model === s.device_model;
      }) || state.prices.find(function (p) { return p.device_model === s.device_model; });
      return {
        model: s.device_model || '',
        name: (meta && meta.device_name) || '',
        price: String(s.unit_price == null ? '' : s.unit_price),
        qty: String(s.quantity == null ? '' : s.quantity),
        unit: (meta && meta.unit) || '台'
      };
    });
    OA.contractFromSales({
      customer_name: customer,
      ship_date: g.ship_date,
      date_cn: isoToCN(g.ship_date),
      remark: g.remarks.join('；'),
      items: items
    });
    const nav = document.querySelector('.nav-item[data-module="contract"]');
    if (nav) nav.click();
  }

  /* ---------- 客户单价表格 ---------- */
  function renderPrices() {
    let rows = state.prices.filter(function (p) {
      return !state.priceCustomerFilter || p.customer_name === state.priceCustomerFilter;
    });
    const body = OA.$('#price-body');
    body.innerHTML = rows.map(function (p) {
      return '<tr>' +
        '<td><strong>' + OA.esc(p.customer_name) + '</strong></td>' +
        '<td>' + OA.esc(p.device_model) + '</td>' +
        '<td class="ta-right"><strong class="amount">' + OA.money(p.unit_price) + '</strong></td>' +
        '<td class="muted">' + OA.esc(p.remark || '-') + '</td>' +
        '<td class="ta-center"><div class="row-actions">' +
          '<button class="link-btn" data-act="edit-price" data-id="' + p.id + '">编辑</button>' +
          '<button class="link-btn danger" data-act="del-price" data-id="' + p.id + '">删除</button>' +
        '</div></td>' +
      '</tr>';
    }).join('');
    OA.$('#price-empty').style.display = rows.length ? 'none' : '';
    OA.$$('[data-act]', body).forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.dataset.act === 'edit-price') {
          const p = state.prices.find(function (x) { return String(x.id) === String(btn.dataset.id); });
          openPriceModal(p);
        }
        if (btn.dataset.act === 'del-price') deletePrice(btn.dataset.id);
      });
    });
  }

  /* ---------- 弹窗操作 ---------- */
  // existing 可为单条记录、整组记录数组，或不传（新增）
  function openShipmentModal(existing) {
    const modal = OA.$('#shipment-modal');
    let items = [];
    if (Array.isArray(existing)) items = existing.filter(function (x) { return x && x.id != null && 'device_model' in x; });
    else if (existing && typeof existing === 'object' && existing.id != null && 'device_model' in existing) items = [existing];
    const first = items[0] || null;
    state.editingGroup = items.length ? items.slice() : null;
    OA.$('#shipment-modal-title').textContent = items.length
      ? (items.length > 1 ? '编辑发货订单（' + items.length + ' 项）' : '编辑发货记录')
      : '新增发货记录';
    OA.$('#btn-add-line').style.display = '';
    OA.$('#batch-hint').textContent = items.length ? '修改本笔订单的信息，可增减产品明细' : '可一次录入多个型号，输入型号自动带出该客户单价';

    OA.$('#f-customer').value = first ? (first.customer_name || '') : '';
    OA.$('#f-date').value = first ? String(first.ship_date || OA.today()).slice(0, 10) : OA.today();
    fillCourierSelect(first ? String(first.courier || '').trim() : '');
    OA.$('#f-tracking').value = first ? (first.tracking_no || '') : '';
    OA.$('#f-remark').value = first ? (first.remark || '') : '';
    OA.$('#f-settled').checked = first ? !!first.settled : false;
    hideShipmentError();
    buildCustomerOptions();
    buildModelList();

    const tbody = OA.$('#shipment-lines');
    tbody.innerHTML = '';
    if (items.length) {
      items.forEach(function (item) {
        addLine(false);
        const row = tbody.lastElementChild;
        row.dataset.id = item.id;
        row.querySelector('[data-field="model"]').value = item.device_model || '';
        row.querySelector('[data-field="price"]').value = Number(item.unit_price || 0).toFixed(2);
        row.querySelector('[data-field="qty"]').value = item.quantity || 1;
        row.dataset.priceManual = '1'; // 编辑时保留原单价，用户改型号会重新带价
        autoPriceLine(row);
      });
    } else {
      addLine(false);
    }
    updateBatchSummary();
    OA.openModal(modal);
    setTimeout(function () { OA.$('#f-customer').focus(); }, 50);
  }

  function hideShipmentError() { OA.$('#shipment-error').style.display = 'none'; }
  function showShipmentError(msg) {
    const el = OA.$('#shipment-error'); el.textContent = msg; el.style.display = '';
  }
  function hidePriceError() { OA.$('#price-error').style.display = 'none'; }
  function showPriceError(msg) {
    const el = OA.$('#price-error'); el.textContent = msg; el.style.display = '';
  }

  /**
   * 发货保存后，把本次的「客户 + 型号 + 单价」自动写入客户单价表。
   * 这样手动新增的型号、临时改过的单价都会被记住，下次选该型号自动带出新价格。
   * 同一批次内相同客户+型号只保留最后一条（去重）。
   */
  function syncPricesFromShipments(rows) {
    const map = {};
    rows.forEach(function (r) {
      if (!r.customer_name || !r.device_model || !(r.unit_price >= 0)) return;
      map[r.customer_name + '\u0000' + r.device_model] = {
        customer_name: r.customer_name,
        device_model: r.device_model,
        unit_price: r.unit_price
      };
    });
    const batch = Object.keys(map).map(function (k) { return map[k]; });
    if (!batch.length) return Promise.resolve({ error: null });
    return cloud.database.from('customer_prices').upsert(batch, { onConflict: 'customer_name,device_model' }).select();
  }

  function saveShipment() {
    const customer = OA.$('#f-customer').value.trim();
    if (!customer) { showShipmentError('请填写客户名称。'); return; }
    const date = OA.$('#f-date').value || OA.today();
    const courier = (OA.$('#f-courier').value || '').trim();
    const trackingNo = OA.$('#f-tracking').value.trim();
    const remark = OA.$('#f-remark').value.trim();
    const settled = OA.$('#f-settled').checked;
    const lineEls = OA.$$('.shipment-line');
    const rows = [];

    for (let i = 0; i < lineEls.length; i++) {
      const row = lineEls[i];
      const modelInput = row.querySelector('[data-field="model"]');
      const priceInput = row.querySelector('[data-field="price"]');
      const qtyInput = row.querySelector('[data-field="qty"]');
      const model = modelInput.value.trim();
      const priceRaw = priceInput.value.trim();
      // 完全空行直接跳过
      if (!model && !priceRaw && Number(qtyInput.value) === 1) continue;
      if (!model) { showShipmentError('第 ' + (i + 1) + ' 行请填写设备型号。'); return; }
      if (priceRaw === '' || !(Number(priceRaw) >= 0)) { showShipmentError('第 ' + (i + 1) + ' 行请填写有效的设备单价。'); return; }
      const qty = Number(qtyInput.value);
      if (!(qty >= 1)) { showShipmentError('第 ' + (i + 1) + ' 行数量至少为 1。'); return; }
      const price = Number(priceRaw);
      rows.push({
        _id: row.dataset.id ? Number(row.dataset.id) : null,
        customer_name: customer,
        device_model: model,
        unit_price: price,
        quantity: qty,
        total_price: Math.round(price * qty * 100) / 100,
        settled: settled,
        ship_date: date,
        courier: courier || null,
        tracking_no: trackingNo || null,
        remark: remark || null
      });
    }

    if (!rows.length) { showShipmentError('请至少填写一条发货明细。'); return; }
    hideShipmentError();

    const clean = function (r) { const o = Object.assign({}, r); delete o._id; return o; };
    const btn = OA.$('#btn-save-shipment');
    const isEdit = Array.isArray(state.editingGroup);
    btn.disabled = true; btn.textContent = '保存中...';

    let query;
    if (isEdit) {
      // 整笔订单编辑：已有明细逐条更新，新增行插入，被移除的明细删除
      const edits = rows.filter(function (r) { return r._id != null; });
      const adds = rows.filter(function (r) { return r._id == null; });
      const keepIds = edits.map(function (r) { return Number(r._id); });
      const removedIds = state.editingGroup.map(function (s) { return Number(s.id); })
        .filter(function (id) { return keepIds.indexOf(id) === -1; });
      const ops = [];
      edits.forEach(function (r) {
        ops.push(cloud.database.from('shipments').update(clean(r)).eq('id', Number(r._id)).select());
      });
      if (adds.length) ops.push(cloud.database.from('shipments').insert(adds.map(clean)).select());
      removedIds.forEach(function (id) {
        ops.push(cloud.database.from('shipments').delete().eq('id', id).select());
      });
      query = Promise.all(ops).then(function (resList) {
        const errRes = resList.find(function (r) { return r && r.error; });
        return errRes ? { error: errRes.error } : { error: null, data: [] };
      });
    } else {
      query = cloud.database.from('shipments').insert(rows.map(clean)).select();
    }

    query.then(function (res) {
      if (res.error) throw res.error;
      // 发货已入库：接着把本次单价自动记入客户单价表
      return syncPricesFromShipments(rows.map(clean)).then(function (priceRes) {
        if (priceRes && priceRes.error) throw priceRes.error;
        return true;
      }).catch(function (priceError) {
        // 单价记录失败不影响已保存的发货记录，仅提示
        OA.toast('发货已保存，但单价自动记录失败：' + OA.dbError(priceError), 'error');
        return false;
      });
    }).then(function () {
      // 自动把客户加入统一客户档案（若尚未建档）
      if (!OA.customerDB) return null;
      return OA.customerDB.ensure(customer).catch(function () { return null; });
    }).then(function () {
      btn.disabled = false;
      updateBatchSummary(); // 恢复按钮文案为「保存全部（N 条）」
      OA.closeModal(OA.$('#shipment-modal'));
      OA.toast(isEdit ? '订单已修改，单价与客户档案已同步' : '已保存 ' + rows.length + ' 条发货记录，客户单价与档案已自动记录');
      loadAll();
    }).catch(function (error) {
      btn.disabled = false;
      updateBatchSummary();
      showShipmentError(OA.dbError(error));
    });
  }

  function openPriceModal(existing) {
    const modal = OA.$('#price-modal');
    const form = OA.$('#price-form');
    form.reset();
    hidePriceError();
    buildCustomerOptions();
    if (existing) {
      OA.$('#price-modal-title').textContent = '编辑客户单价';
      OA.$('#p-customer').value = existing.customer_name;
      OA.$('#p-model').value = existing.device_model;
      OA.$('#p-price').value = Number(existing.unit_price).toFixed(2);
      OA.$('#p-remark').value = existing.remark || '';
      OA.$('#p-model').readOnly = true;
      OA.$('#p-customer').readOnly = true;
      modal.dataset.editId = existing.id;
    } else {
      OA.$('#price-modal-title').textContent = '新增客户单价';
      OA.$('#p-model').readOnly = false;
      OA.$('#p-customer').readOnly = false;
      delete modal.dataset.editId;
    }
    OA.openModal(modal);
    setTimeout(function () { OA.$('#p-customer').focus(); }, 50);
  }

  function savePrice() {
    const customer = OA.$('#p-customer').value.trim();
    const model = OA.$('#p-model').value.trim();
    const price = Number(OA.$('#p-price').value);
    const remark = OA.$('#p-remark').value.trim();
    if (!customer || !model) { showPriceError('请填写客户名称和设备型号。'); return; }
    if (!(price >= 0)) { showPriceError('请填写有效的单价。'); return; }
    hidePriceError();

    const modal = OA.$('#price-modal');
    const editId = modal.dataset.editId;
    const payload = { unit_price: price, remark: remark || null };
    let promise;
    if (editId) {
      promise = cloud.database.from('customer_prices').update(payload).eq('id', Number(editId)).select();
    } else {
      payload.customer_name = customer; payload.device_model = model;
      promise = cloud.database.from('customer_prices').insert(payload).select();
    }
    const btn = OA.$('#btn-save-price');
    btn.disabled = true; btn.textContent = '保存中...';
    promise.then(function (res) {
      btn.disabled = false; btn.textContent = '保存';
      if (res.error) throw res.error;
      const affected = Array.isArray(res.data) ? res.data : [];
      if (editId && affected.length === 0) { showPriceError('未找到该记录或无权修改。'); return; }
      OA.closeModal(modal);
      OA.toast(editId ? '单价已更新' : '客户单价已添加');
      loadAll();
    }).catch(function (error) {
      btn.disabled = false; btn.textContent = '保存';
      showPriceError(OA.dbError(error));
    });
  }

  /* ---------- 行操作 ---------- */
  function markSettled(id) {
    cloud.database.from('shipments').update({ settled: true }).eq('id', Number(id)).select().then(function (res) {
      if (res.error) throw res.error;
      const affected = Array.isArray(res.data) ? res.data : [];
      if (!affected.length) { OA.toast('未找到该记录或无权操作。', 'error'); return; }
      OA.toast('已标记为结账');
      loadAll();
    }).catch(function (error) { OA.toast('操作失败：' + OA.dbError(error), 'error'); });
  }

  function deleteShipment(id) {
    if (!confirm('确定删除这条发货记录吗？该操作不可撤销。')) return;
    cloud.database.from('shipments').delete().eq('id', Number(id)).select().then(function (res) {
      if (res.error) throw res.error;
      const affected = Array.isArray(res.data) ? res.data : [];
      if (!affected.length) { OA.toast('未找到该记录或无权操作。', 'error'); return; }
      OA.toast('记录已删除');
      loadAll();
    }).catch(function (error) { OA.toast('删除失败：' + OA.dbError(error), 'error'); });
  }

  function deletePrice(id) {
    if (!confirm('确定删除这条客户单价吗？该操作不可撤销。')) return;
    cloud.database.from('customer_prices').delete().eq('id', Number(id)).select().then(function (res) {
      if (res.error) throw res.error;
      const affected = Array.isArray(res.data) ? res.data : [];
      if (!affected.length) { OA.toast('未找到该记录或无权操作。', 'error'); return; }
      OA.toast('单价已删除');
      loadAll();
    }).catch(function (error) { OA.toast('删除失败：' + OA.dbError(error), 'error'); });
  }

  /* ================= 本地导入功能 ================= */

  function hideImportError() { OA.$('#import-error').style.display = 'none'; }
  function showImportError(msg) {
    const el = OA.$('#import-error'); el.textContent = msg; el.style.display = '';
  }

  function openImportModal() {
    resetImportFile();
    state.importType = 'shipments';
    OA.$$('#import-type .seg').forEach(function (s) {
      s.classList.toggle('active', s.dataset.value === 'shipments');
    });
    updateTemplateHint();
    OA.openModal(OA.$('#import-modal'));
  }

  function updateTemplateHint() {
    const hint = OA.$('#template-hint');
    if (state.importType === 'shipments') {
      hint.textContent = '必填：客户名称；建议填写 设备型号、设备单价、设备数量。总价留空将按「单价 × 数量」自动计算。';
    } else {
      hint.textContent = '必填：客户名称、设备型号、设备单价。同一客户 + 型号若已存在，将被更新。';
    }
  }

  function resetImportFile() {
    state.importRows = [];
    const fi = OA.$('#import-file');
    if (fi) fi.value = '';
    OA.$('#import-file-name').textContent = '点击选择文件，或将文件拖到此处';
    OA.$('#import-file-name').className = '';
    OA.$('#import-preview').style.display = 'none';
    OA.$('#btn-do-import').disabled = true;
    OA.$('#btn-do-import').textContent = '确认导入';
    hideImportError();
  }

  /** 下载 CSV 模板（带 BOM，Excel 打开不乱码） */
  function downloadTemplate() {
    const rows = TEMPLATE_SAMPLE[state.importType];
    const csv = '\uFEFF' + rows.map(function (r) {
      return r.map(function (cell) {
        const s = String(cell);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    }).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = (state.importType === 'shipments' ? '发货记录' : '客户单价') + '导入模板.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    OA.toast('模板已下载');
  }

  /** 读取文件 -> 二维数组 */
  function readImportFile(file) {
    return new Promise(function (resolve, reject) {
      const name = (file.name || '').toLowerCase();
      const reader = new FileReader();
      reader.onerror = function () { reject(new Error('文件读取失败')); };
      if (/\.csv$/.test(name)) {
        reader.onload = function () { resolve(parseCSV(String(reader.result || ''))); };
        reader.readAsText(file, 'UTF-8');
      } else if (/\.xlsx$|\.xls$/.test(name)) {
        reader.onload = function () {
          try {
            if (typeof XLSX === 'undefined') throw new Error('Excel 解析组件未加载，请检查网络后重试');
            const wb = XLSX.read(new Uint8Array(reader.result), { type: 'array' });
            const ws = wb.Sheets[wb.SheetNames[0]];
            if (!ws) throw new Error('文件中没有可读取的工作表');
            resolve(XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false }));
          } catch (e) { reject(e); }
        };
        reader.readAsArrayBuffer(file);
      } else {
        reject(new Error('不支持的文件格式，请选择 .xlsx / .xls / .csv'));
      }
    });
  }

  /** CSV 解析（支持引号、逗号、换行与 BOM） */
  function parseCSV(text) {
    text = String(text).replace(/^\uFEFF/, '');
    const rows = [];
    let row = [], field = '', inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += c;
      } else {
        if (c === '"') inQuotes = true;
        else if (c === ',') { row.push(field); field = ''; }
        else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
        else if (c === '\r') { /* 忽略 */ }
        else field += c;
      }
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) {
      return r.some(function (cell) { return String(cell).trim() !== ''; });
    });
  }

  function normHeader(s) {
    return String(s == null ? '' : s).trim().toLowerCase().replace(/[\s_\-（）()]/g, '');
  }

  function parseNumber(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    const s = String(v).replace(/[¥￥,，\s元]/g, '');
    if (s === '' || !isFinite(Number(s))) return null;
    return Number(s);
  }

  function parseDate(v) {
    if (!v && v !== 0) return '';
    if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10);
    let s = String(v).trim();
    let m = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
    if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    // Excel 序列号日期
    if (/^\d+(\.\d+)?$/.test(s)) {
      const n = Number(s);
      if (n > 20000 && n < 80000) {
        const d = new Date(Date.UTC(1899, 11, 30) + n * 86400000);
        return d.toISOString().slice(0, 10);
      }
    }
    return '';
  }

  function parseSettled(v) {
    if (typeof v === 'boolean') return v;
    const s = String(v == null ? '' : v).trim().toLowerCase();
    return ['是', '已结账', '已结', '结清', 'true', '1', 'yes', 'y', '√'].indexOf(s) !== -1;
  }

  /** 将二维数组解析为校验后的记录 */
  function parseImportRows(matrix) {
    if (!matrix || matrix.length < 2) throw new Error('文件为空或缺少数据行（需包含表头）');
    const fields = IMPORT_FIELDS[state.importType];
    const header = matrix[0].map(normHeader);
    const indexMap = {};
    const missing = [];
    fields.forEach(function (f) {
      let idx = -1;
      for (let i = 0; i < header.length; i++) {
        if (f.aliases.some(function (a) { return normHeader(a) === header[i]; })) { idx = i; break; }
      }
      if (idx === -1 && f.required) missing.push(f.label);
      indexMap[f.key] = idx;
    });
    if (missing.length) throw new Error('缺少必填列：' + missing.join('、') + '。请下载模板核对表头。');

    const seen = {};
    return matrix.slice(1).map(function (r, i) {
      const lineNo = i + 2;
      const get = function (key) {
        const idx = indexMap[key];
        return idx === -1 || idx >= r.length ? '' : r[idx];
      };
      const errors = [];
      const rec = {};
      fields.forEach(function (f) {
        const raw = get(f.key);
        if (f.key === 'ship_date') rec.ship_date = parseDate(raw) || OA.today();
        else if (f.key === 'settled') rec.settled = parseSettled(raw);
        else if (f.key === 'remark') rec.remark = String(raw == null ? '' : raw).trim() || null;
        else if (f.key === 'courier' || f.key === 'tracking_no') rec[f.key] = String(raw == null ? '' : raw).trim() || null;
        else if (f.key === 'customer_name' || f.key === 'device_model') rec[f.key] = String(raw == null ? '' : raw).trim();
        else {
          const n = parseNumber(raw);
          rec[f.key] = n;
          const hadValue = raw !== null && raw !== undefined && String(raw).trim() !== '';
          if (hadValue && n === null) errors.push(f.label + '格式不正确');
          else if (f.required && n === null) errors.push(f.label + '不能为空');
          else if (n !== null && n < 0) errors.push(f.label + '不能为负');
        }
      });
      // 必填文本校验
      fields.forEach(function (f) {
        if (f.required && (f.key === 'customer_name' || f.key === 'device_model') && !rec[f.key]) {
          errors.push(f.label + '不能为空');
        }
      });

      if (state.importType === 'shipments') {
        if (rec.unit_price === null) rec.unit_price = 0;
        if (rec.quantity === null) rec.quantity = 1;
        if (rec.quantity !== null && rec.quantity < 1) errors.push('设备数量至少为 1');
        if (rec.total_price === null || rec.total_price === undefined) {
          rec.total_price = Math.round(rec.unit_price * rec.quantity * 100) / 100;
        } else if (rec.total_price < 0) errors.push('设备总价不能为负');
      }

      // 客户单价：同文件内客户+型号去重，后者覆盖前者
      let dup = false;
      if (state.importType === 'prices' && rec.customer_name && rec.device_model) {
        const k = rec.customer_name + '\u0000' + rec.device_model;
        if (seen[k]) dup = true;
        seen[k] = true;
      }
      return { line: lineNo, data: rec, errors: errors, duplicate: dup, valid: errors.length === 0 && !dup };
    });
  }

  function handleImportFile(file) {
    hideImportError();
    const nameEl = OA.$('#import-file-name');
    nameEl.textContent = '正在解析：' + file.name + ' ...';
    nameEl.className = '';
    readImportFile(file).then(function (matrix) {
      const rows = parseImportRows(matrix);
      state.importRows = rows;
      const validCount = rows.filter(function (r) { return r.valid; }).length;
      nameEl.textContent = file.name + '（共 ' + rows.length + ' 行）';
      nameEl.className = 'ok';
      renderImportPreview();
    }).catch(function (error) {
      state.importRows = [];
      nameEl.textContent = '点击选择文件，或将文件拖到此处';
      OA.$('#import-preview').style.display = 'none';
      OA.$('#btn-do-import').disabled = true;
      showImportError(error.message || '文件解析失败');
    });
  }

  function renderImportPreview() {
    const fields = IMPORT_FIELDS[state.importType];
    const showKeys = state.importType === 'shipments'
      ? ['ship_date', 'customer_name', 'device_model', 'unit_price', 'quantity', 'total_price', 'settled']
      : ['customer_name', 'device_model', 'unit_price'];
    const valid = state.importRows.filter(function (r) { return r.valid; });
    const invalid = state.importRows.length - valid.length;
    OA.$('#import-preview-summary').innerHTML =
      '共 <b>' + state.importRows.length + '</b> 行，可导入 <b class="ok">' + valid.length + '</b> 行' +
      (invalid ? '，<b class="err">' + invalid + '</b> 行有问题（将跳过）' : '');

    const head = '<tr><th>行号</th><th>状态</th>' +
      showKeys.map(function (k) {
        const f = fields.find(function (x) { return x.key === k; });
        return '<th>' + OA.esc(f ? f.label : k) + '</th>';
      }).join('') + '</tr>';
    const body = state.importRows.slice(0, 100).map(function (r) {
      let status = '<span class="pill green">可导入</span>';
      if (r.duplicate) status = '<span class="pill amber">重复跳过</span>';
      else if (!r.valid) status = '<span class="pill red" title="' + OA.esc(r.errors.join('；')) + '">错误</span>';
      const cells = showKeys.map(function (k) {
        let v = r.data[k];
        if (k === 'unit_price' || k === 'total_price') v = v === null ? '-' : OA.money(v);
        else if (k === 'settled') v = v ? '<span class="pill green">已结账</span>' : '<span class="pill amber">未结账</span>';
        else if (k === 'quantity') v = v === null ? '-' : OA.num(v);
        return '<td>' + (k === 'settled' ? v : OA.esc(v === null || v === undefined ? '' : v)) + '</td>';
      }).join('');
      const errText = r.errors.length ? ' title="' + OA.esc(r.errors.join('；')) + '"' : '';
      return '<tr' + errText + '><td>' + r.line + '</td><td>' + status + '</td>' + cells + '</tr>';
    }).join('');
    OA.$('#import-preview-table').innerHTML = head + body +
      (state.importRows.length > 100 ? '<tr><td colspan="' + (showKeys.length + 2) + '" class="ta-center muted">仅预览前 100 行，导入将处理全部数据</td></tr>' : '');
    OA.$('#import-preview').style.display = '';
    OA.$('#btn-do-import').disabled = valid.length === 0;
    OA.$('#btn-do-import').textContent = '确认导入 ' + valid.length + ' 条';
  }

  function doImport() {
    const valid = state.importRows.filter(function (r) { return r.valid; });
    if (!valid.length) return;
    const btn = OA.$('#btn-do-import');
    btn.disabled = true;
    btn.textContent = '导入中...';
    hideImportError();

    const isShipments = state.importType === 'shipments';
    const payloads = valid.map(function (r) {
      const d = r.data;
      if (isShipments) {
        return {
          customer_name: d.customer_name, device_model: d.device_model || '',
          unit_price: d.unit_price, quantity: d.quantity, total_price: d.total_price,
          settled: !!d.settled, ship_date: d.ship_date || OA.today(),
          courier: d.courier || null, tracking_no: d.tracking_no || null,
          remark: d.remark || null
        };
      }
      return {
        customer_name: d.customer_name, device_model: d.device_model,
        unit_price: d.unit_price, remark: d.remark || null
      };
    });
    const table = isShipments ? 'shipments' : 'customer_prices';

    // 分批插入，避免单次请求过大
    const BATCH = 100;
    let index = 0;
    let imported = 0;
    function nextBatch() {
      if (index >= payloads.length) {
        btn.disabled = false;
        btn.textContent = '确认导入';
        OA.closeModal(OA.$('#import-modal'));
        OA.toast('成功导入 ' + imported + ' 条' + (isShipments ? '发货记录' : '客户单价'));
        loadAll();
        return;
      }
      const batch = payloads.slice(index, index + BATCH);
      let p;
      if (!isShipments) {
        // 客户单价：同客户+型号已存在则更新
        p = cloud.database.from(table).upsert(batch, { onConflict: 'customer_name,device_model' }).select();
      } else {
        p = cloud.database.from(table).insert(batch).select();
      }
      p.then(function (res) {
        if (res.error) throw res.error;
        imported += (res.data || []).length || batch.length;
        index += BATCH;
        nextBatch();
      }).catch(function (error) {
        btn.disabled = false;
        btn.textContent = '确认导入 ' + valid.length + ' 条';
        if (imported > 0) OA.toast('已导入 ' + imported + ' 条，剩余部分失败', 'error');
        showImportError('导入失败：' + OA.dbError(error));
      });
    }
    nextBatch();
  }

  OA.registerModule({
    id: 'sales',
    name: '销售管理',
    desc: '发货记录与客户单价',
    icon: icon,
    render: render,
    mount: mount
  });
})(window);

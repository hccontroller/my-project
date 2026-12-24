/**
 * 合同管理模块（由独立「合同自动生成系统」移植而来）
 * - 客户开票信息档案（contract_customers），与销售模块共享客户名称
 * - 型号单价与设备名称/单位复用共享表 customer_prices（本客户优先、其他客户兜底）
 * - 产品明细多行、金额自动计算 + 人民币大写
 * - 生成合同：浏览器端用 SheetJS 生成「简版 Excel」直接下载；
 *   另可导出合同数据 JSON，交给项目内 contract-tool 用本机 WPS/Excel 生成 100% 保真（含公章）的正式合同
 * - 合同记录云端存档，可载入修改、重新下载、删除
 */
(function (global) {
  'use strict';
  const OA = global.OA;

  /* ---------- 默认供方信息与合同条款（来自原软件 config.json） ---------- */
  const DEFAULT_SUPPLIER = {
    name: '赤峰恒邦电子科技有限公司',
    agent: '王猛',
    address: '内蒙古赤峰市松山区五金机电城二期',
    bank: '中国工商银行赤峰王府支行',
    account: '0605241709100015195',
    tax_no: '150404072570002',
    phone: '0476-2864212',
    fax: ''
  };
  OA.CONTRACT_SUPPLIER = Object.assign({}, DEFAULT_SUPPLIER);
  const DEFAULT_TERMS = {
    transport: '运输方式：乙方负责运输至甲方指定地点。',
    acceptance: '验收说明：以产品技术参数为验收标准，甲方收到货一周内检验，并及时反馈给乙方，如有质量问题，乙方应及时予以调换',
    warranty: '保修：自购买日起，质保1年，由甲方负责运费，乙方负责维修。',
    legal1: '1.本合同依法签订，即具法律效力，买卖双方必须按照本合同的约定全面履行义务，任何一方不得擅自变更或解除。凡因本合同引起的或与本合同有关的任何争议，向甲方所在地人民法院起诉。本合同自签订之日起生效。',
    legal2: '2.本合同一式两份，甲乙双方各执一份。'
  };
  const DEFAULT_REMARK = '含增值税普通发票';
  const DEFAULT_DELIVERY = '款到一周内发货。';
  const NO_PREFIX = 'HC';

  const icon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h6"/></svg>';

  const state = {
    customers: [],   // contract_customers
    prices: [],      // customer_prices（共享，含 device_name / unit）
    contracts: [],   // contracts
    loaded: false,
    editingId: null
  };

  function blankItem() { return { model: '', name: '', price: '', qty: '', unit: '台' }; }
  function blankDraft() {
    return {
      customer: '', contract_no: '', date: '', remark: DEFAULT_REMARK, delivery: DEFAULT_DELIVERY,
      items: [blankItem()],
      buyer: { agent: '', address: '', bank: '', account: '', tax_no: '', phone: '', fax: '' },
      supplier: Object.assign({}, DEFAULT_SUPPLIER),
      terms: Object.assign({}, DEFAULT_TERMS)
    };
  }
  let draft = blankDraft();
  let pendingFromSales = null; // 销售记录「生成合同」传入的预填数据，待合同模块加载完成后应用

  // 供销售模块调用：把一条销售记录（合并分组）转换为合同草稿
  OA.contractFromSales = function (payload) {
    pendingFromSales = payload || null;
  };

  /* ---------- 中文大写金额 ---------- */
  function groupToChinese(g) {
    const nums = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖'];
    const radix = ['', '拾', '佰', '仟'];
    let s = '', zero = false;
    for (let i = 3; i >= 0; i--) {
      const d = Math.floor(g / Math.pow(10, i)) % 10;
      if (d === 0) { if (s) zero = true; }
      else {
        if (zero) { s += '零'; zero = false; }
        s += nums[d] + radix[i];
      }
    }
    return s;
  }
  function toChineseAmount(n) {
    n = Number(n) || 0;
    n = Math.round(n * 100) / 100;
    const nums = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖'];
    const bigUnits = ['', '万', '亿', '兆'];
    const integer = Math.floor(n);
    const decimal = Math.round((n - integer) * 100);
    let s = '';
    if (integer === 0) {
      s = '零元';
    } else {
      const groups = [];
      let tmp = integer;
      while (tmp > 0) { groups.push(tmp % 10000); tmp = Math.floor(tmp / 10000); }
      const parts = [];
      for (let g = groups.length - 1; g >= 0; g--) {
        const val = groups[g];
        const gs = groupToChinese(val);
        if (gs) {
          if (parts.length && val < 1000) parts.push('零');
          parts.push(gs + bigUnits[g]);
        } else if (parts.length && parts[parts.length - 1] !== '零') {
          parts.push('零');
        }
      }
      s = parts.join('').replace(/零+$/, '') + '元';
    }
    if (decimal === 0) s += '整';
    else {
      const jiao = Math.floor(decimal / 10), fen = decimal % 10;
      if (jiao) s += nums[jiao] + '角';
      else if (fen) s += '零';
      if (fen) s += nums[fen] + '分';
    }
    return s;
  }
  function rowAmount(it) {
    return Math.round((Number(it.price) || 0) * (Number(it.qty) || 0) * 100) / 100;
  }
  function calcTotal() {
    return Math.round(draft.items.reduce(function (s, it) { return s + rowAmount(it); }, 0) * 100) / 100;
  }
  function todayCN() {
    const d = new Date();
    return d.getFullYear() + '年' + String(d.getMonth() + 1).padStart(2, '0') + '月' + String(d.getDate()).padStart(2, '0') + '日';
  }
  function dateCompact(s) {
    const digits = String(s || '').replace(/\D/g, '');
    return digits.length >= 8 ? digits.slice(0, 8) : OA.today().replace(/-/g, '');
  }
  function amountLabel(total) {
    const s = Number(total || 0).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    return s || '0';
  }
  function safeName(s) { return String(s || '').replace(/[\\/:*?"<>|\r\n\t]/g, '').trim(); }
  function nextContractNo() {
    const now = new Date();
    const compact = String(now.getFullYear()) + String(now.getMonth() + 1).padStart(2, '0') + String(now.getDate()).padStart(2, '0');
    const todayCN = now.getFullYear() + '年' + String(now.getMonth() + 1).padStart(2, '0') + '月' + String(new Date().getDate()).padStart(2, '0') + '日';
    const cnt = state.contracts.filter(function (c) { return c.sign_date === todayCN || dateCompact(c.sign_date) === compact; }).length;
    return NO_PREFIX + '-' + compact + String(cnt + 1).padStart(4, '0');
  }
  function dateTouched() { return !!(draft.date && draft.date !== todayCN()); }

  /* ---------- 渲染骨架 ---------- */
  function render() {
    return `
    <div class="module" id="contract-module">
      <div class="page-head">
        <div>
          <h1>合同管理</h1>
          <p>填写客户与产品信息，一键生成产品订货合同；客户开票信息与型号单价自动记忆</p>
        </div>
        <div class="head-actions">
          <button class="btn btn-ghost" id="ct-btn-refresh" title="刷新档案与合同记录">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/></svg>
            刷新
          </button>
        </div>
      </div>

      <div class="contract-layout">
        <div class="contract-main">
          <!-- 01 基本信息 -->
          <section class="card ct-card">
            <div class="ct-card-head"><span class="ct-step">01</span><h2>基本信息</h2><span class="ct-hint">带 <em>*</em> 为必填项</span></div>
            <div class="ct-grid ct-grid-3">
              <div class="field">
                <label>客户名称（甲方）<em>*</em><span class="ct-archive-tag" id="ct-archive-tag"></span></label>
                <input type="text" class="input" id="ct-customer" data-bind="customer" placeholder="输入客户名称，自动带出开票信息" autocomplete="off">
                <div class="ct-tip" id="ct-customer-tip">输入已有客户自动填充开票信息；新客户在生成合同后自动存档</div>
              </div>
              <div class="field"><label>合同编号</label><input type="text" class="input" data-bind="contract_no" placeholder="自动生成，可修改" autocomplete="off"></div>
              <div class="field"><label>签订日期</label><input type="text" class="input" data-bind="date" placeholder="2026年12月17日" autocomplete="off"></div>
            </div>
            <div class="ct-grid ct-grid-2">
              <div class="field"><label>备注（发票说明等）</label><input type="text" class="input" data-bind="remark" placeholder="含增值税普通发票" autocomplete="off"></div>
              <div class="field"><label>供货周期及货款</label><input type="text" class="input" data-bind="delivery" placeholder="款到一周内发货。" autocomplete="off"></div>
            </div>
          </section>

          <!-- 02 产品明细 -->
          <section class="card ct-card">
            <div class="ct-card-head"><span class="ct-step">02</span><h2>产品明细</h2><span class="ct-hint">单价 × 数量 自动计算，支持多行</span></div>
            <div class="ct-table-wrap">
              <table class="ct-items-table">
                <thead><tr>
                  <th class="c-idx">序号</th><th>设备型号</th><th>设备名称 / 技术参数</th>
                  <th class="c-num">单价（元）</th><th class="c-num">数量</th><th class="c-unit">单位</th>
                  <th class="c-num">总价（元）</th><th class="c-op"></th>
                </tr></thead>
                <tbody id="ct-items-body"></tbody>
              </table>
            </div>
            <button type="button" class="btn btn-ghost btn-sm ct-add-line" id="ct-btn-add">＋ 添加一行</button>
            <div class="ct-total-bar">
              <div>共 <b id="ct-item-count">0</b> 项产品</div>
              <div><span>合计金额</span> <strong id="ct-total">¥0.00</strong> <em id="ct-total-cn">零元整</em></div>
            </div>
          </section>

          <!-- 03 甲方信息 -->
          <section class="card ct-card ct-collapsible collapsed" id="ct-sec-buyer">
            <div class="ct-card-head ct-toggle" data-target="ct-buyer-body">
              <span class="ct-step">03</span><h2>甲方开票 / 联系信息</h2><span class="ct-hint">选填 · 写入合同签章区左栏</span><span class="ct-chev">▾</span>
            </div>
            <div class="ct-card-body" id="ct-buyer-body">
              <div class="ct-grid ct-grid-3">
                <div class="field"><label>授权经办人</label><input class="input" data-bind="buyer.agent" autocomplete="off"></div>
                <div class="field"><label>地址</label><input class="input" data-bind="buyer.address" autocomplete="off"></div>
                <div class="field"><label>开户行</label><input class="input" data-bind="buyer.bank" autocomplete="off"></div>
                <div class="field"><label>帐号</label><input class="input" data-bind="buyer.account" autocomplete="off"></div>
                <div class="field"><label>税号</label><input class="input" data-bind="buyer.tax_no" autocomplete="off"></div>
                <div class="field"><label>电话</label><input class="input" data-bind="buyer.phone" autocomplete="off"></div>
                <div class="field"><label>传真</label><input class="input" data-bind="buyer.fax" autocomplete="off"></div>
              </div>
            </div>
          </section>

          <!-- 04 更多设置 -->
          <section class="card ct-card ct-collapsible collapsed" id="ct-sec-more">
            <div class="ct-card-head ct-toggle" data-target="ct-more-body">
              <span class="ct-step">04</span><h2>更多设置</h2><span class="ct-hint">供方信息、合同条款 · 一般无需修改</span><span class="ct-chev">▾</span>
            </div>
            <div class="ct-card-body" id="ct-more-body">
              <div class="ct-sub-title">乙方（供方）固定信息</div>
              <div class="ct-grid ct-grid-3">
                <div class="field"><label>供方名称</label><input class="input" data-bind="supplier.name" autocomplete="off"></div>
                <div class="field"><label>授权经办人</label><input class="input" data-bind="supplier.agent" autocomplete="off"></div>
                <div class="field"><label>地址</label><input class="input" data-bind="supplier.address" autocomplete="off"></div>
                <div class="field"><label>开户行</label><input class="input" data-bind="supplier.bank" autocomplete="off"></div>
                <div class="field"><label>帐号</label><input class="input" data-bind="supplier.account" autocomplete="off"></div>
                <div class="field"><label>税号</label><input class="input" data-bind="supplier.tax_no" autocomplete="off"></div>
                <div class="field"><label>电话</label><input class="input" data-bind="supplier.phone" autocomplete="off"></div>
                <div class="field"><label>传真</label><input class="input" data-bind="supplier.fax" autocomplete="off"></div>
              </div>
              <div class="ct-sub-title">合同条款</div>
              <div class="ct-grid ct-grid-2">
                <div class="field"><label>运输方式</label><input class="input" data-bind="terms.transport" autocomplete="off"></div>
                <div class="field"><label>保修</label><input class="input" data-bind="terms.warranty" autocomplete="off"></div>
              </div>
              <div class="ct-grid ct-grid-1">
                <div class="field"><label>验收说明</label><textarea class="input" data-bind="terms.acceptance" rows="2"></textarea></div>
                <div class="field"><label>法律效力条款</label><textarea class="input" data-bind="terms.legal1" rows="3"></textarea></div>
                <div class="field"><label>份数条款</label><input class="input" data-bind="terms.legal2" autocomplete="off"></div>
              </div>
            </div>
          </section>

          <!-- 操作栏 -->
          <section class="card ct-action-card">
            <div>
              <div class="ct-action-title">填写完成后生成合同</div>
              <div class="ct-action-sub">下载带公章的 PDF（仅乙方盖章，内部使用）；正式对外合同请用电子签章或本地保真工具</div>
            </div>
            <div class="ct-action-btns">
              <button type="button" class="btn btn-ghost btn-sm" id="ct-btn-example">载入示例</button>
              <button type="button" class="btn btn-ghost btn-sm" id="ct-btn-clear">清空</button>
              <button type="button" class="btn btn-ghost btn-sm" id="ct-btn-export">导出数据（本地保真）</button>
              <button type="button" class="btn btn-ghost btn-sm" id="ct-btn-generate">生成合同 Excel</button>
              <button type="button" class="btn btn-primary" id="ct-btn-pdf">下载合同 PDF（带公章）</button>
            </div>
          </section>
        </div>

        <!-- 侧栏：客户档案 + 合同记录 -->
        <aside class="contract-side">
          <section class="card ct-side-card">
            <div class="ct-side-head"><h2>客户档案</h2><span class="ct-badge" id="ct-customer-count">0</span></div>
            <div class="ct-side-note">与销售管理共享客户名称；开票信息单独存档</div>
            <div class="ct-list" id="ct-customer-list"><div class="ct-empty">加载中…</div></div>
          </section>
          <section class="card ct-side-card">
            <div class="ct-side-head"><h2>合同记录</h2><span class="ct-badge" id="ct-contract-count">0</span></div>
            <div class="ct-side-note">已生成的合同云端存档，点击「载入」可修改</div>
            <div class="ct-list" id="ct-contract-list"><div class="ct-empty">加载中…</div></div>
          </section>
        </aside>
      </div>
    </div>`;
  }

  /* ---------- 渲染明细行 ---------- */
  function renderItems(root) {
    const body = OA.$('#ct-items-body', root);
    if (!body) return;
    body.innerHTML = draft.items.map(function (it, i) {
      return `<tr data-index="${i}">
        <td class="idx">${i + 1}</td>
        <td><input class="input row-input ct-f-model" data-f="model" value="${OA.esc(it.model)}" placeholder="输入型号自动带价" autocomplete="off"></td>
        <td><input class="input row-input" data-f="name" value="${OA.esc(it.name)}" placeholder="设备名称 / 技术参数" autocomplete="off"></td>
        <td><input class="input row-input num" data-f="price" value="${OA.esc(it.price)}" placeholder="0.00" inputmode="decimal" autocomplete="off"></td>
        <td><input class="input row-input num" data-f="qty" value="${OA.esc(it.qty)}" placeholder="0" inputmode="decimal" autocomplete="off"></td>
        <td><input class="input row-input unit" data-f="unit" value="${OA.esc(it.unit)}" placeholder="台" autocomplete="off"></td>
        <td class="amount" data-amount>${OA.money(rowAmount(it))}</td>
        <td><button type="button" class="ct-del" data-act="del" title="删除本行">×</button></td>
      </tr>`;
    }).join('');
    recalc(root);
  }
  function recalc(root) {
    let total = 0, count = 0;
    (draft.items || []).forEach(function (it) {
      total += rowAmount(it);
      if (it.model || it.name || it.price || it.qty) count++;
    });
    total = Math.round(total * 100) / 100;
    const t = OA.$('#ct-total', root), cn = OA.$('#ct-total-cn', root), c = OA.$('#ct-item-count', root);
    if (t) t.textContent = OA.money(total);
    if (cn) cn.textContent = toChineseAmount(total);
    if (c) c.textContent = count;
    OA.$$('#ct-items-body tr', root).forEach(function (tr) {
      const i = Number(tr.dataset.index);
      const cell = OA.$('[data-amount]', tr);
      if (cell && draft.items[i]) cell.textContent = OA.money(rowAmount(draft.items[i]));
    });
    return total;
  }
  function fillForm(root) {
    OA.$$('[data-bind]', root).forEach(function (el) {
      const path = el.dataset.bind.split('.');
      let v = draft;
      for (let i = 0; i < path.length; i++) v = v == null ? undefined : v[path[i]];
      el.value = v == null ? '' : v;
    });
    updateArchiveTag(root);
    recalc(root);
  }
  function readForm(root) {
    OA.$$('[data-bind]', root).forEach(function (el) {
      const path = el.dataset.bind.split('.');
      let cur = draft;
      for (let i = 0; i < path.length - 1; i++) {
        if (!cur[path[i]] || typeof cur[path[i]] !== 'object') cur[path[i]] = {};
        cur = cur[path[i]];
      }
      cur[path[path.length - 1]] = el.value;
    });
  }
  function updateArchiveTag(root) {
    const tag = OA.$('#ct-archive-tag', root);
    if (!tag) return;
    const name = (draft.customer || '').trim();
    if (!name) { tag.textContent = ''; tag.className = 'ct-archive-tag'; return; }
    const known = state.customers.find(function (c) { return c.name === name; });
    if (known) { tag.textContent = '✓ 已有档案'; tag.className = 'ct-archive-tag known'; }
    else { tag.textContent = '＋ 新客户 · 生成后存档'; tag.className = 'ct-archive-tag new'; }
  }

  /* ---------- 数据加载 ---------- */
  function loadAll(root) {
    const btn = OA.$('#ct-btn-refresh', root);
    if (btn) { btn.disabled = true; }
    Promise.all([
      cloud.database.from('contract_customers').select('*').order('updated_at', { ascending: false }),
      cloud.database.from('customer_prices').select('*').order('customer_name', { ascending: true }),
      cloud.database.from('contracts').select('*').order('created_at', { ascending: false }),
      OA.customerDB ? OA.customerDB.reload().catch(function () { return null; }) : Promise.resolve(null)
    ]).then(function (res) {
      if (res[0].error) throw res[0].error;
      if (res[1].error) throw res[1].error;
      if (res[2].error) throw res[2].error;
      // 以统一客户库为基准，合并合同开票档案：客户列表来自 customers，开票字段优先取 contract_customers
      const ccList = res[0].data || [];
      const unified = OA.customerDB ? OA.customerDB.snapshot() : [];
      const merged = {};
      unified.forEach(function (c) {
        merged[c.name] = {
          name: c.name,
          agent: c.agent || c.contact || '', address: c.address || '', bank: c.bank || '',
          account: c.account || '', tax_no: c.tax_no || '', phone: c.phone || '', fax: c.fax || ''
        };
      });
      ccList.forEach(function (cc) {
        if (!cc.name) return;
        const base = merged[cc.name] || { name: cc.name, agent: '', address: '', bank: '', account: '', tax_no: '', phone: '', fax: '' };
        // 合同档案里有值的字段覆盖（开票信息以合同档案为准）
        ['agent', 'address', 'bank', 'account', 'tax_no', 'phone', 'fax'].forEach(function (f) {
          if (cc[f]) base[f] = cc[f];
        });
        merged[cc.name] = base;
      });
      state.customers = Object.keys(merged).map(function (k) { return merged[k]; })
        .sort(function (a, b) { return a.name.localeCompare(b.name, 'zh-CN'); });
      state.prices = res[1].data || [];
      state.contracts = res[2].data || [];
      state.loaded = true;
      renderCustomerList(root);
      renderContractList(root);
      if (!dateTouched()) { draft.date = todayCN(); }
      if (!draft.contract_no) { draft.contract_no = nextContractNo(); }
      fillForm(root);
      applyPendingFromSales(root);
    }).catch(function (error) {
      OA.toast('数据加载失败：' + OA.dbError(error), 'error');
    }).then(function () {
      if (btn) { btn.disabled = false; }
    });
  }

  // 应用销售记录传来的预填数据：客户开票信息、发货日期、明细型号/单价/数量
  function applyPendingFromSales(root) {
    if (!pendingFromSales) return false;
    const p = pendingFromSales;
    pendingFromSales = null;

    draft = blankDraft();
    draft.customer = p.customer_name || '';
    draft.date = p.date_cn || todayCN();
    draft.contract_no = nextContractNo();
    draft.remark = (p.remark && String(p.remark).trim()) ? String(p.remark).trim() : DEFAULT_REMARK;

    const c = state.customers.find(function (x) { return x.name === draft.customer; });
    if (c) {
      draft.buyer = Object.assign({ agent: '', address: '', bank: '', account: '', tax_no: '', phone: '', fax: '' }, {
        agent: c.agent || '', address: c.address || '', bank: c.bank || '', account: c.account || '',
        tax_no: c.tax_no || '', phone: c.phone || '', fax: c.fax || ''
      });
    }

    const items = (Array.isArray(p.items) ? p.items : []).filter(function (it) { return (it.model || '').trim(); });
    draft.items = items.length
      ? items.map(function (it) {
          return {
            model: it.model || '',
            name: it.name || '',
            price: String(it.price == null ? '' : it.price),
            qty: String(it.qty == null ? '' : it.qty),
            unit: it.unit || '台'
          };
        })
      : [blankItem()];

    state.editingId = null;
    fillForm(root);
    renderItems(root);
    OA.$('#content').scrollTop = 0;
    OA.toast('已根据销售记录自动生成合同，请核对后下载', 'success');
    return true;
  }

  function renderCustomerList(root) {
    const box = OA.$('#ct-customer-list', root), cnt = OA.$('#ct-customer-count', root);
    if (!box) return;
    if (cnt) cnt.textContent = state.customers.length;
    if (!state.customers.length) { box.innerHTML = '<div class="ct-empty">还没有客户档案，生成合同后自动存档</div>'; return; }
    box.innerHTML = state.customers.map(function (c) {
      return `<button type="button" class="ct-list-item" data-customer="${OA.esc(c.name)}">
        <span class="ct-li-name">${OA.esc(c.name)}</span>
        <span class="ct-li-sub">${OA.esc(c.agent || '')}${c.phone ? ' · ' + OA.esc(c.phone) : ''}</span>
      </button>`;
    }).join('');
  }
  function renderContractList(root) {
    const box = OA.$('#ct-contract-list', root), cnt = OA.$('#ct-contract-count', root);
    if (!box) return;
    if (cnt) cnt.textContent = state.contracts.length;
    if (!state.contracts.length) { box.innerHTML = '<div class="ct-empty">还没有合同记录</div>'; return; }
    box.innerHTML = state.contracts.map(function (c) {
      const items = Array.isArray(c.items) ? c.items : [];
      const date = c.sign_date || OA.today();
      return `<div class="ct-list-item ct-contract-item">
        <div class="ct-li-row">
          <span class="ct-li-name">${OA.esc(c.customer_name)}</span>
          <span class="ct-li-amount">${OA.money(c.total)}</span>
        </div>
        <div class="ct-li-sub">${OA.esc(c.contract_no || '')} · ${OA.esc(date)} · ${items.length} 项</div>
        <div class="ct-li-actions">
          <button type="button" class="ct-link" data-act="load" data-id="${c.id}">载入</button>
          <button type="button" class="ct-link" data-act="pdf" data-id="${c.id}">盖章PDF</button>
          <button type="button" class="ct-link" data-act="redownload" data-id="${c.id}">Excel</button>
          <button type="button" class="ct-link danger" data-act="del" data-id="${c.id}">删除</button>
        </div>
      </div>`;
    }).join('');
  }

  /* ---------- 客户 / 型号联动 ---------- */
  function selectCustomer(name, root) {
    const c = state.customers.find(function (x) { return x.name === name; });
    draft.customer = name;
    draft.buyer = c ? Object.assign({ agent: '', address: '', bank: '', account: '', tax_no: '', phone: '', fax: '' }, c) : blankDraft().buyer;
    fillForm(root);
    OA.toast('已载入「' + name + '」的开票信息（合同编号与日期保持当前值）', 'success');
  }
  function applyProduct(index, model, root) {
    const customer = (draft.customer || '').trim();
    const same = state.prices.filter(function (p) { return p.customer_name === customer && p.device_model === model; });
    let p = same[0];
    let source = 'own';
    if (!p) { p = state.prices.find(function (x) { return x.device_model === model; }); source = 'global'; }
    if (!p) return;
    const it = draft.items[index];
    if (!it) return;
    it.model = p.device_model;
    if (p.device_name) it.name = p.device_name;
    if (p.unit_price != null) it.price = Number(p.unit_price).toFixed(2);
    if (p.unit) it.unit = p.unit;
    renderItems(root);
    OA.toast('已带出 ' + model + '：单价 ' + OA.money(p.unit_price) + (source === 'global' ? '（参考其他客户档案）' : ''), 'success');
  }

  /* ---------- 归档（与销售共享单价表） ---------- */
  function archiveDraft(d) {
    const now = new Date().toISOString();
    const customerName = (d.customer || '').trim();
    const buyer = d.buyer || {};
    const ccPromise = cloud.database.from('contract_customers').upsert({
      name: customerName,
      agent: buyer.agent || '', address: buyer.address || '', bank: buyer.bank || '',
      account: buyer.account || '', tax_no: buyer.tax_no || '', phone: buyer.phone || '',
      fax: buyer.fax || '', updated_at: now
    }, { onConflict: 'name' }).select();
    const priceBatch = (d.items || []).filter(function (it) { return (it.model || '').trim(); }).map(function (it) {
      return {
        customer_name: customerName,
        device_model: it.model.trim(),
        device_name: it.name || '',
        unit_price: Number(it.price) || 0,
        unit: it.unit || '台'
      };
    });
    const pricePromise = priceBatch.length
      ? cloud.database.from('customer_prices').upsert(priceBatch, { onConflict: 'customer_name,device_model' }).select()
      : Promise.resolve({ data: [], error: null });
    // 同步写入统一客户档案，供销售/报表/客户管理共用
    const unifiedPromise = OA.customerDB
      ? OA.customerDB.save({
          name: customerName, contact: buyer.agent || '', company: customerName,
          address: buyer.address || '', bank: buyer.bank || '', account: buyer.account || '',
          tax_no: buyer.tax_no || '', phone: buyer.phone || '', fax: buyer.fax || '', agent: buyer.agent || ''
        }).catch(function () { return null; })
      : Promise.resolve(null);
    return Promise.all([ccPromise, pricePromise, unifiedPromise]);
  }
  function insertContract(d, total) {
    return cloud.database.from('contracts').insert({
      customer_name: (d.customer || '').trim(),
      contract_no: d.contract_no || '',
      sign_date: d.date || '',
      remark: d.remark || '',
      delivery: d.delivery || '',
      supplier: d.supplier || {},
      buyer: d.buyer || {},
      terms: d.terms || {},
      items: (d.items || []).filter(function (it) { return it.model || it.name || it.price || it.qty; }),
      total: total,
      item_count: (d.items || []).filter(function (it) { return it.model || it.name || it.price || it.qty; }).length
    }).select();
  }

  /* ---------- 简版 Excel 生成（SheetJS） ---------- */
  function buildWorkbook(d, total) {
    const aoa = [];
    aoa.push(['产品订货合同']);
    aoa.push([]);
    aoa.push(['甲方（订货方）：' + (d.customer || ''), '', '', '', '', '', '合同编号：' + (d.contract_no || '')]);
    aoa.push(['乙方（供货方）：' + ((d.supplier || {}).name || ''), '', '', '', '', '', '合同日期：' + (d.date || '')]);
    aoa.push([]);
    aoa.push(['备注：' + (d.remark || '')]);
    aoa.push([]);
    aoa.push(['序号', '产品名称', '技术参数要求', '单价（元）', '数量', '单位', '总价（元）']);
    const valid = (d.items || []).filter(function (it) { return it.model || it.name || it.price || it.qty; });
    valid.forEach(function (it, i) {
      aoa.push([i + 1, it.model || '', it.name || '', Number(it.price) || 0, Number(it.qty) || 0, it.unit || '台', rowAmount(it)]);
    });
    aoa.push(['', '', '合计', '', '', '', total]);
    aoa.push([]);
    aoa.push(['供货周期及货款：' + (d.delivery || '')]);
    const t = d.terms || {};
    aoa.push([t.transport || '']);
    aoa.push([t.acceptance || '']);
    aoa.push([t.warranty || '']);
    aoa.push([t.legal1 || '']);
    aoa.push([t.legal2 || '']);
    aoa.push([]);
    const b = d.buyer || {}, s = d.supplier || {};
    const pairs = [
      ['甲方（签章）：' + (d.customer || ''), '乙方（签章）：' + (s.name || '')],
      ['授权经办人：' + (b.agent || ''), '授权经办人：' + (s.agent || '')],
      ['地址：' + (b.address || ''), '地址：' + (s.address || '')],
      ['开户行：' + (b.bank || ''), '开户行：' + (s.bank || '')],
      ['帐号：' + (b.account || ''), '帐号：' + (s.account || '')],
      ['税号：' + (b.tax_no || ''), '税号：' + (s.tax_no || '')],
      ['电话：' + (b.phone || ''), '电话：' + (s.phone || '')],
      ['传真：' + (b.fax || ''), '传真：' + (s.fax || '')]
    ];
    pairs.forEach(function (p) { aoa.push([p[0], '', '', '', p[1]]); });

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 8 }, { wch: 20 }, { wch: 34 }, { wch: 11 }, { wch: 8 }, { wch: 8 }, { wch: 13 }, { wch: 4 }];
    ws['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } }
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '合同');
    return wb;
  }
  function downloadWorkbook(d, total, suffix) {
    const wb = buildWorkbook(d, total);
    const fname = safeName(d.customer) + dateCompact(d.date) + '_金额' + amountLabel(total) + '元' + (suffix || '') + '.xlsx';
    XLSX.writeFile(wb, fname);
    return fname;
  }

  /* ---------- 盖章合同 PDF（浏览器端渲染中文，html2canvas + jsPDF） ---------- */
  // 内部使用版本：仅乙方（销售方）盖公司公章；无水印，仅供内部参考，不作对外法律用途。
  const PRINT_PAGE_W = 794; // A4 210mm @ 96dpi
  // 公章：优先用内联 base64（seal-data.js），避免截图时 canvas 跨域污染；降级用相对路径
  const SEAL_IMG = (global.OA_SEAL_DATA || 'assets/company-seal.png');

  // 按原 Excel 模板 1:1 还原：A4 单页，宋体 9.9pt(≈13.2px)，标题黑体 20pt(≈27px)。
  // 原模板结构：两行抬头(甲方+合同编号同行/乙方+合同日期同行) → 8列明细表(6~12行,合计13行)
  // → 供货周期 → 5条条款 → 签章区(20~27行,两列并排) → 乙方处盖公章(实际约7.08×7.23cm)。
  function printHtml(d, total) {
    const t = d.terms || {}, b = d.buyer || {}, s = d.supplier || {};
    const items = (d.items || []).filter(function (it) { return it.model || it.name || it.price || it.qty; });
    const rowCount = Math.max(1, items.length); // 明细按实际产品数逐行渲染；无明细时留 1 空行
    let rows = '';
    for (let i = 0; i < rowCount; i++) {
      const it = items[i];
      rows += '<tr>' +
        '<td class="ct-p-num">' + (i + 1) + '</td>' +
        '<td class="ct-p-model">' + OA.esc(it ? it.model : '') + '</td>' +
        '<td class="ct-p-name">' + OA.esc(it ? it.name : '') + '</td>' +
        '<td class="ct-p-price">' + OA.esc(it ? it.price : '') + '</td>' +
        '<td class="ct-p-qty">' + OA.esc(it ? it.qty : '') + '</td>' +
        '<td class="ct-p-unit">' + OA.esc(it ? (it.unit || '台') : '') + '</td>' +
        '<td class="ct-p-amount">' + OA.esc(it ? String(rowAmount(it)) : '') + '</td>' +
        (i === 0
          ? '<td class="ct-p-remark" rowspan="' + rowCount + '">' + OA.esc(d.remark || '') + '</td>'
          : '') +
        '</tr>';
    }
    // 签章区两列：甲方=客户档案(buyer)，乙方=供货方(supplier)，字段与模板逐行对应
    function signCol(side, party, head, withSeal) {
      const seal = withSeal
        ? '<img class="ct-seal-img" src="' + SEAL_IMG + '" alt="公章">'
        : '';
      const rowsHtml = [
        ['授权经办人：', party.agent],
        ['地   址：', party.address],
        ['开 户 行：', party.bank],
        ['帐 号：', party.account],
        ['税   号：', party.tax_no],
        ['电   话：', party.phone],
        ['传   真：', party.fax]
      ].map(function (kv) {
        return '<div class="ct-p-signrow"><span>' + kv[0] + '</span>' + OA.esc(kv[1] || '') + '</div>';
      }).join('');
      return '<td class="ct-p-signcol' + (side === 'b' ? ' ct-p-signcol-b' : '') + '">' +
        '<div class="ct-p-signhead">' + head + '</div>' + rowsHtml +
        (withSeal ? '<div class="ct-seal-slot">' + seal + '</div>' : '') +
        '</td>';
    }
    return '' +
      '<div class="ct-p-title">产品订货合同</div>' +
      '<div class="ct-p-meta">' +
        '<div class="ct-p-meta-line"><span>甲方（订货方）：' + OA.esc(d.customer || '') + '</span><span>合同编号：' + OA.esc(d.contract_no || '') + '</span></div>' +
        '<div class="ct-p-meta-line"><span>乙方（供货方）：' + OA.esc(s.name || '') + '</span><span>合同日期：' + OA.esc(d.date || '') + '</span></div>' +
      '</div>' +
      '<table class="ct-print-table">' +
        '<thead><tr><th>序号</th><th>产品名称</th><th>技术参数要求</th><th>单价</th><th>数量</th><th>单位</th><th>总价</th><th>备注</th></tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
        '<tfoot><tr><td colspan="6" class="ct-p-total-label">合　　计</td><td class="ct-p-total-num">' + OA.esc(String(total)) + '</td><td></td></tr></tfoot>' +
      '</table>' +
      '<div class="ct-p-clauses">' +
        '<div>供货周期及货款：' + OA.esc(d.delivery || '') + '</div>' +
        '<div>' + OA.esc(t.transport || '') + '</div>' +
        '<div>' + OA.esc(t.acceptance || '') + '</div>' +
        '<div>' + OA.esc(t.warranty || '') + '</div>' +
        '<div>' + OA.esc(t.legal1 || '') + '</div>' +
        '<div>' + OA.esc(t.legal2 || '') + '</div>' +
      '</div>' +
      '<table class="ct-p-sign"><tr>' +
        signCol('a', b, '甲　方（签章）：' + (d.customer || ''), false) +
        signCol('b', s, '乙　方（签章）：' + (s.name || ''), true) +
      '</tr></table>';
  }

  function pdfErrorText(error) {
    let msg = (error && (error.message || error)) || '未知错误';
    // 常见错误翻译成中文，便于定位
    if (/tainted|toDataURL|cross-origin/i.test(String(msg))) {
      msg = '图片跨域导致无法生成，请刷新页面重试';
    } else if (/加载失败|\.js/i.test(String(msg))) {
      msg = '组件加载失败，请刷新页面重试（' + msg + '）';
    }
    return '生成 PDF 失败：' + msg;
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      const s = document.createElement('script');
      s.src = src;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('依赖加载失败：' + src)); };
      document.head.appendChild(s);
    });
  }
  function ensurePdfLibs() {
    const need = [];
    if (!window.html2canvas) need.push('vendor/html2canvas.min.js');
    if (!(window.jspdf && window.jspdf.jsPDF)) need.push('vendor/jspdf.umd.min.js');
    return need.reduce(function (p, url) { return p.then(function () { return loadScript(url); }); }, Promise.resolve());
  }

  function downloadDraftPdf(d, total) {
    return ensurePdfLibs().then(function () {
      const holder = document.createElement('div');
      holder.style.cssText = 'position:absolute;left:-10000px;top:0;width:' + PRINT_PAGE_W + 'px;background:#fff;';
      holder.innerHTML = '<div class="ct-print-root">' + printHtml(d, total) + '</div>';
      document.body.appendChild(holder);
      const root = holder.firstChild;
      // 等待公章图片加载完成，避免截图时盖章缺失
      const imgs = Array.prototype.slice.call(root.querySelectorAll('img'));
      return Promise.all(imgs.map(function (img) {
        if (img.complete && img.naturalWidth) return Promise.resolve();
        return new Promise(function (resolve) {
          img.onload = resolve; img.onerror = resolve;
          setTimeout(resolve, 3000);
        });
      })).then(function () {
        return window.html2canvas(root, {
          scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false,
          windowWidth: PRINT_PAGE_W, scrollX: 0, scrollY: 0
        });
      }).then(function (canvas) {
        if (holder.parentNode) document.body.removeChild(holder);
        const pdf = new window.jspdf.jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        const pageW = pdf.internal.pageSize.getWidth();
        const pageH = pdf.internal.pageSize.getHeight();
        const pxPerMm = canvas.width / pageW;
        const sliceH = Math.floor(pageH * pxPerMm);
        let y = 0, page = 0;
        while (y < canvas.height) {
          const h = Math.min(sliceH, canvas.height - y);
          const pc = document.createElement('canvas');
          pc.width = canvas.width; pc.height = h;
          const ctx = pc.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, pc.width, pc.height);
          ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
          if (page > 0) pdf.addPage();
          pdf.addImage(pc.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, pageW, h / pxPerMm);
          y += h; page++;
        }
        const fname = safeName(d.customer) + dateCompact(d.date) + '_金额' + amountLabel(total) + '元.pdf';
        pdf.save(fname);
        return fname;
      }).catch(function (e) {
        if (holder.parentNode) document.body.removeChild(holder);
        throw e;
      });
    });
  }

  /* ---------- 导出给本地保真工具的数据 ---------- */
  function exportForLocal(d, total) {
    const payload = Object.assign({}, d, {
      total: total,
      contract_no: d.contract_no || nextContractNo(),
      date: d.date || todayCN(),
      items: (d.items || []).filter(function (it) { return it.model || it.name || it.price || it.qty; })
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '合同数据_' + safeName(d.customer) + '_' + dateCompact(d.date) + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /* ---------- 校验 ---------- */
  function validate(d) {
    if (!(d.customer || '').trim()) return '请填写客户名称。';
    const items = (d.items || []).filter(function (it) { return it.model || it.name || it.price || it.qty; });
    if (!items.length) return '请至少填写一行产品明细。';
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.price && isNaN(Number(it.price))) return '第 ' + (i + 1) + ' 行单价必须是数字。';
      if (it.qty && isNaN(Number(it.qty))) return '第 ' + (i + 1) + ' 行数量必须是数字。';
    }
    return null;
  }

  /* ---------- 挂载事件 ---------- */
  function mount(root) {
    fillForm(root);
    renderItems(root);

    // 折叠面板
    OA.$$('.ct-toggle', root).forEach(function (h) {
      h.addEventListener('click', function () {
        const card = h.closest('.ct-collapsible');
        if (card) card.classList.toggle('collapsed');
      });
    });

    // 通用字段绑定
    root.addEventListener('input', function (e) {
      const el = e.target;
      if (el.matches && el.matches('[data-bind]')) {
        const path = el.dataset.bind.split('.');
        let cur = draft;
        for (let i = 0; i < path.length - 1; i++) cur = cur[path[i]];
        cur[path[path.length - 1]] = el.value;
      }
      if (el.matches && el.matches('#ct-customer')) updateArchiveTag(root);
    });

    // 客户名称输入：精确匹配档案则填充
    const customerEl = OA.$('#ct-customer', root);
    let t = null;
    customerEl.addEventListener('input', function () {
      clearTimeout(t);
      const name = customerEl.value.trim();
      t = setTimeout(function () {
        if (state.customers.some(function (c) { return c.name === name; })) selectCustomer(name, root);
      }, 300);
    });

    // 明细：输入带价、金额、删除
    const body = OA.$('#ct-items-body', root);
    body.addEventListener('input', function (e) {
      const input = e.target.closest('input[data-f]');
      if (!input) return;
      const tr = input.closest('tr');
      const i = Number(tr.dataset.index);
      if (!draft.items[i]) return;
      draft.items[i][input.dataset.f] = input.value;
      recalc(root);
      if (input.dataset.f === 'model') {
        const model = input.value.trim();
        clearTimeout(input._priceTimer);
        input._priceTimer = setTimeout(function () {
          if (model) applyProduct(i, model, root);
        }, 350);
      }
    });
    body.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-act="del"]');
      if (!btn) return;
      const tr = btn.closest('tr');
      draft.items.splice(Number(tr.dataset.index), 1);
      if (!draft.items.length) draft.items = [blankItem()];
      renderItems(root);
    });

    OA.$('#ct-btn-add', root).addEventListener('click', function () {
      draft.items.push(blankItem());
      renderItems(root);
      const rows = OA.$$('#ct-items-body tr', root);
      if (rows.length) {
        const last = OA.$('.ct-f-model', rows[rows.length - 1]);
        if (last) last.focus();
      }
    });

    OA.$('#ct-btn-example', root).addEventListener('click', function () {
      draft.customer = '西安秦威仪表厂';
      draft.items = [
        { model: 'HC5840', name: '液位采集器', price: '350', qty: '6', unit: '台' },
        { model: 'HC2100', name: '投入式液位变送器', price: '480', qty: '2', unit: '台' }
      ];
      draft.buyer = Object.assign({}, draft.buyer, {
        agent: '张工', address: '陕西省西安市未央区凤城五路 1 号',
        bank: '中国工商银行西安未央支行', account: '3700021909200012345',
        tax_no: '916101007101234567', phone: '029-8888 6666', fax: ''
      });
      fillForm(root); renderItems(root);
      OA.toast('已载入示例数据', 'success');
    });

    OA.$('#ct-btn-clear', root).addEventListener('click', function () {
      if (!confirm('确定清空当前填写的内容吗？（供方信息与合同条款会保留）')) return;
      const keep = { supplier: draft.supplier, terms: draft.terms, contract_no: draft.contract_no, date: draft.date };
      draft = blankDraft();
      Object.assign(draft, keep);
      state.editingId = null;
      fillForm(root); renderItems(root);
      OA.toast('已清空', 'success');
    });

    OA.$('#ct-btn-refresh', root).addEventListener('click', function () { loadAll(root); });

    // 导出数据（本地保真）
    OA.$('#ct-btn-export', root).addEventListener('click', function () {
      readForm(root);
      const err = validate(draft);
      if (err) { OA.toast(err, 'error'); return; }
      exportForLocal(draft, calcTotal());
      OA.toast('合同数据已导出，请用本地工具生成保真合同', 'success');
    });

    // 生成简版 Excel + 归档 + 存档
    OA.$('#ct-btn-generate', root).addEventListener('click', function () {
      readForm(root);
      const err = validate(draft);
      if (err) { OA.toast(err, 'error'); return; }
      const d = JSON.parse(JSON.stringify(draft));
      const total = calcTotal();
      const btn = OA.$('#ct-btn-generate', root);
      btn.disabled = true; btn.textContent = '生成中...';
      let fname = '';
      try { fname = downloadWorkbook(d, total); }
      catch (e) { btn.disabled = false; btn.textContent = '生成合同 Excel'; OA.toast('生成 Excel 失败：' + e.message, 'error'); return; }

      Promise.all([archiveDraft(d), insertContract(d, total)]).then(function () {
        btn.disabled = false; btn.textContent = '生成合同 Excel';
        OA.toast('已生成 ' + fname + '，客户档案与合同已存档', 'success');
        loadAll(root);
        // 生成后序号递增
        draft.contract_no = nextContractNo();
        const noEl = OA.$('[data-bind="contract_no"]', root);
        if (noEl) noEl.value = draft.contract_no;
      }).catch(function (error) {
        btn.disabled = false; btn.textContent = '生成合同 Excel';
        OA.toast('文件已下载，但云端存档失败：' + OA.dbError(error), 'error');
      });
    });

    // 下载盖章合同 PDF（仅乙方盖公章，不写云端，内部使用）
    OA.$('#ct-btn-pdf', root).addEventListener('click', function () {
      readForm(root);
      const err = validate(draft);
      if (err) { OA.toast(err, 'error'); return; }
      const d = JSON.parse(JSON.stringify(draft));
      const total = calcTotal();
      const btn = OA.$('#ct-btn-pdf', root);
      const old = btn.textContent;
      btn.disabled = true; btn.textContent = '生成中...';
      downloadDraftPdf(d, total).then(function (fname) {
        btn.disabled = false; btn.textContent = old;
        OA.toast('已下载 ' + fname + '（内部使用）', 'success');
      }).catch(function (error) {
        btn.disabled = false; btn.textContent = old;
        OA.toast(pdfErrorText(error), 'error');
      });
    });

    // 侧栏：客户点击 / 合同记录操作
    OA.$('#ct-customer-list', root).addEventListener('click', function (e) {
      const item = e.target.closest('[data-customer]');
      if (!item) return;
      selectCustomer(item.dataset.customer, root);
    });
    OA.$('#ct-contract-list', root).addEventListener('click', function (e) {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const id = Number(btn.dataset.id);
      const act = btn.dataset.act;
      const c = state.contracts.find(function (x) { return x.id === id; });
      if (!c) return;
      if (act === 'load') {
        draft = blankDraft();
        draft.customer = c.customer_name;
        draft.contract_no = c.contract_no || '';
        draft.date = c.sign_date || todayCN();
        draft.remark = c.remark || '';
        draft.delivery = c.delivery || '';
        draft.buyer = Object.assign(blankDraft().buyer, c.buyer || {});
        draft.supplier = Object.assign({}, DEFAULT_SUPPLIER, c.supplier || {});
        draft.terms = Object.assign({}, DEFAULT_TERMS, c.terms || {});
        draft.items = (Array.isArray(c.items) && c.items.length)
          ? c.items.map(function (it) { return { model: it.model || '', name: it.name || '', price: String(it.price == null ? '' : it.price), qty: String(it.qty == null ? '' : it.qty), unit: it.unit || '台' }; })
          : [blankItem()];
        state.editingId = id;
        fillForm(root); renderItems(root);
        OA.$('#content').scrollTop = 0;
        OA.toast('已载入合同「' + c.customer_name + '」，修改后重新生成即可', 'success');
      } else if (act === 'redownload') {
        const dd = blankDraft();
        dd.customer = c.customer_name; dd.contract_no = c.contract_no;
        dd.date = c.sign_date; dd.remark = c.remark; dd.delivery = c.delivery;
        dd.buyer = c.buyer || {}; dd.supplier = Object.assign({}, DEFAULT_SUPPLIER, c.supplier || {});
        dd.terms = Object.assign({}, DEFAULT_TERMS, c.terms || {});
        dd.items = (c.items || []).map(function (it) { return { model: it.model || '', name: it.name || '', price: it.price, qty: it.qty, unit: it.unit || '台' }; });
        downloadWorkbook(dd, Number(c.total) || 0, '_重下');
        OA.toast('已重新下载', 'success');
      } else if (act === 'pdf') {
        const dd = blankDraft();
        dd.customer = c.customer_name; dd.contract_no = c.contract_no;
        dd.date = c.sign_date; dd.remark = c.remark; dd.delivery = c.delivery;
        dd.buyer = Object.assign(blankDraft().buyer, c.buyer || {});
        dd.supplier = Object.assign({}, DEFAULT_SUPPLIER, c.supplier || {});
        dd.terms = Object.assign({}, DEFAULT_TERMS, c.terms || {});
        dd.items = (c.items || []).map(function (it) { return { model: it.model || '', name: it.name || '', price: it.price, qty: it.qty, unit: it.unit || '台' }; });
        OA.toast('正在生成盖章合同 PDF...', 'success');
        downloadDraftPdf(dd, Number(c.total) || 0).then(function (fname) {
          OA.toast('已下载 ' + fname + '（内部使用）', 'success');
        }).catch(function (error) {
          OA.toast(pdfErrorText(error), 'error');
        });
      } else if (act === 'del') {
        if (!confirm('确定删除这条合同记录吗？')) return;
        cloud.database.from('contracts').delete().eq('id', id).select().then(function (res) {
          if (res.error) throw res.error;
          OA.toast('已删除', 'success');
          loadAll(root);
        }).catch(function (error) { OA.toast('删除失败：' + OA.dbError(error), 'error'); });
      }
    });

    loadAll(root);
  }

  OA.registerModule({
    id: 'contract',
    name: '合同管理',
    icon: icon,
    render: render,
    mount: mount
  });

  // 供单测访问内部函数（不影响运行）
  OA.__contractTest = {
    toChineseAmount: toChineseAmount, rowAmount: rowAmount, calcTotal: calcTotal,
    buildWorkbook: buildWorkbook, validate: validate, nextContractNo: nextContractNo,
    dateCompact: dateCompact, amountLabel: amountLabel, state: state,
    printHtml: printHtml, downloadDraftPdf: downloadDraftPdf,
    getDraft: function () { return draft; }, setDraft: function (d) { draft = d; }
  };
})(window);

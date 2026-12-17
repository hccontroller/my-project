/* 合同自动生成系统 —— 前端逻辑（含本地客户档案自动填充） */
'use strict';

const DRAFT_KEY = 'contract_app_draft_v1';
const S = {
  customer: '', contract_no: '', date: '', remark: '', delivery: '',
  items: [],
  buyer: {}, supplier: {}, terms: {},
  _output_dir: ''
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

let knownCustomers = [];
let customerTimer = null, modelTimer = null;
let acBox = null, acItems = [], acIndex = -1, acOnPick = null;

function blankItem() {
  return { model: '', name: '', price: '', qty: '', unit: '台' };
}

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
  if (decimal === 0) {
    s += '整';
  } else {
    const jiao = Math.floor(decimal / 10), fen = decimal % 10;
    if (jiao) s += nums[jiao] + '角';
    else if (fen) s += '零';
    if (fen) s += nums[fen] + '分';
  }
  return s;
}

function money(n) {
  return '¥' + (Number(n) || 0).toLocaleString('zh-CN',
    { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ---------- 数据绑定 ---------- */
function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function setPath(obj, path, value) {
  const keys = path.split('.');
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (typeof cur[keys[i]] !== 'object' || cur[keys[i]] === null) cur[keys[i]] = {};
    cur = cur[keys[i]];
  }
  cur[keys[keys.length - 1]] = value;
}

function fillForm() {
  $$('[data-bind]').forEach(el => {
    const v = getPath(S, el.dataset.bind);
    el.value = v == null ? '' : v;
  });
  $('#outputDir').textContent = S._output_dir || '—';
}

function readForm() {
  $$('[data-bind]').forEach(el => setPath(S, el.dataset.bind, el.value));
}

/* ---------- 明细表 ---------- */
function renderItems() {
  const body = $('#itemsBody');
  body.innerHTML = '';
  S.items.forEach((it, i) => {
    const tr = document.createElement('tr');
    tr.dataset.index = i;
    tr.innerHTML = `
      <td class="idx">${i + 1}</td>
      <td><input class="f-model" data-f="model" value="${esc(it.model)}" placeholder="输入型号自动带出单价" autocomplete="off"></td>
      <td><input class="f-name" data-f="name" value="${esc(it.name)}" placeholder="设备名称 / 技术参数" autocomplete="off"></td>
      <td><input class="num-input f-price" data-f="price" value="${esc(it.price)}" placeholder="0.00" inputmode="decimal" autocomplete="off"></td>
      <td><input class="num-input f-qty" data-f="qty" value="${esc(it.qty)}" placeholder="0" inputmode="decimal" autocomplete="off"></td>
      <td><input class="f-unit" data-f="unit" value="${esc(it.unit)}" placeholder="台" autocomplete="off"></td>
      <td class="amount" data-amount>${money(rowAmount(it))}</td>
      <td><button type="button" class="btn-del" title="删除本行">×</button></td>`;
    body.appendChild(tr);
  });
  recalc();
}

function rowAmount(it) {
  const p = parseFloat(it.price) || 0, q = parseFloat(it.qty) || 0;
  return Math.round(p * q * 100) / 100;
}

function recalc() {
  let total = 0, count = 0;
  $$('#itemsBody tr').forEach(tr => {
    const i = Number(tr.dataset.index);
    const it = S.items[i];
    if (!it) return;
    const amt = rowAmount(it);
    total += amt;
    if (it.model || it.name || it.price || it.qty) count++;
    const cell = tr.querySelector('[data-amount]');
    if (cell) cell.textContent = money(amt);
  });
  total = Math.round(total * 100) / 100;
  $('#totalValue').textContent = money(total);
  $('#totalCn').textContent = toChineseAmount(total);
  $('#itemCount').textContent = count;
  return total;
}

/* ---------- 草稿 ---------- */
// 日期与合同编号属于「本次合同」，始终用当前值：既不写入草稿，也不从草稿恢复，
// 避免选到老客户时把上一次合同的日期/编号一起带出来。
const DRAFT_SKIP = ['date', 'contract_no'];

function saveDraft() {
  try {
    const snap = Object.assign({}, S);
    DRAFT_SKIP.forEach(k => { delete snap[k]; });
    localStorage.setItem(DRAFT_KEY, JSON.stringify(snap));
  } catch (e) { /* 忽略 */ }
}
function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return false;
    const d = JSON.parse(raw);
    Object.keys(d).forEach(k => {
      if (DRAFT_SKIP.indexOf(k) === -1) S[k] = d[k];
    });
    return true;
  } catch (e) { return false; }
}

/* ---------- 日期 / 编号：生成前同步为当前值 ---------- */
let dateTouched = false, contractNoTouched = false;

async function syncCurrentDate() {
  // 用户手动改过日期或编号时不覆盖，尊重手动填写
  if (dateTouched || contractNoTouched) return;
  try {
    const r = await fetch('/api/init');
    const d = await r.json();
    if (!d || !d.defaults) return;
    if (d.defaults.date) S.date = d.defaults.date;
    if (d.defaults.contract_no) S.contract_no = d.defaults.contract_no;
    fillForm();
  } catch (e) { /* 忽略，沿用当前值 */ }
}

/* ---------- 提示 ---------- */
function showResult(type, title, lines) {
  const box = $('#result');
  box.hidden = false;
  box.className = 'result ' + type;
  box.innerHTML = `<h3>${esc(title)}</h3>` + lines.map(l => `<p>${l}</p>`).join('');
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function toast(msg, type) {
  let t = $('#toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    t.className = 'toast';
    document.body.appendChild(t);
  }
  t.className = 'toast ' + (type || 'ok');
  t.innerHTML = msg;
  clearTimeout(t._timer);
  requestAnimationFrame(() => t.classList.add('show'));
  t._timer = setTimeout(() => t.classList.remove('show'), 2800);
}

/* ---------- 自动补全浮层 ---------- */
function closeSuggest() {
  if (acBox) { acBox.remove(); acBox = null; }
  acItems = []; acIndex = -1; acOnPick = null;
}

function highlight() {
  if (!acBox) return;
  acBox.querySelectorAll('.ac-item').forEach((el, i) =>
    el.classList.toggle('active', i === acIndex));
}

function showSuggest(anchor, items, onPick, emptyText) {
  closeSuggest();
  if (!anchor) return;
  const box = document.createElement('div');
  box.className = 'ac-panel';
  const r = anchor.getBoundingClientRect();
  const left = Math.max(8, r.left);
  const width = Math.min(Math.max(r.width, 260), window.innerWidth - left - 12);
  box.style.left = left + 'px';
  box.style.width = Math.max(180, width) + 'px';
  const below = window.innerHeight - r.bottom - 12;
  box.style.top = (below < 130 ? Math.max(8, r.top - 270) : r.bottom + 4) + 'px';

  if (!items.length) {
    const d = document.createElement('div');
    d.className = 'ac-empty';
    d.textContent = emptyText || '无匹配记录';
    box.appendChild(d);
  } else {
    items.forEach((it, idx) => {
      const row = document.createElement('div');
      row.className = 'ac-item';
      row.innerHTML = it.html;
      row.addEventListener('mousedown', e => {
        e.preventDefault();
        const fn = acOnPick, pick = acItems[idx];
        closeSuggest();
        if (fn && pick) fn(pick);
      });
      box.appendChild(row);
    });
  }
  document.body.appendChild(box);
  acBox = box; acItems = items; acOnPick = onPick;
  acIndex = items.length ? 0 : -1;
  highlight();
}

/* ---------- 客户档案 ---------- */
async function refreshKnown() {
  try {
    const r = await fetch('/api/customers');
    const d = await r.json();
    knownCustomers = d.customers || [];
    $('#customerTip').textContent =
      `档案库已有 ${d.total != null ? d.total : knownCustomers.length} 家客户 · ` +
      '输入已有客户可自动填充开票信息；新客户在生成合同后自动存档';
  } catch (e) { /* 服务不可用时保持原提示 */ }
}

function updateArchiveTag(name, known, count) {
  const tag = $('#archiveTag');
  if (!tag) return;
  if (!name) { tag.textContent = ''; tag.className = 'archive-tag'; return; }
  if (known) {
    tag.textContent = '✓ 已有档案' + (count != null ? ' · ' + count + ' 个历史型号' : '');
    tag.className = 'archive-tag known';
  } else {
    tag.textContent = '＋ 新客户 · 生成后自动存档';
    tag.className = 'archive-tag new';
  }
}

async function selectCustomer(name, notify) {
  try {
    const r = await fetch('/api/customer?name=' + encodeURIComponent(name));
    const d = await r.json();
    if (!d.ok || !d.customer) return;
    S.customer = name;
    $('#customerInput').value = name;
    S.buyer = Object.assign({}, d.customer.buyer || {});
    fillForm();
    const n = (d.customer.products || []).length;
    updateArchiveTag(name, true, n);
    saveDraft();
    if (notify) {
      showResult('ok', '已载入客户档案', [
        `客户：<span class="r-file">${esc(name)}</span>`,
        `<span class="r-meta">甲方开票/联系信息已自动填充，历史型号 ${n} 个；` +
        '在明细中输入型号即可自动带出单价与技术参数。<br>' +
        '签订日期与合同编号保持为当前值（不会被历史合同覆盖），无需修改。</span>'
      ]);
    } else {
      toast('已自动填充「' + esc(name) + '」的开票信息', 'ok');
    }
  } catch (e) { /* 忽略查询失败 */ }
}

function handleCustomerInput(e) {
  const q = e.target.value.trim();
  clearTimeout(customerTimer);
  if (!q) { closeSuggest(); updateArchiveTag(''); return; }
  const exact = knownCustomers.includes(q);
  updateArchiveTag(q, exact);
  customerTimer = setTimeout(async () => {
    if (exact) { closeSuggest(); await selectCustomer(q, false); return; }
    try {
      const r = await fetch('/api/customers?q=' + encodeURIComponent(q));
      const d = await r.json();
      showSuggest($('#customerInput'), (d.customers || []).map(n => ({
        value: n,
        html: `<span class="ac-main">${esc(n)}</span>` +
              '<span class="ac-sub">已有档案 · 点击自动填充开票信息</span>'
      })), it => selectCustomer(it.value, true), '档案库中没有匹配的客户（新客户）');
    } catch (err) { /* 忽略 */ }
  }, 220);
}

/* ---------- 产品型号 ---------- */
function handleModelInput(input, tr) {
  clearTimeout(modelTimer);
  const q = input.value.trim();
  if (!q) { closeSuggest(); return; }
  const customer = (S.customer || '').trim();
  modelTimer = setTimeout(async () => {
    if (!document.contains(tr)) return;
    try {
      const r = await fetch('/api/models?customer=' + encodeURIComponent(customer) +
                            '&q=' + encodeURIComponent(q));
      const d = await r.json();
      const models = d.models || [];
      const exact = models.find(m => m.model.toLowerCase() === q.toLowerCase());
      if (exact) { closeSuggest(); await applyProduct(tr, exact.model); return; }
      if (!models.length) { closeSuggest(); return; }
      showSuggest(input, models.map(m => ({
        model: m.model,
        html: `<span class="ac-main">${esc(m.model)}</span>` +
              `<span class="ac-sub">${esc(m.name)}` +
              (m.price != null ? ' · ¥' + m.price + '/' + esc(m.unit) : '') +
              `<em>${m.is_own ? '本客户' : '其他客户档案'}</em></span>`
      })), it => applyProduct(tr, it.model), '');
    } catch (err) { /* 忽略 */ }
  }, 220);
}

async function applyProduct(tr, model) {
  const i = Number(tr.dataset.index);
  if (!S.items[i]) return;
  try {
    const r = await fetch('/api/product?customer=' +
      encodeURIComponent((S.customer || '').trim()) +
      '&model=' + encodeURIComponent(model));
    const d = await r.json();
    if (!d.ok || !d.product) return;
    const p = d.product, it = S.items[i];
    it.model = p.model;
    if (p.name) it.name = p.name;
    if (p.price != null) it.price = String(p.price);
    if (p.unit) it.unit = p.unit;
    const row = $(`#itemsBody tr[data-index="${i}"]`);
    if (row) {
      row.querySelector('[data-f="model"]').value = it.model;
      row.querySelector('[data-f="name"]').value = it.name;
      row.querySelector('[data-f="price"]').value = it.price;
      row.querySelector('[data-f="unit"]').value = it.unit;
    }
    recalc(); saveDraft();
    toast(`已带出 ${esc(p.model)}：${esc(p.name || '—')} · 单价 ` +
          `${p.price != null ? p.price : '—'} 元` +
          (p.source === 'global' ? '（参考其他客户档案）' : ''), 'ok');
  } catch (e) { /* 忽略 */ }
}

/* ---------- 保存档案 ---------- */
async function saveArchive() {
  readForm();
  const name = (S.customer || '').trim();
  if (!name) { toast('请先填写客户名称', 'err'); return; }
  const products = (S.items || []).filter(it => (it.model || '').trim());
  try {
    const r = await fetch('/api/customer/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, buyer: S.buyer || {}, products })
    });
    const d = await r.json();
    if (!r.ok || !d.ok) throw new Error(d.error || '保存失败');
    await refreshKnown();
    updateArchiveTag(name, true, products.length);
    showResult('ok', '✓ 客户档案已保存', [
      `客户：<span class="r-file">${esc(name)}</span>（${d.is_new ? '新建档案' : '更新档案'}）`,
      `<span class="r-meta">已保存甲方开票/联系信息及 ${d.products} 个产品型号单价；` +
      '下次输入客户名称或型号即可自动填充。</span>'
    ]);
  } catch (e) {
    toast('保存失败：' + esc(e.message || String(e)), 'err');
  }
}

/* ---------- 生成 ---------- */
async function generate() {
  readForm();
  await syncCurrentDate();   // 未手动改过时，日期与编号始终取当前（编号按当日已生成份数递增）
  const customer = (S.customer || '').trim();
  if (!customer) {
    showResult('err', '还差一点', ['请填写「客户名称」后再生成。']);
    $('#result').scrollIntoView({ behavior: 'smooth' });
    $$('[data-bind="customer"]')[0].focus();
    return;
  }
  const items = (S.items || []).filter(it =>
    it.model || it.name || it.price || it.qty);
  if (!items.length) {
    showResult('err', '还差一点', ['请至少填写一行产品明细。']);
    return;
  }
  for (const it of items) {
    if ((it.price && isNaN(Number(it.price))) || (it.qty && isNaN(Number(it.qty)))) {
      showResult('err', '请检查数字', ['单价和数量必须是数字。']);
      return;
    }
  }

  const btn = $('#btnGenerate');
  btn.disabled = true;
  btn.innerHTML = '<span class="btn-icon">◌</span> 正在生成…';
  showResult('ok', '正在生成合同', ['正在调用本机 WPS 表格填充模板，请稍候…']);

  try {
    const payload = Object.assign({}, S, { items });
    const resp = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await resp.json();
    if (!resp.ok || !data.ok) throw new Error(data.error || '服务器返回错误');

    const lines = [
      `文件名：<span class="r-file">${esc(data.filename)}</span>`,
      `保存到：<code>${esc(data.path)}</code>`,
      `<span class="r-meta">共 ${data.item_count} 项产品 · 合计 ${money(data.total)} · ` +
      `文件大小 ${(data.size / 1024 / 1024).toFixed(2)} MB · 已保留原模板公章与排版</span>`
    ];
    if (data.archive && data.archive.saved) {
      lines.push(`<span class="r-meta">✓ 客户档案已${data.archive.is_new ? '新建' : '更新'}：` +
        `开票信息 + ${data.archive.products} 个型号单价已存入本地数据库</span>`);
      refreshKnown();
      updateArchiveTag(customer, true, data.archive.products);
    } else if (data.archive) {
      lines.push(`<span class="r-meta">档案保存失败：${esc(data.archive.error || '')}</span>`);
    }
    lines.push('<span class="r-meta">浏览器正在自动下载，如未开始请点击 ' +
      '<a href="' + data.download_url + '">这里重新下载</a>。</span>');
    showResult('ok', '✓ 合同已生成', lines);

    saveDraft();
    window.location.href = data.download_url;
  } catch (e) {
    showResult('err', '生成失败', [esc(e.message || String(e))]);
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span class="btn-icon">↓</span> 生成合同 Excel';
  }
}

/* ---------- 示例 / 清空 ---------- */
function loadExample() {
  S.customer = '西安秦威仪表厂';
  S.items = [
    { model: 'HC5840', name: '液位采集器', price: '350', qty: '6', unit: '台' },
    { model: 'HC2100', name: '投入式液位变送器', price: '480', qty: '2', unit: '台' }
  ];
  S.buyer = Object.assign({}, S.buyer, {
    agent: '张工', address: '陕西省西安市未央区凤城五路 1 号',
    bank: '中国工商银行西安未央支行', account: '3700021909200012345',
    tax_no: '916101007101234567', phone: '029-8888 6666', fax: ''
  });
  fillForm(); renderItems(); saveDraft();
  updateArchiveTag(S.customer, knownCustomers.includes(S.customer));
  showResult('ok', '已载入示例数据', ['可直接点击「生成合同 Excel」查看效果，也可自行修改。']);
}

function clearAll() {
  if (!confirm('确定清空当前填写的内容吗？（供方信息与合同条款会保留）')) return;
  const keep = { supplier: S.supplier, terms: S.terms, _output_dir: S._output_dir,
                 contract_no: S.contract_no, date: S.date };
  S.customer = ''; S.remark = ''; S.delivery = ''; S.buyer = {};
  S.items = [blankItem()];
  Object.assign(S, keep);
  dateTouched = false; contractNoTouched = false;   // 恢复为自动同步当前日期/编号
  localStorage.removeItem(DRAFT_KEY);
  fillForm(); renderItems();
  updateArchiveTag('');
  $('#result').hidden = true;
  closeSuggest();
}

/* ---------- 初始化 ---------- */
async function init() {
  try {
    const resp = await fetch('/api/init');
    const data = await resp.json();
    const d = data.defaults, c = data.config;
    S.date = d.date;
    S.contract_no = d.contract_no;
    S.remark = d.remark;
    S.delivery = d.delivery;
    S._output_dir = d.output_dir;
    S.supplier = Object.assign({}, c.supplier);
    S.terms = Object.assign({}, c.terms);
    $('#outputDir').textContent = d.output_dir || '—';
    $('#statusBadge').innerHTML = '<i></i> 模板已就绪';
    if (data.stats) {
      $('#statusBadge').innerHTML = `<i></i> 模板已就绪 · 档案库 ${data.stats.customers} 家客户`;
    }
  } catch (e) {
    $('#statusBadge').className = 'badge warn';
    $('#statusBadge').innerHTML = '<i></i> 服务未就绪';
    showResult('err', '无法连接本地服务', [esc(String(e))]);
  }

  const hasDraft = loadDraft();
  if (!S.items || !S.items.length) S.items = [blankItem()];
  S.items.forEach(it => { if (!it.unit) it.unit = '台'; });
  fillForm();
  renderItems();
  await refreshKnown();
  updateArchiveTag((S.customer || '').trim(),
                   knownCustomers.includes((S.customer || '').trim()));
  if (hasDraft) {
    showResult('ok', '已恢复上次填写的内容', ['如需重新开始，可点击「清空」。']);
  }

  // 折叠面板
  $$('.toggle').forEach(h => h.addEventListener('click', () => {
    h.closest('.collapsible').classList.toggle('collapsed');
  }));

  // 通用字段绑定
  document.addEventListener('input', e => {
    if (e.target.matches('[data-bind]')) {
      const bind = e.target.dataset.bind;
      setPath(S, bind, e.target.value);
      if (bind === 'date') dateTouched = true;              // 手动改过就不再自动同步
      if (bind === 'contract_no') contractNoTouched = true;
      if (bind === '_output_dir') $('#outputDir').textContent = e.target.value || '—';
      saveDraft();
    }
  });

  // 客户名称联想 + 精确匹配自动填充
  $('#customerInput').addEventListener('input', handleCustomerInput);
  $('#customerInput').addEventListener('blur', () => setTimeout(closeSuggest, 150));

  // 明细表输入（事件委托，只更新金额不重绘，避免光标跳动）
  $('#itemsBody').addEventListener('input', e => {
    const input = e.target.closest('input[data-f]');
    if (!input) return;
    const tr = input.closest('tr');
    const i = Number(tr.dataset.index);
    if (!S.items[i]) return;
    S.items[i][input.dataset.f] = input.value;
    recalc();
    saveDraft();
    if (input.dataset.f === 'model') handleModelInput(input, tr);
  });
  $('#itemsBody').addEventListener('click', e => {
    if (!e.target.classList.contains('btn-del')) return;
    const tr = e.target.closest('tr');
    S.items.splice(Number(tr.dataset.index), 1);
    if (!S.items.length) S.items = [blankItem()];
    renderItems();
    saveDraft();
    closeSuggest();
  });

  $('#btnAdd').addEventListener('click', () => {
    S.items.push(blankItem());
    renderItems();
    const inputs = $$('#itemsBody tr:last-child input');
    if (inputs.length) inputs[0].focus();
    saveDraft();
  });
  $('#btnExample').addEventListener('click', loadExample);
  $('#btnSaveArchive').addEventListener('click', saveArchive);
  $('#btnClear').addEventListener('click', clearAll);
  $('#btnGenerate').addEventListener('click', generate);

  // 补全浮层：键盘操作与外部关闭
  document.addEventListener('click', e => {
    if (acBox && !acBox.contains(e.target)) closeSuggest();
  });
  document.addEventListener('keydown', e => {
    if (!acBox) return;
    if (e.key === 'Escape') { e.preventDefault(); closeSuggest(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); acIndex = Math.min(acIndex + 1, acItems.length - 1); highlight(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); acIndex = Math.max(acIndex - 1, 0); highlight(); }
    else if (e.key === 'Enter' && acIndex >= 0 && acItems[acIndex]) {
      e.preventDefault();
      const fn = acOnPick, pick = acItems[acIndex];
      closeSuggest();
      if (fn && pick) fn(pick);
    }
  });
  window.addEventListener('scroll', closeSuggest, true);
  window.addEventListener('resize', closeSuggest);
}

document.addEventListener('DOMContentLoaded', init);

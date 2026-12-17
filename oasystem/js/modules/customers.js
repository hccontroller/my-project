/**
 * 客户管理模块（统一客户档案）
 * - 客户信息：客户名称/姓名/电话/地址/公司名称/税号/开户行/银行账号等
 * - 手动新增、编辑、删除、查询（按名称/电话/公司/税号等搜索）
 * - 数据通过 OA.customerDB 与销售、合同、报表模块共用
 * - 销售模块发货时会自动把新客户建档到此处
 */
(function (global) {
  'use strict';
  const OA = global.OA;
  const DB = OA.customerDB;

  const icon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></svg>';

  const state = {
    keyword: '',
    editingId: null
  };

  const COLS = [
    ['name', '客户名称'], ['contact', '姓名'], ['company', '公司名称'], ['phone', '电话'],
    ['address', '地址'], ['tax_no', '税号'], ['bank', '开户行'], ['account', '银行账号'],
    ['agent', '经办人'], ['fax', '传真'], ['remark', '备注']
  ];

  function render() {
    return `
    <div class="module" id="customers-module">
      <div class="page-head">
        <div>
          <h1>客户管理</h1>
          <p>统一维护客户档案，销售、合同、报表共用同一份客户信息</p>
        </div>
        <div class="head-actions">
          <button type="button" class="btn btn-ghost" id="cu-btn-refresh" title="刷新数据">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/></svg>
            刷新
          </button>
          <button type="button" class="btn btn-primary" id="cu-btn-add">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
            新增客户
          </button>
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-icon blue"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></svg></div>
          <div class="stat-body"><span class="stat-label">客户总数</span><strong class="stat-value" id="cu-stat-count">0</strong><span class="stat-sub">家</span></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon green"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 00-2-2h-4a2 2 0 00-2 2v16"/></svg></div>
          <div class="stat-body"><span class="stat-label">企业客户</span><strong class="stat-value" id="cu-stat-company">0</strong><span class="stat-sub">家</span></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon amber"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></div>
          <div class="stat-body"><span class="stat-label">个人客户</span><strong class="stat-value" id="cu-stat-personal">0</strong><span class="stat-sub">家</span></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon red"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.13.96.36 1.9.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0122 16.92z"/></svg></div>
          <div class="stat-body"><span class="stat-label">缺少电话</span><strong class="stat-value" id="cu-stat-nophone">0</strong><span class="stat-sub">家</span></div>
        </div>
      </div>

      <div class="panel">
        <div class="toolbar">
          <div class="search-box">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.3-4.3"/></svg>
            <input type="text" id="cu-search" placeholder="搜索客户 / 电话 / 税号">
          </div>
          <span class="toolbar-note" id="cu-count-note">共 0 家客户</span>
        </div>
        <div class="table-wrap">
          <table class="table" id="cu-table">
            <thead>
              <tr>
                <th>客户名称</th><th>姓名</th><th>公司名称</th><th>电话</th><th>开户行</th><th>银行账号</th><th class="ta-center">操作</th>
              </tr>
            </thead>
            <tbody id="cu-tbody"><tr><td colspan="7" class="ta-center">加载中…</td></tr></tbody>
          </table>
          <div class="empty" id="cu-empty" style="display:none">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></svg>
            <p id="cu-empty-title">暂无客户</p><span id="cu-empty-sub">点击右上角「新增客户」开始维护客户档案</span>
          </div>
        </div>
      </div>

      <div class="modal" id="cu-modal">
        <div class="modal-dialog modal-lg">
          <div class="modal-head">
            <h2 id="cu-modal-title">新增客户</h2>
            <button type="button" class="icon-btn" data-close aria-label="关闭"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button>
          </div>
          <form id="cu-form" class="modal-body form-grid" autocomplete="off">
            <div class="field"><label>客户名称 <span class="req">*</span></label><input type="text" class="input" data-f="name" placeholder="用于各模块关联的名称" required></div>
            <div class="field"><label>姓名</label><input type="text" class="input" data-f="contact" placeholder="联系人姓名"></div>
            <div class="field"><label>公司名称</label><input type="text" class="input" data-f="company" placeholder="企业客户全称"></div>
            <div class="field"><label>电话</label><input type="text" class="input" data-f="phone" placeholder="联系电话"></div>
            <div class="field field-full"><label>地址</label><input type="text" class="input" data-f="address" placeholder="详细地址"></div>
            <div class="field"><label>税号</label><input type="text" class="input" data-f="tax_no" placeholder="纳税人识别号"></div>
            <div class="field"><label>经办人</label><input type="text" class="input" data-f="agent" placeholder="授权经办人"></div>
            <div class="field"><label>开户行</label><input type="text" class="input" data-f="bank" placeholder="开户银行"></div>
            <div class="field"><label>银行账号</label><input type="text" class="input" data-f="account" placeholder="银行账号"></div>
            <div class="field"><label>传真</label><input type="text" class="input" data-f="fax" placeholder="传真"></div>
            <div class="field field-full"><label>备注</label><input type="text" class="input" data-f="remark" placeholder="备注信息"></div>
            <div class="form-error" id="cu-form-error" style="display:none"></div>
          </form>
          <div class="modal-foot">
            <button type="button" class="btn btn-ghost" data-close>取消</button>
            <button type="button" class="btn btn-primary" id="cu-btn-save">保存</button>
          </div>
        </div>
      </div>
    </div>`;
  }

  function mount(root) {
    OA.bindModalClose(OA.$('#cu-modal', root));

    OA.$('#cu-btn-add', root).addEventListener('click', function () { openModal(null, root); });
    OA.$('#cu-btn-refresh', root).addEventListener('click', function () {
      DB.reload().then(function () { OA.toast('客户列表已刷新', 'success'); })
        .catch(function (e) { OA.toast('刷新失败：' + OA.dbError(e), 'error'); });
    });
    OA.$('#cu-btn-save', root).addEventListener('click', function () { save(root); });

    const search = OA.$('#cu-search', root);
    search.addEventListener('input', function () { state.keyword = this.value.trim().toLowerCase(); renderTable(root); });

    OA.$('#cu-tbody', root).addEventListener('click', function (e) {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act, id = Number(btn.dataset.id);
      const c = DB.snapshot().find(function (x) { return x.id === id; });
      if (act === 'edit' && c) openModal(c, root);
      else if (act === 'del' && c) {
        if (!window.confirm('确定删除客户「' + c.name + '」？此操作不可恢复。')) return;
        DB.remove(id).then(function () { OA.toast('已删除客户「' + c.name + '」', 'success'); })
          .catch(function (err) { OA.toast('删除失败：' + OA.dbError(err), 'error'); });
      }
    });

    // 订阅共享客户库变更，其他模块（销售自动建档）改动会实时反映
    DB.subscribe(function () { if (OA.$('#cu-tbody', root)) { renderStats(root); renderTable(root); } });

    DB.reload().then(function () { renderStats(root); renderTable(root); })
      .catch(function (e) {
        OA.$('#cu-tbody', root).innerHTML = '<tr><td colspan="7" class="ta-center">加载失败：' + OA.esc(OA.dbError(e)) + '</td></tr>';
      });
  }

  function renderStats(root) {
    const list = DB.snapshot();
    const companies = list.filter(function (c) { return (c.company || '').trim(); }).length;
    const noPhone = list.filter(function (c) { return !(c.phone || '').trim(); }).length;
    if (OA.$('#cu-stat-count', root)) OA.$('#cu-stat-count', root).textContent = list.length;
    if (OA.$('#cu-stat-company', root)) OA.$('#cu-stat-company', root).textContent = companies;
    if (OA.$('#cu-stat-personal', root)) OA.$('#cu-stat-personal', root).textContent = list.length - companies;
    if (OA.$('#cu-stat-nophone', root)) OA.$('#cu-stat-nophone', root).textContent = noPhone;
  }

  function renderTable(root) {
    const box = OA.$('#cu-tbody', root);
    if (!box) return;
    const kw = state.keyword;
    const list = DB.snapshot().filter(function (c) {
      if (!kw) return true;
      return COLS.some(function (col) { return String(c[col[0]] || '').toLowerCase().indexOf(kw) >= 0; });
    });
    const note = OA.$('#cu-count-note', root);
    if (note) note.textContent = kw ? ('找到 ' + list.length + ' 家客户') : ('共 ' + list.length + ' 家客户');
    const empty = OA.$('#cu-empty', root);
    if (!list.length) {
      box.innerHTML = '';
      if (empty) {
        OA.$('#cu-empty-title', root).textContent = kw ? '没有匹配的客户' : '暂无客户';
        OA.$('#cu-empty-sub', root).textContent = kw ? '换个关键词试试' : '点击右上角「新增客户」开始维护客户档案';
        empty.style.display = '';
      }
      return;
    }
    if (empty) empty.style.display = 'none';
    box.innerHTML = list.map(function (c) {
      return '<tr>' +
        '<td><strong>' + OA.esc(c.name) + '</strong></td>' +
        '<td>' + OA.esc(c.contact || '') + '</td>' +
        '<td>' + OA.esc(c.company || '') + '</td>' +
        '<td>' + OA.esc(c.phone || '') + '</td>' +
        '<td>' + OA.esc(c.bank || '') + '</td>' +
        '<td>' + OA.esc(c.account || '') + '</td>' +
        '<td class="ta-center"><span class="row-actions">' +
          '<button type="button" class="link-btn" data-act="edit" data-id="' + c.id + '">编辑</button>' +
          '<button type="button" class="link-btn danger" data-act="del" data-id="' + c.id + '">删除</button>' +
        '</span></td>' +
      '</tr>';
    }).join('');
  }

  function openModal(c, root) {
    state.editingId = c ? c.id : null;
    OA.$('#cu-modal-title', root).textContent = c ? '编辑客户' : '新增客户';
    const form = OA.$('#cu-form', root);
    OA.$$('[data-f]', form).forEach(function (input) {
      const f = input.dataset.f;
      input.value = c ? (c[f] || '') : '';
      input.readOnly = false;
    });
    OA.$('#cu-form-error', root).style.display = 'none';
    OA.openModal(OA.$('#cu-modal', root));
    setTimeout(function () { OA.$('[data-f="name"]', form).focus(); }, 50);
  }

  function save(root) {
    const form = OA.$('#cu-form', root);
    const data = {};
    OA.$$('[data-f]', form).forEach(function (input) { data[input.dataset.f] = input.value.trim(); });
    if (!data.name) {
      const err = OA.$('#cu-form-error', root);
      err.textContent = '请填写客户名称'; err.style.display = '';
      return;
    }
    const btn = OA.$('#cu-btn-save', root);
    btn.disabled = true; btn.textContent = '保存中...';
    DB.save(data).then(function () {
      btn.disabled = false; btn.textContent = '保存';
      OA.closeModal(OA.$('#cu-modal', root));
      OA.toast(state.editingId ? '客户信息已更新' : '客户已新增', 'success');
    }).catch(function (e) {
      btn.disabled = false; btn.textContent = '保存';
      const err = OA.$('#cu-form-error', root);
      err.textContent = '保存失败：' + OA.dbError(e); err.style.display = '';
    });
  }

  // 暴露给测试 / 其他模块
  OA.__customersTest = { state: state, render: render, mount: mount, DB: DB };

  OA.registerModule({ id: 'customers', name: '客户管理', icon: icon, render: render, mount: mount });
})(window);

/*
 * 中医处方管理系统 - 业务页面
 * 依赖 app.js 暴露的 window.__TCM
 */
(function () {
  'use strict'
  const C = window.__TCM
  const S = C.state
  const { esc, fmtMoney, fmtNum, today, genNo, uid, toast, showModal, closeModal, confirmBox, reloadData, render } = C

  function bindContent(html) {
    document.getElementById('content').innerHTML = html
  }

  // ==================== 总览 ====================
  // 低库存口径：仅统计库存 > 0 且 < 100g 的药品；库存为 0 的不预警、不纳入在库概况
  const LOW_STOCK_LIMIT = 100
  function stockNum(h) {
    const n = Number(h && h.stock)
    return Number.isFinite(n) ? n : 0
  }
  function hasStock(h) { return stockNum(h) > 0 }
  function isLowStock(h) { return hasStock(h) && stockNum(h) < LOW_STOCK_LIMIT }
  function sortByStock(arr) {
    return arr.slice().sort((a, b) => stockNum(a) - stockNum(b) || (a.name || '').localeCompare(b.name || '', 'zh'))
  }
  function stockTag(h) {
    const n = stockNum(h)
    const cls = n === 0 ? 'tag-gray' : (isLowStock(h) ? 'tag-red' : 'tag-green')
    return '<span class="tag ' + cls + '">' + fmtNum(h.stock) + '</span>'
  }

  function renderDashboard() {
    const d = S.data
    const stockedHerbs = d.herbs.filter(hasStock)
    const lowStock = stockedHerbs.filter(isLowStock)
    const zeroStockCount = d.herbs.length - stockedHerbs.length
    const todayRx = d.prescriptions.filter(p => (p.prescribe_date || '').slice(0, 10) === today())
    const todaySales = todayRx.reduce((s, p) => s + Number(p.total_amount || 0), 0)
    const stockQty = stockedHerbs.reduce((s, h) => s + stockNum(h), 0)
    const stockValue = stockedHerbs.reduce((s, h) => s + stockNum(h) * Number(h.purchase_price || 0), 0)

    bindHtml(
      '<div class="stats">' +
        stat('患者档案', d.patients.length, '人') +
        stat('在库药品', stockedHerbs.length, '种') +
        stat('今日处方', todayRx.length, '张') +
        stat('今日出库额', fmtMoney(todaySales), '') +
      '</div>' +
      '<div style="display:grid;grid-template-columns:1.4fr 1fr;gap:18px;flex-wrap:wrap">' +
        '<div class="card card-pad"><div class="page-head"><div class="title">低库存预警</div><span class="tag ' + (lowStock.length ? 'tag-red' : 'tag-green') + '">' + lowStock.length + ' 种</span></div>' +
          '<div class="sub-desc">仅预警库存大于 0 且低于 ' + LOW_STOCK_LIMIT + 'g 的药品；库存为 0 的药品不参与预警。</div>' +
          (lowStock.length ? '<div class="table-wrap stock-table"><table class="tbl"><thead><tr><th>药品</th><th>分类</th><th>库存</th><th>单位</th></tr></thead><tbody>' +
            lowItems(sortByStock(lowStock)) + '</tbody></table></div>' : '<div class="empty"><div class="ico">✓</div>库存充足，暂无预警</div>') +
        '</div>' +
        '<div class="card card-pad"><div class="page-head"><div class="title">库存概况</div><span class="tag tag-blue">库存 &gt; 0</span></div>' +
          '<div style="padding:8px 0"><div style="color:var(--ink-faint);font-size:12px">库存成本估值</div><div style="font-size:30px;font-weight:700;color:var(--brand);margin-top:4px">' + fmtMoney(stockValue) + '</div></div>' +
          '<div style="border-top:1px solid var(--line);margin-top:12px;padding-top:12px">' +
            kv('在库品种', stockedHerbs.length + ' 种') +
            kv('库存总量', fmtNum(stockQty) + ' g') +
            kv('低库存品种', lowStock.length + ' 种', !!lowStock.length) +
            kv('零库存品种（未纳入预警）', zeroStockCount + ' 种') +
            kv('累计采购单', d.purchases.length + ' 单') +
            kv('累计处方', d.prescriptions.length + ' 张') +
          '</div>' +
          '<div style="margin-top:18px;padding:12px;background:var(--brand-soft);border-radius:8px;font-size:12px;color:var(--brand-deep);line-height:1.7">' +
            '<b>使用流程</b><br>① 药品管理中加入常用中药 → ② 药品入库补充库存 → ③ 患者建档 → ④ 开具处方自动出库 → ⑤ 打印处方</div>' +
        '</div>' +
      '</div>' +
      '<div class="card card-pad" style="margin-top:18px">' +
        '<div class="page-head"><div><div class="title">药品库存概况</div><div class="desc">展示库存大于 0 的药品，按库存从少到多排序</div></div><span class="tag tag-blue">' + stockedHerbs.length + ' 种</span></div>' +
        (stockedHerbs.length ? '<div class="table-wrap stock-table"><table class="tbl"><thead><tr><th>药品</th><th>分类</th><th>库存</th><th>单位</th><th>进价</th><th>售价</th><th>库存金额</th></tr></thead><tbody>' +
          stockedItems(sortByStock(stockedHerbs)) + '</tbody></table></div>' : '<div class="empty"><div class="ico">草</div>暂无库存药品，请先通过药品入库补充库存</div>') +
      '</div>'
    )
  }
  function stat(label, value, unit) {
    return '<div class="stat"><div class="label">' + label + '</div><div class="value">' + value + '<span class="unit">' + unit + '</span></div></div>'
  }
  function kv(label, value, danger) {
    return '<div style="display:flex;justify-content:space-between;font-size:13px;margin-top:8px"><span>' + label + '</span><b' + (danger ? ' style="color:var(--danger)"' : '') + '>' + value + '</b></div>'
  }
  function lowItems(arr) {
    return arr.map(h => '<tr><td><b>' + esc(h.name) + '</b></td><td>' + esc(h.category || '-') + '</td><td>' + stockTag(h) + '</td><td>' + esc(h.unit || 'g') + '</td></tr>').join('')
  }
  function stockedItems(arr) {
    return arr.map(h => '<tr>' +
      '<td><b>' + esc(h.name) + '</b></td><td>' + esc(h.category || '-') + '</td><td>' + stockTag(h) + '</td><td>' + esc(h.unit || 'g') + '</td>' +
      '<td>' + fmtMoney(h.purchase_price) + '</td><td>' + fmtMoney(h.sale_price) + '</td>' +
      '<td>' + fmtMoney(stockNum(h) * Number(h.purchase_price || 0)) + '</td></tr>').join('')
  }
  function bindHtml(html) { bindContent(html) }

  // ==================== 患者档案 ====================
  function renderPatients() {
    const q = S.filters.patientQ || ''
    bindContent(
      '<div class="page-head"><div><div class="title">患者档案</div><div class="desc">共 ' + S.data.patients.length + ' 位患者</div></div>' +
        '<button class="btn btn-primary" data-act="add">＋ 新建患者</button></div>' +
      '<div class="card card-pad">' +
        '<div class="toolbar"><div class="search"><input class="input" id="pQ" placeholder="搜索姓名 / 电话 / 身份证" value="' + esc(q) + '"></div></div>' +
        '<div id="patientTableZone"></div>' +
      '</div>'
    )
    const c = document.getElementById('content')
    // 只刷新结果表格，不重建搜索框：避免中文输入法合成被打断
    c.querySelector('#pQ').oninput = e => { S.filters.patientQ = e.target.value; updatePatientTable() }
    c.querySelector('[data-act=add]').onclick = () => patientModal(null)
    updatePatientTable()
  }

  function updatePatientTable() {
    const zone = document.getElementById('patientTableZone')
    if (!zone) return
    const q = S.filters.patientQ || ''
    const list = S.data.patients.filter(p =>
      !q || (p.name || '').includes(q) || (p.phone || '').includes(q) || (p.id_card || '').includes(q)
    )
    zone.innerHTML =
      (list.length ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>姓名</th><th>性别</th><th>年龄</th><th>电话</th><th>过敏史</th><th>建档时间</th><th>操作</th></tr></thead><tbody>' +
        list.map(p => '<tr>' +
          '<td><b>' + esc(p.name) + '</b></td><td>' + esc(p.gender || '-') + '</td><td>' + (p.age != null ? esc(p.age) : '-') + '</td>' +
          '<td>' + esc(p.phone || '-') + '</td><td>' + (p.allergy ? '<span class="tag tag-red">' + esc(p.allergy) + '</span>' : '<span class="tag tag-gray">无</span>') + '</td>' +
          '<td>' + esc((p.created_at || '').slice(0, 10)) + '</td>' +
          '<td><div class="row-actions"><button class="btn btn-sm" data-edit="' + p.id + '">编辑</button><button class="btn btn-sm btn-danger" data-del="' + p.id + '">删除</button></div></td></tr>').join('') +
        '</tbody></table></div>' : '<div class="empty"><div class="ico">人</div>暂无患者，点击右上角新建</div>')
    zone.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => patientModal(S.data.patients.find(p => p.id == b.dataset.edit)))
    zone.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      const p = S.data.patients.find(x => x.id == b.dataset.del)
      confirmBox('删除患者', '确定删除「' + p.name + '」？该操作不可恢复。', async () => {
        try { await API.remove(API.T.patients, p.id); toast('已删除', 'ok'); await reloadData(); render() }
        catch (e) { toast(e.message, 'err') }
      })
    })
  }

  function patientModal(p) {
    const isEdit = !!p
    const m = showModal(
      '<div class="modal-head"><h3>' + (isEdit ? '编辑患者' : '新建患者') + '</h3><button class="x" data-act="close">×</button></div>' +
      '<div class="modal-body">' +
        '<div class="field-row"><div class="field"><label class="req">姓名</label><input class="input" id="fName" value="' + esc(p && p.name) + '"></div>' +
        '<div class="field"><label>性别</label><select class="select" id="fGender">' + window.GENDERS.map(g => '<option ' + (p && p.gender === g ? 'selected' : '') + '>' + g + '</option>').join('') + '</select></div></div>' +
        '<div class="field-row"><div class="field"><label>年龄</label><input class="input" id="fAge" type="number" value="' + esc(p && p.age) + '"></div>' +
        '<div class="field"><label>电话</label><input class="input" id="fPhone" value="' + esc(p && p.phone) + '"></div></div>' +
        '<div class="field"><label>身份证号</label><input class="input" id="fId" value="' + esc(p && p.id_card) + '"></div>' +
        '<div class="field"><label>联系地址</label><input class="input" id="fAddr" value="' + esc(p && p.address) + '"></div>' +
        '<div class="field"><label>过敏史</label><input class="input" id="fAllergy" placeholder="如：青霉素过敏" value="' + esc(p && p.allergy) + '"></div>' +
        '<div class="field"><label>既往病史</label><textarea class="textarea" id="fHistory">' + esc(p && p.medical_history) + '</textarea></div>' +
        '<div class="field"><label>备注</label><textarea class="textarea" id="fNote">' + esc(p && p.note) + '</textarea></div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn" data-act="close">取消</button><button class="btn btn-primary" data-act="save">保存</button></div>'
    )
    m.querySelectorAll('[data-act=close]').forEach(b => b.onclick = closeModal)
    m.querySelector('[data-act=save]').onclick = async () => {
      const name = m.querySelector('#fName').value.trim()
      if (!name) return toast('请输入姓名', 'err')
      const row = {
        name,
        gender: m.querySelector('#fGender').value,
        age: m.querySelector('#fAge').value === '' ? null : Number(m.querySelector('#fAge').value),
        phone: m.querySelector('#fPhone').value.trim(),
        id_card: m.querySelector('#fId').value.trim(),
        address: m.querySelector('#fAddr').value.trim(),
        allergy: m.querySelector('#fAllergy').value.trim(),
        medical_history: m.querySelector('#fHistory').value.trim(),
        note: m.querySelector('#fNote').value.trim()
      }
      const btn = m.querySelector('[data-act=save]'); btn.disabled = true; btn.textContent = '保存中…'
      try {
        if (isEdit) await API.update(API.T.patients, p.id, row)
        else await API.insert(API.T.patients, row)
        closeModal(); toast(isEdit ? '已更新' : '已建档', 'ok'); await reloadData(); render()
      } catch (e) { toast(e.message, 'err'); btn.disabled = false; btn.textContent = '保存' }
    }
  }

  // ==================== 药品管理 ====================
  function renderHerbs() {
    const q = S.filters.herbQ || ''
    const cat = S.filters.herbCat || ''
    const showZero = S.filters.herbShowZero === true
    const cats = window.HERB_CATEGORIES
    const zeroCount = S.data.herbs.filter(h => !hasStock(h)).length
    bindContent(
      '<div class="page-head"><div><div class="title">药品管理</div><div class="desc" id="herbDesc"></div></div>' +
        '<div style="display:flex;gap:8px"><button class="btn" data-act="import">从常用中药库添加</button><button class="btn btn-primary" data-act="add">＋ 新增药品</button></div></div>' +
      '<div class="card card-pad">' +
        '<div class="toolbar"><div class="search"><input class="input" id="hQ" placeholder="搜索药品名称" value="' + esc(q) + '"></div>' +
        '<select class="select" id="hCat"><option value="">全部分类</option>' + cats.map(c => '<option ' + (cat === c ? 'selected' : '') + '>' + c + '</option>').join('') + '</select>' +
        '<label class="check-inline"><input type="checkbox" id="hShowZero" ' + (showZero ? 'checked' : '') + '> 显示零库存（' + zeroCount + '）</label></div>' +
        '<div id="herbTableZone"></div>' +
      '</div>'
    )
    const c = document.getElementById('content')
    // 只刷新结果表格，不重建搜索框：避免中文输入法合成被打断（汉字上不了屏、字母重复）
    c.querySelector('#hQ').oninput = e => { S.filters.herbQ = e.target.value; updateHerbTable() }
    c.querySelector('#hCat').onchange = e => { S.filters.herbCat = e.target.value; updateHerbTable() }
    c.querySelector('#hShowZero').onchange = e => { S.filters.herbShowZero = e.target.checked; updateHerbTable() }
    c.querySelector('[data-act=add]').onclick = () => herbModal(null)
    c.querySelector('[data-act=import]').onclick = openHerbImport
    updateHerbTable()
  }

  function updateHerbTable() {
    const zone = document.getElementById('herbTableZone')
    if (!zone) return
    const q = S.filters.herbQ || ''
    const cat = S.filters.herbCat || ''
    const showZero = S.filters.herbShowZero === true
    const all = S.data.herbs
    const zeroCount = all.filter(h => !hasStock(h)).length
    const lowCount = all.filter(isLowStock).length
    const desc = document.getElementById('herbDesc')
    if (desc) desc.textContent = '共 ' + all.length + ' 种药品，其中 ' + lowCount + ' 种低库存（>0 且 <' + LOW_STOCK_LIMIT + 'g）' + (showZero ? '' : '；' + zeroCount + ' 种零库存已隐藏') + '；按库存从少到多排序'
    const list = all.filter(h =>
      (showZero || hasStock(h)) && (!q || (h.name || '').includes(q)) && (!cat || h.category === cat)
    ).sort((a, b) => stockNum(a) - stockNum(b) || (a.name || '').localeCompare(b.name || '', 'zh'))
    zone.innerHTML =
      (list.length ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>药品名称</th><th>分类</th><th>规格</th><th>单位</th><th>常用剂量</th><th>进价</th><th>售价</th><th>库存</th><th>供应商</th><th>操作</th></tr></thead><tbody>' +
        list.map(h => '<tr>' +
          '<td><b>' + esc(h.name) + '</b></td><td>' + esc(h.category || '-') + '</td><td>' + esc(h.specification || '-') + '</td><td>' + esc(h.unit || 'g') + '</td>' +
          '<td>' + (Number(h.dose) > 0 ? fmtNum(h.dose) + esc(h.unit || 'g') : '<span class="hint">-</span>') + '</td>' +
          '<td>' + fmtMoney(h.purchase_price) + '</td><td>' + fmtMoney(h.sale_price) + '</td>' +
          '<td>' + stockTag(h) + '</td>' +
          '<td>' + esc(h.supplier || '-') + '</td>' +
          '<td><div class="row-actions"><button class="btn btn-sm" data-edit="' + h.id + '">编辑</button><button class="btn btn-sm btn-danger" data-del="' + h.id + '">删除</button></div></td></tr>').join('') +
        '</tbody></table></div>' : '<div class="empty"><div class="ico">草</div>' + (showZero ? '暂无药品，可从常用中药库快速添加' : '暂无非零库存药品，可勾选“显示零库存”查看或新增') + '</div>')
    zone.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => herbModal(S.data.herbs.find(h => h.id == b.dataset.edit)))
    zone.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      const h = S.data.herbs.find(x => x.id == b.dataset.del)
      confirmBox('删除药品', '确定删除「' + h.name + '」？相关历史记录不受影响。', async () => {
        try { await API.remove(API.T.herbs, h.id); toast('已删除', 'ok'); await reloadData(); render() }
        catch (e) { toast(e.message, 'err') }
      })
    })
  }

  function herbModal(h) {
    const isEdit = !!h
    const m = showModal(
      '<div class="modal-head"><h3>' + (isEdit ? '编辑药品' : '新增药品') + '</h3><button class="x" data-act="close">×</button></div>' +
      '<div class="modal-body">' +
        '<div class="field-row"><div class="field"><label class="req">药品名称</label><input class="input" id="hName" value="' + esc(h && h.name) + '"></div>' +
        '<div class="field"><label>分类</label><select class="select" id="hCat2"><option value="">请选择</option>' + window.HERB_CATEGORIES.map(c => '<option ' + (h && h.category === c ? 'selected' : '') + '>' + c + '</option>').join('') + '</select></div></div>' +
        '<div class="field-row-3"><div class="field"><label>规格</label><input class="input" id="hSpec" value="' + esc(h && h.specification) + '" placeholder="如 饮片"></div>' +
        '<div class="field"><label>单位</label><select class="select" id="hUnit">' + window.UNITS.map(u => '<option ' + ((h && h.unit) === u ? 'selected' : '') + '>' + u + '</option>').join('') + '</select></div>' +
        '<div class="field"><label>库存</label><input class="input" id="hStock" type="number" step="0.01" value="' + esc(h && h.stock != null ? h.stock : 0) + '"></div></div>' +
        '<div class="field-row"><div class="field"><label>常用剂量 <span class="hint" style="font-weight:400">（开方选药时自动带出）</span></label><input class="input" id="hDose" type="number" step="0.01" min="0" value="' + esc(h && h.dose != null ? h.dose : 0) + '"></div>' +
        '<div class="field"><label>供应商</label><input class="input" id="hSup" value="' + esc(h && h.supplier) + '"></div></div>' +
        '<div class="field-row"><div class="field"><label>进价(元)</label><input class="input" id="hBuy" type="number" step="0.01" value="' + esc(h && h.purchase_price != null ? h.purchase_price : 0) + '"></div>' +
        '<div class="field"><label>售价(元)</label><input class="input" id="hSell" type="number" step="0.01" value="' + esc(h && h.sale_price != null ? h.sale_price : 0) + '"></div></div>' +
        '<div class="field"><label>存放位置</label><input class="input" id="hLoc" value="' + esc(h && h.location) + '"></div>' +
        '<div class="field"><label>备注</label><textarea class="textarea" id="hNote">' + esc(h && h.note) + '</textarea></div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn" data-act="close">取消</button><button class="btn btn-primary" data-act="save">保存</button></div>'
    )
    m.querySelectorAll('[data-act=close]').forEach(b => b.onclick = closeModal)
    m.querySelector('[data-act=save]').onclick = async () => {
      const name = m.querySelector('#hName').value.trim()
      if (!name) return toast('请输入药品名称', 'err')
      const row = {
        name,
        category: m.querySelector('#hCat2').value,
        specification: m.querySelector('#hSpec').value.trim(),
        unit: m.querySelector('#hUnit').value,
        dose: Number(m.querySelector('#hDose').value || 0),
        stock: Number(m.querySelector('#hStock').value || 0),
        purchase_price: Number(m.querySelector('#hBuy').value || 0),
        sale_price: Number(m.querySelector('#hSell').value || 0),
        supplier: m.querySelector('#hSup').value.trim(),
        location: m.querySelector('#hLoc').value.trim(),
        note: m.querySelector('#hNote').value.trim()
      }
      const btn = m.querySelector('[data-act=save]'); btn.disabled = true; btn.textContent = '保存中…'
      try {
        if (isEdit) await API.update(API.T.herbs, h.id, row)
        else await API.insert(API.T.herbs, row)
        closeModal(); toast(isEdit ? '已更新' : '已添加', 'ok'); await reloadData(); render()
      } catch (e) { toast(e.message, 'err'); btn.disabled = false; btn.textContent = '保存' }
    }
  }

  // 从常用中药库批量导入
  function openHerbImport() {
    const existing = new Set(S.data.herbs.map(h => h.name))
    const groups = {}
    window.COMMON_HERBS.forEach(h => { (groups[h.category] = groups[h.category] || []).push(h) })
    let listHtml = ''
    Object.keys(groups).forEach(cat => {
      listHtml += '<div style="padding:6px 12px;background:var(--bg-soft);font-size:11px;font-weight:700;color:var(--ink-soft);position:sticky;top:0">' + cat + '</div>'
      groups[cat].forEach((h, i) => {
        const has = existing.has(h.name)
        listHtml += '<label class="picker-row" style="' + (has ? 'opacity:.5;cursor:default' : '') + '">' +
          '<input type="checkbox" data-herb="' + esc(h.name) + '" ' + (has ? 'disabled' : '') + '>' +
          '<span class="nm">' + esc(h.name) + '</span>' +
          '<span class="cat">' + esc(h.dose) + esc(h.unit) + '</span>' +
          '<span class="pr">' + (has ? '已添加' : fmtMoney(h.sale_price) + '/' + h.unit) + '</span></label>'
      })
    })
    const m = showModal(
      '<div class="modal-head"><h3>从常用中药库添加</h3><button class="x" data-act="close">×</button></div>' +
      '<div class="modal-body"><p class="hint" style="margin:0 0 12px">勾选需要的常用中药，一键加入药品库（初始库存为 0，请通过药品入库补充）。共 ' + window.COMMON_HERBS.length + ' 味常用中药（饮片参考单价按 2026-12 市场行情更新，导入后可在药品管理中调整）。</p>' +
        '<div style="display:flex;gap:8px;margin-bottom:10px"><button class="btn btn-sm" data-act="all">全选未添加</button><button class="btn btn-sm" data-act="none">清空选择</button></div>' +
        '<div class="picker-list">' + listHtml + '</div></div>' +
      '<div class="modal-foot"><span class="hint" id="selCount" style="margin-right:auto">已选 0 味</span><button class="btn" data-act="close">取消</button><button class="btn btn-primary" data-act="import">加入药品库</button></div>'
    )
    function updateCount() { m.querySelector('#selCount').textContent = '已选 ' + m.querySelectorAll('input[data-herb]:checked').length + ' 味' }
    m.querySelectorAll('input[data-herb]').forEach(cb => cb.onchange = updateCount)
    m.querySelector('[data-act=all]').onclick = () => { m.querySelectorAll('input[data-herb]:not(:disabled)').forEach(cb => cb.checked = true); updateCount() }
    m.querySelector('[data-act=none]').onclick = () => { m.querySelectorAll('input[data-herb]').forEach(cb => cb.checked = false); updateCount() }
    m.querySelectorAll('[data-act=close]').forEach(b => b.onclick = closeModal)
    m.querySelector('[data-act=import]').onclick = async () => {
      const names = Array.from(m.querySelectorAll('input[data-herb]:checked')).map(cb => cb.dataset.herb)
      if (!names.length) return toast('请先勾选药品', 'err')
      const rows = window.COMMON_HERBS.filter(h => names.includes(h.name)).map(h => ({
        name: h.name, category: h.category, specification: h.specification, unit: h.unit, dose: Number(h.dose || 0),
        stock: 0, purchase_price: h.purchase_price, sale_price: h.sale_price,
        supplier: '', location: '', note: '常用剂量 ' + h.dose + h.unit
      }))
      const btn = m.querySelector('[data-act=import]'); btn.disabled = true; btn.textContent = '导入中…'
      try {
        for (const row of rows) await API.insert(API.T.herbs, row)
        closeModal(); toast('已加入 ' + rows.length + ' 味中药', 'ok'); await reloadData(); render()
      } catch (e) { toast(e.message, 'err'); btn.disabled = false; btn.textContent = '加入药品库' }
    }
  }

  // 暴露页面渲染函数供 app.js 路由调用
  window.__PAGES = { renderDashboard, renderPatients, renderHerbs }
})()

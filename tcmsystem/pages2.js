/*
 * 中医处方管理系统 - 药品入库 / 处方管理页面
 */
(function () {
  'use strict'
  const C = window.__TCM
  const S = C.state
  const { esc, fmtMoney, fmtNum, today, nowTime, genNo, uid, toast, showModal, closeModal, confirmBox, reloadData, render } = C

  function bindContent(html) {
    document.getElementById('content').innerHTML = html
  }

  // 按文字解析药品：精确名称优先，否则唯一模糊匹配才算命中
  function findHerbByText(txt) {
    const kw = String(txt || '').trim().toLowerCase()
    if (!kw) return null
    const hs = S.data.herbs
    const exact = hs.find(h => (h.name || '').toLowerCase() === kw)
    if (exact) return exact
    const cand = hs.filter(h => (h.name || '').toLowerCase().includes(kw) || (h.category || '').toLowerCase().includes(kw))
    return cand.length === 1 ? cand[0] : null
  }

  // 药品常用剂量：优先取药品档案 dose（每次开方自动更新），兼容旧数据从备注“常用剂量 N”解析
  function herbDose(h) {
    if (!h) return 0
    const d = Number(h.dose)
    if (d > 0) return d
    const mm = String(h.note || '').match(/常用剂量\s*([0-9.]+)/)
    return mm ? Number(mm[1]) : 0
  }

  // 入库时遇到未匹配的药名，按常用中药库（若有）或默认规格生成药品档案
  function buildNewHerbRow(name, unitPrice, supplier) {
    const nm = String(name || '').trim()
    const common = (window.COMMON_HERBS || []).find(h => h.name === nm)
    const price = Number(unitPrice || 0)
    if (common) {
      return {
        name: common.name,
        category: common.category || '未分类',
        specification: common.specification || '',
        unit: common.unit || 'g',
        dose: Number(common.dose || 0),
        stock: 0,
        purchase_price: price || Number(common.purchase_price || 0),
        sale_price: Number(common.sale_price || price || 0),
        supplier: supplier || '',
        location: '',
        note: '由入库单自动创建' + (common.dose ? '；常用剂量 ' + common.dose + common.unit : '')
      }
    }
    return {
      name: nm,
      category: '未分类',
      specification: '',
      unit: 'g',
      dose: 0,
      stock: 0,
      purchase_price: price,
      sale_price: price,
      supplier: supplier || '',
      location: '',
      note: '由入库单自动创建'
    }
  }

  // 通用药品自动补全：输入文字实时模糊匹配，支持键盘 ↑↓ / 回车选择、Esc 关闭
  function bindHerbPicker(input, it, onPick) {
    const wrap = input.parentElement
    let list = wrap.querySelector('.ac-list')
    if (!list) {
      list = document.createElement('div')
      list.className = 'ac-list'
      wrap.appendChild(list)
    }
    let matches = []
    let active = -1

    function close() {
      list.classList.remove('show', 'up')
      list.innerHTML = ''
      active = -1
    }

    function mark(i) {
      active = i
      list.querySelectorAll('.ac-item').forEach((el, idx) => el.classList.toggle('active', idx === i))
      const cur = list.querySelector('.ac-item.active')
      if (cur) cur.scrollIntoView({ block: 'nearest' })
    }

    function open(q) {
      const kw = (q || '').trim().toLowerCase()
      matches = S.data.herbs.slice()
        .filter(h => !kw || (h.name || '').toLowerCase().includes(kw) ||
          (h.category || '').toLowerCase().includes(kw) || (h.specification || '').toLowerCase().includes(kw))
        .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'zh'))
        .slice(0, 60)
      if (!matches.length) {
        list.innerHTML = '<div class="ac-empty">未找到匹配的药品，保存入库时将自动新建</div>'
        list.classList.add('show')
        active = -1
        return
      }
      list.innerHTML = matches.map((h, i) => {
        const d = herbDose(h)
        return '<div class="ac-item" data-i="' + i + '">' +
          '<span class="ac-nm">' + esc(h.name) + '</span>' +
          '<span class="ac-meta">' + esc(h.category || '') + (h.specification ? ' · ' + esc(h.specification) : '') +
            (d > 0 ? ' · <b class="ac-dose">常用 ' + fmtNum(d) + esc(h.unit || 'g') + '</b>' : '') + '</span>' +
          '<span class="ac-stock">库存 ' + fmtNum(h.stock) + '</span>' +
        '</div>'
      }).join('')
      list.classList.add('show')
      // 下方空间不足时向上展开，避免被模态框裁剪
      const box = input.getBoundingClientRect()
      list.classList.toggle('up', (window.innerHeight - box.bottom < 240 && box.top > 240))
      list.querySelectorAll('.ac-item').forEach(el => {
        el.onmousedown = e => { e.preventDefault(); pick(Number(el.dataset.i)) }
      })
      active = -1
    }

    function pick(i) {
      const h = matches[i]
      if (!h) return
      it.herb_id = h.id
      it.typed = h.name
      input.value = h.name
      close()
      if (onPick) onPick(h)
    }

    input.addEventListener('input', e => {
      it.typed = e.target.value
      it.herb_id = ''
      open(e.target.value)
    })
    input.addEventListener('focus', () => { input.select(); open(input.value) })
    input.addEventListener('blur', () => setTimeout(close, 160))
    input.addEventListener('keydown', e => {
      const shown = list.classList.contains('show')
      const n = list.querySelectorAll('.ac-item').length
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        if (!shown) return open(input.value)
        if (n) mark((active + 1) % n)
      } else if (e.key === 'ArrowUp') {
        if (!shown) return
        e.preventDefault()
        if (n) mark((active - 1 + n) % n)
      } else if (e.key === 'Enter') {
        if (shown && active >= 0) { e.preventDefault(); pick(active) }
      } else if (e.key === 'Escape') {
        close()
      }
    })
  }

  // ==================== 药品入库 ====================
  function renderPurchases() {
    const d = S.data
    const list = d.purchases.slice().sort((a, b) => (b.id || 0) - (a.id || 0))
    const total = list.reduce((s, p) => s + Number(p.amount || 0), 0)
    // 按入库单号分组：同一张单据的药品放在同一栏，不同单据分栏展示
    const groups = {}
    list.forEach(p => {
      const key = p.purchase_no || ('#' + p.id)
      if (!groups[key]) groups[key] = {
        key,
        purchase_no: p.purchase_no || key,
        purchase_date: p.purchase_date || '',
        supplier: p.supplier || '',
        note: p.note || '',
        items: [],
        total: 0,
        maxId: 0
      }
      const g = groups[key]
      g.items.push(p)
      g.total += Number(p.amount || 0)
      g.maxId = Math.max(g.maxId, Number(p.id || 0))
      if (!g.purchase_date && p.purchase_date) g.purchase_date = p.purchase_date
      if (!g.supplier && p.supplier) g.supplier = p.supplier
    })
    const orders = Object.values(groups).sort((a, b) => b.maxId - a.maxId)
    bindContent(
      '<div class="page-head"><div><div class="title">药品入库</div><div class="desc">共 ' + orders.length + ' 笔入库单，' + list.length + ' 条药品明细，累计金额 ' + fmtMoney(total) + '</div></div>' +
        '<button class="btn btn-primary" data-act="new">＋ 新建入库单</button></div>' +
        (orders.length ? '<div class="po-list">' + orders.map(g =>
          '<div class="card card-pad po-card">' +
            '<div class="po-card-head"><div><div class="rx-no">' + esc(g.purchase_no) + '</div>' +
              '<div class="desc">' + esc(g.purchase_date || '-') + (g.supplier ? ' · ' + esc(g.supplier) : '') + '</div></div>' +
              '<div class="po-total">' + fmtMoney(g.total) + '</div></div>' +
            '<div class="po-card-meta"><span class="tag tag-blue">' + g.items.length + ' 味药品</span>' +
              (g.note ? '<span class="desc">备注：' + esc(g.note) + '</span>' : '') + '</div>' +
            '<div class="table-wrap"><table class="tbl po-mini"><thead><tr><th>药品</th><th>数量</th><th>单价</th><th>金额</th><th></th></tr></thead><tbody>' +
              g.items.map(p => '<tr>' +
                '<td><b>' + esc(p.herb_name) + '</b></td>' +
                '<td>' + fmtNum(p.quantity) + ' ' + esc(p.unit || '') + '</td><td>' + fmtMoney(p.unit_price) + '</td>' +
                '<td class="amount">' + fmtMoney(p.amount) + '</td>' +
                '<td><button class="btn btn-sm btn-danger" data-del="' + p.id + '">撤销</button></td></tr>').join('') +
            '</tbody></table></div>' +
          '</div>').join('') + '</div>' : '<div class="card card-pad"><div class="empty"><div class="ico">入</div>暂无入库记录，点击右上角新建</div></div>')
    )
    const c = document.getElementById('content')
    c.querySelector('[data-act=new]').onclick = () => purchaseModal()
    c.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      const p = d.purchases.find(x => x.id == b.dataset.del)
      confirmBox('撤销入库', '撤销「' + p.herb_name + '」' + fmtNum(p.quantity) + ' 的入库记录？库存将相应减少。', async () => {
        try {
          // 先扣回库存
          const herb = d.herbs.find(h => h.id == p.herb_id)
          if (herb) await API.update(API.T.herbs, herb.id, { stock: Number(herb.stock) - Number(p.quantity) })
          await API.remove(API.T.purchases, p.id)
          toast('已撤销', 'ok'); await reloadData(); render()
        } catch (e) { toast(e.message, 'err') }
      })
    })
  }

  function purchaseModal() {
    if (!S.data.herbs.length) return toast('请先在药品管理中添加药品', 'err')
    const items = [{ key: uid(), herb_id: '', typed: '', quantity: 500, unit_price: 0, amount: 0 }]
    const m = showModal(
      '<div class="modal-head"><h3>药品入库单</h3><button class="x" data-act="close">×</button></div>' +
      '<div class="modal-body">' +
        '<div class="field-row"><div class="field"><label>入库单号</label><input class="input" id="poNo" value="' + genNo('RK') + '"></div>' +
        '<div class="field"><label class="req">入库日期</label><input class="input" id="poDate" type="date" value="' + today() + '"></div></div>' +
        '<div class="field"><label>供应商</label><input class="input" id="poSup" placeholder="选填"></div>' +
        '<div class="field"><label>备注</label><input class="input" id="poNote" placeholder="选填"></div>' +
        '<div class="page-head" style="margin:6px 0 8px"><div class="title" style="font-size:14px">入库明细</div><button class="btn btn-sm" data-act="addrow">＋ 添加药品</button></div>' +
        '<table class="rx-items" id="poTable"><thead><tr><th style="width:30%">药品</th><th style="width:14%">数量</th><th style="width:18%">单价</th><th style="width:24%">支出总价</th><th></th></tr></thead><tbody></tbody></table>' +
        '<div class="rx-sum"><span>合计金额</span><span class="total" id="poTotal">¥0.00</span></div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn" data-act="close">取消</button><button class="btn btn-primary" data-act="save">确认入库</button></div>',
      { cls: 'wide' }
    )
    const tbody = m.querySelector('#poTable tbody')
    const round2 = n => Math.round((Number(n) || 0) * 100) / 100
    function recalcTotals() {
      const total = items.reduce((s, it) => s + Number(it.amount || 0), 0)
      m.querySelector('#poTotal').textContent = fmtMoney(total)
    }
    // 三向联动：改数量/单价→总价 = 数量×单价；改总价→单价 = 总价÷数量
    function syncRow(tr, it, src) {
      const qty = tr.querySelector('.po-qty')
      const price = tr.querySelector('.po-price')
      const amt = tr.querySelector('.po-amt')
      if (src === 'amount') {
        const q = Number(it.quantity) || 0
        it.unit_price = q > 0 ? Math.round((Number(it.amount) / q) * 10000) / 10000 : it.unit_price
        price.value = it.unit_price
        it.amount = round2(it.amount)
        amt.value = it.amount
      } else {
        it.amount = round2((Number(it.quantity) || 0) * (Number(it.unit_price) || 0))
        amt.value = it.amount
      }
      recalcTotals()
    }
    function drawRows() {
      tbody.innerHTML = items.map((it, i) => {
        const h0 = S.data.herbs.find(x => x.id == it.herb_id)
        const disp = it.typed != null ? it.typed : (h0 ? h0.name : '')
        return '<tr data-row="' + it.key + '">' +
          '<td><div class="ac-wrap"><input class="po-herb input ac-input" autocomplete="off" placeholder="输入药名搜索" value="' + esc(disp) + '"><div class="ac-list"></div></div></td>' +
          '<td><input class="po-qty num" type="number" step="0.01" min="0" value="' + it.quantity + '"></td>' +
          '<td><input class="po-price num" type="number" step="0.01" min="0" value="' + it.unit_price + '"></td>' +
          '<td><input class="po-amt num amt" type="number" step="0.01" min="0" value="' + (it.amount || 0) + '" title="可直接输入支出总价，单价自动计算"></td>' +
          '<td><button class="btn btn-sm btn-danger" data-remove="' + it.key + '">×</button></td></tr>'
      }).join('')
      tbody.querySelectorAll('tr').forEach((tr, i) => {
        const it = items[i]
        bindHerbPicker(tr.querySelector('.po-herb'), it, h => {
          it.unit_price = Number(h.purchase_price || 0)
          tr.querySelector('.po-price').value = it.unit_price
          syncRow(tr, it, 'price')
        })
        tr.querySelector('.po-qty').oninput = e => { it.quantity = Number(e.target.value); syncRow(tr, it, 'qty') }
        tr.querySelector('.po-price').oninput = e => { it.unit_price = Number(e.target.value); syncRow(tr, it, 'price') }
        tr.querySelector('.po-amt').oninput = e => { it.amount = Number(e.target.value); syncRow(tr, it, 'amount') }
        tr.querySelector('[data-remove]').onclick = () => { if (items.length === 1) return toast('至少保留一行', 'err'); items.splice(i, 1); drawRows() }
      })
      recalcTotals()
    }
    drawRows()
    m.querySelector('[data-act=addrow]').onclick = () => { items.push({ key: uid(), herb_id: '', typed: '', quantity: 500, unit_price: 0, amount: 0 }); drawRows() }
    m.querySelectorAll('[data-act=close]').forEach(b => b.onclick = closeModal)
    m.querySelector('[data-act=save]').onclick = async () => {
      const btn = m.querySelector('[data-act=save]')
      // 输入了药名但未点选候选时：先尝试精确/唯一模糊匹配，匹配不到则标记待新建
      items.forEach(i => {
        if (!i.herb_id && i.typed && i.typed.trim()) {
          const h = findHerbByText(i.typed)
          if (h) {
            i.herb_id = h.id
            i.unit_price = Number(i.unit_price || h.purchase_price || 0)
            i.amount = round2((Number(i.quantity) || 0) * i.unit_price)
          } else {
            i.newHerbName = i.typed.trim()
          }
        }
      })
      const header = {
        purchase_no: m.querySelector('#poNo').value.trim() || genNo('RK'),
        purchase_date: m.querySelector('#poDate').value || today(),
        supplier: m.querySelector('#poSup').value.trim(),
        note: m.querySelector('#poNote').value.trim()
      }
      btn.disabled = true; btn.textContent = '保存中…'
      const createdNames = []
      try {
        // 未匹配的药品自动写入药品管理库，再按新档案完成入库
        for (const i of items) {
          if (i.herb_id || !i.newHerbName) continue
          const existed = findHerbByText(i.newHerbName)
          if (existed) { i.herb_id = existed.id; continue }
          const created = await API.insert(API.T.herbs, buildNewHerbRow(i.newHerbName, i.unit_price, header.supplier))
          if (!created) throw new Error('自动新建药品失败：' + i.newHerbName)
          i.herb_id = created.id
          S.data.herbs.push(created)
          createdNames.push(created.name)
        }
        const valid = items.filter(i => i.herb_id && Number(i.quantity) > 0)
        if (!valid.length) throw new Error('请至少填写一行有效的药品和数量')
        const payload = valid.map(i => {
          const h = S.data.herbs.find(x => x.id == i.herb_id)
          return {
            herb_id: i.herb_id, herb_name: h.name, specification: h.specification || '',
            unit: h.unit || 'g', quantity: Number(i.quantity), unit_price: Number(i.unit_price),
            amount: Number(i.amount || 0)
          }
        })
        btn.textContent = '入库中…'
        await API.recordPurchase(header, payload)
        closeModal()
        toast('入库成功，库存已更新' + (createdNames.length ? '；已自动新建药品：' + createdNames.join('、') : ''), 'ok')
        await reloadData(); render()
      } catch (e) { toast(e.message, 'err'); btn.disabled = false; btn.textContent = '确认入库' }
    }
  }

  // ==================== 处方管理 ====================
  function renderPrescriptions() {
    const q = S.filters.rxQ || ''
    bindContent(
      '<div class="page-head"><div><div class="title">处方管理</div><div class="desc" id="rxDesc"></div></div>' +
        '<button class="btn btn-primary" data-act="new">＋ 开具处方</button></div>' +
      '<div class="card card-pad">' +
        '<div class="toolbar"><div class="search"><input class="input" id="rxQ" placeholder="搜索处方号 / 患者 / 诊断 / 服药反馈" value="' + esc(q) + '"></div></div>' +
        '<div id="rxTableZone"></div>' +
      '</div>'
    )
    const c = document.getElementById('content')
    // 只刷新结果表格，不重建搜索框：避免中文输入法合成被打断
    c.querySelector('#rxQ').oninput = e => { S.filters.rxQ = e.target.value; updateRxTable() }
    c.querySelector('[data-act=new]').onclick = () => prescriptionModal()
    updateRxTable()
  }

  function updateRxTable() {
    const d = S.data
    const q = S.filters.rxQ || ''
    const list = d.prescriptions.filter(p =>
      !q || (p.prescription_no || '').includes(q) || (p.patient_name || '').includes(q) || (p.diagnosis || '').includes(q) || (p.follow_up || '').includes(q)
    )
    const total = list.reduce((s, p) => s + Number(p.total_amount || 0), 0)
    const selfCnt = list.filter(p => p.self_dispense).length
    const desc = document.getElementById('rxDesc')
    if (desc) desc.textContent = '共 ' + list.length + ' 张处方，金额 ' + fmtMoney(total) + (selfCnt ? '，其中 ' + selfCnt + ' 张自行抓药' : '')
    const zone = document.getElementById('rxTableZone')
    if (!zone) return
    zone.innerHTML =
      (list.length ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>处方号</th><th>开方日期</th><th>患者</th><th>诊断</th><th>症状摘要</th><th>药味数</th><th>剂数</th><th>金额</th><th>操作</th></tr></thead><tbody>' +
        list.map(p => {
          const cnt = d.items.filter(i => i.prescription_id == p.id).length
          const sym = (p.symptoms || '').replace(/\s+/g, ' ')
          return '<tr>' +
            '<td><span class="rx-no" style="font-size:12px">' + esc(p.prescription_no) + '</span>' + (p.self_dispense ? ' <span class="tag tag-blue" title="自行抓药，出方不扣减库存">自行抓药</span>' : '') + '</td>' +
            '<td>' + esc(p.prescribe_date) + '</td><td><b>' + esc(p.patient_name || '-') + '</b></td>' +
            '<td>' + esc(p.diagnosis || '-') + '</td>' +
            '<td style="max-width:220px;overflow:hidden;text-overflow:ellipsis">' + esc(sym.slice(0, 24) || '-') +
              (p.follow_up ? '<div class="feedback-mini" title="' + esc(p.follow_up) + '">反馈：' + esc(String(p.follow_up).replace(/\s+/g, ' ').slice(0, 18)) + (String(p.follow_up).length > 18 ? '…' : '') + '</div>' : '') +
            '</td>' +
            '<td>' + cnt + '</td><td>' + (p.doses || 1) + ' 剂</td><td class="amount">' + fmtMoney(p.total_amount) + '</td>' +
            '<td><div class="row-actions"><button class="btn btn-sm" data-view="' + p.id + '">查看/打印</button><button class="btn btn-sm" data-edit="' + p.id + '">编辑</button><button class="btn btn-sm" data-copy="' + p.id + '">复制</button><button class="btn btn-sm btn-danger" data-del="' + p.id + '">作废</button></div></td></tr>'
        }).join('') +
        '</tbody></table></div>' : '<div class="empty"><div class="ico">方</div>暂无处方，点击右上角开具</div>')
    zone.querySelectorAll('[data-view]').forEach(b => b.onclick = () => viewPrescription(d.prescriptions.find(p => p.id == b.dataset.view)))
    zone.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => prescriptionModal(d.prescriptions.find(p => p.id == b.dataset.edit)))
    zone.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => {
      const src = d.prescriptions.find(p => p.id == b.dataset.copy)
      if (src) prescriptionModal(null, src)
    })
    zone.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      const p = d.prescriptions.find(x => x.id == b.dataset.del)
      confirmBox('作废处方', '作废处方「' + p.prescription_no + '」？' + (p.self_dispense ? '该处方为自行抓药，不涉及库存回退。' : '已出库药品库存不自动回退，请人工核对。'), async () => {
        try {
          const items = d.items.filter(i => i.prescription_id == p.id)
          for (const it of items) await API.remove(API.T.items, it.id)
          await API.remove(API.T.prescriptions, p.id)
          toast('已作废', 'ok'); await reloadData(); render()
        } catch (e) { toast(e.message, 'err') }
      })
    })
  }

  // 验方选择器：支持搜索并勾选单个或多个验方，确认后由调用方追加到处方
  function openFormulaPicker(onAdd) {
    const all = S.data.formulas || []
    const m = showModal(
      '<div class="modal-head"><h3>添加验方</h3><button class="x" data-act="close">×</button></div>' +
      '<div class="modal-body">' +
        '<div class="toolbar"><div class="search"><input class="input" id="fxPickQ" placeholder="搜索验方方名 / 功效 / 主治 / 药物；可直接输入经方、扶阳验方或历代时方名"></div>' +
          '<div style="display:flex;gap:8px"><button class="btn btn-sm" data-act="all">全选当前</button><button class="btn btn-sm" data-act="none">清空选择</button></div></div>' +
        '<div class="hint" style="margin:-6px 0 10px">可勾选一个或多个我的验方，确认后其药物将追加到处方明细，可继续加减剂量或删减药味。输入方名时，若我的验方中没有，下方会显示方剂库匹配，可一键收录并添加。</div>' +
        '<div class="picker-list" id="fxPickList"></div>' +
        '<div class="fx-classic-zone" id="fxClassicZone"></div>' +
      '</div>' +
      '<div class="modal-foot"><span class="hint" id="fxPickCount" style="margin-right:auto">已选 0 个验方</span><button class="btn" data-act="close">取消</button><button class="btn btn-primary" data-act="add">添加到处方</button></div>'
    )
    const selected = new Set()
    let visible = []
    function updateCount() { m.querySelector('#fxPickCount').textContent = '已选 ' + selected.size + ' 个验方' }
    function compHtml(f) {
      const list = Array.isArray(f.items) ? f.items : []
      if (!list.length) return '暂无组成药物'
      return list.map(it => {
        const h = S.data.herbs.find(x => x.id == it.herb_id) || S.data.herbs.find(x => x.name === it.herb_name)
        const unit = (h && h.unit) || it.unit || 'g'
        return esc(it.herb_name || '') + ' ' + fmtNum(it.quantity) + esc(unit)
      }).join('、')
    }
    // 《伤寒论》经方库匹配区：我的验方中没有的经方，可一键收录并加入处方
    function drawClassic(q) {
      const zone = m.querySelector('#fxClassicZone')
      if (!zone) return
      const JF = window.JINGFANG
      const kw = (q || '').trim()
      if (!JF || !kw) { zone.innerHTML = ''; return }
      // 输入完整方名且已在我的验方库中：无需再展示经方库推荐
      const exact = JF.findByName(kw)
      if (exact && JF.ownFormula(exact)) { zone.innerHTML = ''; return }
      const list = JF.search(kw, 20).filter(cf => !JF.ownFormula(cf)).slice(0, 12)
      if (!list.length) { zone.innerHTML = ''; return }
      zone.innerHTML =
        '<div class="fx-classic-head">方剂库匹配（经方 / 扶阳验方 / 历代时方） <span class="hint">点击后自动收录到我的验方，并加入本处方</span></div>' +
        list.map((cf, i) =>
          '<div class="fx-classic-row">' +
            '<div class="fx-classic-main">' +
              '<div class="fx-pick-title"><b class="nm">' + esc(cf.name) + '</b>' + (cf.category ? ' <span class="tag tag-blue">' + esc(cf.category) + '</span>' : '') + ' <span class="fx-src">' + esc(JF.libLabel(cf) + ' · ' + (cf.source || '《伤寒论》')) + '</span></div>' +
              (cf.efficacy || cf.indications ? '<div class="fx-pick-meta">' + (cf.efficacy ? '功效：' + esc(cf.efficacy) : '') + (cf.efficacy && cf.indications ? '　' : '') + (cf.indications ? '主治：' + esc(cf.indications) : '') + '</div>' : '') +
              '<div class="fx-pick-comp">组成：' + esc(JF.compText(cf)) + '</div>' +
            '</div>' +
            '<button class="btn btn-sm btn-primary" data-cf-add="' + i + '">收录并添加</button>' +
          '</div>'
        ).join('')
      zone.querySelectorAll('[data-cf-add]').forEach(btn => {
        btn.onclick = async () => {
          const cf = list[Number(btn.dataset.cfAdd)]
          if (!cf || btn.disabled) return
          btn.disabled = true
          btn.textContent = '收录中…'
          try {
            const r = await JF.ensureSaved(cf)
            closeModal()
            if (r.created) toast('已收录「' + cf.name + '」到我的验方', 'ok')
            onAdd([r.formula])
          } catch (e) {
            toast((e && e.message) || '收录失败', 'err')
            btn.disabled = false
            btn.textContent = '收录并添加'
          }
        }
      })
    }
    function drawList() {
      const zone = m.querySelector('#fxPickList')
      if (!zone) return
      const q = (m.querySelector('#fxPickQ').value || '').trim().toLowerCase()
      visible = all.filter(f => {
        if (!q) return true
        const comp = (Array.isArray(f.items) ? f.items : []).map(it => it.herb_name || '').join(' ')
        return [f.name, f.category, f.source, f.efficacy, f.indications, f.note, comp].join(' ').toLowerCase().includes(q)
      }).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'zh'))
      if (!visible.length) {
        zone.innerHTML = '<div class="empty" style="padding:36px 16px"><div class="ico">典</div>' + (all.length ? '我的验方中没有匹配的方剂' : '我的验方库为空，可在上方输入经方、扶阳验方或历代时方名直接收录，或前往「验方管理」录入常用方剂') + '</div>'
      } else {
        zone.innerHTML = visible.map(f =>
          '<label class="picker-row fx-pick-row">' +
            '<input type="checkbox" data-fx="' + f.id + '"' + (selected.has(String(f.id)) ? ' checked' : '') + '>' +
            '<span class="fx-pick-main">' +
              '<span class="fx-pick-title"><b class="nm">' + esc(f.name) + '</b>' + (f.category ? ' <span class="tag tag-blue">' + esc(f.category) + '</span>' : '') + (f.source ? ' <span class="fx-src">' + esc(f.source) + '</span>' : '') + '</span>' +
              (f.efficacy || f.indications ? '<span class="fx-pick-meta">' + (f.efficacy ? '功效：' + esc(f.efficacy) : '') + (f.efficacy && f.indications ? '　' : '') + (f.indications ? '主治：' + esc(f.indications) : '') + '</span>' : '') +
              '<span class="fx-pick-comp">组成：' + compHtml(f) + '</span>' +
            '</span>' +
          '</label>'
        ).join('')
        zone.querySelectorAll('input[data-fx]').forEach(cb => {
          cb.onchange = () => {
            const id = String(cb.dataset.fx)
            if (cb.checked) selected.add(id)
            else selected.delete(id)
            updateCount()
          }
        })
      }
      drawClassic(m.querySelector('#fxPickQ').value)
    }
    // 只刷新列表，不重建搜索框：避免中文输入法合成被打断
    m.querySelector('#fxPickQ').oninput = drawList
    m.querySelector('[data-act=all]').onclick = () => { visible.forEach(f => selected.add(String(f.id))); drawList(); updateCount() }
    m.querySelector('[data-act=none]').onclick = () => { selected.clear(); drawList(); updateCount() }
    m.querySelectorAll('[data-act=close]').forEach(b => b.onclick = closeModal)
    m.querySelector('[data-act=add]').onclick = () => {
      const picked = all.filter(f => selected.has(String(f.id)))
      if (!picked.length) return toast('请先勾选验方', 'err')
      closeModal()
      onAdd(picked)
    }
    drawList()
    updateCount()
  }

  function prescriptionModal(editing, copying) {
    if (!S.data.herbs.length) return toast('请先在药品管理中添加药品并入库存', 'err')
    const isEdit = !!editing
    const isCopy = !isEdit && !!copying
    const src = editing || copying || null
    const oldItems = isEdit
      ? S.data.items.filter(i => i.prescription_id == editing.id).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
      : []
    // 复制处方：载入来源处方的全部内容，作为一张新处方（重新生成处方号、开方日期为今天）
    const copyItems = isCopy
      ? S.data.items.filter(i => i.prescription_id == copying.id).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
      : []
    // 编辑且原处方为自动出库时，旧处方已扣减的数量可回冲，作为本次可用库存
    const oldDeducted = {}
    if (isEdit && !editing.self_dispense) {
      const oldDoses = Math.max(1, Number(editing.doses) || 1)
      oldItems.forEach(it => {
        if (it.herb_id) oldDeducted[it.herb_id] = Number(oldDeducted[it.herb_id] || 0) + Number(it.quantity || 0) * oldDoses
      })
    }
    const items = isEdit && oldItems.length
      ? oldItems.map(it => ({
          key: uid(), herb_id: it.herb_id != null ? it.herb_id : '', typed: it.herb_name || '',
          quantity: it.quantity != null ? it.quantity : '', unit_price: Number(it.unit_price || 0),
          decoction: it.decoction || '常规'
        }))
      : isCopy && copyItems.length
        ? copyItems.map(it => {
            const h = it.herb_id != null ? S.data.herbs.find(x => x.id == it.herb_id) : null
            return {
              key: uid(), herb_id: h ? h.id : '', typed: it.herb_name || (h ? h.name : ''),
              quantity: it.quantity != null ? it.quantity : '', unit_price: Number(it.unit_price || 0),
              decoction: it.decoction || '常规'
            }
          })
        : [{ key: uid(), herb_id: '', typed: '', quantity: '', unit_price: 0, decoction: '常规' }]
    let selectedPatientId = (isEdit || isCopy) && src.patient_id != null ? src.patient_id : ''
    const initNo = isEdit ? (editing.prescription_no || genNo('CF')) : genNo('CF')
    const initDate = isEdit ? (editing.prescribe_date || today()) : today()
    const initDoses = (isEdit || isCopy) ? Math.max(1, Number(src.doses) || 1) : 1
    const initSelf = !!(src && src.self_dispense)
    const m = showModal(
      '<div class="modal-head"><h3>' + (isEdit ? '编辑处方' : (isCopy ? '复制为新处方' : '开具处方')) + '</h3><button class="x" data-act="close">×</button></div>' +
      '<div class="modal-body">' +
        '<div class="field-row-3"><div class="field"><label>处方号</label><input class="input" id="rxNo" value="' + esc(initNo) + '"></div>' +
        '<div class="field"><label class="req">开方日期</label><input class="input" id="rxDate" type="date" value="' + esc(initDate) + '"></div>' +
        '<div class="field"><label class="req">患者</label><div class="ac-wrap"><input class="input ac-input" id="rxPatient" autocomplete="off" placeholder="输入患者姓名搜索或选择" value="' + esc(src ? (src.patient_name || '') : '') + '"><div class="ac-list"></div></div></div></div>' +
        '<div style="display:flex;gap:8px;align-items:center;margin:-6px 0 8px"><span class="hint" style="margin:0">没有患者？</span><button class="btn btn-sm" data-act="quickpatient">＋ 快速建档</button></div>' +
        '<div class="history-hint" id="rxHistoryHint"></div>' +
        (isCopy ? '<div class="history-hint show" id="rxCopyHint">已复制处方 <b>' + esc(copying.prescription_no || '') + '</b> 的内容（处方号已重新生成、开方日期为今天）；可修改患者、症状、药物等任意内容，点击「确认开方」提交为一张新处方。</div>' : '') +
        '<div class="field"><label>症状描述</label><textarea class="textarea" id="rxSym" placeholder="描述患者主要症状、体征…">' + esc(src ? (src.symptoms || '') : '') + '</textarea></div>' +
        '<div class="field-row-3"><div class="field"><label>诊断</label><input class="input" id="rxDiag" placeholder="中医诊断 / 证型" value="' + esc(src ? (src.diagnosis || '') : '') + '"></div>' +
        '<div class="field"><label>治法</label><input class="input" id="rxTherapy" placeholder="如：疏风解表、清热解毒" value="' + esc(src ? (src.therapy || '') : '') + '"></div>' +
        '<div class="field"><label>剂数</label><input class="input" id="rxDoses" type="number" min="1" step="1" value="' + initDoses + '"></div></div>' +
        '<label class="chk-line" for="rxSelf"><input type="checkbox" id="rxSelf"' + (initSelf ? ' checked' : '') + '><span class="chk-t">自行抓药</span><small>勾选后出方只登记处方与金额，不校验、不扣减库存</small></label>' +
        '<div class="page-head" style="margin:6px 0 8px"><div class="title" style="font-size:14px" id="rxHerbTitle">处方药物（每剂剂量，自动出库）</div><div style="display:flex;gap:8px"><button class="btn btn-sm" data-act="addformula">＋ 添加验方</button><button class="btn btn-sm" data-act="addrow">＋ 添加药材</button></div></div>' +
        '<div class="hint" style="margin:-2px 0 8px">输入药名时下拉会显示常用剂量，选中后自动填入剂量；保存处方按本次每剂剂量自动更新药品档案的常用剂量，下次开方自动显示。</div>' +
        '<div class="history-hint" id="rxFormulaHint"></div>' +
        '<table class="rx-items" id="rxTable"><thead><tr><th class="rx-idx" style="width:46px">序号</th><th style="width:26%">药材</th><th style="width:12%">剂量</th><th style="width:11%">单价</th><th style="width:13%">金额</th><th style="width:18%">煎服要求</th><th style="width:36px"></th></tr></thead><tbody></tbody></table>' +
        '<div class="rx-sum"><span>处方金额</span><span class="total" id="rxTotal">¥0.00</span></div>' +
        '<div class="field"><label>医嘱 / 煎服方法</label><textarea class="textarea" id="rxAdvice" placeholder="如：水煎服，每日一剂，分两次温服；忌辛辣。">' + esc(src ? (src.advice || '') : '') + '</textarea></div>' +
        '<div class="field"><label>服药反馈 <span class="hint" style="font-weight:400;margin-left:4px">仅用于经验总结，不打印</span></label><textarea class="textarea" id="rxFeedback" placeholder="记录服药后的疗效、反应、不良反应及加减体会等，便于总结经验…">' + esc(isEdit ? (editing.follow_up || '') : '') + '</textarea></div>' +
      '</div>' +
      '<div class="modal-foot"><span class="hint" id="stockTip" style="margin-right:auto;color:var(--warn)"></span><button class="btn" data-act="close">取消</button><button class="btn btn-accent" data-act="save">' + (isEdit ? '保存修改' : '确认开方并出库') + '</button></div>',
      { cls: 'wide' }
    )
    const tbody = m.querySelector('#rxTable tbody')
    function recalc() {
      const doses = Math.max(1, Number(m.querySelector('#rxDoses').value) || 1)
      let total = 0
      const needByHerb = {}
      items.forEach(it => {
        if (it.herb_id) {
          const h = S.data.herbs.find(x => x.id == it.herb_id)
          if (h && !it.unit_price) it.unit_price = Number(h.sale_price || 0)
          needByHerb[it.herb_id] = Number(needByHerb[it.herb_id] || 0) + Number(it.quantity || 0) * doses
        }
        const amt = Number(it.quantity || 0) * Number(it.unit_price || 0) * doses
        total += amt
        const row = m.querySelector('[data-row="' + it.key + '"]')
        if (row) row.querySelector('.rx-amt').textContent = fmtMoney(amt)
      })
      m.querySelector('#rxTotal').textContent = fmtMoney(Math.round(total * 100) / 100)
      // 库存校验提示：按每剂剂量 × 剂数校验；自行抓药不校验；编辑时旧处方已扣数量可回冲
      const self = m.querySelector('#rxSelf').checked
      const probs = []
      if (!self) {
        Object.keys(needByHerb).forEach(hid => {
          const h = S.data.herbs.find(x => x.id == hid)
          if (!h) return
          const avail = Number(h.stock || 0) + Number(oldDeducted[hid] || 0)
          if (needByHerb[hid] > avail) probs.push(h.name)
        })
      }
      m.querySelector('#stockTip').textContent = probs.length ? '⚠ 库存不足：' + probs.join('、') : ''
      updateHerbTitle()
    }
    function saveLabel() {
      if (isEdit) return '保存修改'
      return m.querySelector('#rxSelf').checked ? '确认开方（自行抓药）' : '确认开方并出库'
    }
    function updateHerbTitle() {
      const self = m.querySelector('#rxSelf').checked
      const cnt = items.filter(it => it.herb_id || (it.typed || '').trim()).length
      m.querySelector('#rxHerbTitle').textContent =
        (self ? '处方药物（每剂剂量 · 自行抓药，不扣库存）' : '处方药物（每剂剂量，自动出库）') + ' · 共 ' + cnt + ' 味'
    }
    function syncSelfMode() {
      updateHerbTitle()
      const btn = m.querySelector('[data-act=save]')
      if (!btn.disabled) btn.textContent = saveLabel()
      recalc()
    }
    function drawRows() {
      tbody.innerHTML = items.map((it, idx) => {
        const h0 = S.data.herbs.find(x => x.id == it.herb_id)
        const disp = it.typed != null ? it.typed : (h0 ? h0.name : '')
        const d0 = herbDose(h0)
        return '<tr data-row="' + it.key + '">' +
          '<td class="rx-idx">' + (idx + 1) + '</td>' +
          '<td><div class="ac-wrap"><input class="rx-herb input ac-input" autocomplete="off" placeholder="输入药名搜索" value="' + esc(disp) + '"><div class="ac-list"></div></div></td>' +
          '<td><input class="rx-qty num" type="number" step="0.01" min="0" placeholder="' + (d0 > 0 ? '常用 ' + fmtNum(d0) : '剂量') + '" title="' + (d0 > 0 ? '常用剂量 ' + fmtNum(d0) + esc(h0.unit || 'g') + '（按最近一次开方自动更新）' : '') + '" value="' + esc(it.quantity) + '"></td>' +
          '<td><input class="rx-price num" type="number" step="0.01" min="0" value="' + it.unit_price + '"></td>' +
          '<td class="amt rx-amt">¥0.00</td>' +
          '<td><select class="rx-dec">' + window.DECOCTIONS.map(d => '<option ' + (it.decoction === d ? 'selected' : '') + '>' + d + '</option>').join('') + '</select></td>' +
          '<td><button class="btn btn-sm btn-danger" data-remove="' + it.key + '">×</button></td></tr>'
      }).join('')
      tbody.querySelectorAll('tr').forEach((tr, i) => {
        const it = items[i]
        const qtyEl = tr.querySelector('.rx-qty')
        bindHerbPicker(tr.querySelector('.rx-herb'), it, h => {
          it.unit_price = Number(h.sale_price || 0)
          tr.querySelector('.rx-price').value = it.unit_price
          // 自动带出药品档案中的常用剂量（空剂量或上次自动填入的可被新药覆盖，手动改过的剂量保留）
          const d = herbDose(h)
          if (d > 0 && (!it.quantity || it.qtyAuto)) { it.quantity = d; it.qtyAuto = true }
          qtyEl.value = it.quantity
          qtyEl.placeholder = d > 0 ? '常用 ' + fmtNum(d) : '剂量'
          qtyEl.title = d > 0 ? '常用剂量 ' + fmtNum(d) + (h.unit || 'g') + '（按最近一次开方自动更新）' : ''
          recalc()
        })
        qtyEl.oninput = e => { it.quantity = e.target.value; it.qtyAuto = false; recalc() }
        tr.querySelector('.rx-price').oninput = e => { it.unit_price = Number(e.target.value); recalc() }
        tr.querySelector('.rx-dec').onchange = e => { it.decoction = e.target.value }
        tr.querySelector('[data-remove]').onclick = () => { if (items.length === 1) return toast('至少保留一行', 'err'); items.splice(i, 1); drawRows() }
      })
      recalc()
    }
    // 查找患者最近一次处方（开方日期倒序，其次创建时间、ID 倒序）
    function findLatestPrescription(patient) {
      if (!patient) return null
      const list = S.data.prescriptions.filter(p =>
        p.patient_id == patient.id || (!p.patient_id && p.patient_name && p.patient_name === patient.name)
      )
      if (!list.length) return null
      return list.slice().sort((a, b) => {
        const d = String(b.prescribe_date || '').localeCompare(String(a.prescribe_date || ''))
        if (d) return d
        const c = String(b.created_at || '').localeCompare(String(a.created_at || ''))
        if (c) return c
        return Number(b.id || 0) - Number(a.id || 0)
      })[0]
    }
    // 自动填充患者最近一次处方
    function fillLatestPrescription(patient) {
      const hint = m.querySelector('#rxHistoryHint')
      const latest = findLatestPrescription(patient)
      if (!latest) {
        hint.textContent = '该患者暂无历史处方，请直接填写本次处方'
        hint.className = 'history-hint show'
        return
      }
      const histItems = S.data.items.filter(i => i.prescription_id == latest.id).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
      m.querySelector('#rxSym').value = latest.symptoms || ''
      m.querySelector('#rxDiag').value = latest.diagnosis || ''
      m.querySelector('#rxTherapy').value = latest.therapy || ''
      m.querySelector('#rxAdvice').value = latest.advice || ''
      m.querySelector('#rxDoses').value = Math.max(1, Number(latest.doses) || 1)
      m.querySelector('#rxSelf').checked = !!latest.self_dispense
      items.length = 0
      histItems.forEach(it => items.push({
        key: uid(), herb_id: it.herb_id != null ? it.herb_id : '', typed: it.herb_name || '',
        quantity: it.quantity != null ? it.quantity : '', unit_price: Number(it.unit_price || 0),
        decoction: it.decoction || '常规'
      }))
      if (!items.length) items.push({ key: uid(), herb_id: '', typed: '', quantity: '', unit_price: 0, decoction: '常规' })
      drawRows()
      syncSelfMode()
      hint.innerHTML = '已自动填充该患者最近处方 <b>' + esc(latest.prescription_no) + '</b>（' + esc(latest.prescribe_date || '') + ' · ' + Math.max(1, Number(latest.doses) || 1) + ' 剂' + (latest.self_dispense ? ' · 自行抓药' : '') + '），可直接修改后开方'
      hint.className = 'history-hint show'
      toast('已载入最近处方并自动填充', 'ok')
    }
    // 患者姓名自动补全：输入姓名实时匹配，选中/输入完整姓名后触发最近处方填充
    function bindPatientPicker(input) {
      const wrap = input.parentElement
      let list = wrap.querySelector('.ac-list')
      if (!list) {
        list = document.createElement('div')
        list.className = 'ac-list'
        wrap.appendChild(list)
      }
      let matches = []
      let active = -1
      function closeList() { list.classList.remove('show', 'up'); list.innerHTML = ''; active = -1 }
      function mark(i) {
        active = i
        list.querySelectorAll('.ac-item').forEach((el, idx) => el.classList.toggle('active', idx === i))
        const cur = list.querySelector('.ac-item.active')
        if (cur) cur.scrollIntoView({ block: 'nearest' })
      }
      function onPatientPicked(p) {
        if (!p) {
          selectedPatientId = ''
          if (!isEdit) {
            const hint = m.querySelector('#rxHistoryHint')
            hint.textContent = ''
            hint.className = 'history-hint'
          }
          return
        }
        selectedPatientId = p.id
        if (!isEdit) fillLatestPrescription(p)
      }
      function pick(i) {
        const p = matches[i]
        if (!p) return
        input.value = p.name
        closeList()
        onPatientPicked(p)
      }
      function openList(kw) {
        const q = (kw || '').trim().toLowerCase()
        matches = S.data.patients.slice()
          .filter(p => !q || (p.name || '').toLowerCase().includes(q) || (p.phone || '').toLowerCase().includes(q))
          .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'zh'))
          .slice(0, 20)
        if (!matches.length) {
          list.innerHTML = '<div class="ac-empty">未找到患者，可点下方“快速建档”新增</div>'
          list.classList.add('show')
          active = -1
          return
        }
        list.innerHTML = matches.map((p, i) =>
          '<div class="ac-item" data-i="' + i + '">' +
            '<span class="ac-nm">' + esc(p.name) + '</span>' +
            '<span class="ac-meta">' + esc(p.gender || '-') + ' · ' + esc(p.age || '-') + '岁' + (p.phone ? ' · ' + esc(p.phone) : '') + '</span>' +
          '</div>').join('')
        list.classList.add('show')
        list.querySelectorAll('.ac-item').forEach(el => {
          el.onmousedown = e => { e.preventDefault(); pick(Number(el.dataset.i)) }
        })
        active = -1
      }
      input.addEventListener('input', e => {
        const raw = e.target.value
        onPatientPicked(null)
        openList(raw)
        // 输入完整姓名时自动选中并载入最近处方
        const exactIdx = matches.findIndex(p => (p.name || '') === raw.trim())
        if (exactIdx >= 0) pick(exactIdx)
      })
      input.addEventListener('focus', () => { openList(input.value) })
      input.addEventListener('blur', () => setTimeout(closeList, 160))
      input.addEventListener('keydown', e => {
        const shown = list.classList.contains('show')
        const n = list.querySelectorAll('.ac-item').length
        if (e.key === 'ArrowDown') {
          e.preventDefault()
          if (!shown) return openList(input.value)
          if (n) mark((active + 1) % n)
        } else if (e.key === 'ArrowUp') {
          if (!shown) return
          e.preventDefault()
          if (n) mark((active - 1 + n) % n)
        } else if (e.key === 'Enter') {
          if (shown && active >= 0) { e.preventDefault(); pick(active) }
        } else if (e.key === 'Escape') {
          closeList()
        }
      })
    }
    drawRows()
    bindPatientPicker(m.querySelector('#rxPatient'))
    m.querySelector('#rxSelf').onchange = syncSelfMode
    m.querySelector('#rxDoses').oninput = recalc
    m.querySelector('[data-act=addrow]').onclick = () => { items.push({ key: uid(), herb_id: '', typed: '', quantity: '', unit_price: 0, decoction: '常规' }); drawRows() }
    m.querySelector('[data-act=addformula]').onclick = () => openFormulaPicker(picked => {
      // 先移除空白占位行，再合并验方药物
      for (let i = items.length - 1; i >= 0; i--) {
        if (!items[i].herb_id && !(items[i].typed || '').trim()) items.splice(i, 1)
      }
      const missing = []
      let added = 0, mergedCnt = 0
      picked.forEach(f => {
        (Array.isArray(f.items) ? f.items : []).forEach(fi => {
          const qty = Number(fi.quantity || 0)
          if (!(qty > 0)) return
          const h = S.data.herbs.find(x => x.id == fi.herb_id) || findHerbByText(fi.herb_name)
          if (!h) {
            missing.push(fi.herb_name || '')
            items.push({ key: uid(), herb_id: '', typed: fi.herb_name || '', quantity: qty, unit_price: 0, decoction: fi.decoction || '常规' })
            added++
            return
          }
          const exist = items.find(it => it.herb_id == h.id)
          if (exist) {
            exist.quantity = Number(Number(exist.quantity || 0) + qty)
            mergedCnt++
          } else {
            items.push({ key: uid(), herb_id: h.id, typed: h.name, quantity: qty, unit_price: Number(h.sale_price || 0), decoction: fi.decoction || '常规' })
            added++
          }
        })
      })
      if (!items.length) items.push({ key: uid(), herb_id: '', typed: '', quantity: '', unit_price: 0, decoction: '常规' })
      drawRows()
      const hint = m.querySelector('#rxFormulaHint')
      let msg = '已添加验方：' + picked.map(f => f.name).join('、') + '（新增 ' + added + ' 味' + (mergedCnt ? '，重复药材合并 ' + mergedCnt + ' 味' : '') + '）'
      if (missing.length) msg += '；以下药物未在药品库中找到，请手动选择：' + missing.join('、')
      hint.textContent = msg
      hint.className = 'history-hint show'
      toast(missing.length ? '验方已添加，部分药物未匹配，请手动选择' : '验方已添加到处方，可继续加减', missing.length ? 'err' : 'ok')
    })
    m.querySelector('[data-act=quickpatient]').onclick = () => {
      const nm = prompt('输入患者姓名：')
      if (!nm || !nm.trim()) return
      const btn = m.querySelector('[data-act=quickpatient]'); btn.disabled = true
      API.insert(API.T.patients, { name: nm.trim(), gender: '男' }).then(async p => {
        await reloadData()
        m.querySelector('#rxPatient').value = p.name
        selectedPatientId = p.id
        if (!isEdit) {
          const hint = m.querySelector('#rxHistoryHint')
          hint.textContent = '已快速建档：' + p.name + '（暂无历史处方），请填写本次处方'
          hint.className = 'history-hint show'
        }
        toast('已建档', 'ok')
      }).catch(e => toast(e.message, 'err')).finally(() => { btn.disabled = false })
    }
    m.querySelectorAll('[data-act=close]').forEach(b => b.onclick = closeModal)
    syncSelfMode()
    m.querySelector('[data-act=save]').onclick = async () => {
      const patientInput = m.querySelector('#rxPatient')
      let patient = selectedPatientId ? S.data.patients.find(p => p.id == selectedPatientId) : null
      if (!patient) {
        const nm = patientInput.value.trim()
        if (!nm) return toast('请输入或选择患者', 'err')
        patient = S.data.patients.find(p => (p.name || '') === nm)
        if (!patient) {
          const cand = S.data.patients.filter(p => (p.name || '').includes(nm))
          if (cand.length === 1) patient = cand[0]
        }
        if (!patient) return toast('未找到该患者，请从下拉列表选择或快速建档', 'err')
        selectedPatientId = patient.id
        patientInput.value = patient.name
      }
      const patientId = patient.id
      // 输入了药名但未点选候选时，按精确/唯一模糊匹配自动关联
      items.forEach(i => {
        if (!i.herb_id && i.typed) {
          const h = findHerbByText(i.typed)
          if (h) { i.herb_id = h.id; i.unit_price = Number(i.unit_price || h.sale_price || 0) }
        }
      })
      const missingNames = items.filter(i => !i.herb_id && (i.typed || '').trim()).map(i => i.typed.trim())
      if (missingNames.length) return toast('未找到药品：' + missingNames.join('、') + '，请从下拉列表选择或删除该行', 'err')
      const valid = items.filter(i => i.herb_id && Number(i.quantity) > 0 && S.data.herbs.some(h => h.id == i.herb_id))
      if (!valid.length) return toast('请至少填写一行有效的药材和剂量', 'err')
      const doses = Math.max(1, Number(m.querySelector('#rxDoses').value) || 1)
      const self = m.querySelector('#rxSelf').checked
      const total = valid.reduce((s, i) => s + Number(i.quantity) * Number(i.unit_price) * doses, 0)
      const header = {
        prescription_no: m.querySelector('#rxNo').value.trim() || (isEdit ? editing.prescription_no : genNo('CF')),
        prescribe_date: m.querySelector('#rxDate').value || today(),
        patient_id: patientId,
        patient_name: patient.name || '',
        patient_gender: patient.gender || '',
        patient_age: patient.age != null ? String(patient.age) : '',
        symptoms: m.querySelector('#rxSym').value.trim(),
        diagnosis: m.querySelector('#rxDiag').value.trim(),
        therapy: m.querySelector('#rxTherapy').value.trim(),
        advice: m.querySelector('#rxAdvice').value.trim(),
        follow_up: m.querySelector('#rxFeedback').value.trim(),
        doses: doses,
        self_dispense: self,
        total_amount: Math.round(total * 100) / 100
      }
      const payload = valid.map((i, idx) => {
        const h = S.data.herbs.find(x => x.id == i.herb_id)
        return {
          herb_id: i.herb_id, herb_name: h.name, specification: h.specification || '',
          quantity: Number(i.quantity), unit: h.unit || 'g', unit_price: Number(i.unit_price),
          amount: Math.round(Number(i.quantity) * Number(i.unit_price) * doses * 100) / 100,
          decoction: i.decoction, sort_order: idx
        }
      })
      const btn = m.querySelector('[data-act=save]')
      btn.disabled = true
      btn.textContent = isEdit ? '保存中…' : (self ? '开方中…' : '出库中…')
      try {
        if (isEdit) await API.updatePrescription(editing.id, header, payload)
        else await API.issuePrescription(header, payload)
        closeModal()
        if (isEdit) {
          const msg = self
            ? (editing.self_dispense ? '处方已更新（自行抓药），库存未变动' : '处方已更新，已改为自行抓药并回冲原出库库存')
            : (editing.self_dispense ? '处方已更新，已按新处方出库扣减库存' : '处方已更新，库存已按新旧处方差额调整')
          toast(msg, 'ok')
        } else {
          toast(self ? '开方成功（自行抓药），库存未变动' : '开方成功，库存已自动扣减', 'ok')
        }
        await reloadData(); render()
      } catch (e) {
        toast(e.message, 'err'); btn.disabled = false
        btn.textContent = saveLabel()
      }
    }
  }

  function viewPrescription(p) {
    if (!p) return
    const items = S.data.items.filter(i => i.prescription_id == p.id).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
    const herbRows = items.map((it, i) =>
      '<tr><td class="h-idx">' + (i + 1) + '</td><td class="h-name">' + esc(it.herb_name) + '</td><td>' + fmtNum(it.quantity) + esc(it.unit || 'g') + '</td>' +
      '<td class="h-dec">' + esc(it.decoction || '') + '</td><td style="text-align:right">' + fmtMoney(it.amount) + '</td></tr>').join('')
    const m = showModal(
      '<div class="modal-head"><h3>处方详情 · <span class="rx-no">' + esc(p.prescription_no) + '</span>' + (p.self_dispense ? ' <span class="tag tag-blue">自行抓药</span>' : '') + '</h3><button class="x" data-act="close">×</button></div>' +
      '<div class="modal-body">' +
        '<div class="field-row-3"><div class="field"><label>患者</label><div class="input" style="background:var(--bg-soft)">' + esc(p.patient_name || '-') + '</div></div>' +
        '<div class="field"><label>性别 / 年龄</label><div class="input" style="background:var(--bg-soft)">' + esc(p.patient_gender || '-') + ' / ' + esc(p.patient_age || '-') + '岁</div></div>' +
        '<div class="field"><label>开方日期</label><div class="input" style="background:var(--bg-soft)">' + esc(p.prescribe_date) + '</div></div></div>' +
        '<div class="field"><label>症状描述</label><div class="textarea" style="background:var(--bg-soft);min-height:auto">' + esc(p.symptoms || '-') + '</div></div>' +
        '<div class="field-row-3"><div class="field"><label>诊断</label><div class="input" style="background:var(--bg-soft)">' + esc(p.diagnosis || '-') + '</div></div>' +
        '<div class="field"><label>治法</label><div class="input" style="background:var(--bg-soft)">' + esc(p.therapy || '-') + '</div></div>' +
        '<div class="field"><label>剂数</label><div class="input" style="background:var(--bg-soft)">' + (p.doses || 1) + ' 剂</div></div></div>' +
        (p.self_dispense ? '<div class="self-note">本处方为<b>自行抓药</b>，出方时未校验、未扣减库存。</div>' : '') +
        '<div class="field"><label>处方药物（每剂剂量 · 共 ' + items.length + ' 味）</label><div class="table-wrap"><table class="rx-herbs"><thead><tr><th class="h-idx">序号</th><th>药材</th><th>每剂剂量</th><th>煎服要求</th><th style="text-align:right">金额</th></tr></thead><tbody>' + herbRows + '</tbody></table></div></div>' +
        '<div class="rx-sum"><span>合计</span><span class="total">' + fmtMoney(p.total_amount) + '</span></div>' +
        '<div class="field"><label>医嘱 / 煎服方法</label><div class="textarea" style="background:var(--bg-soft);min-height:auto">' + esc(p.advice || '-') + '</div></div>' +
        '<div class="field"><label>服药反馈 <span class="hint" style="font-weight:400;margin-left:4px">经验总结 · 不打印</span></label><div class="textarea" style="background:var(--bg-soft);min-height:auto">' + esc(p.follow_up || '暂无反馈记录') + '</div></div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn" data-act="close">关闭</button><button class="btn" data-act="edit">编辑处方</button><button class="btn btn-primary" data-act="print">⎙ 打印处方</button></div>',
      { cls: 'wide' }
    )
    m.querySelectorAll('[data-act=close]').forEach(b => b.onclick = closeModal)
    m.querySelector('[data-act=edit]').onclick = () => { closeModal(); prescriptionModal(p) }
    m.querySelector('[data-act=print]').onclick = () => printPrescription(p, items)
  }

  function printPrescription(p, items) {
    const herbRows = items.map((it, i) =>
      '<tr><td class="h-idx">' + (i + 1) + '</td><td class="h-name">' + esc(it.herb_name) + '</td><td>' + fmtNum(it.quantity) + esc(it.unit || 'g') + '</td>' +
      '<td class="h-dec">' + esc(it.decoction || '常规') + '</td></tr>').join('')
    const area = document.getElementById('printArea')
    area.innerHTML =
      '<div class="rx-paper">' +
        '<div class="rx-top"><h1>处 方 笺</h1><div class="clinic">岐黄堂 · 中医处方管理系统</div></div>' +
        '<div class="rx-meta">' +
          '<div>姓名：<b>' + esc(p.patient_name || '') + '</b></div><div>性别：' + esc(p.patient_gender || '') + '</div>' +
          '<div>年龄：' + esc(p.patient_age || '') + ' 岁</div><div>日期：' + esc(p.prescribe_date) + '</div>' +
          '<div>剂数：<b>' + (p.doses || 1) + '</b> 剂</div>' +
          '<div>调配方式：<b>' + (p.self_dispense ? '自行抓药' : '自动出库') + '</b></div>' +
          '<div class="full">处方编号：<span class="rx-no">' + esc(p.prescription_no) + '</span></div>' +
        '</div>' +
        '<div class="rx-section-title">处方药物（每剂剂量 · 共 ' + items.length + ' 味）</div>' +
        '<table class="rx-herbs"><thead><tr><td class="h-idx">序号</td><td class="h-name">药材名称</td><td>每剂剂量</td><td class="h-dec">煎服要求</td></tr></thead><tbody>' + herbRows + '</tbody></table>' +
        '<div class="rx-foot"><span>处方编号：' + esc(p.prescription_no) + '</span><span>打印时间：' + today() + ' ' + nowTime() + '</span></div>' +
      '</div>'
    window.print()
  }

  window.__PAGES2 = { renderPurchases, renderPrescriptions }
  window.__TCM_HELPERS = { bindHerbPicker, findHerbByText }

  // 启动：显示加载态 → 检查会话 → 进入应用或登录页
  async function boot() {
    const root = document.getElementById('app')
    root.innerHTML = '<div class="loading-mask"><div class="spinner"></div><div>正在加载岐黄堂…</div></div>'
    try {
      const s = await API.getSession()
      if (s && s.user) {
        C.state.session = s
        window.__session = s
        await reloadData()
        render()
      } else {
        // renderLogin 在 app.js 中，通过 __TCM 间接调用：触发自定义事件
        C.showLogin()
      }
    } catch (e) {
      C.showLogin()
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot)
  else boot()
})()

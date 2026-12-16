/*
 * 页面渲染模块。挂在 window.PAGES_FN，由 app.js 调用。
 */
(function () {
  'use strict'

  const L = window.LOGIC
  const A = window.API
  const U = window.APP_UI
  const $ = U.$, $$ = U.$$
  const num = L.num, money = U.money, esc = U.esc, toast = U.toast

  function d() { return U.state.data }
  function canEdit() { return U.state.role !== 'viewer' }
  function isAdmin() { return U.state.role === 'admin' }
  function currentMonth() { return U.state.month || L.monthOf(new Date().toISOString().slice(0, 10)) }

  // 主业务成本小类：优先用 config.js 的字典，缺失/为空时内置兜底。
  // 防止浏览器缓存旧版 config.js 导致分组列表为空、明细一行都渲染不出来。
  const FALLBACK_SUB_CATEGORIES = ['电子器件', '通信服务费', '快递费用', '餐饮费用', '车辆费用', '其它费用']
  const SUB_CATEGORIES = (window.MAIN_SUB_CATEGORIES && window.MAIN_SUB_CATEGORIES.length)
    ? window.MAIN_SUB_CATEGORIES : FALLBACK_SUB_CATEGORIES

  function section(title, body, action) {
    const actions = action ? `<div class="card-actions">${action}</div>` : ''
    return `<section class="card">
      <div class="card-head"><h3>${title}</h3>${actions}</div>
      <div class="card-body">${body}</div>
    </section>`
  }

  function empty(text) { return `<div class="empty">${text}</div>` }

  function selectChannels(name, value, id) {
    return `<select id="${id || ''}" name="${name}">` +
      window.CHANNELS.map(c => `<option value="${c}" ${c === value ? 'selected' : ''}>${c}</option>`).join('') +
      `</select>`
  }

  // 当前库存柱状图：纯 SVG 渲染，无需外部图表库；超宽时容器横向滚动
  function stockChart(items) {
    if (!items || !items.length) return empty('还没有物料库存')
    const rows = items.map(i => ({
      name: String(i.name || '未命名'),
      qty: num(i.stock_qty),
      type: i.item_type === 'product' ? 'product' : 'component'
    }))
    const width = Math.max(680, rows.length * 74)
    const height = 250
    const left = 46, right = 16, top = 18, bottom = 52
    const plotW = width - left - right
    const plotH = height - top - bottom
    const max = Math.max(1, ...rows.map(r => r.qty))
    const step = plotW / rows.length
    const barW = Math.min(30, step * 0.56)
    const base = top + plotH
    const ticks = [0, 0.5, 1]
    const short = s => s.length > 7 ? s.slice(0, 6) + '…' : s

    const grid = ticks.map(t => {
      const y = base - t * plotH
      return `<line x1="${left}" y1="${y}" x2="${width - right}" y2="${y}" stroke="var(--border)" stroke-dasharray="${t ? '4 4' : '0'}"/>
        <text x="${left - 8}" y="${y + 4}" text-anchor="end">${L.round(max * t)}</text>`
    }).join('')

    const bars = rows.map((r, i) => {
      const x = left + i * step + (step - barW) / 2
      const h = r.qty > 0 ? Math.max(2, r.qty / max * plotH) : 2
      const y = base - h
      const color = r.qty <= 0 ? 'var(--danger)' : (r.type === 'product' ? 'var(--success)' : 'var(--primary)')
      return `<g><title>${esc(r.name)}：库存 ${L.round(r.qty)}</title>
        <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="4" fill="${color}" opacity="0.88"/>
        <text class="val" x="${x + barW / 2}" y="${y - 7}" text-anchor="middle" fill="${color}">${L.round(r.qty)}</text>
        <text x="${x + barW / 2}" y="${base + 18}" text-anchor="middle">${esc(short(r.name))}</text></g>`
    }).join('')

    return `<div class="chart-scroll"><svg class="stock-chart" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="当前库存柱状图">
      ${grid}${bars}
      <text x="${left}" y="${height - 8}" class="legend">■ 元器件</text>
      <text x="${left + 74}" y="${height - 8}" class="legend" fill="var(--success)">■ 成品</text>
      <text x="${left + 136}" y="${height - 8}" class="legend" fill="var(--danger)">■ 库存≤0</text>
    </svg></div>
    <p class="hint">共 ${rows.length} 种物料，库存合计 ${L.round(rows.reduce((s, r) => s + r.qty, 0))}。鼠标悬停柱形可查看完整名称。</p>`
  }

  // ============ 总览 ============
  function pageDashboard() {
    const D = d()
    const month = currentMonth()
    const profit = L.companyNetProfit(D.sales, D.expenses, D.fixedCosts, month)
    const balances = L.currentBalances(D.balances, D.sales, D.purchases, D.expenses)
    const pending = L.pendingList(D.purchases, D.sales)
    const lowStock = D.items.filter(i => num(i.stock_qty) <= 0)

    const expMap = L.expensesByCategory(D.expenses, D.fixedCosts, month)
    const chans = L.channelSummary(D.sales, D.purchases, D.expenses, month)

    $('#content').innerHTML = `
      <div class="metrics">
        <div class="metric m-green"><div class="metric-top"><span class="metric-ico">↑</span><div class="m-label">${month} 产品毛利</div></div><div class="m-value">${money(profit.gross)}</div></div>
        <div class="metric m-amber"><div class="metric-top"><span class="metric-ico">↓</span><div class="m-label">${month} 费用合计</div></div><div class="m-value">${money(profit.expenses)}</div></div>
        <div class="metric hi"><div class="metric-top"><span class="metric-ico">¥</span><div class="m-label">${month} 公司最终利润</div></div><div class="m-value">${money(profit.net)}</div></div>
        <div class="metric m-violet"><div class="metric-top"><span class="metric-ico">◷</span><div class="m-label">待办未闭环</div></div><div class="m-value">${pending.length} 笔</div></div>
      </div>
      <div class="grid-2">
        ${section('资金余额（各渠道）', `
          <div class="bal-grid">${window.CHANNELS.map(c =>
            `<div class="bal-item"><span>${c}</span><b>${money(balances[c])}</b></div>`).join('')}</div>`)}
        ${section('当月费用构成', `
          <table class="tbl"><tbody>${window.EXPENSE_CATEGORIES.map(c =>
            `<tr><td>${c}</td><td class="num">${money(expMap[c])}</td></tr>`).join('')}</tbody></table>`)}
      </div>
      ${section('当前库存', stockChart(D.items))}
      ${section('分渠道收支（' + month + '）', `
        <table class="tbl"><thead><tr><th>渠道</th><th class="num">销售收入</th><th class="num">采购支出</th><th class="num">费用支出</th><th class="num">渠道净额</th></tr></thead>
        <tbody>${window.CHANNELS.map(c => {
          const r = chans[c]
          return `<tr><td>${c}</td><td class="num">${money(r.income)}</td><td class="num">${money(r.purchase)}</td><td class="num">${money(r.expense)}</td><td class="num"><b>${money(r.net)}</b></td></tr>`
        }).join('')}</tbody></table>`)}
      ${lowStock.length ? section('库存预警', `<p class="warn">${lowStock.length} 种物料库存≤0：${lowStock.map(i => esc(i.name)).join('、')}</p>`) : ''}
    `
  }

  // ============ 物料档案 ============
  function pageItems() {
    const items = d().items
    const addBtn = canEdit()
      ? `<button class="btn primary sm" onclick="PAGES_FN.itemForm()">+ 新增物料</button>` +
        (items.length ? `<button class="btn ghost sm" onclick="PAGES_FN.clearItems()">清空全部</button>` : '')
      : ''
    $('#content').innerHTML = section('物料列表（元器件与成品共用）', `
      ${items.length ? `<table class="tbl"><thead><tr><th>名称</th><th>类型</th><th>规格</th><th class="num">库存</th><th class="num">平均成本</th><th>操作</th></tr></thead><tbody>
        ${items.map(i => `<tr>
          <td>${esc(i.name)}</td>
          <td><span class="tag ${i.item_type === 'product' ? 'blue' : ''}">${i.item_type === 'product' ? '成品' : '元器件'}</span></td>
          <td>${esc(i.spec || '-')}</td>
          <td class="num">${L.round(i.stock_qty)} ${esc(i.unit || '')}</td>
          <td class="num">${money(i.avg_cost)}</td>
          <td>${canEdit() ? `<button class="link" onclick="PAGES_FN.itemForm(${i.id})">编辑</button> <button class="link danger" onclick="PAGES_FN.deleteItem(${i.id})">删除</button>` : '-'}</td>
        </tr>`).join('')}
      </tbody></table>` : empty('还没有物料，先新增一个元器件吧')}
    `, addBtn)
  }

  // 统计物料被业务单据引用情况
  function itemRefCount(itemId) {
    const D = d()
    const purchases = D.purchases.filter(p => p.item_id === itemId).length
    const sales = D.sales.filter(s => s.item_id === itemId).length
    let assemble = 0, bom = 0
    for (const a of D.assemblies) {
      if (a.product_id === itemId) assemble += 1
      try {
        const details = typeof a.bom === 'string' ? JSON.parse(a.bom || '[]') : (a.bom || [])
        if (details.some(x => Number(x.itemId) === itemId)) bom += 1
      } catch (e) { /* 忽略损坏的 BOM 数据 */ }
    }
    return { purchases, sales, assemble, bom }
  }

  function deleteItem(id) {
    if (!canEdit()) return toast('只读账号不能删除', 'err')
    const item = d().items.find(x => x.id === id)
    if (!item) return
    const r = itemRefCount(id)
    const refs = r.purchases + r.sales + r.assemble + r.bom
    openModal('删除物料', `
      <p>${esc(item.name)} · ${item.item_type === 'product' ? '成品' : '元器件'} · 库存 ${L.round(item.stock_qty)} ${esc(item.unit || '')}</p>
      ${refs ? `<p class="hint">被引用：采购单 ${r.purchases} 笔、销售单 ${r.sales} 笔、组装成品 ${r.assemble} 笔、BOM 用料 ${r.bom} 笔。历史单据保留原有名称快照，不受影响。</p>` : `<p class="hint">该物料暂无业务单据引用。</p>`}
      <p class="warn">仅删除物料档案本身，不删除历史单据；删除后不可恢复。若后续需回滚引用该物料的单据，请谨慎操作。</p>
    `, async () => {
      await A.remove(A.T.items, id)
      toast('物料已删除', 'ok')
      await U.refresh()
      return true
    })
  }

  function clearItems() {
    if (!canEdit()) return toast('只读账号不能删除', 'err')
    const rows = d().items
    if (!rows.length) return toast('暂无物料', 'err')
    openModal('清空全部物料', `
      <p>将删除全部 ${rows.length} 种物料档案。</p>
      <p class="warn">仅删除物料档案，不删除历史业务单据（单据保留名称快照）。此操作不可恢复，主要用于测试清理；清空后如需继续录入，请重新建立物料档案。</p>
    `, async () => {
      const n = await A.removeWhere(A.T.items, { in: { id: rows.map(x => x.id) } })
      toast(`已删除 ${n} 种物料`, 'ok')
      await U.refresh()
      return true
    })
  }

  function itemForm(id) {
    if (!canEdit()) return toast('只读账号不能修改', 'err')
    const item = id ? d().items.find(x => x.id === id) : null
    openModal(item ? '编辑物料' : '新增物料', `
      <div class="form-grid">
        <div class="field"><label>名称 *</label><input id="f_name" value="${esc(item?.name || '')}"></div>
        <div class="field"><label>类型 *</label><select id="f_type">
          <option value="component" ${item?.item_type === 'component' ? 'selected' : ''}>元器件</option>
          <option value="product" ${item?.item_type === 'product' ? 'selected' : ''}>成品</option>
        </select></div>
        <div class="field"><label>规格型号</label><input id="f_spec" value="${esc(item?.spec || '')}"></div>
        <div class="field"><label>单位</label><input id="f_unit" value="${esc(item?.unit || '个')}"></div>
        <div class="field"><label>期初数量</label><input id="f_qty" type="number" step="0.01" value="${num(item?.initial_qty || 0)}"></div>
        <div class="field"><label>期初成本单价</label><input id="f_cost" type="number" step="0.01" value="${num(item?.initial_cost || 0)}"></div>
        <div class="field"><label>科目编码（预留）</label><input id="f_subject" value="${esc(item?.subject_code || '')}"></div>
      </div>
      <p class="hint">期初数量与成本只在首次建档时填；后期用采购单和组装单自动更新库存。</p>
    `, async () => {
      const name = $('#f_name').value.trim()
      if (!name) { toast('请填名称', 'err'); return false }
      const row = {
        name,
        item_type: $('#f_type').value,
        spec: $('#f_spec').value.trim(),
        unit: $('#f_unit').value.trim() || '个',
        subject_code: $('#f_subject').value.trim() || null
      }
      if (!item) {
        const q = num($('#f_qty').value), c = num($('#f_cost').value)
        row.stock_qty = q; row.avg_cost = c; row.initial_qty = q; row.initial_cost = c
        await A.insert(A.T.items, row)
        toast('物料已新增', 'ok')
      } else {
        await A.update(A.T.items, item.id, row)
        toast('物料已更新', 'ok')
      }
      await U.refresh()
      return true
    })
  }

  // ============ 采购入库 ============
  function pagePurchase() {
    const rows = d().purchases
    const addBtn = canEdit() ? `<button class="btn primary sm" onclick="PAGES_FN.purchaseForm()">+ 采购入库</button>` : ''
    const clearBtn = canEdit() && rows.length ? `<button class="btn ghost sm" onclick="PAGES_FN.clearPurchases()">清空全部</button>` : ''
    $('#content').innerHTML = section('采购记录', `
      ${rows.length ? `<table class="tbl"><thead><tr><th>日期</th><th>物料</th><th class="num">数量</th><th class="num">单价</th><th class="num">金额</th><th>渠道</th><th>票/款</th><th>供应商</th><th>操作</th></tr></thead><tbody>
        ${rows.map(p => `<tr>
          <td>${esc(p.purchase_date)}</td><td>${esc(p.item_name)}</td>
          <td class="num">${L.round(p.quantity)}</td><td class="num">${money(p.unit_price)}</td>
          <td class="num">${money(p.amount)}</td><td><span class="tag">${esc(p.channel)}</span></td>
          <td><span class="tag ${statusClass(p.match_status)}">${esc(p.match_status)}</span></td>
          <td>${esc(p.supplier || '-')}</td>
          <td>${canEdit() ? `<button class="link danger" onclick="PAGES_FN.deletePurchase(${p.id})">删除</button>` : '-'}</td>
        </tr>`).join('')}
      </tbody></table>` : empty('还没有采购记录')}
      <p class="hint">删除采购单会同时回滚该单增加的库存（逆移动加权成本），用于纠正测试录入；不可恢复。</p>
    `, addBtn + clearBtn)
  }

  // 删除业务单据时回滚库存，避免测试清理后库存与单据对不上
  async function rollbackPurchase(p) {
    const item = d().items.find(i => i.id === p.item_id)
    if (!item) return
    const q = num(item.stock_qty), c = num(item.avg_cost)
    const newQ = L.round(q - num(p.quantity))
    const newC = newQ > 0 ? L.round((q * c - num(p.amount)) / newQ) : c
    const patch = { stock_qty: newQ, avg_cost: newC }
    await A.update(A.T.items, item.id, patch)
    Object.assign(item, patch) // 连续删同一物料时，后续回滚基于最新库存
  }

  async function rollbackSale(s) {
    const item = d().items.find(i => i.id === s.item_id)
    if (!item) return
    const patch = { stock_qty: L.round(num(item.stock_qty) + num(s.quantity)) }
    await A.update(A.T.items, item.id, patch)
    Object.assign(item, patch)
  }

  function deletePurchase(id) {
    if (!canEdit()) return toast('只读账号不能删除', 'err')
    const p = d().purchases.find(x => x.id === id)
    if (!p) return
    openModal('删除采购入库单', `
      <p>${esc(p.purchase_date)} · ${esc(p.item_name)} · ${L.round(p.quantity)} 件 · ${money(p.amount)}</p>
      <p class="warn">删除后回滚该单增加的库存；不可恢复。</p>
    `, async () => {
      await rollbackPurchase(p)
      await A.remove(A.T.purchases, id)
      toast('采购单已删除', 'ok')
      await U.refresh()
      return true
    })
  }

  function clearPurchases() {
    if (!canEdit()) return toast('只读账号不能删除', 'err')
    const rows = d().purchases
    if (!rows.length) return toast('暂无采购记录', 'err')
    openModal('清空全部采购记录', `
      <p>将删除全部 ${rows.length} 笔采购单，并逐笔回滚库存影响。</p>
      <p class="warn">此操作不可恢复，仅用于测试清理。若物料已被组装或销售，库存可能变为负数，请到「物料档案」校准。</p>
    `, async () => {
      for (const p of rows) await rollbackPurchase(p)
      const n = await A.removeWhere(A.T.purchases, { in: { id: rows.map(x => x.id) } })
      toast(`已删除 ${n} 笔采购单`, 'ok')
      await U.refresh()
      return true
    })
  }

  function statusClass(s) {
    return (!s || s === '齐全') ? 'green' : 'amber'
  }

  function purchaseForm() {
    if (!canEdit()) return toast('只读账号不能录入', 'err')
    const items = d().items.filter(i => i.item_type === 'component')
    if (!items.length) { toast('请先新增元器件物料', 'err'); return }
    const today = new Date().toISOString().slice(0, 10)
    openModal('采购入库', `
      <div class="form-grid">
        <div class="field"><label>日期 *</label><input id="f_date" type="date" value="${today}"></div>
        <div class="field"><label>物料 *</label><select id="f_item">${items.map(i => `<option value="${i.id}">${esc(i.name)}</option>`).join('')}</select></div>
        <div class="field"><label>数量 *</label><input id="f_qty" type="number" step="0.01" value="1"></div>
        <div class="field"><label>单价 *</label><input id="f_price" type="number" step="0.01" value="0"></div>
        <div class="field"><label>渠道 *</label>${selectChannels('channel', '对公', 'f_channel')}</div>
        <div class="field"><label>供应商</label><input id="f_supplier"></div>
        <div class="field"><label>发票号码</label><input id="f_invoice"></div>
        <div class="field"><label>票款状态</label><select id="f_match">
          ${window.MATCH_STATUS.map(s => `<option value="${s}">${s}</option>`).join('')}
        </select></div>
        <div class="field full"><label>备注</label><input id="f_note"></div>
      </div>
      <p class="hint">金额 = 数量 × 单价，保存后自动按移动加权平均更新库存成本。</p>
    `, async () => {
      const date = $('#f_date').value
      const itemId = Number($('#f_item').value)
      const qty = num($('#f_qty').value), price = num($('#f_price').value)
      if (!date || qty <= 0 || price <= 0) { toast('请填日期、数量和单价', 'err'); return false }
      const item = d().items.find(i => i.id === itemId)
      const amount = L.round(qty * price)
      const ms = $('#f_match').value
      const row = {
        purchase_date: date, item_id: itemId, item_name: item.name,
        quantity: qty, unit_price: price, amount,
        channel: $('#f_channel').value,
        supplier: $('#f_supplier').value.trim() || null,
        invoice_no: $('#f_invoice').value.trim() || null,
        invoice_status: ms === '待补票' ? '待补票' : '已收票',
        pay_status: ms === '待付款' ? '待付款' : '已付款',
        match_status: ms,
        note: $('#f_note').value.trim() || null,
        operator_name: stateUserName()
      }
      await A.insert(A.T.purchases, row)
      const patch = L.applyPurchase(item, qty, amount)
      await A.update(A.T.items, item.id, patch)
      toast('采购已入库，库存成本已更新', 'ok')
      await U.refresh()
      return true
    })
  }

  function stateUserName() {
    const u = U.state.user
    return u.name || u.email || '成员'
  }

  // ============ 组装成品 ============
  function pageAssemble() {
    const rows = d().assemblies
    const addBtn = canEdit() ? `<button class="btn primary sm" onclick="PAGES_FN.assembleForm()">+ 组装成品</button>` : ''
    $('#content').innerHTML = section('组装记录（BOM）', `
      ${rows.length ? `<table class="tbl"><thead><tr><th>日期</th><th>成品</th><th class="num">数量</th><th class="num">单位成本</th><th class="num">总成本</th><th>操作人</th></tr></thead><tbody>
        ${rows.map(a => `<tr><td>${esc(a.assemble_date)}</td><td>${esc(a.product_name)}</td>
          <td class="num">${L.round(a.quantity)}</td><td class="num">${money(a.unit_cost)}</td>
          <td class="num">${money(a.total_cost)}</td><td>${esc(a.operator_name || '-')}</td></tr>`).join('')}
      </tbody></table>` : empty('还没有组装记录')}
    `, addBtn)
  }

  function assembleForm() {
    if (!canEdit()) return toast('只读账号不能录入', 'err')
    const D = d()
    const comps = D.items.filter(i => i.item_type === 'component')
    const products = D.items.filter(i => i.item_type === 'product')
    if (!comps.length || !products.length) { toast('请先建立元器件和成品物料', 'err'); return }
    const today = new Date().toISOString().slice(0, 10)
    openModal('组装成品', `
      <div class="form-grid">
        <div class="field"><label>日期 *</label><input id="f_date" type="date" value="${today}"></div>
        <div class="field"><label>成品 *</label><select id="f_product">${products.map(i => `<option value="${i.id}">${esc(i.name)}</option>`).join('')}</select></div>
        <div class="field"><label>组装数量 *</label><input id="f_qty" type="number" step="0.01" value="1"></div>
      </div>
      <div class="bom-head">用料清单（BOM）<button type="button" class="btn ghost sm" id="btnAddBom">+ 加一行</button></div>
      <div id="bomLines"></div>
      <p class="hint">成品单位成本 = 各元器件用量 × 当前平均成本 之和；保存后扣减元器件库存、增加成品库存。</p>
    `, async () => {
      const date = $('#f_date').value
      const productId = Number($('#f_product').value)
      const qty = num($('#f_qty').value)
      if (!date || qty <= 0) { toast('请填日期和数量', 'err'); return false }
      const bom = []
      $$('.bom-line').forEach(line => {
        const iid = Number($('.bom-item', line).value)
        const bqty = num($('.bom-qty', line).value)
        if (iid && bqty > 0) bom.push({ itemId: iid, qty: bqty })
      })
      if (!bom.length) { toast('至少填一行用料', 'err'); return false }
      const itemMap = new Map(D.items.map(i => [i.id, i]))
      const calc = L.computeAssemblyCost(bom, itemMap)
      const product = itemMap.get(productId)
      const row = {
        assemble_date: date, product_id: productId, product_name: product.name,
        quantity: qty, bom: JSON.stringify(calc.details),
        unit_cost: calc.unitCost, total_cost: L.round(calc.unitCost * qty),
        operator_name: stateUserName()
      }
      await A.insert(A.T.assemblies, row)
      // 扣减元器件、增加成品
      for (const line of calc.details) {
        const it = itemMap.get(Number(line.itemId))
        if (!it) continue
        await A.update(A.T.items, it.id, { stock_qty: L.round(num(it.stock_qty) - num(line.qty) * qty) })
      }
      const pNewQty = L.round(num(product.stock_qty) + qty)
      const pOldQty = num(product.stock_qty), pOldCost = num(product.avg_cost)
      const incomingCost = calc.unitCost * qty
      const pNewAvg = pNewQty > 0 ? L.round((pOldQty * pOldCost + incomingCost) / pNewQty) : 0
      await A.update(A.T.items, product.id, { stock_qty: pNewQty, avg_cost: pNewAvg })
      toast('组装完成，库存已更新', 'ok')
      await U.refresh()
      return true
    })
    function addBomLine() {
      const div = document.createElement('div')
      div.className = 'bom-line'
      div.innerHTML = `<select class="bom-item">${comps.map(i => `<option value="${i.id}">${esc(i.name)}（库存${L.round(i.stock_qty)}）</option>`).join('')}</select>
        <input class="bom-qty" type="number" step="0.01" value="1" placeholder="用量">
        <button type="button" class="link bom-del">删除</button>`
      $('#bomLines').appendChild(div)
      $('.bom-del', div).onclick = () => div.remove()
    }
    $('#btnAddBom').onclick = addBomLine
    addBomLine()
  }

  // ============ 弹窗 ============
  function openModal(title, body, onOk) {
    const root = $('#modalRoot')
    root.innerHTML = `<div class="modal-mask">
      <div class="modal">
        <div class="modal-head"><h3>${title}</h3><button class="modal-x" id="modalX">×</button></div>
        <div class="modal-body">${body}</div>
        <div class="modal-foot"><button class="btn ghost" id="modalCancel">取消</button><button class="btn primary" id="modalOk">保存</button></div>
      </div></div>`
    const close = () => { root.innerHTML = '' }
    $('#modalX').onclick = close
    $('#modalCancel').onclick = close
    $('#modalOk').onclick = async () => {
      const btn = $('#modalOk'); btn.disabled = true
      try {
        const ok = await onOk()
        if (ok !== false) close()
      } catch (e) {
        toast(e.message || '保存失败', 'err')
      }
      btn.disabled = false
    }
  }

  // ============ 销售出库 ============
  function pageSale() {
    const rows = d().sales
    const addBtn = canEdit() ? `<button class="btn primary sm" onclick="PAGES_FN.saleForm()">+ 销售出库</button>` : ''
    const clearBtn = canEdit() && rows.length ? `<button class="btn ghost sm" onclick="PAGES_FN.clearSales()">清空全部</button>` : ''
    const totalProfit = rows.reduce((s, x) => s + num(x.profit), 0)
    $('#content').innerHTML = `
      <div class="metrics">
        <div class="metric hi"><div class="metric-top"><span class="metric-ico">¥</span><div class="m-label">累计产品毛利</div></div><div class="m-value">${money(totalProfit)}</div></div>
        <div class="metric m-cyan"><div class="metric-top"><span class="metric-ico">↑</span><div class="m-label">销售单数</div></div><div class="m-value">${rows.length}</div></div>
        <div class="metric m-green"><div class="metric-top"><span class="metric-ico">✓</span><div class="m-label">已闭环</div></div><div class="m-value">${rows.filter(s => !s.match_status || s.match_status === '齐全').length}</div></div>
        <div class="metric m-amber"><div class="metric-top"><span class="metric-ico">◷</span><div class="m-label">待办</div></div><div class="m-value">${rows.filter(s => s.match_status && s.match_status !== '齐全').length}</div></div>
      </div>` + section('销售记录', `
      ${rows.length ? `<table class="tbl"><thead><tr><th>日期</th><th>成品</th><th class="num">数量</th><th class="num">售价</th><th class="num">成本快照</th><th class="num">毛利</th><th>渠道</th><th>票/款</th><th>客户</th><th>操作</th></tr></thead><tbody>
        ${rows.map(s => `<tr>
          <td>${esc(s.sale_date)}</td><td>${esc(s.item_name)}</td>
          <td class="num">${L.round(s.quantity)}</td><td class="num">${money(s.amount)}</td>
          <td class="num">${money(s.cost_snapshot)}</td>
          <td class="num" style="color:var(--success);font-weight:600">${money(s.profit)}</td>
          <td><span class="tag">${esc(s.channel)}</span></td>
          <td><span class="tag ${statusClass(s.match_status)}">${esc(s.match_status)}</span></td>
          <td>${esc(s.customer || '-')}</td>
          <td>${canEdit() ? `<button class="link danger" onclick="PAGES_FN.deleteSale(${s.id})">删除</button>` : '-'}</td>
        </tr>`).join('')}
      </tbody></table>` : empty('还没有销售记录')}
      <p class="hint">删除销售单会同时把售出的数量加回成品库存；成本和利润按剩余单据重新统计，不可恢复。</p>
    `, addBtn + clearBtn)
  }

  function deleteSale(id) {
    if (!canEdit()) return toast('只读账号不能删除', 'err')
    const s = d().sales.find(x => x.id === id)
    if (!s) return
    openModal('删除销售出库单', `
      <p>${esc(s.sale_date)} · ${esc(s.item_name)} · ${L.round(s.quantity)} 件 · ${money(s.amount)}</p>
      <p class="warn">删除后把数量加回成品库存；不可恢复。</p>
    `, async () => {
      await rollbackSale(s)
      await A.remove(A.T.sales, id)
      toast('销售单已删除', 'ok')
      await U.refresh()
      return true
    })
  }

  function clearSales() {
    if (!canEdit()) return toast('只读账号不能删除', 'err')
    const rows = d().sales
    if (!rows.length) return toast('暂无销售记录', 'err')
    openModal('清空全部销售记录', `
      <p>将删除全部 ${rows.length} 笔销售单，并把售出数量加回成品库存。</p>
      <p class="warn">此操作不可恢复，仅用于测试清理。毛利、利润和待办清单会按剩余单据重新统计。</p>
    `, async () => {
      for (const s of rows) await rollbackSale(s)
      const n = await A.removeWhere(A.T.sales, { in: { id: rows.map(x => x.id) } })
      toast(`已删除 ${n} 笔销售单`, 'ok')
      await U.refresh()
      return true
    })
  }

  function saleForm() {
    if (!canEdit()) return toast('只读账号不能录入', 'err')
    const products = d().items.filter(i => i.item_type === 'product')
    if (!products.length) { toast('请先建立成品物料', 'err'); return }
    const today = new Date().toISOString().slice(0, 10)
    openModal('销售出库', `
      <div class="form-grid">
        <div class="field"><label>日期 *</label><input id="f_date" type="date" value="${today}"></div>
        <div class="field"><label>成品 *</label><select id="f_item">${products.map(i => `<option value="${i.id}">${esc(i.name)}（库存${L.round(i.stock_qty)}）</option>`).join('')}</select></div>
        <div class="field"><label>数量 *</label><input id="f_qty" type="number" step="0.01" value="1"></div>
        <div class="field"><label>销售金额 *</label><input id="f_amount" type="number" step="0.01" value="0"></div>
        <div class="field"><label>渠道 *</label>${selectChannels('channel', '对公', 'f_channel')}</div>
        <div class="field"><label>客户</label><input id="f_customer"></div>
        <div class="field"><label>发票号码</label><input id="f_invoice"></div>
        <div class="field"><label>票款状态</label><select id="f_match">
          ${window.MATCH_STATUS.map(s => `<option value="${s}">${s}</option>`).join('')}
        </select></div>
        <div class="field full"><label>备注</label><input id="f_note"></div>
      </div>
      <p class="hint">毛利 = 销售金额 − 售出数量 × 当前平均成本；成本在该刻锁定为快照，后续进货价变动不影响历史利润。</p>
    `, async () => {
      const date = $('#f_date').value
      const itemId = Number($('#f_item').value)
      const qty = num($('#f_qty').value), amount = num($('#f_amount').value)
      if (!date || qty <= 0 || amount <= 0) { toast('请填日期、数量和金额', 'err'); return false }
      const item = d().items.find(i => i.id === itemId)
      const calc = L.computeSaleProfit(item, qty, amount)
      const ms = $('#f_match').value
      const row = {
        sale_date: date, item_id: itemId, item_name: item.name,
        quantity: qty, unit_price: L.round(amount / qty), amount,
        cost_snapshot: calc.cost_snapshot, profit: calc.profit,
        channel: $('#f_channel').value,
        customer: $('#f_customer').value.trim() || null,
        invoice_no: $('#f_invoice').value.trim() || null,
        invoice_status: ms === '待开票' ? '待开票' : '已开票',
        pay_status: ms === '待收款' ? '待收款' : '已收款',
        match_status: ms,
        note: $('#f_note').value.trim() || null,
        operator_name: stateUserName()
      }
      await A.insert(A.T.sales, row)
      await A.update(A.T.items, item.id, { stock_qty: L.round(num(item.stock_qty) - qty) })
      toast('销售已出库，毛利已计算', 'ok')
      await U.refresh()
      return true
    })
  }

  // ============ 费用录入 ============
  function pageExpense() {
    const D = d()
    // 统一月份口径：未选月份时明细列表与汇总表都统计「全部月份」，
    // 避免明细能看到费用、构成表却按当前日历月过滤显示为 0。
    const selectedMonth = U.state.month || ''
    const monthLabel = selectedMonth || '全部月份'
    const byCat = L.expensesByCategory(D.expenses, D.fixedCosts, selectedMonth)
    const MAIN = '主业务成本'
    const addBtn = canEdit() ? `<button class="btn primary sm" onclick="PAGES_FN.expenseForm()">+ 记一笔费用</button>` : ''
    const fixedBtn = canEdit() ? `<button class="btn ghost sm" onclick="PAGES_FN.fixedCostForm()">每月固定额</button>` : ''
    const mainAddBtn = canEdit() ? `<button class="btn primary sm" onclick="PAGES_FN.expenseForm('${MAIN}')">+ 记一笔主业务成本</button>` : ''
    const inMonth = e => !selectedMonth || L.monthOf(e.exp_date) === selectedMonth
    const mainFixed = D.fixedCosts.filter(f => f.category === MAIN)
    const mainRows = D.expenses.filter(e => e.category === MAIN && inMonth(e))
    const otherRows = D.expenses.filter(e => e.category !== MAIN && inMonth(e))
    const mainClearBtn = canEdit() && mainRows.length ? `<button class="btn ghost sm" onclick="PAGES_FN.clearExpensesByCat('main')">清空按笔</button>` : ''
    const otherClearBtn = canEdit() && otherRows.length ? `<button class="btn ghost sm" onclick="PAGES_FN.clearExpensesByCat('other')">清空按笔</button>` : ''

    // 主业务成本按小类分栏展示：每个小类一张卡片（栏头显示小类名/笔数/金额），卡内是该小类明细
    const SUBS = SUB_CATEGORIES
    const knownSubs = SUBS.slice()
    // 字典外的旧小类统一归到「其它费用」
    const subOf = e => (e.sub_category && knownSubs.indexOf(e.sub_category) >= 0) ? e.sub_category : '其它费用'
    const subGroups = SUBS.map(s => ({ name: s, rows: mainRows.filter(e => subOf(e) === s) }))

    $('#content').innerHTML = `
      ${section('主业务成本（单独核算 · 进项票未匹配物料的费用归此）', `
        <div class="metrics">
          <div class="metric hi"><div class="metric-top"><span class="metric-ico">¥</span><div class="m-label">${monthLabel}主业务成本（按笔+固定）</div></div><div class="m-value">${money(byCat[MAIN])}</div></div>
          <div class="metric m-cyan"><div class="metric-top"><span class="metric-ico">≡</span><div class="m-label">按笔笔数</div></div><div class="m-value">${mainRows.length}</div></div>
        </div>
        ${mainFixed.length ? section('主业务成本 · 每月固定额', `
          <table class="tbl"><thead><tr><th>金额</th><th>渠道</th><th>备注</th><th>操作</th></tr></thead><tbody>
          ${mainFixed.map(f => `<tr><td class="num">${money(f.amount)}</td><td>${esc(f.channel)}</td><td>${esc(f.note || '')}</td><td>${canEdit() ? `<button class="link" onclick="PAGES_FN.fixedCostForm(${f.id})">编辑</button> <button class="link danger" onclick="PAGES_FN.deleteExpense('fixed', ${f.id})">删除</button>` : '-'}</td></tr>`).join('')}
          </tbody></table>`) : ''}
        ${mainRows.length ? `<div class="subcat-grid">${subGroups.map(g => {
          const gAmount = L.round(g.rows.reduce((a, e) => a + num(e.amount), 0))
          return `<div class="subcat-card">
            <div class="subcat-card-head">
              <div><span class="sc-name">${esc(g.name)}</span><span class="sc-meta">${g.rows.length} 笔 · ${money(gAmount)}</span></div>
              ${canEdit() ? `<button class="link" onclick="PAGES_FN.expenseForm('${MAIN}','${esc(g.name)}')">+ 记一笔</button>` : ''}
            </div>
            <table class="tbl"><thead><tr><th>日期</th><th>项目名称</th><th class="num">单价</th><th class="num">数量</th><th class="num">金额</th><th>渠道</th><th>操作</th></tr></thead><tbody>
              ${g.rows.map(e => `<tr><td>${esc(e.exp_date)}</td><td>${esc(e.item_name || '-')}</td><td class="num">${e.unit_price ? money(e.unit_price) : '-'}</td><td class="num">${e.quantity ? L.round(e.quantity) + (e.unit ? ' ' + esc(e.unit) : '') : '-'}</td><td class="num">${money(e.amount)}</td><td>${esc(e.channel)}</td><td class="nowrap">${canEdit() ? `<button class="link" onclick="PAGES_FN.editExpense(${e.id})">编辑</button> <button class="link danger" onclick="PAGES_FN.deleteExpense('expense', ${e.id})">删除</button>` : '-'}</td></tr>`).join('')}
            </tbody></table>
          </div>`
        }).join('')}</div>` : empty('本月暂无主业务成本')}
      `, mainAddBtn + mainClearBtn)}
      ${section('工资税务银行支出（' + monthLabel + '）', `
        <div class="subhead-row"><span class="subhead-title">各项总费用</span><span class="subhead-meta">金额含按笔 + 每月固定额</span></div>
        <table class="tbl"><thead><tr><th>类别</th><th class="num">按笔笔数</th><th class="num">金额（按笔+固定）</th></tr></thead><tbody>
        ${window.EXPENSE_CATEGORIES.filter(c => c !== MAIN).map(c => `<tr><td>${esc(c)}</td><td class="num">${otherRows.filter(e => e.category === c).length}</td><td class="num">${money(byCat[c])}</td></tr>`).join('')}
        <tr class="sum-row"><td>合计</td><td class="num">${otherRows.length}</td><td class="num">${money(L.round(window.EXPENSE_CATEGORIES.filter(c => c !== MAIN).reduce((a, c) => a + num(byCat[c]), 0)))}</td></tr>
        </tbody></table>
        <div class="subhead-row detail"><span class="subhead-title">按笔明细</span><span class="subhead-meta">共 ${otherRows.length} 笔</span></div>
        ${otherRows.length ? `<table class="tbl"><thead><tr><th>日期</th><th>类别</th><th class="num">金额</th><th>渠道</th><th>备注</th><th>操作</th></tr></thead><tbody>
          ${otherRows.map(e =>
            `<tr><td>${esc(e.exp_date)}</td><td>${esc(e.category)}</td><td class="num">${money(e.amount)}</td><td>${esc(e.channel)}</td><td>${esc(e.note || '')}</td><td>${canEdit() ? `<button class="link" onclick="PAGES_FN.editExpense(${e.id})">编辑</button> <button class="link danger" onclick="PAGES_FN.deleteExpense('expense', ${e.id})">删除</button>` : '-'}</td></tr>`).join('')}
        </tbody></table>` : empty('还没有其它费用记录')}
      `, addBtn + otherClearBtn)}
      ${section('固定费用（每月基准，不生成流水）', `
        ${D.fixedCosts.length ? `<table class="tbl"><thead><tr><th>类别</th><th class="num">金额</th><th>渠道</th><th>备注</th><th>操作</th></tr></thead><tbody>${D.fixedCosts.map(f =>
          `<tr><td>${esc(f.category)}</td><td class="num">${money(f.amount)}</td><td>${esc(f.channel)}</td><td>${esc(f.note || '')}</td>
          <td>${canEdit() ? `<button class="link" onclick="PAGES_FN.fixedCostForm(${f.id})">编辑</button> <button class="link danger" onclick="PAGES_FN.deleteExpense('fixed', ${f.id})">删除</button>` : '-'}</td></tr>`).join('')}</tbody></table>` : empty('还没有固定费用')}
      `, fixedBtn)}
    `
  }

  // editId 传入则编辑既有记录（尤其用于修正自动分类错误的小类）
  function expenseForm(defaultCat, defaultSub, editId) {
    if (!canEdit()) return toast('只读账号不能录入', 'err')
    const editing = editId ? d().expenses.find(x => x.id === editId) : null
    if (editId && !editing) return toast('记录不存在', 'err')
    const today = new Date().toISOString().slice(0, 10)
    const cat = editing ? (editing.category || window.EXPENSE_CATEGORIES[0]) : (defaultCat || window.EXPENSE_CATEGORIES[0])
    const subs = SUB_CATEGORIES
    const defSub = editing ? (editing.sub_category || '其它费用') : (defaultSub || subs[0] || '其它费用')
    const v = (field, fb) => editing ? esc(editing[field] == null || editing[field] === '' ? fb : editing[field]) : esc(fb)
    const val = (field, fb) => editing && editing[field] != null && editing[field] !== '' ? editing[field] : fb
    openModal(editing ? '编辑费用记录' : '记一笔费用', `
      <div class="form-grid">
        <div class="field"><label>日期 *</label><input id="f_date" type="date" value="${v('exp_date', today)}"></div>
        <div class="field"><label>类别 *</label><select id="f_cat">${window.EXPENSE_CATEGORIES.map(c => `<option ${c === cat ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
        <div class="field" id="f_sub_wrap"><label>主业务成本小类</label><select id="f_sub">${subs.map(s => `<option ${s === defSub ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
        <div class="field"><label>项目名称</label><input id="f_item_name" value="${v('item_name', '')}" placeholder="选填，主业务成本建议填写"></div>
        <div class="field"><label>单位</label><input id="f_unit" value="${v('unit', '')}" placeholder="选填，如 个 / 只"></div>
        <div class="field"><label>单价</label><input id="f_unit_price" type="number" step="0.01" value="${val('unit_price', 0)}"></div>
        <div class="field"><label>数量</label><input id="f_quantity" type="number" step="0.0001" value="${val('quantity', 0)}"></div>
        <div class="field"><label>金额 *</label><input id="f_amount" type="number" step="0.01" value="${val('amount', 0)}"></div>
        <div class="field"><label>渠道 *</label>${selectChannels('channel', val('channel', '对公'), 'f_channel')}</div>
        <div class="field full"><label>备注</label><input id="f_note" value="${v('note', '')}"></div>
      </div>
      <p class="hint">项目名称 / 单价 / 数量 用于主业务成本明细展示；金额必填，可与单价×数量不一致（含税、运费等差额）。主业务成本小类仅在类别为「主业务成本」时生效，若自动分类有误可在此手动改正。</p>
    `, async () => {
      const amount = num($('#f_amount').value)
      if (amount <= 0) { toast('请填金额', 'err'); return false }
      const finalCat = $('#f_cat').value
      const payload = {
        exp_date: $('#f_date').value, category: finalCat, amount,
        channel: $('#f_channel').value, note: $('#f_note').value.trim() || null,
        sub_category: finalCat === '主业务成本' ? $('#f_sub').value : null,
        item_name: $('#f_item_name').value.trim() || null,
        unit: $('#f_unit').value.trim() || null,
        unit_price: num($('#f_unit_price').value) || null,
        quantity: num($('#f_quantity').value) || null
      }
      if (editing) {
        await A.update(A.T.expenses, editing.id, { ...payload, operator_name: stateUserName() })
        toast('费用已更新', 'ok')
      } else {
        await A.insert(A.T.expenses, { ...payload, operator_name: stateUserName() })
        toast('费用已记录', 'ok')
      }
      await U.refresh()
      return true
    })
  }

  function editExpense(id) { return expenseForm(null, null, id) }

  // 删除单笔费用（expense）或固定费用（fixed）
  function deleteExpense(kind, id) {
    if (!canEdit()) return toast('只读账号不能删除', 'err')
    const table = kind === 'fixed' ? A.T.fixedCosts : A.T.expenses
    const row = d()[kind === 'fixed' ? 'fixedCosts' : 'expenses'].find(x => x.id === id)
    if (!row) return
    const desc = kind === 'fixed'
      ? `${esc(row.category)} · 每月 ${money(row.amount)} · ${esc(row.channel || '')}`
      : `${esc(row.exp_date)} · ${esc(row.category)} · ${money(row.amount)} · ${esc(row.channel || '')}`
    openModal('删除' + (kind === 'fixed' ? '固定费用' : '费用记录'), `
      <p>${desc}</p>
      <p class="warn">删除后当月费用合计、利润等统计会重新计算；不可恢复。</p>
    `, async () => {
      await A.remove(table, id)
      toast('已删除', 'ok')
      await U.refresh()
      return true
    })
  }

  // 按组清空：main=主业务成本按笔；other=其它按笔费用
  function clearExpensesByCat(group) {
    if (!canEdit()) return toast('只读账号不能删除', 'err')
    const MAIN = '主业务成本'
    const inMonth = e => !U.state.month || L.monthOf(e.exp_date) === U.state.month
    const rows = d().expenses.filter(e => (group === 'main' ? e.category === MAIN : e.category !== MAIN) && inMonth(e))
    if (!rows.length) return toast('当前筛选下没有可清空的记录', 'err')
    const label = group === 'main' ? '主业务成本' : '其它按笔费用'
    openModal('清空' + label, `
      <p>将删除当前筛选（${U.state.month || '全部月份'}）下的 ${rows.length} 笔${label}，不影响固定费用和其它分组。</p>
      <p class="warn">此操作不可恢复；如仅需删除单笔请点对应行的「删除」。</p>
    `, async () => {
      const n = await A.removeWhere(A.T.expenses, { in: { id: rows.map(x => x.id) } })
      toast(`已删除 ${n} 笔${label}`, 'ok')
      await U.refresh()
      return true
    })
  }

  function fixedCostForm(id) {
    if (!canEdit()) return toast('只读账号不能修改', 'err')
    const f = id ? d().fixedCosts.find(x => x.id === id) : null
    openModal(f ? '编辑固定费用' : '新增固定费用', `
      <div class="form-grid">
        <div class="field"><label>类别 *</label><select id="f_cat">${window.EXPENSE_CATEGORIES.map(c => `<option ${c === f?.category ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
        <div class="field"><label>每月金额 *</label><input id="f_amount" type="number" step="0.01" value="${num(f?.amount || 0)}"></div>
        <div class="field"><label>渠道</label>${selectChannels('channel', f?.channel || '对公', 'f_channel')}</div>
        <div class="field"><label>备注</label><input id="f_note" value="${esc(f?.note || '')}"></div>
      </div>
      <p class="hint">固定额只作每月基准，不生成流水，看板按类别合并进费用。</p>
    `, async () => {
      const amount = num($('#f_amount').value)
      if (amount <= 0) { toast('请填金额', 'err'); return false }
      const row = { category: $('#f_cat').value, amount, channel: $('#f_channel').value, note: $('#f_note').value.trim() || null }
      if (f) await A.update(A.T.fixedCosts, f.id, row)
      else await A.insert(A.T.fixedCosts, row)
      toast('已保存', 'ok')
      await U.refresh()
      return true
    })
  }

  // ============ 待办清单 ============
  function pagePending() {
    const pending = L.pendingList(d().purchases, d().sales)
    const groups = ['待补票', '待付款', '待开票', '待收款', '异常']
    let body = ''
    for (const g of groups) {
      const list = pending.filter(p => p.status === g)
      if (!list.length) continue
      body += `<div class="pending-group"><h4>${g} · ${list.length} 笔</h4>
        <table class="tbl"><thead><tr><th>类型</th><th>对方</th><th class="num">金额</th><th>日期</th><th>已等</th><th>操作</th></tr></thead><tbody>
        ${list.map(p => `<tr>
          <td>${p.kind}</td><td>${esc(p.party)}</td><td class="num">${money(p.amount)}</td>
          <td>${esc(p.date)}</td><td>${L.daysWaiting(p.date)} 天</td>
          <td>${canEdit() ? `<button class="link" onclick="PAGES_FN.clearPending('${p.kind}',${p.id})">核销为齐全</button>` : '-'}</td>
        </tr>`).join('')}
        </tbody></table></div>`
    }
    $('#content').innerHTML = section('票款未闭环 · 催办清单', body || empty('太好了，没有待办事项'))
  }

  // 核销：把状态改为齐全（关联逻辑在数据结构中已用 related_doc_id 支持）
  async function clearPending(kind, id) {
    if (!canEdit()) return toast('只读账号不能修改', 'err')
    const table = kind === '采购' ? A.T.purchases : A.T.sales
    await A.update(table, id, {
      match_status: '齐全',
      invoice_status: kind === '采购' ? '已收票' : '已开票',
      pay_status: kind === '采购' ? '已付款' : '已收款'
    })
    toast('已核销', 'ok')
    await U.refresh()
  }

  // ============ 自动录单（云平台只做确认） ============
  // 四类确认单：费用 / 进项 / 销项 / 挂账待办（缺票、挂账未付款）
  // 分组规则：pending_status 非空即进入「挂账待办」组，其余按 doc_type 分。
  const CONFIRM_GROUPS = [
    { key: '费用', label: '费用', desc: '工资、手续费、税费等，确认后写入费用表' },
    { key: '进项', label: '进项票', desc: '采购发票：明细项目名称已在物料档案→生成采购入库单并更新库存；未建档→按主业务成本记入费用录入' },
    { key: '销项', label: '销项票', desc: '销售发票，确认后按发票明细逐行生成销售出库单并扣减成品库存' },
    { key: '挂账', label: '缺票 / 挂账未付款', desc: '待补票、待付款、待开票、待收款，确认后进入待办清单' }
  ]
  const PENDING_STATUSES = ['待补票', '待付款', '待开票', '待收款']

  function confirmGroupOf(c) {
    if (c.pending_status && PENDING_STATUSES.indexOf(c.pending_status) >= 0) return '挂账'
    if (c.doc_type === '费用') return '费用'
    if (c.doc_type === '进项') return '进项'
    if (c.doc_type === '销项') return '销项'
    return '挂账'
  }

  function renderConfirmRow(c, group) {
    let col6
    if (group === '费用') {
      col6 = (c.status === '待确认' && canEdit())
        ? `<select class="cat-sel" data-id="${c.id}">${window.EXPENSE_CATEGORIES.map(cat => `<option ${cat === c.expense_category ? 'selected' : ''}>${cat}</option>`).join('')}</select>`
        : esc(c.expense_category || '-')
    } else if (group === '挂账') {
      col6 = (c.status === '待确认' && canEdit())
        ? `<select class="pend-sel" data-id="${c.id}">${PENDING_STATUSES.map(s => `<option ${s === c.pending_status ? 'selected' : ''}>${s}</option>`).join('')}</select>`
        : esc(c.pending_status || '-')
    } else {
      col6 = esc(c.invoice_no || '-')
    }
    const channelCell = (c.status === '待确认' && canEdit())
      ? `<select class="chosen" data-id="${c.id}">${window.CHANNELS.map(ch => `<option ${ch === c.chosen_channel ? 'selected' : ''}>${ch}</option>`).join('')}</select>`
      : esc(c.chosen_channel || '-')
    return `<tr>
      <td><span class="tag ${c.status === '已确认' ? 'green' : 'amber'}">${esc(c.status)}</span></td>
      <td>${esc(c.party_name || '-')}</td>
      <td class="num">${money(c.amount)}</td>
      <td class="num">${money(c.tax_amount)}</td>
      <td>${esc(c.invoice_date || '-')}</td>
      <td>${col6}</td>
      <td><span class="tag ${c.judge === '对公' ? 'blue' : ''}">${esc(c.judge || '')}</span></td>
      <td>${channelCell}</td>
    </tr>`
  }

  // 主业务成本小类自动归类：按项目名称关键词命中六类，兜底其它费用。
  // 顺序：车辆 → 快递 → 餐饮 → 通信 → 电子器件 → 其它，与既有数据回填口径一致。
  function guessSubCategory(name) {
    const s = String(name || '').toUpperCase()
    const rules = [
      ['车辆费用', ['汽油', '柴油', '车用', '发动机', '机油', '加油', '燃油', '轮胎', '停车', '保养']],
      ['快递费用', ['快递', '派件', '收派', '运费', '邮费', '物流']],
      ['餐饮费用', ['餐饮', '饼干', '食品', '饮料', '零食']],
      ['通信服务费', ['通信', '通讯', '话费', '宽带', '网络', '信息系统', '网站', '流量']],
      ['电子器件', ['电阻', '电容', '电感', '芯片', '线路板', '电路板', 'PCBA', 'PCB', '电子', '元件', '蜂鸣器', '天线', '二极管', '三极管', 'MOS', 'LED', '模块', '面板', '显示器', '电池', '焊锡', '太阳能', '对插线', '连接线', 'USB', '网卡', 'ZMM', 'INA', 'ULN', 'SP3232', 'SS8050', 'SI2301']]
    ]
    for (const [cat, kws] of rules) {
      for (const kw of kws) if (s.indexOf(kw.toUpperCase()) >= 0) return cat
    }
    return '其它费用'
  }

  // 发票明细：本地助手上传的 items 是 JSON 字符串 [{name,spec,unit,qty,unit_price,amount}]
  function parseConfirmItems(c) {
    let raw = c && c.items
    if (!raw) return []
    try {
      if (typeof raw === 'string') raw = JSON.parse(raw)
    } catch (e) { return [] }
    if (!Array.isArray(raw)) return []
    return raw.filter(x => x && x.name && num(x.qty) > 0)
  }

  // 按明细逐行建采购/销售单，并逐行更新物料库存。
  // 发票金额为价税合计，明细金额为不含税，按比例分摊税额与差额。
  // expenseFallback：仅进项票启用——明细项目名称在物料档案查不到时，不建物料，改为走费用录入（主业务成本）。
  async function writeConfirmDetailDocs(c, channel, date, isPurchase, docBase, expenseFallback) {
    const lines = parseConfirmItems(c)
    if (!lines.length) return false
    const netTotal = lines.reduce((s, x) => s + num(x.amount), 0)
    const factor = netTotal > 0 ? num(c.amount) / netTotal : 1
    const taxTotal = num(c.tax_amount)

    for (const line of lines) {
      const qty = num(line.qty) > 0 ? num(line.qty) : 1
      const amount = L.round(num(line.amount) * factor)
      const lineTax = netTotal > 0 ? L.round(taxTotal * num(line.amount) / netTotal) : 0
      const spec = String(line.spec || '').trim()
      const name = String(line.name || '').trim()
      const unit = String(line.unit || '个').trim() || '个'
      // 物料名称只用发票「项目名称」，不拼接规格型号；规格仍单独存入物料档案 spec 字段
      const itemName = name
      let item = d().items.find(i => i.name === itemName)
      // 进项票分流：项目名称未建档 → 作为费用（主业务成本）录入，不新建物料档案
      if (expenseFallback && isPurchase && !item) {
        await A.insert(A.T.expenses, {
          exp_date: date, category: '主业务成本', amount, channel,
          sub_category: guessSubCategory(itemName),
          item_name: itemName, unit,
          unit_price: L.round(amount / qty), quantity: qty,
          note: (((c.note || '') + ' | 进项票明细：' + itemName)).slice(0, 200),
          operator_name: stateUserName()
        })
        continue
      }
      if (!item) {
        item = await A.insert(A.T.items, {
          name: itemName, item_type: isPurchase ? 'component' : 'product',
          spec, unit, stock_qty: 0, avg_cost: 0,
          initial_qty: 0, initial_cost: 0, adjust_qty: 0
        })
        if (item) d().items.push(item)
      }
      if (!item) continue
      const note = ((c.note || '') + ' | 明细：' + itemName).slice(0, 200)
      if (isPurchase) {
        await A.insert(A.T.purchases, {
          ...docBase, purchase_date: date, item_id: item.id, item_name: item.name,
          quantity: qty, unit_price: L.round(amount / qty), amount, tax_amount: lineTax,
          supplier: c.party_name, note
        })
        const patch = L.applyPurchase(item, qty, amount)
        const saved = await A.update(A.T.items, item.id, patch)
        if (saved) Object.assign(item, saved)
      } else {
        const calc = L.computeSaleProfit(item, qty, amount)
        await A.insert(A.T.sales, {
          ...docBase, sale_date: date, item_id: item.id, item_name: item.name,
          quantity: qty, unit_price: L.round(amount / qty), amount,
          cost_snapshot: calc.cost_snapshot, profit: calc.profit,
          customer: c.party_name, note
        })
        const saved = await A.update(A.T.items, item.id,
          { stock_qty: L.round(num(item.stock_qty) - qty) })
        if (saved) Object.assign(item, saved)
      }
    }
    return true
  }

  const SHOW_CONFIRMED_KEY = 'fin_show_confirmed'
  function showConfirmedOn() {
    try { return localStorage.getItem(SHOW_CONFIRMED_KEY) === '1' } catch (e) { return false }
  }
  function toggleConfirmed() {
    try { localStorage.setItem(SHOW_CONFIRMED_KEY, showConfirmedOn() ? '0' : '1') } catch (e) { /* 忽略存储不可用 */ }
    pageConfirm()
  }

  function pageConfirm() {
    const allRows = d().confirmations || []
    const showDone = showConfirmedOn()
    const confirmedCount = allRows.filter(c => c.status === '已确认').length
    // 默认只显示待确认（确认后本组不显示）；开启开关后显示全部历史记录
    const rows = showDone ? allRows : allRows.filter(c => c.status !== '已确认')
    const groups = CONFIRM_GROUPS
      .map(g => ({ ...g, rows: rows.filter(c => confirmGroupOf(c) === g.key) }))
      .filter(g => g.rows.length)
    const totalPending = rows.filter(c => c.status !== '已确认').length

    const cards = groups.map(g => {
      const pending = g.rows.filter(c => c.status !== '已确认').length
      const done = g.rows.filter(c => c.status === '已确认').length
      const actions = (canEdit() && pending
        ? `<button class="btn primary sm confirm-btn" data-group="${g.key}" onclick="PAGES_FN.confirmGroup('${g.key}')">确认本组 ${pending} 笔</button>` : '') +
        (canEdit() && g.rows.length ? `<button class="btn ghost sm" onclick="PAGES_FN.clearGroup('${g.key}')">清空本组</button>` : '')
      const label6 = g.key === '费用' ? '费用类别' : (g.key === '挂账' ? '票款状态' : '发票号')
      const body = `<table class="tbl"><thead><tr><th>状态</th><th>对方</th><th class="num">金额</th><th class="num">税额</th><th>日期</th><th>${label6}</th><th>助手判定</th><th>选择渠道</th></tr></thead><tbody>
            ${g.rows.map(c => renderConfirmRow(c, g.key)).join('')}
          </tbody></table>`
      const title = showDone
        ? `${g.label} · 待确认 ${pending} 笔 · 已确认 ${done} 笔`
        : `${g.label} · 待确认 ${pending} 笔`
      return section(title, `<p class="hint">${g.desc}</p>${body}`, actions)
    }).join('')

    // 「新增挂账」放在页顶，避免挂账组确认后组卡片隐藏导致入口消失
    const toggleBtn = `<button class="btn ghost sm" onclick="PAGES_FN.toggleConfirmed()">${showDone ? '隐藏已确认' : '显示已确认 (' + confirmedCount + ')'}</button>`
    const allActions = toggleBtn +
      (canEdit() ? `<button class="btn ghost sm" onclick="PAGES_FN.addDebtForm()">+ 新增挂账</button>` : '') +
      (canEdit() && allRows.length ? `<button class="btn ghost sm" onclick="PAGES_FN.clearConfirmAll()">整体删除全部确认单</button>` : '')
    $('#content').innerHTML = section('自动录入 · 确认单（助手上传后在此确认）', `
      <p class="hint">本地助手上传的发票、费用和挂账记录按四类分开，每组可单独确认。当前共有 ${totalPending} 笔待确认，另有 ${confirmedCount} 笔已确认留痕；每组点「确认本组」后，记录分别写入费用录入 / 采购入库 / 销售出库 / 待办清单，并从本页消失，该组无待确认数据时整组不再显示。如需查看历史已确认记录，点右上「显示已确认」。带明细的发票会按项目名称、数量、单价逐行入库/出库并更新物料库存；老数据无明细时仍按单条记录处理。挂账类确认后写入待办清单，后续可核销；确认前可修改票款状态、渠道和费用类别。</p>
      ${cards || empty(showDone ? '还没有确认单' : '暂无待确认记录，已全部确认入库')}
    `, allActions)
  }

  // 确认进度浮层：常驻显示当前进度，避免用户以为点击无反应
  function showConfirmProgress(done, total, text) {
    let box = $('#confirmProgress')
    if (!box) {
      box = document.createElement('div')
      box.id = 'confirmProgress'
      box.className = 'confirm-progress'
      document.body.appendChild(box)
    }
    const pct = total ? Math.round(done * 100 / total) : 100
    box.innerHTML = `
      <div class="cp-top"><span class="cp-title">正在确认录入</span><span class="cp-count">${done} / ${total}</span></div>
      <div class="cp-track"><div class="cp-fill" style="width:${pct}%"></div></div>
      <div class="cp-text">${esc(text || '')}</div>`
  }
  function hideConfirmProgress() {
    const box = $('#confirmProgress')
    if (box) box.remove()
  }

  // 按组确认
  async function confirmGroup(group) {
    if (!canEdit()) return toast('只读账号不能确认', 'err')
    const rows = d().confirmations.filter(c => c.status === '待确认' && confirmGroupOf(c) === group)
    if (!rows.length) { toast('本组没有待确认的数据', 'err'); return }
    const btn = $(`.confirm-btn[data-group="${group}"]`)
    if (btn) { btn.disabled = true; btn.textContent = '确认中…' }
    showConfirmProgress(0, rows.length, '准备中，请稍候…')
    let done = 0
    try {
      for (const c of rows) {
        done += 1
        showConfirmProgress(done, rows.length, `第 ${done}/${rows.length} 笔 · ${c.party_name || c.invoice_no || ''}`)
        const sel = $(`.chosen[data-id="${c.id}"]`)
        const channel = sel ? sel.value : (c.judge === '对公' ? '对公' : '微信')
        const date = c.invoice_date || new Date().toISOString().slice(0, 10)
        if (group === '费用') {
          const catSel = $(`.cat-sel[data-id="${c.id}"]`)
          const category = (catSel && catSel.value) || c.expense_category || '其它成本'
          await A.insert(A.T.expenses, {
            exp_date: date, category, amount: c.amount, channel,
            note: (c.note || '') + (c.party_name ? ' · ' + c.party_name : ''),
            operator_name: stateUserName()
          })
        } else {
          // 有发票明细按明细逐行入账；老数据无明细时沿用单条兜底逻辑
          let isPurchase, base
          if (group === '进项') {
            isPurchase = true
            base = {
              channel, invoice_no: c.invoice_no,
              invoice_status: '已收票', pay_status: '已付款', match_status: '齐全',
              operator_name: stateUserName()
            }
          } else if (group === '销项') {
            isPurchase = false
            base = {
              channel, invoice_no: c.invoice_no,
              invoice_status: '已开票', pay_status: '已收款', match_status: '齐全',
              operator_name: stateUserName()
            }
          } else {
            // 挂账待办：按票款状态生成带未闭环状态的采购/销售单
            const pendSel = $(`.pend-sel[data-id="${c.id}"]`)
            const pending = (pendSel && pendSel.value) || c.pending_status || '待付款'
            isPurchase = pending === '待补票' || pending === '待付款'
            const invStatus = pending === '待补票' ? '待补票' : pending === '待开票' ? '待开票' : '已收票'
            const payStatus = pending === '待付款' ? '待付款' : pending === '待收款' ? '待收款' : '已付款'
            base = {
              channel, invoice_no: c.invoice_no,
              invoice_status: invStatus, pay_status: payStatus, match_status: pending,
              operator_name: stateUserName()
            }
          }
          // 仅进项票：项目名称已建档→采购入库；未建档→费用录入（主业务成本）
          const written = await writeConfirmDetailDocs(c, channel, date, isPurchase, base, group === '进项')
          if (!written) {
            if (isPurchase) {
              await A.insert(A.T.purchases, {
                ...base, purchase_date: date, item_name: c.party_name || '未指定物料',
                quantity: 1, unit_price: c.amount, amount: c.amount, supplier: c.party_name
              })
            } else {
              await A.insert(A.T.sales, {
                ...base, sale_date: date, item_name: c.party_name || '未指定成品',
                quantity: 1, unit_price: c.amount, amount: c.amount,
                cost_snapshot: 0, profit: c.amount, customer: c.party_name
              })
            }
          }
        }
        const patch = { status: '已确认', chosen_channel: channel, operator_name: stateUserName() }
        if (group === '挂账') {
          const pendSel = $(`.pend-sel[data-id="${c.id}"]`)
          patch.pending_status = (pendSel && pendSel.value) || c.pending_status || '待付款'
        }
        await A.update(A.T.confirmations, c.id, patch)
      }
      showConfirmProgress(rows.length, rows.length, '即将完成…')
      toast(`已确认录入 ${rows.length} 笔`, 'ok')
    } catch (e) {
      toast('确认失败：' + (e && e.message || e), 'err')
    } finally {
      hideConfirmProgress()
      if (btn) {
        btn.disabled = false
        btn.textContent = `确认本组 ${rows.length} 笔`
      }
    }
    await U.refresh()
  }

  // 手动新增挂账确认单（缺票 / 挂账未付款）
  function addDebtForm() {
    if (!canEdit()) return toast('只读账号不能录入', 'err')
    const today = new Date().toISOString().slice(0, 10)
    openModal('新增挂账确认单', `
      <div class="form-grid">
        <div class="field"><label>票款状态 *</label><select id="f_pending">${PENDING_STATUSES.map(s => `<option>${s}</option>`).join('')}</select></div>
        <div class="field"><label>对方名称</label><input id="f_party" placeholder="供应商 / 客户"></div>
        <div class="field"><label>金额 *</label><input id="f_amount" type="number" step="0.01" value="0"></div>
        <div class="field"><label>日期</label><input id="f_date" type="date" value="${today}"></div>
        <div class="field"><label>渠道</label>${selectChannels('', '对公', 'f_channel')}</div>
        <div class="field full"><label>备注</label><input id="f_note" placeholder="如：已付款待补票"></div>
      </div>
      <p class="hint">确认后按票款状态生成带未闭环标记的单据，并进入「待办清单」；待补票/待付款生成采购单，待开票/待收款生成销售单。</p>
    `, async () => {
      const amount = num($('#f_amount').value)
      if (!(amount > 0)) { toast('金额必须大于 0', 'err'); return false }
      await A.insert(A.T.confirmations, {
        batch: '手工挂账',
        doc_type: '挂账',
        invoice_no: null,
        party_name: $('#f_party').value.trim(),
        amount,
        tax_amount: 0,
        invoice_date: $('#f_date').value || today,
        judge: '对公',
        chosen_channel: $('#f_channel').value,
        pending_status: $('#f_pending').value,
        status: '待确认',
        note: $('#f_note').value.trim(),
        operator_name: stateUserName()
      })
      toast('已新增挂账确认单', 'ok')
      await U.refresh()
      return true
    })
  }

  // 清空某一分组的待确认单，二次确认（已确认留痕记录不受影响）
  function clearGroup(group) {
    if (!canEdit()) return toast('只读账号不能删除', 'err')
    const rows = d().confirmations.filter(c => c.status !== '已确认' && confirmGroupOf(c) === group)
    if (!rows.length) return toast('本组暂无待确认数据', 'err')
    openModal(`清空「${group}」待确认单`, `
      <p>将删除本组 ${rows.length} 笔待确认单，仅删除确认单，不影响已生成的业务单据；已确认留痕记录保留，可由「整体删除全部确认单」统一清理。</p>
      <p class="warn">此操作不可恢复，请确认后再继续。</p>
    `, async () => {
      await A.removeWhere(A.T.confirmations, { in: { id: rows.map(c => c.id) } })
      toast(`已清空 ${rows.length} 笔`, 'ok')
      await U.refresh()
      return true
    })
  }

  // 整体删除全部确认单，二次确认
  function clearConfirmAll() {
    if (!canEdit()) return toast('只读账号不能删除', 'err')
    const rows = d().confirmations || []
    if (!rows.length) return toast('暂无确认单', 'err')
    openModal('整体删除全部确认单', `
      <p>将删除全部 ${rows.length} 笔确认单（含已确认），用于清理上传测试数据。</p>
      <p class="warn">此操作不可恢复；已确认生成的采购/销售/费用单据不会被删除。请确认后再继续。</p>
    `, async () => {
      const n = await A.removeWhere(A.T.confirmations, { in: { id: rows.map(c => c.id) } })
      toast(`已删除 ${n} 笔确认单`, 'ok')
      await U.refresh()
      return true
    })
  }

  // ============ 基础设置 ============
  function pageSettings() {
    const D = d()
    const balHtml = window.CHANNELS.map(ch => {
      const b = D.balances.find(x => x.channel === ch) || { initial_balance: 0, adjust_balance: 0 }
      return `<tr><td>${ch}</td><td class="num">${money(b.initial_balance)}</td><td class="num">${money(b.adjust_balance)}</td>
        <td>${isAdmin() ? `<button class="link" onclick="PAGES_FN.balanceEdit('${ch}')">编辑</button>` : '-'}</td></tr>`
    }).join('')
    const adjHtml = D.adjustments.length
      ? D.adjustments.slice(0, 20).map(a => `<tr><td>${esc(a.target_type)}</td><td>${esc(a.field)}</td>
          <td class="num">${money(a.old_value)} → ${money(a.new_value)}</td><td>${esc(a.reason)}</td><td>${esc(a.operator_name || '')}</td></tr>`).join('')
      : `<tr><td colspan="5">暂无调整记录</td></tr>`
    $('#content').innerHTML = `
      ${section('资金余额 · 期初与调整', `<table class="tbl"><thead><tr><th>渠道</th><th class="num">期初余额</th><th class="num">调整额</th><th>操作</th></tr></thead><tbody>${balHtml}</tbody></table>
        <p class="hint">当前余额 = 期初 + 调整 + 销售收款 − 采购付款 − 费用支出。仅管理员可改。</p>`)}
      ${section('调整记录（可追溯）', `<table class="tbl"><thead><tr><th>对象</th><th>字段</th><th class="num">变动</th><th>原因</th><th>操作人</th></tr></thead><tbody>${adjHtml}</tbody></table>`)}
      ${section('成员与角色', `<table class="tbl"><tbody>${(D.members || []).map(m =>
        `<tr><td>${esc(m.display_name || m.owner_id)}</td><td><span class="tag ${m.role === 'admin' ? 'blue' : ''}">${U.roleLabel(m.role)}</span></td><td>${esc(m.status)}</td></tr>`).join('')}</tbody></table>`)}
    `
  }

  function balanceEdit(channel) {
    if (!isAdmin()) return toast('仅管理员可修改余额', 'err')
    const b = d().balances.find(x => x.channel === channel) || { initial_balance: 0, adjust_balance: 0 }
    openModal('编辑 ' + channel + ' 余额', `
      <div class="form-grid">
        <div class="field"><label>期初余额</label><input id="f_initial" type="number" step="0.01" value="${num(b.initial_balance)}"></div>
        <div class="field"><label>调整额</label><input id="f_adjust" type="number" step="0.01" value="${num(b.adjust_balance)}"></div>
        <div class="field full"><label>调整原因 *</label><input id="f_reason" placeholder="如：盘点校准"></div>
      </div>
      <p class="hint">余额调整只校准资金显示，不计入利润。</p>
    `, async () => {
      const initial = num($('#f_initial').value), adjust = num($('#f_adjust').value)
      const reason = $('#f_reason').value.trim()
      if (b.id) {
        await A.update(A.T.balances, b.id, { initial_balance: initial, adjust_balance: adjust })
      } else {
        await A.insert(A.T.balances, { channel, initial_balance: initial, adjust_balance: adjust })
      }
      if (reason && (num(b.initial_balance) !== initial || num(b.adjust_balance) !== adjust)) {
        await A.insert(A.T.adjustments, {
          target_type: '余额', target_id: channel, field: channel + '余额',
          old_value: num(b.initial_balance) + num(b.adjust_balance),
          new_value: initial + adjust, reason, operator_name: stateUserName()
        })
      }
      toast('余额已更新', 'ok')
      await U.refresh()
      return true
    })
  }

  // ============ 暴露给 app.js 与内联 onclick ============
  window.PAGES_FN = {
    pageDashboard, pageItems, pagePurchase, pageAssemble,
    pageSale, pageExpense, pagePending, pageConfirm, pageSettings,
    itemForm, purchaseForm, assembleForm, saleForm, expenseForm, editExpense,
    fixedCostForm, balanceEdit, confirmGroup, clearGroup, clearConfirmAll, toggleConfirmed, addDebtForm, clearPending,
    deletePurchase, clearPurchases, deleteSale, clearSales,
    deleteItem, clearItems, deleteExpense, clearExpensesByCat, openModal
  }
})()

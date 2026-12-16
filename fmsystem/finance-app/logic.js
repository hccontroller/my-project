/*
 * 业务逻辑层：成本、库存、利润计算
 * 全部为纯函数，便于单独验证。不依赖任何云服务或界面。
 */
(function () {
  'use strict'

  const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0 }
  const round = (n) => Math.round((num(n) + Number.EPSILON) * 100) / 100

  function monthOf(dateStr) {
    if (!dateStr) return ''
    return String(dateStr).slice(0, 7)
  }

  // 期初 + 自动变动 + 手动调整 = 当前库存数量
  function currentStock(item) {
    return round(num(item.stock_qty))
  }

  // 当前平均成本；期初成本已并入 avg_cost 的变动里
  function currentAvgCost(item) {
    return round(num(item.avg_cost))
  }

  // 移动加权平均：买入后重算均价，同时更新库存数量
  // newAvg = (原库存 × 原均价 + 本次金额) / (原库存 + 本次数量)
  function applyPurchase(item, quantity, amount) {
    const q = num(quantity)
    const amt = num(amount)
    const oldQty = num(item.stock_qty)
    const oldCost = num(item.avg_cost)
    const newQty = round(oldQty + q)
    const newAvg = newQty > 0 ? round((oldQty * oldCost + amt) / newQty) : 0
    return { stock_qty: newQty, avg_cost: newAvg, updated_at: new Date().toISOString() }
  }

  // 组装：扣减元器件库存，成品按 BOM 成本入账
  // bom: [{itemId, itemName, qty}]
  function computeAssemblyCost(bom, itemMap) {
    let total = 0
    const details = []
    for (const line of bom) {
      const it = itemMap.get(Number(line.itemId))
      if (!it) continue
      const cost = currentAvgCost(it)
      const lineCost = round(cost * num(line.qty))
      total += lineCost
      details.push({ ...line, unitCost: cost, lineCost: round(lineCost) })
    }
    return { unitCost: round(total), details }
  }

  // 销售：成本快照 = 售出数量 × 当时平均成本；毛利 = 售价 - 成本快照
  function computeSaleProfit(item, quantity, amount) {
    const q = num(quantity)
    const costSnapshot = round(currentAvgCost(item) * q)
    const profit = round(num(amount) - costSnapshot)
    return { cost_snapshot: costSnapshot, profit }
  }

  // 产品毛利 = 所有销售单 profit 合计
  function productGrossProfit(sales) {
    return round(sales.reduce((s, x) => s + num(x.profit), 0))
  }

  // 五类费用合计（按笔 + 每月固定），可指定月份
  function expenseTotal(expenses, fixedCosts, month) {
    let actual = 0
    for (const e of expenses) {
      if (!month || monthOf(e.exp_date) === month) actual += num(e.amount)
    }
    let fixed = 0
    for (const f of fixedCosts) fixed += num(f.amount)
    return { actual: round(actual), fixed: round(fixed), total: round(actual + fixed) }
  }

  function expensesByCategory(expenses, fixedCosts, month) {
    const map = {}
    window.EXPENSE_CATEGORIES.forEach(c => { map[c] = 0 })
    for (const e of expenses) {
      if (!month || monthOf(e.exp_date) === month) map[e.category] = round(num(map[e.category]) + num(e.amount))
    }
    for (const f of fixedCosts) map[f.category] = round(num(map[f.category]) + num(f.amount))
    return map
  }

  // 公司最终利润 = 产品毛利 - 五类费用合计
  function companyNetProfit(sales, expenses, fixedCosts, month) {
    const filteredSales = month ? sales.filter(s => monthOf(s.sale_date) === month) : sales
    const gross = productGrossProfit(filteredSales)
    const exp = expenseTotal(expenses, fixedCosts, month)
    return { gross: gross, expenses: exp.total, net: round(gross - exp.total) }
  }

  // 分渠道收支表
  // 收入 = 销售金额；支出 = 采购金额 + 按笔费用金额（固定额不计入渠道净额）
  function channelSummary(sales, purchases, expenses, month) {
    const result = {}
    for (const ch of window.CHANNELS) {
      result[ch] = { income: 0, purchase: 0, expense: 0, net: 0 }
    }
    const inMonth = (d) => !month || monthOf(d) === month
    for (const s of sales) {
      if (inMonth(s.sale_date) && result[s.channel]) result[s.channel].income += num(s.amount)
    }
    for (const p of purchases) {
      if (inMonth(p.purchase_date) && result[p.channel]) result[p.channel].purchase += num(p.amount)
    }
    for (const e of expenses) {
      if (inMonth(e.exp_date) && result[e.channel]) result[e.channel].expense += num(e.amount)
    }
    for (const ch of window.CHANNELS) {
      const r = result[ch]
      r.income = round(r.income); r.purchase = round(r.purchase); r.expense = round(r.expense)
      r.net = round(r.income - r.purchase - r.expense)
    }
    return result
  }

  // 资金余额 = 期初 + 调整 + 自动变动
  // 自动变动：对公/微信/淘宝/现金按 channel 汇总
  //   销售收款为 +，采购付款为 -，费用支出为 -
  function currentBalances(balances, sales, purchases, expenses) {
    const map = {}
    for (const ch of window.CHANNELS) {
      const b = balances.find(x => x.channel === ch)
      const initial = b ? num(b.initial_balance) : 0
      const adjust = b ? num(b.adjust_balance) : 0
      let income = 0, out = 0
      for (const s of sales) if (s.channel === ch) income += num(s.amount)
      for (const p of purchases) if (p.channel === ch) out += num(p.amount)
      for (const e of expenses) if (e.channel === ch) out += num(e.amount)
      map[ch] = round(initial + adjust + income - out)
    }
    return map
  }

  // 待办清单：票款未闭环的单据
  function pendingList(purchases, sales) {
    const out = []
    for (const p of purchases) {
      if (p.match_status && p.match_status !== '齐全') {
        out.push({ id: p.id, kind: '采购', status: p.match_status, date: p.purchase_date,
          party: p.supplier || p.item_name, amount: num(p.amount), ref: p })
      }
    }
    for (const s of sales) {
      if (s.match_status && s.match_status !== '齐全') {
        out.push({ id: s.id, kind: '销售', status: s.match_status, date: s.sale_date,
          party: s.customer || s.item_name, amount: num(s.amount), ref: s })
      }
    }
    out.sort((a, b) => String(a.date).localeCompare(String(b.date)))
    return out
  }

  function daysWaiting(dateStr) {
    if (!dateStr) return 0
    const d = new Date(dateStr)
    return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000))
  }

  window.LOGIC = {
    num, round, monthOf, currentStock, currentAvgCost,
    applyPurchase, computeAssemblyCost, computeSaleProfit,
    productGrossProfit, expenseTotal, expensesByCategory, companyNetProfit,
    channelSummary, currentBalances, pendingList, daysWaiting
  }
})()

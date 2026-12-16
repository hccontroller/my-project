/*
 * 数据访问适配层
 * ------------------------------------------------------------------
 * 所有云服务调用只经过本文件。业务代码（app.js）不直接引用 SDK。
 * 将来迁移到其它云平台（Supabase / 自建 PostgreSQL / 阿里云等）时，
 * 只需重写本文件，业务代码与界面无需改动。
 */
(function () {
  'use strict'

  const cfg = window.APP_CONFIG
  let cloud = null

  function initCloud() {
    if (cloud) return cloud
    cloud = window.WorkBuddyCloud.createWorkBuddyCloud({
      endpoint: cfg.endpoint,
      oauthRelayBaseUrl: cfg.oauthRelayBaseUrl,
      publishableKey: cfg.publishableKey
    })
    return cloud
  }

  function unwrap(res) {
    if (res && res.error) {
      const e = new Error(res.error.message || '操作失败')
      e.code = res.error.code
      throw e
    }
    return res ? res.data : null
  }

  // ---------------- 认证 ----------------
  // 管理员别名：界面输入 admin 即映射到管理员邮箱（平台账号体系要求邮箱）
  const ADMIN_ALIAS = 'admin'
  const ADMIN_EMAIL = 'hccontroller@126.com'
  function resolveAccount(input) {
    const s = String(input || '').trim()
    return s.toLowerCase() === ADMIN_ALIAS ? ADMIN_EMAIL : s
  }

  let pendingOtp = null
  let pendingReset = null

  async function sendCode(email) {
    const sent = await initCloud().auth.sendOtp({ email })
    if (sent.error) throw new Error(sent.error.message)
    pendingOtp = {
      email,
      verificationId: sent.data.verificationId,
      isExistingUser: sent.data.isExistingUser
    }
    return pendingOtp
  }

  async function verifyCode(email, code) {
    const p = pendingOtp
    if (!p || p.email !== email) throw new Error('请先获取验证码')
    const done = await initCloud().auth.verifyOtp({
      email: p.email,
      verificationId: p.verificationId,
      isExistingUser: p.isExistingUser,
      token: code
    })
    if (done.error) throw new Error(done.error.message)
    pendingOtp = null
    return done.data.user
  }

  async function getSession() {
    const res = await initCloud().auth.getSession()
    return res && res.data ? res.data : null
  }

  async function signOut() {
    await initCloud().auth.signOut()
  }

  // 账号密码登录（管理员 admin 映射到管理员邮箱）
  async function loginWithPassword(account, password) {
    const email = resolveAccount(account)
    const res = await initCloud().auth.signInWithPassword({ email, password })
    if (res.error) throw new Error(res.error.message || '账号或密码错误')
    return res.data && res.data.user ? res.data.user : (await getSession())?.data?.user
  }

  // 设置/修改密码：第一步发送验证码
  async function sendResetCode(account) {
    const email = resolveAccount(account)
    const res = await initCloud().auth.resetPasswordForEmail(email)
    if (res.error) throw new Error(res.error.message || '验证码发送失败')
    pendingReset = { email, data: res.data }
    return true
  }

  // 设置/修改密码：第二步用验证码设置新密码
  async function setNewPassword(code, newPassword) {
    if (!pendingReset) throw new Error('请先获取验证码')
    const res = await pendingReset.data.updateUser({ nonce: code, password: newPassword })
    if (res.error) throw new Error(res.error.message || '密码设置失败')
    pendingReset = null
    return true
  }

  // ---------------- 通用 CRUD ----------------
  async function list(table, opts) {
    opts = opts || {}
    let q = initCloud().database.from(table).select('*')
    if (opts.eq) for (const [k, v] of Object.entries(opts.eq)) q = q.eq(k, v)
    if (opts.orderBy) q = q.order(opts.orderBy, { ascending: opts.ascending === true })
    if (opts.limit) q = q.limit(opts.limit)
    return unwrap(await q) || []
  }

  async function getById(table, id) {
    const rows = unwrap(await initCloud().database.from(table).select('*').eq('id', id))
    return rows && rows[0] ? rows[0] : null
  }

  async function insert(table, row) {
    const rows = unwrap(await initCloud().database.from(table).insert(row).select())
    return rows && rows[0] ? rows[0] : null
  }

  async function update(table, id, patch) {
    const rows = unwrap(await initCloud().database.from(table).update(patch).eq('id', id).select())
    return rows && rows[0] ? rows[0] : null
  }

  async function remove(table, id) {
    const rows = unwrap(await initCloud().database.from(table).delete().eq('id', id).select())
    return rows && rows[0] ? rows[0] : null
  }

  // 按条件批量删除：opts.eq 等值条件；opts.in 为 {字段: [值...]}；
  // opts.eqNull 为需要 IS NULL 的字段名数组。返回删除条数。
  async function removeWhere(table, opts) {
    opts = opts || {}
    let q = initCloud().database.from(table).delete()
    if (opts.eq) for (const [k, v] of Object.entries(opts.eq)) q = q.eq(k, v)
    if (opts.in) for (const [k, v] of Object.entries(opts.in)) q = q.in(k, v)
    if (opts.eqNull) for (const k of opts.eqNull) q = q.is(k, null)
    const rows = unwrap(await q.select()) || []
    return rows.length
  }

  // ---------------- 业务语义封装 ----------------
  const T = {
    members: 'members',
    items: 'items',
    purchases: 'purchases',
    sales: 'sales',
    assemblies: 'assemblies',
    expenses: 'expenses',
    fixedCosts: 'fixed_costs',
    balances: 'balances',
    adjustments: 'adjustments',
    confirmations: 'confirmations'
  }

  async function loadAll() {
    const [items, purchases, sales, assemblies, expenses, fixedCosts, balances, adjustments, confirmations, members] =
      await Promise.all([
        list(T.items, { orderBy: 'id' }),
        list(T.purchases, { orderBy: 'purchase_date', ascending: false }),
        list(T.sales, { orderBy: 'sale_date', ascending: false }),
        list(T.assemblies, { orderBy: 'assemble_date', ascending: false }),
        list(T.expenses, { orderBy: 'exp_date', ascending: false }),
        list(T.fixedCosts, { orderBy: 'id' }),
        list(T.balances, { orderBy: 'id' }),
        list(T.adjustments, { orderBy: 'id', ascending: false }),
        list(T.confirmations, { orderBy: 'id', ascending: false }),
        list(T.members, { orderBy: 'id' })
      ])
    return { items, purchases, sales, assemblies, expenses, fixedCosts, balances, adjustments, confirmations, members }
  }

  window.API = {
    initCloud,
    // auth
    sendCode, verifyCode, getSession, signOut,
    loginWithPassword, sendResetCode, setNewPassword, resolveAccount,
    // crud
    list, getById, insert, update, remove, removeWhere,
    // business
    loadAll, T
  }
})()

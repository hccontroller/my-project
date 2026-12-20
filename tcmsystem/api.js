/*
 * 数据访问适配层
 * ------------------------------------------------------------------
 * 所有云服务调用只经过本文件。业务代码（app.js）不直接引用 SDK。
 * 迁移到其它后端（Supabase / 自建 PostgreSQL 等）只需重写本文件。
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
  // 管理员别名：界面输入 admin 映射到管理员邮箱（云服务账号体系要求邮箱）
  const ADMIN = window.ADMIN_CONFIG || { alias: 'admin', email: '', password: '' }
  function resolveAccount(input) {
    const s = String(input || '').trim()
    return s.toLowerCase() === ADMIN.alias ? ADMIN.email : s
  }

  async function sendCode(email) {
    const resolved = resolveAccount(email)
    const sent = await initCloud().auth.sendOtp({ email: resolved })
    if (sent.error) throw new Error(sent.error.message || '验证码发送失败')
    return {
      email: resolved,
      verificationId: sent.data.verificationId,
      isExistingUser: sent.data.isExistingUser
    }
  }

  // password：仅新用户注册时传入（如首次激活管理员），老用户登录时忽略
  async function verifyCode(pending, code, password) {
    const payload = {
      email: pending.email,
      verificationId: pending.verificationId,
      isExistingUser: pending.isExistingUser,
      token: code
    }
    if (!pending.isExistingUser && password) payload.password = password
    const done = await initCloud().auth.verifyOtp(payload)
    if (done.error) throw new Error(done.error.message || '验证码错误')
    return done.data.user
  }

  async function loginWithPassword(account, password) {
    const email = resolveAccount(account)
    const res = await initCloud().auth.signInWithPassword({ email, password })
    if (res.error) throw new Error(res.error.message || '账号或密码错误')
    return res.data && res.data.user ? res.data.user : (await getSession())
  }

  async function getSession() {
    const res = await initCloud().auth.getSession()
    return res && res.data ? res.data : null
  }

  async function signOut() {
    await initCloud().auth.signOut()
  }

  async function sendResetCode(email) {
    const res = await initCloud().auth.resetPasswordForEmail(resolveAccount(email))
    if (res.error) throw new Error(res.error.message || '验证码发送失败')
    return res.data
  }

  async function setNewPassword(resetData, code, newPassword) {
    const res = await resetData.updateUser({ nonce: code, password: newPassword })
    if (res.error) throw new Error(res.error.message || '密码设置失败')
    return true
  }

  function currentUser() {
    const s = window.__session
    return s && s.user ? s.user : null
  }

  function ownerName() {
    const u = currentUser()
    if (!u) return null
    return u.name || u.email || null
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
    const payload = Object.assign({}, row)
    if (payload.owner_name === undefined) payload.owner_name = ownerName()
    const rows = unwrap(await initCloud().database.from(table).insert(payload).select())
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

  // ---------------- 业务语义封装 ----------------
  const T = {
    patients: 'patients',
    herbs: 'herbs',
    purchases: 'purchases',
    prescriptions: 'prescriptions',
    items: 'prescription_items',
    formulas: 'formulas'
  }

  async function loadAll() {
    const [patients, herbs, purchases, prescriptions, items, formulas] = await Promise.all([
      list(T.patients, { orderBy: 'id' }),
      list(T.herbs, { orderBy: 'id' }),
      list(T.purchases, { orderBy: 'purchase_date', ascending: false }),
      list(T.prescriptions, { orderBy: 'created_at', ascending: false }),
      list(T.items, { orderBy: 'id' }),
      list(T.formulas, { orderBy: 'id' })
    ])
    return { patients, herbs, purchases, prescriptions, items, formulas }
  }

  // 处方开料：事务函数，校验库存 + 写处方 + 写明细 + 扣库存，全部原子完成
  async function issuePrescription(header, items) {
    const h = Object.assign({}, header)
    if (h.owner_name === undefined) h.owner_name = ownerName()
    const res = await initCloud().database.rpc('issue_prescription', {
      p_header: h,
      p_items: items
    })
    return unwrap(res)
  }

  // 编辑处方：事务函数，按新旧处方差额调整库存（自行抓药不扣库存），并重建明细
  async function updatePrescription(id, header, items) {
    const h = Object.assign({}, header)
    if (h.owner_name === undefined) h.owner_name = ownerName()
    const res = await initCloud().database.rpc('update_prescription', {
      p_id: id,
      p_header: h,
      p_items: items
    })
    return unwrap(res)
  }

  // 药品入库：事务函数，写入库记录 + 增加库存，全部原子完成
  async function recordPurchase(header, items) {
    const h = Object.assign({}, header)
    if (h.owner_name === undefined) h.owner_name = ownerName()
    const res = await initCloud().database.rpc('record_purchase', {
      p_header: h,
      p_items: items
    })
    return unwrap(res)
  }

  window.API = {
    initCloud,
    // auth
    sendCode, verifyCode, loginWithPassword, getSession, signOut,
    sendResetCode, setNewPassword, resolveAccount, currentUser, ownerName,
    // crud
    list, getById, insert, update, remove,
    // business
    T, loadAll, issuePrescription, updatePrescription, recordPurchase
  }
})()

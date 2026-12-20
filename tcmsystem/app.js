/*
 * 中医处方管理系统 - 应用主逻辑
 * 依赖：config.js / api.js / styles.css
 */
(function () {
  'use strict'

  const appEl = document.getElementById('app')
  const state = {
    session: null,
    view: 'dashboard',
    data: { patients: [], herbs: [], purchases: [], prescriptions: [], items: [], formulas: [] },
    loading: false,
    filters: { herbCat: '', patientQ: '', herbQ: '', herbShowZero: false, rxQ: '', formulaQ: '', formulaCat: '' },
    pendingOtp: null,
    pendingReset: null,
    loginMode: 'code',
    // 处方草稿
    rxDraft: null,
    // 采购草稿
    poDraft: null
  }
  window.__session = null

  // ---------- 工具 ----------
  function esc(s) {
    if (s === null || s === undefined) return ''
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  }
  function fmtMoney(n) { return '¥' + (Number(n || 0)).toFixed(2) }
  function fmtNum(n) {
    const v = Number(n || 0)
    return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.00$/, '')
  }
  function today() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }
  function nowTime() { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') }
  function genNo(prefix) { const d = new Date(); const t = String(d.getTime()).slice(-6); return prefix + today().replace(/-/g, '') + t }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6) }

  let toastTimer = null
  function toast(msg, type) {
    document.querySelectorAll('.toast').forEach(t => t.remove())
    const el = document.createElement('div')
    el.className = 'toast' + (type ? ' ' + type : '')
    el.textContent = msg
    document.body.appendChild(el)
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => el.remove(), 2600)
  }
  function showModal(html, opts) {
    opts = opts || {}
    const mask = document.createElement('div')
    mask.className = 'modal-mask'
    mask.innerHTML = '<div class="modal ' + (opts.cls || '') + '">' + html + '</div>'
    mask.addEventListener('mousedown', e => { if (e.target === mask && !opts.sticky) closeModal() })
    document.body.appendChild(mask)
    return mask
  }
  function closeModal() {
    // toast 等节点也挂在 body 末尾，不能用 :last-child，取最后一个弹窗
    const ms = document.querySelectorAll('.modal-mask')
    if (ms.length) ms[ms.length - 1].remove()
  }
  function confirmBox(title, msg, onOk) {
    const m = showModal(
      '<div class="modal-head"><h3>' + esc(title) + '</h3><button class="x" data-act="close">×</button></div>' +
      '<div class="modal-body"><p style="margin:0;color:var(--ink-soft)">' + esc(msg) + '</p></div>' +
      '<div class="modal-foot"><button class="btn" data-act="close">取消</button><button class="btn btn-danger" data-act="ok">确定</button></div>',
      { cls: 'narrow' }
    )
    m.querySelector('[data-act=close]').onclick = closeModal
    m.querySelector('[data-act=ok]').onclick = () => { closeModal(); onOk() }
  }

  // ---------- 路由 ----------
  function routeRender(key) {
    return function () {
      const fn = (window.__PAGES && window.__PAGES[key]) || (window.__PAGES2 && window.__PAGES2[key]) || (window.__PAGES3 && window.__PAGES3[key])
      if (typeof fn === 'function') fn()
      else appEl.querySelector('#content').innerHTML = '<div class="empty">页面加载失败，请刷新重试</div>'
    }
  }
  const VIEWS = {
    dashboard: { title: '总览', sub: '经营与库存概况', render: routeRender('renderDashboard') },
    patients: { title: '患者档案', sub: '管理就诊患者基本信息', render: routeRender('renderPatients') },
    herbs: { title: '药品管理', sub: '中药库存与常用中药库', render: routeRender('renderHerbs') },
    purchases: { title: '药品入库', sub: '登记入库并增加库存', render: routeRender('renderPurchases') },
    formulas: { title: '验方管理', sub: '常用方剂录入与加减应用', render: routeRender('renderFormulas') },
    prescriptions: { title: '处方管理', sub: '开具处方与自动出库', render: routeRender('renderPrescriptions') }
  }
  const NAV = [
    { group: '工作台', items: [{ key: 'dashboard', ico: '⌂', label: '总览' }] },
    { group: '业务管理', items: [
      { key: 'patients', ico: '人', label: '患者档案' },
      { key: 'herbs', ico: '草', label: '药品管理' },
      { key: 'purchases', ico: '库', label: '药品入库' },
      { key: 'formulas', ico: '典', label: '验方管理' },
      { key: 'prescriptions', ico: '方', label: '处方管理' }
    ] }
  ]

  function render() {
    if (!state.session) { renderLogin(); return }
    const v = VIEWS[state.view] || VIEWS.dashboard
    const navHtml = NAV.map(g =>
      '<div class="nav-group">' + g.group + '</div>' +
      g.items.map(i => '<div class="nav-item ' + (state.view === i.key ? 'active' : '') + '" data-view="' + i.key + '"><span class="ico">' + i.ico + '</span><span>' + i.label + '</span></div>').join('')
    ).join('')
    const u = state.session.user || {}
    const uname = u.name || u.email || '用户'
    appEl.innerHTML =
      '<div class="app">' +
        '<aside class="sidebar">' +
          '<div class="side-brand"><div class="side-seal">岐</div><div><h1>岐黄堂</h1><small>中医处方管理系统</small></div></div>' +
          '<nav class="nav">' + navHtml + '</nav>' +
          '<div class="side-foot"><div class="user"><div class="avatar">' + esc(uname.slice(0, 1).toUpperCase()) + '</div><div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(uname) + '</div></div><button data-act="logout">退出登录</button></div>' +
        '</aside>' +
        '<main class="main">' +
          '<div class="topbar"><div><h2>' + v.title + '<span class="sub">' + v.sub + '</span></h2></div><div class="topbar-actions"><span class="tag tag-blue">' + esc(uname) + '</span></div></div>' +
          '<div class="content" id="content"></div>' +
        '</main>' +
      '</div>' +
      '<div class="print-area" id="printArea"></div>'

    appEl.querySelectorAll('.nav-item').forEach(el => el.onclick = () => { state.view = el.dataset.view; render() })
    appEl.querySelector('[data-act=logout]').onclick = doLogout
    // 页面渲染函数分布在多个文件，延迟取用避免加载顺序问题
    v.render()
  }

  // ---------- 登录 ----------
  function renderLogin() {
    appEl.innerHTML =
      '<div class="login-wrap"><div class="login-card">' +
        '<div class="login-brand"><div class="login-seal">岐黄</div><h1>岐黄堂</h1><p>中医处方管理系统</p></div>' +
        '<div class="login-tabs"><button class="' + (state.loginMode === 'code' ? 'active' : '') + '" data-mode="code">验证码登录</button><button class="' + (state.loginMode === 'pw' ? 'active' : '') + '" data-mode="pw">密码登录</button></div>' +
        '<div id="loginForm"></div>' +
      '</div></div>'
    appEl.querySelectorAll('.login-tabs button').forEach(b => b.onclick = () => { state.loginMode = b.dataset.mode; renderLogin() })
    renderLoginForm()
  }

  function renderLoginForm() {
    const box = document.getElementById('loginForm')
    if (state.loginMode === 'code') {
      box.innerHTML =
        '<div id="step1"><div class="field"><label>邮箱</label><input class="input" id="lgEmail" type="email" placeholder="输入邮箱，首次登录将自动注册"></div>' +
        '<button class="btn btn-primary btn-lg" style="width:100%" data-act="send">获取验证码</button></div>' +
        '<div id="step2" style="display:none"><div class="hint" id="codeHint"></div><div class="field" style="margin-top:12px"><label>验证码</label><input class="input" id="lgCode" placeholder="输入邮箱收到的验证码"></div>' +
        '<button class="btn btn-primary btn-lg" style="width:100%" data-act="verify">登录</button><button class="btn" style="width:100%;margin-top:8px" data-act="back">返回</button></div>' +
        '<p class="hint" style="text-align:center;margin-top:16px">数据按账号云端独立存储，安全隔离</p>'
      box.querySelector('[data-act=send]').onclick = async () => {
        const email = box.querySelector('#lgEmail').value.trim()
        if (!email) return toast('请输入邮箱', 'err')
        const btn = box.querySelector('[data-act=send]'); btn.disabled = true; btn.textContent = '发送中…'
        try {
          state.pendingOtp = await API.sendCode(email)
          box.querySelector('#step1').style.display = 'none'
          box.querySelector('#step2').style.display = 'block'
          box.querySelector('#codeHint').textContent = '验证码已发送至 ' + email
          toast('验证码已发送', 'ok')
        } catch (e) { toast(e.message, 'err') }
        btn.disabled = false; btn.textContent = '获取验证码'
      }
      box.querySelector('[data-act=verify]').onclick = async () => {
        const code = box.querySelector('#lgCode').value.trim()
        if (!code) return toast('请输入验证码', 'err')
        const btn = box.querySelector('[data-act=verify]'); btn.disabled = true; btn.textContent = '登录中…'
        try {
          const user = await API.verifyCode(state.pendingOtp, code)
          await onLoggedIn(user)
        } catch (e) { toast(e.message, 'err'); btn.disabled = false; btn.textContent = '登录' }
      }
      box.querySelector('[data-act=back]').onclick = () => { box.querySelector('#step1').style.display = 'block'; box.querySelector('#step2').style.display = 'none' }
    } else {
      box.innerHTML =
        '<div class="field"><label>账号</label><input class="input" id="lgEmail" placeholder="邮箱，管理员可输入 admin"></div>' +
        '<div class="field"><label>密码</label><input class="input" id="lgPw" type="password" placeholder="密码"></div>' +
        '<button class="btn btn-primary btn-lg" style="width:100%" data-act="login">登录</button>' +
        '<div style="display:flex;justify-content:space-between;margin-top:12px"><a href="javascript:;" data-act="reset" style="font-size:12px">忘记/设置密码</a><a href="javascript:;" data-act="admin" style="font-size:12px">首次启用管理员</a></div>'
      box.querySelector('[data-act=login]').onclick = async () => {
        const email = box.querySelector('#lgEmail').value.trim()
        const pw = box.querySelector('#lgPw').value
        if (!email || !pw) return toast('请输入账号和密码', 'err')
        const btn = box.querySelector('[data-act=login]'); btn.disabled = true; btn.textContent = '登录中…'
        try { await onLoggedIn(await API.loginWithPassword(email, pw)) }
        catch (e) { toast(e.message, 'err'); btn.disabled = false; btn.textContent = '登录' }
      }
      box.querySelector('[data-act=reset]').onclick = resetPasswordFlow
      box.querySelector('[data-act=admin]').onclick = activateAdminFlow
    }
  }

  // 首次启用管理员：用管理员邮箱验证码注册，并把密码设为 admin123
  function activateAdminFlow() {
    const adminEmail = (window.ADMIN_CONFIG && window.ADMIN_CONFIG.email) || ''
    const adminPw = (window.ADMIN_CONFIG && window.ADMIN_CONFIG.password) || 'admin123'
    const m = showModal(
      '<div class="modal-head"><h3>首次启用管理员账号</h3><button class="x" data-act="close">×</button></div>' +
      '<div class="modal-body">' +
        '<p class="hint" style="margin:0 0 14px">管理员账号 <b>admin</b> 绑定邮箱 <b>' + esc(adminEmail) + '</b>，初始密码 <b>' + esc(adminPw) + '</b>。首次启用需接收一次邮箱验证码完成注册，之后即可用 admin / admin123 直接登录。</p>' +
        '<div id="aStep1"><button class="btn btn-primary" style="width:100%" data-act="send">发送验证码到管理员邮箱</button></div>' +
        '<div id="aStep2" style="display:none"><div class="hint" id="aHint"></div><div class="field" style="margin-top:12px"><label>验证码</label><input class="input" id="aCode" placeholder="输入邮箱收到的验证码"></div>' +
        '<button class="btn btn-primary" style="width:100%" data-act="activate">启用管理员</button></div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn" data-act="close">关闭</button></div>'
    )
    m.querySelectorAll('[data-act=close]').forEach(b => b.onclick = closeModal)
    m.querySelector('[data-act=send]').onclick = async () => {
      const btn = m.querySelector('[data-act=send]'); btn.disabled = true; btn.textContent = '发送中…'
      try {
        state.pendingOtp = await API.sendCode(adminEmail)
        m.querySelector('#aStep1').style.display = 'none'
        m.querySelector('#aStep2').style.display = 'block'
        m.querySelector('#aHint').textContent = '验证码已发送至 ' + adminEmail + (state.pendingOtp.isExistingUser ? '（账号已存在，验证后可直接登录）' : '（将创建新管理员账号）')
        toast('验证码已发送', 'ok')
      } catch (e) { toast(e.message, 'err') }
      btn.disabled = false; btn.textContent = '发送验证码到管理员邮箱'
    }
    m.querySelector('[data-act=activate]').onclick = async () => {
      const code = m.querySelector('#aCode').value.trim()
      if (!code) return toast('请输入验证码', 'err')
      const btn = m.querySelector('[data-act=activate]'); btn.disabled = true; btn.textContent = '启用中…'
      try {
        if (state.pendingOtp.isExistingUser) {
          // 账号已存在：verifyOtp 会直接登录但不改密码，先用验证码登录，再走一次密码重置确保密码为 admin123
          await API.verifyCode(state.pendingOtp, code, adminPw)
          const reset = await API.sendResetCode(adminEmail)
          m.querySelector('#aStep2').style.display = 'none'
          m.querySelector('#aStep1').style.display = 'block'
          m.querySelector('#aStep1').innerHTML =
            '<p class="hint" style="margin:0 0 10px">账号已存在，已将新验证码发至 ' + esc(adminEmail) + '。请输入新验证码以设定密码 ' + esc(adminPw) + '。</p>' +
            '<div class="field"><label>新验证码</label><input class="input" id="aCode2" placeholder="输入新收到的验证码"></div>' +
            '<button class="btn btn-primary" style="width:100%" data-act="setpw">设定密码并登录</button>'
          m.querySelector('[data-act=setpw]').onclick = async () => {
            const c2 = m.querySelector('#aCode2').value.trim()
            if (!c2) return toast('请输入验证码', 'err')
            const b2 = m.querySelector('[data-act=setpw]'); b2.disabled = true; b2.textContent = '处理中…'
            try {
              await API.setNewPassword(reset, c2, adminPw)
              closeModal(); toast('管理员密码已设为 ' + adminPw, 'ok')
              await reloadData(); render()
            } catch (e) { toast(e.message, 'err'); b2.disabled = false; b2.textContent = '设定密码并登录' }
          }
          return
        }
        // 新账号：verifyOtp 携带密码创建，之后即可用 admin/admin123 登录
        await API.verifyCode(state.pendingOtp, code, adminPw)
        closeModal(); toast('管理员账号已启用', 'ok')
        await reloadData(); render()
      } catch (e) { toast(e.message, 'err'); btn.disabled = false; btn.textContent = '启用管理员' }
    }
  }

  function resetPasswordFlow() {
    const m = showModal(
      '<div class="modal-head"><h3>设置 / 重置密码</h3><button class="x" data-act="close">×</button></div>' +
      '<div class="modal-body"><div class="field"><label>邮箱</label><input class="input" id="rsEmail" type="email"></div><div class="field"><label>邮箱验证码</label><input class="input" id="rsCode" placeholder="先点下方发送验证码"></div><div class="field"><label>新密码</label><input class="input" id="rsPw" type="password" placeholder="至少 6 位"></div><button class="btn btn-sm" data-act="sendcode">发送验证码</button></div>' +
      '<div class="modal-foot"><button class="btn" data-act="close">取消</button><button class="btn btn-primary" data-act="ok">确定</button></div>',
      { cls: 'narrow' }
    )
    m.querySelectorAll('[data-act=close]').forEach(b => b.onclick = closeModal)
    m.querySelector('[data-act=sendcode]').onclick = async () => {
      const email = m.querySelector('#rsEmail').value.trim()
      if (!email) return toast('请输入邮箱', 'err')
      try { state.pendingReset = await API.sendResetCode(email); toast('验证码已发送', 'ok') }
      catch (e) { toast(e.message, 'err') }
    }
    m.querySelector('[data-act=ok]').onclick = async () => {
      const code = m.querySelector('#rsCode').value.trim()
      const pw = m.querySelector('#rsPw').value
      if (!state.pendingReset) return toast('请先发送验证码', 'err')
      if (!code || !pw) return toast('请填写验证码和新密码', 'err')
      try { await API.setNewPassword(state.pendingReset, code, pw); closeModal(); toast('密码设置成功', 'ok') }
      catch (e) { toast(e.message, 'err') }
    }
  }

  async function onLoggedIn(user) {
    state.session = { user: user }
    window.__session = state.session
    await reloadData()
    render()
  }

  async function doLogout() {
    try { await API.signOut() } catch (e) {}
    state.session = null
    window.__session = null
    state.view = 'dashboard'
    render()
  }

  async function reloadData() {
    state.loading = true
    try { state.data = await API.loadAll() }
    catch (e) { toast('加载数据失败：' + e.message, 'err') }
    state.loading = false
  }

  // 暴露给页面模块使用
  window.__TCM = { state, esc, fmtMoney, fmtNum, today, nowTime, genNo, uid, toast, showModal, closeModal, confirmBox, reloadData, render, showLogin: renderLogin, VIEWS }
})()

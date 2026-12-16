/*
 * 主应用：路由、登录、页面渲染与交互
 * 依赖：config.js / api.js / logic.js
 */
(function () {
  'use strict'

  const L = window.LOGIC
  const A = window.API
  const num = L.num
  const money = (v) => '¥' + L.round(v).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  const state = {
    session: null,
    user: null,
    role: 'bookkeeper',
    data: null,
    page: 'dashboard',
    month: ''
  }

  const $ = (sel, root) => (root || document).querySelector(sel)
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel))

  function esc(s) {
    if (s == null) return ''
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  }

  function toast(msg, type) {
    let box = $('#toast')
    if (!box) {
      box = document.createElement('div')
      box.id = 'toast'
      box.className = 'toast'
      document.body.appendChild(box)
    }
    box.textContent = msg
    box.className = 'toast show ' + (type || '')
    clearTimeout(box._t)
    box._t = setTimeout(() => { box.className = 'toast' }, 2600)
  }

  // ---------------- 启动 ----------------
  async function boot() {
    try {
      A.initCloud()
      const session = await A.getSession()
      if (session && session.user) {
        await enterApp(session)
      } else {
        renderLogin()
      }
    } catch (e) {
      const app = $('#app')
      if (app) {
        app.innerHTML = `<div class="login-wrap"><div class="login-card">
          <h1>加载失败</h1>
          <p class="err">${esc(e && e.message || e)}</p>
          <p class="hint">请刷新页面重试；若持续出现，请检查网络后重试</p>
        </div></div>`
      }
    }
  }

  function renderLogin() {
    const savedAccount = (() => { try { return localStorage.getItem('fin_account') || 'admin' } catch (e) { return 'admin' } })()
    $('#app').innerHTML = `
      <div class="login-wrap">
        <div class="login-card">
          <div class="login-logo">进</div>
          <h1>进销存记账</h1>
          <p class="login-sub">多人共用一本账 · 随时随地访问</p>

          <div id="pwdPane">
            <div class="field">
              <label>账号</label>
              <input id="loginAccount" type="text" placeholder="管理员输入 admin" autocomplete="username" value="${esc(savedAccount)}">
            </div>
            <div class="field">
              <label>密码</label>
              <input id="loginPassword" type="password" placeholder="请输入密码" autocomplete="current-password">
            </div>
            <button id="btnLogin" class="btn primary block">登录</button>
            <p class="hint">登录状态会自动保持，下次打开无需重新登录</p>
            <div class="login-links">
              <button id="linkOtp" type="button" class="link-btn">验证码登录</button>
              <button id="linkReset" type="button" class="link-btn">首次设置 / 修改密码</button>
            </div>
          </div>

          <div id="otpPane" style="display:none">
            <div class="field">
              <label>邮箱</label>
              <input id="loginEmail" type="email" placeholder="name@company.com" autocomplete="email">
            </div>
            <div class="field row">
              <div style="flex:1">
                <label>验证码</label>
                <input id="loginCode" type="text" placeholder="6 位验证码" inputmode="numeric">
              </div>
              <button id="btnCode" type="button" class="btn ghost" style="margin-top:22px">获取验证码</button>
            </div>
            <button id="btnOtpLogin" class="btn primary block">验证码登录 / 注册</button>
            <p class="hint">首次登录即自动注册，验证码发送到邮箱</p>
            <div class="login-links"><button id="linkBack1" type="button" class="link-btn">← 返回密码登录</button></div>
          </div>

          <div id="resetPane" style="display:none">
            <div class="field">
              <label>账号</label>
              <input id="resetAccount" type="text" placeholder="管理员输入 admin" value="${esc(savedAccount)}">
            </div>
            <div class="field row">
              <div style="flex:1">
                <label>邮箱验证码</label>
                <input id="resetCode" type="text" placeholder="6 位验证码" inputmode="numeric">
              </div>
              <button id="btnResetCode" type="button" class="btn ghost" style="margin-top:22px">获取验证码</button>
            </div>
            <div class="field">
              <label>新密码</label>
              <input id="resetPwd" type="password" placeholder="至少 6 位">
            </div>
            <div class="field">
              <label>确认新密码</label>
              <input id="resetPwd2" type="password" placeholder="再输入一次">
            </div>
            <button id="btnReset" class="btn primary block">设置密码</button>
            <p class="hint">平台要求首次设置密码需验证邮箱一次，之后即可用密码登录</p>
            <div class="login-links"><button id="linkBack2" type="button" class="link-btn">← 返回密码登录</button></div>
          </div>

          <div id="loginErr" class="err"></div>
        </div>
      </div>`

    const showPane = (which) => {
      $('#pwdPane').style.display = which === 'pwd' ? '' : 'none'
      $('#otpPane').style.display = which === 'otp' ? '' : 'none'
      $('#resetPane').style.display = which === 'reset' ? '' : 'none'
      $('#loginErr').textContent = ''
    }
    const countdown = (btn) => {
      let sec = 60
      const timer = setInterval(() => {
        sec--
        if (sec <= 0) { clearInterval(timer); btn.textContent = '重新获取' }
        else btn.textContent = '重发 ' + sec + 's'
      }, 1000)
    }

    // 密码登录
    $('#btnLogin').onclick = async () => {
      const account = $('#loginAccount').value.trim()
      const password = $('#loginPassword').value
      if (!account || !password) { $('#loginErr').textContent = '请输入账号和密码'; return }
      const btn = $('#btnLogin')
      btn.disabled = true; btn.textContent = '登录中…'
      try {
        const user = await A.loginWithPassword(account, password)
        try { localStorage.setItem('fin_account', account) } catch (e) {}
        await enterApp({ user })
      } catch (e) {
        $('#loginErr').textContent = '账号或密码错误（若尚未设置密码，请先点「首次设置 / 修改密码」）'
        btn.disabled = false; btn.textContent = '登录'
      }
    }
    $('#loginPassword').onkeydown = (e) => { if (e.key === 'Enter') $('#btnLogin').click() }

    // 面板切换
    $('#linkOtp').onclick = () => showPane('otp')
    $('#linkReset').onclick = () => showPane('reset')
    $('#linkBack1').onclick = () => showPane('pwd')
    $('#linkBack2').onclick = () => showPane('pwd')

    // 验证码登录（其他成员）
    $('#btnCode').onclick = async () => {
      const email = $('#loginEmail').value.trim()
      if (!email) { $('#loginErr').textContent = '请输入邮箱'; return }
      const btn = $('#btnCode')
      btn.disabled = true; btn.textContent = '发送中…'
      try {
        await A.sendCode(email)
        btn.textContent = '已发送 · 重发'
        toast('验证码已发送，请查收邮件', 'ok')
        countdown(btn)
      } catch (e) { $('#loginErr').textContent = e.message }
      btn.disabled = false
    }
    $('#btnOtpLogin').onclick = async () => {
      const email = $('#loginEmail').value.trim()
      const code = $('#loginCode').value.trim()
      if (!email || !code) { $('#loginErr').textContent = '请填邮箱和验证码'; return }
      const btn = $('#btnOtpLogin')
      btn.disabled = true; btn.textContent = '登录中…'
      try {
        const user = await A.verifyCode(email, code)
        try { localStorage.setItem('fin_account', email) } catch (e) {}
        await enterApp({ user })
      } catch (e) {
        $('#loginErr').textContent = e.message
        btn.disabled = false; btn.textContent = '验证码登录 / 注册'
      }
    }

    // 首次设置 / 修改密码
    $('#btnResetCode').onclick = async () => {
      const account = $('#resetAccount').value.trim()
      if (!account) { $('#loginErr').textContent = '请输入账号'; return }
      const btn = $('#btnResetCode')
      btn.disabled = true; btn.textContent = '发送中…'
      try {
        await A.sendResetCode(account)
        btn.textContent = '已发送 · 重发'
        toast('验证码已发送到管理员邮箱，请查收', 'ok')
        countdown(btn)
      } catch (e) { $('#loginErr').textContent = e.message }
      btn.disabled = false
    }
    $('#btnReset').onclick = async () => {
      const code = $('#resetCode').value.trim()
      const pwd = $('#resetPwd').value
      const pwd2 = $('#resetPwd2').value
      if (!code || !pwd) { $('#loginErr').textContent = '请填验证码和新密码'; return }
      if (pwd.length < 6) { $('#loginErr').textContent = '密码至少 6 位'; return }
      if (pwd !== pwd2) { $('#loginErr').textContent = '两次输入的密码不一致'; return }
      const btn = $('#btnReset')
      btn.disabled = true; btn.textContent = '设置中…'
      try {
        await A.setNewPassword(code, pwd)
        toast('密码设置成功，现在可以用密码登录了', 'ok')
        $('#loginPassword').value = ''
        showPane('pwd')
      } catch (e) {
        $('#loginErr').textContent = e.message || '设置失败，请重新获取验证码再试'
        btn.disabled = false; btn.textContent = '设置密码'
      }
    }
  }

  async function enterApp(session) {
    state.session = session
    state.user = session.user
    state.data = await A.loadAll()
    await ensureMembership()
    renderShell()
  }

  // 首次登录自动登记为成员；第一个人默认为管理员
  async function ensureMembership() {
    const uid = state.user.id
    const members = state.data.members || []
    let me = members.find(m => m.owner_id === uid)
    if (!me) {
      const role = members.length === 0 ? 'admin' : 'bookkeeper'
      const name = state.user.name || state.user.email || '成员'
      me = await A.insert(A.T.members, { owner_id: uid, display_name: name, role, status: 'active' })
      state.data.members.push(me)
      toast('已登记为' + (role === 'admin' ? '管理员' : '记账员'), 'ok')
    }
    state.role = me.role
  }

  function renderShell() {
    $('#app').innerHTML = `
      <div class="shell">
        <aside class="sidebar">
          <div class="brand"><span class="brand-mark">进</span><span>进销存记账</span></div>
          <nav id="nav"></nav>
          <div class="sidebar-foot">
            <div id="userBox"></div>
            <button id="btnLogout" class="btn ghost block">退出登录</button>
          </div>
        </aside>
        <main class="main">
          <header class="topbar">
            <h2 id="pageTitle"></h2>
            <div class="topbar-right">
              <label class="month-label">月份
                <input type="month" id="monthPick">
              </label>
            </div>
          </header>
          <div id="content"></div>
        </main>
      </div>
      <div id="modalRoot"></div>`
    renderNav()
    $('#monthPick').value = state.month
    $('#monthPick').onchange = (e) => { state.month = e.target.value; renderPage() }
    $('#btnLogout').onclick = async () => { await A.signOut(); location.reload() }
    const u = state.user
    $('#userBox').innerHTML = `<div class="user-name">${esc(u.name || u.email || '成员')}</div><div class="user-role">${roleLabel(state.role)}</div>`
    renderPage()
  }

  function roleLabel(r) {
    return { admin: '管理员', bookkeeper: '记账员', viewer: '只读' }[r] || '记账员'
  }

  const PAGES = [
    { key: 'dashboard', name: '总览', icon: '▦' },
    { key: 'items', name: '物料档案', icon: '▤' },
    { key: 'assemble', name: '组装成品', icon: '⊞' },
    { key: 'purchase', name: '采购入库', icon: '↓' },
    { key: 'sale', name: '销售出库', icon: '↑' },
    { key: 'expense', name: '业务支出', icon: '◈' },
    { key: 'pending', name: '待办清单', icon: '◷' },
    { key: 'confirm', name: '自动录单', icon: '✓' },
    { key: 'settings', name: '基础设置', icon: '⚙' }
  ]

  function renderNav() {
    const nav = $('#nav')
    nav.innerHTML = PAGES.map(p =>
      `<button class="nav-item ${p.key === state.page ? 'active' : ''}" data-page="${p.key}">
         <span class="nav-icon">${p.icon}</span><span>${p.name}</span>
       </button>`).join('')
    $$('.nav-item', nav).forEach(b => b.onclick = () => { state.page = b.dataset.page; renderNav(); renderPage() })
  }

  async function refresh() {
    state.data = await A.loadAll()
    renderPage()
  }

  function renderPage() {
    const title = (PAGES.find(p => p.key === state.page) || {}).name || ''
    $('#pageTitle').textContent = title
    const fn = window.PAGES_FN[state.page] ||
      window.PAGES_FN['page' + state.page.charAt(0).toUpperCase() + state.page.slice(1)]
    if (fn) fn()
  }

  // 暴露公共工具给页面模块
  window.APP_UI = { state, $, $$, esc, toast, money, refresh, roleLabel, renderPage }

  window.addEventListener('DOMContentLoaded', boot)
})()

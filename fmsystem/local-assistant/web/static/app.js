(function () {
  'use strict'
  const $ = s => document.querySelector(s)
  const state = { page: 'home', config: {}, results: null, lastScan: null, archiveResult: null,
    printStatus: {}, printFailed: {}, printingPaths: [], printBusy: false, printJob: null }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]))
  }

  function toast(msg, type) {
    const box = $('#toast')
    box.textContent = msg
    box.className = 'toast show ' + (type || '')
    clearTimeout(box._t)
    box._t = setTimeout(() => box.className = 'toast', 3000)
  }

  async function api(path, data) {
    const opt = data ? { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data) } : {}
    const r = await fetch(path, opt)
    return r.json()
  }

  // 调用本地助手弹出系统目录选择框，把结果写入指定输入框
  async function pickPath(inputSel) {
    const input = $(inputSel)
    if (!input) return
    try {
      const res = await api('/api/pick-dir', { initial: input.value.trim() })
      if (res.ok && res.path) {
        input.value = res.path
        toast('已选择目录', 'ok')
      }
    } catch (e) { toast('选择目录失败：' + e.message, 'err') }
  }

  const TITLES = {
    home: ['工作台', '发票处理 · 归档 · 打印'],
    scan: ['扫描与对账', '解析发票 · 匹配银行流水 · 判定渠道'],
    archive: ['本地归档', '按进项/销项 × 对公/其它 × 月份归档 · 批量打印'],
    settings: ['设置', '目录、账号、打印机与列映射']
  }

  function nav(page) {
    state.page = page
    document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.page === page))
    $('#pageTitle').textContent = TITLES[page][0]
    $('#pageSub').textContent = TITLES[page][1]
    render()
  }

  function render() {
    const fn = { home: pageHome, scan: pageScan, archive: pageArchive, settings: pageSettings }[state.page]
    fn()
  }

  // ============ 工作台 ============
  async function pageHome() {
    const st = await api('/api/state')
    const c = state.config
    $('#content').innerHTML = `
      <div class="metrics">
        <div class="metric green"><div class="m-label">上次扫描</div><div class="m-value" style="font-size:17px">${st.lastScan ? st.lastScan.time : '未扫描'}</div><div class="m-sub">进项 ${st.lastScan ? st.lastScan.进项 : '-'} · 销项 ${st.lastScan ? st.lastScan.销项 : '-'}</div></div>
        <div class="metric cyan"><div class="m-label">共享目录</div><div class="m-value" style="font-size:15px;word-break:break-all">${c.directory || '未设置'}</div><div class="m-sub">在「设置」里指定</div></div>
        <div class="metric violet"><div class="m-label">云端账号</div><div class="m-value" style="font-size:17px">${c.username || '未设置'}</div><div class="m-sub">${c.password ? '已配置密码' : '未配置密码'}</div></div>
        <div class="metric amber"><div class="m-label">处理记录</div><div class="m-value">${st.history ? st.history.length : 0}</div><div class="m-sub">上传批次</div></div>
      </div>
      <div class="card"><div class="card-head"><h3>使用流程</h3></div><div class="card-body">
        <div class="step"><div class="step-n">1</div><div class="step-b"><b>设置共享目录</b><span>把进项票、销项票、银行流水放在同一目录（可含子目录），在「设置」中选择该目录</span></div></div>
        <div class="step"><div class="step-n">2</div><div class="step-b"><b>扫描与对账</b><span>自动解析发票 PDF、读取流水，按金额+日期+对方名称判定对公/其它/异常</span></div></div>
        <div class="step"><div class="step-n">3</div><div class="step-b"><b>上传到云平台</b><span>上传确认单，在网页端人工确认渠道后入账</span></div></div>
        <div class="step"><div class="step-n">4</div><div class="step-b"><b>归档与打印</b><span>按类别归档发票；选目录批量静默打印</span></div></div>
        <p class="hint">所有解析和判定都在本机完成，只有上传时才连接云端。账号密码仅保存在本机配置文件。</p>
      </div></div>`
  }

  // ============ 扫描与对账 ============
  async function pageScan() {
    const r = await api('/api/results')
    const c = state.config
    const jin = r['进项'] || [], chu = r['销项'] || []
    const expenses = r['费用'] || []
    const banks = r['银行流水'] || [], diags = r['银行诊断'] || []
    const redRemoved = r['红字过滤'] || []
    const groups = r['合并匹配'] || []
    // 缺票挂账只对银行流水（对公）识别：未匹配到发票的流水才生成挂账单
    const unmatchedBank = banks.filter(b => !b.matched && !b.is_expense)
    const pendingCount = unmatchedBank.length

    const CHANNELS = ['现金', '微信', '淘宝', '对公']
    const CATEGORIES = ['主业务成本', '工资成本', '银行成本', '税费成本', '其它成本']
    const judgeTag = (j) => `<span class="tag ${j === '对公' ? 'blue' : j === '淘宝' ? 'amber' : 'violet'}">${j}</span>`
    const invByNo = {}
    jin.concat(chu).forEach(x => { if (x.invoice_no) invByNo[x.invoice_no] = x })
    const channelSel = (kind, key, val) => `<select class="sel-judge" data-kind="${kind}" data-key="${key}">` +
      CHANNELS.map(ch => `<option ${ch === val ? 'selected' : ''}>${ch}</option>`).join('') + `</select>`
    const catSel = (key, val) => `<select class="sel-cat" data-key="${key}">` +
      CATEGORIES.map(c => `<option ${c === val ? 'selected' : ''}>${c}</option>`).join('') + `</select>`
    const diagHtml = (x) => {
      if (x.error) return `<div class="hint" style="color:var(--danger)">读取失败：${x.error}</div>`
      const sample = (x.samples || []).slice(0, 2).map(s => `${s.date} ${s.party || ''} ¥${(s.amount || 0).toFixed(2)}`).join('；')
      if (x.type === 'OCR扫描件' || x.type === '文本层') {
        return `<div class="hint">类型：${x.type}${x.cached ? '（缓存）' : ''}；共 ${x.pages || 1} 页，解析出流水 ${x.parsed || 0} 条</div>
          ${x.reason ? `<div class="hint" style="color:var(--danger)">${x.reason}</div>` : ''}
          ${sample ? `<div class="hint">样例：${sample}</div>` : ''}`
      }
      const mp = x.mapping || {}
      const col = (k) => mp[k] == null ? '-' : mp[k]
      return `<div class="hint">表头：${(x.headers || []).join(' | ')}</div>
        <div class="hint">识别列：日期=${col('date')} 金额=${col('amount')} 收入=${col('income')} 支出=${col('expense')} 对方=${col('party')}；表格行 ${x.rows || 0}，解析出流水 ${x.parsed || 0} 条</div>
        ${sample ? `<div class="hint">样例：${sample}</div>` : ''}`
    }
    const rowsHtml = (list, kind) => list.length ? `<table class="tbl"><thead><tr><th>发票号码</th><th>日期</th><th>对方</th><th class="num">金额</th><th>判定（可改）</th><th>说明</th></tr></thead><tbody>` +
      list.map(x => {
        const near = (x.candidates || []).filter(c => c.reason !== '符合').slice(0, 2)
        const nearHtml = near.length ? `<div class="hint" style="margin-top:4px">近似流水：${near.map(n => `${n.date} ${n.party || ''} ¥${(n.amount || 0).toFixed(2)}（${n.reason}）`).join('；')}</div>` : ''
        const flag = x.flag === '异常' ? ' <span class="tag red">异常</span>' : ''
        const grp = x.group_key ? ` <span class="tag violet" title="${x.group_key}">合并</span>` : ''
        return `<tr><td>${x.invoice_no || ''}</td><td>${x.date || ''}</td><td>${x.party || ''}</td>
        <td class="num">¥${(x.amount || 0).toFixed(2)}</td>
        <td>${channelSel(kind, x.invoice_no, x.judge || '淘宝')}${flag}${grp}${x.is_red ? ' <span class="tag red">红字</span>' : ''}</td>
        <td style="color:var(--muted)">${x.match_note || ''}${nearHtml}</td></tr>`
      }).join('') + `</tbody></table>` : `<div class="empty">还没有扫描结果，点上方按钮开始</div>`
    const expenseHtml = expenses.length ? `<table class="tbl"><thead><tr><th>日期</th><th>对方/摘要</th><th class="num">金额</th><th>费用类别（可改）</th><th>渠道（可改）</th><th>来源</th></tr></thead><tbody>` +
      expenses.map(e => `<tr><td>${e.date || ''}</td><td>${e.party || ''}<div class="hint">${e.summary || ''}</div></td>
        <td class="num">¥${(e.amount || 0).toFixed(2)}</td>
        <td>${catSel(e.expense_key, e.category)}</td>
        <td>${channelSel('费用', e.expense_key, e.channel || '对公')}</td>
        <td style="color:var(--muted)">${e.source || ''}</td></tr>`).join('') +
      `</tbody></table>` : `<div class="empty">未识别到费用流水（工资/手续费/税费等），可扫描后在此查看</div>`
    const bankHtml = banks.length ? `<table class="tbl"><thead><tr><th>日期</th><th>对方户名</th><th class="num">金额</th><th>文件</th><th>匹配状态</th></tr></thead><tbody>` +
      banks.map(b => {
        // 银行流水是银行渠道：匹配上=对公，费用=费用类别，其余=未匹配。
        // 不显示淘宝/微信/现金——那四类只用于发票侧的付款渠道判定。
        let status
        if (b.matched) {
          const sub = b.group_key ? `合并匹配 ${b.group_key}` : (b.matched_invoice || '')
          status = judgeTag('对公') + `<div class="hint" style="margin-top:3px">${sub}</div>`
        } else if (b.is_expense) {
          const cat = b.expense_category || '其它成本'
          status = `<span class="tag violet">${cat}</span><div class="hint" style="margin-top:3px">识别为费用，非发票付款</div>`
        } else {
          status = '<span class="tag amber">未匹配</span>'
        }
        return `<tr><td>${b.date || ''}</td><td>${b.party || ''}</td>
        <td class="num">¥${(b.amount || 0).toFixed(2)}</td><td style="color:var(--muted)">${b.file || ''}</td>
        <td>${status}</td></tr>`
      }).join('') +
      `</tbody></table>` : `<div class="empty">${diags.length ? '流水文件已找到，但没有解析出有效记录（请看下方诊断）' : '未找到银行流水文件'}</div>`

    $('#content').innerHTML = `
      <div class="card"><div class="card-head"><h3>共享目录设置</h3></div>
        <div class="card-body">
          <div class="field"><label>共享目录（进项票、销项票、银行流水放这里）</label>
            <div class="path-box">
              <input id="cfgDir" value="${c.directory || ''}" placeholder="如 D:\\发票资料">
              <button class="btn sm" id="btnPickDir">浏览</button>
            </div></div>
          <div class="field"><label>本公司名称（用于区分进项/销项）</label>
            <input id="cfgCompany" value="${c.ownCompany || ''}"></div>
          <button class="btn primary" id="btnSaveDir">保存设置</button>
          <p class="hint">支持两种放法：目录下分「进项票」「销项票」子文件夹，或所有发票平铺在同一目录（自动按购销方区分）。银行流水放同一目录即可。</p>
        </div></div>
      <div class="card"><div class="card-head"><h3>扫描与对账</h3>
        <button class="btn primary sm" id="btnScan">开始扫描</button></div>
        <div class="card-body">
          <p class="hint">读取共享目录中的发票 PDF 和银行流水，按「金额+日期+对方名称」自动对账：匹配到流水判「对公」，未匹配默认「淘宝」。所有判定和费用类别都可直接下拉修改，上传前请核对。</p>
        </div></div>
      ${redRemoved.length ? `<div class="card"><div class="card-head"><h3>红字发票自动过滤 · ${redRemoved.length} 组</h3>
        <span class="hint">已从列表、上传和归档中剔除</span></div>
        <div class="card-body">${redRemoved.map(x => `<div class="hint" style="margin:4px 0">${x.kind}：红字 ${x.red_no || ''} ${x.red_date || ''} ¥${(x.red_amount || 0).toFixed(2)} ↔ ${x.blue_no ? `蓝字 ${x.blue_no} ${x.blue_date || ''} ¥${(x.blue_amount || 0).toFixed(2)}` : '未找到对应蓝字票'}（${x.reason || ''}）</div>`).join('')}</div></div>` : ''}
      ${groups.length ? `<div class="card"><div class="card-head"><h3>合并匹配 · ${groups.length} 组</h3>
        <span class="hint">按对方名称+金额合计识别；上传时每组只生成一条确认单</span></div>
        <div class="card-body">${groups.map(g => `<div style="margin:6px 0;padding:10px;border:1px solid var(--border);border-radius:8px">
          <b>${g.party || ''}</b> · <span class="tag violet">${g.kind || ''}</span>
          <div class="hint">发票 ${g.invoice_count} 张合计 ¥${(g.invoice_total || 0).toFixed(2)}：${(g.invoices || []).map(i => i.invoice_no).join(' + ')}</div>
          <div class="hint">流水 ${g.bank_count} 笔合计 ¥${(g.bank_total || 0).toFixed(2)}：${(g.banks || []).map(b => `${b.date} ¥${(b.amount || 0).toFixed(2)}`).join(' + ')}</div>
        </div>`).join('')}</div></div>` : ''}
      <div class="card"><div class="card-head"><h3>缺票挂账 · ${pendingCount} 笔</h3>
        <span class="hint">仅识别银行流水中未匹配发票的对公款项</span></div>
        <div class="card-body">
          ${pendingCount ? `<table class="tbl"><thead><tr><th>来源文件</th><th>对方</th><th class="num">金额</th><th>日期</th><th>挂账状态</th></tr></thead><tbody>
            ${unmatchedBank.map(b => {
              const income = /收|贷|credit|in/i.test(String(b.direction_hint || ''))
              return `<tr><td>${b.file || ''}</td><td>${b.party || ''}</td>
                <td class="num">¥${(b.amount || 0).toFixed(2)}</td><td>${b.date || ''}</td>
                <td><span class="tag amber">${income ? '待开票' : '待补票'}</span></td></tr>`
            }).join('')}
          </tbody></table>` : `<div class="empty">没有未匹配发票的银行流水，暂无缺票挂账</div>`}
          <p class="hint">只对银行流水识别：支出记「待补票」、收入记「待开票」。未匹配的发票不做挂账，仍按进项/销项正常上传。确认后进入云平台待办清单。</p>
        </div></div>
      <div class="card"><div class="card-head"><h3>识别费用 · ${expenses.length} 笔</h3>
        <span class="hint">工资 / 手续费 / 税费等从银行流水自动识别</span></div>
        <div class="card-body">${expenseHtml}</div></div>
      <div class="card"><div class="card-head"><h3>银行流水 · ${banks.length} 条</h3></div>
        <div class="card-body">${bankHtml}</div></div>
      ${diags.length ? `<div class="card"><div class="card-head"><h3>银行文件读取诊断</h3></div>
        <div class="card-body">${diags.map(d => `<div style="margin-bottom:12px"><b>${d.file}</b>${diagHtml(d)}</div>`).join('')}
        <p class="hint">若解析条数为 0 或列号不对，请到「设置 → 银行流水列映射」手动指定列序号（从 0 开始）。</p></div></div>` : ''}
      <div class="card"><div class="card-head"><h3>进项发票 · ${jin.length} 张</h3></div><div class="card-body">${rowsHtml(jin, '进项')}</div></div>
      <div class="card"><div class="card-head"><h3>销项发票 · ${chu.length} 张</h3></div>
        <div class="card-body">${rowsHtml(chu, '销项')}</div></div>
      <div class="card"><div class="card-head"><h3>上传到云平台</h3></div>
        <div class="card-body">
          <p class="hint">上传分四类：发票（含未匹配流水的）进进项/销项组，费用进费用组，未匹配发票的银行流水进「缺票挂账」组，在云平台分别确认。判定以本地当前下拉值为准。发票的项目名称、规格、数量、单价会随确认单一起上传，云端确认后按明细更新各产品库存。${groups.length ? `其中 ${groups.length} 组合并匹配的票据会各合并为一条记录上传（金额取合计，备注写明明细）。` : ''}</p>
          <button class="btn primary" id="btnUpload" ${(jin.length + chu.length + expenses.length + pendingCount) ? '' : 'disabled'}>上传到云平台（发票 ${jin.length + chu.length} + 费用 ${expenses.length} + 挂账 ${pendingCount}）</button>
        </div></div>`

    $('#btnSaveDir').onclick = async () => {
      const d = $('#cfgDir').value.trim(), co = $('#cfgCompany').value.trim()
      await api('/api/config', { directory: d, ownCompany: co })
      Object.assign(state.config, { directory: d, ownCompany: co })
      toast('共享目录已保存', 'ok')
    }
    $('#btnPickDir').onclick = () => pickPath('#cfgDir')

    $('#btnScan').onclick = async () => {
      // 输入框有未保存的改动时先保存，避免"改了目录却扫描旧目录"
      const d = $('#cfgDir').value.trim(), co = $('#cfgCompany').value.trim()
      if (d !== state.config.directory || co !== state.config.ownCompany) {
        await api('/api/config', { directory: d, ownCompany: co })
        Object.assign(state.config, { directory: d, ownCompany: co })
      }
      const b = $('#btnScan'); b.disabled = true; b.textContent = '扫描中（含OCR，约10~30秒）…'
      try {
        const res = await api('/api/scan', {})
        if (res.ok) {
          toast('扫描完成：发票 进项' + res.lastScan.进项 + '/销项' + res.lastScan.销项 +
            '，银行流水 ' + res.bankRows + ' 条，费用 ' + (res.lastScan.费用 || 0) +
            ' 笔，对公 ' + (res.summary.进项.对公 + res.summary.销项.对公) + ' 张' +
            '，已过滤红字 ' + (res.summary['红字过滤'] || 0) + ' 组', 'ok')
          pageScan()
        } else toast(res.error || '扫描失败', 'err')
      } catch (e) { toast('扫描失败：' + e.message, 'err') }
      b.disabled = false; b.textContent = '开始扫描'
    }
    // 判定/费用类别下拉：改动即时保存到本地
    document.querySelectorAll('.sel-judge').forEach(sel => {
      sel.onchange = async () => {
        const res = await api('/api/set-judge', { kind: sel.dataset.kind, key: sel.dataset.key, value: sel.value })
        if (res.ok) toast('判定已改为 ' + sel.value, 'ok')
        else toast(res.error || '保存失败', 'err')
      }
    })
    document.querySelectorAll('.sel-cat').forEach(sel => {
      sel.onchange = async () => {
        const res = await api('/api/set-expense-category', { key: sel.dataset.key, value: sel.value })
        if (res.ok) toast('费用类别已改为 ' + sel.value, 'ok')
        else toast(res.error || '保存失败', 'err')
      }
    })

    const up = $('#btnUpload')
    if (up) up.onclick = async () => {
      up.disabled = true; up.textContent = '上传中…'
      try {
        const res = await api('/api/upload', {})
        if (res.ok) toast('已上传 ' + res.count + ' 条（发票+费用+挂账）到云平台确认单', 'ok')
        else toast(res.error || '上传失败', 'err')
        if (res.errors && res.errors.length) toast('部分失败：' + res.errors[0], 'err')
      } catch (e) { toast('上传失败：' + e.message, 'err') }
      up.disabled = false; up.textContent = '上传到云平台（发票 + 费用 + 挂账）'
    }
  }

  // ============ 归档 ============
  function archiveBucket(judge) {
    return judge === '对公' ? '对公' : (judge === '异常' ? '异常' : '其它')
  }
  function baseName(p) {
    return String(p || '').split(/[\\/]/).pop()
  }
  function archivePrintLabel(d) {
    const name = baseName(d.target)
    if (d.target && state.printingPaths.includes(d.target)) return '<span class="tag amber">打印中…</span>'
    if (state.printFailed[name]) return `<span class="tag red" title="${esc(state.printFailed[name])}">失败</span>`
    if (d.target && state.printStatus[name]) return '<span class="tag green">已打印</span>'
    if (d.target) return '<span class="tag">未打印</span>'
    return '<span class="tag red">归档失败</span>'
  }
  function refreshArchiveResult() {
    const host = $('#archiveResult')
    if (!host) return
    host.innerHTML = archiveResultHtml()
    bindArchiveResult()
  }
  async function loadPrintStatus() {
    const details = (state.archiveResult && state.archiveResult.details) || []
    const paths = details.map(d => d.target).filter(Boolean)
    if (!paths.length) return
    try {
      const res = await api('/api/print-status', {
        paths: paths,
        printer: ($('#archivePrinter') || {}).value || ''
      })
      if (res.ok) {
        state.printStatus = res.printed || {}
        refreshArchiveResult()
      }
    } catch (e) { /* 打印状态刷新失败不影响归档结果 */ }
  }
  function archiveResultHtml() {
    const r = state.archiveResult
    if (!r) return '<p class="hint">执行归档后，这里按进项 / 销项顺序显示，各自再按对公 / 其它分组；每组可批量打印，也可勾选其中几张打印。</p>'
    const details = r.details || []
    const errors = r.errors || []
    const bucketRows = (kind, bucket) => {
      const groupKey = kind + '|' + bucket
      const items = details.filter(d => d.kind === kind && archiveBucket(d.judge) === bucket)
      const errs = errors.filter(e => e.kind === kind && archiveBucket(e.judge) === bucket)
      const rows = items.map(d => `<tr>
        <td class="col-date"><label class="archive-pick"><input type="checkbox" class="print-sel" data-group="${groupKey}" data-idx="${details.indexOf(d)}"><span>${esc(d.date || '-')}</span></label></td>
        <td class="col-company">${esc(d.company || '-')}</td>
        <td class="col-amount num">¥${(d.amount || 0).toFixed(2)}</td>
        <td class="col-status">${archivePrintLabel(d)}</td>
      </tr>`).join('')
      const errRows = errs.map(e => `<tr class="err-row">
        <td class="col-date">${esc(e.date || '-')}</td>
        <td class="col-company">${esc(e.company || e.invoice_no || '-')}</td>
        <td class="col-amount num">¥${(e.amount || 0).toFixed(2)}</td>
        <td class="col-status">${archivePrintLabel(e)}</td>
      </tr>`).join('')
      const body = rows + errRows
      return `<div class="archive-group">
        <div class="archive-group-head">
          <span class="tag ${bucket === '对公' ? 'blue' : bucket === '异常' ? 'red' : 'amber'}">${bucket}</span>
          <span class="archive-count">${items.length + errs.length} 张</span>
          <span class="archive-group-actions">
            <label class="archive-pick all-pick"><input type="checkbox" class="group-all" data-group="${groupKey}">全选</label>
            <button class="btn sm" data-print-group="${groupKey}" ${state.printBusy ? 'disabled' : ''}>打印本组</button>
            <button class="btn sm print-sel-btn" data-print-group="${groupKey}" ${state.printBusy ? 'disabled' : ''}>打印选中</button>
          </span>
        </div>
        <table class="tbl archive-tbl">
          <colgroup><col class="col-date"><col class="col-company"><col class="col-amount"><col class="col-status"></colgroup>
          <thead><tr><th class="col-date">开票日期</th><th class="col-company">公司名称</th><th class="col-amount num">开票金额</th><th class="col-status">打印状态</th></tr></thead>
          <tbody>${body || '<tr><td colspan="4" class="empty">无</td></tr>'}</tbody>
        </table>
      </div>`
    }
    const kindHtml = ['进项', '销项'].map(kind => {
      const kd = details.filter(d => d.kind === kind)
      const n = kd.length + errors.filter(e => e.kind === kind).length
      const total = kd.reduce((s, d) => s + (d.amount || 0), 0)
      return `<section class="archive-kind">
        <h4 class="archive-kind-title"><span class="tag blue">${kind}</span><span>共 ${n} 张 · 合计 ¥${total.toFixed(2)}</span></h4>
        ${['对公', '其它', '异常'].map(b => bucketRows(kind, b)).join('')}
      </section>`
    }).join('')
    const job = state.printJob
    const progress = job && job.total ? `<div class="archive-progress">正在打印第 <b>${job.current}</b> / ${job.total} 张：${esc(job.name)}${job.waiting ? ' · 等待打印队列清空…' : ''}</div>` : ''
    return `<div class="archive-result">
      <div class="archive-summary">本次成功归档 <b>${r.count || 0}</b> 张${errors.length ? '，失败 ' + errors.length + ' 张' : ''}</div>
      ${progress}
      <div class="archive-grid">${kindHtml}</div>
    </div>`
  }

  function archiveGroupFiles(groupKey, selectedOnly) {
    const details = (state.archiveResult && state.archiveResult.details) || []
    if (selectedOnly) {
      return Array.from(document.querySelectorAll('.print-sel:checked'))
        .filter(el => el.dataset.group === groupKey)
        .map(el => details[Number(el.dataset.idx)])
        .filter(Boolean)
        .map(d => d.target)
        .filter(Boolean)
    }
    const [kind, bucket] = groupKey.split('|')
    return details.filter(d => d.kind === kind && archiveBucket(d.judge) === bucket)
      .map(d => d.target).filter(Boolean)
  }

  async function printArchiveFiles(files) {
    if (!files.length) return toast('没有可打印的 PDF', 'err')
    state.printBusy = true
    state.printFailed = {}
    refreshArchiveResult()
    let printed = 0, skipped = 0, failed = 0, waited = 0
    for (let i = 0; i < files.length; i++) {
      const f = files[i]
      const name = baseName(f)
      state.printingPaths = [f]
      state.printJob = { current: i + 1, total: files.length, name: name, waiting: false }
      refreshArchiveResult()
      try {
        const res = await api('/api/print', {
          paths: [f],
          printer: ($('#archivePrinter') || {}).value || '',
          copies: Number(($('#archiveCopies') || {}).value) || 1,
          includePrinted: Boolean(($('#archiveIncludePrinted') || {}).checked)
        })
        if (!res.ok) {
          failed += 1
          state.printFailed[name] = res.error || '打印失败'
        } else {
          printed += res.printed || 0
          skipped += res.skipped || 0
          waited += res.waited || 0
          if (res.failed && res.failed.length) {
            failed += res.failed.length
            res.failed.forEach(x => { state.printFailed[baseName(x.split(':')[0])] = x })
          } else {
            delete state.printFailed[name]
          }
        }
      } catch (e) {
        failed += 1
        state.printFailed[name] = e.message
      }
      state.printingPaths = []
      await loadPrintStatus()
    }
    state.printJob = null
    state.printBusy = false
    refreshArchiveResult()
    let msg = '已打印 ' + printed + ' 张'
    if (skipped) msg += '，跳过已打印 ' + skipped + ' 张'
    if (failed) msg += '，失败 ' + failed + ' 张'
    if (waited) msg += '，队列等待 ' + waited.toFixed(1) + ' 秒'
    toast(msg, failed ? 'err' : 'ok')
  }

  function bindArchiveResult() {
    document.querySelectorAll('[data-print-group]').forEach(btn => {
      btn.onclick = () => printArchiveFiles(archiveGroupFiles(btn.dataset.printGroup, btn.classList.contains('print-sel-btn')))
    })
    document.querySelectorAll('.group-all').forEach(cb => {
      cb.onchange = () => {
        document.querySelectorAll('.print-sel[data-group="' + cb.dataset.group + '"]').forEach(el => { el.checked = cb.checked })
      }
    })
  }

  async function pageArchive() {
    const c = state.config
    const pr = await api('/api/printers')
    const printers = pr.printers || []
    $('#content').innerHTML = `
      <div class="card"><div class="card-head"><h3>归档设置</h3></div><div class="card-body">
        <div class="field"><label>归档根目录</label><div class="path-box">
          <input id="archiveRoot" value="${c.archiveRoot || ''}" placeholder="如 D:\\发票归档">
          <button class="btn sm" id="btnPickArchive">浏览</button></div></div>
        <div class="field"><label>归档方式</label><select id="archiveMode">
          <option value="move" ${c.archiveMode !== 'copy' ? 'selected' : ''}>移动（原目录不再保留）</option>
          <option value="copy" ${c.archiveMode === 'copy' ? 'selected' : ''}>复制（原目录保留）</option>
        </select></div>
        <button class="btn primary" id="btnSaveArchive">保存设置</button>
      </div></div>
      <div class="card"><div class="card-head"><h3>打印设置（归档结果打印用）</h3></div><div class="card-body">
        <div class="field"><label>打印机</label><select id="archivePrinter">
          <option value="">（系统默认）</option>
          ${printers.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}
        </select></div>
        <div class="field"><label>份数</label><input id="archiveCopies" type="number" value="1" min="1"></div>
        <label class="archive-pick"><input type="checkbox" id="archiveIncludePrinted"> 含已打印（默认跳过已打印记录）</label>
        <p class="hint">${pr.sumatra ? '已就绪静默打印组件：发票自动转为 A5 纵向居上版式，一次只提交一张；先读队列为空再打印，当前这张队列清空后才打印下一张。' : '未检测到静默打印组件：将调用系统默认程序打印（会弹确认框），仍按 A5 纵向居上版式逐张提交。'}</p>
      </div></div>
      <div class="card"><div class="card-head"><h3>执行归档</h3></div><div class="card-body">
        <p class="hint">归档结构：根目录 / 进项|销项 / 对公|其它|异常 / 年月。以本地判定为准，先扫描再归档。</p>
        <button class="btn primary" id="btnArchive">归档已扫描发票</button>
        <div id="archiveResult">${archiveResultHtml()}</div>
      </div></div>`
    $('#btnSaveArchive').onclick = async () => {
      await api('/api/config', { archiveRoot: $('#archiveRoot').value.trim(), archiveMode: $('#archiveMode').value })
      state.config.archiveRoot = $('#archiveRoot').value.trim()
      state.config.archiveMode = $('#archiveMode').value
      toast('已保存', 'ok')
    }
    $('#btnArchive').onclick = async () => {
      const btn = $('#btnArchive')
      btn.disabled = true
      btn.textContent = '归档中…'
      try {
        const res = await api('/api/archive', {})
        if (res.ok) {
          state.archiveResult = res
          $('#archiveResult').innerHTML = archiveResultHtml()
          bindArchiveResult()
          loadPrintStatus()
          toast('已归档 ' + res.count + ' 张发票', 'ok')
        } else {
          toast(res.error || '归档失败', 'err')
        }
      } catch (e) {
        toast('归档失败：' + e.message, 'err')
      } finally {
        btn.disabled = false
        btn.textContent = '归档已扫描发票'
      }
    }
    $('#btnPickArchive').onclick = () => pickPath('#archiveRoot')
    bindArchiveResult()
    loadPrintStatus()
  }

  // ============ 设置 ============
  async function pageSettings() {
    const c = state.config
    $('#content').innerHTML = `
      <div class="card"><div class="card-head"><h3>云平台账号</h3></div><div class="card-body">
        <div class="field"><label>账号</label><input id="cfgUser" value="${c.username || 'admin'}" placeholder="admin"></div>
        <div class="field"><label>密码</label><input id="cfgPass" type="password" value="${c.password || ''}" placeholder="与云平台登录密码一致"></div>
        <p class="hint">密码只保存在本机 assistant_config.json，不上传。用于自动登录并上传确认单。</p>
        <button class="btn primary" id="btnSaveUser">保存</button>
      </div></div>
      <div class="card"><div class="card-head"><h3>银行流水列映射（可选）</h3></div><div class="card-body">
        <button class="btn" id="btnPreviewBank">预览流水表头</button>
        <div id="bankPreview"></div>
        <p class="hint">默认自动识别常见列名。若识别不准，可在此指定列序号（从 0 开始），格式：日期列,金额列,对方列。若银行是「收入金额/支出金额」两列，用格式：日期列,-1,对方列,收入列,支出列（-1 表示不用单一金额列）。列号可在上方「预览流水表头 / 读取诊断」中查看，保存后写入配置。</p>
        <div class="field"><label>手动映射（如 0,2,3 或 0,-1,3,1,2）</label><input id="cfgMapping" value="${c.bankMapping ? [c.bankMapping.date, c.bankMapping.amount == null ? -1 : c.bankMapping.amount, c.bankMapping.party, c.bankMapping.income == null ? '' : c.bankMapping.income, c.bankMapping.expense == null ? '' : c.bankMapping.expense].filter((v,i)=>i<3||v!=='').join(',') : ''}"></div>
        <button class="btn primary" id="btnSaveMap">保存映射</button>
      </div></div>
      <div class="card"><div class="card-head"><h3>静默打印组件</h3></div><div class="card-body">
        <div class="field"><label>SumatPDF.exe 所在目录（留空则自动查找）</label><input id="cfgSumatra" value="${c.sumatraDir || ''}" placeholder="如 C:\\Tools"></div>
        <button class="btn primary" id="btnSaveSumatra">保存</button>
      </div></div>`
    $('#btnSaveUser').onclick = async () => {
      const u = $('#cfgUser').value.trim(), p = $('#cfgPass').value
      await api('/api/config', { username: u, password: p })
      Object.assign(state.config, { username: u, password: p })
      toast('已保存', 'ok')
    }
    $('#btnSaveMap').onclick = async () => {
      const s = $('#cfgMapping').value.trim()
      if (!s) { await api('/api/config', { bankMapping: null }); state.config.bankMapping = null }
      else {
        const a = s.split(',').map(x => x.trim() === '' ? null : parseInt(x.trim()))
        if (a.length < 3 || a.slice(0, 3).some(isNaN)) return toast('格式应为：日期列,金额列,对方列（如 0,2,3）', 'err')
        const mp = { date: a[0], amount: a[1] === -1 ? null : a[1], party: a[2] }
        if (a.length >= 5 && a[3] != null && !isNaN(a[3])) mp.income = a[3]
        if (a.length >= 5 && a[4] != null && !isNaN(a[4])) mp.expense = a[4]
        await api('/api/config', { bankMapping: mp }); state.config.bankMapping = mp
      }
      toast('已保存', 'ok')
    }
    $('#btnPreviewBank').onclick = async () => {
      if (!state.config.directory) return toast('请先在「扫描与对账」页设置共享目录', 'err')
      const res = await api('/api/bank-preview', { directory: state.config.directory })
      if (!res.ok) return toast(res.error, 'err')
      $('#bankPreview').innerHTML = res.files.map(f => {
        const mp = f.mapping || {}
        const col = k => mp[k] == null ? '-' : mp[k]
        return `<div style="margin-top:12px"><b>${f.file}</b>${f.error ? `<div class="hint" style="color:var(--danger)">${f.error}</div>` :
          `<div class="hint">表头：${(f.headers || []).join(' | ')}</div>
           <div class="hint">识别列：日期=${col('date')} 金额=${col('amount')} 收入=${col('income')} 支出=${col('expense')} 对方=${col('party')}</div>
           <div class="hint">表格行 ${f.rows || 0}，解析出流水 ${f.parsed || 0} 条${(f.samples || []).length ? '；样例：' + f.samples.map(s => `${s.date} ${s.party} ¥${(s.amount||0).toFixed(2)}`).join('；') : ''}</div>`}</div>`
      }).join('') || '<div class="hint">未找到流水文件</div>'
    }
    $('#btnSaveSumatra').onclick = async () => {
      const v = $('#cfgSumatra').value.trim()
      await api('/api/config', { sumatraDir: v }); state.config.sumatraDir = v
      toast('已保存', 'ok')
    }
  }

  async function boot() {
    const c = await api('/api/config')
    state.config = c
    document.querySelectorAll('.nav-item').forEach(b => b.onclick = () => nav(b.dataset.page))
    render()
  }
  boot()
})()

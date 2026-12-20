/*
 * 中医处方管理系统 - 方剂库（《伤寒论》经方 / 扶阳派验方 / 历代经典时方）交互
 * 提供检索、按方名直接收录到“我的验方数据库”、方剂库浏览弹窗
 */
(function () {
  'use strict'
  const C = window.__TCM
  const S = C.state
  const { esc, fmtNum, toast, showModal, closeModal } = C

  const SOURCE = '《伤寒论》'
  const LIB_LABEL = { shanghan: '《伤寒论》经方', fuyang: '扶阳派验方', shifang: '历代经典时方' }
  const UNIT_OVERRIDE = { '大枣': '枚', '葱白': '枚', '鸡子黄': '枚', '鸡子清': '个' }
  // 药名别名 → 药品库常用药名（仅作自动匹配兜底）
  const HERB_ALIAS = {
    '炙甘草': '甘草', '熟地': '熟地黄', '山萸肉': '山茱萸', '麦门冬': '麦冬',
    '北五味': '五味子', '杏仁': '苦杏仁', '麻子仁': '火麻仁', '红参': '人参',
    '元参': '玄参', '云苓': '茯苓', '附片': '附子', '制附子': '附子'
  }

  function shanghan() {
    return Array.isArray(window.SHANGHAN_FORMULAS) ? window.SHANGHAN_FORMULAS : []
  }
  function fuyang() {
    return Array.isArray(window.FUYANG_FORMULAS) ? window.FUYANG_FORMULAS : []
  }
  function shifang() {
    return Array.isArray(window.SHIFANG_FORMULAS) ? window.SHIFANG_FORMULAS : []
  }
  function all() {
    return shanghan().concat(fuyang(), shifang())
  }
  function libOf(cf) {
    if (cf && cf.lib === 'fuyang') return 'fuyang'
    if (cf && cf.lib === 'shifang') return 'shifang'
    if (shifang().indexOf(cf) >= 0) return 'shifang'
    return fuyang().indexOf(cf) >= 0 ? 'fuyang' : 'shanghan'
  }
  function libLabel(cf) {
    return LIB_LABEL[libOf(cf)] || LIB_LABEL.shanghan
  }
  function counts() {
    const s = shanghan().length
    const f = fuyang().length
    const m = shifang().length
    return { shanghan: s, fuyang: f, shifang: m, total: s + f + m }
  }
  function norm(s) {
    return String(s || '').replace(/[\s《》〈〉·・]/g, '').toLowerCase()
  }
  function aliasList(cf) {
    const raw = Array.isArray(cf.alias) ? cf.alias.join('、') : String(cf.alias || '')
    return raw.split(/[、,，/;；]/).map(s => s.trim()).filter(Boolean)
  }
  function names(cf) {
    return [cf.name].concat(aliasList(cf))
  }
  function findByName(name) {
    const n = norm(name)
    if (!n) return null
    return all().find(cf => names(cf).some(x => norm(x) === n)) || null
  }
  function search(q, limit) {
    const token = String(q || '').trim().toLowerCase()
    const kw = norm(q)
    if (!kw) return all().slice(0, limit || 999)
    const scored = []
    all().forEach(cf => {
      const comp = (cf.items || []).map(it => it.herb_name || '').join(' ')
      const nm = names(cf).join(' ').toLowerCase()
      const hay = [cf.name, aliasList(cf).join(' '), cf.category, cf.source, libLabel(cf), cf.efficacy, cf.indications, comp].join(' ').toLowerCase()
      if (!hay.includes(token)) return
      let score = 50
      if (nm.includes(token)) score = norm(cf.name) === kw ? 0 : (nm.indexOf(token) === 0 ? 10 : 20)
      scored.push({ cf, score })
    })
    scored.sort((a, b) => a.score - b.score || (a.cf.name || '').length - (b.cf.name || '').length || (a.cf.name || '').localeCompare(b.cf.name || '', 'zh'))
    return scored.map(x => x.cf).slice(0, limit || 999)
  }
  // 我的验方库中是否已有同名 / 别名方
  function ownFormula(cf) {
    const list = S.data.formulas || []
    const ns = names(cf).map(norm)
    return list.find(f => ns.includes(norm(f.name))) || null
  }
  function matchHerb(name) {
    const nm = String(name || '').trim()
    if (!nm) return null
    const herbs = S.data.herbs || []
    const exact = herbs.find(h => h.name === nm)
    if (exact) return exact
    const alias = HERB_ALIAS[nm]
    if (alias) {
      const byAlias = herbs.find(h => h.name === alias)
      if (byAlias) return byAlias
    }
    const cand = herbs.filter(h => (h.name || '').includes(nm) || nm.includes(h.name || ''))
    return cand.length === 1 ? cand[0] : null
  }
  function compText(cf) {
    return (cf.items || []).map(it => {
      const h = matchHerb(it.herb_name)
      const unit = (h && h.unit) || UNIT_OVERRIDE[it.herb_name] || 'g'
      return it.herb_name + ' ' + fmtNum(it.quantity) + unit
    }).join('、')
  }
  // 方剂 → 我的验方表行（自动匹配药品库中的药材 ID，未匹配的保留药名）
  function rowFor(cf) {
    const lib = libOf(cf)
    const prefix = lib === 'fuyang'
      ? '扶阳派验方' + (cf.source ? '（' + cf.source + '）' : '')
      : lib === 'shifang'
        ? '历代经典时方' + (cf.source ? '（' + cf.source + '）' : '')
        : SOURCE + '经方'
    const fallbackSource = lib === 'fuyang' ? '扶阳派' : lib === 'shifang' ? '历代时方' : SOURCE
    return {
      name: cf.name,
      category: cf.category || '其他',
      source: cf.source || fallbackSource,
      efficacy: cf.efficacy || '',
      indications: cf.indications || '',
      note: prefix + (aliasList(cf).length ? '（又名：' + aliasList(cf).join('、') + '）' : '') + '。' + (cf.note || '剂量为现代常用折算参考，可随证加减。'),
      items: (cf.items || []).map(it => {
        const h = matchHerb(it.herb_name)
        return {
          herb_id: h ? h.id : null,
          herb_name: h ? h.name : it.herb_name,
          quantity: Number(it.quantity || 0),
          decoction: it.decoction || '常规'
        }
      }).filter(it => it.quantity > 0)
    }
  }
  // 未收录则写入我的验方数据库；已收录直接返回已有验方
  async function ensureSaved(cf) {
    const exist = ownFormula(cf)
    if (exist) return { formula: exist, created: false }
    const row = rowFor(cf)
    const saved = await API.insert(API.T.formulas, row)
    const full = Object.assign({}, row, saved || {})
    if (full.id == null) full.id = 'tmp_' + Date.now()
    if (!Array.isArray(S.data.formulas)) S.data.formulas = []
    S.data.formulas.push(full)
    return { formula: full, created: true }
  }

  // 快速收录输入框：输入方名实时联想，回车 / 点击“收录”即可入库
  function bindQuickAdd(input, hooks) {
    hooks = hooks || {}
    const wrap = input.parentElement
    let list = wrap.querySelector('.ac-list')
    if (!list) {
      list = document.createElement('div')
      list.className = 'ac-list'
      wrap.appendChild(list)
    }
    let matches = []
    let active = -1
    let busy = false

    function close() {
      list.classList.remove('show', 'up')
      list.innerHTML = ''
      matches = []
      active = -1
    }
    function mark(i) {
      active = i
      list.querySelectorAll('.jf-item').forEach((el, idx) => el.classList.toggle('active', idx === i))
      const cur = list.querySelector('.jf-item.active')
      if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' })
    }
    function render(kw) {
      const raw = String(kw || '').trim()
      if (!raw) { close(); return }
      matches = search(raw, 8)
      if (!matches.length) {
        list.innerHTML = '<div class="ac-empty">方剂库中未找到匹配方名，可点击“浏览方剂库”查看全部</div>'
        list.classList.add('show')
        active = -1
        return
      }
      list.innerHTML = matches.map((cf, i) => {
        const owned = !!ownFormula(cf)
        return '<div class="jf-item" data-i="' + i + '">' +
          '<div class="jf-item-top"><b>' + esc(cf.name) + '</b>' +
            (cf.category ? '<span class="tag tag-blue">' + esc(cf.category) + '</span>' : '') +
            (owned ? '<span class="jf-owned">已收录</span>' : '<span class="jf-src">' + esc(cf.source || SOURCE) + '</span>') +
          '</div>' +
          '<div class="jf-item-comp">' + esc(compText(cf)) + '</div>' +
        '</div>'
      }).join('')
      list.classList.add('show')
      const box = input.getBoundingClientRect ? input.getBoundingClientRect() : null
      if (box) list.classList.toggle('up', (window.innerHeight - box.bottom < 240 && box.top > 240))
      list.querySelectorAll('.jf-item').forEach(el => {
        el.onmousedown = e => {
          e.preventDefault()
          const cf = matches[Number(el.dataset.i)]
          if (!cf) return
          input.value = cf.name
          add(cf)
        }
      })
      active = -1
    }
    async function add(cf) {
      if (busy || !cf) return
      if (ownFormula(cf)) {
        close()
        if (hooks.onResult) hooks.onResult({ cf, exist: true })
        return
      }
      busy = true
      if (hooks.onBusy) hooks.onBusy(true)
      try {
        const r = await ensureSaved(cf)
        close()
        if (hooks.onResult) hooks.onResult({ cf, formula: r.formula, created: r.created })
      } catch (e) {
        if (hooks.onError) hooks.onError(e)
      }
      busy = false
      if (hooks.onBusy) hooks.onBusy(false)
    }
    function submit() {
      const raw = input.value.trim()
      if (!raw) {
        close()
        if (hooks.onEmpty) hooks.onEmpty()
        return
      }
      const exact = findByName(raw)
      if (exact) return add(exact)
      const ms = search(raw, 20)
      if (ms.length === 1) return add(ms[0])
      if (ms.length > 1) {
        render(raw)
        list.classList.add('show')
        if (hooks.onAmbiguous) hooks.onAmbiguous(ms.length)
        return
      }
      if (hooks.onNotFound) hooks.onNotFound(raw)
    }

    input.addEventListener('input', e => render(e.target.value))
    input.addEventListener('focus', () => { if (input.value.trim()) render(input.value) })
    input.addEventListener('blur', () => setTimeout(close, 160))
    input.addEventListener('keydown', e => {
      const shown = list.classList.contains('show')
      const n = list.querySelectorAll('.jf-item').length
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        if (!shown) render(input.value)
        if (n) mark((active + 1) % n)
      } else if (e.key === 'ArrowUp') {
        if (!shown) return
        e.preventDefault()
        if (n) mark((active - 1 + n) % n)
      } else if (e.key === 'Enter') {
        e.preventDefault()
        if (shown && active >= 0 && matches[active]) add(matches[active])
        else submit()
      } else if (e.key === 'Escape') {
        close()
      }
    })
    return { submit, close }
  }

  // 浏览经方 / 扶阳验方库弹窗：搜索 / 所属库与分类筛选 / 逐首收录
  function openLibrary(onChanged) {
    const cats = window.FORMULA_CATEGORIES || []
    const cnt = counts()
    const m = showModal(
      '<div class="modal-head"><h3>经方 · 扶阳 · 时方库 <span class="jf-count" id="jfLibCount"></span></h3><button class="x" data-act="close">×</button></div>' +
      '<div class="modal-body">' +
        '<div class="toolbar"><div class="search"><input class="input" id="jfLibQ" placeholder="搜索方名 / 别名 / 功效 / 主治 / 药物 / 出处"></div>' +
        '<select class="select" id="jfLib"><option value="">全部方库（' + cnt.total + ' 首）</option>' +
          '<option value="shanghan">《伤寒论》经方（' + cnt.shanghan + ' 首）</option>' +
          '<option value="fuyang">扶阳派验方（' + cnt.fuyang + ' 首）</option>' +
          '<option value="shifang">历代经典时方（' + cnt.shifang + ' 首）</option></select>' +
        '<select class="select" id="jfLibCat"><option value="">全部分类</option>' + cats.map(c => '<option>' + c + '</option>').join('') + '</select></div>' +
        '<div class="hint" style="margin:-6px 0 10px">共内置 ' + cnt.total + ' 首（《伤寒论》经方 ' + cnt.shanghan + ' 首 · 扶阳派验方 ' + cnt.fuyang + ' 首 · 历代经典时方 ' + cnt.shifang + ' 首）；点击「收录」即可加入我的验方数据库，已收录的方会标记，不重复添加。</div>' +
        '<div id="jfLibZone"></div>' +
      '</div>' +
      '<div class="modal-foot"><span class="hint" style="margin-right:auto">收录后可在开方时「添加验方」直接调用</span><button class="btn" data-act="close">关闭</button></div>',
      { cls: 'wide' }
    )
    function draw() {
      const zone = m.querySelector('#jfLibZone')
      if (!zone) return
      const q = (m.querySelector('#jfLibQ').value || '').trim()
      const lib = m.querySelector('#jfLib').value || ''
      const cat = m.querySelector('#jfLibCat').value || ''
      const list = search(q, 999).filter(cf => (!lib || libOf(cf) === lib) && (!cat || cf.category === cat))
      const catIdx = c => { const i = cats.indexOf(c); return i < 0 ? 999 : i }
      list.sort((a, b) => catIdx(a.category) - catIdx(b.category) || (a.name || '').localeCompare(b.name || '', 'zh'))
      m.querySelector('#jfLibCount').textContent = '共 ' + all().length + ' 首，当前 ' + list.length + ' 首'
      if (!list.length) {
        zone.innerHTML = '<div class="empty" style="padding:36px 16px"><div class="ico">典</div>没有符合条件的方剂</div>'
        return
      }
      zone.innerHTML =
        '<div class="table-wrap"><table class="tbl"><thead><tr><th>方名 / 出处</th><th>分类</th><th>功效</th><th>主治</th><th>组成</th><th>操作</th></tr></thead><tbody>' +
        list.map((cf, i) => {
          const owned = !!ownFormula(cf)
          return '<tr>' +
            '<td><b>' + esc(cf.name) + '</b>' +
              (aliasList(cf).length ? '<div class="jf-alias">又名 ' + esc(aliasList(cf).join('、')) + '</div>' : '') +
              '<div class="jf-alias">' + esc(libLabel(cf)) + ' · ' + esc(cf.source || SOURCE) + '</div></td>' +
            '<td>' + (cf.category ? '<span class="tag tag-blue">' + esc(cf.category) + '</span>' : '-') + '</td>' +
            '<td class="formula-wrap">' + esc(cf.efficacy || '-') + '</td>' +
            '<td class="formula-wrap">' + esc(cf.indications || '-') + '</td>' +
            '<td class="formula-comp">' + esc(compText(cf)) + '</td>' +
            '<td>' + (owned
              ? '<span class="tag tag-green">已收录</span>'
              : '<button class="btn btn-sm btn-primary" data-add-cf="' + i + '">收录</button>') + '</td>' +
          '</tr>'
        }).join('') +
        '</tbody></table></div>'
      zone.querySelectorAll('[data-add-cf]').forEach(btn => {
        btn.onclick = async () => {
          const cf = list[Number(btn.dataset.addCf)]
          if (!cf || btn.disabled) return
          btn.disabled = true
          btn.textContent = '收录中…'
          try {
            const r = await ensureSaved(cf)
            if (r.created) toast('已收录「' + cf.name + '」到我的验方', 'ok')
            else toast('「' + cf.name + '」已在验方库', 'err')
            draw()
            if (onChanged) onChanged(cf, r)
          } catch (e) {
            toast((e && e.message) || '收录失败', 'err')
            btn.disabled = false
            btn.textContent = '收录'
          }
        }
      })
    }
    // 只刷新结果表格，不重建搜索框：避免中文输入法被打断
    m.querySelector('#jfLibQ').oninput = draw
    m.querySelector('#jfLib').onchange = draw
    m.querySelector('#jfLibCat').onchange = draw
    m.querySelectorAll('[data-act=close]').forEach(b => b.onclick = closeModal)
    draw()
  }

  window.JINGFANG = {
    all, shanghan, fuyang, shifang, counts, libOf, libLabel,
    search, findByName, ownFormula, rowFor, ensureSaved, compText, matchHerb,
    bindQuickAdd, openLibrary
  }
})()

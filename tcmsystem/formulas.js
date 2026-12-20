/*
 * 中医处方管理系统 - 验方（常用方剂）管理
 * 依赖 app.js 暴露的 window.__TCM；药品模糊选择复用 pages2.js 的 __TCM_HELPERS
 */
(function () {
  'use strict'
  const C = window.__TCM
  const S = C.state
  const { esc, fmtNum, toast, showModal, closeModal, confirmBox, reloadData, render } = C

  function bindContent(html) {
    document.getElementById('content').innerHTML = html
  }
  function helpers() {
    return window.__TCM_HELPERS || {}
  }
  function findHerbByText(txt) {
    const fn = helpers().findHerbByText
    if (typeof fn === 'function') return fn(txt)
    const kw = String(txt || '').trim().toLowerCase()
    if (!kw) return null
    const exact = S.data.herbs.find(h => (h.name || '').toLowerCase() === kw)
    if (exact) return exact
    const cand = S.data.herbs.filter(h => (h.name || '').toLowerCase().includes(kw))
    return cand.length === 1 ? cand[0] : null
  }
  function herbOfItem(it) {
    if (!it) return null
    return S.data.herbs.find(h => h.id == it.herb_id) || S.data.herbs.find(h => h.name === it.herb_name) || null
  }
  function itemUnit(it) {
    const h = herbOfItem(it)
    return (h && h.unit) || it.unit || 'g'
  }
  function compositionText(f) {
    const list = Array.isArray(f.items) ? f.items : []
    if (!list.length) return '-'
    return list.map(it => (it.herb_name || '') + ' ' + fmtNum(it.quantity) + itemUnit(it)).join('、')
  }
  function catIndex(cat) {
    const cats = window.FORMULA_CATEGORIES || []
    const i = cats.indexOf(cat)
    return i < 0 ? 999 : i
  }

  function setJfHint(node, html, cls) {
    if (!node) return
    node.innerHTML = html
    node.className = 'jf-hint' + (cls ? ' ' + cls : '')
  }

  // ==================== 验方管理 ====================
  function renderFormulas() {
    const q = S.filters.formulaQ || ''
    const cat = S.filters.formulaCat || ''
    const cats = window.FORMULA_CATEGORIES || []
    const cnt = (window.JINGFANG && window.JINGFANG.counts()) || { shanghan: 0, fuyang: 0, shifang: 0, total: 0 }
    const libName = cf => (window.JINGFANG && window.JINGFANG.libLabel(cf)) || '经方'
    bindContent(
      '<div class="page-head"><div><div class="title">验方管理</div><div class="desc" id="formulaDesc"></div></div>' +
        '<button class="btn btn-primary" data-act="add">＋ 新建验方</button></div>' +
      '<div class="card card-pad jf-card">' +
        '<div class="jf-card-head"><div><div class="jf-title">经方 · 扶阳 · 时方快速收录</div>' +
          '<div class="hint">直接输入方名（如：桂枝汤、潜阳丹、银翘散、逍遥散），回车或点击「收录到我的验方」，即可加入我的验方数据库。</div></div>' +
          '<button class="btn btn-sm" data-act="library">浏览方剂库（' + cnt.total + ' 首）</button></div>' +
        '<div class="jf-row"><div class="ac-wrap jf-wrap">' +
          '<input class="input ac-input" id="jfName" autocomplete="off" placeholder="输入方名，如：银翘散、逍遥散、六味地黄丸">' +
          '<div class="ac-list" id="jfSuggest"></div></div>' +
          '<button class="btn btn-primary" data-act="jfAdd">收录到我的验方</button></div>' +
        '<div class="jf-hint" id="jfHint">已内置《伤寒论》经方 ' + cnt.shanghan + ' 首、扶阳派常用验方 ' + cnt.fuyang + ' 首、历代经典时方 ' + cnt.shifang + ' 首；已收录的方不会重复添加。</div>' +
      '</div>' +
      '<div class="card card-pad">' +
        '<div class="toolbar"><div class="search"><input class="input" id="fmQ" placeholder="搜索方名 / 功效 / 主治 / 药物" value="' + esc(q) + '"></div>' +
        '<select class="select" id="fmCat"><option value="">全部分类</option>' + cats.map(c => '<option ' + (cat === c ? 'selected' : '') + '>' + c + '</option>').join('') + '</select></div>' +
        '<div id="formulaTableZone"></div>' +
      '</div>'
    )
    const c = document.getElementById('content')
    const jfInput = c.querySelector('#jfName')
    const jfBtn = c.querySelector('[data-act=jfAdd]')
    const jfHint = c.querySelector('#jfHint')
    // 只刷新结果表格，不重建搜索框：避免中文输入法合成被打断
    c.querySelector('#fmQ').oninput = e => { S.filters.formulaQ = e.target.value; updateFormulaTable() }
    c.querySelector('#fmCat').onchange = e => { S.filters.formulaCat = e.target.value; updateFormulaTable() }
    c.querySelector('[data-act=add]').onclick = () => formulaModal(null)
    c.querySelector('[data-act=library]').onclick = () => {
      if (!window.JINGFANG) return
      window.JINGFANG.openLibrary((cf, r) => {
        if (!r || !r.created) return
        setJfHint(jfHint, '已收录' + libName(cf) + '「' + esc(cf.name) + '」到我的验方数据库。', 'ok')
        updateFormulaTable()
      })
    }
    const quick = window.JINGFANG ? window.JINGFANG.bindQuickAdd(jfInput, {
      onBusy: b => { jfBtn.disabled = b; jfBtn.textContent = b ? '收录中…' : '收录到我的验方' },
      onResult: r => {
        if (r.exist) {
          setJfHint(jfHint, '「' + esc(r.cf.name) + '」已在您的验方数据库中，无需重复收录。', 'err')
          toast('该验方已在验方库中', 'err')
          return
        }
        jfInput.value = ''
        setJfHint(jfHint, '已收录' + libName(r.cf) + '「' + esc(r.cf.name) + '」到我的验方数据库（' + (r.formula.items || []).length + ' 味药），可继续输入其他方名。', 'ok')
        toast('已收录「' + r.cf.name + '」', 'ok')
        updateFormulaTable()
      },
      onError: e => {
        setJfHint(jfHint, '收录失败：' + esc((e && e.message) || '请稍后重试'), 'err')
        toast((e && e.message) || '收录失败', 'err')
      },
      onEmpty: () => {
        setJfHint(jfHint, '请输入要收录的方名，如：银翘散、逍遥散、六味地黄丸', 'err')
        toast('请输入方名', 'err')
      },
      onAmbiguous: n => {
        setJfHint(jfHint, '匹配到 ' + n + ' 首方剂，请从下拉列表中选择要收录的方名。')
        toast('请从下拉列表中选择', 'err')
      },
      onNotFound: raw => {
        setJfHint(jfHint, '经方、扶阳验方与历代时方库中未找到「' + esc(raw) + '」，可点击右上角「浏览方剂库」查看全部方剂。', 'err')
        toast('未找到该方剂', 'err')
      }
    }) : null
    jfBtn.onclick = () => quick && quick.submit()
    updateFormulaTable()
  }

  function updateFormulaTable() {
    const zone = document.getElementById('formulaTableZone')
    if (!zone) return
    const all = S.data.formulas || []
    const q = (S.filters.formulaQ || '').trim().toLowerCase()
    const cat = S.filters.formulaCat || ''
    const desc = document.getElementById('formulaDesc')
    if (desc) desc.textContent = '共 ' + all.length + ' 个验方，开方时可添加单个或多个验方进行加减'
    const list = all.filter(f => {
      if (cat && f.category !== cat) return false
      if (!q) return true
      const comp = (Array.isArray(f.items) ? f.items : []).map(it => it.herb_name || '').join(' ')
      const hay = [f.name, f.category, f.source, f.efficacy, f.indications, f.note, comp].join(' ').toLowerCase()
      return hay.includes(q)
    }).sort((a, b) => catIndex(a.category) - catIndex(b.category) || (a.name || '').localeCompare(b.name || '', 'zh'))

    zone.innerHTML =
      (list.length ? '<div class="table-wrap"><table class="tbl"><thead><tr><th>方名</th><th>分类</th><th>出处</th><th>功效</th><th>主治</th><th>组成</th><th>操作</th></tr></thead><tbody>' +
        list.map(f => '<tr>' +
          '<td><b>' + esc(f.name) + '</b></td>' +
          '<td>' + (f.category ? '<span class="tag tag-blue">' + esc(f.category) + '</span>' : '-') + '</td>' +
          '<td>' + esc(f.source || '-') + '</td>' +
          '<td class="formula-wrap">' + esc(f.efficacy || '-') + '</td>' +
          '<td class="formula-wrap">' + esc(f.indications || '-') + '</td>' +
          '<td class="formula-comp">' + esc(compositionText(f)) + '</td>' +
          '<td><div class="row-actions"><button class="btn btn-sm" data-edit="' + f.id + '">编辑</button><button class="btn btn-sm btn-danger" data-del="' + f.id + '">删除</button></div></td>' +
        '</tr>').join('') +
        '</tbody></table></div>' : '<div class="empty"><div class="ico">典</div>' + (all.length ? '没有符合条件的验方' : '暂未录入验方，点击右上角新建验方，录入临床常用方剂') + '</div>')
    zone.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => formulaModal(S.data.formulas.find(f => f.id == b.dataset.edit)))
    zone.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      const f = S.data.formulas.find(x => x.id == b.dataset.del)
      confirmBox('删除验方', '确定删除验方「' + f.name + '」？已开具的历史处方不受影响。', async () => {
        try { await API.remove(API.T.formulas, f.id); toast('已删除', 'ok'); await reloadData(); render() }
        catch (e) { toast(e.message, 'err') }
      })
    })
  }

  function formulaModal(f) {
    const isEdit = !!f
    const items = isEdit && Array.isArray(f.items) && f.items.length
      ? f.items.map(it => ({
          key: C.uid(), herb_id: it.herb_id != null ? it.herb_id : '', typed: it.herb_name || '',
          quantity: it.quantity != null ? it.quantity : '', decoction: it.decoction || '常规'
        }))
      : [{ key: C.uid(), herb_id: '', typed: '', quantity: '', decoction: '常规' }]
    const cats = window.FORMULA_CATEGORIES || []
    const m = showModal(
      '<div class="modal-head"><h3>' + (isEdit ? '编辑验方' : '新建验方') + '</h3><button class="x" data-act="close">×</button></div>' +
      '<div class="modal-body">' +
        '<div class="field-row"><div class="field"><label class="req">方名</label><input class="input" id="fmName" placeholder="如：麻黄汤" value="' + esc(isEdit ? f.name : '') + '"></div>' +
        '<div class="field"><label>分类</label><select class="select" id="fmCat2"><option value="">请选择</option>' + cats.map(c => '<option ' + (isEdit && f.category === c ? 'selected' : '') + '>' + c + '</option>').join('') + '</select></div></div>' +
        '<div class="field-row"><div class="field"><label>出处</label><input class="input" id="fmSource" placeholder="如：《伤寒论》" value="' + esc(isEdit ? f.source : '') + '"></div>' +
        '<div class="field"><label>功效</label><input class="input" id="fmEfficacy" placeholder="如：发汗解表，宣肺平喘" value="' + esc(isEdit ? f.efficacy : '') + '"></div></div>' +
        '<div class="field"><label>主治 / 适用证</label><textarea class="textarea" id="fmIndications" style="min-height:62px" placeholder="如：外感风寒表实证。恶寒发热，头身疼痛，无汗而喘…">' + esc(isEdit ? f.indications : '') + '</textarea></div>' +
        '<div class="field"><label>备注</label><input class="input" id="fmNote" placeholder="选填，如加减运用要点" value="' + esc(isEdit ? f.note : '') + '"></div>' +
        '<div class="page-head" style="margin:6px 0 8px"><div class="title" style="font-size:14px">验方组成（每剂剂量）</div><button class="btn btn-sm" data-act="addrow">＋ 添加药物</button></div>' +
        '<table class="rx-items" id="fmTable"><thead><tr><th style="width:40%">药材</th><th style="width:18%">剂量</th><th style="width:26%">煎服要求</th><th></th></tr></thead><tbody></tbody></table>' +
        '<div class="hint" style="margin-top:8px">药材从药品库中搜索选择；开方添加验方后仍可自由加减剂量或删减药味。</div>' +
      '</div>' +
      '<div class="modal-foot"><span class="hint" id="fmCount" style="margin-right:auto"></span><button class="btn" data-act="close">取消</button><button class="btn btn-primary" data-act="save">' + (isEdit ? '保存修改' : '保存验方') + '</button></div>',
      { cls: 'wide' }
    )
    const tbody = m.querySelector('#fmTable tbody')

    function updateCount() {
      const n = items.filter(i => (i.herb_id || (i.typed || '').trim()) && Number(i.quantity) > 0).length
      const el = m.querySelector('#fmCount')
      if (el) el.textContent = '共 ' + n + ' 味药'
    }
    function drawRows() {
      tbody.innerHTML = items.map(it => {
        const h0 = S.data.herbs.find(x => x.id == it.herb_id)
        const disp = it.typed != null ? it.typed : (h0 ? h0.name : '')
        return '<tr data-row="' + it.key + '">' +
          '<td><div class="ac-wrap"><input class="fm-herb input ac-input" autocomplete="off" placeholder="输入药名搜索" value="' + esc(disp) + '"><div class="ac-list"></div></div></td>' +
          '<td><input class="fm-qty num" type="number" step="0.01" min="0" placeholder="剂量" value="' + esc(it.quantity) + '"></td>' +
          '<td><select class="fm-dec">' + window.DECOCTIONS.map(d => '<option ' + (it.decoction === d ? 'selected' : '') + '>' + d + '</option>').join('') + '</select></td>' +
          '<td><button class="btn btn-sm btn-danger" data-remove="' + it.key + '">×</button></td></tr>'
      }).join('')
      tbody.querySelectorAll('tr').forEach((tr, i) => {
        const it = items[i]
        const bind = helpers().bindHerbPicker
        if (typeof bind === 'function') {
          bind(tr.querySelector('.fm-herb'), it, h => {
            tr.querySelector('.fm-herb').value = h.name
            if (!Number(it.quantity)) {
              const mm = String(h.note || '').match(/常用剂量\s*(\d+(?:\.\d+)?)/)
              if (mm) { it.quantity = mm[1]; tr.querySelector('.fm-qty').value = it.quantity }
            }
            updateCount()
          })
        }
        tr.querySelector('.fm-qty').oninput = e => { it.quantity = e.target.value; updateCount() }
        tr.querySelector('.fm-dec').onchange = e => { it.decoction = e.target.value }
        tr.querySelector('[data-remove]').onclick = () => {
          if (items.length === 1) return toast('至少保留一行', 'err')
          items.splice(i, 1); drawRows()
        }
      })
      updateCount()
    }
    drawRows()

    m.querySelector('[data-act=addrow]').onclick = () => {
      items.push({ key: C.uid(), herb_id: '', typed: '', quantity: '', decoction: '常规' }); drawRows()
    }
    m.querySelectorAll('[data-act=close]').forEach(b => b.onclick = closeModal)
    m.querySelector('[data-act=save]').onclick = async () => {
      const name = m.querySelector('#fmName').value.trim()
      if (!name) return toast('请输入方名', 'err')
      // 解析并校验药材行，同时合并重复药材（剂量相加）
      const merged = new Map()
      for (const it of items) {
        const typed = (it.typed || '').trim()
        if (!it.herb_id && !typed) {
          if (Number(it.quantity) > 0) return toast('请先选择药材', 'err')
          continue
        }
        let h = it.herb_id ? S.data.herbs.find(x => x.id == it.herb_id) : null
        if (!h) h = findHerbByText(typed)
        if (!h) return toast('未找到药材「' + (typed || '') + '」，请从下拉列表选择', 'err')
        const qty = Number(it.quantity)
        if (!(qty > 0)) return toast('请填写「' + h.name + '」的剂量', 'err')
        const key = String(h.id)
        if (merged.has(key)) {
          merged.get(key).quantity += qty
        } else {
          merged.set(key, {
            herb_id: h.id,
            herb_name: h.name,
            quantity: qty,
            decoction: it.decoction || '常规'
          })
        }
      }
      const resultItems = Array.from(merged.values())
      if (!resultItems.length) return toast('请至少添加一味有效药材', 'err')
      const row = {
        name,
        category: m.querySelector('#fmCat2').value,
        source: m.querySelector('#fmSource').value.trim(),
        efficacy: m.querySelector('#fmEfficacy').value.trim(),
        indications: m.querySelector('#fmIndications').value.trim(),
        note: m.querySelector('#fmNote').value.trim(),
        items: resultItems
      }
      const btn = m.querySelector('[data-act=save]'); btn.disabled = true; btn.textContent = '保存中…'
      try {
        if (isEdit) await API.update(API.T.formulas, f.id, row)
        else await API.insert(API.T.formulas, row)
        closeModal(); toast(isEdit ? '验方已更新' : '验方已保存', 'ok'); await reloadData(); render()
      } catch (e) { toast(e.message, 'err'); btn.disabled = false; btn.textContent = isEdit ? '保存修改' : '保存验方' }
    }
  }

  window.__PAGES3 = { renderFormulas }
})()

/* 扉页 · R4 应用菜单原型交互（离线、零依赖）
 * 菜单数据逐字来自 apps/desktop/src/shared/app-menu.ts 的 createAppMenuModel（Windows 列，state：
 * focusMode=false, typewriterMode=false, sourceMode=false, fullscreen=false）。
 * 快捷键列只放「面板可见、且非 Electron role 默认」的键位；与代码一致。
 */
(function (global) {
  'use strict'

  var ICON_BOOK =
    '<svg class="am__logo" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect width="64" height="64" rx="14" fill="#1f3d7a"/><path d="M18 14h24a2 2 0 0 1 2 2v32H20a2 2 0 0 1-2-2Z" fill="#fafafa"/><path d="M42 14h6v17l-3-2-3 2Z" fill="#d64545"/></svg>'
  var ICON_LOGO_16 =
    '<svg class="am__logo" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect width="64" height="64" rx="14" fill="#1f3d7a"/><path d="M18 14h24a2 2 0 0 1 2 2v32H20a2 2 0 0 1-2-2Z" fill="#fafafa"/><path d="M42 14h6v17l-3-2-3 2Z" fill="#d64545"/></svg>'
  var ICON_LOGO_20 =
    '<svg class="am__panel-logo" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect width="64" height="64" rx="14" fill="#1f3d7a"/><path d="M18 14h24a2 2 0 0 1 2 2v32H20a2 2 0 0 1-2-2Z" fill="#fafafa"/><path d="M42 14h6v17l-3-2-3 2Z" fill="#d64545"/></svg>'

  /* 16px 线性图标（viewBox 16，描边 1.6 round，与 command-icons.tsx 同口径） */
  function ic(paths) {
    return (
      '<svg class="am__ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
      paths +
      '</svg>'
    )
  }
  var I = {
    open: ic('<path d="M4 3h5v3h3v7H4Z"/><path d="M9 3v3h3"/>'),
    save: ic('<path d="M3 2.5h7l3 3v8H3Z"/><path d="M6 2.5v3h4v-3"/><rect x="6" y="8.5" width="4" height="3.5" rx="0.6"/>'),
    saveAs: ic('<path d="M3 2.5h7l3 3v8H3Z"/><path d="M6 2.5v3h4v-3"/><path d="M8 8v4M6 10h4"/>'),
    exportHtml: ic('<path d="M4 2.5h5l3 3v8H4Z"/><path d="M9 2.5v3h3"/><path d="M6 9.5h4"/>'),
    exportPdf: ic('<path d="M4 2.5h5l3 3v8H4Z"/><path d="M9 2.5v3h3"/><path d="M6 9.5h2.5"/>'),
    settings: ic('<circle cx="8" cy="8" r="2"/><path d="M7.14 1.61A6.45 6.45 0 0 1 8.86 1.61L8.73 3.41A4.65 4.65 0 0 1 10.73 4.24L11.91 2.87A6.45 6.45 0 0 1 13.13 4.09L11.76 5.27A4.65 4.65 0 0 1 12.59 7.27L14.39 7.14A6.45 6.45 0 0 1 14.39 8.86L12.59 8.73A4.65 4.65 0 0 1 11.76 10.73L13.13 11.91A6.45 6.45 0 0 1 11.91 13.13L10.73 11.76A4.65 4.65 0 0 1 8.73 12.59L8.86 14.39A6.45 6.45 0 0 1 7.14 14.39L7.27 12.59A4.65 4.65 0 0 1 5.27 11.76L4.09 13.13A6.45 6.45 0 0 1 2.87 11.91L4.24 10.73A4.65 4.65 0 0 1 3.41 8.73L1.61 8.86A6.45 6.45 0 0 1 1.61 7.14L3.41 7.27A4.65 4.65 0 0 1 4.24 5.27L2.87 4.09A6.45 6.45 0 0 1 4.09 2.87L5.27 4.24A4.65 4.65 0 0 1 7.27 3.41L7.14 1.61Z"/>'),
    quit: ic('<path d="M6 2.5H3.5v11H6"/><path d="M9.5 5.5 12 8l-2.5 2.5"/><path d="M12 8H6.5"/>'),
    recent: ic('<path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9"/><path d="M2.5 2.5v2.4h2.4"/><path d="M8 4.8V8l2.2 1.3"/>'),
    search: ic('<circle cx="7" cy="7" r="4.2"/><path d="M10.15 10.15 13.2 13.2"/>'),
    focus: ic('<path d="M5.5 2.5h-3v3M10.5 2.5h3v3M5.5 13.5h-3v-3M10.5 13.5h3v-3"/>'),
    typewriter: ic('<path d="M3 4.5h10M3 8h10M3 11.5h6"/><circle cx="12" cy="11.5" r="1.2"/>'),
    fullscreen: ic('<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>'),
    about: ic('<circle cx="8" cy="8" r="5.5"/><path d="M8 7.2v3.4"/><circle cx="8" cy="5.2" r="0.6" fill="currentColor" stroke="none"/>'),
    undo: ic('<path d="M4.5 6.5H10a3 3 0 0 1 0 6H6"/><path d="M6.5 4.5 4.5 6.5l2 2"/>'),
    redo: ic('<path d="M11.5 6.5H6a3 3 0 0 0 0 6h4"/><path d="M9.5 4.5l2 2-2 2"/>'),
    cut: ic('<circle cx="4.5" cy="11.5" r="1.8"/><circle cx="11.5" cy="11.5" r="1.8"/><path d="M5.7 10.3 12 2.5M10.3 10.3 4 2.5"/>'),
    copy: ic('<rect x="5.5" y="5.5" width="8" height="8" rx="1.2"/><path d="M10.5 5.5V3.8A1.3 1.3 0 0 0 9.2 2.5H3.8A1.3 1.3 0 0 0 2.5 3.8v5.4a1.3 1.3 0 0 0 1.3 1.3h1.7"/>'),
    paste: ic('<rect x="3" y="4.5" width="10" height="9" rx="1.2"/><path d="M6 4.5a2 2 0 0 1 4 0"/><path d="M6 8.5h4M6 11h3"/>'),
    selectAll: ic('<rect x="2.5" y="2.5" width="11" height="11" rx="1.5" stroke-dasharray="2.4 2.2"/>'),
    zoomIn: ic('<circle cx="7" cy="7" r="4.2"/><path d="M10.15 10.15 13.2 13.2"/><path d="M7 5.2v3.6M5.2 7h3.6"/>'),
    zoomOut: ic('<circle cx="7" cy="7" r="4.2"/><path d="M10.15 10.15 13.2 13.2"/><path d="M5.2 7h3.6"/>'),
    view: ic('<rect x="2.5" y="3" width="11" height="10" rx="2"/><path d="M2.5 6.5h11"/>'),
    check: ic('<path d="M3 8.5 6.5 12 13 4.5"/>'),
    kebab: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="3.4" cy="8" r="1.4" fill="currentColor"/><circle cx="8" cy="8" r="1.4" fill="currentColor"/><circle cx="12.6" cy="8" r="1.4" fill="currentColor"/></svg>',
    caret: '<svg class="am__caret" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 4.5 6 7.5 9 4.5"/></svg>',
    palette: ic('<path d="M8 2.5 9.9 6.1 14 6.7l-3 2.9.7 4.1L8 11.8l-3.7 1.9.7-4.1-3-2.9 4.1-.6Z"/>'),
  }

  var RECENT = [
    { label: '项目首页.md', path: 'C:\\Users\\feng\\Documents\\feiye\\项目首页.md' },
    { label: '需求评审-2026-12-24.md', path: 'D:\\Notes\\需求评审-2026-12-24.md' },
    { label: 'release-notes.md', path: 'C:\\Users\\feng\\feiye-rs\\docs\\guides\\release-notes.md' },
    { label: '周报-第51周.md', path: 'D:\\Notes\\周报-第51周.md' },
  ]

  /* 与 createAppMenuModel（win + 默认 state）逐项对齐：文件 5 命令 + 最近 + 设置 + 退出；编辑 6；视图 9（含 3 勾选 + 全屏）；帮助 1。 */
  var GROUPS = [
    {
      id: 'file',
      label: '文件',
      entries: [
        { kind: 'cmd', id: 'file.open', label: '打开…', accel: 'Ctrl+O', icon: 'open' },
        { kind: 'cmd', id: 'file.save', label: '保存', accel: 'Ctrl+S', icon: 'save' },
        { kind: 'cmd', id: 'file.save-as', label: '另存为…', accel: 'Ctrl+Shift+S', icon: 'saveAs' },
        { kind: 'cmd', id: 'file.export-html', label: '导出 HTML…', accel: 'Ctrl+Shift+E', icon: 'exportHtml' },
        { kind: 'cmd', id: 'file.export-pdf', label: '导出 PDF…', accel: 'Ctrl+Shift+P', icon: 'exportPdf' },
        { kind: 'sep' },
        { kind: 'recent' },
        { kind: 'cmd', id: 'file.settings', label: '设置…', icon: 'settings' },
        { kind: 'sep' },
        { kind: 'cmd', id: 'file.quit', label: '退出', icon: 'quit' },
      ],
    },
    {
      id: 'edit',
      label: '编辑',
      entries: [
        { kind: 'cmd', id: 'edit.undo', label: '撤销', icon: 'undo' },
        { kind: 'cmd', id: 'edit.redo', label: '重做', icon: 'redo' },
        { kind: 'sep' },
        { kind: 'cmd', id: 'edit.cut', label: '剪切', icon: 'cut' },
        { kind: 'cmd', id: 'edit.copy', label: '复制', icon: 'copy' },
        { kind: 'cmd', id: 'edit.paste', label: '粘贴', icon: 'paste' },
        { kind: 'sep' },
        { kind: 'cmd', id: 'edit.select-all', label: '全选', icon: 'selectAll' },
        { kind: 'cmd', id: 'edit.search-workspace', label: '搜索工作区…', icon: 'search' },
      ],
    },
    {
      id: 'view',
      label: '视图',
      entries: [
        { kind: 'check', id: 'view.source-mode', label: '源码模式', checked: false, icon: 'palette' },
        { kind: 'check', id: 'view.focus-mode', label: '专注模式', checked: false, accel: 'F8', icon: 'focus' },
        { kind: 'check', id: 'view.typewriter-mode', label: '打字机模式', checked: false, accel: 'F9', icon: 'typewriter' },
        { kind: 'sep' },
        { kind: 'cmd', id: 'view.zoom-in', label: '放大', icon: 'zoomIn' },
        { kind: 'cmd', id: 'view.zoom-out', label: '缩小', icon: 'zoomOut' },
        { kind: 'sep' },
        { kind: 'check', id: 'view.toggle-fullscreen', label: '切换全屏', checked: false, accel: 'F11', icon: 'fullscreen' },
      ],
    },
    {
      id: 'help',
      label: '帮助',
      entries: [{ kind: 'cmd', id: 'help.about', label: '关于 扉页', icon: 'about' }],
    },
  ]

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]
    })
  }

  function toast(msg) {
    var t = document.querySelector('.toast')
    if (!t) {
      t = document.createElement('div')
      t.className = 'toast'
      document.body.appendChild(t)
    }
    t.textContent = msg
    t.classList.add('toast--show')
    clearTimeout(t._h)
    t._h = setTimeout(function () {
      t.classList.remove('toast--show')
    }, 1600)
  }

  /* ---- 面板渲染（P1–P4 共用，DOM 形态对齐 AppMenuBar.tsx） ---- */
  function itemHtml(e, withIcons) {
    if (e.kind === 'sep') return '<div class="am__sep" role="separator"></div>'
    if (e.kind === 'recent') return recentHtml()
    if (e.kind === 'check') {
      return (
        '<button type="button" class="am__item" role="menuitemcheckbox" data-menu-id="' +
        e.id +
        '" aria-checked="' +
        (e.checked ? 'true' : 'false') +
        '">' +
        '<span class="am__check" aria-hidden="true">' +
        (e.checked ? I.check : '') +
        '</span>' +
        '<span class="am__label">' +
        esc(e.label) +
        '</span>' +
        (e.accel ? '<span class="am__accel">' + esc(e.accel) + '</span>' : '') +
        '</button>'
      )
    }
    return (
      '<button type="button" class="am__item" role="menuitem" data-menu-id="' +
      e.id +
      '">' +
      (withIcons ? '<span class="am__ic" aria-hidden="true">' + (I[e.icon] || '') + '</span>' : '') +
      '<span class="am__label">' +
      esc(e.label) +
      '</span>' +
      (e.accel ? '<span class="am__accel">' + esc(e.accel) + '</span>' : '') +
      '</button>'
    )
  }

  function recentHtml() {
    var h =
      '<div class="am__recent" role="group" aria-label="最近打开" data-testid="appmenu-recent">' +
      '<div class="am__recent-label"><span>最近打开</span><span aria-hidden="true">›</span></div>'
    RECENT.forEach(function (r) {
      h +=
        '<button type="button" class="am__item am__recent-item" role="menuitem" data-menu-id="recent.open" data-recent-path="' +
        esc(r.path) +
        '" title="' +
        esc(r.path) +
        '"><span class="am__label-wrap"><span class="am__label">' +
        esc(r.label) +
        '</span><span class="am__recent-path">' +
        esc(r.path) +
        '</span></span></button>'
    })
    h +=
      '<button type="button" class="am__item" role="menuitem" data-menu-id="recent.clear"><span class="am__label" style="color:var(--md-fg-muted)">清空最近打开</span></button>' +
      '</div>'
    return h
  }

  function panelHtml(opts) {
    var withIcons = opts.icons !== false
    var withHead = opts.head !== false
    var withFoot = opts.foot !== false
    var h = '<div class="am__panel" role="menu" aria-label="应用菜单" data-testid="appmenu-panel">'
    if (withHead) {
      h +=
        '<div class="am__panel-head">' +
        ICON_LOGO_20 +
        '<span class="am__panel-name">扉页</span><span class="am__panel-sub">应用菜单</span></div>'
    }
    h += '<div class="am__panel-scroll">'
    GROUPS.forEach(function (g) {
      h += '<div class="am__group" role="group" aria-labelledby="am-g-' + g.id + '">'
      h += '<div class="am__group-label" id="am-g-' + g.id + '">' + esc(g.label) + '</div>'
      g.entries.forEach(function (e) {
        h += itemHtml(e, withIcons)
      })
      h += '</div>'
    })
    h += '</div>'
    if (withFoot) {
      h += '<div class="am__foot"><span><kbd>Alt</kbd> 打开菜单</span><span><kbd>Esc</kbd> 关闭</span></div>'
    }
    h += '</div>'
    return h
  }

  function panelEl(root) {
    return root.querySelector('.am__panel')
  }

  function focusables(el) {
    return Array.prototype.slice.call(
      el.querySelectorAll('[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)')
    )
  }

  function resetFocus(root) {
    var items = focusables(panelEl(root) || root)
    if (items[0]) items[0].focus()
  }

  /* 给触发钮接线：点开/关；面板内方向键/Home/End/Esc/Tab/方向键走位；外点关闭。 */
  function wire(rootv, trigger, opts) {
    var open = false
    var panel = null

    function close(restoreFocus) {
      if (!open) return
      open = false
      trigger.setAttribute('aria-expanded', 'false')
      if (panel) {
        panel.remove()
        panel = null
      }
      document.removeEventListener('pointerdown', onPointer, true)
      if (restoreFocus) {
        var ed = document.querySelector('.doc__inner')
        if (ed) ed.setAttribute('tabindex', '-1'), ed.focus()
      }
    }

    function onPointer(ev) {
      var t = ev.target
      if (panel && panel.contains(t)) return
      if (trigger.contains(t)) return
      close(false)
    }

    function show() {
      if (open) return
      open = true
      trigger.setAttribute('aria-expanded', 'true')
      panel = document.createElement('div')
      panel.innerHTML = ''
      var tmp = document.createElement('div')
      tmp.innerHTML = panelHtml(opts)
      panel = tmp.firstElementChild
      var host = opts.host || trigger.parentElement
      ;(host || trigger.parentElement).appendChild(panel)
      document.addEventListener('pointerdown', onPointer, true)
      resetFocus(tmp)
      panel.addEventListener('keydown', onPanelKey)
      panel.addEventListener('click', function (ev) {
        var item = ev.target.closest('[data-menu-id]')
        if (!item) return
        if (item.getAttribute('role') === 'menuitemcheckbox') {
          var next = item.getAttribute('aria-checked') !== 'true'
          item.setAttribute('aria-checked', next ? 'true' : 'false')
          var ck = item.querySelector('.am__check')
          if (ck) ck.innerHTML = next ? I.check : ''
          toast(item.querySelector('.am__label').textContent + (next ? '：开' : '：关'))
          return
        }
        var id = item.getAttribute('data-menu-id')
        if (id === 'recent.open') {
          toast('打开最近：' + item.getAttribute('data-recent-path'))
        } else {
          toast('执行：' + item.querySelector('.am__label').textContent)
        }
        close(true)
      })
    }

    function onPanelKey(ev) {
      var items = focusables(panel)
      if (!items.length) return
      var idx = items.indexOf(document.activeElement)
      function at(n) {
        var el = items[(n + items.length) % items.length]
        if (el) el.focus()
      }
      switch (ev.key) {
        case 'ArrowDown':
          ev.preventDefault()
          at(idx + 1)
          return
        case 'ArrowUp':
          ev.preventDefault()
          at(idx <= 0 ? items.length - 1 : idx - 1)
          return
        case 'Home':
          ev.preventDefault()
          at(0)
          return
        case 'End':
          ev.preventDefault()
          at(items.length - 1)
          return
        case 'Escape':
        case 'Tab':
          ev.preventDefault()
          ev.stopPropagation()
          close(true)
          return
      }
    }

    trigger.addEventListener('click', function () {
      if (open) close(true)
      else show()
    })
    trigger.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowDown' || ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault()
        show()
      }
    })

    return { show: show, close: close, isOpen: function () { return open } }
  }

  /* Alt 唤出（关态键起键落各一次、按过别的键即脏；简化版与 AppMenuBar 同语义） */
  function bindAlt(root, api, trigger) {
    var pending = false
    var dirty = false
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Alt') {
        if (pending) dirty = true
        return
      }
      if (ev.repeat) return
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey) {
        dirty = true
        return
      }
      ev.preventDefault()
      if (api.isOpen()) pending = true
      else {
        pending = true
        dirty = false
      }
    })
    document.addEventListener('keyup', function (ev) {
      if (ev.key !== 'Alt') return
      var ok = pending && !dirty && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey
      pending = false
      dirty = false
      if (!ok) return
      ev.preventDefault()
      if (api.isOpen()) api.close(true)
      else if (trigger) {
        api.show()
      } else if (root._paletteOpen) {
        root._paletteOpen()
      }
    })
    window.addEventListener('blur', function () {
      pending = false
      dirty = false
    })
  }

  /* 主题切换（亮/暗）——原型页按钮，非产品 UI */
  function bindTheme() {
    var btn = document.getElementById('theme-toggle')
    if (!btn) return
    var saved = null
    try {
      saved = localStorage.getItem('feiye-am-theme')
    } catch (e) {}
    if (saved === 'dark') document.documentElement.setAttribute('data-theme', 'dark')
    btn.addEventListener('click', function () {
      var dark = document.documentElement.getAttribute('data-theme') === 'dark'
      if (dark) document.documentElement.removeAttribute('data-theme')
      else document.documentElement.setAttribute('data-theme', 'dark')
      try {
        localStorage.setItem('feiye-am-theme', dark ? 'light' : 'dark')
      } catch (e) {}
      btn.textContent = dark ? '暗色' : '亮色'
    })
    btn.textContent = document.documentElement.getAttribute('data-theme') === 'dark' ? '亮色' : '暗色'
  }

  /* ================= P5：命令面板式应用菜单 ================= */
  function flatCommands() {
    var out = []
    GROUPS.forEach(function (g) {
      g.entries.forEach(function (e) {
        if (e.kind === 'cmd' || e.kind === 'check') out.push({ group: g.label, e: e })
      })
    })
    return out
  }

  function wirePalette(root, opts) {
    opts = opts || {}
    var scrim = root.querySelector('.palette-scrim')
    var panel = root.querySelector('.palette')
    var input = root.querySelector('.palette__input')
    var list = root.querySelector('.palette__list')
    var trigger = root.querySelector('[data-palette-trigger]')
    if (!scrim || !panel) return
    var open = false
    var all = flatCommands()
    var selected = 0
    var visible = []

    function render() {
      var q = (input.value || '').trim().toLowerCase()
      var h = ''
      visible = []
      var lastGroup = null
      // 最近打开：q 为空时作为文档组置于最前（与 Ctrl+P 快速打开「没打字时先列最近」口径一致）
      if (!q) {
        h += '<div class="palette__group-label">文件 · 最近打开</div>'
        RECENT.forEach(function (r) {
          visible.push({ type: 'recent', r: r })
          h +=
            '<button type="button" class="palette__item palette__item--recent" role="menuitem" data-kind="recent" data-path="' +
            esc(r.path) +
            '"><span class="am__ic" aria-hidden="true">' +
            I.recent +
            '</span><span class="am__label-wrap"><span class="am__label">' +
            esc(r.label) +
            '</span><span class="am__recent-path">' +
            esc(r.path) +
            '</span></span></button>'
        })
      }
      all.forEach(function (c) {
        var text = (c.e.label + ' ' + c.group + ' ' + c.e.id).toLowerCase()
        if (q && text.indexOf(q) === -1) return
        if (c.group !== lastGroup) {
          h += '<div class="palette__group-label">' + esc(c.group) + '</div>'
          lastGroup = c.group
        }
        visible.push({ type: 'cmd', c: c })
        var isCheck = c.e.kind === 'check'
        h +=
          '<button type="button" class="palette__item" role="' +
          (isCheck ? 'menuitemcheckbox' : 'menuitem') +
          '" data-id="' +
          c.e.id +
          '"' +
          (isCheck ? ' aria-checked="' + (c.e.checked ? 'true' : 'false') + '"' : '') +
          '>' +
          (isCheck
            ? '<span class="am__check" aria-hidden="true">' + (c.e.checked ? I.check : '') + '</span>'
            : '<span class="am__ic" aria-hidden="true">' + (I[c.e.icon] || '') + '</span>') +
          '<span class="am__label">' +
          esc(c.e.label) +
          '</span>' +
          (c.e.accel ? '<span class="am__accel">' + esc(c.e.accel) + '</span>' : '') +
          '</button>'
      })
      if (!visible.length) h += '<div class="palette__empty">没有匹配「' + esc(q) + '」的菜单项</div>'
      list.innerHTML = h
      selected = visible.length ? 0 : -1
      paint()
    }

    function items() {
      return Array.prototype.slice.call(list.querySelectorAll('.palette__item'))
    }

    function paint() {
      var els = items()
      els.forEach(function (el, i) {
        el.classList.toggle('palette__item--active', i === selected)
        if (i === selected) el.scrollIntoView({ block: 'nearest' })
      })
    }

    function show() {
      if (open) return
      open = true
      root._paletteOpen = show
      scrim.classList.add('palette-scrim--open')
      panel.hidden = false
      input.value = ''
      render()
      input.focus()
    }

    function close(restoreFocus) {
      if (!open) return
      open = false
      root._paletteOpen = null
      scrim.classList.remove('palette-scrim--open')
      panel.hidden = true
      if (restoreFocus) {
        var ed = document.querySelector('.doc__inner')
        if (ed) ed.focus()
      }
    }

    function runItem(el) {
      if (!el) return
      if (el.getAttribute('data-kind') === 'recent') {
        toast('打开最近：' + el.getAttribute('data-path'))
        close(true)
        return
      }
      if (el.getAttribute('role') === 'menuitemcheckbox') {
        var next = el.getAttribute('aria-checked') !== 'true'
        el.setAttribute('aria-checked', next ? 'true' : 'false')
        var ck = el.querySelector('.am__check')
        if (ck) ck.innerHTML = next ? I.check : ''
        toast(el.querySelector('.am__label').textContent + (next ? '：开' : '：关'))
        // 勾选态保持面板打开，可连续切换（与 Ctrl+P 快速打开的可重复操作一致）
        return
      }
      toast('执行：' + el.querySelector('.am__label').textContent)
      close(true)
    }

    if (trigger) {
      trigger.addEventListener('click', function () {
        if (open) close(true)
        else show()
      })
    }
    scrim.addEventListener('click', function () {
      close(true)
    })
    input.addEventListener('input', render)
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowDown') {
        ev.preventDefault()
        if (visible.length) {
          selected = (selected + 1) % visible.length
          paint()
        }
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault()
        if (visible.length) {
          selected = (selected - 1 + visible.length) % visible.length
          paint()
        }
      } else if (ev.key === 'Enter') {
        ev.preventDefault()
        var el = items()[selected]
        if (el) runItem(el)
      } else if (ev.key === 'Escape' || ev.key === 'Tab') {
        ev.preventDefault()
        close(true)
      }
    })
    list.addEventListener('click', function (ev) {
      var el = ev.target.closest('.palette__item')
      if (el) runItem(el)
    })
    document.addEventListener('keydown', function (ev) {
      if (!(ev.ctrlKey || ev.metaKey) || ev.shiftKey || ev.altKey) return
      if (ev.key.toLowerCase() === 'k') {
        ev.preventDefault()
        if (open) close(true)
        else show()
      }
    })
    // Alt 唤出也落到这个面板（root._paletteOpen 由 bindAlt 调）
    bindAlt(root, { show: show, close: close, isOpen: function () { return open } }, null)
  }

  global.AppMenuProto = {
    ICON_BOOK: ICON_BOOK,
    ICON_LOGO_16: ICON_LOGO_16,
    RECENT: RECENT,
    GROUPS: GROUPS,
    I: I,
    esc: esc,
    toast: toast,
    panelHtml: panelHtml,
    wire: wire,
    wirePalette: wirePalette,
    bindAlt: bindAlt,
    bindTheme: bindTheme,
  }
})(window)

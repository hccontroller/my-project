/**
 * 应用启动与模块路由
 * 侧边栏根据 OA.modules 注册表自动生成；未来新增模块只需引入对应脚本即可出现在导航中。
 */
(function (global) {
  'use strict';
  const OA = global.OA;

  function buildNav() {
    const nav = OA.$('#module-nav');
    const itemsHtml = OA.modules.map(function (mod, i) {
      return '<button class="nav-item' + (i === 0 ? ' active' : '') + '" data-module="' + mod.id + '">' +
        '<span class="nav-icon">' + mod.icon + '</span>' +
        '<span class="nav-label">' + OA.esc(mod.name) + '</span>' +
        '</button>';
    }).join('');
    nav.innerHTML = '<div class="nav-section-title">功能模块</div>' + itemsHtml;

    OA.$$('.nav-item', nav).forEach(function (item) {
      item.addEventListener('click', function () {
        OA.$$('.nav-item', nav).forEach(function (n) { n.classList.remove('active'); });
        item.classList.add('active');
        openModule(item.dataset.module);
        OA.$('#sidebar').classList.remove('open');
        OA.$('#overlay').classList.remove('show');
      });
    });
  }

  function openModule(id) {
    const mod = OA.modules.find(function (m) { return m.id === id; });
    if (!mod) return;
    OA.$('#topbar-title').textContent = mod.name;
    const content = OA.$('#content');
    content.innerHTML = mod.render();
    content.scrollTop = 0;
    if (typeof mod.mount === 'function') mod.mount(content);
  }

  function init() {
    buildNav();
    // 默认打开第一个模块
    if (OA.modules.length) openModule(OA.modules[0].id);

    // 移动端菜单
    OA.$('#menu-toggle').addEventListener('click', function () {
      OA.$('#sidebar').classList.add('open');
      OA.$('#overlay').classList.add('show');
    });
    OA.$('#overlay').addEventListener('click', function () {
      OA.$('#sidebar').classList.remove('open');
      OA.$('#overlay').classList.remove('show');
      OA.$$('.modal.show').forEach(function (m) { OA.closeModal(m); });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);

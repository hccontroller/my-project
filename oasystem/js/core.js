/**
 * 核心工具层：模块注册表 + 通用 UI / 数据辅助函数
 * 新增功能模块时，只需在 js/modules/ 下新建文件并调用 OA.registerModule()
 */
(function (global) {
  'use strict';

  const OA = global.OA = global.OA || {};

  /* ---------- 模块注册表 ---------- */
  OA.modules = [];
  OA.registerModule = function (mod) {
    OA.modules.push(mod);
  };

  /* ---------- DOM 辅助 ---------- */
  OA.$ = function (selector, root) {
    return (root || document).querySelector(selector);
  };
  OA.$$ = function (selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  };
  OA.esc = function (value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  /* ---------- 格式化 ---------- */
  OA.money = function (value) {
    const n = Number(value || 0);
    return '¥' + n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };
  OA.num = function (value) {
    const n = Number(value || 0);
    return n.toLocaleString('zh-CN', { maximumFractionDigits: 4 });
  };
  OA.today = function () {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  };

  /* ---------- 提示 ---------- */
  OA.toast = function (message, type) {
    const wrap = OA.$('#toast-wrap');
    if (!wrap) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (type || 'success');
    el.textContent = message;
    wrap.appendChild(el);
    setTimeout(function () {
      el.classList.add('hide');
      setTimeout(function () { el.remove(); }, 300);
    }, 2800);
  };

  /* ---------- 数据库辅助 ---------- */
  OA.unwrap = function (res) {
    if (res && res.error) throw res.error;
    return res ? res.data : null;
  };
  /** 友好的错误信息 */
  OA.dbError = function (error) {
    if (!error) return '未知错误';
    if (error.code === '42501') return '没有权限执行该操作，请检查访问设置。';
    if (error.code === '42P01') return '数据表不存在，请联系管理员初始化。';
    if (error.code === '23505') return '记录已存在（客户名称与型号组合不可重复）。';
    return error.message || '操作失败，请稍后重试。';
  };

  /* ---------- 弹窗 ---------- */
  OA.openModal = function (modalEl) {
    const overlay = OA.$('#overlay');
    modalEl.classList.add('show');
    if (overlay) overlay.classList.add('show');
  };
  OA.closeModal = function (modalEl) {
    modalEl.classList.remove('show');
    const overlay = OA.$('#overlay');
    if (overlay && !OA.$$('.modal.show').length) overlay.classList.remove('show');
  };
  OA.bindModalClose = function (modalEl) {
    OA.$$('[data-close]', modalEl).forEach(function (btn) {
      btn.addEventListener('click', function () { OA.closeModal(modalEl); });
    });
  };
})(window);

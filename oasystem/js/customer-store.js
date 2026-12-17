/**
 * 统一客户档案数据服务（销售 / 合同 / 报表 / 客户管理共用）
 * 封装 customers 表的读写与内存缓存，避免各模块各自维护一份客户数据。
 * 依赖：config.js(cloud) + core.js(OA)，须在模块脚本之前引入。
 */
(function (global) {
  'use strict';
  const OA = global.OA = global.OA || {};

  const TABLE = 'customers';
  const FIELDS = ['name', 'contact', 'phone', 'address', 'company', 'tax_no', 'bank', 'account', 'agent', 'fax', 'remark'];

  const store = {
    cache: [],          // 当前客户列表缓存
    loaded: false,
    listeners: [],      // 数据变更订阅者（fn(list)）

    /** 从云端重新加载全部客户 */
    reload: function () {
      return cloud.database.from(TABLE).select('*').order('name', { ascending: true }).then(function (res) {
        if (res.error) throw res.error;
        store.cache = res.data || [];
        store.loaded = true;
        store._notify();
        return store.cache;
      });
    },

    /** 获取缓存（未加载则触发一次加载，返回 Promise） */
    all: function () {
      if (store.loaded) return Promise.resolve(store.cache.slice());
      return store.reload();
    },

    /** 同步取缓存（未加载返回空数组，用于已确保加载后的渲染） */
    snapshot: function () { return store.cache.slice(); },

    /** 按客户名称查找 */
    find: function (name) {
      return store.cache.find(function (c) { return c.name === name; }) || null;
    },

    /** 所有客户名称（供下拉 / 联想） */
    names: function () {
      return store.cache.map(function (c) { return c.name; }).filter(Boolean).sort();
    },

    /** 新增或编辑客户。data.name 必填。存在则按 name 更新，不存在则插入。 */
    save: function (data) {
      const name = String(data.name || '').trim();
      if (!name) return Promise.reject(new Error('客户名称不能为空'));
      const row = { name: name, updated_at: new Date().toISOString() };
      FIELDS.forEach(function (f) { if (f !== 'name') row[f] = data[f] == null ? '' : String(data[f]).trim(); });
      const existing = store.find(name);
      let query;
      if (existing && existing.id) {
        query = cloud.database.from(TABLE).update(row).eq('id', existing.id);
      } else {
        query = cloud.database.from(TABLE).insert(row);
      }
      return query.select().then(function (res) {
        if (res.error) throw res.error;
        return store.reload();
      });
    },

    /** 删除客户 */
    remove: function (id) {
      return cloud.database.from(TABLE).delete().eq('id', Number(id)).then(function (res) {
        if (res.error) throw res.error;
        return store.reload();
      });
    },

    /** 确保客户存在：发货时若客户名不在档案中则自动建档（只建名称，其余留空） */
    ensure: function (name) {
      name = String(name || '').trim();
      if (!name) return Promise.resolve(null);
      if (store.find(name)) return Promise.resolve(store.find(name));
      return cloud.database.from(TABLE).insert({ name: name, contact: name }).select().then(function (res) {
        if (res.error) throw res.error;
        return store.reload().then(function () { return store.find(name); });
      });
    },

    /** 订阅数据变更，返回取消订阅函数 */
    subscribe: function (fn) {
      store.listeners.push(fn);
      return function () {
        const i = store.listeners.indexOf(fn);
        if (i >= 0) store.listeners.splice(i, 1);
      };
    },
    _notify: function () {
      store.listeners.slice().forEach(function (fn) {
        try { fn(store.cache.slice()); } catch (e) { /* 忽略单个订阅者异常 */ }
      });
    }
  };

  OA.customerDB = store;
})(window);

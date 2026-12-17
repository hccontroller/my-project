/**
 * 云服务公开配置
 * endpoint / publishableKey 来自应用创建时返回的 publicConfig，可随前端代码发布。
 * 注意：不要在此存放任何长期密钥或管理员凭证。
 */
window.OA_CONFIG = {
  endpoint: 'https://oa-system-71584.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_6iQi8S1HYxXp5kGIfJhL6A_FCJDuRQBOcstaIxL25R4gCK3HlgpH9IZ',
  appName: 'OA 管理系统'
};

/** 初始化唯一的云客户端实例，所有模块复用 */
if (typeof WorkBuddyCloud === 'undefined') {
  document.addEventListener('DOMContentLoaded', function () {
    const box = document.createElement('div');
    box.style.cssText = 'max-width:560px;margin:80px auto;padding:24px;border:1px solid #f5c2c4;background:#fff5f5;color:#a12d32;border-radius:12px;font-family:sans-serif;line-height:1.7';
    box.innerHTML = '<strong>云服务组件加载失败</strong><br>未能加载云端 SDK，请检查网络连接后刷新页面。';
    document.body.innerHTML = '';
    document.body.appendChild(box);
  });
  throw new Error('WorkBuddyCloud SDK not loaded');
}

window.cloud = WorkBuddyCloud.createWorkBuddyCloud({
  endpoint: OA_CONFIG.endpoint,
  oauthRelayBaseUrl: OA_CONFIG.oauthRelayBaseUrl,
  publishableKey: OA_CONFIG.publishableKey
});

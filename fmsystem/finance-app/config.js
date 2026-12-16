// 云服务公开配置。将来迁移到其它云平台时，只需替换本文件与 api.js。
window.APP_CONFIG = {
  resourceId: 'wbcs_zpv1coaWqiFPrviZ4JwkEF',
  endpoint: 'https://fin-track.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_rNZPVYNgRskLvhsFqZDcuF_ZF4uY1LJk5cAqHEy58ihozUQMlqQS63a'
}

// 四类资金渠道（统一字典，禁止自由输入）
window.CHANNELS = ['现金', '微信', '淘宝', '对公']
// 五类费用（统一字典）
window.EXPENSE_CATEGORIES = ['主业务成本', '工资成本', '银行成本', '税费成本', '其它成本']
// 主业务成本小类（归档分类）
window.MAIN_SUB_CATEGORIES = ['电子器件', '通信服务费', '快递费用', '餐饮费用', '车辆费用', '其它费用']
// 票款状态
window.MATCH_STATUS = ['齐全', '待补票', '待付款', '待开票', '待收款', '异常']

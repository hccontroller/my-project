/*
 * 中医处方管理系统 - 公开配置与基础字典
 * 云服务公开配置可随静态页面分发；publishableKey 按平台设计不含权限，服务端按 Origin 校验。
 * 迁移到其它后端时只需替换本文件与 api.js。
 */
window.APP_CONFIG = {
  resourceId: 'wbcs_OrMiTneAOkZ1m6a3EWjnCR',
  endpoint: 'https://tcm-prescription-79676.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_c9mvN3ebhAyXN1WcYGbPN4_Z8rVc1V7qg9x2gVnhYEr316t2AGKF5q3'
}

/* 管理员账号：admin 为邮箱别名，云服务账号体系基于邮箱，登录时由 api.js 映射为下方邮箱。
   首次需通过登录页「首次启用管理员」用该邮箱验证码激活并设定密码 admin123。 */
window.ADMIN_CONFIG = {
  alias: 'admin',
  email: 'hccontroller@126.com',
  password: 'admin123'
}

// 性别选项
window.GENDERS = ['男', '女']

// 药品分类（常用中药按功效归类）
window.HERB_CATEGORIES = [
  '解表药', '清热药', '泻下药', '祛风湿药', '化湿药', '利水渗湿药',
  '温里药', '理气药', '消食药', '驱虫药', '止血药', '活血化瘀药',
  '化痰止咳平喘药', '安神药', '平肝息风药', '开窍药', '补虚药',
  '收涩药', '外用药', '其他'
]

// 常用煎煮/服用特殊要求
window.DECOCTIONS = ['常规', '先煎', '后下', '包煎', '另煎', '烊化', '冲服', '泡服', '煎汤代水']

// 剂量单位
window.UNITS = ['g', 'kg', '袋', '盒', '瓶', '帖', '支']

// 验方（常用方剂）分类
window.FORMULA_CATEGORIES = [
  '解表剂', '泻下剂', '和解剂', '清热剂', '祛暑剂', '温里剂', '表里双解剂',
  '补益剂', '固涩剂', '安神剂', '开窍剂', '理气剂', '理血剂', '治风剂',
  '治燥剂', '祛湿剂', '祛痰剂', '消食剂', '驱虫剂', '涌吐剂', '其他'
]

/*
 * 常用中药库：name 药名 / category 功效分类 / specification 规格 / unit 常用单位
 * purchase_price 参考进价(元) / sale_price 参考售价(元) / dose 常用剂量(g)
 * 价格为常见市场参考价，仅作快速录入初始值，入库时可修改。
 */
// 饮片参考单价（2026-12 市场调研）：purchase_price 为饮片市场批发参考价（元/g），sale_price 为诊所零售参考价（约含 120% 加成）；大枣按枚、蜈蚣按条。实际采购以产地、规格、品质及当地行情为准。
window.COMMON_HERBS = [
  // 解表药
  { name: '麻黄', category: '解表药', specification: '饮片', unit: 'g', purchase_price: 0.05, sale_price: 0.12, dose: 6 },
  { name: '桂枝', category: '解表药', specification: '饮片', unit: 'g', purchase_price: 0.02, sale_price: 0.05, dose: 10 },
  { name: '紫苏叶', category: '解表药', specification: '饮片', unit: 'g', purchase_price: 0.07, sale_price: 0.16, dose: 10 },
  { name: '生姜', category: '解表药', specification: '饮片', unit: 'g', purchase_price: 0.012, sale_price: 0.03, dose: 6 },
  { name: '荆芥', category: '解表药', specification: '饮片', unit: 'g', purchase_price: 0.02, sale_price: 0.05, dose: 10 },
  { name: '防风', category: '解表药', specification: '饮片', unit: 'g', purchase_price: 0.06, sale_price: 0.14, dose: 10 },
  { name: '白芷', category: '解表药', specification: '饮片', unit: 'g', purchase_price: 0.03, sale_price: 0.07, dose: 10 },
  { name: '薄荷', category: '解表药', specification: '饮片', unit: 'g', purchase_price: 0.035, sale_price: 0.08, dose: 6 },
  { name: '牛蒡子', category: '解表药', specification: '饮片', unit: 'g', purchase_price: 0.025, sale_price: 0.06, dose: 10 },
  { name: '蝉蜕', category: '解表药', specification: '饮片', unit: 'g', purchase_price: 0.7, sale_price: 1.5, dose: 6 },
  { name: '桑叶', category: '解表药', specification: '饮片', unit: 'g', purchase_price: 0.018, sale_price: 0.045, dose: 10 },
  { name: '菊花', category: '解表药', specification: '饮片', unit: 'g', purchase_price: 0.09, sale_price: 0.2, dose: 10 },
  { name: '柴胡', category: '解表药', specification: '饮片', unit: 'g', purchase_price: 0.12, sale_price: 0.27, dose: 10 },
  { name: '葛根', category: '解表药', specification: '饮片', unit: 'g', purchase_price: 0.035, sale_price: 0.08, dose: 15 },
  { name: '升麻', category: '解表药', specification: '饮片', unit: 'g', purchase_price: 0.14, sale_price: 0.3, dose: 6 },
  // 清热药
  { name: '石膏', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.008, sale_price: 0.02, dose: 30 },
  { name: '知母', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.05, sale_price: 0.12, dose: 10 },
  { name: '黄芩', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.045, sale_price: 0.1, dose: 10 },
  { name: '黄连', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.31, sale_price: 0.68, dose: 5 },
  { name: '黄柏', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.14, sale_price: 0.32, dose: 10 },
  { name: '栀子', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.09, sale_price: 0.2, dose: 10 },
  { name: '夏枯草', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.03, sale_price: 0.07, dose: 15 },
  { name: '芦根', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.02, sale_price: 0.045, dose: 15 },
  { name: '天花粉', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.04, sale_price: 0.09, dose: 10 },
  { name: '生地黄', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.02, sale_price: 0.05, dose: 15 },
  { name: '玄参', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.025, sale_price: 0.06, dose: 10 },
  { name: '牡丹皮', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.1, sale_price: 0.22, dose: 10 },
  { name: '赤芍', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.08, sale_price: 0.18, dose: 10 },
  { name: '金银花', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.09, sale_price: 0.2, dose: 15 },
  { name: '连翘', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.05, sale_price: 0.11, dose: 15 },
  { name: '蒲公英', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.02, sale_price: 0.05, dose: 15 },
  { name: '紫花地丁', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.045, sale_price: 0.1, dose: 15 },
  { name: '鱼腥草', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.03, sale_price: 0.07, dose: 15 },
  { name: '板蓝根', category: '清热药', specification: '饮片', unit: 'g', purchase_price: 0.012, sale_price: 0.03, dose: 15 },
  // 泻下药
  { name: '大黄', category: '泻下药', specification: '饮片', unit: 'g', purchase_price: 0.06, sale_price: 0.14, dose: 10 },
  { name: '芒硝', category: '泻下药', specification: '饮片', unit: 'g', purchase_price: 0.02, sale_price: 0.05, dose: 10 },
  { name: '火麻仁', category: '泻下药', specification: '饮片', unit: 'g', purchase_price: 0.03, sale_price: 0.07, dose: 15 },
  { name: '郁李仁', category: '泻下药', specification: '饮片', unit: 'g', purchase_price: 0.06, sale_price: 0.13, dose: 10 },
  // 祛风湿药
  { name: '独活', category: '祛风湿药', specification: '饮片', unit: 'g', purchase_price: 0.03, sale_price: 0.07, dose: 10 },
  { name: '威灵仙', category: '祛风湿药', specification: '饮片', unit: 'g', purchase_price: 0.06, sale_price: 0.14, dose: 15 },
  { name: '秦艽', category: '祛风湿药', specification: '饮片', unit: 'g', purchase_price: 0.05, sale_price: 0.12, dose: 10 },
  { name: '防己', category: '祛风湿药', specification: '饮片', unit: 'g', purchase_price: 0.11, sale_price: 0.24, dose: 10 },
  { name: '木瓜', category: '祛风湿药', specification: '饮片', unit: 'g', purchase_price: 0.025, sale_price: 0.06, dose: 10 },
  { name: '桑枝', category: '祛风湿药', specification: '饮片', unit: 'g', purchase_price: 0.01, sale_price: 0.025, dose: 15 },
  { name: '杜仲', category: '祛风湿药', specification: '饮片', unit: 'g', purchase_price: 0.03, sale_price: 0.07, dose: 15 },
  { name: '续断', category: '祛风湿药', specification: '饮片', unit: 'g', purchase_price: 0.06, sale_price: 0.14, dose: 15 },
  { name: '五加皮', category: '祛风湿药', specification: '饮片', unit: 'g', purchase_price: 0.05, sale_price: 0.12, dose: 10 },
  // 化湿药
  { name: '苍术', category: '化湿药', specification: '饮片', unit: 'g', purchase_price: 0.13, sale_price: 0.28, dose: 10 },
  { name: '厚朴', category: '化湿药', specification: '饮片', unit: 'g', purchase_price: 0.045, sale_price: 0.1, dose: 10 },
  { name: '藿香', category: '化湿药', specification: '饮片', unit: 'g', purchase_price: 0.035, sale_price: 0.08, dose: 10 },
  { name: '佩兰', category: '化湿药', specification: '饮片', unit: 'g', purchase_price: 0.015, sale_price: 0.04, dose: 10 },
  { name: '砂仁', category: '化湿药', specification: '饮片', unit: 'g', purchase_price: 0.15, sale_price: 0.33, dose: 6 },
  { name: '豆蔻', category: '化湿药', specification: '饮片', unit: 'g', purchase_price: 0.06, sale_price: 0.14, dose: 6 },
  // 利水渗湿药
  { name: '茯苓', category: '利水渗湿药', specification: '饮片', unit: 'g', purchase_price: 0.03, sale_price: 0.07, dose: 15 },
  { name: '薏苡仁', category: '利水渗湿药', specification: '饮片', unit: 'g', purchase_price: 0.014, sale_price: 0.03, dose: 15 },
  { name: '泽泻', category: '利水渗湿药', specification: '饮片', unit: 'g', purchase_price: 0.02, sale_price: 0.05, dose: 10 },
  { name: '车前子', category: '利水渗湿药', specification: '饮片', unit: 'g', purchase_price: 0.025, sale_price: 0.06, dose: 15 },
  { name: '滑石', category: '利水渗湿药', specification: '饮片', unit: 'g', purchase_price: 0.012, sale_price: 0.03, dose: 15 },
  { name: '茵陈', category: '利水渗湿药', specification: '饮片', unit: 'g', purchase_price: 0.025, sale_price: 0.06, dose: 15 },
  { name: '金钱草', category: '利水渗湿药', specification: '饮片', unit: 'g', purchase_price: 0.035, sale_price: 0.08, dose: 15 },
  // 温里药
  { name: '附子', category: '温里药', specification: '饮片', unit: 'g', purchase_price: 0.2, sale_price: 0.44, dose: 10 },
  { name: '干姜', category: '温里药', specification: '饮片', unit: 'g', purchase_price: 0.045, sale_price: 0.1, dose: 6 },
  { name: '肉桂', category: '温里药', specification: '饮片', unit: 'g', purchase_price: 0.05, sale_price: 0.12, dose: 3 },
  { name: '吴茱萸', category: '温里药', specification: '饮片', unit: 'g', purchase_price: 0.13, sale_price: 0.29, dose: 5 },
  { name: '小茴香', category: '温里药', specification: '饮片', unit: 'g', purchase_price: 0.05, sale_price: 0.11, dose: 6 },
  { name: '高良姜', category: '温里药', specification: '饮片', unit: 'g', purchase_price: 0.04, sale_price: 0.09, dose: 6 },
  // 理气药
  { name: '陈皮', category: '理气药', specification: '饮片', unit: 'g', purchase_price: 0.02, sale_price: 0.05, dose: 10 },
  { name: '青皮', category: '理气药', specification: '饮片', unit: 'g', purchase_price: 0.025, sale_price: 0.06, dose: 6 },
  { name: '枳实', category: '理气药', specification: '饮片', unit: 'g', purchase_price: 0.06, sale_price: 0.14, dose: 10 },
  { name: '枳壳', category: '理气药', specification: '饮片', unit: 'g', purchase_price: 0.055, sale_price: 0.13, dose: 10 },
  { name: '木香', category: '理气药', specification: '饮片', unit: 'g', purchase_price: 0.07, sale_price: 0.16, dose: 6 },
  { name: '香附', category: '理气药', specification: '饮片', unit: 'g', purchase_price: 0.035, sale_price: 0.08, dose: 10 },
  { name: '川楝子', category: '理气药', specification: '饮片', unit: 'g', purchase_price: 0.015, sale_price: 0.04, dose: 10 },
  // 消食药
  { name: '山楂', category: '消食药', specification: '饮片', unit: 'g', purchase_price: 0.014, sale_price: 0.03, dose: 15 },
  { name: '神曲', category: '消食药', specification: '饮片', unit: 'g', purchase_price: 0.02, sale_price: 0.05, dose: 15 },
  { name: '麦芽', category: '消食药', specification: '饮片', unit: 'g', purchase_price: 0.012, sale_price: 0.03, dose: 15 },
  { name: '莱菔子', category: '消食药', specification: '饮片', unit: 'g', purchase_price: 0.035, sale_price: 0.08, dose: 10 },
  { name: '鸡内金', category: '消食药', specification: '饮片', unit: 'g', purchase_price: 0.04, sale_price: 0.09, dose: 10 },
  // 止血药
  { name: '三七', category: '止血药', specification: '饮片', unit: 'g', purchase_price: 0.13, sale_price: 0.3, dose: 6 },
  { name: '茜草', category: '止血药', specification: '饮片', unit: 'g', purchase_price: 0.08, sale_price: 0.18, dose: 10 },
  { name: '白茅根', category: '止血药', specification: '饮片', unit: 'g', purchase_price: 0.015, sale_price: 0.04, dose: 15 },
  { name: '侧柏叶', category: '止血药', specification: '饮片', unit: 'g', purchase_price: 0.012, sale_price: 0.03, dose: 10 },
  { name: '地榆', category: '止血药', specification: '饮片', unit: 'g', purchase_price: 0.02, sale_price: 0.05, dose: 10 },
  { name: '槐花', category: '止血药', specification: '饮片', unit: 'g', purchase_price: 0.045, sale_price: 0.1, dose: 10 },
  { name: '艾叶', category: '止血药', specification: '饮片', unit: 'g', purchase_price: 0.02, sale_price: 0.05, dose: 10 },
  // 活血化瘀药
  { name: '川芎', category: '活血化瘀药', specification: '饮片', unit: 'g', purchase_price: 0.03, sale_price: 0.07, dose: 10 },
  { name: '延胡索', category: '活血化瘀药', specification: '饮片', unit: 'g', purchase_price: 0.2, sale_price: 0.42, dose: 10 },
  { name: '郁金', category: '活血化瘀药', specification: '饮片', unit: 'g', purchase_price: 0.06, sale_price: 0.14, dose: 10 },
  { name: '丹参', category: '活血化瘀药', specification: '饮片', unit: 'g', purchase_price: 0.03, sale_price: 0.07, dose: 15 },
  { name: '红花', category: '活血化瘀药', specification: '饮片', unit: 'g', purchase_price: 0.12, sale_price: 0.27, dose: 6 },
  { name: '桃仁', category: '活血化瘀药', specification: '饮片', unit: 'g', purchase_price: 0.08, sale_price: 0.18, dose: 10 },
  { name: '益母草', category: '活血化瘀药', specification: '饮片', unit: 'g', purchase_price: 0.018, sale_price: 0.04, dose: 15 },
  { name: '牛膝', category: '活血化瘀药', specification: '饮片', unit: 'g', purchase_price: 0.03, sale_price: 0.07, dose: 10 },
  { name: '鸡血藤', category: '活血化瘀药', specification: '饮片', unit: 'g', purchase_price: 0.025, sale_price: 0.06, dose: 15 },
  // 化痰止咳平喘药
  { name: '半夏', category: '化痰止咳平喘药', specification: '饮片', unit: 'g', purchase_price: 0.13, sale_price: 0.3, dose: 10 },
  { name: '天南星', category: '化痰止咳平喘药', specification: '饮片', unit: 'g', purchase_price: 0.08, sale_price: 0.18, dose: 6 },
  { name: '桔梗', category: '化痰止咳平喘药', specification: '饮片', unit: 'g', purchase_price: 0.04, sale_price: 0.09, dose: 10 },
  { name: '旋覆花', category: '化痰止咳平喘药', specification: '饮片', unit: 'g', purchase_price: 0.07, sale_price: 0.16, dose: 10 },
  { name: '瓜蒌', category: '化痰止咳平喘药', specification: '饮片', unit: 'g', purchase_price: 0.05, sale_price: 0.12, dose: 15 },
  { name: '浙贝母', category: '化痰止咳平喘药', specification: '饮片', unit: 'g', purchase_price: 0.24, sale_price: 0.52, dose: 10 },
  { name: '竹茹', category: '化痰止咳平喘药', specification: '饮片', unit: 'g', purchase_price: 0.03, sale_price: 0.07, dose: 10 },
  { name: '苦杏仁', category: '化痰止咳平喘药', specification: '饮片', unit: 'g', purchase_price: 0.075, sale_price: 0.17, dose: 10 },
  { name: '紫苏子', category: '化痰止咳平喘药', specification: '饮片', unit: 'g', purchase_price: 0.035, sale_price: 0.08, dose: 10 },
  { name: '百部', category: '化痰止咳平喘药', specification: '饮片', unit: 'g', purchase_price: 0.08, sale_price: 0.18, dose: 10 },
  { name: '紫菀', category: '化痰止咳平喘药', specification: '饮片', unit: 'g', purchase_price: 0.035, sale_price: 0.08, dose: 10 },
  { name: '款冬花', category: '化痰止咳平喘药', specification: '饮片', unit: 'g', purchase_price: 0.1, sale_price: 0.22, dose: 10 },
  { name: '枇杷叶', category: '化痰止咳平喘药', specification: '饮片', unit: 'g', purchase_price: 0.015, sale_price: 0.04, dose: 10 },
  { name: '桑白皮', category: '化痰止咳平喘药', specification: '饮片', unit: 'g', purchase_price: 0.055, sale_price: 0.13, dose: 10 },
  // 安神药
  { name: '酸枣仁', category: '安神药', specification: '饮片', unit: 'g', purchase_price: 0.9, sale_price: 1.9, dose: 15 },
  { name: '柏子仁', category: '安神药', specification: '饮片', unit: 'g', purchase_price: 0.13, sale_price: 0.28, dose: 10 },
  { name: '远志', category: '安神药', specification: '饮片', unit: 'g', purchase_price: 0.22, sale_price: 0.46, dose: 6 },
  { name: '合欢皮', category: '安神药', specification: '饮片', unit: 'g', purchase_price: 0.02, sale_price: 0.05, dose: 15 },
  { name: '夜交藤', category: '安神药', specification: '饮片', unit: 'g', purchase_price: 0.02, sale_price: 0.05, dose: 15 },
  { name: '龙骨', category: '安神药', specification: '饮片', unit: 'g', purchase_price: 0.08, sale_price: 0.18, dose: 15 },
  { name: '牡蛎', category: '安神药', specification: '饮片', unit: 'g', purchase_price: 0.018, sale_price: 0.04, dose: 15 },
  // 平肝息风药
  { name: '天麻', category: '平肝息风药', specification: '饮片', unit: 'g', purchase_price: 0.12, sale_price: 0.27, dose: 10 },
  { name: '钩藤', category: '平肝息风药', specification: '饮片', unit: 'g', purchase_price: 0.09, sale_price: 0.2, dose: 10 },
  { name: '石决明', category: '平肝息风药', specification: '饮片', unit: 'g', purchase_price: 0.025, sale_price: 0.06, dose: 15 },
  { name: '地龙', category: '平肝息风药', specification: '饮片', unit: 'g', purchase_price: 0.17, sale_price: 0.37, dose: 10 },
  { name: '僵蚕', category: '平肝息风药', specification: '饮片', unit: 'g', purchase_price: 0.26, sale_price: 0.56, dose: 10 },
  { name: '全蝎', category: '平肝息风药', specification: '饮片', unit: 'g', purchase_price: 1.5, sale_price: 3.2, dose: 3 },
  { name: '蜈蚣', category: '平肝息风药', specification: '饮片', unit: '条', purchase_price: 2, sale_price: 4.5, dose: 2 },
  // 补虚药
  { name: '人参', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.28, sale_price: 0.6, dose: 6 },
  { name: '党参', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.065, sale_price: 0.15, dose: 15 },
  { name: '西洋参', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.35, sale_price: 0.78, dose: 6 },
  { name: '太子参', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.055, sale_price: 0.13, dose: 15 },
  { name: '黄芪', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.035, sale_price: 0.08, dose: 20 },
  { name: '白术', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.038, sale_price: 0.08, dose: 12 },
  { name: '山药', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.035, sale_price: 0.08, dose: 15 },
  { name: '甘草', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.03, sale_price: 0.07, dose: 6 },
  { name: '大枣', category: '补虚药', specification: '饮片', unit: '枚', purchase_price: 0.12, sale_price: 0.28, dose: 5 },
  { name: '淫羊藿', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.09, sale_price: 0.2, dose: 10 },
  { name: '肉苁蓉', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.15, sale_price: 0.33, dose: 10 },
  { name: '枸杞子', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.055, sale_price: 0.13, dose: 12 },
  { name: '菟丝子', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.04, sale_price: 0.09, dose: 12 },
  { name: '沙参', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.05, sale_price: 0.12, dose: 12 },
  { name: '麦冬', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.09, sale_price: 0.2, dose: 10 },
  { name: '天冬', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.14, sale_price: 0.3, dose: 10 },
  { name: '石斛', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.12, sale_price: 0.28, dose: 10 },
  { name: '玉竹', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.07, sale_price: 0.16, dose: 12 },
  { name: '黄精', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.12, sale_price: 0.27, dose: 12 },
  { name: '百合', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.075, sale_price: 0.17, dose: 15 },
  { name: '女贞子', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.015, sale_price: 0.04, dose: 12 },
  { name: '旱莲草', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.028, sale_price: 0.07, dose: 12 },
  { name: '当归', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.065, sale_price: 0.15, dose: 12 },
  { name: '熟地黄', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.045, sale_price: 0.1, dose: 15 },
  { name: '白芍', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.05, sale_price: 0.12, dose: 12 },
  { name: '阿胶', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 1.8, sale_price: 3.6, dose: 6 },
  { name: '何首乌', category: '补虚药', specification: '饮片', unit: 'g', purchase_price: 0.05, sale_price: 0.12, dose: 12 },
  // 收涩药
  { name: '五味子', category: '收涩药', specification: '饮片', unit: 'g', purchase_price: 0.09, sale_price: 0.2, dose: 6 },
  { name: '乌梅', category: '收涩药', specification: '饮片', unit: 'g', purchase_price: 0.04, sale_price: 0.09, dose: 10 },
  { name: '山茱萸', category: '收涩药', specification: '饮片', unit: 'g', purchase_price: 0.06, sale_price: 0.14, dose: 12 },
  { name: '覆盆子', category: '收涩药', specification: '饮片', unit: 'g', purchase_price: 0.11, sale_price: 0.24, dose: 10 },
  { name: '莲子', category: '收涩药', specification: '饮片', unit: 'g', purchase_price: 0.07, sale_price: 0.16, dose: 15 },
  { name: '芡实', category: '收涩药', specification: '饮片', unit: 'g', purchase_price: 0.06, sale_price: 0.14, dose: 15 }
]

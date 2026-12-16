# 进销存财务系统

小公司内部记账用的云平台 + 本地助手。云平台负责采购入库、BOM 组装、销售出库、毛利与公司利润、五类费用、四渠道余额与自动录单确认；本地助手负责发票/银行流水解析、红字过滤、费用识别、对公判定、汇总匹配、人工修正、合并上传、本地归档与逐张静默打印。

详细设计、计算口径与全部特殊规则见 [`软件设计指导书.md`](./软件设计指导书.md)。

## 目录结构

```
finance-app/          云平台静态网页（WorkBuddy BaaS 适配层在 config.js / api.js）
  index.html
  config.js           云服务公开配置与渠道/费用字典
  api.js              云适配层，迁移后端时主要替换这里
  logic.js            库存、毛利、利润、余额等计算
  pages.js            各业务页面与自动录单确认
  app.js              路由与菜单
  styles.css
  vendor/lib/         本地 ECharts，用于总览库存柱状图

local-assistant/      本地助手源码（Windows）
  main.py             程序入口：启动本地 HTTP 服务并打开浏览器
  core/               解析、匹配、费用规则、上传、归档、打印等模块
  web/                本地操作界面
  tools/              便携版 SumatraPDF 的放置目录（见下方说明，二进制未入库）
  build.bat           PyInstaller 单文件打包脚本
  *.spec              两种 exe 的打包配置
  使用说明.txt          最终用户使用说明

软件设计指导书.md      系统维护基准文档
```

## 本地助手运行与打包

需要 Windows + Python 3.10+，并安装 `requirements.txt` 中的依赖：

```bat
cd local-assistant
pip install -r requirements.txt
python main.py
```

浏览器会自动打开本地操作界面（默认 `http://127.0.0.1:8765/`，端口占用时自动顺延）。

打包为单文件 exe：

```bat
cd local-assistant
build.bat
```

产物默认在 `local-assistant/dist/`。

> 打包前需把便携版 **SumatraPDF.exe** 放到 `local-assistant/tools/SumatraPDF.exe`（两个 `.spec` 文件会把它打进 exe）。该二进制文件未包含在仓库中，获取方式见 [`local-assistant/tools/README.md`](./local-assistant/tools/README.md)。

## 隐私与安全

- `local-assistant/.assistant/` 含有本机目录、账号、票据扫描缓存与状态，包含真实业务数据，**不应提交到仓库**。仓库中的 `.gitignore` 已排除该目录及构建产物。
- `finance-app/config.js` 中的 `publishableKey` 是 WorkBuddy BaaS 的公开前端 Key，按平台设计可随静态页面分发；不要在此文件中写入服务端密钥。
- 原始的进项票、销项票、银行流水只留在用户本机共享目录，不上传云端。

## 维护约定

每次修改系统时，必须同步更新 `软件设计指导书.md`：功能变化改对应章节，规则变化改「五、特殊情况处理规则」，并在「七、变更记录」追加一行。

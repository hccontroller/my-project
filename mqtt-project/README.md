# mqtt-project

本目录迁移自 MQTT 设备监控工具项目，包含桌面端与网页端两部分源码。

## 目录结构

```text
mqtt-project/
├── MQTTStudio/    # PySide6 桌面 MQTT 工具
└── MQTTWeb/       # Node.js + SSE 网页看板
```

## MQTTStudio（桌面端）

基于 PySide6 + paho-mqtt，支持连接配置保存、订阅/发布、消息监控、查询高亮、序列号识别与本地 SQLite 存储。

```bash
cd MQTTStudio
pip install -r requirements.txt
python main.py
```

打包命令（需安装 PyInstaller）：

```bash
pyinstaller MQTTStudio.spec
```

`MQTTStudio.spec` 已改为相对路径，可在 `MQTTStudio/` 目录下直接执行。

## MQTTWeb（网页端）

Node 服务端通过 MQTT TCP（`lbsmqtt.airm2m.com:1884`）订阅 `/hcdevu`，再通过同源 SSE 推送给浏览器；浏览器不直连 WSS，避免不同端口消息不互通的问题。

```bash
cd MQTTWeb
npm install
npm start
```

默认监听 `3000` 端口，可通过环境变量 `PORT` 修改。页面功能包括设备看板、消息记录、序列号库、关键字过滤、10 分钟在线判定和 CSV 导出。

## 说明

- 未纳入版本控制：Python/Node 依赖、构建产物、本地数据库 `*.db`、日志和运行缓存。
- `preview.png` 为桌面端界面预览图。

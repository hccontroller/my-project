"""MQTT Studio - 轻量桌面 MQTT 调试工具。"""

from __future__ import annotations

import csv
import json
import sys
from datetime import datetime
from pathlib import Path

from PySide6.QtCore import QSettings, Qt, Signal
from PySide6.QtGui import QBrush, QColor, QFont, QTextCursor
from PySide6.QtWidgets import (
    QAbstractItemView,
    QApplication,
    QCheckBox,
    QComboBox,
    QDialog,
    QFileDialog,
    QFormLayout,
    QFrame,
    QGroupBox,
    QHBoxLayout,
    QHeaderView,
    QInputDialog,
    QLabel,
    QLineEdit,
    QListWidget,
    QListWidgetItem,
    QMainWindow,
    QMessageBox,
    QPlainTextEdit,
    QPushButton,
    QScrollArea,
    QSpinBox,
    QSplitter,
    QStatusBar,
    QTabWidget,
    QTableWidget,
    QTableWidgetItem,
    QTextEdit,
    QVBoxLayout,
    QWidget,
)

from mqtt_client import MqttClient
from serial_store import SerialStore, dump_raw_message, extract_serials

MAX_MESSAGES = 2000

QSS = """
QWidget { color:#1f2937; font-family:'Microsoft YaHei UI','Segoe UI',sans-serif; font-size:13px; }
QMainWindow { background:#f4f6fb; }
QFrame#topbar { background:#ffffff; border-bottom:1px solid #e5e7eb; }
QLabel#appTitle { font-size:18px; font-weight:700; color:#111827; }
QLabel#appSub { color:#6b7280; font-size:12px; }
QLabel#statusPill { padding:5px 14px; border-radius:12px; background:#f1f5f9; color:#64748b; font-weight:700; }
QLabel#sectionTitle { font-size:14px; font-weight:700; color:#1f2937; }
QGroupBox { background:#ffffff; border:1px solid #e5e7eb; border-radius:10px; margin-top:14px; padding:12px 10px 10px 10px; }
QGroupBox::title { subcontrol-origin:margin; left:12px; padding:0 5px; color:#374151; font-weight:700; }
QLineEdit, QSpinBox, QComboBox, QPlainTextEdit, QTextEdit {
    background:#ffffff; border:1px solid #d8dee9; border-radius:6px; padding:5px 7px; }
QLineEdit:focus, QSpinBox:focus, QComboBox:focus, QPlainTextEdit:focus, QTextEdit:focus { border-color:#3b82f6; }
QPushButton { background:#f8fafc; border:1px solid #d8dee9; border-radius:6px; padding:6px 12px; }
QPushButton:hover { background:#eef4ff; border-color:#93b4f5; }
QPushButton:disabled { color:#9ca3af; background:#f3f4f6; border-color:#e5e7eb; }
QPushButton#primary { background:#2563eb; color:#ffffff; border:1px solid #2563eb; font-weight:700; }
QPushButton#primary:hover { background:#1d4ed8; }
QPushButton#danger { background:#dc2626; color:#ffffff; border:1px solid #dc2626; font-weight:700; }
QPushButton#danger:hover { background:#b91c1c; }
QTableWidget { background:#ffffff; border:1px solid #e5e7eb; border-radius:8px; gridline-color:#eef1f5; }
QHeaderView::section { background:#f8fafc; border:0; border-bottom:1px solid #e5e7eb; padding:6px; font-weight:700; color:#475569; }
QListWidget { background:#ffffff; border:1px solid #e5e7eb; border-radius:8px; padding:3px; }
QListWidget::item { padding:5px 6px; border-radius:5px; }
QListWidget::item:selected { background:#dbeafe; color:#1e3a8a; }
QTabWidget::pane { background:#ffffff; border:1px solid #e5e7eb; border-radius:8px; }
QTabBar::tab { background:#eef2f7; color:#475569; padding:7px 15px; border-top-left-radius:6px; border-top-right-radius:6px; margin-right:2px; }
QTabBar::tab:selected { background:#ffffff; color:#2563eb; font-weight:700; }
QScrollArea { border:0; background:transparent; }
QCheckBox { spacing:6px; }
QStatusBar { background:#ffffff; border-top:1px solid #e5e7eb; }
"""


def topic_matches(subscription: str, topic: str) -> bool:
    """判断消息主题是否匹配订阅过滤器（支持 + 和 #）。"""
    if subscription == "#":
        return True
    filters = subscription.split("/")
    levels = topic.split("/")
    for index, level in enumerate(filters):
        if level == "#":
            return True
        if index >= len(levels):
            return False
        if level in ("+", levels[index]):
            continue
        return False
    return len(filters) == len(levels)


def hbox(*items, stretch_at=None):
    widget = QWidget()
    layout = QHBoxLayout(widget)
    layout.setContentsMargins(0, 0, 0, 0)
    layout.setSpacing(6)
    for item in items:
        if item is None:
            layout.addStretch(1)
        elif isinstance(item, int):
            layout.addStretch(item)
        elif isinstance(item, str):
            layout.addWidget(QLabel(item))
        else:
            layout.addWidget(item)
    return widget


class QueryDialog(QDialog):
    """非模态查询窗口：输入关键字后主窗口对匹配记录进行高亮。"""

    queryChanged = Signal(str, bool, str)
    clearRequested = Signal()

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setWindowTitle("查询数据记录")
        self.setMinimumWidth(430)
        layout = QVBoxLayout(self)
        layout.setContentsMargins(16, 16, 16, 14)
        layout.setSpacing(10)

        tip = QLabel("输入关键字，匹配的数据记录会变色高亮；新接收的数据也会自动按当前条件高亮。")
        tip.setStyleSheet("color:#6b7280;")
        tip.setWordWrap(True)
        layout.addWidget(tip)

        form = QFormLayout()
        form.setLabelAlignment(Qt.AlignRight)
        form.setHorizontalSpacing(8)
        form.setVerticalSpacing(8)
        self.keyword_edit = QLineEdit()
        self.keyword_edit.setPlaceholderText("例如 temp、sensor、error")
        form.addRow("关键字", self.keyword_edit)
        self.case_check = QCheckBox("区分大小写")
        form.addRow("", self.case_check)
        self.scope_combo = QComboBox()
        self.scope_combo.addItems(["主题 + 内容", "仅主题", "仅内容"])
        form.addRow("查询范围", self.scope_combo)
        layout.addLayout(form)

        self.count_label = QLabel("输入关键字开始查询")
        self.count_label.setStyleSheet("color:#b45309; font-weight:700;")
        layout.addWidget(self.count_label)

        buttons = QHBoxLayout()
        buttons.addStretch(1)
        self.clear_btn = QPushButton("清除高亮")
        self.close_btn = QPushButton("关闭")
        buttons.addWidget(self.clear_btn)
        buttons.addWidget(self.close_btn)
        layout.addLayout(buttons)

        self.keyword_edit.textChanged.connect(self._emit_query)
        self.case_check.toggled.connect(self._emit_query)
        self.scope_combo.currentIndexChanged.connect(self._emit_query)
        self.clear_btn.clicked.connect(self._clear)
        self.close_btn.clicked.connect(self.hide)

    def _emit_query(self):
        self.queryChanged.emit(
            self.keyword_edit.text().strip(),
            self.case_check.isChecked(),
            self.scope_combo.currentText(),
        )

    def _clear(self):
        self.keyword_edit.clear()
        self.clearRequested.emit()

    def set_count(self, count: int):
        self.count_label.setText(
            f"匹配 {count} 条" if self.keyword_edit.text().strip() else "输入关键字开始查询"
        )


class MainWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.setWindowTitle("MQTT Studio - MQTT 调试工具")
        self.resize(1320, 850)
        self.setMinimumSize(1080, 680)
        self.setStyleSheet(QSS)

        self.settings = QSettings("MQTTStudio", "MQTTStudio")
        self.mqtt = MqttClient(self)
        self.messages: list[dict] = []
        self.table_rows: list[dict] = []
        self.sub_items: dict[str, QListWidgetItem] = {}
        self.sub_counts: dict[str, int] = {}
        self.profiles: dict[str, dict] = {}
        self.query_keyword = ""
        self.query_case_sensitive = False
        self.query_scope = "主题 + 内容"
        self.query_dialog = QueryDialog(self)
        self.received_count = 0
        self.published_count = 0
        self.byte_count = 0
        self.connected_at: datetime | None = None
        self._connected = False
        self.serial_store = None
        self._serials_error = ""
        self._serials_dirty = False
        try:
            self.serial_store = SerialStore()
        except Exception as exc:
            self._serials_error = str(exc)

        self._build_ui()
        self._connect_signals()
        self._load_settings()
        self._rebuild_sub_list()
        self._apply_highlight()
        self._refresh_serial_table()
        self._update_stats()

    # ---------------- 界面构建 ----------------
    def _build_ui(self):
        central = QWidget()
        self.setCentralWidget(central)
        root = QVBoxLayout(central)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(0)

        topbar = QFrame()
        topbar.setObjectName("topbar")
        topbar.setFixedHeight(70)
        top_layout = QHBoxLayout(topbar)
        top_layout.setContentsMargins(20, 8, 20, 8)
        title_box = QVBoxLayout()
        title = QLabel("MQTT Studio")
        title.setObjectName("appTitle")
        subtitle = QLabel("连接 · 订阅 · 发布 · 实时监控")
        subtitle.setObjectName("appSub")
        title_box.addWidget(title)
        title_box.addWidget(subtitle)
        top_layout.addLayout(title_box)
        top_layout.addStretch(1)
        self.status_pill = QLabel("未连接")
        self.status_pill.setObjectName("statusPill")
        top_layout.addWidget(self.status_pill)
        self.broker_btn = QPushButton("填入公共测试 Broker")
        self.broker_btn.setToolTip("使用 test.mosquitto.org:1883 快速体验")
        top_layout.addWidget(self.broker_btn)
        root.addWidget(topbar)

        splitter = QSplitter(Qt.Horizontal)
        splitter.setChildrenCollapsible(False)
        splitter.addWidget(self._build_left_panel())
        splitter.addWidget(self._build_right_panel())
        splitter.setStretchFactor(0, 0)
        splitter.setStretchFactor(1, 1)
        splitter.setSizes([405, 905])
        root.addWidget(splitter, 1)

        statusbar = QStatusBar()
        self.setStatusBar(statusbar)
        self.status_label = QLabel("就绪")
        statusbar.addWidget(self.status_label)
        self.counter_label = QLabel("接收 0 · 发布 0")
        statusbar.addPermanentWidget(self.counter_label)

    def _build_left_panel(self) -> QWidget:
        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
        scroll.setMinimumWidth(390)
        panel = QWidget()
        scroll.setWidget(panel)
        layout = QVBoxLayout(panel)
        layout.setContentsMargins(14, 14, 6, 14)
        layout.setSpacing(10)

        # 连接设置
        conn_box = QGroupBox("连接设置")
        conn = QFormLayout(conn_box)
        conn.setLabelAlignment(Qt.AlignRight | Qt.AlignVCenter)
        conn.setHorizontalSpacing(8)
        conn.setVerticalSpacing(7)

        self.profile_combo = QComboBox()
        self.profile_combo.setPlaceholderText("选择已保存的连接配置")
        self.profile_combo.setToolTip("选择已保存的配置，自动填入服务器和订阅参数")
        self.save_profile_btn = QPushButton("保存")
        self.save_profile_btn.setToolTip("按名称保存当前连接参数；密码以明文保存在本机配置中")
        self.delete_profile_btn = QPushButton("删除")
        self.delete_profile_btn.setToolTip("删除当前选中的连接配置")
        conn.addRow("配置", hbox(self.profile_combo, self.save_profile_btn, self.delete_profile_btn))

        self.host_edit = QLineEdit("127.0.0.1")
        self.host_edit.setPlaceholderText("IP 地址或域名")
        self.port_spin = QSpinBox()
        self.port_spin.setRange(1, 65535)
        self.port_spin.setValue(1883)
        conn.addRow("地址", hbox(self.host_edit, "端口", self.port_spin))

        self.client_id_edit = QLineEdit()
        self.client_id_edit.setPlaceholderText("留空则自动生成")
        self.regen_id_btn = QPushButton("生成")
        conn.addRow("客户端ID", hbox(self.client_id_edit, self.regen_id_btn))

        self.username_edit = QLineEdit()
        self.username_edit.setPlaceholderText("可选")
        conn.addRow("用户名", self.username_edit)

        self.password_edit = QLineEdit()
        self.password_edit.setEchoMode(QLineEdit.Password)
        self.password_edit.setPlaceholderText("可选")
        self.remember_check = QCheckBox("记住密码")
        conn.addRow("密码", hbox(self.password_edit, self.remember_check))

        self.version_combo = QComboBox()
        self.version_combo.addItems(["3.1.1", "5.0"])
        self.keepalive_spin = QSpinBox()
        self.keepalive_spin.setRange(5, 3600)
        self.keepalive_spin.setValue(60)
        conn.addRow("协议/心跳", hbox(self.version_combo, self.keepalive_spin, QLabel("秒")))

        self.clean_check = QCheckBox("Clean Session")
        self.clean_check.setChecked(True)
        self.tls_check = QCheckBox("启用 TLS")
        conn.addRow("", hbox(self.clean_check, self.tls_check))

        self.insecure_check = QCheckBox("允许不安全证书（仅测试用）")
        self.insecure_check.setEnabled(False)
        conn.addRow("", self.insecure_check)

        self.connect_btn = QPushButton("连接服务器")
        self.connect_btn.setObjectName("primary")
        self.connect_btn.setMinimumHeight(34)
        conn.addRow("", self.connect_btn)
        layout.addWidget(conn_box)

        # 订阅
        sub_box = QGroupBox("订阅主题")
        sub_layout = QVBoxLayout(sub_box)
        sub_layout.setSpacing(7)
        self.sub_topic_edit = QLineEdit()
        self.sub_topic_edit.setPlaceholderText("例如 sensor/# 或 device/temp")
        self.sub_qos_combo = QComboBox()
        self.sub_qos_combo.addItems(["0", "1", "2"])
        self.sub_qos_combo.setFixedWidth(56)
        self.sub_btn = QPushButton("订阅")
        sub_layout.addWidget(hbox(QLabel("主题"), self.sub_topic_edit, self.sub_qos_combo, self.sub_btn))
        self.sub_list = QListWidget()
        self.sub_list.setFixedHeight(140)
        self.sub_list.setSelectionMode(QAbstractItemView.ExtendedSelection)
        sub_layout.addWidget(self.sub_list)
        self.unsub_btn = QPushButton("取消订阅")
        self.unsub_all_btn = QPushButton("全部取消")
        sub_layout.addWidget(hbox(QLabel("双击主题可填入发布框"), None, self.unsub_btn, self.unsub_all_btn))
        layout.addWidget(sub_box)

        # 发布
        pub_box = QGroupBox("发布消息")
        pub_layout = QVBoxLayout(pub_box)
        pub_layout.setSpacing(7)
        self.pub_topic_edit = QLineEdit()
        self.pub_topic_edit.setPlaceholderText("目标主题")
        pub_layout.addWidget(hbox(QLabel("主题"), self.pub_topic_edit))
        self.pub_qos_combo = QComboBox()
        self.pub_qos_combo.addItems(["0", "1", "2"])
        self.retain_check = QCheckBox("Retain")
        self.payload_mode_combo = QComboBox()
        self.payload_mode_combo.addItems(["文本", "Hex"])
        pub_layout.addWidget(hbox(QLabel(" QoS "), self.pub_qos_combo, self.retain_check, None, QLabel("载荷"), self.payload_mode_combo))
        self.payload_edit = QPlainTextEdit()
        self.payload_edit.setPlaceholderText('输入消息内容，例如 {"temp": 26.5}')
        self.payload_edit.setFixedHeight(110)
        self.payload_edit.setFont(QFont("Consolas", 11))
        pub_layout.addWidget(self.payload_edit)
        self.payload_count = QLabel("0 字节")
        self.format_btn = QPushButton("格式化 JSON")
        self.publish_btn = QPushButton("发布消息 (Ctrl+Enter)")
        self.publish_btn.setObjectName("primary")
        pub_layout.addWidget(hbox(self.payload_count, None, self.format_btn, self.publish_btn))
        layout.addWidget(pub_box)
        layout.addStretch(1)
        return scroll

    def _build_right_panel(self) -> QWidget:
        wrapper = QWidget()
        layout = QVBoxLayout(wrapper)
        layout.setContentsMargins(6, 14, 14, 14)
        layout.setSpacing(8)

        msg_widget = QWidget()
        msg_layout = QVBoxLayout(msg_widget)
        msg_layout.setContentsMargins(0, 0, 0, 0)
        msg_layout.setSpacing(7)
        toolbar = QHBoxLayout()
        title = QLabel("消息监控")
        title.setObjectName("sectionTitle")
        toolbar.addWidget(title)
        self.query_btn = QPushButton("查询高亮")
        self.query_btn.setToolTip("打开查询窗口，输入关键字后匹配记录高亮显示")
        toolbar.addWidget(self.query_btn)
        self.query_state_label = QLabel("")
        self.query_state_label.setStyleSheet("color:#b45309; font-weight:700;")
        toolbar.addWidget(self.query_state_label)
        self.autoscroll_check = QCheckBox("自动滚动")
        self.autoscroll_check.setChecked(True)
        toolbar.addWidget(self.autoscroll_check)
        self.pause_check = QCheckBox("暂停显示")
        toolbar.addWidget(self.pause_check)
        toolbar.addStretch(1)
        self.clear_btn = QPushButton("清空")
        self.export_btn = QPushButton("导出 CSV")
        toolbar.addWidget(self.clear_btn)
        toolbar.addWidget(self.export_btn)
        msg_layout.addLayout(toolbar)

        self.table = QTableWidget(0, 6)
        self.table.setHorizontalHeaderLabels(["时间", "方向", "主题", "QoS", "字节", "内容预览"])
        self.table.verticalHeader().setVisible(False)
        self.table.setEditTriggers(QAbstractItemView.NoEditTriggers)
        self.table.setSelectionBehavior(QAbstractItemView.SelectRows)
        self.table.setAlternatingRowColors(True)
        header = self.table.horizontalHeader()
        header.setSectionResizeMode(0, QHeaderView.Fixed)
        header.setSectionResizeMode(1, QHeaderView.Fixed)
        header.setSectionResizeMode(2, QHeaderView.Fixed)
        header.setSectionResizeMode(3, QHeaderView.Fixed)
        header.setSectionResizeMode(4, QHeaderView.Fixed)
        header.setSectionResizeMode(5, QHeaderView.Stretch)
        self.table.setColumnWidth(0, 100)
        self.table.setColumnWidth(1, 62)
        self.table.setColumnWidth(2, 190)
        self.table.setColumnWidth(3, 52)
        self.table.setColumnWidth(4, 64)
        msg_layout.addWidget(self.table)

        self.tabs = QTabWidget()
        self.tabs.addTab(self._build_detail_tab(), "消息详情")
        self.tabs.addTab(self._build_log_tab(), "运行日志")
        self.serials_tab = self._build_serials_tab()
        self.tabs.addTab(self.serials_tab, "序列号库")
        self.tabs.addTab(self._build_stats_tab(), "统计信息")

        v_split = QSplitter(Qt.Vertical)
        v_split.setChildrenCollapsible(False)
        v_split.addWidget(msg_widget)
        v_split.addWidget(self.tabs)
        v_split.setStretchFactor(0, 1)
        v_split.setStretchFactor(1, 0)
        v_split.setSizes([560, 240])
        layout.addWidget(v_split)
        return wrapper

    def _build_detail_tab(self) -> QWidget:
        widget = QWidget()
        layout = QVBoxLayout(widget)
        layout.setContentsMargins(10, 10, 10, 10)
        layout.setSpacing(7)
        self.detail_info = QLabel("选择一条消息查看详情")
        self.detail_info.setStyleSheet("color:#6b7280;")
        layout.addWidget(self.detail_info)
        bar = QHBoxLayout()
        self.hex_check = QCheckBox("十六进制显示")
        self.json_check = QCheckBox("格式化 JSON")
        self.json_check.setChecked(True)
        self.copy_btn = QPushButton("复制内容")
        bar.addWidget(self.hex_check)
        bar.addWidget(self.json_check)
        bar.addStretch(1)
        bar.addWidget(self.copy_btn)
        layout.addLayout(bar)
        self.detail_edit = QPlainTextEdit()
        self.detail_edit.setReadOnly(True)
        self.detail_edit.setFont(QFont("Consolas", 11))
        layout.addWidget(self.detail_edit)
        return widget

    def _build_log_tab(self) -> QWidget:
        widget = QWidget()
        layout = QVBoxLayout(widget)
        layout.setContentsMargins(10, 10, 10, 10)
        self.log_edit = QPlainTextEdit()
        self.log_edit.setReadOnly(True)
        self.log_edit.setMaximumBlockCount(1000)
        self.log_edit.setFont(QFont("Consolas", 10))
        layout.addWidget(self.log_edit)
        return widget

    def _build_stats_tab(self) -> QWidget:
        widget = QWidget()
        layout = QFormLayout(widget)
        layout.setContentsMargins(24, 18, 24, 18)
        layout.setLabelAlignment(Qt.AlignRight)
        layout.setVerticalSpacing(10)
        self.stat_labels = {}
        for key, name in [
            ("status", "连接状态"),
            ("duration", "本次连接时长"),
            ("received", "接收消息数"),
            ("published", "发布消息数"),
            ("bytes", "消息总字节数"),
            ("subs", "当前订阅数"),
            ("visible", "显示 / 缓存消息"),
            ("filter", "查询命中数"),
            ("serials", "已识别序列号"),
        ]:
            label = QLabel("-")
            label.setStyleSheet("font-weight:700;")
            self.stat_labels[key] = label
            layout.addRow(name, label)
        return widget

    def _build_serials_tab(self) -> QWidget:
        widget = QWidget()
        layout = QVBoxLayout(widget)
        layout.setContentsMargins(10, 10, 10, 10)
        layout.setSpacing(7)

        bar = QHBoxLayout()
        self.serial_search_edit = QLineEdit()
        self.serial_search_edit.setPlaceholderText("搜索 SN / IMEI / ICCID / 来源主题...")
        self.serial_search_edit.setClearButtonEnabled(True)
        self.serial_search_edit.setFixedWidth(280)
        self.serial_refresh_btn = QPushButton("刷新")
        self.serial_export_btn = QPushButton("导出 CSV")
        self.serial_delete_btn = QPushButton("删除选中")
        self.serial_clear_btn = QPushButton("清空全部")
        self.serial_clear_btn.setObjectName("danger")
        self.serial_count_label = QLabel("共 0 条")
        self.serial_count_label.setStyleSheet("font-weight:700; color:#2563eb;")
        bar.addWidget(self.serial_search_edit)
        bar.addWidget(self.serial_refresh_btn)
        bar.addWidget(self.serial_export_btn)
        bar.addWidget(self.serial_delete_btn)
        bar.addWidget(self.serial_clear_btn)
        bar.addStretch(1)
        bar.addWidget(self.serial_count_label)
        layout.addLayout(bar)

        self.serial_table = QTableWidget()
        self.serial_table.setColumnCount(7)
        self.serial_table.setHorizontalHeaderLabels(
            ["SN", "IMEI", "ICCID", "来源主题", "首次时间", "最近时间", "命中次数"]
        )
        self.serial_table.setEditTriggers(QAbstractItemView.NoEditTriggers)
        self.serial_table.setSelectionBehavior(QAbstractItemView.SelectRows)
        self.serial_table.setSelectionMode(QAbstractItemView.SingleSelection)
        self.serial_table.verticalHeader().setVisible(False)
        header = self.serial_table.horizontalHeader()
        for column in (0, 1, 2, 4, 5, 6):
            header.setSectionResizeMode(column, QHeaderView.Fixed)
        header.setSectionResizeMode(3, QHeaderView.Stretch)
        for column, width in ((0, 125), (1, 140), (2, 160), (4, 120), (5, 120), (6, 60)):
            self.serial_table.setColumnWidth(column, width)
        layout.addWidget(self.serial_table)

        tip = QLabel()
        tip.setStyleSheet("color:#6b7280;")
        tip.setWordWrap(True)
        if self.serial_store:
            tip.setText(
                "收到含 SN / IMEI / ICCID 的消息时自动识别并去重保存；本地数据表："
                + str(self.serial_store.db_path)
            )
        else:
            tip.setText("本地数据表不可用：" + self._serials_error)
        layout.addWidget(tip)
        return widget

    # ---------------- 信号连接 ----------------
    def _connect_signals(self):
        self.tabs.currentChanged.connect(self._on_tab_changed)
        self.serial_search_edit.textChanged.connect(self._refresh_serial_table)
        self.serial_refresh_btn.clicked.connect(self._on_serial_refresh)
        self.serial_export_btn.clicked.connect(self._export_serials_csv)
        self.serial_delete_btn.clicked.connect(self._delete_selected_serial)
        self.serial_clear_btn.clicked.connect(self._clear_serials)
        self.broker_btn.clicked.connect(self._use_public_broker)
        self.regen_id_btn.clicked.connect(self._generate_client_id)
        self.profile_combo.activated.connect(self._apply_selected_profile)
        self.save_profile_btn.clicked.connect(self._save_profile)
        self.delete_profile_btn.clicked.connect(self._delete_profile)
        self.tls_check.toggled.connect(self.insecure_check.setEnabled)
        self.connect_btn.clicked.connect(self._toggle_connect)

        self.sub_btn.clicked.connect(self._subscribe)
        self.sub_topic_edit.returnPressed.connect(self._subscribe)
        self.unsub_btn.clicked.connect(self._unsubscribe_selected)
        self.unsub_all_btn.clicked.connect(self._unsubscribe_all)
        self.sub_list.itemDoubleClicked.connect(self._sub_double_clicked)

        self.publish_btn.clicked.connect(self._publish)
        self.payload_edit.installEventFilter(self)
        self.format_btn.clicked.connect(self._format_payload)
        self.payload_edit.textChanged.connect(self._update_payload_size)

        self.query_btn.clicked.connect(self._open_query_dialog)
        self.query_dialog.queryChanged.connect(self._set_query)
        self.query_dialog.clearRequested.connect(self._clear_query)
        self.pause_check.toggled.connect(self._on_pause_toggled)
        self.clear_btn.clicked.connect(self._clear_messages)
        self.export_btn.clicked.connect(self._export_csv)
        self.table.itemSelectionChanged.connect(self._show_selected_detail)
        self.hex_check.toggled.connect(self._show_selected_detail)
        self.json_check.toggled.connect(self._show_selected_detail)
        self.copy_btn.clicked.connect(self._copy_detail)

        self.mqtt.connected.connect(self._on_connected)
        self.mqtt.disconnected.connect(self._on_disconnected)
        self.mqtt.connectFailed.connect(self._on_connect_failed)
        self.mqtt.messageReceived.connect(self._on_message)
        self.mqtt.subscribed.connect(lambda *_: None)
        self.mqtt.log.connect(self._append_log)

    def eventFilter(self, obj, event):
        if obj is self.payload_edit and event.type() == 6:  # QEvent::KeyPress
            if event.modifiers() & Qt.ControlModifier and event.key() == Qt.Key_Return:
                self._publish()
                return True
        return super().eventFilter(obj, event)

    # ---------------- 连接操作 ----------------
    def _generate_client_id(self):
        import uuid
        self.client_id_edit.setText(f"mqtt-studio-{uuid.uuid4().hex[:8]}")

    # ---------------- 命名连接配置 ----------------
    def _collect_profile(self) -> dict:
        return {
            "host": self.host_edit.text().strip(),
            "port": self.port_spin.value(),
            "client_id": self.client_id_edit.text().strip(),
            "username": self.username_edit.text().strip(),
            "password": self.password_edit.text(),
            "keepalive": self.keepalive_spin.value(),
            "protocol": self.version_combo.currentText(),
            "clean": self.clean_check.isChecked(),
            "tls": self.tls_check.isChecked(),
            "insecure": self.insecure_check.isChecked(),
            "subscriptions": [[topic, qos] for topic, qos in self.mqtt.subscriptions.items()],
        }

    def _apply_profile_config(self, config: dict, name: str = ""):
        self.host_edit.setText(str(config.get("host", "")))
        self.port_spin.setValue(int(config.get("port", 1883)))
        self.client_id_edit.setText(str(config.get("client_id", "")))
        if not self.client_id_edit.text():
            self._generate_client_id()
        self.username_edit.setText(str(config.get("username", "")))
        self.password_edit.setText(str(config.get("password", "")))
        self.version_combo.setCurrentText(str(config.get("protocol", "3.1.1")))
        self.keepalive_spin.setValue(int(config.get("keepalive", 60)))
        self.clean_check.setChecked(bool(config.get("clean", True)))
        self.tls_check.setChecked(bool(config.get("tls", False)))
        self.insecure_check.setChecked(bool(config.get("insecure", False)))
        restored = {}
        for entry in config.get("subscriptions", []) or []:
            try:
                restored[str(entry[0])] = int(entry[1])
            except (ValueError, IndexError, TypeError):
                continue
        self.mqtt.set_subscriptions(restored)
        self.sub_counts = {topic: 0 for topic in restored}
        self._rebuild_sub_list()
        self._update_payload_size()
        if name:
            self._append_log(f"已载入连接配置：{name}")

    def _refresh_profile_combo(self, selected: str | None = None):
        current = selected if selected is not None else self.profile_combo.currentText()
        self.profile_combo.blockSignals(True)
        self.profile_combo.clear()
        for name in self.profiles:
            self.profile_combo.addItem(name)
        if current in self.profiles:
            self.profile_combo.setCurrentText(current)
        elif self.profiles:
            self.profile_combo.setCurrentIndex(0)
        self.profile_combo.blockSignals(False)

    def _load_profiles(self):
        raw = self.settings.value("profiles_json", "[]")
        try:
            entries = json.loads(raw) if isinstance(raw, str) else raw
        except (TypeError, ValueError):
            entries = []
        self.profiles = {}
        for entry in entries or []:
            try:
                self.profiles[str(entry["name"])] = dict(entry["config"])
            except (KeyError, TypeError):
                continue
        self._refresh_profile_combo(str(self.settings.value("last_profile", "")))

    def _save_profile(self):
        name, ok = QInputDialog.getText(
            self, "保存连接配置", "配置名称：", text=self.profile_combo.currentText()
        )
        name = name.strip()
        if not ok or not name:
            return
        if name in self.profiles:
            answer = QMessageBox.question(
                self, "覆盖配置", f"配置「{name}」已存在，是否用当前参数覆盖？",
                QMessageBox.Yes | QMessageBox.No, QMessageBox.No,
            )
            if answer != QMessageBox.Yes:
                return
        self.profiles[name] = self._collect_profile()
        self._refresh_profile_combo(name)
        self._save_settings()
        self._append_log(f"连接配置已保存：{name}（含服务器、端口、账号密码与订阅主题）")

    def _apply_selected_profile(self):
        name = self.profile_combo.currentText()
        config = self.profiles.get(name)
        if not config:
            return
        self._apply_profile_config(config, name)
        self._save_settings()

    def _delete_profile(self):
        name = self.profile_combo.currentText()
        if name not in self.profiles:
            QMessageBox.information(self, "提示", "请先选择一个已保存的配置")
            return
        answer = QMessageBox.question(
            self, "删除配置", f"确定删除连接配置「{name}」吗？",
            QMessageBox.Yes | QMessageBox.No, QMessageBox.No,
        )
        if answer != QMessageBox.Yes:
            return
        self.profiles.pop(name, None)
        self._refresh_profile_combo()
        self._save_settings()
        self._append_log(f"连接配置已删除：{name}")

    def _use_public_broker(self):
        self.host_edit.setText("test.mosquitto.org")
        self.port_spin.setValue(1883)
        self.tls_check.setChecked(False)
        self._append_log("已填入公共测试 Broker：test.mosquitto.org:1883（需能访问外网）")

    def _toggle_connect(self):
        if self._connected:
            self.connect_btn.setEnabled(False)
            self.mqtt.disconnect()
            self._set_status("正在断开...", "connecting")
            return
        host = self.host_edit.text().strip()
        if not host:
            QMessageBox.warning(self, "提示", "请填写服务器地址")
            return
        self.connect_btn.setEnabled(False)
        self._set_status("正在连接...", "connecting")
        self.mqtt.connect_to(
            host=host,
            port=self.port_spin.value(),
            client_id=self.client_id_edit.text(),
            username=self.username_edit.text().strip(),
            password=self.password_edit.text(),
            keepalive=self.keepalive_spin.value(),
            clean_session=self.clean_check.isChecked(),
            protocol=self.version_combo.currentText(),
            use_tls=self.tls_check.isChecked(),
            insecure_tls=self.insecure_check.isChecked(),
        )
        self._save_settings()

    def _set_status(self, text: str, kind: str):
        colors = {
            "offline": ("#f1f5f9", "#64748b"),
            "connecting": ("#fef3c7", "#b45309"),
            "connected": ("#dcfce7", "#15803d"),
            "error": ("#fee2e2", "#b91c1c"),
        }
        bg, fg = colors.get(kind, colors["offline"])
        self.status_pill.setText(text)
        self.status_pill.setStyleSheet(
            f"QLabel#statusPill {{ padding:5px 14px; border-radius:12px; background:{bg}; color:{fg}; font-weight:700; }}"
        )

    def _on_connected(self):
        self._connected = True
        self.connected_at = datetime.now()
        self.connect_btn.setEnabled(True)
        self.connect_btn.setText("断开连接")
        self.connect_btn.setObjectName("danger")
        self.connect_btn.style().unpolish(self.connect_btn)
        self.connect_btn.style().polish(self.connect_btn)
        self._set_status("已连接", "connected")
        self.status_label.setText(f"已连接 {self.host_edit.text()}:{self.port_spin.value()}")
        self._update_stats()

    def _on_disconnected(self, reason: str):
        self._connected = False
        self.connect_btn.setEnabled(True)
        self.connect_btn.setText("连接服务器")
        self.connect_btn.setObjectName("primary")
        self.connect_btn.style().unpolish(self.connect_btn)
        self.connect_btn.style().polish(self.connect_btn)
        self._set_status("未连接", "offline")
        self.status_label.setText(reason)
        self._update_stats()

    def _on_connect_failed(self, reason: str):
        self._connected = False
        self.connect_btn.setEnabled(True)
        self.connect_btn.setText("连接服务器")
        self.connect_btn.setObjectName("primary")
        self.connect_btn.style().unpolish(self.connect_btn)
        self.connect_btn.style().polish(self.connect_btn)
        self._set_status("连接失败", "error")
        self.status_label.setText(reason)
        self._append_log(f"连接失败：{reason}")
        QMessageBox.warning(self, "连接失败", reason)

    # ---------------- 订阅 ----------------
    def _subscribe(self):
        topic = self.sub_topic_edit.text().strip()
        if not topic:
            QMessageBox.warning(self, "提示", "请输入要订阅的主题")
            return
        qos = self.sub_qos_combo.currentIndex()
        self.mqtt.subscribe(topic, qos)
        self.sub_counts.setdefault(topic, 0)
        self._rebuild_sub_list()
        self._save_settings()

    def _unsubscribe_selected(self):
        topics = [item.data(Qt.UserRole) for item in self.sub_list.selectedItems()]
        if not topics:
            QMessageBox.information(self, "提示", "请先选择要取消的订阅")
            return
        for topic in topics:
            self.mqtt.unsubscribe(topic)
            self.sub_counts.pop(topic, None)
        self._rebuild_sub_list()
        self._save_settings()

    def _unsubscribe_all(self):
        if not self.mqtt.subscriptions:
            return
        self.mqtt.clear_subscriptions()
        self.sub_counts.clear()
        self._rebuild_sub_list()
        self._save_settings()
        self._append_log("已取消全部订阅")

    def _sub_double_clicked(self, item: QListWidgetItem):
        self.pub_topic_edit.setText(item.data(Qt.UserRole))

    def _rebuild_sub_list(self):
        current = self.sub_list.currentRow()
        self.sub_list.clear()
        self.sub_items.clear()
        for topic, qos in self.mqtt.subscriptions.items():
            count = self.sub_counts.get(topic, 0)
            item = QListWidgetItem(f"{topic}    [QoS {qos}]  ·  {count} 条")
            item.setData(Qt.UserRole, topic)
            self.sub_list.addItem(item)
            self.sub_items[topic] = item
        if 0 <= current < self.sub_list.count():
            self.sub_list.setCurrentRow(current)

    def _update_sub_counts(self, topic: str):
        changed = False
        for sub, item in self.sub_items.items():
            if topic_matches(sub, topic):
                self.sub_counts[sub] = self.sub_counts.get(sub, 0) + 1
                item.setText(f"{sub}    [QoS {self.mqtt.subscriptions.get(sub, 0)}]  ·  {self.sub_counts[sub]} 条")
                changed = True
        return changed

    # ---------------- 发布 ----------------
    def _update_payload_size(self):
        text = self.payload_edit.toPlainText()
        size = len(text.encode("utf-8", errors="replace"))
        self.payload_count.setText(f"{size} 字节")

    def _format_payload(self):
        text = self.payload_edit.toPlainText().strip()
        if not text:
            return
        try:
            formatted = json.dumps(json.loads(text), ensure_ascii=False, indent=2)
            self.payload_edit.setPlainText(formatted)
        except Exception as exc:
            QMessageBox.warning(self, "格式化失败", f"内容不是有效 JSON：\n{exc}")

    def _publish(self):
        topic = self.pub_topic_edit.text().strip()
        if not topic:
            QMessageBox.warning(self, "提示", "请输入发布主题")
            return
        raw = self.payload_edit.toPlainText()
        if self.payload_mode_combo.currentText() == "Hex":
            compact = "".join(raw.split())
            try:
                payload = bytes.fromhex(compact)
            except ValueError:
                QMessageBox.warning(self, "载荷格式错误", "Hex 内容只能包含 0-9、a-f，且长度必须为偶数")
                return
        else:
            payload = raw.encode("utf-8")

        qos = self.pub_qos_combo.currentIndex()
        retain = self.retain_check.isChecked()
        if self.mqtt.publish(topic, payload, qos, retain):
            self._store_message({
                "time": datetime.now().strftime("%H:%M:%S.") + f"{datetime.now().microsecond // 1000:03d}",
                "direction": "发布",
                "topic": topic,
                "qos": qos,
                "retain": retain,
                "size": len(payload),
                "text": payload.decode("utf-8", errors="replace"),
                "hex": payload.hex(" "),
            })

    # ---------------- 消息展示 ----------------
    def _on_message(self, topic, text, qos, retain, hex_text, timestamp):
        dump_raw_message(topic, text, hex_text)
        self._store_message({
            "time": timestamp,
            "direction": "接收",
            "topic": topic,
            "qos": qos,
            "retain": retain,
            "size": len(hex_text.split()) if hex_text else 0,
            "text": text,
            "hex": hex_text,
        })

    def _store_message(self, msg: dict):
        self.messages.append(msg)
        if msg["direction"] == "接收":
            self.received_count += 1
        else:
            self.published_count += 1
        self.byte_count += msg["size"]
        self._update_sub_counts(msg["topic"])
        self._capture_serials(msg)

        if len(self.messages) > MAX_MESSAGES:
            self.messages.pop(0)
            if self.table_rows:
                self.table_rows.pop(0)
                self.table.removeRow(0)
        if not self.pause_check.isChecked():
            self._append_row(msg)
        self._apply_highlight()
        self._update_stats()
        self.counter_label.setText(f"接收 {self.received_count} · 发布 {self.published_count}")

    def _append_row(self, msg: dict):
        row = self.table.rowCount()
        self.table.insertRow(row)
        direction = QTableWidgetItem(msg["direction"])
        direction.setForeground(Qt.blue if msg["direction"] == "发布" else Qt.darkGreen)
        preview = msg["text"].replace("\r", " ").replace("\n", " ↵ ")
        if len(preview) > 160:
            preview = preview[:160] + " ..."
        values = [
            msg["time"], "", msg["topic"], str(msg["qos"]), str(msg["size"]), preview
        ]
        for column, value in enumerate(values):
            item = QTableWidgetItem(value)
            item.setToolTip(value)
            self.table.setItem(row, column, item)
        self.table.setItem(row, 1, direction)
        self.table_rows.append(msg)
        if self.autoscroll_check.isChecked() and not self.pause_check.isChecked():
            self.table.scrollToBottom()

    def _on_pause_toggled(self, paused: bool):
        if not paused:
            self._rebuild_table()
        self._append_log("消息显示已暂停" if paused else "消息显示已恢复")

    def _rebuild_table(self):
        self.table.setRowCount(0)
        self.table_rows.clear()
        for msg in self.messages:
            self._append_row(msg)
        self._apply_highlight()

    def _open_query_dialog(self):
        self.query_dialog.show()
        self.query_dialog.raise_()
        self.query_dialog.activateWindow()

    def _set_query(self, keyword: str, case_sensitive: bool, scope: str):
        self.query_keyword = keyword
        self.query_case_sensitive = case_sensitive
        self.query_scope = scope
        self._apply_highlight()

    def _clear_query(self):
        self.query_keyword = ""
        self._apply_highlight()

    def _matches_query(self, msg: dict) -> bool:
        keyword = self.query_keyword
        if not keyword:
            return False
        needle = keyword if self.query_case_sensitive else keyword.lower()
        sources = []
        if self.query_scope in ("主题 + 内容", "仅主题"):
            sources.append(msg["topic"])
        if self.query_scope in ("主题 + 内容", "仅内容"):
            sources.append(msg["text"])
        for source in sources:
            value = source if self.query_case_sensitive else source.lower()
            if needle in value:
                return True
        return False

    def _apply_highlight(self):
        matched = 0
        highlight = QBrush(QColor("#fff3cd"))
        normal_even = QBrush(QColor("#ffffff"))
        normal_odd = QBrush(QColor("#f8fafc"))
        for row, msg in enumerate(self.table_rows):
            hit = self._matches_query(msg)
            if hit:
                matched += 1
            background = highlight if hit else (normal_even if row % 2 == 0 else normal_odd)
            for column in range(self.table.columnCount()):
                item = self.table.item(row, column)
                if item is None:
                    continue
                item.setBackground(background)
                font = item.font()
                if font.bold() != hit:
                    font.setBold(hit)
                    item.setFont(font)
        self.stat_labels["filter"].setText(str(matched))
        self.query_dialog.set_count(matched)
        if self.query_keyword:
            self.query_state_label.setText(f"查询「{self.query_keyword}」· 命中 {matched} 条")
        else:
            self.query_state_label.setText("")

    def _clear_messages(self):
        self.messages.clear()
        self.table_rows.clear()
        self.table.setRowCount(0)
        self.received_count = 0
        self.published_count = 0
        self.byte_count = 0
        for topic in self.sub_counts:
            self.sub_counts[topic] = 0
        self._rebuild_sub_list()
        self._apply_highlight()
        self._update_stats()
        self.counter_label.setText("接收 0 · 发布 0")
        self.detail_edit.clear()
        self.detail_info.setText("选择一条消息查看详情")
        self._append_log("消息记录已清空")

    def _show_selected_detail(self, *_args):
        rows = self.table.selectionModel().selectedRows()
        if not rows:
            return
        msg = self.table_rows[rows[0].row()]
        self.detail_info.setText(
            f"{msg['time']}    {msg['direction']}    主题：{msg['topic']}    "
            f"QoS：{msg['qos']}    Retain：{'是' if msg['retain'] else '否'}    大小：{msg['size']} 字节"
        )
        if self.hex_check.isChecked():
            content = msg["hex"]
        else:
            content = msg["text"]
            if self.json_check.isChecked():
                try:
                    content = json.dumps(json.loads(content), ensure_ascii=False, indent=2)
                except Exception:
                    pass
        self.detail_edit.setPlainText(content)

    def _copy_detail(self):
        text = self.detail_edit.toPlainText()
        if text:
            QApplication.clipboard().setText(text)
            self.status_label.setText("消息内容已复制到剪贴板")

    def _export_csv(self):
        if not self.messages:
            QMessageBox.information(self, "提示", "当前没有可导出的消息")
            return
        filename, _ = QFileDialog.getSaveFileName(
            self, "导出消息", f"mqtt_messages_{datetime.now():%Y%m%d_%H%M%S}.csv", "CSV 文件 (*.csv)"
        )
        if not filename:
            return
        try:
            with open(filename, "w", newline="", encoding="utf-8-sig") as handle:
                writer = csv.writer(handle)
                writer.writerow(["时间", "方向", "主题", "QoS", "Retain", "字节数", "内容"])
                for msg in self.messages:
                    writer.writerow([
                        msg["time"], msg["direction"], msg["topic"], msg["qos"],
                        "是" if msg["retain"] else "否", msg["size"], msg["text"],
                    ])
            self._append_log(f"消息已导出：{filename}")
            self.status_label.setText(f"已导出 {len(self.messages)} 条消息")
        except Exception as exc:
            QMessageBox.warning(self, "导出失败", str(exc))

    # ---------------- 序列号识别与存储 ----------------
    def _capture_serials(self, msg: dict):
        if self.serial_store is None:
            return
        text = msg.get("text", "")
        found = extract_serials(text, msg.get("hex", ""))
        preview = text.replace("\n", " ").replace("\r", " ")[:160]
        if not any(found.values()):
            # 未识别到时只在日志里提示一次，方便排查设备上报格式
            self._append_log(f"未识别到序列号（主题 {msg.get('topic', '')}）：{preview}")
            return
        missing = [f for f in ("SN", "IMEI", "ICCID") if not found[f]]
        # 缺 IMEI 或 ICCID 时记录原文（仅缺 SN 很常见，不刷屏）
        if "IMEI" in missing or "ICCID" in missing:
            self._append_log(
                f"部分识别（主题 {msg.get('topic', '')}，缺 {'/'.join(missing)}）：{preview}"
            )
        result = self.serial_store.upsert(found, msg.get("topic", ""), msg.get("time", ""))
        if result is None:
            return
        action, _, changed = result
        parts = [f"{key}={value}" for key, value in found.items() if value]
        if action == "changed":
            verb = "字段变更"
            detail = "；".join(f"{key} 改为 {found[key]}" for key in changed if found.get(key))
        else:
            verb = "新增" if action == "added" else "更新"
            detail = None
        log_line = f"序列号识别（{msg['direction']}）：{', '.join(parts)} → {verb}"
        if detail:
            log_line += f"（{detail}）"
        self._append_log(log_line)
        self._serials_dirty = True
        if self.tabs.currentWidget() is self.serials_tab:
            self._refresh_serial_table()
        else:
            self.stat_labels["serials"].setText(str(self.serial_store.count()))
        if action == "added":
            QMessageBox.information(
                self,
                "新序列号已保存",
                "检测到新序列号并已保存到本地数据库：\n\n"
                + "\n".join(parts)
                + f"\n\n主题：{msg.get('topic', '')}",
            )
        elif action == "changed":
            QMessageBox.information(
                self,
                "序列号已更新",
                "检测到已有设备的序列号字段发生变化，已更新到本地数据库：\n\n"
                + "\n".join(f"{key} 改为 {found[key]}" for key in changed if found.get(key))
                + f"\n\n主题：{msg.get('topic', '')}",
            )

    def _refresh_serial_table(self):
        self._serials_dirty = False
        if self.serial_store is None:
            return
        keyword = self.serial_search_edit.text().strip()
        rows = self.serial_store.rows(keyword)
        total = self.serial_store.count()
        suffix = f" · 匹配 {len(rows)} 条" if keyword else ""
        self.serial_count_label.setText(f"共 {total} 条{suffix}")
        self.serial_table.setRowCount(0)
        for data in rows:
            row = self.serial_table.rowCount()
            self.serial_table.insertRow(row)
            values = [
                data["SN"], data["IMEI"], data["ICCID"], data["source_topic"],
                data["first_seen"], data["last_seen"], str(data["hit_count"]),
            ]
            for column, value in enumerate(values):
                item = QTableWidgetItem(value)
                item.setToolTip(value)
                if column == 0:
                    item.setData(Qt.UserRole, data["id"])
                self.serial_table.setItem(row, column, item)
        self.stat_labels["serials"].setText(str(total))

    def _on_serial_refresh(self):
        self._refresh_serial_table()
        self._append_log(f"序列号库已刷新，共 {self.serial_store.count() if self.serial_store else 0} 条记录")
        self.status_label.setText(f"序列号库已刷新：{self.serial_count_label.text()}")

    def _on_tab_changed(self, index: int):
        # 每次切到序列号库都重新读库，避免错过其他窗口/版本写入的数据
        if self.tabs.widget(index) is self.serials_tab:
            self._refresh_serial_table()

    def _delete_selected_serial(self):
        if self.serial_store is None:
            return
        row = self.serial_table.currentRow()
        if row < 0 or self.serial_table.item(row, 0) is None:
            QMessageBox.information(self, "提示", "请先选择一条序列号记录")
            return
        record_id = int(self.serial_table.item(row, 0).data(Qt.UserRole))
        label = self.serial_table.item(row, 0).text() or f"ID {record_id}"
        if QMessageBox.question(self, "确认删除", f"确定删除序列号记录「{label}」吗？") != QMessageBox.Yes:
            return
        self.serial_store.delete(record_id)
        self._append_log(f"已删除序列号记录：{label}")
        self._refresh_serial_table()

    def _clear_serials(self):
        if self.serial_store is None:
            return
        total = self.serial_store.count()
        if total == 0:
            QMessageBox.information(self, "提示", "序列号库当前为空")
            return
        if QMessageBox.question(
            self, "确认清空", f"将删除全部 {total} 条序列号记录，此操作不可恢复。确定继续吗？"
        ) != QMessageBox.Yes:
            return
        self.serial_store.clear()
        self._append_log(f"已清空序列号库（{total} 条）")
        self._refresh_serial_table()

    def _export_serials_csv(self):
        if self.serial_store is None:
            return
        rows = self.serial_store.rows(self.serial_search_edit.text().strip())
        if not rows:
            QMessageBox.information(self, "提示", "当前没有可导出的序列号记录")
            return
        filename, _ = QFileDialog.getSaveFileName(
            self, "导出序列号", f"mqtt_serials_{datetime.now():%Y%m%d_%H%M%S}.csv", "CSV 文件 (*.csv)"
        )
        if not filename:
            return
        try:
            with open(filename, "w", newline="", encoding="utf-8-sig") as handle:
                writer = csv.writer(handle)
                writer.writerow(["SN", "IMEI", "ICCID", "来源主题", "首次时间", "最近时间", "命中次数"])
                for data in rows:
                    writer.writerow([
                        data["SN"], data["IMEI"], data["ICCID"], data["source_topic"],
                        data["first_seen"], data["last_seen"], data["hit_count"],
                    ])
            self._append_log(f"序列号库已导出：{filename}")
            self.status_label.setText(f"已导出 {len(rows)} 条序列号记录")
        except Exception as exc:
            QMessageBox.warning(self, "导出失败", str(exc))

    # ---------------- 日志与统计 ----------------
    def _append_log(self, text: str):
        stamp = datetime.now().strftime("%H:%M:%S")
        self.log_edit.appendPlainText(f"[{stamp}] {text}")
        self.log_edit.moveCursor(QTextCursor.End)

    def _update_stats(self):
        self.stat_labels["status"].setText("已连接" if self._connected else "未连接")
        if self.connected_at and self._connected:
            seconds = int((datetime.now() - self.connected_at).total_seconds())
            self.stat_labels["duration"].setText(f"{seconds // 60} 分 {seconds % 60} 秒")
        else:
            self.stat_labels["duration"].setText("-")
        self.stat_labels["received"].setText(str(self.received_count))
        self.stat_labels["published"].setText(str(self.published_count))
        self.stat_labels["bytes"].setText(f"{self.byte_count:,} B")
        self.stat_labels["subs"].setText(str(len(self.mqtt.subscriptions)))
        self.stat_labels["visible"].setText(f"{self.table.rowCount()} / {len(self.messages)}")

    # ---------------- 配置持久化 ----------------
    def _load_settings(self):
        s = self.settings
        self.host_edit.setText(s.value("host", "127.0.0.1"))
        self.port_spin.setValue(int(s.value("port", 1883)))
        self.client_id_edit.setText(s.value("client_id", ""))
        if not self.client_id_edit.text():
            self._generate_client_id()
        self.username_edit.setText(s.value("username", ""))
        remember = s.value("remember", False, type=bool)
        self.remember_check.setChecked(remember)
        self.password_edit.setText(s.value("password", "") if remember else "")
        self.version_combo.setCurrentText(s.value("protocol", "3.1.1"))
        self.keepalive_spin.setValue(int(s.value("keepalive", 60)))
        self.clean_check.setChecked(s.value("clean", True, type=bool))
        self.tls_check.setChecked(s.value("tls", False, type=bool))
        self.insecure_check.setChecked(s.value("insecure", False, type=bool))
        self.sub_topic_edit.setText(s.value("sub_topic", ""))
        self.sub_qos_combo.setCurrentIndex(int(s.value("sub_qos", 0)))
        self.pub_topic_edit.setText(s.value("pub_topic", ""))
        self.pub_qos_combo.setCurrentIndex(int(s.value("pub_qos", 0)))
        self.retain_check.setChecked(s.value("retain", False, type=bool))
        self.payload_mode_combo.setCurrentText(s.value("payload_mode", "文本"))
        saved_subs = s.value("subscriptions", [])
        if isinstance(saved_subs, str):
            saved_subs = [saved_subs]
        restored = {}
        for entry in saved_subs or []:
            if "|" in entry:
                topic, qos = entry.rsplit("|", 1)
                try:
                    restored[topic] = int(qos)
                    self.sub_counts[topic] = 0
                except ValueError:
                    continue
        self.mqtt.set_subscriptions(restored)
        self._load_profiles()
        last_profile = str(s.value("last_profile", ""))
        if last_profile in self.profiles:
            self._apply_profile_config(self.profiles[last_profile])
        self._update_payload_size()

    def _save_settings(self):
        s = self.settings
        s.setValue("host", self.host_edit.text().strip())
        s.setValue("port", self.port_spin.value())
        s.setValue("client_id", self.client_id_edit.text().strip())
        s.setValue("username", self.username_edit.text().strip())
        s.setValue("remember", self.remember_check.isChecked())
        s.setValue("password", self.password_edit.text() if self.remember_check.isChecked() else "")
        s.setValue("protocol", self.version_combo.currentText())
        s.setValue("keepalive", self.keepalive_spin.value())
        s.setValue("clean", self.clean_check.isChecked())
        s.setValue("tls", self.tls_check.isChecked())
        s.setValue("insecure", self.insecure_check.isChecked())
        s.setValue("sub_topic", self.sub_topic_edit.text().strip())
        s.setValue("sub_qos", self.sub_qos_combo.currentIndex())
        s.setValue("pub_topic", self.pub_topic_edit.text().strip())
        s.setValue("pub_qos", self.pub_qos_combo.currentIndex())
        s.setValue("retain", self.retain_check.isChecked())
        s.setValue("payload_mode", self.payload_mode_combo.currentText())
        s.setValue("subscriptions", [f"{topic}|{qos}" for topic, qos in self.mqtt.subscriptions.items()])
        s.setValue("profiles_json", json.dumps(
            [{"name": name, "config": config} for name, config in self.profiles.items()],
            ensure_ascii=False,
        ))
        s.setValue("last_profile", self.profile_combo.currentText() if self.profile_combo.count() else "")
        s.sync()

    def closeEvent(self, event):
        self._save_settings()
        self.mqtt.close()
        if self.serial_store is not None:
            self.serial_store.close()
        super().closeEvent(event)


def main():
    app = QApplication(sys.argv)
    app.setApplicationName("MQTT Studio")
    window = MainWindow()
    window.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()

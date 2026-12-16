"""MQTT 客户端封装：连接探测与 paho 网络线程通过 Qt 信号与界面通信。"""

from __future__ import annotations

import queue
import socket
import ssl
import threading
import time
import uuid
from datetime import datetime

from paho.mqtt.client import CallbackAPIVersion, Client, MQTTv311, MQTTv5
from PySide6.QtCore import QObject, QTimer, Signal

CONNECT_TIMEOUT_MS = 5000


class ConnectProbe(QObject):
    """在独立线程里并发探测 DNS 返回的所有地址，优先采用最快可用地址。"""

    succeeded = Signal(str)  # 返回探测成功的 IP
    failed = Signal(str)

    def __init__(self, host: str, port: int, timeout: float = 5, parent=None):
        super().__init__(parent)
        self.host = host.strip()
        self.port = int(port)
        self.timeout = float(timeout)

    def start(self):
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self):
        try:
            infos = socket.getaddrinfo(self.host, self.port, type=socket.SOCK_STREAM)
        except Exception as exc:
            self.failed.emit(f"无法解析服务器地址：{exc}")
            return

        results: queue.Queue = queue.Queue()

        def try_address(family, socktype, proto, sockaddr):
            sock = None
            try:
                sock = socket.socket(family, socktype, proto)
                sock.settimeout(self.timeout)
                sock.connect(sockaddr)
                results.put((True, sockaddr[0]))
            except Exception as exc:
                results.put((False, str(exc)))
            finally:
                if sock is not None:
                    try:
                        sock.close()
                    except Exception:
                        pass

        for family, socktype, proto, _canonname, sockaddr in infos:
            threading.Thread(
                target=try_address, args=(family, socktype, proto, sockaddr), daemon=True
            ).start()

        deadline = time.monotonic() + self.timeout
        last_error = None
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                break
            try:
                ok, value = results.get(timeout=remaining)
            except queue.Empty:
                break
            if ok:
                self.succeeded.emit(str(value))
                return
            last_error = value
        self.failed.emit(f"无法连接 {self.host}:{self.port}（{last_error or '连接被拒绝'}）")


class MqttClient(QObject):
    connected = Signal()
    disconnected = Signal(str)
    connectFailed = Signal(str)
    messageReceived = Signal(str, str, int, bool, str, str)
    subscribed = Signal(str, int)
    unsubscribed = Signal(str)
    log = Signal(str)

    def __init__(self, parent=None):
        super().__init__(parent)
        self._client: Client | None = None
        self._connected = False
        self._subscriptions: dict[str, int] = {}
        self._attempt = 0
        self._pending_config: dict | None = None
        self._pending_host = ""
        self._pending_port = 0
        self._probes: list[ConnectProbe] = []
        self._connect_timer = QTimer(self)
        self._connect_timer.setSingleShot(True)
        self._connect_timer.timeout.connect(self._on_connect_timeout)

    @property
    def is_connected(self) -> bool:
        return self._connected and self._client is not None and self._client.is_connected()

    @property
    def subscriptions(self) -> dict[str, int]:
        return dict(self._subscriptions)

    # ---------- 连接 ----------
    def connect_to(self, *, host, port, client_id, username, password, keepalive,
                   clean_session, protocol, use_tls, insecure_tls):
        self._attempt += 1
        attempt = self._attempt
        self._connect_timer.stop()
        if self._client is not None:
            try:
                self._client.loop_stop()
            except Exception:
                pass
            self._client = None

        self._connected = False
        host = host.strip()
        self._pending_host = host
        self._pending_port = int(port)
        self._pending_config = dict(
            host=host, port=int(port), client_id=client_id, username=username,
            password=password, keepalive=keepalive, clean_session=clean_session,
            protocol=protocol, use_tls=use_tls, insecure_tls=insecure_tls,
        )
        self.log.emit(f"正在检查 {host}:{port}（5 秒超时）...")

        probe = ConnectProbe(host, int(port), timeout=5, parent=self)
        self._probes.append(probe)
        probe.succeeded.connect(lambda ip, a=attempt: self._on_probe_success(a, ip))
        probe.failed.connect(lambda msg, a=attempt: self._on_probe_failed(a, msg))
        probe.succeeded.connect(lambda p=probe: self._forget_probe(p))
        probe.failed.connect(lambda p=probe: self._forget_probe(p))
        self._connect_timer.start(CONNECT_TIMEOUT_MS)
        probe.start()

    def disconnect(self):
        self._connect_timer.stop()
        self._attempt += 1
        if self._client is None:
            return
        self._client.disconnect()
        self.log.emit("已发送断开连接请求")

    def _forget_probe(self, probe: ConnectProbe):
        if probe in self._probes:
            self._probes.remove(probe)

    def _on_probe_success(self, attempt: int, resolved_ip: str):
        if attempt != self._attempt or not self._connect_timer.isActive():
            return
        config = self._pending_config
        if config is None:
            return
        try:
            self._start_paho(config, attempt, resolved_ip)
        except Exception as exc:
            self._connect_timer.stop()
            self.connectFailed.emit(str(exc))

    def _on_probe_failed(self, attempt: int, reason: str):
        if attempt != self._attempt or not self._connect_timer.isActive():
            return
        self._connect_timer.stop()
        self.connectFailed.emit(reason)

    def _on_connect_timeout(self):
        self._connect_timer.stop()
        self._attempt += 1  # 使迟到的探测结果和连接回调失效
        reason = f"连接超时（5 秒）：{self._pending_host}:{self._pending_port} 无响应，请检查服务器地址和端口"
        self.log.emit(reason)
        self.connectFailed.emit(reason)

    def _start_paho(self, config: dict, attempt: int, resolved_ip: str = ""):
        cid = config["client_id"].strip() or f"mqtt-studio-{uuid.uuid4().hex[:8]}"
        use_v5 = config["protocol"] == "5.0"
        client = Client(
            callback_api_version=CallbackAPIVersion.VERSION2,
            client_id=cid,
            clean_session=None if use_v5 else bool(config["clean_session"]),
            protocol=MQTTv5 if use_v5 else MQTTv311,
            userdata=attempt,
        )

        if config["username"]:
            client.username_pw_set(config["username"], config["password"] or None)
        if config["use_tls"]:
            client.tls_set(cert_reqs=ssl.CERT_NONE if config["insecure_tls"] else ssl.CERT_REQUIRED)
            if config["insecure_tls"]:
                client.tls_insecure_set(True)

        client.reconnect_delay_set(min_delay=2, max_delay=30)
        client.on_connect = self._on_connect
        client.on_disconnect = self._on_disconnect
        client.on_connect_fail = self._on_connect_fail
        client.on_message = self._on_message
        client.on_subscribe = self._on_subscribe
        client.on_unsubscribe = self._on_unsubscribe

        self._client = client
        if resolved_ip and resolved_ip != config["host"]:
            # 某些域名会解析出不可达的 IPv6 和可用的 IPv4，paho 默认先试 IPv6 会卡很久。
            # 这里复用探测阶段确认可用的 IP，同时保留原域名供 TLS SNI 使用。
            client._create_socket_connection = (
                lambda ip=resolved_ip, port=config["port"]: socket.create_connection((ip, port), timeout=5)
            )
        client.connect_async(config["host"], config["port"], int(config["keepalive"]))
        client.loop_start()
        self.log.emit(f"正在连接 {config['host']}:{config['port']}（客户端 ID：{cid}）...")

    # ---------- 订阅 / 发布 ----------
    def subscribe(self, topic: str, qos: int) -> bool:
        topic = topic.strip()
        if not topic:
            return False
        self._subscriptions[topic] = qos
        if not self.is_connected:
            self.log.emit(f"订阅 {topic} 已保存，连接成功后自动生效")
            return True
        result, _mid = self._client.subscribe(topic, qos)
        if result != 0:
            self.log.emit(f"订阅 {topic} 失败：错误码 {result}")
            return False
        return True

    def unsubscribe(self, topic: str):
        self._subscriptions.pop(topic, None)
        if self.is_connected:
            self._client.unsubscribe(topic)

    def clear_subscriptions(self):
        for topic in list(self._subscriptions):
            self.unsubscribe(topic)

    def set_subscriptions(self, subscriptions: dict[str, int]):
        self._subscriptions = dict(subscriptions)

    def publish(self, topic: str, payload: bytes, qos: int, retain: bool) -> bool:
        if not self.is_connected:
            self.log.emit("发布失败：当前未连接服务器")
            return False
        info = self._client.publish(topic.strip(), payload, qos=qos, retain=retain)
        if info.rc != 0:
            self.log.emit(f"发布失败：错误码 {info.rc}")
            return False
        return True

    # ---------- paho 回调（网络线程） ----------
    def _on_connect(self, client, userdata, flags, reason_code, properties=None):
        if userdata != self._attempt:
            client.disconnect()
            return
        self._connect_timer.stop()
        failure = getattr(reason_code, "is_failure", None)
        ok = (not failure) if failure is not None else (reason_code == 0)
        if not ok:
            self.connectFailed.emit(f"服务器拒绝连接：{reason_code}")
            return
        self._connected = True
        self.connected.emit()
        self.log.emit("连接成功")
        for topic, qos in list(self._subscriptions.items()):
            client.subscribe(topic, qos)

    def _on_connect_fail(self, client, userdata):
        if userdata != self._attempt:
            return
        self._connect_timer.stop()
        self.connectFailed.emit("无法连接服务器，请检查地址、端口和网络")

    def _on_disconnect(self, client, userdata, disconnect_flags, reason_code, properties=None):
        self._connected = False
        if reason_code == 0:
            self.disconnected.emit("已断开连接")
            self.log.emit("连接已断开")
        else:
            self.disconnected.emit(f"连接断开（{reason_code}），正在自动重连")
            self.log.emit(f"连接意外断开：{reason_code}，将自动重连")

    def _on_message(self, client, userdata, message):
        payload = message.payload
        text = payload.decode("utf-8", errors="replace")
        hex_text = payload.hex(" ")
        timestamp = datetime.now().strftime("%H:%M:%S.") + f"{datetime.now().microsecond // 1000:03d}"
        self.messageReceived.emit(message.topic, text, message.qos, message.retain, hex_text, timestamp)

    def _on_subscribe(self, client, userdata, mid, reason_code_list, properties=None):
        granted = []
        for code in reason_code_list or []:
            value = getattr(code, "value", code)
            granted.append(str(value))
        self.log.emit("订阅成功：QoS " + ", ".join(granted) if granted else "订阅成功")

    def _on_unsubscribe(self, client, userdata, mid, reason_code_list=None, properties=None):
        self.log.emit("已取消订阅")

    def close(self):
        self._connect_timer.stop()
        self._attempt += 1
        if self._client is not None:
            self._client.loop_stop()
            self._client = None

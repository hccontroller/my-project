const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mqtt = require('mqtt');

const PORT = Number(process.env.PORT || 3000);
const MQTT_HOST = process.env.MQTT_HOST || 'lbsmqtt.airm2m.com';
const MQTT_PORT = Number(process.env.MQTT_PORT || 1884);
let currentTopic = process.env.MQTT_TOPIC || '/hcdevu';
const MAX_MESSAGES = 1000;

const messages = [];
const sseClients = new Set();
const state = {
  brokerConnected: false,
  topic: currentTopic,
  received: 0,
  startedAt: Date.now(),
  lastError: ''
};

function nowStamp() {
  const d = new Date();
  return d.toLocaleTimeString('zh-CN', { hour12: false }) + '.' + String(d.getMilliseconds()).padStart(3, '0');
}

function status() {
  return {
    brokerConnected: state.brokerConnected,
    topic: state.topic,
    received: state.received,
    retained: messages.length,
    startedAt: state.startedAt,
    lastError: state.lastError
  };
}

function writeSse(res, event, data) {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function broadcast(event, data) {
  for (const res of sseClients) {
    try { writeSse(res, event, data); } catch (_) { sseClients.delete(res); }
  }
}

function setTopic(topic) {
  const next = String(topic || '').trim();
  if (!next || next.length > 200) throw new Error('订阅主题无效');
  if (next === state.topic && state.brokerConnected) return status();
  if (state.brokerConnected && state.topic && state.topic !== next) {
    mqttClient.unsubscribe(state.topic);
  }
  state.topic = next;
  currentTopic = next;
  if (state.brokerConnected) {
    mqttClient.subscribe(next, { qos: 0 }, (err, granted) => {
      if (err) {
        state.lastError = `订阅失败：${err.message}`;
      } else {
        state.lastError = '';
      }
      broadcast('status', status());
    });
  }
  broadcast('status', status());
  return status();
}

const mqttClient = mqtt.connect(`mqtt://${MQTT_HOST}:${MQTT_PORT}`, {
  clientId: `web-relay-${crypto.randomBytes(5).toString('hex')}`,
  clean: true,
  reconnectPeriod: 3000,
  connectTimeout: 10000,
  keepalive: 60,
  protocolVersion: 4
});

mqttClient.on('connect', () => {
  state.brokerConnected = true;
  state.lastError = '';
  console.log(`[mqtt] connected to ${MQTT_HOST}:${MQTT_PORT}`);
  mqttClient.subscribe(state.topic, { qos: 0 }, (err) => {
    if (err) state.lastError = `订阅失败：${err.message}`;
    broadcast('status', status());
  });
  broadcast('status', status());
});

mqttClient.on('reconnect', () => {
  state.brokerConnected = false;
  broadcast('status', status());
});

mqttClient.on('close', () => {
  state.brokerConnected = false;
  broadcast('status', status());
});

mqttClient.on('offline', () => {
  state.brokerConnected = false;
  broadcast('status', status());
});

mqttClient.on('error', (err) => {
  state.lastError = err.message;
  state.brokerConnected = false;
  console.error('[mqtt] error:', err.message);
  broadcast('status', status());
});

mqttClient.on('message', (topic, payload, packet) => {
  const msg = {
    id: crypto.randomBytes(8).toString('hex'),
    time: nowStamp(),
    ts: Date.now(),
    topic,
    text: payload.toString('utf8'),
    qos: packet && typeof packet.qos === 'number' ? packet.qos : 0,
    retain: !!(packet && packet.retain),
    size: payload.length
  };
  messages.push(msg);
  if (messages.length > MAX_MESSAGES) messages.splice(0, messages.length - MAX_MESSAGES);
  state.received += 1;
  console.log(`[mqtt] message on ${topic}: ${msg.text.slice(0, 120)}`);
  broadcast('message', msg);
});

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';
  const root = __dirname;
  const filePath = path.normalize(path.join(root, rel));
  if (!filePath.startsWith(root)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const url = req.url || '/';
  const pathname = url.split('?')[0];

  if (pathname === '/api/status') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(status()));
    return;
  }

  if (pathname === '/api/messages') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ messages, status: status() }));
    return;
  }

  if (pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write(': connected\n\n');
    writeSse(res, 'status', status());
    for (const msg of messages) writeSse(res, 'message', msg);
    sseClients.add(res);
    const keepAlive = setInterval(() => {
      try { res.write(': keep-alive\n\n'); } catch (_) {}
    }, 20000);
    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
    return;
  }

  if (pathname === '/api/clear' && req.method === 'POST') {
    messages.length = 0;
    broadcast('status', status());
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, status: status() }));
    return;
  }

  if (pathname === '/api/subscribe' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 10000) req.destroy();
    });
    req.on('end', () => {
      try {
        const data = JSON.parse(body || '{}');
        const result = setTopic(data.topic);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, status: result }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return;
  }

  serveStatic(req, res, url);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[http] device board listening on 0.0.0.0:${PORT}`);
  console.log(`[mqtt] relay ${MQTT_HOST}:${MQTT_PORT} -> topic ${state.topic}`);
});

process.on('SIGTERM', () => {
  try { mqttClient.end(true); } catch (_) {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
});

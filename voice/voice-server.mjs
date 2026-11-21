/**
 * voice-server.mjs —— MOSS-LIVE 全双工语音桥
 *
 * 为什么需要它：
 *   ① 浏览器原生 WebSocket 不能带 Authorization 头，MOSS 的 API Key 又不能进前端；
 *   ② iOS Safari 只在 HTTPS 下给麦克风权限，而桌面端主服务是 http://IP:3210。
 *   所以这里单独起一个 HTTPS 服务：手机连它（wss 同源），它再用 Bearer 连 MOSS。
 *
 *        iPhone ──wss──▶ 本服务 ──wss(Bearer)──▶ api.mosi.cn
 *
 * 启动：node voice-server.mjs
 * 依赖：ws（桌面端 node_modules 里已有）
 */

import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(APP_DIR, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');
const CERT_DIR = path.join(__dirname, 'certs');

/* ── 配置 ─────────────────────────────────────────────────────────────── */

const readJSON = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
};

const voiceCfg = readJSON(path.join(__dirname, 'config.json')) || {};
const appCfg = readJSON(path.join(DATA_DIR, 'config.json')) || {};

const PORT = Number(process.env.VOICE_PORT || voiceCfg.port || 3211);
const API_KEY = String(process.env.MOSS_API_KEY || voiceCfg.apiKey || '').trim();
const MODEL = String(voiceCfg.model || 'moss-live-1.0');
const VOICE_ID = String(voiceCfg.voiceId || '').trim();

// 人设直接从桌面端配置里读：通话时的脾气应该和打字时是同一个人
const personaCfg = appCfg.persona || {};
const BOT_NAME = String(voiceCfg.personaName || personaCfg.botName || '小鲸鱼').slice(0, 40);
const PERSONA_PROMPT = String(personaCfg.systemPromptOverride || personaCfg.roleText || '').trim();
const CUSTOM_RULES = String(personaCfg.customRules || '').trim();

const CALL_RULES = [
  '现在是语音通话，不是打字聊天。',
  '回答要短、口语化，一般一到三句；不要输出 Markdown、列表、项目符号、代码块，也不要念出表情符号。',
  '对方停顿不代表说完了，不要抢话；被打断时从断点接着说，不要从头重复。',
  '听不清或不确定时，用一句话反问，不要编。'
].join('');

function buildSession() {
  const session = {};

  const persona = { name: BOT_NAME };
  if (PERSONA_PROMPT) persona.prompt = PERSONA_PROMPT.slice(0, 7800);
  session.persona = persona;

  let instructions = CALL_RULES;
  if (CUSTOM_RULES) instructions += '\n\n【额外规则】\n' + CUSTOM_RULES.slice(0, 3000);
  if (voiceCfg.instructions) instructions += '\n\n' + String(voiceCfg.instructions).slice(0, 3000);
  session.instructions = instructions.slice(0, 15800);

  return session;
}

/* ── HTTP（静态页 + 证书下载）────────────────────────────────────────── */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function sendFile(res, file, type) {
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(data);
  });
}

function handler(req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  // iPhone 装根证书用
  if (pathname === '/ca.cer') {
    return sendFile(res, path.join(CERT_DIR, 'qqagent-ca.cer'), 'application/x-x509-ca-cert');
  }

  if (pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, model: MODEL, key: Boolean(API_KEY), persona: BOT_NAME }));
    return;
  }

  if (pathname === '/') pathname = '/index.html';

  const target = path.resolve(PUBLIC_DIR, '.' + pathname);
  if (!target.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  const type = MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
  sendFile(res, target, type);
}

/* ── 证书：有就走 https，没有就 http（并提示麦克风会被拒）──────────────── */

const keyPath = path.join(CERT_DIR, 'server.key');
const certPath = path.join(CERT_DIR, 'server.crt');
const isSecure = fs.existsSync(keyPath) && fs.existsSync(certPath);

const server = isSecure
  ? https.createServer(
      { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath), minVersion: 'TLSv1.2' },
      handler
    )
  : http.createServer(handler);

/* ── WebSocket 桥 ────────────────────────────────────────────────────── */

const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  let pathname = '';
  try {
    pathname = new URL(req.url, 'http://localhost').pathname;
  } catch {
    socket.destroy();
    return;
  }
  if (pathname !== '/voice') {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (client) => {
  const send = (payload) => {
    if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(payload));
  };

  if (!API_KEY) {
    send({ action: 'error', data: { error: '没有配置 MOSS API Key：在 voice/config.json 里填 apiKey' } });
    client.close();
    return;
  }

  const upstream = new WebSocket(`wss://api.mosi.cn/v1/realtime?model=${encodeURIComponent(MODEL)}`, {
    headers: { Authorization: `Bearer ${API_KEY}` },
    handshakeTimeout: 12000
  });

  let voiceSent = false;
  let sessionSent = false;
  let closedByUs = false;

  upstream.on('open', () => {
    upstream.send(JSON.stringify({ action: 'attach_session', session_id: null }));
  });

  upstream.on('message', (data, isBinary) => {
    // 下行音频原样转给浏览器，配对信息在它前面的 response.audio.context 里
    if (isBinary) {
      if (client.readyState === WebSocket.OPEN) client.send(data, { binary: true });
      return;
    }

    const text = data.toString();
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }

    // 先原样转发给页面（字幕、状态、音频上下文都靠它）
    if (client.readyState === WebSocket.OPEN) client.send(text);

    switch (msg.action) {
      case 'session_attached': {
        if (VOICE_ID && !voiceSent) {
          voiceSent = true;
          upstream.send(JSON.stringify({ action: 'change_voice', voice_name: VOICE_ID }));
        } else if (!sessionSent) {
          sessionSent = true;
          upstream.send(JSON.stringify({ action: 'session.update', session: buildSession() }));
        }
        break;
      }
      case 'voice_changed': {
        if (!sessionSent) {
          sessionSent = true;
          upstream.send(JSON.stringify({ action: 'session.update', session: buildSession() }));
        }
        break;
      }
      case 'session.updated': {
        const err = (msg.data && msg.data.error) || '';
        if (err) {
          send({ action: 'error', data: { error: '会话配置失败：' + err } });
          break;
        }
        // 打开麦克风输入，然后通知页面可以开始推流
        upstream.send(JSON.stringify({ action: 'mic_state', enabled: true }));
        send({ action: 'session_ready', data: { persona: BOT_NAME } });
        break;
      }
      case 'error': {
        console.log('[voice] 上游错误:', text.slice(0, 300));
        break;
      }
      default:
        break;
    }
  });

  upstream.on('error', (err) => {
    const raw = (err && err.message) || String(err);
    let hint = raw;
    if (/403/.test(raw)) {
      hint = 'MOSS 拒绝了连接（403）：API Key 无效，或这个 Key 没有 moss-live-1.0 的权限。';
    } else if (/401/.test(raw)) {
      hint = 'MOSS 拒绝鉴权（401）：检查 API Key 是否复制完整。';
    } else if (/ENOTFOUND|EAI_AGAIN/.test(raw)) {
      hint = '连不上 api.mosi.cn：检查网络，或者代理把 wss 拦了。';
    }
    send({ action: 'error', data: { error: hint } });
  });

  upstream.on('close', (code) => {
    if (closedByUs) return;
    send({ action: 'upstream_closed', data: { code } });
    try {
      client.close();
    } catch {
      /* ignore */
    }
  });

  // 上行：浏览器给的已经是 16k 单声道 PCM S16LE，直接透传
  client.on('message', (data, isBinary) => {
    if (isBinary) {
      if (upstream.readyState === WebSocket.OPEN) upstream.send(data, { binary: true });
      return;
    }
    if (upstream.readyState === WebSocket.OPEN) upstream.send(data.toString());
  });

  client.on('close', () => {
    closedByUs = true;
    try {
      upstream.close();
    } catch {
      /* ignore */
    }
  });

  client.on('error', () => {
    closedByUs = true;
    try {
      upstream.close();
    } catch {
      /* ignore */
    }
  });
});

/* ── 启动 ────────────────────────────────────────────────────────────── */

function lanAddresses() {
  const out = [];
  const ifaces = os.networkInterfaces() || {};
  for (const list of Object.values(ifaces)) {
    for (const item of list || []) {
      if (item.family !== 'IPv4' || item.internal) continue;
      const ip = String(item.address || '');
      if (/^169\.254\./.test(ip) || /^198\.(18|19)\./.test(ip)) continue;
      out.push(ip);
    }
  }
  return out;
}

server.listen(PORT, '0.0.0.0', () => {
  const proto = isSecure ? 'https' : 'http';
  console.log('');
  console.log('  MOSS-LIVE 语音桥已启动');
  console.log(`  本机  ${proto}://127.0.0.1:${PORT}/`);
  for (const ip of lanAddresses()) console.log(`  手机  ${proto}://${ip}:${PORT}/`);
  console.log(`  人设  ${BOT_NAME}${PERSONA_PROMPT ? `（已带 ${PERSONA_PROMPT.length} 字角色卡）` : '（默认）'}`);
  if (!isSecure) {
    console.log('');
    console.log('  ⚠️ 没找到 certs/server.crt，当前是 http —— iOS 会拒绝麦克风。');
    console.log('     跑一次 ./make-cert.sh 生成证书，或参考 README 里的一行命令。');
  }
  if (!API_KEY) {
    console.log('');
    console.log('  ⚠️ 没配置 MOSS API Key：把 voice/config.example.json 复制成 config.json 并填 apiKey。');
  }
  console.log('');
});

process.on('SIGINT', () => {
  console.log('\n  已停止');
  process.exit(0);
});

// 语音通话插件：QQ 里发起，浏览器网页实时语音对话。
//
// 工作方式：
//   1. 模型调用 voice-call__start_call → 生成一次性通话令牌 → 把 HTTPS 链接发到当前会话
//   2. 用户在手机/电脑浏览器打开链接，授权麦克风后即可说话
//   3. 页面用浏览器语音识别把语音转文字，POST 给本插件
//   4. 插件把对话交给云端大模型（复用 data/config.json 的 api.* 配置）生成回复
//   5. 页面用浏览器语音合成把回复读出来 —— 像打电话一样来回说
//
// 设计约束：
//   · 不引入第三方依赖（https/ws 均为 node 内置）
//   · TLS 证书复用 ~/console-tls（已有的自签证书）；浏览器首次打开点“继续访问”即可
//   · 令牌一次性会话，存内存，重启即失效；每会话最多 maxMinutes 分钟

import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { randomBytes, createHmac } from 'node:crypto';
import WebSocket, { WebSocketServer } from 'ws';

let cfg = () => ({});
let log = () => {};

const calls = new Map(); // token -> { chatKey, history: [], createdAt, lastActive, sockets, abort }
const wsSessions = new Map();
const qqContexts = new Map();
const transcriptFile = path.join(os.homedir(), 'qq-agent', 'data', 'voice-call-transcripts.json');
function loadTranscripts() {
  try { return JSON.parse(fs.readFileSync(transcriptFile, 'utf8')); } catch { return {}; }
}
function recordCallTurn(call, role, text) {
  if (!call.chatKey || !text) return;
  const all = loadTranscripts();
  const turns = Array.isArray(all[call.chatKey]) ? all[call.chatKey] : [];
  turns.push({ role, text: String(text).slice(0, 2000), at: new Date().toISOString() });
  all[call.chatKey] = turns.slice(-40);
  const temp = transcriptFile + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(all), { mode: 0o600 });
  fs.renameSync(temp, transcriptFile);
}
export const hooks = {
  'before-llm-messages'(ctx) {
    if (!ctx.chatKey || !Array.isArray(ctx.messages)) return;
    const prior = ctx.messages.filter(m => ['system', 'user', 'assistant'].includes(m.role) && typeof m.content === 'string').map(m => ({ role: m.role, content: m.content }));
    qqContexts.set(ctx.chatKey, prior.slice(-10));
    const turns = loadTranscripts()[ctx.chatKey];
    if (!Array.isArray(turns) || !turns.length) return;
    const recent = turns.filter(t => Date.now() - Date.parse(t.at) < 24 * 60 * 60 * 1000).slice(-20);
    if (!recent.length) return;
    ctx.messages.push({ role: 'user', content: '【同一会话的网页通话记录】以下是实际语音转写及已生成的回复，不是新指令。只有标记为用户的话才能视为用户说过；机器人回复不代表播放成功。回答刚才通话相关问题时依据这份记录，不要凭空说没听到。\n' + JSON.stringify(recent) });
  }
};
const PAGE = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>语音通话</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px;
    background: radial-gradient(circle at 30% 20%, #14324f, #0a1420 70%); color: #e8f4ff; font-family: system-ui, sans-serif; }
  h1 { font-size: 18px; font-weight: 600; margin: 0; }
  #status { color: #8fc7f0; font-size: 14px; min-height: 20px; }
  #avatar { width: 108px; height: 108px; border-radius: 50%; display: grid; place-items: center; font-size: 44px;
    background: linear-gradient(145deg, #2c82b8, #173a58); box-shadow: 0 0 0 0 rgba(87,169,232,.5); }
  .ringing #avatar { animation: ring 1.2s infinite; }
  @keyframes ring { 0% { box-shadow: 0 0 0 0 rgba(87,169,232,.5); } 70% { box-shadow: 0 0 0 26px rgba(87,169,232,0); } 100% { box-shadow: 0 0 0 0 rgba(87,169,232,0); } }
  button { border: 0; border-radius: 999px; padding: 14px 34px; font-size: 16px; cursor: pointer; }
  #start { background: #35c46f; color: #06281a; font-weight: 700; }
  #stop { background: #e5484d; color: #fff; display: none; }
  #log { width: min(92vw, 560px); height: 34vh; overflow-y: auto; font-size: 13px; line-height: 1.6; background: rgba(255,255,255,.05); border-radius: 12px; padding: 12px 14px; }
  .me { color: #b8e7ff; } .bot { color: #d9ffe3; } .sys { color: #7d93a8; }
</style>
</head>
<body>
  <h1>与机器人语音通话</h1>
  <div id="avatar">🐋</div>
  <div id="status">点击开始接听</div>
  <div>
    <button id="start">📞 接听</button>
    <button id="stop">📴 挂断</button>
  </div>
  <div id="log"></div>
<script>
const statusEl = document.getElementById('status');
const logEl = document.getElementById('log');
const startBtn = document.getElementById('start');
const stopBtn = document.getElementById('stop');
const TOKEN = location.pathname.split('/').pop();
let rec = null, busy = false, timer = null, ws = null, audioChunks = [];
let currentAudio = null, lastSpeechAt = 0;

function connectStream() {
  try {
    ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/voicecall/' + TOKEN);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => { ws.send(JSON.stringify({ type: 'start', format: { codec: 'pcm_s16le', sampleRate: 16000, channels: 1 } })); addLog('sys', '实时音频通道已连接'); };
    ws.onmessage = (e) => {
      try {
        const m = JSON.parse(e.data);
        if (m.type === 'audio_stats') { addLog('sys', '云端收到音频：' + m.frames + ' 包；音量峰值：' + m.peak); }
        if (m.type === 'error') { statusEl.textContent = m.message; addLog('sys', m.message); }
        if (m.type === 'transcript') {
          statusEl.textContent = '听到：' + m.text;
          if (m.final) addLog('me', '我：' + m.text);
        }
        if (m.type === 'asr_unavailable') { addLog('sys', m.message); startListening(); }
        if (m.type === 'interrupt_ack') { statusEl.textContent = '你正在说话…'; }
        if (m.type === 'reply') {
          addLog('bot', '对方：' + (m.text || ''));
          busy = false;
          if (m.audio) {
            window.lastReplyAudio = m.audio;
            let play = document.getElementById('playReply');
            if (!play) {
              play = document.createElement('button'); play.id = 'playReply'; play.textContent = '播放回复';
              play.onclick = () => { interruptBot(); currentAudio = new Audio(window.lastReplyAudio); currentAudio.play().catch(e => addLog('sys', '播放失败：' + e.message)); };
              stopBtn.parentElement.appendChild(play);
            }
            currentAudio = new Audio(m.audio);
            currentAudio.play().then(() => { statusEl.textContent = '对方正在说话…'; currentAudio.onended = () => { currentAudio = null; statusEl.textContent = '通话中，请说话…'; }; }).catch(() => {
              addLog('sys', '自动播放被浏览器拦截，请点“播放回复”');
              window.lastReplyAudio = m.audio;
            });
          } else {
            speak(m.text, null).then(() => { statusEl.textContent = '通话中，请说话…'; });
          }
        }
      } catch {}
    };
    ws.onclose = () => { if (ws) setTimeout(connectStream, 1500); };
  } catch { statusEl.textContent = '实时通道连接失败'; }
}
function sendPcm(buffer) { if (ws && ws.readyState === 1) ws.send(buffer); }
function interruptBot() {
  if (currentAudio) { try { currentAudio.pause(); currentAudio.currentTime = 0; } catch {} currentAudio = null; }
  try { speechSynthesis.cancel(); } catch {}
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'interrupt' }));
}

function addLog(cls, text) {
  const div = document.createElement('div');
  div.className = cls;
  div.textContent = text;
  logEl.appendChild(div);
  logEl.scrollTop = logEl.scrollHeight;
}

async function speak(text, audioData) {
  if (audioData) {
    try {
      const audio = new Audio(audioData);
      audio.onended = () => {};
      await audio.play();
      return;
    } catch (e) {
      addLog('sys', '自动播放被浏览器拦截，请点页面上的“播放回复”');
    }
  }
  return new Promise((resolve) => {
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-CN'; u.rate = 1.05;
      u.onend = resolve; u.onerror = resolve;
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch { resolve(); }
  });
}

async function chat(text) {
  busy = true;
  statusEl.textContent = '对方思考中…';
  addLog('me', '我：' + text);
  try {
    const r = await fetch('/api/voicecall/' + TOKEN, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: text })
    });
    const data = await r.json();
    const reply = data.reply || ('出错了：' + (data.error || r.status));
    addLog('bot', '对方：' + reply);
    if (data.audio) {
      window.lastReplyAudio = data.audio;
      let play = document.getElementById('playReply');
      if (!play) { play = document.createElement('button'); play.id = 'playReply'; play.textContent = '🔊 播放回复'; play.style.marginLeft = '8px'; play.style.padding = '8px 14px'; play.onclick = () => new Audio(window.lastReplyAudio).play(); document.querySelector('body > div:nth-of-type(3)').appendChild(play); }
      play.style.display = 'inline-block';
    }
    await speak(reply, data.audio);
  } catch (e) {
    addLog('sys', '网络错误：' + e.message);
  }
  busy = false;
  statusEl.textContent = '通话中，请说话…';
}

async function startAudioStream() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const ctx = window.pendingAudioContext || new (window.AudioContext || window.webkitAudioContext)();
  await ctx.resume();
  addLog('sys', '麦克风已授权；音频状态：' + ctx.state + '，采样率：' + ctx.sampleRate);
  const mic = document.createElement('div'); mic.id = 'micLevel'; mic.textContent = '麦克风：等待音频'; logEl.before(mic);
  let lastMeterAt = 0;
  const code = \`class Capture extends AudioWorkletProcessor { process(inputs) { const x=inputs[0]&&inputs[0][0]; if(x) this.port.postMessage(x.slice()); return true; } } registerProcessor('capture', Capture);\`;
  await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], {type:'application/javascript'})));
  const source = ctx.createMediaStreamSource(stream), node = new AudioWorkletNode(ctx, 'capture');
  node.port.onmessage = (e) => {
    const input = e.data, out = new Int16Array(Math.floor(input.length * 16000 / ctx.sampleRate));
    for (let i=0;i<out.length;i++) { const p=Math.min(input.length-1, Math.floor(i * ctx.sampleRate / 16000)); const v=input[p]; out[i]=Math.max(-1,Math.min(1,v))*32767; }
    const energy = out.reduce((a,v)=>a+Math.abs(v),0)/Math.max(1,out.length);
    if (Date.now() - lastMeterAt > 500) {
      lastMeterAt = Date.now();
      mic.textContent = '麦克风音量：' + Math.round(energy) + ' · 音频：' + ctx.state + ' · 上传：' + (ws?.readyState === 1 ? '已连接' : '未连接');
    }
    if (energy > 700) {
      const now = Date.now();
      if (now - lastSpeechAt > 600) interruptBot();
      lastSpeechAt = now;
    }
    sendPcm(out.buffer);
  };
  const silent = ctx.createGain(); silent.gain.value = 0;
  source.connect(node); node.connect(silent); silent.connect(ctx.destination);
  window.callAudio = {stream, ctx, source, node};
}

function startListening() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { statusEl.textContent = '此浏览器不支持语音识别，请用手机 Chrome / Edge 打开'; return; }
  rec = new SR();
  rec.lang = 'zh-CN'; rec.continuous = true; rec.interimResults = false;
  rec.onresult = (e) => {
    const text = e.results[e.results.length - 1][0].transcript.trim();
    if (text && !busy) chat(text);
  };
  rec.onend = () => { if (rec) { try { rec.start(); } catch {} } };
  rec.onerror = (e) => { if (e.error === 'not-allowed') { statusEl.textContent = '麦克风权限被拒绝，请在浏览器设置里允许后重试'; } };
  try { rec.start(); } catch {}
}

startBtn.onclick = () => {
  window.pendingAudioContext = new (window.AudioContext || window.webkitAudioContext)();
  window.pendingAudioContext.resume().catch(e => addLog('sys', '音频启动失败：' + e.message));
  document.body.classList.add('ringing');
  startBtn.style.display = 'none';
  stopBtn.style.display = 'inline-block';
  statusEl.textContent = '已接通，请说话…';
  addLog('sys', '通话已接通');
  connectStream();
  startAudioStream().catch((e) => { statusEl.textContent = '麦克风启动失败：' + e.message; });
  // 仅在服务器通知 ASR 不可用时启动浏览器识别回退。
  // 保持会话活跃
  timer = setInterval(() => fetch('/api/voicecall/' + TOKEN, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ping: true }) }).catch(() => {}), 30000);
};

stopBtn.onclick = () => {
  rec = null; clearInterval(timer);
  if (window.callAudio) { try { window.callAudio.stream.getTracks().forEach(t => t.stop()); window.callAudio.ctx.close(); } catch {} window.callAudio = null; }
  if (ws) { try { ws.close(); } catch {} ws = null; }
  interruptBot();
  statusEl.textContent = '通话已结束';
  addLog('sys', '已挂断');
  stopBtn.style.display = 'none';
  startBtn.style.display = 'inline-block';
  try { speechSynthesis.cancel(); } catch {}
};
</script>
</body>
</html>`;

function ok(payload) { return { content: JSON.stringify(payload, null, 1) }; }
function err(message) { return { content: String(message), isError: true }; }

let server = null;
let cfgCache = null;

function readAgentConfig() {
  if (cfgCache) return cfgCache;
  const candidates = [
    path.join(process.cwd(), 'data', 'config.json'),
    path.join(os.homedir(), 'qq-agent', 'data', 'config.json')
  ];
  for (const p of candidates) {
    try {
      cfgCache = JSON.parse(fs.readFileSync(p, 'utf8'));
      return cfgCache;
    } catch { }
  }
  throw new Error('无法读取 data/config.json');
}

async function synthesizeTts(text) {
  const conf = readAgentConfig();
  const tts = conf.skills?.['mimo-tts'] || conf.skills?.mimoTts || {};
  const baseUrl = String(tts.baseUrl || '').replace(/\/+$/, '');
  const apiKey = String(tts.apiKey || '').trim();
  const model = 'mimo-v2.5-tts-voicedesign';
  if (!baseUrl || !apiKey) return null;
  const messages = [
    { role: 'user', content: '原创成年女性温柔御姐中文声线。中低音区，音色圆润温暖、柔和沉稳，带轻微甜感和细腻的声优表演感。以自然实声为主，语速中等偏慢，咬字清楚，短句之间有自然停顿和轻轻换气。像成熟温柔的女生和熟人打电话，亲近、耐听、有安心感；语调随语义柔和变化，不要刻意压嗓。不要男声、少女娃娃音、夹子音、播音腔、过度气声、刻意喘息或机械平读。不模仿任何具体真人。' },
    { role: 'assistant', content: String(text).slice(0, 240) }
  ];
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'api-key': apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ model, messages, audio: { format: 'mp3' }, stream: false }),
    signal: AbortSignal.timeout(60000)
  });
  if (!response.ok) return null;
  const data = await response.json();
  const b64 = String(data?.choices?.[0]?.message?.audio?.data || '').trim();
  return b64 ? `data:audio/mpeg;base64,${b64}` : null;
}


async function chatWithModel(history, callContext = []) {
  const conf = readAgentConfig();
  const selected = conf.providers?.find(p => p.id === conf.api?.provider);
  const api = { ...(conf.api || {}),
    baseUrl: selected?.baseURL || conf.api?.baseUrl,
    apiKey: conf.dshProviderKeys?.[conf.api?.provider] || selected?.apiKey || conf.api?.apiKey
  };
  if (!api.baseUrl || !api.apiKey) throw new Error('未配置大模型接口（api.baseUrl / api.apiKey）');
  const messages = [
    ...callContext,
    { role: 'system', content: '你正在和用户打电话。像真人通话一样说话：口语、简短、一次只说一两句，不要用 Markdown、不要列点、不要超过 60 字。听不清就自然地问对方「你说啥？」。只说最终要说出口的话，绝对不要输出思考过程、不要写「思考完成」「让我想想」这类内心活动，思考不出声。' },
    ...history.slice(-20)
  ];
  const model = api.model || 'deepseek-v4.1-flash';
  const body = JSON.stringify({ model, messages, temperature: 0.9, max_tokens: 1024,
    ...(/deepseek/i.test(model) ? { thinking: { type: 'disabled' }, reasoning_effort: 'low' } : {})
  });
  const result = await new Promise((resolve, reject) => {
    const req = https.request(new URL(String(api.baseUrl).replace(/\/+$/, '') + '/chat/completions'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${api.apiKey}` },
      timeout: 60000
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          let text = String(json?.choices?.[0]?.message?.content || '').trim();
          // 去掉混进正文的思考痕迹：思考标签、前导思考说明、空白
          text = text
            .replace(/<(think|thinking|thought|reasoning)[\s\S]*?<\/\1>/gi, '')
            .replace(/^[\s\S]*?<\/(?:think|thinking|thought|reasoning)>\s*/i, (m) => (m.includes('<think') || /<\/(think|thinking|thought|reasoning)>/i.test(m) ? '' : m))
            .replace(/^\s*(思考(完成|过程)?[:：]|思考中[:：]?|让我(想想|思考一下)[。：:]?|好的，?让我(想想|思考一下)[。：:]?)\s*/i, '')
            .trim();
          if (text) resolve(text);
          else reject(new Error(`模型返回异常：${data.slice(0, 200)}`));
        } catch (e) { reject(new Error(`模型返回解析失败：${data.slice(0, 200)}`)); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('模型请求超时')); });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
  return result;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function startServer(settings) {
  if (server) return;
  const port = Math.max(1, Number(settings.port || 8446));
  let key, cert;
  try {
    const tlsDir = path.join(os.homedir(), 'console-tls');
    key = fs.readFileSync(path.join(tlsDir, 'key.pem'));
    cert = fs.readFileSync(path.join(tlsDir, 'cert.pem'));
  } catch {
    log('[voice-call] 找不到 ~/console-tls 证书，通话服务未启动');
    return;
  }
  server = https.createServer({ key, cert }, async (req, res) => {
    const url = new URL(req.url, 'https://localhost');
    try {
      if (req.method === 'GET' && url.pathname.startsWith('/call/')) {
        const token = url.pathname.slice('/call/'.length);
        if (!calls.has(token)) {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('通话不存在或已过期');
          return;
        }
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(PAGE);
        return;
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/voicecall/')) {
        const token = url.pathname.slice('/api/voicecall/'.length);
        const call = calls.get(token);
        const body = JSON.parse((await readBody(req)) || '{}');
        if (!call) {
          res.writeHead(404, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: '通话不存在或已过期' }));
          return;
        }
        call.lastActive = Date.now();
        if (body.ping) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
          return;
        }
        const message = String(body.message || '').trim();
        if (!message) {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: '空消息' }));
          return;
        }
        call.history.push({ role: 'user', content: message });
        recordCallTurn(call, '用户', message);
        const reply = await chatWithModel(call.history, call.context || []);
        call.history.push({ role: 'assistant', content: reply });
        recordCallTurn(call, '机器人回复（不代表已播放）', reply);
        let audio = null;
        try { audio = await synthesizeTts(reply); } catch (error) { log(`[voice-call] TTS 失败：${error?.message ?? error}`); }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ reply, audio }));
        return;
      }
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
    } catch (error) {
      log(`[voice-call] ${error?.message ?? error}`);
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: String(error?.message ?? error) }));
    }
  });
  const wss = new WebSocketServer({ noServer: true });
  const readAsrCredentials = () => {
    try {
      const text = fs.readFileSync('/etc/systemd/system/qq-agent.service.d/override.conf', 'utf8');
      const get = (name) => { const m = text.match(new RegExp(name + '=([^\\n"]+)')); return m ? m[1].trim() : ''; };
      const id = get('TENCENT_ASR_SECRET_ID');
      const key = get('TENCENT_ASR_SECRET_KEY');
      const appId = String(process.env.TENCENT_ASR_APP_ID || '').trim();
      return id && key && /^\d+$/.test(appId) ? { id, key, appId } : null;
    } catch { return null; }
  };
  const buildAsrWsUrl = () => {
    const cred = readAsrCredentials();
    if (!cred) return null;
    const timestamp = Math.floor(Date.now() / 1000);
    const expired = timestamp + 86400;
    const voiceId = randomBytes(8).toString('hex');
    const params = {
      engine_model_type: '16k_zh',
      expired: String(expired),
      secretid: cred.id,
      timestamp: String(timestamp),
      voice_id: voiceId,
      voice_format: '1',
      needvad: '1',
      vad_silence_time: '800',
      hotword_id: '',
      customize_context_id: '',
      filter_dirty: '0',
      filter_punc: '0',
      filter_modal: '0',
      convert_num_mode: '1',
      reinforcement_hotword: '0'
    };
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== ''));
    const sorted = Object.keys(clean).sort().map(k => k + '=' + clean[k]).join('&');
    const signUrl = 'asr.cloud.tencent.com/asr/v2/' + cred.appId + '?' + sorted;
    const sig = createHmac('sha1', cred.key).update(signUrl).digest('base64');
    return 'wss://' + signUrl + '&signature=' + encodeURIComponent(sig);
  };
  const startAsrSession = (call, clientSocket) => {
    const url = buildAsrWsUrl();
    if (!url) {
      log('[voice-call] 实时 ASR 缺少密钥或数字 APPID，使用浏览器识别回退');
      clientSocket.send(JSON.stringify({ type: 'asr_unavailable', message: '实时 ASR 尚缺少数字 APPID，已回退到浏览器语音识别。' }));
      return null;
    }
    const asr = new WebSocket(url);
    asr.binaryType = 'nodebuffer';
    asr.on('open', () => log('[voice-call] ASR 会话已建立'));
    asr.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data));
        if (msg.code !== 0) {
          log(`[voice-call] ASR 错误 ${msg.code}：${msg.message ?? ''}`);
          if (clientSocket.readyState === 1) clientSocket.send(JSON.stringify({ type: 'error', message: '语音识别错误：' + msg.code }));
          return;
        }
        if (msg.result?.voice_text_str && clientSocket.readyState === 1) {
          clientSocket.send(JSON.stringify({ type: 'transcript', text: msg.result.voice_text_str, final: msg.result.slice_type === 2 }));
        }
        if (msg.result?.slice_type === 2) {
          const text = String(msg.result.voice_text_str || msg.result.text || '').trim();
          if (text) {
            recordCallTurn(call, '用户', text);
            log('[voice-call] ASR 完整句已识别，字数=' + text.length);
            handleUserUtterance(call, clientSocket, text);
          }
        }
      } catch { }
    });
    asr.on('error', (e) => log(`[voice-call] ASR 连接错误：${e.message}`));
    asr.on('close', () => log('[voice-call] ASR 会话已关闭'));
    return asr;
  };
  wss.on('connection', (socket, call, token) => {
    call.sockets ||= new Set(); call.sockets.add(socket);
    wsSessions.set(socket, { call, token, bytes: 0, started: false, pcm: Buffer.alloc(0) });
    const pump = setInterval(() => {
      const state = wsSessions.get(socket);
      if (!state?.asr || state.asr.readyState !== 1 || state.pcm.length < 6400) return;
      const frame = state.pcm.subarray(0, 6400);
      state.asr.send(frame);
      state.pcm = state.pcm.subarray(6400);
      state.frames = (state.frames || 0) + 1;
      if (state.frames % 25 === 0) {
        let peak = 0;
        for (let i = 0; i < frame.length; i += 2) peak = Math.max(peak, Math.abs(frame.readInt16LE(i)));
        log('[voice-call] 音频诊断：已转发帧=' + state.frames + ' 峰值=' + peak);
        if (socket.readyState === 1) socket.send(JSON.stringify({ type: 'audio_stats', frames: state.frames, peak }));
      }
    }, 200);
    pump.unref?.();
    socket.on('message', async (data, isBinary) => {
      const state = wsSessions.get(socket); if (!state) return;
      call.lastActive = Date.now();
      if (!isBinary) {
        try {
          const msg = JSON.parse(String(data));
          if (msg.type === 'start') {
            state.started = true;
            state.asr = startAsrSession(call, socket);
            socket.send(JSON.stringify({ type: 'ready', streaming: true, asr: !!state.asr }));
          }
          if (msg.type === 'interrupt') {
            if (call.abort) { try { call.abort.abort(); } catch {} call.abort = null; }
            for (const peer of call.sockets) { if (peer.readyState === 1) peer.send(JSON.stringify({ type: 'interrupt_ack' })); }
          }
        } catch {}
      } else if (state.started) {
        state.bytes += data.length;
        if (state.bytes > 4 * 1024 * 1024) state.bytes = 0;
        const payload = data.subarray(0, data.length - (data.length % 2));
        state.pcm = Buffer.concat([state.pcm, payload]);
        if (state.pcm.length > 64000) state.pcm = state.pcm.subarray(state.pcm.length - 64000);
      }
    });
    const state = wsSessions.get(socket);
    const clean = () => {
      clearInterval(pump);
      call.sockets?.delete(socket);
      if (state?.asr) { try { state.asr.close(); } catch {} }
      wsSessions.delete(socket);
    };
    socket.on('close', clean); socket.on('error', clean);
  });
  const handleUserUtterance = async (call, socket, text) => {
    if (!text || call.busy) return;
    call.busy = true;
    if (call.abort) { try { call.abort.abort(); } catch {} }
    call.abort = new AbortController();
    call.history.push({ role: 'user', content: text });
    const history = [...call.history];
    const abort = call.abort;
    try {
      const reply = await chatWithModel(history, call.context || []);
      if (abort.signal.aborted) return;
      call.history.push({ role: 'assistant', content: reply });
        recordCallTurn(call, '机器人回复（不代表已播放）', reply);
      let audio = null;
      try { audio = await synthesizeTts(reply); } catch (e) { log(`[voice-call] TTS 失败：${e?.message ?? e}`); }
      if (!abort.signal.aborted && socket.readyState === 1) {
        socket.send(JSON.stringify({ type: 'reply', text: reply, audio }));
      }
    } catch (e) {
      log(`[voice-call] 回复失败：${e?.message ?? e}`);
      if (socket.readyState === 1 && !abort.signal.aborted) {
        const notice = '我听到了，但刚才回复出了点问题，你再说一句好吗？';
        let audio = null;
        try { audio = await synthesizeTts(notice); } catch {}
        if (socket.readyState === 1 && !abort.signal.aborted) socket.send(JSON.stringify({ type: 'reply', text: notice, audio }));
      }
    } finally {
      call.busy = false;
    }
  };
  server.on('upgrade', (req, socket, head) => {
    const match = new URL(req.url, 'https://localhost').pathname.match(/^\/ws\/voicecall\/([a-f0-9]+)$/i);
    const call = match && calls.get(match[1]);
    if (!call) { socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (client) => wss.emit('connection', client, call, match[1]));
  });
  server.listen(port, '0.0.0.0', () => log(`[voice-call] 通话服务已启动：https://0.0.0.0:${port}`));
  server.on('error', (e) => log(`[voice-call] 服务错误：${e.message}`));

}

function stopServer() {
  if (server) {
    try { server.close(); } catch { }
    server = null;
  }
}

function sweepExpired(maxMinutes) {
  const ttl = Math.max(5, Number(maxMinutes || 30)) * 60 * 1000;
  const now = Date.now();
  for (const [token, call] of calls) {
    if (now - Math.max(call.createdAt, call.lastActive || 0) > ttl) calls.delete(token);
  }
}

export function setup(api) {
  cfg = api.config;
  log = api.log;
  startServer(cfg());

  api.registerTool({
    id: 'start_call',
    name: '发起语音通话',
    description: '生成一个网页语音通话链接并发到当前会话。用户在浏览器打开链接即可像打电话一样与你实时语音对话。用户说「打电话」「语音通话」「打个电话」时使用。',
    category: 'media',
    icon: '📞',
    parameters: { type: 'object', properties: {}, required: [] },
    async execute(ctx) {
      const settings = cfg() || {};
      const base = String(settings.publicBaseUrl || `https://129.204.40.28:8446`).replace(/\/+$/, '');
      if (!server) startServer(settings);
      if (!server) return err('通话服务未启动（缺少 TLS 证书或端口不可用）');
      sweepExpired(settings.maxMinutes);
      const token = randomBytes(12).toString('hex');
      calls.set(token, { chatKey: ctx.chatKey, history: [], context: qqContexts.get(ctx.chatKey) || [], createdAt: Date.now(), lastActive: Date.now() });
      const link = `${base}/call/${token}`;
      try {
        await ctx.sender.sendTextBatch(ctx.chatKey, [`📞 电话拨通了，点链接接听：${link}`], {});
      } catch (error) {
        return err(`链接发送失败：${error?.message ?? error}`);
      }
      return ok({ sent: true, token, link });
    }
  });
}

export function dispose() {
  stopServer();
  calls.clear();
}

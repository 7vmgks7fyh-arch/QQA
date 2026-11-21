/**
 * selftest.mjs —— 语音链路自检
 *
 * 做的事：用 MOSS 的 TTS 合成一句话，按实时速度喂给自己的语音桥，
 * 看模型能不能听见（input.transcript）并回答（output.transcript + 音频）。
 *
 * 这能一次性验证：API Key、音色、16k 上行格式、48k 下行、协议事件。
 *
 *   node selftest.mjs                 # 默认说一句"你好"
 *   node selftest.mjs "今天几号？"     # 自定义要说的话
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const KEY = process.env.MOSS_API_KEY || cfg.apiKey;
const MODEL = cfg.model || 'moss-live-1.0';
const PORT = Number(process.env.VOICE_PORT || cfg.port || 3211);
const TEXT = process.argv[2] || '喂，能听见我说话吗？';

const t0 = Date.now();
const log = (...args) => console.log(`+${((Date.now() - t0) / 1000).toFixed(1)}s`, ...args);

if (!KEY) {
  console.error('config.json 里没有 apiKey');
  process.exit(1);
}

const auth = { Authorization: `Bearer ${KEY}` };

/* ── 1. 找一个可用音色 ───────────────────────────────────────────────── */

async function pickVoice() {
  if (cfg.voiceId) return cfg.voiceId;
  const res = await fetch('https://api.mosi.cn/v1/audio/voices', { headers: auth });
  const data = await res.json();
  const first = (data.data || data.voices || [])[0];
  if (!first) throw new Error('这个账号没有可用音色：' + JSON.stringify(data).slice(0, 200));
  return first.id || first.voice_id;
}

/* ── 2. 合成一句话，拿到 PCM ─────────────────────────────────────────── */

async function synthesize(text, voiceId) {
  const res = await fetch('https://api.mosi.cn/v1/audio/speech', {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'moss-tts-1.5-flash',
      input: text,
      voice_id: voiceId,
      response_format: 'wav',
      delivery_method: 'audio'
    })
  });

  const type = res.headers.get('content-type') || '';
  let buffer;

  if (type.includes('application/json')) {
    const json = await res.json();
    if (!json.url) throw new Error('TTS 没有返回音频：' + JSON.stringify(json).slice(0, 200));
    const audioRes = await fetch(json.url);
    buffer = Buffer.from(await audioRes.arrayBuffer());
  } else if (res.ok) {
    buffer = Buffer.from(await res.arrayBuffer());
  } else {
    throw new Error(`TTS 失败 HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }

  return parseWav(buffer);
}

function parseWav(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('返回的不是 WAV');
  }
  let offset = 12;
  let fmt = null;
  let data = null;

  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;

    if (id === 'fmt ') {
      fmt = {
        format: buf.readUInt16LE(body),
        channels: buf.readUInt16LE(body + 2),
        sampleRate: buf.readUInt32LE(body + 4),
        bits: buf.readUInt16LE(body + 14)
      };
    } else if (id === 'data') {
      data = buf.subarray(body, Math.min(body + size, buf.length));
      break;
    }
    offset = body + size + (size % 2);
  }

  if (!fmt || !data) throw new Error('WAV 里找不到 fmt/data 块');
  if (fmt.bits !== 16) throw new Error('只支持 16bit WAV，实际 ' + fmt.bits);

  const samples = new Int16Array(data.buffer, data.byteOffset, Math.floor(data.length / 2));
  return { fmt, samples };
}

/* ── 3. 重采样到 16k ─────────────────────────────────────────────────── */

function to16k(samples, inRate, channels) {
  const mono = new Int16Array(Math.floor(samples.length / channels));
  for (let i = 0; i < mono.length; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += samples[i * channels + c];
    mono[i] = Math.round(sum / channels);
  }

  if (inRate === 16000) return mono;

  const ratio = inRate / 16000;
  const length = Math.floor(mono.length / ratio);
  const out = new Int16Array(length);
  for (let i = 0; i < length; i++) {
    const pos = i * ratio;
    const left = Math.floor(pos);
    const right = Math.min(left + 1, mono.length - 1);
    const frac = pos - left;
    out[i] = Math.round(mono[left] * (1 - frac) + mono[right] * frac);
  }
  return out;
}

/* ── 4. 喂给语音桥 ───────────────────────────────────────────────────── */

async function main() {
  const voiceId = await pickVoice();
  log('音色', voiceId);

  const tts = await synthesize(TEXT, voiceId);
  const pcm = to16k(tts.samples, tts.fmt.sampleRate, tts.fmt.channels);
  log(`合成完成：${tts.fmt.sampleRate}Hz/${tts.fmt.channels}ch → 16k 单声道，${(pcm.length / 16000).toFixed(1)} 秒`);

  const ws = new WebSocket(`wss://127.0.0.1:${PORT}/voice`, { rejectUnauthorized: false });
  let ready = false;
  let sentFrames = 0;
  let totalFrames = 0;
  let sawInput = false;
  let sawOutput = false;

  const finish = (reason) => {
    log('— 自检结束 —', reason);
    log('听见用户:', sawInput ? '是' : '否', '| 模型开口:', sawOutput ? '是' : '否');
    try {
      ws.close();
    } catch (err) {
      /* ignore */
    }
    setTimeout(() => process.exit(sawInput && sawOutput ? 0 : 2), 300);
  };

  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      log('下行音频', data.length, '字节');
      return;
    }
    const text = data.toString();
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    const action = msg.action;

    if (action === 'session_ready') {
      ready = true;
      log('会话就绪，开始播放合成的问句');
      totalFrames = Math.ceil(pcm.length / 320);
      const timer = setInterval(() => {
        if (sentFrames >= totalFrames) {
          clearInterval(timer);
          log('问句播放完毕，继续推静音等待回答');
          return;
        }
        const slice = pcm.subarray(sentFrames * 320, (sentFrames + 1) * 320);
        const frame = Buffer.alloc(640);
        Buffer.from(slice.buffer, slice.byteOffset, slice.length * 2).copy(frame);
        ws.send(frame);
        sentFrames += 1;
      }, 20);

      // 说完之后继续推静音，让模型判断停顿
      setTimeout(() => {
        const idle = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send(Buffer.alloc(640));
        }, 20);
        setTimeout(() => {
          clearInterval(idle);
          finish('20 秒到');
        }, 20000);
      }, totalFrames * 20 + 400);
      return;
    }

    if (action === 'input.transcript.updated' || action === 'input.transcript.done') {
      sawInput = true;
      log('听见用户：', msg.data.text);
      return;
    }
    if (action === 'output.transcript.updated') {
      sawOutput = true;
      log('模型说：', msg.data.text);
      return;
    }
    if (action === 'output.transcript.done') {
      log('（说完一句）', msg.data.text);
      return;
    }
    if (action === 'error') {
      log('错误：', JSON.stringify(msg.data));
      finish('上游报错');
      return;
    }
    if (action !== 'response.audio.context') {
      log('事件', action, JSON.stringify(msg.data || {}).slice(0, 120));
    }
  });

  ws.on('close', () => {
    if (ready) return;
    log('连接关闭');
    process.exit(1);
  });

  ws.on('error', (err) => {
    log('连接错误', err.message);
    process.exit(1);
  });

  setTimeout(() => finish('总超时'), 60000);
}

main().catch((err) => {
  console.error('自检失败：', err.message);
  process.exit(1);
});

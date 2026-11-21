import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

let cfg = () => ({});
let log = () => {};

function defaultHome() {
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(local, 'QQAgentVoice');
}

function loadRuntimeConfig() {
  const settings = cfg() || {};
  const configPath = String(settings.configPath || '').trim() || path.join(defaultHome(), 'config.json');
  let external;
  try {
    external = JSON.parse(fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(`无法读取音色配置 ${configPath}：${error?.message ?? error}`);
  }
  return {
    ...external,
    apiUrl: String(settings.apiUrl || external.apiUrl || 'http://127.0.0.1:9880').replace(/\/+$/, ''),
    maxChars: Math.max(1, Number(settings.maxChars || external.maxChars || 80)),
    fileTtlMinutes: Math.max(1, Number(settings.fileTtlMinutes || external.fileTtlMinutes || 15)),
    pathStyle: String(settings.pathStyle || external.pathStyle || 'file-url')
  };
}

function hasJapanese(text) {
  return /[\u3040-\u30ff\u31f0-\u31ff]/u.test(text);
}

function workDir() {
  return path.join(os.tmpdir(), 'qq-agent-voice');
}

function cleanupOld(dir, ttlMinutes) {
  try {
    const cutoff = Date.now() - ttlMinutes * 60 * 1000;
    for (const name of fs.readdirSync(dir)) {
      const item = path.join(dir, name);
      try { if (fs.statSync(item).mtimeMs < cutoff) fs.unlinkSync(item); } catch { }
    }
  } catch { }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 120000) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`HTTP ${response.status}${body ? `：${body.slice(0, 500)}` : ''}`);
  }
  return response;
}

function findChunk(buffer, id) {
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    if (chunkId === id) return { offset: offset + 8, size };
    offset += 8 + size + (size % 2);
  }
  return null;
}

function pcm16Mono16k(wav) {
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('GPT-SoVITS 返回的不是 WAV');
  }
  const fmt = findChunk(wav, 'fmt ');
  const data = findChunk(wav, 'data');
  if (!fmt || !data || fmt.size < 16) throw new Error('WAV 结构不完整');
  const format = wav.readUInt16LE(fmt.offset);
  const channels = wav.readUInt16LE(fmt.offset + 2);
  const sampleRate = wav.readUInt32LE(fmt.offset + 4);
  const bits = wav.readUInt16LE(fmt.offset + 14);
  if (format !== 1 || bits !== 16 || channels < 1 || sampleRate < 8000) {
    throw new Error(`暂不支持该 WAV 格式：format=${format}, channels=${channels}, rate=${sampleRate}, bits=${bits}`);
  }
  const frames = Math.floor(data.size / (channels * 2));
  const source = new Int16Array(frames);
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0;
    for (let channel = 0; channel < channels; channel++) {
      sum += wav.readInt16LE(data.offset + (frame * channels + channel) * 2);
    }
    source[frame] = Math.max(-32768, Math.min(32767, Math.round(sum / channels)));
  }
  const targetFrames = Math.max(1, Math.round(frames * 16000 / sampleRate));
  const pcm = Buffer.alloc(targetFrames * 2);
  for (let index = 0; index < targetFrames; index++) {
    const position = index * sampleRate / 16000;
    const left = Math.min(frames - 1, Math.floor(position));
    const right = Math.min(frames - 1, left + 1);
    const fraction = position - left;
    const value = Math.round(source[left] * (1 - fraction) + source[right] * fraction);
    pcm.writeInt16LE(Math.max(-32768, Math.min(32767, value)), index * 2);
  }
  const out = Buffer.alloc(44 + pcm.length);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + pcm.length, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(16000, 24);
  out.writeUInt32LE(32000, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(pcm.length, 40);
  pcm.copy(out, 44);
  return out;
}

function suspiciousWav(wav) {
  const frames = (wav.length - 44) / 2;
  const windowFrames = 8000;
  const active = [];
  const windows = Math.ceil(frames / windowFrames);
  for (let window = 0; window < windows; window++) {
    const start = window * windowFrames;
    const end = Math.min(frames, start + windowFrames);
    let sum = 0;
    for (let frame = start; frame < end; frame++) {
      const value = wav.readInt16LE(44 + frame * 2);
      sum += value * value;
    }
    const rms = Math.sqrt(sum / Math.max(1, end - start));
    if (rms >= 180) active.push(window);
  }
  const duration = frames / 16000;
  if (!active.length) return true;
  const first = active[0] * 0.5;
  const last = Math.min(duration, (active[active.length - 1] + 1) * 0.5);
  let maxGap = Math.max(first, duration - last);
  for (let i = 0; i + 1 < active.length; i++) maxGap = Math.max(maxGap, (active[i + 1] - active[i] - 1) * 0.5);
  return duration > 12 && (first > 5 || active.length / windows < 0.2 || (last - first) / duration < 0.4 || maxGap > 3);
}

async function synthesize(config, voice, text, language) {
  if (!fs.existsSync(String(voice.modelPath))) throw new Error(`模型文件不存在：${voice.modelPath}`);
  if (!fs.existsSync(String(voice.refAudioPath))) throw new Error(`参考音频不存在：${voice.refAudioPath}`);
  await fetchWithTimeout(
    `${config.apiUrl}/set_sovits_weights?weights_path=${encodeURIComponent(voice.modelPath)}`,
    {},
    120000
  );
  let lastError;
  for (const [method, seed] of [['cut5', 1234], ['cut5', 42], ['cut5', 20260928], ['cut1', 20260928]]) {
    try {
      const response = await fetchWithTimeout(`${config.apiUrl}/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          text_lang: language,
          ref_audio_path: voice.refAudioPath,
          prompt_text: voice.promptText,
          prompt_lang: voice.promptLang || language,
          text_split_method: method,
          batch_size: 1,
          top_k: 5,
          top_p: 0.85,
          temperature: 0.8,
          repetition_penalty: 1.2,
          speed_factor: Number(voice.speedFactor || 0.9),
          fragment_interval: 0.15,
          seed,
          media_type: 'wav',
          streaming_mode: false
        })
      }, 180000);
      const wav = pcm16Mono16k(Buffer.from(await response.arrayBuffer()));
      if (suspiciousWav(wav)) continue;
      return wav;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('连续生成异常静音音频');
}

function ok(payload) { return { content: JSON.stringify(payload, null, 1) }; }
function err(message) { return { content: String(message), isError: true }; }

export function setup(api) {
  cfg = api.config;
  log = api.log;
  api.registerTool({
    id: 'send_voice',
    name: '发语音',
    description: '使用用户自行训练的本地音色发送 QQ 原生语音。中文和含日文假名的文本会自动选择对应音色，也可用 language=zh/ja 强制指定。用于简短闲聊、问候、安慰和接梗；查询、办事、解释、报数字和代码时使用文字。',
    category: 'media',
    icon: '🔊',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '要念出的纯口语内容，建议不超过 80 字' },
        language: { type: 'string', enum: ['auto', 'zh', 'ja'], description: 'auto 自动识别，zh 中文，ja 日语' }
      },
      required: ['text']
    },
    async execute(ctx, args) {
      let config;
      try { config = loadRuntimeConfig(); }
      catch (error) { return err(error?.message ?? error); }
      const raw = String(args?.text ?? '').replace(/\s+/g, ' ').trim();
      if (!raw) return err('语音内容为空。');
      const requested = String(args?.language ?? 'auto').toLowerCase();
      const language = ['zh', 'ja'].includes(requested) ? requested : (hasJapanese(raw) ? 'ja' : 'zh');
      const voice = config.voices?.[language];
      if (!voice?.modelPath || !voice?.refAudioPath || !voice?.promptText) {
        return err(`${language === 'ja' ? '日语' : '中文'}音色尚未配置，本次改用文字回复。`);
      }
      const spoken = raw.slice(0, config.maxChars);
      const dir = workDir();
      await fsp.mkdir(dir, { recursive: true });
      cleanupOld(dir, config.fileTtlMinutes);
      const digest = createHash('sha1').update(spoken).digest('hex').slice(0, 12);
      const stamp = Date.now();
      const audio = path.join(dir, `voice-${stamp}-${digest}.wav`);
      try {
        const wav = await synthesize(config, voice, spoken, language);
        await fsp.writeFile(audio, wav);
      } catch (error) {
        log?.(`[self-trained-voice-reply] 合成失败：${error?.message ?? error}`);
        return err(`语音合成失败：${error?.message ?? error}。本次改用文字回复。`);
      }
      const fileRef = config.pathStyle === 'plain' ? audio : `file:///${audio.replace(/\\/g, '/')}`;
      try {
        await ctx.sender.sendMedia(ctx.chatKey, [{ type: 'record', data: { file: fileRef } }], {
          label: '[语音]', dedupeKey: `voice:${digest}:${stamp}`
        });
      } catch (error) {
        return err(`语音发送失败：${error?.message ?? error}。本次改用文字回复。`);
      }
      try {
        ctx.session?.sent?.push({ type: 'voice', text: '[语音]' });
        ctx.emit?.('session-update', ctx.session?.id);
      } catch { }
      return ok({ sent: true, language, voice: voice.name, chars: spoken.length, truncated: raw.length > config.maxChars });
    }
  });
}

export function available() {
  try {
    const config = loadRuntimeConfig();
    if (!config.voices?.zh && !config.voices?.ja) return { ok: false, reason: '尚未配置中文或日语音色' };
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error) };
  }
}

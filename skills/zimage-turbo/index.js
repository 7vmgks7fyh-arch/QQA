// OpenAI Images API 文生图：兼容 OpenAI 与 OpenAI-compatible 端点。
// 生成后下载到临时文件，再用宿主 sendImage 的 file 字段发送，避免大图走 base64 消息。
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';


const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_MODEL = 'gpt-image-1';
const DEFAULT_PROXY = 'http://127.0.0.1:7890';
const RETRYABLE_STATUSES = new Set([429]);
let cfg = () => ({});
let apiFetch = null;
let log = () => {};
const dispatcherCache = new Map();

export function setup(api) {
  cfg = api.config;
  apiFetch = api.fetch;
  log = api.log || (() => {});
  api.registerTool({
    id: 'generate',
    name: 'OpenAI 文生图',
    description: '使用 OpenAI Images API 或兼容端点生成图片，并直接发送到当前 QQ 会话。图片由本工具发送，不需要再调用发送工具。',
    category: 'media',
    icon: '🎨',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: '画面描述，写清主体、风格、构图和光线' },
        negative_prompt: { type: 'string', description: '可选：负面要求；兼容端点可能不支持' },
        size: { type: 'string', description: '可选尺寸，例如 1024x1024；优先使用技能设置' },
        quality: { type: 'string', enum: ['auto', 'low', 'medium', 'high'], description: '可选质量；优先使用技能设置' }
      },
      required: ['prompt']
    },
    async execute(ctx, args = {}) {
      const s = cfg() || {};
      const endpoint = resolveEndpoint(s);
      if (!endpoint.apiKey) return { content: '文生图尚未配置 API Key，请在技能设置中填写，或选择已保存的 OpenAI provider。', isError: true };
      if (!apiFetch) return { content: '文生图缺少 web_fetch 网络权限。', isError: true };
      const prompt = String(args.prompt || '').trim();
      if (!prompt) return { content: '请告诉我要生成什么图片。', isError: true };
      const model = String(s.model || DEFAULT_MODEL).trim();
      const size = String(args.size || s.size || '1024x1024').trim();
      const quality = String(args.quality || s.quality || 'auto').trim();
      const body = requestBody({ model, prompt, size, quality, negativePrompt: String(args.negative_prompt || s.negativePrompt || '').trim(), responseFormat: String(s.responseFormat || ''), extraFields: s.extraFields === true });
      try {
        const payload = await requestJson(endpoint.baseUrl + '/images/generations', endpoint.apiKey, { method: 'POST', body, timeoutMs: Number(s.timeoutMs) || 180000, proxyUrl: normalizeProxy(s.proxyUrl) });
        const image = extractImage(payload);
        if (!image) return { content: 'OpenAI 已返回结果，但没有找到图片数据：' + truncate(JSON.stringify(payload), 500), isError: true };
        const local = await materialize(image, Number(s.timeoutMs) || 180000, normalizeProxy(s.proxyUrl));
        try {
          await ctx.sender.sendImage(ctx.chatKey, { file: local.filePath, dataUrl: 'base64://' + local.b64 }, { note: 'OpenAI 生图' });
          try { ctx.session?.sent?.push({ type: 'image', text: '[图片:OpenAI 生图]', at: new Date().toLocaleTimeString('zh-CN', { hour12: false }) }); } catch {}
          log('OpenAI 图片已生成并发送：' + prompt.slice(0, 80));
          return { content: '图片已生成并发送到当前会话。' };
        } finally { await fs.unlink(local.filePath).catch(() => {}); }
      } catch (error) {
        log('OpenAI 生图失败：' + (error?.stack || error));
        return { content: 'OpenAI 生图失败：' + errorText(error), isError: true };
      }
    }
  });
}

export function available() {
  const e = resolveEndpoint(cfg() || {});
  return e.apiKey ? { ok: true } : { ok: false, reason: '缺少 OpenAI API Key' };
}

export function promptSections() {
  const ok = available().ok;
  return [{ id: 'openai-image-usage', title: '【画图唯一入口】OpenAI 文生图', priority: 62, content: [
    '【画图唯一入口】用户要求画图、生成图片、来一张图或画个 XX 时，必须调用 zimage-turbo__generate（OpenAI 文生图）。',
    '把描述整理成 prompt；图片由工具直接发到当前会话，不要再调用发送工具，也不要描述画面内容。',
    '不要调用不存在的 draw 工具，也不要使用搜索图片工具替代文生图。',
    ok ? '当前文生图已配置。只有工具实际报错时才如实转告一次，不要连续重试。' : '当前文生图尚未配置 API Key；有人要求画图时应如实说明配置未完成。'
  ].join('') }];
}

function resolveEndpoint(s) {
  const baseUrl = String(s.baseUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  const apiKey = String(s.apiKey || process.env.OPENAI_API_KEY || '').trim();
  return { baseUrl, apiKey };
}

async function requestJson(url, apiKey, options = {}) {
  const timeoutMs = options.timeoutMs || 180000;
  const deadline = Date.now() + timeoutMs;
  let attempt = 0;
  while (true) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(1, deadline - Date.now()));
    try {
      const res = await doFetch(url, { method: options.method || 'GET', headers: { Accept: 'application/json', Authorization: 'Bearer ' + apiKey, ...(options.body ? { 'Content-Type': 'application/json' } : {}) }, body: options.body ? JSON.stringify(options.body) : undefined, signal: controller.signal }, options.proxyUrl);
      const text = await res.text().catch(() => '');
      let payload; try { payload = text ? JSON.parse(text) : {}; } catch { payload = { raw: text }; }
      if (res.ok) return payload;
      const detail = payload?.error?.message || payload?.message || text || `HTTP ${res.status}`;
      if (!RETRYABLE_STATUSES.has(res.status) || attempt >= 1) throw new Error(`HTTP ${res.status}：${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
      const retryHeader = Number(res.headers.get('retry-after'));
      const retryBody = Number(payload?.retry_after);
      const waitMs = Math.min(60000, Math.max(1000, (Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : Number.isFinite(retryBody) && retryBody > 0 ? retryBody : 3) * 1000));
      if (Date.now() + waitMs + 1000 >= deadline) throw new Error(`HTTP ${res.status}：临时上游错误，剩余超时不足以安全重试。`);
      attempt++;
      log(`图片服务返回 HTTP ${res.status}，${Math.ceil(waitMs / 1000)} 秒后重试（${attempt}/2）`);
      await new Promise((resolve, reject) => { const id = setTimeout(resolve, waitMs); controller.signal.addEventListener('abort', () => { clearTimeout(id); reject(new Error('请求超时')); }, { once: true }); });
    } finally { clearTimeout(timer); }
  }
}

function extractImage(payload) {
  const first = Array.isArray(payload?.data) ? payload.data[0] : payload?.data;
  if (!first) return '';
  if (first.b64_json) return 'data:image/png;base64,' + first.b64_json;
  return String(first.url || first.image_url || first.image || '');
}

async function materialize(image, timeoutMs, proxyUrl) {
  let buffer; let mime = 'image/png';
  if (image.startsWith('data:image/')) { const m = image.match(/^data:(image\/[^;]+);base64,([\s\S]+)$/); if (!m) throw new Error('返回的 base64 图片格式无效'); mime = m[1]; buffer = Buffer.from(m[2], 'base64'); }
  else { const res = await doFetch(image, { headers: { Accept: 'image/*' }, signal: AbortSignal.timeout(timeoutMs) }, proxyUrl); if (!res.ok) throw new Error('图片下载失败：HTTP ' + res.status); mime = String(res.headers.get('content-type') || mime).split(';')[0]; buffer = Buffer.from(await res.arrayBuffer()); }
  const ext = /jpe?g/i.test(mime) ? '.jpg' : /webp/i.test(mime) ? '.webp' : '.png';
  const filePath = path.join(os.tmpdir(), 'openai-image-' + Date.now() + '-' + crypto.randomUUID() + ext);
  await fs.writeFile(filePath, buffer);
  return { filePath, b64: buffer.toString('base64'), bytes: buffer.length };
}

async function doFetch(url, init, proxyUrl) {
  const dispatcher = await getDispatcher(proxyUrl);
  if (dispatcher) { try { return await apiFetch(url, { ...init, dispatcher }); } catch (e) { if (!/dispatcher|unsupported|option/i.test(String(e?.message || e))) throw e; log('宿主 fetch 不支持代理 dispatcher，退回直连'); } }
  return apiFetch(url, init);
}
async function getDispatcher(proxyUrl) {
  if (!proxyUrl) return null;
  if (dispatcherCache.has(proxyUrl)) return dispatcherCache.get(proxyUrl);
  let d = null; try { const { ProxyAgent } = await import('undici'); d = new ProxyAgent({ uri: proxyUrl }); } catch (e) { log('创建代理失败，将直连：' + errorText(e)); }
  dispatcherCache.set(proxyUrl, d); return d;
}
function normalizeProxy(v) { const raw = String(v ?? '').trim(); if (!raw) return DEFAULT_PROXY; if (/^(direct|none|off|no|-)$/i.test(raw)) return ''; return /^https?:\/\//i.test(raw) ? raw : 'http://' + raw; }
function shouldRetryStatus(status) { return RETRYABLE_STATUSES.has(Number(status)); }
function requestBody({ model, prompt, size = '1024x1024', quality = 'auto', negativePrompt = '', responseFormat = '', extraFields = false }) { const body = { model, prompt, n: 1, size, quality }; if (extraFields && negativePrompt) body.negative_prompt = negativePrompt; if (extraFields && responseFormat) body.response_format = responseFormat; return body; }
function truncate(v, n) { const s = String(v ?? ''); return s.length > n ? s.slice(0, n) + '…' : s; }
function errorText(e) { return String(e?.name === 'AbortError' ? '请求超时' : e?.message || e || '未知错误'); }
export const internals = { resolveEndpoint, extractImage, normalizeProxy, shouldRetryStatus, requestBody };

// 分享链接「打开网页读正文」的各平台解析器。
//
// 设计原则：
//   1) **没有一家平台的私有接口是必须的** —— 每个平台都先试自己的接口，失败一律退回
//      通用的 og: 元信息解析。这样接口变了不会整个功能失效，只是回退成"标题+摘要"。
//   2) 解析器只做纯 HTTP，不碰 core、不碰 onebot。抓回来的东西统一裁剪成短文本。
//   3) 所有网络调用都带超时；任何异常都收敛成 { ok:false, error }，绝不外抛。
//
// 返回结构（统一）：
//   { ok, platform, url(最终地址), title, author, text, stats, images[], via }

import { detectPlatform } from './card.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const MAX_HTML = 900 * 1024;

// 米游社的 bbs-api 不带头就 403；这几个头是它认的最小集合。
const MIYOUSHE_HEADERS = {
  referer: 'https://www.miyoushe.com/',
  'x-rpc-app_version': '2.71.1',
  'x-rpc-client_type': '4',
  'x-rpc-language': 'zh-cn'
};

function decodeEntities(s) {
  return String(s ?? '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, n) => {
      const code = n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&');
}

function squash(s, max = 1200) {
  return decodeEntities(String(s ?? ''))
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** 米游社帖子的 content 有时是一段 JSON（{"describe":"…","imgs":[…] }），扒成人话。 */
function unwrapJsonText(raw) {
  const s = String(raw ?? '').trim();
  if (!s.startsWith('{') && !s.startsWith('[')) return squash(s, 900);
  try {
    const obj = JSON.parse(s);
    const bits = [];
    const walk = (v, depth) => {
      if (depth > 3 || v == null) return;
      if (typeof v === 'string') { const t = squash(v, 400); if (t && !/^https?:/i.test(t)) bits.push(t); return; }
      if (Array.isArray(v)) { v.slice(0, 6).forEach((x) => walk(x, depth + 1)); return; }
      if (typeof v === 'object') { for (const k of ['describe', 'text', 'content', 'title', 'desc']) walk(v[k], depth + 1); }
    };
    walk(obj, 0);
    const joined = [...new Set(bits)].join(' / ').trim();
    if (joined) return joined.slice(0, 900);
  } catch { /* 不是 JSON，按纯文本处理 */ }
  return squash(s, 900);
}

// 反爬 / 风控页识别。这类页面「长得像正常网页」——有 <title>、有正文，
// 但内容全是「百度安全验证」之类；若当成成功，模型会以为帖子标题就叫「百度安全验证」，
// 比直接报「打不开」更糟。所以宁可拒绝，也不给假信息。
const BLOCK_TITLE_RE = /(百度安全验证|安全验证|请输入验证码|请完成验证|访问过于频繁|请求过于频繁|Access Denied|Attention Required|Just a moment|403 Forbidden|网页无法访问|页面不存在)/i;
const BLOCK_BODY_RE = /(百度安全验证|cf-browser-verification|challenge-platform|__cf_chl)/i;

/** 从 HTML 里挖 og: / twitter: / <title> / description。 */
export function metaFromHtml(html) {
  const out = { title: '', desc: '', site: '', images: [] };
  const grab = (re) => {
    const m = html.match(re);
    return m ? decodeEntities(m[1] ?? m[2] ?? '') : '';
  };
  out.title = grab(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*)["']/i)
    || grab(/<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:title["']/i)
    || grab(/<title[^>]*>([\s\S]*?)<\/title>/i);
  out.desc = grab(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i)
    || grab(/<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:description["']/i)
    || grab(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i);
  out.site = grab(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']*)["']/i);
  for (const m of html.matchAll(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']*)["']/gi)) {
    if (out.images.length < 4) out.images.push(decodeEntities(m[1]));
  }
  const title = squash(out.title, 200);
  const blocked = BLOCK_TITLE_RE.test(title) || BLOCK_BODY_RE.test(html.slice(0, 8000));
  return { title, desc: squash(out.desc, 1200), site: squash(out.site, 60), images: out.images, blocked };
}

/** 判定一次解析结果是不是「反爬页伪装的成功」。命中返回 `{error}`，否则 null。 */
function judgeBlocked(r) {
  if (!r) return null;
  const title = String(r.title || '');
  const probe = String(r.text || '').slice(0, 500);
  if (r.blocked || BLOCK_TITLE_RE.test(title) || BLOCK_BODY_RE.test(probe)) {
    return { error: `被网站反爬拦截（${title || '安全验证页'}）` };
  }
  return null;
}

async function readText(fetchImpl, url, { timeoutMs, headers = {}, redirect = 'follow', cookie = '' } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      redirect,
      signal: ac.signal,
      headers: {
        'user-agent': UA,
        'accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        'accept-language': 'zh-CN,zh;q=0.9',
        ...(cookie ? { cookie } : {}),
        ...headers
      }
    });
    const status = res.status;
    const finalUrl = res.url || url;
    const buf = Buffer.from(await res.arrayBuffer());
    return { status, finalUrl, location: res.headers.get('location') || '', text: buf.subarray(0, MAX_HTML).toString('utf8'), bytes: buf.length, contentType: res.headers.get('content-type') || '' };
  } finally {
    clearTimeout(timer);
  }
}

async function readJson(fetchImpl, url, { timeoutMs, headers = {} } = {}) {
  const r = await readText(fetchImpl, url, { timeoutMs, headers: { accept: 'application/json, text/plain, */*', ...headers } });
  if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
  return { ...r, json: JSON.parse(r.text) };
}

/**
 * 短链展开：**手动重定向**只读 Location 响应头，绝不去抓那页 HTML。
 * 原因：b23.tv / v.douyin.com 的落地页带风控，直接 GET 会 412，而 302 本身是干净的。
 */
async function expandShort(fetchImpl, url, timeoutMs, tries = []) {
  const candidates = [url, ...tries];
  for (const u of candidates) {
    try {
      const r = await readText(fetchImpl, u, { timeoutMs, redirect: 'manual' });
      const loc = r.location;
      if (loc) return loc.startsWith('//') ? `https:${loc}` : loc;
    } catch { /* 换下一种写法 */ }
  }
  return '';
}

function pickBvid(s) {
  return (String(s).match(/\/video\/(BV[0-9A-Za-z]+)/) || [])[1]
    || (String(s).match(/\b(BV[0-9A-Za-z]{10})\b/) || [])[1]
    || (String(s).match(/[?&]bvid=(BV[0-9A-Za-z]+)/) || [])[1]
    || '';
}

function fmtDuration(sec) {
  const n = Number(sec) || 0;
  if (!n) return '';
  const m = Math.floor(n / 60);
  const s = n % 60;
  return `${m}分${String(s).padStart(2, '0')}秒`;
}

function fmtCount(n) {
  const v = Number(n) || 0;
  if (v >= 100000000) return `${(v / 100000000).toFixed(1)}亿`;
  if (v >= 10000) return `${(v / 10000).toFixed(1)}万`;
  return String(v);
}

// ── B站 ────────────────────────────────────────────────────────────────────
async function bilibili(url, ctx) {
  const { fetchImpl, timeoutMs } = ctx;
  let finalUrl = url;
  let bvid = pickBvid(url);
  if (!bvid) {
    const expanded = await expandShort(fetchImpl, url, timeoutMs, [
      url.replace(/^https?:\/\/b23\.tv/i, 'https://www.bilibili.com'),
      url.replace(/^https?:\/\/(b23\.tv|bili2233\.cn)/i, 'https://m.bilibili.com')
    ]);
    if (expanded) { finalUrl = expanded; bvid = pickBvid(expanded); }
  }
  if (bvid) {
    try {
      // 注意：api.bilibili.com **带 Referer 反而 412**，必须裸请求 —— 实测确认过。
      const r = await readJson(fetchImpl, `https://api.bilibili.com/x/web-interface/view?bvid=${bvid}`, { timeoutMs });
      const d = r.json?.data;
      if (r.json?.code === 0 && d) {
        const stats = `播放 ${fmtCount(d.stat?.view)} · 弹幕 ${fmtCount(d.stat?.danmaku)} · 点赞 ${fmtCount(d.stat?.like)}`;
        const text = [
          `UP主：${d.owner?.name || '?'}`,
          d.tname ? `分区：${d.tname}` : '',
          d.duration ? `时长：${fmtDuration(d.duration)}` : '',
          d.pubdate ? `发布：${new Date(Number(d.pubdate) * 1000).toLocaleDateString('zh-CN')}` : '',
          d.desc ? `简介：${squash(d.desc, 500)}` : ''
        ].filter(Boolean).join('\n');
        // 展示用链接要收敛成干净的规范地址：短链展开后那条 URL 带一长串埋点参数，灌给模型只是噪音。
        return { ok: true, platform: 'bilibili', url: `https://www.bilibili.com/video/${bvid}`, title: d.title || '', author: d.owner?.name || '', text, stats, images: [d.pic].filter(Boolean), via: 'api/view' };
      }
    } catch { /* 回退 og */ }
  }
  // 动态 / 专栏 / 番剧 / 小游戏：退回 og。短链不要抓（会 412），直接放弃。
  if (/b23\.tv|bili2233\.cn/i.test(finalUrl)) {
    return { ok: false, platform: 'bilibili', url: finalUrl, error: '短链没能展开成视频地址' };
  }
  const r = await readText(fetchImpl, finalUrl, { timeoutMs, cookie: String(ctx.cookies?.bilibili || '').trim() });
  const meta = metaFromHtml(r.text);
  const extra = (() => {
    const m = r.text.match(/__INITIAL_STATE__\s*=\s*(\{[\s\S]{0,20000}?\})\s*;/) || r.text.match(/window\.__playinfo__\s*=\s*(\{[\s\S]{0,20000}?\})\s*;?/);
    return m ? '' : '';
  })();
  return { ok: !!meta.title, platform: 'bilibili', url: r.finalUrl, title: meta.title, author: '', text: meta.desc + extra, stats: '', images: meta.images, via: 'og' };
}

// ── 抖音 ──────────────────────────────────────────────────────────────────
async function douyin(url, ctx) {
  const { fetchImpl, timeoutMs } = ctx;
  const cookie = String(ctx.cookies?.douyin || '').trim();
  let finalUrl = url;
  let id = (url.match(/\/(?:video|note|slides|share\/video)\/(\d{6,})/) || [])[1] || '';
  if (!id) {
    const expanded = await expandShort(fetchImpl, url, timeoutMs);
    if (expanded) {
      finalUrl = expanded;
      id = (expanded.match(/\/(?:video|note|slides)\/(\d{6,})/) || [])[1]
        || (expanded.match(/[?&](?:vid|aweme_id|modal_id)=(\d{6,})/) || [])[1] || '';
    }
  }
  if (id) {
    try {
      const r = await readJson(fetchImpl, `https://www.iesdouyin.com/web/api/v2/aweme/iteminfo/?item_ids=${id}`, { timeoutMs, headers: { referer: 'https://www.douyin.com/', ...(cookie ? { cookie } : {}) } });
      const it = r.json?.item_list?.[0];
      if (it) {
        const stats = `点赞 ${fmtCount(it.statistics?.digg_count)} · 评论 ${fmtCount(it.statistics?.comment_count)} · 收藏 ${fmtCount(it.statistics?.collect_count)}`;
        const text = [
          `作者：${it.author?.nickname || '?'}`,
          it.desc ? `文案：${squash(it.desc, 500)}` : '',
          it.video?.duration ? `时长：${fmtDuration(Math.round(it.video.duration / 1000))}` : ''
        ].filter(Boolean).join('\n');
        return { ok: true, platform: 'douyin', url: finalUrl, title: squash(it.desc, 120), author: it.author?.nickname || '', text, stats, images: [it.video?.cover?.url_list?.[0]].filter(Boolean), via: 'iesdouyin/iteminfo' };
      }
    } catch { /* 接口常被封，退回 og */ }
  }
  if (/v\.douyin\.com|douyin\.com\/share/i.test(finalUrl)) {
    return { ok: false, platform: 'douyin', url: finalUrl, error: '抖音短链没能展开成视频地址（接口风控）' };
  }
  const r = await readText(fetchImpl, finalUrl, { timeoutMs, cookie });
  const meta = metaFromHtml(r.text);
  return { ok: !!meta.title, platform: 'douyin', url: r.finalUrl, title: meta.title, author: '', text: meta.desc, stats: '', images: meta.images, via: 'og' };
}

// ── 米游社 ────────────────────────────────────────────────────────────────
function pickMiyoushePostId(url) {
  const s = String(url);
  return (s.match(/\/article\/(\d+)/) || [])[1]
    || (s.match(/\/post\/(\d+)/) || [])[1]
    || (s.match(/#\/article\/(\d+)/) || [])[1]
    || (s.match(/[?&]post_id=(\d+)/) || [])[1]
    || (s.match(/\/(\d{6,})(?:[/?#]|$)/) || [])[1]
    || '';
}

async function miyoushe(url, ctx) {
  const { fetchImpl, timeoutMs } = ctx;
  const postId = pickMiyoushePostId(url);
  if (postId) {
    try {
      const r = await readJson(fetchImpl, `https://bbs-api.miyoushe.com/post/wapi/getPostFull?post_id=${postId}&read=1`, {
        timeoutMs,
        headers: MIYOUSHE_HEADERS
      });
      const t = r.json?.data?.post || {};
      const p = t.post;
      if (r.json?.retcode === 0 && p) {
        const stats = `点赞 ${fmtCount(p.stat?.like_num)} · 回复 ${fmtCount(p.stat?.reply_num)} · 浏览 ${fmtCount(p.stat?.view_num)}`;
        const text = [
          t.topic?.name ? `版块：${t.topic.name}` : '',
          t.user?.nickname ? `作者：${t.user.nickname}` : '',
          p.subject ? `标题：${squash(p.subject, 200)}` : '',
          p.content ? `正文：${unwrapJsonText(p.content)}` : ''
        ].filter(Boolean).join('\n');
        return {
          ok: true,
          platform: 'miyoushe',
          url: `https://www.miyoushe.com/ys/article/${postId}`,
          title: squash(p.subject, 120) || `米游社帖子 ${postId}`,
          author: t.user?.nickname || '',
          text,
          stats,
          images: (p.image_list || p.images || []).slice(0, 4),
          via: 'bbs-api/getPostFull'
        };
      }
    } catch { /* 有些帖子接口要签名，退回 og */ }
  }
  const r = await readText(fetchImpl, url, { timeoutMs });
  const meta = metaFromHtml(r.text);
  const fallbackTitle = meta.title && !/^原神社区|^米游社/.test(meta.title) ? meta.title : (postId ? `米游社帖子 ${postId}` : meta.title);
  return { ok: !!(fallbackTitle || meta.desc), platform: 'miyoushe', url: r.finalUrl, title: fallbackTitle, author: '', text: meta.desc, stats: '', images: meta.images, via: 'og' };
}

// ── 贴吧 ──────────────────────────────────────────────────────────────────
async function tieba(url, ctx) {
  const { fetchImpl, timeoutMs } = ctx;
  const cookie = String(ctx.cookies?.tieba || '').trim();
  const tid = (url.match(/\/p\/(\d+)/) || [])[1] || (url.match(/[?&]tid=(\d+)/) || [])[1] || '';
  const target = tid ? `https://tieba.baidu.com/p/${tid}` : url;
  // 有登录 Cookie 时用 PC UA（桌面页才有 d_post_content 首楼），没 Cookie 时手机页更容易出内容。
  const r = await readText(fetchImpl, target, { timeoutMs, headers: { 'user-agent': cookie ? UA : MOBILE_UA }, cookie });
  const meta = metaFromHtml(r.text);
  // 首楼正文：PC 页里是 <div class="d_post_content">…</div>
  const floor = squash((r.text.match(/<div[^>]+class="d_post_content[^"]*"[^>]*>([\s\S]{0,4000}?)<\/div>/i) || [])[1] || '', 600);
  const mobile = squash((r.text.match(/<div[^>]+class="[^"]*post_content[^"]*"[^>]*>([\s\S]{0,4000}?)<\/div>/i) || [])[1] || '', 600);
  const body = floor || mobile;
  const text = [meta.site ? `吧名：${meta.site}` : '', body ? `首楼：${body}` : (meta.desc ? `摘要：${meta.desc}` : '')].filter(Boolean).join('\n');
  return { ok: !!(meta.title || body), platform: 'tieba', url: r.finalUrl, title: meta.title, author: '', text: body ? text : meta.desc, stats: '', images: meta.images, via: 'og' };
}

// ── 通用（og 兜底，所有平台最后都走它） ────────────────────────────────────
async function generic(url, ctx) {
  const { fetchImpl, timeoutMs } = ctx;
  const r = await readText(fetchImpl, url, { timeoutMs });
  const meta = metaFromHtml(r.text);
  const text = [meta.site ? `站点：${meta.site}` : '', meta.desc || ''].filter(Boolean).join('\n');
  return { ok: !!meta.title, platform: 'generic', url: r.finalUrl, title: meta.title, author: '', text, stats: '', images: meta.images, via: 'og' };
}

const HANDLERS = { bilibili, douyin, miyoushe, tieba };

/**
 * 打开一条分享链接并读出正文摘要。
 * @param {string} url
 * @param {{ fetchImpl: Function, timeoutMs?: number, platform?: string }} ctx
 */
export async function resolveShare(url, ctx) {
  const target = String(url || '').trim();
  if (!/^https?:\/\//i.test(target)) return { ok: false, error: '不是 http(s) 链接', url: target };
  const fast = { fetchImpl: ctx.fetchImpl, timeoutMs: Math.max(2000, Number(ctx.timeoutMs) || 12000), cookies: ctx.cookies || {} };
  const platform = ctx.platform || detectPlatform(target);
  const handler = HANDLERS[platform] || generic;
  try {
    const r = await handler(target, fast);
    const bad = judgeBlocked(r);
    if (bad) return { ok: false, platform, url: target, error: bad.error };
    if (r.ok && (r.title || r.text)) return r;
    // 自家解析器没读出东西 → 通用兜底再来一次
    if (handler !== generic) {
      const g = await generic(target, fast);
      const gBad = judgeBlocked(g);
      if (gBad) return { ok: false, platform, url: target, error: gBad.error };
      if (g.ok && (g.title || g.text)) return { ...g, platform };
    }
    return { ok: false, platform, url: target, error: r?.error || '网页里没有可读的标题或摘要' };
  } catch (error) {
    const msg = String(error?.message || error || '');
    if (/abort/i.test(msg)) return { ok: false, platform, url: target, error: '读取超时' };
    return { ok: false, platform, url: target, error: msg.slice(0, 120) };
  }
}

/** 把解析结果排成一段给模型看的文本。 */
export function formatResolved(r, { maxChars = 900 } = {}) {
  if (!r?.ok) return `（打不开：${r?.error || '未知原因'}）`;
  const head = [`【${r.platform}】${r.title || '(无标题)'}`];
  if (r.author) head.push(`作者：${r.author}`);
  if (r.stats) head.push(r.stats);
  head.push(`链接：${r.url}`);
  const body = String(r.text || '').slice(0, maxChars);
  return `${head.join('\n')}${body ? `\n${body}` : ''}`;
}

export const __internals = { expandShort, pickBvid, pickMiyoushePostId, unwrapJsonText, MIYOUSHE_HEADERS };

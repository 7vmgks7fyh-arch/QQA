// Twitter/X 公开页面读取。
// 2026-11-21 修：
//   · execute 的参数顺序以前写反了（核心调用是 execute(ctx, args)），url 永远是 undefined；
//   · extractLinks 从没定义过，调用就 ReferenceError —— 这个工具此前一次都没成功过；
//   · 以前任何 URL 都会经本机代理去抓，模型被诱导后可以借代理读 http://127.0.0.1:3210/api/...，
//     现在只允许 https 的 x.com / twitter.com 页面。
const ALLOWED_HOSTS = /^(?:[a-z0-9-]+\.)*(?:x\.com|twitter\.com)$/i;
const MEDIA_LINK = /https:\/\/(?:(?:www\.|mobile\.)?(?:x|twitter)\.com\/[A-Za-z0-9_]+\/status\/\d+|t\.co\/[A-Za-z0-9]+|pbs\.twimg\.com\/media\/[A-Za-z0-9_-]+(?:\.[a-z]+|\?format=[a-z]+[^"'\s<>]*)|video\.twimg\.com\/[^"'\s<>]+)/g;

function checkUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  return ALLOWED_HOSTS.test(u.hostname) ? u : null;
}

function extractLinks(text) {
  const out = [];
  for (const m of String(text || '').matchAll(MEDIA_LINK)) {
    const link = m[0].replace(/&amp;/g, '&');
    if (!out.includes(link)) out.push(link);
    if (out.length >= 10) break;
  }
  return out;
}

async function getX(url) {
  const { ProxyAgent, fetch } = await import('undici');
  const proxy = new ProxyAgent('http://127.0.0.1:7890');
  // 不自动跟重定向：跳到白名单外的地址就停下
  const res = await fetch(url, { dispatcher: proxy, redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(25000) });
  const text = await res.text();
  return { status: res.status, text };
}

export function setup(api) {
  api.registerTool({
    id: 'x_get',
    description: '读取公开X页面（只支持 https://x.com 或 https://twitter.com 的链接），把页面里的推文/图片链接发到当前会话',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '公开X页面URL（https://x.com/... 或 https://twitter.com/...）' }
      },
      required: ['url']
    },
    name: 'X公开内容',
    execute: async (ctx, args) => {
      const u = checkUrl(args?.url);
      if (!u) return { content: '错误：只支持 https://x.com 或 https://twitter.com 的公开页面链接', isError: true };
      try {
        const data = await getX(u.href);
        const links = extractLinks(data.text);
        if (!links.length) return { ok: false, status: data.status, links: [] };
        await ctx.sender.sendTextBatch(ctx.chatKey, links);
        return { ok: data.status === 200, status: data.status, links };
      } catch (error) {
        return { content: `抓取失败：${error?.message ?? error}`, isError: true };
      }
    }
  });
}

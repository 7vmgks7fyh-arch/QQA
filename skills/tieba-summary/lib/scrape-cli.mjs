// 抓取模块的 CLI 包装：供技能主体以子进程方式调用，结果以 JSON 打到 stdout
//
// 用法：
//   node scrape-cli.mjs forum  '{"kw":"怪猎圈垃圾桶","limit":15,"port":9900}'
//   node scrape-cli.mjs thread '{"tid":"11052112466","port":9900}'
//   node scrape-cli.mjs check  '{"port":9900}'

import { scrapeForum, scrapeThread, ensureBrowser, isBrowserReady } from './scrape.mjs';

const [, , mode, rawArgs] = process.argv;
let args = {};
try { args = rawArgs ? JSON.parse(rawArgs) : {}; } catch { /* 用默认 */ }

const port = Number(args.port) || 9900;

async function main() {
  if (mode === 'check') {
    const ready = await isBrowserReady(port);
    if (!ready) return { ok: true, browserReady: false, needVerify: false };
    // 借列表抓取判断验证状态（只取 1 条，尽量快）
    const r = await scrapeForum(args.kw || '怪猎圈垃圾桶', { port, limit: 1 });
    return { ok: true, browserReady: true, needVerify: !!r.needVerify, sample: r.ok ? (r.threads?.length || 0) : 0, error: r.error };
  }

  if (mode === 'forum') {
    const r = await scrapeForum(args.kw || '怪猎圈垃圾桶', {
      port,
      limit: Math.max(1, Math.min(30, Number(args.limit) || 15)),
      tab: args.tab === 'hot' ? 'hot' : args.tab === 'essence' ? 'essence' : 'latest',
      profile: args.profile,
    });
    return r;
  }

  if (mode === 'thread') {
    if (!args.tid) return { ok: false, error: '缺少 tid' };
    return await scrapeThread(String(args.tid), { port, profile: args.profile });
  }

  return { ok: false, error: `未知模式：${mode}` };
}

try {
  const result = await main();
  process.stdout.write(JSON.stringify(result) + '\n');
} catch (e) {
  process.stdout.write(JSON.stringify({ ok: false, error: String(e?.message ?? e) }) + '\n');
}

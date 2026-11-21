// 贴吧速览（LLM 型技能）
//
// 功能：抓取指定百度贴吧的帖子列表（必要时再抓正文），交给模型总结。
//
// 为什么是技能而不是插件：
//   触发条件需要理解自然语言（"看看垃圾桶吧现在在聊什么"），不是固定关键词，
//   且"总结"这件事本身要模型来做 —— 按 README 的判据（规则能写死→插件；
//   要理解人话→技能）属于 LLM 型。
//
// 数据来源：本机 Edge（CDP），因为贴吧对程序化访问强制人机验证（滑块），
//   纯 HTTP 抓取一律被拦。详见 lib/scrape.mjs 顶部注释。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import { scrapeForum, scrapeThread, ensureBrowser, isBrowserReady, DEFAULT_PORT, DEFAULT_PROFILE } from './lib/scrape.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_FORUM = '怪猎圈垃圾桶';
/**
 * 浏览器配置目录：放固定位置。
 * ⚠️ 不要用系统临时目录 —— 临时文件被清理时「已通过人机验证」的状态会一起丢，
 * 用户就得重新过一次滑块。
 *
 * 解析顺序：
 *   1. 环境变量 TIEBA_PROFILE
 *   2. 从技能目录逐级向上找**已经存在的** tieba-profile/（复用已验证目录，避免重复过验证）
 *   3. 向上数到 QQ Agent 安装目录（skills→app→resources→QQ Agent）的上一级，新建 tieba-profile/
 *   4. 兜底：技能目录下的 .browser-profile/
 * 这样换台电脑、装到别的路径也不会算错（打包给别人时很重要）。
 */
function resolveDefaultProfile() {
  const fromEnv = String(process.env.TIEBA_PROFILE || '').trim();
  if (fromEnv) return fromEnv;

  // ② 逐级向上找已存在的（优先复用，里面有验证状态）
  let dir = HERE;
  for (let i = 0; i < 6; i++) {
    const parent = path.dirname(dir);
    if (parent === dir) break;
    const candidate = path.join(parent, 'tieba-profile');
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch { /* 忽略权限问题 */ }
    dir = parent;
  }

  // ③ 按标准安装布局推算：HERE=<入口>/resources/app/skills/<id>，上 5 层是安装目录的父级
  const standard = path.resolve(HERE, '..', '..', '..', '..', '..', 'tieba-profile');
  try {
    if (fs.existsSync(path.dirname(standard))) return standard;
  } catch { /* 继续兜底 */ }

  // ④ 都不可用就落在技能目录里（一定能写）
  return path.join(HERE, '.browser-profile');
}
const DEFAULT_PROFILE_PATH = resolveDefaultProfile();

let cfg = () => ({});

/**
 * 找可用的 Node 可执行文件来跑抓取脚本。
 *
 * 为什么不能直接用 process.execPath：
 *   技能跑在 Electron 主进程里，process.execPath 是「QQ Agent.exe」。
 *   它内置的 Node 是 v20，**没有全局 WebSocket**（Node 22 才有），
 *   而抓取脚本靠 WebSocket 连浏览器的 CDP —— 实测报 "WebSocket is not defined"。
 *   所以优先用 QQ Agent 自带的 node.exe（v22），它一定有 WebSocket。
 *
 * 顺序：环境变量 → 应用自带 node → PATH 里的 node → Electron 兜底（可能不支持 WebSocket）
 */
function resolveNodeBin() {
  const fromEnv = String(process.env.TIEBA_NODE || '').trim();
  if (fromEnv && fs.existsSync(fromEnv)) {
    return { bin: fromEnv, electronMode: false };
  }
  // 应用自带（snowluma\node.exe）—— HERE=<入口>/resources/app/skills/<id>
  const appNode = path.resolve(HERE, '..', '..', 'snowluma', 'node.exe');
  if (fs.existsSync(appNode)) {
    return { bin: appNode, electronMode: false };
  }
  const appNodeUnix = path.resolve(HERE, '..', '..', 'snowluma', 'node');
  if (fs.existsSync(appNodeUnix)) {
    return { bin: appNodeUnix, electronMode: false };
  }
  // PATH 里的 node
  for (const name of ['node.exe', 'node']) {
    try {
      const p = execFileSync(process.platform === 'win32' ? 'where' : 'which', [name], { encoding: 'utf8' })
        .split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
      if (p && fs.existsSync(p)) return { bin: p, electronMode: false };
    } catch { /* 没有就算了 */ }
  }
  // 兜底：用 Electron 自身（Node 20，跑不了需要 WebSocket 的脚本，但至少能报出原因）
  return { bin: process.execPath, electronMode: true };
}

/** 跑一次抓取脚本（在子进程里做，避免长连接与超时把技能主体拖住）。 */
function runScrape(mode, payload, timeoutMs = 90000) {
  return new Promise((resolve) => {
    const script = path.join(HERE, 'lib', 'scrape-cli.mjs');
    let out = '';
    let err = '';
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };

    let child;
    try {
      const { bin, electronMode } = resolveNodeBin();
      child = spawn(bin, [script, mode, JSON.stringify(payload)], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: electronMode
          ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' }   // 兜底走 Electron 时要这个开关
          : { ...process.env },
      });
    } catch (e) {
      return finish({ ok: false, error: `无法启动抓取进程：${e.message}` });
    }

    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      finish({ ok: false, error: `抓取超时（${Math.round(timeoutMs / 1000)} 秒）` });
    }, timeoutMs);

    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); finish({ ok: false, error: `抓取进程出错：${e.message}` }); });
    child.on('close', () => {
      clearTimeout(timer);
      const text = out.trim();
      const lastLine = text.split('\n').filter(Boolean).pop() || '';
      try {
        finish(JSON.parse(lastLine));
      } catch {
        finish({ ok: false, error: `抓取结果无法解析：${(err || text).slice(0, 200)}` });
      }
    });
  });
}

const ok = (payload) => ({ content: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 1) });
const err = (message) => ({ content: `错误：${message}`, isError: true });

/** 把抓到的列表渲染成模型好读的文本。 */
function renderThreads(forum, threads) {
  const lines = [];
  const f = forum || {};
  lines.push(`【${f.forumName || '贴吧'}】关注 ${f.follow || '?'} · 帖子 ${f.posts || '?'}`);
  lines.push('');
  threads.forEach((t, i) => {
    const meta = [
      t.author && `作者 ${t.author}`,
      t.level && `头衔 ${t.level}`,
      t.replyTime && `时间 ${t.replyTime}`,
      Number.isFinite(t.replies) && t.replies > 0 && `回复 ${t.replies}`,
    ].filter(Boolean).join(' · ');
    lines.push(`${i + 1}. ${t.pinned ? '📌 ' : ''}${t.title || t.summary}`);
    if (meta) lines.push(`   ${meta}`);
    if (t.summary && t.summary !== t.title) lines.push(`   摘要：${t.summary.slice(0, 100)}`);
  });
  return lines.join('\n');
}

/**
 * 判断帖子的"回复于X"是不是 24 小时内的（用于"今日"筛选）。
 * 贴吧只给相对时间（分钟/小时/天前）或日期（09-16），所以只能按相对时间判断：
 * - 刚刚 / N分钟前 / N小时前 → 今日
 * - N天前 → 不是
 * - 纯日期（MM-DD）→ 无法确定，按"不是今日"处理（保守，避免把旧帖算成今日）
 */
function isWithinToday(replyTime) {
  const t = String(replyTime || '').trim();
  if (!t) return false;
  if (t === '刚刚') return true;
  const m = t.match(/^(\d+)\s*(分钟|小时|天)前$/);
  if (m) {
    const n = Number(m[1]);
    if (!Number.isFinite(n)) return false;
    if (m[2] === '分钟' || m[2] === '小时') return true;   // 小时前最多 23 小时，算今日
    return false;                                          // N天前
  }
  return false;   // MM-DD 这类绝对日期无法判断，保守排除
}

export function setup(api) {
  cfg = api.config;

  api.registerTool({
    id: 'tieba_digest',
    name: '贴吧速览',
    description:
      '抓取百度贴吧某个吧的最新帖子（标题、作者、头衔、摘要），需要时再抓正文，用来总结贴吧在聊什么。'
      + '当群友说「看看XX吧」「XX吧最近在聊什么」「总结一下贴吧」时使用。'
      + `不传 forum 时默认看「${DEFAULT_FORUM}吧」。`
      + '数据通过本机浏览器抓取（贴吧有滑块验证，纯网络请求抓不到）；'
      + '若返回 needVerify，说明浏览器需要过一次人机验证，如实告知用户即可，不要反复重试。',
    category: 'media',
    icon: '📋',
    parameters: {
      type: 'object',
      properties: {
        forum: {
          type: 'string',
          description: `吧名，不带"吧"字（如「怪猎圈垃圾桶」）。留空则用默认吧「${DEFAULT_FORUM}」。`,
        },
        count: {
          type: 'integer',
          description: '抓多少条帖子，默认 15，最多 30。',
        },
        withContent: {
          type: 'boolean',
          description: '是否额外抓取前几条帖子的正文（更慢但总结更有依据）。默认 true。',
        },
        contentCount: {
          type: 'integer',
          description: '抓几条帖子的正文，默认 3，最多 6。',
        },
        sort: {
          type: 'string',
          description: "排序方式：'latest'（最新，默认）或 'hot'（吧内热门，注意贴吧的热门多为历史热帖，不一定含当天内容）。",
        },
      },
    },
    async execute(ctx, args) {
      try {
        const c = cfg();
        const forum = String(args?.forum ?? '').trim() || String(c.defaultForum || DEFAULT_FORUM).trim();
        const count = Math.max(1, Math.min(30, Number(args?.count) || Number(c.defaultCount) || 15));
        const withContent = args?.withContent !== false && c.withContent !== false;
        const contentCount = Math.max(0, Math.min(6, Number(args?.contentCount) || Number(c.contentCount) || 3));
        const port = Number(c.browserPort) || DEFAULT_PORT;
        const profile = String(c.browserProfile || '').trim() || DEFAULT_PROFILE_PATH;
        const sort = String(args?.sort ?? '').trim() === 'hot' ? 'hot' : 'latest';

        // ① 抓列表
        const list = await runScrape('forum', { kw: forum, limit: count, port, profile, tab: sort });
        if (!list.ok) {
          if (list.needVerify) {
            return err(`贴吧要求人机验证，抓不到内容。请让管理员在浏览器窗口里过一次滑块验证后重试（窗口用完之后不要关，验证状态保存在里面）。`);
          }
          return err(list.error || '抓取列表失败');
        }
        if (!list.threads?.length) {
          return ok({ found: false, note: `没抓到「${forum}吧」的帖子。可能吧名不对，或页面结构变了。请确认吧名是否正确。` });
        }

        // ② 可选：抓正文
        let details = [];
        if (withContent && contentCount > 0) {
          const picks = list.threads.filter((t) => !/置顶/.test(t.summary || '')).slice(0, contentCount);
          for (const t of picks) {
            const d = await runScrape('thread', { tid: t.tid, port, profile }, 60000);
            if (d.ok) details.push({ tid: t.tid, title: d.title, time: d.time, content: d.content });
          }
        }

        // ③ 交给模型总结
        const body = renderThreads(list.forum, list.threads);
        const parts = [
          `以下是「${forum}吧」最新 ${list.threads.length} 条帖子：`,
          '',
          body,
        ];
        if (details.length) {
          parts.push('', '=== 其中几条的正文 ===');
          details.forEach((d, i) => {
            parts.push(`\n【正文 ${i + 1}】${d.title}${d.time ? `（${d.time}）` : ''}`);
            parts.push(d.content.slice(0, 1500));
          });
        }
        parts.push('', '请用中文总结这个吧最近在聊什么：分点列出主要话题/争议，注明哪些帖子热度或争议最大。不要逐条复述标题，要归纳。');

        return ok(parts.join('\n'));
      } catch (error) {
        return err(error?.message ?? String(error));
      }
    },
  });

  // ── 工具 2：今日热帖 ──────────────────────────────────────────────────────
  api.registerTool({
    id: 'tieba_today',
    name: '贴吧今日热帖',
    description:
      '抓某个贴吧「今天的帖子」，按回复数从高到低排序，挑出今日热帖并抓正文，用来总结今天吧里最热闹的话题。'
      + '当群友说「今天吧里有什么热闹的」「今日热帖」「今天桶吧在聊啥」「今天有什么大瓜」时使用。'
      + `不传 forum 时默认用「${DEFAULT_FORUM}吧」。`
      + '与「贴吧速览」的区别：速览看的是最新帖子列表（不一定今天），本工具**只筛 24 小时内的帖子**并按热度排序。'
      + '若返回 needVerify，说明贴吧要求过人机验证，如实告知用户即可，不要反复重试。',
    category: 'media',
    icon: '🔥',
    parameters: {
      type: 'object',
      properties: {
        forum: {
          type: 'string',
          description: `吧名，不带"吧"字。留空则用默认吧「${DEFAULT_FORUM}」。`,
        },
        topN: {
          type: 'integer',
          description: '取回复数最高的前几条来总结，默认 3，最多 5。',
        },
        scan: {
          type: 'integer',
          description: '先扫多少条最新帖来筛选今日帖，默认 12，最多 30。扫越多越慢。',
        },
      },
    },
    async execute(ctx, args) {
      try {
        const c = cfg();
        const forum = String(args?.forum ?? '').trim() || String(c.defaultForum || DEFAULT_FORUM).trim();
        const topN = Math.max(1, Math.min(5, Number(args?.topN) || Number(c.todayTopN) || 3));
        const scan = Math.max(5, Math.min(30, Number(args?.scan) || 12));
        const port = Number(c.browserPort) || DEFAULT_PORT;
        const profile = String(c.browserProfile || '').trim() || DEFAULT_PROFILE_PATH;

        // ① 抓「最新」tab —— 今日帖只可能出现在最新列表里
        //    （实测「热门」tab 返回的多是历史热帖，如 09-15/09-16，不能用来筛今日）
        const list = await runScrape('forum', { kw: forum, limit: scan, port, profile, tab: 'latest' });
        if (!list.ok) {
          if (list.needVerify) {
            return err('贴吧要求人机验证，抓不到内容。请管理员在浏览器窗口里过一次滑块验证后重试。');
          }
          return err(list.error || '抓取失败');
        }

        // ② 只留 24 小时内的，置顶帖排除
        const today = (list.threads || []).filter((x) => !x.pinned && isWithinToday(x.replyTime));
        if (!today.length) {
          return ok({
            found: false,
            scanned: (list.threads || []).length,
            note: `扫了「${forum}吧」最新 ${(list.threads || []).length} 条帖子，没有找到 24 小时内有新回复的帖子。`
              + '可以如实告诉群友"今天吧里还很安静"，不要编造内容。',
          });
        }

        // ③ 按回复数从高到低
        const ranked = today
          .map((x) => ({ ...x, replies: Number.isFinite(x.replies) ? x.replies : 0 }))
          .sort((a, b) => b.replies - a.replies);
        const top = ranked.slice(0, topN);

        // ④ 抓正文（热帖内容才是"瓜"的主体）
        const details = [];
        for (const t of top) {
          const d = await runScrape('thread', { tid: t.tid, port, profile }, 60000);
          if (d.ok) details.push({ tid: t.tid, title: d.title || t.title, time: d.time, content: d.content });
        }

        // ⑤ 交给模型总结
        const lines = [
          `【${forum}吧】今日（24 小时内）有回复的帖子共 ${today.length} 条，以下是回复最多的 ${top.length} 条：`,
          '',
        ];
        top.forEach((t, i) => {
          const meta = [t.author && `作者 ${t.author}`, t.level && `头衔 ${t.level}`, t.replyTime && `时间 ${t.replyTime}`, `回复 ${t.replies}`]
            .filter(Boolean).join(' · ');
          lines.push(`${i + 1}. ${t.title || t.summary}`);
          lines.push(`   ${meta}`);
          if (t.summary && t.summary !== t.title) lines.push(`   摘要：${t.summary.slice(0, 120)}`);
        });

        if (details.length) {
          lines.push('', '=== 热帖正文 ===');
          details.forEach((d, i) => {
            lines.push(`\n【正文 ${i + 1}】${d.title}${d.time ? `（${d.time}）` : ''}`);
            lines.push(d.content.slice(0, 1800));
          });
        }

        lines.push('', '请用中文总结**今天**这个吧最热闹的话题：按热度排序分点归纳，说清每条在吵什么/聊什么，'
          + '点出回复最多的是哪条。如果几条帖子其实是同一个话题的延续，合并起来说。不要逐条复述标题。');

        return ok(lines.join('\n'));
      } catch (error) {
        return err(error?.message ?? String(error));
      }
    },
  });

  // ── 工具 3：环境自检（排查用）────────────────────────────────────────────
  api.registerTool({
    id: 'tieba_status',
    name: '贴吧抓取状态',
    description:
      '检查贴吧抓取环境是否正常：浏览器是否可用、人机验证是否已通过。'
      + '当「贴吧速览」失败、或群友问「为什么抓不到贴吧」时使用。无参数。',
    category: 'system',
    icon: '🔧',
    parameters: { type: 'object', properties: {} },
    async execute() {
      try {
        const c = cfg();
        const port = Number(c.browserPort) || DEFAULT_PORT;
        const ready = await isBrowserReady(port);
        const lines = [
          `调试端口 ${port}：${ready ? '✅ 浏览器在运行' : '未运行（首次抓取会自动启动）'}`,
          `浏览器配置目录：${String(c.browserProfile || '').trim() || DEFAULT_PROFILE_PATH}`,
          '',
        ];
        if (ready) {
          const r = await runScrape('check', { port }, 45000);
          lines.push(r.ok
            ? `人机验证状态：${r.needVerify ? '⚠️ 需要过一次滑块验证' : '✅ 已通过'}`
            : `检查失败：${r.error}`);
        } else {
          lines.push('提示：第一次抓取会自动启动浏览器；如果贴吧要求验证，需要人工过一次滑块。');
        }
        lines.push('', '（若提示需要验证：管理员在自动弹出的浏览器窗口里过一次滑块即可，之后长期有效。）');
        return ok(lines.join('\n'));
      } catch (error) {
        return err(error?.message ?? String(error));
      }
    },
  });

  api.log?.(`贴吧速览技能已加载（默认吧：${cfg().defaultForum || DEFAULT_FORUM}，端口 ${cfg().browserPort || DEFAULT_PORT}）`);
}

export function activate() {}
export function deactivate() {}
export function dispose() {}

/** 提示词片段：告诉模型什么时候用它、以及验证失败时怎么说。 */
export function promptSections() {
  const c = cfg();
  return [{
    id: 'tieba-summary-rules',
    title: '贴吧速览',
    priority: 45,
    content:
      '群友想看贴吧内容时（「看看XX吧在聊什么」「总结一下XX吧」「垃圾桶吧最近有啥」）'
      + '调用 tieba_digest 工具抓取，拿到内容后**自己总结**再回复，不要直接把原始列表贴出去。\n'
      + '总结要求：分点归纳主要话题与争议，点出热度最高的几条；用中文；不要逐条复述标题。\n'
      + `默认吧是「${c.defaultForum || DEFAULT_FORUM}吧」，群友没说吧名时用它。\n`
      + '如果工具返回“需要人机验证”，如实告诉群友「贴吧要求验证，需要管理员过一次滑块」，**不要反复重试**，也不要编造内容。',
  }];
}

export function available() { return { ok: true }; }

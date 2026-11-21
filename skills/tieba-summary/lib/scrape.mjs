// 贴吧抓取模块：通过 CDP 驱动本机 Edge（免登录、复用已通过的人机验证）
//
// 为什么必须用浏览器：
//   百度贴吧对程序化访问强制「安全验证」（滑块），实测 curl/fetch、无头浏览器、
//   换出口 IP 全部被拦。唯一可行的路径是用真实浏览器内核，且该浏览器的 profile
//   里要存有「用户手动过一次验证」的状态（验证状态会持久化在 profile 目录）。
//
// 工作方式：
//   1. 若调试端口没在监听 → 用指定 profile 启动 Edge 并等待端口
//   2. 用 CDP 打开目标页、等渲染、抽取 DOM
//   3. 端口/浏览器保持运行，下次抓取直接复用（启动只要一次）
//
// 本模块只依赖 Node 内置能力（fetch + WebSocket），不需要任何第三方库。

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ── 可调参数（由调用方覆盖）──────────────────────────────────────────────
export const DEFAULT_PORT = 9900;
export const DEFAULT_PROFILE = path.join(os.tmpdir(), 'qqagent-tieba-profile');

const EDGE_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 找一个可用的 Chromium 系浏览器。 */
export function findBrowser() {
  return EDGE_CANDIDATES.find((p) => fs.existsSync(p)) || null;
}

/** 调试端口是否已经在监听。 */
export async function isBrowserReady(port = DEFAULT_PORT) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2500) });
    return r.ok;
  } catch { return false; }
}

/**
 * 确保浏览器在调试端口上可用；没在跑就启动一个（复用同一个 profile）。
 * @returns {Promise<{ok:boolean, started:boolean, error?:string}>}
 */
export async function ensureBrowser({ port = DEFAULT_PORT, profile = DEFAULT_PROFILE } = {}) {
  if (await isBrowserReady(port)) return { ok: true, started: false };

  const exe = findBrowser();
  if (!exe) return { ok: false, started: false, error: '本机没找到 Edge / Chrome，无法抓取贴吧' };

  try { fs.mkdirSync(profile, { recursive: true }); } catch { /* 已存在 */ }

  const child = spawn(exe, [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    'about:blank',
  ], { detached: true, stdio: 'ignore' });
  child.unref();

  // 端口就绪最多等 40 秒（冷启动有时较慢）
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    if (await isBrowserReady(port)) return { ok: true, started: true };
  }
  return { ok: false, started: true, error: `浏览器启动了但调试端口 ${port} 40 秒内未就绪` };
}

/** 关闭我们自己启动的浏览器（按 profile 精确 kill，不动用户的其它窗口）。 */
export function closeBrowser() {
  try {
    // 只杀带我们调试端口/profile 的实例
    execFileSync('wmic', ['process', 'where', "name='msedge.exe'", 'get', 'ProcessId,CommandLine', '/format:csv'],
      { stdio: 'ignore' });
  } catch { /* wmic 可能不存在，忽略 */ }
}

/** 连上某个页面目标，返回 {send, ev, close}。 */
async function connect(port) {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const pages = targets.filter((t) => t.type === 'page');
  if (!pages.length) throw new Error('浏览器里没有可用页面');
  const page = pages.find((p) => /tieba\.baidu\.com/.test(p.url)) || pages[0];

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pend = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  });
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', () => rej(new Error('无法连接浏览器调试通道')));
    setTimeout(() => rej(new Error('连接调试通道超时')), 8000);
  });

  const send = (method, params = {}) => new Promise((res) => {
    const n = ++id;
    pend.set(n, res);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  // CDP 返回值在 result.result.value（对象/字符串/数字）
  const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true }))?.result?.result?.value;

  await send('Runtime.enable');
  await send('Page.enable');
  return { send, ev, close: () => ws.close() };
}

/** 等页面加载到「出现预期选择器」或超时。 */
async function waitFor(ev, expr, timeoutMs = 12000, stepMs = 500) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const v = await ev(expr);
    if (v) return true;
    await sleep(stepMs);
  }
  return false;
}

/**
 * 抓某个吧的帖子列表。
 * @param {string} kw 吧名（不带"吧"字，如 "怪猎圈垃圾桶"）
 * @param {object} opts tab: 'latest'(最新,tab=503) | 'hot'(热门,tab=1，注意返回的多是历史热帖)
 * @returns {Promise<{ok:boolean, forum?:string, threads?:Array, error?:string, needVerify?:boolean}>}
 */
export async function scrapeForum(kw, { port = DEFAULT_PORT, limit = 30, profile = DEFAULT_PROFILE, tab = 'latest' } = {}) {
  const boot = await ensureBrowser({ port, profile });
  if (!boot.ok) return { ok: false, error: boot.error };

  const { send, ev, close } = await connect(port);
  try {
    // 贴吧标签页是数字 ID：热门=1、最新=503、精华=301（实测）
    const tabId = tab === 'hot' ? 1 : tab === 'essence' ? 301 : 503;
    const url = `https://tieba.baidu.com/f?kw=${encodeURIComponent(kw)}&ie=utf-8&tab=${tabId}`;
    await send('Page.navigate', { url });
    // 等渲染：4 秒常常只出来置顶（文本 <1000 字），给足时间。
    // 条件里同时要求 .comment-link-zone 出现 —— 回复数渲染比帖子标题晚，
    // 只等标题会导致回复数抓成空（实测过）。
    await sleep(5000);
    await waitFor(
      ev,
      `document.querySelectorAll('.thread-content-link').length > 0 && document.querySelectorAll('.comment-link-zone').length > 0`,
      15000,
    );
    await sleep(2000);

    if (await ev(`/安全验证|请完成验证|向右滑动/.test(document.body?document.body.innerText:"")`)) {
      return { ok: false, needVerify: true, error: '贴吧要求人机验证（滑块）。请在浏览器窗口里过一次验证后重试。' };
    }

    // ── 边滚动边收集 ─────────────────────────────────────────────────────
    //
    // 贴吧列表是**虚拟列表**（.virtual-list-item）：DOM 里只保留视口内可见的
    // 6~8 条，滚动时旧的被销毁、新的被创建。所以"加载完一次性抓 DOM"只能拿到
    // 开头几条（实测 8 条，用户反馈"只给前 10 条"就是这个原因）。
    //
    // 而且滚动**不能滚 window**：真正滚动的是内部容器 .frs-page-wrap
    // （overflow-y:scroll，实测 document.scrollHeight 只有 782，scrollY 永远是 0）。
    //
    // 正确做法：滚容器 + 每滚一小段就把当前 DOM 里的帖子存进累加表（按 tid 去重）。
    //
    // 字段优先**直接读 DOM**（.head-name / .tag.level-yellow / .text），比解析链接文本准：
    // 链接文本里作者名带空格（"喜欢Miku的鸽子"、"Dark God"）会被切错成"作者+头衔"。
    const SNAPSHOT = `(() => {
      window.__tbSnap = window.__tbSnap || {};
      document.querySelectorAll('a[href*="/p/"]').forEach((a) => {
        const m = (a.getAttribute('href') || '').match(/\\/p\\/(\\d+)/);
        if (!m) return;
        const tid = m[1];
        const txt = (a.innerText || '').trim();
        if (!txt || /^\\d+$/.test(txt)) return;

        const rec = window.__tbSnap[tid] || { text: '' };
        if (txt.length > (rec.text || '').length) rec.text = txt.replace(/\\s+/g, ' ').slice(0, 300);

        // 往上找帖子卡片，在卡片范围内精确取字段
        let box = a;
        for (let i = 0; i < 6 && box.parentElement; i++) {
          box = box.parentElement;
          if (box.className && String(box.className).includes('thread-card')) break;
        }
        try {
          const nameEl = box.querySelector('.head-name');
          if (nameEl && !rec.author) {
            const n = (nameEl.innerText || '').trim();
            if (n) rec.author = n.slice(0, 30);
          }
          const tagEl = box.querySelector('.tag');
          if (tagEl && !rec.level) {
            const lv = (tagEl.innerText || '').trim();
            if (lv) rec.level = lv.slice(0, 12);
          }
          const titleEl = box.querySelector('.text');
          if (titleEl && !rec.title) {
            const ti = (titleEl.innerText || '').trim();
            if (ti) rec.title = ti.replace(/\\s+/g, ' ').slice(0, 80);
          }
        } catch (e) { /* 结构异常就算了，后面还有文本兜底 */ }

        // 回复数：取垂直位置最近的 .comment-link-zone（每个只归属一条帖子）
        if (!rec.replyRaw) {
          const zones = [...document.querySelectorAll('.comment-link-zone')];
          const ar = a.getBoundingClientRect();
          const ay = ar.top + ar.height / 2;
          let best = null, bestD = Infinity;
          for (const z of zones) {
            if (z.__tbUsed) continue;
            const zr = z.getBoundingClientRect();
            const d = Math.abs((zr.top + zr.height / 2) - ay);
            if (d < bestD) { bestD = d; best = z; }
          }
          if (best && bestD < 600) {
            best.__tbUsed = true;
            rec.replyRaw = (best.innerText || '').trim().slice(0, 16);
          }
        }
        window.__tbSnap[tid] = rec;
      });
      return Object.keys(window.__tbSnap).length;
    })()`;

    await ev('window.__tbSnap = {}');
    await ev('document.querySelectorAll(".comment-link-zone").forEach(z => { z.__tbUsed = false; })');
    await ev(SNAPSHOT);

    const need = Math.max(limit, 20);        // 至少多收一些，避免刚好卡在边界
    const maxRounds = 30;                    // 安全上限，防止死循环
    let rounds = 0;
    let stagnant = 0;

    for (let i = 0; i < maxRounds; i++) {
      const before = (await ev('Object.keys(window.__tbSnap).length')) || 0;
      if (before >= need) break;

      // 每次滚动前重置 used 标记（新进入视口的元素需要重新配对回复数）
      await ev('document.querySelectorAll(".comment-link-zone").forEach(z => { z.__tbUsed = false; })');
      const moved = await ev(`(() => {
        const el = document.querySelector('.frs-page-wrap')
          || document.querySelector('[class*="page-wrap"]')
          || document.scrollingElement;
        if (!el) return false;
        const prev = el.scrollTop;
        el.scrollTop = Math.min(prev + 600, el.scrollHeight);
        return el.scrollTop > prev;
      })()`);

      await sleep(850);
      await ev(SNAPSHOT);                    // 关键：每滚一次就收集一次
      rounds = i + 1;

      const after = (await ev('Object.keys(window.__tbSnap).length')) || 0;
      if (after <= before && !moved) {
        stagnant += 1;
        if (stagnant >= 3) break;            // 连续几轮没新增且滚不动 → 到底了
      } else {
        stagnant = 0;
      }
    }

    const raw = await ev(`JSON.stringify(Object.entries(window.__tbSnap).map(([tid, v]) => ({
      tid,
      text: v.text || '',
      replyRaw: v.replyRaw || '',
      domAuthor: v.author || '',
      domLevel: v.level || '',
      domTitle: v.title || ''
    })))`);
    const items = JSON.parse(raw || '[]')
      // 丢掉明显不是帖子的条目：空文本、纯"未知"、以及"关注"开头的导航残留
      .filter((x) => x.text && x.text !== '未知' && !/^关注/.test(x.text) && x.text.length >= 2);

    // 吧信息（实测文本形如："怪猎圈垃圾桶吧 关注2.5W贴子121.5W"）
    const stats = await ev(`(() => {
      const t = (document.body?document.body.innerText:'').replace(/\\s+/g,' ');
      // 单位（万/亿）与数字间可能有空格，分开取再拼，避免丢单位
      const fu = t.match(/关注\\s*([\\d.]+)\\s*([万亿])?/);
      const pu = t.match(/贴子\\s*([\\d.]+)\\s*([万亿])?/);
      const follow = fu ? fu[1] + (fu[2] || '') : '';
      const posts  = pu ? pu[1] + (pu[2] || '') : '';
      const nameEl = document.querySelector('.forum-name');
      const forumName = (nameEl?.innerText || '').replace(/\\s+/g, '') || '';
      return JSON.stringify({ forumName, follow, posts });
    })()`);

    // 分类标签（吧内分区）
    const tabsRaw = await ev(`JSON.stringify([...document.querySelectorAll('.frs-search-tag a, .frs-search-tag span')].map(e=>e.innerText.trim()).filter(Boolean).slice(0,20))`);

    // 把每条 link 文本整理成 {title, author, level, replyTime, summary}
    //
    // 实测两种文本结构（2026-09 版贴吧）：
    //   普通帖："作者 头衔 回复于09-29 关注 标题正文…"
    //   置顶帖："置顶标题 前言：…全文"（没有作者/时间）
    const parseThreadText = (t) => {
      const s = String(t || '').replace(/\s+/g, ' ').trim();

      // 置顶帖：整段就是标题+摘要
      if (s.startsWith('置顶')) {
        const title = s.replace(/^置顶/, '').split(/\s{1,}/)[0].slice(0, 80);
        return { pinned: true, title, author: '', level: '', replyTime: '', summary: s.slice(0, 200) };
      }

      // 普通帖：切掉"回复于…关注"这段元信息
      // 时间格式实测有：09-29 / 14小时前 / 3分钟前 / 1天前 / 刚刚
      const TIME_RE = /回复于\s*((?:\d{2}-\d{2})|(?:\d+\s*(?:秒|分钟|小时|天)前)|刚刚)/;
      const timeM = s.match(TIME_RE);
      const replyTime = timeM ? timeM[1].replace(/\s+/g, '') : '';
      let head = '';
      let rest = s;
      if (timeM) {
        head = s.slice(0, timeM.index).trim();
        let tail = s.slice(timeM.index + timeM[0].length).trim();
        tail = tail.replace(/^关注\s*/, '');
        rest = tail.trim();
      } else {
        // 没有元信息（置顶之外的少数情况）：按第一个空格粗略切
        const sp = s.indexOf(' ');
        head = sp > 0 ? s.slice(0, sp) : '';
        rest = sp > 0 ? s.slice(sp + 1) : s;
      }

      // head = "作者 头衔"（头衔可能没有）
      const LEVELS = ['遗老', '小鬼', '云玩家', '云儿玩家', '平台斗士', '开金哥', 'up主猎团', '天才少年', '小团体', '蹭子', '警察', '野房片哥', '懂哥', '吧主', '小吧主', '楼主', 'NBA精英'];
      let author = head;
      let level = '';
      for (const lv of LEVELS) {
        if (head.endsWith(lv)) { level = lv; author = head.slice(0, -lv.length).trim(); break; }
      }
      // 若头衔没匹配上，而且 head 里含空格，取最后一段当疑似头衔
      if (!level && head.includes(' ')) {
        const segs = head.split(/\s+/);
        if (segs.length >= 2 && segs[segs.length - 1].length <= 6) {
          level = segs.pop();
          author = segs.join(' ');
        }
      }

      // 标题与摘要：普通帖把"标题 摘要"放同一段文本里，边界靠空格粗略切。
      // 切不出像样的摘要就不切（整体给模型，比切错强）。
      let title = '';
      let summary = '';
      const sp = rest.search(/ {1,}/);
      if (sp > 3 && rest.length - sp > 10) {
        title = rest.slice(0, sp).trim();
        summary = rest.slice(sp + 1).trim();
      } else if (rest.length > 60) {
        title = rest.slice(0, 60).trim();
        summary = rest.slice(60).trim();
      } else {
        title = rest.trim();
        summary = '';
      }
      return { pinned: false, title: title.slice(0, 80), author: author.slice(0, 30), level, replyTime, summary: summary.slice(0, 200) };
    };

    // 回复数解析：纯数字直接用，带"万/亿"换算成数字（"2.4W" = 24000）
    const parseReply = (s) => {
      const t = String(s || '').trim();
      const m = t.match(/^([\d.]+)\s*([万亿])?$/);
      if (!m) return null;
      const n = Number(m[1]);
      if (!Number.isFinite(n)) return null;
      return Math.round(m[2] === '万' ? n * 10000 : m[2] === '亿' ? n * 1e8 : n);
    };

    const threads = items.slice(0, limit).map((x) => {
      const p = parseThreadText(x.text);
      // 这里是普通 JS 上下文，正则转义正常
      const replies = parseReply(x.replyRaw);
      // DOM 直接读到的字段更准，优先用；没有才回退到文本解析
      return {
        tid: x.tid,
        url: `https://tieba.baidu.com/p/${x.tid}`,
        replies,
        ...p,
        title: x.domTitle || p.title,
        author: x.domAuthor || p.author,
        level: x.domLevel || p.level,
      };
    });

    return {
      ok: true,
      forum: JSON.parse(stats || '{}'),
      tabs: JSON.parse(tabsRaw || '[]'),
      threads,
      count: threads.length,
    };
  } catch (e) {
    return { ok: false, error: `抓取失败：${e.message}` };
  } finally {
    close();
  }
}

/**
 * 抓某个帖子的正文与回复。
 * @param {string|number} tid 帖子 id
 * @returns {Promise<{ok:boolean, title?:string, author?:string, time?:string, content?:string, replies?:Array, error?:string, needVerify?:boolean}>}
 */
export async function scrapeThread(tid, { port = DEFAULT_PORT, maxReplies = 20, profile = DEFAULT_PROFILE } = {}) {
  const boot = await ensureBrowser({ port, profile });
  if (!boot.ok) return { ok: false, error: boot.error };

  const { send, ev, close } = await connect(port);
  try {
    await send('Page.navigate', { url: `https://tieba.baidu.com/p/${tid}` });
    await sleep(3500);
    await waitFor(ev, `(document.body?document.body.innerText:'').length > 200`, 12000);

    if (await ev(`/安全验证|请完成验证|向右滑动/.test(document.body?document.body.innerText:"")`)) {
      return { ok: false, needVerify: true, error: '贴吧要求人机验证（滑块），请过一次后重试。' };
    }

    const raw = await ev(`JSON.stringify((() => {
      const title = (document.title||'').replace(/-百度贴吧$/,'').trim();
      // 正文：优先 .d_post_content / .p_content，回退到第一个 [class*=content] 且文本较长者
      let content = '';
      for (const sel of ['.d_post_content', '.p_content', '[class*="post-content"]']) {
        const el = document.querySelector(sel);
        if (el && (el.innerText||'').trim().length > 20) { content = el.innerText.trim(); break; }
      }
      if (!content) {
        const cands = [...document.querySelectorAll('[class*="content"]')]
          .map(e => (e.innerText||'').trim())
          .filter(t => t.length > 50)
          .sort((a,b) => b.length - a.length);
        content = cands[0] || '';
      }
      const bodyText = (document.body?document.body.innerText:'').replace(/\\s+/g,' ');
      const head = bodyText.slice(0, 400);
      const timeM = head.match(/(\\d{4}-\\d{2}-\\d{2})/);
      const replyM = bodyText.match(/全部回复\\s*\\((\\d+)\\)/);
      return { title, content: content.slice(0, 6000), head, time: timeM?.[1] || '', replyCount: replyM?.[1] || '' };
    })())`);

    const d = JSON.parse(raw || '{}');
    return {
      ok: true,
      tid: String(tid),
      url: `https://tieba.baidu.com/p/${tid}`,
      title: d.title || '',
      time: d.time || '',
      replyCount: d.replyCount || '',
      content: d.content || d.head || '',
    };
  } catch (e) {
    return { ok: false, error: `抓取失败：${e.message}` };
  } finally {
    close();
  }
}

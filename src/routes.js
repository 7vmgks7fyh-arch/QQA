// API 路由表：把 handleHttp 的巨型 if-else 链拆成声明式路由。
//
// 每个路由：{ method, pattern, handler }
//   - method: 'GET' | 'POST' | 'PUT' | 'DELETE' | '*'（'*' 匹配任意方法）
//   - pattern: 字符串（精确匹配）或 RegExp（exec 捕获组传给 handler）
//   - handler: async (ctx) => 结果
//       ctx = { req, res, url, pathname, method, match, body?, ...deps }
//       handler 返回 undefined 表示"已自行写响应"（如 SSE）；否则框架统一 json() 返回。
//
// 依赖（store/memory/sessions/onebot/orchestrator/…）通过 createRoutes(deps) 注入，
// 路由 handler 通过闭包取用，避免在 app.js 里反复传参。

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { getConfig, updateConfig, deepMerge as deepMergeConfig, DATA_DIR } from './config.js';
import { customSearch } from './web-search.js';
import { listModels, chatCompletion, resolveApiKey, estimateCost, cacheHitRate, cacheCoverageRate } from './llm.js';
import { resolveOfficialPrice, listOfficialPrices } from './model-prices.js';
import { refreshPriceFeed, priceFeedStatus, initPriceFeed } from './price-feed.js';
import {
  currentProviders, setProviderKey, testAllProviders, testOneProvider,
  testModelChat, fetchModelsFrom, upsertProvider, addModelsToProvider, removeModelFromProvider, removeProvider,
  upsertCharacterProvider
} from './providers.js';
import { isCast, castLifeView, addMemory, removeMemory } from './cast-life.js';
import { scanModelsVision, visionResults, modelImageVerdict } from './vision-scan.js';
import { builtinVisionResults } from './model-vision-docs.js';
import { todayKey } from './util.js';
import { logger } from './logger.js';
import { createRemoteRoutes } from './remote-api.js';
import { readCognitionView } from './cognition-view.js';
import { skillManager } from './skills/manager.js';
import { getSkillConfig, setSkillConfig, setSkillEnabled, listConfiguredSkillIds } from './skills/config.js';
import { availabilityOf, listTools, CATEGORY_META } from './tool-registry.js';
import { safeFetchBinary, browseLockState } from './safe-fetch.js';
import { getGlobalBlocklist, updateGlobalBlocklist, FIXED_PRICE_FEED_URL } from './community.js';
import { listAccounts, removeAccount, loginAccount, publishModule, verifyInstallCodes, installByCode } from './market.js';
import { detectDialect as detectThinkingDialect } from './thinking.js';
import { createCompanionHandler } from './companion-chat.js';
import { createBioArchiveReaction } from './bio-archive-reaction.js';
import { createBioArchiveEmotion } from './bio-archive-emotion.js';
import { allCharacters, getCharacter, characterName, normalizeCharacter, BUILTIN_CHARACTERS, DEFAULT_CHARACTER_ID } from './characters.js';
import { savePhoto, listPhotos, photoFile } from './house-photos.js';
import { searchFullTracks, fullTrackUrl } from './music-online.js';

/* 识海「喂它一段记忆」的存档：data/shihai-fed.json = { points: [...] }，格式和 points-index.json 的点一致 */
const FED_FILE = path.join(DATA_DIR, 'shihai-fed.json');
function readFedMemories() {
  try {
    const d = JSON.parse(fs.readFileSync(FED_FILE, 'utf8').replace(/^﻿/, ''));
    return Array.isArray(d?.points) ? d.points : [];
  } catch { return []; }
}
function writeFedMemories(points) {
  const tmp = FED_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ updatedAt: Date.now(), points }, null, 1));
  fs.renameSync(tmp, FED_FILE);   // 先写临时文件再换名，写到一半断电也不会把整份存档弄坏
}

/* ── 四号分养：四个实例 ↔ 四个 QQ 号的总览（2026-11-06）──────────────
   每个实例只有自己的 data-N，但四个 data 目录在同一个父目录下，主实例可以替
   全部四个探活。角色页顶部的账号条和「这个角色归谁管」都用它。
   约定（和 tools/setup-four-qq.mjs 一致）：xiaojingyu=data，claude=data-1，
   gpt=data-2，qwen=data-3；端口偏移 100。 */
const ACCOUNT_SLOTS = [
  { id: 'xiaojingyu', dir: 'data', port: 3000 },
  { id: 'claude', dir: 'data-1', port: 3100 },
  { id: 'gpt', dir: 'data-2', port: 3200 },
  { id: 'qwen', dir: 'data-3', port: 3300 }
];
let accountsCache = null;

function readJsonQuiet(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch { return null; }
}

/* ── 会话页按角色切换（2026-11-06）──────────────────────────────
   四个实例各有一个 data-N/sessions 目录，一个实例就是一个号、一个人。
   角色页能切号看人，会话页也得能切人看对话。
   当前实例走内存索引（快、够全）；别的实例直接读文件（数量少，按 mtime 取最近 N 条）。 */
const SESSION_SOURCES = [
  { id: 'xiaojingyu', name: '小鲸鱼', dir: 'data' },
  { id: 'claude', name: 'Claude', dir: 'data-1' },
  { id: 'gpt', name: 'GPT', dir: 'data-2' },
  { id: 'qwen', name: '千问', dir: 'data-3' }
];

/** 注意要指到 sessions 子目录：data-1 根下还有 config/情绪/记忆一堆 .json，
    指错了就会把配置文件当成会话读（第一版就是这么错的，count 全是 7~34）。 */
function sourceDirOf(id) {
  const src = SESSION_SOURCES.find((x) => x.id === id);
  if (!src) return '';
  return path.join(path.dirname(DATA_DIR), src.dir, 'sessions');
}

/** 会话里只留列表要用的字段：整份 json 带着 messages 可能有几百 KB。 */
function sessionSummaryOf(d) {
  if (!d || !d.id) return null;
  return {
    id: d.id, chatKey: d.chatKey, startedAt: d.startedAt, endedAt: d.endedAt,
    status: d.status, waitUntil: d.waitUntil, trigger: d.trigger,
    triggerSummary: d.triggerSummary, usage: d.usage, rounds: d.rounds,
    model: d.model, webSearchCount: d.webSearchCount, activity: d.activity,
    character: d.character || '', chatName: d.chatName || ''
  };
}

function listSessionsFromDisk(dir, limit = 400) {
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return []; }
  const ranked = [];
  for (const f of files) {
    const p = path.join(dir, f);
    try { ranked.push({ p, m: fs.statSync(p).mtimeMs }); } catch { /* 读不到就跳过 */ }
  }
  ranked.sort((a, b) => b.m - a.m);
  const out = [];
  for (const { p } of ranked.slice(0, Math.min(limit, 800))) {
    const d = readJsonQuiet(p);
    const sum = sessionSummaryOf(d);
    if (sum) out.push(sum);
  }
  return out;
}

/** 这个来源是不是"当前进程自己"：是的话走内存索引，别去读盘。 */
function isSelfSource(id) {
  const dir = sourceDirOf(id);
  return !dir || path.resolve(dir) === path.resolve(path.join(DATA_DIR, 'sessions'));
}

async function probeAccounts() {
  const base = path.dirname(DATA_DIR);            // 都是 QQAgent 根目录下的 data / data-1 …
  const qqMap = readJsonQuiet(path.join(base, 'data', 'four-qq.json')) || {};
  const out = await Promise.all(ACCOUNT_SLOTS.map(async (slot) => {
    const cfg = readJsonQuiet(path.join(base, slot.dir, 'config.json'));
    const snow = cfg?.snowluma || {};
    const httpUrl = String(snow.httpUrl || `http://127.0.0.1:${slot.port}`).replace(/\/+$/, '');
    const token = String(snow.httpAccessToken || snow.accessToken || '');
    let online = false, nickname = '', selfId = '';
    if (cfg) {
      try {
        const res = await fetch(`${httpUrl}/get_login_info`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
          body: '{}',
          signal: AbortSignal.timeout(1500)
        });
        const d = await res.json().catch(() => null);
        if (d && (d.status === 'ok' || Number(d.retcode) === 0)) {
          online = true;
          nickname = String(d.data?.nickname || '');
          selfId = String(d.data?.user_id || '');
        }
      } catch { /* 端口没开就是这个号的实例没跑 */ }
    }
    const ch = (cfg?.characters?.list || []).find((x) => x.id === slot.id);
    return {
      id: slot.id,
      dir: slot.dir,
      httpUrl,
      // 优先用配置里记的号；没有就用实测的 self_id；再没有查 data/four-qq.json
      qq: String(ch?.qq || selfId || qqMap[slot.id] || ''),
      nickname,
      selfId,
      online,
      // 这个实例里她是不是启用的（没跑起来的实例看不出来，按有配置算）
      enabled: ch ? ch.enabled !== false : Boolean(cfg)
    };
  }));
  out.sort((a, b) => ACCOUNT_SLOTS.findIndex((s) => s.id === a.id) - ACCOUNT_SLOTS.findIndex((s) => s.id === b.id));
  return { accounts: out, at: Date.now() };
}

/**
 * 构建路由表。
 * @param {object} deps 依赖注入
 */
export function createRoutes(deps) {
  const {
    store, memory, sessions, onebot, orchestrator, moments, squad, sober, chaos,
    emit, log,
    // app.js 内部的过程/状态
    localVersion, compareSemver, UPDATE_INFO_URL,
    sanitizeConfig, keyEndpointAllowed, sanitizeProvider,
    readBody, authorize,
    snowlumaDir, snowlumaWsPort, snowlumaWebuiUrl, snowlumaStatus, snowlumaLogs,
    launchSnowluma, stopSnowluma,
    qqPortableStatus, qqPortableLogs, launchPortableQQ, stopPortableQQ,
    visionScan,
    buildUsageStats, buildUsageBreakdown,
    reloadSkills
  } = deps;

  // 小工具：读请求体（容错：没 body 当空对象）。
  // 但 readBody 明确标记的可暴露错误（400 非法 JSON / 413 过大）必须透传，
  // 否则会从"应返回 400"退化成静默当成空 patch。
  const bodyOf = (req) => readBody(req).catch((e) => { if (e?.expose) throw e; return {}; });

  /**
   * Skill 可用性判断的运行期上下文。
   * 必须和 orchestrator 用同一份输入，否则会出现
   * "设置页说可用、运行时空工具列表"的口径分裂。
   */
  const skillRuntimeContext = () => {
    const cfg = getConfig();
    return {
      skills: skillManager,
      toolsCfg: cfg.tools || {},
      // 与 orchestrator 同款判定：vision 开关开着，且当前模型没有被
      // 视觉扫描判定为 no-vision（曾经只看前半项，模型不支持时
      // 设置页仍显示视觉工具可用，运行时却剔除）
      visionEnabled: cfg.api?.vision !== false
        && modelImageVerdict(cfg.api?.provider, cfg.api?.model) !== 'no-vision',
      searchEnabled: cfg.webSearch?.enabled !== false,
      runtimeContext: {
        model: cfg.api?.model || '',
        provider: cfg.api?.provider || '',
        source: 'api'
      }
    };
  };

  const companionHandler = createCompanionHandler({ readBody, getConfig, store, orchestrator, sessions, onebot, emit });
  const archiveEmotion = createBioArchiveEmotion({ getConfig, readBody, skillManager, emit });
  return [
    { method: 'POST', pattern: '/api/bio-archive/emotion', handler: archiveEmotion.handler },
    // 子宫档案的后台记录（2026-11-20）：档案从控制台 localStorage 搬进情绪插件，bot 才能感受到
    { method: 'GET', pattern: '/api/bio-archive/record', handler: archiveEmotion.recordHandler },
    { method: 'POST', pattern: '/api/bio-archive/record', handler: archiveEmotion.recordHandler },
    { method: 'GET', pattern: '/api/bio-archive/live', handler: archiveEmotion.liveHandler },
    { method: 'POST', pattern: '/api/bio-archive/live', handler: archiveEmotion.liveHandler },
    { method: 'POST', pattern: '/api/bio-archive/reaction', handler: createBioArchiveReaction({
      getConfig, readBody, readLinkedEmotion: archiveEmotion.readLinkedEmotion
    }) },
    // ── 手机遥控（QQA 遥控 App）──
    ...createRemoteRoutes(deps),
    {
      method: 'GET', pattern: '/api/emotion/brain',
      handler: ({res,json,url}) => {
        const chatKey=String(url.searchParams.get('chatKey')||'');
        if(chatKey&&!/^(private|group):[^\s/\\]{1,100}$/.test(chatKey))return json(res,400,{error:'会话标识格式错误'});
        return json(res,200,readCognitionView({file:path.join(DATA_DIR,'emotion-life','cognition.json'),chatKey,turnId:String(url.searchParams.get('turnId')||''),enabled:skillManager.isEnabled('emotion-life')&&skillManager.settingsOf('emotion-life').cognitionEnabled!==false}));
      }
    },
    {
      method:'GET',pattern:'/api/emotion/continuity',
      handler:({res,json})=>{
       const entry=skillManager.capabilities.providersOf('continuity.status').find(x=>x.ownerId==='inner-world'&&typeof x.provider==='function');
       if(!entry||!skillManager.isEnabled('inner-world'))return json(res,200,{enabled:false,threads:[],opportunities:[],audit:[],pausedReason:'plugin-disabled'});
       try{return json(res,200,entry.provider());}catch{return json(res,503,{error:'续聊状态暂未就绪'});}
      }
    },
    {
      method:'POST',pattern:'/api/emotion/continuity/reconcile',
      handler:async({req,res,json})=>{
        const body=await readBody(req);
        if(typeof body?.id!=='string'||body.id.length>120||!['confirmed-sent','confirmed-not-sent','dismiss-unknown'].includes(body.outcome))return json(res,400,{error:'请指定待对账记录与确认结果'});
        const entry=skillManager.capabilities.providersOf('continuity.reconcile').find(x=>x.ownerId==='inner-world'&&typeof x.provider==='function');
        if(!entry||!skillManager.isEnabled('inner-world'))return json(res,409,{error:'内心世界插件尚未启用'});
        try{const result=await entry.provider({id:body.id,outcome:body.outcome});return json(res,result.ok?200:409,result);}catch{return json(res,503,{error:'对账暂未完成，请稍后重试'});}
      }
    },
    // ── 状态 / 数据目录 / 重置 ─────────────────────────────────────────
    {
      // Startup needs only HTTP readiness, not the potentially slow Windows QQ process probe.
      method: 'GET', pattern: '/api/ready',
      handler: ({ res, json }) => json(res, 200, { ready: true })
    },
    {
      method: 'GET', pattern: '/api/status',
      handler: async ({ res, json }) => {
        const dayKey = todayKey();
        const usage = sessions.todayUsage(dayKey);
        const cfgNow = getConfig();
        const cost = estimateCost(usage, { model: cfgNow.api?.model });
        // ┚ SnowLuma 运行判定用 WebUI 端口（进程即起即听）。
        // WS 3001 要等账号登录后才监听，用它判"运行中"会把"起了但未登录"
        // 误报成"未运行"（进而触发二次拉起 → 双实例管道冲突）。
        const webuiPort = deps.snowlumaWebuiPort();
        // 两个端口探测并行：串行时最坏 1.6s（各 800ms 超时），/api/status 每次都卡这么久
        const [slRunning, obPortOpen] = await Promise.all([
          deps.isPortOpen('127.0.0.1', webuiPort),
          deps.isPortOpen('127.0.0.1', snowlumaWsPort())
        ]);
        // 诊断：把"连不上"拆成三种用户能看懂的原因（给 UI 就绪度体检用）。
        let onebotDiagnosis = '';
        if (!onebot.connected) {
          if (!slRunning) onebotDiagnosis = 'SnowLuma 未运行：请到 SnowLuma 页签启动';
          else if (!obPortOpen) onebotDiagnosis = 'SnowLuma 已运行但无账号登录：请在 QQ 里完成登录（登录后数秒内会自动连上）';
          else if (String(onebot.lastConnectError || '').includes('401')) onebotDiagnosis = '访问令牌不匹配：正在自动轮换重试，若持续出现请在设置里核对 OneBot 令牌';
          else onebotDiagnosis = onebot.lastConnectError ? `连接失败：${String(onebot.lastConnectError).slice(0, 120)}` : '连接中…';
        }
        return json(res, 200, {
          onebot: {
            connected: onebot.connected,
            everConnected: onebot.everConnected,
            error: onebot.lastConnectError,
            diagnosis: onebotDiagnosis,
            self: onebot.selfInfo ? { userId: onebot.selfId, nickname: onebot.selfNickname } : null
          },
          snowluma: {
            dir: snowlumaDir(),
            running: slRunning,
            webuiUrl: snowlumaWebuiUrl(),
            ...snowlumaStatus()
          },
          qqPortable: await qqPortableStatus(),
          orchestrator: orchestrator.statusSummary(),
          usage,
          cost,
          cacheHitRate: cacheHitRate(usage),
          cacheCoverage: cacheCoverageRate(usage),
          webSearchCount: usage.webSearchCount || 0,
          paused: orchestrator.paused,
          pauseReason: orchestrator.pauseReason ?? null,
          dataDir: DATA_DIR
        });
      }
    },
    {
      method: 'POST', pattern: '/api/open-data-dir',
      handler: async ({ res, json }) => {
        try {
          spawn('explorer.exe', [DATA_DIR], { detached: true, stdio: 'ignore' }).unref();
          return json(res, 200, { ok: true, dir: DATA_DIR });
        } catch (error) {
          return json(res, 500, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'POST', pattern: '/api/reset-data',
      handler: async ({ res, json }) => {
        try {
          // 安全闸：只允许重置"看起来确实是数据目录"的路径。
          // QQ_AGENT_DATA_DIR 被误设成 C:\ 或用户目录时，无闸直接 rmSync 就是删盘。
          const resolved = path.resolve(DATA_DIR);
          const looksLikeDataDir = path.basename(resolved).toLowerCase().startsWith('data')
            || fs.existsSync(path.join(resolved, 'config.json'));
          if (!looksLikeDataDir || resolved === path.parse(resolved).root) {
            return json(res, 400, { ok: false, error: `数据目录不像 QQ Agent 数据目录，已拒绝重置：${resolved}` });
          }

          await orchestrator.abortAll();
          onebot.close();

          // 删前先备份：同级带时间戳的副本，出问题还能捞回来；备份失败则中止重置。
          let backupDir = '';
          try {
            const stamp = new Date().toISOString().replace(/[:.]/g, '-');
            backupDir = `${resolved}.backup-${stamp}`;
            fs.cpSync(resolved, backupDir, { recursive: true, force: true });
          } catch (error) {
            return json(res, 500, { ok: false, error: `备份失败，已中止重置：${String(error?.message ?? error)}` });
          }

          // 只清内容，不删目录本身（目录可能被占用/是挂载点）；
          // 跳过 qq-agent.lock —— 那是本进程活着的凭证，删了会让第二个实例误判无锁启动。
          for (const name of fs.readdirSync(resolved)) {
            if (name === 'qq-agent.lock') continue;
            fs.rmSync(path.join(resolved, name), { recursive: true, force: true });
          }
          const { loadConfig } = await import('./config.js');
          updateConfig(loadConfig());
          return json(res, 200, { ok: true, backupDir, message: `已重置为初始形态（原数据已备份到 ${backupDir}），请重启应用` });
        } catch (error) {
          return json(res, 500, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },

    // ── 成本看板 ─────────────────────────────────────────────────────
    {
      method: 'GET', pattern: '/api/usage/stats',
      handler: async ({ res, json, url }) => {
        try {
          const raw = String(url.searchParams.get('range') || url.searchParams.get('days') || '7');
          const stats = await buildUsageStats({ range: raw });
          return json(res, 200, { ok: true, range: raw, ...stats });
        } catch (error) {
          return json(res, 500, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'GET', pattern: '/api/usage/breakdown',
      handler: async ({ res, json, url }) => {
        try {
          const raw = String(url.searchParams.get('range') || '7');
          const dim = String(url.searchParams.get('dim') || '');
          const key = String(url.searchParams.get('key') || '');
          const by = String(url.searchParams.get('by') || '');
          const r = await buildUsageBreakdown({ range: raw, dim, key, by });
          return json(res, 200, { ok: true, ...r });
        } catch (error) {
          return json(res, 500, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },

    // ── 价格表 ───────────────────────────────────────────────────────
    {
      method: 'GET', pattern: '/api/model-prices',
      handler: async ({ res, json, url }) => json(res, 200, {
        prices: listOfficialPrices(),
        current: resolveOfficialPrice(String(url.searchParams.get('model') || getConfig().api?.model || '')),
        remote: { ...priceFeedStatus(), url: FIXED_PRICE_FEED_URL }
      })
    },
    {
      method: 'POST', pattern: '/api/model-prices/refresh',
      handler: async ({ res, json }) => {
        const st = await refreshPriceFeed(FIXED_PRICE_FEED_URL);
        return json(res, 200, {
          ok: st.ok, remote: st,
          prices: listOfficialPrices(),
          current: resolveOfficialPrice(getConfig().api?.model || '')
        });
      }
    },

    // ── SnowLuma 进程管理 ────────────────────────────────────────────
    {
      method: 'POST', pattern: '/api/snowluma/launch',
      handler: async ({ res, json }) => {
        try {
          const result = await launchSnowluma();
          return json(res, result.ok ? 200 : 400, result);
        } catch (error) {
          return json(res, 500, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'GET', pattern: '/api/snowluma/logs',
      handler: async ({ res, json }) => json(res, 200, { logs: snowlumaLogs.slice(-200) })
    },
    {
      method: 'POST', pattern: '/api/snowluma/stop',
      handler: async ({ res, json }) => {
        try {
          const stopped = stopSnowluma();
          return json(res, 200, { ok: true, stopped, embedded: snowlumaStatus().embedded, pid: snowlumaStatus().pid });
        } catch (error) {
          return json(res, 500, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'POST', pattern: '/api/snowluma/open-folder',
      handler: async ({ res, json }) => {
        const dir = snowlumaDir();
        if (!dir) return json(res, 400, { ok: false, error: '找不到 SnowLuma 目录' });
        spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref();
        return json(res, 200, { ok: true });
      }
    },
    {
      method: 'POST', pattern: '/api/snowluma/open-webui',
      handler: async ({ res, json }) => {
        const webuiUrl = snowlumaWebuiUrl();
        if (!webuiUrl) return json(res, 400, { ok: false, error: '没有找到 SnowLuma WebUI 地址（等日志出现 listening 后再试）' });
        spawn('cmd.exe', ['/c', 'start', '', webuiUrl], { detached: true, stdio: 'ignore' }).unref();
        return json(res, 200, { ok: true, webuiUrl });
      }
    },

    // ── 便携 QQ 进程管理 ─────────────────────────────────────────────
    {
      method: 'POST', pattern: '/api/qq-portable/launch',
      handler: async ({ res, json }) => {
        try {
          const result = await launchPortableQQ();
          return json(res, result.ok ? 200 : 400, result);
        } catch (error) {
          return json(res, 500, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'POST', pattern: '/api/qq-portable/stop',
      handler: async ({ res, json }) => {
        try {
          const result = await stopPortableQQ();
          return json(res, result.ok ? 200 : 400, result);
        } catch (error) {
          return json(res, 500, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'GET', pattern: '/api/qq-portable/logs',
      handler: async ({ res, json }) => json(res, 200, { logs: qqPortableLogs.slice(-200) })
    },
    {
      method: 'GET', pattern: '/api/qq-portable/status',
      handler: async ({ res, json }) => json(res, 200, await qqPortableStatus())
    },

    // ── 体检 / 引导 ──────────────────────────────────────────────────
    {
      method: 'GET', pattern: '/api/onebot/groups',
      handler: async ({ res, json }) => {
        try {
          const list = await onebot.call('get_group_list');
          const groups = (Array.isArray(list) ? list : (list?.data ?? []))
            .map((g) => ({ id: String(g.group_id), name: String(g.group_name ?? g.group_id) }));
          return json(res, 200, { groups });
        } catch (error) {
          return json(res, 502, { error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'GET', pattern: '/api/onebot/friends',
      handler: async ({ res, json }) => {
        try {
          const list = await onebot.call('get_friend_list');
          const friends = (Array.isArray(list) ? list : (list?.data ?? []))
            .map((f) => ({ id: String(f.user_id), name: String(f.remark || f.nickname || f.user_id) }));
          return json(res, 200, { friends });
        } catch (error) {
          return json(res, 502, { error: String(error?.message ?? error) });
        }
      }
    },

    // ── 人设模板 ─────────────────────────────────────────────────────
    {
      method: 'GET', pattern: '/api/persona-templates',
      handler: async ({ res, json }) => {
        const { PERSONAS } = await import('./personas.js');
        const builtins = Object.entries(PERSONAS).map(([id, p]) => ({ id, name: p.name, text: p.text, builtin: true }));
        const customs = (getConfig().customPersonas || []).map((p, i) => ({
          id: `custom_${i}`, name: p.name, text: p.text, customRules: p.customRules || '', builtin: false
        }));
        return json(res, 200, { templates: [...builtins, ...customs] });
      }
    },
    {
      method: 'POST', pattern: '/api/persona-templates',
      handler: async ({ req, res, json }) => {
        const body = await bodyOf(req);
        const name = String(body.name ?? '').trim().slice(0, 50);
        const text = String(body.text ?? '').trim();
        if (!name || !text) return json(res, 400, { ok: false, error: '人设名称和角色设定都不能为空' });
        const entry = { name, text };
        if (String(body.customRules ?? '').trim()) entry.customRules = String(body.customRules).trim();
        const next = [...(getConfig().customPersonas || []), entry];
        updateConfig({ customPersonas: next });
        return json(res, 200, { ok: true, templates: next });
      }
    },
    {
      method: 'DELETE', pattern: /^\/api\/persona-templates\/(custom_\d+)$/,
      handler: async ({ res, json, match }) => {
        const idx = Number(match[1].replace('custom_', ''));
        const next = (getConfig().customPersonas || []).filter((_, i) => i !== idx);
        updateConfig({ customPersonas: next });
        return json(res, 200, { ok: true });
      }
    },

    // ── 多角色（见 src/characters.js）────────────────────────────────
    {
      method: 'GET', pattern: '/api/characters',
      handler: async ({ res, json }) => {
        const cfg = getConfig();
        const c = cfg.characters || {};
        return json(res, 200, {
          list: allCharacters(cfg).map((ch) => ({ ...ch, displayName: characterName(ch, cfg) })),
          defaultId: DEFAULT_CHARACTER_ID,
          byChat: c.byChat || {},
          summon: c.summon !== false,
          home: getCharacter(c.home, cfg)?.id || DEFAULT_CHARACTER_ID,
          mainModel: { provider: cfg.api?.provider || '', model: cfg.api?.model || '' },
          // 角色专属接口（char_<id>）额外带上 Base URL 和「有没有 Key」，给角色页的接口表单回显
          providers: currentProviders().map((p) => ({
            id: p.id, displayName: p.displayName || p.id, models: p.models || [],
            ...(p.id.startsWith('char_') ? { baseURL: p.baseURL || '', hasKey: Boolean(String(p.apiKey || '').trim() && p.apiKey !== '******') } : {})
          })),
          allow: { groups: (cfg.allow?.groups || []).map(String), private: (cfg.allow?.private || []).map(String) }
        });
      }
    },
    {
      // 只收角色相关的四个字段；每项单独校验，非法项直接 400，不做半截保存
      method: 'POST', pattern: '/api/characters',
      handler: async ({ req, res, json }) => {
        const body = await bodyOf(req);
        const patch = {};
        if (body.list !== undefined) {
          if (!Array.isArray(body.list) || body.list.length > 30) return json(res, 400, { error: '角色列表格式不对（最多 30 个）' });
          const list = body.list.map(normalizeCharacter);
          if (list.some((x) => !x)) return json(res, 400, { error: '有角色缺少名字或编号不合法' });
          if (new Set(list.map((x) => x.id)).size !== list.length) return json(res, 400, { error: '角色编号重复' });
          if (!list.some((x) => x.id === DEFAULT_CHARACTER_ID)) list.unshift(normalizeCharacter(BUILTIN_CHARACTERS[0]));
          const providerIds = new Set(currentProviders().map((p) => p.id));
          const badModel = list.find((x) => x.model.provider && !providerIds.has(x.model.provider));
          if (badModel) return json(res, 400, { error: `「${badModel.name}」指定的模型提供商不存在，请重新选择模型` });
          patch.list = list;
        }
        const ids = new Set((patch.list || allCharacters()).map((x) => x.id));
        if (body.byChat !== undefined) {
          if (!body.byChat || typeof body.byChat !== 'object' || Array.isArray(body.byChat)) return json(res, 400, { error: '值班会话格式不对' });
          const byChat = {};
          for (const [key, id] of Object.entries(body.byChat)) {
            if (!/^(group|private):\d{5,20}$/.test(key)) return json(res, 400, { error: `会话编号不合法：${key}` });
            if (!ids.has(String(id))) return json(res, 400, { error: `会话 ${key} 指定的角色不存在` });
            if (id !== DEFAULT_CHARACTER_ID) byChat[key] = String(id);   // 小鲸鱼值班是默认，不必记
          }
          patch.byChat = { __replace__: byChat };
        } else if (patch.list) {
          // 删掉了角色：它负责的会话交回小鲸鱼
          const byChat = Object.fromEntries(Object.entries(getConfig().characters?.byChat || {}).filter(([, id]) => ids.has(id)));
          patch.byChat = { __replace__: byChat };
        }
        if (body.summon !== undefined) patch.summon = body.summon !== false;
        if (body.home !== undefined) {
          if (!ids.has(String(body.home))) return json(res, 400, { error: '首页角色不存在' });
          patch.home = String(body.home);
        } else if (patch.list && !ids.has(getConfig().characters?.home)) {
          patch.home = DEFAULT_CHARACTER_ID;
        }
        updateConfig({ characters: patch });
        // 角色页改了「归哪个 QQ 号管」，顺手同步 setup 脚本的账号表
        // （data/four-qq.json），免得下次跑 --apply 又按旧号生成一遍配置。
        if (patch.list) {
          const mapFile = path.join(DATA_DIR, 'four-qq.json');
          const map = readJsonQuiet(mapFile);
          if (map && typeof map === 'object' && !Array.isArray(map)) {
            let touched = false;
            for (const ch of patch.list) {
              if (ch.qq && map[ch.id] !== ch.qq) { map[ch.id] = ch.qq; touched = true; }
            }
            if (touched) {
              try { fs.writeFileSync(mapFile, JSON.stringify(map, null, 2) + '\n'); } catch { /* 只读目录就算了 */ }
            }
          }
        }
        return json(res, 200, { ok: true });
      }
    },

    {
      // 四个号的总览：各自绑哪个号、在不在线（角色页顶部的账号条用这个）
      method: 'GET', pattern: '/api/accounts',
      handler: async ({ res, json, url }) => {
        const fresh = url.searchParams.get('fresh') === '1';
        if (fresh || !accountsCache || Date.now() - accountsCache.at > 15000) {
          accountsCache = await probeAccounts();
        }
        return json(res, 200, accountsCache);
      }
    },

    // ── 角色各自的情绪 / 记忆（见 src/cast-life.js；小鲸鱼用原来的情绪和记忆页）──
    {
      method: 'GET', pattern: '/api/cast',
      handler: async ({ res, json, url }) => {
        const id = String(url.searchParams.get('id') || '');
        if (!isCast(id)) return json(res, 404, { error: '没有这个角色（小鲸鱼请看原来的页面）' });
        return json(res, 200, castLifeView(id));
      }
    },
    {
      // action: add-memory（title, text, mood）/ del-memory（memId）
      method: 'POST', pattern: '/api/cast',
      handler: async ({ req, res, json }) => {
        const body = await bodyOf(req);
        const id = String(body.id || '');
        if (!isCast(id)) return json(res, 404, { error: '没有这个角色' });
        try {
          if (body.action === 'add-memory') addMemory(id, { title: body.title, text: body.text, mood: body.mood || '平静' });
          else if (body.action === 'del-memory') removeMemory(id, String(body.memId || ''));
          else return json(res, 400, { error: '未知操作' });
          return json(res, 200, castLifeView(id));
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
    },
    // ── 识海「喂它一段记忆」（2026-11-03）：主人亲手写给小鲸鱼的记忆，存 data/shihai-fed.json；
    //    conversation-memory 的情景回想（cognition.js loadIndex）会把它和 points-index 一起检索，
    //    所以聊天时能被想起。其他角色走上面的 /api/cast add-memory。
    {
      method: 'GET', pattern: '/api/shihai/fed',
      handler: async ({ res, json }) => json(res, 200, { ok: true, points: readFedMemories() })
    },
    {
      method: 'POST', pattern: '/api/shihai/fed',
      handler: async ({ req, res, json }) => {
        const body = await bodyOf(req);
        const text = String(body.text || '').replace(/\s+/g, ' ').trim();
        if (!text) return json(res, 400, { error: '记忆内容是空的' });
        if (text.length > 200) return json(res, 400, { error: '一段记忆最多 200 字' });
        const EMOS = ['安心', '开心', '心动', '好奇', '委屈', '平静', '失去', '野心'];
        const emotion = EMOS.includes(body.emotion) ? body.emotion : '平静';
        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const pledge = /记住|别忘了/.test(text);
        const point = {
          t: text.length > 18 ? text.slice(0, 17) + '…' : text,
          d: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
          at: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
          e: emotion, s: text, who: ['主人'], where: '', sense: '',
          sig: pledge ? 1 : Math.max(0.4, Math.min(0.95, 0.4 + text.length / 80)),
          ctx: body.ctx === '群' ? '群' : '私', fed: true, pledge
        };
        const list = readFedMemories();
        list.push(point);
        writeFedMemories(list.slice(-500));
        return json(res, 200, { ok: true, point, count: Math.min(list.length, 500) });
      }
    },
    {
      // 角色专属接口：保存 Base URL / API Key（空 = 保留原 Key）。模型列表走 /api/providers/models、
      // 拉取走 /api/providers/fetch-models、删除整个接口走 DELETE /api/providers（providerId = char_<角色id>）
      method: 'POST', pattern: '/api/characters/api',
      handler: async ({ req, res, json }) => {
        try {
          const body = await bodyOf(req);
          const ch = getCharacter(String(body.character || ''));
          if (!ch || ch.id !== String(body.character || '')) return json(res, 404, { ok: false, error: '没有这个角色' });
          const p = upsertCharacterProvider({ charId: ch.id, name: characterName(ch), baseUrl: body.baseUrl, apiKey: String(body.apiKey ?? '') });
          return json(res, 200, { ok: true, provider: { id: p.id, displayName: p.displayName, baseURL: p.baseURL, models: p.models || [], hasKey: Boolean(String(p.apiKey || '').trim()) } });
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },

    // ── 角色朋友圈（见 src/moments.js）──────────────────────────────
    {
      method: 'GET', pattern: '/api/moments',
      handler: async ({ res, json }) => json(res, 200, moments ? moments.view() : { posts: [], disabled: true })
    },
    {
      // action: post（主人发动态）/ comment / like / delete / generate（让某个角色马上发一条）/ settings
      method: 'POST', pattern: '/api/moments',
      handler: async ({ req, res, json }) => {
        if (!moments) return json(res, 503, { error: '朋友圈服务没有启动' });
        const body = await bodyOf(req);
        try {
          switch (body.action) {
            case 'post': moments.userPost(body.text); break;
            case 'comment': moments.userComment(String(body.postId || ''), body.text, body.replyTo ? String(body.replyTo) : null); break;
            case 'like': moments.toggleLike(String(body.postId || '')); break;
            case 'delete': moments.remove(String(body.postId || '')); break;
            case 'generate': await moments.postNow(String(body.character || '')); break;
            case 'settings': {
              const s = body.settings || {};
              const patch = {};
              if (s.enabled !== undefined) patch.enabled = s.enabled === true;
              if (s.useChats !== undefined) patch.useChats = s.useChats === true;
              for (const k of ['perDayMin', 'perDayMax', 'dailyBudget']) if (s[k] !== undefined && Number.isFinite(Number(s[k]))) patch[k] = Math.max(0, Math.round(Number(s[k])));
              if (patch.perDayMin !== undefined && patch.perDayMax !== undefined && patch.perDayMax < patch.perDayMin) patch.perDayMax = patch.perDayMin;
              updateConfig({ moments: patch });
              break;
            }
            default: return json(res, 400, { error: '未知操作' });
          }
          return json(res, 200, moments.view());
        } catch (e) {
          return json(res, e.status || (e.budget ? 429 : 500), { error: e.message || String(e) });
        }
      }
    },

    // ── 她拍下的照片（见 src/house-photos.js，2026-11-04）──────────────
    {
      // ?char=xiaojingyu → 最近的照片（新的在前）
      method: 'GET', pattern: '/api/house-photos',
      handler: async ({ res, json, url }) => json(res, 200, { photos: listPhotos(String(url.searchParams.get('char') || DEFAULT_CHARACTER_ID), 30) })
    },
    {
      method: 'GET', pattern: /^\/api\/house-photos\/([a-z0-9_-]{1,32})\/([\w.-]{1,80}\.jpg)$/,
      handler: async ({ res, json, match }) => {
        const p = photoFile(match[1], match[2]);
        if (!p) return json(res, 404, { error: '照片不在了' });
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=604800' });
        res.end(fs.readFileSync(p));
        return undefined;
      }
    },
    {
      // 小屋页「她拍一张」：{ char, image: dataURL, where, line, title, moments: true=顺手发一条朋友圈 }
      method: 'POST', pattern: '/api/house-photos',
      handler: async ({ req, res, json }) => {
        const body = await bodyOf(req);
        try {
          const char = String(body.char || DEFAULT_CHARACTER_ID);
          if (getCharacter(char)?.id !== char) return json(res, 400, { error: '没有这个角色' });
          const photo = savePhoto({ char, image: body.image, where: body.where, line: body.line, title: body.title, by: 'page' });
          let post = null;
          if (body.moments) {
            if (!moments) return json(res, 503, { error: '朋友圈服务没有启动', photo });
            post = await moments.postNow(char, { photo });
          }
          const { path: _p, ...pub } = photo;
          return json(res, 200, { photo: pub, post });
        } catch (e) {
          return json(res, e.status || (e.budget ? 429 : 500), { error: e.message || String(e) });
        }
      }
    },

    // ── 小屋音乐播放器：只搜整首能听的歌（见 src/music-online.js，2026-11-12）──
    {
      // ?q=歌名 → { songs: [{id,title,artist,album,art,seconds}], checked }
      method: 'GET', pattern: '/api/music/search',
      handler: async ({ res, json, url }) => {
        try {
          return json(res, 200, await searchFullTracks(String(url.searchParams.get('q') || '')));
        } catch (e) {
          return json(res, 502, { error: e.message || String(e) });
        }
      }
    },
    {
      // ?id=网易云歌曲 id → 302 到现取的整首播放地址（地址会过期，所以每次现取）
      method: 'GET', pattern: '/api/music/play',
      handler: async ({ res, json, url }) => {
        let target = '';
        try { target = await fullTrackUrl(url.searchParams.get('id')); } catch { /* 当作取不到 */ }
        if (!target) return json(res, 404, { error: '这首歌现在不能整首播放' });
        res.writeHead(302, { Location: target, 'Cache-Control': 'no-store' });
        res.end();
        return undefined;
      }
    },

    // ── 角色群聊 + 谁是卧底（见 src/squad.js）──────────────────────────
    {
      method: 'GET', pattern: '/api/squad',
      handler: async ({ res, json }) => json(res, 200, squad ? squad.view() : { disabled: true, threads: [], profiles: [] })
    },
    {
      // action: send（thread, text）/ chatter（topic，让角色们自己聊）/ stop / clear（thread）
      method: 'POST', pattern: '/api/squad',
      handler: async ({ req, res, json }) => {
        if (!squad) return json(res, 503, { error: '角色群聊服务没有启动' });
        const body = await bodyOf(req);
        try {
          switch (body.action) {
            case 'send': squad.send(String(body.thread || 'group'), body.text); break;
            case 'chatter': squad.chatter(body.topic); break;
            case 'stop': squad.stop(); break;
            case 'clear': squad.clear(String(body.thread || '')); break;
            case 'test': return json(res, 200, await squad.testCharacter(String(body.character || '')));
            default: return json(res, 400, { error: '未知操作' });
          }
          return json(res, 200, squad.view());
        } catch (e) {
          return json(res, e.status || 400, { error: e.message || String(e) });
        }
      }
    },
    {
      method: 'GET', pattern: '/api/squad/game',
      handler: async ({ res, json }) => json(res, 200, squad ? squad.gameView() : { game: null, history: [] })
    },
    {
      // action: start / describe（text）/ vote（target）/ end
      method: 'POST', pattern: '/api/squad/game',
      handler: async ({ req, res, json }) => {
        if (!squad) return json(res, 503, { error: '游戏服务没有启动' });
        const body = await bodyOf(req);
        try {
          switch (body.action) {
            case 'start': squad.startGame(Array.isArray(body.players) ? body.players : null); break;
            case 'describe': squad.userDescribe(body.text); break;
            case 'vote': squad.userVote(String(body.target || '')); break;
            case 'end': squad.endGame(); break;
            default: return json(res, 400, { error: '未知操作' });
          }
          return json(res, 200, squad.gameView());
        } catch (e) {
          return json(res, e.status || 400, { error: e.message || String(e) });
        }
      }
    },
    // ── 熵核回廊 · 横版动作肉鸽（src/chaos.js）：只负责队友在房间之间说一句 ──
    {
      method: 'GET', pattern: '/api/chaos',
      handler: async ({ res, json }) => json(res, 200, chaos ? chaos.view() : { roster: [], usage: { calls: 0, budget: 0 } })
    },
    {
      // body: { hero, speaker?, event, floor, room, boss, hp, blessings }
      method: 'POST', pattern: '/api/chaos/line',
      handler: async ({ req, res, json }) => {
        if (!chaos) return json(res, 503, { error: '熵核回廊服务没有启动' });
        const body = await bodyOf(req);
        try {
          return json(res, 200, await chaos.line(body || {}));
        } catch (e) {
          return json(res, e.status || 400, { error: e.message || String(e) });
        }
      }
    },
    // ── 独醒 · AI 剧本杀（src/sober.js） ─────────────────────────────
    {
      method: 'GET', pattern: '/api/sober',
      handler: async ({ res, json }) => json(res, 200, sober ? sober.view() : { scripts: [], game: null, history: [] })
    },
    {
      // action: start（scriptId, role）/ say（text）/ more / vote（target）/ next / end
      method: 'POST', pattern: '/api/sober',
      handler: async ({ req, res, json }) => {
        if (!sober) return json(res, 503, { error: '剧本杀服务没有启动' });
        const body = await bodyOf(req);
        try {
          const out = sober.act(body || {});
          return json(res, 200, out && out.scripts ? out : sober.view());
        } catch (e) {
          return json(res, e.status || 400, { error: e.message || String(e) });
        }
      }
    },

    // ── 多提供商模型目录 ─────────────────────────────────────────────
    {
      method: 'GET', pattern: '/api/providers',
      handler: async ({ res, json }) => {
        const providers = currentProviders().map((p) => ({
          id: p.id, displayName: p.displayName, baseURL: p.baseURL,
          apiKey: '', apiKeyFrom: p.apiKeyFrom || '', needsBaseUrl: p.needsBaseUrl === true,
          hasKey: !!p.apiKey, anthropicOrigin: p.anthropicOrigin === true,
          models: p.models, modelNames: p.modelNames || {}
        }));
        return json(res, 200, { providers, source: getConfig().providersSourceYaml });
      }
    },
    {
      method: 'GET', pattern: '/api/providers/key',
      handler: async ({ req, res, json, url }) => {
        if (!keyEndpointAllowed(req)) return json(res, 403, { error: '请求来源不被信任，已拒绝读取明文密钥。' });
        const pid = String(url.searchParams.get('providerId') || '');
        const p = currentProviders().find((x) => x.id === pid);
        return json(res, 200, { apiKey: p?.apiKey || '' });
      }
    },
    {
      method: 'GET', pattern: '/api/api-key',
      handler: async ({ req, res, json }) => {
        if (!keyEndpointAllowed(req)) return json(res, 403, { error: '请求来源不被信任，已拒绝读取明文密钥。' });
        return json(res, 200, { apiKey: String(getConfig().api.apiKey || '') });
      }
    },
    {
      method: 'GET', pattern: '/api/search-key',
      handler: async ({ req, res, json, url }) => {
        if (!keyEndpointAllowed(req)) return json(res, 403, { error: '请求来源不被信任，已拒绝读取明文密钥。' });
        const field = String(url.searchParams.get('field') || '');
        const allowed = ['deepseek', 'zhipu', 'bocha', 'baidu', 'metaso'];
        // 各家对应的环境变量名：Key 没存进配置但环境里有时，也算"有 Key"
        //（web-search.js 的取值优先级就是 cfg.apiKey > env），UI 的掩码/显示
        // 口径必须与之一致，否则会出现"明明能搜，Key 框却显示空"的错觉。
        const ENV_OF = {
          deepseek: 'DEEPSEEK_API_KEY',
          zhipu: 'ZHIPU_API_KEY',
          bocha: 'BOCHA_API_KEY',
          baidu: 'BAIDU_SEARCH_API_KEY',
          metaso: 'METASO_API_KEY'
        };
        if (allowed.includes(field)) {
          const fromCfg = String(getConfig().webSearch?.[field]?.apiKey || '');
          return json(res, 200, { apiKey: fromCfg, hasApiKey: Boolean(fromCfg || (ENV_OF[field] && process.env[ENV_OF[field]])) });
        }
        // 自定义搜索服务：field 形如 custom:<id>，按 id 在 providers 数组里找
        if (field.startsWith('custom:')) {
          const id = field.slice('custom:'.length);
          const entry = (getConfig().webSearch?.providers || []).find((p) => String(p.id) === id);
          const k = String(entry?.apiKey || '');
          return json(res, 200, { apiKey: k, hasApiKey: Boolean(k) });
        }
        return json(res, 400, { error: `未知搜索服务：${field}` });
      }
    },
    {
      // OneBot 令牌明文读取：控制台「显示」按钮专用（与 /api/search-key 同一套来源校验）。
      // 必须有这个端点：配置经 sanitizeConfig 脱敏后前端只拿得到掩码，
      // 用户想"看一眼现有令牌"只能走这里。
      method: 'GET', pattern: '/api/onebot-token',
      handler: async ({ req, res, json, url }) => {
        if (!keyEndpointAllowed(req)) return json(res, 403, { error: '请求来源不被信任，已拒绝读取明文密钥。' });
        const which = String(url.searchParams.get('which') || '');
        const snow = getConfig().snowluma || {};
        if (which === 'ws') return json(res, 200, { token: String(snow.accessToken || '') });
        if (which === 'http') return json(res, 200, { token: String(snow.httpAccessToken || snow.accessToken || '') });
        return json(res, 400, { error: `未知令牌类型：${which}` });
      }
    },
    {
      method: 'POST', pattern: '/api/providers/fetch-models',
      handler: async ({ req, res, json }) => {
        try {
          const body = await bodyOf(req);
          const cfgNow = getConfig();
          const baseUrl = String(body.baseUrl || cfgNow.api.baseUrl || '');
          // Key 解析顺序（2026-09-20 修 401 高发）：显式明文 > 按 providerId 查该提供商
          // 保存的 Key（dshProviderKeys / providers[].apiKey）> 顶层 api.apiKey。
          // 旧实现只看顶层 Key —— 多提供商场景下顶层只存"当前选中那个"的 Key，
          // 从其它提供商拉列表就会拿错 Key，全部 401。
          let apiKey = '';
          if (body.apiKey !== undefined && String(body.apiKey ?? '').trim() && body.apiKey !== '******') {
            apiKey = String(body.apiKey).trim();
          } else {
            const pid = String(body.providerId ?? '').trim();
            const p = pid ? currentProviders().find((x) => x.id === pid) : null;
            apiKey = String(p?.apiKey ?? '').trim();
            if (!apiKey) apiKey = String(cfgNow.api.apiKey || '').trim();
            if (apiKey === '******') apiKey = '';
          }
          const models = await fetchModelsFrom(baseUrl, apiKey);
          return json(res, 200, { ok: true, models });
        } catch (error) {
          return json(res, 502, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'POST', pattern: '/api/providers/test-one',
      handler: async ({ req, res, json }) => {
        try {
          const body = await bodyOf(req);
          const result = await testOneProvider({
            providerId: String(body.providerId ?? ''),
            baseUrl: String(body.baseUrl ?? ''),
            apiKey: String(body.apiKey ?? '')
          });
          return json(res, 200, { ok: true, result });
        } catch (error) {
          return json(res, 500, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'POST', pattern: '/api/providers/test-chat',
      handler: async ({ req, res, json }) => {
        try {
          const body = await bodyOf(req);
          const submitted = String(body.apiKey ?? '').trim();
          const apiKey = (submitted && submitted !== '******') ? submitted : resolveApiKey(getConfig());
          const baseUrl = String(body.baseUrl ?? '');
          const model = String(body.model ?? '');
          const result = await testModelChat({ baseUrl, apiKey, model });
          // 「思考方言」由内置方言表识别（原 thinking-adapters 插件收编进核心）。
          // 接在这里是为了让用户在"测试连通性"时就能看到这个模型会走哪套思考参数，
          // 而不是开了思考模式后默默不生效、只能去翻日志。
          let thinking = null;
          try {
            thinking = detectThinkingDialect({ baseUrl, model }) || null;
          } catch { /* 识别失败不影响连通性测试结论 */ }
          return json(res, 200, { ok: true, result: { ...result, thinking } });
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'POST', pattern: '/api/providers',
      handler: async ({ req, res, json }) => {
        try {
          const body = await bodyOf(req);
          const r = upsertProvider({
            baseUrl: String(body.baseUrl ?? ''), apiKey: String(body.apiKey ?? ''), models: body.models || []
          });
          return json(res, 200, { ok: true, ...r, provider: sanitizeProvider(r.provider) });
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'POST', pattern: '/api/providers/models',
      handler: async ({ req, res, json }) => {
        try {
          const body = await bodyOf(req);
          const p = addModelsToProvider(String(body.providerId ?? ''), body.models || []);
          if (!p) return json(res, 404, { ok: false, error: '提供商不存在' });
          return json(res, 200, { ok: true, provider: sanitizeProvider(p) });
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'DELETE', pattern: '/api/providers/models',
      handler: async ({ req, res, json }) => {
        try {
          const body = await bodyOf(req);
          const p = removeModelFromProvider(String(body.providerId ?? ''), String(body.modelId ?? ''));
          if (!p) return json(res, 404, { ok: false, error: '提供商或模型不存在' });
          return json(res, 200, { ok: true, provider: sanitizeProvider(p) });
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'POST', pattern: '/api/providers/set-key',
      handler: async ({ req, res, json }) => {
        const body = await bodyOf(req);
        const updated = setProviderKey(String(body.providerId ?? ''), String(body.apiKey ?? ''));
        if (!updated) return json(res, 404, { ok: false, error: '提供商不存在' });
        return json(res, 200, { ok: true, hasKey: !!updated.apiKey });
      }
    },
    {
      // 删除整个提供商（含 Key 与模型目录；当前选中它时一并清空选中态）
      method: 'DELETE', pattern: '/api/providers',
      handler: async ({ req, res, json }) => {
        try {
          const body = await bodyOf(req);
          const removed = removeProvider(String(body.providerId ?? ''));
          if (!removed) return json(res, 404, { ok: false, error: '提供商不存在' });
          return json(res, 200, { ok: true });
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'POST', pattern: '/api/providers/test-all',
      handler: async ({ res, json }) => {
        const results = await testAllProviders(currentProviders());
        const okCount = Object.values(results).filter((r) => r.ok).length;
        return json(res, 200, { ok: true, results, okCount, total: Object.keys(results).length });
      }
    },

    // ── 视觉能力 ─────────────────────────────────────────────────────
    {
      method: 'GET', pattern: '/api/vision/results',
      handler: async ({ res, json }) => json(res, 200, {
        results: { ...builtinVisionResults(currentProviders()), ...visionResults() },
        scanning: visionScan.running
      })
    },
    {
      method: 'POST', pattern: '/api/vision/scan',
      handler: async ({ req, res, json }) => {
        if (visionScan.running) return json(res, 409, { ok: false, error: '已有一次扫描正在进行' });
        const body = await bodyOf(req);
        const onlyProviderIds = Array.isArray(body?.providerIds) ? body.providerIds.map(String) : null;
        visionScan.running = true;
        emit('vision-scan', { phase: 'start' });
        scanModelsVision({ providers: currentProviders(), emit, onlyProviderIds, timeoutMs: 25000, limit: 3 })
          .then(({ total }) => emit('vision-scan', { phase: 'done', total }))
          .catch((error) => emit('vision-scan', { phase: 'error', error: String(error?.message ?? error) }))
          .finally(() => { visionScan.running = false; });
        return json(res, 202, { ok: true, started: true });
      }
    },

    // ── 自定义搜索提供商 ─────────────────────────────────────────────
    {
      method: 'GET', pattern: '/api/search-providers',
      handler: async ({ res, json }) => {
        const list = (getConfig().webSearch?.providers || []).map((p) => ({
          id: p.id, name: p.name, type: p.type, baseUrl: p.baseUrl, model: p.model,
          count: p.count, timeoutMs: p.timeoutMs, hasApiKey: Boolean(String(p.apiKey || '').trim())
        }));
        return json(res, 200, { providers: list });
      }
    },
    {
      method: 'POST', pattern: '/api/search-providers',
      handler: async ({ req, res, json }) => {
        try {
          const body = await bodyOf(req);
          const baseUrl = String(body.baseUrl ?? '').trim();
          const type = String(body.type ?? 'openai').trim() === 'bing' ? 'bing' : 'openai';
          if (!baseUrl) return json(res, 400, { ok: false, error: '接口地址不能为空' });
          const list = [...(getConfig().webSearch?.providers || [])];
          const existing = list.find((p) => p.baseUrl === baseUrl && p.type === type);
          let entry;
          if (existing) {
            existing.name = String(body.name ?? existing.name ?? '').trim() || existing.name;
            existing.baseUrl = baseUrl;
            existing.type = type;
            existing.model = String(body.model ?? existing.model ?? '').trim();
            existing.count = Math.min(20, Math.max(1, Number(body.count) || existing.count || 6));
            existing.timeoutMs = Math.max(5000, Number(body.timeoutMs) || existing.timeoutMs || 20000);
            // apiKey 语义（与「清除密钥」按钮配套）：
            //   undefined / '******' → 不动（保持原 Key）
            //   非空字符串           → 覆盖为新 Key
            //   ''（显式空串）        → 清除
            if (body.apiKey === undefined) {
              /* 未提交：保持原值 */
            } else if (String(body.apiKey) === '******') {
              /* 掩码回传：保持原值 */
            } else {
              existing.apiKey = String(body.apiKey).trim();
            }
            entry = existing;
          } else {
            entry = {
              id: `sp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
              name: String(body.name ?? '').trim() || baseUrl,
              type, baseUrl,
              apiKey: String(body.apiKey ?? '').trim() === '******' ? '' : String(body.apiKey ?? '').trim(),
              model: String(body.model ?? '').trim(),
              count: Math.min(20, Math.max(1, Number(body.count) || 6)),
              timeoutMs: Math.max(5000, Number(body.timeoutMs) || 20000)
            };
            list.push(entry);
          }
          updateConfig({ webSearch: { providers: list } });
          return json(res, 200, { ok: true, provider: { ...entry, apiKey: '', hasApiKey: Boolean(String(entry.apiKey || '').trim()) } });
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'DELETE', pattern: '/api/search-providers',
      handler: async ({ req, res, json }) => {
        try {
          const body = await bodyOf(req);
          const id = String(body.id ?? '').trim();
          if (!id) return json(res, 400, { ok: false, error: '缺少 id' });
          const list = (getConfig().webSearch?.providers || []).filter((p) => String(p.id) !== id);
          updateConfig({ webSearch: { providers: list } });
          const cur = String(getConfig().webSearch?.provider || '');
          if (cur === `custom:${id}`) updateConfig({ webSearch: { provider: 'bing' } });
          return json(res, 200, { ok: true });
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'POST', pattern: '/api/search-providers/test',
      handler: async ({ req, res, json }) => {
        const startedAt = Date.now();
        try {
          const body = await bodyOf(req);
          const provId = String(body.providerId ?? '').trim();
          const r = await customSearch('qq agent 测试', provId || null);
          return json(res, 200, { ok: true, result: { ok: true, count: r.results.length, sample: r.results[0]?.title || '', latencyMs: Date.now() - startedAt } });
        } catch (error) {
          return json(res, 200, { ok: true, result: { ok: false, note: String(error?.message ?? error), latencyMs: Date.now() - startedAt } });
        }
      }
    },

    { method: 'POST', pattern: '/api/companion/chat', handler: companionHandler },
    { method: 'GET', pattern: '/api/companion/chat', handler: companionHandler },

    // ── 连通性测试 ───────────────────────────────────────────────────
    {
      method: 'POST', pattern: '/api/test/api',
      handler: async ({ res, json }) => {
        const startedAt = Date.now();
        try {
          const r = await chatCompletion({ messages: [{ role: 'user', content: '请只回复两个字符：pong' }], tools: null, temperature: 0 });
          const reply = typeof r.message.content === 'string' ? r.message.content.slice(0, 100) : '';
          return json(res, 200, { ok: true, model: r.model, reply, latencyMs: Date.now() - startedAt });
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message ?? error), latencyMs: Date.now() - startedAt });
        }
      }
    },

    // ── 配置 ─────────────────────────────────────────────────────────
    {
      method: 'GET', pattern: '/api/config',
      handler: async ({ res, json }) => json(res, 200, sanitizeConfig(getConfig()))
    },
    {
      // 完整系统提示词预览：按**当前**插件/技能/工具启用状态组装（没开的不出现），
      // 供设置-工具与技能页和技能页右侧预览共用。走后端而不是前端拼：组装逻辑
      // 就是运行时的 buildSystemPrompt + getToolAvailability，前端另写一份迟早漂移。
      // 注意 skillContext 与 orchestrator 同构（visionEnabled/searchEnabled/toolsCfg），
      // 否则预览和实际运行的口径会分裂。
      //
      // POST + 可选 overrides：前端自动保存有 600ms 防抖，用户刚点的开关还没落盘；
      // 调用方把"当前工具面板状态"随请求发来，这里先 deepMerge 到临时副本上组装
      // （绝不写回 currentConfig），预览就能立即反映未保存的开关。
      method: '*', pattern: '/api/prompt-preview',
      handler: async ({ req, res, json }) => {
        const cfg = getConfig();
        let overrides = {};
        try {
          if (req.method === 'POST') overrides = (await bodyOf(req)) || {};
        } catch { overrides = {}; }
        const effective = Object.keys(overrides).length
          ? deepMergeConfig(structuredClone(cfg), structuredClone(overrides))
          : cfg;
        const skillContext = {
          skills: skillManager,
          toolsCfg: effective.tools || {},
          visionEnabled: effective.api?.vision !== false
            && modelImageVerdict(effective.api?.provider, effective.api?.model) !== 'no-vision',
          searchEnabled: effective.webSearch?.enabled !== false,
          runtimeContext: { model: effective.api?.model || '', provider: effective.api?.provider || '', source: 'api' }
        };
        const { buildSystemPrompt } = await import('./prompt.js');
        const { buildToolDefs } = await import('./tools.js');
        const { getToolAvailability } = await import('./tool-registry.js');
        // 可用工具清单与 orchestrator 同一口径（tools.js 的 def → OpenAI 函数名）
        const tools = buildToolDefs()
          .filter((d) => getToolAvailability(d.id, skillContext).enabled)
          .map((d) => ({ id: d.id, name: d.name, description: d.description, category: d.category }));
        return json(res, 200, {
          systemPrompt: buildSystemPrompt({ skillContext }),
          tools
        });
      }
    },
    {
      method: 'GET', pattern: '/api/community/blocklist',
      handler: async ({ res, json }) => json(res, 200, { ok: true, ids: getGlobalBlocklist() })
    },
    {
      method: 'POST', pattern: '/api/community/blocklist',
      handler: async ({ req, res, json }) => {
        const body = await bodyOf(req);
        const ids = Array.isArray(body?.ids) ? body.ids : [];
        try {
          const { ids: actual, warning } = await updateGlobalBlocklist(ids, { mode: String(body?.mode || 'replace') });
          emit('status', { communityBlocklistUpdated: true });
          return json(res, 200, { ok: true, ids: actual, warning: warning || '' });
        } catch (error) {
          return json(res, 502, { ok: false, error: `云端屏蔽名单更新失败：${String(error?.message ?? error)}` });
        }
      }
    },

    // ── 社区市场：账号 + 发布 + 口令安装（全部代理官网，浏览器不直连）──────
    // 凭据存 data/account.json（不走 config：GET /api/config 会脱敏回传整个配置，
    // 塞进 config 等于自造泄露面）。所有端点失败都返回 502 + 服务器原始文案。
    {
      method: 'GET', pattern: '/api/market/accounts',
      handler: async ({ res, json }) => {
        const accounts = listAccounts().map((a) => ({ username: a.username, savedAt: a.savedAt }));
        return json(res, 200, { ok: true, accounts });
      }
    },
    {
      // 登录 / 注册。mode: login | register。注册三要素：登录 ID + 展示用户名 + 密码。
      // 成功后凭据自动落盘。
      method: 'POST', pattern: '/api/market/login',
      handler: async ({ req, res, json }) => {
        const body = await bodyOf(req);
        try {
          const r = await loginAccount({
            loginId: String(body?.loginId || ''),
            displayName: String(body?.displayName || ''),
            password: String(body?.password || ''),
            mode: body?.mode === 'register' ? 'register' : 'login'
          });
          return json(res, 200, { ok: true, account: r.account, accounts: r.accounts.map((a) => ({ username: a.username, savedAt: a.savedAt })) });
        } catch (error) {
          return json(res, 502, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      // 登出（删本地凭据 + 吊销远端 token）
      method: 'POST', pattern: '/api/market/logout',
      handler: async ({ req, res, json }) => {
        const body = await bodyOf(req);
        const username = String(body?.username || '');
        if (!username) return json(res, 400, { ok: false, error: '缺少 username' });
        const accounts = await removeAccount(username);
        return json(res, 200, { ok: true, accounts: accounts.map((a) => ({ username: a.username, savedAt: a.savedAt })) });
      }
    },
    {
      // 发布一个已安装的 skill/plugin 到市场（待审核）。
      // body: { kind: 'skill'|'plugin', id, displayName, description, accountUsername }
      method: 'POST', pattern: '/api/market/publish',
      handler: async ({ req, res, json }) => {
        const body = await bodyOf(req);
        const kind = body?.kind === 'plugin' ? 'plugin' : 'skill';
        const id = String(body?.id || '');
        if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(id)) {
          return json(res, 400, { ok: false, error: `无效的 ${kind} id：${id}` });
        }
        const acc = listAccounts().find((a) => a.username === String(body?.accountUsername || ''));
        if (!acc) return json(res, 401, { ok: false, error: '请先选择一个已登录的账号' });
        try {
          const r = await publishModule({
            kind, id,
            displayName: String(body?.displayName || ''),
            description: String(body?.description || ''),
            token: acc.token,
            // 阿里云验证码验签参数：远端市场对发布强制要求（一次性，前端弹出验证后拿到）
            captchaVerifyParam: String(body?.captchaVerifyParam || '')
          });
          return json(res, 200, {
            ok: true, item: r.item || null,
            renamedTo: r.renamedTo || null,
            note: r.note || ''
          });
        } catch (error) {
          return json(res, 502, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      // 口令批量校验：body { codes: [...] } → 每个口令的条目摘要
      method: 'POST', pattern: '/api/market/verify',
      handler: async ({ req, res, json }) => {
        const body = await bodyOf(req);
        const codes = (Array.isArray(body?.codes) ? body.codes : [body?.code])
          .map((c) => String(c ?? '').trim().toUpperCase())
          .filter((c) => /^[A-Z0-9]{1,32}$/.test(c))
          .slice(0, 30);
        if (!codes.length) return json(res, 400, { ok: false, error: '没有有效的口令' });
        try {
          const results = await verifyInstallCodes(codes);
          return json(res, 200, { ok: true, results });
        } catch (error) {
          return json(res, 502, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      // 口令安装：body { code, entry }（entry = verify 阶段拿到的条目，含服务器判定的 type）。
      // 类型路由由服务器 entry.type 决定：技能页输插件口令也会装进 plugins/。
      method: 'POST', pattern: '/api/market/install',
      handler: async ({ req, res, json }) => {
        const body = await bodyOf(req);
        const code = String(body?.code || '').trim().toUpperCase();
        if (!/^[A-Z0-9]{4,12}$/.test(code)) return json(res, 400, { ok: false, error: '口令格式无效' });
        try {
          const r = await installByCode({ code, verified: body?.entry || null });
          // 安装完立即重扫，让新模块马上出现在页签里（热重载 watcher 也行，
          // 但目录删除重建的场景 watcher 会丢事件 —— reload 是唯一可靠路径）
          try { await reloadSkills({ reason: 'market-install' }); } catch { /* 重扫失败不影响安装结果 */ }
          return json(res, 200, { ok: true, kind: r.kind, id: r.id, dir: r.dir });
        } catch (error) {
          return json(res, 502, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },

    // ── Skill 管理 ─────────────────────────────────────────────────────
    // 统一开关入口：前端只改这里，模块内部一律读 skillManager。
    {
      method: 'GET', pattern: '/api/skills',
      handler: async ({ res, json }) => {
        const context = skillRuntimeContext();
        // uninstalled：配置里还有 skills.<id> 段、但磁盘上已经没有这个条目
        // （删目录后的配置残留）。UI 显示成"已配置但未安装"，并提供一键清理。
        const installedIds = new Set(skillManager.list(context).map((s) => s.id));
        const uninstalled = listConfiguredSkillIds()
          .filter((id) => !installedIds.has(id))
          .map((id) => {
            const c = getConfig()?.skills?.[id] || {};
            return {
              id,
              enabled: c.enabled !== false,
              hasSettings: Object.keys(c).some((k) => k !== 'enabled')
            };
          });
        return json(res, 200, {
          skills: skillManager.list(context),
          summary: skillManager.summary(context),
          capabilities: skillManager.capabilities.list().sort(),
          uninstalled
        });
      }
    },
    {
      // 手动重扫磁盘：UI「刷新」按钮的后端动作。
      // 之前刷新只读内存注册表，watcher 丢事件（目录删除重建 / 网络盘 / 杀软）
      // 时新插件永远进不来。这里走 app.reloadSkills()：重扫 + 激活 + 刷工具 + 重建 watcher。
      method: 'POST', pattern: '/api/skills/reload',
      handler: async ({ res, json }) => {
        if (typeof reloadSkills !== 'function') {
          return json(res, 500, { ok: false, error: '核心未提供 reloadSkills（请升级或检查启动方式）' });
        }
        try {
          const result = await reloadSkills({ reason: 'manual' });
          const context = skillRuntimeContext();
          return json(res, 200, {
            ok: true,
            loaded: result.loaded.map((r) => r.id),
            failed: result.failed.map((r) => ({ id: r.id, error: r.error })),
            pruned: result.pruned,
            skills: skillManager.list(context),
            summary: skillManager.summary(context),
            capabilities: skillManager.capabilities.list().sort()
          });
        } catch (error) {
          return json(res, 500, { ok: false, error: `重扫失败：${String(error?.message ?? error)}` });
        }
      }
    },
    {
      // 清理"已配置但未安装"的残留配置段：删掉 config.skills.<id>。
      // body: { ids: [id...] }，只删传入的 id，且要求该 id 当前确实不在注册表里
      //（防止把正在运行的 Skill 配置误删）。
      method: 'POST', pattern: '/api/skills/cleanup',
      handler: async ({ req, res, json }) => {
        const body = await bodyOf(req);
        const ids = Array.isArray(body?.ids) ? body.ids.map(String).filter(Boolean) : [];
        if (!ids.length) return json(res, 400, { ok: false, error: '缺少 ids' });
        const installed = new Set(skillManager.list().map((s) => s.id));
        const removable = ids.filter((id) => !installed.has(id));
        if (!removable.length) {
          return json(res, 400, { ok: false, error: '没有可清理的条目（都处于已安装状态）' });
        }
        const skillsCfg = getConfig()?.skills || {};
        const next = { ...skillsCfg };
        for (const id of removable) delete next[id];
        // deepMerge 传 {} 删不掉已有键，必须用 __replace__ 整体替换
        updateConfig({ skills: { __replace__: next } });
        emit('status', { configUpdated: true });
        return json(res, 200, {
          ok: true,
          removed: removable,
          skipped: ids.filter((id) => installed.has(id)),
          config: sanitizeConfig(getConfig())
        });
      }
    },
    {
      // 单个 Skill：切开关 / 改设置。两个动作分开处理，避免"改了设置顺手把我开着的关了"。
      method: 'POST', pattern: /^\/api\/skills\/([^/]+)$/,
      handler: async ({ req, res, json, match }) => {
        const id = decodeURIComponent(match[1]);
        const body = await bodyOf(req);
        const context = skillRuntimeContext();
        const skill = skillManager.registry.get(id);
        if (!skill) return json(res, 404, { ok: false, error: `Skill 不存在：${id}` });

        // 1) 开关（先写配置，再跑生命周期；顺序不能反 ——
        //    activate 里读配置必须已经生效，否则 Skill 会以为自己是关闭的）
        if (body.enabled !== undefined) {
          setSkillEnabled(id, !!body.enabled);
          if (body.enabled) skillManager.activate(id, context);
          else skillManager.deactivate(id, context);
        }

        // 2) 设置（只允许改 manifest 声明过的键，防止前端塞垃圾字段进配置）
        if (body.settings && typeof body.settings === 'object') {
          const allowed = new Set([
            ...Object.keys(skill.manifest.settings || {}),
            ...Object.keys(skill.manifest.configSchema || {})
          ]);
          const schema = skill.manifest.configSchema || {};
          const current = getSkillConfig(id, skill.manifest.settings || {});
          const patch = {};
          // ⚠️ 与 settingsView 同一套口径（2026-09-26 审查二轮）：
          //    ① secret 标记；② 字段名命中 /key|token|secret|password|cookie/i 的
          //    字符串字段（web-fetch 的 cookie 没有 secret 标记也属密文）。
          //    收到掩码 '******' 或空串 = "不修改" —— 否则用户只是打开表单点了
          //    保存，Cookie/Key 就被覆盖成六个星号。
          const SECRET_NAME_RE = /key|token|secret|password|cookie/i;
          const isSecretField = (k) => Boolean(schema[k]?.secret)
            || (SECRET_NAME_RE.test(k) && typeof current[k] === 'string');
          for (const [k, v] of Object.entries(body.settings)) {
            if (!allowed.has(k)) continue;
            if (isSecretField(k) && (v === '******' || String(v ?? '').trim() === '')) continue;
            patch[k] = v;
          }
          if (Object.keys(patch).length) setSkillConfig(id, patch);
        }

        emit('status', { configUpdated: true });
        return json(res, 200, {
          ok: true,
          skill: skillManager.status(id, context),
          // ⚠️ 响应里的 settings 必须用脱敏视图（settingsView）：
          //    曾经直接回 getSkillConfig（明文），保存一次设置就把
          //    apiKey / Cookie 原文发回浏览器，与 GET 列表的脱敏口径相反。
          settings: skillManager.settingsView(id),
          config: sanitizeConfig(getConfig())
        });
      }
    },
    {
      // 开关配置总览：给设置页渲染"技能"区块
      method: 'GET', pattern: '/api/skills/capabilities',
      handler: async ({ res, json }) => {
        const context = skillRuntimeContext();
        const caps = skillManager.capabilities.list().sort();
        return json(res, 200, {
          capabilities: caps.map((c) => ({
            name: c,
            ...skillManager.explainCapability(c, context)
          }))
        });
      }
    },
    {
      // 工具可用性总览：明确告诉 UI "这个工具为什么没生效"
      method: 'GET', pattern: '/api/tools/availability',
      handler: async ({ res, json }) => {
        const context = skillRuntimeContext();
        const availability = availabilityOf(context);
        const defs = new Map(listTools().map((t) => [t.id, t]));
        return json(res, 200, {
          categories: CATEGORY_META,
          tools: availability.map((a) => ({
            id: a.id,
            category: defs.get(a.id)?.category || 'system',
            skillId: a.skillId,
            enabled: a.enabled,
            code: a.code,
            reason: a.reason
          }))
        });
      }
    },


    {
      method: 'POST', pattern: '/api/config',
      handler: async ({ req, res, json }) => {
        const patch = await readBody(req);
        const next = updateConfig(patch);
        store.setMaxPerChat(next.store?.maxMessagesPerChat ?? 0);
        sessions?.setKeepFiles?.(next.store?.keepSessionFiles ?? 0);
        if (next.proactive?.enabled) orchestrator.startProactiveLoop(); else orchestrator.stopProactiveLoop();
        initPriceFeed(FIXED_PRICE_FEED_URL);
        emit('status', { configUpdated: true });
        // ⚠️ 必须脱敏：updateConfig 返回的是内存里的活配置对象，含明文 apiKey /
        //    accessToken / dshProviderKeys。GET /api/config 一直是脱敏的，
        //    这里漏掉会让"任何一次保存设置"把全部明文密钥回传给浏览器。
        return json(res, 200, { ok: true, config: sanitizeConfig(next) });
      }
    },
    {
      method: 'GET', pattern: '/api/tools',
      handler: async ({ res, json }) => {
        const { listTools } = await import('./tool-registry.js');
        const tools = listTools().map((t) => ({
          id: t.id, name: t.name, description: t.description, category: t.category,
          icon: t.icon, defaultEnabled: t.defaultEnabled, requiresVision: t.requiresVision, requiresSearch: t.requiresSearch,
          // 来源标记：属于哪个 Skill（内置工具为 null）—— UI 据此打「skill」标识，
          // 并在所属技能失活时把工具整组隐藏（与提示词口径一致）。
          skillId: t.skillId ?? null
        }));
        return json(res, 200, { tools });
      }
    },

    // ── 版本 / 更新 ──────────────────────────────────────────────────
    {
      method: 'GET', pattern: '/api/version',
      handler: async ({ res, json }) => json(res, 200, { version: localVersion() })
    },
    {
      method: 'GET', pattern: '/api/update-check',
      handler: async ({ res, json }) => {
        const current = localVersion();
        try {
          const r = await fetch(UPDATE_INFO_URL, { signal: AbortSignal.timeout(8000), cache: 'no-store' });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const info = await r.json();
          const latest = String(info.version || '');
          if (!latest) throw new Error('version.json 缺少 version 字段');
          return json(res, 200, {
            ok: true, current, latest,
            hasUpdate: compareSemver(latest, current) > 0,
            url: String(info.url || 'https://kondius.cn/qq-agent'),
            notes: String(info.notes || '')
          });
        } catch (error) {
          return json(res, 200, { ok: false, current, error: String(error?.message ?? error) });
        }
      }
    },

    // ── 模型 / 会话 / 存档 ───────────────────────────────────────────
    {
      method: 'GET', pattern: '/api/models',
      handler: async ({ res, json }) => {
        try {
          const models = await listModels();
          return json(res, 200, { models });
        } catch (error) {
          return json(res, 502, { error: String(error?.message ?? error) });
        }
      }
    },
    {
      // ?source=claude 看另一个人的会话；不带就是当前实例
      method: 'GET', pattern: '/api/sessions',
      handler: async ({ res, json, url }) => {
        const limit = Math.min(1048576, Math.max(1, Number(url.searchParams.get('limit')) || 1048576));
        const source = String(url.searchParams.get('source') || '').trim();
        if (source && !isSelfSource(source)) {
          const dir = sourceDirOf(source);
          if (!dir || !fs.existsSync(dir)) return json(res, 404, { error: '没有这个角色的数据目录' });
          return json(res, 200, {
            sessions: listSessionsFromDisk(dir, limit),
            source,
            name: SESSION_SOURCES.find((x) => x.id === source)?.name || source,
            readonly: true
          });
        }
        return json(res, 200, { sessions: sessions.listSummaries(limit), source: 'self' });
      }
    },
    {
      // 会话页顶部的来源切换条：哪几个人有会话、各有多少条
      method: 'GET', pattern: '/api/session-sources',
      handler: async ({ res, json }) => {
        const rows = SESSION_SOURCES.map((src) => {
          const dir = sourceDirOf(src.id);
          let count = 0;
          try { count = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).length; } catch { }
          return {
            id: src.id, name: src.name, dir: src.dir, count,
            self: isSelfSource(src.id),
            exists: Boolean(dir) && fs.existsSync(dir)
          };
        });
        return json(res, 200, { sources: rows });
      }
    },
    {
      method: 'GET', pattern: /^\/api\/sessions\/([\w-]+)$/,
      handler: async ({ res, json, match, url }) => {
        const source = String(url.searchParams.get('source') || '').trim();
        if (source && !isSelfSource(source)) {
          const dir = sourceDirOf(source);
          const d = dir ? readJsonQuiet(path.join(dir, match[1] + '.json')) : null;
          if (!d) return json(res, 404, { error: '会话不存在' });
          return json(res, 200, { ...d, source, readonly: true });
        }
        const s = sessions.get(match[1]);
        if (!s) return json(res, 404, { error: '会话不存在' });
        return json(res, 200, s);
      }
    },
    {
      // 主动删除一条会话记录（正在运行的不能删）
      method: 'DELETE', pattern: /^\/api\/sessions\/([\w-]+)$/,
      handler: async ({ res, json, match }) => {
        const removed = sessions.remove(match[1]);
        if (!removed) return json(res, 409, { ok: false, error: '会话不存在或正在运行（运行中的会话不能删除）' });
        emit('session-end', { sessionId: match[1], status: 'deleted' });
        return json(res, 200, { ok: true });
      }
    },
    {
      // 清空全部已结束的会话记录（保留运行中/等待中的）
      method: 'POST', pattern: '/api/sessions/clear-finished',
      handler: async ({ res, json }) => {
        const removed = sessions.clearFinished();
        emit('session-end', { status: 'cleared', removed });
        return json(res, 200, { ok: true, removed });
      }
    },
    {
      // 手动重试一条失败的会话：把触发批翻回未读并立即唤醒（会话页「重试」按钮）。
      // 只有 error 状态且未发出过消息的会话允许重试（已发言的重试 = 群里看到两遍）。
      method: 'POST', pattern: /^\/api\/sessions\/([\w-]+)\/retry$/,
      handler: async ({ res, json, match }) => {
        const r = orchestrator.retrySession(match[1]);
        if (!r.ok) return json(res, 409, { ok: false, error: r.reason });
        return json(res, 200, { ok: true, restored: r.restored });
      }
    },
    {
      // 中止一个运行中/等待中的会话（会话页「中止」按钮）。
      // 运行中的会话在下一轮 LLM 请求前安全收尾（不截断途中的请求/发送）；
      // 等待中的会话直接干净消失。不在两种状态之一（如已结束）则拒绝。
      method: 'POST', pattern: /^\/api\/sessions\/([\w-]+)\/abort$/,
      handler: async ({ res, json, match }) => {
        const r = orchestrator.abortSession(match[1]);
        if (!r.ok) return json(res, 409, { ok: false, error: r.reason });
        return json(res, 200, { ok: true });
      }
    },
    {
      method: 'GET', pattern: '/api/chats',
      handler: async ({ res, json }) => {
        const chats = store.listChats().map((key) => ({ key, ...store.getChatMeta(key) }))
          .sort((a, b) => b.lastTs - a.lastTs);
        await Promise.allSettled(chats.map(async (c) => {
          const m = /^group:(\d+)$/.exec(String(c.key || ''));
          if (!m) { c.chatName = ''; return; }
          try {
            c.chatName = await Promise.race([
              orchestrator.getChatName(m[1]),
              new Promise((r) => setTimeout(() => r(''), 3000))
            ]) || '';
          } catch { c.chatName = ''; }
        }));
        return json(res, 200, { chats });
      }
    },

    // ── 记忆 ─────────────────────────────────────────────────────────
    {
      method: 'GET', pattern: '/api/memory-files',
      handler: async ({ res, json }) => {
        const files = memory.listChats().map((chatKey) => {
          const members = memory.members(chatKey);
          const impressionCount = members.reduce((n, m) => n + m.impressions.length, 0);
          return {
            chatKey, impressionCount, memberCount: members.length,
            updatedAt: Math.max(0, ...members.map((m) => Number(m.updatedAt) || 0))
          };
        });
        const seen = new Set(files.map((f) => f.chatKey));
        for (const gid of (getConfig().allow?.groups || [])) {
          const key = `group:${String(gid)}`;
          if (!seen.has(key)) files.push({ chatKey: key, impressionCount: 0, memberCount: 0, updatedAt: 0, consolidating: false });
        }
        for (const uid of (getConfig().allow?.private || [])) {
          const key = `private:${String(uid)}`;
          if (!seen.has(key)) files.push({ chatKey: key, impressionCount: 0, memberCount: 0, updatedAt: 0, consolidating: false });
        }
        const busy = orchestrator.consolidating;
        for (const f of files) f.consolidating = busy.has(f.chatKey);
        files.sort((a, b) => b.updatedAt - a.updatedAt);
        return json(res, 200, { files, consolidating: [...busy] });
      }
    },
    {
      method: 'GET', pattern: /^\/api\/memory-files\/(group|private)_(\d+)$/,
      handler: async ({ res, json, match }) => {
        const chatKey = `${match[1]}:${match[2]}`;
        return json(res, 200, { ...memory.query(chatKey), members: memory.members(chatKey) });
      }
    },
    {
      method: 'PUT', pattern: /^\/api\/memory-files\/(group|private)_(\d+)\/members\/(\d+)$/,
      handler: async ({ req, res, json, match }) => {
        const chatKey = `${match[1]}:${match[2]}`;
        const body = await bodyOf(req);
        try {
          const member = memory.editMemberImpression(chatKey, {
            userId: match[3],
            name: String(body.name ?? ''),
            note: body.note ?? '',
            impressions: body.impressions ?? []
          });
          emit('memory-update', { chatKey });
          return json(res, 200, { ok: true, member });
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'DELETE', pattern: /^\/api\/memory-files\/(group|private)_(\d+)\/members\/(\d+)$/,
      handler: async ({ res, json, match }) => {
        const chatKey = `${match[1]}:${match[2]}`;
        memory.removeMember(chatKey, match[3]);
        emit('memory-update', { chatKey });
        return json(res, 200, { ok: true });
      }
    },
    {
      // 删除整个会话的记忆（记忆页「删除本会话记忆」按钮）
      method: 'DELETE', pattern: /^\/api\/memory-files\/(group|private)_(\d+)$/,
      handler: async ({ res, json, match }) => {
        const chatKey = `${match[1]}:${match[2]}`;
        memory.removeChat(chatKey);
        emit('memory-update', { chatKey });
        return json(res, 200, { ok: true });
      }
    },
    {
      method: 'POST', pattern: '/api/memory-files/consolidate',
      handler: async ({ req, res, json }) => {
        try {
          const body = await bodyOf(req);
          const chatKey = String(body.chatKey || '');
          if (!/^(group|private):\d+$/.test(chatKey)) return json(res, 400, { ok: false, error: 'chatKey 格式错误' });
          let userIds = null;
          if (body.userIds != null) {
            const arr = Array.isArray(body.userIds) ? body.userIds : [body.userIds];
            userIds = arr.map((u) => String(u ?? '').trim()).filter((u) => /^\d{1,15}$/.test(u));
            if (!userIds.length) return json(res, 400, { ok: false, error: 'userIds 需为 QQ 号数组' });
          }
          const force = body.force !== false;
          if (orchestrator.consolidating.has(chatKey)) return json(res, 409, { ok: false, error: '该群已在整理中' });
          orchestrator.consolidating.add(chatKey);
          emit('memory-update', { chatKey, phase: 'consolidate-start', userIds });
          orchestrator.consolidateMemoryForChat(chatKey, { userIds, force })
            .then((result) => emit('memory-update', { chatKey, phase: 'consolidate-done', ...(result || {}) }))
            .catch((error) => emit('memory-update', { chatKey, phase: 'consolidate-error', error: String(error?.message ?? error) }))
            .finally(() => orchestrator.consolidating.delete(chatKey));
          return json(res, 202, { ok: true, started: true });
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message ?? error) });
        }
      }
    },

    // ── 存档消息 ─────────────────────────────────────────────────────
    {
      method: 'GET', pattern: /^\/api\/chats\/(group|private)_(\d+)\/messages$/,
      handler: async ({ res, json, url, match }) => {
        const chatKey = `${match[1]}:${match[2]}`;
        const limit = Math.min(1048576, Math.max(1, Number(url.searchParams.get('limit')) || 1048576));
        const messages = store.recent(chatKey, { limit }).map((m) => ({
          id: m.id, mid: m.mid, ts: m.ts, senderId: m.senderId, senderName: m.senderName,
          text: m.text, self: m.self, read: m.read, reply: m.reply, media: m.media || []
        }));
        return json(res, 200, { chatKey, messages });
      }
    },
    {
      method: 'POST', pattern: '/api/media-data',
      handler: async ({ req, res, json }) => {
        try {
          const body = await readBody(req);
          const items = Array.isArray(body?.items) ? body.items.slice(0, 20) : [];
          const mimeOf = (p) => /\.png$/i.test(p) ? 'image/png' : /\.gif$/i.test(p) ? 'image/gif' : /\.webp$/i.test(p) ? 'image/webp' : 'image/jpeg';
          const fileToDataUrl = (fp) => {
            const st = fs.statSync(fp);
            if (st.size > 15 * 1024 * 1024) return null;
            return `data:${mimeOf(fp)};base64,${fs.readFileSync(fp).toString('base64')}`;
          };
          // 下载一律走 safe-fetch：这里的 url 来自请求体（前端/任何本机进程都能构造），
          // 直接 fetch 等于给了一个"让本机去抓内网"的 SSRF 入口。
          const safeToDataUrl = async (rawUrl) => {
            const { buffer, contentType } = await safeFetchBinary(String(rawUrl), 15 * 1024 * 1024, { browseLocked: browseLockState().enabled });
            if (!buffer?.length || buffer.length > 15 * 1024 * 1024) return null;
            const type = String(contentType || 'image/jpeg').split(';')[0].trim();
            if (!/^image\//i.test(type)) return null;
            return `data:${type};base64,${buffer.toString('base64')}`;
          };
          const results = [];
          for (const it of items) {
            let dataUrl = null;
            try {
              const ret = await onebot.call('get_image', { file: String(it?.file || '') });
              if (ret?.file && fs.existsSync(String(ret.file))) dataUrl = fileToDataUrl(String(ret.file));
              if (!dataUrl && ret?.url) dataUrl = await safeToDataUrl(ret.url);
            } catch { /* 缓存没有 / 地址不可信就走下一条 */ }
            if (!dataUrl && it?.url) {
              try { dataUrl = await safeToDataUrl(it.url); } catch { /* 过期或不可信就放弃 */ }
            }
            results.push(dataUrl ? { dataUrl } : null);
          }
          return json(res, 200, { ok: true, results });
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message ?? error), results: [] });
        }
      }
    },

    // ── 群成员 / 会话控制 ────────────────────────────────────────────
    {
      method: 'GET', pattern: /^\/api\/groups\/(\d+)\/members$/,
      handler: async ({ res, json, match }) => {
        try {
          const list = await onebot.call('get_group_member_list', { group_id: Number(match[1]) });
          const members = (Array.isArray(list) ? list : (list?.data ?? []))
            .map((m) => ({ userId: String(m.user_id), nickname: String(m.nickname || ''), card: String(m.card || '') }))
            .sort((a, b) => String(a.card || a.nickname).localeCompare(String(b.card || b.nickname), 'zh-CN'));
          return json(res, 200, { members });
        } catch (error) {
          return json(res, 502, { error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'POST', pattern: /^\/api\/chats\/(group|private)_(\d+)\/wake$/,
      handler: async ({ res, json }) => json(res, 410, { error: '已移除：不触发的消息现在会立即标为已读，无需手动唤醒' })
    },
    {
      method: 'POST', pattern: /^\/api\/chats\/(group|private)_(\d+)\/test-send$/,
      handler: async ({ req, res, json, match }) => {
        const body = await readBody(req);
        const text = String(body.text ?? '').trim();
        if (!text) return json(res, 400, { error: '消息内容为空' });
        // ⚠️ 白名单闸（2026-09-26 审查二轮）：本端点曾接受任意 group/private id ——
        //   任何通过来源校验的本地进程都能借它向**白名单外**的群/私聊发消息
        //   （绕过 send_to 工具的硬校验，等于给管理端开了一条无白名单的发送通道）。
        //   现在与 app.allowed() 同口径：deny 优先；allow 非空时必须在名单内；
        //   全空时必须显式开 allowAllWhenEmpty。
        const kind = match[1];
        const id = match[2];
        const cfgNow = getConfig();
        const denyList = cfgNow.deny?.[kind] ?? cfgNow.deny?.[`${kind}s`] ?? [];
        if (denyList.map(String).includes(String(id))) {
          return json(res, 403, { error: '该会话在黑名单内，不能发送' });
        }
        const allowList = cfgNow.allow?.[kind] ?? cfgNow.allow?.[`${kind}s`] ?? [];
        const allowed = allowList.length > 0
          ? allowList.map(String).includes(String(id))
          : cfgNow.allowAllWhenEmpty === true;
        if (!allowed) {
          return json(res, 403, { error: '该会话不在白名单内，不能发送（先在设置里加白名单，或开启空白名单放行）' });
        }
        try {
          const chatKey = `${kind}:${id}`;
          const data = await onebot.sendText(kind, id, text);
          store.appendSelf(chatKey, { text, ts: Date.now() });
          emit('chat-update', chatKey);
          return json(res, 200, { ok: true, messageId: data?.message_id ?? null });
        } catch (error) {
          return json(res, 502, { error: String(error?.message ?? error) });
        }
      }
    },
    {
      method: 'POST', pattern: /^\/api\/chats\/(group|private)_(\d+)\/mark-read$/,
      handler: async ({ res, json, match }) => json(res, 200, { ok: true, marked: store.drainUnread(`${match[1]}:${match[2]}`).length })
    },
    {
      // 清空某会话的全部消息（整体清除存档）
      method: 'POST', pattern: /^\/api\/chats\/(group|private)_(\d+)\/clear$/,
      handler: async ({ res, json, match }) => {
        const chatKey = `${match[1]}:${match[2]}`;
        const removed = store.clearChat(chatKey);
        emit('chat-update', chatKey);
        return json(res, 200, { ok: true, removed });
      }
    },
    {
      // 仅屏蔽（不删除）：把某会话全部未读标记为已读，不再触发回复
      method: 'POST', pattern: /^\/api\/chats\/(group|private)_(\d+)\/mute$/,
      handler: async ({ res, json, match }) => {
        const chatKey = `${match[1]}:${match[2]}`;
        const marked = store.muteUnread(chatKey);
        emit('chat-update', chatKey);
        return json(res, 200, { ok: true, marked });
      }
    },
    {
      // 部分清除：删除指定本地 id 的消息
      method: 'POST', pattern: /^\/api\/chats\/(group|private)_(\d+)\/delete-messages$/,
      handler: async ({ req, res, json, match }) => {
        const chatKey = `${match[1]}:${match[2]}`;
        const body = await bodyOf(req);
        const ids = Array.isArray(body?.ids) ? body.ids.map(Number).filter((n) => Number.isFinite(n)) : [];
        if (!ids.length) return json(res, 400, { ok: false, error: '缺少要删除的消息 id 列表（ids）' });
        const removed = store.removeByLocalIds(chatKey, ids);
        emit('chat-update', chatKey);
        return json(res, 200, { ok: true, removed });
      }
    },
    {
      method: 'POST', pattern: '/api/pause',
      handler: async ({ req, res, json }) => {
        const body = await readBody(req);
        const wasPaused = orchestrator.paused;
        orchestrator.setPaused(!!body.paused);
        if (wasPaused && !orchestrator.paused && !body.skipBacklog) orchestrator.drainBacklogAfterResume();
        return json(res, 200, { ok: true, paused: orchestrator.paused });
      }
    },
    {
      method: 'DELETE', pattern: '/api/pause',
      handler: async ({ res, json }) => {
        orchestrator.setPaused(false);
        const marked = {};
        for (const chatKey of store.listChats()) {
          const n = store.drainUnread(chatKey).length;
          if (n > 0) marked[chatKey] = n;
        }
        emit('chat-update', '*');
        return json(res, 200, { ok: true, paused: false, marked });
      }
    },

    // ── 日志系统 ─────────────────────────────────────────────────────
    {
      // 最近的日志（UI 日志页签首次加载）
      method: 'GET', pattern: '/api/logs',
      handler: async ({ res, json, url }) => {
        const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 200));
        return json(res, 200, { logs: logger.recent(limit), level: logger.getLevel() });
      }
    },
    {
      // 调整最低落盘级别（debug/info/warn/error）
      method: 'POST', pattern: '/api/logs/level',
      handler: async ({ req, res, json }) => {
        const body = await bodyOf(req);
        const level = String(body.level || 'info');
        logger.setLevel(level);
        return json(res, 200, { ok: true, level: logger.getLevel() });
      }
    },

    // ── 实时语音合成转发（2026-10-24）──────────────────────────────
    // 页面 CSP 的 connect-src 只允许 'self'（见 app.js 的 Content-Security-Policy），
    // 所以渲染层不能直连本机 127.0.0.1:19980 的 GPT-SoVITS 服务（会 8ms 内被浏览器掐断）。
    // 由主进程 Node 层代转，前端只调同源 /api/tts，CSP 不用放宽、端口不用对外。
    // 安全边界（防 SSRF）：目标写死为环回的 TTS 端口，不接受外部传入 URL；body 上限 256KB；响应上限 32MB。
    {
      method: 'POST', pattern: '/api/tts',
      handler: async ({ req, res, json }) => {
        const chunks = [];
        let size = 0;
        try {
          await new Promise((resolve, reject) => {
            req.on('data', (c) => {
              size += c.length;
              if (size > 256 * 1024) { reject(new Error('body too large')); req.destroy(); return; }
              chunks.push(c);
            });
            req.on('end', resolve);
            req.on('error', reject);
          });
        } catch {
          return json(res, 413, { ok: false, error: '请求体过大（>256KB）' });
        }
        const body = Buffer.concat(chunks);
        if (!body.length) return json(res, 400, { ok: false, error: '缺少文本' });

        const base = process.env.QQA_TTS_BASE || 'http://127.0.0.1:19980';
        try {
          const up = await fetch(`${base}/tts`, {
            method: 'POST',
            headers: { 'content-type': 'application/json; charset=utf-8' },
            body,
            signal: AbortSignal.timeout(180000),
          });
          const buf = Buffer.from(await up.arrayBuffer());
          if (buf.length > 32 * 1024 * 1024) {
            return json(res, 502, { ok: false, error: '合成音频过大（>32MB）' });
          }
          if (!up.ok) {
            return json(res, 502, { ok: false, error: `合成服务返回 ${up.status}：${buf.toString('utf8').slice(0, 160)}` });
          }
          const headers = {
            'content-type': up.headers.get('content-type') || 'audio/wav',
            'content-length': String(buf.length),
            'cache-control': 'no-store',
          };
          for (const k of ['x-tts-duration', 'x-tts-elapsed', 'x-tts-rtf', 'x-tts-peak', 'x-tts-rms']) {
            const v = up.headers.get(k);
            if (v) headers[k] = v;
          }
          res.writeHead(200, headers);
          res.end(buf);
        } catch (e) {
          return json(res, 502, { ok: false, error: `合成服务不可达：${String(e?.cause?.code || e?.message || e).slice(0, 120)}` });
        }
        return undefined;   // 已自行写响应
      }
    },
    {
      // 健康探测：浏览器/诊断页用来确认隧道与合成服务是否还活着。
      method: 'GET', pattern: '/api/tts/health',
      handler: async ({ res, json }) => {
        const base = process.env.QQA_TTS_BASE || 'http://127.0.0.1:19980';
        try {
          const up = await fetch(`${base}/health`, { signal: AbortSignal.timeout(8000) });
          const text = await up.text();
          res.writeHead(up.status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
          res.end(text);
        } catch (e) {
          return json(res, 502, { ok: false, error: `合成服务不可达：${String(e?.cause?.code || e?.message || e).slice(0, 120)}` });
        }
        return undefined;
      }
    },

    // ── 验证码请求转发（2026-09-26）────────────────────────────────
    // 部分用户机器上 Chromium 渲染层对 *.aliyuncs.com / *.alicdn.com 的请求被
    // 本机安全软件按进程+域名压制（同机 Node 层、系统 curl 均正常），SDK 走不通。
    // 由主进程 Node 层（undici，网络栈独立且实测可达）代为转发。
    // 安全边界（防 SSRF）：目标仅允许 https + aliyuncs/alicdn 两族域名后缀；
    // 不跟随重定向；body 上限 8MB；响应上限 16MB；超时 15s。
    {
      method: '*', pattern: /^\/api\/captcha-forward\/?$/,
      handler: async ({ req, res, json, url }) => {
        const target = String((url && url.searchParams.get('u')) || '');
        let parsed;
        try { parsed = new URL(target); } catch {
          return json(res, 400, { ok: false, error: '缺少或非法的 u 参数' });
        }
        if (parsed.protocol !== 'https:' ||
            !/^[a-zA-Z0-9.-]+\.(aliyuncs\.com|alicdn\.com)$/.test(parsed.hostname)) {
          return json(res, 403, { ok: false, error: `目标不在转发白名单（仅 https 的 aliyuncs/alicdn 域）：${parsed.hostname}` });
        }
        // 读原始 body（POST 等需要；上限 8MB）
        const chunks = [];
        let size = 0;
        try {
          await new Promise((resolve, reject) => {
            req.on('data', (c) => {
              size += c.length;
              if (size > 8 * 1024 * 1024) { reject(new Error('body too large')); req.destroy(); return; }
              chunks.push(c);
            });
            req.on('end', resolve);
            req.on('error', reject);
          });
        } catch { /* 读失败按空 body 处理 */ }
        const reqBody = Buffer.concat(chunks);

        // 复制请求头（剥掉 hop-by-hop 与本机信息头）
        const fwdHeaders = {};
        for (const [k, v] of Object.entries(req.headers)) {
          const kl = k.toLowerCase();
          if (['host', 'cookie', 'connection', 'content-length', 'origin', 'referer',
               'accept-encoding', 'transfer-encoding', 'upgrade', 'expect'].includes(kl)) continue;
          fwdHeaders[k] = v;
        }
        if (reqBody.length && !fwdHeaders['content-type']) fwdHeaders['content-type'] = 'application/octet-stream';

        try {
          const up = await fetch(parsed.href, {
            method: req.method,
            headers: fwdHeaders,
            body: (req.method === 'GET' || req.method === 'HEAD' || reqBody.length === 0) ? undefined : reqBody,
            redirect: 'manual',
            signal: AbortSignal.timeout(15000),
          });
          const buf = Buffer.from(await up.arrayBuffer());
          if (buf.length > 16 * 1024 * 1024) {
            return json(res, 502, { ok: false, error: '转发响应过大（>16MB）' });
          }
          const resHeaders = {};
          up.headers.forEach((v, k) => {
            const kl = k.toLowerCase();
            if (['transfer-encoding', 'content-encoding', 'content-length', 'connection', 'keep-alive'].includes(kl)) return;
            resHeaders[k] = v;
          });
          resHeaders['access-control-allow-origin'] = '*';   // 同源请求用不到，留作兜底
          res.writeHead(up.status, resHeaders);
          res.end(buf);
        } catch (e) {
          return json(res, 502, { ok: false, error: `转发失败：${String(e?.cause?.code || e?.message || e).slice(0, 120)}` });
        }
        return undefined;   // 已自行写响应
      }
    },
  ];
}

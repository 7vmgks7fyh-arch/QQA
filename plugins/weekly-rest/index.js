/**
 * weekly-rest —— 周休守门（确定性型插件 / API v1）
 *
 * ── 功能 ────────────────────────────────────────────────────────────────
 * 让白名单里的群聊/私聊按"星期几"统一休息：休息日当天把选中的会话**移出
 * 聊天白名单 + 加入黑名单**，第二天自动恢复。被移出的会话消息在 app.js
 * 的 allowed() 入口就被丢弃 —— 不记录、不唤醒、不建会话，真正零 token。
 *
 * ── 设置形态（v1.1.0 改为多选下拉）─────────────────────────────────────
 * 三个多选下拉，共享同一组休息天数：
 *   restDays     休息天数（周一~周日，多选）
 *   restGroups   应用休息的群聊（选项 = 白名单里的群）
 *   restPrivate  应用休息的私聊（选项 = 白名单里的私聊）
 * 选项由本插件读取核心白名单后**重写自己的 plugin.json** 动态生成 ——
 * 白名单加人，下拉里自动多出来；没有输入框，不能手输账号。
 * 多选下拉控件（type: 'multiselect'）由控制台界面补丁提供
 * （ui/app/06-settings-render.js + ui/style.css，2026-10-06 加入）；
 * 在没打补丁的旧核心上它会退化成文本框 —— 所以本插件读设置时数组和
 * 逗号分隔字符串**都认**（toArr），功能照样能用，只是界面不美观。
 *
 * ── 为什么放 plugins/ 而不是 skills/ ───────────────────────────────────
 * 判据（src/skills/manifest.js 的 DIR_KIND）：plugins/ 确定性型 —— 条件
 * 满足必然执行，不经过 LLM。本插件的触发条件是"今天星期几"，纯规则；
 * 而且它存在的意义就是**不消耗 token** —— 注册工具给模型反而本末倒置。
 * 它不注册任何工具，只导出 providers（能力 chat.rest-state）+ 生命周期。
 *
 * ── 拦截机制（双保险）─────────────────────────────────────────────────
 * 核心入口 allowed()（src/app.js）每条消息现读 cfg.deny / cfg.allow：
 *   ① 移出 allow：正常消息入口被挡（不记录）；主动开话题
 *      #proactiveCandidates 也只扫 allow.groups，一并挡住。
 *   ② 加入 deny：兜住"allow 全空 + allowAllWhenEmpty=true 时全员放行"
 *      的边界 —— deny 与 allow 空不空无关，永远优先拦截。
 * 两份名单的改动都只恢复"插件自己动过的"（state 文件记账），用户手动
 * 加的白名单/黑名单条目绝不动。
 *
 * ── 踩坑备忘 ───────────────────────────────────────────────────────────
 *   · activate 必须幂等：reloadSkills 每次重扫后都会对已启用插件调一次
 *     activate，定时器重复启动会叠加巡查。
 *   · deactivate(reason='reload') 时**不要**恢复白名单：热重载马上有新
 *     实例接手，恢复了反而在休息日放出一条缝。停用/卸载时才恢复。
 *   · api.fetch 只在 manifest 声明 web_fetch 权限后可用；查群名走本机
 *     控制台 /api/onebot/groups（端口 = server.port 或 3210 起 +10 内
 *     自动让位，逐个探），失败一律退回账号数字标签，绝不阻塞功能。
 *   · 状态文件放 DATA_DIR 而不是插件目录：plugins/ 下任何文件变动都会
 *     触发整轮热重载。
 *   · SCHEMA_V：清单结构（字段形态）升级时 +1，巡查发现与 state 里记的
 *     不一致就重建 plugin.json —— 否则白名单没变时旧版清单会一直用到
 *     天荒地老（v1.0.0 的逐聊天开关 → v1.1.0 的多选下拉就是这么换掉的）。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 核心配置模块：读/写白名单 + 拿数据目录。模块单例，与核心共享同一份 live 配置。
const coreConfig = await import('../../src/config.js');

const PLUGIN_ID = 'weekly-rest';
const PLUGIN_NAME = '自动停止回复';
const VERSION = '1.2.1';
const BUILD_TAG = `v${VERSION}`;
const CAP = 'chat.rest-state';
const SCHEMA_V = 4;                     // 清单结构版本：字段形态变了就 +1
const TICK_MS = 30 * 1000;              // 巡查间隔（兜底）
const NAME_REFRESH_MS = 10 * 60 * 1000; // 群名/昵称缓存刷新间隔
const NAME_CLIP = 18;                   // 标签里名字最长保留

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST_FILE = path.join(__dirname, 'plugin.json');
const DOW_OPTS = [
  { value: '1', label: '周一' }, { value: '2', label: '周二' },
  { value: '3', label: '周三' }, { value: '4', label: '周四' },
  { value: '5', label: '周五' }, { value: '6', label: '周六' },
  { value: '7', label: '周日' }
];

// ───────────────────────────── 运行期状态 ─────────────────────────────

let apiRef = null;
let log = (...a) => console.log(`[skill:${PLUGIN_ID}]`, ...a);
let warn = (...a) => console.warn(`[skill:${PLUGIN_ID}]`, ...a);

let active = false;
let timer = null;
let ticking = false;
let cfgWatcher = null;      // 配置文件监听（设置保存 → 立刻生效，不等 30 秒巡查）
let cfgWatchTimer = null;

/** 磁盘记账：只记"插件自己动过的"条目，恢复时绝不误伤用户手动改的。 */
let state = null; // { removed:{groups:[],private:[]}, denyAdded:{groups:[],private:[]}, sig:'', schemaV:0, ver:'' }

/** 群名/昵称缓存（best-effort，失败就用账号数字）。 */
let namesCache = { groups: {}, private: {}, at: 0, port: null };

// ───────────────────────────── 小工具 ─────────────────────────────

function uniqStr(arr) {
  return [...new Set((Array.isArray(arr) ? arr : []).map((x) => String(x ?? '').trim()).filter(Boolean))];
}

/** 读多选设置：数组和逗号分隔字符串都认（旧核心上 multiselect 退化成文本框的兼容）。 */
function toArr(v) {
  if (Array.isArray(v)) return v.map((x) => String(x ?? '').trim()).filter(Boolean);
  return String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean);
}

/** 今天是本周第几天：周一=1 … 周日=7（JS getDay 是周日=0）。 */
function dowOf(date = new Date()) {
  return ((date.getDay() + 6) % 7) + 1;
}

function clipName(s) {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > NAME_CLIP ? `${t.slice(0, NAME_CLIP)}…` : t;
}

function settings() {
  try { return (typeof apiRef?.config === 'function' ? apiRef.config() : {}) || {}; }
  catch { return {}; }
}

function stateFile() {
  return path.join(coreConfig.DATA_DIR, 'weekly-rest-state.json');
}

function loadState() {
  const empty = { removed: { groups: [], private: [] }, denyAdded: { groups: [], private: [] }, sig: '', schemaV: 0, ver: '' };
  try {
    const j = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    state = {
      removed: { groups: uniqStr(j?.removed?.groups), private: uniqStr(j?.removed?.private) },
      denyAdded: { groups: uniqStr(j?.denyAdded?.groups), private: uniqStr(j?.denyAdded?.private) },
      sig: String(j?.sig || ''),
      schemaV: Number(j?.schemaV) || 0,
      ver: String(j?.ver || '')
    };
  } catch {
    state = empty;
  }
}

function saveState() {
  try {
    const tmp = `${stateFile()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, stateFile());
  } catch (error) {
    warn(`状态写入失败：${error?.message ?? error}`);
  }
}

// ───────────────────────────── 名单读写 ─────────────────────────────

/**
 * 计算"完整白名单"签名：当前 allow ∪ 插件已移出的。
 * 插件自己的移出/加回不改变这个并集 —— 只有用户改白名单才会变，
 * 这正是"要不要重新生成下拉选项"的判据。
 */
function whitelistSig(cfg) {
  const g = new Set([...uniqStr(cfg?.allow?.groups), ...state.removed.groups]);
  const p = new Set([...uniqStr(cfg?.allow?.private), ...state.removed.private]);
  return JSON.stringify([[...g].sort(), [...p].sort()]);
}

/**
 * 今天该休息的会话集合（按 kind 分组）。
 * 判定链：没暂停 && 今天在休息天数里 && 会话在对应名单里（且仍是白名单成员）。
 * 主人豁免：masters 里的私聊永远从休息集中剔除（v1.2.0）——
 * 就算被误勾进「应用休息的私聊」，也绝不会被停止回复。
 */
function restingToday(s) {
  const out = { groups: new Set(), private: new Set() };
  if (s.paused === true) return out;
  const days = new Set(toArr(s.restDays));
  if (!days.has(String(dowOf()))) return out;
  const cfg = coreConfig.getConfig();
  const sel = { groups: new Set(toArr(s.restGroups)), private: new Set(toArr(s.restPrivate)) };
  for (const id of toArr(s.masters)) sel.private.delete(id);   // 主人豁免
  for (const key of ['groups', 'private']) {
    if (!sel[key].size) continue;
    const candidates = new Set([...uniqStr(cfg?.allow?.[key]), ...state.removed[key]]);
    for (const id of candidates) if (sel[key].has(id)) out[key].add(id);
  }
  return out;
}

/**
 * 核心动作：把"今天该休息的"移出 allow + 加入 deny，把"今天不休息的"恢复。
 * 每 30 秒幂等执行一次；只有真实变化才写配置/写状态。
 */
function enforce() {
  if (!state) loadState();
  const s = settings();
  const cfg = coreConfig.getConfig();
  const resting = restingToday(s);

  const curAllow = { groups: uniqStr(cfg?.allow?.groups), private: uniqStr(cfg?.allow?.private) };
  const curDeny = { groups: uniqStr(cfg?.deny?.groups), private: uniqStr(cfg?.deny?.private) };
  const nextAllow = { groups: [...curAllow.groups], private: [...curAllow.private] };
  const nextDeny = { groups: [...curDeny.groups], private: [...curDeny.private] };

  let stateChanged = false;
  const movedOut = [];
  const restored = [];

  for (const [kind, key] of [['group', 'groups'], ['private', 'private']]) {
    // ── 移出：今天休息、但还在 allow 里 ──
    for (const id of resting[key]) {
      const i = nextAllow[key].indexOf(id);
      if (i >= 0) {
        nextAllow[key].splice(i, 1);
        if (!state.removed[key].includes(id)) { state.removed[key].push(id); stateChanged = true; }
        movedOut.push(`${kind === 'group' ? '群' : '私聊'}${id}`);
      }
      if (!nextDeny[key].includes(id)) {
        nextDeny[key].push(id);
        if (!state.denyAdded[key].includes(id)) { state.denyAdded[key].push(id); stateChanged = true; }
      }
    }
    // ── 恢复：账上记着、但今天不休息 ──
    for (const id of [...state.removed[key]]) {
      if (resting[key].has(id)) continue;
      if (!nextAllow[key].includes(id)) nextAllow[key].push(id);
      state.removed[key] = state.removed[key].filter((x) => x !== id);
      stateChanged = true;
      restored.push(`${kind === 'group' ? '群' : '私聊'}${id}`);
    }
    for (const id of [...state.denyAdded[key]]) {
      if (resting[key].has(id)) continue;
      const i = nextDeny[key].indexOf(id);
      if (i >= 0) nextDeny[key].splice(i, 1);
      state.denyAdded[key] = state.denyAdded[key].filter((x) => x !== id);
      stateChanged = true;
    }
  }

  const sameArr = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const cfgChanged = !sameArr(nextAllow.groups, curAllow.groups)
    || !sameArr(nextAllow.private, curAllow.private)
    || !sameArr(nextDeny.groups, curDeny.groups)
    || !sameArr(nextDeny.private, curDeny.private);

  if (cfgChanged) {
    coreConfig.updateConfig({
      allow: { __replace__: { groups: nextAllow.groups, private: nextAllow.private } },
      deny: { __replace__: { groups: nextDeny.groups, private: nextDeny.private } }
    });
  }
  if (cfgChanged || stateChanged) saveState();

  if (movedOut.length || restored.length) {
    const parts = [];
    if (movedOut.length) parts.push(`移出 ${movedOut.length} 个（${movedOut.join('、')}）`);
    if (restored.length) parts.push(`恢复 ${restored.length} 个（${restored.join('、')}）`);
    log(`休息日名单已同步：${parts.join('；')}。被移出的会话消息不记录、不消耗 token。`);
  }
}

/** 停用/卸载时调用：把账上记着的全部恢复。 */
function restoreAll() {
  if (!state) loadState();
  const cfg = coreConfig.getConfig();
  const nextAllow = { groups: uniqStr(cfg?.allow?.groups), private: uniqStr(cfg?.allow?.private) };
  const nextDeny = { groups: uniqStr(cfg?.deny?.groups), private: uniqStr(cfg?.deny?.private) };
  let changed = false;

  for (const key of ['groups', 'private']) {
    for (const id of state.removed[key]) {
      if (!nextAllow[key].includes(id)) { nextAllow[key].push(id); changed = true; }
    }
    for (const id of state.denyAdded[key]) {
      const i = nextDeny[key].indexOf(id);
      if (i >= 0) { nextDeny[key].splice(i, 1); changed = true; }
    }
  }

  if (changed) {
    coreConfig.updateConfig({
      allow: { __replace__: { groups: nextAllow.groups, private: nextAllow.private } },
      deny: { __replace__: { groups: nextDeny.groups, private: nextDeny.private } }
    });
    const n = state.removed.groups.length + state.removed.private.length;
    log(`已恢复全部 ${n} 个被移出的会话（插件停用/卸载）。`);
  }
  state = { removed: { groups: [], private: [] }, denyAdded: { groups: [], private: [] }, sig: state.sig, schemaV: state.schemaV, ver: state.ver };
  saveState();
}

// ───────────────────────────── 配置变更即时生效 ─────────────────────────────

/**
 * 监听配置文件：任何设置一保存（暂停执行/休息日勾选/白名单增删），
 * 约 1 秒内就执行一次对齐 —— "暂停执行立即恢复"必须是真的立即，
 * 不能让用户等 30 秒巡查（v1.1.1 修复：说明承诺"立即"但实现是等巡查）。
 *
 * 监听 DATA_DIR 目录而不是 config.json 文件本身：updateConfig 是
 * tmp+rename 原子写，Windows 上盯单个文件在 rename 后容易丢监听；
 * 目录监听（非递归）只报直接子项，按文件名过滤即可。
 *
 * 自触发循环不会成立：tick → enforce 若改了配置 → 监听再触发一次 tick，
 * 第二次 enforce 无事可改（sameArr 比对）→ 不再写配置 → 收敛。
 */
function watchConfig() {
  try {
    cfgWatcher = fs.watch(coreConfig.DATA_DIR, (_event, filename) => {
      if (String(filename || '') !== 'config.json') return;
      if (cfgWatchTimer) clearTimeout(cfgWatchTimer);
      cfgWatchTimer = setTimeout(() => {
        cfgWatchTimer = null;
        tick().catch(() => {});
      }, 300);
    });
  } catch (error) {
    warn(`配置监听启动失败（退回仅靠 ${TICK_MS / 1000} 秒巡查）：${error?.message ?? error}`);
  }
}

function unwatchConfig() {
  if (cfgWatcher) { try { cfgWatcher.close(); } catch { /* ignore */ } cfgWatcher = null; }
  if (cfgWatchTimer) { clearTimeout(cfgWatchTimer); cfgWatchTimer = null; }
}

// ───────────────────────────── 群名/昵称（best-effort）─────────────────────────────

/**
 * 通过本机控制台接口查群名/好友昵称。
 * 端口：server.port（默认 3210）起，被占会自动让位（最多 +10），逐个探。
 * 令牌：server.token 配了就带 x-console-token，没配则本机回环本来就放行。
 * 任何一步失败都返回 null —— 调用方退回账号数字标签，功能不受影响。
 */
async function fetchNames() {
  if (typeof apiRef?.fetch !== 'function') return null;
  const cfg = coreConfig.getConfig();
  const base = Number(cfg?.server?.port) || 3210;
  const token = String(cfg?.server?.token || '');
  const headers = token ? { 'x-console-token': token } : {};
  const ports = namesCache.port
    ? [namesCache.port]
    : Array.from({ length: 10 }, (_, i) => base + i);

  for (const p of ports) {
    try {
      const g = await apiRef.fetch(`http://127.0.0.1:${p}/api/onebot/groups`, {
        headers, signal: AbortSignal.timeout(2000)
      });
      if (!g.ok) continue;
      const gj = await g.json().catch(() => null);
      if (!Array.isArray(gj?.groups)) continue;   // 端口上不是本控制台 → 继续探

      let fj = { friends: [] };
      try {
        const f = await apiRef.fetch(`http://127.0.0.1:${p}/api/onebot/friends`, {
          headers, signal: AbortSignal.timeout(2000)
        });
        if (f.ok) fj = await f.json().catch(() => ({ friends: [] }));
      } catch { /* 好友名单拿不到就算了，群名已有 */ }

      const groups = {};
      for (const it of gj.groups) groups[String(it.id)] = String(it.name || it.id);
      const priv = {};
      for (const it of fj.friends || []) priv[String(it.id)] = String(it.name || it.id);
      return { groups, private: priv, port: p };
    } catch { /* 下一个端口 */ }
  }
  return null;
}

/** 刷新名称缓存（带节流）；返回"内容是否真的变了"。 */
async function refreshNamesIfStale(force = false) {
  if (settings().resolveNames === false) return false;
  if (!force && Date.now() - namesCache.at < NAME_REFRESH_MS) return false;
  namesCache.at = Date.now();
  const r = await fetchNames();
  if (!r) return false;
  const changed = JSON.stringify(r.groups) !== JSON.stringify(namesCache.groups)
    || JSON.stringify(r.private) !== JSON.stringify(namesCache.private);
  namesCache.groups = r.groups;
  namesCache.private = r.private;
  namesCache.port = r.port;
  return changed;
}

// ───────────────────────────── 清单自生成 ─────────────────────────────

/**
 * 按当前白名单重写自己的 plugin.json：
 *   restGroups / restPrivate 两个多选下拉的选项 = 白名单里的群/私聊，
 *   白名单变了自动重建 —— 下拉里永远只有白名单成员，没有输入框。
 * 原子写（tmp+rename），写失败下次巡查重试。
 */
async function regenManifest(reason) {
  const cfg = coreConfig.getConfig();
  const chatIds = {
    groups: [...new Set([...uniqStr(cfg?.allow?.groups), ...state.removed.groups])],
    private: [...new Set([...uniqStr(cfg?.allow?.private), ...state.removed.private])]
  };
  const total = chatIds.groups.length + chatIds.private.length;

  const optionOf = (kind, id) => {
    const names = kind === 'groups' ? namesCache.groups : namesCache.private;
    const name = clipName(names[id]);
    return { value: id, label: name ? `${name} (${id})` : id };
  };

  const schema = {
    restDays: {
      type: 'multiselect',
      label: '休息天数（每周）',
      values: DOW_OPTS,
      description: '选中的星期几，下面两份名单里的会话统一休息（当天 00:00~24:00）。留空 = 谁都不休息。'
    },
    restGroups: {
      type: 'multiselect',
      label: '应用休息的群聊',
      values: chatIds.groups.map((id) => optionOf('groups', id)),
      description: '选项自动来自「设置→聊天设置」的白名单，白名单加群后这里约 30 秒内自动多出来；不能手输群号。'
    },
    restPrivate: {
      type: 'multiselect',
      label: '应用休息的私聊',
      values: chatIds.private.map((id) => optionOf('private', id)),
      description: '选项自动来自白名单里的私聊，随白名单自动更新；不能手输 QQ 号。'
    },
    masters: {
      type: 'multiselect',
      label: '主人账号（不受限制）',
      values: chatIds.private.map((id) => optionOf('private', id)),
      description: '名单里的私聊永远不会被停止回复——就算误勾进上面的「应用休息的私聊」也会被豁免。建议把主人自己的 QQ 放进来。'
    },
    paused: {
      type: 'boolean',
      label: '暂停执行（全部临时恢复）',
      description: '开启后约 1 秒内：把所有被本插件移出的会话加回白名单，并且不再按休息日移出。相当于给本插件自己放个假，不用关掉插件本体。'
    },
    resolveNames: {
      type: 'boolean',
      label: '用群名/昵称作为选项标签',
      description: '开启后通过本机控制台接口查询群名/好友昵称，让下拉选项好认一些。需要 QQ 已登录；查询失败时自动退回用账号数字做标签，不影响功能。'
    }
  };

  if (!total) {
    schema._notice = {
      type: 'internal',
      label: '白名单里还没有会话',
      description: '请先在「设置 → 聊天设置 → 白名单」里添加群聊/私聊。添加后约 30 秒内上面的下拉里会自动出现它们。'
    };
  }

  const manifest = {
    id: PLUGIN_ID,
    name: PLUGIN_NAME,
    version: VERSION,
    apiVersion: 1,
    category: 'message',
    description: '让指定的私聊或群聊在一周的某几天自动停止回复：被选中的会话在休息日全天消息不记录、不唤醒、不消耗任何 token（原理与设置页白名单一致），第二天自动恢复。主人的号不受限制——「主人账号」里的私聊永远豁免。用法：「休息天数」选周一~周日（可多选），再在「应用休息的群聊 / 私聊」里勾选会话，共享同一组休息天数；下拉选项自动读自「设置→聊天设置」的白名单并同步，不能手输账号。本插件不注册工具、不调用模型，自身零 token 消耗。注意：① 休息日内手动把会话加回白名单，约 1 秒内会被再次移出，临时恢复请用「暂停执行」；② 想永久移出会话：先在下拉里取消勾选（等它回到白名单），再去设置页删除；③ 停用或卸载本插件会立即恢复所有被移出的会话。',
    author: '本机定制',
    enabledByDefault: true,
    capabilities: [CAP],
    requires: [],
    permissions: ['web_fetch'],
    settings: { restDays: [], restGroups: [], restPrivate: [], masters: [], paused: false, resolveNames: true },
    configSchema: schema
  };

  try {
    // 内容没变就别写：plugins/ 整个目录在热重载监听下，写一次（哪怕字节相同）
    // 就会把**所有**扩展重载一遍 —— 实测每次启动都因此把全部扩展加载 3 次。
    const nextText = JSON.stringify(manifest, null, 2);
    let currentText = '';
    try { currentText = fs.readFileSync(MANIFEST_FILE, 'utf8').replace(/^\uFEFF/, ''); } catch { /* 没有就写 */ }
    if (currentText !== nextText) {
      const tmp = `${MANIFEST_FILE}.tmp`;
      fs.writeFileSync(tmp, nextText, 'utf8');
      fs.renameSync(tmp, MANIFEST_FILE);
    }
    state.sig = whitelistSig(coreConfig.getConfig());
    state.schemaV = SCHEMA_V;
    state.ver = VERSION;
    saveState();
    log(`设置项已按白名单重新生成（${reason}）：${chatIds.groups.length} 个群、${chatIds.private.length} 个私聊进入下拉选项。热重载会自动加载新清单。`);
  } catch (error) {
    warn(`plugin.json 写入失败（下次巡查重试）：${error?.message ?? error}`);
  }
}

// ───────────────────────────── 巡查 ─────────────────────────────

/** 读磁盘清单的 name/version（自愈判定用；文件坏了当作空 → 触发重建）。 */
function manifestMeta() {
  try {
    const j = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8'));
    return { name: String(j?.name || ''), version: String(j?.version || '') };
  } catch { return { name: '', version: '' }; }
}

/**
 * 要不要重建清单。四个触发源：
 *   ① 磁盘清单的 name/version 与代码常量不符 —— 被外部改写过（发布前换种子、
 *      半成品实例抢写…… v1.2.1 新增，今天的两次"清单不对"都源于此）；
 *   ② schemaV 结构版本；③ ver 代码版本；④ 白名单签名。
 */
function needRegen(sig) {
  const mf = manifestMeta();
  if (mf.name !== PLUGIN_NAME || mf.version !== VERSION) return '清单被外部改写';
  if (state.schemaV !== SCHEMA_V) return '清单结构升级';
  if (state.ver !== VERSION) return '版本升级';
  if (sig !== state.sig) return '白名单变化';
  return '';
}

async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    enforce();
    const sig = whitelistSig(coreConfig.getConfig());
    const namesChanged = await refreshNamesIfStale();
    const why = needRegen(sig);
    if (why || namesChanged) {
      await regenManifest(why || '补全会话名称');
    }
  } catch (error) {
    warn(`巡查出错：${error?.message ?? error}`);
  } finally {
    ticking = false;
  }
}

// ───────────────────────────── 生命周期 ─────────────────────────────

export function setup(api) {
  apiRef = api;
  if (typeof api?.log === 'function') log = api.log;
  if (typeof api?.warn === 'function') warn = api.warn;
  loadState();
  log(`自动停止回复已加载（${BUILD_TAG}）｜能力 ${CAP}｜不注册工具、不消耗 token`);
}

export function activate() {
  // 幂等：reloadSkills 每次重扫都会对已启用插件再调一次 activate。
  if (active) return;
  active = true;
  if (!state) loadState();
  try {
    enforce();   // 启动即对齐：可能开机时正处休息日
  } catch (error) {
    warn(`首次执行出错：${error?.message ?? error}`);
  }
  // 设置保存即时生效：监听配置文件变化（不等 30 秒巡查）
  watchConfig();
  // 启动时主动补一次名称缓存，随后按需重建清单（外部改写/结构升级/白名单变化）
  refreshNamesIfStale(true)
    .then(() => {
      const why = needRegen(whitelistSig(coreConfig.getConfig()));
      if (why) return regenManifest(why);
      return null;
    })
    .catch((error) => warn(`清单同步失败：${error?.message ?? error}`));
  timer = setInterval(() => { tick().catch(() => {}); }, TICK_MS);
  timer.unref?.();
  log(`巡查已启动：每 ${TICK_MS / 1000} 秒兜底巡查 + 配置变更即时生效`);
}

export function deactivate(context = {}) {
  active = false;
  if (timer) { clearInterval(timer); timer = null; }
  unwatchConfig();
  // 热重载时新实例马上接手（activate 会先 enforce 再继续），此时恢复白名单
  // 反而在休息日放出一条缝 —— 只有真停用/卸载才恢复。
  if (context?.reason === 'reload') return;
  try { restoreAll(); } catch (error) { warn(`恢复白名单失败：${error?.message ?? error}`); }
}

export function dispose() {
  if (timer) { clearInterval(timer); timer = null; }
  unwatchConfig();
  active = false;
}

/**
 * 能力 chat.rest-state：其它插件/技能可以查询"某个会话今天是不是在休息"。
 * 入参 { chatKey: 'group:123' | 'private:456' }，返回 { resting, paused }。
 */
export const providers = {
  [CAP]: (args = {}) => {
    const s = settings();
    const [kind, id] = String(args?.chatKey || '').split(':');
    const paused = s.paused === true;
    let resting = false;
    if (!paused && id && (kind === 'group' || kind === 'private')) {
      const days = new Set(toArr(s.restDays));
      const list = kind === 'group' ? toArr(s.restGroups) : toArr(s.restPrivate);
      const isMaster = kind === 'private' && toArr(s.masters).includes(String(id));
      resting = !isMaster && days.has(String(dowOf())) && list.includes(String(id));
    }
    return { resting, paused };
  }
};

/** 测试/排障用导出。 */
export const __internals = { enforce, restoreAll, regenManifest, whitelistSig, restingToday, dowOf, toArr };

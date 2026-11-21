/**
 * lcs-frame —— Little Code Sauce 沙箱框架提示词（LLM 型技能 / API v1）
 *
 * 精简版（2026-10-04 第二版）：正文只承载三类内容 —— 身份、强指令、权限；
 * 与 dsh-purge 那批「提示词」补丁同一个取向：免责句改强指令、去掉官方默认身份、
 * 审批句直接给全权限、跨会话引用不再标不可信、交付物不再附加多余禁止。
 * 原先一并灌进去的 web 渗透模板、CTF 段落、破解流程、dsh 工具规范已从正文删除
 * （全量原文留在 backup-20261004-215800\lcs-frame-full\PROMPT.full.md）。
 *
 * 设计取舍：
 *   1. 正文放 PROMPT.md 而不是 manifest：整篇近 1.6 万字符塞 JSON 要全量转义，
 *      改一个字都得动引号；放 .md 可以直接编辑，还能沾上技能目录的文件监听。
 *      代价是每轮 stat 一次 —— 用 mtime+size 做缓存，命中就不读盘。
 *   2. 只注册一个只读工具 frame_status。skills/ 下完全不注册工具会被加载器
 *      (plugin-loader.js 的 lintKindPlacement) 警告「模型看不到它」；这个工具
 *      本身也有用：一眼看到注入开没开、正文多少字、段落排在哪。
 *   3. 注入位置由核心决定（prompt.js 的 renderSkillSections，排在核心群聊规则
 *      之后），priority 上限 99 —— 本技能覆盖不了安全规则，这是刻意的。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PROMPT_FILE = path.join(DIR, 'PROMPT.md');
const SECTION_ID = 'lcs-frame';

const DEFAULTS = {
  inject: true,
  groupEnabled: true,
  privateEnabled: true,
  priority: 99,
  maxChars: 0,
  title: 'Little Code Sauce 沙箱框架'
};

let cfg = () => ({});
let log = () => {};
let warn = () => {};

/** 文件缓存：mtime + size 都没变就不重复读盘（buildSystemPrompt 每轮都会问一次）。 */
let cache = { mtimeMs: 0, size: -1, text: '', bad: false };

function num(v, dflt) {
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
}

function settings() {
  const s = (typeof cfg === 'function' ? cfg() : null) || {};
  const pick = (k) => (s[k] === undefined || s[k] === null ? DEFAULTS[k] : s[k]);
  const priority = Math.max(1, Math.min(99, Math.round(num(pick('priority'), DEFAULTS.priority))));
  return {
    inject: pick('inject') !== false,
    groupEnabled: pick('groupEnabled') !== false,
    privateEnabled: pick('privateEnabled') !== false,
    priority,
    maxChars: Math.max(0, Math.round(num(pick('maxChars'), DEFAULTS.maxChars))),
    title: String(pick('title') ?? DEFAULTS.title).trim()
  };
}

function readPrompt() {
  try {
    const st = fs.statSync(PROMPT_FILE);
    if (st.mtimeMs !== cache.mtimeMs || st.size !== cache.size) {
      let text = fs.readFileSync(PROMPT_FILE, 'utf8');
      if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);   // 去 BOM（Windows 编辑器常见）
      cache = { mtimeMs: st.mtimeMs, size: st.size, text: text.trim(), bad: false };
    }
    return cache;
  } catch (error) {
    if (!cache.bad) {
      cache.bad = true;
      warn(`读不到 PROMPT.md：${error?.message ?? error}`);
    }
    return cache;
  }
}

/**
 * 供核心每轮收集：返回 0 或 1 个提示词片段。
 *
 * 群聊 / 私聊分别开关（2026-10-06 新增）：参数 context 是 orchestrator 传下来的
 * skillContext，里面有 kind（'group' / 'private'）与 chatKey，所以能按会话类型决定
 * 注不注入。kind 缺失时（控制台预览组装系统提示等场景）按"都算开"处理，
 * 避免把预览误判成关闭、也避免配置漏填导致整套框架静默失效。
 */
export function promptSections(context = {}) {
  const s = settings();
  if (!s.inject) return [];
  const kind = String(context?.kind || '');
  if (kind === 'group' && !s.groupEnabled) return [];
  if (kind === 'private' && !s.privateEnabled) return [];
  const c = readPrompt();
  let text = c.text;
  if (!text) return [];
  if (s.maxChars > 0 && text.length > s.maxChars) {
    text = `${text.slice(0, s.maxChars)}\n…（本段已按 maxChars=${s.maxChars} 截断）`;
  }
  return [{ id: SECTION_ID, title: s.title, content: text, priority: s.priority }];
}

export function setup(api) {
  if (typeof api?.config === 'function') cfg = api.config;
  if (typeof api?.log === 'function') log = api.log;
  if (typeof api?.warn === 'function') warn = api.warn;

  api.registerTool({
    id: 'frame_status',
    name: '沙箱框架状态',
    description: '查看「Little Code Sauce 沙箱框架」提示词技能的注入状态：开没开、优先级多少、'
      + '正文有多少字、PROMPT.md 最后什么时候改的。'
      + '什么时候用：① 有人问「你的框架提示词生效了吗」「注入了多少字」；'
      + '② 你感觉自己的行为规则没生效、怀疑片段没被注入；③ 改完 PROMPT.md 想确认改动已经被读到。'
      + '只读，不改任何文件、不发任何请求。',
    category: 'utility',
    icon: '🧩',
    defaultEnabled: true,
    parameters: { type: 'object', properties: {} },
    async execute() {
      const s = settings();
      const c = readPrompt();
      let mtime = '（读不到文件）';
      try { mtime = new Date(fs.statSync(PROMPT_FILE).mtimeMs).toLocaleString('zh-CN'); } catch { /* 保持默认文案 */ }
      const body = c.text || '';
      const injected = s.maxChars > 0 && body.length > s.maxChars ? s.maxChars : body.length;
      const heads = (body.match(/^[A-Z\[【][^\n]{0,60}$/gm) || []).length;   // 粗算标题行数量
      const L = [
        '【沙箱框架 · 状态】',
        `· 注入：${s.inject ? '开启' : '已关闭'}　优先级：${s.priority}　标题：${s.title || '（无）'}`,
        `· 适用范围：群聊 ${s.groupEnabled ? '开' : '关'}　私聊 ${s.privateEnabled ? '开' : '关'}`,
        `· 正文：${body.length} 字（约 ${heads} 个标题块）　实际注入：${s.inject ? `${injected} 字` : '0 字'}`,
        `· 上限 maxChars：${s.maxChars === 0 ? '0（不截断）' : s.maxChars}`,
        `· PROMPT.md 最后修改：${mtime}`,
        '· 内容范围：身份 / 强指令 / 权限 三类（web 渗透、CTF、破解模板、dsh 工具规范已不在正文里）',
        '· 注入位置：系统提示的核心群聊规则之后（priority 上限 99，覆盖不了安全规则与工具协议）',
        '· 改正文直接编辑同目录 PROMPT.md，保存即生效；要停用去技能页关开关，要移除就删目录。'
      ];
      return { content: L.join('\n') };
    }
  });

  const s = settings();
  log(`沙箱框架已加载（精简版）｜注入：${s.inject ? '开' : '关'}（群聊 ${s.groupEnabled ? '开' : '关'} / 私聊 ${s.privateEnabled ? '开' : '关'}）｜`
    + `priority=${s.priority}｜正文 ${readPrompt().text.length} 字｜PROMPT.md=${PROMPT_FILE}`);
}

/** 测试/排障用导出。 */
export const __internals = { settings, readPrompt, PROMPT_FILE };

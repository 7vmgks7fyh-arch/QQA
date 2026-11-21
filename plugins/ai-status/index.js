// AI 状态查询 —— 注册工具的插件（放 plugins/，显示在控制台「插件」页签）
//
// 用户发指令（/状态、AI状态、今日用量、花了多少钱、运行多久、快到什么节了…）时，
// 模型调用 get_ai_status 工具。
//
// ── 输出形态（v1.3.0 起）────────────────────────────────────────────────
//   默认：把状态渲染成一张**深色面板图**（照控制台预览卡的样子），由工具自己
//   通过 ctx.sender.sendImage 直接发到当前会话（与 image-generate 技能同链路：
//   自带发送队列 / 限频 / 去重），模型不需要再调 send_message。
//   渲染失败 / 无发送上下文时，回退为旧的 6 行文本卡。
//
//   图片怎么来的：项目没有 sharp/canvas，但应用本体是 Electron ——
//   用一个 show:false + offscreen 的 BrowserWindow 加载 HTML，capturePage 截成 PNG。
//   纯净 Node（headless server.js）里 import('electron') 拿到的是字符串路径，
//   不是 API —— 此时静默回退文本卡，不报错。
//
// ── 数据来源（全部只读，不动任何核心文件）──────────────────────────────
//   模型 / 渠道    getConfig().api.model、vendorOfConfig(cfg)
//   今日 token     DATA_DIR/usage-today.json（核心每日统计文件）
//   今日花费       DATA_DIR/sessions/*.json 逐条按「调用发生的时刻」计价后汇总
//                  → 走 sumCostByTime()，能正确区分峰谷档；
//                    若会话文件已清空，退回用 usage-today 汇总 × 当前档位估算
//   运行时长       DATA_DIR/logs/*.log 里最后一次「控制台已就绪」的时间戳
//   进程号         DATA_DIR/qq-agent.lock
//   日志 / 告警    DATA_DIR/logs/*.log 的体积 + 关键词行数
//   峰谷时段       src/model-prices.js 的 PEAK_WINDOWS + isPeakHour()
//                  → 只对有 peak 档的模型（DeepSeek 系）显示；时段永远按北京时间算
//   节日倒计时     src/holidays.js 的 upcomingHoliday()（内置表，不联网）
//   限速统计       软依赖 rate-guard 插件的 llm.rate-stats 能力

import { getConfig, DATA_DIR } from '../../src/config.js';
import {
  resolveModelPrice, sumCostByTime, priceAt, isPeakHour, vendorOfConfig, PEAK_WINDOWS
} from '../../src/model-prices.js';
import { upcomingHoliday } from '../../src/holidays.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BUILD_TAG = 'v1.3.1-cn-brand';

let log = () => {};
let apiRef = null;

const pad2 = (n) => String(n).padStart(2, '0');
const localDay = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

const fmtTok = (n) => {
  n = Number(n) || 0;
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(n);
};

const fmtMoney = (n) => {
  n = Number(n) || 0;
  if (n <= 0) return '¥0';
  if (n < 0.01) return '¥' + n.toFixed(4);
  return '¥' + n.toFixed(2);
};

const fmtSize = (b) => {
  b = Number(b) || 0;
  if (b >= 1024 * 1024) return (b / 1024 / 1024).toFixed(1) + 'MB';
  if (b >= 1024) return Math.round(b / 1024) + 'KB';
  return b + 'B';
};

const fmtDur = (ms) => {
  const m = Math.max(0, Math.round((Number(ms) || 0) / 60000));
  if (m < 1) return '不到 1 分钟';
  if (m < 60) return m + ' 分钟';
  const h = m / 60;
  if (h < 24) return h.toFixed(1) + ' 小时';
  return (h / 24).toFixed(1) + ' 天';
};

// ── 中文品牌名映射 ──────────────────────────────────────────────────────
// 面板上「当前模型 / 渠道」直接显示原始 id（deepseek-v4-pro、token.sensenova.cn）
// 对普通群友是天书。这里做一层展示名映射，**只影响显示，不参与任何计算**。
//
// 规则：
//   1. 品牌名是中文的才替换（deepseek-v4-pro → 深度思索 v4-pro）
//   2. 品牌名本身就是英文的保持原样（GPT-4o、Claude-sonnet-4、Gemini-2.5-pro），
//      免得把大家认得的名字改成不认识的中文
//   3. 表按**顺序**匹配，写在前面的优先 —— 有歧义的（nova、o1）必须把特殊情况写在前面
//   4. 两个表都没命中 → 模型原样显示；渠道去掉 token./api. 等前缀原样显示（不瞎猜）

/** 渠道（域名/厂商）别名。匹配用的是包含判断，所以只写关键片段即可。 */
const VENDOR_ALIAS = [
  // ── 国内 ──
  [/sensenova|sensetime|sensecore|sophnet/i, '商汤'],
  [/deepseek/i, 'DeepSeek'],
  [/moonshot|kimi/i, '月之暗面'],
  [/bigmodel|zhipu|z\.ai|chatglm|codegeex/i, '智谱'],
  [/modelscope/i, '魔搭 ModelScope'],
  [/dashscope|aliyun|alibaba|bailian/i, '阿里云百炼'],
  [/volces|volcengine|bytedance|ark\.cn/i, '火山引擎'],
  [/siliconflow|硅基流动/i, '硅基流动'],
  [/baidubce|qianfan|wenxin/i, '百度智能云'],
  [/tencentcloud|hunyuan/i, '腾讯混元'],
  [/xf-?yun|xfyun|spark-api|iflytek/i, '讯飞开放平台'],
  [/minimax|hailuo/i, 'MiniMax'],
  [/stepfun|阶跃/i, '阶跃星辰'],
  [/01\.ai|lingyiwanwu/i, '零一万物'],
  [/baichuan/i, '百川智能'],
  [/skywork|tiangong|kunlun/i, '昆仑万维'],
  [/pangu|huaweicloud|huawei/i, '华为云'],
  [/zhinao|360\.cn|360ai/i, '360 智脑'],
  [/modelbest|minicpm/i, '面壁智能'],
  [/baai|bge-|aquila/i, '智源研究院'],
  [/infinigence|infini-ai/i, '无问芯穹'],
  [/coze\.cn|coze\.com/i, '扣子 Coze'],
  [/longcat|meituan/i, '美团 LongCat'],
  [/xiaomi/i, '小米'],
  [/qiniu/i, '七牛云'],
  [/aihubmix/i, 'AiHubMix'],
  [/groq/i, 'Groq'],
  [/lepton/i, 'Lepton AI'],
  // ── 国际 ──
  [/openai/i, 'OpenAI'],
  [/anthropic|claude/i, 'Anthropic'],
  [/googleapis|gemini|vertex|palm|makersuite|deepmind/i, 'Google'],
  [/x\.ai|\bxai\b/i, 'xAI'],
  [/mistral/i, 'Mistral AI'],
  [/cohere/i, 'Cohere'],
  [/ai21/i, 'AI21 Labs'],
  [/perplexity/i, 'Perplexity'],
  [/nvidia|integrate\.api/i, '英伟达 NIM'],
  [/bedrock|amazonaws|aws/i, 'AWS Bedrock'],
  [/azure|microsoft/i, 'Azure OpenAI'],
  [/github/i, 'GitHub Models'],
  [/openrouter/i, 'OpenRouter'],
  [/302\.ai/i, '302.AI'],
  [/together/i, 'Together AI'],
  [/fireworks/i, 'Fireworks AI'],
  [/deepinfra/i, 'DeepInfra'],
  [/novita/i, 'Novita AI'],
  [/hyperbolic/i, 'Hyperbolic'],
  [/replicate/i, 'Replicate'],
  [/cerebras/i, 'Cerebras'],
  [/sambanova/i, 'SambaNova'],
  [/featherless/i, 'Featherless'],
  [/lambdalabs|lambda\.ai/i, 'Lambda Labs'],
  [/anyscale/i, 'Anyscale'],
  [/baseten/i, 'Baseten'],
  [/modal\.(com|run)/i, 'Modal'],
  [/huggingface|hf\.co/i, 'HuggingFace'],
  [/jina\.ai/i, 'Jina AI'],
  [/voyageai/i, 'Voyage AI'],
  [/aipais/i, 'AIPais'],
  // ── 本地部署（端口比域名更能说明是什么服务）──
  [/:(11434)\b|ollama/i, '本地 Ollama'],
  [/:(1234)\b|lmstudio/i, '本地 LM Studio'],
  [/:(8000|8080)\b|vllm/i, '本地 vLLM'],
  [/localhost|127\.0\.0\.1|0\.0\.0\.0/i, '本地服务']
];

/**
 * 模型别名。用 ^ 锚定开头（模型 id 都是「品牌-版本」格式），**顺序敏感**。
 * 三元组第三项 'keep' = 保持原始 id 不动（品牌名当后缀会被拼坏的那些，如 o3-mini、command-r）。
 */
const MODEL_ALIAS = [
  // ── 需要保持原样的特殊规则写在最前 ──
  [/^amazon[.\-_]?nova/i, 'Amazon Nova'],
  [/^gpt-image|^dall-?e|^sora/i, 'GPT 图像'],
  [/^o[134](?:[-_.]|$)/i, '', 'keep'],            // o1/o3/o4 是 OpenAI 的，但拼成「GPT-mini」会误导
  [/^command-?r|^c4ai-command/i, '', 'keep'],     // Cohere 的 command-r，拼成「Cohere-r」很怪
  [/^gpt-?oss/i, 'GPT-oss'],
  // ── 国内 ──
  [/^deepseek/i, '深度思索'],
  [/^(qwen|qwq|tongyi|qvq|qwen3)/i, '通义千问'],
  [/^wanx|^wan(?=[-_]?2)/i, '通义万相'],
  [/^gte/i, '阿里 GTE'],
  [/^cogvideo/i, '智谱 CogVideo'],
  [/^cogvlm/i, '智谱 CogVLM'],
  [/^(glm|chatglm|codegeex|autoglm)/i, '智谱'],
  [/^(kimi|moonshot)/i, 'Kimi'],
  [/^(doubao|seedream|seedance|seed-|skylark)/i, '豆包'],
  [/^(ernie|wenxin)/i, '文心一言'],
  [/^(hunyuan|yuanbao)/i, '混元'],
  [/^(minimax|abab)/i, 'MiniMax'],
  [/^yi[-_]/i, '零一万物'],
  [/^spark/i, '讯飞星火'],
  [/^step(?:fun)?/i, '阶跃星辰'],
  [/^baichuan/i, '百川智能'],
  [/^(nova|sensenova)/i, '商汤日日新'],
  [/^skywork/i, '昆仑万维天工'],
  [/^tiangong/i, '天工'],
  [/^(internlm|intern-?lm)/i, '书生'],
  [/^internvl/i, '书生 InternVL'],
  [/^(pangu|pan-?gu)/i, '华为盘古'],
  [/^(zhinao|360gpt)/i, '360 智脑'],
  [/^(minicpm|cpm)/i, '面壁 MiniCPM'],
  [/^xverse/i, '元象'],
  [/^(moss|fudan)/i, '复旦 MOSS'],
  [/^(langboat|mengzi)/i, '澜舟孟子'],
  [/^(yuan|wudao)/i, '智源悟道'],
  [/^(kling|keling)/i, '快手可灵'],
  [/^vidu/i, '生数 Vidu'],
  [/^(hailuo)/i, 'MiniMax 海螺'],
  [/^mimo/i, '小米 MiMo'],
  [/^longcat/i, '美团 LongCat'],
  // ── 国际 ──
  [/^(gpt|chatgpt|davinci|text-davinci|turbo)/i, 'GPT'],
  [/^claude/i, 'Claude'],
  [/^gemini/i, 'Gemini'],
  [/^gemma/i, 'Gemma'],
  [/^veo/i, 'Google Veo'],
  [/^imagen/i, 'Google Imagen'],
  [/^grok/i, 'Grok'],
  [/^sonar/i, 'Perplexity Sonar'],
  [/^llama/i, 'Llama'],
  [/^llava/i, 'LLaVA'],
  [/^(mistral|mixtral|magistral|pixtral|codestral|devstral|voxtral)/i, 'Mistral'],
  [/^phi(?=[-_]?\d)/i, 'Phi'],
  [/^command|c4ai/i, 'Cohere'],
  [/^aya/i, 'Cohere Aya'],
  [/^falcon/i, 'Falcon'],
  [/^jamba/i, 'AI21 Jamba'],
  [/^dbrx/i, 'Databricks DBRX'],
  [/^granite/i, 'IBM Granite'],
  [/^olmo/i, 'AI2 OLMo'],
  [/^starcoder|^bigcode/i, 'StarCoder'],
  [/^vicuna/i, 'Vicuna'],
  [/^lmsys/i, 'LMSYS'],
  [/^zephyr/i, 'Zephyr'],
  [/^openchat/i, 'OpenChat'],
  [/^dolphin/i, 'Dolphin'],
  [/^solar/i, 'Upstage Solar'],
  [/^exaone/i, 'LG EXAONE'],
  [/^hermes|nous/i, 'Nous Hermes'],
  [/^nemotron/i, '英伟达 Nemotron'],
  [/^stable-?diffusion|^sd[-_]?[0-9x]/i, 'Stable Diffusion'],
  [/^flux/i, 'FLUX'],
  [/^midjourney|^mj[-_]/i, 'Midjourney'],
  [/^suno/i, 'Suno'],
  [/^runway|^gen-?[0-9]/i, 'Runway'],
  [/^pika/i, 'Pika'],
  [/^whisper/i, 'Whisper'],
  [/^bge/i, 'BGE'],
  [/^m3e/i, 'M3E'],
  [/^text2vec/i, 'text2vec'],
  [/^text-embedding/i, '向量'],
  [/^embedding/i, '向量']
];

const isAsciiText = (s) => /^[\x20-\x7e]+$/.test(String(s ?? ''));

/**
 * 模型展示名。
 *  - 中文品牌 → 空格拼接：deepseek-v4-pro → 「深度思索 v4-pro」
 *  - 英文品牌 → 直接替换前缀（保持原有连字符）：gpt-4o-mini → 「GPT-4o-mini」
 *  - 命中 'keep' 规则或完全没命中 → 原样返回（renamed=false）
 * @returns {{name:string, renamed:boolean}}
 */
export function prettyModel(model) {
  const raw = String(model || '');
  for (const [re, cn, opt] of MODEL_ALIAS) {
    const m = raw.match(re);
    if (!m || !m[0]) continue;
    if (opt === 'keep') return { name: raw, renamed: false };
    const rest = raw.slice(m[0].length);
    if (!rest) return { name: cn, renamed: true };
    // 英文单字品牌且原 id 自带分隔符 → 紧贴（GPT-4o-mini / Kimi-k2）；
    // 其余（中文品牌、多词品牌、原 id 无分隔符）→ 用空格隔开（深度思索 v4-pro / MiniMax 6.5s-chat）
    const lead = /^[-_.]/.test(rest);
    const name = (isAsciiText(cn) && !cn.includes(' ') && lead)
      ? cn + rest
      : `${cn} ${rest.replace(/^[-_.\s]+/, '')}`;
    return { name, renamed: true };
  }
  return { name: raw, renamed: false };
}

/** 渠道展示名：命中别名表用中文，否则去掉 token./api./www. 之类前缀原样返回（不瞎猜）。 */
export function prettyVendor(domain) {
  const host = String(domain || '').trim();
  if (!host) return '';
  for (const [re, cn] of VENDOR_ALIAS) if (re.test(host)) return cn;
  return host.replace(/^(?:token|api|open|www|gateway|server|proxy)\./i, '');
}

// ── 峰谷时段（仅 DeepSeek 系模型有高峰档）─────────────────────────────
/** 北京时间偏移：峰谷判定必须用 UTC+8，不能跟着机器时区走（假日/改时区会算错）。 */
const TZ_MS = 8 * 3600 * 1000;
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** 把时间戳格式化成「周一 09:00」（北京时间）。 */
function fmtBeijing(ts) {
  const d = new Date(ts + TZ_MS);
  return `${WEEKDAYS[d.getUTCDay()]} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/**
 * 下一次档位切换的时刻与方向。
 * 把未来 10 天高峰时段的**边界点**排序，取第一个让 isPeakHour 翻转的点。
 * @returns {{at:number|null, nowPeak:boolean}}
 */
function nextTierChange(at = Date.now()) {
  const nowPeak = isPeakHour(at);
  const bj = new Date(at + TZ_MS);
  const y = bj.getUTCFullYear();
  const mo = bj.getUTCMonth();
  const day = bj.getUTCDate();

  const cands = [];
  for (let i = 0; i < 10; i++) {
    for (const w of PEAK_WINDOWS) {
      cands.push(Date.UTC(y, mo, day + i, w.from) - TZ_MS);
      cands.push(Date.UTC(y, mo, day + i, w.to) - TZ_MS);
    }
  }
  cands.sort((a, b) => a - b);
  for (const t of cands) {
    if (t > at && isPeakHour(t) !== nowPeak) return { at: t, nowPeak };
  }
  return { at: null, nowPeak };
}

/** 峰谷信息（模型没有 peak 字段时返回 null —— 那些模型峰谷同价，不用显示）。 */
function peakInfo(price) {
  if (!price || !price.peak) return null;
  // 不能用 replace(/\.?0+$/) 去尾零 —— 会把 30 变成 3（没有小数点也照删）。
  const num = (n) => {
    const v = Number(n) || 0;
    return Number.isInteger(v) ? String(v) : String(parseFloat(v.toFixed(4)));
  };
  const { at, nowPeak } = nextTierChange();
  const tail = at
    ? (nowPeak ? `${fmtDur(at - Date.now())}后转闲时` : `${fmtDur(at - Date.now())}后转高峰（${fmtBeijing(at)}）`)
    : '';
  return {
    off: `¥${num(price.in)}/${num(price.out)}`,
    peak: `¥${num(price.peak.in)}/${num(price.peak.out)}`,
    schedule: PEAK_WINDOWS.map((w) => `${w.from}-${w.to}`).join('、'),
    nowPeak,
    tail
  };
}

/** 读 JSON 文件，失败返回 null（只读，绝不抛给调用方）。 */
function readJson(file) {
  try {
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    log(`读取 ${path.basename(file)} 失败：${e.message}`);
    return null;
  }
}

/**
 * 今日 token 用量。优先用 usage-today.json（核心统计文件）。
 */
function readTodayUsage() {
  const u = readJson(path.join(DATA_DIR, 'usage-today.json'));
  if (!u) return null;
  if (u.dayKey && u.dayKey !== localDay(Date.now())) return null;
  return {
    promptTokens: Number(u.promptTokens) || 0,
    completionTokens: Number(u.completionTokens) || 0,
    cachedTokens: Number(u.cachedTokens) || 0,
    totalTokens: Number(u.totalTokens) || 0,
    runs: Number(u.runs) || 0
  };
}

/**
 * 今日花费：扫 sessions/ 里今天的会话，按每条记录**发生的时刻**计价。
 * 为什么不用 usage-today 直接乘单价：那份文件只有全天汇总、没有时间点，
 * 而本模型高峰档是闲时的 2 倍，用单一档位乘会失真。
 */
function computeTodayCost(cfg, model) {
  const price = resolveModelPrice(model, cfg);
  const today = localDay(Date.now());
  const rows = [];
  const dir = path.join(DATA_DIR, 'sessions');

  try {
    if (fs.existsSync(dir)) {
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.json')) continue;
        const j = readJson(path.join(dir, f));
        if (!j || !j.startedAt || !j.usage) continue;
        if (localDay(j.startedAt) !== today) continue;
        rows.push({
          at: j.startedAt,
          promptTokens: j.usage.promptTokens,
          completionTokens: j.usage.completionTokens,
          cachedTokens: j.usage.cachedTokens
        });
      }
    }
  } catch (e) {
    log(`扫描 sessions 目录失败：${e.message}`);
  }

  if (rows.length) {
    const r = sumCostByTime(rows, price);
    return { ...r, exact: true, sessions: rows.length };
  }

  // 兜底：会话文件不在了（被清理），用全天汇总 × 当前档位粗估
  const u = readTodayUsage();
  if (!u) return { cost: 0, peakCost: 0, offPeakCost: 0, exact: false, sessions: 0 };
  const p = priceAt(price, Date.now());
  const fresh = Math.max(0, u.promptTokens - u.cachedTokens);
  const cost =
    (fresh / 1e6) * p.in + (u.cachedTokens / 1e6) * p.cached + (u.completionTokens / 1e6) * p.out;
  return { cost, peakCost: 0, offPeakCost: cost, exact: false, sessions: 0 };
}

/** 今天最新的日志文件。 */
function latestLogFile() {
  const dir = path.join(DATA_DIR, 'logs');
  try {
    if (!fs.existsSync(dir)) return null;
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.log'));
    if (!files.length) return null;
    return files
      .map((f) => ({ f, m: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.m - a.m)[0].f;
  } catch {
    return null;
  }
}

/**
 * 运行健康：进程号 + 运行时长 + 日志规模 + 告警条数。
 * 运行时长用日志里**最后一次**「控制台已就绪」推。
 */
function readRuntime() {
  const out = { pid: null, uptimeMs: null, startedAt: null, logName: null, logSize: 0, warnings: 0 };

  const lock = path.join(DATA_DIR, 'qq-agent.lock');
  try {
    if (fs.existsSync(lock)) out.pid = String(fs.readFileSync(lock, 'utf8')).trim() || null;
  } catch { /* 锁文件读不到就算了 */ }

  const name = latestLogFile();
  if (!name) return out;
  out.logName = name;

  const file = path.join(DATA_DIR, 'logs', name);
  let text = '';
  try {
    const size = fs.statSync(file).size;
    out.logSize = size;
    const CAP = 512 * 1024;
    const start = Math.max(0, size - CAP);
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    fs.closeSync(fd);
    text = buf.toString('utf8');
  } catch (e) {
    log(`读取日志失败：${e.message}`);
    return out;
  }

  const re = /(\d{2}):(\d{2}):(\d{2})\s+\[[A-Z ]+\]\s+\[app\]\s+控制台已就绪/g;
  let m;
  let last = null;
  while ((m = re.exec(text)) !== null) last = m;
  if (last) {
    const d = new Date();
    d.setHours(Number(last[1]), Number(last[2]), Number(last[3]), 0);
    out.startedAt = d.getTime();
    out.uptimeMs = Math.max(0, Date.now() - out.startedAt);
  }

  // ⚠️ 不能只匹「失败」二字：加载汇总行是「9 成功，0 失败」，会把正常启动全算成告警。
  for (const ln of text.split('\n')) {
    if (/\[ERROR\b|\[WARN\b|失败[：:]|错误[：:]|异常[：:]|超时|被拒/.test(ln)) out.warnings++;
  }
  return out;
}

/** 最近的节日倒计时（内置表，不联网，最长看 60 天）。 */
function readHoliday() {
  try {
    const h = upcomingHoliday(60);
    if (!h) return null;
    return { name: h.name, daysAway: h.daysAway, type: h.type };
  } catch (e) {
    log(`查询节日失败：${e.message}`);
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════════════
// 数据汇总：一次收集，文本卡与面板图共用
// ═══════════════════════════════════════════════════════════════════════

function collectData() {
  const cfg = getConfig();
  const model = cfg.api?.model || '(未配置)';
  const rawVendor = vendorOfConfig(cfg) || '';
  const vendor = rawVendor.replace(/^https?:\/\//, '').replace(/^www\./, '');
  const m = prettyModel(model);
  const vendorName = prettyVendor(vendor);

  const price = resolveModelPrice(model, cfg);
  const cost = computeTodayCost(cfg, model);
  const usage = readTodayUsage();
  const peak = peakInfo(price);
  const runtime = readRuntime();
  const holiday = readHoliday();

  // 限速统计：软依赖 rate-guard；现场取，不缓存引用（热重载会换掉）
  let rateStats = null;
  try {
    const s = apiRef?.capability?.('llm.rate-stats');
    if (s && s.throttled > 0) rateStats = s;
  } catch { /* 软依赖 */ }

  const budget = Number(cfg.budget?.dailyCostYuan) || 0;
  const cacheRate =
    usage && usage.promptTokens > 0 ? (usage.cachedTokens / usage.promptTokens) * 100 : null;

  return {
    model, vendor, vendorName, modelName: m.name, modelRenamed: m.renamed,
    cost, usage, peak, runtime, holiday, rateStats, budget, cacheRate,
    tierNow: price.in || price.out ? (isPeakHour(Date.now()) ? '高峰档' : '闲时档') : null,
    costExact: cost.exact
  };
}

/** 6 行文本卡（回退用，格式与 v1.2 一致）。 */
function textCard(d) {
  const lines = [];
  const peakNow = d.peak ? d.peak.nowPeak : false;
  // 中文展示名；被改名过就把原始 id 用括号带上，方便排障时对得上配置
  const modelText = d.modelRenamed ? `${d.modelName}（${d.model}）` : d.modelName;
  lines.push(`📊 ${modelText}${d.vendorName ? ' · ' + d.vendorName : ''}`);

  const unit = d.tierNow ? `（${d.tierNow}）` : '';
  lines.push(`💰 今日${d.costExact ? '' : '约'}花费 ${fmtMoney(d.cost.cost)}${unit}`);

  if (d.budget > 0) {
    const pct = Math.min(100, (d.cost.cost / d.budget) * 100);
    const left = Math.max(0, d.budget - d.cost.cost);
    lines.push(
      `　预算 ${fmtMoney(d.cost.cost)} / ${fmtMoney(d.budget)}`
      + `（用掉 ${pct.toFixed(1)}%，剩 ${fmtMoney(left)}）`
    );
  }

  if (d.usage) {
    const rate = d.cacheRate == null ? '—' : d.cacheRate.toFixed(1) + '%';
    lines.push(
      `🔢 用量 ${fmtTok(d.usage.totalTokens)}（入 ${fmtTok(d.usage.promptTokens)} / 出 ${fmtTok(d.usage.completionTokens)}）`
      + ` · 缓存 ${rate} · ${d.usage.runs} 次`
    );
  } else {
    lines.push('🔢 用量 今日暂无数据');
  }

  if (d.peak) {
    lines.push(
      `⏰ 峰谷 闲时 ${d.peak.off} · 高峰 ${d.peak.peak} 每百万（工作日 ${d.peak.schedule}）`
      + `· 当前${d.peak.nowPeak ? '高峰' : '闲时'}${d.peak.tail ? '，' + d.peak.tail : ''}`
    );
  }

  if (d.rateStats) {
    const ms = Math.round(d.rateStats.waitedMs);
    const w = ms >= 1000 ? (ms / 1000).toFixed(1) + 's' : ms + 'ms';
    lines.push(`🚦 限速 已推迟 ${d.rateStats.throttled} 次（累计等 ${w}，上限 ${d.rateStats.maxPerMinute} 次/分）`);
  }

  const rt = d.runtime;
  const upText = rt.uptimeMs == null ? '时长未知' : '已运行 ' + fmtDur(rt.uptimeMs);
  lines.push(`🟢 ${upText}${rt.pid ? ' · PID ' + rt.pid : ''}`);

  if (rt.logName) {
    const warnText = rt.warnings > 0 ? `告警 ${rt.warnings} 条` : '无告警';
    lines.push(`📄 日志 ${fmtSize(rt.logSize)} · ${warnText}`);
  }

  if (d.holiday) {
    lines.push(
      d.holiday.daysAway === 0
        ? `🎉 今天是${d.holiday.name}`
        : `🎉 距${d.holiday.name}还有 ${d.holiday.daysAway} 天`
    );
  }

  return lines.join('\n');
}

// ═══════════════════════════════════════════════════════════════════════
// 面板图：HTML 生成（导出供测试）+ Electron 离屏截图
// ═══════════════════════════════════════════════════════════════════════

const esc = (s) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * 生成面板 HTML。设计稿宽 720，SCALE=2 输出 1440 宽的高清图。
 * 纯字符串拼接，不依赖任何 DOM —— 可以在纯 Node 里单测。
 */
export function buildCardHtml(d, { scale = 2 } = {}) {
  const s = (n) => n * scale; // 所有尺寸统一放大，得到高清 PNG
  const cell = (label, value, sub) => `
    <div class="cell">
      <div class="clabel">${esc(label)}</div>
      <div class="cvalue">${esc(value)}</div>
      ${sub ? `<div class="csub">${esc(sub)}</div>` : ''}
    </div>`;

  // ── 各分区 ──
  const tiers = d.peak
    ? `闲时 ${d.peak.off} · 高峰 ${d.peak.peak} 每百万`
    : (d.tierNow || '');
  const peakChip = d.peak
    ? chip(`峰谷时段`, `工作日 ${d.peak.schedule} · 当前${d.peak.nowPeak ? '高峰' : '闲时'}`
      + `${d.peak.tail ? '，' + d.peak.tail : ''}（${tiers}）`)
    : '';
  const rateChip = d.rateStats
    ? chip('请求限速',
      `已推迟 ${d.rateStats.throttled} 次 · 累计等待 ${fmtWait(d.rateStats.waitedMs)}`
      + ` · 上限 ${d.rateStats.maxPerMinute} 次/分`)
    : '';
  const logChip = d.runtime.logName
    ? chip('日志', `${fmtSize(d.runtime.logSize)} · ${d.runtime.warnings > 0 ? '告警 ' + d.runtime.warnings + ' 条' : '无告警'}`
      + `${d.runtime.pid ? ' · PID ' + d.runtime.pid : ''}`)
    : '';
  const holidayChip = d.holiday
    ? chip('节日', d.holiday.daysAway === 0
      ? `今天是${d.holiday.name}`
      : `距${d.holiday.name}还有 ${d.holiday.daysAway} 天`)
    : '';
  const budgetChip = d.budget > 0
    ? chip('预算', `${fmtMoney(d.cost.cost)} / ${fmtMoney(d.budget)}（剩 ${fmtMoney(Math.max(0, d.budget - d.cost.cost))}）`)
    : '';

  const usageRow = d.usage
    ? `
    <div class="section">今日用量</div>
    <div class="grid4">
      ${cell('总 token', fmtTok(d.usage.totalTokens))}
      ${cell('输入', fmtTok(d.usage.promptTokens))}
      ${cell('输出', fmtTok(d.usage.completionTokens))}
      ${cell('运行次数', String(d.usage.runs))}
    </div>
    <div class="barline">
      <div class="clabel">缓存命中率</div>
      <div class="bar"><div class="fill" style="width:${Math.max(2, Math.min(100, d.cacheRate ?? 0)).toFixed(1)}%"></div></div>
      <div class="barpct">${d.cacheRate == null ? '—' : d.cacheRate.toFixed(1) + '%'}</div>
    </div>`
    : `
    <div class="section">今日用量</div>
    <div class="grid1">${cell('今日用量', '暂无数据')}</div>`;

  const chips = [budgetChip, peakChip, rateChip, logChip, holidayChip].filter(Boolean).join('');

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
  * { margin:0; padding:0; box-sizing:border-box; }
  html,body { background:#0e1014; }
  body {
    width:${s(720)}px;
    font-family:"Microsoft YaHei","PingFang SC","Segoe UI",sans-serif;
    -webkit-font-smoothing:antialiased;
  }
  .card {
    width:${s(720)}px;
    background:#14171d;
    border:1px solid #262b35;
    border-radius:${s(16)}px;
    padding:${s(26)}px ${s(26)}px ${s(20)}px;
  }
  .head { display:flex; align-items:center; justify-content:space-between; margin-bottom:${s(20)}px; }
  .title { display:flex; align-items:center; gap:${s(10)}px; }
  .dot { width:${s(10)}px; height:${s(10)}px; border-radius:50%; background:#3dd68c; }
  .h1 { color:#e8eaee; font-size:${s(19)}px; font-weight:600; letter-spacing:${s(0.5)}px; }
  .badge { color:#8b93a1; font-size:${s(13)}px; }
  .section { color:#6f7887; font-size:${s(12.5)}px; margin:${s(18)}px 0 ${s(9)}px; }
  .grid2 { display:grid; grid-template-columns:1fr 1fr; gap:${s(10)}px; }
  .grid4 { display:grid; grid-template-columns:repeat(4,1fr); gap:${s(10)}px; }
  .grid3 { display:grid; grid-template-columns:repeat(3,1fr); gap:${s(10)}px; }
  .grid1 { display:grid; grid-template-columns:1fr; gap:${s(10)}px; }
  .cell { background:#1b1f27; border:1px solid #262b35; border-radius:${s(12)}px; padding:${s(14)}px ${s(16)}px; }
  .clabel { color:#7f8896; font-size:${s(12.5)}px; margin-bottom:${s(7)}px; }
  .cvalue { color:#eef0f4; font-size:${s(21)}px; font-weight:600; line-height:1.25;
            overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .csub { color:#6f7887; font-size:${s(12)}px; margin-top:${s(5)}px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .barline { display:flex; align-items:center; gap:${s(12)}px; background:#1b1f27; border:1px solid #262b35;
             border-radius:${s(12)}px; padding:${s(12)}px ${s(16)}px; margin-top:${s(10)}px; }
  .barline .clabel { margin:0; white-space:nowrap; }
  .bar { flex:1; height:${s(8)}px; background:#262b35; border-radius:${s(4)}px; overflow:hidden; }
  .fill { height:100%; background:#4c8dff; border-radius:${s(4)}px; }
  .barpct { color:#c6ccd6; font-size:${s(13)}px; min-width:${s(48)}px; text-align:right; }
  .chips { display:flex; flex-direction:column; gap:${s(8)}px; margin-top:${s(18)}px; }
  .chip { display:flex; align-items:baseline; gap:${s(12)}px; background:#1b1f27; border:1px solid #262b35;
          border-radius:${s(10)}px; padding:${s(10)}px ${s(14)}px; }
  .chip .k { color:#7f8896; font-size:${s(12.5)}px; white-space:nowrap; }
  .chip .v { color:#c6ccd6; font-size:${s(13)}px; line-height:1.5; }
  .foot { margin-top:${s(18)}px; color:#4d5563; font-size:${s(11.5)}px; text-align:center; }
</style></head>
<body><div class="card">
  <div class="head">
    <div class="title"><div class="dot"></div><div class="h1">QQ-agent 状态</div></div>
    <div class="badge">在线${d.tierNow ? ' · ' + esc(d.tierNow) : ''}</div>
  </div>

  <div class="section">模型</div>
  <div class="grid2">
    ${cell('当前模型', d.modelName || d.model, d.modelRenamed ? d.model : '')}
    ${cell('渠道 / 计费档', `${d.vendorName || '—'}${d.tierNow ? ' · ' + d.tierNow : ''}`, d.vendor || '')}
  </div>

  ${usageRow}

  <div class="section">成本与活动</div>
  <div class="grid3">
    ${cell('今日花费', fmtMoney(d.cost.cost) + (d.costExact ? '' : '（约）'))}
    ${cell('今日会话', d.cost.sessions + ' 次')}
    ${cell(d.runtime.uptimeMs == null ? '运行状态' : '已运行',
      d.runtime.uptimeMs == null ? '未知' : fmtDur(d.runtime.uptimeMs))}
  </div>

  ${chips ? `<div class="chips">${chips}</div>` : ''}
  <div class="foot">QQ-agent 0.4 · ${new Date().toLocaleString('zh-CN', { hour12: false })}</div>
</div></body></html>`;

  function chip(k, v) {
    return `<div class="chip"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`;
  }
}

function fmtWait(ms) {
  const v = Math.round(Number(ms) || 0);
  return v >= 1000 ? (v / 1000).toFixed(1) + 's' : v + 'ms';
}

// ── Electron 离屏截图 ────────────────────────────────────────────────────
const CARD_W = 720;
const RENDER_TIMEOUT_MS = 8000;

let rendering = false; // 同一时刻只渲染一张（防并发截图抢资源）

/**
 * 把数据渲染成 PNG Buffer。
 * 纯净 Node 里 import('electron') 拿到的是字符串（二进制路径），不是 API —— 返回 null。
 * @returns {Promise<Buffer|null>}
 */
export async function renderCardPng(data) {
  let electron = null;
  try {
    const mod = await import('electron');
    electron = mod?.default ?? mod;
  } catch {
    return null;
  }
  if (!electron || typeof electron.BrowserWindow !== 'function') return null;

  if (rendering) return null;
  rendering = true;
  let win = null;
  let tmpHtml = null;
  try {
    win = new electron.BrowserWindow({
      show: false,
      skipTaskbar: true,
      frame: false,
      useContentSize: true,
      webPreferences: {
        offscreen: true,
        backgroundThrottling: false,
        // ⚠️ 必须关掉渲染进程沙箱：沙箱渲染进程加载本地 file:// 会被直接杀掉
        //（实测 "Renderer process killed" → loadFile ERR_FAILED (-2)）。
        // 内容是本插件自己生成的 HTML，无用户输入，关沙箱无风险。
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false
      }
    });
    // ⚠️ 不用 data: URL —— HTML 有 8KB+，实测 loadURL('data:...') 会报 ERR_FAILED (-2)。
    // 写临时文件再 loadFile，最稳（用完即删）。
    const tmpHtml = path.join(os.tmpdir(), 'qq-agent-status-card.html');
    fs.writeFileSync(tmpHtml, buildCardHtml(data));
    try {
      await win.loadFile(tmpHtml);
    } catch (e) {
      throw new Error(`加载面板 HTML 失败：${e?.message ?? e}`);
    }

    // 等首帧绘制（offscreen 窗口会发 paint 事件），再量内容高度、按实际高度重设窗口
    await new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      win.webContents.once('paint', finish);
      setTimeout(finish, 400); // 兜底：个别环境 paint 事件可能晚到/不发
    });
    const h = await win.webContents.executeJavaScript('document.documentElement.scrollHeight');
    win.setContentSize(CARD_W * 2, Math.max(200, Number(h) || 1000));
    await new Promise((r) => setTimeout(r, 80));

    const img = await win.webContents.capturePage();
    const png = img.toPNG();
    if (!png || png.length < 1000) throw new Error('截图为空');
    return png;
  } finally {
    try { if (win) win.destroy(); } catch { /* 已销毁 */ }
    try { if (tmpHtml) fs.unlinkSync(tmpHtml); } catch { /* 删不掉就算了 */ }
    rendering = false;
  }
}

/** PNG 落地到 DATA_DIR（发送失败时也能人工捞图排查）。 */
function saveCardPng(png) {
  const file = path.join(DATA_DIR, 'status-card.png');
  try { fs.writeFileSync(file, png); return file; } catch { return null; }
}

// ═══════════════════════════════════════════════════════════════════════
// 工具注册
// ═══════════════════════════════════════════════════════════════════════

export function setup(api) {
  log = (...a) => api.log(...a);
  apiRef = api;
  log(`AI状态查询已加载（${BUILD_TAG}）`);

  api.registerTool({
    id: 'get_ai_status',
    name: '查看AI状态',
    description:
      '查询机器人当前状态，并把一张**状态面板图**（深色卡片：模型、今日 token 用量、缓存命中率、'
      + '今日花费（¥）、今日会话、运行时长、峰谷时段、日志告警、节日倒计时）**直接发送到当前会话**，'
      + '图片由本工具自己发出，不需要再调用发送工具。'
      + '用户问「/状态」「AI状态」「今天用了多少」「花了多少钱」「烧了多少钱」「运行多久了」'
      + '「快到什么节了」时调用。',
    category: 'system',
    icon: '📊',
    parameters: {
      type: 'object',
      properties: {
        format: {
          type: 'string',
          description: '可选：image（默认，发面板图）或 text（发 6 行文字卡）。用户明确说要文字时才传 text。'
        }
      }
    },

    async execute(ctx, args) {
      const d = collectData();

      // ── 面板图路径：有发送上下文就优先发图 ────────────────────────────
      if ((args?.format ?? 'image') !== 'text' && ctx?.sender?.sendImage && ctx?.chatKey) {
        try {
          const png = await renderCardPng(d);
          if (png) {
            const file = saveCardPng(png);
            await ctx.sender.sendImage(
              ctx.chatKey,
              { file: file || undefined, dataUrl: 'base64://' + png.toString('base64') },
              { note: 'AI状态面板' }
            );
            try {
              ctx.session?.sent?.push({
                type: 'image',
                text: '[图片:AI状态面板]',
                at: new Date().toLocaleTimeString('zh-CN', { hour12: false })
              });
              ctx.emit?.('session-update', ctx.session?.id);
            } catch { /* 上报失败不影响已发出的图 */ }

            const brief = textCard(d).split('\n').slice(0, 3).join('；');
            return {
              content:
                `状态面板图已直接发送到当前会话（${brief}）。`
                + '注意：你看不到图片内容，不要向用户描述或复述面板细节，也不要再调用发图或发送工具；'
                + '最多补一句简短的收尾话即可。'
            };
          }
        } catch (e) {
          log(`渲染状态面板失败，回退文本卡：${e?.message ?? e}`);
        }
      }

      // ── 回退：文本卡 ─────────────────────────────────────────────────
      const text = textCard(d);
      return {
        content: text
          + '\n（提示：面板图渲染不可用，这条是文字卡。必须把上面的内容**原样作为一条消息**发送：'
          + 'messages 传单个字符串（保留换行），严禁传数组、严禁拆成多条、严禁改写内容。）'
      };
    }
  });
}

// 给测试用的出口
export const internals = {
  collectData, textCard, peakInfo, nextTierChange, fmtTok, fmtMoney, fmtDur, fmtSize, fmtWait,
  prettyModel, prettyVendor, VENDOR_ALIAS, MODEL_ALIAS
};

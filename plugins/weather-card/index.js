/**
 * weather-card —— 天气播报
 *
 * 查天气回一张深色卡片图：一行一个地区（图标、天气、当前温度、体感、湿度、
 * 风力、明日温差），风格与 ai-status 状态面板一致。
 * 数据源 wttr.in（免密钥、中文地名直查）；可设每天定时自动播报到指定群。
 *
 * 渲染走 Electron 离屏截图（与 ai-status 同一套验证过的管线），
 * 失败自动回退文字版。数据按地区缓存，不频繁打 wttr.in。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getConfig, DATA_DIR } from '../../src/config.js';
import { escapeCqText } from '../../src/util.js';
// ⚠️ 热重载坑（2026-09-21 实测）：plugin-loader 只给插件**入口**加时间戳
//   （import(`${entryUrl}?t=${Date.now()}`)），入口里静态 `import './sources.js'` 不带时间戳，
//   于是**命中 Node 的 ESM 模块缓存** —— 改了 sources.js，热重载日志照样报"成功"，
//   跑的却还是进程首次加载的那一版（当时表现为：代码已改成专属 Host，请求仍打废弃域名 404）。
//   改成动态 import + 时间戳就能绕过，且不用动核心 src/。
const SRC = await import(`./sources.js?t=${Date.now()}`);
const { getSource, describe, codeToCn, textToCn } = SRC;

// 老名字继续对外给（internals.codeToCn 已有测试/外部引用习惯）
export { codeToCn };

const BUILD_TAG = 'v1.6.0-air';
const CARD_W = 720;
const STATE_FILE = path.join(DATA_DIR, 'weather-state.json');

let api = null;
let fetchRef = null;
let timer = null;
let rendering = false;

const st = () => api?.config?.() || {};
const enabled = () => st().enabled !== false;

/* ── 天气数据获取（带内存缓存） ─────────────────────────────── */
const cache = new Map(); // `${source}::${region}` -> { at, day, data }
let warnedInsecure = false;

export function parseRegions(input) {
  // 控制台的设置框是单行输入打不了回车，所以分隔符放宽：换行 / 逗号（中英）/ 顿号 / 分号（中英）都认。
  // 空格故意不切开，保护「New York」「杭州 西湖」这类带空格的完整地名。
  const SEP = /\r?\n|[,，、;；]+/;
  const fromSetting = String(st().regions ?? '北京')
    .split(SEP).map((s) => s.trim()).filter(Boolean);
  const arg = String(input ?? '').trim();
  const list = (arg ? arg.split(SEP) : fromSetting)
    .map((s) => s.trim()).filter(Boolean).slice(0, 6);
  return [...new Set(list)];
}

/**
 * 每日请求闸门。和风 2025-04-01 起取消免费订阅改按量计费——超 5 万次/月**照常返回数据、
 * 按 ¥0.0007/次 计费，且不拦截**，所以钱包没钱时这道闸门是唯一的硬保护。
 * `dailyRequestLimit` = 0 表示不限。跨日自动清零；缓存命中不计数。
 * @returns {{limit:number, used:number}} 超额时直接抛错
 */
export function checkDailyQuota(cfg) {
  const limit = Number(cfg?.dailyRequestLimit) || 0;
  const s = readState();
  const used = s.reqDate === localDay() ? Number(s.reqCount) || 0 : 0;
  if (limit > 0 && used >= limit) {
    throw new Error(`今日天气请求已达上限（${used}/${limit} 次），为控制按量计费已停止请求 —— 明天 0 点自动恢复，或在插件设置里调高上限`);
  }
  return { limit, used };
}

export async function fetchWeather(region) {
  const now = Date.now();
  const cfg = st();
  const src = getSource(cfg.source);
  const keepMs = Math.max(2, Number(cfg.cacheMinutes) || 15) * 60000;
  // 缓存键带数据源：换数据源后旧数据必须立刻失效，否则"改了设置没变化"最难排查
  const key = `${src.id}::${region}`;
  const hit = cache.get(key);
  // ⚠️ 跨日必须失效：weather[0]/weather[1] 是「今天/明天」，昨天的缓存命中会让卡片
  //    上的「今天 N~M°」实际是昨天的（渲染日期取的是 new Date()，会显示成新的一天）。
  //    缓存键只带 region 不带日期 = 每天 cacheMinutes 长度的一段错位窗口。
  // ⚠️ 额外一条失效条件：两个开关都关时取的那份缓存里**根本没有多日数据**（当时压根没请求），
  //    照常复用就会"开了设置、卡片上还是没有"，且要等 cacheMinutes 才自愈 —— 极像 bug。
  //    所以只要现在需要多日数据、而缓存那份标明没取过，就当没命中重新拉一次。
  const needDays = cfg.forecast !== false || cfg.todayRange !== false;
  const staleForDays = needDays && hit?.data?.daysRequested === false;
  if (hit && hit.day === localDay() && now - hit.at < keepMs && !staleForDays) {
    return { ...applyDayPrefs([hit.data], cfg)[0], cached: true };
  }

  const { limit } = checkDailyQuota(cfg);

  const d = await src.fetch(region, cfg, fetchRef);
  if (d?.temp == null) throw new Error(`${src.label} 没返回温度字段（检查地区名或字段映射）`);

  const { _insecure, _requests, ...safe } = d;
  if (limit > 0 && Number(_requests) > 0) {
    const s = readState();
    const usedToday = s.reqDate === localDay() ? Number(s.reqCount) || 0 : 0;
    writeState({ reqDate: localDay(), reqCount: usedToday + Number(_requests) });
  }
  // 只提示一次：30 秒一次的播报循环会把同一句话刷满日志
  if (_insecure && !warnedInsecure) {
    warnedInsecure = true;
    api?.warn?.('天气自建接口用的是 http://，密钥会明文过网 —— 能换 https 就换');
  }

  // 缓存里存**裁剪前**的完整数据（带 daysRequested 标记），这样来回切开关不用重新请求；
  // 对外返回时才按当前开关裁剪。
  const data = { ...safe, source: src.id, fetchedAt: now, cached: false };
  cache.set(key, { at: now, day: localDay(), data });
  return applyDayPrefs([data], cfg)[0];
}

const hhmm = (ts) => {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** 温度区间文案："18~29°" / 只有最高就 "29°" / 都没有就空串（绝不渲染 null）。 */
const rangeText = (lo, hi) => {
  const has = (v) => v != null && v !== '';
  return has(hi) ? (has(lo) ? `${lo}~${hi}°` : `${hi}°`) : '';
};

/** 文字 → emoji（多日 / 逐小时没有天气码，只能按文字归类）。 */
const iconOfText = (s) => (textToCn(s)?.icon || '🌡️');

/**
 * 逐小时数据的时间间隔（小时）。
 * wttr.in 和 OpenWeatherMap 免费档只有 3 小时粒度 —— 图上写"逐小时"就是撒谎，
 * 所以按真实间隔标注，跨过午夜时差值会变负，+24 补回来。
 */
function hourStepOf(hours) {
  if (!Array.isArray(hours) || hours.length < 2) return 1;
  const mins = (s) => {
    const [h, m] = String(s).split(':').map(Number);
    return (Number(h) || 0) * 60 + (Number(m) || 0);
  };
  let d = mins(hours[1].time) - mins(hours[0].time);
  if (d <= 0) d += 24 * 60;
  return Math.max(1, Math.round(d / 60));
}

/** 卡片里要不要画逐小时条。地区多了卡片会高得离谱，默认只在 ≤3 个地区时画。 */
const shouldShowHours = (rows, opt) => opt?.showHours ?? (rows.length <= 3);

/**
 * 生活指数按「宜 / 不宜」分两组。
 *
 * 判定只看 category 里的字样：「极适宜 / 适宜 / 较适宜」进宜组，「较不宜 / 不宜」进不宜组。
 * 顺序按数据源给的（和风是按 type 排的：运动→洗车→钓鱼→旅游→晾晒），稳定且可预期。
 * @returns {{ok: object[], no: object[]}}
 */
export function splitIndices(list) {
  const arr = Array.isArray(list) ? list : [];
  const ok = [];
  const no = [];
  for (const x of arr) {
    const cat = String(x?.cat ?? '');
    if (!x?.name) continue;
    // 先判"不宜"：「较不宜」里也带"适宜"两字，反着判会把不宜的运动归到宜组
    if (/不宜/.test(cat)) no.push(x);
    else if (/适宜/.test(cat)) ok.push(x);
  }
  return { ok, no };
}

const cut = (s, n) => {
  const t = String(s ?? '').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

/**
 * 一行「宜 X·Y ／ 不宜 Z」文案。两组都空就返回空串（渲染端整段跳过，不画空行）。
 * @param {object} opt.why 给模型看的摘要要开：在不宜那组后面附上第一条的原因，
 *   否则用户追问「为什么不宜洗车」时模型只能编。
 */
export function indexLine(r, { max = 5, why = false } = {}) {
  const { ok, no } = splitIndices(r?.indices);
  const parts = [];
  if (ok.length) parts.push(`宜 ${ok.slice(0, max).map((x) => x.name).join('·')}`);
  if (no.length) {
    const reason = why && no[0]?.text ? `（${cut(no[0].text, 18)}）` : '';
    parts.push(`不宜 ${no.slice(0, max).map((x) => x.name).join('·')}${reason}`);
  }
  return parts.join(why ? '，' : '　');
}

/**
 * 一行「空气 优，AQI 44，PM2.5 8」文案（给模型看的摘要用）。
 * 没有空气质量数据就返回空串，调用方据此整段跳过。
 */
export function airLine(r) {
  const a = r?.air;
  if (!a || a.aqi == null) return '';
  // 非中国标准必须带标准名（香港的 AQHI=5 跟内地 AQI=44 不是一个量级）
  const unit = (a.isCn === false && a.standard) ? a.standard : 'AQI';
  const parts = [`空气 ${a.category || '—'}，${unit} ${a.aqi}`];
  if (a.pm25 != null) parts.push(`PM2.5 ${a.pm25}`);
  if (a.primary) parts.push(`首要污染物 ${a.primary}`);
  return parts.join('，');
}

/**
 * 按「今日温度区间 / 未来三天」两个开关裁剪取到的数据。
 *
 * 为什么要事后裁剪而不是让数据源只返回需要的：wttr / OpenWeather / 自建接口
 * 一次请求就把多天全带回来了，本来就免费，没必要为了开关少显示而多花一次请求。
 * 只有和风是多花请求的（见 sources.js 的 needDays），那边已经在取数时省了。
 *
 * 四种组合的呈现：
 *   今天 + 未来 → 三格小条（今天/明天/后天）
 *   只要未来   → 两格小条（明天/后天）
 *   只要今天   → 地区名下面一行「今天 18~29°」（一格小条太占地方，单行更自然）
 *   都不要     → 只留实况（当前温度、体感、湿度、风、气压、日落）
 *
 * @param {object[]} rows 数据源原始结果
 * @param {object} cfg 插件设置（todayRange / forecast）
 */
export function applyDayPrefs(rows, cfg = {}) {
  const wantToday = cfg.todayRange !== false;
  const wantForecast = cfg.forecast !== false;
  // 「今天」用 label 判定而不是下标：数据源返回的 days 不一定从今天开始
  // （逐小时跨日、自建接口少给一天都可能），写死 days[0] 会把明天当成今天裁掉。
  const isToday = (d) => d?.label === '今天';
  return rows.map((r) => {
    const all = (r?.days || []).filter((d) => d && d.label);
    // 只开「今日温度区间」时故意让 days 为空：走地区名下面那行「今天 N~M°」，
    // 比单独一格小条好看，也不会跟三格模式的排版打架。
    const days = (wantToday && wantForecast)
      ? all
      : wantForecast ? all.filter((d) => !isToday(d)) : [];
    return {
      ...r,
      days,
      todayMin: wantToday ? r?.todayMin : null,
      todayMax: wantToday ? r?.todayMax : null,
      tomorrowMin: wantForecast ? r?.tomorrowMin : null,
      tomorrowMax: wantForecast ? r?.tomorrowMax : null,
      tomorrowWet: wantForecast ? r?.tomorrowWet : null
    };
  });
}

/* ── 卡片 HTML（纯函数，可在纯 Node 单测） ───────────────────── */
  const THEMES = {
  dark: {
    pageBg: '#0e1014', cardBg: '#14171d', border: '#262b35',
    rowBg: '#1b1f27', title: '#e8eaee', badge: '#8b93a1', section: '#6f7887',
    label: '#7f8896', value: '#eef0f4', sub: '#6f7887', accent: '#4c8dff',
    warm: '#f0a35e', cool: '#6fc3ff', ok: '#79cf8e', no: '#e8917d'
  },
  light: {
    pageBg: '#eef1f5', cardBg: '#ffffff', border: '#dfe4ec',
    rowBg: '#f5f7fa', title: '#1c2430', badge: '#6a7484', section: '#8b94a4',
    label: '#6a7484', value: '#171e28', sub: '#8b94a4', accent: '#2f6fe0',
    warm: '#d97a2b', cool: '#2b8fd9', ok: '#2f7d4a', no: '#c0392b'
  }
};

/**
 * AQI 等级配色（和风 level 1-6 = 优/良/轻度污染/中度污染/重度污染/严重污染）。
 * 深浅两套各配一份：绿色在深色卡上要提亮、在白卡上要压暗，否则总有一边看不清。
 */
const AIR_COLORS = {
  dark: ['#5ed48f', '#e9c95e', '#f19a4d', '#ea6350', '#bb5c96', '#ad4d4d'],
  light: ['#2b9c58', '#9c7a00', '#c96a19', '#c9372a', '#8d3d78', '#8a3030']
};
const airColor = (level, theme) => {
  const i = Math.min(6, Math.max(1, Number(level) || 1)) - 1;
  return (AIR_COLORS[theme === 'light' ? 'light' : 'dark'])[i];
};

export function buildWeatherHtml(rows, { scale = 2, theme = 'dark', showHours } = {}) {
  const t = THEMES[theme] || THEMES.dark;
  const s = (n) => n * scale;
  const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const now = new Date();
  const dateStr = `${now.getMonth() + 1} 月 ${now.getDate()} 日`;
  const week = ['日', '一', '二', '三', '四', '五', '六'][now.getDay()];
  const tempColor = (v) => (v >= 30 ? t.warm : v <= 5 ? t.cool : t.accent);
  // 卡片上要显示数据取到的时刻，否则「今天几度」到底是几点的数据，用户无从判断
  const latestAt = rows.reduce((m, r) => Math.max(m, Number(r?.fetchedAt) || 0), 0);
  // 取出现最多的数据源，而不是 rows[0] —— 万一某行走了别的源（或缓存来自旧源），
  // 底部署名就会张冠李戴，而署名正是用来判断"这数据可不可信"的
  const tally = new Map();
  for (const r of rows) tally.set(r?.source || 'wttr', (tally.get(r?.source || 'wttr') || 0) + 1);
  const topSrc = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'wttr';
  const srcLabel = rows.length ? getSource(topSrc).label.replace(/\s*（.*?）\s*/g, '') : '天气服务';

  // 自建接口只填 temp 是合法用法（映射里只有 temp 必填），其余字段会是 null。
  // 不守卫的话卡片上直接渲染出「体感 null° · 湿度 null% · 风 null km/h」。
  const has = (v) => v != null && v !== '';
  const range = rangeText;
  const withHours = shouldShowHours(rows, { showHours });

  const rowHtml = rows.map((r) => {
    const w = describe(r);
    const tmr = range(r.tomorrowMin, r.tomorrowMax)
      ? `明天 ${range(r.tomorrowMin, r.tomorrowMax)}${r.tomorrowWet ? ' · 有降水 ☔' : ''}` : '';
    // 数据源实际解析到的地点跟查询名不一样就标出来 —— wttr.in 对省份名会飘到随机
    // 小地方（实测「宁夏」→日本 Shiobaru），不标出来的话用户以为查的就是宁夏。
    const resolved = r.resolved && r.resolved !== r.region ? `（${r.resolved}）` : '';
    // 有三天数据就走三格小条，rsub 那行「明天 …」就省了（不然同一信息重复两遍）
    const ds = (r.days || []).filter((d) => d && d.label);
    const today = !ds.length && range(r.todayMin, r.todayMax) ? `今天 ${range(r.todayMin, r.todayMax)}` : '';
    const stats = [
      has(r.feels) ? `体感 ${r.feels}°` : '',
      has(r.humidity) ? `湿度 ${r.humidity}%` : ''
    ].filter(Boolean).join(' · ');
    // 第二行：风向 / 气压 / 日落。都是可选字段（自建接口可能只映射 temp），
    // 没有就不渲染这一行，绝不出现 null。
    const stats2 = [
      // 有风向就带上（"西南风 14 km/h"），没有风向只写风速
      has(r.wind) ? `${has(r.windDir) ? `${r.windDir} ` : ''}${r.wind} km/h` : (has(r.windDir) ? r.windDir : ''),
      has(r.pressure) ? `${r.pressure} hPa` : '',
      has(r.sunset) ? `日落 ${r.sunset}` : ''
    ].filter(Boolean).join(' · ');
    const daysHtml = ds.length ? `
      <div class="rdays">${ds.slice(0, 3).map((d) => `
        <div class="dcell">
          <div class="dl">${esc(d.label)}</div>
          <div class="di">${esc(iconOfText(d.text))}</div>
          <div class="dt">${esc(range(d.min, d.max))}${d.wet ? ' ☔' : ''}</div>
        </div>`).join('')}</div>` : '';
    const hs = (r.hours || []).filter((h) => h && h.time && h.temp != null);
    const step = hourStepOf(hs);
    const hoursHtml = (withHours && hs.length >= 2) ? `
  <div class="rhours">
    <div class="hcap">${step === 1 ? '逐小时' : `每 ${step} 小时`} · 未来 ${(hs.length - 1) * step} 小时</div>
    <div class="hrow">${hs.map((h) => `
      <div class="hcell">
        <div class="ht">${esc(h.time)}</div>
        <div class="hi">${esc(iconOfText(h.text))}</div>
        <div class="hp">${esc(h.temp)}°</div>
      </div>`).join('')}</div>
  </div>` : '';
    // 生活指数：一行「宜 X·Y　不宜 Z」，两组都空就不画这一行（绝不画空行）
    const { ok, no } = splitIndices(r.indices);
    const idxHtml = (ok.length || no.length) ? `
      <div class="ridx">${
        (ok.length ? `<span class="iok">宜 ${esc(ok.slice(0, 5).map((x) => x.name).join('·'))}</span>` : '')
        + (no.length ? `<span class="ino">不宜 ${esc(no.slice(0, 5).map((x) => x.name).join('·'))}</span>` : '')
      }</div>` : '';
    // 空气质量：一行「空气 优 · AQI 44 · PM2.5 8」。没有就整段跳过（不画空行）。
    // ⚠️ 非中国标准（如香港的 AQHI (HK)=5「中」）必须把标准名标出来 —— 数字量级
    //    跟内地 0-500 完全不同，不标注会被误读成"香港空气比北京好十倍"。
    const a = r.air;
    const airHtml = (a && a.aqi != null) ? `
      <div class="rair">
        <span class="alevel" style="color:${airColor(a.level, theme)}">空气 ${esc(a.category || '—')}</span>
        <span class="anum">${a.isCn === false && a.standard ? esc(a.standard) : 'AQI'} ${esc(a.aqi)}</span>
        ${a.pm25 != null ? `<span class="anum">PM2.5 ${esc(a.pm25)}</span>` : ''}
        ${a.primary ? `<span class="anum">首要 ${esc(a.primary)}</span>` : ''}
      </div>` : '';
    return `
  <div class="row">
    <div class="ric">${esc(w.icon)}</div>
    <div class="rmain">
      <div class="rname">${esc(r.region)}${esc(resolved)}</div>
      <div class="rcond">${esc(w.cn)}${today ? ` · ${today}` : ''}</div>
      ${daysHtml || `<div class="rsub">${esc(tmr || ' ')}</div>`}
      ${airHtml}
      ${idxHtml}
    </div>
    <div class="rstats">
      ${has(r.temp) ? `<div class="rtemp" style="color:${tempColor(r.temp)}">${esc(r.temp)}°</div>` : ''}
      ${stats ? `<div class="rstat">${esc(stats)}</div>` : ''}
      ${stats2 ? `<div class="rstat">${esc(stats2)}</div>` : ''}
    </div>
  </div>${hoursHtml}`;
  }).join('');

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
  * { margin:0; padding:0; box-sizing:border-box; }
  /* overflow:hidden 双保险：内容万一比窗口高 1px，也不许出滚动条（滚动条本身就是一条浅色边） */
  html { overflow:hidden; }
  html,body { background:${t.pageBg}; }
  body { width:${s(CARD_W)}px; font-family:"Microsoft YaHei","PingFang SC","Segoe UI",sans-serif; -webkit-font-smoothing:antialiased; }
  .card { width:${s(CARD_W)}px; background:${t.cardBg}; border:1px solid ${t.border};
          border-radius:${s(16)}px; padding:${s(24)}px ${s(24)}px ${s(18)}px; }
  .head { display:flex; align-items:center; justify-content:space-between; margin-bottom:${s(16)}px; }
  .h1 { color:${t.title}; font-size:${s(19)}px; font-weight:600; }
  .badge { color:${t.badge}; font-size:${s(13)}px; }
  .row { display:flex; align-items:center; gap:${s(14)}px; background:${t.rowBg};
         border:1px solid ${t.border}; border-radius:${s(12)}px;
         padding:${s(14)}px ${s(16)}px; margin-bottom:${s(10)}px; }
  .ric { font-size:${s(34)}px; width:${s(44)}px; text-align:center; flex:none; }
  .rmain { flex:1; min-width:0; }
  .rname { color:${t.title}; font-size:${s(17)}px; font-weight:600; }
  .rcond { color:${t.label}; font-size:${s(13)}px; margin-top:${s(4)}px; }
  .rsub { color:${t.sub}; font-size:${s(12)}px; margin-top:${s(2)}px; min-height:${s(15)}px; }
  /* 生活指数：宜/不宜一行，两组颜色区分（绿=宜、红=不宜） */
  .ridx { display:flex; gap:${s(12)}px; margin-top:${s(4)}px; font-size:${s(11.5)}px; flex-wrap:wrap; }
  .iok { color:${t.ok}; }
  .ino { color:${t.no}; }
  /* 空气质量一行：等级带颜色（按 AQI 等级），其余数值弱化 */
  .rair { display:flex; gap:${s(10)}px; margin-top:${s(4)}px; font-size:${s(11.5)}px;
          flex-wrap:wrap; align-items:baseline; }
  .alevel { font-weight:600; }
  .anum { color:${t.sub}; }
  /* 未来三天：三格小条，嵌在行内（背景用 cardBg，在 rowBg 上呈凹陷感） */
  .rdays { display:flex; gap:${s(6)}px; margin-top:${s(8)}px; }
  .dcell { flex:1; background:${t.cardBg}; border:1px solid ${t.border}; border-radius:${s(8)}px;
           padding:${s(5)}px 0 ${s(4)}px; text-align:center; }
  .dl { color:${t.label}; font-size:${s(10.5)}px; }
  .di { font-size:${s(16)}px; line-height:1.35; }
  .dt { color:${t.value}; font-size:${s(11)}px; }
  /* 逐小时：贴在行下面的一条，负 margin 让它与上面的行连成一组 */
  .rhours { background:${t.rowBg}; border:1px solid ${t.border}; border-radius:${s(12)}px;
            padding:${s(8)}px ${s(8)}px ${s(6)}px; margin:${s(-4)}px 0 ${s(10)}px; }
  .hcap { color:${t.sub}; font-size:${s(10)}px; margin-bottom:${s(4)}px; }
  .hrow { display:flex; }
  .hcell { flex:1; text-align:center; min-width:0; }
  .ht { color:${t.sub}; font-size:${s(9.5)}px; }
  .hi { font-size:${s(14)}px; line-height:1.4; }
  .hp { color:${t.value}; font-size:${s(10.5)}px; }
  .rstats { text-align:right; flex:none; }
  .rtemp { font-size:${s(30)}px; font-weight:700; line-height:1; }
  .rstat { color:${t.label}; font-size:${s(11.5)}px; margin-top:${s(6)}px; }
  .foot { margin-top:${s(6)}px; color:${t.sub}; font-size:${s(11)}px; text-align:center; }
</style></head>
<body>
<div class="card">
  <div class="head"><div class="h1">🌤️ 今日天气</div><div class="badge">${esc(dateStr)} · 周${esc(week)}</div></div>
  ${rowHtml}
  <div class="foot">${esc(srcLabel)}${latestAt ? ` · 更新于 ${esc(hhmm(latestAt))}` : ''} · 每 ${Math.max(2, Number(st()?.cacheMinutes) || 15)} 分钟刷新</div>
</div>
</body></html>`;
}

/* ── 渲染 PNG（Electron 离屏，与 ai-status 同管线） ──────────── */
export async function renderPng(rows, { theme = 'dark' } = {}) {
  const t = THEMES[theme] || THEMES.dark;
  let electron = null;
  try {
    const mod = await import('electron');
    electron = mod?.default ?? mod;
  } catch { return null; }
  if (!electron || typeof electron.BrowserWindow !== 'function') return null;
  if (rendering) return null;
  rendering = true;
  let win = null;
  try {
    win = new electron.BrowserWindow({
      show: false, skipTaskbar: true, frame: false, useContentSize: true,
      // ⚠️ 必须设窗口背景色：scrollHeight 是整数，实际渲染高度可能带亚像素（比如 667.4），
      //    窗口按 667 设就差一点点，右/下会露出一条 1~2px 的白线（Electron 默认窗口背景是白色）。
      //    实测 QQ 发出去的天气卡右/下各有 2px 白线，就是这个成因。跟卡片底色一致后，
      //    就算露出也看不出来。
      backgroundColor: t.pageBg,
      webPreferences: { offscreen: true, backgroundThrottling: false, sandbox: false, contextIsolation: true, nodeIntegration: false }
    });
    const tmpHtml = path.join(os.tmpdir(), 'qq-agent-weather-card.html');
    fs.writeFileSync(tmpHtml, buildWeatherHtml(rows, { theme }));
    await win.loadFile(tmpHtml);
    await new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      win.webContents.once('paint', finish);
      setTimeout(finish, 400);
    });
    const h = await win.webContents.executeJavaScript('document.documentElement.scrollHeight');
    win.setContentSize(CARD_W * 2, Math.max(200, Number(h) || 800));
    await new Promise((r) => setTimeout(r, 80));
    const img = await win.webContents.capturePage();
    const png = img.toPNG();
    if (!png || png.length < 1000) throw new Error('截图为空');
    return png;
  } catch (e) {
    api?.log?.(`天气卡渲染失败：${e?.message ?? e}`);
    return null;
  } finally {
    try { win?.destroy?.(); } catch { /* 忽略 */ }
    rendering = false;
  }
}

/* ── 文字版兜底 ─────────────────────────────────────────────── */
export function textCard(rows) {
  const latestAt = rows.reduce((m, r) => Math.max(m, Number(r?.fetchedAt) || 0), 0);
  const lines = [`🌤️ 天气 · ${new Date().getMonth() + 1}月${new Date().getDate()}日${latestAt ? ` · 更新于 ${hhmm(latestAt)}` : ''}`];
  for (const r of rows) {
    const w = describe(r);
    const ds = (r.days || []).filter((d) => d && d.label);
    const parts = [];
    // 有三天数据就不重复写今天/明天（否则同一信息出现两遍，还占 token）
    if (!ds.length) {
      if (r.todayMax != null) parts.push(`今天 ${r.todayMin != null ? `${r.todayMin}~` : ''}${r.todayMax}°`);
      if (r.tomorrowMax != null) parts.push(`明天 ${r.tomorrowMin != null ? `${r.tomorrowMin}~` : ''}${r.tomorrowMax}°${r.tomorrowWet ? '有降水 ☔' : ''}`);
    }
    const resolved = r.resolved && r.resolved !== r.region ? `（数据源解析为 ${r.resolved}）` : '';
    // null 守卫同上：缺字段就整段不写，而不是渲染成「体感 null°」
    const temp = r.temp != null ? ` ${r.temp}°` : '';
    const feels = r.feels != null ? `（体感 ${r.feels}°）` : '';
    // 风向 / 气压 / 日落：有才写，不要凑出「null hPa」
    const extras = [
      r.wind != null ? `${r.windDir ? `${r.windDir} ` : ''}${r.wind} km/h` : (r.windDir || ''),
      r.pressure != null ? `气压 ${r.pressure} hPa` : '',
      r.sunset ? `日落 ${r.sunset}` : ''
    ].filter(Boolean).join('，');
    const idx = indexLine(r, { why: true });
    const air = airLine(r);
    lines.push(`${w.icon} ${r.region}${resolved} ${w.cn}${temp}${feels}`
      + (parts.length ? `，${parts.join('，')}` : '')
      + (extras ? `，${extras}` : '')
      // 空气质量放在生活指数前面：带数字（AQI/PM2.5），比"宜/不宜"更像硬数据
      + (air ? `，${air}` : '')
      + (idx ? `，${idx}` : ''));
    // 未来三天
    if (ds.length) {
      lines.push(`　未来三天：${ds.map((d) =>
        `${d.label} ${rangeText(d.min, d.max)}${d.wet ? '☔' : ''}${d.text ? ` ${d.text}` : ''}`).join(' / ')}`);
    }
    // 逐小时：最多 6 个点，够回答「下午会不会下雨 / 几点最热」
    const hs = (r.hours || []).filter((h) => h && h.time && h.temp != null).slice(0, 6);
    if (hs.length >= 2) {
      const step = hourStepOf(hs);
      lines.push(`　${step === 1 ? '逐小时' : `每${step}小时`}：${hs.map((h) => `${h.time} ${h.temp}°${h.text ? ` ${h.text}` : ''}`).join(' → ')}`);
    }
  }
  return lines.join('\n');
}

/**
 * 一行地区的文字摘要（给模型看的）。
 * 只写"当前几度什么天"是不够的：模型看不到卡片图，用户追问「后天呢」「下午会不会下雨」
 * 时它只能瞎编。所以这里把未来三天和逐小时要点也带上。
 */
function briefOf(r) {
  const ds = (r.days || []).filter((d) => d && d.label);
  const hs = (r.hours || []).filter((h) => h && h.time && h.temp != null).slice(0, 6);
  const days = ds.length
    ? `，未来三天 ${ds.map((d) => `${d.label} ${rangeText(d.min, d.max)}${d.wet ? '☔' : ''}`).join(' / ')}` : '';
  const hours = hs.length >= 2
    ? `，${hourStepOf(hs) === 1 ? '逐小时' : `每${hourStepOf(hs)}小时`} ${hs.map((h) => `${h.time} ${h.temp}°`).join(' → ')}` : '';
  const idx = indexLine(r, { why: true });
  const air = airLine(r);
  return `${r.region} ${r.temp != null ? r.temp + '°' : ''}${describe(r).cn}${days}${hours}`
    + `${air ? `，${air}` : ''}${idx ? `，${idx}` : ''}`;
}

/* ── OneBot 发送 ─────────────────────────────────────────────── */
async function onebotSendImage(kind, id, pngBase64) {
  const cfg = getConfig()?.snowluma || {};
  const base = String(cfg.httpUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '');
  const token = String(cfg.httpAccessToken || cfg.accessToken || '');
  const res = await fetchRef(`${base}/${kind === 'private' ? 'send_private_msg' : 'send_group_msg'}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(kind === 'private'
      ? { user_id: Number(id), message: [{ type: 'image', data: { file: 'base64://' + pngBase64 } }] }
      : { group_id: Number(id), message: [{ type: 'image', data: { file: 'base64://' + pngBase64 } }] }),
    signal: AbortSignal.timeout(90000)
  });
  if (!res.ok) throw new Error(`OneBot HTTP ${res.status}`);
}

/* ── 主动播报 ────────────────────────────────────────────────── */
function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return {}; }
}
/** 增量写：整体覆盖会把别的字段抹掉（当前只有本插件用这个文件，但那不该靠运气）。 */
function writeState(patch) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify({ ...readState(), ...patch }, null, 1));
  } catch { /* 状态写不进就算了，最坏多播一次 */ }
}

const localDay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** 解析播报目标群号（分隔符同地区列表）。注意：数组 filter 里传正则会直接抛 TypeError，必须用 test 回调。 */
function parseGroupIds() {
  return String(st().broadcastTargets ?? '')
    .split(/\r?\n|[,，、;；\s]+/).map((s) => s.trim()).filter((s) => /^\d{5,}$/.test(s));
}

/** 检查是否到了每日播报时间。返回 {due, regions, targets} 或 null。 */
/** 播报时间：支持多个（逗号/分号/空格分隔），如 "09:30,12:30,21:30"。非法项跳过。 */
export function parseBroadcastTimes() {
  return String(st().broadcastTime ?? '')
    .split(/[,，、;；\s]+/)
    .map((s) => s.trim())
    // 必须卡范围：^\d{1,2}:\d{2}$ 会把 "25:99" 也认成合法时间
    .filter((s) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(s))
    // 规范化成 HH:MM：去重键要跟用户写法无关，否则 "9:30" 和 "09:30" 会被当成两个点
    .map((s) => {
      const [h, m] = s.split(':');
      return `${String(Number(h)).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    });
}

/**
 * 当天已播报过的时间点集合。
 * 兼容旧格式：早期 sentBroadcast 存的是单个字符串（如 "09:30"），现在是数组。
 */
function sentTimesToday(state) {
  const raw = state?.day === localDay() ? state.sentBroadcast : null;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return new Set(list.filter((t) => typeof t === 'string' && t));
}

export function broadcastDue() {
  // ⚠️ 曾经只认单个 "09:30"：正则 ^\d{1,2}:\d{2}$ 让 "09:30,12:30" 整串不匹配，
  //    填了多个时间反而一次都不播（且看不出原因）。现在拆成多个时间点逐个判定。
  const times = parseBroadcastTimes();
  const targets = parseGroupIds();
  if (!times.length || !targets.length) return null;
  const state = readState();
  const done = sentTimesToday(state);
  const now = new Date();
  for (const t of times) {
    if (done.has(t)) continue; // 这个点今天发过了
    const [h, m] = t.split(':').map(Number);
    if (now.getHours() !== h || now.getMinutes() < m) continue;
    return { due: true, targets, timeKey: t };
  }
  return null;
}

export async function runBroadcast({ force = false } = {}) {
  const info = force ? { targets: parseGroupIds(), timeKey: 'manual' } : broadcastDue();
  if (!info) return { action: 'no' };
  const regions = parseRegions('');
  const rows = [];
  for (const r of regions) {
    try { rows.push(await fetchWeather(r)); } catch (e) { api?.warn?.(`播报取 ${r} 天气失败：${e.message}`); }
  }
  if (!rows.length) return { action: 'fetch-failed' };
  const png = await renderPng(rows, { theme: readTheme() });
  for (const gid of info.targets) {
    try {
      if (png) await onebotSendImage('group', gid, png.toString('base64'));
      else {
        // 文字兜底（复用 escapeCqText 需走 OneBot）
        const cfg = getConfig()?.snowluma || {};
        const base = String(cfg.httpUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '');
        const token = String(cfg.httpAccessToken || cfg.accessToken || '');
        const res = await fetchRef(`${base}/send_group_msg`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ group_id: Number(gid), message: [{ type: 'text', data: { text: escapeCqText(textCard(rows)) } }] }),
          signal: AbortSignal.timeout(90000)
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      }
      api?.log?.(`天气播报已发 → 群 ${gid}`);
    } catch (e) { api?.error?.(`天气播报到群 ${gid} 失败：${e.message}`); }
  }
  // ⚠️ 手动播报（force）绝不能写 sentBroadcast：去重键被洗掉的话，在播报时间的
  //    那一小时里会每 30 秒重复播报一次，直到该小时结束。
  const done = sentTimesToday(readState());
  if (info.timeKey && info.timeKey !== 'manual') done.add(info.timeKey);
  writeState(info.timeKey === 'manual'
    ? { lastAt: Date.now(), lastManualAt: Date.now() }
    : { day: localDay(), sentBroadcast: [...done].sort(), lastAt: Date.now() });
  return { action: 'sent', groups: info.targets.length, regions: rows.length };
}

const readTheme = () => (st().theme === 'light' ? 'light' : 'dark');

/* ── 工具 ──────────────────────────────────────────────────── */
function toolWeather() {
  return {
    id: 'get_weather_card',
    name: '查天气',
    description:
      '查天气并发一张天气卡图片**直接发送到当前会话**（一行一个地区：图标、当前温度、体感、湿度、风向风力、气压、日落；并按设置带上今日温度区间、未来三天、逐小时走势、空气质量、今日宜/不宜），不需要再调用发送工具。'
      + '用户点名了地区（如「上海天气」「北京和杭州的天气」）就传 region（多个用逗号分隔）；没点名就不传，用默认地区列表。'
      + '用户问「\\天气」「今天天气怎么样」「多少度」「明天/后天会下雨吗」「下午几点最热」「明天穿什么」时调用。'
      + '返回结果里带未来三天和逐小时摘要，可以直接据此回答未来几天和当天逐时的问题；摘要里没有的别编。',
    parameters: {
      type: 'object',
      properties: {
        region: { type: 'string', description: '地区名，支持中文地名（北京、上海、杭州西湖）。多个用逗号分隔。不传 = 用插件设置的地区列表。' }
      }
    },
    async execute(ctx, args) {
      const regions = parseRegions(args?.region);
      if (!regions.length) return { content: '没配地区列表，也不知道要查哪里。让用户直接说地名（如「北京天气」）' };
      const rows = [];
      const failed = [];
      for (const r of regions) {
        try { rows.push(await fetchWeather(r)); } catch (e) { failed.push(`${r}（${e.message}）`); }
      }
      if (!rows.length) return { content: '天气服务暂时连不上：' + failed.join('；') + '。请稍后再试，并如实告诉用户' };

      // 图片优先：走会话发送器（和 ai-status 同一路径）
      if (ctx?.sender?.sendImage && ctx?.chatKey) {
        const png = await renderPng(rows, { theme: readTheme() });
        if (png) {
          try {
            await ctx.sender.sendImage(
              ctx.chatKey,
              { dataUrl: 'base64://' + png.toString('base64') },
              { note: '天气卡' }
            );
            return {
              // ⚠️ 必须用 describe() 而不是 codeToCn(r.code)：openweather / qweather /
              //    自建接口没有天气码（code 恒为 null），codeToCn(null) 会当成 113「晴」——
              //    大雨天的摘要里写着「晴」，而卡片图是对的，两边打架。
              // ⚠️ content 里必须带上未来三天/逐小时摘要：模型**看不见图片**，
              //    用户追问「后天热不热」「几点最热」时只能靠这段文本回答。
              content: `天气卡已发出：${rows.map(briefOf).join('；')}`
                + (failed.length ? `；没查到的：${failed.join('、')}` : ''),
              _cardSent: true
            };
          } catch (e) { api?.log?.(`天气卡发送失败，回退文字：${e.message}`); }
        }
      }
      // 文字兜底：整条发（调用方约定 send_message 单条整发）
      return {
        content: textCard(rows) + (failed.length ? `\n没查到的：${failed.join('、')}` : ''),
        _textCard: true
      };
    }
  };
}

/* ── 生命周期 ──────────────────────────────────────────────── */
export function setup(a) {
  api = a;
  fetchRef = a.fetch; // 清单已声明 web_fetch
  a.registerTool(toolWeather());
  const src = getSource(st().source);
  // ⚠️ setup 跑在 skillManager.register() **之前**，而 api.config() 读的是注册表，
  //    所以首次加载时 st() 还是空 → 下面这行会打印 manifest 默认值（wttr / 北京 / 未开）。
  //    这不是配置丢了，运行时查询时配置已经就位。不注明的话极易误判成"配置没生效"。
  const pending = Object.keys(st()).length === 0;
  a.log(`天气播报已加载（${BUILD_TAG}${pending
    ? '，设置将在注册完成后生效（此时读到的是默认值，不是配置丢失）'
    : `，数据源：${src.label}，地区：${parseRegions('').join('/')}，播报 ${String(st().broadcastTime || '未开')}`}）`);
}

export function activate() {
  if (!enabled() || !fetchRef) return;
  timer = setInterval(() => { runBroadcast().catch(() => {}); }, 30 * 1000);
  timer.unref?.();
}

export function deactivate() {
  if (timer) { clearInterval(timer); timer = null; }
}

/* ── 状态面板上报 ──────────────────────────────────────────── */
export const providers = {
  'status.weather-card': () => {
    if (!enabled()) return null;
    const regions = parseRegions('');
    const state = readState();
    const last = state.lastAt ? new Date(state.lastAt) : null;
    return {
      icon: '🌤️',
      title: '天气播报',
      priority: 65,
      lines: [
        ['数据源', getSource(st().source).label.replace(/\s*（.*?）\s*/g, '')],
        ['地区', regions.length + ' 个'],
        ['每日播报', String(st().broadcastTime || '').trim() || '未设置'],
        ...(last ? [['上次播报', `${String(last.getHours()).padStart(2, '0')}:${String(last.getMinutes()).padStart(2, '0')}`]] : [])
      ]
    };
  }
};

// 给测试用的出口
export const internals = {
  codeToCn, describe, getSource, parseRegions, parseGroupIds, parseBroadcastTimes, fetchWeather,
  buildWeatherHtml, textCard, broadcastDue, runBroadcast, readState, writeState,
  checkDailyQuota, applyDayPrefs, splitIndices, indexLine, airLine
};

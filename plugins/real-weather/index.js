// 真实天气（2026-11-06）
//
// 为什么要它：`ui/world-sky.js` 的天气是**按江南气候的月份概率随机模拟**的 —— 冬天雨雪概率高、
// 夏天多雷阵雨，温度按季节和时段算。看着像真的，但不是真的，而且同一天里也不会跟窗外对得上。
// 这个插件每小时拉一次真实天气，写进 `data/real-weather.json`；
// `her-world` 的 `weatherInfo()` 优先读它，于是她的描述、小屋页的天气条都用真实数据。
//
// 数据源：wttr.in（免费、不要 key）。它只返回英文天气词 + 摄氏度，所以这里做一次
// 英文 → 中文的映射，映射结果必须能被 `world-sky.js` 的 `parseText()` 认出来
// （雪 / 雷|暴雨 / 雨 / 雾|霾 / 阴 / 云 / 晴，顺序也照它）。
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../../src/config.js';

const FILE = path.join(DATA_DIR, 'real-weather.json');
const DEFAULT_CITY = 'Shanghai';          // 和 ui/world-sky.js 的 LAT=31.23 对齐
const REFRESH_MS = 60 * 60 * 1000;        // 每小时一次
const STALE_MS = 6 * 60 * 60 * 1000;      // 超过这么久没更新，her-world 会退回模拟

let log = console.log;
let timer = null;
let current = null;
let city = DEFAULT_CITY;

// 顺序很重要：先雪（"patchy snow" 里也有 snow），再雷/暴雨，再雨，再雾/霾，再阴，再云，最后晴。
// 否则 "Partly cloudy" 会先被 cloud 吃掉（这个没问题），但 "Light snow" 被 rain 匹配到就错了。
const ZH = [
  [/blizzard|heavy snow|moderate snow|light snow|patchy snow|snow/i, '雪'],
  [/thunder|thundery/i, '雷阵雨'],
  [/torrential|heavy rain/i, '大雨'],
  [/moderate rain/i, '中雨'],
  [/light rain|patchy rain|drizzle|rain shower|light drizzle/i, '小雨'],
  [/rain/i, '雨'],
  [/freezing|sleet/i, '雨夹雪'],
  [/fog|mist/i, '雾'],
  [/haze|smoke|smoky/i, '霾'],
  [/overcast/i, '阴'],
  [/cloud|partly/i, '多云'],
  [/sunny|clear/i, '晴']
];

function zhOf(desc) {
  const s = String(desc || '');
  for (const [re, zh] of ZH) if (re.test(s)) return zh;
  return '';
}

async function pull() {
  try {
    const res = await fetch(`https://wttr.in/${encodeURIComponent(city)}?format=j1`, {
      signal: AbortSignal.timeout(15000),
      headers: { 'user-agent': 'qq-agent/real-weather' }
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const d = await res.json();
    const c = d?.current_condition?.[0];
    if (!c) throw new Error('返回里没有 current_condition');
    const desc = c.weatherDesc?.[0]?.value || '';
    const zh = zhOf(desc);
    const temp = Number(c.temp_C);
    if (!zh) throw new Error(`天气词认不出来："${desc}"`);
    if (!Number.isFinite(temp)) throw new Error('温度不是数字：' + c.temp_C);
    current = {
      text: `${zh} ${temp}°`,
      kind: zh,
      temp,
      feels: Number.isFinite(Number(c.FeelsLikeC)) ? Number(c.FeelsLikeC) : temp,
      humidity: Number.isFinite(Number(c.humidity)) ? Number(c.humidity) : null,
      desc,                     // 原始英文，排障用
      city,
      at: Date.now(),
      src: 'wttr.in'
    };
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(FILE, JSON.stringify(current, null, 1));
    } catch (e) { log(`[real-weather] 写文件失败：${e.message}`); }
    log(`[real-weather] ${current.text}（体感 ${current.feels}°，湿度 ${current.humidity ?? '?'}%）← ${desc}`);
    return current;
  } catch (e) {
    // 拉不到就保留上一次的，不打扰对话
    log(`[real-weather] 拉取失败：${e.message}${current ? '（沿用上一次 ' + current.text + '）' : ''}`);
    return null;
  }
}

export function setup(api) {
  log = api?.log || console.log;
  try {
    // 2026-11-11：api.config() 返回的就是本插件自己的设置，原来多套了一层 .skills['real-weather']，
    // 读到的恒为空 → settings.city 从未生效（一直是默认城市）。
    const s = api?.config?.() || {};
    if (s.city) city = String(s.city).trim() || DEFAULT_CITY;
  } catch { /* 读不到配置就用默认城市 */ }
  try {
    const cached = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (cached && cached.text) current = cached;
  } catch { current = null; }
  pull();
  timer = setInterval(pull, REFRESH_MS);
  timer.unref?.();
  log(`[real-weather] setup 完成：${city}，每小时拉一次${current ? '，当前 ' + current.text : ''}`);
}

export function deactivate() {
  if (timer) { clearInterval(timer); timer = null; }
}

// 给别的插件（her-world 的 weatherInfo）直接拿当前值，省得各自读文件
export const providers = {
  'weather.real': () => current,
  'weather.real.refresh': () => pull(),
  'weather.real.staleMs': () => STALE_MS
};

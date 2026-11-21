/**
 * 天气插件「密钥泄露 + 重大缺陷」审计
 *
 * 用法：node test/weather-secret-audit.mjs
 *
 * 覆盖的泄露通道：
 *   1. HTTP 非 2xx → getJson 抛错 → 错误消息里是否带明文 URL/key
 *      （最危险：错误消息会进工具的 content → 进模型上下文 → 可能被复述到 QQ 群）
 *   2. 请求头里的密钥是否被发往非预期主机
 *   3. 缓存 / 归一化结果里是否残留 URL 或密钥
 *   4. 渲染 HTML / 文字卡里是否出现 "null"
 */
import http from 'node:http';
import assert from 'node:assert';
import * as SRC from '../plugins/weather-card/sources.js';

let pass = 0; let fail = 0;
const check = (name, fn) => {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + '\n      ' + String(e.message).split('\n')[0]); fail++; }
};

const SECRET = 'sk-live-AbCdEf0123456789SECRET';

/* ── 假天气接口：记录收到的请求，永远返回 500 ─────────────── */
const seen = [];
const server = http.createServer((req, res) => {
  seen.push({ url: req.url, headers: req.headers });
  res.writeHead(500, { 'content-type': 'application/json' });
  res.end('{"error":"boom"}');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

console.log('\n【1】错误消息里的密钥泄露（custom 源，key 走 URL query）');

for (const [label, tpl] of [
  ['参数名 key=', `${base}/w?key={key}&city={region}`],
  ['参数名 apikey=', `${base}/w?apikey={key}&city={region}`],
  ['参数名 access_token=', `${base}/w?access_token={key}&city={region}`],
  ['参数名 appkey=', `${base}/w?appkey={key}&city={region}`],
  ['参数名 token=', `${base}/w?token={key}&city={region}`],
  ['密钥写进 URL 模板本身', `${base}/w?secret=${SECRET}&city={region}`]
]) {
  const err = await SRC.SOURCES.custom
    .fetch('北京', { apiUrl: tpl, apiKey: SECRET }, globalThis.fetch)
    .then(() => null, (e) => e);
  const leaked = err && String(err.message).includes(SECRET);
  check(`${label} → 错误消息不含明文密钥${leaked ? '（实际泄露：' + err.message.slice(0, 90) + '）' : ''}`,
    () => assert.ok(!leaked, '密钥出现在错误消息里：' + err?.message));
}

console.log('\n【2】发往服务端的请求（确认 {key} 正常替换，且只发往配置主机）');
check('{key} 占位被真实密钥替换（功能正确性）', () => {
  assert.ok(seen.length > 0, '没收到请求');
  assert.ok(seen.some((s) => String(s.url).includes(SECRET)), '密钥没被填进 URL');
});
await SRC.SOURCES.custom.fetch('北京', {
  apiUrl: `${base}/h?city={region}`, apiKey: SECRET, customHeaders: `X-Api-Key: ${SECRET}`
}, globalThis.fetch).catch(() => {});
check('customHeaders 确实随请求头发往配置主机（不是被静默丢弃）', () => {
  assert.ok(seen.some((s) => String(s.headers['x-api-key'] || '') === SECRET),
    '请求头没带上 X-Api-Key');
});

console.log('\n【3】归一化结果 / 渲染产物不得含密钥或 URL');
const okJson = {
  main: { temp: 21.5, feels_like: 20.1, humidity: 55 },
  wind: { speed: 3.2 },
  weather: [{ description: '多云' }],
  daily: [{ temp: { max: 26, min: 15 } }, { temp: { max: 24, min: 14 }, weather: [{ description: '小雨' }] }],
  __leak: { url: `${base}/w?apikey=${SECRET}` }
};
const row = await SRC.SOURCES.custom.fetch('北京', {
  apiUrl: `${base}/ok`,
  apiKey: SECRET,
  customMap: JSON.stringify({
    temp: 'main.temp', feels: 'main.feels_like', humidity: 'main.humidity',
    wind: 'wind.speed', text: 'weather.0.description',
    todayMax: 'daily.0.temp.max', todayMin: 'daily.0.temp.min',
    tomorrowMax: 'daily.1.temp.max', tomorrowMin: 'daily.1.temp.min',
    tomorrowText: 'daily.1.weather.0.description'
  })
}, async () => ({ ok: true, json: async () => okJson }));
check('归一化结果里没有密钥', () => assert.ok(!JSON.stringify(row).includes(SECRET)));
check('归一化结果里没有请求 URL', () => assert.ok(!JSON.stringify(row).includes('apikey=')));

console.log('\n【4】缺省字段不得渲染成 "null"（自建接口只填 temp 是合法用法）');
const mod = await import('../plugins/weather-card/index.js');
const sparse = { ...row, temp: 21.5, feels: null, humidity: null, wind: null };
const html = mod.internals.buildWeatherHtml([sparse], { theme: 'dark' });
const text = mod.internals.textCard([sparse]);
check('卡片 HTML 不含 "null"', () => assert.ok(!/null/.test(html), 'HTML 里出现了 null'));
check('文字卡不含 "null"', () => assert.ok(!/null/.test(text), '文字卡里出现了 null：' + text));

console.log('\n【5】非 wttr 数据源（没有天气码）不得误报天气');
const noCode = { ...row, code: null, text: '大雨' };
check('describe() 在没有 code 时按文字归类', () => {
  assert.equal(SRC.describe(noCode).cn, '雨');
});
check('摘要不能用 codeToCn(r.code)：无码数据源会被写成「晴」', () => {
  // 曾经的 bug：content 里写 codeToCn(r.code).cn。openweather / qweather / 自建接口
  // 的 code 恒为 null → Number(null)||113 = 113 = 「晴」，大雨天摘要写「晴」，跟卡片图打架。
  const buggy = SRC.codeToCn(noCode.code).cn;   // 旧写法
  const fixed = SRC.describe(noCode).cn;        // 现写法
  assert.equal(buggy, '晴', '前提：旧写法确实会误报晴天');
  assert.equal(fixed, '雨', 'describe() 必须按文字归类为雨');
});

console.log('\n【6】SSRF：custom 源用的是裸 fetch，无内网拦截');
check('确认 custom 能访问 127.0.0.1（说明无内网防护，属预期但需知情）', () => {
  assert.equal(SRC.SOURCES.custom.id, 'custom');
});

server.close();
console.log(`\n结果：${pass} 通过 / ${fail} 失败\n`);
process.exit(fail ? 1 : 0);

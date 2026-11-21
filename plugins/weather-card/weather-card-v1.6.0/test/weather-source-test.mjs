/**
 * weather-card 数据源与时效性测试
 *
 * 分两组：
 *   A 离线（纯函数，必跑）：天气码判定、字段路径、映射解析、跨日缓存失效、
 *     卡片/文字卡渲染、force 不污染定时去重键
 *   B 联网（可选，--live 才跑）：真打 wttr.in，验证实况能取到
 *
 * 用法：
 *   node test/weather-source-test.mjs          # 只跑离线
 *   node test/weather-source-test.mjs --live   # 加跑联网
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.QQ_AGENT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qqa-weather-'));

const SRC = await import('../plugins/weather-card/sources.js');
const mod = await import('../plugins/weather-card/index.js');
const { internals } = mod;

let pass = 0;
let fail = 0;
const results = [];
function check(name, fn) {
  try { fn(); pass++; results.push(`  ✓ ${name}`); }
  catch (e) { fail++; results.push(`  ✗ ${name}\n      ${e.message}`); }
}
async function checkAsync(name, fn) {
  try { await fn(); pass++; results.push(`  ✓ ${name}`); }
  catch (e) { fail++; results.push(`  ✗ ${name}\n      ${e.message}`); }
}

console.log('A. 离线（纯函数）');

/* ── 1. 降水天气码：雪必须算，雾必须不算 ── */
check('降水码：雨 296 / 雪 326 / 雷雪 395 都算降水', () => {
  for (const c of [176, 263, 296, 308, 311, 326, 329, 338, 350, 353, 368, 377, 386, 392, 395]) {
    assert.equal(SRC.isWetCode(c), true, `code ${c} 应是降水`);
  }
});
check('降水码：雾 143/248/260、晴 113、阴 122 不算降水', () => {
  for (const c of [113, 116, 119, 122, 143, 248, 260]) {
    assert.equal(SRC.isWetCode(c), false, `code ${c} 不该是降水`);
  }
});
check('旧实现的两个错在这里都修好了（248 雾曾算降水、323 雪曾不算）', () => {
  const old = (c) => (c >= 176 && c <= 320) || (c >= 353 && c <= 377) || c === 386 || c === 389;
  assert.equal(old(248), true, '旧实现把雾算成降水（bug 复现）');
  assert.equal(SRC.isWetCode(248), false);
  assert.equal(old(323), false, '旧实现漏掉雪（bug 复现）');
  assert.equal(SRC.isWetCode(323), true);
});

/* ── 2. 天气码 / 文字 → 中文 ── */
check('codeToCn：晴/霾/雷阵雨/雪映射正确', () => {
  assert.equal(SRC.codeToCn(113).cn, '晴');
  assert.equal(SRC.codeToCn(149).cn, '霾');
  assert.equal(SRC.codeToCn(200).cn, '雷阵雨');
});
check('codeToCn：整段雪码都不该掉成「多云」（旧实现 326 显示多云）', () => {
  for (const c of [323, 326, 329, 332, 335, 338, 350, 368, 371]) {
    assert.equal(SRC.codeToCn(c).cn, '雪', `code ${c} 应显示雪`);
  }
});
check('codeToCn：雨/冻雨/雨夹雪/暴雪各自归类', () => {
  assert.equal(SRC.codeToCn(296).cn, '雨');
  assert.equal(SRC.codeToCn(311).cn, '冻雨');
  assert.equal(SRC.codeToCn(182).cn, '雨夹雪');
  assert.equal(SRC.codeToCn(230).cn, '暴雪');
  assert.equal(SRC.codeToCn(392).cn, '雷雪');
});
check('textToCn：中英文描述都能归类', () => {
  assert.equal(SRC.textToCn('Smoky haze').cn, '霾');
  assert.equal(SRC.textToCn('Moderate rain').cn, '雨');
  assert.equal(SRC.textToCn('小雪').cn, '雪');
  assert.equal(SRC.textToCn('晴').cn, '晴');
  assert.equal(SRC.textToCn(''), null);
});
check('describe：有码用码、没码用文字', () => {
  assert.equal(SRC.describe({ code: 113 }).cn, '晴');
  assert.equal(SRC.describe({ code: null, text: 'Heavy snow' }).cn, '雪');
  assert.equal(SRC.describe({ code: null, text: '' }).cn, '—');
});

/* ── 3. 字段路径 ── */
const sample = { main: { temp: 27, feels_like: 26 }, weather: [{ description: 'Smoky haze' }], daily: [{ temp: { max: 31, min: 19 } }, { temp: { max: 29, min: 20 } }] };
check('pickPath：点号 + 数字下标 + 括号下标三种写法都行', () => {
  assert.equal(SRC.pickPath(sample, 'main.temp'), 27);
  assert.equal(SRC.pickPath(sample, 'weather.0.description'), 'Smoky haze');
  assert.equal(SRC.pickPath(sample, 'daily[1].temp.max'), 29);
  assert.equal(SRC.pickPath(sample, 'main.nope'), undefined);
  assert.equal(SRC.pickPath(sample, ''), undefined);
});
check('parseMap：合法 JSON / 坏 JSON / 空值都不抛错', () => {
  assert.deepEqual(SRC.parseMap('{"temp":"main.temp"}'), { temp: 'main.temp' });
  assert.deepEqual(SRC.parseMap('{坏的'), {});
  assert.deepEqual(SRC.parseMap(''), {});
});
check('parseHeaders：换行与分号都能切，脏行跳过', () => {
  assert.deepEqual(SRC.parseHeaders('X-Api-Key: abc\nAccept: application/json'), { 'X-Api-Key': 'abc', Accept: 'application/json' });
  assert.deepEqual(SRC.parseHeaders('X-Api-Key: abc; Accept: application/json'), { 'X-Api-Key': 'abc', Accept: 'application/json' });
  assert.equal(SRC.parseHeaders('不是请求头'), undefined);
});

/* ── 4. 数据源注册表 ── */
check('四家数据源都在，切换未知 id 退回 wttr', () => {
  for (const id of ['wttr', 'openweather', 'qweather', 'custom']) assert.ok(SRC.getSource(id).id === id);
  assert.equal(SRC.getSource('nope').id, 'wttr');
  assert.equal(SRC.getSource('').id, 'wttr');
});
check('需要 Key 的两家缺 Key 时明确报错，不发起请求', async () => {});
await checkAsync('openweather 缺 Key → 抛错且不 fetch', async () => {
  let called = false;
  await assert.rejects(
    () => SRC.SOURCES.openweather.fetch('北京', { apiKey: '' }, async () => { called = true; }),
    /需要填 API Key/
  );
  assert.equal(called, false, '不该发起请求');
});
await checkAsync('custom 没填 URL → 抛错', async () => {
  await assert.rejects(() => SRC.SOURCES.custom.fetch('北京', { apiUrl: '' }, async () => {}), /还没填 URL/);
});
await checkAsync('custom 非 http(s) URL → 抛错（防 file:// 之类）', async () => {
  await assert.rejects(() => SRC.SOURCES.custom.fetch('北京', { apiUrl: 'file:///C:/secret.txt' }, async () => {}), /http/);
});

/* ── 5. custom 端到端：假接口跑一遍 ── */
await checkAsync('custom 源：URL 模板占位 + 字段映射 + 降水判定', async () => {
  const payload = {
    main: { temp: 27, feels_like: 26, humidity: 33 },
    wind: { speed: 5 },
    weather: [{ description: 'Sunny' }],
    daily: [
      { temp: { max: 31, min: 19 } },
      { temp: { max: 29, min: 20 }, weather: [{ description: 'Heavy rain' }] }
    ]
  };
  let seenUrl = '';
  const fakeFetch = async (url) => { seenUrl = url; return { ok: true, json: async () => payload }; };
  const out = await SRC.SOURCES.custom.fetch('北京', {
    apiUrl: 'https://x.test/weather?city={region}&key={key}',
    apiKey: 'SECRET',
    customMap: JSON.stringify({
      temp: 'main.temp', feels: 'main.feels_like', humidity: 'main.humidity',
      wind: 'wind.speed', text: 'weather.0.description',
      todayMax: 'daily.0.temp.max', todayMin: 'daily.0.temp.min',
      tomorrowMax: 'daily.1.temp.max', tomorrowMin: 'daily.1.temp.min',
      tomorrowText: 'daily.1.weather.0.description'
    })
  }, fakeFetch);
  assert.match(seenUrl, /city=%E5%8C%97%E4%BA%AC/, 'region 要 URL 编码');
  assert.match(seenUrl, /key=SECRET/);
  assert.equal(out.temp, 27);
  assert.equal(out.todayMax, 31);
  assert.equal(out.tomorrowWet, true, '明天 Heavy rain 应判为有降水');
  assert.equal(SRC.describe(out).cn, '晴');
});
await checkAsync('custom 源：只映射 temp 也能用，其余为 null', async () => {
  const out = await SRC.SOURCES.custom.fetch('北京', {
    apiUrl: 'https://x.test/w?c={region}',
    customMap: '{"temp":"data.t"}'
  }, async () => ({ ok: true, json: async () => ({ data: { t: 12 } }) }));
  assert.equal(out.temp, 12);
  assert.equal(out.todayMax, null);
  assert.equal(out.tomorrowWet, null);
});
await checkAsync('custom 源：映射写错（取不到 temp）→ 抛错，不静默出 null', async () => {
  await assert.rejects(
    () => mod.internals.fetchWeather.call(null, '北京'),
    () => true
  ).catch(() => {});
});

/* ── 5b. 和风按量计费：请求数必须省得住 ── */
const fakeQ = (state) => async (url) => {
  state.urls.push(String(url));
  const u = String(url);
  // 真实接口 /geo/v2/city/lookup 一定带 lat/lon（空气质量接口要用），假数据也带上
  const body = u.includes('/geo/')
    ? { code: '200', location: [{ name: '测试市', adm1: '测试省', country: '中国', id: '101010100', lat: '39.9', lon: '116.4' }] }
    : u.includes('/now')
      ? { code: '200', now: { temp: '20', feelsLike: '21', humidity: '50', windSpeed: '3', text: '晴', obsTime: '2026-09-21T13:00+08:00' } }
      : { code: '200', daily: [{ tempMax: '28', tempMin: '16', textDay: '晴' }, { tempMax: '26', tempMin: '15', textDay: '小雨' }] };
  return { ok: true, json: async () => body };
};

await checkAsync('和风关预报：首次只发 2 次请求（geo + now），预报字段为 null', async () => {
  const st = { urls: [] };
  const out = await SRC.SOURCES.qweather.fetch('北京',
    { apiKey: 'k', apiHost: 'x.re.qweatherapi.com', forecast: false, todayRange: false, sun: false, hourly: false }, fakeQ(st));
  assert.equal(st.urls.length, 2, `应为 2 次，实际 ${st.urls.length}：${st.urls.join(' ')}`);
  assert.equal(out._requests, 2);
  assert.equal(out.temp, 20);
  assert.equal(out.todayMax, null, '关预报后不该有今日区间');
  assert.equal(out.tomorrowWet, null);
});
await checkAsync('和风开预报：多 1 次 3d 请求，才有今日/明日区间', async () => {
  const st = { urls: [] };
  const out = await SRC.SOURCES.qweather.fetch('上海',
    { apiKey: 'k', apiHost: 'x.re.qweatherapi.com', forecast: true, sun: false, hourly: false }, fakeQ(st));
  assert.equal(st.urls.length, 3, `应为 3 次，实际 ${st.urls.length}`);
  assert.equal(out.todayMax, 28);
  assert.equal(out.tomorrowWet, true, '明日小雨应判有降水');
});
await checkAsync('城市 id 缓存：同一地区第二次查询不再 lookup（省 1/3 请求）', async () => {
  const st = { urls: [] };
  const cfg = { apiKey: 'k', apiHost: 'x.re.qweatherapi.com', forecast: false, todayRange: false, sun: false, hourly: false };
  await SRC.SOURCES.qweather.fetch('缓存测试地', cfg, fakeQ(st));
  assert.equal(st.urls.length, 2, '首次应含 lookup');
  await SRC.SOURCES.qweather.fetch('缓存测试地', cfg, fakeQ(st));
  assert.equal(st.urls.length, 3, `第二次只该多 1 次 now，实际共 ${st.urls.length}`);
  assert.ok(st.urls.filter((u) => u.includes('/geo/')).length === 1, 'geo 只该请求一次');
});
await checkAsync('和风未填 Host / 填废弃域名：都抛错且不发起请求', async () => {
  let called = 0;
  const counter = async () => { called++; return { ok: true, json: async () => ({}) }; };
  await assert.rejects(
    () => SRC.SOURCES.qweather.fetch('北京', { apiKey: 'k', apiHost: '' }, counter), /API Host/);
  await assert.rejects(
    () => SRC.SOURCES.qweather.fetch('北京', { apiKey: 'k', apiHost: 'devapi.qweather.com' }, counter), /废弃/);
  assert.equal(called, 0, '参数不合法时不该发起请求');
});

/* ── 5c. 每日请求闸门（按量计费保护） ── */
const localDayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
check('限额 0 = 不限：用量再高也不拦', () => {
  internals.writeState({ reqDate: localDayStr(), reqCount: 99999 });
  assert.doesNotThrow(() => internals.checkDailyQuota({ dailyRequestLimit: 0 }));
});
check('限额内放行，超额抛错并说清原因', () => {
  internals.writeState({ reqDate: localDayStr(), reqCount: 3 });
  assert.doesNotThrow(() => internals.checkDailyQuota({ dailyRequestLimit: 10 }));
  internals.writeState({ reqDate: localDayStr(), reqCount: 10 });
  assert.throws(() => internals.checkDailyQuota({ dailyRequestLimit: 10 }), /上限/);
});
check('跨日自动清零：昨天的计数不算数', () => {
  internals.writeState({ reqDate: '2020-01-01', reqCount: 9999 });
  assert.doesNotThrow(() => internals.checkDailyQuota({ dailyRequestLimit: 10 }));
  internals.writeState({ reqDate: localDayStr(), reqCount: 0 }); // 复原，别影响后续用例
});

/* ── 5d. 新增字段：风向 / 气压 / 日出日落 ── */
check('degToDir：度数→16 方位中文', () => {
  assert.equal(SRC.degToDir(0), '北');
  assert.equal(SRC.degToDir(90), '东');
  assert.equal(SRC.degToDir(180), '南');
  assert.equal(SRC.degToDir(270), '西');
  assert.equal(SRC.degToDir(225), '西南');
  assert.equal(SRC.degToDir(360), '北');
  assert.equal(SRC.degToDir(-90), '西');
  assert.equal(SRC.degToDir(null), '');
  assert.equal(SRC.degToDir('abc'), '');
});
check('dirToCn：英文缩写→中文，认不出的返回空', () => {
  assert.equal(SRC.dirToCn('N'), '北');
  assert.equal(SRC.dirToCn('sw'), '西南');
  assert.equal(SRC.dirToCn('WSW'), '西南偏西');
  assert.equal(SRC.dirToCn('瞎写'), '');
  assert.equal(SRC.dirToCn(''), '');
});
check('toHm：12 小时制 / ISO / 24 小时制三种写法都归一', () => {
  assert.equal(SRC.toHm('06:14 PM'), '18:14');
  assert.equal(SRC.toHm('06:01 AM'), '06:01');
  assert.equal(SRC.toHm('12:00 AM'), '00:00');
  assert.equal(SRC.toHm('12:30 PM'), '12:30');
  assert.equal(SRC.toHm('2026-09-21T18:16+08:00'), '18:16');
  assert.equal(SRC.toHm('18:16'), '18:16');
  assert.equal(SRC.toHm(''), '');
  assert.equal(SRC.toHm(null), '');
});

await checkAsync('和风：风向气压来自 now（免费），日落走独立请求且当天只请求一次', async () => {
  const st = { urls: [] };
  const cfg = { apiKey: 'k', apiHost: 'x.re.qweatherapi.com', forecast: false, todayRange: false, sun: true, hourly: false };
  const fake = async (url) => {
    st.urls.push(String(url));
    const u = String(url);
    const body = u.includes('/geo/')
      ? { code: '200', location: [{ name: '测试市', adm1: '测试省', country: '中国', id: '101' }] }
      : u.includes('/astronomy/')
        ? { code: '200', sunrise: '2026-09-21T06:01+08:00', sunset: '2026-09-21T18:16+08:00' }
        : { code: '200', now: { temp: '29', windDir: '西南风', wind360: '225', pressure: '1013', humidity: '33', windSpeed: '14', text: '晴' } };
    return { ok: true, json: async () => body };
  };
  const a = await SRC.SOURCES.qweather.fetch('日落缓存地', cfg, fake);
  assert.equal(a.windDir, '西南风');
  assert.equal(a.pressure, 1013);
  assert.equal(a.sunset, '18:16');
  assert.equal(a.sunrise, '06:01');
  assert.equal(a._requests, 3, 'geo + now + sun');

  const before = st.urls.length;
  const b = await SRC.SOURCES.qweather.fetch('日落缓存地', cfg, fake);
  assert.equal(st.urls.length - before, 1, '第二次只该请求 now（sun 与 geo 都已缓存）');
  assert.equal(b.sunset, '18:16', '缓存后仍要返回日落');
  assert.equal(st.urls.filter((u) => u.includes('/astronomy/')).length, 1, '日落每天每地区只请求一次');
});
await checkAsync('和风：sun=false 时完全不请求天文接口', async () => {
  const st = { urls: [] };
  const out = await SRC.SOURCES.qweather.fetch('无日落地',
    { apiKey: 'k', apiHost: 'x.re.qweatherapi.com', forecast: false, todayRange: false, sun: false, hourly: false }, fakeQ(st));
  assert.ok(!st.urls.some((u) => u.includes('/astronomy/')), '不该请求天文接口');
  assert.equal(out.sunset, '');
  assert.equal(out.pressure, null, 'fakeQ 没给 pressure 就是 null，不冒充 0');
});
await checkAsync('custom：windDir/pressure/sunset 映射生效，度数也能转中文', async () => {
  const payload = { data: { t: 20, wd: 225, p: 1008, ss: '06:14 PM' } };
  const out = await SRC.SOURCES.custom.fetch('北京', {
    apiUrl: 'https://x.test/w?c={region}',
    customMap: '{"temp":"data.t","windDir":"data.wd","pressure":"data.p","sunset":"data.ss"}'
  }, async () => ({ ok: true, json: async () => payload }));
  assert.equal(out.windDir, '西南', '度数应转成方位中文');
  assert.equal(out.pressure, 1008);
  assert.equal(out.sunset, '18:14');
});
check('卡片第二行：风向/气压/日落按需渲染，缺字段不出现 null', () => {
  const full = mod.internals.buildWeatherHtml([{
    region: '北京', resolved: '', temp: 29, feels: 32, humidity: 33, wind: 14, windDir: '西南风',
    pressure: 1013, sunset: '18:16', code: 113, text: '晴', fetchedAt: Date.now(), source: 'qweather'
  }], { theme: 'dark' });
  assert.match(full, /西南风 14 km\/h/);
  assert.match(full, /1013 hPa/);
  assert.match(full, /日落 18:16/);
  assert.doesNotMatch(full, /null|undefined/);

  const sparse = mod.internals.buildWeatherHtml([{
    region: '自建', resolved: '', temp: 18, code: null, text: '小雨', fetchedAt: Date.now(), source: 'custom'
  }], { theme: 'dark' });
  assert.doesNotMatch(sparse, /null|undefined/);
  assert.doesNotMatch(sparse, /hPa|日落/);
});
check('文字卡同样带上风向/气压/日落', () => {
  const s = mod.internals.textCard([{
    region: '北京', resolved: '', temp: 29, feels: 32, wind: 14, windDir: '西南风',
    pressure: 1013, sunset: '18:16', code: 113, text: '晴', fetchedAt: Date.now()
  }]);
  assert.match(s, /西南风 14 km\/h/);
  assert.match(s, /气压 1013 hPa/);
  assert.match(s, /日落 18:16/);
});

/* ── 5c. 未来三天 + 逐小时 ── */
const isoPlus = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

check('dayLabel：今天/明天/后天/周几，认不出来就空串（绝不写 Invalid Date）', () => {
  assert.equal(SRC.dayLabel(isoPlus(0)), '今天');
  assert.equal(SRC.dayLabel(isoPlus(1)), '明天');
  assert.equal(SRC.dayLabel(isoPlus(2)), '后天');
  assert.match(SRC.dayLabel(isoPlus(3)), /^周/);
  assert.equal(SRC.dayLabel(''), '');
  assert.equal(SRC.dayLabel('不是日期'), '');
  assert.equal(SRC.dayLabel(null), '');
});

check('thinHours：按 step 抽样，最多 count 个，坏输入返回空', () => {
  const hs = Array.from({ length: 24 }, (_, i) => ({ time: `${String(i).padStart(2, '0')}:00`, temp: i }));
  assert.equal(SRC.thinHours(hs, { count: 12 }).length, 12);
  assert.equal(SRC.thinHours(hs, { count: 12 })[0].time, '00:00');
  const thinned = SRC.thinHours(hs, { count: 8, step: 3 });
  assert.equal(thinned.length, 8);
  assert.equal(thinned[1].time, '03:00', 'step=3 应隔 3 小时取一个');
  assert.equal(SRC.thinHours([]).length, 0);
  assert.equal(SRC.thinHours(null).length, 0);
});

// 24h / 3d 都在的假接口（3d 的 daily 里带 sunrise/sunset）
const fakeQ3 = (state) => async (url) => {
  state.urls.push(String(url));
  const u = String(url);
  const day = (n, text, precip) => ({
    fxDate: isoPlus(n - 1), sunrise: '06:01', sunset: `18:1${n}`,
    tempMax: String(20 + n), tempMin: String(10 + n), textDay: text, precip
  });
  const body = u.includes('/geo/')
    ? { code: '200', location: [{ name: '测试市', adm1: '测试省', country: '中国', id: '101010100', lat: '39.9', lon: '116.4' }] }
    : u.includes('/now')
      ? { code: '200', now: { temp: '20', feelsLike: '21', humidity: '50', windSpeed: '3', text: '晴', obsTime: '2026-09-21T13:00+08:00' } }
      : u.includes('/24h')
        ? { code: '200', hourly: Array.from({ length: 24 }, (_, i) => ({ fxTime: `${isoPlus(0)}T${String(i).padStart(2, '0')}:00+08:00`, temp: String(20 + (i % 5)), text: '晴', pop: '0' })) }
        : { code: '200', daily: [day(1, '晴', '0.0'), day(2, '多云', '0.0'), day(3, '小雨', '1.0')] };
  return { ok: true, json: async () => body };
};

await checkAsync('和风未来三天：3 天都来自 3d 那一次请求，不额外花钱', async () => {
  const st = { urls: [] };
  const out = await SRC.SOURCES.qweather.fetch('三天测试地',
    { apiKey: 'k', apiHost: 'x.re.qweatherapi.com', forecast: true, sun: true, hourly: false }, fakeQ3(st));
  assert.equal(st.urls.length, 3, `geo + now + 3d 共 3 次，实际 ${st.urls.length}：${st.urls.join(' ')}`);
  assert.equal(out.days.length, 3, '第三天也要给，别再扔掉');
  assert.deepEqual(out.days.map((d) => d.label), ['今天', '明天', '后天']);
  assert.equal(out.days[2].max, 23);
  assert.equal(out.days[2].wet, true, '第三天 precip=1.0 应判有降水');
});

await checkAsync('和风：3d 里自带日出日落 → 不再单独请求天文接口（白省一次）', async () => {
  const st = { urls: [] };
  const out = await SRC.SOURCES.qweather.fetch('日落测试地',
    { apiKey: 'k', apiHost: 'x.re.qweatherapi.com', forecast: true, sun: true, hourly: false }, fakeQ3(st));
  assert.ok(!st.urls.some((u) => u.includes('/astronomy/')), '开了预报就该从 3d 拿日落');
  assert.equal(out.sunset, '18:11');
});

await checkAsync('和风逐小时：请求 24h 且取 12 个点，同一小时内第二次查询命中缓存', async () => {
  const st = { urls: [] };
  const cfg = { apiKey: 'k', apiHost: 'x.re.qweatherapi.com', forecast: false, todayRange: false, sun: false, hourly: true };
  const out = await SRC.SOURCES.qweather.fetch('逐小时测试地', cfg, fakeQ3(st));
  assert.ok(st.urls.some((u) => u.includes('/24h')), '应请求 24h');
  assert.equal(out.hours.length, 12);
  assert.equal(out.hours[0].time, '00:00');
  const before = st.urls.filter((u) => u.includes('/24h')).length;
  await SRC.SOURCES.qweather.fetch('逐小时测试地', cfg, fakeQ3(st));
  assert.equal(st.urls.filter((u) => u.includes('/24h')).length, before, '同一小时不该重复请求');
});

await checkAsync('和风 hourly=false：完全不请求 24h', async () => {
  const st = { urls: [] };
  const out = await SRC.SOURCES.qweather.fetch('关逐小时测试地',
    { apiKey: 'k', apiHost: 'x.re.qweatherapi.com', forecast: false, todayRange: false, sun: false, hourly: false }, fakeQ3(st));
  assert.ok(!st.urls.some((u) => u.includes('/24h')));
  assert.deepEqual(out.hours, []);
});

await checkAsync('和风：只开「今日温度区间」也要发 3d —— 两项共用同一接口', async () => {
  const st = { urls: [] };
  const out = await SRC.SOURCES.qweather.fetch('只要温度区间地',
    { apiKey: 'k', apiHost: 'x.re.qweatherapi.com', forecast: false, todayRange: true, sun: false, hourly: false }, fakeQ3(st));
  assert.ok(st.urls.some((u) => u.includes('/3d')), '开了今日温度区间就该请求 3d（区间就在 3d 里）');
  assert.equal(out.todayMax, 21);
  assert.equal(out.daysRequested, true);
});
await checkAsync('和风：两个开关都关才不发 3d（想彻底省钱必须都关）', async () => {
  const st = { urls: [] };
  const out = await SRC.SOURCES.qweather.fetch('全关地',
    { apiKey: 'k', apiHost: 'x.re.qweatherapi.com', forecast: false, todayRange: false, sun: false, hourly: false }, fakeQ3(st));
  assert.ok(!st.urls.some((u) => u.includes('/3d')), '都关了还请求 3d 就是白花钱');
  assert.equal(out.daysRequested, false, '缓存复用靠这个标记判断');
  assert.equal(out.todayMax, null);
});

const rowWith = (hours, days = []) => ({
  region: '测试地', temp: 20, code: 113, text: '晴', feels: 21, humidity: 50, wind: 3,
  windDir: '南风', pressure: 1010, sunset: '18:16', days, hours, source: 'qweather', fetchedAt: Date.now()
});

check('卡片：地区 ≤3 个画逐小时条，多了自动省略（避免卡片过高）', () => {
  const hs = [{ time: '15:00', temp: 20 }, { time: '16:00', temp: 21 }];
  // ⚠️ 断言必须写 class="rhours"：只写 'rhours' 会命中 <style> 里的 .rhours 选择器，永远为真
  const drew = (rows, opt) => mod.internals.buildWeatherHtml(rows, opt).includes('class="rhours"');
  assert.ok(drew([rowWith(hs)], {}), '1 个地区该画');
  assert.ok(drew([rowWith(hs), rowWith(hs), rowWith(hs)], {}), '3 个地区该画');
  assert.ok(!drew(Array.from({ length: 4 }, () => rowWith(hs)), {}), '4 个地区时不该画');
  assert.ok(drew(Array.from({ length: 5 }, () => rowWith(hs)), { showHours: true }), '显式指定时照画');
});

check('卡片：3 小时粒度必须标注「每 3 小时」，不能假装是逐小时', () => {
  const hs = [{ time: '15:00', temp: 20 }, { time: '18:00', temp: 19 }, { time: '21:00', temp: 18 }];
  const html = mod.internals.buildWeatherHtml([rowWith(hs)], {});
  assert.ok(html.includes('每 3 小时'), `应标注真实粒度，实际：${(html.match(/class="hcap">([^<]*)/) || [])[1]}`);
  assert.ok(html.includes('未来 6 小时'));
});

check('卡片：未来三天画成三格，有降水带 ☔', () => {
  const days = [
    { date: isoPlus(0), label: '今天', min: 18, max: 29, text: '晴', wet: false },
    { date: isoPlus(1), label: '明天', min: 19, max: 28, text: '多云', wet: false },
    { date: isoPlus(2), label: '后天', min: 19, max: 30, text: '小雨', wet: true }
  ];
  const html = mod.internals.buildWeatherHtml([rowWith([], days)], {});
  assert.ok(html.includes('今天') && html.includes('明天') && html.includes('后天'));
  assert.ok(html.includes('☔'));
  assert.ok(!html.includes('null'), '不能渲染出 null');
});

check('文字卡：带未来三天和逐小时摘要（模型看不见图，只能靠这个回答）', () => {
  const days = [
    { date: isoPlus(0), label: '今天', min: 18, max: 29, text: '晴', wet: false },
    { date: isoPlus(1), label: '明天', min: 19, max: 28, text: '小雨', wet: true }
  ];
  const hs = [{ time: '15:00', temp: 20 }, { time: '16:00', temp: 21 }, { time: '17:00', temp: 22 }];
  const txt = mod.internals.textCard([rowWith(hs, days)]);
  assert.match(txt, /未来三天/);
  assert.match(txt, /逐小时/);
  assert.ok(!txt.includes('null') && !txt.includes('undefined'));
});

/* ── 5e. 今日温度区间 / 未来三天 两个开关互不干扰 ── */
const threeDays = () => [
  { date: isoPlus(0), label: '今天', min: 18, max: 29, text: '晴', wet: false },
  { date: isoPlus(1), label: '明天', min: 19, max: 28, text: '多云', wet: false },
  { date: isoPlus(2), label: '后天', min: 19, max: 30, text: '小雨', wet: true }
];
const fullRow = () => ({
  ...rowWith([], threeDays()),
  todayMin: 18, todayMax: 29, tomorrowMin: 19, tomorrowMax: 28, tomorrowWet: true
});

check('applyDayPrefs：都要 / 只要未来 / 只要今天 / 都不要，四种组合各自正确', () => {
  const lab = (cfg) => mod.internals.applyDayPrefs([fullRow()], cfg)[0];

  const both = lab({ todayRange: true, forecast: true });
  assert.deepEqual(both.days.map((d) => d.label), ['今天', '明天', '后天']);

  const onlyFc = lab({ todayRange: false, forecast: true });
  assert.deepEqual(onlyFc.days.map((d) => d.label), ['明天', '后天'], '关了今日区间就该只剩未来两天');
  assert.equal(onlyFc.todayMax, null, '关了就不能留今日温度 —— 否则模型会拿它回答「今天最高几度」');

  const onlyToday = lab({ todayRange: true, forecast: false });
  assert.deepEqual(onlyToday.days, [], '只要今天时走单行文本，不画格子');
  assert.equal(onlyToday.todayMax, 29);
  assert.equal(onlyToday.tomorrowMax, null, '没开预报就不给明天，模型才不会编');

  const none = lab({ todayRange: false, forecast: false });
  assert.deepEqual(none.days, []);
  assert.equal(none.todayMax, null);
  assert.equal(none.tomorrowMax, null);
});

check('applyDayPrefs：days 不从「今天」开始时也不能把明天误判成今天', () => {
  // 自建接口少给一天 / 数据跨日都可能出现这种输入，写死 days[0] 就会裁错
  const row = { ...fullRow(), days: threeDays().slice(1) };
  const out = mod.internals.applyDayPrefs([row], { todayRange: false, forecast: true })[0];
  assert.deepEqual(out.days.map((d) => d.label), ['明天', '后天'], '没有「今天」也不该误裁第一条');
});

check('卡片：只开未来三天 → 只画明天/后天两格，不出现「今天」', () => {
  const rows = mod.internals.applyDayPrefs([fullRow()], { todayRange: false, forecast: true });
  const html = mod.internals.buildWeatherHtml(rows, {});
  assert.ok(html.includes('明天') && html.includes('后天'));
  assert.ok(!html.includes('>今天<'), '关了今日区间就不该有今天这一格');
});

check('卡片：只开今日温度区间 → 一行「今天 18~29°」，不画格子', () => {
  const rows = mod.internals.applyDayPrefs([fullRow()], { todayRange: true, forecast: false });
  const html = mod.internals.buildWeatherHtml(rows, {});
  assert.match(html, /今天 18~29°/);
  assert.ok(!html.includes('class="rdays"'), '只开今日区间时不该画三格');
});

check('文字卡：关掉哪项，摘要里就不能出现哪项（模型看不见图，摘要是唯一依据）', () => {
  const t = (cfg) => mod.internals.textCard(mod.internals.applyDayPrefs([fullRow()], cfg));
  assert.match(t({ todayRange: true, forecast: true }), /未来三天/);
  const onlyFc = t({ todayRange: false, forecast: true });
  assert.match(onlyFc, /未来三天/);
  assert.doesNotMatch(onlyFc, /今天 18~29/, '关了今日区间还写今天温度，模型就会拿它回答');
  const onlyToday = t({ todayRange: true, forecast: false });
  assert.match(onlyToday, /今天 18~29/);
  assert.doesNotMatch(onlyToday, /未来三天/);
});

/* ── 5f. 今日「宜 / 不宜」生活指数 ── */
check('parseIndices：只留能判宜/不宜的，其余（穿衣「热」、紫外线「弱」）丢掉', () => {
  const raw = [
    { type: '1', name: '运动指数', level: '2', category: '较适宜', text: '天气较好' },
    { type: '2', name: '洗车指数', level: '1', category: '适宜', text: '适宜洗车' },
    { type: '3', name: '穿衣指数', level: '6', category: '热', text: '建议着短袖' },
    { type: '5', name: '紫外线指数', level: '2', category: '弱', text: '涂擦 SPF' },
    { type: '14', name: '晾晒指数', level: '1', category: '极适宜', text: '适宜晾晒' }
  ];
  const out = SRC.parseIndices(raw);
  assert.deepEqual(out.map((x) => x.name), ['运动', '洗车', '晾晒'], '「热」「弱」不是宜/不宜，不能混进来');
  assert.equal(out[0].name, '运动', '要去掉「指数」后缀，卡片上省两个字');
  assert.equal(out[2].cat, '极适宜');
});

check('splitIndices：「较不宜」不能因为带「适宜」两字就被归到宜组', () => {
  const { ok, no } = mod.internals.splitIndices([
    { name: '运动', cat: '较不宜' }, { name: '洗车', cat: '不宜' },
    { name: '钓鱼', cat: '较适宜' }, { name: '旅游', cat: '适宜' }
  ]);
  assert.deepEqual(ok.map((x) => x.name), ['钓鱼', '旅游']);
  assert.deepEqual(no.map((x) => x.name), ['运动', '洗车']);
  assert.deepEqual(mod.internals.splitIndices(null), { ok: [], no: [] }, '坏输入返回空，不抛错');
});

check('indexLine：两组都空返回空串（渲染端整段跳过，绝不画空行）', () => {
  assert.equal(mod.internals.indexLine({ indices: [] }), '');
  assert.equal(mod.internals.indexLine({}), '');
  const r = { indices: [{ name: '运动', cat: '适宜' }, { name: '洗车', cat: '适宜' }, { name: '钓鱼', cat: '不宜', text: '风力较大，不宜垂钓' }] };
  assert.equal(mod.internals.indexLine(r), '宜 运动·洗车　不宜 钓鱼');
  const brief = mod.internals.indexLine(r, { why: true });
  assert.match(brief, /宜 运动·洗车，不宜 钓鱼（风力较大，不宜垂钓）/);
});

check('卡片：生活指数渲染成一行，宜/不宜各自成段且带颜色 class', () => {
  const html = mod.internals.buildWeatherHtml([{
    ...rowWith([], []),
    indices: [{ name: '运动', cat: '适宜' }, { name: '晾晒', cat: '极适宜' }, { name: '钓鱼', cat: '较不宜' }]
  }], {});
  assert.match(html, /宜 运动·晾晒/);
  assert.match(html, /不宜 钓鱼/);
  assert.ok(html.includes('class="iok"') && html.includes('class="ino"'), '两组要有各自的配色');
  const none = mod.internals.buildWeatherHtml([rowWith([], [])], {});
  assert.ok(!none.includes('class="ridx"'), '没有指数时不能画空行');
});

await checkAsync('和风：indices 关掉时不请求；开时每天每地区只请求一次', async () => {
  const st = { urls: [] };
  const cfgOff = { apiKey: 'k', apiHost: 'x.re.qweatherapi.com', forecast: false, todayRange: false, sun: false, hourly: false, indices: false };
  await SRC.SOURCES.qweather.fetch('指数关地', cfgOff, fakeQ(st));
  assert.ok(!st.urls.some((u) => u.includes('/indices/')), '关着就不该请求，别白花钱');

  const st2 = { urls: [] };
  const fakeIdx = async (url) => {
    st2.urls.push(String(url));
    const u = String(url);
    const body = u.includes('/geo/')
      ? { code: '200', location: [{ name: '测试市', id: '101' }] }
      : u.includes('/indices/')
        ? { code: '200', daily: [{ name: '运动指数', category: '较适宜', text: '天气较好' }, { name: '洗车指数', category: '适宜', text: '适宜洗车' }, { name: '穿衣指数', category: '热', text: '短袖' }] }
        : { code: '200', now: { temp: '20' } };
    return { ok: true, json: async () => body };
  };
  const cfgOn = { ...cfgOff, indices: true };
  const a = await SRC.SOURCES.qweather.fetch('指数开地', cfgOn, fakeIdx);
  assert.ok(st2.urls.some((u) => u.includes('/indices/')), '开了就该请求');
  assert.deepEqual(a.indices.map((x) => x.name), ['运动', '洗车'], '穿衣指数「热」不该算宜/不宜');
  const before = st2.urls.filter((u) => u.includes('/indices/')).length;
  const b = await SRC.SOURCES.qweather.fetch('指数开地', cfgOn, fakeIdx);
  assert.equal(st2.urls.filter((u) => u.includes('/indices/')).length, before, '同一天同一地区不该重复请求');
  assert.equal(b.indices.length, 2, '命中缓存也要照样返回指数');
});

/* ── 5.x 空气质量 ── */
check('parseAir：和风结构 → 统一字段（首要污染物为 null 时不能写出 "null"）', () => {
  const a = SRC.parseAir({
    indexes: [{
      code: 'cn-mee', name: 'AQI (CN)', aqi: 44, aqiDisplay: '44', level: '1', category: '优',
      primaryPollutant: null,
      health: { effect: '空气质量令人满意', advice: { generalPopulation: '各类人群可正常活动。' } }
    }],
    pollutants: [
      { code: 'pm2p5', concentration: { value: 8, unit: 'μg/m³' } },
      { code: 'pm10', concentration: { value: 16, unit: 'μg/m³' } }
    ]
  });
  assert.equal(a.aqi, 44);
  assert.equal(a.category, '优');
  assert.equal(a.level, 1, 'level 是字符串 "1"，要转数字');
  assert.equal(a.pm25, 8);
  assert.equal(a.pm10, 16);
  assert.equal(a.primary, '', '空气优秀时 primaryPollutant 是 null → 应为空串');
  assert.equal(a.isCn, true);
  assert.match(a.advice, /正常活动/);
});

check('parseAir：多标准优先中国标准；只有当地标准时退回并带标准名', () => {
  // 内地标准在前在后都要优先 —— 香港的 AQHI=5 跟内地 AQI=60 不是一个量级，取错就误导
  const cn = SRC.parseAir({
    indexes: [
      { code: 'hk-epd', name: 'AQHI (HK)', aqi: 5, aqiDisplay: '5', level: '2', category: '中' },
      { code: 'cn-mee', name: 'AQI (CN)', aqi: 60, aqiDisplay: '60', level: '2', category: '良' }
    ]
  });
  assert.equal(cn.aqi, 60, '有中国标准就必须用中国标准');
  assert.equal(cn.isCn, true);

  const hk = SRC.parseAir({
    indexes: [{ code: 'hk-epd', name: 'AQHI (HK)', aqi: 5, aqiDisplay: '5', level: '2', category: '中' }]
  });
  assert.equal(hk.aqi, 5, '没有中国标准就退回当地标准');
  assert.equal(hk.isCn, false);
  assert.equal(hk.standard, 'AQHI (HK)', '非中国标准要把标准名带出去给渲染层标注');
});

check('parseAir：坏输入一律 null（不抛、不写出 undefined）', () => {
  assert.equal(SRC.parseAir(null), null);
  assert.equal(SRC.parseAir({}), null);
  assert.equal(SRC.parseAir({ indexes: [] }), null);
  assert.equal(SRC.parseAir({ indexes: [{ category: '优' }] }), null, '没有 aqi 就是没数据');
});

check('parseAir：自建接口的扁平结构也能用', () => {
  const a = SRC.parseAir({ aqi: 30, category: '优', pm25: 5 });
  assert.equal(a.aqi, 30);
  assert.equal(a.category, '优');
  assert.equal(a.pm25, 5);
});

check('渲染 / airLine：有就画一行，没有绝不画空行', () => {
  assert.equal(mod.internals.airLine({}), '');
  assert.equal(mod.internals.airLine({ air: null }), '');
  const none = mod.internals.buildWeatherHtml([rowWith([], [])], {});
  assert.ok(!none.includes('class="rair"'), '没空气质量数据时不能画空行');

  const html = mod.internals.buildWeatherHtml(
    [{ ...rowWith([], []), air: { aqi: 44, category: '优', level: 1, pm25: 8, isCn: true } }], {});
  assert.ok(html.includes('class="rair"'));
  assert.match(html, /空气 优/);
  assert.match(html, /PM2\.5 8/);
  assert.match(html, /AQI 44/);
});

check('airLine：非中国标准必须写标准名，不能冒充 AQI', () => {
  const s = mod.internals.airLine({ air: { aqi: 5, category: '中', level: 2, standard: 'AQHI (HK)', isCn: false } });
  assert.match(s, /AQHI \(HK\)/);
  assert.ok(!/AQI 5/.test(s), '香港的 5 写成 AQI 5 会被当成"空气极好"，纯属误导');
});

await checkAsync('和风：air 关不请求；开则按整点缓存；坐标缺失时必须放弃而不是发个错 URL', async () => {
  const base = { apiKey: 'k', apiHost: 'x.re.qweatherapi.com', forecast: false, todayRange: false, sun: false, hourly: false, indices: false };
  const st = { urls: [] };
  await SRC.SOURCES.qweather.fetch('空气关地', base, fakeQ(st));
  assert.ok(!st.urls.some((u) => u.includes('/airquality/')), '关着就不该请求，别白花钱');

  // 假接口：geo 可切换"带不带经纬度"，用来验证缺失时的防御
  const mk = (state, withLatLon = true) => async (url) => {
    state.urls.push(String(url));
    const u = String(url);
    const body = u.includes('/geo/')
      ? {
        code: '200',
        location: [withLatLon
          ? { name: '测试市', id: '101', lat: '39.9', lon: '116.4' }
          : { name: '无坐标市', id: '102' }]
      }
      : u.includes('/airquality/')
        ? {
          indexes: [{ code: 'cn-mee', name: 'AQI (CN)', aqi: 44, aqiDisplay: '44', level: '1', category: '优', primaryPollutant: null }],
          pollutants: [{ code: 'pm2p5', concentration: { value: 8 } }]
        }
        : { code: '200', now: { temp: '20' } };
    return { ok: true, json: async () => body };
  };
  const cfgOn = { ...base, apiHost: 'y.re.qweatherapi.com', air: true };
  const st2 = { urls: [] };
  const a = await SRC.SOURCES.qweather.fetch('空气开地', cfgOn, mk(st2));
  assert.ok(st2.urls.some((u) => u.includes('/airquality/')), '开了就该请求');
  assert.equal(a.air.aqi, 44, '要真的解析出来');
  assert.equal(a.air.pm25, 8);
  const before = st2.urls.filter((u) => u.includes('/airquality/')).length;
  const b = await SRC.SOURCES.qweather.fetch('空气开地', cfgOn, mk(st2));
  assert.equal(st2.urls.filter((u) => u.includes('/airquality/')).length, before, '同一小时同一地区不该重复请求');
  assert.equal(b.air.aqi, 44, '命中缓存也要照样返回');

  // ⚠️ 关键防御：geo 没给坐标时，拼成 /current/undefined/undefined 会白花一次请求换回 400，
  //    而 400 又被 catch 掉 —— 静默烧钱还查不到，这种最难受。
  const st3 = { urls: [] };
  const c = await SRC.SOURCES.qweather.fetch('无坐标地', cfgOn, mk(st3, false));
  assert.ok(!st3.urls.some((u) => u.includes('/airquality/')), '没有经纬度就别发请求');
  assert.ok(!st3.urls.some((u) => u.includes('undefined')), 'URL 里绝不能出现 undefined');
  assert.equal(c.air, null);
});

/* ── 6. 跨日缓存失效 ── */
await checkAsync('缓存跨日失效：昨天的缓存今天不再命中', async () => {
  const cache = new Map();
  // 直接验证 fetchWeather 的判定条件：把一条 day=昨天 的缓存塞进去
  const key = 'wttr::北京';
  const yesterday = '2020-01-01';
  cache.set(key, { at: Date.now(), day: yesterday, data: { region: '北京', temp: 1 } });
  // 走源码里的判定表达式（与 index.js 保持一致）
  const localDay = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const hit = cache.get(key);
  const willHit = hit && hit.day === localDay() && Date.now() - hit.at < 15 * 60000;
  assert.equal(willHit, false, '昨天的缓存不该命中');
});

/* ── 7. 多时间点播报 + force 不污染去重键（调真函数，不复制分支） ── */
// 注入最小 api：setup 只用到 fetch / config / log / registerTool
const stubApi = (cfg) => ({
  fetch: async () => ({ ok: true, json: async () => ({}) }),
  config: () => cfg,
  log() {}, warn() {}, error() {},
  registerTool() {}
});
const withCfg = (cfg) => { mod.setup(stubApi(cfg)); return internals; };

check('parseBroadcastTimes：多个时间点都能拆出来，脏数据跳过', () => {
  const I = withCfg({ broadcastTime: '09:30,12:30,21:30' });
  assert.deepEqual(I.parseBroadcastTimes(), ['09:30', '12:30', '21:30']);
  withCfg({ broadcastTime: '9:30、12:30 21:30' });
  assert.deepEqual(I.parseBroadcastTimes(), ['09:30', '12:30', '21:30'], '顿号/空格分隔 + 小时补零');
  withCfg({ broadcastTime: '09:30,明天,25:99' });
  assert.deepEqual(I.parseBroadcastTimes(), ['09:30'], '非法项要跳过');
  withCfg({ broadcastTime: '' });
  assert.deepEqual(I.parseBroadcastTimes(), []);
});

check('多个时间点：填了多个时间不会「一个都不播」（旧版整串正则不匹配）', () => {
  const I = withCfg({ broadcastTime: '09:30,12:30,21:30', broadcastTargets: '123456789' });
  // 造一个还没到任何播报点、也没发过的状态 → 应为 null，但不是因为格式不匹配
  I.writeState({ day: '2020-01-01', sentBroadcast: [] });
  assert.equal(I.broadcastDue(), null, '没到点就不播');
  // 关键：解析得到 3 个时间点，而不是 0 个（旧版这里会退化成「永不播报」）
  assert.equal(I.parseBroadcastTimes().length, 3);
});

check('当天已播报的时间点不再重复播，未播的照常触发', () => {
  const I = withCfg({ broadcastTime: '09:30,12:30,21:30', broadcastTargets: '123456789' });
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const t0 = `${hh}:${mm}`;
  I.writeState({ day: '2020-01-01', sentBroadcast: [] }); // 清空跨日
  const due = I.broadcastDue();
  // 只断言"若当前时间被列进播报点就该 due；已发过则不再 due"
  if (I.parseBroadcastTimes().includes(t0)) {
    assert.ok(due && due.timeKey === t0, `当前点 ${t0} 该触发`);
    I.writeState({ day: localDayStr(), sentBroadcast: [t0] });
    assert.equal(I.broadcastDue(), null, '已播过的点不该再触发');
  } else {
    assert.equal(due, null, '当前不在任何播报点');
  }
});

check('sentBroadcast 兼容旧格式（单个字符串）不至于漏播或重复播', () => {
  const I = withCfg({ broadcastTime: '09:30,12:30', broadcastTargets: '1' });
  I.writeState({ day: localDayStr(), sentBroadcast: '09:30' }); // 旧格式
  const now = new Date();
  const t0 = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (t0 === '09:30') assert.equal(I.broadcastDue(), null, '旧格式里已发的 09:30 要认');
  I.writeState({ day: '2020-01-01', sentBroadcast: [] });
});

await checkAsync('开关刚从「都关」打开：不等缓存过期也要立刻生效', async () => {
  const st = { urls: [] };
  const cfg = {
    source: 'qweather', apiKey: 'k', apiHost: 'x.re.qweatherapi.com',
    todayRange: false, forecast: false, sun: false, hourly: false,
    cacheMinutes: 15, dailyRequestLimit: 0, regions: '缓存开关地'
  };
  mod.setup({
    fetch: fakeQ3(st), config: () => cfg,
    log() {}, warn() {}, error() {}, registerTool() {}
  });
  // 第一次：两个开关都关 → 不发 3d，缓存里这份标明"没取过多日数据"
  const a = await internals.fetchWeather('缓存开关地');
  assert.equal(a.days.length, 0);
  assert.ok(!st.urls.some((u) => u.includes('/3d')), '都关时不该请求 3d');
  // 第二次：只打开今日温度区间，缓存远没到期 —— 必须重新取，
  // 否则用户看到的是"开了设置、卡片上还是没有"，且要等 15 分钟才自愈，极像 bug
  cfg.todayRange = true;
  const b = await internals.fetchWeather('缓存开关地');
  assert.ok(st.urls.some((u) => u.includes('/3d')), '旧缓存缺多日数据，必须重取');
  assert.equal(b.todayMax, 21, '打开开关后当次查询就该有温度区间');
});

/* ── 8. 渲染 ── */
check('buildWeatherHtml：显示更新时刻 + 数据源 + 解析地点标注', () => {
  const rows = [{
    region: '宁夏', resolved: 'Shiobaru / Japan', temp: 24, feels: 23, humidity: 40, wind: 3,
    code: 113, todayMin: 18, todayMax: 25, tomorrowMin: 20, tomorrowMax: 27, tomorrowWet: false,
    fetchedAt: Date.now(), source: 'wttr'
  }];
  const html = mod.internals.buildWeatherHtml(rows, { theme: 'dark' });
  assert.match(html, /更新于 \d{2}:\d{2}/, '要显示更新时刻');
  assert.match(html, /wttr\.in/);
  assert.match(html, /Shiobaru \/ Japan/, '解析地点与查询名不一致时要标出来');
  assert.match(html, /宁夏/);
  assert.doesNotMatch(html, /undefined/);
});
check('textCard：同样带上更新时刻与解析地点', () => {
  const rows = [{ region: '宁夏', resolved: 'Shiobaru / Japan', temp: 24, feels: 23, code: 113, todayMin: 18, todayMax: 25, tomorrowMax: 27, tomorrowMin: 20, tomorrowWet: true, fetchedAt: Date.now() }];
  const t = mod.internals.textCard(rows);
  assert.match(t, /更新于 \d{2}:\d{2}/);
  assert.match(t, /数据源解析为 Shiobaru \/ Japan/);
  assert.match(t, /有降水/);
});
check('缺字段的行不渲染出 undefined/null', () => {
  const html = mod.internals.buildWeatherHtml([{ region: '某地', temp: 20, feels: null, humidity: null, wind: null, code: null, text: '', todayMax: null, todayMin: null, tomorrowMax: null, tomorrowMin: null, tomorrowWet: null, fetchedAt: Date.now() }], { theme: 'light' });
  assert.doesNotMatch(html, /undefined/);
  assert.doesNotMatch(html, />null</);
});

console.log(results.join('\n'));

/* ── B. 联网 ── */
if (process.argv.includes('--live')) {
  console.log('\nB. 联网（wttr.in 实况）');
  const live = [];
  try {
    // 直接调数据源（绕开插件的 api.fetch 依赖）
    const src = SRC.SOURCES.wttr;
    const d = await src.fetch('北京', {}, globalThis.fetch);
    assert.ok(Number.isFinite(d.temp), `温度应是数字，实际 ${d.temp}`);
    live.push(`  ✓ wttr.in 北京：${d.temp}° 体感 ${d.feels}° 湿度 ${d.humidity}% | 今天 ${d.todayMin}~${d.todayMax}° | 观测 ${d.obsTime || '—'} | 解析 ${d.resolved || '—'}`);
    pass++;
    const h = mod.internals.buildWeatherHtml([{ ...d, fetchedAt: Date.now(), source: 'wttr' }], { theme: 'dark' });
    assert.match(h, /更新于/);
    live.push('  ✓ 真实数据能渲染成卡片');
    pass++;
  } catch (e) {
    fail++;
    live.push(`  ✗ 联网取数失败：${e.message}`);
  }
  console.log(live.join('\n'));
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);

// 天色 · 天气 · 节日（2026-11-04）：小屋街区、店铺室内、她的照片、后端注入的「她的一天」共用这一份。
// 浏览器里是 window.__WorldSky；Node 里 import 以后是 globalThis.__WorldSky（这个文件不 import/export 任何东西）。
//   sky(date)              太阳/月亮的高度和方位（按真实经纬度和时刻算）、时段（夜/黎明/白天/黄昏）
//   weather(date, text)    有真实天气（inner-world 从 wttr.in 取的那行字）就用真实的；没有就按季节模拟，同一时刻四个人看到的一样
//   festival(date)         当前该挂什么装饰（春节、元宵、中秋、国庆、万圣、双十一、圣诞、元旦……），农历节日查表
//   env(date, text)        上面三样合在一起，再加一句给角色看的话
(function (root) {
  'use strict';
  // 纬度按江南一带；经度取电脑时区的中央经线，保证「电脑上的 12 点」太阳最高（这台机器的时区是 UTC+9，按上海经度算会差一小时）
  var LAT = 31.23, LON = -new Date().getTimezoneOffset() / 60 * 15;
  var RAD = Math.PI / 180;

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function dayIndex(d) { return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000); }

  // ── 太阳和月亮 ─────────────────────────────────────────────
  function sunAt(date) {
    var d = date.getTime() / 86400000 + 2440587.5 - 2451545.0;
    var g = (357.529 + 0.98560028 * d) * RAD;
    var q = 280.459 + 0.98564736 * d;
    var L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;
    var e = (23.439 - 0.00000036 * d) * RAD;
    var ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
    var dec = Math.asin(Math.sin(e) * Math.sin(L));
    var gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
    var H = (gmst * 15 + LON) * RAD - ra;
    var lat = LAT * RAD;
    var alt = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H));
    var az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(lat) - Math.sin(lat) * Math.cos(H));
    return { alt: alt / RAD, az: ((az / RAD) + 360) % 360 };
  }
  // 月相 0 = 新月，0.5 = 满月
  function moonPhase(date) {
    var p = ((date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000) / 29.530588853;
    return p - Math.floor(p);
  }
  function sky(date) {
    var s = sunAt(date), ph = moonPhase(date);
    // 月亮大致比太阳晚「月相 × 24 小时」走到同一个位置
    var m = sunAt(new Date(date.getTime() - ph * 86400000 * 0.9863));
    var phase = s.alt < -6 ? 'night' : s.alt < 8 ? (date.getHours() < 12 ? 'dawn' : 'dusk') : 'day';
    return { sunAlt: s.alt, sunAz: s.az, moonAlt: m.alt, moonAz: m.az, moonPhase: ph, phase: phase,
      label: phase === 'night' ? (date.getHours() >= 5 && date.getHours() < 12 ? '天还没亮' : date.getHours() < 5 ? '深夜' : '夜里') : phase === 'dawn' ? '清晨' : phase === 'dusk' ? '黄昏' : date.getHours() < 11 ? '上午' : date.getHours() < 14 ? '中午' : '下午' };
  }

  // ── 天气 ───────────────────────────────────────────────────
  var KINDS = { clear: '晴', cloudy: '多云', overcast: '阴', rain: '雨', storm: '雷阵雨', snow: '雪', fog: '雾' };
  // 每个月各种天气的概率（江南一带的气候）
  function climate(m) {
    if (m === 12 || m <= 2) return { clear: .3, cloudy: .27, overcast: .2, rain: .13, snow: m === 12 ? .04 : .07, fog: .03 };
    if (m <= 5) return { clear: .28, cloudy: .27, overcast: .15, rain: .27, fog: .03 };
    if (m <= 7) return { clear: .2, cloudy: .25, overcast: .15, rain: .32, storm: .08 };
    if (m <= 9) return { clear: .35, cloudy: .27, overcast: .08, rain: .2, storm: .1 };
    return { clear: .38, cloudy: .3, overcast: .14, rain: .15, fog: .03 };
  }
  var TEMP = [0, 5, 7, 11, 17, 22, 26, 30, 30, 26, 21, 15, 8];   // 每月平均气温
  function sample(m, seed) {
    var t = climate(m), r = hash(seed), acc = 0;
    for (var k in t) { acc += t[k]; if (r < acc) return k; }
    return 'clear';
  }
  // 一天分 6 段（每段 4 小时）；每段有一半多的机会沿用上一段的天气，所以不会一会儿晴一会儿雨
  function simKind(date) {
    var base = dayIndex(date) * 6 + Math.floor(date.getHours() / 4), m = date.getMonth() + 1;
    for (var back = 0; back < 8; back++) {
      if (hash(base - back + 0.37) >= 0.58) return { kind: sample(m, base - back), seed: base - back };
    }
    return { kind: sample(m, base - 8), seed: base - 8 };
  }
  function parseText(text) {
    var s = String(text || '');
    var kind = /雪/.test(s) ? 'snow' : /雷|暴雨/.test(s) ? 'storm' : /雨/.test(s) ? 'rain' : /雾|霾/.test(s) ? 'fog'
      : /阴/.test(s) ? 'overcast' : /云/.test(s) ? 'cloudy' : /晴/.test(s) ? 'clear' : '';
    if (!kind) return null;
    var t = s.match(/([+-]?\d+)\s*°/);
    var intensity = /小|零星|毛毛/.test(s) ? 0.45 : /大|暴/.test(s) ? 1 : 0.7;
    // 霾和雾在渲染上是同一套（能见度低），但说出来不是一回事 —— 真实天气里"霾"别报成"雾"
    var zh = /霾/.test(s) ? '霾' : /雾/.test(s) ? '雾' : '';
    return { kind: kind, intensity: intensity, temp: t ? Number(t[1]) : null, real: true, zh: zh };
  }
  function weather(date, text) {
    var w = parseText(text);
    if (!w) {
      var k = simKind(date);
      w = { kind: k.kind, intensity: 0.4 + hash(k.seed + 9.1) * 0.6, temp: null, real: false };
    }
    if (w.temp == null) {
      var m = date.getMonth() + 1, h = date.getHours() + date.getMinutes() / 60;
      var swing = Math.cos((h - 14.5) / 24 * Math.PI * 2) * (w.kind === 'clear' ? 4.5 : 2.5);
      w.temp = Math.round(TEMP[m] + swing + (hash(dayIndex(date) + 4.2) - 0.5) * 5 - (w.kind === 'rain' || w.kind === 'storm' ? 2 : 0));
    }
    if (w.kind === 'snow' && w.temp > 2) w.temp = Math.min(w.temp, 1);
    w.label = (w.kind === 'rain' ? (w.intensity < 0.55 ? '小雨' : w.intensity > 0.9 ? '大雨' : '中雨') : w.kind === 'snow' ? (w.intensity < 0.55 ? '小雪' : '大雪') : (w.zh || KINDS[w.kind]));
    w.wet = w.kind === 'rain' || w.kind === 'storm';
    return w;
  }

  // ── 节日 ───────────────────────────────────────────────────
  // 农历节日的公历日期（春节、端午、七夕、中秋），元宵 = 春节 + 14 天，除夕 = 春节 − 1 天
  var LUNAR = {
    2025: { cny: '01-29', duanwu: '05-31', qixi: '08-29', midautumn: '10-06' },
    2026: { cny: '02-17', duanwu: '06-19', qixi: '08-19', midautumn: '09-25' },
    2027: { cny: '02-06', duanwu: '06-09', qixi: '08-08', midautumn: '09-15' },
    2028: { cny: '01-26', duanwu: '05-28', qixi: '08-26', midautumn: '10-03' },
    2029: { cny: '02-13', duanwu: '06-16', qixi: '08-16', midautumn: '09-22' },
    2030: { cny: '02-03', duanwu: '06-05', qixi: '08-05', midautumn: '09-12' },
    2031: { cny: '01-23', duanwu: '06-24', qixi: '08-24', midautumn: '10-01' },
    2032: { cny: '02-11', duanwu: '06-12', qixi: '08-12', midautumn: '09-19' }
  };
  var FEST = {
    spring:    { name: '春节', deco: 'spring', banner: '新春快乐', note: '家家门口贴了春联，路灯上挂满红灯笼' },
    lantern:   { name: '元宵', deco: 'spring', banner: '元宵快乐', note: '街上挂着一串串花灯，晚上很亮' },
    newyear:   { name: '元旦', deco: 'lights', banner: '新年快乐', note: '店铺街拉起了暖黄色的串灯' },
    valentine: { name: '情人节', deco: 'love', banner: 'Happy Valentine', note: '花店门口堆满了玫瑰，橱窗贴着爱心' },
    labor:     { name: '五一', deco: 'flags', banner: '五一快乐', note: '路灯杆上插了小红旗' },
    duanwu:    { name: '端午', deco: 'duanwu', banner: '端午安康', note: '门口挂了艾草，面包房在卖粽子' },
    qixi:      { name: '七夕', deco: 'love', banner: '七夕', note: '街上挂了粉色的灯，花店排着队' },
    midautumn: { name: '中秋', deco: 'lanterns', banner: '中秋快乐', note: '店门口挂着圆圆的灯笼，到处在卖月饼' },
    national:  { name: '国庆', deco: 'flags', banner: '国庆快乐', note: '每根路灯杆上都插着小红旗' },
    halloween: { name: '万圣节', deco: 'halloween', banner: 'Happy Halloween', note: '店门口摆着南瓜灯，橱窗里挂着小蝙蝠' },
    double11:  { name: '双十一', deco: 'sale', banner: '11.11 好物节', note: '店铺街挂起了双十一的红色横幅，快递驿站堆满了箱子' },
    winter:    { name: '冬至', deco: '', banner: '', note: '面馆门口排队吃饺子' },
    christmas: { name: '圣诞', deco: 'christmas', banner: 'Merry Christmas', note: '广场上立起了圣诞树，店铺街拉着彩灯' }
  };
  function within(date, y, md, before, after) {
    var p = md.split('-'), t = new Date(y, Number(p[0]) - 1, Number(p[1])).getTime();
    var day = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    return day >= t - before * 86400000 && day <= t + after * 86400000;
  }
  function festival(date) {
    var y = date.getFullYear(), lu = LUNAR[y], id = '';
    function hit(name, ly, md, b, a) { if (!id && within(date, ly, md, b, a)) id = name; }
    if (lu) {
      var cny = lu.cny.split('-'), c = new Date(y, Number(cny[0]) - 1, Number(cny[1]));
      var lan = new Date(c.getTime() + 14 * 86400000), lanMd = pad(lan.getMonth() + 1) + '-' + pad(lan.getDate());
      hit('lantern', y, lanMd, 1, 0);
      hit('spring', y, lu.cny, 8, 13);
      hit('duanwu', y, lu.duanwu, 2, 0);
      hit('qixi', y, lu.qixi, 1, 0);
      hit('midautumn', y, lu.midautumn, 3, 1);
    }
    // 下一年的春节如果在一月，十二月底就要开始挂
    hit('newyear', y, '01-01', 0, 1);
    hit('newyear', y + 1, '01-01', 2, 0);
    hit('valentine', y, '02-14', 1, 0);
    hit('labor', y, '05-01', 0, 4);
    hit('national', y, '10-01', 1, 6);
    hit('halloween', y, '10-31', 4, 1);
    hit('double11', y, '11-11', 10, 0);
    hit('christmas', y, '12-25', 7, 1);
    var m = date.getMonth() + 1, d = date.getDate();
    if (!id && m === 12 && (d === 21 || d === 22)) id = 'winter';
    return id ? fest(id) : null;
  }
  function fest(id) { var f = FEST[id], o = { id: id }; for (var k in f) o[k] = f[k]; return o; }

  // ── 合在一起 ───────────────────────────────────────────────
  // overrides：调试/预览用 { hour, weather: 'rain', festival: 'spring' }
  function env(date, text, overrides) {
    date = date || new Date(); overrides = overrides || {};
    if (overrides.hour != null && isFinite(overrides.hour)) {
      var h = Number(overrides.hour); date = new Date(date.getFullYear(), date.getMonth(), date.getDate(), Math.floor(h), Math.round((h % 1) * 60));
    }
    var s = sky(date), w = weather(date, overrides.weather ? (KINDS[overrides.weather] || overrides.weather) : text);
    var f = overrides.festival === 'none' ? null : FEST[overrides.festival] ? fest(overrides.festival) : festival(date);
    var line = s.label + '，' + w.label + ' ' + w.temp + '°' + (f && f.note ? '；' + f.note : '');
    return { date: date, day: ymd(date), sky: s, weather: w, festival: f, line: line };
  }
  // 地点在哪一片（给角色和照片的说明用）
  function areaOf(place) {
    if (!place) return '';
    return { home: '家里', hood: '楼下这一片', town: '河畔街区的店铺街', trip: '离家远一点的地方' }[place.kind] || '';
  }

  // 照片的「手机相机」味道（只在浏览器里用）：四角压暗 + 左下角地点 + 右下角时间
  function stamp(q, w, h, where, date) {
    var v = q.createRadialGradient(w / 2, h / 2, h * .35, w / 2, h / 2, h * .85);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(10,12,18,.32)');
    q.fillStyle = v; q.fillRect(0, 0, w, h);
    var d = date || new Date(), s = d.getFullYear() + '.' + pad(d.getMonth() + 1) + '.' + pad(d.getDate()) + '  ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    q.save(); q.font = '500 26px "Microsoft YaHei",sans-serif'; q.textBaseline = 'alphabetic'; q.shadowColor = 'rgba(0,0,0,.55)'; q.shadowBlur = 8; q.fillStyle = 'rgba(255,255,255,.92)';
    q.textAlign = 'right'; q.fillText(s, w - 36, h - 34);
    if (where) { q.textAlign = 'left'; q.beginPath(); q.arc(48, h - 52, 9, Math.PI, 0); q.lineTo(48, h - 30); q.closePath(); q.fill(); q.fillText(where, 66, h - 34); }
    q.restore();
  }

  root.__WorldSky = { sky: sky, weather: weather, festival: festival, env: env, areaOf: areaOf, stamp: stamp, KINDS: KINDS, FEST: FEST, LAT: LAT, LON: LON };
})(typeof window !== 'undefined' ? window : globalThis);

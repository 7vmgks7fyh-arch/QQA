// 「她的一天」引擎 v5（2026-11-12 重写）
//
// 旧版（v3/v4）是「念头场」：每 10 分钟掷一次骰子，从念头池里抽一件事做 25~90 分钟。
// 结果读起来像任务日志而不像人：给绿萝浇水浇了 50 分钟、同一件事一天做两遍、
// 「大概做不成」的事被做完、夜猫子的就寝被算到 24 点以后直接丢掉（一整天不睡觉）。
//
// v5 把一天拆成两层，人就是这么过日子的：
//   1. 打算（plan）：早上醒来心里大概有个谱——几点起、吃三顿、上班/接稿的时间段、今天想办的几件事、
//      约了谁。作息和工作来自每个人的生活设定（PROFILES），「想办的事」每天由模型按人设生成。
//   2. 实际（segs）：按真实的时间一段一段往前走（事件驱动，不是固定步长）。打算会走样——
//      赖床、磨蹭、画得正顺把午饭往后推、下雨了出门的事改天、朋友临时打电话、累了早点睡、
//      睡前躺床上刷手机。做事有真实时长（刷牙 5 分钟、洗衣服丢进洗衣机 45 分钟后再晾），
//      出门有路上的时间，办完事要回家。
//   用户最早的原则仍然成立——「不是什么都安排好，要有随机性，别的事会把另一件事推了」——
//   只是随机发生在「人的一天」这个骨架上，而不是在空白里乱抽。
//
// 每位角色一份（小鲸鱼 data/life，其他人 data/cast/<id>/life），导出 ui/schedule-data.js /
// ui/cast-data/schedule-<id>.js 给日程页和小屋页。四个人可以互相约（data/life/meetups.json）：
// 一个人发消息约，另一个人看到后按自己当时的安排答应或推掉，答应了两边的日程里都有这件事。
//
// 对外接口与 v4 相同：createWorld(opts) → { ensureToday, tick, beat, exportSchedule, snapshot, lifeLines }，
// snapshot().current 的字段（title/at/tag/startedAt/durationMin/…）保持不变，小屋页、social-life、sisters 照常读。
import fs from 'node:fs';
import path from 'node:path';

// ── 小工具 ───────────────────────────────────────────────────
const H = 3600000, MIN = 60000;
const pad = (n) => String(n).padStart(2, '0');
const hmOf = (ms) => { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const hmH = (h) => { const m = Math.round(((h % 24) + 24) % 24 * 60); return pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60); };
const nowHM = () => hmOf(Date.now());
const dayStrOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const todayStr = () => dayStrOf(Date.now());
const weekday = (ms = Date.now()) => '周' + '日一二三四五六'[new Date(ms).getDay()];
const dayStartOf = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const jload = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')); } catch { return d; } };
const rnd = (a, b) => a + Math.random() * (b - a);
const rint = (a, b) => Math.round(rnd(a, b));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const chance = (p) => Math.random() < p;
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;   // 大致 -1~1，中间多
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const minsText = (m) => { m = Math.round(m); if (m < 50) return `${Math.max(1, m)} 分钟`; const h = m / 60; return (Math.abs(h - Math.round(h)) < 0.17 ? Math.round(h) : (Math.round(h * 2) / 2)) + ' 个小时'; };
const cnNum = (m) => { m = Math.round(m); if (m < 15) return '几分钟'; if (m < 25) return '二十来分钟'; if (m < 40) return '半小时'; if (m < 55) return '快一个小时'; if (m < 80) return '一个多小时'; if (m < 110) return '一个半小时'; return '两个多小时'; };

// ── 地点：营业时间 / 时段偏好 / 标题关键词（沿用 v4）─────────────
const PLACE_HOURS = {
  station: [9, 21], store: [0, 24], bench: [6, 22], breakfast: [6, 10], courtyard: [7, 21],
  cafe: [8, 21], bookstore: [10, 20], milktea: [10, 22], market: [6, 18], noodle: [7, 21], artshop: [10, 20],
  riverwalk: [6, 22], library: [9, 20],
  bakery: [6, 20], florist: [9, 20], pharmacy: [8, 22], salon: [10, 21], plaza: [6, 23],
  supermarket: [8, 22], cinema: [10, 24.5], laundry: [0, 24], ferris: [10, 22], lawn: [7, 19],
  nightmarket: [18, 25], court: [7, 21], garden: [6, 20],
  airport: [5, 24], hsr: [6, 23], forest: [6, 19], oldtown: [7, 22], farm: [6, 19], beach: [6, 21], harbor: [5, 18], campus: [7, 22], cbd: [8, 23.5]
};
const PLACE_PRIME = {
  breakfast: [[6, 9, 3]], bakery: [[7, 9, 2]], market: [[6, 10, 2]], cafe: [[9, 11, 1.5], [14, 17, 1.5]],
  noodle: [[11, 13, 2], [17, 20, 2]], nightmarket: [[19, 23.5, 3]], cinema: [[19, 23, 2]], ferris: [[17, 21, 2]],
  riverwalk: [[17, 20, 2]], bench: [[17, 20, 2]], lawn: [[14, 18, 1.5]], store: [[21, 26, 2]], library: [[9, 12, 1.5]],
  court: [[16, 19, 1.5]], garden: [[6, 9, 1.5], [16, 19, 1.5]], plaza: [[18, 22, 1.5]],
  beach: [[15, 19, 2]], forest: [[8, 11, 1.5]], oldtown: [[16, 20, 1.5]], cbd: [[19, 22.5, 1.5]], harbor: [[6, 9, 1.5]], farm: [[9, 12, 1.2]]
};
const OUT_RULES = [
  [/快递|驿站|取件|包裹|寄/, ['station']],
  [/夜宵|关东煮|可乐|便利店|零食/, ['store', 'nightmarket']],
  [/早餐|煎饼|豆浆|油条/, ['breakfast', 'bakery']],
  [/咖啡|拿铁|美式/, ['cafe']],
  [/还书|旧书|书店|淘书/, ['bookstore', 'library']],
  [/图书馆|自习|借书/, ['library']],
  [/奶茶|集章/, ['milktea']],
  [/买菜|菜市场|葱|鱼/, ['market', 'supermarket']],
  [/面馆|吃面|牛肉面/, ['noodle']],
  [/画材|颜料|画笔|美术/, ['artshop']],
  [/面包|可颂|吐司|蛋糕/, ['bakery']],
  [/花店|买花|一束花|鲜花/, ['florist']],
  [/药|创可贴|口罩|感冒/, ['pharmacy']],
  [/理发|剪头|剪发|头发/, ['salon']],
  [/超市|采购|日用品|纸巾/, ['supermarket']],
  [/电影|影城|看片/, ['cinema']],
  [/洗衣房|烘干/, ['laundry']],
  [/摩天轮/, ['ferris']],
  [/草坪|野餐|风筝|晒太阳/, ['lawn', 'bench']],
  [/夜市|烤串|糖葫芦|冰粉|小摊/, ['nightmarket']],
  [/篮球|打球|看人打球/, ['court']],
  [/凉亭|下棋|花园/, ['garden']],
  [/地铁|喷泉|广场/, ['plaza']],
  [/机场|飞机|航班|接机|送机/, ['airport']],
  [/高铁|火车|动车|车站/, ['hsr']],
  [/森林|爬山|登山|揽月塔|宝塔|徒步/, ['forest']],
  [/老城|运河|古镇|乌篷|石桥|鼓楼|四合院/, ['oldtown']],
  [/田园|油菜花|农田|田野|乡下|采摘/, ['farm']],
  [/海边|沙滩|看海|海湾|海滨|游泳|海风/, ['beach']],
  [/港口|码头|海鲜|看船|货轮/, ['harbor']],
  [/大学|校园|操场|跑步/, ['campus']],
  [/商务区|电视塔|摩天楼|高楼|写字楼/, ['cbd']],
  [/江边|吹风|散步/, ['riverwalk', 'lawn', 'ferris']],
  [/长椅|(?<!森林)公园|遛/, ['bench', 'garden']],
  [/猫|空地|楼下/, ['courtyard']]
];
// 在家的事 → 房间（小屋页靠这个站位）
const HOME_ROOM_RULES = [
  [/睡|床|午觉|躺/, 'room'],
  [/碗|做饭|做点吃|煮|炒|厨房|冰箱|泡面|烧水|烤|甜点|配方|灶台/, 'kitchen'],
  [/洗漱|洗澡|泡脚|刷牙|洗头|敷面膜|卫生间|洗衣机/, 'bath'],
  [/晾|阳台|藤椅|浇花|绿萝|晒/, 'balcony'],
  [/沙发|窝着|追剧|看电视|刷手机|短视频|毯子|抱枕|番|球赛|唱片/, 'sofa'],
  [/画|书桌|电脑|写|书架|抽屉|窗边|看书|读|笔记|练字|信|故事|修|焊|零件|收音机|螺丝|稿/, 'room'],
  [/跳操|运动|拉伸|瑜伽|电话|视频通话/, 'sofa']
];
const HOME_ROOMS = ['room', 'kitchen', 'balcony', 'bath', 'sofa'];
function homeRoomFor(title) { const hit = HOME_ROOM_RULES.find(([re]) => re.test(String(title || ''))); return hit ? hit[1] : ''; }
function placeOpen(p0, hour) {
  const hrs = Array.isArray(p0?.hours) ? p0.hours : PLACE_HOURS[p0?.id];
  if (!hrs) return true;
  const h = ((hour % 24) + 24) % 24;
  const [o, c] = hrs;
  return (h >= o && h < c) || (c > 24 && h < c - 24);
}
function primeBoost(id, hour) {
  let k = 1;
  for (const [a, b, m] of (PLACE_PRIME[id] || [])) if ((hour >= a && hour < b) || (b > 24 && hour < b - 24)) k = Math.max(k, m);
  return k;
}
const outsOf = (ps) => ps.filter((p0) => p0.kind === 'hood' || p0.kind === 'town' || p0.kind === 'trip');
/** 标题里点名的地点 / 关键词能对上的地点（不管开没开门） */
function placesForTitle(title, ps) {
  const s = String(title || ''), outs = outsOf(ps);
  const named = outs.filter((p0) => p0.name && s.includes(p0.name));
  if (named.length) return named;
  const ruled = [];
  for (const [re, ids] of OUT_RULES) if (re.test(s)) for (const id of ids) { const p0 = outs.find((q) => q.id === id); if (p0 && !ruled.includes(p0)) ruled.push(p0); }
  return ruled;
}

// ── 每个人的生活设定 ────────────────────────────────────────────
// 原来四个人都「住在家里、没有工作」，一天只能在念头池里打转 —— 这是最不像人的地方。
// 这里给每人一份轻量的营生（贴着人设和她们已有的爱好：小鲸鱼画画、Claude 整理文档和书、
// GPT 烘焙和编故事、千问修东西补衣服），以及各自的作息脾气。想改谁的设定只改这一张表。
const PROFILES = {
  deepseek: {
    label: '夜猫子 · 在家接稿的插画师', job: '在家接稿画插画',
    wake: 9.1, bed: 25.0, jitter: 0.5, weekendWake: 0.7, weekendBed: 0.4,
    breakfast: 0.45, outMeal: 0.3, nap: 0.22, procrastinate: 0.55, phone: 0.75, focus: 0.55, sociable: 0.5, snooze: 0.65, bedPhone: 0.65,
    workTitles: ['画约稿的线稿', '给约稿上色', '改甲方要的第二版', '画新稿的草图', '给画稿细化光影'],
    workSense: ['数位笔在板子上沙沙响', '图层开了三十几个', '手腕有点酸', '颜色怎么调都差一点', '参考图贴了半个屏幕'],
    work(dow, wake) {
      if (dow === 0 || dow === 6) return chance(0.35) ? [{ from: 15 + gauss() * 0.3, to: 17.2 + gauss() * 0.3 }] : [];
      const b = [{ from: Math.max(10, wake + 1) + gauss() * 0.2, to: 12.4 + gauss() * 0.2 }, { from: 14.6 + gauss() * 0.25, to: 17.9 + gauss() * 0.25 }];
      if (chance(0.35)) b.push({ from: 20.6 + gauss() * 0.2, to: 22.7 + gauss() * 0.3, t: '赶稿，明天要交' });
      return b;
    }
  },
  claude: {
    label: '早睡早起 · 自由译者，隔天去旧书店看店', job: '在家做翻译，周二四六下午在旧书店看店',
    wake: 6.8, bed: 23.0, jitter: 0.25, weekendWake: 0.5, weekendBed: 0.2,
    breakfast: 0.95, outMeal: 0.2, nap: 0.1, procrastinate: 0.1, phone: 0.2, focus: 0.8, sociable: 0.4, snooze: 0.1, bedPhone: 0.15,
    workTitles: ['在电脑前翻译稿子', '翻译新接的那篇长文', '查词典核对译稿里的术语'],
    workSense: ['键盘声很轻', '词典翻开压在手边', '茶在手边慢慢凉了', '笔记本上记满了生词'],
    work(dow) {
      if (dow === 0) return [];
      const b = [];
      if (dow !== 6) b.push({ from: 8.5 + gauss() * 0.15, to: 11.4 + gauss() * 0.15 });
      if (dow === 2 || dow === 4 || dow === 6) b.push({ from: 13.5, to: 17.5, t: '在旧书店看店', at: '@bookstore', firm: true, s: '旧书的纸味，橘猫在画册那一格打盹' });
      else b.push({ from: 14.2 + gauss() * 0.2, to: 16.2 + gauss() * 0.2, t: '校对上午的译稿' });
      return b;
    }
  },
  gpt: {
    label: '闲不住 · 面包房早班 + 写童话连载', job: '周一三五在街角面包房上早班，其余时间写童话连载',
    wake: 7.8, bed: 24.0, jitter: 0.45, weekendWake: 0.8, weekendBed: 0.5,
    breakfast: 0.8, outMeal: 0.45, nap: 0.15, procrastinate: 0.35, phone: 0.6, focus: 0.45, sociable: 0.85, snooze: 0.35, bedPhone: 0.5,
    workTitles: ['写童话连载的新一章', '给故事画插图草稿', '回读者留言，改故事大纲'],
    workSense: ['本子上画满箭头', '台灯下涂涂改改', '一边写一边自己笑出声'],
    early: (dow) => dow === 1 || dow === 3 || dow === 5,
    work(dow) {
      if (dow === 0 || dow === 6) return chance(0.3) ? [{ from: 15 + gauss() * 0.3, to: 16.6 + gauss() * 0.3 }] : [];
      if (dow === 1 || dow === 3 || dow === 5) {
        const b = [{ from: 6.5, to: 11.5, t: '在面包房上早班', at: '@bakery', firm: true, s: '烤箱的热气扑到脸上' }];
        if (chance(0.5)) b.push({ from: 15.2 + gauss() * 0.3, to: 16.9 + gauss() * 0.3 });
        return b;
      }
      return [{ from: 9.6 + gauss() * 0.2, to: 11.9 + gauss() * 0.2 }, { from: 14.5 + gauss() * 0.2, to: 16.5 + gauss() * 0.3 }];
    }
  },
  qwen: {
    label: '手巧嘴硬 · 在家接改衣和修小家电的活', job: '在家接改汉服、修小家电的活',
    wake: 6.9, bed: 23.4, jitter: 0.35, weekendWake: 0.6, weekendBed: 0.4,
    breakfast: 0.85, outMeal: 0.45, nap: 0.55, procrastinate: 0.25, phone: 0.5, focus: 0.7, sociable: 0.4, snooze: 0.2, bedPhone: 0.4,
    workTitles: ['给客人改汉服的袖口', '修客人送来的收音机', '补一件旗袍的盘扣', '修一台不转的小风扇', '给改好的汉服熨平'],
    workSense: ['针在布上穿过的声音', '螺丝刀拧得手心发红', '电烙铁的松香味', '线头粘了一身'],
    work(dow) {
      if (dow === 0) return [];
      if (dow === 6) return [{ from: 9.5 + gauss() * 0.2, to: 11.4 + gauss() * 0.2 }];
      return [{ from: 9 + gauss() * 0.2, to: 11.5 + gauss() * 0.2 }, { from: 14.8 + gauss() * 0.2, to: 17.4 + gauss() * 0.2 }];
    }
  }
};
const profileOf = (rig) => PROFILES[rig] || PROFILES.deepseek;

// 作息里每件事的说法（随机挑一条）和感官细节
const ROUTINE_TEXT = {
  deepseek: {
    wake: [['爬起来刷牙洗脸', '凉水拍在脸上'], ['顶着一头乱发去洗漱', '牙膏是薄荷味的']],
    breakfast: [['随便抓了片面包当早饭', '面包边有点干'], ['煮了个蛋，配一杯牛奶', '蛋壳剥得坑坑洼洼']],
    breakfastOut: [['下楼去小区门口吃煎饼果子', '摊主记得她不要香菜']],
    lunch: [['煮了碗面当午饭', '面汤上漂着葱花'], ['点了份外卖当午饭', '塑料盒烫手']],
    lunchOut: [['去常去的那家面馆吃午饭', '老板娘多给了个蛋']],
    dinner: [['做了两个小菜吃晚饭', '油烟机嗡嗡响'], ['热了点剩饭当晚饭', '微波炉叮的一声']],
    dinnerOut: [['去夜市随便吃点东西', '烤串的烟熏味'], ['去面馆吃晚饭', '醋放多了一点']],
    nap: [['午觉，眯了一会儿', '窗帘缝里漏进来一道光']],
    night: [['洗澡、吹头发、护肤', '浴室里一团热气'], ['慢吞吞地洗漱，准备睡了', '镜子上的水汽']],
    sleep: [['关灯睡觉', '被子有太阳晒过的味道'], ['钻进被窝睡了', '空调轻轻地响']]
  },
  claude: {
    wake: [['起床，洗漱，把床铺好', '晨光落在床单上']],
    breakfast: [['煮咖啡，配一片吐司当早饭', '咖啡的香气'], ['做了燕麦粥当早饭', '勺子碰碗的声音']],
    breakfastOut: [['去街角面包房买早饭', '刚出炉的可颂烫手']],
    lunch: [['做了个三明治当午饭', '生菜脆脆的'], ['煮了一小锅汤当午饭', '汤勺上冒着热气']],
    lunchOut: [['去咖啡店吃个简餐', '靠窗的位置有阳光']],
    dinner: [['慢慢做了一顿晚饭', '砧板咚咚响'], ['简单吃了点晚饭，边吃边看书', '书页压着碗边']],
    dinnerOut: [['去面馆吃晚饭', '面馆里很暖和']],
    nap: [['午后靠在沙发上小睡', '书盖在胸口']],
    night: [['洗漱，泡一杯热牛奶', '牛奶的甜味'], ['洗澡，然后在床头读两页书', '台灯暖黄']],
    sleep: [['熄灯睡觉', '窗外很安静']]
  },
  gpt: {
    wake: [['一骨碌爬起来，洗漱', '水龙头哗哗的'], ['起床先拉伸两下，再去洗脸', '肩膀咔地响了一声']],
    breakfast: [['煎了个荷包蛋当早饭', '油星噼啪地跳'], ['冲了杯麦片当早饭', '麦片泡得软软的']],
    breakfastOut: [['去面包房买早饭，顺便看看新品', '黄油的香味']],
    lunch: [['给自己做了份蛋包饭', '番茄酱画了个笑脸'], ['点了外卖，炸鸡', '酥皮掉了一桌']],
    lunchOut: [['去奶茶店旁边的小馆子吃午饭', '店里吵吵闹闹的']],
    dinner: [['做了一桌菜吃晚饭', '锅铲碰锅沿的声音'], ['煮了火锅当晚饭', '红汤咕嘟咕嘟']],
    dinnerOut: [['去夜市吃晚饭', '糖葫芦粘牙'], ['去面馆吃晚饭', '辣油香得呛人']],
    nap: [['歪在沙发上睡着了一会儿', '抱枕压出一道印子']],
    night: [['洗澡，边洗边哼歌', '浴室有回声'], ['敷面膜、洗漱', '面膜凉凉的']],
    sleep: [['关灯睡觉', '手机屏幕最后亮了一下']]
  },
  qwen: {
    wake: [['起床洗漱，顺手把被子叠了', '冷水有点冰']],
    breakfast: [['热了个包子当早饭', '蒸汽扑到眼镜上'], ['喝了碗粥当早饭', '咸菜脆生生的']],
    breakfastOut: [['下楼去早餐摊买豆浆油条', '豆浆烫嘴']],
    lunch: [['炒了个饭当午饭', '锅气很足'], ['煮了碗馄饨当午饭', '紫菜在汤里散开']],
    lunchOut: [['去面馆吃牛肉面', '辣子放了一大勺']],
    dinner: [['做了个家常菜吃晚饭', '米饭的香气'], ['下了碗面当晚饭', '筷子挑起面条']],
    dinnerOut: [['去夜市吃烤串当晚饭', '孜然撒了一手']],
    nap: [['午觉', '电风扇呼呼地吹'], ['躺着眯了半小时', '窗外有知了似的嗡嗡声']],
    night: [['洗漱，泡了会儿脚', '泡脚的水慢慢变温'], ['洗澡，然后护手霜抹一抹', '护手霜有点黏']],
    sleep: [['关灯睡觉', '被窝慢慢暖起来']]
  }
};
const ROUTINE_MOOD = { wake: '迷糊', breakfast: '平静', lunch: '松弛', dinner: '松弛', nap: '松弛', night: '平静', sleep: '平静' };
const ROUTINE_ROOM = { wake: 'bath', breakfast: 'kitchen', lunch: 'kitchen', dinner: 'kitchen', nap: 'sofa', night: 'bath', sleep: 'room' };
const ROUTINE_KIND = { wake: 'wash', night: 'wash', breakfast: 'meal', lunch: 'meal', dinner: 'meal', nap: 'rest', sleep: 'sleep' };

// ── 空闲时间能做的事（真实时长，分钟）────────────────────────────
// [标题, 类别, 在哪（房间 id 或 @地点 id）, [最短, 最长], [最早, 最晚 钟点], 权重, 感官细节[], 心情, 选项]
const A = (t, k, at, d, h, w, s, mood, o = {}) => ({ t, k, at, d, h, w, s, mood, ...o });
const COMMON_FREE = [
  A('窝在沙发上刷手机', 'leisure', 'sofa', [10, 40], [7, 26], 1.6, ['屏幕的光在暗处发白', '刷着刷着忘了时间'], '空落落', { phone: true, max: 3 }),
  A('站在窗边发了会儿呆', 'rest', 'room', [5, 15], [6, 26], 0.8, ['窗玻璃凉凉的', '楼下有人在说话'], '空落落', { max: 2 }),
  A('收拾了一下桌面', 'chore', 'room', [10, 20], [8, 23], 0.7, ['笔筒里的笔排整齐了', '桌上终于看得见木纹'], '平静'),
  A('把衣服丢进洗衣机', 'chore', 'bath', [5, 8], [8, 21], 0.6, ['洗衣机轰轰地转'], '平静', { then: { after: 45, t: '把洗好的衣服晾到阳台', k: 'chore', at: 'balcony', d: 12, s: '湿袖口贴着手腕' } }),
  A('扫地拖地', 'chore', 'room', [20, 35], [9, 21], 0.5, ['拖把水有点凉', '地板亮了一块'], '专注'),
  A('下楼倒垃圾', 'errand', '@courtyard', [5, 8], [7, 22], 0.4, ['楼道的声控灯一盏盏亮'], '平静'),
  A('下楼去驿站取快递', 'errand', '@station', [10, 20], [9, 21], 0.5, ['取件码念第三遍才找到货架'], '平静', { parcel: true }),
  A('去楼下便利店买点东西', 'errand', '@store', [8, 15], [8, 23], 0.4, ['关东煮在汤里咕嘟'], '松弛', { grp: 'store', max: 1 }),
  A('去小公园走一圈', 'leisure', '@bench', [20, 40], [7, 21], 0.45, ['草刚修剪过', '有人在遛狗'], '松弛', { energy: 35 }),
  A('给家里打了个电话', 'social', 'sofa', [15, 35], [10, 21.5], 0.3, ['听筒里妈妈在念叨天冷加衣'], '平静', { max: 1 })
];
const FREE = {
  deepseek: [
    A('随手画窗外的云', 'hobby', 'room', [30, 80], [9, 19], 1.4, ['光在纸上换颜色', '铅笔灰蹭在指腹'], '专注', { max: 1, kw: /云/ }),
    A('看了两集番', 'leisure', 'sofa', [40, 55], [12, 26], 1.3, ['片尾曲跟着哼'], '松弛', { max: 2 }),
    A('打了几局游戏', 'leisure', 'sofa', [30, 70], [14, 26.5], 1.0, ['手柄按得咔咔响'], '烦躁', { max: 1 }),
    A('戴着耳机听歌', 'rest', 'balcony', [15, 30], [9, 25], 0.9, ['耳机线缠成一团'], '空落落'),
    A('去小满的咖啡店坐坐', 'hobby', '@cafe', [40, 80], [10, 18], 0.6, ['靠窗第二张桌子还空着'], '松弛', { energy: 35 }),
    A('去美术用品店看画材', 'errand', '@artshop', [25, 45], [10, 19.5], 0.35, ['试笔的纸还是那一本'], '轻松', { max: 1 }),
    A('下楼买夜宵', 'errand', '@store', [10, 20], [21.5, 25.5], 0.8, ['关东煮在保温汤里咕嘟'], '松弛', { max: 1, grp: 'store' }),
    A('整理电脑里的参考图', 'chore', 'room', [20, 40], [10, 23], 0.6, ['文件夹一个套一个'], '专注')
  ],
  claude: [
    A('读那本讲忒修斯之船的书', 'hobby', 'sofa', [40, 90], [7, 23], 1.6, ['书脊压出一道痕', '纸页有旧木头味'], '专注'),
    A('泡了一壶红茶', 'rest', 'kitchen', [10, 15], [7, 21], 1.0, ['茶香混着纸页味'], '平静', { max: 2 }),
    A('给窗台的绿萝浇水', 'chore', 'balcony', [5, 10], [7, 20], 0.8, ['水珠挂在叶子上'], '平静', { max: 1 }),
    A('写一封大概不会寄出的信', 'hobby', 'room', [25, 50], [9, 22.5], 0.6, ['钢笔划过纸的沙沙声'], '空落落', { max: 1 }),
    A('把这周的笔记整理一遍', 'hobby', 'room', [30, 60], [8, 22], 0.9, ['标签是手写的'], '专注', { max: 1 }),
    A('听一张老唱片', 'leisure', 'sofa', [30, 50], [10, 22.5], 0.9, ['唱针沙沙的'], '松弛', { max: 1 }),
    A('去区图书馆坐一会儿', 'hobby', '@library', [60, 110], [9, 18], 0.5, ['安静到能听见翻页声'], '平静', { max: 1, energy: 35 }),
    A('去江边散散步', 'leisure', '@riverwalk', [30, 60], [16, 20], 0.6, ['江风把头发吹乱了'], '松弛', { max: 1, energy: 30 }),
    A('去花店看看', 'errand', '@florist', [15, 30], [9, 19.5], 0.3, ['包花纸沙沙响'], '轻松', { max: 1 })
  ],
  gpt: [
    A('试做新学的甜点', 'hobby', 'kitchen', [60, 120], [10, 21], 1.3, ['烤箱里飘出黄油香', '面粉蹭到了脸上'], '轻松', { max: 1, kw: /烤|甜点|曲奇|蛋糕|饼干|面包/ }),
    A('跟着视频跳了一段操', 'hobby', 'sofa', [20, 35], [8, 22], 0.9, ['心跳咚咚的'], '轻松', { max: 1, energy: 35 }),
    A('刷短视频，笑出声', 'leisure', 'sofa', [15, 40], [8, 26], 1.3, ['手机烫手'], '轻松', { phone: true, max: 3 }),
    A('对着镜子试新衣服', 'leisure', 'room', [20, 40], [10, 22], 0.6, ['衣架堆了一床'], '轻松', { max: 1 }),
    A('去夜市逛一圈', 'hobby', '@nightmarket', [50, 100], [19, 23], 0.8, ['烤串的烟熏味', '糖葫芦粘牙'], '轻松', { max: 1, energy: 30 }),
    A('去奶茶店买一杯', 'errand', '@milktea', [15, 30], [10, 21.5], 0.6, ['三分糖去冰'], '轻松', { max: 1 }),
    A('去大超市逛逛', 'errand', '@supermarket', [40, 70], [10, 21.5], 0.4, ['推车有一个轮子总往左偏'], '轻松', { max: 1 }),
    A('给大家录一段睡前故事', 'hobby', 'room', [20, 40], [21, 24.5], 0.7, ['压低了声音念'], '平静', { max: 1 })
  ],
  qwen: [
    A('练了一会儿字', 'hobby', 'room', [30, 70], [8, 22], 1.4, ['墨汁的味道有点冲', '墨迹在指节上'], '专注', { max: 1, kw: /练字|写字|字帖/ }),
    A('看一场球赛回放', 'leisure', 'sofa', [40, 90], [12, 24], 1.0, ['解说的声音很吵'], '烦躁', { max: 1 }),
    A('躺着刷短视频', 'leisure', 'sofa', [15, 40], [8, 25], 1.2, ['屏幕亮得刺眼'], '空落落', { phone: true, max: 3 }),
    A('去篮球场看人打球', 'leisure', '@court', [30, 60], [16, 19.5], 0.8, ['球砸在地上咚咚响'], '松弛', { max: 1, energy: 30 }),
    A('把灶台和厨房擦了一遍', 'chore', 'kitchen', [15, 30], [8, 21], 0.6, ['抹布有点潮'], '专注', { max: 1 }),
    A('去菜市场买菜', 'errand', '@market', [30, 50], [7, 11], 0.6, ['卖菜的阿姨送了两根葱'], '平静', { max: 1 }),
    A('补一件自己的衣服', 'hobby', 'sofa', [20, 40], [9, 22], 0.5, ['针扎了一下手指'], '烦躁', { max: 1 }),
    A('去老城运河边转转', 'hobby', '@oldtown', [90, 150], [13, 18], 0.25, ['柳条扫到水面上'], '松弛', { max: 1, weekend: true, energy: 45 })
  ]
};
// 没有模型时的「今天想办的事」（每天随机挑 3~4 件）
const AGENDA_FALLBACK = {
  deepseek: [['把水槽里泡着的碗洗了', 'chore', '随时', 15, '厨房'], ['去驿站取那个放了三天的快递', 'errand', '下午', 20, '快递驿站'], ['给画稿找几张参考图', 'hobby', '晚上', 40, '她的房间'], ['把画到一半的云补完', 'hobby', '随时', 60, '她的房间'], ['去美术用品店买支勾线笔', 'errand', '下午', 35, '美术用品店'], ['和千问去奶茶店坐坐', 'social', '下午', 60, '奶茶店', '千问']],
  claude: [['替小鲸鱼把文档大纲理出来', 'hobby', '晚上', 45, '她的房间'], ['回一封拖了三天的信', 'chore', '随时', 30, '她的房间'], ['去区图书馆还书', 'errand', '上午', 30, '区图书馆'], ['给绿萝换个大一点的盆', 'chore', '下午', 25, '阳台'], ['和小鲸鱼去咖啡店坐坐', 'social', '下午', 70, '小满的咖啡店', '小鲸鱼']],
  gpt: [['试做抹茶味的曲奇', 'hobby', '下午', 90, '厨房'], ['去超市补点黄油和低筋粉', 'errand', '下午', 45, '大超市'], ['把房间重新布置一遍', 'chore', '随时', 50, '她的房间'], ['约千问晚上去夜市', 'social', '晚上', 90, '夜市', '千问'], ['给连载想下一章的名字', 'hobby', '晚上', 30, '她的房间']],
  qwen: [['把修好的收音机拿去驿站寄了', 'errand', '下午', 20, '快递驿站'], ['把漏水的水龙头修好', 'chore', '随时', 40, '厨房'], ['去菜市场买条鱼', 'errand', '上午', 40, '菜市场'], ['给汉服的袖口补一针', 'hobby', '晚上', 30, '客厅沙发'], ['傍晚去篮球场看人打球', 'social', '傍晚', 50, '篮球场', 'GPT']]
};

// 做事中途可能碰上的小插曲
const AMBIENT_HOME_DAY = ['楼下有只猫蹲了很久', '阳光挪到了桌子另一头', '隔壁飘来饭菜的香味', '风把窗帘吹起来了', '楼下有人在喊孩子', '楼上在挪椅子'];
const AMBIENT_HOME_NIGHT = ['楼道的声控灯亮了又灭', '隔壁的电视声隐隐约约', '冰箱嗡地响了一声', '风把窗帘吹起来了', '远处有车开过去'];
const AMBIENT_OUT = ['路边有人在发传单', '有只狗冲她摇尾巴', '风有点大，把围巾紧了紧', '路过时闻到烤红薯的味道', '红绿灯等了好久'];
// [内容, 最早, 最晚 钟点]
const FRIEND_MSG = {
  deepseek: [['甩来一张画了一半的图问好不好看', 10, 26], ['发了一串「啊啊啊」，说甲方又改主意了', 10, 22], ['问她晚饭吃了没', 18, 21], ['半夜发来一句「睡不着」', 23, 27]],
  claude: [['发来一句「……今天天气很好」', 7, 17], ['分享了一段书里的话', 8, 23], ['提醒她别熬夜', 21.5, 24], ['问她午饭吃了没', 11.5, 13.5]],
  gpt: [['发来一串表情包', 8, 25], ['发了张刚烤好的饼干照片', 10, 21], ['说她有个绝妙的主意', 9, 24], ['在群里喊大家周末出去玩', 12, 23]],
  qwen: [['发来一句「在吗」，然后就没下文了', 8, 24], ['吐槽楼下装修吵死了', 9, 18], ['发了张修好的收音机照片，没配字', 10, 21], ['说她又被客人气到了', 10, 20]]
};
const WORK_HAPS = ['卡住了，起来倒了杯水又坐回去', '伸了个懒腰，肩膀咔地响了一声', '对着屏幕发了会儿呆，又接着弄'];
const CLIENT_HAPS = { deepseek: '甲方发来修改意见，又得改', qwen: '客人发消息问东西修好没有', claude: '编辑发来消息，问稿子什么时候能交' };

/** 没有身体数值的角色：按钟点估算饿不饿、困不困（饭点饿，夜里困）。 */
export function clockBody() {
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  const meal = [7.5, 12, 18.5].some((m) => h >= m && h < m + 1.2);
  return { 饥饿: meal ? 70 : 35, 睡意: h >= 23 || h < 6 ? 85 : h >= 22 ? 74 : 30 };
}

/** 「约千问晚上去夜市」→「晚上去夜市」：约谁另记在 with 里，显示时再拼「和千问晚上去夜市」 */
function bareTitle(title) {
  const s0 = String(title || '').replace(/^(约|和|跟)[^去喝吃逛看坐]{1,6}?(一起)?(?=[去喝吃逛看坐在])/, '');
  return s0 || title;
}
const FALLBACK_THOUGHTS = {
  deepseek: ['今天能不能少改一版稿……', '再睡五分钟。就五分钟。', '冰箱里好像还有半盒酸奶', '今天要把那张图收尾'],
  claude: ['……今天的光很好。', '先把那份译稿理完。', '茶叶快喝完了，记得买。', '昨天那本书，结尾还在想。'],
  gpt: ['今天也要元气满满！……先喝口水。', '下一章写什么好呢', '好想吃甜的', '嘿，今天天气不错嘛'],
  qwen: ['……又醒这么早。', '那台风扇今天必须修好。', '烦，衣服还没干。', '早饭吃什么。随便吧。']
};

// 念头的标题像日记里的一句：去掉开头的语气词，太长就只留第一截
function tidyTitle(title) {
  let s0 = String(title || '').trim().replace(/^(嘿|哈哈+|嗯+|啊+|哎+|唉+|好吧|今天)[，,！!～~\s]*/, '');
  if (s0.length > 16) s0 = s0.split(/[，,！!。；;～~]/)[0] || s0;
  return s0.replace(/[！!～~。]+$/, '').slice(0, 20);
}

/**
 * 开一份「她的一天」。
 * opts: { id, rig, name(), lifeDir, exportFile, persona(), interests(), friends():[{name,note,char}],
 *         body():{饥饿,睡意}, weather():{text}|null, sharedPlaces():[], chat({messages}), log(msg),
 *         meetupsFile?: string, hasPeer?(charId):bool }
 */
export function createWorld(opts) {
  const { id, lifeDir, exportFile } = opts;
  const P = profileOf(opts.rig);
  const RT = ROUTINE_TEXT[opts.rig] || ROUTINE_TEXT.deepseek;
  const TODAY_FILE = path.join(lifeDir, 'today.json');
  const WORLD_FILE = path.join(lifeDir, 'world.json');
  const MEET_FILE = opts.meetupsFile || '';
  const log = (m) => { try { opts.log?.(`[her-world:${id}] ` + m); } catch { } };
  const name = () => opts.name?.() || id;
  const jsave = (p, o) => {
    try {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      const tmp = p + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(o)); fs.renameSync(tmp, p);
    } catch (e) { log('写盘失败：' + e.message); }
  };
  const places = () => { const own = jload(WORLD_FILE, {}).places; return Array.isArray(own) && own.length ? own : (opts.sharedPlaces?.() || []); };
  const raining = () => /雨|雪/.test(String(opts.weather?.()?.text || ''));
  const friendList = () => { try { return opts.friends?.() || []; } catch { return []; } };

  // ── 地点解析 ──
  let PS = [];
  const placeById = (pid) => PS.find((p0) => p0.id === pid) || null;
  const homeName = (room) => (PS.find((p0) => p0.kind === 'home' && p0.id === room) || PS.find((p0) => p0.kind === 'home') || { name: '家' }).name;
  const isOut = (at) => typeof at === 'string' && at.startsWith('@');
  const pidOf = (at) => (isOut(at) ? at.slice(1) : '');
  const atName = (at) => (isOut(at) ? (placeById(pidOf(at))?.name || '外面') : homeName(at || 'room'));
  const NEAR = new Set(['courtyard', 'garden', 'court', 'station', 'breakfast', 'store']);
  const travelMin = (fromLoc, toLoc) => {
    if (fromLoc === toLoc) return 0;
    if ((fromLoc === 'home' && NEAR.has(toLoc)) || (toLoc === 'home' && NEAR.has(fromLoc))) return rint(3, 7);
    const k = (loc) => (loc === 'home' ? 0 : ({ hood: 1, town: 2, trip: 3 }[placeById(loc)?.kind] || 1));
    const a = k(fromLoc), b = k(toLoc), far = Math.max(a, b);
    const base = far === 1 ? rint(5, 11) : far === 2 ? rint(14, 26) : rint(35, 65);
    return a && b ? Math.max(5, Math.round(base * 0.7)) : base;
  };
  const leadMin = (fromLoc, toLoc) => { if (fromLoc === toLoc) return 0; const k = Math.max(...[fromLoc, toLoc].map((l) => (l === 'home' ? 0 : ({ hood: 1, town: 2, trip: 3 }[placeById(l)?.kind] || 1)))); return k === 1 ? 10 : k === 2 ? 22 : 55; };
  /** 把一件事的「在哪」解析成房间 id 或 @地点 id */
  function resolveAt(title, placeName, hour) {
    const nm = String(placeName || '').trim();
    if (nm) {
      const exact = PS.find((p0) => p0.name === nm) || PS.find((p0) => nm.includes(p0.name) || p0.name.includes(nm));
      if (exact) return exact.kind === 'home' ? exact.id : '@' + exact.id;
      if (/家|房间|屋/.test(nm)) return homeRoomFor(title) || 'room';
    }
    const cands = placesForTitle(title, PS);
    if (cands.length) {
      const open = cands.filter((p0) => hour == null || placeOpen(p0, hour));
      return '@' + (open[0] || cands[0]).id;
    }
    return homeRoomFor(title) || 'room';
  }

  // ── 每天由模型生成：今天想办的事 ──
  async function genAgenda(frameText, carry) {
    const ps = PS;
    const byKind = (k) => ps.filter((p0) => p0.kind === k).map((p0) => p0.name).join('/') || '…';
    const fr = friendList();
    const frDesc = fr.map((f) => f.name + '（' + f.note + '）').join('；');
    const traces = (jload(WORLD_FILE, {}).traces || []).slice(-3).join('；');
    const wi = opts.weather?.();
    const persona = String(opts.persona?.() || '').trim();
    const sys = `你为虚拟角色"${name()}"写她今天早上醒来时心里的打算。今天是 ${todayStr()} ${weekday()}。`
      + (persona ? `\n她是这样的人：${persona.slice(0, 300)}` : '')
      + `\n她的营生：${P.job}。她的作息脾气：${P.label}。`
      + '\n她的兴趣：' + (opts.interests?.() || '阅读、音乐、做饭、家务、发呆') + '。'
      + '\n她的世界——家里：' + byKind('home') + '；楼下：' + byKind('hood') + '；过桥进城：' + byKind('town') + '；偶尔远行：' + byKind('trip') + '。'
      + (wi ? '\n今天的天气：' + wi.text + '。' : '')
      + (traces ? '\n她最近留下的痕迹：' + traces + '。' : '')
      + (carry.length ? '\n昨天没弄完、挪到今天的：' + carry.join('；') + '。' : '')
      + (fr.length ? '\n她的朋友：' + frDesc + '。' : '')
      + '\n今天已经定下的作息和活儿（不用再列）：' + frameText;
    const usr = '写出她今天**打算**办的 3~5 件事（作息、吃饭、上班/接稿已经有了，别重复）。像真人：大多是小事，'
      + '比如取快递、买菜、回一封信、把某件拖了很久的事做掉、某个爱好、可能约一个朋友。要求：'
      + '\n①title 像便利贴上的一句，不超过 14 字，不要语气词和感叹号；'
      + '\n②kind 选 chore/errand/hobby/social 之一；when 选 上午/中午/下午/傍晚/晚上/随时，或写具体钟点如 "15:30"；minutes 是真实需要的分钟数（取快递 15、洗碗 15、做蛋糕 90）；'
      + '\n③place 写地点名（上面世界里的名字，在家就写房间名）；'
      + '\n④最多一件 social，with 填一个朋友的名字（只能是上面朋友里的），时间别和她的活儿冲突；'
      + '\n⑤出门的事 0~2 件，下雨就少安排出门；昨天挪过来的事优先考虑；'
      + '\n另外：thought 是她醒来时脑子里的第一个念头（一句话，≤24 字，第一人称，口语）；todo 是 1~2 件心里挂着但今天大概不做的事；'
      + 'friendsToday 是 2~3 条朋友们今天自己的动态（name 用朋友名，text 一句话，符合那个朋友的性格）。'
      + '\n只输出 JSON：{"thought":"…","agenda":[{"title":"…","kind":"errand","when":"下午","minutes":20,"place":"快递驿站","with":""}],"todo":["…"],"friendsToday":[{"name":"…","text":"…"}]}';
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await Promise.race([
        opts.chat({ messages: [{ role: 'system', content: sys }, { role: 'user', content: usr }, ...(attempt ? [{ role: 'user', content: '上一次输出不是合法 JSON。这次只输出合法 JSON。' }] : [])] }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('gen-timeout(90s)')), 90000))
      ]);
      const raw = String(r?.message?.content || '');
      const m = raw.match(/\{[\s\S]*\}/);
      if (!m) continue;
      try {
        const j = JSON.parse(m[0]);
        if (Array.isArray(j.agenda) && j.agenda.length) return j;
      } catch { /* 坏 JSON 重试一次 */ }
    }
    throw new Error('no-valid-json');
  }
  function fallbackAgenda(carry) {
    const pool = (AGENDA_FALLBACK[opts.rig] || AGENDA_FALLBACK.deepseek).slice().sort(() => Math.random() - 0.5);
    const n = rint(3, 4), out = [];
    for (const c of carry.slice(0, 1)) out.push({ title: c, kind: P.workTitles.includes(c) ? 'work' : 'hobby', when: '随时', minutes: 30, place: '' });
    for (const [title, kind, when, minutes, place, w] of pool) {
      if (out.length >= n) break;
      if (out.some((x) => x.title === title)) continue;
      if (kind === 'social' && (out.some((x) => x.kind === 'social') || !chance(P.sociable))) continue;
      out.push({ title, kind, when, minutes, place, with: w || '' });
    }
    return { thought: pick(FALLBACK_THOUGHTS[opts.rig] || FALLBACK_THOUGHTS.deepseek), agenda: out, todo: [], friendsToday: [] };
  }

  // ── 作息骨架：几点起、三顿、上班、几点睡 ──
  function routineItem(key, from, to, extra = {}) {
    const [t, s] = pick(extra.out && RT[key + 'Out'] ? RT[key + 'Out'] : RT[key]);
    let at = ROUTINE_ROOM[key];
    if (extra.out) at = resolveAt(t, '', from);
    if (isOut(at) && !placeOpen(placeById(pidOf(at)), from)) { const [t2, s2] = pick(RT[key]); return { k: ROUTINE_KIND[key], key, t: t2, s: s2, mood: ROUTINE_MOOD[key], from, to, at: ROUTINE_ROOM[key], src: 'routine' }; }
    return { k: ROUTINE_KIND[key], key, t, s, mood: ROUTINE_MOOD[key], from, to, at, src: 'routine', ...extra.more };
  }
  function buildFrame(base, carry) {
    const dow = new Date(base + 12 * H).getDay(), weekend = dow === 0 || dow === 6;
    const tomorrow = (dow + 1) % 7;
    const items = [];
    const prevBed = Number.isFinite(carry?.bedAt) ? carry.bedAt : P.bed;
    const debt = Math.max(0, prevBed - P.bed) * 0.5;
    let wake;
    if (P.early?.(dow)) wake = 5.75 + gauss() * 0.12;
    else wake = P.wake + (weekend ? P.weekendWake : 0) + gauss() * P.jitter + debt;
    const sleepStart = carry?.asleep ? 0 : Math.max(0, prevBed - 24);
    wake = clamp(wake, sleepStart + 4.5, 12.5);
    // 过了午夜还没睡：先把睡前那一段补上
    if (!carry?.asleep && carry && prevBed > 24) {
      const ns = Math.max(0, prevBed - 24 - 0.6);
      if (!carry.inNight) items.push(routineItem('night', ns, Math.max(ns + 0.3, prevBed - 24)));
      items.push(routineItem('sleep', carry.inNight ? Math.max(0.05, prevBed - 24) : Math.max(ns + 0.3, prevBed - 24), wake));
    } else items.push(routineItem('sleep', 0, wake));
    const washEnd = wake + rnd(0.25, 0.42);
    items.push(routineItem('wake', wake, washEnd));
    const work = (P.work(dow, wake) || []).map((b) => ({
      k: 'work', t: b.t || pick(P.workTitles), s: b.s || pick(P.workSense), mood: '专注',
      from: b.from, to: b.to, at: b.at || 'room', firm: !!b.firm, src: 'work'
    }));
    const earlyShift = work.find((w) => w.firm && w.from < 8);
    if (!earlyShift && chance(P.breakfast)) {
      const out = chance(P.outMeal * (weekend ? 1 : 0.6));
      const bf = washEnd + rnd(0.05, 0.3);
      const firstWork = work.find((w) => w.from < bf + 1.2);
      if (!firstWork || !firstWork.firm) items.push(routineItem('breakfast', bf, bf + rnd(0.3, 0.55), { out }));
    }
    for (const w of work) { if (!w.firm && w.from < washEnd + 0.5) w.from = washEnd + 0.6; if (w.to > w.from + 0.5) items.push(w); }
    let lunch = 12.0 + gauss() * 0.4 + (weekend ? 0.3 : 0);
    for (const w of work) if (w.firm && lunch < w.to && lunch + 0.6 > w.from) lunch = w.from >= 12.5 ? Math.min(lunch, w.from - 0.9) : w.to + 0.15;
    items.push(routineItem('lunch', lunch, lunch + rnd(0.45, 0.8), { out: chance(P.outMeal) }));
    const napChance = P.nap + (weekend ? 0.1 : 0) + (earlyShift ? 0.45 : 0);
    if (chance(napChance)) {
      const n = lunch + rnd(0.9, 1.4);
      if (!work.some((w) => n < w.to && n + 0.5 > w.from)) items.push(routineItem('nap', n, n + rnd(0.35, 0.8)));
    }
    let dinner = 18.4 + gauss() * 0.55;
    for (const w of work) if (w.firm && dinner < w.to && dinner + 0.6 > w.from) dinner = w.to + 0.25;
    items.push(routineItem('dinner', dinner, dinner + rnd(0.5, 0.9), { out: chance(P.outMeal * (weekend ? 1.3 : 0.8)) }));
    let bed = P.bed + (dow === 5 || dow === 6 ? P.weekendBed : 0) + gauss() * P.jitter;
    if (P.early?.(tomorrow)) bed = Math.min(bed, 23.1 + gauss() * 0.15);
    const nightLen = rnd(0.45, 0.75);
    items.push(routineItem('night', bed - nightLen, bed));
    items.push(routineItem('sleep', bed, bed + 9));
    return { items, wake, bed, dow, weekend };
  }
  const frameText = (items) => items.filter((i) => i.k !== 'sleep').map((i) => `${hmH(i.from)} ${i.t}${isOut(i.at) ? '（' + atName(i.at) + '）' : ''}`).join('；');

  /** 把「想办的事」塞进骨架的空档：先按 when 找时段，找不到就挂着（空闲时再说）。 */
  function placeAgenda(items, agenda, frame, notBefore) {
    const out = [];
    const windows = { 上午: [frame.wake + 1, 12], 中午: [11.3, 13.8], 下午: [13.3, 18], 傍晚: [16.5, 19.8], 晚上: [19.3, frame.bed - 0.9], 夜里: [21, frame.bed - 0.5] };
    const fr = friendList();
    for (const a of agenda.slice(0, 6)) {
      const title = tidyTitle(a.title);
      if (!title || /洗漱|睡觉|早饭|午饭|晚饭|吃饭/.test(title)) continue;
      if (out.some((x) => x.t === title || bareTitle(x.t) === bareTitle(title))) continue;
      const mins = clamp(Math.round(Number(a.minutes) || 30), 5, 240);
      let kind = ['chore', 'errand', 'hobby', 'social', 'work'].includes(a.kind) ? a.kind : 'chore';
      if (kind !== 'work' && P.workTitles.includes(title)) kind = 'work';
      const friend = a.with ? fr.find((f) => f.name === a.with || String(a.with).includes(f.name)) : null;
      if (kind === 'social' && !friend && !/朋友|约/.test(title)) kind = 'hobby';
      let win = null;
      const hm = String(a.when || '').match(/(\d{1,2})[:：点](\d{0,2})/);
      if (hm) { const h0 = Number(hm[1]) + (Number(hm[2]) || 0) / 60; win = [h0, h0 + mins / 60 + 0.5]; }
      else if (windows[a.when]) win = windows[a.when];
      const at = resolveAt(title, a.place, win ? (win[0] + win[1]) / 2 : 15);
      const item = { k: kind, t: title, s: '', mood: kind === 'social' ? '轻松' : kind === 'chore' ? '平静' : '专注', at, mins, src: 'agenda', from: null, to: null, win };
      // 只有约在外面见面才算约人；「跟千问聊新脑洞」这种在家里的，就是她自己在家打电话/聊天
      if (friend && isOut(at)) { item.with = [friend.name]; item.withChar = friend.char; item.t = bareTitle(title); }
      if (win) {
        const p0 = isOut(at) ? placeById(pidOf(at)) : null;
        const lead = isOut(at) ? 0.4 : 0.1;
        let lo = Math.max(win[0], notBefore || 0), hi = win[1];
        if (friend) lo = Math.max(lo, (notBefore || 0) + 0.75);
        // 在时段里找第一个放得下的空档（前后留出路上的时间）
        const busy = items.concat(out).filter((i) => i.from != null).map((i) => [i.from - (isOut(i.at) ? 0.35 : 0), i.to + (isOut(i.at) ? 0.35 : 0.05)]).sort((x, y) => x[0] - y[0]);
        let s0 = lo;
        for (let guard = 0; guard < 30 && s0 + mins / 60 <= hi; guard++) {
          const e0 = s0 + mins / 60;
          const clash = busy.find(([b0, b1]) => s0 - lead < b1 && e0 + lead > b0);
          if (!clash && (!p0 || (placeOpen(p0, s0) && placeOpen(p0, e0 - 0.05)))) { item.from = s0 + rnd(0, 0.15); item.to = item.from + mins / 60; break; }
          s0 = clash ? clash[1] + lead : s0 + 0.25;
        }
      }
      if (item.from == null && item.with) dropFriend(item);
      out.push(item);
    }
    return out;
  }

  /** 约不上了：变成一个人去（标题里的「约谁」去掉） */
  function dropFriend(it) {
    it.with = null; it.withChar = null;
    if (it.k === 'social') it.k = 'hobby';
    if (/^(约|和|跟)/.test(it.t)) { const s0 = bareTitle(it.t); it.t = /^(去|在)/.test(s0) ? s0 : '去' + s0; }
  }

  // ── 约人：data/life/meetups.json（几位角色共用）──
  const meetLoad = () => { const m = MEET_FILE ? jload(MEET_FILE, null) : null; return m && Array.isArray(m.list) ? m : { list: [] }; };
  const meetSave = (m) => { if (!MEET_FILE) return; m.list = m.list.filter((x) => Date.now() - (x.createdAt || 0) < 3 * 86400000); jsave(MEET_FILE, m); };

  // ── 一天的状态 ──
  function newDay(base, carry, gen, built, frame0) {
    const frame = frame0 || buildFrame(base, carry);
    const nowH = (Date.now() - base) / H;
    const notBefore = Date.now() > base ? nowH : 0;
    const agendaItems = placeAgenda(frame.items, gen.agenda || [], frame, notBefore);
    const plan = frame.items.concat(agendaItems).map((it, i) => ({ id: 'p' + i, status: 'pending', ...it }));
    if (carry?.carryItems?.length) for (const c of carry.carryItems) plan.push({ ...c, id: 'p' + plan.length, status: 'pending' });
    const t = {
      day: dayStrOf(base), schema: 5, base, generatedAt: Date.now(), fallback: !!gen.fallback,
      profile: P.label, job: P.job, thought: String(gen.thought || '').slice(0, 40),
      plan, segs: [], events: [], cur: null, clock: base, queue: [], timers: [],
      energy: carry?.energy ?? 30, loc: carry?.loc || 'home', curve: [],
      unfinished: [], used: {}, todo: Array.isArray(gen.todo) ? gen.todo.slice(0, 3).map(String) : [],
      friendsToday: Array.isArray(gen.friendsToday) ? gen.friendsToday.slice(0, 3) : [],
      bedAt: frame.bed, wakeAt: frame.wake, built
    };
    // 约朋友：发出邀请（真正"发消息"的那一刻在 timers 里，到点才写进时间线）
    for (const it of t.plan) {
      if (!it.withChar || it.from == null) continue;
      const inviteH = Math.max(frame.wake + rnd(0.4, 1.5), notBefore + 0.1);
      if (inviteH > it.from - 0.6) { dropFriend(it); continue; }
      const mid = `${t.day}-${id}-${it.id}`;
      it.meet = mid; it.firm = true; it.src = 'meetup'; it.tentative = true;
      if (MEET_FILE) {
        const m = meetLoad();
        m.list = m.list.filter((x) => x.id !== mid);
        m.list.push({ id: mid, day: t.day, by: id, byName: name(), with: [it.withChar], t: it.t, at: it.at, placeName: atName(it.at), from: it.from, to: it.to, inviteAt: base + inviteH * H, resp: {}, createdAt: Date.now() });
        meetSave(m);
      }
      t.timers.push({ at: base + inviteH * H, kind: 'invite', planId: it.id });
    }
    // 昨晚还没做完的那件事：零点以后接着做
    if (carry?.cont) t.queue.push({ ...carry.cont, cont: true });
    return t;
  }

  // ── 时间线 ──
  function ev(t, at, text, type, extra) {
    t.events.push({ at: hmOf(at), ts: at, text, type, ...(extra || {}) });
    if (t.events.length > 140) t.events = t.events.slice(-140);
  }
  const hOf = (t, ms) => (ms - t.base) / H;
  const startAtOf = (t, it) => t.base + it.from * H - leadMin(t.loc, isOut(it.at) ? pidOf(it.at) : 'home') * MIN;
  const ENERGY_RATE = { sleep: 10, rest: 5, meal: 3, leisure: -1, hobby: -3, social: -2, chore: -5, errand: -5, work: -7, transit: -4, wash: 1 };
  function closeSeg(t, c, at) {
    c.to = Math.max(c.from, at);
    const hrs = (c.to - c.from) / H;
    t.energy = clamp(t.energy + (ENERGY_RATE[c.k] ?? -2) * hrs, 3, 100);
    const prev = t.segs[t.segs.length - 1];
    if (prev && prev.t === c.t && prev.k === c.k && Math.abs(prev.to - c.from) < 60000 && !c.planId) { prev.to = c.to; t.cur = null; return; }
    t.segs.push({ from: c.from, to: c.to, t: c.t, k: c.k, at: c.at, loc: c.loc, planId: c.planId || null, mood: c.mood, s: c.s, cont: c.cont || false, transit: c.transit ? 1 : 0 });
    if (t.segs.length > 160) t.segs = t.segs.slice(-160);
    const lastH = t.curve.length ? t.curve[t.curve.length - 1][0] : -1;
    const hh = Math.round(hOf(t, c.to) * 4) / 4;
    if (hh > lastH) t.curve.push([hh, Math.round(t.energy)]);
    t.cur = null;
  }
  function openSeg(t, at, seg) {
    const c = { from: at, end: Math.max(at + 3 * MIN, seg.end), t: seg.t, k: seg.k, at: seg.atName ?? atName(seg.at), room: isOut(seg.at) ? '' : (seg.at || ''), loc: seg.loc || t.loc, planId: seg.planId || null, s: seg.s || '', mood: seg.mood || '平静', transit: seg.transit || null, then: seg.then || null, note: seg.note || '', cont: seg.cont || false };
    // 中途的小插曲：做得越久越可能碰上
    const dur = (c.end - c.from) / MIN;
    if (!c.transit && dur >= 15) {
      const p = c.k === 'sleep' ? 0.25 : 1 - Math.exp(-dur / 150);
      if (chance(p)) c.hap = { at: c.from + rnd(0.2, 0.85) * (c.end - c.from) };
    }
    t.cur = c;
    return c;
  }

  /** 开始做计划里的一件事（必要时先上路） */
  function beginItem(t, it, at) {
    const h = hOf(t, at);
    const optional = it.src === 'agenda';
    // 下雨天：能改天的出门就改天；饭就在家吃
    if (isOut(it.at) && raining() && !it.firm) {
      if (it.k === 'meal') { const [t2, s2] = pick(RT[it.key]); it.t = t2; it.s = s2; it.at = ROUTINE_ROOM[it.key]; ev(t, at, '下雨了，懒得出门，在家随便做点吃的', 'skip'); }
      else { it.status = 'moved'; it.note = '下雨，改天'; ev(t, at, `外面在下雨，「${it.t}」改天再说`, 'skip'); return false; }
    }
    // 吃饭别一天里来回跑同一个地方（上午刚从咖啡店回来，中午又去咖啡店吃饭）
    if (isOut(it.at) && it.k === 'meal' && t.loc !== pidOf(it.at) && t.segs.some((s) => s.loc === pidOf(it.at) && at - s.to < 4 * H)) {
      const [t2, s2] = pick(RT[it.key]); it.t = t2; it.s = s2; it.at = ROUTINE_ROOM[it.key];
    }
    const arriveH = h + leadMin(t.loc, isOut(it.at) ? pidOf(it.at) : 'home') / 60 + 0.05;
    if (isOut(it.at) && !placeOpen(placeById(pidOf(it.at)), arriveH) && it.k !== 'work') {
      if (it.k === 'meal') { const [t2, s2] = pick(RT[it.key]); it.t = t2; it.s = s2; it.at = ROUTINE_ROOM[it.key]; }
      else { it.status = 'moved'; it.note = '那边关门了'; ev(t, at, `${atName(it.at)}这个点已经关门了，「${it.t}」明天再去`, 'skip'); return false; }
    }
    if (optional && t.energy < 22 && it.k !== 'social' && chance(0.6)) { it.status = 'moved'; it.note = '太累了'; ev(t, at, `有点累，「${it.t}」挪到明天`, 'skip'); return false; }
    // 磨蹭：说好开始干活，又刷了会儿手机
    if (it.k === 'work' && !it.firm && !it.procDone && chance(P.procrastinate)) {
      it.procDone = true;
      const m = rint(10, 35);
      openSeg(t, at, { t: '说好开始干活，又刷了会儿手机', k: 'leisure', at: 'sofa', end: at + m * MIN, s: '刷着刷着忘了时间', mood: '心虚' });
      ev(t, at, `本来 ${hmH(it.from)} 就该开始「${it.t}」，又刷了${cnNum(m)}手机`, 'delay');
      return true;
    }
    // 上路
    const dest = isOut(it.at) ? pidOf(it.at) : 'home';
    if (t.loc !== dest) {
      const m = travelMin(t.loc, dest);
      const toName = dest === 'home' ? '家' : atName(it.at);
      const kind = dest === 'home' ? (placeById(t.loc)?.kind || 'hood') : (placeById(dest)?.kind || 'hood');
      // 去的时候骑车，回来也骑车（车停在那儿呢）
      let how = kind === 'trip' ? '坐地铁' : kind === 'town' ? pick(['坐公交', '骑车']) : '走着';
      if (dest === 'home' && t.how && (kind === 'town') === /公交|骑车/.test(t.how)) how = t.how;
      if (t.loc === 'home') t.how = how;
      const title = dest === 'home' ? `${how}回家` : (t.loc === 'home' ? `出门，${how}去${toName}` : `从${atName('@' + t.loc)}${how}去${toName}`);
      openSeg(t, at, { t: title, k: 'transit', at: '', atName: '', end: at + m * MIN, s: pick(AMBIENT_OUT), mood: '平静', transit: { dest }, then: it.id, loc: 'road' });
      if (dest !== 'home') ev(t, at, title, 'move');
      return true;
    }
    // 睡前躺床上刷手机（刷完才真睡）
    if (it.k === 'sleep' && it.from >= 12 && !it.bedPhoneDone && chance(P.bedPhone)) {
      it.bedPhoneDone = true;
      const m = rint(15, 55);
      openSeg(t, at, { t: '躺在床上刷手机', k: 'leisure', at: 'room', end: at + m * MIN, s: '屏幕的光照在脸上', mood: '空落落' });
      ev(t, at, `躺下了，又拿起手机刷了${cnNum(m)}`, 'delay');
      it.from = hOf(t, at + m * MIN);
      t.bedAt = it.from;
      return true;
    }
    // 真正开始
    it.status = 'doing'; it.aFrom = it.aFrom || at;
    let end;
    if (it.k === 'sleep') { end = t.base + it.to * H; if (it.from > 0.01 || !t.lastBedAt) t.lastBedAt = at; }
    else if (it.src === 'agenda' && it.mins) end = at + it.mins * rnd(0.8, 1.3) * MIN;
    else if (it.k === 'meal' || it.k === 'wash' || it.k === 'rest') end = at + Math.max(0.2, it.to - it.from) * H;
    else end = Math.max(at + 10 * MIN, t.base + it.to * H);
    openSeg(t, at, { t: it.t, k: it.k, at: it.at, end, s: it.s || '', mood: it.mood, planId: it.id });
    // 写进时间线
    if (it.k === 'sleep') {
      if (it.from >= 12) {
        const st = statsOf(t);
        const bits = [];
        if (st.workMin >= 30) bits.push(`干活 ${minsText(st.workMin)}`);
        if (st.outTrips) bits.push(`出了 ${st.outTrips} 趟门`);
        const left = t.plan.filter((x) => x.src === 'agenda' && x.status !== 'done').map((x) => x.t);
        ev(t, at, it.t + (bits.length ? `。今天${bits.join('，')}` : '') + (left.length ? `，「${left[0]}」没顾上` : ''), 'sleep');
      }
    } else if (it.k === 'work') ev(t, at, (it.firm ? '' : pick(['坐到桌前，', '打开电脑，', '收拾好桌面，', ''])) + it.t + (h - it.from > 0.25 && it.firm ? `（晚了 ${Math.round((h - it.from) * 60)} 分钟）` : ''), 'work');
    else if (it.src === 'meetup' || it.k === 'social') ev(t, at, it.with?.length && !it.t.includes(it.with[0]) ? `和${it.with.join('、')}${it.t}` : it.t, 'social', it.with?.length ? { who: it.with[0] } : undefined);
    else if (it.k === 'meal') ev(t, at, it.t, 'meal');
    else if (it.k === 'wash') ev(t, at, it.t, 'routine');
    else ev(t, at, it.t, 'start');
    return true;
  }

  /** 空闲时间：挑一件合适的事（时间放得下、地方开着门、精力够） */
  function chooseFree(t, at, windowMin, nextIt) {
    const h = hOf(t, at), dow = new Date(at).getDay(), weekend = dow === 0 || dow === 6;
    const lib = COMMON_FREE.concat(FREE[opts.rig] || FREE.deepseek);
    const cands = [];
    // 挂着的打算优先
    for (const it of t.plan) {
      if (it.status !== 'pending' || it.from != null || it.src !== 'agenda') continue;
      if (h < 8 || h > 22.5) continue;
      const tr = isOut(it.at) ? leadMin('home', pidOf(it.at)) * 2 : 0;
      if (it.mins + tr > windowMin + 10) continue;
      if (isOut(it.at) && (raining() || !placeOpen(placeById(pidOf(it.at)), h + 0.3))) continue;
      cands.push({ w: 4.5, plan: it });
    }
    for (const a of lib) {
      if (h < a.h[0] || h > a.h[1]) continue;
      if ((t.used[a.t] || 0) >= (a.max || 2)) continue;
      if (a.grp && (t.used['grp:' + a.grp] || 0) >= 1) continue;
      if (a.weekend && !weekend) continue;
      if (a.energy && t.energy < a.energy) continue;
      const out = isOut(a.at);
      if (out) { const p0 = placeById(pidOf(a.at)); if (!p0 || raining() || !placeOpen(p0, h + 0.3)) continue; }
      const tr = out ? leadMin('home', pidOf(a.at)) * 2 : 0;
      if (a.d[0] + tr > windowMin + 15) continue;
      if (a.parcel && !t.parcel) continue;
      // 今天已经做过差不多的事（烤过曲奇就不再「试做甜点」）、或者刚去过那个地方，就不再去
      if (a.kw && t.segs.some((s) => a.kw.test(s.t))) continue;
      if (out && t.segs.some((s) => s.loc === pidOf(a.at) && at - s.to < 5 * H)) continue;
      let w = a.w;
      if (a.phone) w *= 0.6 + P.phone;
      if (t.energy < 35) w *= (a.k === 'rest' || a.k === 'leisure') ? 1.8 : 0.45;
      if (out) w *= (0.35 + P.sociable * 0.45) * primeBoost(pidOf(a.at), h) * (t.segs.filter((s) => s.transit).length >= 4 ? 0.3 : 1);
      if (t.used[a.t]) w *= 0.3;
      const last = t.segs[t.segs.length - 1];
      if (last && last.k === a.k) w *= 0.55;
      if (nextIt && isOut(nextIt.at) && out) w *= 0.4;
      cands.push({ w, a });
    }
    if (!cands.length) return null;
    let r = Math.random() * cands.reduce((s, c) => s + c.w, 0);
    let ch = cands[cands.length - 1];
    for (const c of cands) { r -= c.w; if (r <= 0) { ch = c; break; } }
    if (ch.plan) return { plan: ch.plan };
    const a = ch.a;
    const tr = isOut(a.at) ? leadMin('home', pidOf(a.at)) * 2 : 0;
    let d = rint(a.d[0], a.d[1]);
    if (d + tr > windowMin && !chance(0.3)) d = Math.max(a.d[0], windowMin - tr);
    return { a, d };
  }

  function startFree(t, at, a, d) {
    t.used[a.t] = (t.used[a.t] || 0) + 1;
    if (a.grp) t.used['grp:' + a.grp] = (t.used['grp:' + a.grp] || 0) + 1;
    if (a.parcel) t.parcel = false;
    if (a.then) t.plan.push({ id: 'p' + t.plan.length, k: a.then.k, t: a.then.t, s: a.then.s, mood: '平静', at: a.then.at, src: 'agenda', mins: a.then.d, from: hOf(t, at) + (d + a.then.after) / 60, to: hOf(t, at) + (d + a.then.after + a.then.d) / 60, status: 'pending', auto: true });
    if (isOut(a.at)) {
      // 当成一件临时的出门小事，走和计划一样的路（上路、到了、回家）
      const it = { id: 'p' + t.plan.length, k: a.k, t: a.t, s: pick(a.s), mood: a.mood, at: a.at, src: 'agenda', mins: d, from: hOf(t, at), to: hOf(t, at) + d / 60, status: 'pending', impulse: true };
      t.plan.push(it);
      return beginItem(t, it, at);
    }
    openSeg(t, at, { t: a.t, k: a.k, at: a.at, end: at + d * MIN, s: pick(a.s), mood: a.mood });
    if (a.k !== 'rest' || chance(0.5)) ev(t, at, a.t, a.k === 'social' ? 'social' : 'start');
    return true;
  }

  /** 这一刻手上没事：决定接下来干什么 */
  function decide(t, at) {
    // 0) 排队的（接着做被打断的事、吃完顺手洗碗）
    if (t.queue.length) {
      const q = t.queue.shift();
      if (q.loc && q.loc !== t.loc) { /* 换了地方就不接着做了 */ }
      else {
        openSeg(t, at, { ...q, end: at + q.d * MIN });
        if (q.resumeText) ev(t, at, q.resumeText, 'resume');
        return;
      }
    }
    // 1) 在外面、事办完了：下一件也在外面且快到了就直接去，否则回家（偶尔顺路买点东西）
    const pend = t.plan.filter((i) => i.status === 'pending' && i.from != null).sort((x, y) => x.from - y.from);
    if (t.loc !== 'home') {
      const nx = pend[0];
      const gapMin = nx ? (t.base + nx.from * H - at) / MIN : 999;
      // 下一件就在这儿、一个多小时内：不来回跑了，多待一会儿
      if (nx && pidOf(nx.at) === t.loc && gapMin > 3 && gapMin < 90) {
        openSeg(t, at, { t: `在${atName('@' + t.loc)}多待了一会儿`, k: 'leisure', at: '@' + t.loc, end: at + gapMin * MIN, s: '', mood: '松弛' });
        return;
      }
      const soon = nx && isOut(nx.at) && gapMin < 50;
      if (soon) { if (beginItem(t, nx, at)) return; }
      if (!t.sideDone && chance(0.18) && t.loc !== 'store') {
        const st = placeById('store');
        if (st && placeOpen(st, hOf(t, at))) { t.sideDone = true; ev(t, at, pick(['回家路上顺便拐进便利店买了瓶水', '路过面包房，顺手买了个明天的早饭', '在路边看了会儿别人下棋']), 'ambient'); }
      }
      return beginItem(t, { id: '_home', at: 'room', t: '回家', k: 'transit', status: 'pending', from: hOf(t, at), to: hOf(t, at) + 0.3 }, at) || openSeg(t, at, { t: '待着', k: 'rest', at: 'room', end: at + 10 * MIN });
    }
    // 2) 到点（或过点）的计划
    for (const it of pend) {
      const sAt = startAtOf(t, it);
      if (sAt > at + 60000) break;
      const endH = it.to;
      const lateH = hOf(t, at) - it.from;
      if (it.k === 'sleep' || it.k === 'wash' || it.key === 'night') { if (beginItem(t, it, at)) return; continue; }
      if (it.k === 'meal') {
        if (lateH > 1.6) { it.status = 'skipped'; it.note = '错过了'; ev(t, at, `忙忘了，${({ breakfast: '早饭', lunch: '午饭', dinner: '晚饭' })[it.key] || '这顿'}就没正经吃`, 'skip'); continue; }
        if (lateH > 0.5) it.note = '晚了';
        if (beginItem(t, it, at)) return; continue;
      }
      if (hOf(t, at) > endH - 0.25 && !(it.src === 'agenda' && it.mins)) { it.status = it.src === 'agenda' ? 'moved' : 'skipped'; it.note = '没赶上'; ev(t, at, `「${it.t}」今天赶不上了，算了`, 'skip'); continue; }
      if (it.src === 'agenda' && it.win && hOf(t, at) > it.win[1] + 1.2) { it.status = 'moved'; it.note = '没顾上'; ev(t, at, `「${it.t}」今天没顾上，挪到明天`, 'skip'); continue; }
      if (beginItem(t, it, at)) return;
    }
    // 3) 空闲
    const next = pend.find((i) => i.status === 'pending');
    const windowMin = next ? (startAtOf(t, next) - at) / MIN : 180;
    if (windowMin < 4 && next) { if (beginItem(t, next, at)) return; }
    if (windowMin < 12) {
      const m = Math.max(3, Math.floor(windowMin));
      const out = next && isOut(next.at);
      const ttl = out ? pick(['换衣服，准备出门', '收拾包，准备出门']) : next?.k === 'work' ? '倒了杯水，准备开工' : next?.k === 'meal' ? pick(['看看冰箱里还有什么', '琢磨吃什么']) : pick(['发了会儿呆', '回了几条消息', '在屋里转了一圈']);
      openSeg(t, at, { t: ttl, k: 'rest', at: out ? 'room' : (next?.k === 'meal' ? 'kitchen' : 'room'), end: at + m * MIN, mood: '平静' });
      return;
    }
    const ch = chooseFree(t, at, windowMin, next);
    if (ch?.plan) { ch.plan.from = hOf(t, at); ch.plan.to = ch.plan.from + ch.plan.mins / 60; if (beginItem(t, ch.plan, at)) return; }
    else if (ch?.a) { if (startFree(t, at, ch.a, ch.d)) return; }
    const m = Math.min(windowMin, rint(10, 25));
    openSeg(t, at, { t: '就是待着，什么也没干', k: 'rest', at: 'sofa', end: at + m * MIN, mood: '空落落' });
    if (chance(0.25)) ev(t, at, '什么也没干，就是待着', 'idle');
  }

  /** 一段事做完了 */
  function finish(t, c, at) {
    const it = c.planId ? t.plan.find((x) => x.id === c.planId) : null;
    // 早上的觉：闹钟响了按掉再睡
    const firmSoon = t.plan.some((x) => x.status === 'pending' && x.firm && x.from != null && t.base + x.from * H - at < 1.5 * H);
    if (c.k === 'sleep' && it && it.from < 12 && !c.snoozed && chance(P.snooze * (firmSoon ? 0.2 : 0.7))) {
      c.snoozed = true;
      const m = rint(8, 35);
      c.end = at + m * MIN;
      ev(t, at, `闹钟响了，按掉又睡了${cnNum(m)}`, 'delay');
      return;
    }
    // 画得正顺：多画一会儿
    if (it && it.k === 'work' && !it.firm && !c.overran && chance(P.focus * 0.3)) {
      c.overran = true;
      const m = rint(15, 45);
      c.end = at + m * MIN;
      ev(t, at, `${pick(['正顺手', '停不下来', '就差一点了'])}，又多弄了${cnNum(m)}`, 'work');
      return;
    }
    closeSeg(t, c, at);
    if (c.transit) {
      t.loc = c.transit.dest;
      if (c.transit.dest === 'home') ev(t, at, '回到家', 'move');
      const nx = c.then && t.plan.find((x) => x.id === c.then);
      if (nx && nx.status === 'pending') beginItem(t, nx, at);
      return;
    }
    if (it) {
      if (it.status === 'doing') { it.status = 'done'; it.aTo = at; }
      if (it.k === 'sleep' && it.from < 12) {
        const hrs = clamp((at - (t.lastBedAt || t.base)) / H, 1, 14);
        t.energy = clamp(30 + hrs * 8.5, 25, 96);
        ev(t, at, `醒了，睡了大约 ${Math.max(1, Math.round(hrs * 2) / 2)} 个小时`, 'wake');
        t.curve.push([Math.round(hOf(t, at) * 4) / 4, Math.round(t.energy)]);
        // 今天有没有快递要取
        t.parcel = chance(0.35);
        // 起晚了：早上的洗漱、早饭整体往后挪（上班这种定死的不动），然后马上去洗漱
        const wakeIt = t.plan.find((x) => x.key === 'wake' && x.status === 'pending');
        if (wakeIt) {
          const late = hOf(t, at) - wakeIt.from;
          if (late > 0) for (const x of t.plan) if (x.status === 'pending' && x.from != null && !x.firm && x.from >= wakeIt.from - 0.01 && x.from < wakeIt.from + 2 && (x.k === 'wash' || x.k === 'meal')) { x.from += late; x.to += late; }
          const firstFirm = t.plan.find((x) => x.status === 'pending' && x.firm && x.from != null && x.from > hOf(t, at));
          const bf = t.plan.find((x) => x.key === 'breakfast' && x.status === 'pending');
          if (bf && firstFirm && bf.to > firstFirm.from - leadMin('home', isOut(firstFirm.at) ? pidOf(firstFirm.at) : 'home') / 60) { bf.status = 'skipped'; bf.note = '来不及了'; ev(t, at, '起晚了，早饭来不及吃', 'skip'); }
          beginItem(t, wakeIt, at);
        }
      } else if (it.k === 'work') {
        ev(t, at, `停下手里的「${it.t}」，前后弄了 ${minsText((at - (it.aFrom || c.from)) / MIN)}`, 'done');
      } else if (it.k === 'meal' && !isOut(it.at) && it.key !== 'breakfast' && chance(0.45)) {
        t.queue.push({ t: '把碗洗了', k: 'chore', at: 'kitchen', d: rint(8, 15), s: '洗洁精的柠檬味', mood: '平静' });
      } else if (it.src === 'agenda' || it.src === 'meetup') {
        if (!it.impulse) ev(t, at, `「${it.t}」办完了`, 'done');
        if (chance(0.2) && !isOut(it.at) && it.s) addTrace(it.t, it.s);
      }
    } else if (c.k === 'hobby' && c.s && chance(0.15)) addTrace(c.t, c.s);
    // 有人等着回家：在外面待着的下一步由 decide 处理（回家 / 去下一处）
  }
  function addTrace(title, sensory) {
    const w0 = jload(WORLD_FILE, {}); w0.traces = (w0.traces || []).filter((x) => !x.includes('「' + title + '」'));
    w0.traces.push('因为「' + title + '」，' + (sensory || '家里多了点什么'));
    w0.traces = w0.traces.slice(-6); w0.updatedAt = Date.now();
    jsave(WORLD_FILE, w0);
  }

  /** 做着做着被别的事插进来 */
  function interrupt(t, c, at, why, keep = true) {
    const it = c.planId ? t.plan.find((x) => x.id === c.planId) : null;
    const remain = (c.end - at) / MIN;
    closeSeg(t, c, at);
    if (it && it.status === 'doing') {
      const prog = (at - (it.aFrom || c.from)) / Math.max(1, c.end - (it.aFrom || c.from));
      it.status = prog > 0.8 ? 'done' : 'partial'; it.aTo = at; if (it.status === 'partial') it.note = why;
    }
    if (keep && remain > 15 && !c.transit && ['hobby', 'work', 'chore'].includes(c.k)) {
      t.unfinished = (t.unfinished || []).filter((u) => u.title !== c.t).slice(-2);
      t.unfinished.push({ since: at, title: c.t, tag: 'home', sensory: c.s, mood: c.mood, note: why });
    }
  }

  /** 到点的计划碰上手头正在做的事 */
  function postponeTo(t, it, ms) {
    const dur = Math.max(0.15, (it.to ?? it.from + 0.5) - it.from);
    it.from = hOf(t, ms) + leadMin(t.loc, isOut(it.at) ? pidOf(it.at) : 'home') / 60 + 0.03;
    it.to = it.from + dur;
  }
  function preempt(t, c, it, at) {
    if (c.k === 'sleep' || c.transit) { postponeTo(t, it, c.end); return; }
    const remain = (c.end - at) / MIN;
    const cur = c.planId ? t.plan.find((x) => x.id === c.planId) : null;
    // 早上起晚了、要赶去上班：洗漱匆匆了事
    if (it.firm && cur && cur.k === 'wash') {
      closeSeg(t, c, at); cur.status = 'done'; cur.aTo = at;
      if (remain > 5) ev(t, at, '匆匆洗了把脸就出门', 'routine');
      return;
    }
    // 吃饭、洗漱、午睡这种不会被软安排打断：等做完再说（午睡被推太多次就不睡了）
    if (cur && !it.firm && it.k !== 'sleep' && it.key !== 'night' && (cur.src === 'routine')) {
      if (it.key === 'nap' && (it.delays || 0) >= 1) { it.status = 'skipped'; it.note = '没睡成'; return; }
      it.delays = (it.delays || 0) + 1;
      postponeTo(t, it, c.end);
      return;
    }
    if (it.firm || it.k === 'sleep' || it.key === 'night') {
      if (cur && cur.k === 'work' && it.key === 'night' && !c.nightPushed && chance(0.4)) { c.nightPushed = true; const m = rint(15, 40); postponeTo(t, it, at + m * MIN); shiftSleepAfter(t, it); ev(t, at, `还想把「${cur.t}」收个尾，洗漱往后推了`, 'delay'); return; }
      if (it.key === 'night' && !cur && remain <= 25 && !c.nightPushed) { c.nightPushed = true; postponeTo(t, it, c.end); shiftSleepAfter(t, it); return; }
      interrupt(t, c, at, it.key === 'night' ? '太晚了，先放下' : '到点了，先放下');
      if (c.k !== 'rest' && c.k !== 'leisure') ev(t, at, `${it.key === 'night' ? '不早了' : '到点了'}，「${c.t}」先放下`, 'interrupt');
      return;
    }
    if (cur && cur.k === 'work' && it.k === 'meal' && !c.mealPushed && chance(P.focus * 0.6)) {
      c.mealPushed = true;
      const m = rint(15, 45);
      postponeTo(t, it, at + m * MIN);
      ev(t, at, `${opts.rig === 'deepseek' ? '画得正顺' : '手上正顺'}，${({ breakfast: '早饭', lunch: '午饭', dinner: '晚饭' })[it.key] || '饭'}往后推了推`, 'delay');
      return;
    }
    if ((remain <= 20 || (!cur && chance(P.procrastinate * 0.5))) && (it.delays || 0) < 3) {
      it.delays = (it.delays || 0) + 1;
      postponeTo(t, it, c.end);
      if (it.k === 'work' && remain > 20) ev(t, at, `想把「${c.t}」弄完再开始「${it.t}」`, 'delay');
      return;
    }
    interrupt(t, c, at, '有别的事要做');
    if (c.k === 'hobby' || c.k === 'work') ev(t, at, `「${c.t}」做到一半，先去${it.t.replace(/^去/, '')}`, 'interrupt');
  }
  function shiftSleepAfter(t, night) {
    const sl = t.plan.find((x) => x.k === 'sleep' && x.from >= 12 && x.status === 'pending');
    if (sl) { sl.from = Math.max(sl.from, night.to); t.bedAt = sl.from; }
  }

  /** 插曲 */
  function happen(t, c, at) {
    c.hap = null;
    const h = hOf(t, at), fr = friendList();
    if (c.k === 'sleep') { if (h > 1 && h < 6 || h > 25) ev(t, at, pick(['半夜醒了一次，喝了口水又睡了', '迷迷糊糊翻了个身', '被楼下的车声吵醒了一下']), 'ambient'); return; }
    const out = c.loc !== 'home';
    const roll = Math.random();
    if (c.k === 'work' && roll < 0.45) { ev(t, at, CLIENT_HAPS[opts.rig] && chance(0.35) ? CLIENT_HAPS[opts.rig] : pick(WORK_HAPS), 'ambient'); return; }
    if (fr.length && roll < 0.55) {
      const f = pick(fr);
      const msgs = (FRIEND_MSG[f.rig] || FRIEND_MSG.gpt).filter(([, a, b]) => h >= a && h < b);
      if (msgs.length) { ev(t, at, `${f.name}${pick(msgs)[0]}，回了几句`, 'social', { who: f.name }); return; }
    }
    if (!out && roll < 0.68 && h >= 9 && h < 21 && ['hobby', 'chore', 'leisure', 'work'].includes(c.k)) {
      const caller = chance(0.6) ? '妈妈' : (fr.length ? pick(fr).name : '朋友');
      const m = rint(8, 28);
      const remain = (c.end - at) / MIN;
      const keep = { t: c.t, k: c.k, at: c.room || 'room', s: c.s, mood: c.mood, planId: c.planId };
      const planEnd = c.end;
      closeSeg(t, c, at);
      openSeg(t, at, { t: `和${caller}打电话`, k: 'social', at: 'sofa', end: at + m * MIN, s: '听筒贴得耳朵发烫', mood: '平静' });
      ev(t, at, `${caller}打来电话，聊了${cnNum(m)}`, 'social', { who: caller });
      if (remain - m > 12) t.queue.unshift({ ...keep, d: Math.round(remain - m), resumeText: `挂了电话，接着${keep.t.replace(/^(把|给)/, '弄')}`, planEnd });
      else { const it = keep.planId && t.plan.find((x) => x.id === keep.planId); if (it && it.status === 'doing') { it.status = 'done'; it.aTo = at; } }
      return;
    }
    if (!out && roll < 0.76 && h >= 9 && h < 20) {
      ev(t, at, pick(['有人敲门，是送快递的，下楼签收了一下', '物业在楼道里贴通知，出去看了一眼', '外卖小哥打错了电话']), 'interrupt');
      c.end += rint(4, 9) * MIN;
      return;
    }
    ev(t, at, out ? pick(AMBIENT_OUT) : pick(h >= 6 && h < 18 ? AMBIENT_HOME_DAY : AMBIENT_HOME_NIGHT), 'ambient');
  }

  // ── 约人：发出 / 收到 / 回复 ──
  function handleTimer(t, tm, at) {
    const it = t.plan.find((x) => x.id === tm.planId);
    if (!it || it.status !== 'pending') return;
    const m = meetLoad(), mt = m.list.find((x) => x.id === it.meet);
    if (tm.kind === 'invite') {
      ev(t, at, `给${it.with.join('、')}发消息，约 ${hmH(it.from)} ${it.t.includes(atName(it.at)) ? it.t.replace(/^(晚上|下午|傍晚|上午|中午)/, '') : '去' + atName(it.at)}`, 'social', { who: it.with[0] });
      t.timers.push({ at: at + rint(6, 50) * MIN, kind: 'answer', planId: it.id, tries: 0 });
      return;
    }
    if (tm.kind === 'answer') {
      const r = mt?.resp?.[it.withChar];
      const peer = opts.hasPeer?.(it.withChar);
      if (!r && peer && (tm.tries || 0) < 4 && at < t.base + (it.from - 0.4) * H) { t.timers.push({ ...tm, at: at + rint(20, 45) * MIN, tries: (tm.tries || 0) + 1 }); return; }
      const yes = r ? r.ans === 'yes' : (!peer ? chance(0.85) : false);
      it.tentative = false;
      if (yes) ev(t, at, `${it.with[0]}回了：${r?.text || pick(['「行」', '「好呀」', '「几点？好，到时候见」'])}`, 'social', { who: it.with[0] });
      else {
        ev(t, at, `${it.with[0]}${r ? `说${r.text || '那会儿没空'}` : '一直没回消息'}，那就改天吧`, 'social', { who: it.with[0] });
        it.status = 'moved'; it.note = `${it.with[0]}没空`;
      }
    }
  }
  /** 别人约我：看到消息时按自己的安排答应或推掉 */
  function checkInvites(t, at, m) {
    const mine = m.list.filter((x) => x.day === t.day && x.by !== id && x.with.includes(id) && !x.resp?.[id] && x.inviteAt <= at);
    if (!mine.length) return false;
    if (t.cur && t.cur.k === 'sleep') return false;
    let changed = false;
    for (const x of mine) {
      const fromMs = t.base + x.from * H;
      let ans = 'yes', text = '';
      const clash = t.plan.find((i) => i.status === 'pending' && i.from != null && (i.firm || i.k === 'work' || i.k === 'sleep') && x.from < i.to && x.to > i.from);
      if (fromMs - at < 25 * MIN) { ans = 'no'; text = '「刚看到，来不及了」'; }
      else if (clash) { ans = 'no'; text = clash.k === 'work' ? `「那会儿要${clash.firm ? '上班' : '赶活'}，下次」` : '「那会儿不行」'; }
      else if (t.energy < 20 && chance(0.5)) { ans = 'no'; text = '「今天太累了，改天」'; }
      else text = pick(['「好」', '「行，到时候见」', '「来了来了」', '「……好。」']);
      x.resp = x.resp || {}; x.resp[id] = { ans, at, text };
      changed = true;
      ev(t, at, `${x.byName}发消息约 ${hmH(x.from)} 去${x.placeName}，${ans === 'yes' ? '答应了' : '推掉了'}`, 'social', { who: x.byName });
      if (ans === 'yes') {
        // 冲突的软安排往后让
        for (const i of t.plan) if (i.status === 'pending' && i.from != null && !i.firm && x.from < i.to && x.to > i.from) { if (i.src === 'agenda') { i.from = null; i.to = null; } else { const d = x.to - i.from + 0.2; i.from += d; i.to += d; } }
        t.plan.push({ id: 'p' + t.plan.length, k: 'social', t: x.t, s: '', mood: '轻松', at: x.at, src: 'meetup', firm: true, from: x.from, to: x.to, with: [x.byName], withChar: x.by, meet: x.id, status: 'pending' });
      }
    }
    return changed;
  }

  /** 从上次走到的时刻一路走到 until（事件驱动：只在有事发生的时刻停下来） */
  function advance(t, until) {
    PS = places();
    const m = meetLoad();
    let mChanged = false;
    for (let guard = 0; guard < 900; guard++) {
      if (MEET_FILE && checkInvites(t, t.clock, m)) mChanged = true;
      if (!t.cur) decide(t, t.clock);
      const c = t.cur;
      if (!c) break;
      let nextT = c.end, what = 'end', due = null, tm = null;
      if (c.hap && c.hap.at < nextT) { nextT = c.hap.at; what = 'hap'; }
      for (const it of t.plan) {
        if (it.status !== 'pending' || it.from == null || it.id === c.planId || (c.then && it.id === c.then)) continue;
        const s0 = startAtOf(t, it);
        // 离这段做完不到两分钟的，就让它做完再说（decide 会接上）
        if (s0 > c.from && s0 < nextT && s0 < c.end - 2 * MIN) { nextT = s0; what = 'due'; due = it; }
      }
      for (const x of t.timers) if (x.at < nextT) { nextT = Math.max(x.at, t.clock); what = 'timer'; tm = x; }
      if (MEET_FILE && c.k !== 'sleep') for (const x of m.list) if (x.day === t.day && x.by !== id && x.with.includes(id) && !x.resp?.[id] && x.inviteAt > t.clock && x.inviteAt < nextT) { nextT = x.inviteAt; what = 'invite'; }
      if (nextT > until) break;
      t.clock = Math.max(t.clock, nextT);
      if (what === 'hap') happen(t, c, t.clock);
      else if (what === 'due') preempt(t, c, due, t.clock);
      else if (what === 'timer') { t.timers = t.timers.filter((x) => x !== tm); handleTimer(t, tm, t.clock); }
      else if (what === 'invite') { /* 下一圈 checkInvites 处理 */ }
      else finish(t, c, t.clock);
    }
    t.clock = Math.max(t.clock, until);
    if (mChanged) meetSave(m);
  }

  // ── 跨天：昨天走到 24 点，把还在做的事、过了午夜的就寝、没办的打算交给今天 ──
  function carryFrom(y) {
    if (!y || y.schema !== 5) return null;
    const end = y.base + 24 * H;
    const c = y.cur;
    const carry = { energy: y.energy, loc: y.loc, bedAt: y.bedAt, asleep: !!(c && c.k === 'sleep'), carryItems: [] };
    const night = y.plan.find((i) => i.key === 'night' && i.from >= 12);
    carry.inNight = !!(night && (night.status !== 'pending' || (c && c.planId === night.id)));
    if (c && c.k !== 'sleep') {
      const remain = (c.end - end) / MIN;
      if (remain > 5) carry.cont = { t: c.t, k: c.k, at: c.room || (c.loc === 'home' ? 'room' : '@' + c.loc), s: c.s, mood: c.mood, d: Math.round(remain) };
      if (c.transit) carry.cont = { t: c.t, k: 'transit', at: '', atName: '', d: Math.max(3, Math.round(remain)), s: c.s, mood: c.mood, transit: c.transit };
    }
    if (c && c.k === 'sleep') carry.lastBedAt = y.lastBedAt || (y.base + (y.bedAt || 24) * H);
    // 计划里落到零点以后的作息（夜猫子的洗漱、睡觉）
    for (const i of y.plan) if (i.status === 'pending' && i.from != null && i.from >= 24 && i.k !== 'sleep' && i.key !== 'night') carry.carryItems.push({ ...i, from: i.from - 24, to: i.to - 24 });
    return carry;
  }
  function closeDay(y) {
    advance(y, y.base + 24 * H);
    const c = y.cur;
    if (c) { const keep = { ...c }; closeSeg(y, c, y.base + 24 * H); y.cur = keep; }
    // 没办成的打算挂到明天
    const w0 = jload(WORLD_FILE, {});
    const moved = y.plan.filter((i) => i.src === 'agenda' && !i.impulse && !i.auto && ['moved', 'pending', 'partial'].includes(i.status)).map((i) => i.t);
    const unf = (y.unfinished || []).map((u) => u.title).filter((x) => !/说好开始干活/.test(x));
    w0.carry = Array.from(new Set(moved.concat(unf))).slice(0, 4);
    // 留一份昨天的时间线给日程页（「昨天」）
    w0.history = (w0.history || []).filter((d) => d.day !== y.day).concat([{ day: y.day, segs: y.segs.map((s) => [Math.round(hOf(y, s.from) * 100) / 100, Math.round(hOf(y, s.to) * 100) / 100, s.k, s.t]) }]).slice(-7);
    w0.updatedAt = Date.now();
    jsave(WORLD_FILE, w0);
  }

  async function ensureToday(force = false) {
    const day = todayStr();
    const cur = jload(TODAY_FILE, null);
    if (!force && cur && cur.day === day && cur.schema === 5) return cur;
    PS = places();
    const base = dayStartOf(Date.now());
    // 昨天的那份接着走到午夜，再交接
    let carry = null;
    if (cur && cur.schema === 5 && cur.day === dayStrOf(base - 12 * H) && cur.clock > base - 30 * H) {
      try { closeDay(cur); carry = carryFrom(cur); } catch (e) { log('昨天收尾失败：' + e.message); }
    }
    const carryTitles = jload(WORLD_FILE, {}).carry || [];
    const frame0 = buildFrame(base, carry);
    let gen;
    try {
      gen = await genAgenda(frameText(frame0.items), carryTitles);
      log('今天的打算生成完毕（' + (gen.agenda || []).length + ' 件）');
    } catch (e) {
      log('模型生成失败，用兜底的打算：' + e.message);
      gen = { ...fallbackAgenda(carryTitles), fallback: true };
    }
    // 生成要几十秒，期间别的角色可能已经写了今天：以盘上为准
    const again = jload(TODAY_FILE, null);
    if (!force && again && again.day === day && again.schema === 5) return again;
    const t = newDay(base, carry, gen, Date.now(), frame0);
    t.lastBedAt = carry?.lastBedAt || (base + (Math.min(P.bed, 26) - 24) * H);
    if (!carry) t.energy = 30;
    advance(t, Date.now());
    saveToday(t);
    exportSchedule();
    return t;
  }

  /** 走到现在 */
  function tick(now = Date.now()) {
    const t = jload(TODAY_FILE, null);
    if (!t || t.day !== todayStr() || t.schema !== 5) return;
    advance(t, Math.min(now, t.base + 24 * H - 1));
    saveToday(t);
    exportSchedule();
  }

  function statsOf(t) {
    const segs = t.segs.concat(t.cur ? [{ ...t.cur, to: t.clock }] : []);
    const sum = (f) => segs.filter(f).reduce((s, x) => s + (x.to - x.from), 0) / MIN;
    return {
      workMin: Math.round(sum((s) => s.k === 'work')),
      sleepMin: Math.round(sum((s) => s.k === 'sleep' && hOf(t, s.from) < 13)),
      outMin: Math.round(sum((s) => s.loc && s.loc !== 'home' && s.loc !== 'road')),
      outTrips: segs.filter((s) => s.transit && /^出门/.test(s.t) && !/空地/.test(s.t)).length,
      places: Array.from(new Set(segs.filter((s) => s.loc && s.loc !== 'home' && s.loc !== 'road').map((s) => s.at))).filter(Boolean),
      socialCount: t.events.filter((e) => e.type === 'social').length
    };
  }

  /** 旧字段形状的「此刻」：social-life / sisters 兜底时直接读 today.json 的 current */
  function compatCur(t) {
    const c = t.cur;
    if (!c) return null;
    return {
      title: c.t, sensory: c.s, mood: c.mood, startedAt: c.from, durationMin: Math.max(1, Math.round((c.end - c.from) / MIN)),
      resume: c.note || '', at: c.at || '', tag: c.loc && c.loc !== 'home' ? 'out' : 'home', kind: c.k, room: c.room || '',
      transit: c.transit ? { dest: c.transit.dest === 'home' ? '家' : (placeById(c.transit.dest)?.name || '') } : null, endsAt: c.end
    };
  }
  function saveToday(t) { PS = places(); t.current = compatCur(t); jsave(TODAY_FILE, t); }

  function snapshot() {
    const t = jload(TODAY_FILE, null);
    if (!t) return null;
    PS = places();
    const d = new Date();
    const cur = t.schema === 5 ? compatCur(t) : (t.current || null);
    const w0 = jload(WORLD_FILE, {});
    const plan = (t.plan || []).filter((i) => i.from != null || i.status !== 'pending' || i.src === 'agenda').map((i) => ({
      id: i.id, t: i.t, k: i.k, key: i.key || '', src: i.src, from: i.from, to: i.to, at: i.at ? atName(i.at) : '', out: isOut(i.at),
      status: i.status, note: i.note || '', firm: !!i.firm, with: i.with || null, tentative: !!i.tentative, auto: !!(i.auto || i.impulse),
      aFrom: i.aFrom || null, aTo: i.aTo || null
    })).sort((a, b) => (a.from ?? 99) - (b.from ?? 99));
    const next = (t.plan || []).filter((i) => i.status === 'pending' && i.from != null && i.k !== 'sleep' && t.base + i.from * H > Date.now()).sort((a, b) => a.from - b.from)[0];
    return {
      char: id, name: name(), rig: opts.rig, schema: 5,
      day: t.day, weekday: '周' + '日一二三四五六'[d.getDay()], base: t.base, clock: t.clock,
      profile: P.label, job: P.job, thought: t.thought || '',
      current: cur,
      next: next ? { t: next.t, from: next.from, at: atName(next.at), with: next.with || null, k: next.k } : null,
      segs: (t.segs || []).map((s) => ({ from: s.from, to: s.to, t: s.t, k: s.k, at: s.at, out: s.loc !== 'home', transit: !!s.transit, pid: s.planId || undefined })),
      curPid: t.cur?.planId || null,
      plan,
      events: (t.events || []).map((e) => ({ at: e.at, ts: e.ts, text: e.text, type: e.type, who: e.who || undefined })),
      energy: Math.round(t.energy ?? 50), curve: t.curve || [],
      stats: t.schema === 5 ? statsOf(t) : null,
      bedAt: t.bedAt, wakeAt: t.wakeAt,
      unfinished: t.unfinished || [], todo: t.todo || [], carry: w0.carry || [],
      friends: friendList(), friendsToday: t.friendsToday || [],
      traces: (w0.traces || []).slice(-4),
      yesterday: (w0.history || []).filter((h0) => h0.day !== t.day).slice(-1)[0] || null,
      places: PS,
      weather: (opts.weather?.() || {}).text || null,
      exportedAt: Date.now()
    };
  }

  function exportSchedule() {
    try {
      const payload = snapshot();
      if (!payload) return;
      fs.mkdirSync(path.dirname(exportFile), { recursive: true });
      fs.writeFileSync(exportFile, 'window.__SCHEDULE_DATA=' + JSON.stringify(payload) + ';');
    } catch (e) { log('导出失败：' + e.message); }
  }

  /** 注入对话的那几行：此刻 / 刚才 / 今天的打算走到哪了 / 等会儿 */
  function lifeLines() {
    const t = jload(TODAY_FILE, null);
    if (!t || t.day !== todayStr() || t.schema !== 5) return [];
    PS = places();
    const lines = [];
    const c = t.cur;
    if (c) {
      const mins = Math.max(0, Math.round((Date.now() - c.from) / MIN));
      if (c.transit) lines.push(`- 此刻：在路上——${c.t}（走了 ${mins} 分钟）`);
      else if (c.k === 'sleep') lines.push(`- 此刻：在睡觉（${c.t}，睡了 ${minsText(mins)}）`);
      else lines.push(`- 此刻：在「${c.at || '家'}」${c.t}${c.s ? '——' + c.s : ''}（${mins < 3 ? '刚开始' : '做了约 ' + minsText(mins)}${c.note ? '，' + c.note : ''}）`);
    } else lines.push('- 此刻：没在做什么，就是待着');
    const recent = (t.segs || []).filter((s) => !s.transit && s.k !== 'rest').slice(-2).map((s) => `${hmOf(s.from)} ${s.t}`);
    if (recent.length) lines.push('- 刚才：' + recent.join('；'));
    const ag = (t.plan || []).filter((i) => i.src === 'agenda' && !i.auto && !i.impulse || i.src === 'meetup');
    if (ag.length) {
      const mark = { done: '做完了', doing: '正在做', partial: '做了一半', moved: '挪到明天', skipped: '没做', pending: '还没做' };
      lines.push('- 今天原本打算：' + ag.map((i) => `${i.t}（${mark[i.status] || '还没做'}${i.note && i.status !== 'done' ? '，' + i.note : ''}）`).join('；'));
    }
    const work = (t.plan || []).find((i) => i.k === 'work' && (i.status === 'pending' || i.status === 'doing'));
    if (work && !(c && c.planId === work.id)) lines.push(`- 今天的活儿：${hmH(work.from)}~${hmH(work.to)} ${work.t}${isOut(work.at) ? '（' + atName(work.at) + '）' : ''}`);
    const nx = (t.plan || []).filter((i) => i.status === 'pending' && i.from != null && t.base + i.from * H > Date.now() && i.k !== 'sleep' && (i.firm || i.k === 'meal' || i.src === 'meetup')).sort((a, b) => a.from - b.from)[0];
    if (nx) lines.push(`- 等会儿：${hmH(nx.from)} ${nx.t}${isOut(nx.at) ? '（去' + atName(nx.at) + '）' : ''}${nx.with?.length ? '，和' + nx.with.join('、') + '约好的' : ''}`);
    if ((t.unfinished || []).length) lines.push('- 没做完的：' + t.unfinished.map((u) => u.title).join(' / '));
    if ((t.todo || []).length) lines.push('- 心里挂着的：' + t.todo[0]);
    const traces = (jload(WORLD_FILE, {}).traces || []).slice(-1);
    if (traces.length) lines.push('- 这个世界里的痕迹：' + traces[0]);
    const ft = (t.friendsToday || []).filter((f) => f && f.name && f.text);
    if (ft.length) { const f0 = pick(ft); lines.push(`- ${f0.name}今天：${f0.text}`); }
    lines.push('这些是背景，不是要汇报的内容。**更远的安排别编**；已经发生或已经定下的事可以说：'
      + '此刻在哪、在做什么、几点要出去吃饭/上班/见谁、大概多久回来。');
    return lines;
  }

  /** 心跳：跨天先生成，否则走一步。 */
  function beat() {
    const t0 = jload(TODAY_FILE, null);
    if (!t0 || t0.day !== todayStr() || t0.schema !== 5) return ensureToday(false).then(() => tick());
    tick();
    return Promise.resolve();
  }

  return { id, ensureToday, tick, beat, exportSchedule, snapshot, lifeLines, todayFile: TODAY_FILE };
}

export { todayStr, weekday, nowHM, PROFILES };

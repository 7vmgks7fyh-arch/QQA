/* 立直麻将规则引擎（2026-10-31）：纯计算，不碰页面。浏览器里挂在 window.MJ，node 里 require 也能用（自测用）。
   牌的编号：
     · 牌种 0~33：0-8 一~九万，9-17 一~九筒，18-26 一~九索，27-30 东南西北，31-33 白发中
     · 实物牌 0~135：牌种 = id >> 2；每种的第 0 张五（id 16 / 52 / 88）是赤五
   提供：向听数、听哪些牌、和牌拆解、役种 / 番符 / 点数、AI 出牌与鸣牌判断。 */
(function (root) {
  'use strict';
  const MAN = 0, PIN = 9, SOU = 18, HONOR = 27;
  const RED = new Set([16, 52, 88]);
  const type = (id) => id >> 2;
  const isRed = (id) => RED.has(id);
  const isHonor = (t) => t >= HONOR;
  const isTerm = (t) => t < HONOR && (t % 9 === 0 || t % 9 === 8);
  const isYaochu = (t) => isHonor(t) || isTerm(t);
  const suitOf = (t) => (t < 27 ? Math.floor(t / 9) : 3);
  const NUM = '一二三四五六七八九';
  const NAMES = [...[...NUM].map((n) => n + '万'), ...[...NUM].map((n) => n + '筒'), ...[...NUM].map((n) => n + '索'), '东', '南', '西', '北', '白', '发', '中'];
  const WIND = ['东', '南', '西', '北'];
  const YAOCHU = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

  function counts(ids) { const c = new Array(34).fill(0); for (const id of ids) c[type(id)]++; return c; }
  function countsT(types) { const c = new Array(34).fill(0); for (const t of types) c[t]++; return c; }

  /* ── 向听数 ── */
  const memo = new Map();
  function shantenNormal(c, meldCount) {
    const key = c.join('') + '|' + meldCount;
    if (memo.has(key)) return memo.get(key);
    let best = 8;
    const cc = c.slice();
    function score(sets, taatsu, pair) { const t = Math.min(taatsu, 4 - sets); return 8 - 2 * sets - t - (pair ? 1 : 0); }
    function dfs(i, sets, taatsu, pair) {
      while (i < 34 && !cc[i]) i++;
      if (i >= 34) { const s = score(sets, taatsu, pair); if (s < best) best = s; return; }
      // 剪枝：剩下的牌最理想地拼（每 3 张一个面子 = 2 分，再加雀头 1 分）也赶不上现在的最好成绩，就不往下走
      const optimistic = 8 - Math.min(8, 2 * sets + Math.min(taatsu, 4 - sets) + Math.floor((2 * remain(i)) / 3)) - 1;
      if (optimistic >= best) return;
      if (cc[i] >= 3) { cc[i] -= 3; dfs(i, sets + 1, taatsu, pair); cc[i] += 3; }
      if (i < 27 && i % 9 <= 6 && cc[i + 1] && cc[i + 2]) { cc[i]--; cc[i + 1]--; cc[i + 2]--; dfs(i, sets + 1, taatsu, pair); cc[i]++; cc[i + 1]++; cc[i + 2]++; }
      if (!pair && cc[i] >= 2) { cc[i] -= 2; dfs(i, sets, taatsu, true); cc[i] += 2; }
      if (cc[i] >= 2) { cc[i] -= 2; dfs(i, sets, taatsu + 1, pair); cc[i] += 2; }
      if (i < 27 && i % 9 <= 7 && cc[i + 1]) { cc[i]--; cc[i + 1]--; dfs(i, sets, taatsu + 1, pair); cc[i]++; cc[i + 1]++; }
      if (i < 27 && i % 9 <= 6 && cc[i + 2]) { cc[i]--; cc[i + 2]--; dfs(i, sets, taatsu + 1, pair); cc[i]++; cc[i + 2]++; }
      cc[i]--; dfs(i, sets, taatsu, pair); cc[i]++;   // 这一张当孤张，同种剩下的几张继续试
    }
    function remain(i) { let n = 0; for (let k = i; k < 34; k++) n += cc[k]; return n; }
    dfs(0, meldCount, 0, false);
    if (memo.size > 60000) memo.clear();
    memo.set(key, best);
    return best;
  }
  function shantenChiitoi(c) { let pairs = 0, kinds = 0; for (const n of c) { if (n >= 1) kinds++; if (n >= 2) pairs++; } return 6 - pairs + Math.max(0, 7 - kinds); }
  function shantenKokushi(c) { let k = 0, pair = 0; for (const t of YAOCHU) { if (c[t]) k++; if (c[t] >= 2) pair = 1; } return 13 - k - pair; }
  /** 向听数：-1 = 和了，0 = 听牌。meldCount 是副露（含暗杠）的组数 */
  function shanten(c, meldCount = 0) {
    let s = shantenNormal(c, meldCount);
    if (meldCount === 0) s = Math.min(s, shantenChiitoi(c), shantenKokushi(c));
    return s;
  }
  /** 听牌时听哪些牌种（13 张 + 副露） */
  function waits(c, meldCount = 0) {
    const out = [];
    for (let t = 0; t < 34; t++) {
      if (c[t] >= 4) continue;
      c[t]++;
      if (shanten(c, meldCount) === -1) out.push(t);
      c[t]--;
    }
    return out;
  }

  /* ── 和牌拆解：手里的 14 -3×副露 张拆成雀头 + 面子 ── */
  function decompose(c) {
    const res = [];
    for (let p = 0; p < 34; p++) {
      if (c[p] < 2) continue;
      const cc = c.slice(); cc[p] -= 2;
      const sets = [];
      (function rec(i) {
        while (i < 34 && !cc[i]) i++;
        if (i >= 34) { res.push({ pair: p, sets: sets.slice() }); return; }
        if (cc[i] >= 3) { cc[i] -= 3; sets.push({ k: 'kou', t: i }); rec(i); sets.pop(); cc[i] += 3; }
        if (i < 27 && i % 9 <= 6 && cc[i + 1] && cc[i + 2]) { cc[i]--; cc[i + 1]--; cc[i + 2]--; sets.push({ k: 'shun', t: i }); rec(i); sets.pop(); cc[i]++; cc[i + 1]++; cc[i + 2]++; }
      })(0);
    }
    return res;
  }

  /* ── 宝牌 ── */
  function doraOf(ind) {
    if (ind < 27) return Math.floor(ind / 9) * 9 + ((ind % 9) + 1) % 9;
    if (ind <= 30) return 27 + ((ind - 27 + 1) % 4);
    return 31 + ((ind - 31 + 1) % 3);
  }

  /* ── 役种 / 番符 / 点数 ──
     ctx: { hand: 和牌时手里的实物牌（含和了牌）, melds: [{ kind: 'chi'|'pon'|'minkan'|'ankan'|'kakan', tiles: [id...] }],
            win: 和了牌 id, tsumo, riichi, doubleRiichi, ippatsu, seatWind 0-3, roundWind 0-3, dealer,
            doraInd: [牌种], uraInd: [牌种], haitei, houtei, rinshan, chankan, tenhou, chiihou } */
  const YAKUHAI_NAME = { 31: '役牌 白', 32: '役牌 发', 33: '役牌 中' };
  function evaluate(ctx) {
    const melds = ctx.melds || [];
    const closed = melds.every((m) => m.kind === 'ankan');
    const handC = counts(ctx.hand);
    const winT = type(ctx.win);
    const meldSets = melds.map((m) => ({ k: m.kind === 'chi' ? 'shun' : m.kind === 'pon' ? 'kou' : 'kan', t: Math.min(...m.tiles.map(type)), open: m.kind !== 'ankan', kan: m.kind.includes('kan') }));
    const allIds = [...ctx.hand, ...melds.flatMap((m) => m.tiles)];
    const allTypes = allIds.map(type);
    const seatW = 27 + ctx.seatWind, roundW = 27 + ctx.roundWind;
    // 宝牌
    const doraT = (ctx.doraInd || []).map(doraOf), uraT = (ctx.uraInd || []).map(doraOf);
    const dora = allTypes.reduce((n, t) => n + doraT.filter((d) => d === t).length, 0);
    const aka = allIds.filter(isRed).length;
    const ura = ctx.riichi ? allTypes.reduce((n, t) => n + uraT.filter((d) => d === t).length, 0) : 0;
    const bonus = (list) => { if (dora) list.push({ name: '宝牌', han: dora }); if (aka) list.push({ name: '赤宝牌', han: aka }); if (ura) list.push({ name: '里宝牌', han: ura }); };

    const candidates = [];
    const base = [];
    if (ctx.doubleRiichi) base.push({ name: '两立直', han: 2 }); else if (ctx.riichi) base.push({ name: '立直', han: 1 });
    if (ctx.ippatsu) base.push({ name: '一发', han: 1 });
    if (closed && ctx.tsumo) base.push({ name: '门前清自摸和', han: 1 });
    if (ctx.haitei) base.push({ name: '海底摸月', han: 1 });
    if (ctx.houtei) base.push({ name: '河底捞鱼', han: 1 });
    if (ctx.rinshan) base.push({ name: '岭上开花', han: 1 });
    if (ctx.chankan) base.push({ name: '抢杠', han: 1 });
    const tanyao = allTypes.every((t) => !isYaochu(t));
    if (tanyao) base.push({ name: '断幺九', han: 1 });
    const suitsUsed = new Set(allTypes.filter((t) => t < 27).map(suitOf));
    const hasHonor = allTypes.some(isHonor);
    if (suitsUsed.size === 1 && hasHonor) base.push({ name: '混一色', han: closed ? 3 : 2 });
    if (suitsUsed.size === 1 && !hasHonor) base.push({ name: '清一色', han: closed ? 6 : 5 });
    if (allTypes.every(isYaochu) && hasHonor && allTypes.some(isTerm)) base.push({ name: '混老头', han: 2 });

    // 役满
    const yakuman = [];
    if (ctx.tenhou) yakuman.push({ name: '天和', han: 13 });
    if (ctx.chiihou) yakuman.push({ name: '地和', han: 13 });
    if (allTypes.every(isHonor)) yakuman.push({ name: '字一色', han: 13 });
    if (allTypes.every(isTerm)) yakuman.push({ name: '清老头', han: 13 });
    if (allTypes.every((t) => [19, 20, 21, 23, 25, 32].includes(t))) yakuman.push({ name: '绿一色', han: 13 });
    if (melds.filter((m) => m.kind.includes('kan')).length === 4) yakuman.push({ name: '四杠子', han: 13 });

    // 国士无双
    if (closed && melds.length === 0 && shantenKokushi(handC) === -1) {
      const y = [...yakuman, { name: '国士无双', han: 13 }];
      candidates.push({ yaku: y, yakuman: true, fu: 0 });
    }
    // 七对子
    if (closed && melds.length === 0 && handC.filter((n) => n === 2).length === 7) {
      const y = [...base, { name: '七对子', han: 2 }];
      if (yakuman.length) candidates.push({ yaku: yakuman, yakuman: true, fu: 25 });
      else { bonus(y); candidates.push({ yaku: y, fu: 25 }); }
    }
    // 一般形：每种拆法 × 和了牌落在哪一组，取最高分
    for (const d of decompose(handC)) {
      const spots = [];
      if (d.pair === winT) spots.push({ where: 'pair' });
      d.sets.forEach((s, i) => {
        if (s.k === 'kou' && s.t === winT) spots.push({ where: 'kou', i });
        if (s.k === 'shun' && winT >= s.t && winT <= s.t + 2) {
          const pos = winT - s.t, n = s.t % 9;
          const wait = pos === 1 ? 'kanchan' : (pos === 0 && n === 6) || (pos === 2 && n === 0) ? 'penchan' : 'ryanmen';
          spots.push({ where: 'shun', i, wait });
        }
      });
      for (const sp of spots) {
        // 每组面子是暗是明：手里的刻子是暗刻，荣和凑成的那组刻子算明刻
        const sets = [
          ...d.sets.map((s, i) => ({ ...s, open: false, kan: false, ronKou: !ctx.tsumo && sp.where === 'kou' && sp.i === i })),
          ...meldSets
        ];
        const y = base.slice();
        const yk = yakuman.slice();
        const shuns = sets.filter((s) => s.k === 'shun');
        const kous = sets.filter((s) => s.k !== 'shun');
        const isValuePair = d.pair >= 31 || d.pair === seatW || d.pair === roundW;
        const pinfu = closed && shuns.length === 4 && !isValuePair && sp.where === 'shun' && sp.wait === 'ryanmen';
        if (pinfu) y.push({ name: '平和', han: 1 });
        // 一杯口 / 二杯口
        if (closed) {
          const sc = {}; for (const s of shuns) sc[s.t] = (sc[s.t] || 0) + 1;
          const peiko = Object.values(sc).reduce((n, v) => n + Math.floor(v / 2), 0);
          if (peiko === 2) y.push({ name: '二杯口', han: 3 }); else if (peiko === 1) y.push({ name: '一杯口', han: 1 });
        }
        // 役牌
        for (const k of kous) {
          if (k.t >= 31) y.push({ name: YAKUHAI_NAME[k.t], han: 1 });
          if (k.t === seatW) y.push({ name: '自风 ' + WIND[ctx.seatWind], han: 1 });
          if (k.t === roundW) y.push({ name: '场风 ' + WIND[ctx.roundWind], han: 1 });
        }
        // 三色同顺 / 一气通贯 / 三色同刻
        const has = (k, t) => sets.some((s) => (k === 'shun' ? s.k === 'shun' : s.k !== 'shun') && s.t === t);
        for (let n = 0; n < 7; n++) if (has('shun', n) && has('shun', 9 + n) && has('shun', 18 + n)) { y.push({ name: '三色同顺', han: closed ? 2 : 1 }); break; }
        for (const s0 of [0, 9, 18]) if (has('shun', s0) && has('shun', s0 + 3) && has('shun', s0 + 6)) { y.push({ name: '一气通贯', han: closed ? 2 : 1 }); break; }
        for (let n = 0; n < 9; n++) if (has('kou', n) && has('kou', 9 + n) && has('kou', 18 + n)) { y.push({ name: '三色同刻', han: 2 }); break; }
        // 全带幺 / 纯全带
        const groupYao = (s) => (s.k === 'shun' ? isTerm(s.t) || isTerm(s.t + 2) : isYaochu(s.t));
        if (sets.every(groupYao) && isYaochu(d.pair) && shuns.length > 0) {
          if (!hasHonor) y.push({ name: '纯全带幺九', han: closed ? 3 : 2 }); else y.push({ name: '混全带幺九', han: closed ? 2 : 1 });
        }
        // 对对和 / 暗刻 / 三杠子
        if (kous.length === 4) y.push({ name: '对对和', han: 2 });
        const ankou = kous.filter((k) => !k.open && !k.ronKou).length;
        if (ankou === 4) yk.push({ name: '四暗刻', han: 13 }); else if (ankou === 3) y.push({ name: '三暗刻', han: 2 });
        if (kous.filter((k) => k.kan).length === 3) y.push({ name: '三杠子', han: 2 });
        // 三元 / 四喜
        const dragonKou = kous.filter((k) => k.t >= 31).length, windKou = kous.filter((k) => k.t >= 27 && k.t <= 30).length;
        if (dragonKou === 3) yk.push({ name: '大三元', han: 13 });
        else if (dragonKou === 2 && d.pair >= 31) y.push({ name: '小三元', han: 2 });
        if (windKou === 4) yk.push({ name: '大四喜', han: 26 });
        else if (windKou === 3 && d.pair >= 27 && d.pair <= 30) yk.push({ name: '小四喜', han: 13 });
        // 九莲宝灯
        if (closed && suitsUsed.size === 1 && !hasHonor) {
          const s0 = [...suitsUsed][0] * 9, need = [3, 1, 1, 1, 1, 1, 1, 1, 3];
          if (need.every((n, k) => handC[s0 + k] >= n)) yk.push({ name: '九莲宝灯', han: 13 });
        }
        if (yk.length) { candidates.push({ yaku: yk, yakuman: true, fu: 0 }); continue; }
        // 符
        let fu;
        if (pinfu && ctx.tsumo) fu = 20;
        else {
          fu = 20;
          if (closed && !ctx.tsumo) fu += 10;
          if (ctx.tsumo && !pinfu) fu += 2;
          for (const k of kous) {
            let f = isYaochu(k.t) ? 4 : 2;
            if (!k.open && !k.ronKou) f *= 2;
            if (k.kan) f *= 4;
            fu += f;
          }
          if (d.pair >= 31) fu += 2;
          if (d.pair === seatW) fu += 2;
          if (d.pair === roundW) fu += 2;
          if (sp.where === 'pair' || (sp.where === 'shun' && sp.wait !== 'ryanmen')) fu += 2;
          if (!closed && fu === 20) fu = 30;   // 鸣牌的平和型荣和按 30 符
          fu = Math.ceil(fu / 10) * 10;
        }
        bonus(y);
        candidates.push({ yaku: y, fu });
      }
    }
    // 只有宝牌不算和（宝牌不是役）
    const valid = candidates.filter((c) => c.yakuman || c.yaku.some((x) => !['宝牌', '赤宝牌', '里宝牌'].includes(x.name)));
    if (!valid.length) return null;
    let best = null;
    for (const c of valid) {
      const han = c.yaku.reduce((n, x) => n + x.han, 0);
      const r = { ...c, han, ...points(han, c.fu, c.yakuman, ctx.dealer) };
      if (!best || r.basic > best.basic || (r.basic === best.basic && r.han > best.han)) best = r;
    }
    return best;
  }
  const up100 = (x) => Math.ceil(x / 100) * 100;
  function points(han, fu, yakuman, dealer) {
    let basic, label = '';
    if (yakuman) { const m = Math.max(1, Math.floor(han / 13)); basic = 8000 * m; label = m > 1 ? `${m} 倍役满` : '役满'; }
    else if (han >= 13) { basic = 8000; label = '累计役满'; }
    else if (han >= 11) { basic = 6000; label = '三倍满'; }
    else if (han >= 8) { basic = 4000; label = '倍满'; }
    else if (han >= 6) { basic = 3000; label = '跳满'; }
    else { basic = fu * Math.pow(2, han + 2); if (han >= 5 || basic >= 2000) { basic = 2000; label = '满贯'; } }
    return {
      basic, label,
      ron: up100(basic * (dealer ? 6 : 4)),
      tsumoDealer: up100(basic * 2),          // 子家自摸时庄家付的
      tsumoOther: up100(basic * (dealer ? 2 : 1))   // 其他人付的（庄家自摸时每人付这个）
    };
  }

  /* ── AI ── */
  /** 进张数：打掉某张以后，能让向听数前进的牌还剩几张（看得到的已经扣掉） */
  function ukeire(c, meldCount, visible) {
    const s0 = shanten(c, meldCount);
    let n = 0;
    for (let t = 0; t < 34; t++) {
      const left = 4 - c[t] - (visible ? visible[t] : 0);
      if (left <= 0) continue;
      c[t]++;
      if (shanten(c, meldCount) < s0) n += left;
      c[t]--;
    }
    return n;
  }
  /** 选一张打出去：向听数最小 → 进张最多 → 字牌和幺九先走 → 有人立直时先打安全牌 */
  function chooseDiscard(handIds, meldCount, opts = {}) {
    const c = counts(handIds);
    const danger = opts.danger;   // { safe: Set<牌种>, threat: bool }
    let best = null;
    const tried = new Set();
    for (const id of handIds) {
      const t = type(id);
      if (tried.has(t)) continue;
      tried.add(t);
      c[t]--;
      const sh = shanten(c, meldCount);
      const uk = sh <= 3 ? ukeire(c, meldCount, opts.visible) : 0;
      c[t]++;
      let score = -sh * 1000 + uk;
      if (isHonor(t)) score += (t >= 31 || t === 27 + (opts.seatWind ?? -9) || t === 27 + (opts.roundWind ?? -9)) ? 2 : 6;
      else if (isTerm(t)) score += 3;
      if (isRed(id)) score -= 8;
      if (danger?.threat) {
        const safe = danger.safe.has(t);
        if (sh >= 1) score += safe ? 5000 : isHonor(t) ? 800 : 0;   // 离听牌远：弃和，先打现物
        else score += safe ? 300 : 0;
      }
      if (!best || score > best.score) best = { id, score, sh };
    }
    // 同一种牌里有赤五就留着赤五
    const sameType = handIds.filter((x) => type(x) === type(best.id));
    const pick = sameType.find((x) => !isRed(x)) ?? best.id;
    return { id: pick, shanten: best.sh };
  }

  const api = { type, isRed, isHonor, isTerm, isYaochu, suitOf, NAMES, WIND, counts, countsT, shanten, waits, decompose, doraOf, evaluate, points, ukeire, chooseDiscard };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MJ = api;
})(typeof window !== 'undefined' ? window : globalThis);

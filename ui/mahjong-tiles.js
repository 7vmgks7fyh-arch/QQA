/* 麻将牌面（2026-10-31）：34 种牌 + 3 张赤五，全用 SVG 现画，生成一次缓存成 data URL 当背景图用。
   万子：上面毛笔字数字（五写作「伍」）、下面红「萬」；筒子：一个个圆饼；索子：一根根竹节（一索是一只小鸟）；
   字牌：东南西北粗毛笔黑字，中红、發绿，白是空白牌。字体用系统自带的楷体，再描一圈同色的边，看着像粗毛笔。 */
(function () {
  'use strict';
  const W = 60, H = 80;
  const cache = new Map();
  const BLUE = '#1f4f9a', GREEN = '#1f7a4c', RED = '#c8322f', INK = '#1b1b1b';
  const NUM = '一二三四伍六七八九';
  const BRUSH = "KaiTi,STKaiti,'Kaiti SC',KaiTi_GB2312,serif";
  const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${inner}</svg>`;

  function man(n, red) {
    const c = red ? RED : INK;
    return `<text x="30" y="35" text-anchor="middle" font-size="29" font-weight="900" font-family="${BRUSH}" fill="${c}" stroke="${c}" stroke-width="${n === 1 ? 2.6 : 1.5}" stroke-linejoin="round" paint-order="stroke">${NUM[n - 1]}</text>
      <text x="30" y="71" text-anchor="middle" font-size="32" font-weight="900" font-family="${BRUSH}" fill="${RED}" stroke="${RED}" stroke-width="1.2" stroke-linejoin="round" paint-order="stroke">萬</text>`;
  }
  // 筒子：每个圆饼 = 外圈 + 内圈 + 花心
  const PIN_POS = {
    1: [[30, 40, 21]], 2: [[30, 22, 11], [30, 58, 11]], 3: [[16, 18, 9.5], [30, 40, 9.5], [44, 62, 9.5]],
    4: [[18, 23, 10], [42, 23, 10], [18, 57, 10], [42, 57, 10]], 5: [[17, 19, 9], [43, 19, 9], [30, 40, 9], [17, 61, 9], [43, 61, 9]],
    6: [[18, 15, 8.5], [42, 15, 8.5], [18, 40, 8.5], [42, 40, 8.5], [18, 65, 8.5], [42, 65, 8.5]],
    7: [[15, 12, 7.5], [30, 21, 7.5], [45, 30, 7.5], [18, 50, 7.5], [42, 50, 7.5], [18, 68, 7.5], [42, 68, 7.5]],
    8: [[18, 11, 7.5], [42, 11, 7.5], [18, 30, 7.5], [42, 30, 7.5], [18, 50, 7.5], [42, 50, 7.5], [18, 69, 7.5], [42, 69, 7.5]],
    9: [[14, 14, 7.5], [30, 14, 7.5], [46, 14, 7.5], [14, 40, 7.5], [30, 40, 7.5], [46, 40, 7.5], [14, 66, 7.5], [30, 66, 7.5], [46, 66, 7.5]]
  };
  const PIN_COL = {
    1: [RED], 2: [GREEN, BLUE], 3: [BLUE, RED, GREEN], 4: [BLUE, GREEN, GREEN, BLUE], 5: [BLUE, GREEN, RED, GREEN, BLUE],
    6: [GREEN, GREEN, RED, RED, RED, RED], 7: [GREEN, GREEN, GREEN, RED, RED, RED, RED], 8: Array(8).fill(BLUE), 9: [BLUE, BLUE, BLUE, RED, RED, RED, GREEN, GREEN, GREEN]
  };
  function pin(n, red) {
    return PIN_POS[n].map(([x, y, r], i) => {
      const c = red ? RED : PIN_COL[n][i];
      if (n === 1) return `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${GREEN}" stroke-width="3"/><circle cx="${x}" cy="${y}" r="${r - 5}" fill="none" stroke="${BLUE}" stroke-width="3" stroke-dasharray="3 2.4"/><circle cx="${x}" cy="${y}" r="${r - 10}" fill="${RED}"/><circle cx="${x}" cy="${y}" r="3" fill="#fff"/>`;
      return `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${c}" stroke-width="2.4"/><circle cx="${x}" cy="${y}" r="${r * 0.55}" fill="${c}"/><circle cx="${x}" cy="${y}" r="${r * 0.2}" fill="#fff"/>`;
    }).join('');
  }
  // 索子：一根竹子 = 圆角长条 + 中间一道节
  function stick(x, y, h, c) {
    return `<rect x="${x - 3.6}" y="${y - h / 2}" width="7.2" height="${h}" rx="3.4" fill="${c}"/><rect x="${x - 4.4}" y="${y - 1.4}" width="8.8" height="2.8" rx="1.2" fill="${c}"/><line x1="${x}" y1="${y - h / 2 + 3}" x2="${x}" y2="${y + h / 2 - 3}" stroke="#ffffff66" stroke-width="1.2"/>`;
  }
  const SOU_POS = {
    2: [[30, 22], [30, 58]], 3: [[30, 22], [18, 58], [42, 58]], 4: [[18, 22], [42, 22], [18, 58], [42, 58]],
    5: [[16, 22], [44, 22], [30, 40, 1], [16, 58], [44, 58]], 6: [[15, 22], [30, 22], [45, 22], [15, 58], [30, 58], [45, 58]],
    7: [[30, 14, 1], [15, 42], [30, 42], [45, 42], [15, 66], [30, 66], [45, 66]],
    8: [[12, 22], [24, 18], [36, 18], [48, 22], [12, 58], [24, 62], [36, 62], [48, 58]],
    9: [[15, 14], [30, 14, 1], [45, 14], [15, 40], [30, 40, 1], [45, 40], [15, 66], [30, 66, 1], [45, 66]]
  };
  function sou(n, red) {
    if (n === 1) {   // 一索：一只小鸟
      return `<ellipse cx="30" cy="44" rx="12" ry="15" fill="${GREEN}"/><circle cx="30" cy="24" r="8" fill="${GREEN}"/><path d="M36 22 l9 3 l-9 3 z" fill="#e6a23c"/><circle cx="32" cy="22" r="1.8" fill="#fff"/>
        <path d="M22 54 q-8 12 -2 20 M30 58 q0 12 0 18 M38 54 q8 12 2 20" stroke="${RED}" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M22 40 q8 6 16 0" stroke="#ffffff88" stroke-width="2" fill="none"/>`;
    }
    const h = n <= 4 ? 30 : n <= 6 ? 30 : 22;
    return SOU_POS[n].map(([x, y, r]) => stick(x, y, h, red || r ? RED : GREEN)).join('');
  }
  function honor(t) {
    const ch = ['東', '南', '西', '北', '', '發', '中'][t - 27];
    if (t === 31) return '';   // 白：空白牌
    const col = t === 32 ? GREEN : t === 33 ? RED : INK;
    return `<text x="30" y="57" text-anchor="middle" font-size="46" font-weight="900" font-family="${BRUSH}" fill="${col}" stroke="${col}" stroke-width="1.9" stroke-linejoin="round" paint-order="stroke">${ch}</text>`;
  }

  function face(t, red = false) {
    const key = t + (red ? 'r' : '');
    if (cache.has(key)) return cache.get(key);
    const inner = t < 9 ? man(t + 1, red) : t < 18 ? pin(t - 8, red) : t < 27 ? sou(t - 17, red) : honor(t);
    const url = 'url("data:image/svg+xml;utf8,' + encodeURIComponent(svg(inner)) + '")';
    cache.set(key, url);
    return url;
  }
  const WALLS = '<b class="wt"></b><b class="wb"></b><b class="wl"></b><b class="wr"></b><b class="wk"></b>';   // wk：背面那块绿色的盖子
  /** 一张牌的 HTML。id 是实物牌编号（-1 = 牌背）；cls 额外的 class */
  function html(id, cls = '', attrs = '') {
    // 四块侧面（上下左右）：平面的地方不显示，放在 3D 桌面上 / 手牌里时立起来，牌就有厚度了
    if (id < 0) return `<span class="mj-t back ${cls}" ${attrs}>${WALLS}</span>`;
    const t = id >> 2, red = [16, 52, 88].includes(id);
    return `<span class="mj-t ${red ? 'red' : ''} ${cls}" data-id="${id}" data-t="${t}" style="--face:${face(t, red).replace(/"/g, '&quot;')}" ${attrs}><i></i>${WALLS}</span>`;
  }
  window.MJTiles = { face, html };
})();

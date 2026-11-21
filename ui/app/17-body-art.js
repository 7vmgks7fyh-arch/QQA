/* 看板「她的身体」的人物和器官画面（日系二次元风格）。
 * 人物参考首页角色：深蓝长发、发尾青色挑染、小鱼发夹、浅蓝连帽衫、白 T、深蓝短裤、过膝袜和小白鞋。
 * 坐标系和身体卡一致（viewBox 240×560，x=120 为中线），器官位置来自 body-catalog.mjs 的 xy。
 * 只画穿着衣服的角色和器官示意，没有任何裸露或性相关的细节。 */
(() => {
  'use strict';
  // 把右半边的路径镜像到左半边（所有坐标都写成 "x y" 成对）
  const mirror = d => d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x, y) => `${+(240 - Number(x)).toFixed(2)} ${y}`);
  const pair = (d, attrs = '') => `<path d="${d}" ${attrs}/><path d="${mirror(d)}" ${attrs}/>`;

  const defs = `
    <linearGradient id="bd-hair" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c2348"/><stop offset=".5" stop-color="#25305f"/><stop offset=".78" stop-color="#2b7fa6"/><stop offset="1" stop-color="#56e3e8"/></linearGradient>
    <linearGradient id="bd-hair-front" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#232b58"/><stop offset="1" stop-color="#1a2146"/></linearGradient>
    <linearGradient id="bd-lock" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#222a55"/><stop offset=".55" stop-color="#26356a"/><stop offset="1" stop-color="#4fd9e3"/></linearGradient>
    <linearGradient id="bd-skin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff1ea"/><stop offset="1" stop-color="#fbe0d4"/></linearGradient>
    <linearGradient id="bd-hoodie" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c4ecf7"/><stop offset="1" stop-color="#8fcfe6"/></linearGradient>
    <linearGradient id="bd-sleeve" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b6e5f3"/><stop offset="1" stop-color="#8ccbe2"/></linearGradient>
    <linearGradient id="bd-iris" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d3a86"/><stop offset=".55" stop-color="#3f7fd6"/><stop offset="1" stop-color="#8fdcff"/></linearGradient>
    <radialGradient id="bd-blush"><stop offset="0" stop-color="#ff8fa6" stop-opacity=".9"/><stop offset="1" stop-color="#ff8fa6" stop-opacity="0"/></radialGradient>
    <radialGradient id="bd-fever-grad"><stop offset="0" stop-color="#ff9a7a" stop-opacity=".45"/><stop offset="1" stop-color="#ff9a7a" stop-opacity="0"/></radialGradient>
    <radialGradient id="bd-floor"><stop offset="0" stop-color="#7fb6cc" stop-opacity=".35"/><stop offset="1" stop-color="#7fb6cc" stop-opacity="0"/></radialGradient>
    <filter id="bd-soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4"/></filter>`;

  // ── 人物 ──
  const backHair = 'M120 5 C144 5 159 20 160 46 C161 78 159 112 162 150 C165 196 171 246 167 296 L163 286 L159 304 L154 288 L149 300 L145 276 L120 262 Z';
  const face = 'M119.5 18 C140 18 150 31 150.5 49 C151 62 147 72 140 80 C133 87 126 91.5 119.5 92.5 Z';
  const leg = 'M123.5 332 L157 332 C159 360 157 390 153 416 C151 432 152 450 150 470 C148 490 146 506 146.5 520 L130 522 C130 506 128 488 128 470 C127 450 128 432 127 416 C126 392 123.5 366 123.5 332 Z';
  const shoe = 'M128 516 L148 516 C153 522 159 531 159 541 C159 551 151 556 139 556 C130 556 125.5 552 125.5 546 C125.5 536 127 526 128 516 Z';
  const shorts = 'M119.5 286 L150 286 L158 334 C148 339 133 339 124.5 334 L120 318 L119.5 318 Z';
  const tee = 'M119.5 108 L131 110 C138 112 143 116 146 122 L148 200 L150 292 L119.5 292 Z';
  const hoodiePanel = 'M127 112 C136 111 147 113 155 117 C165 122 169 131 167 148 C164 182 161 232 161 292 C161 302 157 308 151 308 L139 308 C136 262 134 204 133 152 C132 134 130 120 127 112 Z';
  const sleeve = 'M155 117 C168 118 178 128 181 145 C185 175 187 205 191 236 C193 254 195 268 197 282 L182 287 C180 272 176 254 173 236 C170 210 168 186 164 160 C162 146 160 132 155 117 Z';
  const cuff = 'M181 281 L198 277 L200 290 L183 294 Z';
  const hand = 'M184 292 C192 289 200 292 202 302 C203 314 199 325 193 327 C187 328 182 320 182 309 C182 301 182.5 296 184 292 Z';
  const hood = 'M96 113 C99 101 141 101 144 113 C139 120 101 120 96 113 Z';
  const bangs = 'M91 56 C88 30 102 12 120 11 C140 11 154 28 150 56 C148 48 146 42 143 38 L141 47 C139 39 136 33 133 29 L130 45 C128 37 125 31 121 27 L119 43 C117 35 113 30 109 28 L109 45 C106 37 103 33 99 31 L98 48 C96 44 94 41 93 40 Z';
  const sideLock = 'M146 36 C154 58 157 90 156 120 C155 144 152 166 144 184 C145 170 143 150 142 128 C141 102 143 72 139 46 Z';

  function eye(cx, side) {
    const y = 52;
    const lash = side < 0
      ? `M${cx + 9} ${y - 6} C${cx + 5} ${y - 11} ${cx - 5} ${y - 11} ${cx - 9} ${y - 5} L${cx - 11} ${y - 7}`
      : `M${cx - 9} ${y - 6} C${cx - 5} ${y - 11} ${cx + 5} ${y - 11} ${cx + 9} ${y - 5} L${cx + 11} ${y - 7}`;
    return `<g class="bd-eye">
      <ellipse cx="${cx}" cy="${y}" rx="8.4" ry="9.4" fill="#ffffff"/>
      <ellipse cx="${cx}" cy="${y + 0.8}" rx="7" ry="8.6" fill="url(#bd-iris)"/><ellipse cx="${cx}" cy="${y - 3.6}" rx="6.6" ry="3" fill="#0f1f4d" opacity=".35"/>
      <ellipse cx="${cx}" cy="${y + 1.2}" rx="2.8" ry="3.8" fill="#152557"/>
      <circle cx="${cx - 2.6}" cy="${y - 3}" r="2.5" fill="#fff"/>
      <circle cx="${cx + 2.8}" cy="${y + 4.4}" r="1.2" fill="#fff" opacity=".85"/>
      <path class="bd-lid" d="M${cx - 9} ${y - 6} C${cx - 5} ${y - 11} ${cx + 5} ${y - 11} ${cx + 9} ${y - 6} L${cx + 9} ${y} C${cx + 5} ${y - 2.5} ${cx - 5} ${y - 2.5} ${cx - 9} ${y} Z" fill="#fbe3d8"/><path class="bd-lid" d="M${cx - 9} ${y} C${cx - 5} ${y - 2.5} ${cx + 5} ${y - 2.5} ${cx + 9} ${y}" fill="none" stroke="#1b2040" stroke-width="2.2" stroke-linecap="round"/>
      <path d="${lash}" fill="none" stroke="#1b2040" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M${cx - 5} ${y + 10} C${cx - 2} ${y + 11} ${cx + 2} ${y + 11} ${cx + 5} ${y + 10}" fill="none" stroke="#9b6e78" stroke-width=".8" stroke-linecap="round" opacity=".7"/>
    </g>`;
  }
  function fish(x, y, s = 1) {
    return `<g transform="translate(${x} ${y}) scale(${s}) rotate(-20)"><ellipse cx="0" cy="0" rx="5.4" ry="3.4" fill="#8ee6f2" stroke="#3aa9c8" stroke-width=".7"/><path d="M5 0 L9.5 -3.2 L9.5 3.2 Z" fill="#8ee6f2" stroke="#3aa9c8" stroke-width=".7" stroke-linejoin="round"/><circle cx="-2.6" cy="-0.6" r=".8" fill="#1e3d6b"/><ellipse cx="-1" cy="-1.6" rx="2" ry=".7" fill="#fff" opacity=".7"/></g>`;
  }

  function figure() {
    return `
    <ellipse cx="120" cy="556" rx="58" ry="8" fill="url(#bd-floor)"/>
    <g class="bd-hair-back">${pair(backHair, 'fill="url(#bd-hair)"')}${pair('M155 70 C157 120 158 180 162 240 M150 120 C151 170 152 220 154 270', 'fill="none" stroke="#3b4c8f" stroke-width=".9" stroke-linecap="round" opacity=".55"')}</g>
    <g class="bd-legs">
      <clipPath id="bd-leg-r"><path d="${leg}"/></clipPath><clipPath id="bd-leg-l"><path d="${mirror(leg)}"/></clipPath>
      ${pair(leg, 'fill="url(#bd-skin)" stroke="#e7bfb0" stroke-width=".8"')}
      <g clip-path="url(#bd-leg-r)"><rect x="110" y="450" width="60" height="90" fill="#2c365f"/><rect x="110" y="450" width="60" height="3.5" fill="#f4f7fb"/></g>
      <g clip-path="url(#bd-leg-l)"><rect x="70" y="450" width="60" height="90" fill="#2c365f"/><rect x="70" y="450" width="60" height="3.5" fill="#f4f7fb"/></g>
      <path d="M134 418 C137 414 143 414 146 418" fill="none" stroke="#e2b2a2" stroke-width=".8" stroke-linecap="round"/><path d="${mirror('M134 418 C137 414 143 414 146 418')}" fill="none" stroke="#e2b2a2" stroke-width=".8" stroke-linecap="round"/>
      ${pair(shoe, 'fill="#f6f8fc" stroke="#aac7d6" stroke-width=".9"')}
      ${pair('M126 548 C132 552 148 553 159 545 L159 541 C158 551 151 556 139 556 C131 556 126.5 553 126 548 Z', 'fill="#8fcfe6"')}
      ${pair('M131 524 L145 522 M131 529 L147 527 M132 534 L149 532', 'stroke="#8fb6c8" stroke-width=".9" stroke-linecap="round"')}
    </g>
    <g class="bd-shorts">${pair(shorts, 'fill="#2f3d6c"')}<path d="M120 290 L120 316" stroke="#22305a" stroke-width="1"/>${pair('M150 300 C146 304 140 306 134 305', 'fill="none" stroke="#22305a" stroke-width=".9" stroke-linecap="round"')}</g>
    <g class="bd-upper">
      <g class="bd-arm-r">${'<path d="' + sleeve + '" fill="url(#bd-sleeve)" stroke="#78b5cc" stroke-width=".9"/>'}<path d="${cuff}" fill="#9fd8ea" stroke="#78b5cc" stroke-width=".8"/><path d="${hand}" fill="url(#bd-skin)" stroke="#e7bfb0" stroke-width=".8"/><path d="M190 312 L191 322 M194 311 L195 321" stroke="#e2b2a2" stroke-width=".7" stroke-linecap="round"/><path d="M172 200 C176 204 180 204 184 202" fill="none" stroke="#78b5cc" stroke-width=".8" opacity=".7"/></g>
      <g class="bd-arm-l">${'<path d="' + mirror(sleeve) + '" fill="url(#bd-sleeve)" stroke="#78b5cc" stroke-width=".9"/>'}<path d="${mirror(cuff)}" fill="#9fd8ea" stroke="#78b5cc" stroke-width=".8"/><path d="${mirror(hand)}" fill="url(#bd-skin)" stroke="#e7bfb0" stroke-width=".8"/><path d="${mirror('M190 312 L191 322 M194 311 L195 321')}" stroke="#e2b2a2" stroke-width=".7" stroke-linecap="round"/><path d="${mirror('M172 200 C176 204 180 204 184 202')}" fill="none" stroke="#78b5cc" stroke-width=".8" opacity=".7"/></g>
      <path d="${hood}" fill="#86c4dc"/>
      ${pair(tee, 'fill="#f7f9fc"')}
      <path d="M111 109 L129 109 L129 116 C125 121 115 121 111 116 Z" fill="url(#bd-skin)"/>
      <path d="M111 115 C115 121 125 121 129 115" fill="none" stroke="#d9e2ea" stroke-width="1.6" stroke-linecap="round"/>
      ${pair(hoodiePanel, 'fill="url(#bd-hoodie)" stroke="#78b5cc" stroke-width=".9"')}
      ${pair('M133.5 152 C134.5 204 136.5 262 139.5 307', 'fill="none" stroke="#d7e5ee" stroke-width="1.6" stroke-dasharray="1.6 1.4"')}
      ${pair('M128 118 C130 132 131 146 131 160', 'fill="none" stroke="#e9f2f7" stroke-width="1.2" stroke-linecap="round"')}
      ${pair('M129.5 160 L132.5 160 L132.5 166 L129.5 166 Z', 'fill="#c9d6df"')}
      ${pair('M140 302 C146 302 154 302 160 301', 'fill="none" stroke="#78b5cc" stroke-width=".8"')}
      ${pair('M146 240 C150 244 156 244 160 242', 'fill="none" stroke="#78b5cc" stroke-width=".8" opacity=".7"')}
    </g>
    <g class="bd-chara-head">
      <path d="M111.5 82 L128.5 82 L128.5 110 C124 113 116 113 111.5 110 Z" fill="url(#bd-skin)"/>
      <path d="M111.5 88 C116 93 124 93 128.5 88 L128.5 95 C124 98 116 98 111.5 95 Z" fill="#f2cdbf" opacity=".8"/>
      ${pair('M147 52 C152 50 154 56 152 62 C151 66 148 67 146 65 Z', 'fill="url(#bd-skin)" stroke="#e7bfb0" stroke-width=".7"')}
      ${pair(face, 'fill="url(#bd-skin)"')}
      <path d="${face.replace(' Z', '')}" fill="none" stroke="#e7bfb0" stroke-width=".8"/><path d="${mirror(face).replace(' Z', '')}" fill="none" stroke="#e7bfb0" stroke-width=".8"/>
      <g class="bd-blush"><ellipse cx="102" cy="66" rx="10" ry="5" fill="url(#bd-blush)"/><ellipse cx="138" cy="66" rx="10" ry="5" fill="url(#bd-blush)"/></g>
      <g class="bd-fever-lines">${pair('M134 63 L136 60 M137.5 63.5 L139.5 60.5 M141 64 L143 61', 'stroke="#f07a8f" stroke-width=".8" stroke-linecap="round"')}</g>
      ${eye(107, -1)}${eye(133, 1)}
      <path d="M119.5 63 L120.5 63.6" stroke="#d7a596" stroke-width="1" stroke-linecap="round"/>
      <path class="bd-mouth" d="M116.5 74.5 C118.5 76.4 121.5 76.4 123.5 74.5" fill="none" stroke="#b5636f" stroke-width="1.2" stroke-linecap="round"/>
      <path class="bd-mouth-hurt" d="M115.5 75.5 C117 74 118.5 74 120 75.5 C121.5 77 123 77 124.5 75.5" fill="none" stroke="#b5636f" stroke-width="1.2" stroke-linecap="round"/>
      <path d="${bangs}" fill="url(#bd-hair-front)"/>
      <path d="M91 56 C92 52 100 47 120 47 C140 47 148 52 150 56 L150 60 C140 54 100 54 91 60 Z" fill="#e9c2b6" opacity=".35"/>
      ${pair('M126 22 C131 20 135 21 139 24 M131 26 C134 25 137 26 140 28', 'fill="none" stroke="#8fa2e6" stroke-width="1.6" stroke-linecap="round" opacity=".6"')}
      ${pair('M136 30 C140 40 142 48 143 56 M127 26 C130 32 131 38 131 44', 'fill="none" stroke="#38457e" stroke-width=".8" stroke-linecap="round" opacity=".7"')}
      <g class="bd-brows">${pair('M125.5 40.5 C129.5 39 135 39 140 41', 'fill="none" stroke="#2a2f58" stroke-width="1.2" stroke-linecap="round" opacity=".85"')}</g>
      <g class="bd-brows-worried">${pair('M125.5 39 C129.5 39.5 135 41.5 140 44', 'fill="none" stroke="#2a2f58" stroke-width="1.2" stroke-linecap="round" opacity=".85"')}</g>
      <g class="bd-lock-r"><path d="${sideLock}" fill="url(#bd-lock)"/><path d="M146 60 C149 90 150 130 147 166" fill="none" stroke="#5263a8" stroke-width=".9" stroke-linecap="round" opacity=".6"/></g>
      <g class="bd-lock-l"><path d="${mirror(sideLock)}" fill="url(#bd-lock)"/><path d="${mirror('M146 60 C149 90 150 130 147 166')}" fill="none" stroke="#5263a8" stroke-width=".9" stroke-linecap="round" opacity=".6"/></g>
      ${fish(139, 24, 1.05)}${fish(146, 33, .9)}
      <g class="bd-earring">${fish(150, 74, .6)}</g>
      <path class="bd-sweat" d="M151 42 C154 47 155 50 153 52 C151 54 148 52 149 49 C149.5 47 150.5 45 151 42 Z" fill="#bfeaff" stroke="#6fbfe0" stroke-width=".7"/>
    </g>`;
  }

  // ── 器官：可爱的半透明示意。主要器官一直显示，其余只在不舒服、被选中或按系统查看时出现 ──
  const ORGANS = {
    brain: { color: '#ffc2dd', paths: ['M104 25 C103 16 111 10 120 10 C129 10 137 16 136 25 C136 31 130 35 120 35 C110 35 104 31 104 25 Z'], lines: ['M120 11 L120 34', 'M107 22 C110 19 113 23 116 20', 'M124 20 C127 23 130 19 133 22', 'M107 29 C110 27 113 30 116 28', 'M124 28 C127 30 130 27 133 29'] },
    lungs: { color: '#ffb8c9', paths: ['M109 141 C101 139 90 148 86 165 C82 182 84 197 91 202 C97 205 105 201 111 197 C112 180 112 160 111 147 C111 144 110 141 109 141 Z', 'M131 141 C139 139 150 148 154 165 C158 182 156 197 149 202 C143 205 137 202 134 199 C138 192 138 186 133 181 C130 170 129 156 129 147 C129 144 130 141 131 141 Z'], lines: ['M89 180 C96 174 103 172 109 168', 'M151 174 C146 170 140 168 133 166'] },
    heart: { color: '#ff6b88', paths: ['M131 186 C122 180 116 174 116 167 C116 162 120 159 124 159 C127 159 129.5 161 131 163.5 C132.5 161 135 159 138 159 C142 159 146 162 146 167 C146 174 140 180 131 186 Z'], lines: [] },
    trachea: { color: '#bfe3f2', stroke: true, paths: ['M120 98 L120 138 M120 138 C116 142 112 144 108 148 M120 138 C124 142 128 144 132 148'], lines: [] },
    diaphragm: { color: '#ffc9b0', stroke: true, paths: ['M88 205 C101 196 139 196 152 205'], lines: [] },
    liver: { color: '#f19a86', paths: ['M84 207 C92 199 118 197 129 203 C127 211 119 219 106 224 C96 227 87 223 84 215 Z'], lines: [] },
    gallbladder: { color: '#a8dc9a', paths: ['M106 222 C109 220 112 223 111 228 C110 232 106 233 105 229 C104 226 104 224 106 222 Z'], lines: [] },
    stomach: { color: '#ffcfa6', paths: ['M133 203 C141 198 154 203 156 214 C158 227 148 235 137 233 C130 232 129 226 134 223 C140 221 142 215 136 210 C134 208 132 206 133 203 Z'], lines: [] },
    pancreas: { color: '#ffe3a3', paths: ['M113 233 C121 229 133 229 146 227 C147 231 140 235 128 237 C120 238 115 237 113 233 Z'], lines: [] },
    smallint: { color: '#ffdcc2', paths: ['M104 252 C106 244 134 244 136 252 C140 262 136 276 120 278 C104 278 100 264 104 252 Z'], lines: ['M108 256 C114 250 120 258 126 252 C132 258 126 264 120 262 C112 260 110 270 118 270 C124 270 128 266 132 270'] },
    largeint: { color: '#f7b394', stroke: true, width: 5.5, paths: ['M101 287 C97 285 95 280 95 272 L95 249 C95 242 99 239 106 239 L134 239 C141 239 145 242 145 249 L145 276 C145 283 140 287 133 289'], lines: [] },
    kidneys: { color: '#ee8fa3', paths: ['M95 241 C101 239 105 244 104 250 C103 254 101 255 102 259 C101 264 96 263 94 259 C91 252 91 245 95 241 Z', mirror('M95 241 C101 239 105 244 104 250 C103 254 101 255 102 259 C101 264 96 263 94 259 C91 252 91 245 95 241 Z')], lines: [] },
    bladder: { color: '#fff0b0', paths: ['M112 295 C112 290 128 290 128 295 C129 302 125 307 120 307 C115 307 111 302 112 295 Z'], lines: [] },
  };
  // 这些只在详情和列表里看，不在人物身上标出来
  const NOT_ON_FIGURE = new Set(['mammary', 'urethra', 'anus']);

  window.BodyArt = { defs, figure, ORGANS, NOT_ON_FIGURE, mirror };
})();

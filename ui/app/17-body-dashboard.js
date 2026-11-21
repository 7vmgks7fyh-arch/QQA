/* 看板「身体」分页：她的模拟身体，器官、神经、血流和生命体征的实时动画。
 * 只读：数据来自 /api/remote/body（插件写在 state.json 根上的 bodyView），照顾她仍然在聊天里完成。
 * 坐标与身体卡图片共用（viewBox 240×560）。动画跟着真实心率、呼吸、体温走；关掉特效或系统减少动态时全部静止。 */
(() => {
  'use strict';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const ui = { selected: 'heart', system: '', layers: { organs: true, nerves: true, blood: true }, sig: '', view: null };
  const LEVEL_NAME = ['有点不适', '明显不适', '很难受'];
  const mirror = d => d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x, y) => `${240 - Number(x)} ${y}`);

  // 主要器官画成形状（和身体卡一致），其余器官画成点，身体部位画成圈
  const SHAPES = {
    brain: [['e', 120, 36, 20, 18]],
    lungs: [['e', 97, 170, 15, 30], ['e', 143, 170, 15, 30]],
    heart: [['heart', 131, 171]],
    liver: [['e', 104, 215, 20, 13]],
    stomach: [['e', 142, 216, 14, 14]],
    smallint: [['e', 120, 262, 20, 16]],
    largeint: [['ring', 120, 263, 28, 25]],
    kidneys: [['e', 99, 251, 7, 11], ['e', 141, 251, 7, 11]],
    bladder: [['e', 120, 301, 10, 9]],
    uterus: [['e', 120, 288, 8, 8]],
  };
  const NERVES = [
    'M120 54 L120 300',
    'M120 122 Q148 122 166 128 L176 205 L186 275 L194 306', 'M120 122 Q92 122 74 128 L64 205 L54 275 L46 306',
    'M120 300 Q138 304 140 314 L142 420 L144 530', 'M120 300 Q102 304 100 314 L98 420 L96 530',
    'M120 150 Q100 152 86 160', 'M120 150 Q140 152 154 160', 'M120 200 Q100 202 88 208', 'M120 200 Q140 202 152 208', 'M120 250 Q102 252 92 258', 'M120 250 Q138 252 148 258',
  ];
  const ARTERIES = ['M131 171 C128 140 124 110 122 64', 'M131 171 Q152 134 166 132 L177 205 L187 278 L194 308', 'M131 171 Q96 128 74 132 L63 205 L53 278 L46 308', 'M131 171 L124 260 L124 300 Q140 306 141 320 L143 420 L145 528', 'M124 300 Q100 306 99 320 L97 420 L95 528'];
  const VEINS = ['M126 171 C122 140 118 110 118 64', 'M126 171 Q148 138 162 138 L172 205 L182 278 L188 308', 'M126 171 Q100 132 78 138 L68 205 L58 278 L52 308', 'M126 171 L116 260 L116 300 Q132 310 135 320 L137 420 L139 528', 'M116 300 Q108 310 105 320 L103 420 L101 528'];

  function silhouette() {
    const arm = s => `M${120 + s * 46} 128 L${120 + s * 56} 205 L${120 + s * 66} 275 L${120 + s * 72} 300`;
    const leg = s => `M${120 + s * 20} 312 L${120 + s * 22} 420 L${120 + s * 22} 520`;
    const shape = cls => `<g class="${cls}"><ellipse cx="120" cy="50" rx="32" ry="42"/><rect x="108" y="84" width="24" height="34"/><path d="M72 120 L168 120 L160 200 L150 270 L154 316 L86 316 L90 270 L80 200 Z"/><circle cx="76" cy="129" r="16"/><circle cx="164" cy="129" r="16"/><rect x="92" y="298" width="56" height="32"/>${[-1, 1].map(s => `<path class="bd-limb arm" d="${arm(s)}"/><ellipse cx="${120 + s * 74}" cy="315" rx="12" ry="19"/><path class="bd-limb leg" d="${leg(s)}"/><ellipse cx="${120 + s * 24}" cy="542" rx="16" ry="16"/>`).join('')}</g>`;
    return shape('bd-skin-edge') + shape('bd-skin');
  }
  function heartPath(x, y) {
    return `M${x} ${y + 11} C${x - 14} ${y + 2} ${x - 13} ${y - 11} ${x - 5} ${y - 11} C${x - 2} ${y - 11} ${x} ${y - 8} ${x} ${y - 6} C${x} ${y - 8} ${x + 2} ${y - 11} ${x + 5} ${y - 11} C${x + 13} ${y - 11} ${x + 14} ${y + 2} ${x} ${y + 11} Z`;
  }
  function organSvg(o, system) {
    const isPart = system === 'parts';
    const shapes = !isPart && SHAPES[o.id];
    let glow = '', body = '', hit = '';
    if (shapes) {
      for (const [k, x, y, rx, ry] of shapes) {
        if (k === 'heart') { glow += `<circle class="bd-glow" cx="${x}" cy="${y}" r="20"/>`; body += `<path class="bd-shape bd-heart" d="${heartPath(x, y)}"/>`; continue; }
        glow += `<ellipse class="bd-glow" cx="${x}" cy="${y}" rx="${rx + 8}" ry="${ry + 8}"/>`;
        body += k === 'ring' ? `<ellipse class="bd-shape bd-ring-organ" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>` : `<ellipse class="bd-shape" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`;
      }
    } else {
      for (const [x, y] of o.xy || []) {
        glow += `<circle class="bd-glow" cx="${x}" cy="${y}" r="${isPart ? 15 : 11}"/>`;
        body += isPart ? `<circle class="bd-shape bd-part" cx="${x}" cy="${y}" r="7"/>` : `<circle class="bd-shape bd-dot" cx="${x}" cy="${y}" r="3.2"/>`;
        hit += `<circle class="bd-hit" cx="${x}" cy="${y}" r="${isPart ? 9 : 6}"/>`;
      }
    }
    return `<g class="bd-organ ${levelClass(o)}${o.hidden ? ' hidden-organ' : ''}${isPart ? ' is-part' : ''}" data-organ="${esc(o.id)}" data-system="${esc(system)}" role="button" tabindex="0" aria-label="${esc(organLabel(o))}"><g class="bd-glows">${glow}</g>${body}${hit}<title>${esc(organLabel(o))}</title></g>`;
  }
  const levelClass = o => 'l' + clamp(num(o.level, -1), -1, 2);
  const organLabel = o => `${o.name}：${o.status || '正常'}${o.word ? '，' + o.word : ''}${o.cause ? '（' + o.cause + '）' : ''}`;

  function allOrgans(view) { return (view.systems || []).flatMap(s => (s.organs || []).map(o => ({ ...o, system: s.id, systemName: s.name }))); }
  function signature(view) { return allOrgans(view).map(o => o.id).join(','); }
  function rhythm(view) {
    const v = view.vitals || {};
    const beat = 60 / clamp(num(v.heartRate, 72), 40, 160);
    const breath = 60 / clamp(num(v.breathRate, 15), 8, 40);
    const fever = clamp((num(v.bodyTemp, 36.6) - 37.1) / 1.6, 0, 1);
    const nervous = (view.systems || []).find(s => s.id === 'nervous');
    const nerveSpeed = 2.6 - clamp(num(nervous?.worst, 0) / 100, 0, 1) * 1.4;
    return { beat, breath, fever, nerveSpeed };
  }
  function applyRhythm(stage, view) {
    const r = rhythm(view);
    stage.style.setProperty('--beat', r.beat.toFixed(3) + 's');
    stage.style.setProperty('--breath', r.breath.toFixed(3) + 's');
    stage.style.setProperty('--fever', r.fever.toFixed(2));
    stage.style.setProperty('--nerve', r.nerveSpeed.toFixed(2) + 's');
    stage.classList.toggle('has-fever', r.fever > 0.05);
  }

  function stageHtml(view) {
    const systems = view.systems || [];
    const chips = `<button type="button" data-body-system="" class="${ui.system ? '' : 'on'}">全部</button>` + systems.map(s => `<button type="button" data-body-system="${esc(s.id)}" class="${ui.system === s.id ? 'on' : ''}">${esc(s.name)}</button>`).join('');
    const nerves = NERVES.map(d => `<path class="bd-nerve-base" d="${d}"/><path class="bd-nerve-signal" d="${d}"/>`).join('');
    const blood = ARTERIES.map(d => `<path class="bd-artery" d="${d}"/>`).join('') + VEINS.map(d => `<path class="bd-vein" d="${d}"/>`).join('');
    // 先画身体部位（大圈），再画器官（小点在上面，好点中）
    const parts = systems.filter(s => s.id === 'parts').flatMap(s => (s.organs || []).map(o => organSvg(o, s.id))).join('');
    const inner = systems.filter(s => s.id !== 'parts').flatMap(s => (s.organs || []).map(o => organSvg(o, s.id))).join('');
    return `<div class="bd-stage${ui.layers.nerves ? '' : ' no-nerves'}${ui.layers.blood ? '' : ' no-blood'}${ui.layers.organs ? '' : ' no-organs'}" data-system="${esc(ui.system)}">
      <div class="bd-stage-top"><span>BODY SYSTEMS · LIVE</span><div class="bd-layers" role="group" aria-label="图层">${[['organs', '器官'], ['nerves', '神经'], ['blood', '血流']].map(([k, t]) => `<button type="button" data-body-layer="${k}" aria-pressed="${ui.layers[k]}">${t}</button>`).join('')}</div></div>
      <svg class="bd-figure-svg" viewBox="-14 0 268 566" role="group" aria-label="她的身体示意图：器官、神经和血流跟着真实状态变化">
        <defs><radialGradient id="bd-fever-grad"><stop offset="0" stop-color="#ff8a5c" stop-opacity=".55"/><stop offset="1" stop-color="#ff8a5c" stop-opacity="0"/></radialGradient><radialGradient id="bd-aura-grad"><stop offset="0" stop-color="#5fd0b4" stop-opacity=".12"/><stop offset="1" stop-color="#5fd0b4" stop-opacity="0"/></radialGradient></defs>
        <ellipse class="bd-aura" cx="120" cy="280" rx="150" ry="300" fill="url(#bd-aura-grad)"/>
        <ellipse class="bd-fever" cx="120" cy="250" rx="130" ry="270" fill="url(#bd-fever-grad)"/>
        <g class="bd-figure">${silhouette()}<g class="bd-blood">${blood}</g><g class="bd-nerves">${nerves}</g><g class="bd-organs">${parts}${inner}</g></g>
      </svg>
      <div class="bd-chips" role="group" aria-label="按系统查看">${chips}</div>
      <div class="bd-legend"><span><i class="l-1"></i>正常</span><span><i class="l0"></i>有点不适</span><span><i class="l1"></i>明显不适</span><span><i class="l2"></i>很难受</span><span class="bd-legend-note">心跳、呼吸按真实频率；神经亮点越快说明神经系统越不舒服</span></div>
    </div>`;
  }

  function vitalsHtml(v) {
    const warn = (bad, mid) => (bad ? ' bad' : mid ? ' mid' : '');
    const t = num(v.bodyTemp, 36.6), hr = num(v.heartRate, 72), sp = num(v.spo2, 98), sg = num(v.bloodSugar, 5);
    const tiles = [
      ['体温', t.toFixed(1), '℃', warn(t >= 38, t >= 37.3)],
      ['心率', hr, '次/分', warn(hr > 110, hr > 95), '<svg class="bd-ecg" viewBox="0 0 120 24" preserveAspectRatio="none" aria-hidden="true"><path d="M0 14 L20 14 L24 12 L28 14 L32 14 L34 3 L37 21 L40 14 L48 14 L52 11 L56 14 L60 14 L80 14 L84 12 L88 14 L92 14 L94 3 L97 21 L100 14 L108 14 L112 11 L116 14 L120 14"/></svg>'],
      ['血压 · mmHg', esc(v.bloodPressure || '—'), '', ''],
      ['呼吸', num(v.breathRate, 15), '次/分', warn(false, num(v.breathRate, 15) > 20), '<svg class="bd-breath" viewBox="0 0 120 24" preserveAspectRatio="none" aria-hidden="true"><path d="M0 12 C10 3 20 3 30 12 S50 21 60 12 S80 3 90 12 S110 21 120 12"/></svg>'],
      ['血氧', sp, '%', warn(sp < 92, sp < 95)],
      ['血糖', sg.toFixed(1), 'mmol/L', warn(sg < 3.5, sg < 3.9 || sg > 7.8)],
      ['水分', num(v.hydration, 70), '/100', warn(num(v.hydration, 70) < 30, num(v.hydration, 70) < 50)],
      ['抵抗力', num(v.immunity, 70), '/100', warn(num(v.immunity, 70) < 35, num(v.immunity, 70) < 50)],
      ['缺觉', num(v.sleepDebt, 0), '小时', warn(num(v.sleepDebt, 0) > 5, num(v.sleepDebt, 0) > 2.5)],
      ['耐力', num(v.endurance, 70), '/100', warn(num(v.endurance, 70) < 25, num(v.endurance, 70) < 45)],
      ['专注力', num(v.focus, 70), '/100', warn(num(v.focus, 70) < 25, num(v.focus, 70) < 45)],
    ];
    return `<div class="bd-vitals">${tiles.map(([k, val, unit, cls, extra]) => `<div class="bd-vital${cls}${extra ? ' has-wave' : ''}"><label>${k}</label><b>${val}<small>${unit}</small></b>${extra || ''}</div>`).join('')}</div>`;
  }
  function ailmentsHtml(list) {
    if (!list?.length) return '<p class="bd-empty">现在没有生病，也没有受伤。</p>';
    return list.map(a => `<div class="bd-ailment"><div><b>${esc(a.name)}</b><span>第 ${esc(a.day)} 天 · ${esc(a.stageName)}${a.doctor ? ' · 看过医生' : ''}</span></div><div class="bd-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(clamp(num(a.progress, 0), 0, 1) * 100)}" aria-label="${esc(a.name)}病程"><i style="width:${Math.round(clamp(num(a.progress, 0), 0, 1) * 100)}%"></i></div><small>诱因：${esc(a.cause || '—')} · 大约还要 ${esc(a.remainingH)} 小时</small></div>`).join('');
  }
  function systemsHtml(view) {
    return `<div class="bd-systems">${(view.systems || []).map(s => {
      const c = clamp(num(s.condition, 100), 0, 100), tone = c >= 80 ? 'ok' : c >= 55 ? 'l0' : c >= 30 ? 'l1' : 'l2';
      const top = (s.organs || []).filter(o => o.level >= 0).sort((a, b) => b.d - a.d).slice(0, 2);
      return `<button type="button" class="bd-system${ui.system === s.id ? ' on' : ''}" data-body-system="${esc(s.id)}"><span>${esc(s.name)}</span><span class="bd-bar ${tone}"><i style="width:${c}%"></i></span><b>${c}</b><small>${top.length ? top.map(o => esc(o.name + '·' + o.word)).join('、') : `${(s.organs || []).length} 项都正常`}</small></button>`;
    }).join('')}</div>`;
  }
  function organTableHtml(view) {
    const sys = (view.systems || []).find(s => s.id === ui.system);
    const rows = sys ? sys.organs : allOrgans(view).filter(o => o.level >= 0).sort((a, b) => b.d - a.d);
    const title = sys ? `${sys.name} · ${sys.organs.length} 项` : '正在不舒服的地方';
    if (!rows.length) return `<h3>${esc(title)}</h3><p class="bd-empty">全身都挺舒服。点左边任意器官看详情。</p>`;
    return `<h3>${esc(title)}</h3><div class="bd-organ-list">${rows.map(o => `<button type="button" data-body-pick="${esc(o.id)}" class="${ui.selected === o.id ? 'on' : ''}"><span>${esc(o.name)}</span><span class="bd-bar ${levelClass(o)}"><i style="width:${clamp(num(o.d, 0), 0, 100)}%"></i></span><small>${esc(o.level >= 0 ? o.word + (o.cause ? '（' + o.cause + '）' : '') : '正常')}</small></button>`).join('')}</div>`;
  }
  function detailHtml(view) {
    const organs = allOrgans(view);
    const o = organs.find(x => x.id === ui.selected) || organs[0];
    if (!o) return '';
    const sym = (view.symptoms || []).find(s => s.id === o.id);
    return `<div class="bd-detail ${levelClass(o)}"><div class="bd-detail-head"><b>${esc(o.name)}</b><span class="bd-pill ${levelClass(o)}">${esc(o.status || '正常')}</span></div><small>${esc(o.systemName)}${o.pain ? ' · 会疼' : ''}${o.hidden ? ' · 体内深处' : ''}</small><div class="bd-bar ${levelClass(o)}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${num(o.d, 0)}" aria-label="不适程度"><i style="width:${clamp(num(o.d, 0), 0, 100)}%"></i></div><p>${o.level >= 0 ? `她的感觉：${esc(o.word)}` : '没有不舒服。'}${o.cause ? `<br>原因：${esc(o.cause)}` : ''}${sym?.hint ? `<br>看得出来：${esc(sym.hint)}` : ''}</p></div>`;
  }
  function sideHtml(view) {
    const updated = view.at ? new Date(view.at).toLocaleTimeString('zh-CN', { hour12: false }) : '—';
    const notes = (view.notes || []).slice(-4).reverse();
    const history = (view.history || []).slice(0, 5);
    return `<div class="bd-head"><div><label>健康感</label><b class="${view.health < 50 ? 'low' : ''}">${esc(view.health)}</b><small>/100</small></div><div><label>疼痛</label><b class="${view.pain >= 45 ? 'high' : ''}">${esc(view.pain)}</b><small>/100</small></div><p>${esc(view.organCount)} 个器官 · ${esc(view.partCount)} 个身体部位<br>快照 ${esc(updated)}${view.cycle ? ' · ' + esc(view.cycle.label || '生理期') : ''}</p></div>
      <section data-body-detail>${detailHtml(view)}</section>
      ${vitalsHtml(view.vitals || {})}
      <section class="bd-card"><h3>正在生的病 / 受的伤</h3>${ailmentsHtml(view.ailments)}</section>
      <section class="bd-card"><h3>各系统状况 <small>点一下只看这个系统</small></h3>${systemsHtml(view)}</section>
      <section class="bd-card" data-body-table>${organTableHtml(view)}</section>
      ${notes.length ? `<section class="bd-card"><h3>刚刚被照顾</h3><ul>${notes.map(n => `<li>${esc(n.text)}</li>`).join('')}</ul></section>` : ''}
      ${history.length ? `<section class="bd-card"><h3>最近好起来的</h3><ul>${history.map(h => `<li>${esc(h.name)}${h.cause ? ' · ' + esc(h.cause) : ''}${h.endedAt ? ' · ' + esc(new Date(h.endedAt).toLocaleDateString('zh-CN')) : ''}</li>`).join('')}</ul></section>` : ''}`;
  }

  function choose(content, id) {
    ui.selected = id;
    const view = ui.view; if (!view) return;
    content.querySelectorAll('.bd-organ').forEach(g => g.classList.toggle('selected', g.dataset.organ === id));
    const box = content.querySelector('[data-body-detail]'); if (box) box.innerHTML = detailHtml(view);
    content.querySelectorAll('[data-body-pick]').forEach(b => b.classList.toggle('on', b.dataset.bodyPick === id));
  }
  function setSystem(content, id) {
    ui.system = id;
    const stage = content.querySelector('.bd-stage'); if (stage) stage.dataset.system = id;
    content.querySelectorAll('[data-body-system]').forEach(b => b.classList.toggle('on', b.dataset.bodySystem === id));
    const table = content.querySelector('[data-body-table]'); if (table && ui.view) table.innerHTML = organTableHtml(ui.view);
    const sys = (ui.view?.systems || []).find(s => s.id === id);
    if (sys && !sys.organs.some(o => o.id === ui.selected)) {
      const worst = sys.organs.slice().sort((a, b) => b.d - a.d)[0];
      if (worst) choose(content, worst.id);
    }
  }
  function wire(content) {
    content.onclick = e => {
      const organ = e.target.closest('[data-organ]'); if (organ) return choose(content, organ.dataset.organ);
      const pick = e.target.closest('[data-body-pick]'); if (pick) return choose(content, pick.dataset.bodyPick);
      const sys = e.target.closest('[data-body-system]'); if (sys) return setSystem(content, ui.system === sys.dataset.bodySystem && sys.classList.contains('bd-system') ? '' : sys.dataset.bodySystem);
      const layer = e.target.closest('[data-body-layer]');
      if (layer) {
        const k = layer.dataset.bodyLayer; ui.layers[k] = !ui.layers[k]; layer.setAttribute('aria-pressed', String(ui.layers[k]));
        content.querySelector('.bd-stage')?.classList.toggle('no-' + k, !ui.layers[k]);
      }
    };
    content.onkeydown = e => {
      const organ = e.target.closest?.('[data-organ]');
      if (organ && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(content, organ.dataset.organ); }
    };
  }
  function update(content, view) {
    const stage = content.querySelector('.bd-stage');
    applyRhythm(stage, view);
    const byId = new Map(allOrgans(view).map(o => [o.id, o]));
    stage.querySelectorAll('.bd-organ').forEach(g => {
      const o = byId.get(g.dataset.organ); if (!o) return;
      for (const c of ['l-1', 'l0', 'l1', 'l2']) g.classList.toggle(c, c === levelClass(o));
      const label = organLabel(o); g.setAttribute('aria-label', label); const t = g.querySelector('title'); if (t) t.textContent = label;
    });
    const side = content.querySelector('.bd-side'), scroll = side.scrollTop;
    side.innerHTML = sideHtml(view); side.scrollTop = scroll;
  }

  function paint(content, d) {
    const view = d?.view;
    if (!view || !Array.isArray(view.systems)) {
      ui.view = null; ui.sig = '';
      content.innerHTML = `<div class="bd-empty-state"><b>${d?.enabled === false ? '身体系统已关闭' : '还没有身体快照'}</b><p>${esc(d?.notice || '和她聊一句，或者等一会儿，身体会自己更新。')}</p></div>`;
      return;
    }
    ui.view = view;
    if (!allOrgans(view).some(o => o.id === ui.selected)) ui.selected = allOrgans(view)[0]?.id || '';
    const sig = signature(view);
    let root = content.querySelector('.bd-root');
    if (root && sig === ui.sig) { update(root, view); }
    else {
      ui.sig = sig;
      content.innerHTML = `<div class="bd-root"><p class="bd-note">ⓘ 这是模拟的身体，不是真实医疗信息。照顾她请在聊天里说（量体温、吃药、热敷、揉揉肩……），首页点她的肩膀、手、肚子也会联动这里。</p><div class="bd-layout">${stageHtml(view)}<aside class="bd-side">${sideHtml(view)}</aside></div></div>`;
      root = content.querySelector('.bd-root');
      applyRhythm(root.querySelector('.bd-stage'), view);
      wire(root);
    }
    choose(root, ui.selected);
  }
  window.BodyDashboard = { paint };
})();

/* 看板「身体」分页：她的模拟身体，器官、神经、血流和生命体征的实时动画。
 * 只读：数据来自 /api/remote/body（插件写在 state.json 根上的 bodyView），照顾她仍然在聊天里完成。
 * 坐标与身体卡图片共用（viewBox 240×560）。动画跟着真实心率、呼吸、体温走；关掉特效或系统减少动态时全部静止。 */
(() => {
  'use strict';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const ui = { selected: 'heart', system: '', layers: { organs: true, nerves: false, blood: false }, sig: '', view: null };
  const LEVEL_NAME = ['有点不适', '明显不适', '很难受'];
  
  // 人物和器官画面在 17-body-art.js（日系二次元风格）
  const ART = () => window.BodyArt;
  const shift = (d, dx) => d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x, y) => `${+(Number(x) + dx).toFixed(2)} ${y}`);
  // 右半边的神经和血管，左半边镜像
  const NERVE_R = [
    'M120 124 C140 122 154 124 162 132 C170 160 176 200 181 236 C184 258 187 276 190 300',
    'M120 300 C130 306 138 316 140 334 C141 370 140 400 139 420 C138 450 138 490 138 524',
    'M120 150 C128 151 134 154 140 158', 'M120 176 C128 177 136 180 142 184', 'M120 250 C128 251 134 254 138 258',
  ];
  const ART_R = [
    'M134 160 C146 136 156 128 164 134 C172 164 177 200 182 236 C185 258 188 278 191 300',
    'M128 186 C125 230 123 264 124 296 C132 306 139 316 141 334 C142 370 141 400 140 420 C139 452 139 490 139 524',
  ];
  const nervePaths = () => ['M120 46 L120 300', ...NERVE_R, ...NERVE_R.map(d => ART().mirror(d))];
  const arteryPaths = () => ['M129 162 C127 140 123 116 122 96 L122 64', ...ART_R, ...ART_R.map(d => ART().mirror(d))];
  const veinPaths = () => ['M126 162 C124 140 119 116 118 96 L118 64', ...ART_R.map(d => shift(d, -3.5)), ...ART_R.map(d => ART().mirror(shift(d, -3.5)))];

  function organSvg(o, system) {
    const { ORGANS, NOT_ON_FIGURE } = ART();
    if (NOT_ON_FIGURE.has(o.id)) return '';
    const isPart = system === 'parts';
    const art = !isPart && ORGANS[o.id];
    let glow = '', body = '', hit = '';
    if (art) {
      const w = art.width || 2.6;
      for (const d of art.paths) {
        glow += art.stroke ? `<path class="bd-glow" d="${d}" fill="none" stroke-width="${w + 9}"/>` : `<path class="bd-glow" d="${d}"/>`;
        body += art.stroke ? `<path class="bd-shape stroke-organ" d="${d}" style="stroke-width:${w}"/>` : `<path class="bd-shape" d="${d}"/>`;
      }
      for (const d of art.lines || []) body += `<path class="bd-line" d="${d}"/>`;
      if (art.stroke) for (const d of art.paths) hit += `<path class="bd-hit" d="${d}" fill="none" stroke-width="10"/>`;
    } else {
      for (const [x, y] of o.xy || []) {
        glow += `<circle class="bd-glow" cx="${x}" cy="${y}" r="${isPart ? 15 : 9}"/>`;
        if (!isPart) body += `<circle class="bd-shape bd-dot" cx="${x}" cy="${y}" r="2.6"/>`;
        hit += `<circle class="bd-hit" cx="${x}" cy="${y}" r="${isPart ? 9 : 6}"/>`;
      }
    }
    const kind = art ? 'major' : isPart ? 'is-part' : 'minor';
    // 脸上的小器官不打点：脸红、皱眉、冒汗这些表情已经在表达了
    const faceZone = !art && (o.xy || []).length && (o.xy || []).every(([x, y]) => x > 90 && x < 150 && y > 26 && y < 96);
    return `<g class="bd-organ ${kind} ${levelClass(o)}${o.hidden ? ' hidden-organ' : ''}${faceZone ? ' face-zone' : ''}" data-organ="${esc(o.id)}" data-system="${esc(system)}" role="button" tabindex="0" aria-label="${esc(organLabel(o))}"${art ? ` style="--oc:${art.color}"` : ''}><g class="bd-glows">${glow}</g>${body}${hit}<title>${esc(organLabel(o))}</title></g>`;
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
    const v = view.vitals || {};
    stage.classList.toggle('mood-tired', num(v.sleepDebt, 0) > 3 || num(v.endurance, 70) < 35 || num(v.focus, 70) < 30);
    stage.classList.toggle('mood-hurt', num(view.pain, 0) >= 45);
  }

  function stageHtml(view) {
    const systems = view.systems || [];
    const chips = `<button type="button" data-body-system="" class="${ui.system ? '' : 'on'}">全部</button>` + systems.map(s => `<button type="button" data-body-system="${esc(s.id)}" class="${ui.system === s.id ? 'on' : ''}">${esc(s.name)}</button>`).join('');
    const nerves = nervePaths().map(d => `<path class="bd-nerve-base" d="${d}"/><path class="bd-nerve-signal" d="${d}"/>`).join('');
    const blood = arteryPaths().map(d => `<path class="bd-artery" d="${d}"/>`).join('') + veinPaths().map(d => `<path class="bd-vein" d="${d}"/>`).join('');
    // 先画身体部位（大圈），再画器官（小点在上面，好点中）
    const parts = systems.filter(s => s.id === 'parts').flatMap(s => (s.organs || []).map(o => organSvg(o, s.id))).join('');
    const inner = systems.filter(s => s.id !== 'parts').flatMap(s => (s.organs || []).map(o => organSvg(o, s.id))).join('');
    const bubbles = [[-4, 520, 5, 0], [18, 470, 3, 2.5], [228, 500, 4, 1.2], [210, 420, 2.5, 4], [36, 380, 2, 5.5], [236, 300, 3, 3.2]].map(([x, y, r, d]) => `<circle class="bd-bubble" cx="${x}" cy="${y}" r="${r}" style="animation-delay:-${d}s"/>`).join('');
    return `<div class="bd-stage${ui.layers.nerves ? '' : ' no-nerves'}${ui.layers.blood ? '' : ' no-blood'}${ui.layers.organs ? '' : ' no-organs'}" data-system="${esc(ui.system)}">
      <div class="bd-stage-top"><span>HER BODY · LIVE</span><div class="bd-layers" role="group" aria-label="图层">${[['organs', '器官'], ['nerves', '神经'], ['blood', '血流']].map(([k, t]) => `<button type="button" data-body-layer="${k}" aria-pressed="${ui.layers[k]}">${t}</button>`).join('')}</div></div>
      <svg class="bd-figure-svg" viewBox="-14 0 268 566" role="group" aria-label="她的身体示意图：器官、神经和血流跟着真实状态变化">
        <defs>${ART().defs}</defs>
        <g class="bd-bubbles">${bubbles}</g>
        <ellipse class="bd-fever" cx="120" cy="200" rx="120" ry="220" fill="url(#bd-fever-grad)"/>
        <g class="bd-figure">${ART().figure()}<g class="bd-xray"><g class="bd-blood">${blood}</g><g class="bd-nerves">${nerves}</g><g class="bd-organs">${parts}${inner}</g></g></g>
      </svg>
      <div class="bd-chips" role="group" aria-label="按系统查看">${chips}</div>
      <div class="bd-legend"><span><i class="l-1"></i>正常</span><span><i class="l0"></i>有点不适</span><span><i class="l1"></i>明显不适</span><span><i class="l2"></i>很难受</span><span class="bd-legend-note">心跳、呼吸按真实频率；发烧会脸红冒汗，困了眼皮会耷拉，疼的时候会皱眉</span></div>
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

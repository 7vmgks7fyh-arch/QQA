'use strict';
(() => {
  const q = s => document.querySelector(s);
  const character = q('#workspace-character'), image = q('#workspace-character-image');
  const motion = q('#workspace-motion'), canvas = q('#workspace-particles'), ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const key = 'qqa-workspace-motion-v1';
  let enabled = true, active = true, pose = -1, timer = null, frame = null, generation = 0;
  let w = 0, h = 0, particles = [], last = 0;
  const library = window.WORKSPACE_CHARACTERS;
  const selector = q('#workspace-character-select'), characterKey = 'qqa-workspace-character-v1';
  const characterButtons = Array.from(selector.querySelectorAll('[data-character-id]'));
  let selected = 'deepseek', selectionRequest = 0;
  let poses = library.deepseek.poses;
  function markSelection(pending = '') {
    selector.setAttribute('aria-busy', String(Boolean(pending)));
    characterButtons.forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.characterId === selected));
      button.classList.toggle('is-loading', button.dataset.characterId === pending);
    });
  }
  const poseLabel=document.createElement('label'),posePicker=document.createElement('select');poseLabel.append(document.createTextNode('立绘姿势 '),posePicker);posePicker.setAttribute('aria-label','选择50张动作立绘');q('#workspace-action-panel')?.append(poseLabel);
  function normalPose(id=selected){return [`/story/assets/sprites/${id}-normal.webp?v=20261019-sleeve-approved1`,'原版全身骨骼',library[id].poses[0][2]];}
  function syncPosePicker(){posePicker.replaceChildren();const normal=document.createElement('option');normal.value='-1';normal.textContent='原版立绘 · 全身骨骼（默认）';posePicker.append(normal);library[selected].poses.forEach((p,i)=>{const o=document.createElement('option');o.value=i;const meta=window.WORKSPACE_POSE_RIG_DATA?.[selected]?.[i];o.disabled=!!meta?.missing;o.textContent=`${String(i+1).padStart(2,'0')} · ${p[1]}${meta?.missing?'（素材缺失）':''}`;posePicker.append(o);});posePicker.value=pose;}
  posePicker.onchange=async()=>{const index=Number(posePicker.value),token=++selectionRequest;posePicker.disabled=true;try{await poseImage(index===-1?normalPose():poses[index]).decode();if(token!==selectionRequest)return;const ok=await window.WorkspaceRig.select(selected,index===-1?undefined:index);if(token!==selectionRequest)return;if(ok){renderPose(index);}else q('#workspace-asset-warning').hidden=false;}catch{q('#workspace-asset-warning').hidden=false;}finally{posePicker.disabled=false;schedule();}};
  const imageCache = new Map();
  function poseImage(entry) {
    if (!imageCache.has(entry[0])) { const img = new Image(); img.src = entry[0]; imageCache.set(entry[0], img); if(imageCache.size>8)imageCache.delete(imageCache.keys().next().value); }
    return imageCache.get(entry[0]);
  }
  function renderPose(index) {
    const entry=index===-1?normalPose():poses[index];
    image.src = entry[0]; image.alt = `${library[selected].name} · ${entry[1]}`;
    character.setAttribute('aria-label', `${library[selected].name}，点击不同部位互动；键盘回车可摸头`);
    q('#workspace-companion-name').textContent = library[selected].name;
    q('#workspace-dialogue-name').textContent = library[selected].name;
    q('#workspace-pose').textContent = index===-1?'原版立绘 · 全身骨骼':`${entry[1]} · 姿势微动`;
    q('#workspace-dialogue').textContent = entry[2];
    document.body.dataset.companion = selected;
    document.dispatchEvent(new CustomEvent('workspace-characterchange', { detail: { id: selected, name: library[selected].name } }));
    q('#workspace-asset-warning').hidden = true; pose = index;
  }
  async function selectCharacter(id) {
    if (!Object.hasOwn(library, id)) return;
    const request = ++selectionRequest;
    markSelection(id);
    generation++; clearTimeout(timer); character.classList.remove('changing');
    try {
      await poseImage(normalPose(id)).decode();
      if (request !== selectionRequest || !active) return;
      generation++; selected = id; poses = library[id].poses; renderPose(-1);
      syncPosePicker();
      await window.WorkspaceRig?.select(id);
      if (request !== selectionRequest || !active) return;
      try { localStorage.setItem(characterKey, id); } catch { /* Optional preference. */ }
    } catch {
      if (request === selectionRequest) q('#workspace-asset-warning').hidden = false;
    } finally { if (request === selectionRequest) { markSelection(); schedule(true); } }
  }
  characterButtons.forEach(button => button.addEventListener('click', () => { void selectCharacter(button.dataset.characterId); }));
  let savedCharacter = 'deepseek';
  try { savedCharacter = localStorage.getItem(characterKey) || 'deepseek'; } catch { /* Optional preference. */ }
  void selectCharacter(Object.hasOwn(library, savedCharacter) ? savedCharacter : 'deepseek');
  function preference() { try { return localStorage.getItem(key) !== 'off'; } catch { return true; } }
  function automatic() { return enabled && active && !document.hidden && !document.body.classList.contains('workspace-panel-open'); }
  const randomKey='qqa-workspace-random-actions-v1';
  let randomEnabled=true,poseBag=[],clipBag=[],bagCharacter='',randomBusy=false;
  try { randomEnabled=localStorage.getItem(randomKey)!=='off'; } catch {}
  const randomLabel=document.createElement('label'),randomToggle=document.createElement('input');
  randomToggle.type='checkbox';randomToggle.checked=randomEnabled;randomToggle.dataset.randomActions='';
  randomLabel.append(randomToggle,document.createTextNode(' 随机变化动作（全部可用立绘）'));q('#workspace-action-panel')?.append(randomLabel);
  function shuffle(values){for(let i=values.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[values[i],values[j]]=[values[j],values[i]];}return values;}
  function nextPose(){if(bagCharacter!==selected){poseBag=[];clipBag=[];bagCharacter=selected;}if(!poseBag.length){poseBag=shuffle(poses.map((_,i)=>i).filter(i=>!window.WORKSPACE_POSE_RIG_DATA?.[selected]?.[i]?.missing));if(poseBag.length>1&&poseBag[poseBag.length-1]===pose)[poseBag[0],poseBag[poseBag.length-1]]=[poseBag[poseBag.length-1],poseBag[0]];}return poseBag.pop();}
  function nextClip(){if(!clipBag.length)clipBag=shuffle(Object.keys(window.WorkspaceActions.catalog).filter(id=>id!=='idle'&&id!=='settle'));return clipBag.pop();}
  async function randomStep({manual=false}={}){
    const rig=window.WorkspaceRig,state=rig?.inspect();
    const touch=()=>!!document.body.dataset.companionTouch;
    if((!manual&&!randomEnabled)||!automatic()||randomBusy||posePicker.disabled||selector.getAttribute('aria-busy')==='true'||!state?.ready||(!manual&&(state.talk||touch()||state.action?.phase!=='idle')))return false;
    const index=nextPose();if(index===undefined)return false;
    const token=generation,request=selectionRequest,id=selected;randomBusy=true;posePicker.disabled=true;
    const canCommit=()=>token===generation&&request===selectionRequest&&id===selected&&automatic()&&(manual||(randomEnabled&&!touch()&&!rig.inspect().talk&&rig.inspect().action?.phase==='idle'));
    let committed=false;
    try{await poseImage(poses[index]).decode();if(!canCommit())return false;
      const ok=await rig.select(id,index,{canCommit});
      if(!ok)return false;committed=true;renderPose(index);posePicker.value=String(index);rig.enabled(automatic());if(!manual)rig.play(nextClip());return true;
    }catch{return false;}finally{if(!committed&&id===selected&&bagCharacter===id)poseBag.push(index);randomBusy=false;posePicker.disabled=false;}
  }
  function schedule(manual = false) {
    clearTimeout(timer); timer = null;
    q('#workspace-hint').textContent = automatic() ? (randomEnabled?'随机立绘与表情 · 点头发、脸颊、肩膀或手互动':'点头发、脸颊、肩膀或手 · 听听她的回应') : '动作已暂停';
    window.WorkspaceRig?.enabled(automatic());
    if(automatic()&&randomEnabled)timer=setTimeout(async()=>{timer=null;await randomStep();schedule();},10000+Math.random()*6000);
  }
  randomToggle.onchange=()=>{randomEnabled=randomToggle.checked;generation++;try{localStorage.setItem(randomKey,randomEnabled?'on':'off');}catch{}schedule();};
  window.WorkspaceRandomActions={next:randomStep,click:()=>randomStep({manual:true}),inspect:()=>({enabled:randomEnabled,busy:randomBusy,remaining:poseBag.length,character:selected,scheduled:timer!==null})};
  image.addEventListener('error', () => { q('#workspace-asset-warning').hidden = false; });
  // Region-specific click reactions are handled by workspace-interactions.js.
  document.querySelectorAll('[data-workspace-tab]').forEach(button => {
    button.addEventListener('click', () => switchTab(button.dataset.workspaceTab));
  });
  // 场景循环：咖啡厅 → 深海回廊 → 雨夜房间（2026-11-01 加入雨夜）
  const SCENES = [
    { key: 'cafe', label: '场景 · 咖啡厅' },
    { key: 'aquarium', label: '场景 · 深海回廊' },
    { key: 'rainy', label: '场景 · 雨夜房间' }
  ];
  const SCENE_STORE = 'qqa-lobby-scene';
  let sceneIndex = 0;
  try {
    const savedScene = localStorage.getItem(SCENE_STORE);
    const hit = SCENES.findIndex(item => item.key === savedScene);
    if (hit >= 0) sceneIndex = hit;
  } catch { /* 读不到就用默认 */ }
  function applyScene(index) {
    sceneIndex = ((index % SCENES.length) + SCENES.length) % SCENES.length;
    const scene = SCENES[sceneIndex];
    q('.workspace-bg').classList.toggle('aquarium', scene.key === 'aquarium');
    q('#workspace-scene-toggle').textContent = scene.label;
    try { localStorage.setItem(SCENE_STORE, scene.key); } catch { /* 可选偏好 */ }
    document.dispatchEvent(new CustomEvent('workspace-scenechange', { detail: { scene: scene.key } }));
  }
  q('#workspace-scene-toggle').addEventListener('click', () => applyScene(sceneIndex + 1));
  applyScene(sceneIndex);
  /* 光尘层（2026-11-01）：半分辨率画布 + 预渲染光斑精灵，约 30fps。
     三种粒子：上浮微尘（闪烁）、慢漂的柔焦光斑（冷暖两色）、偶尔一闪的星芒；跟鼠标有一点视差。 */
  const RES = .5, FRAME_MS = 30;
  let bokeh = [], glints = [], pointerX = 0, pointerY = 0, parX = 0, parY = 0, nextGlint = 0;
  function sprite(rgb) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, `rgba(${rgb},1)`); grad.addColorStop(.35, `rgba(${rgb},.55)`); grad.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64); return c;
  }
  const sprites = ctx ? { dust: sprite('232,255,247'), cool: sprite('150,215,255'), warm: sprite('255,226,170') } : null;
  window.addEventListener('pointermove', e => { pointerX = e.clientX / innerWidth * 2 - 1; pointerY = e.clientY / innerHeight * 2 - 1; }, { passive: true });
  function resize() {
    if (!ctx) return;
    w = innerWidth; h = innerHeight;
    canvas.width = Math.max(1, Math.round(w * RES)); canvas.height = Math.max(1, Math.round(h * RES)); ctx.setTransform(RES, 0, 0, RES, 0, 0);
    const area = w * h;
    particles = Array.from({ length: Math.min(46, Math.floor(area / 22000)) }, () => ({ x: Math.random() * w, y: Math.random() * h, r: 2 + Math.random() * 3.2, v: 6 + Math.random() * 15, p: Math.random() * Math.PI * 2, tw: .6 + Math.random() * 1.6, z: .3 + Math.random() * .7 }));
    // 光斑偏向左上（窗边的光）和立绘四周
    bokeh = Array.from({ length: Math.min(11, Math.floor(area / 95000)) }, (_, i) => ({ x: (i % 3 === 0 ? Math.random() * .45 : Math.random()) * w, y: Math.random() * h * .8, r: 22 + Math.random() * 46, vx: (Math.random() - .5) * 7, vy: -2 - Math.random() * 5, p: Math.random() * 6.3, a: .08 + Math.random() * .12, warm: Math.random() < .4, z: .6 + Math.random() * .9 }));
    glints = [];
  }
  function animate(time) {
    frame = null;
    if (!automatic() || !ctx) return;
    if (last && time - last < FRAME_MS) { frame = requestAnimationFrame(animate); return; }
    const dt = Math.min((time - last) / 1000 || 0, .06); last = time;
    const k = 1 - Math.exp(-dt * 2.5); parX += (pointerX - parX) * k; parY += (pointerY - parY) * k;
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    // 窗边一团暖光，慢慢明暗呼吸
    const glow = Math.max(w, h) * .3;
    ctx.globalAlpha = .1 + Math.sin(time / 1000 * .45) * .045;
    ctx.drawImage(sprites.warm, w * .3 - glow - parX * 8, h * .16 - glow - parY * 5, glow * 2, glow * 2);
    for (const b of bokeh) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.p += dt * .35;
      if (b.y < -b.r * 2) { b.y = h * .85 + b.r; b.x = Math.random() * w; }
      if (b.x < -b.r * 2) b.x = w + b.r; else if (b.x > w + b.r * 2) b.x = -b.r;
      ctx.globalAlpha = b.a * (.65 + Math.sin(b.p) * .35); const d = b.r * 2;
      ctx.drawImage(b.warm ? sprites.warm : sprites.cool, b.x - b.r - parX * 18 * b.z, b.y - b.r - parY * 10 * b.z, d, d);
    }
    for (const p of particles) {
      p.y -= p.v * dt; p.p += dt * p.tw; p.x += Math.sin(p.p * .7) * dt * 6;
      if (p.y < -8) { p.y = h + 8; p.x = Math.random() * w; }
      ctx.globalAlpha = .28 + Math.max(0, Math.sin(p.p)) * .5; const d = p.r * 2;
      ctx.drawImage(sprites.dust, p.x - p.r - parX * 9 * p.z, p.y - p.r - parY * 5 * p.z, d, d);
    }
    // 星芒：每 2~5 秒在立绘附近亮一下
    if (time > nextGlint) { nextGlint = time + 2000 + Math.random() * 3000; glints.push({ x: w * (.36 + Math.random() * .3), y: h * (.18 + Math.random() * .5), t: 0, s: 6 + Math.random() * 7 }); }
    for (let i = glints.length - 1; i >= 0; i--) {
      const g = glints[i]; g.t += dt / 1.3; if (g.t >= 1) { glints.splice(i, 1); continue; }
      const a = Math.sin(g.t * Math.PI), s = g.s * (.6 + a * .6);
      ctx.globalAlpha = a * .85; ctx.drawImage(sprites.dust, g.x - s, g.y - s, s * 2, s * 2);
      ctx.globalAlpha = a * .7; ctx.fillStyle = '#eafcff';
      ctx.fillRect(g.x - s * 1.8, g.y - .6, s * 3.6, 1.2); ctx.fillRect(g.x - .6, g.y - s * 1.8, 1.2, s * 3.6);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    frame = requestAnimationFrame(animate);
  }
  function sync() {
    generation++; enabled = !reduced.matches && preference();
    document.body.classList.toggle('wl-motion-off', !enabled); document.body.classList.toggle('wl-page-hidden', document.hidden);
    motion.textContent = enabled ? '动态 · 开' : '动态 · 关'; motion.setAttribute('aria-pressed', String(enabled));
    character.tabIndex = document.body.classList.contains('workspace-panel-open') ? -1 : 0;
    schedule();
    if (frame !== null) cancelAnimationFrame(frame); frame = null;
    if (ctx) ctx.clearRect(0, 0, w, h);
    if (automatic() && ctx) { last = performance.now(); frame = requestAnimationFrame(animate); }
  }
  motion.addEventListener('click', () => {
    if (!reduced.matches) { try { localStorage.setItem(key, enabled ? 'off' : 'on'); } catch { /* Nonessential preference. */ } }
    sync();
  });
  reduced.addEventListener('change', sync); document.addEventListener('visibilitychange', sync);
  document.addEventListener('workspace-tabchange', sync); window.addEventListener('resize', resize);
  window.addEventListener('pagehide', () => { active = false; generation++; clearTimeout(timer); if (frame !== null) cancelAnimationFrame(frame); frame = null; });
  window.addEventListener('pageshow', () => { active = true; sync(); });
  resize(); sync();
})();

/* Detailed pixel character atlas playback. Native authored pixels, no mesh warp. */
(() => {
  'use strict';
  const TAU=Math.PI*2, clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const base=new URL('./pixel/',document.currentScript.src);
  const palettes={
    deepseek:{main:'#62e7ff',light:'#eaffff',dark:'#173c87',accent:'#86aaff'},
    claude:{main:'#ffb261',light:'#fff3cf',dark:'#8a351e',accent:'#ff6c46'},
    gpt:{main:'#a2fff0',light:'#ffffff',dark:'#2c6e73',accent:'#d3afff'},
    qwen:{main:'#aaa2ff',light:'#ecedff',dark:'#343488',accent:'#5ee9ff'}
  };
  const atlases=new Map(),portraits=new Map(),playback=new Map();
  let manifest=null;
  const integer=(value,name)=>{if(!Number.isInteger(value)||value<=0)throw new Error('Invalid pixel atlas '+name);return value;};
  const ready=fetch(new URL('manifest.json?v=20261101-px-fine1',base),{cache:'no-store'}).then(r=>{if(!r.ok)throw new Error('Pixel character manifest failed: '+r.status);return r.json();}).then(async data=>{
    manifest=data;integer(data.frameWidth,'frameWidth');integer(data.frameHeight,'frameHeight');integer(data.bodyHeight,'bodyHeight');
    if(!Number.isFinite(data.feetX)||!Number.isFinite(data.feetY))throw new Error('Pixel atlas has no foot anchor');
    for(const id of Object.keys(palettes))if(!data.heroes?.[id])throw new Error('Missing pixel hero '+id);
    await Promise.all(Object.entries(data.heroes).map(([id,def])=>new Promise((resolve,reject)=>{
      const columns=integer(def.columns,'columns'),rows=integer(def.rows,'rows'),url=new URL(def.texture,base);
      if(url.origin!==location.origin)throw new Error('Pixel character texture must be local');
      for(const [name,a] of Object.entries(def.actions||{})){if(!Array.isArray(a.frames)||!a.frames.length||a.frames.some(i=>!Number.isInteger(i)||i<0||i>=columns*rows))throw new Error('Invalid pixel action '+id+':'+name);}
      if(!def.actions?.idle)throw new Error('Pixel character has no idle frame: '+id);
      const image=new Image();image.onload=()=>{
        if(image.naturalWidth!==columns*data.frameWidth||image.naturalHeight!==rows*data.frameHeight){reject(new Error('Pixel atlas dimensions mismatch: '+id));return;}
        atlases.set(id,{image,def});resolve();
      };image.onerror=()=>reject(new Error('Pixel character texture failed: '+id));image.src=url.href;
    })));
    return true;
  });
  function resolveFrame(id,action='idle',phase=0,time=0,duration=0){
    const atlas=atlases.get(id)||atlases.get('deepseek');if(!atlas)return null;
    const def=atlas.def,track=def.actions[action]||def.actions.idle;
    const progress=clamp(Number(phase)||0,0,1);
    const n=track.loop?Math.floor(Math.max(0,Number(time)||0)*(track.fps||10))%track.frames.length:Math.min(track.frames.length-1,Math.floor(progress*track.frames.length));
    const index=track.frames[n],sx=(index%def.columns)*manifest.frameWidth,sy=Math.floor(index/def.columns)*manifest.frameHeight;
    return {atlas,track,index,n,sx,sy,action:def.actions[action]?action:'idle'};
  }
  function actionFor(state){
    const atlas=atlases.get(state.id)||atlases.get('deepseek'),a=String(state.action||'idle');
    if(!atlas)return a;
    if(['idle','run','jump','fall','hurt','dash'].includes(a))return a;
    const specific=String(state.actionId||'').split(':').pop();
    return atlas.def.actions[specific]?specific:atlas.def.actions[a]?a:'idle';
  }
  function drawHero(ctx,state){
    if(!manifest)return false;
    const action=actionFor(state);let phase=state.phase;
    if(['jump','fall','hurt'].includes(action)){
      const key=state.id+(state.ghost?':ghost':''),now=Number(state.time)||0;let timer=playback.get(key);
      if(!timer||timer.action!==action||now<timer.start){timer={action,start:now};playback.set(key,timer);}
      const track=(atlases.get(state.id)||atlases.get('deepseek'))?.def.actions[action];
      if(track&&!track.loop)phase=clamp((now-timer.start)/(track.frames.length/(track.fps||12)),0,1);
    }
    const frame=resolveFrame(state.id,action,phase,state.time,state.duration);if(!frame)return false;
    const scale=clamp(Number(state.height)||128,64,320)/manifest.bodyHeight;
    ctx.save();ctx.imageSmoothingEnabled=false;ctx.globalAlpha*=state.alpha===undefined?1:clamp(Number(state.alpha)||0,0,1);
    ctx.translate(Math.round(Number(state.x)||0),Math.round(Number(state.y)||0));ctx.scale(state.face===-1?-1:1,1);
    ctx.drawImage(frame.atlas.image,frame.sx,frame.sy,manifest.frameWidth,manifest.frameHeight,
      -manifest.feetX*scale,-manifest.feetY*scale,manifest.frameWidth*scale,manifest.frameHeight*scale);
    ctx.restore();return true;
  }
  function portraitCrop(atlas,kind='bust'){
    if(kind==='full')return [0,Math.max(0,manifest.feetY-manifest.bodyHeight-6),manifest.frameWidth,manifest.bodyHeight+12];
    return atlas.def.portrait||[Math.round(manifest.feetX-manifest.bodyHeight*.35),Math.max(0,manifest.feetY-manifest.bodyHeight-6),Math.round(manifest.bodyHeight*.7),Math.round(manifest.bodyHeight*.87)];
  }
  function paintPortrait(canvas,id,transparent=false,kind='bust'){
    const frame=resolveFrame(id);if(!frame)return false;
    const c=canvas.getContext('2d'),p=palettes[id]||palettes.deepseek,crop=portraitCrop(frame.atlas,kind);
    c.save();c.imageSmoothingEnabled=false;c.clearRect(0,0,canvas.width,canvas.height);
    if(!transparent){c.fillStyle=p.dark;c.fillRect(0,0,canvas.width,canvas.height);c.fillStyle='#10182a';c.fillRect(0,canvas.height*.66,canvas.width,canvas.height*.34);}
    const targetAspect=canvas.width/canvas.height;let sw=crop[2],sh=crop[3],sx=crop[0],sy=crop[1];
    if(!transparent){if(sw/sh>targetAspect){const w=Math.round(sh*targetAspect);sx+=Math.floor((sw-w)/2);sw=w;}else{const h=Math.round(sw/targetAspect);sy+=Math.floor((sh-h)/2);sh=h;}}
    c.drawImage(frame.atlas.image,frame.sx+sx,frame.sy+sy,sw,sh,0,0,canvas.width,canvas.height);c.restore();return true;
  }
  function drawPortrait(canvas,id){if(manifest&&atlases.size)return paintPortrait(canvas,id);ready.then(()=>paintPortrait(canvas,id));return false;}
  function portraitSrc(id,kind='bust'){
    const key=id+':'+kind;if(portraits.has(key))return portraits.get(key);
    const frame=resolveFrame(id);if(!frame)return '';
    const crop=portraitCrop(frame.atlas,kind),canvas=document.createElement('canvas');canvas.width=crop[2];canvas.height=crop[3];paintPortrait(canvas,id,true,kind);
    const url=canvas.toDataURL('image/png');portraits.set(key,url);return url;
  }
  function info(){return manifest?{style:'detailed-pixel',version:manifest.version,previewOnly:manifest.previewOnly===true,frameWidth:manifest.frameWidth,frameHeight:manifest.frameHeight,feetX:manifest.feetX,feetY:manifest.feetY,bodyHeight:manifest.bodyHeight,heroes:Object.fromEntries(Object.entries(manifest.heroes).map(([id,d])=>[id,{texture:d.texture,columns:d.columns,rows:d.rows,actions:Object.fromEntries(Object.entries(d.actions).map(([a,t])=>[a,t.frames.length]))}]))}:{style:'detailed-pixel',loading:true};}
  function frameInfo(id,action,phase=0,time=0){const f=resolveFrame(id,action,phase,time);return f?{index:f.index,frame:f.n,sx:f.sx,sy:f.sy,width:manifest.frameWidth,height:manifest.frameHeight,action:f.action}:null;}
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function drawEnemy(ctx, s) {
    const w = s.w || (s.boss ? 78 : 38), h = s.h || (s.boss ? 90 : 48);
    const t = Number(s.time === undefined ? s.t : s.time) || 0, core = s.boss ? '#ff647c' : s.elite ? '#c18aff' : s.color || '#76b9e8';
    ctx.save(); ctx.translate(s.x || 0, s.y || 0);
    const hover = s.type === 'drone' || s.type === 'ranged' || s.type === 'fly';
    if (hover) ctx.translate(0, Math.sin(t * 4) * 3 - 4);
    const body = ctx.createLinearGradient(-w * 0.5, -h, w * 0.5, 0);
    body.addColorStop(0, '#71839a'); body.addColorStop(0.3, '#26374d'); body.addColorStop(0.7, '#142236'); body.addColorStop(1, '#4a617d');
    ctx.fillStyle = '#091523'; ctx.strokeStyle = '#6d839c'; ctx.lineWidth = 1.2;
    // Segmented actuators and claws create a readable mechanical silhouette.
    for (let side = -1; side <= 1; side += 2) {
      ctx.save(); ctx.translate(side * w * 0.32, -h * 0.4); ctx.rotate(side * (s.wind ? -0.55 : 0.16) + Math.sin(t * 5 + side) * 0.06);
      ctx.fillStyle = body; roundRect(ctx, side < 0 ? -w * 0.3 : 0, -h * 0.2, w * 0.3, h * 0.44, 4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = core; ctx.fillRect(side < 0 ? -w * 0.25 : w * 0.08, -h * 0.08, w * 0.15, 3);
      ctx.restore();
      if (!hover) {
        ctx.fillStyle = body; roundRect(ctx, side * w * 0.21 - w * 0.1, -h * 0.24, w * 0.2, h * 0.25, 3); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#8293a4'; ctx.fillRect(side * w * 0.21 - w * 0.12, -3, w * 0.26, 3);
      }
    }
    ctx.fillStyle = body; roundRect(ctx, -w * 0.36, -h * 0.92, w * 0.72, h * 0.72, w * 0.14); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#0b1526'; roundRect(ctx, -w * 0.25, -h * 0.82, w * 0.5, h * 0.19, 4); ctx.fill();
    ctx.shadowColor = core; ctx.shadowBlur = s.wind ? 17 : 8; ctx.fillStyle = core;
    ctx.fillRect(-w * 0.18, -h * 0.76, w * 0.36, Math.max(2, h * 0.035));
    ctx.beginPath(); ctx.arc(0, -h * 0.45, w * (s.wind ? 0.135 : 0.1), 0, TAU); ctx.fill();
    ctx.shadowBlur = 0; ctx.strokeStyle = '#a2b3c7'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, -h * 0.45, w * 0.17, 0, TAU); ctx.stroke();
    ctx.strokeStyle = '#415974';
    for (let n = -1; n <= 1; n++) { ctx.beginPath(); ctx.moveTo(-w * 0.22, -h * 0.3 + n * 3); ctx.lineTo(w * 0.22, -h * 0.3 + n * 3); ctx.stroke(); }
    if (s.boss) { ctx.strokeStyle = core; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-w * 0.29, -h * 0.88); ctx.lineTo(-w * 0.36, -h * 1.12); ctx.lineTo(-w * 0.08, -h * 0.94); ctx.moveTo(w * 0.29, -h * 0.88); ctx.lineTo(w * 0.36, -h * 1.12); ctx.lineTo(w * 0.08, -h * 0.94); ctx.stroke(); }
    if (s.hit) { ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha *= 0.5; ctx.fillStyle = '#eaffff'; roundRect(ctx, -w * 0.36, -h * 0.92, w * 0.72, h * 0.72, w * 0.14); ctx.fill(); }
    ctx.restore();
    return true;
  }
  const api=Object.freeze({ready,drawHero,drawPortrait,drawEnemy,portraitSrc,info,frameInfo,palettes,style:'detailed-pixel'});
  window.ChaosPixelArt=api;window.ChaosArt=api;
})();

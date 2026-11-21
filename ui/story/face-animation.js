/* Local facial feedback; authored expressions and CG visibility remain authoritative. */
(()=>{'use strict';
 const records=new Map(),media=matchMedia('(prefers-reduced-motion:reduce)');let frame=null,last=0,clock=0,disposed=false;
 const dialogue=()=>document.querySelector('#dialogue-text');
 function permitted(){return !disposed&&!document.hidden&&!media.matches&&!document.body.classList.contains('motion-off')&&document.body.dataset.quality!=='low'&&!document.querySelector('#overlay[open]')&&!document.querySelector('[data-command="skip"][aria-pressed="true"]')&&!document.querySelector('#gameplay')?.hidden;}
 function visible(r){return !r.actor.hidden&&!r.actor.classList.contains('hidden')&&r.actor.isConnected&&!document.querySelector('#cg-layer:not([hidden])');}
 function restore(r){r.actor.classList.remove('story-face-ready');r.canvas.hidden=true;}
 function draw(r,blink,mouth){if(!r.ready)return;window.CharacterFaceRenderer.draw(r.face,blink,mouth);if(r.key===r.face.lastFace)return;r.key=r.face.lastFace;const c=r.canvas.getContext('2d'),[x,y]=r.face.headBox;c.clearRect(0,0,1024,1536);c.drawImage(r.image,0,0,1024,1536);c.clearRect(x,y,r.face.canvas.width,r.face.canvas.height);c.drawImage(r.face.canvas,x,y);}
 function halt(){if(frame!==null)cancelAnimationFrame(frame);frame=null;last=0;for(const r of records.values())restore(r);}
 function schedule(){if(frame!==null||!permitted()||![...records.values()].some(r=>r.ready&&visible(r)))return;frame=requestAnimationFrame(tick);}
 function sync(){if(!permitted()){halt();return;}schedule();}
 function tick(now){frame=null;if(!permitted()){halt();return;}if(now-last<80){schedule();return;}last=now;clock=now/1000;let active=false;
  for(const r of records.values()){
   if(!r.ready||!visible(r)){restore(r);continue;}active=true;
   const phase=(clock+r.index*.93)%5.3,blink=phase<.25?Math.sin(phase/.25*Math.PI):0;
   const talking=r.speaking&&dialogue()?.dataset.typing==='true';
   const mouth=talking&&r.mouthVisible?Math.max(0,.3+Math.sin(clock*11)*.22+Math.sin(clock*17)*.08):0;
   try{draw(r,blink,mouth);r.canvas.hidden=false;r.actor.classList.add('story-face-ready');r.blink=blink;r.talking=talking;}catch(e){r.ready=false;restore(r);console.warn('[StoryFace] original sprite retained',e);}
  }if(active)schedule();
 }
 async function update(actor,{visible:show,speaking}={}){
  let r=records.get(actor);if(!r){const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=1536;canvas.className='story-face-canvas';canvas.hidden=true;canvas.setAttribute('aria-hidden','true');r={actor,canvas,index:records.size,version:0,ready:false};records.set(actor,r);}
  r.speaking=!!speaking;const image=actor.querySelector('img');if(!show||!image){restore(r);sync();return;}
  const src=image.getAttribute('src');if(r.src===src&&r.ready){sync();return;}const version=++r.version;r.src=src;r.ready=false;r.key=null;restore(r);
  try{
   const path=new URL(src,location.href).pathname,meta=window.STORY_FACE_DATA?.[path];
   if(!meta||!meta.faceVisible||(!meta.eyes.length&&!meta.mouth))return;
   const source=new Image();source.src=src;await source.decode();if(version!==r.version||image.getAttribute('src')!==src)return;
   const [x,y,right,bottom]=meta.headBox,canvas=document.createElement('canvas');canvas.width=right-x;canvas.height=bottom-y;
   const normalized=document.createElement('canvas');normalized.width=1024;normalized.height=1536;normalized.getContext('2d').drawImage(source,0,0,1024,1536);
   r.image=normalized;r.mouthVisible=!!meta.mouth;
   r.face={spec:{id:meta.id,faceVisible:true,mouth:meta.mouth?[...meta.mouth.center,meta.mouth.angle||0]:[512,0,0]},source:normalized,eyes:meta.eyes,headBox:meta.headBox,canvas,ctx:canvas.getContext('2d'),draws:0};
   (actor.querySelector('.actor-gesture')||actor).append(r.canvas);r.ready=true;sync();
  }catch(e){if(version===r.version){r.ready=false;restore(r);}console.warn('[StoryFace] sprite fallback',e);}
 }
 document.addEventListener('visibilitychange',sync);media.addEventListener('change',sync);
 document.addEventListener('DOMContentLoaded',()=>{new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class','data-quality']});for(const selector of ['#gameplay','#cg-layer','#overlay']){const el=document.querySelector(selector);if(el)new MutationObserver(sync).observe(el,{attributes:true,attributeFilter:['hidden','open']});}const skip=document.querySelector('[data-command="skip"]');if(skip)new MutationObserver(sync).observe(skip,{attributes:true,attributeFilter:['aria-pressed']});});
 window.addEventListener('pagehide',()=>{disposed=true;halt();});window.addEventListener('pageshow',()=>{disposed=false;sync();});
 window.StoryFaces={update,sync,dispose(){disposed=true;for(const r of records.values())r.version++;halt();},inspect:()=>({running:frame!==null,permitted:permitted(),actors:[...records.values()].map(r=>({id:r.actor.dataset.character,ready:r.ready,visible:visible(r),speaking:r.speaking,talking:r.talking,blink:r.blink,source:r.src,draws:r.face?.draws}))})};
})();

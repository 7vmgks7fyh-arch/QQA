/* Continuous small-angle channel director. No bitmap poses or synthetic arm/leg actions. */
'use strict';
(() => {
 const zero=()=>({tilt:0,x:0,y:0,body:0,eyes:0,mouth:0,smile:0,blush:0,sad:0}),smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*x*(x*(x*6-15)+10)};
 const catalog={
  idle:{label:'自然待机',duration:2.4,sample:()=>({})},
  greet:{label:'点头问候',duration:2.6,sample:p=>({y:Math.sin(p*Math.PI*2)*3,tilt:-.7,smile:.8})},
  nod:{label:'认真点头',duration:2.1,sample:p=>({y:Math.sin(p*Math.PI*4)*3.5,smile:.25})},
  shake:{label:'轻轻摇头',duration:2.3,sample:p=>({x:Math.sin(p*Math.PI*4)*4,tilt:Math.sin(p*Math.PI*4)*1.5})},
  lean:{label:'好奇侧倾',duration:3,sample:()=>({tilt:2,x:2,smile:.35})},
  think:{label:'侧首思考',duration:4,sample:()=>({tilt:-1.8,x:-2,y:-1,eyes:.18})},
  listen:{label:'专注倾听',duration:3.5,sample:p=>({tilt:.8,y:Math.sin(p*Math.PI*2)*1.2,smile:.2})},
  shy:{label:'害羞低头',duration:3.6,sample:()=>({tilt:1.5,y:3,eyes:.22,blush:.8,smile:.35})},
  happy:{label:'开心微笑',duration:3,sample:p=>({tilt:Math.sin(p*Math.PI*2)*.7,eyes:.2,smile:1})},
  sad:{label:'低落垂首',duration:3.8,sample:()=>({y:3,tilt:-.7,eyes:.28,sad:1})},
  surprise:{label:'抬头惊讶',duration:2.2,sample:()=>({y:-2,tilt:-.5,mouth:.45})},
  laugh:{label:'轻笑回应',duration:3,sample:p=>({y:Math.sin(p*Math.PI*8)*.9,eyes:.65,mouth:.35,smile:1})},
  blink:{label:'缓缓眨眼',duration:1.2,sample:p=>({eyes:Math.sin(p*Math.PI)})},
  rest:{label:'闭目小憩',duration:4.5,sample:()=>({eyes:1,y:1.5,tilt:.5})},
  settle:{label:'回到自然',duration:1.4,sample:()=>({})}
 };
 class Director {
  constructor(){this.value=zero();this.velocity=zero();this.clip=null;this.queue=[];this.time=0;this.nextIdle=9;this.cycle=0;this.enabled=true;this.talking=false;this.talkBlend=0;this.expression='neutral';this.phase='idle';}
  play(id,{queue=false}={}){if(!Object.hasOwn(catalog,id))return false;if(queue){if(!this.clip){this.start(id);return true;}if(this.queue.length>=16)return false;this.queue.push(id);return true;}this.queue=[];this.start(id);return true;}
  start(id){this.clip={id,age:0,from:{...this.value},velocity:{...this.velocity},release:null};this.phase=id;}
  sequence(ids){if(!Array.isArray(ids)||ids.length>16||!ids.every(id=>Object.hasOwn(catalog,id)))return false;this.queue=[];if(ids.length){this.start(ids[0]);this.queue=ids.slice(1);}return true;}
  stop(){this.queue=[];this.start('settle');this.talking=false;}
  reset(){Object.assign(this,new Director());}
  advance(dt){if(!Number.isFinite(dt)||dt<=0||!this.enabled)return {...this.value,talk:this.talkBlend};let remain=Math.min(dt,.25);while(remain>1e-8){const h=Math.min(remain,1/120);remain-=h;this.time+=h;this.talkBlend+=(Number(this.talking)-this.talkBlend)*(1-Math.exp(-h*9));
   // Idle remains still. Clips run only after an explicit play/gesture/sequence request.
   if(this.clip){const c=this.clip,d=catalog[c.id];c.age+=h;const enter=.38,release=.5,active=d.duration-release;let target=zero();
    if(c.age<active){const p=smooth((c.age-enter)/Math.max(.01,active-enter));Object.assign(target,d.sample(p));const k=smooth(c.age/enter);for(const key in target)target[key]=(c.from[key]+c.velocity[key]*c.age)*(1-k)+target[key]*k;}
    else{if(!c.release)c.release={value:{...this.value},velocity:{...this.velocity}};const k=1-smooth((c.age-active)/release);for(const key in target)target[key]=(c.release.value[key]+c.release.velocity[key]*(c.age-active))*k;}
    for(const key in target)this.velocity[key]=(target[key]-this.value[key])/h;
    this.value=target;if(c.age>=d.duration){this.value=zero();this.velocity=zero();this.clip=null;this.phase='idle';this.nextIdle=this.time+7+(this.cycle%4);if(this.queue.length)this.start(this.queue.shift());}
   }
  }return {...this.value,talk:this.talkBlend};}
  inspect(){return {phase:this.phase,queue:[...this.queue],time:this.time,values:{...this.value},talkBlend:this.talkBlend};}
 }
 window.WorkspaceActions={Director,catalog:Object.fromEntries(Object.entries(catalog).map(([id,a])=>[id,{label:a.label,duration:a.duration}])),unsupported:['挥手','走路','坐下','转身','手臂与腿部动作']};
})();

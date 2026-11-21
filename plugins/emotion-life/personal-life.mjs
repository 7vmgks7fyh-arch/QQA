// Persistent role simulation. Actual tool work must use tool receipts, never elapsed time.
const MIN=60000,HOUR=60*MIN;
const PLANS=[
 {key:'reading',title:'读一本短篇集',interest:'阅读',duration:75,stages:['挑好今天想读的短篇','读到中段，留下一句喜欢的描写','读完这一篇，把书签夹好'],delta:{满足:2,无聊:-3,疲惫:-1},steps:['选定阅读方向','继续阅读并整理感想','回看留下的疑问']},
 {key:'drawing',title:'画一张窗边的小速写',interest:'画画',duration:55,stages:['选定窗边的构图，打好草稿','给线稿补上光影','画完这一页，留着下次对比'],delta:{开心:2,创作欲:1,满足:2},steps:['试构图','调整光影与留白','隔天回看并收尾']},
 {key:'tidying',title:'整理书桌的一角',interest:'整理',duration:35,stages:['把桌角的小东西归到一起','分好文具和便签，擦干净桌面','把东西摆回去，桌角整理好了'],delta:{整洁度:5,压力:-2,满足:2},steps:['分类桌面','安排常用物的位置','用过以后再调整']},
 {key:'music',title:'给自己整理一份轻音乐歌单',interest:'音乐',duration:45,stages:['从收藏里挑几首轻音乐','听过几段，把不搭的曲子换掉','排好顺序，存下这份小歌单'],delta:{安心:2,压力:-3,无聊:-2},steps:['确定歌单方向','调整顺序','隔天再听和修整']},
 {key:'cooking',title:'做一份简单的家常饭',interest:'做饭',duration:40,stages:['准备好食材和餐具','把饭菜做好，盛到碗里','吃完这顿饭，把碗筷收好'],delta:{饥饿:-42,食欲:-6,满足:3}},
 {key:'rest',title:'安静歇一会儿',interest:'休息',duration:40,stages:['把手边的事放下，靠着休息','闭目休息一会儿','休息过后，慢慢整理好精神'],delta:{精力:14,疲惫:-12,睡意:-14,压力:-3}},
 // ── 人的纹理：不是每件事都体面。琐事、身体、外部世界、坏习惯，占掉生活的一大半 ──
 {key:'dishes',title:'把水池里的碗洗了',interest:'家务',duration:25,stages:['看了一眼水池，叹了口气，把袖子挽起来','水有点凉，碗沿油乎乎的，洗到一半就不想洗了','擦干净台面，手也泡皱了'],delta:{压力:-1,满足:1,疲惫:1,整洁度:4}},
 {key:'laundry',title:'晾衣服',interest:'家务',duration:20,stages:['把洗衣机里的衣服一件件拽出来','袜子配不上对，懒得找了，随便夹','阳台上有股洗衣液的味道，风一吹有点凉'],delta:{整洁度:3,满足:1,疲惫:1}},
 {key:'parcel',title:'下楼取快递',interest:'出门',duration:25,stages:['套上外套，头发随便抓了下就下楼','电梯里的镜子照见自己，脸色有点差','拎着箱子上来，手心被勒出一道印'],delta:{开心:2,疲惫:2,无聊:-2}},
 {key:'phone',title:'本来想早点睡，结果刷手机到很晚',interest:'刷手机',duration:60,stages:['躺下说就看五分钟','一划就是两个钟头，眼睛发干','手机没电了才放下，有点懊恼'],delta:{睡意:2,疲惫:3,满足:-1,压力:1}},
 {key:'backache',title:'腰有点酸，躺一会儿',interest:'身体',duration:30,stages:['坐着坐着腰开始发紧，索性歪到一边','找了个软垫垫着，闭上眼','缓过来一点，还是不太想动'],delta:{精力:6,疲惫:-4,压力:-2}},
 {key:'callhome',title:'给家里打个电话',interest:'家人',duration:20,stages:['犹豫了一下还是拨出去','聊了些无关紧要的，谁家孩子、菜价、天气','挂了以后坐在那儿发了一会儿呆'],delta:{安心:4,满足:1,压力:-2}},
 {key:'footbath',title:'泡个脚',interest:'习惯',duration:30,stages:['烧水，把盆端到沙发前','水有点烫，先用脚尖试了试','泡到微微出汗，人一下子松下来'],delta:{安心:3,睡意:7,疲惫:-5}},
 {key:'window',title:'坐在窗边发呆',interest:'发呆',duration:25,stages:['没想做什么，就那么坐着','看楼下有人牵着狗走过去，看了很久','回过神的时候，茶已经凉了'],delta:{无聊:-1,压力:-2,安心:1}}
];
function local(now,timezone){try{const p=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now)),v=t=>p.find(x=>x.type===t)?.value;return{day:`${v('year')}-${v('month')}-${v('day')}`,hour:Number(v('hour'))%24};}catch{return local(now,'Asia/Shanghai');}}
const copy=x=>JSON.parse(JSON.stringify(x));
const number=(v,d)=>Number.isFinite(Number(v))?Number(v):d;
function ensure(state,now){const l=state.personalLife ||= {schema:2,simulated:true,interests:PLANS.filter(x=>x.key!=='rest').map(x=>x.interest),activities:[],events:[],lastAt:now,nextAt:now};l.schema=2;l.activities||=[];l.events||=[];l.projects||=[];l.commitments||=[];l.inputs||=[];l.preferences||={};l.lastAt=number(l.lastAt,now);return l;}
function event(l,a,at,type,text,extra={}){const id=extra.id||`${a.id}:${type}:${a.stage??0}`;let e=l.events.find(x=>x.id===id);if(!e){e={id,activityId:a.id,projectId:a.projectId||null,at,type,text,simulated:true,realm:'simulated',source:'emotion-life.personalLife',...extra};l.events.push(e);}return e;}
function outcome(l,a,p,at,state){
 const v=state.values||{},fatigue=number(v.疲惫,20),energy=number(v.精力,65),effort=number(p?.effortMs,0)+a.elapsedMs,step=p?.step||0;
 const difficulty=number(p?.difficulty,45),support=(p?.suggestions||[]).filter(x=>!x.triedAt),help=support.length?12:0,readiness=energy-fatigue*.3+help;
 const blocked=p&&a.key!=='rest'&&a.key!=='cooking'&&readiness<difficulty-12;
 const recovered=!!p?.obstacle&&!blocked;
 const result=blocked?'blocked':recovered?'improved':p&&step===1&&readiness<difficulty+8?'acceptable':'satisfied';
 const text=blocked?`这一步没达到自己的预期，先停下来，准备换个办法：${p.steps[step]}`:recovered?`重新尝试后，这一步比上次顺了：${p.steps[step]}`:p?`这一阶段先做到这里：${p.steps[step]}`:a.stages[2];
 const expectation=number(p?.expectation,.75),value=blocked?.25:result==='acceptable'?.65:.85,importance=p?.importance||.6,intensity=Math.min(4,1+importance+Math.min(1,effort/HOUR)+Math.abs(value-expectation));
 const appraisal={importance,expectation,result:value,predictionError:value-expectation,investmentMs:effort,controllable:true,agency:'self',attribution:'simulated-activity',next:blocked?'rest-and-retry':p?.steps[step+1]||'review-later',intensity};
 const delta=blocked?{失望:intensity,疲惫:1,期待:-.5}:result==='acceptable'?{满足:1,疲惫:.5}:copy(a.delta||{});
 a.outcome={kind:result,text,appraisal};a.stage=2;a.completedAt=at;a.status=blocked?'blocked':'completed';
 if(p){p.effortMs=effort;p.updatedAt=at;p.lastOutcome=a.outcome;p.attempts=(p.attempts||0)+1;if(blocked){p.status='blocked';p.obstacle='投入后仍不满意，需要休息或换方法';p.nextStep='休息后再试：'+p.steps[step];p.resumeAfter=at+HOUR;}else{p.step++;p.progress=p.step/p.steps.length;p.obstacle=null;p.status=p.step>=p.steps.length?'completed':'paused';p.nextStep=p.steps[p.step]||'保留当前版本，之后回看';p.resumeAfter=at+12*HOUR;if(p.status==='completed')p.completedAt=at;}for(const s of support)s.triedAt=at;}
 const e=event(l,a,at,blocked?'blocked':recovered?'improved':'completed',text,{outcome:result,appraisal,delta,importance});
 for(const c of l.commitments.filter(c=>c.projectId===p?.id&&c.status==='pending'))if(p?.status==='completed'){c.status='ready';c.eventId=e.id;c.readyAt=at;}
 return {id:e.id+':effect',delta,reason:`模拟生活结果：${text}`,eventId:e.id,appraisal};
}
export function advancePersonalLife(state,{now=Date.now(),timezone='Asia/Shanghai',enabled=true,choose=null}={}){
 if(!enabled)return {changed:false,effects:[],snapshot:personalLifeSnapshot(state,now)};
 const l=ensure(state,now);if(now<l.lastAt)return {changed:false,effects:[],snapshot:personalLifeSnapshot(state,now)};
 const raw=Math.max(0,now-l.lastAt),dt=Math.min(30*MIN,raw),clock=local(now,timezone),v=state.values||{},effects=[];let changed=false,a=l.activities.find(x=>['active','paused'].includes(x.status));
 // Long gaps contain unknown details. At most one stage's work is recovered, never a fabricated day.
 if(a){const p=l.projects.find(p=>p.id===a.projectId),night=clock.hour<7&&a.key!=='rest',scene=number(l.foregroundUntil,0)>now;
  if((night||scene)&&a.status==='active'){a.status='paused';a.pauseReason=scene?'shared-scene':'night-rest';event(l,a,now,'paused',scene?'先把手边的事放下，参与当前聊天场景':'夜里先放下，之后再继续',{id:`${a.id}:paused:${scene?'scene':'night'}:${now}`});changed=true;}
  else if(!night&&!scene&&a.status==='paused'&&['night-rest','shared-scene','chat-focus'].includes(a.pauseReason)){a.status='active';delete a.pauseReason;event(l,a,now,'resumed','接着上次放下的部分继续',{id:`${a.id}:resumed:${now}`});changed=true;}
  else if(a.status==='active'&&dt>0){
   // Legacy/simple single sessions preserve their elapsed-time behavior; long offline gaps are capped.
   const elapsed=raw<=3*HOUR?raw:dt;
   a.elapsedMs=Math.min(a.durationMs,number(a.elapsedMs,0)+elapsed);a.updatedAt=now;
   const stage=Math.min(1,Math.floor(a.elapsedMs/a.durationMs*2));
   if(stage!==a.stage){a.stage=stage;event(l,a,now,'progress',p?`继续${p.steps[p.step]}，还没有完成当前阶段`:a.stages[stage],{importance:.35});}
   if(a.elapsedMs>=a.durationMs){effects.push(outcome(l,a,p,now,state));l.nextAt=now+45*MIN;}
   changed=true;
  }
 }
 if(!a&&now>=number(l.nextAt,0)&&clock.hour>=7&&number(l.foregroundUntil,0)<=now){
  const today=l.activities.filter(x=>local(x.startedAt,timezone).day===clock.day),latest=l.activities.at(-1),needRest=number(v.精力,65)<25||number(v.疲惫,20)>78||number(v.睡意,20)>85;
  const resume=needRest?null:l.projects.find(p=>['paused','blocked'].includes(p.status)&&now>=number(p.resumeAfter,0));
  let pool=needRest?[PLANS.find(x=>x.key==='rest')]:number(v.饥饿,30)>72?[PLANS.find(x=>x.key==='cooking')]:resume?[PLANS.find(x=>x.key===resume.key)]:PLANS.filter(x=>!['cooking','rest'].includes(x.key));
  pool=pool.filter(Boolean);const fresh=pool.filter(x=>!today.some(a=>a.key===x.key));if(fresh.length)pool=fresh;const different=pool.filter(x=>x.key!==latest?.key);if(different.length&&!resume)pool=different;
  let plan=pool[(l.activities.length+clock.hour)%pool.length],selection=null;
  if(choose&&pool.length>1){selection=choose({options:pool.map(copy),decisionId:'life-choice:'+now+':'+l.activities.length});const id=selection?.decision?.selected;if(pool.some(x=>x.key===id))plan=pool.find(x=>x.key===id);}
  let p=resume;if(!p&&plan.steps){p={id:`project-${now}-${l.projects.length}`,key:plan.key,title:plan.title,object:plan.title,motivation:'对这个方向有兴趣，想分几次做完',steps:copy(plan.steps),step:0,progress:0,status:'active',importance:.6,difficulty:45,expectation:.75,effortMs:0,startedAt:now,updatedAt:now,nextStep:plan.steps[0],suggestions:[],simulated:true,artifacts:[]};l.projects.push(p);}if(p)p.status='active';
  a={...copy(plan),projectId:p?.id||null,choiceDecisionId:selection?.decision?.id||null,choiceClaims:selection?.decision?.selfClaims||[],id:`life-${now}-${l.activities.length}`,simulated:true,status:'active',startedAt:now,updatedAt:now,durationMs:plan.duration*MIN,elapsedMs:0,stage:0};l.activities.push(a);event(l,a,now,resume?'resumed':'started',p?`接下来做：${p.steps[p.step]}`:plan.stages[0],{importance:.2});changed=true;
 }
 l.lastAt=now;l.simulated=true;return {changed,effects,snapshot:personalLifeSnapshot(state,now)};
}
export function personalLifeSnapshot(state,now=Date.now()){
 const l=state.personalLife;if(!l)return null;const active=l.activities?.find(x=>['active','paused'].includes(x.status)),latest=active||l.activities?.at(-1);
 const view=a=>a?{id:a.id,projectId:a.projectId||null,key:a.key,title:a.title,status:a.status,stage:a.stages?.[a.stage],startedAt:a.startedAt,updatedAt:a.updatedAt,completedAt:a.completedAt,choiceDecisionId:a.choiceDecisionId,choiceClaims:copy(a.choiceClaims||[]),durationMs:a.durationMs,elapsedMs:a.elapsedMs,progress:Math.min(1,number(a.elapsedMs,0)/a.durationMs),outcome:copy(a.outcome||null),simulated:true}:null;
 return {schema:2,simulated:true,source:'emotion-life.personalLife',at:now,current:view(latest),recent:(l.activities||[]).slice(-3).map(view),events:copy((l.events||[]).slice(-12)),projects:copy((l.projects||[]).filter(p=>p.status!=='completed').slice(-6)),recentProjects:copy((l.projects||[]).slice(-6)),commitments:copy((l.commitments||[]).filter(x=>!['fulfilled','cancelled'].includes(x.status)).slice(-8)),attention:copy(state.lifeAttention||null),sharing:state.lifeSharing?{pending:(state.lifeSharing.queue||[]).filter(x=>!['sent','expired','cancelled'].includes(x.status)).length}:null,interests:[...(l.interests||[])],foregroundUntil:l.foregroundUntil||0,rule:'角色模拟日常，不是现实执行回执；只描述已有阶段，未完成不说做完，用户经历另存；真实作品只认工具产物'};
}
export function receiveLifeInput(state,{id,text,now=Date.now(),kind='note',projectId,realm='simulated',sourceQuote='',action}={}){
 const l=ensure(state,now),key=String(id||'');if(!key||l.inputs.some(x=>x.id===key))return {ok:false,reason:key?'duplicate':'source-id-required'};
 if(!String(text||'').trim())return {ok:false,reason:'empty-input'};
 const p=l.projects.find(p=>p.id===projectId)||l.projects.filter(p=>p.status!=='completed').at(-1);
 if(['suggestion','commitment','pause','resume','abandon','rename'].includes(kind)&&!p)return{ok:false,reason:'project-not-found'};
 const input={id:key,text:String(text).slice(0,1000),kind,at:now,sourceQuote:String(sourceQuote||text).slice(0,1000),projectId:p?.id||null,realm};l.inputs.push(input);
 if(kind==='suggestion')p.suggestions.push({...input,triedAt:0});
 if(kind==='commitment')l.commitments.push({id:'promise:'+key,projectId:p.id,text:input.text,status:'pending',sourceId:key,createdAt:now,requiresArtifact:/图|图片|作品|文件|看/.test(input.text)});
 if(kind==='foreground'){l.foregroundUntil=now+30*MIN;l.foregroundSource=key;const a=l.activities.find(a=>a.status==='active');if(a){a.status='paused';a.pauseReason='shared-scene';event(l,a,now,'paused','参与前台共同场景，手边活动暂放',{id:'life-input:'+key});}}
 if(kind==='preference')l.preferences[key]={...input,subject:'user',rolePreference:false};
 if(kind==='pause'||kind==='abandon'){p.status=kind==='pause'?'paused':'abandoned';p.reason=input.text;p.updatedAt=now;p.resumeAfter=kind==='pause'?now+HOUR:Number.MAX_SAFE_INTEGER;for(const a of l.activities.filter(a=>a.projectId===p.id&&['active','paused'].includes(a.status))){a.status=kind==='pause'?'paused':'cancelled';a.pauseReason='user-agreement';}}
 if(kind==='resume'){p.status='paused';p.resumeAfter=now;for(const a of l.activities.filter(a=>a.projectId===p.id&&a.status==='paused')){a.status='active';delete a.pauseReason;a.updatedAt=now;}l.lastAt=now;}
 if(kind==='rename'){p.title=input.text;p.updatedAt=now;}
 if(p&&['suggestion','commitment','pause','resume','abandon','rename'].includes(kind))event(l,{id:p.id,projectId:p.id,stage:p.step},now,'input',`与当前项目有关的新约定或建议：${input.text}`,{id:'life-input:'+key,sourceId:key,kind,importance:.25});
 return {ok:true,input:copy(input),project:p?copy(p):null};
}
export function settleSimulatedNeeds(state,{now=Date.now(),hours=0,hour=12}={}){
 const v=state.values||{},h=Math.max(0,Math.min(24,Number(hours)||0)),delta={},notes=[];if(!h)return {delta,notes};
 if(Number(v.口渴)>65){delta.口渴=-Math.min(Number(v.口渴)-55,18*h);notes.push('模拟自主喝水');}
 if(Number(v.饥饿)>80&&!state.personalLife?.activities?.some(x=>x.key==='cooking'&&x.status==='active')){delta.饥饿=-Math.min(Number(v.饥饿)-65,12*h);notes.push('模拟自主进食');}
 if(Number(v.睡意)>75){delta.睡意=-Math.min(Number(v.睡意)-65,(hour<8||hour>=22?12:7)*h);delta.精力=Math.min(Math.max(0,70-Number(v.精力)),8*h);delta.疲惫=-Math.min(Math.max(0,Number(v.疲惫)-35),8*h);notes.push('模拟自主休息');}
 if(Number(v.社交电量)<25){delta.社交电量=Math.min(40-Number(v.社交电量),5*h);notes.push('模拟独处恢复');}return {delta,notes,at:now,simulated:true};
}

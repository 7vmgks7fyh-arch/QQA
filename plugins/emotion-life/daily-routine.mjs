// Persistent role daily routine; simulated actions have explicit provenance, never backfilled meals.
const MIN=60000;
export function routineClock(now=Date.now(),timezone='Asia/Shanghai',resetHour=4){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now));const v=k=>parts.find(x=>x.type===k)?.value;const calendarDate=`${v('year')}-${v('month')}-${v('day')}`,hour=Number(v('hour'))%24;const d=new Date(calendarDate+'T12:00:00Z');if(hour<resetHour)d.setUTCDate(d.getUTCDate()-1);return{date:d.toISOString().slice(0,10),calendarDate,hour,month:Number(v('month'))};
}
const OUTFITS={warm:['浅蓝衬衫配深色长裤','白色短袖配浅蓝长裙','浅色针织开衫配长裙'],cool:['米白针织衫配深色长裤','浅蓝卫衣配牛仔裤','灰色开衫配长裙']};
const MENU={breakfast:['小米粥和鸡蛋','豆浆和包子','牛奶和全麦面包'],lunch:['番茄鸡蛋面','米饭和清炒时蔬','鸡肉饭'],dinner:['热汤面','米饭和家常豆腐','蔬菜粥和鸡蛋']};
const seed=s=>Array.from(String(s)).reduce((a,c)=>(a*31+c.charCodeAt(0))>>>0,0);
export function advanceDailyRoutine(s,{now=Date.now(),timezone='Asia/Shanghai',resetHour=4,choose=null}={}){
 const clock=routineClock(now,timezone,resetHour),date=clock.date;let changed=false;const events=[];
 if(!s.daily||s.daily.date!==date){s.daily={date,mood:'',meals:[],activities:[],outfit:'',notes:[],seenAt:{}};changed=true;}
 if(!s.wardrobe||s.wardrobe.date!==date){s.wardrobe={date,outfit:'',reported:false};changed=true;}
 if(!s.mealPlan||s.mealPlan.date!==date){s.mealPlan={date,meals:{},decided:{},reported:false};changed=true;}
 const wr=s.wardrobe,mp=s.mealPlan;mp.meals||={};mp.decided||={};s.daily.meals||=[];
 // Explicit statements take precedence over autonomous plans.
 if(!wr.outfit&&s.daily.outfit){wr.outfit=s.daily.outfit;wr.source='delivered-role-statement';changed=true;}
 if(!wr.outfit){const pool=OUTFITS[clock.month>=5&&clock.month<=9?'warm':'cool'];let index=seed(date)%pool.length,choice=null;if(choose){choice=choose({decisionId:'daily-outfit:'+date,options:pool.map((title,i)=>({key:'outfit-'+i,title,duration:0}))});const selected=choice?.decision?.selected;if(/^outfit-\d+$/.test(selected||''))index=Math.min(pool.length-1,Number(selected.split('-')[1]));}Object.assign(wr,{outfit:pool[index],generatedAt:now,status:'wearing',simulated:true,source:'autonomous-role-routine',choiceDecisionId:choice?.decision?.id||null});s.daily.outfit=wr.outfit;events.push({id:'outfit:'+date,at:now,text:'今天选了'+wr.outfit,simulated:true});changed=true;}
 if(wr.outfit&&!s.daily.outfit){s.daily.outfit=wr.outfit;changed=true;}
 for(const [slot,m]of Object.entries(mp.decided))if(m?.source==='autonomous-role-routine'&&m.status==='eating'&&now>=m.finishAt){m.status='eat';m.completedAt=now;if(!s.daily.meals.includes(m.name))s.daily.meals.push(m.name);events.push({id:'meal:'+date+':'+slot+':completed',at:now,text:'吃完了'+m.name,simulated:true});changed=true;}
 const slot=clock.hour>=7&&clock.hour<10?'breakfast':clock.hour>=11&&clock.hour<14?'lunch':clock.hour>=17&&clock.hour<21?'dinner':null;
 if(slot&&!mp.decided[slot]){const old=mp.meals[slot],name=typeof old==='string'?old:old?.name||MENU[slot][seed(date+slot)%MENU[slot].length];const m={name,status:'eating',at:now,finishAt:now+20*MIN,source:'autonomous-role-routine',simulated:true};mp.decided[slot]=m;mp.meals[slot]=name;events.push({id:'meal:'+date+':'+slot+':started',at:now,text:'开始吃'+name,simulated:true});changed=true;}
 // A recorded cooking completion is more specific than the autonomous meal choice.
 const cooking=(s.personalLife?.activities||[]).filter(a=>a.key==='cooking'&&a.status==='completed'&&routineClock(a.completedAt,timezone,resetHour).date===date).at(-1);
 if(cooking&&mp.lastCookingId!==cooking.id){const h=routineClock(cooking.completedAt,timezone,resetHour).hour,k=h<10?'breakfast':h<16?'lunch':'dinner';const old=mp.decided[k];if(!old||old.source==='autonomous-role-routine'){const name=old?.name||'一份家常饭';mp.decided[k]={name,status:'eat',at:cooking.completedAt,source:'personal-life-completed',activityId:cooking.id,simulated:true};mp.meals[k]=name;if(!s.daily.meals.includes(name))s.daily.meals.push(name);}mp.lastCookingId=cooking.id;changed=true;}
 if(events.length){s.routineEvents=[...(s.routineEvents||[]),...events].slice(-120);}return{changed,events,clock};
}

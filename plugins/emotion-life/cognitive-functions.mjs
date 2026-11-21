// Bounded, deterministic cognition helpers. No long-term memory is removed here.
import {createHash} from 'node:crypto';
import {memoryTerms,activeMemory} from './memory-evidence.mjs';
const hash=s=>createHash('sha256').update(String(s)).digest('hex').slice(0,20);
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const finite=(n,d=0)=>Number.isFinite(Number(n))?Number(n):d;
const overlap=(a,b)=>{const q=memoryTerms(a);return q.length?q.filter(x=>String(b).toLowerCase().includes(x)).length/q.length:0;};
// UTF-8 bytes are a deliberately conservative allocation unit, NOT model tokenizer counts.
export const contextCost=text=>Buffer.byteLength(String(text),'utf8');
export function selectContext(items,{budget=6000,now=Date.now()}={}){
 budget=clamp(Math.trunc(finite(budget,6000)),256,48000);let used=0;const selected=[],omitted=[],seen=new Set();
 const ranked=items.filter(x=>x&&typeof x.text==='string'&&x.text).map((x,index)=>({...x,index,score:finite(x.priority)+finite(x.relevance)*30+finite(x.confidence)*10+(x.at?5/(1+Math.max(0,now-x.at)/86400000):0)})).sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||b.score-a.score||a.index-b.index);
 for(const x of ranked){const cost=contextCost(JSON.stringify(x.payload??{kind:x.kind,text:x.text}))+2;const key=x.id||x.kind+'|'+x.text;
  if(seen.has(key)){omitted.push({id:x.id,kind:x.kind,reason:'duplicate'});continue;}seen.add(key);
  if(used+cost>budget){omitted.push({id:x.id,kind:x.kind,reason:x.pinned?'pinned-over-budget: original remains in host input':'budget',cost,score:x.score});continue;}
  selected.push({...x,cost,reason:x.pinned?'current-task-or-constraint':'relevance-recency-provenance'});used+=cost;
 }
 return {selected,omitted,budget,used,unit:'utf8-bytes-upper-bound',memoryDeleted:0};
}
export function appraiseInput(text,{participantIds=[],goals=[],knownEvidence=[]}={}){
 text=String(text);const clauses=text.split(/[。！？!?；;\n]/).map(x=>x.trim()).filter(Boolean);const events=[];
 for(const clause of clauses){
  const quoted=/[“”「」"]|(?:他说|她说|朋友说|台词|歌词|翻译)/.test(clause),hypothetical=/如果|假如|假设|要是|比如|例如/.test(clause),question=/[?？]/.test(text)&&clauses.length===1||/^(?:是否|是不是|难道)/.test(clause);
  const subject=quoted?'other-or-unknown':/^(?:我|今天我|现在我|谢谢你|喜欢你|讨厌你|信任你|好开心|好难过)/.test(clause)?'speaker':/你/.test(clause)?'agent':/我/.test(clause)?'speaker':'other-or-unknown';
  const positive=/开心|高兴|幸福|安心|喜欢你|谢谢你|做得好|成功了|解决了/.test(clause)&&!/不(?:开心|高兴|幸福|安心)|没(?:有)?(?:成功|解决)/.test(clause);
  const negative=/难过|伤心|委屈|焦虑|生气|失望|失败|没解决|做错|讨厌你/.test(clause)&&!/(?:没(?:有)?|不)(?:难过|伤心|委屈|焦虑|生气|失望)/.test(clause);
  const mode=quoted?'reported':hypothetical?'hypothetical':question?'question':/开玩笑|逗你/.test(clause)?'joke':'asserted';
  const related=goals.filter(g=>overlap(clause,g.text)>0.15).map(g=>g.id);
  const surprise=/竟然|居然|没想到|出乎意料/.test(clause),controllable=/可以|能做|打算|计划|准备/.test(clause)?'possible':/控制不了|没办法改变/.test(clause)?'low':'unknown';
  events.push({text:clause.slice(0,260),subject,participantIds:subject==='speaker'?participantIds:[],mode,valence:positive&&!negative?1:negative&&!positive?-1:0,goalIds:related,controllability:controllable,expectation:surprise?'explicit-surprise':'unknown',confidence:mode==='asserted'&&subject!=='other-or-unknown'?0.8:0.35,affectsMood:mode==='asserted'&&subject==='speaker'&&(positive!==negative)});
 }
 return {events,method:'deterministic-clause-appraisal',uncertain:true,evidenceCount:knownEvidence.length};
}
export function evolveAffect(previous,appraisal,{now=Date.now(),participantIds=[],inputId=''}={}){
 const p=previous||{},dt=Math.max(0,now-finite(p.at,now));const decay=(v,halfLife)=>finite(v)*Math.pow(0.5,dt/halfLife);
 let fast=decay(p.fast,15*60000),mood=decay(p.mood,12*3600000);const adaptation={...p.adaptation},relations={...p.relations};
 const applied=p.lastInputId===inputId&&inputId;let impulse=0;
 if(!applied){for(const e of appraisal.events.filter(e=>e.affectsMood)){
  const key=hash(e.subject+'|'+e.text.replace(/\s/g,'')),old=adaptation[key]||{},elapsed=Math.max(0,now-finite(old.at,now));const repetitions=elapsed>6*3600000?0:finite(old.repetitions);
  const weight=1/(1+repetitions);impulse+=e.valence*8*e.confidence*weight;adaptation[key]={at:now,repetitions:repetitions+1};
  if(/喜欢你|谢谢你|讨厌你|信任你/.test(e.text))for(const id of participantIds){const r={...relations[id]};r.affinity=clamp(finite(r.affinity)+e.valence*0.5*weight,-100,100);r.at=now;r.source=inputId;r.simulated=true;relations[id]=r;}
 }
 fast=clamp(fast+impulse,-100,100);mood=clamp(mood+impulse*0.08,-100,100);}
 const combined=fast*0.65+mood*0.35,oldMode=p.mode||'neutral';
 const mode=oldMode==='positive'&&combined>2?'positive':oldMode==='negative'&&combined< -2?'negative':combined>=6?'positive':combined<= -6?'negative':'neutral';
 const retained=Object.fromEntries(Object.entries(adaptation).sort((a,b)=>b[1].at-a[1].at).slice(0,100));
 return {at:now,lastInputId:inputId,fast,mood,mode,relations,adaptation:retained,impulse:applied?0:impulse,simulated:true,source:'bounded-event-appraisal',halfLivesMs:{fast:900000,mood:43200000},doesNotMutateBody:true};
}
export function chooseAction({input='',intent='conversation',evidence=[],goals=[],capabilities=[],strategies={},appraisal={},actionLearning={}}={}){
 const task=intent==='task',recall=/记得|上次|之前|回忆|承诺/.test(input),fresh=/最新|今天.*(?:新闻|天气|价格)|实时|查一下|搜索|检索/.test(input),continuation=/^(?:好的?[，,。\s]*)?(?:继续|接着|按刚才|再试|重试|上面的)/.test(input);
 const missing=/\[(?:PATH|TARGET|待补充)[^\]]*\]|<待填写>|帮我(?:修改|打开|分析|修复)(?:这个|那个|文件|图片)?[。！!\s]*$/.test(input);
 const tools=capabilities.filter(x=>x.available!==false&&x.id),exec=tools.filter(x=>!/(?:^|__)(?:cognition_goal|memory_evidence)$/.test(x.id)),memoryTool=tools.some(x=>/(?:^|__)memory_evidence$/.test(x.id));
 const history=strategies[intent]||{},outcomes=history.outcomes||[],reliability=outcomes.length>=5?outcomes.slice(-10).filter(x=>x.positive).length/Math.min(10,outcomes.length):null;
 const learnedPenalty=reliability===null?0:(1-reliability)*12;
 const candidates=[
  {id:'respond-current',text:'直接回应当前输入',eligible:true,score:task?45:75,reasons:['轻量路径，无额外模型调用'],cost:0},
  {id:'reference-memory',text:'引用已入选的同会话证据回答',eligible:evidence.length>0,score:recall?95:60,reasons:['有来源的相关证据',`命中 ${evidence.length} 条`],cost:1},
  {id:'retrieve',text:'先使用可用检索工具补充证据',eligible:(recall&&memoryTool)||(fresh&&exec.some(x=>/search|web|weather|browse|fetch/i.test(x.id))),score:fresh?105:recall&&!evidence.length?100:50,reasons:['问题需要可检索证据'],cost:3},
  {id:'execute-tool',text:'通过可用工具执行任务，再按验收条件检查',eligible:task&&exec.length>0&&!missing,score:98-learnedPenalty,reasons:['明确任务','宿主提供可用工具'],cost:4},
  {id:'continue-goal',text:'续接现有目标的下一项未完成步骤',eligible:continuation&&goals.length===1,score:112,reasons:['明确续接','唯一未完成目标'],cost:1},
  {id:'clarify',text:'只询问执行所缺的必要条件',eligible:missing||(continuation&&goals.length>1),score:120,reasons:[missing?'当前缺少目标对象':'存在多个待续目标'],cost:1}
 ];
 for(const x of candidates){
  x.score-=x.cost;
  const learned=actionLearning[x.id];
  if(learned&&finite(learned.effectiveSamples,learned.samples)>=5){const adjustment=clamp(finite(learned.policy?.learningAdjustment,(finite(learned.probability,0.5)-0.5)*20),-10,10);x.score+=adjustment;if(learned.policy?.verificationMode==='verify-result'){x.verificationMode='verify-result';x.text+='；优先核对实际结果再下完成结论';}x.learningAdjustment=adjustment;x.reasons.push(`明确反馈 ${learned.samples} 次，后验 ${finite(learned.probability).toFixed(2)}`);}
  if(x.id==='execute-tool'||x.id==='retrieve'){
   const relevant=x.id==='retrieve'?exec.filter(t=>/search|web|weather|browse|fetch/i.test(t.id)):exec;
   const known=relevant.filter(t=>finite(t.reliabilityEffectiveSamples,t.reliabilitySamples)>=5);
   if(known.length&&known.length===relevant.length){const best=Math.max(...known.map(t=>finite(t.reliability,0.5))),penalty=clamp((0.5-best)*20,0,8);x.score-=penalty;x.capabilityPenalty=penalty;if(penalty)x.reasons.push('近期同参与者工具回执较不稳定，优先核验');}
  }
 }
 candidates.sort((a,b)=>Number(b.eligible)-Number(a.eligible)||b.score-a.score);
 return {selected:candidates.find(x=>x.eligible).id,candidates,capabilities:tools.map(x=>x.id),reliability,extraModelCalls:0,method:'evidence-capability-cost-ranking',appraisalConfidence:appraisal.events?.length?Math.max(...appraisal.events.map(e=>e.confidence)):0};
}
export function consolidateKnowledge(memory,goals,episodes,chatKey,now=Date.now()){
 const all=[...(memory?.facts||[]),...(memory?.events||[])],active=all.filter(x=>activeMemory(x,chatKey,now));
 const index={},clusters=new Map();
 for(const x of active){if(!x.id)continue;for(const term of memoryTerms(x.content).slice(0,24)){index[term]||=[];if(index[term].length<30&&!index[term].includes(x.id))index[term].push(x.id);}const key=(x.subjectId||'unknown')+'|'+x.content;const c=clusters.get(key)||{text:x.content,subjectId:x.subjectId,sourceIds:[],sources:[]};c.sourceIds.push(x.id);c.sources.push(x.source||{type:'unknown'});clusters.set(key,c);}
 const byKey=new Map();for(const x of active.filter(x=>x.key&&x.polarity)){const key=(x.subjectId||'unknown')+'|'+x.key;const list=byKey.get(key)||[];list.push(x);byKey.set(key,list);}
 const contradictions=[...byKey].filter(([,a])=>new Set(a.map(x=>x.polarity)).size>1).map(([key,a])=>({key,sourceIds:a.map(x=>x.id),resolution:'unresolved: keep original evidence'}));
 const summaries=[...clusters.values()].slice(-80).map(x=>({...x,sourceIds:[...new Set(x.sourceIds)],kind:'extractive-evidence-summary',generatedAt:now}));
 return {schema:1,at:now,index,indexedRecords:active.length,retainedRecords:all.length,summaries,contradictions,expiredIds:all.filter(x=>Number(x.expiresAt)>0&&Number(x.expiresAt)<=now).map(x=>x.id),pendingCommitments:active.filter(x=>x.kind==='commitment').map(x=>({id:x.id,text:x.content,source:x.source})),openGoalIds:goals.filter(x=>!['verified','cancelled','expired'].includes(x.status)).map(x=>x.id),episodeSources:episodes.slice(-60).map(x=>({turnId:x.turnId,at:x.at})),memoryDeleted:0};
}

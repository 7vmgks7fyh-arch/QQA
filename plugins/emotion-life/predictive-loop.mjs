// Observable forecasts only. Original evidence is retained; decayed weights are derived.
import {createHash} from 'node:crypto';
const finite=(x,d=0)=>Number.isFinite(Number(x))?Number(x):d;
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const digest=x=>createHash('sha256').update(String(x)).digest('hex').slice(0,20);
const idsOf=ids=>[...new Set((ids||[]).map(String).filter(Boolean))].sort();
const scopeOf=ids=>digest(JSON.stringify(idsOf(ids)));
const HALF_LIFE=30*86400000,WINDOW=10;
const decay=(from,to)=>2**(-Math.max(0,to-from)/HALF_LIFE);
export function taskContext({intent='conversation',input='',taskClass}={}){
 if(taskClass)return String(taskClass).slice(0,80);
 if(intent==='support')return 'support';
 if(/创建|修改|写入|保存|文件|报告|代码|修复/.test(input))return 'file-operation';
 if(/搜索|检索|新闻|天气|查一下|实时/.test(input))return 'retrieval';
 return intent;
}
function init(c){c.predictive ||= {schema:2,scopes:{},processedFeedback:[]};const p=c.predictive;p.scopes ||= {};p.ledger ||= {};p.feedbackSeen ||= Object.fromEntries((p.processedFeedback||[]).map(id=>[id,true]));p.schema=2;return p;}
function time(c,now){const p=init(c);if(Number.isFinite(now))p.clock=Math.max(finite(p.clock),now);return finite(p.clock,Date.now());}
function scope(c,ids,context='conversation'){
 const p=init(c),key=scopeOf(ids);p.scopes[key] ||= {tools:{},actions:{},recent:[]};const s=p.scopes[key];s.contexts ||= {};
 // Schema-1 evidence remains in its original bucket; it is not silently assigned to a new task class.
 if(context==='conversation')return s;
 s.contexts[context] ||= {tools:{},actions:{},recent:[]};return s.contexts[context];
}
const prior=()=>({samples:0,positive:0,brierTotal:0,absoluteErrorTotal:0,observations:[],versions:[],policyRevision:0});
function weighted(s,now){
 if(!s)return {n:0,k:0};
 // Migrate once, then maintain the sufficient statistics on every update. Reads are O(1).
 if(!s.aggregate||s.aggregate.samples!==finite(s.samples)){
  let n=0,k=0;
  if(s.legacy){const w=decay(s.legacy.at,now);n=finite(s.legacy.n)*w;k=finite(s.legacy.k)*w;}
  else if(!s.observations?.length&&finite(s.samples)>0){s.legacy={n:finite(s.samples),k:finite(s.positive),at:now,source:'schema-1-aggregate-unknown-timestamps'};n=s.legacy.n;k=s.legacy.k;}
  for(const o of s.observations||[]){const w=decay(o.at,now);n+=w;k+=w*o.actual;}
  s.aggregate={n,k,at:now,samples:finite(s.samples)};
 }
 const w=decay(s.aggregate.at,now);return {n:s.aggregate.n*w,k:s.aggregate.k*w};
}
function estimate(s,now){
 const {n,k}=weighted(s,now),alpha=clamp(k,0,n)+2,beta=Math.max(0,n-k)+2,total=alpha+beta,probability=alpha/total;
 const half=1.96*Math.sqrt(alpha*beta/(total*total*(total+1)));
 return {probability,samples:finite(s?.samples),effectiveSamples:n,interval:[clamp(probability-half),clamp(probability+half)],intervalMethod:'beta-posterior-normal-95-approx-decayed-weight',intervalMeaning:'clipped normal approximation to Beta(2 + decayed positive, 2 + decayed negative); not an exact credible interval',posterior:{alpha,beta},source:'beta-2-2-decayed-observations',policyVersion:s?.policyRevision||0};
}
const defaultPolicy=()=>({verificationMode:'standard',learningAdjustment:0});
function proposedPolicy(e){return {verificationMode:e.probability<0.5?'verify-result':'standard',learningAdjustment:clamp((e.probability-0.5)*20,-10,10)};}
function normalizePolicy(s){if(s?.rollback&&!s.rollback.policy){s.legacyRollback=s.rollback;s.rollback=null;}return s?.policy||defaultPolicy();}
function policyEstimate(s,now){const e=estimate(s,now),policy=normalizePolicy(s);return {...e,learnedProbability:e.probability,policy:{...policy},rollback:s?.rollback||null,rollbackScope:'bounded-behavior-config-only'};}
function update(stats,prediction,positive,now,id){
 stats.observationIds ||= Object.fromEntries((stats.observations||[]).map(o=>[o.id,true]));if(stats.observationIds[id])return null;
 const weightedBefore=weighted(stats,now),p=clamp(finite(prediction,0.5)),actual=positive?1:0;
 stats.observations ||= [];stats.samples=finite(stats.samples)+1;stats.positive=finite(stats.positive)+actual;stats.brierTotal=finite(stats.brierTotal)+(actual-p)**2;stats.absoluteErrorTotal=finite(stats.absoluteErrorTotal)+Math.abs(actual-p);stats.lastProbability=p;stats.lastActual=actual;
 stats.observations.push({id,at:now,actual,prediction:p});stats.observationIds[id]=true;
 stats.aggregate={n:weightedBefore.n+1,k:weightedBefore.k+actual,at:now,samples:stats.samples};
 return {expected:p,observed:actual,error:actual-p,brier:(actual-p)**2,samples:stats.samples,posterior:estimate(stats,now).probability};
}
function versionPolicy(stats,now){
 stats.versions ||= [];normalizePolicy(stats);const n=stats.samples;if(n<WINDOW||n%WINDOW)return null;
 const recent=stats.observations.slice(-WINDOW);if(recent.length<WINDOW)return null;
 const previous=[...stats.versions].reverse().find(v=>v.windowSize>=WINDOW&&v.evidence?.length>=WINDOW&&v.policy),candidate=recent.reduce((s,o)=>s+(o.prediction-o.actual)**2,0)/WINDOW;
 const baseline=previous?recent.reduce((s,o)=>s+(previous.probability-o.actual)**2,0)/WINDOW:null;
 const candidatePolicy=proposedPolicy(estimate(stats,now));let action='checkpoint',next={...candidatePolicy};
 if(previous&&candidate>baseline+0.05){next={...(previous.policy||defaultPolicy())};stats.rollback={version:previous.version,at:now,reason:'ten-observation-brier-regression',candidateBrier:candidate,baselineBrier:baseline,candidatePolicy:{...candidatePolicy},policy:{...next},scope:'bounded-behavior-config-only'};action='rollback';}
 else if(stats.rollback){const frozen=recent.reduce((s,o)=>s+(previous.probability-o.actual)**2,0)/WINDOW;if(candidate+0.05<frozen){stats.rollback=null;action='resume-learning';}else next={...stats.rollback.policy};}
 stats.policy={...next};stats.policyRevision=finite(stats.policyRevision)+1;
 const entry={version:stats.policyRevision,at:now,samples:n,probability:estimate(stats,now).probability,policy:{...next},action,candidateBrier:candidate,baselineBrier:baseline,windowSize:WINDOW,evidence:recent.map(o=>({...o})),rollbackScope:'bounded-behavior-config-only'};stats.versions.push(entry);return entry;
}
const toolKey=x=>x.version||x.configVersion?x.id+'@'+digest(JSON.stringify([x.version||null,x.configVersion||null])):x.id;
export function selfModel(c,{participantIds=[],capabilities=[],intent='conversation',input='',taskClass,now}={}){
 const at=time(c,now),context=taskContext({intent,input,taskClass}),s=scope(c,participantIds,context);
 const tools=capabilities.filter(x=>x?.id&&x.available!==false).map(x=>{const key=toolKey(x),stats=s.tools[key],e=estimate(stats,at);return {id:x.id,key,version:x.version||x.configVersion||null,...e,uncertain:e.effectiveSamples<5||e.interval[1]-e.interval[0]>0.5,latencyMs:stats?.latencySamples?stats.latencyTotal/stats.latencySamples:null};});
 return {scope:scopeOf(participantIds),context,tools,unavailableAreNotInferred:true,uncertainty:'Receipts are not artifact correctness; Beta posterior intervals use a clipped normal approximation, not exact credible intervals.',subjectiveExperience:'not-established'};
}
export function contextualStrategy(c,t){const s=scope(c,t.participantIds,t.prediction?.context||t.selfModel?.context||taskContext(t));return s.strategy ||= {turns:0,delivered:0,errors:0,outcomes:[]};}
export function decisionLearning(c,{participantIds=[],intent='conversation',input='',taskClass,now}={}){
 const at=time(c,now),ids=idsOf(participantIds);if(ids.length!==1)return {};
 const s=scope(c,ids,taskContext({intent,input,taskClass}));return Object.fromEntries(Object.entries(s.actions).map(([id,stats])=>[id,{...policyEstimate(stats,at),outcome:'explicit-user-feedback-only',attribution:'individual-not-consensus',actorId:ids[0]}]));
}
export function predictTurn(c,t,now=Date.now()){
 if(t.prediction)return t.prediction;const at=time(c,now),context=t.selfModel?.context||taskContext(t),learned=decisionLearning(c,{participantIds:t.participantIds,taskClass:context,now:at}),a=learned[t.decision?.selected]||estimate(null,at);
 t.prediction={id:digest(t.id+'|prediction'),at,context,scope:scopeOf(t.participantIds),action:t.decision?.selected||null,feedback:{...a,outcome:'positive-given-explicit-feedback',unknown:a.effectiveSamples<5},tools:(t.selfModel?.tools||[]).map(x=>({...x})),status:'awaiting-host-receipt'};
 init(c).ledger[t.id]={id:t.id,participantIds:t.participantIds,prediction:t.prediction};return t.prediction;
}
export function settlePrediction(c,t,now=Date.now()){
 if(!t.prediction||t.prediction.settledAt)return null;const at=time(c,now),s=scope(c,t.participantIds,t.prediction.context||'conversation'),observations=[];
 for(const [i,receipt] of (t.tools||[]).entries()){
  if(!receipt.name||typeof receipt.ok!=='boolean')continue;
  const forecast=t.prediction.tools.find(x=>x.id===receipt.name),key=forecast?.key||receipt.name,stats=s.tools[key] ||= prior(),error=update(stats,forecast?.probability??0.5,receipt.ok,at,t.id+'|'+(receipt.id||i));if(!error)continue;
  if(Number.isFinite(receipt.durationMs)&&receipt.durationMs>=0){stats.latencyTotal=finite(stats.latencyTotal)+receipt.durationMs;stats.latencySamples=finite(stats.latencySamples)+1;}
  observations.push({tool:receipt.name,callId:receipt.id,...error,source:'host-tool-receipt',at,fulfillment:'not-inferred'});
 }
 const result={turnId:t.id,at,status:t.status,tools:observations,fulfillment:'unverified',source:'host-receipts',missingToolReceipts:!(t.tools||[]).length};t.prediction.settledAt=at;t.prediction.status='host-observed';t.prediction.observation=result;s.recent.push(result);s.recent=s.recent.slice(-40);return result;
}
export function learnFeedback(c,now=Date.now()){
 if(!c.predictive)return [];const p=init(c),at=time(c,now),updates=[];
 for(const feedback of c.feedback||[]){
  if(p.feedbackSeen[feedback.id])continue;
  const t=(c.turns||[]).find(x=>x.id===feedback.actionTurnId)||p.ledger[feedback.actionTurnId],actor=String(feedback.source?.speakerId||'');
  if(t?.prediction&&['positive','negative'].includes(feedback.kind)&&actor&&idsOf(t.participantIds).includes(actor)){
   // A group member trains only that actor's policy; no group reward is manufactured.
   const dimension=feedback.dimension||'outcome',context=t.prediction.context||'conversation',s=scope(c,[actor],context),action=t.prediction.action;
   const actualDimensions=dimension==='mixed'?[...new Set((feedback.attribution?.dimensions||[]).filter(d=>['tone','speed','factuality','execution'].includes(d)))]:[dimension];
   s.dimensions ||= {};
   for(const actualDimension of actualDimensions){const dimensionKey=action+'|'+actualDimension+'|'+(feedback.stepId||'whole');
    const d=s.dimensions[dimensionKey] ||= prior(),dimensionUpdate=update(d,t.prediction.feedback.probability,feedback.kind==='positive',at,feedback.id);
    if(dimensionUpdate&&['tone','speed','factuality','execution'].includes(actualDimension)){s.expressionDimensions ||= {};const state=s.expressionDimensions[actualDimension] ||= {negativeStreak:0};state.negativeStreak=feedback.kind==='negative'?state.negativeStreak+1:0;state.lastAt=at;state.feedbackId=feedback.id;}
   }
   if(action&&dimension==='outcome'&&!feedback.stepId){const stats=s.actions[action] ||= prior(),error=update(stats,t.prediction.feedback.probability,feedback.kind==='positive',at,feedback.id);if(error){const policy=versionPolicy(stats,at),item={turnId:t.id,goalId:feedback.goalId,feedbackId:feedback.id,actorId:actor,attribution:'individual-not-consensus',action,context,dimension,...error,policy,source:'explicit-user-feedback',at};s.recent.push(item);s.recent=s.recent.slice(-40);updates.push(item);}}
  }
  p.feedbackSeen[feedback.id]=true;
 }
 p.processedFeedback=Object.keys(p.feedbackSeen).slice(-400);return updates;
}
const EXPRESSION={tone:'语气简洁平实，避免夸张和拟人化承诺。',speed:'先给关键结果和真实进度，减少铺垫，勿省略必要核验。',factuality:'先核对证据，区分事实、推测与未知，勿编造结论。',execution:'需要工具的任务先实际执行并核对回执，勿用口头承诺代替工具操作。'};
export function learnedExpression(c,{participantIds=[],taskClass,intent='conversation',input='',now}={}){
 time(c,now);const ids=idsOf(participantIds);if(ids.length!==1)return '';
 const s=scope(c,ids,taskContext({taskClass,intent,input}));return Object.keys(EXPRESSION).filter(d=>finite(s.expressionDimensions?.[d]?.negativeStreak)>=2).map(d=>EXPRESSION[d]).join('');
}
// archive(kind,id,value) is synchronous: return false or throw to retain that evidence.
// Only observations are compacted here; callers own ledger/version retention and archives.
export function compactPredictive(c,archive,now,limit=200){
 const at=time(c,now);if(typeof archive!=='function')return {archived:0,retained:0,errors:[],skipped:'archive-callback-required'};
 const keep=Math.max(WINDOW,Math.floor(finite(limit,200))),result={archived:0,retained:0,errors:[]};
 for(const [scopeId,root] of Object.entries(init(c).scopes))for(const [context,s] of [['conversation',root],...Object.entries(root.contexts||{})])for(const kind of ['tools','actions','dimensions'])for(const [key,stats] of Object.entries(s[kind]||{})){
  const observations=stats.observations||[];if(observations.length<=keep){result.retained+=observations.length;continue;}
  weighted(stats,at);const excess=observations.length-keep,remaining=[];let legacyN=finite(stats.legacy?.n)*decay(stats.legacy?.at??at,at),legacyK=finite(stats.legacy?.k)*decay(stats.legacy?.at??at,at),moved=0;
  for(let i=0;i<excess;i++){
   const o=observations[i],id=[scopeId,context,kind,key,o.id].map(encodeURIComponent).join('/');
   try{const accepted=archive('predictive-observation',id,structuredClone(o));if(accepted&&typeof accepted.then==='function'){accepted.catch?.(()=>{});throw new TypeError('archive callback must be synchronous');}if(accepted===false){remaining.push(o);continue;}const w=decay(o.at,at);legacyN+=w;legacyK+=w*o.actual;moved++;}
   catch(error){remaining.push(o);result.errors.push({id,message:String(error?.message||error)});}
  }
  if(moved){stats.legacy={n:legacyN,k:legacyK,at,source:'archived-observations-and-preserved-legacy'};stats.observations=remaining.concat(observations.slice(excess));result.archived+=moved;}
  result.retained+=stats.observations.length;
 }
 return result;
}
export function predictiveSummary(c,{participantIds=[],intent='conversation',input='',taskClass,now}={}){
 const at=time(c,now),context=taskContext({intent,input,taskClass}),s=scope(c,participantIds,context),metrics=stats=>({...policyEstimate(stats,at),positive:stats.positive,brierMean:stats.samples?stats.brierTotal/stats.samples:null,meanAbsoluteError:stats.samples?stats.absoluteErrorTotal/stats.samples:null,versions:stats.versions||[]});
 return {schema:2,scope:scopeOf(participantIds),context,tools:Object.fromEntries(Object.entries(s.tools).map(([k,v])=>[k,metrics(v)])),actions:Object.fromEntries(Object.entries(s.actions).map(([k,v])=>[k,metrics(v)])),dimensions:Object.fromEntries(Object.entries(s.dimensions||{}).map(([k,v])=>[k,metrics(v)])),recent:s.recent.slice(-5),learningFrom:'host-receipts-and-explicit-feedback',groupLearning:'individual-not-consensus; no automatic group reward',memoryDeleted:0,subjectiveExperience:'not-established'};
}

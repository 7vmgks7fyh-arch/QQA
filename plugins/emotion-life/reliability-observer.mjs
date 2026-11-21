import {createHash} from 'node:crypto';
import {explicitRepeat} from './feedback-signals.mjs';
const digest=v=>createHash('sha256').update(String(v)).digest('hex').slice(0,20);
const normalize=v=>{if(Array.isArray(v))return v.map(normalize);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,normalize(v[k])]));return v;};
const sameOwners=(a=[],b=[])=>a.length===b.length&&a.every(x=>b.includes(x));
export function operationIdentity(ctx){let args;try{args=JSON.parse(ctx.argsRaw||'{}');}catch{return null;}return digest(String(ctx.toolName)+'|'+JSON.stringify(normalize(args)));}
export function operationEffect(ctx,t){const cap=(t.capabilities||[]).find(x=>x.id===ctx.toolName);if(ctx.readOnly===true||cap?.readOnly===true)return 'read-only';if(ctx.readOnly===false||cap?.readOnly===false)return 'side-effect';const id=String(ctx.toolName||'').split('__').at(-1);return /^(web_search|web_fetch|read_file|list_files|search_files|memory_evidence_query|cognition_workspace)$/.test(id)?'read-only':'unknown';}
export function beforeOperation(c,t,ctx,now){
 const fingerprint=operationIdentity(ctx);if(!fingerprint)return {block:true,reason:'工具参数须为有效JSON，尚未执行。'};
 const effect=operationEffect(ctx,t);if(effect==='read-only')return {ok:true,readOnly:true};
 c.operations ||= [];const repeat=explicitRepeat(t.input);
 const unresolved=c.operations.find(o=>o.effect!=='read-only'&&o.fingerprint===fingerprint&&sameOwners(o.participantIds,t.participantIds)&&(o.status==='pending'||o.status==='uncertain'||(o.status==='reconciled'&&o.resolution!=='user-confirmed-not-executed'&&!repeat)));
 if(unresolved)return {block:true,reason:unresolved.status==='pending'?'相同动作正在执行，等待原调用回执。':'上次相同动作结果待核对；先通过 cognition_goal reconcile 核对；已完成的动作仅按明确重做请求再次执行。',operationId:unresolved.id,notExecuted:true};
 const id=String(ctx.callId||digest(t.id+'|'+fingerprint)),old=c.operations.find(o=>o.id===id&&o.turnId===t.id);if(old)return {block:true,reason:'同一调用已有预记账或回执，请复用原结果。',operationId:id,notExecuted:true};
 let parsed={};try{parsed=JSON.parse(ctx.argsRaw||'{}');}catch{}const strings=[];function collect(v,depth=0){if(depth>5||strings.length>=30)return;if(typeof v==='string'&&/^(?:[a-zA-Z]:[\\/]|\/)/.test(v))strings.push(v);else if(v&&typeof v==='object')for(const x of Object.values(v))collect(x,depth+1);}collect(parsed);c.operations.push({id,turnId:t.id,name:ctx.toolName,effect,fingerprint,targetPaths:[...new Set(strings)],participantIds:t.participantIds,at:now,status:'pending',goalId:t.goalId||null});return {ok:true,operationId:id};
}
export function observeOperation(c,t,ctx,now){if(ctx.blocked)return null;const op=c.operations?.find(o=>o.id===ctx.callId&&o.turnId===t.id);if(op){op.status=ctx.notExecuted?'not-executed':'observed';op.ok=ctx.ok;op.observedAt=now;}return op;}
export function interruptOperations(c,t,now){for(const op of c.operations||[])if(op.turnId===t.id){if(op.status==='pending'){op.status='uncertain';op.interruptedAt=now;}else if(op.status==='observed'&&op.ok===true){op.status='reconciled';op.resolution='recorded-receipt-before-interruption';op.reconciledAt=now;}}return (c.operations||[]).filter(o=>o.turnId===t.id&&o.status==='uncertain');}
export function recordOperationalMetrics(c,t){
 c.operational ||= {schema:2,turns:0,errors:0,aborted:0,toolFailures:0,duplicateReplies:0,durations:[],samples:[]};const m=c.operational;m.schema=2;
 if(t.operationalRecorded)return;t.operationalRecorded=true;m.turns++;m.errors+=Number(t.status==='error');m.aborted+=Number(t.status==='aborted');m.toolFailures+=(t.tools||[]).filter(x=>!x.ok&&!x.blocked).length;
 const hash=t.result?.replyDigest||digest(JSON.stringify(t.result?.preview||[]));const duplicate=(c.turns||[]).some(x=>x!==t&&x.result?.preview?.length&&(x.result.replyDigest||digest(JSON.stringify(x.result.preview)))===hash&&t.at-x.at>=0&&t.at-x.at<300000&&sameOwners(x.participantIds,t.participantIds));
 m.duplicateReplies+=Number(duplicate&&!!t.result?.preview?.length&&!explicitRepeat(t.input));const duration=Math.max(0,(t.endedAt||t.at)-t.at);m.durations.push(duration);m.durations=m.durations.slice(-200);
 m.samples.push({turn:digest(t.id),task:t.selfModel?.context||t.intent,status:t.status,durationMs:duration,tools:t.tools?.length||0,duplicateReplyCandidate:duplicate&&!explicitRepeat(t.input),evidenceCount:t.evidence?.length||0});m.samples=m.samples.slice(-200);
 // Backward-compatible hot dedup set is bounded by retained turn history.
 if(m.settled)m.settled=Object.fromEntries((c.turns||[]).filter(x=>x.operationalRecorded).map(x=>[x.id,true]));
}
export function operationalSummary(c){const m=c.operational||{},durations=(m.durations||[]).slice().sort((a,b)=>a-b);return {schema:2,turns:m.turns||0,errors:m.errors||0,aborted:m.aborted||0,toolFailures:m.toolFailures||0,duplicateReplies:m.duplicateReplies||0,duplicateMetric:'exact-reply-candidates-not-confirmed-errors',feedbackAttributionErrors:null,feedbackAttributionCoverage:'not-measured',feedbackRejected:m.feedbackRejected||0,durationP95Ms:durations.length?durations[Math.min(durations.length-1,Math.ceil(durations.length*0.95)-1)]:null,uncertainOperations:(c.operations||[]).filter(x=>x.status==='uncertain').map(({id,name,goalId})=>({id,name,goalId})),memoryAccuracy:'requires-labelled-replay',liveQQCoverage:'not-certified-by-offline-tests',samples:m.samples||[]};}

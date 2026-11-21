// Goal decomposition is a plan. Only host tool receipts or explicit user feedback verify outcomes.
import {createHash} from 'node:crypto';
const digest=s=>createHash('sha256').update(String(s)).digest('hex').slice(0,20);
const terminal=new Set(['verified','cancelled','expired']);
// Existence/size and legacy key-presence receipts cannot establish fulfillment.
const weakKinds=new Set(['file-exists','file-size']);
function checkStrength(check){
 if(weakKinds.has(check.kind)||check.strength==='weak')return 'weak';
 if(check.kind==='schema-validation')return check.strength==='strong'?'strong':'weak';
 return ['test-exit-code','artifact-check','json-values'].includes(check.kind)?'strong':'weak';
}
export function ensureGoalPlan(g){
 if(!g)return g;
 g.acceptance ||= [];g.checks ||= [];
 if(Array.isArray(g.steps)&&g.steps.length)return g;
 const parts=String(g.text||'').split(/然后|接着|并且|随后|之后|[；;\n]/).map(x=>x.trim()).filter(Boolean).slice(0,10);
 const meaningful=parts.length>1?parts:['明确输入与验收条件',g.text||'执行当前请求','核验实际结果'];
 g.steps=meaningful.map((text,i)=>({id:g.id+':'+(i+1),text,parentId:g.id,dependsOn:i?[g.id+':'+i]:[],status:i?'pending':'active',proposal:true,confirmation:'unconfirmed',source:{type:'derived-plan',goalId:g.id,status:'proposed'}}));
 g.planStatus='proposed';g.planConfirmation='unconfirmed';
 g.acceptance ||= [];g.checks ||= [];g.nextStepId=g.steps.find(s=>s.status!=='verified')?.id||null;return g;
}
export function updateGoalPlan(c,args,ctx,turn,now=Date.now()){
 const g=c.goals.find(g=>g.id===args.goalId);if(!g)return {ok:false,error:'goal id not found'};
 const participants=g.source?.participantIds||[],actors=(ctx.triggerEntries||[]).filter(e=>!e.self).map(e=>String(e.senderId||''));if(ctx.userId)actors.push(String(ctx.userId));if(!actors.length)actors.push(...(turn?.participantIds||[]));
 if(participants.length&&!actors.some(id=>participants.includes(id)))return {ok:false,error:'goal participants do not match'};
 ensureGoalPlan(g);
 if(args.action==='plan'){
  if(terminal.has(g.status))return {ok:false,error:'goal already terminal'};
  const steps=args.steps;if(!Array.isArray(steps)||!steps.length||steps.length>12)return {ok:false,error:'steps must contain 1 to 12 items'};
  if(steps.some(s=>!s||typeof s!=='object'||typeof s.id!=='string'||!s.id||s.id.length>100||typeof s.text!=='string'||!s.text.trim()||s.text.length>260||(s.dependsOn!==undefined&&(!Array.isArray(s.dependsOn)||s.dependsOn.some(x=>typeof x!=='string')))))return {ok:false,error:'bounded step ids, text and dependency arrays required'};
  const ids=new Set(steps.map(s=>s.id));if(ids.size!==steps.length)return {ok:false,error:'step ids and bounded text required'};
  const visited=new Set(),visiting=new Set();function visit(id){if(visiting.has(id))return false;if(visited.has(id))return true;visiting.add(id);const s=steps.find(x=>x.id===id);for(const d of s.dependsOn||[])if(!ids.has(d)||!visit(d))return false;visiting.delete(id);visited.add(id);return true;}
  if(!steps.every(s=>visit(s.id)))return {ok:false,error:'dependency graph must be acyclic and use known ids'};
  g.steps=steps.map(s=>({id:s.id,text:s.text,parentId:g.id,dependsOn:s.dependsOn||[],status:'pending',proposal:true,confirmation:'unconfirmed',source:{type:'model-proposed-plan',turnId:turn?.id,status:'proposed'}}));
   g.planStatus='proposed';g.planConfirmation='unconfirmed';
  g.planRevision=(g.planRevision||0)+1;g.planUpdatedAt=now;g.objectiveStatus='unverified';g.acceptanceStrength='weak';g.acceptancePending=null;g.acceptance=[];g.feedbackNeedsAttribution=false;g.nextStepId=g.steps.find(s=>!s.dependsOn.length)?.id||null;g.updatedAt=now;return {ok:true,goal:g,proposal:true};
 }
 const step=g.steps.find(s=>s.id===args.stepId);if(!step)return {ok:false,error:'step id not found'};
 if(args.action==='wait'){
  if(terminal.has(g.status))return {ok:false,error:'goal already terminal'};
  if(!['waiting_input','waiting_result'].includes(args.status))return {ok:false,error:'status must be waiting_input or waiting_result'};
  step.status=args.status;g.status=args.status;g.updatedAt=now;return {ok:true,goal:g};
 }
 if(args.action!=='check')return {ok:false,error:'unknown goal planning action'};
 if(terminal.has(g.status))return {ok:false,error:'goal already terminal'};
 if(step.dependsOn.some(id=>g.steps.find(s=>s.id===id)?.status!=='verified'))return {ok:false,error:'dependencies have not passed verification'};
 if(g.feedbackNeedsAttribution)return {ok:false,error:'attribute rejected content to a step or revise the plan before rechecking'};
  const receipt=turn?.tools?.find(x=>x.id&&x.id===args.callId);if(!receipt||!receipt.checks?.length)return {ok:false,error:'callId must identify a host tool receipt with objective checks in this turn'};
 const checks=receipt.checks.filter(x=>x.scope==='step'&&x.goalId===g.id&&x.stepId===step.id&&typeof x.passed==='boolean');
 if(!checks.length)return {ok:false,error:'host checks do not identify this goal and step'};
 if(g.planUpdatedAt&&Number(receipt.at||0)<g.planUpdatedAt)return {ok:false,error:'receipt predates current plan'};
 const check={id:digest(g.id+'|'+(g.planRevision||0)+'|'+step.id+'|'+receipt.id),at:now,callId:receipt.id,tool:receipt.name,passed:receipt.ok&&checks.every(x=>x.passed),strength:checks.some(x=>x.passed&&checkStrength(x)==='strong')?'strong':'weak',criteria:checks,source:'host-tool-objective-check'};
 const previous=g.checks.find(x=>x.id===check.id);if(previous)return {ok:true,duplicate:true,goal:g};
 g.checks.push(check);step.status=check.passed?'verified':'pending';step.checkId=check.id;g.updatedAt=now;
 g.nextStepId=g.steps.find(s=>s.status!=='verified'&&s.dependsOn.every(id=>g.steps.find(x=>x.id===id)?.status==='verified'))?.id||null;
 const allPassed=g.steps.every(s=>s.status==='verified');
 const strongPassed=allPassed&&g.steps.some(s=>g.checks.some(x=>x.id===s.checkId&&x.passed&&x.strength==='strong'));
 g.objectiveStatus=strongPassed?'passed':'partial';g.acceptanceStrength=strongPassed?'strong':'weak';
 const f=g.lastFeedback,negative=f?.kind==='negative'&&(!f.dimension||f.dimension==='outcome'||['factuality','execution'].includes(f.dimension)||(f.attribution?.dimensions||[]).some(d=>['factuality','execution'].includes(d)));g.disagreement=strongPassed&&negative?{objective:'passed',user:'negative',at:now}:null;
 g.status=strongPassed&&!negative?'verified':negative?'pending':allPassed?'waiting_input':'active';
 g.fulfillment=strongPassed&&!negative?'objective-checks-passed':negative?'user-rejected':'unverified';
 g.acceptancePending=allPassed&&!strongPassed?'user-confirmation-or-strong-content-structure-check':null;
 return {ok:true,goal:g,check};
}
export function extractObjectiveChecks(result){
 // Arbitrary prose, JSON from model tools and generic isError=false are NOT verification.
 const checks=result?.verification?.checks;if(!Array.isArray(checks))return [];
 return checks.filter(x=>x&&x.scope==='step'&&typeof x.goalId==='string'&&typeof x.stepId==='string'&&typeof x.passed==='boolean'&&['file-exists','test-exit-code','schema-validation','artifact-check','json-values','file-size'].includes(x.kind)).slice(0,20).map(x=>({scope:'step',goalId:x.goalId.slice(0,100),stepId:x.stepId.slice(0,100),kind:x.kind,passed:x.passed,detail:String(x.detail||'').slice(0,240),strength:checkStrength(x),coverage:String(x.coverage||'only-the-specified-predicate').slice(0,240)}));
}

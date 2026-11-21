import {randomUUID,createHash} from 'node:crypto';
import {feedbackAttribution} from './feedback-attribution.mjs';
import {feedbackSignal} from './feedback-signals.mjs';
import {contextualStrategy} from './predictive-loop.mjs';
export const OPEN_GOAL_STATES=['pending','active','waiting_input','waiting_result','awaiting_feedback'];
const closed=['verified','cancelled','expired'];
const digest=s=>createHash('sha256').update(s).digest('hex').slice(0,20);
export function normalizeGoals(c,now=Date.now()) {
  c.goals ||= [];c.feedback ||= [];c.strategies ||= {};
  for(const g of c.goals) {
    if(g.status==='replied')g.status='awaiting_feedback';
    if(![...OPEN_GOAL_STATES,...closed].includes(g.status))g.status='pending';
    g.fulfillment ||= 'unverified';g.source ||= {type:'legacy-goal',turnId:g.turnId};
    if(OPEN_GOAL_STATES.includes(g.status)&&Number(g.expiresAt)>0&&Number(g.expiresAt)<=now){g.status='expired';g.updatedAt=now;}
  }
}
export const openGoals=c=>(c.goals||[]).filter(g=>OPEN_GOAL_STATES.includes(g.status));
export function chooseGoal(c,t,now=Date.now()) {
  normalizeGoals(c,now);
  const current=c.goals.find(g=>g.turnId===t.id||g.lastTurnId===t.id);if(current)return current;
  const ids=new Set(t.participantIds||[]);const open=openGoals(c).filter(g=>!(g.source?.participantIds||[]).length||(g.source.participantIds||[]).some(id=>ids.has(id))), continuation=/^(?:好[的啊]?[,，。\s]*)?(?:继续|接着|按刚才|上面的|刚才的|再试一次|重试|接下来做)/.test(t.input);
  let g=continuation&&open.length===1?open[0]:null;
  if(!g&&!['task','question'].includes(t.intent))return null;
  if(!g){g={id:randomUUID(),turnId:t.id,text:String(t.input).slice(0,180),artifactSource:String(t.input).slice(0,700),policy:t.intent,at:now,source:{type:'current-input',turnId:t.id,participantIds:t.participantIds},status:'pending',fulfillment:'unverified'};c.goals.push(g);}
  g.lastTurnId=t.id;g.status='active';g.updatedAt=now;
  // Keep open work when trimming; archive bounded terminal goal summaries first.
  const terminal=c.goals.filter(x=>closed.includes(x.status));
  if(terminal.length>50&&typeof c.archiveEvidence==='function'){const remove=new Set();for(const g of terminal.slice(0,terminal.length-50))if(c.archiveEvidence('goal',g.id,g))remove.add(g.id);c.goals=c.goals.filter(x=>!remove.has(x.id));}
  return g;
}
const signal=feedbackSignal;
export function applyGoalFeedback(c,{goalId,quote,stepId,actionTurnId,ctx,now=Date.now()}) {
  normalizeGoals(c,now);const g=c.goals.find(x=>x.id===goalId);if(!g)return {ok:false,error:'goal id not found'};
  quote=String(quote||'').trim();const entries=(ctx.triggerEntries||[]).filter(e=>!e?.self);
  const e=entries.find(e=>quote.length>=2&&String(e.text||e.rawText||'').includes(quote));
  const kind=signal(quote);
  if(!e||!kind||signal(String(e.text||e.rawText||''))!==kind)return {ok:false,error:'cite explicit positive, negative or cancellation feedback from current user input'};
  const actor=String(e.senderId||ctx.userId||'');
  const owners=g.source?.participantIds||[];
  if(owners.length&&(!actor||!owners.includes(actor)))return {ok:false,error:'feedback speaker does not match goal participants'};
  const sourceId=String(e.messageId||e.message_id||e.id||ctx.sessionId||ctx.session?.id||'');
  if(!sourceId)return {ok:false,error:'feedback requires a message or session identity'};
  const attribution=feedbackAttribution(quote,g,{stepId});if(!attribution.ok)return attribution;
  const originId=actionTurnId||g.lastTurnId||g.turnId;const originRecord=(c.turns||[]).find(t=>t.id===originId)||c.predictive?.ledger?.[originId]||c.readArchived?.('prediction',originId);if(originRecord&&c.predictive&&!c.predictive.ledger[originId])c.predictive.ledger[originId]=originRecord;
  if(actionTurnId&&(!originRecord||!(originRecord.goalId===g.id||originId===g.turnId||originId===g.lastTurnId)))return {ok:false,error:'feedback turn must belong to this goal'};
  const id=digest(g.id+'|'+sourceId+'|'+kind+'|'+attribution.dimension+'|'+(attribution.stepId||''));
  if(c.feedback.some(x=>x.id===id)||c.readArchived?.('feedback-seen',id))return {ok:true,duplicate:true,goalId:g.id,status:g.status};
  const item={id,goalId:g.id,actionTurnId:originId,kind,dimension:attribution.dimension,stepId:attribution.stepId,attribution,quote:quote.slice(0,260),at:now,source:{type:'explicit-user-feedback',messageId:sourceId,speakerId:actor,turnId:String(ctx.sessionId||ctx.session?.id||'')}};
  c.feedback.push(item);
  if(!attribution.wholeOutcome&&kind!=='cancelled'){
    g.feedbackDimensions ||= [];g.feedbackDimensions.push(item);
    if(kind==='negative'){
      const resultProblem=attribution.dimensions.some(d=>['factuality','execution'].includes(d))||attribution.dimension==='outcome';
      if(attribution.stepId&&resultProblem){const impacted=new Set([attribution.stepId]);let changed=true;while(changed){changed=false;for(const s of g.steps||[])if(!impacted.has(s.id)&&(s.dependsOn||[]).some(id=>impacted.has(id))){impacted.add(s.id);changed=true;}}for(const s of g.steps||[])if(impacted.has(s.id)){s.status='pending';delete s.checkId;}g.nextStepId=attribution.stepId;}
      if(resultProblem&&!attribution.stepId){for(const s of g.steps||[])if(s.status==='verified')s.status='needs_review';g.nextStepId=null;g.feedbackNeedsAttribution=true;}
      if(resultProblem){g.objectiveStatus='needs_review';g.fulfillment='partially-rejected';g.disagreement={objective:'requires-recheck',user:'negative',at:now};}
      // Style complaints request a revision, but do not invalidate verified artifact checks.
      g.status='pending';g.revisionRequested={dimension:attribution.dimension,stepId:attribution.stepId,at:now};g.lastFeedback=item;g.updatedAt=now;
    }
    return {ok:true,goalId:g.id,status:g.status,feedback:item,attribution,learning:{dimension:attribution.dimension,wholeActionUpdated:false}};
  }
  g.disagreement=kind==='negative'&&g.objectiveStatus==='passed'?{objective:'passed',user:'negative',at:now}:null;
  if(kind==='negative'&&Array.isArray(g.steps)){for(const step of g.steps)if(step.status==='verified')step.status='pending';g.nextStepId=g.steps[0]?.id||null;}
  g.status=kind==='positive'?'verified':kind==='cancelled'?'cancelled':'pending';
  g.fulfillment=kind==='positive'?'user-confirmed':kind==='negative'?'user-rejected':'cancelled';g.updatedAt=now;g.lastFeedback=item;
  const origin=(c.turns||[]).find(t=>t.id===g.lastTurnId)||(c.turns||[]).find(t=>t.id===g.turnId);
  const intent=origin?.intent||g.policy||'task',s=c.strategies[intent]||={turns:0,delivered:0,errors:0};
  s.outcomes ||= [];if(kind!=='cancelled')s.outcomes.push({id,goalId:g.id,positive:kind==='positive',at:now});s.outcomes=s.outcomes.slice(-30);
  const recent=s.outcomes.slice(-10),positive=recent.filter(x=>x.positive).length;
  if(recent.length>=10&&!s.adaptation&&positive<=4){s.adaptation={policy:'verify-before-concluding',since:now,sampleSize:10,positive,previousPolicy:'default'};s.adaptationHistory=(s.adaptationHistory||[]).concat({at:now,action:'enable',positive,samples:10}).slice(-20);}
  else if(s.adaptation&&s.outcomes.filter(x=>x.at>s.adaptation.since).length>=10&&positive>=8){s.adaptationHistory=(s.adaptationHistory||[]).concat({at:now,action:'rollback',positive,samples:10}).slice(-20);s.adaptation=null;}
  if(originRecord?.prediction){const local=contextualStrategy(c,{...originRecord,participantIds:[actor]});local.outcomes ||= [];if(kind!=='cancelled')local.outcomes.push({id,goalId:g.id,positive:kind==='positive',at:now});local.outcomes=local.outcomes.slice(-30);const r=local.outcomes.slice(-10),p=r.filter(x=>x.positive).length;if(r.length===10){if(p<=4&&!local.adaptation)local.adaptation={policy:'verify-before-concluding',since:now,sampleSize:10,positive:p};else if(p>=8&&local.adaptation&&local.outcomes.filter(x=>x.at>local.adaptation.since).length>=10)local.adaptation=null;}}
  return {ok:true,goalId:g.id,status:g.status,fulfillment:g.fulfillment,feedback:item,learning:{samples:s.outcomes.length,positive:s.outcomes.filter(x=>x.positive).length,adaptation:s.adaptation||null}};
}
export function autoGoalFeedback(c,ctx,now=Date.now()) {
  normalizeGoals(c,now);
  const entries=(ctx.triggerEntries||[]).filter(e=>!e?.self), text=entries.map(e=>e.text||e.rawText||'').join(' ').trim();
  // Only standalone feedback on one recent goal is automatic; ambiguous references use the explicit tool.
  if(text.length>45||!signal(text)||/帮我|请你|创建|修复|修改|下一个|另外|但是|不过/.test(text))return null;
  const actors=entries.map(e=>String(e.senderId||ctx.userId||''));
  const recent=c.goals.filter(g=>['awaiting_feedback','verified','waiting_input'].includes(g.status)&&now-Number(g.updatedAt||g.at)<86400000&&(!(g.source?.participantIds||[]).length||g.source.participantIds.some(id=>actors.includes(id))));
  if(recent.length!==1)return null;
  return applyGoalFeedback(c,{goalId:recent[0].id,quote:text,ctx,now});
}

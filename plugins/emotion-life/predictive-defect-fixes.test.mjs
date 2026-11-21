import test from 'node:test';
import assert from 'node:assert/strict';
import {selfModel,decisionLearning,predictTurn,settlePrediction,learnFeedback,predictiveSummary,contextualStrategy,learnedExpression,compactPredictive} from './predictive-loop.mjs';
const DAY=86400000;
const turn=(id,participantIds=['alice'],taskClass='conversation')=>({id,participantIds,taskClass,decision:{selected:'execute-tool'},selfModel:{tools:[]},tools:[],status:'done'});
function feedback(c,id,{actor='alice',ids=['alice'],kind='negative',dimension='outcome',taskClass='conversation',probability,now=1000}={}){
 c.turns ||= [];c.feedback ||= [];const t=turn(id,ids,taskClass);c.turns.push(t);predictTurn(c,t,now);if(probability!==undefined)t.prediction.feedback.probability=probability;
 c.feedback.push({id:'f-'+id,actionTurnId:id,kind,dimension,source:{speakerId:actor}});return learnFeedback(c,now);
}
const summary=(c,now=1000)=>predictiveSummary(c,{participantIds:['alice'],now}).actions['execute-tool'];
const toolStats=c=>Object.values(c.predictive.scopes)[0].tools.write_file;
function receipts(count=1){const c={};for(let i=0;i<count;i++){const t=turn('tool-'+i);t.selfModel=selfModel(c,{participantIds:['alice'],capabilities:[{id:'write_file'}],now:1000});predictTurn(c,t,1000);t.tools=[{id:'receipt-'+i,name:'write_file',ok:i%2===0}];settlePrediction(c,t,1000);}return c;}

test('probability and approximate interval use exactly the same Beta posterior',()=>{
 const c={};feedback(c,'negative');const e=summary(c),alpha=2,beta=3,p=alpha/(alpha+beta),half=1.96*Math.sqrt(alpha*beta/((alpha+beta)**2*(alpha+beta+1)));
 assert.deepEqual(e.posterior,{alpha,beta});assert.equal(e.probability,p);assert.deepEqual(e.interval,[Math.max(0,p-half),Math.min(1,p+half)]);assert.match(e.intervalMethod,/beta-posterior.*approx/);assert.match(e.intervalMeaning,/not an exact credible interval/);
 const unknown=selfModel({}, {participantIds:['alice'],capabilities:[{id:'write_file'}],now:1000}).tools[0];assert.deepEqual(unknown.posterior,{alpha:2,beta:2});assert.ok(unknown.interval[0]<0.5&&unknown.interval[1]>0.5);
});
test('checkpoints require ten observations, preserve evidence, and return bounded behavior policy',()=>{
 const c={};for(let i=0;i<9;i++)feedback(c,'window-'+i,{now:1000});assert.equal(summary(c).versions.length,0);assert.deepEqual(decisionLearning(c,{participantIds:['alice'],now:1000})['execute-tool'].policy,{verificationMode:'standard',learningAdjustment:0});
 feedback(c,'window-9');const e=summary(c);assert.equal(e.versions.length,1);assert.equal(e.versions[0].windowSize,10);assert.equal(e.versions[0].evidence.length,10);assert.equal(e.versions[0].samples,10);assert.equal(e.policy.verificationMode,'verify-result');assert.ok(e.policy.learningAdjustment>=-10&&e.policy.learningAdjustment<=10);assert.ok(e.policy.learningAdjustment<0);
});
test('rollback restores actual bounded configuration without freezing or mislabelling the posterior',()=>{
 const c={};for(let i=0;i<10;i++)feedback(c,'good-'+i,{kind:'positive'});const saved={...summary(c).policy};
 for(let i=0;i<10;i++)feedback(c,'regression-'+i,{probability:1});
 const e=summary(c);assert.equal(e.versions.length,2);assert.equal(e.versions.at(-1).action,'rollback');assert.deepEqual(e.policy,saved);assert.deepEqual(e.rollback.policy,saved);assert.equal(e.rollback.scope,'bounded-behavior-config-only');assert.equal(e.probability,0.5);assert.notEqual(e.probability,e.versions[0].probability);assert.equal(e.learnedProbability,e.probability);assert.equal(e.interval[0]+e.interval[1],1);assert.equal(e.versions.at(-1).evidence.length,10);
});
test('old probability-only rollback is retained as evidence rather than exposed as restored behavior',()=>{
 const c={};feedback(c,'legacy-seed');const stats=Object.values(c.predictive.scopes)[0].actions['execute-tool'];stats.rollback={version:1,probability:0.9,reason:'five-observation-brier-regression'};stats.versions=[{version:1,samples:5,probability:0.9,action:'checkpoint'}];stats.policyRevision=1;
 const e=summary(c);assert.equal(e.rollback,null);assert.equal(e.probability,0.4);assert.equal(stats.legacyRollback.probability,0.9);assert.deepEqual(e.policy,{verificationMode:'standard',learningAdjustment:0});
 for(let i=1;i<10;i++)feedback(c,'legacy-more-'+i,{probability:1});assert.equal(summary(c).versions.at(-1).action,'checkpoint');assert.equal(summary(c).versions.at(-1).evidence.length,10);
});
test('group feedback trains its speaker only and never produces a pooled group reward',()=>{
 const c={};for(let i=0;i<10;i++)feedback(c,'group-'+i,{ids:['alice','bob'],kind:'positive'});
 const alice=decisionLearning(c,{participantIds:['alice'],now:1000})['execute-tool'];assert.equal(alice.samples,10);assert.equal(alice.actorId,'alice');assert.equal(alice.attribution,'individual-not-consensus');assert.deepEqual(decisionLearning(c,{participantIds:['bob'],now:1000}),{});assert.deepEqual(decisionLearning(c,{participantIds:['alice','bob'],now:1000}),{});assert.deepEqual(predictiveSummary(c,{participantIds:['alice','bob'],now:1000}).actions,{});
 feedback(c,'bob-group',{ids:['alice','bob'],actor:'bob'});assert.equal(decisionLearning(c,{participantIds:['bob'],now:1000})['execute-tool'].samples,1);assert.equal(decisionLearning(c,{participantIds:['alice'],now:1000})['execute-tool'].samples,10);
});
test('expression uses each actual feedback dimension after two negatives and clears on a positive',()=>{
 const c={};for(const dimension of ['tone','speed','factuality','execution']){
  feedback(c,dimension+'1',{dimension});assert.equal(learnedExpression(c,{participantIds:['alice'],now:1000}).includes({tone:'语气',speed:'关键结果',factuality:'核对证据',execution:'实际执行'}[dimension]),false);
  feedback(c,dimension+'2',{dimension});
 }
 const text=learnedExpression(c,{participantIds:['alice'],now:1000});assert.match(text,/语气简洁/);assert.match(text,/关键结果/);assert.match(text,/核对证据/);assert.match(text,/实际执行.*口头承诺代替工具/);assert.equal(text,learnedExpression(c,{participantIds:['alice'],now:1000}));
 feedback(c,'tone-positive',{dimension:'tone',kind:'positive'});assert.doesNotMatch(learnedExpression(c,{participantIds:['alice'],now:1000}),/语气简洁/);assert.match(learnedExpression(c,{participantIds:['alice'],now:1000}),/实际执行/);
 assert.deepEqual(decisionLearning(c,{participantIds:['alice'],now:1000}),{});
});
test('expression remains private per actor and task and feedback replay does not activate it',()=>{
 const c={};feedback(c,'group-tone1',{ids:['alice','bob'],dimension:'tone',taskClass:'file-operation'});learnFeedback(c,1000);assert.equal(learnedExpression(c,{participantIds:['alice'],taskClass:'file-operation',now:1000}),'');
 feedback(c,'group-tone2',{ids:['alice','bob'],dimension:'tone',taskClass:'file-operation'});assert.match(learnedExpression(c,{participantIds:['alice'],taskClass:'file-operation',now:1000}),/语气/);for(const args of [{participantIds:['bob'],taskClass:'file-operation'},{participantIds:['alice','bob'],taskClass:'file-operation'},{participantIds:['alice'],taskClass:'conversation'}])assert.equal(learnedExpression(c,{...args,now:1000}),'');
});
test('mixed feedback learns only the actual attributed dimensions and positives release them',()=>{
 const c={};for(let i=0;i<2;i++){feedback(c,'mixed-'+i,{dimension:'mixed'});const f=c.feedback.at(-1);delete c.predictive.feedbackSeen[f.id];f.attribution={dimensions:['tone','execution']};learnFeedback(c,1000);}
 const text=learnedExpression(c,{participantIds:['alice'],now:1000});assert.match(text,/语气/);assert.match(text,/实际执行/);assert.doesNotMatch(text,/关键结果|核对证据/);assert.deepEqual(decisionLearning(c,{participantIds:['alice'],now:1000}),{});
 feedback(c,'mixed-positive',{dimension:'mixed',kind:'positive'});const f=c.feedback.at(-1);delete c.predictive.feedbackSeen[f.id];f.attribution={dimensions:['tone','execution']};learnFeedback(c,1000);assert.equal(learnedExpression(c,{participantIds:['alice'],now:1000}),'');
});
test('cached decayed sufficient statistics avoid rescanning historical evidence',()=>{
 const c=receipts(3),stats=toolStats(c);const expected=selfModel(c,{participantIds:['alice'],capabilities:[{id:'write_file'}],now:1000+30*DAY}).tools[0];assert.equal(expected.effectiveSamples,1.5);
 stats.observations=new Proxy(stats.observations,{get(target,key,receiver){if(key===Symbol.iterator)throw new Error('historical scan');return Reflect.get(target,key,receiver);}});
 const again=selfModel(c,{participantIds:['alice'],capabilities:[{id:'write_file'}],now:1000+30*DAY}).tools[0];assert.equal(again.probability,expected.probability);assert.equal(stats.aggregate.samples,3);assert.equal(stats.observations.length,3);
 const t=turn('cache-update');predictTurn(c,t,1000+30*DAY);t.tools=[{id:'cached-receipt',name:'write_file',ok:true}];settlePrediction(c,t,1000+30*DAY);assert.equal(stats.aggregate.n,2.5);assert.equal(stats.aggregate.samples,4);
});
test('schema-1 aggregate migrates once and an empty hot array still retains legacy evidence',()=>{
 const c=receipts(1),stats=toolStats(c);delete stats.aggregate;delete stats.observationIds;delete stats.observations;stats.samples=8;stats.positive=6;
 const old=selfModel(c,{participantIds:['alice'],capabilities:[{id:'write_file'}],now:1000}).tools[0];assert.equal(old.probability,8/12);assert.equal(stats.legacy.source,'schema-1-aggregate-unknown-timestamps');
 const t=turn('new');predictTurn(c,t,1000);t.tools=[{id:'new-receipt',name:'write_file',ok:false}];settlePrediction(c,t,1000);assert.equal(toolStats(c).samples,9);assert.equal(selfModel(c,{participantIds:['alice'],capabilities:[{id:'write_file'}],now:1000}).tools[0].probability,8/13);
});
test('compaction archives copies before removing evidence and preserves posterior at future times',()=>{
 const c=receipts(25),before=selfModel(c,{participantIds:['alice'],capabilities:[{id:'write_file'}],now:1000}).tools[0],archived=[];
 const result=compactPredictive(c,(kind,id,value)=>{archived.push({kind,id,value});value.actual=999;},1000,10);assert.equal(result.archived,15);assert.equal(result.retained,10);assert.equal(archived.length,15);assert.ok(archived.every(x=>x.kind==='predictive-observation'));assert.equal(new Set(archived.map(x=>x.id)).size,15);assert.equal(toolStats(c).observations.length,10);assert.equal(toolStats(c).legacy.n,15);assert.equal(toolStats(c).observations[0].id,'tool-15|receipt-15');
 const after=selfModel(c,{participantIds:['alice'],capabilities:[{id:'write_file'}],now:1000}).tools[0];assert.deepEqual(after,before);
 delete toolStats(c).aggregate;const migrated=selfModel(c,{participantIds:['alice'],capabilities:[{id:'write_file'}],now:1000+30*DAY}).tools[0];assert.equal(migrated.effectiveSamples,12.5);assert.equal(migrated.probability,(13*0.5+2)/(25*0.5+4));assert.equal(compactPredictive(c,()=>true,1000+30*DAY,10).archived,0);
});
test('archive failure or an asynchronous callback retains hot evidence and reports errors',()=>{
 const c=receipts(15),before=JSON.stringify(toolStats(c).observations);let call=0;const failed=compactPredictive(c,()=>{if(call++%2)throw new Error('disk unavailable');return false;},1000,10);assert.equal(failed.archived,0);assert.equal(JSON.stringify(toolStats(c).observations),before);assert.equal(failed.errors.length,2);assert.equal(toolStats(c).legacy,undefined);
 const asyncResult=compactPredictive(c,async()=>true,1000,10);assert.equal(asyncResult.archived,0);assert.equal(asyncResult.errors.length,5);assert.match(asyncResult.errors[0].message,/synchronous/);assert.equal(JSON.stringify(toolStats(c).observations),before);
});
test('partial archive moves only successful records and maintains aggregate on cache rebuild',()=>{
 const c=receipts(15),before=selfModel(c,{participantIds:['alice'],capabilities:[{id:'write_file'}],now:1000}).tools[0];const r=compactPredictive(c,(_kind,_id,o)=>o.id!=='tool-1|receipt-1',1000,10);assert.equal(r.archived,4);assert.equal(r.retained,11);assert.equal(toolStats(c).observations[0].id,'tool-1|receipt-1');delete toolStats(c).aggregate;const after=selfModel(c,{participantIds:['alice'],capabilities:[{id:'write_file'}],now:1000}).tools[0];assert.equal(after.probability,before.probability);assert.equal(after.samples,15);
});
test('legacy interfaces, task strategies, receipts, and ledger feedback remain usable in isolated state',()=>{
 const c=receipts(1),t=turn('strategy');contextualStrategy(c,t).turns++;assert.equal(contextualStrategy(c,t).turns,1);assert.equal(contextualStrategy(c,{...t,participantIds:['bob']}).turns,0);
 const detached=turn('detached');predictTurn(c,detached,1000);c.feedback=[{id:'ledger-feedback',actionTurnId:'detached',kind:'positive',source:{speakerId:'alice'}}];assert.equal(learnFeedback(c,1000).length,1);assert.equal(learnFeedback(c,1000).length,0);assert.equal(summary(c).samples,1);assert.equal(compactPredictive(c,null,1000).skipped,'archive-callback-required');assert.equal(settlePrediction(c,turn('no-prediction'),1000),null);
});

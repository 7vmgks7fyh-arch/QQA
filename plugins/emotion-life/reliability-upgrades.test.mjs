import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {selfModel,decisionLearning,contextualStrategy,predictTurn,settlePrediction,learnFeedback,predictiveSummary} from './predictive-loop.mjs';
import {addMemoryEvidence,selectMemory} from './memory-evidence.mjs';
import {applyGoalFeedback,autoGoalFeedback} from './goal-feedback.mjs';
import {verifyArtifact} from './objective-checks.mjs';
import {createCognitiveRuntime} from './cognitive-runtime.mjs';
import {beforeOperation,interruptOperations,recordOperationalMetrics,operationalSummary} from './reliability-observer.mjs';
const makeTurn=(id,input='你好',intent='conversation')=>({id,input,intent,participantIds:['alice'],decision:{selected:'execute-tool'},selfModel:{tools:[]},tools:[],status:'done'});
function feedback(c,t,kind,id,dimension='outcome',stepId=null,at=1000){c.turns ||= [];c.feedback ||= [];if(!c.turns.includes(t))c.turns.push(t);predictTurn(c,t,at);c.feedback.push({id,actionTurnId:t.id,kind,dimension,stepId,source:{speakerId:'alice'}});return learnFeedback(c,at);}
function goal(){return {id:'g',turnId:'t',lastTurnId:'t',status:'awaiting_feedback',text:'任务',updatedAt:1000,source:{participantIds:['alice']},steps:[{id:'a',text:'检索',dependsOn:[],status:'verified'},{id:'b',text:'写入',dependsOn:['a'],status:'verified'},{id:'c',text:'总结',dependsOn:['b'],status:'verified'}]};}
const ctx=(text,id='f',actor='alice')=>({chatKey:'private:alice',sessionId:id,triggerEntries:[{senderId:actor,text,messageId:id}]});
test('task classes isolate outcomes, tool versions reset estimates and old evidence decays without deletion',()=>{
 const c={},t=makeTurn('file','帮我创建文件','task');t.selfModel=selfModel(c,{participantIds:t.participantIds,intent:t.intent,input:t.input,capabilities:[{id:'write',version:'v1'}],now:1000});predictTurn(c,t,1000);t.tools=[{id:'r',name:'write',ok:false}];settlePrediction(c,t,1000);feedback(c,t,'negative','f');
 assert.equal(decisionLearning(c,{participantIds:['alice'],intent:'conversation',now:1000})['execute-tool'],undefined);
 assert.equal(decisionLearning(c,{participantIds:['alice'],taskClass:'file-operation',now:1000})['execute-tool'].samples,1);
 const query=(version,now)=>selfModel(c,{participantIds:['alice'],taskClass:'file-operation',capabilities:[{id:'write',version}],now}).tools[0];assert.equal(query('v1',1000).samples,1);assert.equal(query('v2',1000).samples,0);const decayed=query('v1',1000+60*86400000);assert.equal(decayed.samples,1);assert.ok(Math.abs(decayed.effectiveSamples-0.25)<1e-10);assert.ok(decayed.probability>0.4);assert.ok(decayed.interval[0]>=0&&decayed.interval[1]<=1);
});
test('narrow feedback trains dimension only; step rejection invalidates dependents, not prior successful steps',()=>{
 const c={goals:[goal()],turns:[makeTurn('t')],strategies:{}};predictTurn(c,c.turns[0],1000);
 const result=applyGoalFeedback(c,{goalId:'g',quote:'语气太生硬，不满意',ctx:ctx('语气太生硬，不满意'),now:1100});assert.equal(result.feedback.dimension,'tone');assert.equal(c.goals[0].status,'pending');learnFeedback(c,1100);assert.equal(decisionLearning(c,{participantIds:['alice']})['execute-tool'],undefined);
 const rejection=applyGoalFeedback(c,{goalId:'g',quote:'第2步结果不对',ctx:ctx('第2步结果不对','f2'),now:1200});assert.equal(rejection.feedback.stepId,'b');assert.equal(c.goals[0].steps[0].status,'verified');assert.equal(c.goals[0].steps[1].status,'pending');assert.equal(c.goals[0].steps[2].status,'pending');assert.equal(c.goals[0].status,'pending');
});
test('delayed feedback uses durable action ledger after turn pruning and never trains twice',()=>{
 const c={},t=makeTurn('old');predictTurn(c,t,1000);c.turns=[];c.feedback=[{id:'late',actionTurnId:'old',kind:'negative',source:{speakerId:'alice'}}];assert.equal(learnFeedback(c,2000).length,1);assert.equal(learnFeedback(c,2001).length,0);assert.equal(predictiveSummary(c,{participantIds:['alice']}).actions['execute-tool'].samples,1);
});
test('group feedback from one actor is not pooled as unanimous outcome; other participants goals do not obstruct private attribution',()=>{
 const c={},t=makeTurn('group');t.participantIds=['alice','bob'];predictTurn(c,t,1000);c.feedback=[{id:'f',actionTurnId:'group',kind:'positive',source:{speakerId:'alice'}}];learnFeedback(c,1000);assert.deepEqual(decisionLearning(c,{participantIds:['alice','bob']}),{});
 const a=goal(),b={...goal(),id:'other',source:{participantIds:['bob']}};const chat={goals:[a,b],turns:[makeTurn('t')],strategies:{}};assert.equal(autoGoalFeedback(chat,ctx('结果正确'),1500).goalId,'g');
});
test('temporary exceptions expire while durable preferences survive; changes retain conflict lineage',()=>{
 const m={facts:[],events:[]};const add=(s,at)=>addMemoryEvidence(m,s,{senderId:'alice',messageId:String(at)},'private:alice',['alice'],[],at);
 add('我喜欢喝咖啡',1000);const durable=m.facts[0];add('今天我不想喝咖啡',2000);assert.equal(durable.status,'active');assert.equal(m.facts[1].temporary,true);assert.equal(m.conflicts[0].type,'temporary-exception');assert.ok(selectMemory(m,'咖啡','private:alice',{now:2001}).some(x=>x.temporary));assert.ok(!selectMemory(m,'咖啡','private:alice',{now:2000+86400001}).some(x=>x.temporary));
 add('现在我不再喜欢喝咖啡',3000);assert.equal(durable.status,'superseded');assert.equal(m.conflicts.at(-1).type,'preference-change');assert.equal(m.facts.length,3);
});
test('objective checks verify exact JSON values, bounded size and reject unlisted paths',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qqa-acceptance-'));try{const file=path.join(dir,'data.json');fs.writeFileSync(file,JSON.stringify({count:3,ready:true}));const check=args=>verifyArtifact({file,...args},[file]);assert.equal(check({kind:'json-values',expectedValues:{count:3}}).verification.checks[0].passed,true);assert.equal(check({kind:'json-values',expectedValues:{count:4}}).verification.checks[0].passed,false);assert.equal(check({kind:'file-size',minBytes:100}).verification.checks[0].passed,false);assert.equal(verifyArtifact({kind:'file-exists',file},[]).ok,false);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('unresolved side effects block retries; observed calls are deduplicated; canonical argument order is stable',()=>{
 const c={},t=makeTurn('op');t.status='running';const op={callId:'call',toolName:'write_file',argsRaw:'{"a":1,"b":2}'};beforeOperation(c,t,op,1000);interruptOperations(c,t,1001);assert.equal(beforeOperation(c,makeTurn('op2'),{...op,callId:'other',argsRaw:'{"b":2,"a":1}'},1002).block,true);
});
test('runtime restart surfaces uncertainty and requires artifact evidence plus current owner confirmation to reconcile',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qqa-recovery-'));try{const file=path.join(dir,'cognition.json'),artifact=path.join(dir,'out.txt');let at=1000;const options={file,now:()=>++at},input=ctx('帮我创建 '+artifact,'work');input.availableTools=[{id:'write_file'}];const r=createCognitiveRuntime(options);r.prepare(input);r.beforeTool({...input,toolName:'write_file',callId:'call',argsRaw:JSON.stringify({file:artifact})});fs.writeFileSync(artifact,'actual outcome');
 const restored=createCognitiveRuntime(options),next=ctx('核对 '+artifact,'recover');restored.prepare(next);assert.equal(restored.workspace(next).operational.uncertainOperations.length,1);assert.equal(restored.beforeTool({...next,toolName:'write_file',callId:'again',argsRaw:JSON.stringify({file:artifact})}).block,true);
 const args={action:'reconcile',operationId:'call',checkKind:'artifact-check',file:artifact,expectedText:'actual outcome'};assert.equal(restored.goals(next,args).status,'uncertain');const confirmed={...next,triggerEntries:[{senderId:'alice',text:'确认已生成 '+artifact,messageId:'confirm'}]};assert.equal(restored.goals(confirmed,{...args,quote:'确认已生成'}).status,'reconciled');assert.equal(restored.beforeTool({...next,toolName:'write_file',callId:'after',argsRaw:JSON.stringify({file:artifact})}).block,true);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('operational records count repeated replies without storing raw message or actor',()=>{
 const a={...makeTurn('a'),at:1000,endedAt:1100,result:{preview:['secret raw reply']}},b={...makeTurn('b'),at:1200,endedAt:1400,result:{preview:['secret raw reply']}},c={turns:[a,b]};recordOperationalMetrics(c,a);recordOperationalMetrics(c,b);recordOperationalMetrics(c,b);const m=operationalSummary(c);assert.equal(m.turns,2);assert.equal(m.duplicateReplies,1);assert.ok(!JSON.stringify(m).includes('secret raw reply'));assert.ok(!JSON.stringify(m).includes('alice'));
});
test('policy checkpoints keep prior versions and roll back on held-out Brier degradation',()=>{
 const c={};for(let i=0;i<10;i++)feedback(c,makeTurn('p'+i),i<5?'positive':'negative','f'+i,'outcome',null,1000+i);
 const s=predictiveSummary(c,{participantIds:['alice']}).actions['execute-tool'];assert.equal(s.versions.length,1);assert.ok(s.versions.every(x=>x.samples%10===0));assert.equal(s.samples,10);
 const rollback={};for(let i=0;i<20;i++){const t=makeTurn('rollback'+i);predictTurn(rollback,t,1000+i);if(i>=10)t.prediction.feedback.probability=1;feedback(rollback,t,i<10?'positive':'negative','rollback-f'+i,'outcome',null,1000+i);}const rs=predictiveSummary(rollback,{participantIds:['alice']}).actions['execute-tool'];assert.equal(rs.versions.at(-1).action,'rollback');assert.deepEqual(rs.policy,rs.versions[0].policy);assert.equal(rs.rollback.scope,'bounded-behavior-config-only');assert.equal(rs.samples,20);
});
test('strategy adaptation is scoped by participant and task; pending duplicate call blocks until receipt',()=>{const c={},a=makeTurn('a');contextualStrategy(c,a).adaptation={policy:'verify-before-concluding'};assert.equal(contextualStrategy(c,makeTurn('b','创建报告','task')).adaptation,undefined);assert.equal(contextualStrategy(c,{...a,participantIds:['bob']}).adaptation,undefined);assert.equal(contextualStrategy(c,a).adaptation.policy,'verify-before-concluding');const op={callId:'dup',toolName:'write_file',argsRaw:'{}'};assert.equal(beforeOperation(c,a,op,1000).ok,true);assert.equal(beforeOperation(c,a,op,1001).block,true);});

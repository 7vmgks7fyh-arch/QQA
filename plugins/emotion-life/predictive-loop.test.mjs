import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {selfModel,decisionLearning,predictTurn,settlePrediction,learnFeedback,predictiveSummary} from './predictive-loop.mjs';
import {chooseAction} from './cognitive-functions.mjs';
import {createCognitiveRuntime} from './cognitive-runtime.mjs';
import {normalizeMemory} from './memory-evidence.mjs';
const turn=(id='one',ids=['alice'])=>({id,participantIds:ids,decision:{selected:'execute-tool'},selfModel:{tools:[]},tools:[],status:'done'});
const ctx=(id,text='帮我创建报告',actor='alice',key='private:alice')=>({chatKey:key,sessionId:id,kind:key.split(':')[0],availableTools:[{id:'write_file',available:true}],triggerEntries:[{text,senderId:actor,messageId:id+'-msg'}]});
function fixture(){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qqa-prediction-'));const file=path.join(dir,'cognition.json');let time=1000000;const memory={facts:[{id:'saved',content:'保留的原始记忆',status:'active'}],events:[]};const options={file,now:()=>++time,settings:()=>({enabled:true,cognitionContextBudget:6000}),readState:()=>({values:{开心:50},memory})};return {file,memory,options,clean:()=>fs.rmSync(dir,{recursive:true,force:true})};}
test('forecast is recorded before observations; errors update next-turn reliability exactly once',()=>{
 const c={},t=turn();t.selfModel=selfModel(c,{participantIds:t.participantIds,capabilities:[{id:'write_file'}]});predictTurn(c,t,1);assert.equal(t.prediction.tools[0].probability,0.5);
 t.tools=[{id:'r1',name:'write_file',ok:false,durationMs:80}];const result=settlePrediction(c,t,2);assert.equal(result.tools[0].error,-0.5);assert.equal(result.tools[0].brier,0.25);assert.equal(settlePrediction(c,t,3),null);
 const model=selfModel(c,{participantIds:['alice'],capabilities:[{id:'write_file'}]});assert.equal(model.tools[0].samples,1);assert.equal(model.tools[0].probability,0.4);assert.equal(model.tools[0].latencyMs,80);assert.equal(t.prediction.tools[0].probability,0.5);
});
test('current availability overrides history and different participants share no learned data',()=>{
 const c={},t=turn();predictTurn(c,t);t.tools=[{id:'r',name:'write_file',ok:true}];settlePrediction(c,t);
 assert.equal(selfModel(c,{participantIds:['bob'],capabilities:[{id:'write_file'}]}).tools[0].samples,0);
 assert.equal(selfModel(c,{participantIds:['alice'],capabilities:[{id:'write_file',available:false}]}).tools.length,0);
 assert.equal(selfModel(c,{participantIds:['alice'],capabilities:[]}).tools.length,0);
});
test('successful delivery and tool return do not train user-outcome actions',()=>{
 const c={turns:[],feedback:[]},t=turn();c.turns.push(t);predictTurn(c,t);t.tools=[{id:'r',name:'write_file',ok:true}];settlePrediction(c,t);
 assert.deepEqual(decisionLearning(c,{participantIds:['alice']}),{});assert.equal(t.prediction.observation.fulfillment,'unverified');assert.deepEqual(learnFeedback(c),[]);
});
test('explicit feedback is attributed to its action turn; replay, cancellation and wrong actors do not train',()=>{
 const c={turns:[],feedback:[]},t=turn();c.turns.push(t);predictTurn(c,t,1);
 c.feedback.push({id:'f1',actionTurnId:'one',goalId:'goal',kind:'negative',source:{speakerId:'alice'}});
 assert.equal(learnFeedback(c,2)[0].posterior,0.4);assert.deepEqual(learnFeedback(c,3),[]);
 c.feedback.push({id:'f2',actionTurnId:'one',kind:'positive',source:{speakerId:'bob'}},{id:'f3',actionTurnId:'one',kind:'cancelled',source:{speakerId:'alice'}},{id:'f4',kind:'positive',source:{speakerId:'alice'}});
 assert.deepEqual(learnFeedback(c,4),[]);assert.equal(decisionLearning(c,{participantIds:['alice']})['execute-tool'].samples,1);
});
test('insufficient samples never influence ranking; learned scores stay bounded and ineligible actions stay ineligible',()=>{
 const base={input:'你好',intent:'conversation',evidence:[{text:'证据'}]};const initial=chooseAction(base);
 const weak=chooseAction({...base,actionLearning:{'respond-current':{samples:4,probability:0}}});assert.deepEqual(weak.candidates,initial.candidates);
 const learned=chooseAction({...base,actionLearning:{'respond-current':{samples:8,probability:0},'execute-tool':{samples:8,probability:1}}});
 const a=learned.candidates.find(x=>x.id==='respond-current');assert.equal(a.learningAdjustment,-10);assert.equal(a.score,initial.candidates.find(x=>x.id===a.id).score-10);
 assert.equal(learned.candidates.find(x=>x.id==='execute-tool').eligible,false);assert.notEqual(learned.selected,'execute-tool');
});
test('sustained explicit outcomes alter a close eligible choice and later evidence reverses it',()=>{
 const c={turns:[],feedback:[]},args={input:'今天新闻，记得上次的内容吗',intent:'conversation',evidence:[{text:'历史证据'}],capabilities:[{id:'web_search'}]};
 assert.equal(chooseAction(args).selected,'retrieve');
 for(let i=0;i<20;i++){const t=turn('learn-'+i);t.decision.selected=i<10?'retrieve':'reference-memory';c.turns.push(t);predictTurn(c,t,i+1);c.feedback.push({id:'feedback-'+i,actionTurnId:t.id,kind:i<10?'negative':'positive',source:{speakerId:'alice'}});learnFeedback(c,i+2);}
 assert.equal(chooseAction({...args,actionLearning:decisionLearning(c,{participantIds:['alice']})}).selected,'reference-memory');
 for(let i=20;i<100;i++){const t=turn('learn-'+i);t.decision.selected=i<60?'retrieve':'reference-memory';c.turns.push(t);predictTurn(c,t,i+1);c.feedback.push({id:'feedback-'+i,actionTurnId:t.id,kind:i<60?'positive':'negative',source:{speakerId:'alice'}});learnFeedback(c,i+2);}
 assert.equal(chooseAction({...args,actionLearning:decisionLearning(c,{participantIds:['alice']})}).selected,'retrieve');
});
test('integrated runtime persists learning, prevents duplicate settlement and preserves original memory',()=>{
 const f=fixture();try{normalizeMemory(f.memory,'private:alice');const before=JSON.stringify(f.memory),r=createCognitiveRuntime(f.options),c=ctx('work');r.prepare(c);r.tool({...c,callId:'receipt',toolName:'write_file',ok:false,durationMs:21});r.finish({...c,status:'done',sent:[{type:'text',text:'尝试结果'}]});r.finish({...c,status:'done',sent:[]});
 let chat=r.snapshot().chats[c.chatKey],t=chat.turns[0];assert.equal(t.nodes.learning.output.predictionUpdate.tools[0].samples,1);assert.equal(t.prediction.tools[0].probability,0.5);
 const r2=createCognitiveRuntime(f.options);const next=ctx('next');r2.prepare(next);chat=r2.snapshot().chats[c.chatKey];t=chat.turns.at(-1);assert.ok(Math.abs(t.selfModel.tools[0].probability-0.4)<1e-7);assert.equal(t.selfModel.tools[0].samples,1);assert.equal(JSON.stringify(f.memory),before);assert.ok(r2.compose(next).includes('observablePrediction'));
 }finally{f.clean();}
});
test('auto feedback at next input trains the previous action without confusing the feedback turn',()=>{
 const f=fixture();try{const r=createCognitiveRuntime(f.options),work=ctx('work');r.prepare(work);r.finish({...work,status:'done',sent:[{type:'text',text:'结果'}]});const feedback=ctx('feedback','结果不对');r.begin(feedback);const c=r.snapshot().chats[work.chatKey];
 assert.equal(c.feedback[0].actionTurnId,'work');assert.equal(c.turns.at(-1).nodes.learning.output.predictionUpdates[0].turnId,'work');const result=predictiveSummary(c,{participantIds:['alice'],taskClass:c.turns[0].prediction.context});assert.equal(result.actions['execute-tool'].samples,1);assert.equal(result.actions['execute-tool'].positive,0);
 }finally{f.clean();}
});
test('disabled cognition creates no predictive state or journal',()=>{
 const f=fixture();try{const r=createCognitiveRuntime({...f.options,settings:()=>({cognitionEnabled:false})});r.prepare(ctx('disabled'));assert.deepEqual(r.snapshot().chats,{});assert.equal(fs.existsSync(f.file),false);}finally{f.clean();}
});

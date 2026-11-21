import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {selectContext,contextCost,appraiseInput,evolveAffect,chooseAction,consolidateKnowledge} from './cognitive-functions.mjs';
import {createCognitiveRuntime} from './cognitive-runtime.mjs';
import {updateGoalPlan,ensureGoalPlan} from './goal-planning.mjs';
import {normalizeGoals,applyGoalFeedback} from './goal-feedback.mjs';
import {verifyArtifact,explicitArtifactPaths} from './objective-checks.mjs';
function fixture(){let clock=1800000000000;const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qqa-upgrades-'));const state={values:{开心:60,疲惫:10},memory:{facts:[],events:[]}};const rt=createCognitiveRuntime({file:path.join(dir,'cognition.json'),now:()=>clock,readState:()=>state,settings:()=>({cognitionContextBudget:2400})});const ctx={chatKey:'private:test',kind:'private',sessionId:'turn-1',triggerEntries:[{senderId:'test',text:'帮我创建学习计划',messageId:'msg-1'}],availableTools:[{id:'create_file',available:true}]};return {rt,ctx,state,dir,advance:n=>clock+=n,close(){rt.deactivate();fs.rmSync(dir,{recursive:true,force:true});}};}
test('context budget is measured and omissions do not remove memory',()=>{
 const items=Array.from({length:100},(_,i)=>({id:String(i),kind:'memory',priority:i,text:'学习计划 '+i+' '.repeat(50)}));const copy=JSON.stringify(items);const s=selectContext(items,{budget:1000});assert.ok(s.used<=1000);assert.ok(s.omitted.length);assert.equal(JSON.stringify(items),copy);assert.equal(s.memoryDeleted,0);
 const f=fixture();try{f.state.memory.events=items.map((x,i)=>({id:x.id,content:x.text,at:1,subjectId:'test',chatKey:f.ctx.chatKey,status:'active',source:{type:'user-message'}}));const original=f.state.memory.events.length;f.rt.prepare(f.ctx);const out=f.rt.compose(f.ctx,'【状态数据】'+('慢心境'.repeat(1000))+'【当前时间】123');assert.ok(contextCost(out)<=2400);const t=f.rt.snapshot().chats[f.ctx.chatKey].turns[0];assert.ok(t.injection.omitted.length);assert.equal(f.state.memory.events.length,original);assert.equal(t.decision.selected,'execute-tool');assert.equal(t.injection.used,contextCost(out));}finally{f.close();}
});
test('negation quotations questions hypotheticals and reported speech do not move mood',()=>{
 for(const text of ['我没生气','他说他难过','如果我很开心','我生气了吗？','“我好开心”','我不难过','你今天开心吗？']){const a=appraiseInput(text,{participantIds:['a']});assert.ok(!a.events.some(x=>x.affectsMood),text);}
 const a=appraiseInput('我好开心，没想到成功了',{participantIds:['a']});assert.ok(a.events[0].affectsMood);assert.equal(a.events[0].expectation,'explicit-surprise');
});
test('fast and slow affect decay differently; repetitions adapt and replay is idempotent',()=>{
 const appraisal=appraiseInput('我好开心',{participantIds:['a']});const first=evolveAffect(null,appraisal,{now:100000,inputId:'1',participantIds:['a']});const again=evolveAffect(first,appraisal,{now:100000,inputId:'1',participantIds:['a']});assert.equal(first.fast,again.fast);const repeated=evolveAffect(first,appraisal,{now:100001,inputId:'2',participantIds:['a']});assert.ok(repeated.impulse<first.impulse);const later=evolveAffect(first,{events:[]},{now:100000+900000,inputId:'3'});assert.ok(Math.abs(later.fast/first.fast-.5)<1e-9);assert.ok(later.mood/first.mood>.98);
});
test('decisions depend on evidence, actual capabilities and missing inputs',()=>{
 assert.equal(chooseAction({input:'帮我修复这个',intent:'task',capabilities:[{id:'edit'}]}).selected,'clarify');
 assert.equal(chooseAction({input:'查一下最新消息',intent:'question',capabilities:[{id:'web_search'}]}).selected,'retrieve');
 assert.equal(chooseAction({input:'记得我之前的咖啡偏好吗',intent:'question',evidence:[{text:'不喜欢咖啡'}]}).selected,'reference-memory');
 assert.equal(chooseAction({input:'记得之前的计划吗',intent:'question',capabilities:[{id:'emotion-life__memory_evidence'}]}).selected,'retrieve');
 assert.notEqual(chooseAction({input:'帮我整理计划',intent:'task',capabilities:[{id:'emotion-life__cognition_goal'}]}).selected,'execute-tool');
 assert.equal(chooseAction({input:'继续',goals:[{id:'1'}]}).selected,'continue-goal');
});
test('goal DAG rejects cycles and wrong participants; waiting states are preserved',()=>{
 const c={goals:[{id:'g',text:'创建文件再验证',status:'active',source:{participantIds:['a']}}]};normalizeGoals(c);ensureGoalPlan(c.goals[0]);const ctx={triggerEntries:[{senderId:'a'}]};
 assert.equal(updateGoalPlan(c,{goalId:'g',action:'plan',steps:[{id:'1',text:'一',dependsOn:['2']},{id:'2',text:'二',dependsOn:['1']}]},ctx).ok,false);
 assert.equal(updateGoalPlan(c,{goalId:'g',action:'plan',steps:[{id:'1',text:'生成'},{id:'2',text:'验证',dependsOn:['1']}]},ctx).ok,true);
 assert.equal(updateGoalPlan(c,{goalId:'g',action:'wait',stepId:'1',status:'waiting_input'},ctx).ok,true);assert.equal(c.goals[0].status,'waiting_input');
 assert.equal(updateGoalPlan(c,{goalId:'g',action:'wait',stepId:'1',status:'waiting_result'},{triggerEntries:[{senderId:'b'}]}).ok,false);
});
test('tool success alone is not verification, objective checks are scoped and negative feedback persists',()=>{
 const c={goals:[{id:'g',text:'生成',status:'active',source:{participantIds:['a']}}]};normalizeGoals(c);const ctx={sessionId:'x',triggerEntries:[{senderId:'a',text:'结果不对',messageId:'msg'}]};const t={id:'x',tools:[{id:'tool',name:'create',ok:true,at:Date.now()+1000,checks:[]}]};
 updateGoalPlan(c,{goalId:'g',action:'plan',steps:[{id:'s',text:'文件存在'}]},ctx,t);
 assert.equal(updateGoalPlan(c,{goalId:'g',stepId:'s',action:'check',callId:'tool'},ctx,t).ok,false);
 t.tools[0].checks=[{scope:'step',goalId:'g',stepId:'s',kind:'artifact-check',passed:true}];assert.equal(updateGoalPlan(c,{goalId:'g',stepId:'s',action:'check',callId:'tool'},ctx,t).goal.status,'verified');
 applyGoalFeedback(c,{goalId:'g',quote:'结果不对',ctx});assert.equal(c.goals[0].status,'pending');assert.equal(c.goals[0].disagreement.objective,'passed');
 assert.equal(updateGoalPlan(c,{goalId:'g',stepId:'s',action:'check',callId:'tool'},ctx,t).duplicate,true);assert.equal(c.goals[0].status,'pending');
});
test('artifact checkers read explicit paths and check actual file contents',()=>{
 const f=fixture();try{const file=path.join(f.dir,'result.json');fs.writeFileSync(file,JSON.stringify({name:'学习计划',steps:[]}));assert.equal(explicitArtifactPaths('请检查 '+file)[0],file);
 assert.equal(verifyArtifact({file,kind:'schema-validation',requiredKeys:['name','steps']},[file]).verification.checks[0].passed,true);assert.equal(verifyArtifact({file,kind:'artifact-check',expectedText:'missing'},[file]).verification.checks[0].passed,false);assert.equal(verifyArtifact({file,kind:'file-exists'},[]).ok,false);
 f.ctx.triggerEntries[0].text='帮我验证 '+file;f.rt.prepare(f.ctx);const g=f.rt.goals(f.ctx,{action:'list'}).goals[0];f.rt.goals(f.ctx,{action:'plan',goalId:g.id,steps:[{id:'s',text:'检查 JSON 字段'}]});const result=f.rt.goals(f.ctx,{action:'verify',goalId:g.id,stepId:'s',file,checkKind:'schema-validation',requiredKeys:['name','steps'],expectedSchema:{type:'object',required:['name','steps'],properties:{name:{type:'string'},steps:{type:'array',items:{type:'string'}}}}});assert.equal(result.ok,true);assert.equal(result.goal.status,'verified');assert.equal(result.check.source,'host-tool-objective-check');
 }finally{f.close();}
});
test('idle consolidation retains provenance and contradictions, updates actual summary/index',()=>{
 const memory={facts:[{id:'1',content:'我喜欢咖啡',key:'a|coffee',polarity:'positive',subjectId:'a',source:{type:'user-message'},status:'active'},{id:'2',content:'我不喜欢咖啡',key:'a|coffee',polarity:'negative',subjectId:'a',source:{type:'user-message'},status:'active'},{id:'3',content:'旧内容',status:'retracted'}],events:[]};const before=JSON.stringify(memory);const k=consolidateKnowledge(memory,[],[],'private:test');assert.equal(k.retainedRecords,3);assert.equal(k.indexedRecords,2);assert.equal(k.contradictions.length,1);assert.ok(k.summaries[0].sourceIds.length);assert.equal(JSON.stringify(memory),before);
 const f=fixture();try{f.state.memory=memory;f.rt.prepare(f.ctx);f.rt.finish({...f.ctx,status:'done',sent:[]});f.rt.consolidate();assert.equal(f.rt.snapshot().chats[f.ctx.chatKey].knowledge,undefined);f.advance(61000);f.rt.consolidate();const knowledge=f.rt.snapshot().chats[f.ctx.chatKey].knowledge;assert.equal(knowledge.memoryDeleted,0);assert.equal(knowledge.retainedRecords,3);}finally{f.close();}
});
test('restart retains affect plans checks and waiting state',()=>{const f=fixture();try{f.rt.prepare(f.ctx);let g=f.rt.goals(f.ctx,{action:'list'}).goals[0];f.rt.goals(f.ctx,{action:'wait',goalId:g.id,stepId:g.steps[0].id,status:'waiting_result'});f.rt.finish({...f.ctx,status:'done',sent:[]});const rt=createCognitiveRuntime({file:path.join(f.dir,'cognition.json')});const c=rt.snapshot().chats[f.ctx.chatKey];assert.equal(c.goals[0].status,'waiting_result');assert.ok(c.affect);assert.equal(c.goals[0].steps.length,3);rt.deactivate();}finally{f.close();}});

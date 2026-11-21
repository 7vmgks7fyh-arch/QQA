import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {createCognitiveRuntime} from './cognitive-runtime.mjs';
const ctx=(id,text='帮我整理学习计划',actor='test')=>({chatKey:'private:test',sessionId:id,kind:'private',userId:actor,triggerEntries:[{text,senderId:actor,messageId:id}]});
function run(r,c){r.begin(c);r.prepare(c);r.finish({...c,status:'done',sent:[{type:'text',text:'这是计划'}]});return r.snapshot().chats[c.chatKey].goals.at(-1);}
test('send and tool success leave goal awaiting feedback; continuation reuses persistent goal',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'goal-feedback-'));const file=path.join(dir,'cognition.json');
 try{let r=createCognitiveRuntime({file});const c=ctx('one');r.begin(c);r.prepare(c);r.tool({...c,callId:'a',toolName:'fixture',ok:true});r.finish({...c,status:'done',sent:[{type:'text',text:'done'}]});
 let goals=r.goals(c,{action:'list'}).goals;assert.equal(goals[0].status,'awaiting_feedback');assert.equal(goals[0].fulfillment,'unverified');
 r=createCognitiveRuntime({file});const resume=ctx('two','继续');r.begin(resume);r.prepare(resume);goals=r.goals(resume,{action:'list'}).goals;assert.equal(goals.length,1);assert.equal(goals[0].status,'active');assert.equal(goals[0].lastTurnId,'two');
 r.finish({...resume,status:'error',sent:[]});assert.equal(r.goals(resume,{action:'list'}).goals[0].status,'pending');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('generic thanks is not verification; current explicit confirmation is idempotent and participant scoped',()=>{
 const r=createCognitiveRuntime();const g=run(r,ctx('one'));r.begin(ctx('thanks','谢谢'));assert.equal(r.goals(ctx('thanks'),{action:'list'}).goals[0].status,'awaiting_feedback');
 let c=ctx('confirm','结果正确，问题解决了');
 assert.equal(r.goals({...c,triggerEntries:[{text:c.triggerEntries[0].text,senderId:'other',messageId:'confirm'}]},{action:'feedback',goalId:g.id,quote:c.triggerEntries[0].text}).ok,false);
 assert.equal(r.goals(c,{action:'feedback',goalId:g.id,quote:'测试通过'}).ok,false);
 const first=r.goals(c,{action:'feedback',goalId:g.id,quote:c.triggerEntries[0].text});assert.equal(first.status,'verified');
 assert.equal(r.goals(c,{action:'feedback',goalId:g.id,quote:c.triggerEntries[0].text}).duplicate,true);
});
test('standalone feedback on one goal confirms; negative feedback reopens; ambiguous goals stay unverified',()=>{
 const r=createCognitiveRuntime();const g=run(r,ctx('one'));r.begin(ctx('two','问题解决了'));assert.equal(r.goals(ctx('two'),{action:'list'}).goals[0].status,'verified');
 const neg=ctx('negative','还是有错，没解决');assert.equal(r.goals(neg,{action:'feedback',goalId:g.id,quote:neg.triggerEntries[0].text}).status,'pending');
 const s=createCognitiveRuntime();run(s,ctx('a','帮我写计划'));run(s,ctx('b','帮我写邮件'));s.begin(ctx('c','问题解决了'));assert.equal(s.goals(ctx('c'),{action:'list'}).goals.filter(x=>x.status==='verified').length,0);
});
test('strategy adaptation requires ten explicit outcomes; ten later good outcomes roll back',()=>{
 let clock=1000;const r=createCognitiveRuntime({now:()=>clock});
 for(let i=0;i<20;i++){clock+=100;const g=run(r,ctx('task'+i));clock+=10;const c=ctx('feedback'+i,i<10?'结果不对':'结果正确');const res=r.goals(c,{action:'feedback',goalId:g.id,quote:c.triggerEntries[0].text});assert.equal(res.ok,true);if(i<9)assert.equal(res.learning.adaptation,null);if(i===9)assert.equal(res.learning.adaptation.policy,'verify-before-concluding');}
 const s=r.snapshot().chats['private:test'].strategies.task;assert.equal(s.adaptation,null);assert.equal(s.adaptationHistory.at(-1).action,'rollback');assert.equal(s.turns,20);
});

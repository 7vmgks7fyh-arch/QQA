import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {verifyArtifact,explicitArtifactPaths,SCHEMA_LIMITS} from './objective-checks.mjs';
import {ensureGoalPlan,updateGoalPlan,extractObjectiveChecks} from './goal-planning.mjs';
function artifact(fn){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qqa-defect-check-'));const file=path.join(dir,'result with spaces.json');const write=data=>fs.writeFileSync(file,JSON.stringify(data));const check=args=>verifyArtifact({file,goalId:'g',stepId:'s',...args},[file]);try{write({});fn({dir,file,write,check});}finally{fs.rmSync(dir,{recursive:true,force:true});}}
const schema={type:'object',required:['title','rows','ready','score','nothing'],additionalProperties:false,properties:{title:{type:'string',minLength:2,maxLength:8,enum:['完成','测试']},rows:{type:'array',items:{type:'object',required:['count'],properties:{count:{type:'integer',minimum:1,maximum:5}},additionalProperties:false}},ready:{type:'boolean'},score:{type:'number',minimum:0,maximum:1},nothing:{type:'null'}}};
const valid=()=>({title:'完成',rows:[{count:2}],ready:true,score:.5,nothing:null});
test('bounded schema subset accepts supported types and validates nested predicates',()=>artifact(({write,check})=>{
 write(valid());const result=check({kind:'schema-validation',expectedSchema:schema});assert.equal(result.ok,true);assert.equal(result.verification.checks[0].passed,true);assert.equal(result.strength,'strong');assert.match(result.coverage,/not-full-JSON-Schema/);
 for(const mutate of [x=>delete x.ready,x=>x.extra=true,x=>x.rows[0].count=1.5,x=>x.rows[0].count=6,x=>x.rows[0].count=0,x=>x.title='另一个',x=>x.title='完',x=>x.title='超出长度限制的文字',x=>x.ready='true',x=>x.nothing={},x=>x.score=2,x=>x.rows={}]){const data=valid();mutate(data);write(data);assert.equal(check({kind:'schema-validation',expectedSchema:schema}).verification.checks[0].passed,false,JSON.stringify(data));}
 write(valid());assert.equal(check({kind:'schema-validation',expectedSchema:schema,requiredKeys:['missing']}).verification.checks[0].passed,false);
 write({'__proto__':'ignored'});assert.equal(check({kind:'schema-validation',expectedSchema:{type:'object',required:['__proto__']}}).verification.checks[0].passed,false);
}));
test('additionalProperties schema and Unicode string length are explicit',()=>artifact(({write,check})=>{
 write({a:1,b:2});assert.equal(check({kind:'schema-validation',expectedSchema:{type:'object',additionalProperties:{type:'integer'}}}).verification.checks[0].passed,true);
 write({a:'bad'});assert.equal(check({kind:'schema-validation',expectedSchema:{type:'object',additionalProperties:{type:'integer'}}}).verification.checks[0].passed,false);
 write('😀');assert.equal(check({kind:'schema-validation',expectedSchema:{type:'string',minLength:1,maxLength:1}}).verification.checks[0].passed,true);
 for(const data of [true,null,3,[],{}]){write(data);const type=data===null?'null':Array.isArray(data)?'array':typeof data;assert.equal(check({kind:'schema-validation',expectedSchema:{type}}).verification.checks[0].passed,true);}
}));
test('legacy requiredKeys stays supported and declares weak presence-only coverage',()=>artifact(({write,check})=>{
 write({name:'ok'});const result=check({kind:'schema-validation',requiredKeys:['name']});assert.equal(result.verification.checks[0].passed,true);assert.equal(result.strength,'weak');assert.match(result.coverage,/presence-only/);
 assert.equal(check({kind:'schema-validation'}).ok,false);write([]);assert.equal(check({kind:'schema-validation',requiredKeys:['length']}).verification.checks[0].passed,false);
}));
test('malformed unsupported cyclic and over-limit schemas fail explicitly',()=>artifact(({check})=>{
 let deep={type:'string'};for(let i=0;i<SCHEMA_LIMITS.schemaDepth+1;i++)deep={type:'array',items:deep};
 const cyclic={type:'array'};cyclic.items=cyclic;
 for(const expectedSchema of [true,{}, {type:['null','string']},{type:'object',pattern:'.*'},{type:'string',minLength:-1},{type:'string',minLength:3,maxLength:2},{type:'integer',minimum:Infinity},{type:'object',required:'x'},{type:'object',additionalProperties:null},{type:'string',enum:[]},{type:'string',enum:['x'.repeat(17000)]},deep,cyclic])assert.equal(check({kind:'schema-validation',expectedSchema}).ok,false);
}));
test('schema reads have bounded data depth length and file size',()=>artifact(({write,check,file})=>{
 let data=0;for(let i=0;i<SCHEMA_LIMITS.dataDepth+1;i++)data=[data];write(data);assert.equal(check({kind:'schema-validation',expectedSchema:{type:'array'}}).verification.checks[0].passed,false);
 write(Array(SCHEMA_LIMITS.arrayLength+1).fill(0));assert.equal(check({kind:'schema-validation',expectedSchema:{type:'array'}}).verification.checks[0].passed,false);
 write('x'.repeat(SCHEMA_LIMITS.stringLength+1));assert.equal(check({kind:'schema-validation',expectedSchema:{type:'string'}}).verification.checks[0].passed,false);
 fs.writeFileSync(file,'x'.repeat(2*1024*1024+1));assert.equal(check({kind:'schema-validation',expectedSchema:{type:'string'}}).ok,false);
 fs.writeFileSync(file,'{bad');assert.equal(check({kind:'schema-validation',expectedSchema:{type:'object'}}).verification.checks[0].passed,false);
}));
test('quoted Windows paths with spaces are exact and do not broaden allowlists',()=>artifact(({file,dir,check})=>{
 const windows='C:\\Program Files\\QQ Agent\\result.json';assert.deepEqual(explicitArtifactPaths('检查 "'+windows+'" 然后继续'),[windows]);assert.deepEqual(explicitArtifactPaths("检查 '"+windows+"'"),[windows]);assert.deepEqual(explicitArtifactPaths('检查 “'+windows+'”'),[windows]);assert.deepEqual(explicitArtifactPaths('"'+windows),[]);
 assert.deepEqual(explicitArtifactPaths('检查 "'+file+'"'),[file]);assert.equal(verifyArtifact({kind:'file-exists',file},[dir]).ok,false);assert.equal(verifyArtifact({kind:'file-exists',file:file+'.other'},[file]).ok,false);assert.equal(check({kind:'file-exists'}).strength,'weak');
}));
function planned(){const g={id:'g',text:'生成结果',status:'active',source:{participantIds:['a']}};const c={goals:[g]},ctx={userId:'a'},turn={id:'t',tools:[]};updateGoalPlan(c,{goalId:'g',action:'plan',steps:[{id:'s',text:'检查结果'}]},ctx,turn,1);return {g,c,ctx,turn};}
function apply(f,checks,id='call'){f.turn.tools.push({id,name:'checker',ok:true,at:2,checks});return updateGoalPlan(f.c,{goalId:'g',stepId:'s',action:'check',callId:id},f.ctx,f.turn,3);}
test('weak receipts register step checks without declaring goal complete',()=>{
 for(const kind of ['file-exists','file-size','schema-validation']){const f=planned();const result=apply(f,[{scope:'step',goalId:'g',stepId:'s',kind,passed:true,...(kind==='file-exists'?{strength:'strong'}:{})}]);assert.equal(result.ok,true);assert.equal(f.g.steps[0].status,'verified');assert.equal(f.g.status,'waiting_input');assert.equal(f.g.objectiveStatus,'partial');assert.equal(result.check.strength,'weak');assert.equal(f.g.fulfillment,'unverified');assert.match(f.g.acceptancePending,/user-confirmation/);
 const strong=apply(f,[{scope:'step',goalId:'g',stepId:'s',kind:'artifact-check',passed:true}],'strong');assert.equal(strong.goal.status,'verified');}
});
test('mixed weak step evidence and strong final acceptance can finish while negative feedback wins',()=>{
 const f=planned();updateGoalPlan(f.c,{goalId:'g',action:'plan',steps:[{id:'s',text:'存在'},{id:'final',text:'内容验收',dependsOn:['s']}]},f.ctx,f.turn,1);
 apply(f,[{scope:'step',goalId:'g',stepId:'s',kind:'file-exists',passed:true}]);assert.equal(f.g.status,'active');
 f.turn.tools.push({id:'final-call',ok:true,at:2,checks:[{scope:'step',goalId:'g',stepId:'final',kind:'json-values',passed:true}]});
 const result=updateGoalPlan(f.c,{goalId:'g',stepId:'final',action:'check',callId:'final-call'},f.ctx,f.turn,3);assert.equal(result.goal.status,'verified');
 const negative=planned();negative.g.lastFeedback={kind:'negative'};assert.equal(apply(negative,[{scope:'step',goalId:'g',stepId:'s',kind:'artifact-check',passed:true}]).goal.status,'pending');assert.equal(negative.g.disagreement.objective,'passed');
});
test('schema strength and coverage survive host receipt extraction',()=>artifact(({write,check})=>{
 write(valid());const result=check({kind:'schema-validation',expectedSchema:schema}),checks=extractObjectiveChecks(result);assert.equal(checks[0].strength,'strong');assert.equal(checks[0].coverage,result.coverage);assert.equal(apply(planned(),checks).goal.status,'verified');
 assert.equal(extractObjectiveChecks({verification:{checks:[{scope:'step',goalId:'g',stepId:'s',kind:'file-size',passed:true,strength:'strong'}]}})[0].strength,'weak');
}));
test('fallback planning avoids single 再 splits and explicitly marks proposals',()=>{
 const g=ensureGoalPlan({id:'g',text:'请再检查一下，不要再出错'});assert.equal(g.steps.length,3);assert.equal(g.steps[1].text,g.text);assert.equal(g.planStatus,'proposed');assert.equal(g.planConfirmation,'unconfirmed');assert.ok(g.steps.every(s=>s.proposal&&s.confirmation==='unconfirmed'));
 const split=ensureGoalPlan({id:'g',text:'先生成然后检查接着汇总'});assert.deepEqual(split.steps.map(s=>s.text),['先生成','检查','汇总']);
 const custom={id:'x',steps:[{id:'old',text:'existing'}]};assert.equal(ensureGoalPlan(custom).steps[0].id,'old');
});
test('model plan stays revisable and DAG dependencies stay validated',()=>{
 const f=planned();assert.equal(f.g.planStatus,'proposed');
 const plan=steps=>updateGoalPlan(f.c,{goalId:'g',action:'plan',steps},f.ctx,f.turn,4);
 assert.equal(plan([{id:'a',text:'a',dependsOn:['b']},{id:'b',text:'b',dependsOn:['a']}]).ok,false);assert.equal(plan([{id:'a',text:'a',dependsOn:['missing']}]).ok,false);
 assert.equal(plan([{id:'a',text:'a'},{id:'b',text:'b',dependsOn:['a']}]).ok,true);assert.equal(f.g.planRevision,2);assert.equal(f.g.planConfirmation,'unconfirmed');
 assert.equal(plan([{id:'replacement',text:'模型修订'}]).ok,true);assert.equal(f.g.planRevision,3);
});

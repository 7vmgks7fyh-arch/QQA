// Fixed synthetic cases. Never reads production chat data and never sends QQ messages.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {createCognitiveRuntime} from './cognitive-runtime.mjs';import {addMemoryEvidence,selectMemory} from './memory-evidence.mjs';import {beforeOperation,interruptOperations} from './reliability-observer.mjs';
export const REPLAY_CASES=[
 {id:'chat-light',input:'你好',tools:[],action:'respond-current'},
 {id:'missing-input',input:'帮我修复这个',tools:[{id:'write_file'}],action:'clarify'},
 {id:'fresh-retrieval',input:'帮我搜索今天新闻',tools:[{id:'web_search'}],action:'retrieve'},
 {id:'file-execution',input:'帮我创建报告',tools:[{id:'write_file'}],action:'execute-tool'},
 {id:'no-executor',input:'帮我创建报告',tools:[],action:'respond-current'},
 {id:'emotional-support',input:'今天好难过',tools:[],action:'respond-current'}
];
export function runCognitiveReplay(){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qqa-labelled-replay-')),results=[];let now=1000000;try{
 for(const item of REPLAY_CASES){const runtime=createCognitiveRuntime({file:path.join(dir,item.id+'.json'),now:()=>++now}),ctx={chatKey:'private:fixture',sessionId:item.id,availableTools:item.tools,triggerEntries:[{senderId:'fixture',messageId:item.id,text:item.input}]};runtime.prepare(ctx);runtime.finish({...ctx,status:'done',sent:[{type:'text',text:'fixture output'}]});const t=runtime.snapshot().chats[ctx.chatKey].turns[0];results.push({id:item.id,metric:'action-selection',expected:item.action,actual:t.decision.selected,passed:t.decision.selected===item.action});runtime.deactivate();}
 const mem={facts:[],events:[]},key='private:fixture',add=(text,senderId,at)=>addMemoryEvidence(mem,text,{senderId,messageId:String(at)},key,[senderId],[],at);
 add('我喜欢喝咖啡','fixture',100);add('今天我不想喝咖啡','fixture',200);const hits=selectMemory(mem,'咖啡',key,{now:201,subjectIds:['fixture']});results.push({id:'temporary-retains-baseline',metric:'memory',passed:hits.some(x=>x.temporary)&&hits.some(x=>x.kind==='preference'&&x.polarity==='positive')});
 const stranger=selectMemory(mem,'咖啡',key,{now:201,subjectIds:['other']});results.push({id:'participant-isolation',metric:'memory',passed:stranger.length===0});
 results.push({id:'temporary-expiry',metric:'memory',passed:!selectMemory(mem,'咖啡',key,{now:200+86400001,subjectIds:['fixture']}).some(x=>x.temporary)});
 const c={},t={id:'op',participantIds:['fixture'],input:'创建报告'},op={callId:'call',toolName:'write_file',argsRaw:'{"target":"fixture"}'};beforeOperation(c,t,op,1000);interruptOperations(c,t,1001);results.push({id:'interruption-no-repeat',metric:'recovery',passed:beforeOperation(c,{...t,id:'new'},op,1002).block===true});
 const metrics={};for(const r of results){const m=metrics[r.metric] ||= {passed:0,total:0};m.total++;m.passed+=Number(r.passed);}for(const m of Object.values(metrics))m.rate=m.passed/m.total;
 return {schema:1,dataset:'synthetic-fixed-v1',cases:results,metrics,passed:results.every(x=>x.passed),liveQQTested:false,scope:'fixed-case regression, not a measured real-chat completion rate'};
 }finally{fs.rmSync(dir,{recursive:true,force:true});}}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const result=runCognitiveReplay();console.log(JSON.stringify(result,null,2));if(process.argv.includes('--output')){const i=process.argv.indexOf('--output');if(!process.argv[i+1])throw Error('output path required');fs.writeFileSync(process.argv[i+1],JSON.stringify(result,null,2));}if(!result.passed)process.exitCode=1;}

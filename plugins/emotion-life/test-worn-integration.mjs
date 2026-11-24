import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const phase=process.argv[2]||'write';
const dir=process.argv[3]||fs.mkdtempSync(path.join(os.tmpdir(),'worn-integration-'));
process.env.QQ_AGENT_DATA_DIR=dir;
const mod=await import('./index.js');
const tools=new Map();
const cfg={enabled:true,injectContext:true,ownerQQ:'1000000000',adultStateEnabled:false,lewdEnabled:false};
mod.setup({config:()=>cfg,registerTool:t=>tools.set(t.id,t),log:()=>{},warn:m=>{throw new Error(m);}});
const tool=tools.get('worn_items'); assert.ok(tool,'tool registered');
const key='private:1000000000';
const ctx={kind:'private',chatKey:key,userId:'1000000000',senderId:'1000000000',triggerEntries:[{senderId:'1000000000',text:'晚饭吃什么'}]};
let checks=0;
const check=(value,msg)=>{assert.ok(value,msg);checks++;};
async function invoke(args,c=ctx){return tool.execute(c,args);}
async function prompt(c=ctx){const messages=[{role:'system',content:'测试人设'},{role:'user',content:'晚饭吃什么'}];await mod.hooks['before-llm-messages']({...c,messages});return messages[0].content;}
try {
 if(phase==='write'){
  check((await invoke({action:'wear',name:'手环',position:'左手',status:'开启',effect:'vibration',fit:'snug'})).ok,'wear');
  check((await invoke({action:'wear',name:'项链',position:'颈部',status:'佩戴中'})).ok,'second item');
  let p=await prompt(); check(p.includes('【当前佩戴事实】')&&p.includes('手环')&&p.includes('项链'),'full hook ordinary chat');
  check(/左手："手环"仍在佩戴.*局部震动/.test(p),'active effect and location enter same prompt');
  check((await invoke({action:'update',name:'手环',status:'还戴着，已关闭（保留二档）'})).ok,'off');
  p=await prompt();check(p.includes('手环')&&p.includes('关闭')&&p.includes('左手'),'off preserves wearing and position');
  check(/左手："手环"仍在佩戴.*只保留佩戴接触感/.test(p)&&!p.includes('局部震动'),'off stops effect but preserves touch');
  const before=JSON.stringify(mod.internals.ensureState(key).wornItems);
  check(!(await invoke({action:'wear',name:'错误物品'},{...ctx,kind:'group',chatKey:'group:123'})).ok,'group denied');
  check(!(await invoke({action:'wear',name:'错误物品'},{...ctx,userId:'123456',senderId:'123456',chatKey:'private:123456'})).ok,'other private denied');
  check(!(await invoke({action:'update',name:'未佩戴物品',status:'开启'})).ok,'unknown update rejected');
  check(JSON.stringify(mod.internals.ensureState(key).wornItems)===before,'failed calls preserve state');
  const disk=JSON.parse(fs.readFileSync(path.join(dir,'emotion-life','state.json'),'utf8'));
  check(disk.chats[key].wornItems.length===2,'actual disk persisted');
 }else{
  let p=await prompt();check(p.includes('手环')&&p.includes('关闭')&&p.includes('项链'),'fresh process reads persisted state');
  check(/左手："手环"仍在佩戴.*只保留佩戴接触感/.test(p)&&!p.includes('局部震动'),'passive feel reconstructed after restart');
  check((await invoke({action:'list'})).content.includes('左手'),'list after restart');
  check(!(await prompt({...ctx,kind:'group',chatKey:'group:123'})).includes('【当前佩戴事实】'),'group hook isolated');
  check(!(await prompt({...ctx,kind:'group',chatKey:'group:123'})).includes('【佩戴触感】'),'group touch isolated');
  check(!(await prompt({...ctx,userId:'123456',senderId:'123456',chatKey:'private:123456'})).includes('【当前佩戴事实】'),'other private hook isolated');
  check((await invoke({action:'remove',name:'手环'})).ok,'remove');
  p=await prompt();check(!p.includes('手环')&&p.includes('项链'),'only selected item removed');
  check(p.includes('左手：刚解除一处佩戴接触')&&/颈部："项链"仍在佩戴/.test(p),'removed part fades; other part remains worn');
  check((await invoke({action:'remove',name:'项链'})).ok,'remove final');
  p=await prompt();check(p.includes('暂无已确认记录')&&!p.includes('项链'),'empty is unknown, not fabricated wearing');
  const disk=JSON.parse(fs.readFileSync(path.join(dir,'emotion-life','state.json'),'utf8'));
  check(disk.chats[key].wornItems.length===0,'removal persisted');
 }
 console.log(JSON.stringify({phase,checks,result:'PASS',dataDir:dir}));
 process.exit(0);
}catch(e){console.error(e);process.exit(1);}

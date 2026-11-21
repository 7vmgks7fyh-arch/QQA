'use strict';
/* Same-origin, reversible DeepSeek candidate. Failure never navigates the host. */
(()=>{
const original=window.WorkspaceRig,stage=document.querySelector('#workspace-live-character'),host=document.querySelector('#workspace-character'),panel=document.querySelector('#workspace-action-panel');
if(!original||!stage||!host||!panel)return;
const media=matchMedia('(prefers-reduced-motion: reduce)'),picker=panel.querySelector('select'),legacy=[...picker.options].map(o=>[o.value,o.textContent]);
let id=null,enabled=true,pilot=false,frame=null,api=null,generation=0,debug=false,talking=false,cancelLoad=null,pageActive=true,lastFailure=null;
const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=false;label.append(check,document.createTextNode(' DeepSeek 分层大动作候选'));const note=document.createElement('small');note.textContent='当前保留原立绘手臂；实验袖片默认关闭，尚未美术验收。';panel.append(label,note);
const active=()=>pilot&&id==='deepseek'&&!!api;
const allowed=()=>enabled&&pageActive&&!document.hidden&&!document.body.classList.contains('workspace-panel-open')&&!media.matches;
function sync(){if(api)api.pause(!allowed());}
function options(){const previous=picker.value;picker.replaceChildren();for(const [value,text] of active()?Object.entries(api.catalog()):legacy){const o=document.createElement('option');o.value=value;o.textContent=text;picker.append(o);}if([...picker.options].some(o=>o.value===previous))picker.value=previous;for(const e of panel.querySelectorAll('[data-bone-picker],[data-bone-angle],[data-bone-reset]'))e.disabled=active();}
function remove(){cancelLoad?.();cancelLoad=null;try{api?.dispose();}catch{}api=null;frame?.remove();frame=null;host.classList.remove('has-layered-pilot');options();}
async function loadFrame(iframe,token){
return new Promise(resolve=>{
 let settled=false,poll=null;const timeout=setTimeout(()=>finish(null,'加载超时'),12000);
 function finish(value,reason){if(settled)return;settled=true;clearTimeout(timeout);clearTimeout(poll);iframe.onload=null;iframe.onerror=null;if(cancelLoad===cancel)cancelLoad=null;if(reason&&token===generation)lastFailure=reason;resolve(value);}
 function cancel(){finish(null);}
 cancelLoad=cancel;
 function probe(){if(token!==generation){finish(null);return;}try{const child=iframe.contentWindow;if(child?.LayeredPuppet){finish(child.LayeredPuppet);return;}}catch{finish(null,'子页面不可访问');return;}poll=setTimeout(probe,80);}
 iframe.onload=probe;iframe.onerror=()=>finish(null,'子页面加载失败');stage.append(iframe);
});}
async function select(next){
if(!['deepseek','claude','gpt','qwen'].includes(next))return false;
if(next===id&&active()){sync();return true;}
id=next;const token=++generation;remove();lastFailure=null;
if(!pilot||next!=='deepseek'){original.enabled(allowed());return original.select(next);}
// Keep the old visible character until the candidate has actually initialized.
original.enabled(false);
const iframe=document.createElement('iframe');frame=iframe;iframe.title='DeepSeek 分层候选';iframe.tabIndex=-1;iframe.setAttribute('aria-hidden','true');Object.assign(iframe.style,{position:'absolute',inset:'0',width:'100%',height:'100%',border:'0',pointerEvents:'none',background:'transparent',visibility:'hidden'});
iframe.src='/assets/layered-deepseek/preview.html?character=deepseek&sleeves=curved&cross=relaxed&shoulder=registered';
try{const response=await fetch(iframe.src,{cache:'no-store',signal:AbortSignal.timeout(5000)});if(token!==generation)return false;const policy=response.headers.get('content-security-policy')||'';if(!response.ok||!/(?:^|;)\s*frame-ancestors\s+'self'\s*(?:;|$)/.test(policy))throw Error('服务安全策略尚未更新，请完整退出并重开 QQAgent');const child=await loadFrame(iframe,token);if(token!==generation)return false;if(!child)throw Error(lastFailure||'加载取消');child.pause(true);child.pose('idle',0);child.bones(debug);child.talk(talking);api=child;iframe.style.visibility='visible';host.classList.add('has-live-rig','has-layered-pilot');options();sync();note.textContent='分层候选已加载；肩袖与鞠躬待审，可取消勾选回退。';return true;}
catch(error){if(token!==generation)return false;lastFailure=String(error.message||error);remove();note.textContent='分层候选加载失败，已回到原版；不会刷新页面。';original.enabled(allowed());return original.select(next);}
}
const facade={...original,select,enabled(value){enabled=!!value;original.enabled(active()||frame?false:allowed());sync();},play(action,opts){if(active())return allowed()?api.play(action):false;return original.play(action,opts);},gesture(action='nod'){return facade.play(action);},sequence(ids){if(active())return allowed()?api.demo():false;return original.sequence(ids);},stop(){talking=false;original.talk(false);if(active()){api.talk(false);api.play('settle');sync();}else original.stop();},talk(value){talking=!!value;original.talk(talking);api?.talk(talking);},bones(value){debug=!!value;if(active())api.bones(debug);else original.bones(debug);},inspect(){return active()?{id,ready:true,running:allowed(),renderer:'layered-pilot',deformation:{renderer:'layered-pilot'},pilot:api.inspect(),lastFailure}:{...original.inspect(),lastFailure};}};
window.WorkspaceRig=facade;
check.onchange=()=>{pilot=check.checked;void select(id||'deepseek');};panel.querySelector('[data-action-play]').onclick=()=>facade.play(picker.value);panel.querySelector('[data-action-sequence]').onclick=()=>facade.sequence(['greet','wave','point','cross','palms','stretch','settle']);panel.querySelector('[data-action-stop]').onclick=()=>facade.stop();panel.querySelector('[data-bones-visible]').onchange=e=>facade.bones(e.target.checked);
document.addEventListener('visibilitychange',sync);new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class']});media.addEventListener('change',sync);addEventListener('pagehide',()=>{pageActive=false;sync();});addEventListener('pageshow',()=>{pageActive=true;sync();});
const style=document.createElement('style');style.textContent='#workspace-character.has-layered-pilot #workspace-live-character>.actor{display:none}';document.head.append(style);
})();

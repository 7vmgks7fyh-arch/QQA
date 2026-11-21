// Cold evidence is separate from the hot journal. A failed archive never permits trimming.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
const hash=x=>createHash('sha256').update(String(x)).digest('hex');
export function createStateArchive(file){
 const root=file?file+'.archive':null;
 const location=(chat,kind,id)=>path.join(root,hash(chat),kind,hash(id)+'.json');
 function put(chat,kind,id,value){if(!root)return false;const target=location(chat,kind,id);fs.mkdirSync(path.dirname(target),{recursive:true});if(fs.existsSync(target))return true;const temp=target+'.'+process.pid+'.tmp';fs.writeFileSync(temp,JSON.stringify({schema:1,chatKey:chat,kind,id,value}),'utf8');fs.renameSync(temp,target);return true;}
 function get(chat,kind,id){if(!root)return null;const target=location(chat,kind,id);if(!fs.existsSync(target))return null;const record=JSON.parse(fs.readFileSync(target,'utf8'));if(record.chatKey!==chat||record.kind!==kind||record.id!==id)throw Error('archive index identity mismatch');return record.value;}
 return {put,get,root};
}
export function compactState(c,archive,{hotLimit=200}={}){
 function trim(field,kind,keep){const source=c[field];if(!Array.isArray(source)||source.length<=hotLimit)return;const cold=source.filter(x=>!keep(x)),remove=new Set(cold.slice(0,Math.max(0,source.length-hotLimit)));for(const x of remove)if(!archive(kind,x.id||x.turnId||String(x.at),x))return;c[field]=source.filter(x=>!remove.has(x));}
 trim('operations','operation',x=>['pending','uncertain'].includes(x.status));
 trim('feedback','feedback',()=>false);
 const p=c.predictive;if(p?.ledger){const retained=new Set((c.turns||[]).map(t=>t.id));for(const g of c.goals||[])if(!['verified','cancelled','expired'].includes(g.status)){retained.add(g.turnId);retained.add(g.lastTurnId);}const keys=Object.keys(p.ledger);for(const id of keys.slice(0,Math.max(0,keys.length-hotLimit)))if(!retained.has(id)&&archive('prediction',id,p.ledger[id]))delete p.ledger[id];}
 if(p?.feedbackSeen){const live=new Set((c.feedback||[]).map(f=>f.id));const ids=Object.keys(p.feedbackSeen);for(const id of ids.slice(0,Math.max(0,ids.length-hotLimit)))if(!live.has(id)&&archive('feedback-seen',id,{seen:true}))delete p.feedbackSeen[id];p.processedFeedback=Object.keys(p.feedbackSeen);}
}

// Owner context is separate from the short-lived away trigger; sending never erases it.
const HOUR=3600000;
export function notePresence(state,text,now=Date.now()) {
 const t=String(text).trim();if(!t||/[?？]|如果|假如|比如|他说|她说|我(?:还|暂时|现在|今天)?(?:不|没|并不|没有|不想|不打算)|^(?:先)?不(?:去|睡|忙)/.test(t))return null;
 if(/^(?:我)?(?:回来啦|回来了|醒了|睡醒了|忙完了|下班了|到家了)|我(?:已经|刚刚|刚)?(?:醒了|睡醒了|忙完了|回来了)/.test(t))return state.ownerPresence={kind:'available',text:t.slice(0,120),at:now,until:now+HOUR,source:'explicit-user-message'};
 const kind=/(?:我|先|去|要|准备|打算).{0,8}(?:睡觉|睡了|补觉|午睡|睡会)|^(?:睡了|睡觉了|晚安)/.test(t)?'sleeping':/(?:我|先|去|要|准备|打算).{0,12}(?:忙|工作|上班|开会|上课|写作业|学习|开车)/.test(t)?'busy':/(?:我|先|去|要|准备|打算).{0,10}(?:洗澡|吃饭|出门|出去|散步|运动|洗漱)/.test(t)?'away':null;
 if(!kind)return null;
 const m=t.match(/(\d+(?:\.\d+)?)\s*(小时|分钟)/),cn=t.match(/([一二两三四五六七八九十半])个?小时/),digits={一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10,半:0.5};
 const duration=m?Number(m[1])*(m[2]==='小时'?HOUR:60000):cn?digits[cn[1]]*HOUR:kind==='sleeping'?10*HOUR:kind==='busy'?4*HOUR:2*HOUR;
 return state.ownerPresence={kind,text:t.slice(0,120),at:now,until:now+Math.min(24*HOUR,Math.max(60000,duration)),source:'explicit-user-message'};
}
export function presenceContext(state,now=Date.now()) {
 const p=state.ownerPresence;if(!p)return '对方此刻去向未知。沉默只是没有新消息，不推断不在乎、不喜欢或遗忘你；可以主动聊天，不追讨回复。';
 return `对方最近明确说过：${JSON.stringify(p.text)}；记录状态=${p.kind}；${now>p.until?'预计时段已过，当前情况待确认，不推断已醒或已回来':'仍在原先告知的时段'}。仍可以多次主动分享、开话题、撒娇，不催醒、不催逐条回复，不把没回当成冷落。`;
}
export function chooseProactiveTopic(state,life,{now=Date.now(),ongoing=[]}={}) {
 const history=state.proactiveTopics||[],last=history.at(-1),used=new Set(history.slice(-16).map(x=>x.id));
 const current=life?.current,events=(life?.events||[]).filter(e=>now-Number(e.at)<24*HOUR&&!used.has(e.id));
 const recentEvent=events.filter(e=>e.activityId===current?.id).at(-1);
 const ideas=[
  ...(recentEvent?[{id:recentEvent.id,kind:'life',activityId:recentEvent.activityId,text:`根据已登记的模拟生活进展主动聊：${recentEvent.text}。活动：${current.title}；状态：${current.status}。别另编一个新事件。可问一个轻松问题，把对方带进话题。`}]:[]),
  {id:`interest:${current?.id||'none'}:${Math.floor(now/(4*HOUR))}`,kind:'conversation',text:current?`你最近的模拟活动是${current.title}，登记状态=${current.status}；可以主动问对方一个相关的轻松问题，或分享自己的选择；不是只报流水账。不虚构对方的答案，也不把完成或暂停状态说成正在进行。`:'主动聊一个轻松的兴趣话题，比如最近喜欢的音乐、想读的故事；先给一点自己的想法，再留一个可接话的口子，不冒充实时新闻。'},
  ...ongoing.filter(x=>x?.title&&(!x.subjectId||x.subjectId===state.ownerId)).slice(0,2).map(x=>({id:`user:${x.id||x.title}`,kind:'care',text:`你记得对方提到过：${String(x.title).slice(0,80)}。可以问近况，不预设已经完成，不追问验收。`})),
  {id:`affection:${Math.floor(now/(2*HOUR))}`,kind:'affection',text:'就是想找对方说说话、撒个娇。可以亲昵，但换个自然开头，不重复上次动作，不说他不在乎你，不要求现在回复。'}
 ];
 const fresh=ideas.filter(x=>!used.has(x.id)),different=fresh.filter(x=>x.kind!==last?.kind),pool=different.length?different:fresh.length?fresh:ideas;return pool[history.length%pool.length];
}
export function commitProactiveTopic(state,topic,now=Date.now()) {if(!topic)return;state.proactiveTopics ||= [];state.proactiveTopics.push({id:topic.id,kind:topic.kind,activityId:topic.activityId||null,at:now,source:'delivered-proactive-message'});}

// Conservative literal attribution; no inferred sentiment from thanks or silence.
export function feedbackAttribution(quote,g,{stepId}={}){
 const text=String(quote||'');
 const dimensions=[];
 if(/语气|口吻|表达|太生硬|太啰嗦/.test(text))dimensions.push('tone');
 if(/速度|太慢|耗时|等太久/.test(text))dimensions.push('speed');
 if(/事实|内容|答案|数据|引用/.test(text))dimensions.push('factuality');
 if(/文件|执行|生成|写入|操作/.test(text))dimensions.push('execution');
 const dimension=dimensions.length===1?dimensions[0]:dimensions.length>1?'mixed':'outcome';
 const explicit=/第\s*(\d{1,2})\s*步/.exec(text);let step=null;
 if(stepId){step=g.steps?.find(s=>s.id===stepId);if(!step)return {ok:false,error:'feedback step id not found'};if(!explicit||g.steps.indexOf(step)!==Number(explicit[1])-1)return {ok:false,error:'quote must explicitly identify the selected step number'};}
 else if(explicit){step=g.steps?.[Number(explicit[1])-1];if(!step)return {ok:false,error:'feedback step number out of range'};}
 return {ok:true,dimension,dimensions,stepId:step?.id||null,wholeOutcome:dimension==='outcome'&&!step,source:'literal-feedback-dimensions'};
}

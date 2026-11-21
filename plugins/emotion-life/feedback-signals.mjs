// Literal, conservative feedback parsing; mixed or quoted claims require explicit attribution.
export function explicitRepeat(text=''){
 const s=String(text).trim();if(/[“”「」"?？]|如果|假如|他说|她说|例如|比如/.test(s))return false;
 return s.split(/[，,。；;\n]/).some(x=>!/(?:不|别|无需|不用|不要|禁止|避免|停止).{0,8}(?:重做|重新|再次|再发)/.test(x)&&/(?:请|帮我|现在|可以|确认)?\s*(?:重新执行|再次执行|重做|再发一次|重新生成)/.test(x));
}
export function feedbackSignal(text){
 let s=String(text||'').trim();if(!s||/[?？]|如果|假如|是否|他说|她说|比如|例如|“|”|「|」|"/.test(s))return null;
 if(/(?:取消|不用做了|不用继续|不做了|放弃这个)/.test(s)&&!/(?:别|不要|不用|并非|不是).{0,3}取消/.test(s))return 'cancelled';
 // Remove negated criticism and double-negations before matching actual criticism.
 s=s.replace(/(?:并非|不是|没有|没|不)(?:很|特别|那么|太)?(?:慢|生硬|啰嗦|不满意|不准确|不正确|做错了|出错)/g,'');
 const negative=/(?:太慢|太生硬|太啰嗦|不准确|不正确|不满意|没(?:有)?(?:解决|完成|成功|生效|做好)|仍然有错|还是有错|结果不对|未解决|未完成|做错了|生成错了|写错了|执行错了|内容有误|文件有误|答案错了|数据错了)/.test(s);
 const positive=/(?:解决了|完成了|成功了|生效了|做好了|结果正确|测试通过|符合要求|问题解决|确认完成)/.test(s.replace(/(?:没|未|不)(?:有|太)?(?:解决了|完成了|成功了|生效了|做好了|符合要求)/g,''));
 if(negative&&positive)return null;return negative?'negative':positive?'positive':null;
}

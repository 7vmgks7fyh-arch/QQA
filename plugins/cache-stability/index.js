function headingAt(text, label) {
  let i = text.indexOf(label);
  while (i >= 0 && i > 0 && text[i-1] !== '\n') i = text.indexOf(label, i + label.length);
  return i;
}
const VIDEO_RULE = '▸ 视频理解\n你看到的视频画面是抽帧截图，不是连续视频：帧与帧之间发生的事你看不到。描述时用"看起来""某一帧里"这类措辞，不要断言中间的连续过程。';
export function stabilizeSystem(text) {
  if (typeof text !== 'string') return text;
  return text.replace(/(?:^|\n)▸ 视频理解\r?\n你看到的视频画面[^\r\n]*/g, '').trimEnd() + '\n' + VIDEO_RULE;
}
export function reorderUser(text) {
  if (typeof text !== 'string') return text;
  const moved = [], historyAt = headingAt(text, '【已读信息】');
  if (historyAt < 0) return text;
  let head = text.slice(0, historyAt);
  const tail = text.slice(historyAt), unreadAt = headingAt(tail, '【未读信息】');
  if (unreadAt < 0) return text;
  const stickerAt = headingAt(head, '【可用表情包】'), guideAt = stickerAt < 0 ? -1 : headingAt(head, '【引导说明】');
  if (stickerAt >= 0 && guideAt > stickerAt) { moved.push(head.slice(stickerAt, guideAt).trimEnd()); head = head.slice(0, stickerAt) + head.slice(guideAt); }
  const memoryAt = headingAt(head, '【记忆】');
  if (memoryAt >= 0) { moved.push(head.slice(memoryAt).trimEnd()); head = head.slice(0, memoryAt); }
  if (!moved.length) return text;
  return head + tail.slice(0, unreadAt) + moved.join('\n\n') + '\n\n' + tail.slice(unreadAt);
}
export const hooks = {'before-llm-messages': ({messages} = {}) => {
  if (!Array.isArray(messages)) return;
  const system=messages.find(m=>m?.role==='system');
  if (system && typeof system.content==='string') system.content=stabilizeSystem(system.content);
  const user=messages.find(m=>m?.role==='user');
  if (user && typeof user.content==='string') user.content=reorderUser(user.content);
}};
export function available() {return {ok:true};}

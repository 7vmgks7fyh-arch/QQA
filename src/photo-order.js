// 拍照先于说话：同一批工具调用里既有「拍下这里」又有 send_message 时的处理（纯函数）。
//
// ── 背景（存档里的三次穿帮）────────────────────────────────────────────────
//   11-06 02:13  先发「就长这样……困得眼睛都睁不开了」，7 秒后「诶……这个点拍不了」
//   11-06 02:51  先发「喏……就这样，被子里拍的」，两分钟后才来一张别的照片
//   11-08 17:34  「给你拍了，就这景」—— 那一轮根本没有发出任何图
// 共同原因：模型在**同一批**里既写了"拍好了"的话又调了拍照工具。工具按书写顺序执行，
// 话先发出去了，照片成没成是之后才知道的事。工具描述里再怎么叮嘱也拦不住这个顺序。
//
// ── 规则 ──────────────────────────────────────────────────────────────────
//   1. 同一批里拍照工具提到最前面执行
//   2. 照片没发出去 → 这一批里的 send_message 一律不执行，把实情告诉模型，让它重说
//   3. 照片发出去了 → 话照常发

/** 「拍下这里」工具：插件工具的 id 带前缀（her-world__snap_where_i_am）。 */
export function isSelfPhotoTool(name) {
  return /(^|__)snap_where_i_am$/.test(String(name ?? ''));
}

const nameOf = (call) => call?.function?.name ?? '';

/**
 * 把拍照调用排到这一批的最前面（其余保持原顺序）。
 * 只在"同一批里既有拍照又有 send_message"时才动顺序，别的情况原样返回同一个数组。
 */
export function photoFirst(toolCalls) {
  if (!Array.isArray(toolCalls) || toolCalls.length < 2) return toolCalls;
  const hasPhoto = toolCalls.some((c) => isSelfPhotoTool(nameOf(c)));
  const hasSend = toolCalls.some((c) => nameOf(c) === 'send_message');
  if (!hasPhoto || !hasSend) return toolCalls;
  return [
    ...toolCalls.filter((c) => isSelfPhotoTool(nameOf(c))),
    ...toolCalls.filter((c) => !isSelfPhotoTool(nameOf(c)))
  ];
}

/** 照片真的发到会话里了吗。her-world 的约定：发出后返回 _cardSent: true。 */
export function photoSucceeded(result) {
  return result?._cardSent === true;
}

/** 照片没发出去时，替同一批里的 send_message 回给模型的说明。 */
export function unsentAfterPhotoFailure(result) {
  const why = String(typeof result?.content === 'string' ? result.content : '').replace(/\s+/g, ' ').trim().slice(0, 200);
  return '这几句话没有发出去。你在同一轮里调了拍照，但照片没有发出'
    + (why ? `（拍照工具的回执：${why}）` : '')
    + '。这几句是在知道结果之前写的，里面要是有“拍好了 / 就长这样 / 给你看”之类的话就对不上了。'
    + '请按实际情况重新说：照片没发出去就别说拍了，也别编具体理由。';
}

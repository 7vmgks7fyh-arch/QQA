// 工具调用标记的识别与解析（纯函数，无依赖，方便单测）。
//
// ── 背景（2026-11-08 18:51 事故）───────────────────────────────────────────
// 模型把工具调用写成了正文，而且用的是核心解析器不认识的写法：
//
//   <tool_call>
//   <parameter name="messages">["没有不让刷呀","就是别刷到三点…"]</parameter>
//   </tool_call>
//
// parseInlineBlock 只认 <parameter=key> 且要求有 <function=…>，于是解析出 0 个调用；
// 接着回复安全网的 looseSend 按行拆句，把这三行当成"成品话"发到了主人 QQ。
//
// 这里补两样东西：
//   1. parseNamedParamBlock —— 认 name="…" 这一族写法，让那两句本来要说的话正常发出去
//   2. looksLikeToolMarkup  —— 发送前的最后防线：带工具标记的文本一律不发

/** 一段文本是不是工具调用标记（而不是要说的话）。 */
export function looksLikeToolMarkup(text) {
  const t = String(text ?? '').trim();
  if (!t) return false;
  // 任意位置出现 <tool_call> / </tool_calls> / <function_call>
  if (/<\/?\s*(?:tool_calls?|function_calls?)\b[^>]*>/i.test(t)) return true;
  // DeepSeek 的 DSML 文本标记：<｜DSML｜invoke …>（全角或半角竖线）
  if (/<\s*[｜|]\s*DSML\s*[｜|]/i.test(t)) return true;
  // 整条以调用标签开头：<parameter name="…"> / <parameter=…> / <invoke …> / <function=…>
  if (/^<\/?\s*(?:parameter|invoke)\b[^>]*>/i.test(t)) return true;
  if (/^<\/?\s*function\s*(?:=|\s+name\s*=)[^>]*>/i.test(t)) return true;
  if (/^<\/\s*function\s*>$/i.test(t)) return true;
  return false;
}

/**
 * 这次响应是不是被模型接口的内容审核拦下的（OpenAI 兼容接口：finish_reason=content_filter）。
 * 这时 message.content 是接口写的拒绝语，不是模型要说的话，绝不能当回复发出去。
 */
export function isContentFiltered(response) {
  const reason = response?.raw?.choices?.[0]?.finish_reason
    ?? response?.finishReason
    ?? response?.finish_reason;
  return String(reason ?? '').toLowerCase() === 'content_filter';
}

/**
 * 一段文本是不是接口的拒绝语（发送前的最后防线，和 looksLikeToolMarkup 同一层）。
 * 只收实际见过的原句，宁可漏也不误伤正常聊天。
 */
export function looksLikeProviderRefusal(text) {
  const t = String(text ?? '').trim();
  return /^the request was rejected because it was considered high risk\.?$/i.test(t);
}

/**
 * 解析 name="…" 写法的内联调用块（<tool_call> 标签之间的内容）。
 *
 * 支持：
 *   <invoke name="send_message"> <parameter name="messages">…</parameter> </invoke>
 *   <function name="send_message"> <parameter name="messages">…</parameter> </function>
 *   <parameter name="messages">…</parameter>            ← 没写函数名
 *
 * 没写函数名时只在参数里有 messages 的情况下推断成 send_message ——
 * 这是唯一一个"参数名就能确定是谁"的工具；其余情况返回 null，宁可不执行也不猜。
 *
 * @returns {{ name: string, args: object } | null}
 */
export function parseNamedParamBlock(block) {
  const body = String(block ?? '');
  const args = {};
  const paramRe = /<parameter\s+name\s*=\s*["']?([^"'>\s]+)["']?[^>]*>([\s\S]*?)<\/parameter>/gi;
  let pm;
  while ((pm = paramRe.exec(body)) !== null) {
    let value = pm[2].trim();
    try { value = JSON.parse(value); } catch { /* 保持原始文本 */ }
    args[pm[1]] = value;
  }
  if (!Object.keys(args).length) return null;
  const fn = body.match(/<(?:invoke|function)\s+name\s*=\s*["']?([^"'>\s]+)["']?[^>]*>/i);
  let name = fn ? fn[1].trim() : '';
  if (!name && Object.hasOwn(args, 'messages')) name = 'send_message';
  if (!name) return null;
  return { name, args };
}

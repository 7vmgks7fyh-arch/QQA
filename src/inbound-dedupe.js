// 入站消息去重：同一条 QQ 消息（同会话、同发送人、同 message_id）只入库一次。
//
// ── 背景（2026-11-10）──────────────────────────────────────────────────────
// 协议端偶尔会把同一个 message 事件连推几遍（存档里出现过 mid、ts 完全相同的
// 「记住啦」×4、「9月2号」×4）。入库处原先没有任何去重，于是：
//   · 聊天记录里同一句话出现 4 次
//   · 模型把它当成对方真的刷了 4 遍（回了「刷四遍，是怕我不信吗」）
// tools.js 的"复读闸门"只拦住了"原样复读"这一个症状，根因在这里。
//
// ── 为什么是纯函数工厂 ────────────────────────────────────────────────────
// ingestMessage 是 async 的，入库前有 await（展开合并转发、解析引用…）。
// 几份重复事件几乎同时进来时，"查存档里有没有"这种检查会全部落空 ——
// 必须在**第一个 await 之前**同步记账。所以这里只做内存记账，不碰磁盘。

/**
 * @param {object} [opts]
 * @param {number} [opts.ttlMs=600000] 记账保留时长；超过后同 id 视为新消息
 * @param {number} [opts.max=5000]     记账条数上限（防无限增长）
 * @returns {(chatKey: string, mid: any, senderId?: string, now?: number) => boolean}
 *          返回 true = 这条已经见过，调用方应直接丢弃
 */
export function createInboundDedupe({ ttlMs = 10 * 60 * 1000, max = 5000 } = {}) {
  const seen = new Map();
  return function isDuplicateInbound(chatKey, mid, senderId = '', now = Date.now()) {
    // 没有 id（拍一拍等合成事件）或 id 为 0（协议端表示"未知"）时无从判断，一律放行
    if (mid === null || mid === undefined || mid === '' || mid === 0 || mid === '0') return false;
    const key = `${chatKey}|${senderId}|${mid}`;
    const last = seen.get(key);
    if (last !== undefined && now - last < ttlMs) return true;
    seen.delete(key);          // 重新插入，保持 Map 的插入顺序 = 时间顺序
    seen.set(key, now);
    if (seen.size > max) {
      for (const [k, t] of seen) {
        if (now - t >= ttlMs) seen.delete(k);
      }
      while (seen.size > max) seen.delete(seen.keys().next().value);
    }
    return false;
  };
}

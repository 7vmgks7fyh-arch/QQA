// 一次性档位暗示账本（v2.30.2）
//
// 为什么单独放在一个文件里：
//   旧实现把「跨档」这件事记在状态文件的 thresholdSent 上，并且由自然变化 tick 提前记账。
//   结果是两条链路互相抢账：tick 先记了账，随后真正要注入提示时就判定「没跨档」，
//   提示被吞掉；而注入函数又只看「当前处在哪一档」，同一档位每轮都会重新拼一段提示，
//   于是同一个档位被反复提醒。两件事合在一起的症状就是「有时该提不提、有时又反复提」。
//
// 现在的分工：
//   · 状态文件里的 thresholdSent 仍然记录「上次已知档位」，供跨档检测使用（掉档也会更新）。
//   · 本模块记录「跨了档但还没有被注入过」的待办。跨档只入队一次；真正写进系统提示、
//     并且确认那段提示确实追加成功后，才调用 ack 消费掉。
//   · 因此同一个档位只提示一次；中途掉档再升回来会重新入队，仍然只提示一次。
//   · 这条链路不涉及任何网络请求或消息发送，纯内存 + 状态记账，不会拖慢回合。

const DEFAULT_MAX_AGE_MS = 6 * 60 * 60 * 1000; // 超过 6 小时未注入的待办自动作废，避免陈旧提示突然冒出来

function createHintLedger({ maxAgeMs = DEFAULT_MAX_AGE_MS, now = () => Date.now() } = {}) {
  /** @type {Map<string, Map<string, { at: number, stageAt: number }>>} chatKey → name → 待办 */
  const pending = new Map();
  const ledger = new Map(); // chatKey → Map<name, 上次已知档位>，仅用于本进程内的快速判断

  const bucket = (chatKey) => {
    const key = String(chatKey || 'legacy');
    let m = pending.get(key);
    if (!m) { m = new Map(); pending.set(key, m); }
    return m;
  };

  return {
    /** 记下「这个数值刚跨入某档」，等待注入。返回 true 表示这是一条新的待办。 */
    push(name, stageAt, chatKey = 'legacy') {
      const key = String(chatKey || 'legacy');
      const m = bucket(key);
      const prev = m.get(name);
      if (prev && Number(prev.stageAt) === Number(stageAt)) return false;
      m.set(name, { at: now(), stageAt: Number(stageAt) || 0 });
      return true;
    },

    /** 该数值是否有待注入的跨档。 */
    has(name, chatKey = 'legacy') {
      const m = pending.get(String(chatKey || 'legacy'));
      const item = m?.get(name);
      if (!item) return false;
      if (now() - Number(item.at || 0) > maxAgeMs) { m.delete(name); return false; }
      return true;
    },

    /** 取出待注入的档位阈值（已过期则返回 null 并顺手清理）。 */
    peek(name, chatKey = 'legacy') {
      if (!this.has(name, chatKey)) return null;
      return pending.get(String(chatKey || 'legacy'))?.get(name)?.stageAt ?? null;
    },

    /** 断言成功注入后消费掉这条待办。 */
    ack(name, stageAt, chatKey = 'legacy') {
      const m = pending.get(String(chatKey || 'legacy'));
      const item = m?.get(name);
      if (!item) return false;
      if (stageAt != null && Number(item.stageAt) !== Number(stageAt)) return false;
      m.delete(name);
      if (!m.size) pending.delete(String(chatKey || 'legacy'));
      return true;
    },

    /** 当前所有待注入的数值（按档位从高到低），已过期的即时清理。 */
    drain(chatKey = 'legacy', names = null) {
      const m = pending.get(String(chatKey || 'legacy'));
      if (!m || !m.size) return [];
      const out = [];
      for (const [name, item] of m) {
        if (names && !names.includes(name)) continue;
        if (now() - Number(item.at || 0) > maxAgeMs) { m.delete(name); continue; }
        out.push({ name, stageAt: Number(item.stageAt) || 0 });
      }
      out.sort((a, b) => b.stageAt - a.stageAt);
      return out;
    },

    /** 换聊天 / 需要重置时清空。 */
    clear(chatKey = null) {
      if (chatKey == null) { pending.clear(); ledger.clear(); return; }
      pending.delete(String(chatKey));
      ledger.delete(String(chatKey));
    },

    /** 仅供测试观测。 */
    _size(chatKey = 'legacy') { return pending.get(String(chatKey))?.size || 0; },
  };
}

export { createHintLedger, DEFAULT_MAX_AGE_MS };
export default createHintLedger;

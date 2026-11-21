// 本机模式：把"发到 QQ"换成"留在 App 里"。
//
// 为什么要有它：
//   整套运行时（编排器 / 提示词 / 记忆 / 情绪 / 工具 / 限流 / 去重）都是围绕
//   OneBot 长出来的，只有最后一步"把话发出去"依赖 QQ。想让 App 脱离 QQ 单独用，
//   最省事也最不容易出错的做法不是另写一条聊天链路，而是**换掉这一个出口** ——
//   编排器照常跑，人设、记忆、工具全都还在，只是消息落在本地存档里。
//
// 所以这个类只实现 OneBotClient 里"发送"那半边：
//   sendSegments / sendText / sendSticker / sendImage / sendPoke / call
// 真正的存档由 SendQueue 负责（它本来就会 appendSelf），这里不重复写。

let seq = 0;

export function createLocalBot({ getConfig = () => ({}), log = () => {} } = {}) {
  const nextId = () => {
    seq = (seq + 1) % 1e9;
    return -(Date.now() % 1e9) - seq;   // 负数：QQ 的 message_id 本来就可能为负
  };

  const bot = {
    // 编排器会看这两个：本地模式永远"在线"
    connected: true,
    everConnected: true,
    lastConnectError: '',
    get selfId() { return String(getConfig()?.standalone?.botQQ || ''); },
    get selfNickname() { return String(getConfig()?.persona?.botName || '小鲸鱼'); },
    get selfInfo() { return { user_id: this.selfId, nickname: this.selfNickname }; },

    async sendSegments(kind, id, segments) {
      // 真正的落档在 SendQueue 里，这里只当作"投递成功"
      const n = (segments || []).length;
      log(`[本机] ${kind}:${id} 收下 ${n} 个消息段（未发往 QQ）`);
      return { message_id: nextId() };
    },
    async sendText(kind, id, text) {
      log(`[本机] 文本 -> ${kind}:${id}：${String(text).slice(0, 40)}`);
      return { message_id: nextId() };
    },
    async sendSticker(kind, id) {
      return { message_id: nextId() };
    },
    async sendImage(kind, id) {
      return { message_id: nextId() };
    },
    async sendPoke() {
      return { message_id: nextId() };
    },

    /**
     * 本机模式没有 QQ，任何"查群列表 / 取头像 / 撤回"之类都做不了。
     * 抛一个能看懂的错误，工具层会把它当成失败返回给模型。
     */
    async call(action) {
      const error = new Error(`本机模式（未连接 QQ）不支持 ${action}`);
      error.code = 'LOCAL_MODE_UNSUPPORTED';
      throw error;
    }
  };

  return bot;
}

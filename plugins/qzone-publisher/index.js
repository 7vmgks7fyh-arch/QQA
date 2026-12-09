/**
 * qzone-publisher v1.0.0
 * 
 * 桥接 emotion-life 和 SnowLuma 的 QQ 空间发布能力。
 * emotion-life 调用 api.capability('qzone.publish', args)，
 * 本插件转发到 SnowLuma 的 send_qzone_msg OneBot 接口。
 */

let apiRef = null;
let onebotRef = null;
// 用的时候再取：activate 时宿主不传 onebot（以前因此永远是 null，每次发布都报"未连接"）。
const onebot = () => onebotRef || globalThis.__qqAgentOnebot || null;

export function setup(api) {
  apiRef = api;
  api.log('[qzone-publisher] 已加载');
}

export function activate(context) {
  // 从上下文获取 OneBot 客户端引用
  onebotRef = context?.onebot || null;
  
  if (!onebot()) {
    apiRef?.log('[qzone-publisher] OneBot 客户端还没就绪，发布时再取');
  } else {
    apiRef?.log('[qzone-publisher] OneBot 客户端已连接');
  }
}

export function dispose() {
  apiRef = null;
  onebotRef = null;
}

/**
 * 能力提供者：qzone.publish
 * 
 * 输入参数:
 *   - content: string (必需) 要发布的文字内容
 *   - images: string[] (可选) 图片路径数组，当前版本暂不支持
 *   - chatKey: string (可选) 会话标识，用于日志追踪
 * 
 * 返回值:
 *   - success: true (成功时)
 *   - postId: string (SnowLuma 返回的说说 tid)
 * 
 * 异常:
 *   发布失败时抛出 Error
 */
export const providers = {
  'qzone.publish': async (args) => {
    const { content, images = [], chatKey } = args || {};
    
    // 参数验证
    if (!content?.trim()) {
      throw new Error('发布内容不能为空');
    }
    
    // 检查 OneBot 客户端
    const ob = onebot();
    if (!ob) {
      throw new Error('OneBot 客户端未连接，无法发布空间');
    }
    
    if (!ob.connected) {
      throw new Error('OneBot 客户端未连接到 SnowLuma');
    }
    
    const logPrefix = chatKey ? `[qzone-publisher@${chatKey}]` : '[qzone-publisher]';
    
    try {
      apiRef?.log(`${logPrefix} 正在发布到 QQ 空间: ${content.slice(0, 50)}${content.length > 50 ? '...' : ''}`);
      
      // 调用 SnowLuma 的 send_qzone_msg 接口
      // SnowLuma OneBot 扩展接口定义:
      //   send_qzone_msg: { content, images?, ugc_right?, target_uins? }
      //   返回: { tid, time }
      const params = {
        content: content.trim()
      };
      
      // 如果未来支持图片，取消下面的注释
      // if (images && images.length > 0) {
      //   params.images = images;
      // }
      
      const result = await ob.call('send_qzone_msg', params);
      
      // 验证返回值
      if (!result?.tid) {
        apiRef?.error(`${logPrefix} 发布失败：SnowLuma 未返回 tid`);
        throw new Error('发布失败：未收到有效回执');
      }
      
      apiRef?.log(`${logPrefix} 发布成功，tid: ${result.tid}`);
      
      return {
        success: true,
        postId: String(result.tid),
        id: String(result.tid),  // emotion-life 也接受 id 字段
        time: result.time
      };
      
    } catch (error) {
      const errMsg = error?.message || String(error);
      apiRef?.error(`${logPrefix} 发布失败: ${errMsg}`);
      
      // 包装错误信息使其更友好
      if (errMsg.includes('未连接')) {
        throw new Error('QQ 空间发布失败：SnowLuma 未连接');
      } else if (errMsg.includes('timeout') || errMsg.includes('超时')) {
        throw new Error('QQ 空间发布超时，请稍后重试');
      } else if (errMsg.includes('403') || errMsg.includes('权限')) {
        throw new Error('QQ 空间发布失败：权限不足或账号未登录');
      } else {
        throw new Error(`QQ 空间发布失败：${errMsg}`);
      }
    }
  }
};

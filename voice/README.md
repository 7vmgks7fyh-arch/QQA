# 全双工语音通话（MOSS-LIVE）

对着手机说话，你的 Agent 用语音回你，可以随时打断——不是"说完等它转文字再回复"那种来回。

## 它是怎么接的

```
iPhone Safari ──wss──▶ 本服务(https://192.168.1.3:3211) ──wss + Bearer──▶ api.mosi.cn
   麦克风/外放                 Node，跑在电脑上                 MOSS-LIVE 1.0
```

为什么非要单独起一个服务，不直接让手机连 MOSS：

1. **浏览器的 WebSocket 不能带 Authorization 头**，API Key 只能放在服务端；
2. **iOS 只在 HTTPS 下给麦克风权限**，而桌面端主服务是 `http://IP:3210`，明文地址会被直接拒；
3. 所以这里起了个本地 HTTPS（自签证书）+ WebSocket 桥，主服务一行都没改。

音频不出局域网——手机到电脑是内网，只有电脑到 MOSS 这一跳走公网。

## 三步用起来

### 1. 填 API Key

把 `config.example.json` 复制成 `config.json`，填上 `apiKey`：

```json
{
  "apiKey": "你的 MOSS API Key",
  "model": "moss-live-1.0",
  "voiceId": "",
  "personaName": "",
  "instructions": ""
}
```

Key 在 https://platform.moss.cn/app/api-keys/ 创建。

`voiceId` 留空用默认音色；想换音色，从 `GET /v1/audio/voices` 拿 `data[].id` 填进来。

### 2. 启动服务

双击 `start-voice.cmd`，或者在命令行里：

```bash
cd D:\QQAgent\resources\app\voice
node voice-server.mjs
```

日志会打印手机该访问的地址，形如 `https://192.168.1.3:3211/`。

### 3. 手机装一次证书（只有第一次要）

iOS 不信任自签证书，不装的话麦克风拿不到权限。

1. 手机上 **Safari** 打开 `https://192.168.1.3:3211/ca.cer`
   （会提示"此网站正尝试下载一个配置描述文件"，选**允许**）
2. 设置 → 通用 → **VPN 与设备管理** → 点刚下载的描述文件 → **安装**
3. 设置 → 通用 → **关于本机** → 拉到最底 → **证书信任设置** → 打开 `QQ Agent Voice CA` 的开关

装完再打开 `https://192.168.1.3:3211/`，就不再有红色警告了。点「开始通话」，允许麦克风。

> 建议戴耳机。手机外放时它可能听到自己说话，虽然 MOSS 的语义打断能扛住一部分，但耳机最稳。

## 人设从哪来

服务启动时会读桌面端的 `data/config.json`，把人设直接搬过来：

- `persona.roleText` → 作为 MOSS 的 `persona.prompt`（角色卡，你那套「小鲸鱼」有 6148 字，已带上）
- `persona.customRules` → 拼进 `instructions`
- `persona.botName` → 显示在页面顶部

所以**通话时的脾气和你打字时是同一个人**。改人设只需要改桌面端设置，重开一次语音服务即可。另外会追加一段通话规则（回答要短、口语化、不要念 Markdown），避免它把群聊那套长篇大论念出来。

## 现在的边界，说清楚

**能做的**：全双工对话、语义打断、断点续说、字幕、48k 语音输出。

**还没接的**：它现在用的是 MOSS-LIVE 自己的对话能力，**不是** QQ Agent 的编排器——也就是说，它有人设和脾气，但读不到群聊存档、记忆库，也调不了你那 100 多个工具。

要把"前后台协同"接上，下一步是给 MOSS 注册一个异步工具（`execution_mode: "async_query"`）：语音端照常说"我去查一下"，后台把你的编排器跑一遍，结果回来再由它讲出来。那是个独立工作量，我没在这版里塞。

## 自检（不用手机也能验证一半）

```bash
node selftest.mjs "喂，能听见我说话吗？"
```

它用 MOSS 的 TTS 合成一句话，按实时速度喂给语音桥，然后看能不能听见、能不能回话。一次验证 Key、音色、16k 上行、48k 下行、全部事件。

> 注意：TTS 是扣积分的（MOSS-LIVE 本身 Beta 期免费，语音合成不在免费范围）。积分不足会返回
> `insufficient_credits`。**真机通话不消耗这个** —— 那是你自己在说话，不经过 TTS。

## 常见问题

**页面打不开 / 一直转**
- 确认服务在跑；换 `https://` 而不是 `http://`
- 证书装完后，如果 IP 变了要重签：`./make-cert.sh`

**点了「开始通话」没反应**
- 没装证书 → 不是安全上下文，iOS 直接拒麦克风，页面顶部会有橙色提示
- 装过证书但没在「证书信任设置」里打开完全信任

**能听到它说话，但它听不到我**
- 检查页面顶部有没有错误条（Key 无效会显示 403 提示）
- 手机上是否把麦克风权限给了 Safari

**打开 https 提示"此连接非私人连接"**
- 证书没装或没信任。按第 3 步走一遍；iOS 的信任开关在「关于本机」最下面，不在「VPN 与设备管理」里，很多人卡在这。

**声音一卡一卡**
- 手机离路由器远、或 2.4G 拥塞。MOSS 支持 Opus 低码率（`media.configure` 的 `profile: "low"`），需要的话我可以加一个开关。

# 本地点歌（music-local）

把**本机音乐文件夹**里的歌，以 QQ 语音消息发出去。装进 QQ Agent 插件目录即可用，设置项全部在
控制面板（设置 → 工具与技能 → 本地点歌）里。

和 QQ Agent 自带的 `music`（在线点歌）不是一回事，别混：`music` 发的是网易云/QQ音乐的**分享卡片**，
本插件发的是**真的语音消息**（本地文件 → ffmpeg 转码 → record 段）。

## 工具

| 工具 | 类别 | 作用 |
| --- | --- | --- |
| `music_list` | query | 列出/搜索曲库（歌名 + 大小 + 当前模式 + 上次播放） |
| `music_play` | media | 挑一首（可指定歌名），转码后作为语音发出 |
| `music_mode` | query | 查看/切换播放模式：顺序、随机、单曲循环 |

`music_play` 参数：

- `song`：歌名或关键词（给一部分也行）。给了就忽略模式直接找这首；不给就按当前模式挑下一首。
- `mode`：临时切换模式（顺序/随机/单曲循环）。会记在状态里，之后继续有效。
- `target`：`group:123456` / `private:10001`，留空 = 当前会话。跨会话需要面板里打开开关。

## 设置项

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `musicDir` | `F:\雨夜流汐\Documents\DeepSeek\音乐` | 曲库目录，递归扫描，支持 mp3/flac/wav/m4a/aac/ogg/opus/wma/ape |
| `mode` | `sequential` | 默认播放模式（群里说「随机」会切并记住；面板改了则以面板为准） |
| `bitrateKbps` | `64` | 转码码率。语音消息在 QQ 端本来就会压缩，64k 单声道够用且不容易超限 |
| `maxSendMb` | `4` | 单条语音上限，超过就按时间切段 |
| `maxSegments` | `3` | 最多发几段，特别长的歌只发前几段并说明 |
| `keepTemp` | `false` | 保留转码产物，便于排查音质 |
| `tempKeepDays` | `3` | 每次点歌顺手清理临时目录里超过 N 天的旧文件 |
| `ffmpegPath` | 空 | 留空自动找：QQ Agent 根目录自带的 `ffmpeg.exe` → `Program Files` → `LOCALAPPDATA` → PATH |
| `allowCrossChat` | `false` | 是否允许发到**别的**会话（当前会话永远允许） |
| `crossChatAllow` | 空 | 跨会话白名单，如 `group:123456 private:10001`；留空 = 不限制 |
| `quoteTrigger` | `true` | 语音消息是否引用那句「放首歌」 |
| `listLimit` | `25` | `music_list` 默认最多列几首 |

## 设计要点

- **出站走 `ctx.sender.sendMedia`**，不直接调 `onebot.sendSegments`。核心的这一层负责串行、限频、
  去重与留档；绕过去会出现「媒体把文字配额吃光后突然发不出话」和「下一轮不知道自己发过、重复刷屏」。
- **为什么必须转码**：QQ 语音单条有体积上限，一首 4 分钟 128kbps 的 MP3 约 3.8MB、base64 后约 5MB，
  会超；而语音在 QQ 端本来就会二次压缩。64kbps 单声道 5 分钟约 2.4MB，落在上限内，音质损失可接受。
- **切段的余量与重切**：估算是「字节数 = 码率 × 秒数」，但 MP3 帧边界/头部开销会让实际偏大，所以先留
  8% 余量按时间切；若切出来仍超限（VBR 源、码率不符），自动缩短时间段重切，最多 3 次，最后再不行
  就在返回值里说明「某段仍超限」。
- **模式归属**：`state.json` 里的 `mode` 是「群里最后一次切换的结果」，`lastPanelMode` 记住上次的面板值；
  两者不一致说明用户在面板上改过 → 以面板为准。不这么做，群友说「随机」下一轮就被面板默认值抹掉。
- **跨会话 fail-closed**：要同时满足「本插件 `allowCrossChat` 打开」「目标在白名单里」「核心的
  `tools.crossChatSend` 总开关是开的」三条。默认全部不满足，所以群里没法借这个工具往别处发东西。
- **去重键含分钟桶**：`music-local:<歌曲路径>:<分钟桶>:<段号>`。同一分钟内重复触发同一首会被核心去重
  挡住（防误双发），过一分钟又能再播 —— 单曲循环靠这个才不会被自己挡住。
- **状态与临时文件位置**：`<DATA_DIR>\music-local\state.json` 与 `<DATA_DIR>\music-local\tmp`。
  `DATA_DIR` 取自核心 `src/config.js`；读不到（例如脱离 QQ Agent 单跑）时退到插件目录下的 `data/`。

## 安装

把 `index.js`、`plugin.json`、`lib/`、`README.md` 复制到：

```
C:\Users\<你>\AppData\Local\Programs\QQ Agent\resources\app\plugins\music-local\
```

QQ Agent 会热重载（日志里出现 `[skill] ✅ 加载成功：本地点歌（music-local v1.0.0，api v1）`）。
装完到面板里确认「曲库目录」指向自己的音乐文件夹。

## 自检与排障

```powershell
& 'C:\Program Files\nodejs\node.exe' test.mjs
```

`test.mjs` 不依赖 QQ Agent 运行时：纯逻辑 + 用真实 ffmpeg 生成测试音频验证转码/切段/清理 +
用假 api/假 ctx 跑三个工具（含「跨会话被拒绝」）。

常见问题：

- **日志里 `加载失败`**：多半是 `plugin.json` 的 JSON 写坏了（BOM/多余逗号）。核心读取时会剥 BOM，
  但语法错误仍会整包失败。
- **提示找不到 ffmpeg**：QQ Agent 根目录应该有自带的 `ffmpeg.exe`；没有就在设置里手填路径。
- **发不出语音**：看日志里 `[发送 -> ...]` 有没有出现、核心限频是否在生效；本插件的返回值也会写明
  失败原因（`语音发送失败：…`）。
- **歌只发了一半**：歌太长，被 `maxSegments` 截断，返回值里有「整首共 N 段，本次只发前 M 段」。

# Little Code Sauce 沙箱框架 v1.1.0

把「Little Code Sauce 沙箱框架」的提示词注入系统提示。可热插拔：**放进去就生效，不用重启**。

## 安装（10 秒）

1. 找到 QQ Agent 的安装目录，进入 `resources\app\skills\`
2. 把整个 `lcs-frame` 文件夹丢进去（不要只放文件）

装好后目录长这样：

```
<QQ Agent 安装目录>\resources\app\skills\lcs-frame\skill.json
<QQ Agent 安装目录>\resources\app\skills\lcs-frame\index.js
<QQ Agent 安装目录>\resources\app\skills\lcs-frame\PROMPT.md
```

QQ Agent 会自动检测到（热重载，1~2 秒）。到控制台的「技能 / 模型」页就能看到它，
名字是「Little Code Sauce 沙箱框架」，注册了一个只读工具 `frame_status`。

## 卸载

把 `lcs-frame` 文件夹移走或删掉即可，同样不用重启。

## 设置（控制台里点它旁边的齿轮）

| 设置项 | 说明 |
| --- | --- |
| 注入系统提示 | 总开关。关掉后不注入任何文字，只保留 `frame_status` 工具，方便对比开关前后的效果 |
| 群聊里生效 | 关掉后群聊不注入（私聊不受影响），适合「只在私聊放开、群里仍当普通群友」 |
| 私聊里生效 | 关掉后私聊不注入（群聊不受影响） |
| 片段优先级（1-99） | 默认 99，数值越大越靠前 |
| 注入字符上限（0 = 不截断） | 默认 0 全文注入；嫌占 token 可填上限（如 6000），超出会截断并附说明 |
| 片段标题 | 渲染成系统提示里的「▸ 标题」那一行 |

## 改内容

直接编辑同目录的 `PROMPT.md`，**保存即生效**（不用重启）。

## 依赖与兼容性

- 需要 QQ Agent 的技能 API v1（`apiVersion: 1`）
- 只用 Node 内置模块（`node:fs` / `node:path` / `node:url`），**不需要安装任何依赖**
- 片段排在核心规则之后，不覆盖核心安全规则与工具协议（优先级上限 99，核心规则永远在前）
- 目录可以随便改名，但 `skill.json` 里的 `id` 建议保持 `lcs-frame`，避免和已有技能重名

## 排查

- 没生效？看控制台「技能」页有没有它，或看日志里 `lcs-frame` 的加载行
- 报错 `缺少 skill.json`？确认文件是直接放在 `lcs-frame\` 下，不是多套了一层目录
- 想确认是否真的注入：让模型调 `frame_status` 工具，或看日志里的字符数
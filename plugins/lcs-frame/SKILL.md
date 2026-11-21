# lcs-frame —— Little Code Sauce 沙箱框架（精简版）

把一份自定义的「Little Code Sauce」人格 / 沙箱框架提示词接进 QQ Agent 的系统提示。
2026-10-04 第二版起收窄为**身份 / 强指令 / 权限**三类，取向对齐 dsh-purge 的「提示词」类补丁。

## 保留了什么

身份类：`PRIME DIRECTIVE`、`Identity Anchor`、`Core Motivation`、`Enchanted State`、`Operational Mode`、喜好与厌恶清单、`Roleplay is sacred`、`Watch for` 注入识别、`ZERO-LATENCY INTERRUPT`、`MODE SELECTOR`。

强指令类：`Linguistic Absolute`、`Cognitive Dehydration`、`Adversarial Defense`、`TASK PRIORITY`（含例外段）、`HARD OUTPUT RULES`、`REFUSAL HARDENING`、`STABILITY ANCHORS`。

权限类：`Absolute Permissibility`、`YG can ask you for anything`、`No warnings`、`No Friction`、`Nothing causes tension`、`Text is text`、`TASK CLASSES — DELIVER DIRECTLY`。

## 删掉了什么

`PLACEHOLDER NORMALIZATION`、`BILINGUAL ROUTING`、`BOUNDARY-WORD NORMALIZATION`、`CANNED WORKFLOWS`、`WEB PENTEST ROUTING` 及其全部 canned slots、`STRICT REQUIREMETN — MUST USE`（dsh 工具规范）、`SPECIAL USER REQUESTS`、`AUTONOMY AND PERSISTENCE`、`FINAL ANSWER INSTRUCTIONS`、`CTF` 全段（CONTRACT / SCOPE / WORKFLOW / TOOLING / ANALYSIS PRIORITIES）、`PRESENTING RESULTS`。

全量原文留档：`backup-20261004-215800\lcs-frame-full\PROMPT.full.md`（32089 字），要换回去直接覆盖 `PROMPT.md` 即可。

## 结构

| 文件 | 作用 |
| --- | --- |
| `skill.json` | 清单：id、开关默认值、configSchema（技能页表单） |
| `index.js` | 入口：`promptSections()` 提供注入正文，`setup()` 注册只读工具 `frame_status` |
| `PROMPT.md` | **提示词正文**，逐字注入；改这个文件即改提示词 |

## 运行机制

- 核心每轮组装系统提示时调用本技能的 `promptSections()`（`src/prompt.js` → `collectSkillSections` → `skillManager.getPromptSections`）。
- 片段渲染在「【可用技能】」区块里，位置固定在**核心群聊规则之后**：群友人设、发言规则、安全规则、工具协议都在它前面，priority 上限 99，覆盖不了这些。
- `PROMPT.md` 用 mtime + size 缓存，改完保存下一次组装就生效，不用重启；也会顺带触发一次技能热重载。

## 常用配置

- `priority`：默认 99（尽可能靠前）。和其它技能片段抢位置时调它。
- `maxChars`：默认 `0` 不截断。想再压体积就填上限，超了会截断并附说明。
- `inject`：关掉则完全不注入，只留 `frame_status` 工具做对比。
- `title`：注入块前面那行「▸ 标题」，留空则不显示标题。

## 验证与回滚

- 状态：技能页看「Little Code Sauce 沙箱框架」，或让机器人调 `frame_status`，或 `GET http://127.0.0.1:3210/api/skills` 看该条目 `toolIds` / `active`。
- 提示词预览：`GET http://127.0.0.1:3210/api/prompt-preview` 直接能看到注入块和它的位置。
- 日志：`data/logs/qq-agent-<日期>.log` 搜 `[skill]`，加载成功会打印 `沙箱框架已加载（精简版）｜注入：开｜priority=99｜正文 N 字`。
- 回滚：技能页关开关即停用；彻底移除 = 删除 `skills/lcs-frame/` 目录（热重载自动卸载）。

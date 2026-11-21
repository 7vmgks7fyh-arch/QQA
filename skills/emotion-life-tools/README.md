# 情绪回复辅助 Skill

`emotion-life-tools` 是配套的 LLM Skill。它不替代 `emotion-life` 插件：插件负责每轮自动检测、状态变化、时间注入和回复完成反馈；本 Skill 只在模型需要时提供查询和回复建议。

## 工具

工具名：`emotion_life_tools__emotion_life_assist`

动作：

- `status`：读取当前会话状态、主导情绪、今日记录和连续互动信息。
- `today`：读取当前会话今日生活记录。
- `history`：读取最近 12 条状态变化。
- `advice`：根据当前状态生成自然回复指导，不生成固定模板。
- `update`：仅在用户明确要求更新且权限允许时修改当前会话状态。

查询始终按当前 `chatKey` 隔离。成人状态只有在私聊、且主插件同时启用成人状态和私聊显示时才会显示；群聊与普通查询默认隐藏。更新受 `emotion-life.allowedUserIds` 和本 Skill `allowUpdates` 双重限制。

## 安装

将本目录作为 Skill 安装到 QQ Agent 的 `skills/emotion-life-tools/`，并同时保留 `emotion-life` 插件。两个包需要分别上传：本包必须含 `skill.json`，插件包必须含 `plugin.json`。

# 自训练语音回复

这是 QQ Agent 插件市场使用的纯 JavaScript 插件。压缩包不包含人物录音、训练模型、Python、PowerShell 或其他可执行文件。

使用前需要：

1. 安装并启动本机 GPT-SoVITS API，默认地址为 `http://127.0.0.1:9880`。
2. 使用配套训练工具或 GPT-SoVITS 自己的训练界面制作音色。
3. 准备 `%LOCALAPPDATA%\QQAgentVoice\config.json`，其中包含中文或日语模型、参考音频和对应文本。
4. 在 QQ Agent 插件设置中启用本插件。

插件会直接请求本机 API，将结果转换成 16 kHz 单声道 WAV，检查长静音和残缺音频后发送为 QQ 原生语音。

只应使用本人录音或已获明确授权的声音材料。不要冒充他人、绕过身份验证或用于诈骗。

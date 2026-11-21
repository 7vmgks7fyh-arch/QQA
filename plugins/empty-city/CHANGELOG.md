# 空城计 改动日志

> **规则**（2026-09-21 用户要求）：每次改动本插件都在这里加一条，倒序（最新在最上面）。
> 每条要写清**改了什么**和**为什么** —— 只写"改了什么"的话，几个月后有人看到这段
> 奇怪的代码不敢删，也不知道删了会坏什么。版本号同步 `plugin.json` 的 `version`。

---

## [1.0.0] - 2026-09-22

**首个版本：与 AI状态查询 联动，把「今日花费」显示成 2.58万亿元**

- 新增插件 `empty-city`（空城计）：启用后，ai-status 面板图与文字卡上的
  「今日花费」显示成设置里填的文案，默认 `2.58万亿元`。
- 同时给 ai-status 开了个口子：`cost.display-override` 软依赖能力。
- 另通过 `status.empty-city` 在状态卡的「插件状态」区露一行，便于确认是否生效。

**为什么这么写**

- *为什么不直接改 ai-status 的计价*：真花多少是要拿来对账/排障的（预算、限速、
  用量曲线都建立在真实数字上）。改了它，下次自己查问题会被自己骗 —— 所以
  **只改展示层**，真实数据一个字节都不动，关掉插件立刻恢复。
- *为什么用「软依赖能力」而不是硬 requires*：本插件是娱乐向的，缺了它状态卡必须
  照常工作。写成 requires 会让 ai-status 在没装本插件时报"依赖未就绪"。
- *为什么只覆盖「今日花费」一格*：会话次数、token 用量、缓存命中率保持真值，
  是留给自己的排障锚点；全改等于伪造运行日志。
- *为什么覆盖值是字符串不是数字*：目标文案是「2.58万亿元」这种带中文单位的写法，
  走 `fmtMoney()` 会被格式化成 `¥2580000000000.00`，整活效果没了，也没法写
  「三个亿」这类说法。
- *为什么有覆盖时不显示预算行/chip*：预算占比是拿「花费 ÷ 预算」算的，
  拿虚报值算会输出「用掉 1.2e12%」，比不显示更糟。
- *默认关闭（`enabledByDefault: false`）*：它会让状态卡失真，必须是用户主动开的。

**涉及**：新增 `plugins/empty-city/{plugin.json,index.js,CHANGELOG.md}`；
改 `plugins/ai-status/index.js`（collectData 读覆盖、新增 costText()、
文字卡花费行、面板图「今日花费」格、预算行与预算 chip 加 `!d.costOverride`、
internals 导出 costText）、`plugins/ai-status/plugin.json`（版本 1.5.3、简介补能力说明）

**验证**：`node test/empty-city-test.mjs`（23 项全过：默认文案、自定义文案、
关闭时返回 null、空串兜底、文本卡/面板图渲染、预算行隐藏、门禁未公开优先、
能力声明与实现一致，以及端到端：ai-status 真走 `api.capability` 拿到覆盖值）。
已挂进 `npm test` 的回归链。
`npm run check:undef` 0 处、`npm run test:smoke` 真 bug 0、`node test/tools-skill-audit.mjs` 57/1
（剩下的 1 项是 ai-status 目录语义的老问题，与本次改动无关）

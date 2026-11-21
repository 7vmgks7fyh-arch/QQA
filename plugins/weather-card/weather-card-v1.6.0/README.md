# weather-card v1.6.0 — QQ 机器人天气卡插件

查天气回一张**天气卡图片**直接发到会话，支持多地区、定时播报、生活指数（宜/不宜）。
数据源可切换：和风天气 / wttr.in（免密钥）/ OpenWeatherMap / 自建接口。

> 本包已**脱敏**：和风 API 密钥、专属 API Host、QQ 群号均已清空或替换为占位值。
> 使用前请填入自己的凭据 —— 见下方「配置」。

---

## 一、安装

1. 把 `plugins/weather-card/` 整个目录复制到机器人项目的 `plugins/` 下：

   ```
   QQ-agent-0.4/
     plugins/
       weather-card/
         index.js
         sources.js
         plugin.json
   ```

2. 重启机器人（或等控制台热重载）。日志里看到 `weather-card v1.6.0`、插件数 +1 即加载成功。

3. 依赖：仅 Node 内置模块（`node:fs` / `node:os` / `node:path`），**无需 npm install**。
   卡片渲染走 Electron 离屏截图，只有在 Electron 环境下才会出图；拿不到图时自动降级为纯文字天气卡。

---

## 二、配置

配置写在项目 `data/config.json` 的 `skills["weather-card"]` 下，或通过控制台推送：

```bash
curl -X POST http://127.0.0.1:3210/api/config \
  -H "content-type: application/json" \
  -d '{"skills":{"weather-card":{"source":"qweather","apiKey":"你的密钥"}}}'
```

⚠️ **不要直接改 `data/config.json`** —— 程序内存里有配置缓存，直接改文件不生效，还会被控制台页面覆盖回去。

本包附 `config.example.json`，填好后照着塞进配置文件即可。

| 配置项 | 默认 | 说明 |
|---|---|---|
| `source` | `wttr` | 数据源：`qweather` / `wttr` / `openweather` / `custom` |
| `apiKey` | 空 | 和风、OpenWeather 需要；wttr 留空即可 |
| `apiHost` | 空 | **仅和风需要**。和风已废弃共享域名，改用账号专属 API Host（形如 `xxxx.re.qweatherapi.com`），在 console.qweather.com 设置页拿。只填域名，不用写 `https://` |
| `regions` | `北京` | 地区列表，逗号或换行分隔 |
| `broadcastTime` | 空 | 定时播报时间，如 `09:30,12:30,21:30` |
| `broadcastTargets` | 空 | 播报目标群号，逗号分隔 |
| `theme` | `dark` | 卡片配色 `dark` / `light` |
| `cacheMinutes` | `15` | 缓存时长 |
| `todayRange` | `true` | 今日温度区间（今天 N~M°） |
| `forecast` | `false` | 未来三天（明/后天温度、天气、降水） |
| `hourly` | `true` | 未来逐小时走势条 |
| `indices` | `false` | 生活指数：宜 / 不宜 |
| `air` | `false` | 空气质量：AQI / 等级 / PM2.5（仅和风，按经纬度查） |
| `sun` | `true` | 日落时间 |
| `dailyRequestLimit` | `300` | 每日请求上限，`0` = 不限 |
| `apiUrl` / `customMap` / `customHeaders` | 空 | 仅 `custom` 自建接口用 |

### 触发指令

QQ 里发「天气」「今天天气怎么样」「上海现在多少度」「明天会下雨吗」即可。

---

## 三、数据源与费用

| 数据源 | 密钥 | 生活指数 | 费用 |
|---|---|---|---|
| **和风天气** `qweather` | 需要（实名注册） | ✅ 有 | 按量计费：每月 5 万次免费，超出 ¥0.0007/次 |
| **wttr.in** `wttr` | 不需要 | ❌ | 免费，但国内定位可能漂到境外 |
| **OpenWeatherMap** | 需要 | ❌ | 有免费额度 |
| **自建接口** `custom` | 视接口而定 | ❌ | 自定 |

**和风省钱要点**：

- `todayRange` 和 `forecast` 来自**同一个接口** `/v7/weather/3d`，开着任意一个只花 1 次请求；想彻底省掉这次请求必须**两个都关**。
- 生活指数按「地区 + 日期」缓存，每个地区每天最多 1 次请求。
- 逐小时按「地区 + 整点」缓存，同小时复用。
- 参考用量：5 个地区 × 3 次播报，全开 ≈ 每月 2000 次以内，占免费额度 **4% 左右**。

---

## 四、测试

本包 `CHANGELOG.md` 记着每次改了什么和为什么；`test/` 下两个脚本是插件的离线测试（不含任何真实凭据，用的是假 key）：

```bash
# 依赖插件相对路径 ../plugins/weather-card/，且 index.js 会 import 项目的 src/config.js、src/util.js
# → 把这两个文件放回 QQ-agent-0.4/test/ 目录下再运行
node test/weather-source-test.mjs      # 65 项：数据源解析、缓存、开关裁剪、渲染
node test/weather-secret-audit.mjs     # 15 项：密钥泄露审计
```

`weather-secret-audit.mjs` 专门盯一件事：**接口报错时 URL 里的密钥会不会顺着报错信息流进模型、再发到 QQ 群里**。改动取数逻辑后务必跑一遍。

---

## 五、已知的坑

1. **热重载对子模块无效。** 插件加载器只给入口 `index.js` 加时间戳，Node 的 ESM 缓存会让 `sources.js` 的改动**永不生效**。
   本插件已在 `index.js` 里用 `await import('./sources.js?t=' + Date.now())` 绕开。⚠️ 但**其他插件的子模块仍需重启**才生效。
2. **开关从「关」拨到「开」时旧缓存里没那份数据。** 本插件用 `daysRequested` 标记解决：需要多日数据但缓存里没取过 → 判定未命中，立刻重取，不用等缓存过期。
3. **和风必须用专属 API Host**，填 `devapi.qweather.com` 这类旧域名会返回 `403 Invalid Host`。
4. **本地日期不能用 `toISOString()`** —— 那是 UTC，北京时间 00:00–07:59 会拿到前一天的日落。
5. **卡片右下角曾出现 2px 白线**：Electron 窗口按 `scrollHeight` 取整，实际渲染高度带亚像素，露出了默认白色窗口背景。已在截图窗口按主题设 `backgroundColor` 修复。

---

## 六、卡片上有什么

按地区一行一个：天气图标、当前温度、体感、湿度、风向风力、气压、日落；
再按开关带上今日温度区间、未来三天、逐小时走势、空气质量、宜/不宜。
卡片底部标注数据更新时刻，以及数据源实际解析到的地点（跟查询名不一致时会显示，比如「宁夏」解析成「银川」）。

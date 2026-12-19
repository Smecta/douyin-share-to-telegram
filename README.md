# 抖音分享到 Telegram（Chrome 扩展）

> 非官方 Chrome 扩展（Manifest V3，当前版本 **v3.0.2**）：在抖音网页端点「分享」或「复制链接」，自动把分享链接发送到你自己的 Telegram Bot / 群聊，并用 EverSource 解析结果增强本地历史展示。Bot Token 仅保存在浏览器本地，不上传任何数据。

## 新版（v3.0.2）变化

- **MiSans 字体深度接入**：内置小米 [MiSans](https://hyperos.mi.com/font/zh/) 官方字体（免费可商用），Regular / Medium / Demibold / Bold 四字重本地打包为 woff2（常用汉字子集，共约 3.4MB），三个界面全部文本统一渲染为 MiSans；未覆盖的生僻字自动回退系统字体，时间与统计数字启用等宽数字对齐
- **残留原生控件清零**：详情卡的播放按钮、图集下载按钮、实况徽标、链接复制按钮、播放器关闭按钮全部换成 `GlassButton` 玻璃组件；所有 emoji 占位图标（♪ 🔗 🎬 ✈ ⬇ ⧉ ↗ ✕ 👤 📢 👦 等）换成统一线条 SVG 图标
- **暗色模式全面核对**：补齐 Telegram 发送条、警告 / 成功消息的深色配色，滚动条跟随主题，图集序号 / 类型徽标增加毛玻璃 backdrop-filter
- **修复 Release zip**：此前版本的 Release zip 打包清单未包含新版 UI 产物（`liquid-glass/dist-*`），v3.0.2 起已修复

## v3.0.0 ~ v3.0.1 变化回顾

- **三个界面全部重构**：弹窗 / 设置页 / 历史页（含详情卡）从旧版原生脚本迁移到 React + 真实 [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass) 组件——彩色舞台上的折射玻璃卡片、透镜分段控件与胶囊按钮（详见 [Liquid Glass 深度绑定](#liquid-glass-深度绑定)）
- **主题切换按钮**：三个界面右上角均有太阳 / 月亮按钮，默认跟随系统，手动选择会记住并跨页面共享
- **WebGL 流动光斑背景**：原生着色器绘制的粉 / 紫 / 青光斑，玻璃会实时折射这层动态画面，切换主题时同步换色
- **功能不丢**：连接向导、历史看板、详情卡、xgplayer v3 真实预览、图集 / 实况展示、下载、重试等全部保留
- **开箱即用**：构建产物随仓库和 Release zip 提交，普通用户无需 Node / pnpm 环境
- **旧文件清理**：移除 three.js / gsap 依赖与全部旧界面脚本（app.js / bg.js / history.js 等），体积更小

从旧版升级：下载新 zip 重新加载扩展即可，本地历史与连接配置自动保留。

## 截图

| 弹窗（浅色） | 弹窗（深色） |
| --- | --- |
| ![弹窗](docs/screenshots/popup.png) | ![弹窗深色](docs/screenshots/popup-dark.png) |

| 设置页（浅色） | 历史页详情（深色） |
| --- | --- |
| ![设置页](docs/screenshots/options.png) | ![历史详情](docs/screenshots/history-detail.png) |

## Liquid Glass 深度绑定

本项目与 [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass) 是**源码级深度绑定**，不是照抄样式：

- **组件按原样引入（vendored）**：上游 `components/liquid-glass/` 目录连同玻璃折射运行时（`physics` / `refractionMap` / `runtime` / `draw` / `dom-snapshot` 等引擎文件）整体复制进仓库，**不改写组件内部实现**，并保留上游 `LICENSE`；升级上游只需整体替换该目录后重新构建
- **真实使用上游组件**：三个界面的卡片、按钮、透镜分段、胶囊按钮组、输入框、确认对话框分别来自 `GlassCard` / `GlassButton` / `GlassTabs` / `GlassButtonGroup` / `GlassInput` / `GlassDialog` 等组件；删除 / 清空 / 断开等破坏性操作的原生 `confirm()` 已全部替换为玻璃确认对话框（iOS 风格红字确认按钮），由组件内部的 `GlassLayer` 渲染真实折射，而非 CSS 模拟
- **折射依赖背景可被采样**：`GlassLayer` 每帧把组件背后的 DOM 快照为纹理（`dom-snapshot` 的 `drawImage`）再做折射变形——因此 WebGL 背景画布必须开启 `preserveDrawingBuffer: true`，且背景层避免使用 CSS filter / 阴影（快照只覆盖可绘制 DOM）。本项目为此专门用**原生 WebGL 着色器**（`webgl-bg.ts`）绘制光斑舞台，配合上游约定
- **主题系统沿用上游 token**：所有界面颜色取自上游 `styles.css` 的 `:root` / `[data-theme='dark']` CSS 变量；手动切换主题就是切换 `<html data-theme>` 并同步调用 WebGL 的 `setTheme`，玻璃折射与光斑调色板随之换色，四个入口（弹窗 / 设置 / 历史 / 系统）共用一个偏好键
- **同一组件包构建三个界面**：Vite 三入口（`popup` / `options` / `history`）共享同一份上游组件源码与 `shared.tsx`（通信、主题、WebGL 舞台、图标），`pnpm build` 一次产出三个目录，产物随仓库提交
- **字体同样深度绑定 MiSans**：`fonts/misans.css` 声明四档字重并覆盖上游 `--font-sans` / `--font-display` token，玻璃组件内的文字（按钮、分段、对话框）随 token 一起渲染为 MiSans；代码 / Token 等宽场景保留等宽拉丁字体，中文回退 MiSans

## MiSans 字体说明

- 来源：小米官方 [HyperOS 字体页](https://hyperos.mi.com/font/zh/)，免费可商用（含商业用途）
- 本项目对官方字体包做了**常用汉字子集化**（GB2312 全部汉字 + 拉丁 + 常用符号，约 8700 字符）并压缩为 woff2，四个字重共约 3.4MB，兼顾体积与显示效果
- 文件位置：`fonts/MiSans-{Regular,Medium,Demibold,Bold}.subset.woff2` + `fonts/misans.css`，由三个入口 HTML 共同加载
- 字重映射：正文 400（Regular）、强调 500（Medium）、标题 600 / 650（Demibold）、粗体 700（Bold）；未覆盖的生僻字自动回退系统字体，不影响阅读

## 功能

- **两种触发方式，都不改页面外观**：
  - 点视频/直播/图文的**原生分享图标**：分享面板照常打开，后台截获面板生成的 `v.douyin.com` 短链并自动发送
  - 点分享面板里的**原生「复制链接」**：读取抖音写入剪贴板的真实链接并发送
- **串行发送队列**：连续点击立即入队，逐个自动发送，期间可继续操作；toast 显示过程态与队列序号，结果原地替换
- **可靠取链**：MAIN world 钩子截获 `web_shorten` 响应 → 分享面板 DOM 直读 → 合成点击「复制链接」读剪贴板，三级兜底；8 秒内同内容 + 同聊天自动去重
- **EverSource 解析（始终开启）**：历史列表 / 详情卡的标题、作者、高清封面、类型、档位、体积、时长**完全来自解析结果，不做网页抓取**；解析失败只记录链接，绝不填入其它视频的数据
- **媒体预览与下载**：详情卡可预览视频（xgplayer v3 西瓜播放器）、查看图集网格 / 实况网格，并支持下载视频 / 逐张图片 / 实况（图 + 视频）到浏览器下载目录的「抖音分享」文件夹
- **历史看板**：统计（总数 / 成功 / 失败 / 成功率）、搜索、状态筛选、详情展开、复制链接 / 打开原链接、失败一键重试、单条删除 / 清空，最多保留 300 条
- 首次连接向导：创建 Bot → 验证 Token → 从最近聊天里选择目标；首次安装自动打开设置页
- 诊断日志默认记录在本地（`dy2tg_logs`，24 小时 / 400 条自动清理），便于排查取链问题

> 所有数据（`chrome.storage.local`）只存在本机，卸载扩展即全部清除。

## 快速上手（4 步）

### 第 1 步：安装扩展

1. 到本仓库 [Releases](https://github.com/Smecta/douyin-share-to-telegram/releases) 下载 `douyin-share-to-telegram.zip`（或直接 `git clone` 本仓库）
2. 解压（zip 内含 `manifest.json`）
3. Chrome 打开 `chrome://extensions` → 打开右上角「**开发者模式**」
4. 点「**加载已解压的扩展程序**」，选择内含 `manifest.json` 的目录
5. 建议把扩展图标固定到工具栏；首次安装会自动打开设置页

### 第 2 步：创建你的 Bot

Telegram 没有「个人账号直接当 Bot」这回事，需要先创建一个属于你的 Bot：

1. Telegram 搜索 **@BotFather** → 发送 `/newbot`
2. 按提示设置显示名和用户名（必须以 `bot` 结尾，例如 `my_douyin_share_bot`）
3. BotFather 返回一串 **Bot Token**（形如 `123456789:AAxxxx...`），完整复制

### 第 3 步：连接并选择发送目标

1. 打开扩展设置页 →「开始连接」→ 粘贴 Token → 验证（调用 `getMe` 确认）
2. **先给你的 Bot 随便发一条消息**（私聊发任何文字都行）——Bot 只有收到过消息，才能通过 `getUpdates` 看到这个聊天
3. 回到设置页点「刷新列表」，从列表中选择目标（你自己 / 某个群）
4. 想发到群：把 Bot 拉进群，在群里随便发一条消息，让群出现在列表里

> 发送内容固定为**纯分享链接**，不附加 @提及。如果希望群里另一个 Bot 自动处理链接，需要它关闭群隐私模式（`/setprivacy`）或设为群管理员。

### 第 4 步：开始分享

1. 打开抖音网页版（`www.douyin.com`），正常刷视频 / 图集 / 实况
2. 点视频下方的**分享图标**（面板打开即可，无需再点按钮），或点分享面板里的**复制链接**
3. 页面右下角 toast 显示发送过程与结果；连续点击自动排队逐个发送
4. 点扩展图标看最近记录，或点「查看全部」进入完整历史看板

## 界面说明

| 界面 | 入口 | 用途 |
| --- | --- | --- |
| **弹窗** | 点工具栏扩展图标 | 最近记录、成功 / 失败筛选、查看全部、进入设置 |
| **设置页** | 弹窗右上角齿轮 / 首次安装自动打开 | 三步连接向导、已连接面板（Bot / Token / 目标）、断开重连 |
| **历史页** | 「查看全部」 | 统计、搜索、状态筛选、详情展开、预览下载、重试 / 删除 |

三个界面主题一致，右上角的**太阳 / 月亮按钮**可手动切换深浅色。

**详情卡能做什么**：真实视频预览（xgplayer v3，直链被防盗链拦截时自动走 EverSource `/media` 代理重试）、图集 / 实况网格、下载视频 / 逐张图片 / 实况到浏览器「抖音分享」文件夹、复制分享链接与解析直链、打开原链接、失败一键重试、删除记录。

## 触发方式与取链机制

两种触发方式都不改变抖音页面外观：

- 点**原生分享图标**：分享面板照常打开，后台截获面板生成的 `v.douyin.com` 短链并自动发送
- 点分享面板里的**原生「复制链接」**：读取抖音写入剪贴板的真实链接并发送

取链三级兜底：MAIN world 钩子截获 `web_shorten` 响应 → 分享面板 DOM 直读 → 合成点击「复制链接」读剪贴板；8 秒内同内容 + 同聊天自动去重。任何一步失败都有 toast 提示，缺设置时点 toast 直达设置页。

## EverSource 解析（历史数据增强，始终开启）

复用 [EverSource](https://github.com/Smecta/EverSource) 项目的「官方原画直连」方案（依据 [linux.do 3041970](https://linux.do/t/topic/3041970)）：其 Cloudflare Worker 的 `/douyin` 端点完成短链展开 → 作品 ID → 详情接口并行取 `video_id` → `play(?ratio=default)` 302 拿上传级真原画，多级回退到转码最高档，**全程不需要密钥**。

解析端点已固定为 `https://eversource.chchengeng.workers.dev`（项目内置，无需在界面配置）。之所以必须经过 Worker：抖音详情接口要求浏览器禁止脚本伪造的请求头，且存在 CORS 限制，浏览器端无法直连。

行为要点：

- **Telegram 发送的内容不受解析影响，始终是原始分享链接**
- 解析结果只用于**展示数据**：历史列表 / 详情卡的标题、作者、高清封面、类型、档位、体积、时长完全来自解析结果，**不做网页抓取**
- 解析出的媒体直链仅用于详情页预览与下载，**不会发送**；详情卡里单独展示并可复制（标注「仅预览用，未发送」）
- 解析失败会退避 1.2 秒自动重试一次；仍失败则只记录链接并标注「解析失败 · 仅记录链接」，绝不填入其它视频的数据
- 抖音 CDN 直链带签名时效，过期后需重新分享一次重新解析

## 隐私

- Bot Token、目标聊天、发送历史、诊断日志全部只保存在浏览器本地（`chrome.storage.local`），卸载扩展即彻底清除
- 页面脚本只把链接传给后台，不接触 Token；所有 Telegram API 调用在 Service Worker 中完成
- 网络访问：`api.telegram.org`（发送消息）、`eversource.chchengeng.workers.dev`（解析展示数据与媒体代理）、抖音页面本身（取链）
- 不上传、不收集、不共享任何数据

## 开发者指南

目录结构：

```
douyin-share-to-telegram/
├── manifest.json          # MV3 配置（权限：storage / clipboardRead / downloads）
├── background.js          # Service Worker：消息路由、EverSource 解析、Telegram 发送、历史写入、媒体下载
├── content.js / content.css  # 抖音页面（ISOLATED）：取链、分享/复制接管、串行队列、toast、诊断日志
├── inject-main.js         # 抖音页面（MAIN，document_start）：fetch/XHR 钩子截获 web_shorten 短链
├── liquid-glass/          # liquid-glass 组件源码 + 三个界面的 React 应用
│   ├── components/liquid-glass/  # 上游组件，按原样复制，未改写（含折射引擎）
│   ├── src/               # popup.tsx / options.tsx / history.tsx + shared.tsx + webgl-bg.ts + pages.css
│   └── dist-popup/ dist-options/ dist-history/  # 已提交的构建产物，三个 HTML 各自加载
├── popup.html / options.html / history.html  # 三个界面入口（history 另加载 xgplayer）
├── fonts/                 # MiSans 官方字体（子集化 woff2 × 4 字重）+ misans.css
├── docs/screenshots/      # README 展示截图
├── lib/
│   ├── store.js           # 本地存储（配置 / 历史）
│   ├── telegram.js        # Bot API 封装
│   ├── everparse.js       # EverSource /douyin 解析、链接提取、固定端点
│   └── xgplayer.min.js / .css  # 西瓜播放器 v3（本地打包，MV3 禁止远程脚本）
└── make_icons.py / icon*.png  # 扩展图标生成脚本与图标
```

修改界面样式时，改 `liquid-glass/src/` 下的页面代码（不要直接改上游组件），然后重新构建：

```sh
cd liquid-glass
pnpm install
pnpm build
# 产物：dist-popup/popup.js · dist-options/options.js · dist-history/history.js
```

修改代码后到 `chrome://extensions` 点扩展卡片上的「重新加载」，并**刷新抖音页面**让新内容脚本接管。每次推送到 `main`，GitHub Actions 会按 `manifest.json` 的版本号自动发布 Release。

## 常见问题（FAQ）

- **群里的另一个 Bot 收不到分享链接？** 它收到的群里都是普通消息，需要那个 Bot 关闭隐私模式（对 @BotFather 发 `/setprivacy` 选 Disable）或设为群管理员。
- **详情卡显示「解析失败 · 仅记录链接」？** 抖音风控 / 限流是瞬时的，插件已自动重试过一次；不影响发送，历史里仍会记录链接。想补齐展示数据可在该视频上重新分享一次。
- **详情页里的解析直链过段时间打不开？** 抖音 CDN 直链带签名时效，属正常现象；重新分享一次即可拿到新直链。
- **升级 / 改代码后行为没变化？** 到 `chrome://extensions` 点扩展卡片「重新加载」，并**刷新抖音页面**让新内容脚本接管。
- **弹窗 / 设置页 / 历史页主题不一致？** 三页共用同一个偏好键，手动切换任意一页即全局生效；未手动切换时跟随系统。

## 致谢

- [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass) — 全部界面组件与玻璃折射引擎（上游源码 vendored，随本仓库保留其 LICENSE）
- [MiSans](https://hyperos.mi.com/font/zh/) — 小米官方字体（免费可商用，本项目使用其子集化 woff2）
- [EverSource](https://github.com/Smecta/EverSource) — 抖音官方原画直连解析方案
- [xgplayer](https://github.com/bytedance/xgplayer) — 西瓜播放器 v3（本地打包）

## 免责声明

本项目与抖音 / 字节跳动、Telegram 均无任何关联（Unofficial），仅供个人学习与自动化分享使用。使用第三方 Bot 服务时请遵守对方的服务条款。

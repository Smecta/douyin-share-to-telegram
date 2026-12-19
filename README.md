# google插件抖音分享telegram

> 非官方 Chrome 扩展（Manifest V3，当前版本 **v3.0.0**）：在抖音网页端点「分享」或「复制链接」，自动把分享链接发送到你自己的 Telegram Bot / 群聊。Bot Token 仅保存在浏览器本地，不上传任何数据。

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
- **三个界面全部使用真实 Liquid Glass 组件**：弹窗 / 设置页 / 历史页（含详情卡）均直接引入 [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass) 的 GlassCard / GlassButton / GlassTabs / GlassButtonGroup 等组件，彩色舞台上的折射玻璃与透镜分段控件
- 深色 / 浅色主题：**三个界面主题一致**，默认跟随系统，右上角均有太阳 / 月亮按钮可手动切换（选择会记住并跨页面共享）；背景是原生 WebGL 着色器绘制的缓慢流动品牌光斑（粉 / 紫 / 青），玻璃会实时折射这层动态画面并随主题同步换色
- 诊断日志默认记录在本地（`dy2tg_logs`，24 小时 / 400 条自动清理），便于排查取链问题

> 所有数据（`chrome.storage.local`）只存在本机，卸载扩展即全部清除。

## 安装

1. 到本仓库 **Releases** 下载 `douyin-share-to-telegram.zip`，或直接 `git clone` 本仓库
2. 解压（zip 为单层目录，内含 `manifest.json`）
3. Chrome 打开 `chrome://extensions`
4. 打开右上角「**开发者模式**」
5. 点「**加载已解压的扩展程序**」，选择 `douyin-share-to-telegram` 目录（注意：目录里必须直接能看到 `manifest.json`）
6. 建议把扩展图标固定到工具栏

> 修改代码或更新版本后，回到扩展页点该卡片上的「重新加载」即可生效；随后**刷新抖音页面**，让新内容脚本接管。

### 修改界面样式时

**弹窗 / 设置页 / 历史页（含详情）三个界面全部改为 React + 真实 [liquid-glass](https://github.com/bilalgursen/liquid-glass) 组件**，共享同一套 WebGL 光斑背景与主题切换。`liquid-glass/components/liquid-glass/` 是上游源码，按原样复制，不要直接改；改自己的布局在 `liquid-glass/src/`：

- `popup.tsx` / `options.tsx` / `history.tsx`：三个界面
- `shared.tsx`：扩展通信、主题、WebGL 舞台、格式化与图标
- `pages.css`：设置页 / 历史页（含详情卡）布局

重新构建（一次产出三个目录）：

```sh
cd liquid-glass
pnpm install
pnpm build
# 产物：dist-popup/popup.js · dist-options/options.js · dist-history/history.js
```

构建产物随仓库提交，普通用户无需 Node 环境。历史页仍本地加载 `lib/xgplayer.min.js`（西瓜播放器 v3），`history.html` 会先引它再引 React 产物。

## @BotFather 配置（首次使用必读）

### 第 1 步：创建你自己的 Bot

Telegram 没有"个人账号登录 Bot"这回事，必须先有一个属于你的 Bot：

1. Telegram 搜索 **@BotFather** → 发送 `/newbot`
2. 按提示设置显示名，再设置用户名（必须以 `bot` 结尾，例如 `my_douyin_share_bot`）
3. BotFather 会返回一串 **Bot Token**（形如 `123456789:AAxxxx...`），完整复制
4. 打开扩展（首次安装会自动打开设置页）→「开始连接」→ 粘贴 Token → 验证（插件会调用 `getMe` 确认）

### 第 2 步：选择发送目标

- **先给你的 Bot 随便发一条消息**（私聊里发任何文字都行）——Bot 只有收到过消息，才能通过 `getUpdates` 看到这个聊天
- 回到扩展设置页，点「刷新列表」，从列表中选择目标（你自己 / 某个群）
- 想发到群：把 Bot 拉进群，在群里随便发一条消息，让群出现在列表里

> **发送内容固定为纯分享链接**：私聊、群聊都只发链接，不附加 @提及（该配置项已下线）。如果希望群里的另一个 Bot 自动处理链接，需要它**关闭群隐私模式**（`/setprivacy`）或**设为群管理员**，否则它收不到普通群消息。

## 发送链路说明

点「分享图标」或「复制链接」后，内容脚本把任务放进串行队列，单个工人依次取链并交给后台发送：

1. **分享图标链路**：`inject-main.js` 在 MAIN world 钩住 `fetch` / `XHR`，抖音打开分享面板时会请求 `web_shorten`，响应里的短链被截获并放进事件池；队列任务按时间顺序认领（可认领比任务创建早 5 秒内的事件，超过 8 秒的陈旧事件丢弃）
2. **面板 DOM 兜底**：事件池没有链接时，直接扫描分享面板输入框 / 可见文本里的短链（面板缓存场景不发网络请求）
3. **剪贴板兜底**：以上都没有时，合成点击原生「复制链接」并轮询读取剪贴板（2.5 秒窗口，优先取与点击前不同的新内容）
4. **复制链接链路**：直接读剪贴板里的抖音链接
5. 后台校验链接 → 8 秒去重 → EverSource 解析展示数据 → 发送到 Telegram → 写入历史；任何一步失败都有 toast 提示，缺设置时点 toast 直达设置页

## EverSource 解析（历史数据增强，始终开启）

复用 [EverSource](https://github.com/Smecta/EverSource) 项目的「官方原画直连」方案（依据 [linux.do 3041970](https://linux.do/t/topic/3041970)）：其 Cloudflare Worker 的 `/douyin` 端点完成短链展开 → 作品 ID → 详情接口并行取 `video_id` → `play(?ratio=default)` 302 拿上传级真原画，并多级回退到转码最高档，**全程不需要密钥**。

解析端点已固定为 `https://eversource.chchengeng.workers.dev`（项目内置，无需也不能在界面配置）。之所以必须经过 Worker：抖音详情接口要求 `Origin` / `Referer` 等浏览器禁止脚本伪造的请求头，且存在 CORS 限制，浏览器端无法直连。

行为说明：

- **Telegram 发送的内容不受解析影响，始终是原始分享链接**（纯链接，无 @提及）
- 解析结果只用于**展示数据**：标题 / 作者 / 高清封面 / 类型 / 档位 / 体积 / 时长 / 作品 ID；封面缺失时依次取图集首图 / 实况首帧兜底
- 解析出的媒体直链单独存在 `mediaUrl`，**仅用于详情页预览与下载，不会发送**；详情卡里单独展示并可复制（标注「仅预览用，未发送」）
- 抖音风控 / 限流是瞬时的，解析失败会退避 1.2 秒自动重试一次；仍失败则**只记录链接并标注「⚠️解析失败·仅记录链接」**，绝不填入网页抓取的其它视频内容
- 视频 / 图集 / 实况三类作品分别渲染；详情页 ▶ 是真实播放器（xgplayer v3，本地打包），直链被防盗链拦截时自动走 EverSource `/media` 边缘代理重试一次
- 抖音 CDN 直链带签名时效，过期后需重新分享一次重新解析

## 使用

1. 打开抖音网页版（`www.douyin.com`），正常刷视频 / 图集 / 实况
2. 点视频下方的**分享图标**（面板打开即可，无需再点按钮），或点分享面板里的**复制链接**
3. 页面右下角 toast 显示过程态与发送结果；连续点击会排队逐个发送
4. 点扩展图标看最近 4 条记录，或在设置页 / 弹窗点「查看全部」进入完整历史看板
5. 展开详情卡可预览 / 下载媒体、复制链接、打开原链接、失败重试、删除记录

## 隐私

- Bot Token、目标聊天、发送历史、诊断日志全部只保存在浏览器本地（`chrome.storage.local`）
- 页面脚本只把链接传给后台，不接触 Token；所有 Telegram API 调用在 Service Worker 中完成
- 网络访问：`api.telegram.org`（发送消息）、`eversource.chchengeng.workers.dev`（解析展示数据与媒体代理）、抖音页面本身（取链）
- 不上传、不收集、不共享任何数据；卸载扩展即彻底清除

## 目录结构

```
douyin-share-to-telegram/
├── manifest.json          # MV3 配置（权限：storage / clipboardRead / downloads）
├── background.js          # Service Worker：消息路由、EverSource 解析、Telegram 发送、历史写入、媒体下载
├── content.js / content.css  # 抖音页面（ISOLATED）：取链、分享/复制接管、串行队列、toast
├── inject-main.js         # 抖音页面（MAIN，document_start）：fetch/XHR 钩子截获 web_shorten 短链
├── liquid-glass/          # 直接引入的 liquid-glass 组件源码 + 三个界面的 React 应用
│   ├── components/liquid-glass/  # 上游组件，按原样复制，未改写
│   ├── src/               # popup.tsx / options.tsx / history.tsx + shared.tsx + webgl-bg.ts + pages.css
│   └── dist-popup/ dist-options/ dist-history/  # 已提交的构建产物，三个 HTML 各自加载
├── popup.html / options.html / history.html  # 三个界面入口（history 另加载 xgplayer）
├── app.js / app.css / bg.js / lib/theme.js / history.js  # 旧版界面遗留文件（已不再被页面引用）
├── make_icons.py          # 扩展图标生成脚本
├── icon16/48/128.png      # 扩展图标
└── lib/
    ├── store.js           # 本地存储（配置 / 历史 / 日志）
    ├── telegram.js        # Bot API 封装
    ├── everparse.js       # EverSource /douyin 解析、链接提取、固定端点
    ├── xgplayer.min.js / .css  # 西瓜播放器 v3（本地打包，MV3 禁止远程脚本）
    └── three.min.js / gsap.min.js
```

## 免责声明

本项目与抖音 / 字节跳动、Telegram 均无任何关联（Unofficial），仅供个人学习与自动化分享使用。使用第三方 Bot 服务时请遵守对方的服务条款。

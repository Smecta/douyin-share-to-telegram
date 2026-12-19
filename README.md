# 抖音分享到 Telegram（Chrome 扩展）

> 非官方 Chrome 扩展（Manifest V3，当前版本 **v3.0.0**）：在抖音网页端点「分享」或「复制链接」，自动把分享链接发送到你自己的 Telegram Bot / 群聊，并用 EverSource 解析结果增强本地历史展示。Bot Token 仅保存在浏览器本地，不上传任何数据。

## 新版（v3.0.0）变化

- **三个界面全部重构**：弹窗 / 设置页 / 历史页（含详情卡）从旧版原生脚本迁移到 React + 真实 [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass) 组件——彩色舞台上的折射玻璃卡片、透镜分段控件与胶囊按钮
- **主题切换按钮**：三个界面右上角均有太阳 / 月亮按钮，默认跟随系统，手动选择会记住并跨页面共享
- **WebGL 流动光斑背景**：原生着色器绘制的粉 / 紫 / 青光斑，玻璃会实时折射这层动态画面，切换主题时同步换色
- **功能不丢**：连接向导、历史看板、详情卡、xgplayer v3 真实预览、图集 / 实况展示、下载、重试等全部保留
- **开箱即用**：构建产物随仓库和 Release zip 提交，普通用户无需 Node / pnpm 环境

从旧版升级：下载新 zip 重新加载扩展即可，本地历史与连接配置自动保留。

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
- 解析失败会退避 1.2 秒自动重试一次；仍失败则只记录链接并标注「⚠️解析失败·仅记录链接」，绝不填入其它视频的数据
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
├── content.js / content.css  # 抖音页面（ISOLATED）：取链、分享/复制接管、串行队列、toast
├── inject-main.js         # 抖音页面（MAIN，document_start）：fetch/XHR 钩子截获 web_shorten 短链
├── liquid-glass/          # liquid-glass 组件源码 + 三个界面的 React 应用
│   ├── components/liquid-glass/  # 上游组件，按原样复制，未改写
│   ├── src/               # popup.tsx / options.tsx / history.tsx + shared.tsx + webgl-bg.ts + pages.css
│   └── dist-popup/ dist-options/ dist-history/  # 已提交的构建产物，三个 HTML 各自加载
├── popup.html / options.html / history.html  # 三个界面入口（history 另加载 xgplayer）
├── lib/
│   ├── store.js           # 本地存储（配置 / 历史 / 日志）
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

## 免责声明

本项目与抖音 / 字节跳动、Telegram 均无任何关联（Unofficial），仅供个人学习与自动化分享使用。使用第三方 Bot 服务时请遵守对方的服务条款。

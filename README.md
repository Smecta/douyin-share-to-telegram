# google插件抖音分享telegram

> 非官方 Chrome 扩展（Manifest V3）：在抖音网页端点击原生「复制链接」，自动把纯分享短链发送到你自己的 Telegram Bot / 群聊。Bot Token 仅保存在浏览器本地，不上传任何数据。

## 功能

- 接管抖音网页端分享弹窗里的「复制链接」：读取真实短链（`v.douyin.com/...`）并自动发送
- 私聊发送**纯链接**；群聊发送自动在链接后附加 `@对方Bot`（带 mention entity，对方才能真正收到通知）
- 发送时由 EverSource Worker 解析（始终开启），历史展示数据**完全来自解析结果，不做网页抓取**
- 发送历史看板：状态徽章、错误原因、详情卡片、失败一键重试
- 首次连接向导：创建 Bot → 验证 Token → 从最近聊天里选择目标
- 深色 / 浅色主题跟随系统，WebGL 流动光斑背景
- 所有数据本地存储（`chrome.storage.local`），卸载扩展即全部清除

## 安装

1. 到本仓库 **Releases** 下载 `douyin-share-to-telegram.zip`，或直接 `git clone` 本仓库
2. 解压（zip 为单层目录，内含 `manifest.json`）
3. Chrome 打开 `chrome://extensions`
4. 打开右上角「**开发者模式**」
5. 点「**加载已解压的扩展程序**」，选择 `douyin-share-to-telegram` 目录（注意：目录里必须直接能看到 `manifest.json`）
6. 建议把扩展图标固定到工具栏

> 修改代码或更新版本后，回到扩展页点该卡片上的「重新加载」即可生效。

## @BotFather 配置（首次使用必读）

### 第 1 步：创建你自己的 Bot

Telegram 没有"个人账号登录 Bot"这回事，必须先有一个属于你的 Bot：

1. Telegram 搜索 **@BotFather** → 发送 `/newbot`
2. 按提示设置显示名，再设置用户名（必须以 `bot` 结尾，例如 `my_douyin_share_bot`）
3. BotFather 会返回一串 **Bot Token**（形如 `123456789:AAxxxx...`），完整复制
4. 打开扩展弹窗 →「开始连接」→ 设置页粘贴 Token → 验证（插件会调用 `getMe` 确认）

### 第 2 步：选择发送目标

- **先给你的 Bot 随便发一条消息**（私聊里发任何文字都行）——Bot 只有收到过消息，才能通过 `getUpdates` 看到这个聊天
- 回到扩展设置页，点「刷新聊天列表」，从列表中选择目标（你自己 / 某个群）
- 想发到群：把 Bot 拉进群，在群里随便发一条消息，让群出现在列表里

### 第 3 步：群聊里 @ 指定另一个 Bot（Bot-to-Bot 场景）

如果你的场景是"我的 Bot 在群里发链接，另一个解析 Bot 处理"：

1. **双方 Bot 都要在 @BotFather 里开启开关**：`/mybots` → 选 Bot → **Bot Settings** → **Bot-to-Bot Communication Mode** → Enabled
   - 私聊：必须双方都开，否则报 `USER_BOT_TO_BOT_DISABLED`
   - 群聊：至少一方开启即可，都开最保险
2. 扩展设置页「**群聊 @提及**」填**对方 Bot 的用户名**（不用带 `@`）
3. 之后群里发送时，链接后自动附带 `@对方Bot`（带 mention entity）
4. 两点提醒：
   - 群隐私模式下对方 Bot 只能收到 @命令和对其消息的回复；要收普通消息，需对方关闭 Group Privacy Mode 或设为群管理员
   - 对方 Bot 收到后是否解析、是否回群，取决于**它自己的程序逻辑**，Telegram 平台不保证

## EverSource 解析通道（可选，解析数据用于历史展示，不改变发送内容）

复用 [EverSource](https://github.com/Smecta/EverSource) 项目的「官方原画直连」方案（依据 [linux.do 3041970](https://linux.do/t/topic/3041970)）：其部署的 Cloudflare Worker 提供 `/douyin` 端点，短链展开 → 并行取两条 detail 拿 `video_id` → `play(?ratio=default)` 302 拿上传级真原画，多级回退到转码最高档，**全程不需要密钥**（响应带 `Access-Control-Allow-Origin: *`，扩展直接调用）。

在设置页「EverSource 解析（历史数据增强）」卡片配置：

1. 勾选「发送前解析展示数据」并保存（解析端点已固定为项目内置地址，无需填写）
2. 「测试解析」里粘贴一条抖音分享文案（自动提取其中的链接）验证，会显示类型 / 档位 / 体积

行为说明：

- **Telegram 发送的内容不受解析影响，始终是原始分享链接**（私聊纯链接，群聊按配置附 `@对方Bot`）
- 解析结果只用于**展示数据**：「最近发送」列表与历史详情卡显示解析出的真实标题 / 作者 / 高清封面 / 类型 / 档位 / 体积 / 时长
- 解析出的媒体直链单独存放（`mediaUrl`），仅用于详情页视频预览，不会发送；详情卡中可单独复制
- 解析失败（风控 / 限流 / 端点不可达）不影响发送，历史仅记录分享链接并标注「⚠️解析失败」，绝不填入页面抓取的其它视频数据
- 详情卡封面上的 ▶ 是**真实播放器**（xgplayer v3 西瓜播放器，本地打包）：解析出直链的记录可直接预览，直链失效自动经 EverSource `/media` 边缘代理重试
- 重试一律用原始分享链接重新走完整解析流程

## 使用

1. 打开抖音网页版（`www.douyin.com`），正常刷视频 / 图集 / 实况
2. 点「分享」→ 点**原生「复制链接」**
3. 插件自动读取短链并发送，页面右下角 toast 提示成功 / 失败
4. 发送历史在扩展弹窗与设置页查看；失败的记录可在详情卡里一键重试

## 隐私

- Bot Token、发送历史、目标聊天全部只保存在浏览器本地
- 插件仅访问两个外部地址：`api.telegram.org`（发送消息）、抖音页面本身（读取链接与文案）
- 不上传、不收集、不共享任何数据；卸载扩展即彻底清除

## 目录结构

```
douyin-share-to-telegram/
├── manifest.json          # MV3 配置
├── background.js          # Service Worker：消息路由、Telegram 发送、历史写入
├── content.js / .css      # 抖音页面：接管复制链接、toast 提示
├── app.js / app.css       # 弹窗与设置页 UI
├── history.js / .html     # 发送历史详情页
├── bg.js                  # three.js WebGL 背景
├── lib/
│   ├── store.js           # 本地存储（配置 / 历史）
│   ├── telegram.js        # Bot API 封装
│   ├── three.min.js       # 本地打包，MV3 禁止远程脚本
│   └── gsap.min.js
└── icon16/48/128.png
```

## 免责声明

本项目与抖音 / 字节跳动、Telegram 均无任何关联（Unofficial），仅供个人学习与自动化分享使用。使用第三方 Bot 服务时请遵守对方的服务条款。

---
title: "给静态小站绑上独立域名与留言板：从 5 块钱的 .xyz 到 Twikoo 上线"
date: "2026-11-29"
tag: "Code"
excerpt: "记录用 Spaceship 购入纯数字 .xyz 域名、接入 Cloudflare DNS、搭建 MongoDB Atlas + Vercel 版 Twikoo 评论后端，并把 GitHub Pages 迁到独立域名的完整步骤与避坑备忘。"
project: "myweb-digital-living-room"
---
今天想给这个小站里的随记、项目和角落留一个访客免登录也能留言的地方。因为站点是 Astro 纯静态构建、托管在 GitHub Pages 上，没有自带后端，最后选了轻巧克制的开源评论系统 **Twikoo**。

折腾前先测了一圈免费托管平台，发现目前几乎所有海外 Serverless 平台送的默认子域名（`*.vercel.app`、`*.netlify.app`、`*.workers.dev`）在国内直连基本都需要代理。其实破局的办法很简单：**买一个便宜的独立域名**，把评论后端和博客主站都挂到自己域名下，既不用国内备案、自动配 HTTPS，以后想再搭别的个人项目 Demo 也能免费无限开子域名。

把今天从零走通的完整流程和踩过的几个小坑记下来，方便以后自己对照，也给同样在折腾静态博客的人当个参考。

## 整体方案一览

整套架构零服务器运维，唯一花费只有域名本身（约 ¥5/年）：

- **域名注册**：Spaceship（6～9 位纯数字 `.xyz`）
- **DNS 解析**：Cloudflare（免费计划）
- **评论数据库**：MongoDB Atlas（永久免费 M0 集群，512 MB）
- **评论服务端**：Vercel 部署官方 Twikoo 模板（免费 Hobby 计划）
- **前端与主站托管**：Astro 本地打包 `twikoo` + GitHub Pages 绑定自定义域名

## 一、选一个没有续费刺客的域名

如果只是个人折腾、挂博客和子站点，`.xyz` 有一个很划算的官方特价规则：**恰好 6～9 位纯数字的 `.xyz`**（不能含字母或短横线）首年和续费常年都在 1 美元以内。相反，带字母的普通 `.xyz` 虽然首年促销便宜，次年续费通常会涨回 ¥80～¥100/年。

1. 在 [Spaceship](https://www.spaceship.com/) 搜一个顺眼的 6～9 位纯数字 `.xyz`（避免使用手机号、完整生日等隐私数字）。
2. 下单前核对购物车里的 **续费价格**，确认同样在 1 美元左右（这次实付 `JP¥107`，约 ¥5/年）。
3. 结账时**只买域名本身**，跳过主机、付费邮箱、SSL 等附加项，保留默认免费的 WHOIS 隐私保护即可。支持支付宝付款。

## 二、把域名 DNS 托管到 Cloudflare

把域名解析交给 Cloudflare，后面开子域名、配规则或免费域名邮箱都会顺手很多：

1. 登录 [Cloudflare](https://dash.cloudflare.com/)，添加刚买好的域名，选项保持默认，套餐拉到最下面选 **Free**。
2. 跳过空 DNS 扫描页后，Cloudflare 会分配 **2 个名称服务器**（形如 `xxx.ns.cloudflare.com`）。
3. 回到 Spaceship 的 **Launchpad → Domain Manager**，点进域名，找到 **Nameservers**，切换到 **Custom nameservers**，把原来的两个 `spaceship.net` 替换成 Cloudflare 给的地址并保存。
4. 回到 Cloudflare 点 **I updated my nameservers**，等几分钟状态变为绿勾 Active 即生效。

## 三、创建免费云数据库（MongoDB Atlas）

1. 打开 [MongoDB Atlas](https://www.mongodb.com/atlas) 注册登录。
   - *小坑*：如果 GitHub 账号隐藏了邮箱，用 GitHub SSO 登录会被 Atlas 拦截，直接改用 Google 或常用邮箱注册最省事。
2. 在引导页直接选左边的 **Create a free starter database（免费 M0）**：
   - **记得取消勾选 `Load a sample dataset`**，避免把 512 MB 免费空间塞满示例数据。
   - 区域保留默认的 `N. Virginia (us-east-1)` 就很合适，正好和 Vercel 默认函数机房同区，后端连库延迟极低。
3. 复制保存自动生成的数据库密码（如不小心关掉弹窗，可在左侧 **SECURITY → Database & Network Access → Database Users** 里重新设一个**纯字母数字**密码，避免特殊字符在连接串里转义出错）。
4. 在 **Clusters** 点击 `Cluster0` 右侧的 **Connect → Drivers**，复制 `mongodb+srv://...` 连接串，将里面的 `<db_password>`（**连同尖括号**）替换成真实密码。
5. **关键一步（别漏）**：进入左侧 **SECURITY → Database & Network Access → IP Access List**，点 **Add IP Address** → 选择 **Allow Access from Anywhere（`0.0.0.0/0`）** 并确认。不放行所有 IP 的话，Vercel Serverless 函数会被拦截。

## 四、用 Vercel 部署 Twikoo 并绑定评论子域名

1. 打开 [Twikoo 官网](https://twikoo.js.org/) → 快速上手 → Vercel 部署，点击一键部署按钮，将官方 `twikoojs/twikoo`（`templates/vercel-min`）克隆到自己的 GitHub 私有仓库（如 `twikoo-comments`）并创建部署。
2. 进入 Vercel 项目的 **Environment Variables**，新增一条 `Secret` 环境变量：
   - **Key**：`MONGODB_URI`
   - **Value**：上一步拼好的完整 `mongodb+srv://...` 连接串
3. **关键一步**：保存环境变量后，切到 **Deployments**，对最新一条部署点右侧 `...` → **Redeploy** 重新部署一次，环境变量才会真正生效。
4. 切到 **Domains**，添加 `comments.02123456.xyz`。
5. 回到 Cloudflare 的 **DNS → Records**，新增一条 `CNAME` 记录：
   - **Type**：`CNAME`
   - **Name**：`comments`
   - **Target**：填 Vercel 页面给出的 `*.vercel-dns-xxx.com` 目标地址
   - **Proxy status**：先关闭成 **灰色云朵（DNS only）**，方便 Vercel 自动签发 HTTPS 证书。
6. 等约 1 分钟，Vercel 域名变绿/蓝勾后，浏览器打开 `https://comments.02123456.xyz`，看到 `Twikoo 云函数运行正常` 且返回版本 `2.0.18` 即大功告成。

前端接入这边，为了避免国内访问 `jsdelivr` / `unpkg` 抽风，我直接用 `pnpm add twikoo` 把前端脚本打包进了站点，并用 `IntersectionObserver` 做了滚动懒加载（快滑到页面底部才异步加载分片），再按现有纸感配色变量重写了日间和深夜样式。所有页面都显式传入规范化路径（如 `/about/`、`/log/2026-11-29-inkpulse/`），以后再换域名评论也不会丢。

## 五、把主站 GitHub Pages 也绑到独立域名

既然主域名已经托管在 Cloudflare 了，顺手把博客主站也从 `github.io` 迁到 `02123456.xyz`：

1. 在 Cloudflare 的 **DNS → Records** 为根域名 `@` 添加 4 条 GitHub Pages 官方 `A` 记录（**代理状态先全部关成灰色云朵 `DNS only`**）：
   ```text
   185.199.108.153
   185.199.109.153
   185.199.110.153
   185.199.111.153
   ```
   再加一条 `www` 的 `CNAME` 记录指向 `hechaofeng-cell.github.io`，这样输 `www.` 也会自动 `301` 跳回主域名。
2. 到 GitHub 仓库的 **Settings → Pages → Custom domain** 填入 `02123456.xyz` 并保存，证书签好后勾选 **Enforce HTTPS**。
   - *今天踩过的坑*：如果 Cloudflare 里那 4 条 `A` 记录开着橙色小黄云（Proxied），GitHub 看到的是 Cloudflare 代理 IP，**Enforce HTTPS 会一直灰掉点不了**。把 4 条 `A` 记录改成灰色云朵 `DNS only` 后，在 GitHub Pages 点一次 `Remove` 清掉旧缓存再重新填域名保存，等几分钟就能顺利勾选上。
3. 最后在项目代码里把 `astro.config.mjs` 的 `site` 改为 `https://02123456.xyz`，补上 `public/CNAME` 文件，并同步更新站内旧链接即可。原来的 `hechaofeng-cell.github.io` 会由 GitHub 自动跳转到新域名。

## 给以后自己的收尾备忘

- **评论后台管理**：第一次上线后，第一时间点评论区标题旁的小齿轮设置管理员密码；里面还能配置博主邮箱徽章和收到新留言时的邮件提醒。
- **网页发布台重新登录**：换了新域名后，浏览器的 `localStorage` 会按域名重新隔离，首次在新域名用 `/admin/` 或 `Cmd + Shift + E` 编辑时需要重新贴一次 GitHub Token。如果忘了上次的明文，直接去 GitHub 的 Fine-grained tokens 列表里对原令牌点一次 **Regenerate token**，会保留所有仓库权限、十秒生成新串。
- **多站扩展**：现在这个域名相当于个人互联网门牌，以后再写新项目展示页或小工具，只要在 Cloudflare 里加一条新的二级子域名记录就能独立上线。

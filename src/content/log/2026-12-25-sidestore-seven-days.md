---
title: "想给自己写的 App 续七天，先登了两次 Apple 账户"
date: "2026-12-25"
tag: "Code"
tags: ["iOS", "Xcode", "SideStore", "Loon", "自签名"]
excerpt: "Mac 已经把 SideStore 装进了手机，手机上的 SideStore 却还在问我要密码。记一次从 iloader 换到 AltServer，又停在 403 的续签尝试。"
---

手机里有两个我自己写的 App，一个叫「事项提醒」，一个叫「拍照学英语」。用免费开发者账户从 Xcode 装到手机上，签名只有七天。写代码的时候经常连着 Mac，顺手跑一下就好。等到功能够用了，不再天天改代码，反倒得记住哪天要重新插线。

今天想试试，能不能让手机自己把这件事做了。

## 点了半天，AltServer 在时钟旁边

我先用 iloader 2.4.5。插上数据线，它马上认出了 iPhone，登录却一直报 `-29004`，提示认证环境可能不匹配。核对了邮箱，又换了认证服务器，还是一样。

换成 AltServer 1.8.7，双击，没窗口。再点，还是没窗口。查了进程才发现它早就在运行了，入口是 Mac 菜单栏里的一颗空心菱形。按住 Option 点它，选「Sideload .ipa」，再选手机和从 [SideStore 发布页](https://github.com/SideStore/SideStore/releases/tag/0.7.0-alpha) 下载的安装包。

这回弹窗了。还是 `-29004`。

我把 Mac 上的 Loon 断开，确认 VPN 已经断开后又试了一次，结果没变。后来翻到一条 [AltServer 同版本的问题记录](https://github.com/altstoreio/AltStore/issues/1916)，才去看 AltServer 自己记住了哪台 Anisette 认证服务器。

我的 Mac 上记住的是 StikStore。退出 AltServer，清掉它在钥匙串里的三项 Anisette 缓存，把首选服务器改成 `https://new.ani.sidestore.io`，重启后核对设置。下一次提示变成了 `-20970`，说账户信息有误。再试之后，手机桌面上终于多了 SideStore。

这期间缓存、服务器和登录输入都动过，没法把成功单独归功于哪一步。

## 装好以后，又回到了登录页

刚才没能登录的 iloader 又派上了用场。我在它的「管理配对文件」里找到 SideStore，点右边的「导入」。电脑提示成功，重新打开手机上的 App，界面看起来几乎没变。

这时才分清了三件事。AltServer 在 Mac 上完成了第一次签名和安装。配对文件让 SideStore 能与手机上的设备服务通信。以后想让它自己签名，还得在手机里的 SideStore 再登录一次。

这第二次登录，留下了三张不同的报错截图。

- **13:21，401。** 提示来自 Apple 的 PTM/TK 接口。我在 Settings → User Customizations 里关掉 On-Device Anisette，重启 SideStore。回到设置首页，Reset Pairing File 和 Connection Config 之间才多出 Anisette Servers。之前来回翻了好几遍，确实没有这一行。
- **13:29，503。** 切到远程认证后，登录框下方冒出一整段 HTML。SideStore 期待拿到认证结果，收到的却是一张写着 Service Temporarily Unavailable 的网页。
- **13:34，403。** 按照[同版本用户的反馈](https://github.com/SideStore/SideStore/issues/1745)，我在 Anisette Client Configuration 的 Client Info 里把 `macOS;` 改成 `Mac OS X;`，保留其他字段，点 Save Overrides。再登录，网页上的字换成了 Forbidden。

到这里我停了。**错误码变了三次，手机端一次也没登录成功。** 单凭这几张网页，判断不了密码是否有误，也没法确定请求在哪一步被拒绝。

## 还得给 Loon 留个位置

我平时一直开着 Loon。如果每次续签都要记得换 VPN，那就又多了一件得定期记住的事。

原先准备的 Loon 插件只有一个关键动作，把发往 `10.7.0.1` 的流量反射回手机本机。查了手机上实际安装的版本，是 3.5.4，构建号 1028。按[同版本的社区实测](https://github.com/luxvine/sidestore-loon)，这版已经移除了插件依赖的 `[IP Rewrite]`，用 Host 映射替换也没能建立连接。我没有在自己的手机上验证通过这条路。

[SideStore 官方文档](https://docs.sidestore.io/docs/installation/prerequisites)推荐用 LocalDevVPN 连接本机服务。手机上没装，当天查中国区和美国区商店也都没找到。我先把[官方备用方案](https://docs.sidestore.io/docs/advanced/alternative)里的 WireGuard 配置下载到了 Mac。文件里只给 `10.7.0.1/32` 配了路由，端点指向本机的 `127.0.0.1:51820`。这也解释了为什么续签会用到 VPN。它负责让 SideStore 访问本机服务，能否解决登录时的 403 还没有证据。

## 下次从哪里接着做

先看 SideStore 的 View Error Log，确认 403 出现在登录的哪一步。登录成功后，再连上 Wi-Fi，临时断开 Loon，测试 WireGuard。先只给 SideStore 自己续一次，到 My Apps 看有效期，再到 View Refresh Attempts 核对这次刷新有没有成功。

最后才轮到那两个自写的 App。它们仍是 Xcode 装的，还没交给 SideStore 管理。按[免费账户的三个应用名额](https://docs.sidestore.io/docs/faq.html)算，加上 SideStore 正好占满。迁移前得先备份数据，核对应用标识和签名，尤其别把「事项提醒」里已经记下的事弄丢了。

今天能确认的是安装和配对文件导入都完成了。至于那个已经亮着的绿色开关 Background Refresh，等我第一次看到到期日真的往后挪了，再来记它。

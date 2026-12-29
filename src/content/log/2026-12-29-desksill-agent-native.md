---
title: "DeskSill Agent 原生 macOS 版 v1：告别 Electron，把 Codex、Antigravity 与多智能体协作收进 13 MB 原生窗口"
date: "2026-12-29"
tag: "Code"
tags: ["DeskSill", "Swift", "SwiftUI", "macOS", "Codex", "Antigravity", "SSH", "Multi-Agent"]
excerpt: "把昨天的 Electron 实验彻底重写成纯原生 SwiftUI + AppKit 应用：用 SWR 缓存与常驻连接池解决重启重扫与 SSH 偏慢，补上 4 档原生权限浮层、可插拔外部智能体接口与同窗口 @点名 多智能体协作。"
project: "desksill-agent"
related: ["2026-12-28-desksill-agent"]
---
昨天在 Electron 版 [DeskSill](https://github.com/mmmmiss/DeskSill) 上试水 Agent 工作区时，验证了一个很直接的需求：平时同时用 Codex、Antigravity，还经常要连远程开发机，如果能在一个窗口里统一找项目、看历史、联动改文档，日常切窗口的成本会低很多。

但 Electron 套壳终究偏重，也带着不少 Windows 兼容层和多余的嵌套面板。今天干脆用 **SwiftUI + AppKit + PDFKit + QuickLook + WKWebView** 彻底重写了一版纯原生 macOS 应用——**[DeskSill Agent](https://github.com/hechaofeng-cell/DeskSill-Agent)**（零 Swift 外部依赖，打出来的 arm64 `.app` 只有约 **13 MB**），并在今天把第一版整理开源到了 GitHub。

## 从三个真实痛点下手做底层打磨

写完初版开始自己日常试用时，很快撞上了三个最影响手感的问题，顺藤摸瓜把底层都重构了一遍：

1. **为什么每次重开都要白屏重新扫描？**
   - 实测下来，本机 `codex app-server` 冷启动加列表大约 `0.46s`，而 `agy acp` 拉一次桌面端会话列表就要 `4.1s` 左右，切到「全部」数据源时更是要跑两份进程。旧版列表全存在内存里，退出重开只能从空列表重来。
   - 现在引入了 **SWR（Stale-While-Revalidate）本地磁盘缓存**（按主机、Agent、数据源与归档状态隔离存储）：打开即秒显上次列表，45 秒内免重复扫描，超期后后台静默刷新；同时把笔记加载、模型列表和磁盘目录检查全部移出主线程，侧边栏也默认隐藏已删除旧目录与冗余路径行，界面清爽很多。
2. **为什么连接 SSH 和切会话偏慢？**
   - 排查后发现两处硬伤：一是连上 SSH 后代码不小心连续触发了两次 `loadThreads`，旧的序列号机制只丢弃结果却不阻止重复进程执行；二是每次列目录、读历史、删会话都在远端重新跑一遍 shell PATH 遍历和 JSON-RPC `initialize`，用完即杀。
   - 这版新增了 **`PersistentAgentPool` 常驻 RPC 连接池**（空闲 4 分钟自动回收、断线透明重连一次、SSH 断开自动清理），并在首次 SSH 探测时顺带缓存远端 `codex` / `agy` 绝对路径与桌面端目录状态，加上 `-oGSSAPIAuthentication=no` 与请求去重，切换体验快了一个量级。
3. **为什么有的会话提示「删除失败」却看不到原因？**
   - 旧版批量删除既逐条冷启进程，又直接吞掉了底层 RPC 报错。补全完整错误码与 `stderr` 透传后，立刻抓出了两个真实场景：一是 Codex 某条会话正被后台的 ChatGPT / Codex 桌面端持有 `~/.codex/thread-writer-locks/` 写锁（`already has an active writer`），现在会直接用中文明确告知原因；二是远端 SSH 服务器上 Antigravity IDE Remote-SSH 的 `~/.gemini/antigravity` 目录没有终端登录态，界面现在会给出温和提示并附带一键拷贝 `agy acp --app-data-dir antigravity --login` 命令。

## 4 档原生权限浮层

之前输入框右下角只有「只读沙箱 / 允许项目编辑」两档单行菜单，既不够直观，也没有覆盖自动批准与完全放行场景。对照 Codex 与 Antigravity 各自的权限体系，我把两边的底层参数做了精确映射，改成了原生 `.popover` 圆角浮层卡片：

- **只读规划**：仅分析与规划，不改文件（Codex `read-only` / Antigravity `plan`）
- **请求批准**：沙箱内运行，敏感操作前询问（Codex `workspace-write + user` / Antigravity `default + --sandbox`）
- **自动批准**：自动放行常规编辑与命令，仅高风险操作询问（Codex `workspace-write + auto_review` / Antigravity `auto + --sandbox`）
- **完全访问**（红棕色高危警示）：脱离沙箱限制，直接放行文件、网络与命令（Codex `danger-full-access + never` / Antigravity 移除 `--sandbox` 并开启 `--dangerously-skip-permissions`）

## 同窗口多智能体协作与可插拔接口

> 不止把多个 Agent 塞进同一个软件，而是让它们能在同一个窗口里接力干活。

第一版里预留了完整的外部智能体扩展框架，并把协作做成独立的顶栏「**协作**」Tab（`对话 | 协作 | 笔记 | 待办`，与单聊完全隔离，但共享右侧的原生文件树和文档编辑器）：

- **可插拔智能体接口（`AgentProviderAdapter`）**：除了内置的 Codex 和 Antigravity，在「设置 → 智能体与插件」里内置了 4 类模板——**OpenAI 兼容 HTTP API**（开箱对接本机 Ollama、DeepSeek、OpenRouter 或自定义网关）、**通用 ACP 协议 CLI** 以及 **通用命令行 CLI**（支持 `{{prompt}}` / `{{cwd}}` 或 stdin 流式输出），配置以 `0600` 权限存在本地 `plugins.json`，以后要接新模型或自研脚本不用改 Swift 代码。
- **统一群聊时间线 + `@点名` 接力**：在协作室里可以直接 `@Antigravity`、`@Codex`、`@All` 或任意自定义智能体，支持**顺序接力**（前一位答完自动把上下文交给下一位）与**并行发言**，每条回复底部也带有一键「交给 `@xxx` 接力」按钮；对于有状态的会话自动只喂增量讨论记录，减少重复 Token 消耗。
- **原生支持 SSH 远端协作与防冲突保护**：协作室可以直接浏览并绑定远端 SSH 项目的任意子目录——内置的 Codex / Antigravity、勾选了远端开关的自定义 CLI/ACP 会直接经 SSH 在远端运行，而本机 HTTP API 模型（比如 Ollama）也能同步读取共享上下文一起参与讨论。同时默认保持只读协作，即使开启写权限，只要同时点名多位智能体就会自动降级为只读，防止并发改坏同一个文件。

## 快速构建

源码已全部开源至 [hechaofeng-cell/DeskSill-Agent](https://github.com/hechaofeng-cell/DeskSill-Agent)（MIT 协议），仓库已内置应用图标和离线沙箱 Word 编辑器资源，Apple Silicon Mac 上无需 Node 环境即可直接编译：

```bash
git clone https://github.com/hechaofeng-cell/DeskSill-Agent.git
cd DeskSill-Agent
swift test                         # 6 个测试套件，31 项单元测试
./scripts/build-app.sh ~/Applications
```

第一版先稳定在这里：把本机与 SSH 单聊、缓存秒开、4 档权限、同窗口多智能体协作和通用插件插槽全部跑通并有 31 项自动化测试兜底。后面准备再按实际使用频率，继续打磨协作室角色预设和更多原生细节。

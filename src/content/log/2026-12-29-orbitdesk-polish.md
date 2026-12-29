---
title: "OrbitDesk 打磨记：收紧权限边界、重写纯 SwiftUI 液态玻璃控件与防丢数据保护"
date: "2026-12-29"
tag: "Code"
tags: ["OrbitDesk", "Swift", "SwiftUI", "macOS", "Codex", "Antigravity", "安全", "Multi-Agent"]
excerpt: "从一次深度代码体检开始，把 OrbitDesk 的权限与钥匙串边界、桌面端会话索引、连点切会话卡死、液态玻璃控件二次点击失灵，以及协作室防误覆写保护一并修完并推上 GitHub。"
project: "desksill-agent"
related: ["2026-12-29-desksill-agent-native", "2026-12-29-orbitdesk-douyin"]
---
下午发完 [OrbitDesk](https://github.com/hechaofeng-cell/OrbitDesk) 的介绍视频后，趁着自己也在高频使用，给整个工程做了一轮从底层到界面的大体检。原本只想修几个顺手的小毛病，结果一路顺藤摸瓜，把安全边界、会话索引、交互手感和持久化防丢全补齐了一遍，晚上把这一版正式推上了 GitHub。

## 1. 先把权限与插件安全边界收紧

给原生 macOS 软件做「零侵入感」的启动体验，比想象中更讲究细节。之前一启动就会顺带读取 `~/Documents/OrbitDesk` 里的笔记与待办，还没点进对应页面就会弹出系统的「文稿」权限询问；这次把笔记与待办改成了**打开页面后按需加载**，提醒事项同步也只在真正启用后才初始化。

另外几处安全底线也一并补牢了：

- **密钥进钥匙串**：在设置里直接填写的外部 HTTP 插件 API Key，不再明文留存在 `plugins.json`，而是通过新增的 `PluginCredentials` 自动迁移并存入 macOS 系统钥匙串。
- **外部发送前明确确认**：自定义 OpenAI 兼容接口（比如接入外部大模型顾问）非本机地址强制要求 HTTPS，发送协作上下文前会先确认接收方；自定义命令行 CLI / ACP 插件只允许在单智能体完全访问下运行，避免多智能体混跑时权限边界失控。
- **备份与子进程收敛**：ZIP 导出只收录非隐藏 Markdown 笔记、支持的图片和待办，自动排除符号链接与私有文件；子进程管道读写统一收进 `BoundedProcess`，同时排空 `stdout` / `stderr` 并支持超时取消，避免长输出把管道顶死。

## 2. 侧边栏对齐桌面端索引，连点切会话不再卡住

用久了之后，侧边栏暴露出两个挺影响节奏的问题：

1. **项目列表和原版桌面端对不上**：Codex 里的多根目录项目在侧边栏被拆成了好几条，排序也和桌面端不一致；Antigravity 里如果有两个项目共享同一个底层 Git 目录，按路径去重时会互相吞掉。这次新增了 `LocalSessionIndex`，直接读取桌面端自己的项目索引元数据——Codex 按主根目录归并并保留侧栏排序，Antigravity 按 `project_id` 精确匹配，只把真正配置过的项目干净地列出来。
2. **快速连点不同会话会卡死**：旧实现里历史读取和发消息共用同一个常驻连接池，而且连接池等待锁和 RPC 等待不支持 Swift `Task` 取消。连点三条历史会话时，前一条慢请求能把后面的全部拖住。现在单独拆出了只读历史池 `historyPool`，并在 `PersistentAgentPool` 里补齐了完整的取消传播和中断驱逐逻辑，切到新会话时旧读任务会立刻让路。

## 3. 修掉「点第二次失灵」和「幽灵蓝框」

这次界面层踩得最深的一个坑，反而是顶部那排液态玻璃分段控件（`对话 / 协作 / 笔记 / 待办` 和 `Codex / Antigravity`）。

最早为了做拖拽滑动胶囊的阻尼感，用 AppKit 的 `NSViewRepresentable` 写了一层覆盖手势，侧栏切页又套了嵌套 `NSHostingView`。结果一上手就复现出一个非常诡异的现象：**第一次点 `Antigravity` 能切过去，再往回点就没反应了**，控制台还伴随 AppKit 的 `_NSDetectedLayoutRecursion` 告警；另外在 macOS 键盘焦点机制下，「对话」按钮还会不定时套上一个系统蓝色焦点方框。

最后干脆把复杂桥接全部删掉，彻底重写成**纯 SwiftUI 实现的 `GlassSegments`**——每个选项都是原生 `Button` 保底点击，再叠加一个 `minimumDistance: 8` 的水平 `DragGesture` 保留玻璃胶囊跟手滑动；侧栏切页改为纯 SwiftUI 懒加载 `ZStack`，主工作区容器改用 Auto Layout 约束替代 `layout()` 手动改 `frame`，并在分段控件与欢迎页按钮上统一加上 `.focusEffectDisabled()`。重新实测连点十几次切换都干脆利落，幽灵蓝框也彻底消失。

## 4. 一次惊险的误覆写，逼出了协作室防丢保护

修界面过程中还出了一次让人后背发凉的小插曲：跑 UI 验证脚本时，测试入口直接访问了 `AppModel.shared`，却没先调用 `loadCollaborationRooms()`，退出时又调用了 `shutdownAll()`。因为原代码退出时会无条件执行 `collabStore.saveSync(collabRooms)`，结果内存中还没加载出来的空数组直接把本地 `collab-rooms-v1.json` 覆写清空了。

好在远端开发机上的 Antigravity 和 Codex 会话日志都完整留着，从两边的原始日志里把整个三智能体协作室逐字还原了出来。吃一堑长一智，这次顺手给持久化层上了三道保险：

- `AppModel` 增加 `collabRoomsLoaded` 标记，未完成加载前 `persistCollabRooms()` 和 `shutdownAll()` 绝不写盘；
- `CollabRoomStore` 禁止用空数组覆盖磁盘上已有的房间文件；
- 每次覆盖包含消息记录的协作室文件前，先自动原子写入一份 `collab-rooms-v1.json.bak` 侧边备份，主文件若异常损坏会自动从 `.bak` 回退恢复。

这一版把自动化测试也扩充到了 **12 个测试套件、54 项单元测试全部通过**，包含本地索引归并、连接池取消恢复、插件安全边界和协作室防误覆写回归测试。东西越用越顺手，往往不是靠一次大重构，而是把这些真正卡过自己的细节一件件兜住。

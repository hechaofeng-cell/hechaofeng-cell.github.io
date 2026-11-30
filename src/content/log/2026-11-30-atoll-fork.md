---
title: "Atoll 二创笔记：把 Codex 监控、窗口缩略图与硬件状态塞进 macOS 刘海，再把内存砍掉 84%"
date: "2026-11-30"
tag: "Code"
excerpt: "基于开源项目 Ebullioscopic/Atoll（GPL-3.0）的个人二次开发记录：新增 Codex 本机与 SSH 远程监控/用量/通知、缩略图窗口切换器、折叠态硬件监控，并记录 2026-11-30 的全链路内存与 CPU 性能调优。"
project: "atoll-fork"
---
> **二创说明**：本项目是基于开源项目 [Ebullioscopic/Atoll](https://github.com/Ebullioscopic/Atoll)（GPL-3.0 协议）进行的个人二次开发，完整保留原项目版权声明与开源协议，源码已同步托管至 [hechaofeng-cell/Atoll](https://github.com/hechaofeng-cell/Atoll)。

MacBook 顶部的刘海平时一直空着，原版 Atoll 已经把灵动岛的基础交互、媒体控制和系统 HUD 做得很顺手了。但用久了以后，我发现自己每天高频看的东西其实就那几样：Codex 跑完了没、远程机器上的任务还在不在跑、切窗口时想看缩略图、以及扫一眼电脑当前的 CPU / 内存 / 网速和功耗。与其在菜单栏挂四五个独立小工具，不如直接基于 Atoll 做一套顺手的个人二创版，全部收进顶部刘海里。

## 在原版基础上新增的核心功能

1. **Codex 用量统计与 SSH 远程聚合**
   - 在刘海面板里接入 Codex 每日用量统计与日历视图，不仅统计本机 `~/.codex/sessions`，还支持通过免密 SSH 拉取远程开发机的 Codex 用量与活跃任务数，多机干活时不用来回切终端确认。
2. **Codex 任务实时状态点与多端完成提醒**
   - 有任务运行时，刘海侧翼亮起呼吸状态点（支持多任务计数）；
   - 任务结束瞬间触发完成动效、提示音与 macOS 右上角系统弹窗通知，并支持通过 Bark 把完成提醒同步推送到 iPhone / Apple Watch。
3. **macOS 原生缩略图窗口切换器（Window Switcher）**
   - 补齐 macOS 原生 `⌘ + Tab` 只有应用图标、没有窗口级缩略图预览的短板；
   - 支持快捷键唤出实时窗口缩略图网格、输入关键词即时过滤，以及在切换器内直接关闭单个窗口或退出应用。
4. **系统硬件状态监控融入刘海（Stats）**
   - 将 CPU、内存、网络实时速率和整机功耗（`PSTR`）直接做成刘海收起态的紧凑摘要，点击任意指标即可展开详情弹窗（进程排行、网卡详情、全量 SMC 传感器、磁盘健康等），不再需要常驻一套单独的状态栏监控软件。

## 2026-11-30 今日优化记录

今天顺着整机电源与内存排查，对 Atoll 和外围 Codex 监控脚本做了一次从架构到代码细节的深度瘦身与稳定性修复：

### 1. 收拢外部冗余脚本，全部交给 Atoll 原生接管
- 停用并禁用了原先单独挂在后台的两个 Python 守护进程：`codex-notify.py`（原本每 0.4 秒全盘递归扫 414 个历史会话，常驻占 3%～4% CPU）和 `codex-status-daemon.py`（原本每 1.5 秒读 1.28 MB 并原子覆写状态文件，常驻占 4% CPU、每天写 SSD 5.7 万次）；
- 将远程主机配置直接写入 Atoll 偏好设置，并把 macOS 右上角完成通知整合进 Atoll 原生的 `CodexTaskObserver`，同时把 SSH 等待从 `usleep` 忙等改为 `DispatchSemaphore` 事件唤醒。

### 2. 解决窗口切换器内存膨胀（`589 MB` → `94.7 MB`，下降 ~84%）
- 通过 `vmmap` 定位到 Atoll 之前内存飙到 **589 MB（峰值 963 MB）** 的头号元凶是 `WindowSwitcherManager`：`Image IO`、`IOSurface`、`CoreAnimation` 等图像缓存合计超过 270 MB——原因是后台每次切换窗口焦点都会静默给所有窗口抓高清缩略图，且关闭切换器后从不释放位图；
- 改为**仅在真正打开窗口切换器时按需抓图**，关闭 15 秒后自动释放缩略图缓存，并给每次抓图分配独立 `captureToken`，避免快速关闭再重开时旧任务退出误清掉新任务引用。

### 3. 折叠态单读 `PSTR`，压低白天常驻 CPU（`26.68%` → `18.88%`，下降 ~29%）
- 复查调用栈发现：收起态状态摘要只需要 `PSTR`（整机功耗）这 1 个传感器读数，但原先每轮都会全量轮询几十个 SMC 传感器以及 CPU 温度/频率；
- 在 `HardwareStatsCollector` 新增单一 `PSTR` 轻量读取路径，收起态只读 `PSTR`，点开详情弹窗或展开 Stats 面板时再立即触发全量采样。

### 4. 全模块补齐熄屏自动暂停与边界修复
- 为 `CodexTaskObserver`、`StatsManager`、`ClipboardManager` 和 `WindowSwitcherManager` 统一接入 `screensDidSleepNotification` / `screensDidWakeNotification`：插电熄屏时自动暂停轮询和采样（同时不触发系统休眠，SSH 与远程桌面依然随时可用），亮屏后自动恢复；
- **修复 Codex 休眠与扫描边界问题**：回调先按监控代次结清 `isScanning` / `isRemoteScanInFlight` 防止休眠后永久卡死，休眠期间读到的完成事件暂存至唤醒后补发避免丢失；同时拆分「今天/昨天热目录 5 秒快速确认水位线」与「历史目录 30 秒全量回溯水位线」，既保证普通任务 5 秒内即时通知，又不漏掉恢复多天前旧会话的完成事件；
- **修复唤醒首帧网卡速率尖峰**：唤醒恢复采样时同步重置各网卡计数器与 CPU 采样基线；
- 清理了磁盘上 1.3 GB 历史备份包与构建副本，重新编译 `Release` 版安装到 `/Applications/Atoll.app`，并将本轮源码与改动完整开源上传至 [hechaofeng-cell/Atoll](https://github.com/hechaofeng-cell/Atoll)。

| 指标 | 优化前 | 今日优化后实测 |
| :--- | :---: | :---: |
| **Atoll 物理内存** | `589.2 MB`（峰值 `963.0 MB`） | **`94.7 MB`**（峰值 `152.5 MB`） |
| **白天 30s 常驻平均 CPU** | `26.68%` | **`18.88%`**（空闲最低 `1.60%`） |
| **外挂 Python 后台进程** | 2 个（合计 ~8% CPU） | **0 个** |

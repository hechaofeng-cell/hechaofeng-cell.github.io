---
title: "InkPulse：把截图里的公式粘进 WPS，再改一个分子"
date: "2027-01-01"
tag: "Code"
tags: ["InkPulse", "WPS", "macOS", "LaTeX", "Pandoc"]
excerpt: "从论文里截了三行带编号的公式。直到我在另一份文档里把分子从 1 改成 21，才算把「复制公式」做完。"
project: "inkpulse"
related: ["2026-12-31-inkpulse-siri", "2026-11-29-inkpulse"]
---

今天给 [InkPulse](https://github.com/hechaofeng-cell/InkPulse) 的识图功能做了个小测试。打开一份空白的 WPS 文档，按 ⌘V，点进第一行的分子，在 1 前面敲一个 2。

为了让这个 2 落在分数线上面，我改了好几次复制按钮。

## 三次粘贴

手头的截图有三行公式，每行都有分式、求和符号和编号。第一次识别完，右边是一大段 LaTeX。复制到正文，连 `\frac` 都原样跟了过来。预览也报错，排版器不接受在 `aligned` 里直接写 `\tag`。

把编号单独排好，再转成高清图片，第二次粘贴看着已经很像原文。可一点分子，选中的却是整张图。

第三次试富文本。我特意把例子缩到只剩一个分式，分子是 x，分母是 y。粘进 Mac 版 WPS，纸上只剩并排的 xy。

## 让 WPS 自己复制一次

平时从一份 DOCX 里复制公式到另一份，粘过去还能接着改。于是我给浮窗也借了一份文档。

现在，InkPulse 用本机的 Pandoc 把识别结果转成 Office 原生公式，写进临时 DOCX。WPS 加载项在后台打开这份文档，复制公式，关掉文档，再清理临时文件。复制时还要避开最后一个段落标记，免得连换行一起带过去。

再试开头那三行，分子变成了 21。分母还在分数线下面，另外两行和三个编号也都没动。

## 从 PDF 到论文正文

按 ⌥ 空格打开全局浮窗，选「识图 → 公式」，截取需要的区域。核对预览后点「复制可编辑公式」，回到 WPS 文字正文按 ⌘V。想修正识别结果，点「编辑源码」就能改 LaTeX。整页用「图文」插入时，公式仍然是图片。

这次实测的是 Mac 版 WPS 文字。可编辑公式需要本机安装 Pandoc 3，并保持 WPS 文字打开。浮窗提示未连接时，打开 WPS 里的「InkPulse → 文档窗口」即可。

[查看这次提交](https://github.com/hechaofeng-cell/InkPulse/commit/cca1d7d5f9508e82f5f34ef1133587b1022936f6) · [安装和升级步骤](https://github.com/hechaofeng-cell/InkPulse/blob/cca1d7d5f9508e82f5f34ef1133587b1022936f6/CHANGELOG.md#未发布)

# He. 个人数字客厅

用 Astro 7 生成的静态个人网站，收录近况、项目、书单、游戏、羽毛球小记和随记。页面使用本地系统字体，日间和深夜主题可随系统设置，也可手动切换。

## 本地开发

使用 Node.js 24 和 pnpm 11.24.0。已有依赖时可直接运行 `pnpm dev`。首次克隆时先执行 `pnpm install --frozen-lockfile`。

```sh
pnpm dev
pnpm test
pnpm check
pnpm build
pnpm smoke
pnpm preview
```

| 路径 | 内容 |
| --- | --- |
| `src/pages/` | 公开页面、随记详情和发布台 |
| `src/layouts/`、`src/components/`、`src/styles/` | 布局、组件和主题 |
| `src/data/` | 站点设置、近况、项目、生活角落和关于页 |
| `src/content/log/` | 带 YAML frontmatter 的 Markdown 随记 |
| `src/lib/`、`src/scripts/` | 内容格式、GitHub API 和发布台交互 |
| `public/`、`tests/` | 网站图标和单元测试 |
| `.github/workflows/deploy.yml` | GitHub Pages 构建与部署 |

## 2.4 的数据边界

- 发布台由 Vercel 的 `/api/studio` 代理 GitHub 操作，仅接受正式站点和指定所有者。GitHub 令牌首次登录时交给后端验证。浏览器使用 8 小时的加密 HttpOnly 会话，升级后需要重新连接。退出会清除本机 Cookie，令牌本身仍可在 GitHub 撤销。
- 访问 `/admin/#private`，可以在私人笔记与草稿中选择新建位置。点标题重新打开，编辑后保存。图片选择后即上传至私有库 assets，单张不超过 950 KB。公开上传经过代理，单张上限 3 MB。
- 私人笔记使用独立仓库，草稿不会参与私人问答。提问时仅使用已保存的笔记，确认后才将问题和命中段落发给模型。旧的隐藏随记仍在公开仓库，保留原位置。不要把私人内容先提交到公开仓库。
- 公开内容由 `getLogs` 统一筛选。可选元数据包括 updatedAt、tags、related、visibility，数组用单行 JSON。visibility 仅用于构建过滤。公开文章的检索数据按月生成至 `/search/YYYY-MM.json`，包含公开 Markdown 正文。指定月份时只读所需月份，其他问题分批读取全部分片。
- 检索按标题和段落分块，使用 BM25、标签及本地中英文概念向量的余弦相似度排序。词表在 `src/lib/passages.ts`。它只覆盖已定义的主题。答案引用按模型给出的编号与候选原文交集生成。
- CI 使用 Node 24、Python 3 和 Chrome。运行 `pnpm check`、`pnpm exec tsc -p vercel-ai`、`pnpm test`、`pnpm build`、`pnpm smoke`。浏览器测试模拟登录和读写，不访问生产仓库。

## 网页发布台

1. 在 GitHub Settings → Developer settings → Personal access tokens → Fine-grained tokens 创建令牌。
2. 选择仓库所属账号，在 Only select repositories 中勾选 `hechaofeng-cell.github.io`。要使用私人笔记，另勾选 `myweb-private-notes`。设置 `Contents: Read and write`。需要查看构建进度时，加上 `Actions: Read`。
3. 在站点地址后输入 `/admin/`，填写令牌和目标仓库，点击「连接并验证」。连接成功后，页面会读取目标分支的最新内容。
4. 在「写随记」「改近况」「管角落」「管项目」「关于与设置」中编辑并保存。关于页与站点设置各有一个保存按钮。公开邮箱留空时，站点隐藏 Email 链接。
5. 保存后查看提交与部署反馈。退出时可用「退出并清除本地令牌」从当前浏览器清除令牌。

新增随记会根据日期和标题生成文件名。编辑已有随记时保留文件名，原来的链接可以继续访问。手写随记的 frontmatter 字段使用单行标量，含冒号等符号的文字推荐用双引号包裹。

### 隐藏和重新公开随记

进入站内编辑模式后，可以从首页、随记时间线或随记详情点击「隐藏」。确认后，发布台在当前仓库的 Markdown frontmatter 写入 `hidden: true`，正文和文件路径都会保留。部署后，站点的首页、随记列表和详情都不再发布这篇随记。

「发布台」按已公开和已隐藏分组。管理员也可以从随记时间线打开虚线卡片，查看渲染预览或 Markdown 原文、编辑随记，或点击「重新公开」。切换到「预览效果」会隐藏这些卡片。重新公开会移除 `hidden` 字段，部署后恢复原链接。`/admin/` 的随记选择器同样支持隐藏和重新公开。

手动编辑仓库文件时，也可以添加 `hidden: true` 或移除该字段，然后重新构建。若仓库公开，任何人仍可从仓库读取随记原文。

## GitHub Pages

首次部署时，在仓库 Settings → Pages → Build and deployment 的 Source 选择 **GitHub Actions**。推送到 `main` 会触发工作流，也可以在 Actions 手动运行 **Deploy to GitHub Pages**。静态输出位于 `dist/`。

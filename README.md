# He. 个人数字客厅

用 Astro 7 生成的静态个人网站，收录近况、项目、书单、游戏、羽毛球小记和随记。页面使用本地系统字体，日间和深夜主题可随系统设置，也可手动切换。

## 本地开发

使用 Node.js 24 和 pnpm 11.24.0。已有依赖时可直接运行 `pnpm dev`。首次克隆时先执行 `pnpm install --frozen-lockfile`。

```sh
pnpm dev
pnpm test
pnpm check
pnpm build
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

## 网页发布台

1. 在 GitHub Settings → Developer settings → Personal access tokens → Fine-grained tokens 创建令牌。
2. 选择仓库所属账号，在 Only select repositories 中勾选 `hechaofeng-cell.github.io`。设置 `Contents: Read and write`。需要查看构建进度时，加上 `Actions: Read`。
3. 在站点地址后输入 `/admin/`，填写令牌和目标仓库，点击「连接并验证」。连接成功后，页面会读取目标分支的最新内容。
4. 在「写随记」「改近况」「管角落」「管项目」「关于与设置」中编辑并保存。关于页与站点设置各有一个保存按钮。公开邮箱留空时，站点隐藏 Email 链接。
5. 保存后查看提交与部署反馈。退出时可用「退出并清除本地令牌」从当前浏览器清除令牌。

新增随记会根据日期和标题生成文件名。编辑已有随记时保留文件名，原来的链接可以继续访问。手写随记的 frontmatter 字段使用单行标量，含冒号等符号的文字推荐用双引号包裹。

### 隐藏和重新公开随记

在「写随记」下方连接独立的 GitHub 私有仓库。当前令牌若覆盖公私两个仓库，可直接复用。两个仓库都需要 Contents 读写权限。单独填写的私有仓库令牌只保存在当前页面会话中。

打开已发布随记并点击「隐藏这篇随记」。发布台先把完整 Markdown 归档到私有仓库，再提交公开版本的下架。部署完成后，公开页面下架。在「隐藏的随记」中可以回看原文，也可以点击「重新公开」恢复原链接。公开过的正文可能仍可从 Git 历史或其他副本读到。

## GitHub Pages

首次部署时，在仓库 Settings → Pages → Build and deployment 的 Source 选择 **GitHub Actions**。推送到 `main` 会触发工作流，也可以在 Actions 手动运行 **Deploy to GitHub Pages**。静态输出位于 `dist/`。

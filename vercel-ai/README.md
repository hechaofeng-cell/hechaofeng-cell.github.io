# MyWeb AI 代理服务（Vercel Functions）

用于在静态站点（GitHub Pages）中安全接入自定义 OpenAI 兼容文字模型：
- `POST /api/ai-organize`：随记「AI 整理」（仅管理员可用，校验 GitHub Token 对目标仓库具有写权限）
- `POST /api/ai-ask`：首页「问记忆树」（公开访客可用并带 IP 限流；若携带隐藏随记上下文则强制校验管理员 Token）

## 部署步骤

1. 打开 [Vercel](https://vercel.com/) → **Add New Project** → 导入 `hechaofeng-cell.github.io` 仓库。
2. **Root Directory** 选择 `vercel-ai`。
3. 在 **Environment Variables** 添加以下环境变量：

| 变量名 | 示例值 | 说明 |
| --- | --- | --- |
| `AI_API_BASE` | `https://api.deepseek.com/v1` | 自定义 OpenAI 兼容 API 基础地址（末尾有无 `/v1` 均可，会自动补 `/chat/completions`） |
| `AI_API_KEY` | `sk-...` | 模型 API Key（保存在 Vercel Secret 中，前端不可见） |
| `AI_MODEL` | `deepseek-chat` | 模型名称 |
| `GITHUB_REPO` | `hechaofeng-cell/hechaofeng-cell.github.io` | 用于校验管理员 Token 写权限的目标仓库 |
| `ALLOWED_ORIGIN` | `https://02123456.xyz,http://127.0.0.1:4328` | 允许跨域访问的前端域名（逗号分隔） |

4. 部署完成后（可选绑定自定义域名如 `https://ai.02123456.xyz`），将地址填入主站 `src/data/site.json` 的 `aiEndpoint` 字段即可生效。

## 2.4 发布台

生产来源固定为 https://02123456.xyz，后端固定为 https://ai.02123456.xyz。正式部署建议在 Vercel 单独配置随机的 `STUDIO_SESSION_SECRET`（至少 32 字节）。未设置时使用现有 AI_API_KEY 作为 HKDF 输入，按用途派生独立加密密钥。输入长度不足 24 个字符时拒绝签发会话。更换密钥后需要重新登录。请勿在日志中记录请求体、Cookie 或令牌。

私人笔记需授权同一所有者名下的 myweb-private-notes 仓库。代理在每次访问该库前验证可见性，拒绝对公开仓库的私人笔记操作。开发和预览域名不能签发生产会话。

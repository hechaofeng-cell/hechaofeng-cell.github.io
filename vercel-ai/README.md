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

## GPT-6.3 Astra

将 `AI_MODEL` 设为 `gpt-6.3-astra`，使用 `AI_API_BASE=https://api.openai.com/v1` 和具备该模型权限的服务端 `AI_API_KEY`，重新部署后分别验证整理和问答。自定义网关需要支持 Responses API。此分支设置低推理强度、JSON 输出和 `store: false`，未完成的回答会报错。其他模型保留原有 Chat Completions 路径。切换前请确认公开问答的费用预算。

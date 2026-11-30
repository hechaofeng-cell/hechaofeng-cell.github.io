import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  applyCors, callChatModel, checkRateLimit, extractBearerToken, parseJsonObject, verifyAdminToken,
} from './_shared.js';

interface ContextNote {
  id: string;
  title: string;
  date: string;
  tag?: string;
  url?: string;
  content: string;
  hidden?: boolean;
}

interface AskRequest {
  question?: string;
  contexts?: ContextNote[];
}

interface AskResponse {
  answer: string;
  sources: Array<{ id: string; title: string; date: string; url?: string; reason?: string }>;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: '仅支持 POST 请求。' });

  const payload = (req.body ?? {}) as AskRequest;
  const question = typeof payload.question === 'string' ? payload.question.trim() : '';
  const contexts = Array.isArray(payload.contexts) ? payload.contexts.slice(0, 6) : [];

  if (!question) return res.status(400).json({ error: '请输入想问记忆树的问题。' });
  if (question.length > 500) return res.status(400).json({ error: '问题请控制在 500 字以内。' });

  const hasHiddenContext = contexts.some((item) => item?.hidden === true);
  if (hasHiddenContext) {
    const token = extractBearerToken(req);
    if (!(await verifyAdminToken(token))) {
      return res.status(401).json({ error: '携带隐藏随记提问需要验证管理员身份。' });
    }
  } else if (!checkRateLimit(req)) {
    return res.status(429).json({ error: '提问太频繁了，请稍后再试。' });
  }

  if (contexts.length === 0) {
    return res.status(200).json({
      answer: '在公开随记里暂时没有找到与这个问题相关的记录。可以换个关键词试试，或直接翻看时间轴。',
      sources: [],
    } satisfies AskResponse);
  }

  const contextBlock = contexts
    .map((item, idx) => [
      `[文档 ${idx + 1}] id=${item.id} | 日期=${item.date} | 分类=${item.tag ?? ''} | 标题=${item.title}${item.hidden ? '（管理员主动附带的隐藏随记）' : ''}`,
      String(item.content ?? '').slice(0, 2400),
    ].join('\n'))
    .join('\n\n---\n\n');

  try {
    const raw = await callChatModel([
      {
        role: 'system',
        content: [
          '你是个人博客「记忆树」的问答助手。请严格根据提供的随记原文回答问题，不要编造原文中没有的事实。',
          '只输出一个合法 JSON 对象，格式为：',
          '{"answer": "清晰、克制的中文回答（可用简短 Markdown 列表或加粗）", "sourceIds": ["引用的文档 id 列表"]}',
          '如果提供的原文不足以回答，请诚实说明并指出最接近的记录。',
        ].join('\n'),
      },
      {
        role: 'user',
        content: `问题：${question}\n\n相关随记原文：\n${contextBlock}`,
      },
    ], { temperature: 0.3, maxTokens: 1200 });

    const parsed = parseJsonObject<{ answer?: string; sourceIds?: string[] }>(raw);
    const idSet = new Set(Array.isArray(parsed.sourceIds) ? parsed.sourceIds.map(String) : []);
    const matched = contexts.filter((item) => idSet.has(item.id));
    const sources = (matched.length > 0 ? matched : contexts.slice(0, 3)).map((item) => ({
      id: item.id,
      title: item.title,
      date: item.date,
      url: item.hidden ? undefined : item.url,
    }));

    return res.status(200).json({
      answer: String(parsed.answer ?? '').trim() || '暂时无法从这些随记中整理出回答。',
      sources,
    } satisfies AskResponse);
  } catch (error) {
    const message = error instanceof Error ? error.message : '记忆树问答暂时不可用，请稍后重试。';
    return res.status(502).json({ error: message });
  }
}

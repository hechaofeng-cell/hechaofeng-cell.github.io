import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, callChatModel, extractBearerToken, parseJsonObject, verifyAdminToken } from './_shared.js';

const VALID_TAGS = new Set(['English', 'Reading', 'Code', 'Life']);

interface OrganizeRequest {
  notes?: string;
  existingTitle?: string;
  existingTag?: string;
  date?: string;
}

interface OrganizeResponse {
  title: string;
  tag: 'English' | 'Reading' | 'Code' | 'Life';
  excerpt: string;
  quote: string;
  quoteAuthor: string;
  body: string;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: '仅支持 POST 请求。' });

  const token = extractBearerToken(req);
  if (!(await verifyAdminToken(token))) {
    return res.status(401).json({ error: '管理员身份校验未通过，请确认 GitHub 令牌有效且有写入权限。' });
  }

  const payload = (req.body ?? {}) as OrganizeRequest;
  const notes = typeof payload.notes === 'string' ? payload.notes.trim() : '';
  if (!notes) return res.status(400).json({ error: '请先在正文中贴入几句速记。' });
  if (notes.length > 12_000) return res.status(400).json({ error: '速记内容过长，请控制在 12000 字以内。' });

  try {
    const raw = await callChatModel([
      {
        role: 'system',
        content: [
          '你是一位克制、安静的个人随记整理助手，帮助作者把零散速记整理为适合个人博客发布的 Markdown 随记草稿。',
          '要求：',
          '1. 严格忠于作者原文事实与口吻，不编造不存在的经历、数字或引用。',
          '2. 只输出一个合法 JSON 对象，不要包含额外解释，字段必须为：',
          '   {"title": "简洁自然的中文标题", "tag": "English|Reading|Code|Life 四选一", "excerpt": "一句话简介（40~80字）", "quote": "若原文含值得摘录的一句好句则提取，否则空字符串", "quoteAuthor": "摘录出处或作者，否则空字符串", "body": "排版清晰、分节自然的 Markdown 正文（不含 frontmatter）"}',
          '3. 文风克制、平实、有呼吸感，避免浮夸营销腔和空洞套话。',
        ].join('\n'),
      },
      {
        role: 'user',
        content: [
          payload.date ? `日期：${payload.date}` : '',
          payload.existingTitle ? `当前标题：${payload.existingTitle}` : '',
          payload.existingTag ? `当前分类：${payload.existingTag}` : '',
          '以下是作者的原始速记，请整理为 JSON：',
          notes,
        ].filter(Boolean).join('\n\n'),
      },
    ]);

    const parsed = parseJsonObject<Partial<OrganizeResponse>>(raw);
    const tag = VALID_TAGS.has(String(parsed.tag)) ? (parsed.tag as OrganizeResponse['tag']) : 'Life';
    const result: OrganizeResponse = {
      title: String(parsed.title ?? '').trim() || payload.existingTitle?.trim() || '未命名随记',
      tag,
      excerpt: String(parsed.excerpt ?? '').trim(),
      quote: String(parsed.quote ?? '').trim(),
      quoteAuthor: String(parsed.quoteAuthor ?? '').trim(),
      body: String(parsed.body ?? '').trim() || notes,
    };
    return res.status(200).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'AI 整理失败，请稍后重试。';
    return res.status(502).json({ error: message });
  }
}

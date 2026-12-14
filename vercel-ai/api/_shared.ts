export interface VercelRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface VercelResponse {
  setHeader(name: string, value: string): unknown;
  status(code: number): { json(body: unknown): unknown; end(): unknown };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const adminCache = new Map<string, { allowed: boolean; expiresAt: number }>();
const rateLimits = new Map<string, number[]>();

export function applyCors(req: VercelRequest, res: VercelResponse): boolean {
  const origin = req.headers.origin;
  const configured = (process.env.ALLOWED_ORIGIN ?? 'https://02123456.xyz,http://127.0.0.1:4328,http://localhost:4321')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  if (typeof origin === 'string' && origin && (configured.includes('*') || configured.includes(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return true;
  }
  return false;
}

export function extractBearerToken(req: VercelRequest): string {
  const auth = req.headers.authorization;
  if (typeof auth !== 'string') return '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? '';
}

export async function verifyAdminToken(token: string): Promise<boolean> {
  if (!token || /\s/.test(token)) return false;
  const repo = (process.env.GITHUB_REPO ?? 'hechaofeng-cell/hechaofeng-cell.github.io').trim();
  const cacheKey = `${repo}:${token.slice(-16)}`;
  const cached = adminCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.allowed;

  try {
    const response = await fetch(`https://api.github.com/repos/${repo}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return false;
    const data = (await response.json()) as { permissions?: { push?: boolean } };
    const allowed = Boolean(data.permissions?.push);
    adminCache.set(cacheKey, { allowed, expiresAt: Date.now() + 5 * 60 * 1000 });
    return allowed;
  } catch {
    return false;
  }
}

export function checkRateLimit(req: VercelRequest, maxRequests = 15, windowMs = 10 * 60 * 1000): boolean {
  const forwarded = req.headers['x-forwarded-for'];
  const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim() || 'unknown';
  const now = Date.now();
  const recent = (rateLimits.get(ip) ?? []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxRequests) {
    rateLimits.set(ip, recent);
    return false;
  }
  recent.push(now);
  rateLimits.set(ip, recent);
  return true;
}

function buildCompletionsUrl(rawBase: string): string {
  const trimmed = rawBase.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  return `${trimmed}/chat/completions`;
}

export async function callChatModel(
  messages: ChatMessage[],
  opts?: { temperature?: number; maxTokens?: number },
): Promise<string> {
  const base = process.env.AI_API_BASE?.trim();
  const apiKey = process.env.AI_API_KEY?.trim();
  const model = process.env.AI_MODEL?.trim();

  if (!base || !apiKey || !model) {
    throw new Error('服务端尚未配置 AI_API_BASE、AI_API_KEY 或 AI_MODEL。');
  }

  const astra = model === 'gpt-6.3-astra';
  const url = astra
    ? base.replace(/\/+$/, '').replace(/\/(chat\/completions|responses)$/, '').replace(/^(https?:\/\/[^/]+)$/, '$1/v1') + '/responses'
    : buildCompletionsUrl(base);
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(astra ? {
      model,
      input: messages,
      store: false,
      reasoning: { effort: 'low' },
      text: { format: { type: 'json_object' } },
      max_output_tokens: (opts?.maxTokens ?? 1800) + 2048,
    } : {
      model,
      messages,
      temperature: opts?.temperature ?? 0.4,
      max_tokens: opts?.maxTokens ?? 1800,
    }),
    signal: AbortSignal.timeout(28_000),
  });

  if (!response.ok) {
    throw new Error(`文字模型服务请求失败（HTTP ${response.status}）。`);
  }

  const data = (await response.json()) as {
    status?: string;
    output?: Array<{ type: string; content?: Array<{ type: string; text?: string }> }>;
    choices?: Array<{ message?: { content?: string } }>;
  };
  if (astra && data.status !== 'completed') throw new Error('模型未完成回答，请缩短内容后重试。');
  const content = astra
    ? data.output?.filter(item => item.type === 'message')
        .flatMap(item => item.content ?? [])
        .filter(part => part.type === 'output_text')
        .map(part => part.text).join('').trim()
    : data.choices?.[0]?.message?.content?.trim();
  if (!content) throw new Error('文字模型未返回有效内容。');
  return content;
}

export function parseJsonObject<T>(raw: string): T {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim() ?? raw.trim();
  const start = fenced.indexOf('{');
  const end = fenced.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('模型返回格式无法解析为 JSON。');
  }
  return JSON.parse(fenced.slice(start, end + 1)) as T;
}

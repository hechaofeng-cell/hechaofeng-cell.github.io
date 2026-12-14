import { cookieSession, studioHost } from './studio-session.ts';
import { logTags, type LogEntryInput } from './content-format.ts';

export const aiEndpointStorageKey = 'he-ai-endpoint';

export interface OrganizedNoteDraft {
  title: string;
  tag: LogEntryInput['tag'];
  excerpt: string;
  quote: string;
  quoteAuthor: string;
  body: string;
}

export interface AskContextNote {
  id: string;
  title: string;
  date: string;
  tag?: string;
  url?: string;
  content: string;
  hidden?: boolean;
}

export interface AskMemoryResponse {
  answer: string;
  sources: Array<{ id: string; title: string; date: string; url?: string }>;
}

export function getAiEndpoint(): string {
  try {
    const override = localStorage.getItem(aiEndpointStorageKey)?.trim();
    if (override) return override.replace(/\/+$/, '');
  } catch {}
  if (typeof document !== 'undefined') {
    const configured = document.documentElement.dataset.aiEndpoint?.trim();
    if (configured) return configured.replace(/\/+$/, '');
  }
  return '';
}

function endpointUrl(endpoint: string, path: string): string {
  const clean = endpoint.trim().replace(/\/+$/, '');
  if (!clean || !/^https?:\/\//i.test(clean)) {
    throw new Error('尚未配置有效的 AI 服务地址（请先部署 vercel-ai 并在站点设置中填入 aiEndpoint）。');
  }
  return `${clean}${path}`;
}

async function postJson<T>(url: string, body: object, token?: string): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token === cookieSession && new URL(url).origin !== studioHost) throw new Error("登录后仅可使用本站 AI 服务。");
  if (token && token !== cookieSession) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST', credentials: token === cookieSession ? 'include' : 'omit',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new Error('无法连接 AI 服务，请检查网络或 Vercel 服务地址。');
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new Error(`AI 服务返回异常（HTTP ${response.status}）。`);
  }

  if (!response.ok) {
    const errMsg = typeof (data as { error?: unknown })?.error === 'string'
      ? (data as { error: string }).error
      : `AI 请求失败（HTTP ${response.status}）。`;
    throw new Error(errMsg);
  }
  return data as T;
}

export async function organizeNoteWithAi(
  endpoint: string,
  token: string,
  input: { notes: string; existingTitle?: string; existingTag?: string; date?: string },
): Promise<OrganizedNoteDraft> {
  const raw = await postJson<Partial<OrganizedNoteDraft>>(endpointUrl(endpoint, '/api/ai-organize'), input, token);
  const tag = logTags.find((item) => item === raw.tag) ?? 'Life';
  return {
    title: String(raw.title ?? '').trim() || input.existingTitle?.trim() || '未命名随记',
    tag,
    excerpt: String(raw.excerpt ?? '').trim(),
    quote: String(raw.quote ?? '').trim(),
    quoteAuthor: String(raw.quoteAuthor ?? '').trim(),
    body: String(raw.body ?? '').trim() || input.notes,
  };
}

export async function askMemoryTree(
  endpoint: string,
  payload: { question: string; contexts: AskContextNote[] },
  token?: string,
): Promise<AskMemoryResponse> {
  const raw = await postJson<Partial<AskMemoryResponse>>(endpointUrl(endpoint, '/api/ai-ask'), payload, token);
  return {
    answer: String(raw.answer ?? '').trim() || '暂时没有整理出有效回答。',
    sources: Array.isArray(raw.sources)
      ? raw.sources.map((item) => ({
          id: String(item.id ?? ''),
          title: String(item.title ?? ''),
          date: String(item.date ?? ''),
          url: typeof item.url === 'string' && item.url.startsWith('/log/') ? item.url : undefined,
        }))
      : [],
  };
}

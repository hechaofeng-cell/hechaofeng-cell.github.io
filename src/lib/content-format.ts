export const logTags = ['English', 'Reading', 'Code', 'Life'] as const;

export interface LogEntryInput {
  title: string;
  date: string;
  tag: (typeof logTags)[number];
  excerpt?: string;
  quote?: string;
  quoteAuthor?: string;
  body: string;
}

const optionalFields = ['excerpt', 'quote', 'quoteAuthor'] as const;

export function isLogDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function base64ToUtf8(b64: string): string {
  const binary = atob(b64.replace(/\s/g, ''));
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
    .decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

export function serializeLogMarkdown(input: LogEntryInput): string {
  const lines = [
    `title: ${JSON.stringify(input.title)}`,
    `date: ${JSON.stringify(input.date)}`,
    `tag: ${JSON.stringify(input.tag)}`,
  ];
  for (const field of optionalFields) {
    if (input[field]?.trim()) lines.push(`${field}: ${JSON.stringify(input[field])}`);
  }
  return ['---', ...lines, '---', input.body].join('\n');
}

function readScalar(value: string): string {
  if (value.startsWith('"')) {
    const quoted = value.match(/^("(?:[^"\\]|\\.)*")\s*(?:#.*)?$/)?.[1];
    if (!quoted) throw new Error('随记的双引号字段格式有误。');
    return JSON.parse(quoted) as string;
  }
  if (value.startsWith("'")) {
    const quoted = value.match(/^'((?:[^']|'')*)'\s*(?:#.*)?$/)?.[1];
    if (quoted === undefined) throw new Error('随记的单引号字段格式有误。');
    return quoted.replaceAll("''", "'");
  }
  const plain = value.replace(/(^|\s+)#.*$/, '').trimEnd();
  if (plain === '~' || plain.toLowerCase() === 'null') return '';
  if (/^[\[{&*!>|]/.test(plain) || /:\s/.test(plain)) {
    throw new Error('随记的文字字段请使用引号包裹。');
  }
  return plain;
}

export function parseLogMarkdown(raw: string): LogEntryInput {
  const match = raw.replace(/^\uFEFF/, '').match(/^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m);
  if (!match || match.index !== 0) throw new Error('随记缺少有效的 YAML frontmatter。');

  const fields = new Map<string, string>();
  for (const line of match[1].split(/\r?\n/)) {
    if (/^\s*(?:#.*)?$/.test(line)) continue;
    const field = line.match(/^([a-zA-Z][\w-]*):[ \t]*(.*)$/);
    if (!field || fields.has(field[1])) throw new Error('随记的 YAML 字段格式有误或存在重复字段。');
    fields.set(field[1], readScalar(field[2]));
  }

  const title = fields.get('title');
  const date = fields.get('date');
  const tag = logTags.find((label) => label === fields.get('tag'));
  if (!title?.trim() || !date || !isLogDate(date) || !tag) {
    throw new Error('请提供随记标题、有效日期和分类。');
  }

  const entry: LogEntryInput = { title, date, tag, body: raw.replace(/^\uFEFF/, '').slice(match[0].length) };
  for (const field of optionalFields) {
    const value = fields.get(field);
    if (value?.trim()) entry[field] = value;
  }
  return entry;
}

function titleHash(title: string): string {
  let hash = 2166136261;
  for (const char of title) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16777619);
  return (hash >>> 0).toString(36);
}

export function buildLogFilename(date: string, title: string): string {
  if (!isLogDate(date)) throw new Error('请选择有效的随记日期。');

  const normalized = title.normalize('NFKC').trim().toLowerCase();
  const latin = normalized.normalize('NFKD').replace(/\p{Mark}/gu, '');
  const slug = latin.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 52).replace(/-+$/, '');
  const suffix = !slug || /[^\x00-\x7F]/.test(latin) ? titleHash(normalized) : '';
  return `${date}-${[slug || 'log', suffix].filter(Boolean).join('-')}.md`;
}

function escapeHtml(text: string): string {
  const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return text.replace(/[&<>"']/g, (char) => entities[char]);
}

function safeLink(url: string): boolean {
  if (!url || /[\\\s\u0000-\u001f]/.test(url) || url.startsWith('//')) return false;
  return /^(?:https?:\/\/|mailto:)/i.test(url) || !/^[^/?#]*[:&]/.test(url);
}

function renderInline(text: string, allowLinks = true): string {
  const tokens = /`([^`]+)`|\[([^\]]+)\]\(([^\s()]+)\)|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*]+)\*|_([^_]+)_/g;
  return text.replace(tokens, (token, code, label, url, bold, boldAlt, italic, italicAlt) => {
    if (code) return `<code>${code}</code>`;
    if (label) {
      return allowLinks && safeLink(url) ? `<a href="${url}">${renderInline(label, false)}</a>` : token;
    }
    if (bold || boldAlt) return `<strong>${bold || boldAlt}</strong>`;
    return `<em>${italic || italicAlt}</em>`;
  });
}

export function renderSimpleMarkdown(md: string): string {
  const lines = escapeHtml(md).split(/\r?\n/);
  const html: string[] = [];
  let block: 'paragraph' | 'quote' | 'list' | undefined;
  let pending: string[] = [];

  function flush() {
    if (!block) return;
    if (block === 'paragraph') html.push(`<p>${pending.join('\n')}</p>`);
    if (block === 'quote') html.push(`<blockquote><p>${pending.join('\n')}</p></blockquote>`);
    if (block === 'list') html.push(`<ul>${pending.map((item) => `<li>${item}</li>`).join('')}</ul>`);
    pending = [];
    block = undefined;
  }

  for (const line of lines) {
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = line.match(/^ {0,3}(#{1,6})\s+(.+)$/);
    if (heading) {
      flush();
      const level = heading[1].length;
      html.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      continue;
    }
    const quote = line.match(/^ {0,3}&gt;[ \t]?(.*)$/);
    const item = line.match(/^ {0,3}[-*+]\s+(.+)$/);
    const next = quote ? 'quote' : item ? 'list' : 'paragraph';
    if (block !== next) flush();
    block = next;
    pending.push(renderInline(quote?.[1] ?? item?.[1] ?? line));
  }
  flush();
  return html.join('\n');
}

export interface PublicMemoryIndexItem {
  id: string;
  url: string;
  title: string;
  date: string;
  tag: string;
  excerpt: string;
  quote: string;
  content: string;
}

const TAG_SYNONYMS: Record<string, string[]> = {
  English: ['英语', '四级', '六级', '阅读', '单词', 'cet', 'english'],
  Reading: ['读书', '阅读', '书', '笔记', 'reading'],
  Code: ['代码', '编程', '开发', '项目', '网站', '域名', '插件', 'code', 'astro', 'wps', 'swift', 'macos'],
  Life: ['生活', '日常', '羽毛球', '打球', '游戏', 'life'],
};

function tokenize(query: string): string[] {
  const normalized = query.toLowerCase().trim();
  const tokens = new Set<string>();
  const ascii = normalized.match(/[a-z0-9]{2,}/g) ?? [];
  for (const word of ascii) tokens.add(word);

  const cjkRuns = normalized.match(/[\u4e00-\u9fff]+/g) ?? [];
  for (const run of cjkRuns) {
    if (run.length <= 4) tokens.add(run);
    for (let i = 0; i < run.length - 1; i++) {
      tokens.add(run.slice(i, i + 2));
    }
  }
  return [...tokens];
}

function extractMonthHint(query: string): string | undefined {
  const iso = query.match(/(20\d{2})[-./年](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}`;
  const monthOnly = query.match(/(\d{1,2})\s*月/);
  if (monthOnly) return `-${monthOnly[1].padStart(2, '0')}-`;
  return undefined;
}

export function searchMemoryIndex(
  entries: PublicMemoryIndexItem[],
  question: string,
  limit = 5,
): PublicMemoryIndexItem[] {
  const q = question.trim().toLowerCase();
  if (!q || !entries.length) return [];

  const tokens = tokenize(q);
  const monthHint = extractMonthHint(q);

  const candidates = monthHint ? entries.filter(entry => entry.date.includes(monthHint)) : entries;
  const scored = candidates.map((entry) => {
    let score = 0;
    const title = entry.title.toLowerCase();
    const excerpt = entry.excerpt.toLowerCase();
    const content = entry.content.toLowerCase();
    const quote = entry.quote.toLowerCase();

    if (monthHint && entry.date.includes(monthHint)) score += 6;
    const tagKeywords = TAG_SYNONYMS[entry.tag] ?? [];
    for (const kw of tagKeywords) {
      if (q.includes(kw)) score += 3;
    }

    for (const token of tokens) {
      if (title.includes(token)) score += 5;
      if (excerpt.includes(token)) score += 3;
      if (quote.includes(token)) score += 2;
      if (content.includes(token)) score += 1.5;
    }

    return { entry, score };
  });

  const matched = scored
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || b.entry.date.localeCompare(a.entry.date))
    .slice(0, limit)
    .map((item) => item.entry);

  if (matched.length > 0) return matched;
  return candidates.slice(0, Math.min(3, limit));
}

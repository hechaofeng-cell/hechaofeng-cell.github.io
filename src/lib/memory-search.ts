export interface PublicMemoryIndexItem {
  id: string;
  url: string;
  title: string;
  date: string;
  tag: string;
  excerpt: string;
  quote: string;
  content: string;
  project?: string;
  tags?: string[];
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

// Month numbers without a year apply across years. A year carries over in "2026 年 11 月和 12 月".
export function requestedMonths(query: string): Set<number> {
  // Normalize shorthand such as "11 至 12 月" before parsing.
  query = query.replace(/(?<![\d./-])(1[0-2]|0?[1-9])(?=\s*(?:至|到|和|、|~|～|-)\s*(?:1[0-2]|0?[1-9])\s*月)/g, '$1月');
  const months = new Set<number>();
  const pattern = /(?<!\d)(?:(20\d{2})\s*[-./年]\s*(1[0-2]|0?[1-9])(?!\d)\s*月?|(1[0-2]|0?[1-9])\s*月)/g;
  let previous: { end: number; year: number; month: number } | undefined;
  for (const match of query.matchAll(pattern)) {
    const month = Number(match[2] ?? match[3]);
    const separator = previous ? query.slice(previous.end, match.index).trim() : '';
    const range = /^(至|到|[-~～—–]+)$/.test(separator);
    const list = /^(和|与|及|还有|以及|[、,，])$/.test(separator);
    let year = Number(match[1]) || ((range || list) && previous ? previous.year : 0);
    if (range && previous) {
      if (!match[1] && year && month < previous.month) year++;
      const startYear = previous.year || (year ? year - Number(previous.month > month) : 0);
      if (!previous.year && year) months.delete(previous.month);
      const start = startYear * 12 + previous.month;
      const end = year * 12 + month;
      if (!year && end < start) {
        for (let i = start; i <= 12; i++) months.add(i);
        for (let i = 1; i <= end; i++) months.add(i);
      } else {
        for (let i = Math.min(start, end); i <= Math.max(start, end); i++) months.add(i);
      }
    }
    months.add(year * 12 + month);
    previous = { end: match.index + match[0].length, year, month };
  }
  return months;
}

export function searchMemoryIndex(
  entries: PublicMemoryIndexItem[],
  question: string,
  limit = 5,
): PublicMemoryIndexItem[] {
  const q = question.trim().toLowerCase();
  if (!q || !entries.length || limit <= 0) return [];

  const tokens = tokenize(q);
  const months = requestedMonths(q);

  const candidates = months.size ? entries.filter(({ date }) => {
    const [year, month] = date.split('-').map(Number);
    return months.has(month) || months.has(year * 12 + month);
  }) : entries;
  const scored = candidates.map((entry) => {
    let score = months.size ? 1 : 0;
    const title = entry.title.toLowerCase();
    const excerpt = entry.excerpt.toLowerCase();
    const content = entry.content.toLowerCase();
    const quote = entry.quote.toLowerCase();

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
    .map((item) => item.entry);

  // Reserve a place for each requested month before filling the remaining slots by score.
  if (months.size > 1 && matched.length > limit) {
    const seen = new Set<string>();
    const first = matched.filter(({ date }) => {
      const key = months.has(Number(date.slice(5, 7))) ? date.slice(5, 7) : date.slice(0, 7);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const selected = new Set(first.slice(0, limit));
    for (const entry of matched) {
      if (selected.size >= limit) break;
      selected.add(entry);
    }
    return matched.filter(entry => selected.has(entry)).slice(0, limit);
  }
  if (matched.length > 0) return matched.slice(0, limit);
  return candidates.slice(0, Math.min(3, limit));
}

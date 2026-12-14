import type { PublicMemoryIndexItem } from './memory-search.ts';

// Local, interpretable concept dimensions. Never send a document to an embedding provider.
const concepts = [
  /四级|六级|cet[- ]?[46]|英语|精读|生词|长难句|词汇|同义替换|阅读理解|english/,
  /读书|书单|书籍|阅读笔记|摘录|读后感|作者|书评/,
  /羽毛球|球场|双打|单打|拉吊|步法|接杀|badminton/,
  /站点|网站|小站|个人主页|博客|myweb|数字客厅|astro/,
  /域名|dns|解析记录|cloudflare|cname/,
  /部署|发布上线|托管|github pages|vercel|构建失败|持续集成/,
  /性能|资源占用|内存|功耗|优化|耗电|卡顿|提速|memory usage/,
  /灵动岛|atoll|刘海|窗口切换|dynamic island/,
  /写作助手|润色|inkpulse|wps|改写|翻译/,
  /语言模型|大模型|生成式|人工智能|llm|\bai\b|gpt/,
  /科研|论文|实验|文献|研究方法/,
  /复习|备考|刷题|提分|正确率|成绩|真题/,
  /习惯|坚持|自律|打卡|养成/,
  /故障|报错|失败|异常|排查|调试|修复|bug/,
  /游戏|通关|steam|主机游戏/,
  /隐私|私有|权限|身份验证|认证|令牌|token/,
];

function vector(input: string) {
  return concepts.map((pattern) => Number(pattern.test(input)));
}

function cosine(a: number[], b: number[]) {
  const norm = Math.sqrt(a.reduce((x, y) => x + y, 0) * b.reduce((x, y) => x + y, 0));
  return norm ? a.reduce((sum, v, i) => sum + v * b[i], 0) / norm : 0;
}

function words(text: string) {
  const tokens = text.match(/[a-z0-9]{2,}/g) ?? [];
  const result: string[] = [...tokens];
  for (const run of text.match(/[\u4e00-\u9fff]+/g) ?? []) {
    for (let i = 1; i < run.length; i++) result.push(run.slice(i - 1, i + 1));
    if (run.length === 1) result.push(run);
  }
  return result;
}

export function splitPassages(source: string) {
  const result: string[] = [];
  let heading = '';
  let body = '';
  function flush() {
    if (body.trim()) result.push((heading + '\n' + body).trim());
    body = '';
  }
  for (const line of source.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1').split(/\r?\n/)) {
    if (/^#{1,6}\s/.test(line)) {
      flush();
      heading = line.slice(0, 120);
      continue;
    }
    if (body.length + line.length > 780 || (!line && body.length > 380)) flush();
    let rest = line;
    while (rest.length > 780) {
      body = rest.slice(0, 780);
      flush();
      rest = rest.slice(720);
    }
    body += rest + '\n';
  }
  flush();
  return result.length ? result : [source.slice(0, 780)];
}

export function rankPassages(entries: PublicMemoryIndexItem[], question: string) {
  const query = question.toLowerCase();
  const terms = new Set(words(query));
  const meaning = vector(query);
  const docs = entries.flatMap((entry) => {
    const metadata = [entry.title, entry.excerpt, entry.quote, entry.project, ...(entry.tags ?? [])]
      .join(' ')
      .toLowerCase();
    return splitPassages(entry.content).map((text, index) => {
      const lower = text.toLowerCase();
      const counts = new Map<string, number>();
      const tokens = words(lower);
      for (const word of tokens) if (terms.has(word)) counts.set(word, (counts.get(word) ?? 0) + 1);
      return { entry, index, text, counts, length: tokens.length, metadata, concepts: vector(lower) };
    });
  });
  const avg = docs.reduce((sum, d) => sum + d.length, 0) / docs.length || 1;
  const df = new Map<string, number>();
  for (const doc of docs) for (const term of doc.counts.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  const ranking = new Map<string, { score: number; index: number; text: string }[]>();
  for (const doc of docs) {
    let score = 0;
    for (const [term, tf] of doc.counts) {
      const n = df.get(term)!;
      const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
      score += (idf * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * doc.length) / avg));
    }
    score += 3 * cosine(meaning, doc.concepts) + cosine(meaning, vector(doc.metadata));
    for (const word of terms) if (doc.metadata.includes(word)) score += 1.5;
    const hits = ranking.get(doc.entry.id) ?? [];
    hits.push({ score, index: doc.index, text: doc.text });
    ranking.set(doc.entry.id, hits);
  }
  for (const hits of ranking.values()) hits.sort((a, b) => b.score - a.score || a.index - b.index);
  return ranking;
}

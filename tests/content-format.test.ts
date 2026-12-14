import * as assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import type { About, Project, Shelf } from '../src/lib/site-data.ts';
import {
  base64ToUtf8, buildLogFilename, extractMarkdownImages, isLogDate, parseLogMarkdown, renderSimpleMarkdown, serializeLogMarkdown,
  setLogHidden, utf8ToBase64, type LogEntryInput,
} from '../src/lib/content-format.ts';

test('UTF-8 and GitHub base64 round-trip with Chinese, emoji and wrapped lines', () => {
  const input = '你好，数字客厅 🏸\nEnglish and 中文\n第三行';
  const encoded = utf8ToBase64(input);
  assert.equal(base64ToUtf8(encoded.match(/.{1,12}/g)!.join('\r\n')), input);
  assert.equal(base64ToUtf8(utf8ToBase64('')), '');
  assert.equal(base64ToUtf8(utf8ToBase64('\uFEFF' + input)), '\uFEFF' + input);
});

test('log frontmatter preserves quotes, colons, backslashes, newlines and optional fields', () => {
  const entry: LogEntryInput = {
    title: '他说 "Hi": 我记下了 \\ 两笔',
    date: '2026-11-24',
    tag: 'English',
    quote: '"Small things": keep going.\n第二行 🏸',
    quoteAuthor: "A. O’Neil",
    excerpt: '中文简介',
    body: '正文\n\n---\n还有一段\n',
  };
  const raw = serializeLogMarkdown(entry);
  assert.deepEqual(parseLogMarkdown(raw), entry);
  const { quote: _quote, quoteAuthor: _author, excerpt: _excerpt, ...required } = entry;
  assert.deepEqual(parseLogMarkdown(serializeLogMarkdown({ ...required, quote: '', excerpt: '  ' })), required);
  assert.deepEqual(parseLogMarkdown('\uFEFF---\r\ntitle: \'He\'\'s here\' # comment\r\ndate: 2026-11-24\r\ntag: Life\r\n---\r\n正文'), {
    title: "He's here", date: '2026-11-24', tag: 'Life', body: '正文',
  });
  assert.throws(() => parseLogMarkdown(raw.replace('2026-11-24', '2026-02-30')), /有效日期/);
});

test('hidden is parsed as a boolean and serialized only when true', () => {
  const entry: LogEntryInput = { title: '随记', date: '2026-11-30', tag: 'Life', body: '正文\nhidden: true\n' };
  const open = serializeLogMarkdown(entry);
  const hidden = serializeLogMarkdown({ ...entry, hidden: true });
  assert.equal(hidden, open.replace('\n---\n', '\nhidden: true\n---\n'));
  assert.deepEqual(parseLogMarkdown(hidden), { ...entry, hidden: true });
  assert.deepEqual(parseLogMarkdown(hidden.replace('hidden: true', 'hidden: false # comment')), { ...entry, hidden: false });
  assert.equal(serializeLogMarkdown({ ...entry, hidden: false }), open);
  assert.throws(() => parseLogMarkdown(hidden.replace('hidden: true', 'hidden: "true"')), /布尔值/);
  assert.throws(() => parseLogMarkdown(hidden.replace('hidden: true', 'hidden: true\nhidden: false')), /重复/);
});

test('visibility changes retain frontmatter comments and never modify the Markdown body', () => {
  const source = '---\ntitle: "随记"\ndate: 2026-11-30\ntag: Life\nhidden : false  # 备注\n---\n\n# 正文\nhidden: true';
  const hidden = setLogHidden(source, true);
  assert.equal(hidden, source.replace('hidden : false', 'hidden : true'));
  assert.equal(setLogHidden(hidden, false), source.replace('hidden : false', ''));
  const multiline = '---\ntitle: 随记\nexcerpt: |-\n  hidden: true\n---\n正文';
  assert.equal(setLogHidden(setLogHidden(multiline, true), false), multiline);
});

test('filenames use safe, stable slugs for English, mixed and Chinese titles', () => {
  const filename = (title: string) => buildLogFilename('2026-11-24', title);
  assert.equal(filename(' A quiet note! '), '2026-11-24-a-quiet-note.md');
  assert.match(filename('Astro 与网站 / ../'), /^2026-11-24-astro-[a-z0-9]+\.md$/);
  assert.match(filename('很安静的一天'), /^2026-11-24-log-[a-z0-9]+\.md$/);
  assert.equal(filename('很安静的一天'), filename('很安静的一天'));
  assert.notEqual(filename('很安静的一天'), filename('打羽毛球的一天'));
  assert.throws(() => buildLogFilename('../2026-11-24', 'abc'), /有效/);
});

test('Markdown previews escape HTML, reject unsafe links and render common blocks', () => {
  const html = renderSimpleMarkdown([
    '# 标题', '', '**粗体** 与 *斜体*、`code`', '',
    '> 引文', '', '- 一', '- 二', '',
    '[GitHub](https://github.com/?a=1&b=2)', '[随记](/log/)', '',
    '<script>alert(1)</script> <img src=x onerror=alert(1)>',
    '[恶意](javascript:alert%281%29) [协议](java&#x73;cript:evil) [内容](data:text/html,evil)',
  ].join('\n'));
  assert.match(html, /<h1>标题<\/h1>/);
  assert.match(html, /<p><strong>粗体<\/strong> 与 <em>斜体<\/em>、<code>code<\/code><\/p>/);
  assert.match(html, /<blockquote><p>引文<\/p><\/blockquote>/);
  assert.match(html, /<ul><li>一<\/li><li>二<\/li><\/ul>/);
  assert.match(html, /<a href="https:\/\/github.com\/\?a=1&amp;b=2">GitHub<\/a>/);
  assert.match(html, /<a href="\/log\/">随记<\/a>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<(?:script|img)\b|href="(?:javascript:|java&amp;|data:)/i);
});

test('Markdown previews render safe images and reject unsafe image URLs', () => {
  const html = renderSimpleMarkdown(
    '![截图](/uploads/log/2026-11/demo.png)\n![恶意](javascript:alert(1))',
    (url) => (url.startsWith('/uploads/') ? 'blob:http://127.0.0.1/demo' : url),
  );
  assert.match(html, /<img src="blob:http:\/\/127\.0\.0\.1\/demo" alt="截图" loading="lazy" \/>/);
  assert.doesNotMatch(html, /<img[^>]+src="javascript:/i);

  const extracted = extractMarkdownImages('```\n![ignored](/a.png)\n```\n![图1](/uploads/1.jpg) ![图2](https://example.com/2.png) ![坏](javascript:alert(1))');
  assert.deepEqual(extracted, [
    { alt: '图1', url: '/uploads/1.jpg' },
    { alt: '图2', url: 'https://example.com/2.png' },
  ]);
});

test('sample JSON data conforms to the public pages and publishing forms', () => {
  interface SiteData {
    site: typeof import('../src/data/site.json');
    now: typeof import('../src/data/now.json');
    projects: Project[];
    shelf: Shelf;
    about: About;
  }
  function read<K extends keyof SiteData>(file: K): SiteData[K] {
    return JSON.parse(readFileSync(new URL(`../src/data/${file}.json`, import.meta.url), 'utf8')) as SiteData[K];
  }
  function strings<T extends object>(item: T, keys: (keyof T & string)[]) {
    for (const key of keys) {
      const value = item[key];
      assert.ok(typeof value === 'string' && value.trim(), key);
    }
  }
  const stringList = (items: unknown) => {
    assert.ok(Array.isArray(items));
    assert.ok(items.every((item) => typeof item === 'string' && item.trim()));
  };
  const uniqueIds = (items: { id: string }[]) => {
    assert.ok(items.every(({ id }) => /^[a-z\d-]+$/.test(id)));
    assert.equal(new Set(items.map(({ id }) => id)).size, items.length);
  };

  const site = read('site');
  strings(site, ['name', 'title', 'description', 'eyebrow', 'heroTitle', 'heroIntro', 'github']);
  assert.equal(typeof site.email, 'string');
  assert.equal(typeof site.commentsEnvId, 'string');
  if (site.commentsEnvId) assert.match(site.commentsEnvId, /^https?:\/\//);
  strings(site.repo, ['owner', 'name', 'branch']);

  const now = read('now');
  assert.match(now.updatedAt, /^\d{4}\.(0[1-9]|1[0-2])$/);
  assert.deepEqual(now.items.map((item) => item.label).sort(), ['Badminton', 'Coding', 'Playing', 'Reading']);
  for (const item of now.items) strings(item, ['label', 'title', 'note']);

  const projects = read('projects');
  uniqueIds(projects);
  for (const project of projects) {
    strings(project, ['title', 'summary', 'status']);
    stringList(project.tags);
    assert.ok(Number.isInteger(project.year));
    assert.equal(typeof project.featured, 'boolean');
    for (const value of [project.demoUrl, project.githubUrl]) {
      assert.equal(typeof value, 'string');
      if (value) assert.match(value, /^https?:\/\//);
    }
  }

  const shelf = read('shelf');
  for (const group of [shelf.books, shelf.games, shelf.badminton]) uniqueIds(group);
  for (const book of shelf.books) {
    strings(book, ['title', 'author', 'note']);
    assert.ok(['reading', 'finished', 'wishlist'].includes(book.status));
    assert.ok(['ZH', 'EN'].includes(book.lang));
  }
  for (const game of shelf.games) {
    strings(game, ['title', 'platform', 'note']);
    assert.ok(['playing', 'finished', 'favorite'].includes(game.status));
  }
  for (const item of shelf.badminton) {
    strings(item, ['title', 'note']);
    assert.ok(isLogDate(item.date));
  }
  if (shelf.custom !== undefined) {
    assert.ok(Array.isArray(shelf.custom));
    uniqueIds(shelf.custom);
    for (const category of shelf.custom) {
      strings(category, ['title']);
      if (category.label !== undefined) assert.equal(typeof category.label, 'string');
      assert.ok(Array.isArray(category.items));
      uniqueIds(category.items);
      for (const item of category.items) {
        strings(item, ['title', 'note']);
        if (item.tag !== undefined) assert.equal(typeof item.tag, 'string');
        if (item.meta !== undefined) assert.equal(typeof item.meta, 'string');
      }
    }
  }

  const about = read('about');
  strings(about, ['headline', 'colophon']);
  stringList(about.paragraphs);
  for (const habit of about.habits) strings(habit, ['title', 'note']);
  for (const group of about.skills) {
    strings(group, ['title']);
    stringList(group.items);
  }
});

test('all Markdown files have valid frontmatter and bodies', () => {
  const folder = new URL('../src/content/log/', import.meta.url);
  const files = existsSync(folder) ? readdirSync(folder).filter((file) => file.endsWith('.md')) : [];
  for (const file of files) {
    const entry = parseLogMarkdown(readFileSync(new URL(file, folder), 'utf8'));
    assert.ok(entry.body.trim());
    const { hidden, ...publicFields } = entry;
    assert.deepEqual(parseLogMarkdown(serializeLogMarkdown(entry)), hidden ? entry : publicFields);
  }
});

test('preserves extended metadata when editing a note', () => {
  const data = {title:'测试',date:'2026-12-14',tag:'Code' as const,body:'正文',tags:['TypeScript','测试'],related:['note-id'],updatedAt:'2026-12-14',visibility:'draft',preview:true};
  assert.deepEqual(parseLogMarkdown(serializeLogMarkdown(data)),data);
});

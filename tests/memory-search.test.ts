import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchMemoryIndex, type PublicMemoryIndexItem } from '../src/lib/memory-search.ts';

const sample: PublicMemoryIndexItem[] = [
  {
    id: '2026-11-30-cet4-reading-journey',
    url: '/log/2026-11-30-cet4-reading-journey/',
    title: '从 44.4% 到 90%：这九天，我和四级仔细阅读的“破壁”随记',
    date: '2026-11-30',
    tag: 'English',
    excerpt: '记录精析 23 篇真题的过程',
    quote: '',
    content: '先刷了 18 篇四级仔细阅读，再精析定位句和同义替换，最后新题考出 9/10。',
  },
  {
    id: '2026-11-30-atoll-fork',
    url: '/log/2026-11-30-atoll-fork/',
    title: 'Atoll 二创笔记：把内存砍掉 84%',
    date: '2026-11-30',
    tag: 'Code',
    excerpt: 'macOS 刘海工具与 Codex 监控',
    quote: '',
    content: '基于 Swift 开发，优化了内存占用和窗口缩略图。',
  },
  {
    id: '2026-11-12-badminton-rhythm',
    url: '/log/2026-11-12-badminton-rhythm/',
    title: '羽毛球节奏',
    date: '2026-11-12',
    tag: 'Life',
    excerpt: '周五双打心得',
    quote: '',
    content: '多拍拉吊，保持步法连贯。',
  },
];

test('ranks CET-4 reading note first for a Chinese November reading question', () => {
  const results = searchMemoryIndex(sample, '我 11 月怎么练四级阅读的？', 3);
  assert.equal(results[0]?.id, '2026-11-30-cet4-reading-journey');
});

test('ranks Swift/macOS code note first for a project question', () => {
  const results = searchMemoryIndex(sample, 'Swift 内存优化做了什么', 3);
  assert.equal(results[0]?.id, '2026-11-30-atoll-fork');
});

test('returns recent fallback entries when no keyword matches', () => {
  const results = searchMemoryIndex(sample, '完全不存在的宇宙飞船', 2);
  assert.equal(results.length, 2);
});

test('keeps a month-specific question within its requested period', () => {
  const december = { ...sample[0], date: '2026-12-14', id: 'december' };
  assert.deepEqual(searchMemoryIndex([...sample, december], '2026年12月 Swift 项目'), [december]);
  assert.deepEqual(searchMemoryIndex(sample, '12 月代码'), []);
});

const calendar = ['2025-12', '2026-01', '2026-10', '2026-11', '2026-12', '2027-01']
  .map(month => ({ ...sample[0], id: month, date: month + '-01' }));
const lookup = (query: string) => searchMemoryIndex(calendar, query).map(item => item.id).sort();

test('respects spaces around year and month without admitting other years', () => {
  assert.deepEqual(lookup('2026 年 12 月项目'), ['2026-12']);
  assert.deepEqual(lookup('2025年 12 月项目'), ['2025-12']);
  assert.deepEqual(lookup('2026 年 10 月和 12 月'), ['2026-10', '2026-12']);
});

test('includes intermediate months and handles a year boundary', () => {
  assert.deepEqual(lookup('2026.10 至 2026.12'), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(lookup('2026年12月到1月'), ['2026-12', '2027-01']);
  assert.deepEqual(lookup('2025-12 到 2026-01'), ['2025-12', '2026-01']);
  assert.deepEqual(lookup('10 至 11 月'), ['2026-10', '2026-11']);
  assert.deepEqual(lookup('11 月至 1 月'), ['2025-12', '2026-01', '2026-11', '2026-12', '2027-01']);
});

test('reserves room for both months when one has many stronger matches', () => {
  const results = searchMemoryIndex([...sample, calendar[4]], '11 月和 12 月分别做了什么 Swift 项目', 2);
  assert.deepEqual(results.map(item => item.date.slice(0, 7)).sort(), ['2026-11', '2026-12']);
});

test('retrieves a conclusion beyond the previous 2600-character cutoff', () => {
  const long = {...sample[0],content:'## 背景\n' + '记录一些普通的日子。'.repeat(600) + '\n## 解决方案\n修复了渲染管线的泄漏。'};
  const [result] = searchMemoryIndex([long,...sample.slice(1)],'渲染管线泄漏');
  assert.match(result.content,/解决方案/);
  assert.ok(result.content.length < 2400);
});

test('matches a paraphrase using a local concept even without a shared bigram', () => {
  const item = {...sample[1],title:'记录',excerpt:'',content:'刘海区域的窗口切换'};
  assert.equal(searchMemoryIndex([sample[2],item],'Dynamic Island',1,false)[0]?.id,item.id);
  assert.equal(searchMemoryIndex(sample,'宇宙飞船',5,false).length,0);
});

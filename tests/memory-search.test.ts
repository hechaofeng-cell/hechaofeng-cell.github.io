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

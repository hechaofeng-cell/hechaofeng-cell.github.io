import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { askMemoryTree, organizeNoteWithAi } from '../src/lib/ai-client.ts';

test('organizeNoteWithAi sends bearer token and normalizes response fields', async () => {
  const originalFetch = globalThis.fetch;
  let capturedAuth = '';
  let capturedUrl = '';
  globalThis.fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedAuth = (init?.headers as Record<string, string>)?.Authorization ?? '';
    return Response.json({
      title: '测试标题',
      tag: 'Code',
      excerpt: '一段简介',
      quote: '',
      quoteAuthor: '',
      body: '整理后的正文',
    });
  };
  try {
    const res = await organizeNoteWithAi('https://ai.example.com/', 'gh-token-123', { notes: '速记内容' });
    assert.equal(capturedUrl, 'https://ai.example.com/api/ai-organize');
    assert.equal(capturedAuth, 'Bearer gh-token-123');
    assert.equal(res.title, '测试标题');
    assert.equal(res.tag, 'Code');
    assert.equal(res.body, '整理后的正文');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('askMemoryTree sanitizes unsafe source URLs and returns structured sources', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({
    answer: '你通过精析真题提升了阅读正确率。',
    sources: [
      { id: 'cet4', title: '四级随记', date: '2026-11-30', url: '/log/cet4/' },
      { id: 'evil', title: '恶意链接', date: '2026-11-30', url: 'javascript:alert(1)' },
    ],
  });
  try {
    const res = await askMemoryTree('https://ai.example.com', {
      question: '怎么练四级？',
      contexts: [{ id: 'cet4', title: '四级随记', date: '2026-11-30', url: '/log/cet4/', content: '精析真题' }],
    });
    assert.match(res.answer, /正确率/);
    assert.equal(res.sources[0]?.url, '/log/cet4/');
    assert.equal(res.sources[1]?.url, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

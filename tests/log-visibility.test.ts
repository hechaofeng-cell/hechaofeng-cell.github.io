import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { utf8ToBase64 } from '../src/lib/content-format.ts';
import { hideLog, restoreLog, type RepoConnection } from '../src/lib/log-visibility.ts';

const source: RepoConnection = { repo: { owner: 'owner', name: 'public-blog', branch: 'main' }, token: 'test-public' };
const archive: RepoConnection = { repo: { owner: 'owner', name: 'archive', branch: 'main' }, token: 'test-private' };
const name = '2026-11-30-note.md';
const original = '\uFEFF---\r\ntitle: "测试"\r\n---\r\n原文\r\n';
const publicFile = { encoding: 'base64', sha: 'published-blob', content: utf8ToBase64(original) };
const writeResult = { content: { sha: 'saved-blob' }, commit: { sha: 'commit', html_url: 'https://github.com/' } };
const privateMetadata = { private: true, visibility: 'private', permissions: { push: true } };

test('hiding preserves the original markdown before removing the exact public revision', async () => {
  await withMock(async (calls) => {
    await hideLog(source, archive, name, 'published-blob');
    assert.deepEqual(calls.map(({ method }) => method), ['GET', 'GET', 'GET', 'PUT', 'DELETE']);
    assert.equal(calls[3].body?.content, publicFile.content);
    assert.equal(calls[4].body?.sha, 'published-blob');
  });
});

test('a failed private write cannot remove the public original', async () => {
  await withMock(async (calls) => {
    await expectFailure(() => hideLog(source, archive, name, 'published-blob'), /GitHub 拒绝/);
    assert.deepEqual(calls.map(({ method }) => method), ['GET', 'GET', 'GET', 'PUT']);
  }, { archiveWriteStatus: 403 });
});

test('a public archive is rejected before transferring the note', async () => {
  await withMock(async (calls) => {
    await expectFailure(() => hideLog(source, archive, name, 'published-blob'), /私有仓库/);
    assert.deepEqual(calls.map(({ method }) => method), ['GET']);
  }, { archiveIsPublic: true });
});

test('restoring recreates the original path and does not remove the private backup', async () => {
  await withMock(async (calls) => {
    await restoreLog(source, archive, name, 'saved-blob');
    assert.deepEqual(calls.map(({ method }) => method), ['GET', 'GET', 'GET', 'PUT']);
    assert.equal(calls[3].path, `/repos/owner/public-blog/contents/src/content/log/${name}`);
    assert.equal(calls[3].body?.content, publicFile.content);
    assert.equal(calls[3].body?.sha, undefined);
  }, { restoring: true });
});

async function expectFailure(run: () => Promise<unknown>, pattern: RegExp) {
  let details: unknown;
  try {
    await run();
  } catch (error) {
    details = error;
  }
  assert.ok(details instanceof Error);
  assert.match(details.message, pattern);
}

interface Call {
  method: string;
  path: string;
  body?: Record<string, unknown>;
}

async function withMock(run: (calls: Call[]) => Promise<void>, mode: {
  archiveWriteStatus?: number;
  archiveIsPublic?: boolean;
  restoring?: boolean;
} = {}) {
  const fetch = globalThis.fetch;
  const calls: Call[] = [];
  globalThis.fetch = async (input, init) => {
    const path = new URL(String(input)).pathname;
    const method = init?.method ?? 'GET';
    calls.push({ method, path, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
    if (path === '/repos/owner/archive') {
      return Response.json(mode.archiveIsPublic ? { private: false, visibility: 'public' } : privateMetadata);
    }
    const inArchive = path.startsWith('/repos/owner/archive/');
    if (method === 'GET') {
      const exists = inArchive ? mode.restoring : !mode.restoring;
      const file = inArchive ? { ...publicFile, sha: 'saved-blob' } : publicFile;
      return exists ? Response.json(file) : Response.json({}, { status: 404 });
    }
    return Response.json(writeResult, { status: inArchive ? mode.archiveWriteStatus ?? 200 : 200 });
  };
  try {
    await run(calls);
  } finally {
    globalThis.fetch = fetch;
  }
}

import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { utf8ToBase64, base64ToUtf8 } from '../src/lib/content-format.ts';
import { hideLog, listRepoLogs, readRepoLog, restoreLog, type RepoConnection } from '../src/lib/log-visibility.ts';

const source: RepoConnection = { repo: { owner: 'owner', name: 'site', branch: 'preview' }, token: 'test-token' };
const name = '2026-11-30-note.md';
const directory = '/repos/owner/site/contents/src/content/log';
const header = '\uFEFF---  \r\n# keep this comment\r\ntitle: "随记"\r\ndate: 2026-11-30\r\ntag: Life\r\n';
const body = '--- \r\n\r\n正文 🏸  \r\n---\r\nhidden: true\r\n';
const original = header + body;
const hidden = header + 'hidden: true\r\n' + body;

interface MockRepo {
  writes: { path: string; content: string; branch: string; sha: string }[];
  requests: () => number;
  failNextWrite: () => void;
}

async function withRepo(
  files: Record<string, { content: string; sha: string }>,
  run: (repo: MockRepo) => Promise<void>,
) {
  const writes: { path: string; content: string; branch: string; sha: string }[] = [];
  let conflict = false;
  const fetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async (input, options) => {
    requests++;
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://api.github.com');
    assert.equal(new Headers(options?.headers).get('Authorization'), 'Bearer test-token');
    assert.ok(url.pathname === directory || url.pathname.startsWith(directory + '/'), url.pathname);
    if (options?.method === 'GET') {
      assert.equal(url.searchParams.get('ref'), 'preview');
      if (url.pathname === directory) {
        return Response.json([
          ...Object.keys(files).map((name) => ({ name, type: 'file' })),
          { name: 'subfolder.md', type: 'dir' },
          { name: 'README.txt', type: 'file' },
        ]);
      }
      const file = files[url.pathname.slice(directory.length + 1)];
      return Response.json({ encoding: 'base64', sha: file.sha, content: utf8ToBase64(file.content) });
    }
    assert.equal(options?.method, 'PUT');
    const request = JSON.parse(String(options?.body));
    const filename = url.pathname.slice(directory.length + 1);
    assert.equal(request.sha, files[filename].sha);
    const content = base64ToUtf8(request.content);
    writes.push({ path: url.pathname, content, branch: request.branch, sha: request.sha });
    if (conflict) {
      conflict = false;
      return Response.json({}, { status: 409 });
    }
    const sha = `blob-${writes.length + 1}`;
    files[filename] = { content, sha };
    return Response.json({ content: { sha }, commit: { sha: 'deployment', html_url: 'https://example.test/commit' } });
  };
  try {
    await run({ writes, requests: () => requests, failNextWrite: () => { conflict = true; } });
  } finally {
    globalThis.fetch = fetch;
  }
}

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

test('hides and restores in place, keeping the original file, CRLF, BOM and body', async () => {
  await withRepo({ [name]: { content: original, sha: 'blob-1' } }, async ({ writes }) => {
    const first = await hideLog(source, name, 'blob-1');
    assert.equal(first.note.hidden, true);
    assert.equal(first.note.entry?.hidden, true);
    assert.equal(first.note.sha, 'blob-2');
    assert.equal(first.commit?.sha, 'deployment');
    assert.deepEqual(writes, [{ path: `${directory}/${name}`, content: hidden, branch: 'preview', sha: 'blob-1' }]);

    const restored = await restoreLog(source, name, 'blob-2');
    assert.equal(restored.note.hidden, false);
    assert.equal(restored.note.entry?.hidden, undefined);
    assert.equal(restored.commit?.sha, 'deployment');
    assert.deepEqual(writes[1], { path: `${directory}/${name}`, content: original, branch: 'preview', sha: 'blob-2' });
  });
});

test('reads current hidden states and skips directory and non-Markdown entries', async () => {
  const other = 'other.md';
  await withRepo({
    [name]: { content: hidden, sha: 'blob-1' },
    [other]: { content: header + 'hidden: false\r\n' + body, sha: 'other-blob' },
  }, async () => {
    assert.equal((await readRepoLog(source, name)).hidden, true);
    assert.deepEqual((await listRepoLogs(source)).map(({ name, hidden }) => [name, hidden]), [[name, true], [other, false]]);
  });
});

test('rejects stale SHAs before writing on both visibility operations', async () => {
  await withRepo({ [name]: { content: hidden, sha: 'latest' } }, async ({ writes }) => {
    await expectFailure(() => hideLog(source, name, 'old-sha'), /已经更新/);
    await expectFailure(() => restoreLog(source, name, 'old-sha'), /已经更新/);
    assert.deepEqual(writes, []);
  });
});

test('propagates a GitHub write conflict if the file changes after it was read', async () => {
  await withRepo({ [name]: { content: original, sha: 'blob-1' } }, async ({ writes, failNextWrite }) => {
    failNextWrite();
    await expectFailure(() => hideLog(source, name, 'blob-1'), /版本发生冲突/);
    assert.equal(writes[0].sha, 'blob-1');
    assert.equal((await readRepoLog(source, name)).hidden, false);
  });
});

test('skips the write when the requested visibility is already in effect', async () => {
  await withRepo({
    [name]: { content: hidden, sha: 'hidden-sha' }, 'public.md': { content: original, sha: 'public-sha' },
  }, async ({ writes, requests }) => {
    assert.equal((await hideLog(source, name, 'hidden-sha')).commit, undefined);
    assert.equal((await restoreLog(source, 'public.md', 'public-sha')).commit, undefined);
    await expectFailure(() => readRepoLog(source, '../outside.md'), /文件名无效/);
    assert.deepEqual(writes, []);
    assert.equal(requests(), 2);
  });
});

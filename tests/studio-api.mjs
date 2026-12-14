import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const temp = mkdtempSync(join(tmpdir(), 'studio-test-'));
const original = globalThis.fetch;
try {
  execFileSync('pnpm', [
    'exec',
    'tsc',
    '-p',
    'vercel-ai',
    '--noEmit',
    'false',
    '--outDir',
    temp,
    '--rootDir',
    'vercel-ai/api',
  ]);
  writeFileSync(join(temp, 'package.json'), '{"type":"module"}');
  const { default: studio } = await import(pathToFileURL(join(temp, 'studio.js')).href);
  process.env.STUDIO_SESSION_SECRET = 'only-a-local-unit-test-secret';
  const origin = 'https://02123456.xyz';
  async function invoke(body, cookie = '', site = origin) {
    const headers = {};
    const res = {
      setHeader(name, value) {
        headers[name] = value;
      },
      status(status) {
        return { json: (data) => ({ status, data, headers }), end: () => ({ status, headers }) };
      },
    };
    return studio(
      { method: 'POST', headers: { origin: site, cookie, 'content-type': 'application/json' }, body },
      res,
    );
  }
  const access = {
    action: 'repo',
    url: 'https://api.github.com/repos/hechaofeng-cell/myweb-private-notes/contents/notes?ref=main',
    method: 'GET',
  };
  let isPrivate = false;
  globalThis.fetch = async (input) => {
    const path = new URL(input).pathname;
    if (path === '/user') return Response.json({ login: 'hechaofeng-cell' });
    if (path.endsWith('/hechaofeng-cell.github.io')) return Response.json({ permissions: { push: true } });
    if (path.endsWith('/myweb-private-notes')) return Response.json({ private: isPrivate });
    if (path.endsWith('/contents/notes')) return Response.json([]);
    throw Error('Unexpected request');
  };
  assert.equal((await invoke(access)).status, 401);
  const login = await invoke({ action: 'login', token: 'fixture' });
  assert.equal(login.status, 200);
  const cookie = login.headers['Set-Cookie'].split(';')[0];
  assert.equal((await invoke(access, cookie)).status, 403);
  isPrivate = true;
  assert.equal((await invoke(access, cookie)).status, 200);
  assert.equal((await invoke(access, cookie, 'https://example.org')).status, 403);
  assert.equal(
    (await invoke({ ...access, url: access.url.replace('/notes?', '/src?') }, cookie)).status,
    403,
  );
  assert.match((await invoke({ action: 'logout' }, cookie)).headers['Set-Cookie'], /Max-Age=0/);
  console.log('Studio session and private repository checks passed');
} finally {
  globalThis.fetch = original;
  rmSync(temp, { recursive: true, force: true });
}

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readSession, writeSession} from '../vercel-ai/api/_session.ts';
import type {VercelResponse} from '../vercel-ai/api/_shared.ts';

test('studio session is encrypted, origin-bound and removable', () => {
  process.env.STUDIO_SESSION_SECRET = 'isolated-unit-test-material-123456';
  let header = '';
  const res = {setHeader(_name:string,value:string){ header = value; }} as VercelResponse;
  writeSession(res,'test-credential');
  assert.doesNotMatch(header,/test-credential/);
  assert.match(header,/Secure; HttpOnly; SameSite=Strict/);
  const cookie = header.split(';')[0];
  const origin = 'https://02123456.xyz';
  assert.equal(readSession({headers:{cookie,origin}}),'test-credential');
  assert.equal(readSession({headers:{cookie}}),'');
  assert.equal(readSession({headers:{cookie:cookie.slice(0,-6),origin}}),'');
  writeSession(res,'');
  assert.match(header,/Max-Age=0/);
});

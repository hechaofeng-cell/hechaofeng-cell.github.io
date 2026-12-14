import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callChatModel } from '../api/_shared.ts';

test('Astra reads completed Responses messages and preserves legacy chat routing', async t => {
  const messages = [{ role: 'user' as const, content: '请返回 JSON' }];
  const env = process.env;
  process.env = { ...env, AI_MODEL: 'gpt-6.3-astra', AI_API_KEY: 'fixture', AI_API_BASE: 'https://example.org/v1/' };
  t.after(() => { process.env = env; });
  let incomplete = false;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (body.model === 'legacy') {
      assert.equal(url, 'https://example.org/v1/chat/completions');
      assert.deepEqual(body.messages, messages);
      return Response.json({ choices: [{ message: { content: 'ok' } }] });
    }
    assert.equal(url, 'https://example.org/v1/responses');
    assert.deepEqual(body.input, messages);
    assert.equal(body.store, false);
    assert.equal(body.temperature, undefined);
    return Response.json({ status: incomplete ? 'incomplete' : 'completed', output: [
      { type: 'reasoning' },
      { type: 'message', content: [{ type: 'output_text', text: '{}' }] },
    ] });
  });
  assert.equal(await callChatModel(messages), '{}');
  incomplete = true;
  await assert.rejects(callChatModel(messages), /未完成/);
  process.env.AI_MODEL = 'legacy';
  assert.equal(await callChatModel(messages), 'ok');
});

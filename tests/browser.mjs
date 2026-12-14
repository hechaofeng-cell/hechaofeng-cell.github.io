import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const root = 'http://127.0.0.1:48678';
const server = spawn('python3', ['-m', 'http.server', '48678', '--bind', '127.0.0.1', '-d', 'dist'], {
  stdio: 'ignore',
});
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome' });
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 860 } });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) =>
      route.request().url().startsWith(root) ? route.continue() : route.abort(),
    );
    await page.goto(root);
    if (await page.locator('.cover-tree').count()) {
      await page.click('.cover-tree');
      await page.click('.memory-summary');
      await page.click('.cover-tree');
      const month = page.locator('[data-memory-month]');
      await month.selectOption({ index: 1 });
      await page.click('[data-memory-all]');
      await page.waitForSelector('[data-memory-entry]');
      const dates = await page
        .locator('[data-entry-date]')
        .evaluateAll((nodes) => nodes.map((n) => n.dataset.entryDate));
      const period = await month.inputValue();
      assert.ok(dates.every((date) => date.startsWith(period)));
    }
    await page.locator('.wordmark').click({ modifiers: ['Shift'] });
    await page.waitForSelector('dialog[open] input[type=password]');
    await page.goto(root + '/admin/');
    await page.click('#open-connection');
    await page.waitForSelector('dialog[open] input[type=password]');
    // Exercise both public and private editors without sending credentials or touching a repository.
    const files = new Map();
    await page.route('https://ai.02123456.xyz/api/studio', async (route) => {
      const request = route.request().postDataJSON();
      const path = request.url && new URL(request.url).pathname.split('/contents/')[1];
      let data = {};
      if (path?.startsWith('src/data/')) {
        const { readFileSync } = await import('node:fs');
        data = { encoding: 'base64', content: readFileSync(path).toString('base64'), sha: 'base' };
      } else if (request.method === 'PUT') {
        assert.ok(request.url.includes('/myweb-private-notes/contents/notes/'));
        files.set(path, request.body.content);
        data = { content: { sha: 'saved' }, commit: { sha: 'test' } };
      } else if (files.has(path)) {
        data = { encoding: 'base64', content: files.get(path), sha: 'saved' };
      } else if (path) {
        data = [...files.keys()]
          .filter((key) => key.startsWith(path + '/'))
          .map((key) => ({ type: 'file', name: key.split('/')[1] }));
      }
      await route.fulfill({
        json: data,
        headers: { 'Access-Control-Allow-Origin': root, 'Access-Control-Allow-Credentials': 'true' },
      });
    });
    await page.fill('[name=token]', 'fake-token-for-browser-test');
    await page.click('#connect');
    await page.click('#tab-private');
    await page.fill('#private-title', '测试私人笔记');
    await page.fill('#private-body', '只在本地测试');
    await page.click('#private-save');
    await page.waitForSelector('#private-list button');
    assert.equal(files.size, 1);
    assert.ok(
      !(await page.evaluate(() => JSON.stringify(localStorage).includes('fake-token-for-browser-test'))),
    );
    await page.reload();
    await page.click('#tab-private');
    await page.click('#private-list button');
    assert.equal(await page.inputValue('#private-body').then((x) => x.trim()), '只在本地测试');
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Browser checks passed', width);
  }
} finally {
  await browser?.close();
  server.kill();
}

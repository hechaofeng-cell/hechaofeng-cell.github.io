import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const root = 'http://127.0.0.1:48678';
const server = spawn('python3', ['-m', 'http.server', '48678', '--bind', '127.0.0.1', '-d', 'dist'], {stdio: 'ignore'});
let browser;
try {
  browser = await chromium.launch({channel:'chrome'});
  for (const width of [390, 1280]) {
    const page = await browser.newPage({viewport: {width, height: 860}});
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(root) ? route.continue() : route.abort());
    await page.goto(root);
    if (await page.locator('.cover-tree').count()) {
      await page.click('.cover-tree');
      await page.click('.memory-summary');
      await page.click('.cover-tree');
      const month = page.locator('[data-memory-month]');
      await month.selectOption({index:1});
      await page.click('[data-memory-all]');
      await page.waitForSelector('[data-memory-entry]');
      const dates = await page.locator('[data-entry-date]').evaluateAll(nodes => nodes.map(n => n.dataset.entryDate));
      const period = await month.inputValue();
      assert.ok(dates.every(date => date.startsWith(period)));
    }
    await page.locator('.wordmark').click({modifiers:['Shift']});
    await page.waitForSelector('dialog[open] input[type=password]');
    await page.goto(root+'/admin/');
    await page.click('#open-connection');
    await page.waitForSelector('dialog[open] input[type=password]');
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Browser checks passed',width);
  }
} finally {
  await browser?.close();
  server.kill();
}

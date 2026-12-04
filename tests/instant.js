const { chromium } = require('playwright');
// منتج جديد: المقارنة تشتغل لحالها، والزر الصغير والنافذة يبدون بالتوفير بدل "منتج جديد"
const assert = require('node:assert/strict');
const path = require('path'), fs = require('fs');
const EXT = path.resolve(__dirname, '..');
const fx = (f) => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');
const html = (b) => (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: b });
(async () => {
  const ctx = await chromium.launchPersistentContext('', { headless: true, channel: 'chromium',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  await ctx.route('https://www.amazon.sa/**', html(fx('amazon-product.html')));
  await ctx.route('https://www.noon.com/**', html(fx('noon-search.html')));
  await ctx.route('https://ar.aliexpress.com/**', html(fx('aliexpress-search.html')));
  await ctx.route('https://**', (r) => r.abort());
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const extId = sw.url().split('/')[2];
  const page = await ctx.newPage();
  await page.goto('https://www.amazon.sa/dp/B0CHWRXH8B');
  const panel = page.locator('laqta-panel');
  await page.waitForFunction(() => /وفّر/.test(document.querySelector('laqta-panel')?.shadowRoot?.querySelector('.pill')?.innerText || ''), null, { timeout: 15000 });
  await panel.evaluate((h) => h.shadowRoot.querySelector('[data-act=open]').click());
  const text = await panel.evaluate((h) => h.shadowRoot.querySelector('.panel').innerText);
  assert.match(text, /💰 وفّر/);
  assert.match(text, /أول مرة نشوفه/);
  const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'https://www.amazon.sa/*' }))[0].id);
  const pop = await ctx.newPage();
  await pop.addInitScript((id) => { const q = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async (o) => (o.active ? [{ id, url: 'https://www.amazon.sa/dp/B0CHWRXH8B' }] : q(o)); }, tabId);
  await pop.goto(`chrome-extension://${extId}/src/popup/popup.html`);
  await pop.waitForSelector('#goBest');
  assert.match(await pop.locator('#current').innerText(), /وفّر[\s\S]*روح له في نون/);
  await ctx.close();
  console.log('INSTANT OK');
})().catch((e) => { console.error(e); process.exit(1); });

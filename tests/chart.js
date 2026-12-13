// الرسم: يعرض السعر الحالي، ولما تمرّر عليه يعرض سعر وتاريخ كل نقطة
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('path'), fs = require('fs');
const EXT = path.resolve(__dirname, '..');
const shot = process.argv[2];
(async () => {
  const ctx = await chromium.launchPersistentContext('', { headless: true, channel: 'chromium', viewport: { width: 1000, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  await ctx.route('https://www.amazon.sa/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(__dirname, 'fixtures/amazon-product.html'), 'utf8') }));
  await ctx.route('https://**', (r) => r.abort());
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  await sw.evaluate(async () => {
    const day = 864e5, now = Date.now();
    await chrome.storage.local.set({ settings: { ...(await chrome.storage.local.get('settings')).settings, compareEnabled: false },
      'h:amazon:B0CHWRXH8B': { key: 'amazon:B0CHWRXH8B', store: 'amazon', url: 'https://www.amazon.sa/dp/B0CHWRXH8B', title: 'سماعة',
      points: [{ t: now - 14 * day, p: 999 }, { t: now - 8 * day, p: 849 }, { t: now - 6 * day, p: 999 }, { t: now - 3 * day, p: 949 }], watch: null } });
  });
  const page = await ctx.newPage();
  await page.goto('https://www.amazon.sa/dp/B0CHWRXH8B');
  const panel = page.locator('laqta-panel');
  await page.waitForFunction(() => document.querySelector('laqta-panel')?.shadowRoot?.querySelector('[data-act=open]'), null, { timeout: 15000 });
  await panel.evaluate((h) => h.shadowRoot.querySelector('[data-act=open]').click());
  await page.waitForFunction(() => document.querySelector('laqta-panel').shadowRoot.querySelector('svg.chart'));
  const tip = () => panel.evaluate((h) => h.shadowRoot.querySelector('.tip').innerText);
  assert.match(await tip(), /الحين: .*899/);
  const box = await panel.evaluate((h) => { const r = h.shadowRoot.querySelector('svg.chart').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  // منتصف الرسم تقريباً = قبل 7 أيام، والسعر وقتها 849
  await page.mouse.move(box.x + box.w * 0.5, box.y + box.h / 2);
  const t = await tip();
  assert.match(t, /849/);
  assert.doesNotMatch(t, /الحين/);
  if (shot) await panel.evaluate((h) => h.shadowRoot.querySelector('svg.chart').scrollIntoView({ block: 'center' })), await page.mouse.move(box.x + box.w * 0.5, box.y + box.h / 2), await page.screenshot({ path: shot });
  await page.mouse.move(5, 5);
  assert.match(await tip(), /الحين/);
  await ctx.close();
  console.log('CHART OK');
})().catch((e) => { console.error(e); process.exit(1); });

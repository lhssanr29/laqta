// اختبار شامل: يحمّل الإضافة في Chromium ويحاكي صفحات المتاجر، ثم يلتقط صورة للوحة.
// تشغيل: node tests/e2e.js  (يحتاج playwright)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const EXT = path.resolve(__dirname, '..');
const fx = (f) => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');
const DAY = 864e5;

(async () => {
  const ctx = await chromium.launchPersistentContext('', {
    headless: true,
    channel: 'chromium',
    locale: 'ar-SA',
    viewport: { width: 1100, height: 900 },
    deviceScaleFactor: 2,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  const routes = async (target) => {
    await target.route('https://www.amazon.sa/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: fx('amazon-product.html') }));
    await target.route('https://www.noon.com/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: fx('noon-search.html') }));
    await target.route('https://ar.aliexpress.com/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: fx('aliexpress-search.html') }));
    await target.route('https://raw.githubusercontent.com/**', (r) =>
      r.fulfill({ contentType: 'application/json', body: JSON.stringify({ coupons: [{ store: 'amazon', code: 'TESTCODE', title_ar: 'كوبون تجريبي للاختبار فقط' }] }) })
    );
  };
  await routes(ctx);

  let sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  // سجل أسعار تجريبي: السعر كان ~899 ثم رُفع إلى 1099 قبل الموسم ثم "خُفّض" إلى 899
  const now = Date.now();
  const pts = [[100, 905], [85, 899], [70, 902], [55, 899], [40, 1099], [25, 1099], [10, 1089]].map(([d, p]) => ({ t: now - d * DAY, p }));
  await sw.evaluate((points) => chrome.storage.local.set({ 'h:amazon:B0CHWRXH8B': { key: 'amazon:B0CHWRXH8B', store: 'amazon', id: 'B0CHWRXH8B', points, watch: null, createdAt: points[0].t } }), pts);

  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('https://www.amazon.sa/dp/B0CHWRXH8B');
  const pill = page.locator('laqta-panel .pill');
  await pill.waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(__dirname, 'out-pill.png') });
  await pill.click();
  await page.locator('laqta-panel .offer').first().waitFor({ timeout: 15000 }).catch(() => console.log('no offers rendered'));
  await page.waitForTimeout(500);
  await page.locator('laqta-panel .panel').screenshot({ path: path.join(__dirname, 'out-panel.png') });
  console.log('panel text:', (await page.locator('laqta-panel .panel').innerText()).slice(0, 1500));

  const stored = await sw.evaluate(() => chrome.storage.local.get(null));
  const item = stored['h:amazon:B0CHWRXH8B'];
  const compare = stored['c:amazon:B0CHWRXH8B'];
  console.log('points:', item.points.length, 'last:', item.points.at(-1).p);
  console.log('compare:', JSON.stringify(compare && compare.data.results.map((r) => [r.store, r.price, r.match.toFixed(2)])));
  console.log('compare errors:', JSON.stringify(compare && compare.data.errors));
  console.log('page errors:', errors);
  await ctx.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

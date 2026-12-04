// اختبار شامل: يحمّل الإضافة في Chromium ويحاكي صفحات المتاجر، ثم يلتقط صوراً للوحة (فاتح وداكن).
// تشغيل: node tests/e2e.js  (يحتاج playwright)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const EXT = path.resolve(__dirname, '..');
const OUT = (f) => path.join(__dirname, f);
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
  const html = (body) => (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body });
  await ctx.route('https://www.amazon.sa/**', html(fx('amazon-product.html')));
  await ctx.route('https://www.noon.com/**', html(fx('noon-search.html')));
  await ctx.route('https://ar.aliexpress.com/**', html(fx('aliexpress-search.html')));
  await ctx.route('https://raw.githubusercontent.com/**', (r) =>
    r.fulfill({
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ coupons: [{ store: 'amazon', code: 'TESTCODE', title_ar: 'كوبون تجريبي للاختبار فقط', verified_at: '2026-12-01' }] }),
    })
  );

  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const extId = sw.url().split('/')[2];

  // 1) صفحة الترحيب تفتح عند التثبيت
  await new Promise((r) => setTimeout(r, 1500));
  const welcome = ctx.pages().find((p) => p.url().includes('/welcome/'));
  assert.ok(welcome, 'welcome page should open on install');
  await welcome.setViewportSize({ width: 700, height: 1100 });
  await welcome.screenshot({ path: OUT('out-welcome.png'), fullPage: true });
  await welcome.click('[data-aff="1"]'); // المستخدم يوافق على العمولة صراحة
  await welcome.close();

  // سجل أسعار تجريبي: السعر كان ~899 ثم رُفع إلى 1099 قبل الموسم ثم "خُفّض" إلى 899
  const now = Date.now();
  const pts = [[100, 905], [85, 899], [70, 902], [55, 899], [40, 1099], [25, 1099], [10, 1089]].map(([d, p]) => ({ t: now - d * DAY, p }));
  await sw.evaluate((points) => chrome.storage.local.set({ 'h:amazon:B0CHWRXH8B': { key: 'amazon:B0CHWRXH8B', store: 'amazon', id: 'B0CHWRXH8B', points, watch: null, createdAt: points[0].t } }), pts);

  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // 2) صفحة بحث: المحمّل الخفيف فقط، بدون لوحة
  await page.goto('https://www.amazon.sa/s?k=airpods');
  await page.waitForTimeout(2000);
  assert.equal(await page.locator('laqta-panel').count(), 0, 'no panel on non-product pages');

  // 3) صفحة منتج: تُحقن اللوحة كزر صغير مطوي
  await page.goto('https://www.amazon.sa/-/ar/dp/B0CHWRXH8B');
  const pill = page.locator('laqta-panel .pill');
  await pill.waitFor({ timeout: 10000 });
  await page.waitForTimeout(600);
  console.log('pill:', await pill.innerText());
  await page.screenshot({ path: OUT('out-pill.png') });

  // 4) فتح اللوحة (فاتح)
  await sw.evaluate(() => chrome.storage.local.get('settings').then(({ settings }) => chrome.storage.local.set({ settings: { ...settings, theme: 'light' } })));
  await pill.click();
  await page.locator('laqta-panel .offer').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(400);
  const panel = page.locator('laqta-panel .panel');
  await panel.screenshot({ path: OUT('out-panel-light.png') });
  const text = await panel.innerText();
  assert.match(text, /خصم وهمي غالباً/);
  // لا يوجد tag عمولة مُعد في config.js، فيجب ألا تظهر علامة 🔗 ولا ادعاء بوجود عمولة
  assert.doesNotMatch(text, /🔗/, 'no affiliate marker when no affiliate is configured');
  assert.match(text, /بدون روابط عمولة/);

  // 5) زر المظهر ← داكن
  await page.locator('laqta-panel [data-act="theme"]').click(); // light → auto
  await page.locator('laqta-panel [data-act="theme"]').click(); // auto → dark
  await page.waitForTimeout(300);
  assert.equal(await page.locator('laqta-panel .root').getAttribute('data-theme'), 'dark');
  await panel.screenshot({ path: OUT('out-panel-dark.png') });

  // 6) وضع "مخفي": لا لوحة إطلاقاً
  await sw.evaluate(() => chrome.storage.local.get('settings').then(({ settings }) => chrome.storage.local.set({ settings: { ...settings, panelMode: 'off' } })));
  await page.reload();
  await page.waitForTimeout(2500);
  assert.equal(await page.locator('laqta-panel .pill').count(), 0, 'panelMode=off hides the panel');

  // 7) النافذة المنبثقة (داكن)
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 370, height: 640 });
  await popup.goto(`chrome-extension://${extId}/src/popup/popup.html`);
  await popup.click('[data-tab="settings"]');
  await popup.waitForTimeout(500);
  await popup.screenshot({ path: OUT('out-popup-dark.png') });

  const stored = await sw.evaluate(() => chrome.storage.local.get(null));
  console.log('points:', stored['h:amazon:B0CHWRXH8B'].points.length, '| settings:', JSON.stringify(stored.settings));
  console.log('page errors:', errors);
  assert.equal(errors.length, 0);
  console.log('E2E OK');
  await ctx.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

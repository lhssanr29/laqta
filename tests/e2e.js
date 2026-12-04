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
      // STORE_SHOTS=1: بدون كوبون تجريبي (لصور المتجر)
      body: JSON.stringify({ coupons: process.env.STORE_SHOTS ? [] : [{ store: 'amazon', code: 'TESTCODE', title_ar: 'كوبون تجريبي للاختبار فقط', verified_at: new Date().toISOString().slice(0, 10) }] }),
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

  // المستخرج العام (سلة/زد/Shopify/WooCommerce) — نختبره داخل صفحة من الإضافة
  const gen = await welcome.evaluate(([a, b]) => {
    const L = window.Laqta;
    const parse = (h) => new DOMParser().parseFromString(h, 'text/html');
    return [
      L.extractProduct(parse(a), 'https://www.niceonesa.com/p/oud-royal-100ml', { generic: true }),
      L.extractProduct(parse(b), 'https://coffee-shop.sa/product/grinder/', { generic: true }),
      L.extractProduct(parse('<html><body><h1>عن المتجر</h1></body></html>'), 'https://www.niceonesa.com/about', { generic: true }),
    ];
  }, [fx('generic-store.html'), fx('woo-store.html')]);
  console.log('generic:', JSON.stringify(gen.map((g) => g && [g.ok, g.storeName, g.id, g.price, g.was, g.rating])));
  assert.deepEqual([gen[0].ok, gen[0].storeName, gen[0].id, gen[0].price, gen[0].rating], [true, 'نايس ون', 'OUD-100', 349, 4.7]);
  assert.deepEqual([gen[1].ok, gen[1].price, gen[1].was, gen[1].id], [true, 165, 220, '/product/grinder']);
  assert.equal(gen[2], null, 'non-product page on a generic store is ignored');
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
  await page.locator('laqta-panel .best').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(400);
  const panel = page.locator('laqta-panel .panel');
  await panel.screenshot({ path: OUT('out-panel-light.png') });
  const text = await panel.innerText();
  console.log('panel text:\n' + text);
  assert.match(text, /خصم وهمي/);
  assert.match(text, /هذا سعره العادي، لا تستعجل/);
  assert.match(text, /أرخص عند نون/);
  // لا يوجد tag عمولة مُعد في config.js، فيجب ألا تظهر علامة 🔗
  assert.doesNotMatch(text, /🔗/, 'no affiliate marker when no affiliate is configured');
  // عداد العرض: يظهر وقت الانتهاء، والخصم وهمي فنقول "لا تستعجل"
  assert.match(text, /العرض يخلص بعد\s*5 ساعات/);
  // العداد اللي يخلص ويتجدد = استعجال وهمي
  const resets = await sw.evaluate(() => {
    const item = { ends: [] };
    const t0 = Date.now() - 3 * 864e5;
    noteDeadline(item, t0 + 3600e3, t0); // عداد ينتهي بعد ساعة
    noteDeadline(item, t0 + 864e5 + 3600e3, t0 + 864e5); // بعد يوم: عداد جديد
    return deadlineInfo(item, t0 + 864e5).resets;
  });
  assert.equal(resets, 1);
  // تغيير اللون/المقاس في نفس الزيارة ما ينحسب تغيّر سعر
  const variantPts = await sw.evaluate(async () => {
    const base = { key: 'aliexpress:999', store: 'aliexpress', id: '999', title: 'x', url: 'https://ar.aliexpress.com/item/999.html', currency: 'SAR' };
    await recordPrice({ ...base, price: 102.33 }, 'visit');
    await recordPrice({ ...base, price: 104.15 }, 'visit'); // مقاس ثاني بعد دقيقة
    const it = await recordPrice({ ...base, price: 130 }, 'visit'); // لون ثاني
    await chrome.storage.local.remove('h:aliexpress:999');
    return it.points.map((p) => p.p);
  });
  assert.deepEqual(variantPts, [102.33]);
  // المتاجر الأساسية (نون وغيرها) ما تطلع كـ"مواقع شغّلتها أنت"، لأن كروم ما يسمح بإزالتها
  const custom = await sw.evaluate(async () => (await handlers['stores:list']()).custom.map((c) => c.origin));
  assert.deepEqual(custom, [], 'core origins must not appear as removable custom sites');
  assert.match(text, /لا تستعجل/);
  // عروض الدفع وكوبون المتجر من الصفحة، بدون أسطر التقسيط
  assert.match(text, /الراجحي/);
  assert.match(text, /تأكد من شروط البنك قبل الدفع/);
  assert.match(text, /للطلبات فوق 200/);
  assert.doesNotMatch(text, /قسّطها/);
  assert.match(text, /جرّبناه اليوم/);
  // التذكير: بدون صلاحية التنبيهات نطلب تفعيلها
  await page.locator('laqta-panel [data-act="countdown"]').click();
  await page.waitForTimeout(300);
  assert.match(await panel.innerText(), /فعّل التنبيهات/);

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
  await popup.screenshot({ path: OUT('out-popup-home.png') });
  await popup.click('#gear');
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

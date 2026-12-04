const { chromium } = require('playwright');
// حماية المتاجر: صفحة تحقق/حظر توقف الطلبات، والفحص الدوري بس للي عليها 🔔 وبحد أقصى
const assert = require('node:assert/strict');
const path = require('path');
const EXT = path.resolve(__dirname, '..');
(async () => {
  const ctx = await chromium.launchPersistentContext('', { headless: true, channel: 'chromium',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let hits = { amazon: 0, ali: 0 };
  await ctx.route('https://www.amazon.sa/**', r => { hits.amazon++; r.fulfill({ contentType:'text/html', body: '<html><body><form action="/errors/validateCaptcha">Type the characters you see</form></body></html>' }); });
  await ctx.route('https://ar.aliexpress.com/**', r => { hits.ali++; r.fulfill({ status: 503, body: 'busy' }); });
  await ctx.route('https://**', r => r.abort());
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const res = await sw.evaluate(async () => {
    const out = {};
    try { await fetchAndParse('https://www.amazon.sa/dp/B0CHWRXH8B', 'product', 'amazon'); } catch (e) { out.first = e.message; }
    try { await fetchAndParse('https://www.amazon.sa/dp/B0CHWRXH8B', 'product', 'amazon'); } catch (e) { out.second = e.message; }
    try { await fetchAndParse('https://ar.aliexpress.com/item/1.html', 'product', 'aliexpress'); } catch (e) { out.ali = e.message; }
    out.blocks = Object.keys((await chrome.storage.local.get('blocks')).blocks || {});
    // 30 منتج عليها 🔔 + 5 بدون: نتأكد إن الفحص بس للي عليها جرس وبحد 25
    await chrome.storage.local.remove('blocks');
    const items = {};
    for (let i = 0; i < 35; i++) items[`h:jarir:${i}`] = { key: `jarir:${i}`, store: 'jarir', id: String(i), url: `https://www.jarir.com/x-${100000 + i}.html`, points: [{ t: Date.now() - 864e5, p: 100 }], watch: i < 30 ? { since: 1 } : null };
    await chrome.storage.local.set(items);
    const checked = [];
    self.fetchAndParse = async (url) => { checked.push(url); return null; };
    const st = self.setTimeout; self.setTimeout = (f) => st(f, 0);
    await refreshWatched();
    self.setTimeout = st;
    out.checked = checked.length;
    out.unwatchedChecked = checked.filter((u) => /-1000(3[0-4])\.html/.test(u)).length;
    return out;
  });
  console.log(JSON.stringify(res), 'requests sent: amazon', hits.amazon, 'ali', hits.ali);
  assert.equal(res.first, 'store-paused');
  assert.equal(res.second, 'store-paused');
  assert.equal(hits.amazon, 1, 'no second request after a captcha');
  assert.equal(hits.ali, 1, 'no second request after 503');
  assert.deepEqual(res.blocks.sort(), ['aliexpress', 'amazon']);
  assert.equal(res.checked, 25, 'max 25 checks per run');
  assert.equal(res.unwatchedChecked, 0, 'only 🔔 items are checked');
  console.log('GUARD OK');
  await ctx.close();
})();

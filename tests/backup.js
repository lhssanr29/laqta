const { chromium } = require('playwright');
// نسخة واسترجاع: التصدير ثم المسح ثم الاسترجاع يرجّع كل شي، والدمج ما يكرر القراءات
const assert = require('node:assert/strict');
const path = require('path');
const EXT = path.resolve(__dirname, '..');
(async () => {
  const ctx = await chromium.launchPersistentContext('', { headless: true, channel: 'chromium',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const page = await ctx.newPage();
  await page.goto(`chrome-extension://${id}/src/popup/popup.html`);
  const res = await page.evaluate(async () => {
    const send = (type, p = {}) => chrome.runtime.sendMessage({ type, ...p }).then((r) => r.data);
    const day = 864e5, now = Date.now();
    await chrome.storage.local.set({ 'h:amazon:A1': { key: 'amazon:A1', store: 'amazon', url: 'https://www.amazon.sa/dp/A1', title: 'سماعة',
      points: [{ t: now - 9 * day, p: 300 }, { t: now - 2 * day, p: 250 }], watch: { since: now } } });
    const backup = await send('data:export');
    await send('data:clear');
    const afterClear = Object.keys(await chrome.storage.local.get(null)).filter((k) => k.startsWith('h:')).length;
    // بعد المسح زار المنتج مرة جديدة
    await chrome.storage.local.set({ 'h:amazon:A1': { key: 'amazon:A1', store: 'amazon', url: 'https://www.amazon.sa/dp/A1', points: [{ t: now, p: 240 }], watch: null } });
    const r = await send('data:import', { data: JSON.parse(JSON.stringify(backup)) });
    const again = await send('data:import', { data: backup });
    const item = (await chrome.storage.local.get('h:amazon:A1'))['h:amazon:A1'];
    const bad = await send('data:import', { data: { foo: 1 } });
    const evil = await send('data:import', { data: { 'h:x': { key: 'y', points: [] } } });
    return { afterClear, r, again, n: item.points.map((x) => x.p), watch: !!item.watch, bad, evil };
  });
  console.log(JSON.stringify(res));
  assert.equal(res.afterClear, 0);
  assert.equal(res.r.count, 1);
  assert.deepEqual(res.n, [300, 250, 240], 'merged by time, no duplicates');
  assert.equal(res.watch, true, '🔔 restored');
  assert.equal(res.bad.error, 'empty');
  assert.equal(res.evil.error, 'empty', 'key must match');
  await ctx.close();
  console.log('BACKUP OK');
})().catch((e) => { console.error(e); process.exit(1); });

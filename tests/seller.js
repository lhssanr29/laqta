// يختبر قراءة تاجر علي إكسبريس من الصفحة (بدون تخمين)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const src = ['util.js', 'config.js', 'extractors.js'].map((f) => fs.readFileSync(path.join(__dirname, '../src/lib', f), 'utf8')).join('\n');
const cases = [
  // مثل صفحة المستخدم (إنجليزي)
  ['<div class="store-detail--wrap"><a href="//www.aliexpress.com/store/1102345678"><img></a><div><a href="//www.aliexpress.com/store/1102345678" class="store-detail--storeName">Hongkong Willtrue Store</a><span>Gold</span></div><div><strong>97.2%</strong> Positive Feedback | <strong>26.5K</strong> Followers</div></div>',
    { storeId: '1102345678', name: 'Hongkong Willtrue Store', rating: 97.2 }],
  // عربي بأرقام عربية
  ['<div><div><a href="https://ar.aliexpress.com/store/912345">متجر التقنية</a></div><span>٨٨٫٥٪ تقييمات إيجابية</span></div>', { storeId: '912345', name: 'متجر التقنية', rating: 88.5 }],
  // نسبة خصم جنب المتجر: ما نعتبرها تقييم
  ['<div><a href="/store/55555">Shop X</a><span>-45%</span></div>', { storeId: '55555', name: 'Shop X', rating: null }],
  // ما فيه متجر
  ['<div>97% Positive Feedback</div>', null],
];
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage();
  for (const [html, want] of cases) {
    await page.setContent(`<html><body>${html}<script>${src}</script></body></html>`);
    const got = await page.evaluate(() => Laqta.aliSeller(document));
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      console.error('FAIL', JSON.stringify(got), '!=', JSON.stringify(want));
      process.exit(1);
    }
  }
  await b.close();
  console.log('SELLER OK');
})();

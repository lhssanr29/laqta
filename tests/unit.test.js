// اختبارات وحدات لقطة — تشغيل: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/lib/util.js');
require('../src/lib/seasons.js');
require('../src/lib/config.js');
require('../src/lib/analysis.js');
const L = globalThis.Laqta;
const DAY = L.DAY;

test('parsePrice: صيغ عربية وإنجليزية وأوروبية', () => {
  assert.equal(L.parsePrice('SAR 1,299.00'), 1299);
  assert.equal(L.parsePrice('١٬٢٩٩٫٥٠ ر.س.‏'), 1299.5);
  assert.equal(L.parsePrice('ر.س 89.95'), 89.95);
  assert.equal(L.parsePrice('1.299,00 €'), 1299);
  assert.equal(L.parsePrice('SAR12,50'), 12.5);
  assert.equal(L.parsePrice('US $4.07'), 4.07);
  assert.equal(L.parsePrice('غير متوفر'), null);
});

test('detectCurrency', () => {
  assert.equal(L.detectCurrency('ر.س 50'), 'SAR');
  assert.equal(L.detectCurrency('US $4'), 'USD');
  assert.equal(L.detectCurrency('AED 20'), 'AED');
});

test('similarity يطابق نفس المنتج بعناوين مختلفة', () => {
  const a = 'Apple AirPods Pro (2nd generation) with MagSafe Case USB-C';
  const b = 'Apple AirPods Pro 2nd Generation USB-C White';
  const c = 'Samsung Galaxy Buds2 Pro Graphite';
  assert.ok(L.similarity(a, b) >= 0.5);
  assert.ok(L.similarity(a, c) < 0.35);
});

test('outboundUrl: العمولة بموافقة فقط، ولا يستبدل tag موجود', () => {
  assert.equal(L.outboundUrl('https://www.amazon.sa/dp/B0TEST1234', 'amazon'), 'https://www.amazon.sa/dp/B0TEST1234');
  L.CONFIG.affiliate.amazon.tag = 'laqta-21';
  const on = { affiliateEnabled: true };
  // بدون موافقة صريحة: لا عمولة حتى لو كان الـ tag مُعدّاً
  assert.equal(L.outboundUrl('https://www.amazon.sa/dp/B0TEST1234', 'amazon'), 'https://www.amazon.sa/dp/B0TEST1234');
  assert.match(L.outboundUrl('https://www.amazon.sa/dp/B0TEST1234', 'amazon', on), /tag=laqta-21/);
  assert.match(L.outboundUrl('https://www.amazon.sa/dp/B0X?tag=other-21', 'amazon', on), /tag=other-21/);
  assert.equal(L.outboundUrl('https://www.amazon.sa/dp/B0X', 'amazon', { affiliateEnabled: false }), 'https://www.amazon.sa/dp/B0X');
  L.CONFIG.affiliate.amazon.tag = '';
});

test('المواسم: الجمعة البيضاء ورمضان بتقويم أم القرى', () => {
  assert.equal(L.blackFriday(2026).toISOString().slice(0, 10), '2026-11-27');
  assert.equal(L.blackFriday(2027).toISOString().slice(0, 10), '2027-11-26');
  const ctx = L.seasonContext(new Date('2027-01-20T12:00:00Z'));
  assert.equal(ctx.preSeason && ctx.preSeason.id, 'ramadan'); // رمضان 1448 يبدأ ~8 فبراير 2027
  const inRamadan = L.seasonContext(new Date('2027-02-20T12:00:00Z'));
  assert.equal(inRamadan.inSeason && inRamadan.inSeason.id, 'ramadan');
});

const mk = (now, pairs) => pairs.map(([daysAgo, p]) => ({ t: now.getTime() - daysAgo * DAY, p }));
const QUIET = new Date('2026-07-01T12:00:00Z'); // بعيد عن المواسم

test('كشف "رفع ثم تخفيض" قبل الموسم', () => {
  const history = mk(QUIET, [[90, 200], [75, 199], [60, 200], [50, 201], [30, 279], [20, 280], [10, 281], [0, 199]]);
  const r = L.analyzeDeal({ current: 199, was: 280, history, store: 'amazon', now: QUIET });
  assert.equal(r.verdict, 'fake');
  assert.ok(r.reasons.some((x) => x.level === 'bad' && x.text.includes('رفعوا')));
});

test('كشف "السعر قبل الخصم" لم يُشاهد أبداً', () => {
  const history = mk(QUIET, [[60, 150], [45, 152], [30, 149], [15, 151], [0, 140]]);
  const r = L.analyzeDeal({ current: 140, was: 300, history, store: 'noon', now: QUIET });
  assert.ok(['fake', 'suspicious'].includes(r.verdict), r.verdict);
  assert.ok(r.reasons.some((x) => x.text.includes('ما شفناه أبداً')));
});

test('صفقة حقيقية: أقل سعر مرصود', () => {
  const history = mk(QUIET, [[80, 500], [60, 510], [40, 499], [20, 505], [0, 399]]);
  const r = L.analyzeDeal({ current: 399, was: 499, history, store: 'amazon', now: QUIET });
  assert.equal(r.verdict, 'great');
});

test('بدون سجل: الحكم "نجمع البيانات" إلا إذا كان الخصم مبالغاً فيه', () => {
  assert.equal(L.analyzeDeal({ current: 100, history: [], now: QUIET }).verdict, 'insufficient');
  const ali = L.analyzeDeal({ current: 20, was: 90, history: [], store: 'aliexpress', now: QUIET });
  assert.notEqual(ali.verdict, 'insufficient');
  assert.ok(ali.reasons.some((x) => x.level === 'warn'));
});

test('تحليل التقييمات: مراجعات مكررة وعامة وشكاوى', () => {
  const texts = [
    'ممتاز', 'good', 'ممتاز', 'nice',
    'المنتج مقلد وليس أصلي أبداً للأسف',
    'المنتج مقلد وليس أصلي أبداً للأسف',
    'مقلد والصوت ضعيف',
    'Great product, arrived fast and works perfectly fine',
  ];
  const r = L.analyzeReviews({ rating: 4.8, count: 9, histogram: [85, 2, 1, 2, 10], texts });
  assert.ok(r.trust < 40, String(r.trust));
  assert.equal(r.complaints[0].label, 'تقليد / غير أصلي');
  assert.ok(r.flags.some((f) => f.text.includes('بنفس النص')));
});

require('../src/lib/extractors.js');
test('التعرف على روابط المنتجات لكل المتاجر', () => {
  assert.deepEqual(L.productIdFromUrl('https://www.amazon.sa/-/en/Apple-AirPods/dp/B0CHWRXH8B/ref=sr_1_1'), { store: 'amazon', id: 'B0CHWRXH8B' });
  assert.deepEqual(L.productIdFromUrl('https://www.noon.com/saudi-ar/airpods-pro/N53432547A/p/?o=x'), { store: 'noon', id: 'N53432547A' });
  assert.deepEqual(L.productIdFromUrl('https://ar.aliexpress.com/item/1005006123456789.html?spm=1'), { store: 'aliexpress', id: '1005006123456789' });
  assert.deepEqual(L.productIdFromUrl('https://www.jarir.com/apple-iphone-16-pro-smartphones-642584.html'), { store: 'jarir', id: '642584' });
  assert.deepEqual(L.productIdFromUrl('https://www.jarir.com/sa-ar/apple-iphone-16-pro-smartphones-642584.html'), { store: 'jarir', id: '642584' });
  assert.deepEqual(L.productIdFromUrl('https://www.extra.com/ar-sa/mobiles-tablets/mobiles/smartphone/motorola-edge/p/100366511'), { store: 'extra', id: '100366511' });
  assert.equal(L.productIdFromUrl('https://www.extra.com/ar-om/x/p/100366511'), null); // عُمان، مو السعودية
  assert.equal(L.productIdFromUrl('https://www.amazon.sa/s?k=airpods'), null);
});

test('sameProduct: نفس الموديل، مواصفات مختلفة، موديل قريب', () => {
  assert.equal(L.sameProduct('Samsung Galaxy S24 Ultra 256GB SM-S928B', 'سامسونج جالكسي S24 الترا 256 جيجابايت SM-S928B'), 'same');
  assert.equal(L.sameProduct('Apple iPhone 15 128GB Black', 'Apple iPhone 15 256GB Black'), 'different');
  assert.equal(L.sameProduct('Sony WH-1000XM5', 'Sony WH-1000XM4'), 'different');
  assert.equal(L.sameProduct('Apple iPhone 15 128GB', 'ايفون 15 من ابل 128 جيجا'), 'similar');
});

test('dealEndsAt: عداد إكسترا بالوحدات حتى لو كل رقم في سطر', () => {
  require('../src/lib/extractors.js');
  const doc = (t) => ({ body: { innerText: t } });
  const now = 1e12;
  const exp = (((1 * 24 + 5) * 60 + 11) * 60 + 30) * 1000;
  assert.equal(L.dealEndsAt(doc('العرض ينتهي خلال 1 أيام : 5 ساعات : 11 دقيقة : 30 ثانية'), now), now + exp);
  assert.equal(L.dealEndsAt(doc('العرض ينتهي خلال\n1\nأيام\n:\n5\nساعات\n:\n11\nدقيقة\n:\n30\nثانية'), now), now + exp);
  assert.equal(L.dealEndsAt(doc('ينتهي خلال 05:12:30'), now), now + (5 * 3600 + 12 * 60 + 30) * 1000);
  assert.equal(L.dealEndsAt(doc('Ends in 3 hours'), now), now + 3 * 3600e3);
});

test('عملة العرض: ريال ↔ دولار بالسعر الثابت، والباقي ما يتغير', () => {
  L.displayCurrency = 'USD';
  assert.deepEqual(L.convertMoney(375, 'SAR'), [100, 'USD']);
  assert.deepEqual(L.convertMoney(50, 'AED'), [50, 'AED']);
  assert.match(L.formatMoney(3750, 'SAR'), /1,000|١٬٠٠٠/);
  assert.match(L.formatMoney(3750, 'SAR'), /\$|US/);
  const hist = mk(QUIET, [[60, 150], [45, 152], [30, 149], [15, 151], [0, 140]]);
  const r = L.analyzeDeal({ current: 140, was: 300, history: hist, store: 'noon', currency: 'SAR', now: QUIET });
  assert.ok(r.reasons.some((x) => /(80|٨٠)\s\$/.test(x.text)), JSON.stringify(r.reasons));
  L.displayCurrency = 'SAR';
  assert.deepEqual(L.convertMoney(10, 'USD'), [37.5, 'SAR']);
  L.displayCurrency = 'auto'; // القديم = ريال
  assert.deepEqual(L.convertMoney(10, 'USD'), [37.5, 'SAR']);
  assert.ok(L.analyzeDeal({ current: 140, was: 300, history: hist, store: 'noon', now: QUIET }).reasons.some((x) => /(300|٣٠٠)\sر\.س/.test(x.text)));
});

test('تحت الحكم: سعر زين = كان/صار ومن متى، عادي ومبالغ فيه = تنويه', () => {
  L.displayCurrency = 'auto';
  // سعر زين: كان حوالي 1000 ونزل لـ 899 قبل يومين
  const good = mk(QUIET, [[60, 1000], [45, 1005], [30, 999], [10, 1000], [2, 899], [0, 899]]);
  const g = L.analyzeDeal({ current: 899, history: good, store: 'amazon', now: QUIET });
  assert.ok(['good', 'great'].includes(g.verdict), g.verdict);
  const gx = L.verdictExtra(g, 'SAR', QUIET.getTime());
  assert.ok(gx.drop, JSON.stringify(gx));
  assert.match(gx.drop.from, /1,?000|١٬?٠٠٠/);
  assert.match(gx.drop.since, /^من يوم /);
  // سعر عادي: تنويه فيه السعر المعتاد
  const normal = mk(QUIET, [[60, 500], [45, 450], [30, 500], [15, 505], [0, 500]]);
  const nr = L.analyzeDeal({ current: 500, history: normal, store: 'amazon', now: QUIET });
  assert.equal(nr.verdict, 'normal');
  assert.match(L.verdictExtra(nr, 'SAR', QUIET.getTime()).note, /^تنويه: ينباع عادةً/);
  // خصم مبالغ فيه: الخصم الحقيقي مقابل المكتوب
  const sus = L.analyzeDeal({ current: 20, was: 90, history: [], store: 'aliexpress', now: QUIET });
  if (sus.verdict === 'suspicious') assert.match(L.verdictExtra(sus).note, /78%/);
  assert.equal(L.sinceText(QUIET.getTime(), QUIET.getTime()), 'من اليوم');
});

test('منتج جديد مع خصم مكتوب: نعرضه بدون ما نحكم', () => {
  L.displayCurrency = 'SAR';
  const d = L.analyzeDeal({ current: 299, was: 369, history: [], store: 'amazon', now: QUIET });
  assert.equal(d.verdict, 'insufficient');
  assert.match(L.verdictExtra(d, 'SAR').note, /^المتجر يقول خصم 19% \(كان .*369|٣٦٩.*\)، بس ما نقدر نتأكد منه للحين\.$/);
  // بدون خصم مكتوب: ما نضيف شي
  assert.equal(L.verdictExtra(L.analyzeDeal({ current: 299, history: [], now: QUIET }), 'SAR'), null);
});

test('عروض بطاقات ميم وبنوك سعودية ثانية بالإنجليزي', () => {
  require('../src/lib/extractors.js');
  const o = L.pageOffers({ body: { innerText: 'Savings\n20% max 150 GIB meem Credit Cards. Enter code MEEM20 at checkout.\nDiscount by Amazon. Terms' } });
  assert.equal(o.length, 1);
  assert.equal(o[0].kind, 'card');
  assert.match(o[0].text, /MEEM20/);
});

test('store limits: name ≤ 75 and description ≤ 132 chars in every locale', () => {
  const fs = require('fs'), path = require('path');
  const dir = path.join(__dirname, '..', '_locales');
  for (const l of fs.readdirSync(dir)) {
    const m = JSON.parse(fs.readFileSync(path.join(dir, l, 'messages.json'), 'utf8'));
    assert.ok(m.extName.message.length <= 75, `${l} name`);
    assert.ok(m.extDescription.message.length <= 132, `${l} description`);
  }
});

test('نتابع سعره: قراءتين على كم يوم تعطي أرقام بدل "أول مرة"', () => {
  L.displayCurrency = 'SAR';
  const D = 864e5, t = QUIET.getTime();
  const h = [{ t: t - 5 * D, p: 369 }, { t: t - 3 * D, p: 329 }, { t: t - 1000, p: 289 }];
  const d = L.analyzeDeal({ current: 289, was: 369, history: h, store: 'amazon', now: QUIET });
  assert.equal(d.verdict, 'tracking');
  assert.match(L.verdictExtra(d, 'SAR', t).note, /^من 5 أيام وسعره بين .+، والحين على أرخص سعر شفناه\.$/);
  // ثابت + خصم مكتوب ما شفناه
  const flat = [{ t: t - 2 * D, p: 299 }, { t: t - 1000, p: 299 }];
  const f = L.analyzeDeal({ current: 299, was: 369, history: flat, store: 'amazon', now: QUIET });
  assert.equal(f.verdict, 'tracking');
  assert.match(L.verdictExtra(f, 'SAR', t).note, /ثابت على .+ المتجر يقول كان .+، وما شفناه بهالسعر\.$/);
  // نفس اليوم: لسه جديد
  assert.equal(L.analyzeDeal({ current: 299, history: [{ t: t - 3600e3, p: 299 }, { t, p: 299 }], now: QUIET }).verdict, 'insufficient');
});

test('عمولة علي إكسبريس: بس إذا وافق المستخدم، ومن خلال deeplink', () => {
  const url = 'https://ar.aliexpress.com/item/1005013229012138.html';
  assert.equal(L.outboundUrl(url, 'aliexpress', {}), url, 'مطفأة افتراضياً');
  assert.equal(L.outboundUrl(url, 'aliexpress', { affiliateEnabled: false }), url);
  const out = L.outboundUrl(url, 'aliexpress', { affiliateEnabled: true });
  assert.ok(out.startsWith('https://s.click.aliexpress.com/deep_link.htm?aff_short_key=_c4SZdBf7&dl_target_url='));
  assert.equal(decodeURIComponent(out.split('dl_target_url=')[1]), url);
  // المتاجر الثانية ما تتأثر
  assert.equal(L.outboundUrl('https://www.noon.com/x/N/p', 'noon', { affiliateEnabled: true }), 'https://www.noon.com/x/N/p');
});

test('الأرقام بنفس شكل المتجر: 100 أو ١٠٠', () => {
  assert.equal(L.detectDigits('ر.س.‏ 899.00 السعر السابق 1,099.00'), 'latn');
  assert.equal(L.detectDigits('٨٩٩٫٠٠ ر.س.‏ كان ١٬٠٩٩'), 'arab');
  assert.equal(L.detectDigits('ما فيه أرقام'), null);
  assert.match(L.formatMoney(1299, 'SAR', 'latn'), /1,299/);
  assert.match(L.formatMoney(1299, 'SAR', 'arab'), /١٬٢٩٩/);
  const hist = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => ({ t: Date.now() - (40 - d * 4) * DAY, p: d % 2 ? 280 : 320 }));
  const en = L.analyzeDeal({ current: 300, history: hist, currency: 'SAR', digits: 'latn' });
  assert.ok(en.reasons.some((x) => /280/.test(x.text)), JSON.stringify(en.reasons));
  const ar = L.analyzeDeal({ current: 300, history: hist, currency: 'SAR', digits: 'arab' });
  assert.ok(ar.reasons.some((x) => /٢٨٠/.test(x.text)), JSON.stringify(ar.reasons));
});

test('سجل التغييرات: بس اللي بعد نسخة المستخدم', () => {
  assert.ok(L.versionLess('0.5.2', '0.5.10'));
  assert.ok(!L.versionLess('0.5.9', '0.5.9'));
  const ch = L.changesSince('0.5.7');
  assert.ok(ch.length > 0 && ch.every((c) => L.versionLess('0.5.7', c.v)));
  assert.ok(ch.some((c) => c.v === L.CONFIG.version), 'آخر نسخة لازم يكون لها سطر في السجل');
  assert.ok(L.CONFIG.changelog.every((c) => ['new', 'fix', 'better'].includes(c.k) && c.t.length <= 110));
});

test('الهللات: 102.45 تطلع كاملة، و899 بدون كسور', () => {
  assert.match(L.formatMoney(102.45, 'SAR', 'latn'), /102\.45/);
  assert.match(L.formatMoney(1448.39, 'SAR', 'latn'), /1,448\.39/);
  assert.doesNotMatch(L.formatMoney(899, 'SAR', 'latn'), /\./.source === '' ? /x/ : /899\.00/);
});

test('الرقم ملصوق بالكلمة اللي قبله (عشان الأقواس ما تنقلب)', () => {
  assert.equal(L.glueNums('فوق 100 (مثل 102.45)'), 'فوق 100 (مثل 102.45)');
  assert.equal(L.glueNums('أرخص ‏٢٧٩ ر.س'), 'أرخص ‏٢٧٩ ر.س');
});

test('الإكسسوار ما ينحسب نفس المنتج (لوح الكيس مو الكيس)', () => {
  require('../src/lib/stores-sa.js');
  require('../src/lib/extractors.js');
  const kase = 'Lian Li V100 ATX Mid-Tower PC Case, Tempered Glass, 3 ARGB Fans, Black';
  const glass = 'LIAN LI Vector V100 ATX Mid-Tower PC Case Aaccessory Front Tempered Glass Panel Not PC Case (V100-FGX/V100-FGW)';
  assert.ok(L.isAccessoryOf(glass, kase), 'لوح الزجاج إكسسوار');
  assert.ok(L.isAccessoryOf('Lian Li V100 Front Panel', kase), 'فيه panel زيادة');
  assert.ok(!L.isAccessoryOf('LIAN LI V100 Mid Tower PC Case White ARGB', kase), 'نفس الكيس بلون ثاني مو إكسسوار');
  assert.ok(L.isAccessoryOf('Silicone Case for AirPods Pro 2', 'Apple AirPods Pro 2 USB-C'));
  assert.ok(!L.isAccessoryOf('Apple AirPods Pro (2nd gen) with MagSafe Case', 'Apple AirPods Pro 2 with MagSafe Charging Case USB-C'));
  assert.ok(L.isAccessoryOf('Samsung Galaxy S24 Ultra Screen Protector', 'Samsung Galaxy S24 Ultra 256GB'));
});

test('الإكسسوار بالعربي (علي إكسبريس يترجم العنوان)', () => {
  const kase = 'Lian Li V100 ATX Mid-Tower PC Case, Tempered Glass, 3 ARGB Fans, Black';
  assert.ok(L.isAccessoryOf('لوحة زجاجية أمامية لحافظة الكمبيوتر LIAN LI Vector V100 ليست حافظة كمبيوتر', kase));
  assert.ok(L.isAccessoryOf('لوحة زجاجية أمامية LIAN LI V100', kase));
  assert.ok(!L.isAccessoryOf('حافظة كمبيوتر LIAN LI V100 ATX برج متوسط', kase), 'نفس الكيس بالعربي');
  assert.ok(!L.isAccessoryOf('لوحة مفاتيح Logitech G915 لاسلكية', 'Logitech G915 Wireless Keyboard'), 'لوحة مفاتيح مو لوح');
  assert.ok(L.isAccessoryOf('جراب سيليكون لسماعة AirPods Pro 2', 'Apple AirPods Pro 2 USB-C'));
});

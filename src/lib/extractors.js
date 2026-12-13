/*
 * لقطة — مستخرجات بيانات المنتجات ونتائج البحث لكل متجر.
 * تعمل على أي Document: صفحة المنتج المفتوحة (content script)
 * أو HTML محمّل في الخلفية ومُحلل داخل offscreen document.
 *
 * مواقع المتاجر تتغير باستمرار، لذلك كل حقل له عدة محاولات
 * (selectors محددة ← JSON-LD ← meta tags ← بحث عام في النص).
 */
(function (root) {
  const L = (root.Laqta = root.Laqta || {});

  const STORES = {
    amazon: {
      id: 'amazon',
      name: 'أمازون السعودية',
      hostRe: /(^|\.)amazon\.sa$/,
      productUrlRe: /\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})/i,
      searchUrl: (q) => `https://www.amazon.sa/s?k=${encodeURIComponent(q)}`,
      canonical: (id) => `https://www.amazon.sa/dp/${id}`,
      currency: 'SAR',
    },
    noon: {
      id: 'noon',
      name: 'نون',
      hostRe: /(^|\.)noon\.com$/,
      productUrlRe: /\/([A-Z0-9]{8,}[A-Z])\/p\/?/i,
      searchUrl: (q) => `https://www.noon.com/saudi-ar/search/?q=${encodeURIComponent(q)}`,
      canonical: (id) => `https://www.noon.com/saudi-ar/${id}/p/`,
      currency: 'SAR',
    },
    aliexpress: {
      id: 'aliexpress',
      name: 'علي إكسبريس',
      hostRe: /(^|\.)aliexpress\.(com|us|ru)$/,
      productUrlRe: /\/item\/(\d{6,})\.html/i,
      searchUrl: (q) => `https://ar.aliexpress.com/w/wholesale-${encodeURIComponent(q.replace(/\s+/g, '-'))}.html`,
      canonical: (id) => `https://ar.aliexpress.com/item/${id}.html`,
      currency: null, // يعتمد على إعداد عملة المستخدم
    },
    // متاجر اختيارية (تجريبية): لا تعمل إلا إذا فعّلها المستخدم ووافق على صلاحيتها
    jarir: {
      id: 'jarir',
      name: 'جرير',
      optional: true,
      beta: true,
      origins: ['https://www.jarir.com/*'],
      hostRe: /(^|\.)jarir\.com$/,
      productUrlRe: /jarir\.com\/(?:sa-(?:ar|en)\/)?(?:[^?#]*\/)?[^/?#]*-(\d{6,})\.html/i,
      searchUrl: (q) => `https://www.jarir.com/sa-ar/catalogsearch/result/?q=${encodeURIComponent(q)}`,
      canonical: (id) => `https://www.jarir.com/sa-ar/p-${id}.html`,
      currency: 'SAR',
    },
    extra: {
      id: 'extra',
      name: 'إكسترا',
      optional: true,
      beta: true,
      origins: ['https://www.extra.com/*'],
      hostRe: /(^|\.)extra\.com$/,
      productUrlRe: /extra\.com\/(?:ar|en)-sa\/[^?#]*\/p\/(\d{6,})/i,
      searchUrl: (q) => `https://www.extra.com/ar-sa/search/?text=${encodeURIComponent(q)}`,
      canonical: (id) => `https://www.extra.com/ar-sa/p/${id}`,
      currency: 'SAR',
    },
  };

  function storeForUrl(url) {
    let u;
    try {
      u = new URL(url);
    } catch (_) {
      return null;
    }
    return Object.values(STORES).find((s) => s.hostRe.test(u.hostname)) || null;
  }

  /** متجر "عام": أي موقع فعّله المستخدم (سلة، زد، Shopify...) نقرأه ببيانات المنتج القياسية. */
  function genericStore(url) {
    let u;
    try {
      u = new URL(url);
    } catch (_) {
      return null;
    }
    const host = u.hostname.replace(/^www\./, '');
    const known = L.saStoreForHost ? L.saStoreForHost(host) : null;
    return {
      id: known ? known.domain : host,
      name: known ? known.name : host,
      generic: true,
      optional: true,
      currency: 'SAR',
      productUrlRe: /(?!)/,
    };
  }

  /** فحص سريع: هل الصفحة صفحة منتج حسب البيانات القياسية؟ */
  function isProductLike(doc) {
    if (
      doc.querySelector(
        'meta[property="og:type"][content^="product"], meta[property="product:price:amount"], meta[property="og:price:amount"], [itemtype*="schema.org/Product"]'
      )
    )
      return true;
    return [...doc.querySelectorAll('script[type="application/ld+json"]')].some((s) => /"@type"\s*:\s*\[?\s*"Product"/.test(s.textContent));
  }

  function productIdFromUrl(url) {
    const store = storeForUrl(url);
    if (!store) return null;
    const m = String(url).match(store.productUrlRe);
    return m ? { store: store.id, id: m[1].toUpperCase() } : null;
  }

  /* ---------------- أدوات DOM ---------------- */
  const text = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');
  function first(doc, selectors) {
    for (const s of selectors) {
      try {
        const el = doc.querySelector(s);
        if (el && (text(el) || el.getAttribute('content') || el.getAttribute('title'))) return el;
      } catch (_) {
        /* selector غير مدعوم */
      }
    }
    return null;
  }
  const meta = (doc, name) => {
    const el = doc.querySelector(`meta[property="${name}"],meta[name="${name}"],meta[itemprop="${name}"]`);
    return el ? el.getAttribute('content') : null;
  };

  /** يقرأ أول كائن Product من JSON-LD في الصفحة. */
  function jsonLdProduct(doc) {
    for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
      let data;
      try {
        data = JSON.parse(s.textContent);
      } catch (_) {
        continue;
      }
      const queue = Array.isArray(data) ? [...data] : [data];
      while (queue.length) {
        const node = queue.shift();
        if (!node || typeof node !== 'object') continue;
        if (node['@graph']) queue.push(...node['@graph']);
        const type = [].concat(node['@type'] || []);
        if (type.includes('Product')) {
          const offers = [].concat(node.offers || [])[0] || {};
          const agg = node.aggregateRating || {};
          return {
            sku: node.sku || node.mpn || node.productID || null,
            title: node.name || null,
            image: [].concat(node.image || [])[0] || null,
            price: L.parsePrice(offers.price ?? offers.lowPrice),
            currency: offers.priceCurrency || null,
            rating: L.parsePrice(agg.ratingValue),
            ratingCount: parseInt(agg.reviewCount || agg.ratingCount, 10) || null,
          };
        }
      }
    }
    return null;
  }

  function priceFromEl(el) {
    if (!el) return null;
    return L.parsePrice(el.getAttribute('data-price-amount') || el.getAttribute('content') || text(el));
  }

  /* ---------------- صفحة المنتج: كل متجر ---------------- */

  function extractAmazon(doc, url) {
    const priceEl = first(doc, [
      '#corePrice_feature_div .a-price:not(.a-text-price) .a-offscreen',
      '#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price) .a-offscreen',
      '#apex_desktop .a-price:not(.a-text-price) .a-offscreen',
      '#priceblock_dealprice',
      '#priceblock_ourprice',
      '#price_inside_buybox',
      '.a-price.priceToPay .a-offscreen',
    ]);
    const wasEl = first(doc, [
      '#corePriceDisplay_desktop_feature_div .basisPrice .a-offscreen',
      '#corePrice_feature_div .a-text-price[data-a-strike="true"] .a-offscreen',
      '.basisPrice .a-offscreen',
      '.a-price.a-text-price[data-a-strike="true"] .a-offscreen',
      '#listPrice',
    ]);
    const ratingEl = first(doc, ['#acrPopover', '[data-hook="rating-out-of-text"]']);
    const ratingRaw = ratingEl ? ratingEl.getAttribute('title') || text(ratingEl) : '';
    const countEl = first(doc, ['#acrCustomerReviewText', '[data-hook="total-review-count"]']);

    let histogram = null;
    const meters = [...doc.querySelectorAll('#histogramTable [role="progressbar"], #histogramTable .a-meter')];
    if (meters.length >= 5) {
      histogram = meters.slice(0, 5).map((m) => {
        const v = m.getAttribute('aria-valuenow') || (m.style && m.style.width) || text(m);
        return parseInt(L.normalizeDigits(v), 10) || 0;
      });
    }

    const id = (url.match(STORES.amazon.productUrlRe) || [])[1] || (doc.querySelector('#ASIN') || {}).value || null;
    const priceText = priceEl ? text(priceEl) : '';
    return {
      id: id && id.toUpperCase(),
      title: text(first(doc, ['#productTitle', '#title'])),
      price: priceFromEl(priceEl),
      was: priceFromEl(wasEl),
      currency: L.detectCurrency(priceText) || 'SAR',
      image: (doc.querySelector('#landingImage, #imgBlkFront') || {}).src || meta(doc, 'og:image'),
      rating: L.parsePrice((L.normalizeDigits(ratingRaw).match(/\d+(\.\d+)?/) || [])[0]),
      ratingCount: parseInt(L.normalizeDigits(text(countEl)).replace(/[^\d]/g, ''), 10) || null,
      histogram,
      reviews: [...doc.querySelectorAll('[data-hook="review-body"]')].map(text).slice(0, 30),
    };
  }

  function extractNoon(doc, url) {
    const priceEl = first(doc, [
      '[data-qa="div-price-now"]',
      '[data-qa*="price-now"]',
      '[class*="priceNow"]',
      '[itemprop="price"]',
    ]);
    const wasEl = first(doc, ['[data-qa="div-price-was"]', '[data-qa*="price-was"]', '[class*="priceWas"]', '[class*="oldPrice"]']);
    const id = (url.match(STORES.noon.productUrlRe) || [])[1] || null;
    return {
      id: id && id.toUpperCase(),
      title: text(first(doc, ['h1[data-qa^="pdp-name"]', 'h1'])),
      price: priceFromEl(priceEl),
      was: priceFromEl(wasEl),
      currency: L.detectCurrency(text(priceEl)) || 'SAR',
      image: meta(doc, 'og:image'),
      rating: L.parsePrice(text(first(doc, ['[class*="ratingValue"]', '[data-qa*="rating"] span']))),
      ratingCount: parseInt(L.normalizeDigits(text(first(doc, ['[class*="ratingCount"]', '[class*="countText"]']))).replace(/[^\d]/g, ''), 10) || null,
      histogram: null,
      reviews: [...doc.querySelectorAll('[class*="reviewText"], [class*="ReviewBody"], [class*="review-body"]')].map(text).slice(0, 30),
    };
  }

  function extractAliExpress(doc, url) {
    // علي إكسبريس يستخدم أسماء classes مُعمّاة مثل price--currentPriceText--V8_y_b5
    const priceEl = first(doc, [
      '[class*="price--currentPriceText"]',
      '[class*="price-default--current"]',
      '.product-price-current',
      '[class*="uniform-banner-box-price"]',
      '[class*="currentPrice"]',
    ]);
    const wasEl = first(doc, ['[class*="price--originalText"]', '[class*="price-default--original"]', '.product-price-original', '[class*="originalPrice"]']);
    const id = (url.match(STORES.aliexpress.productUrlRe) || [])[1] || null;
    const ratingEl = first(doc, ['[class*="reviewer--rating"] strong', '[class*="rating--wrap"] strong', '.overview-rating-average']);
    const countEl = first(doc, ['[class*="reviewer--reviews"]', '[class*="reviewer--wrap"] a', '.product-reviewer-reviews']);
    return {
      id,
      title: text(first(doc, ['h1[data-pl="product-title"]', '[class*="title--wrap"] h1', '.product-title-text', 'h1'])),
      price: priceFromEl(priceEl),
      was: priceFromEl(wasEl),
      currency: L.detectCurrency(text(priceEl)),
      image: meta(doc, 'og:image'),
      rating: L.parsePrice(text(ratingEl)),
      ratingCount: parseInt(L.normalizeDigits(text(countEl)).replace(/[^\d]/g, ''), 10) || null,
      histogram: null,
      reviews: [...doc.querySelectorAll('[class*="list--itemReview"], [class*="review--text"], .buyer-feedback')].map(text).slice(0, 30),
    };
  }

  /** مستخرج عام للمتاجر الجديدة: JSON-LD أولاً (في extractProduct) ثم selectors شائعة. */
  function extractGeneric(doc, url, store) {
    const priceEl = first(doc, [
      '[data-price-type="finalPrice"]',
      '.summary .price ins .amount', // WooCommerce (سعر بعد الخصم)
      '.summary .price .amount',
      '[itemprop="price"]',
      '[class*="selling-price"]',
      '[class*="current-price"]',
      '[class*="price-now"]',
      '[class*="final-price"]',
      '[class*="special-price"] .price',
    ]);
    const wasEl = first(doc, ['[data-price-type="oldPrice"]', '.summary .price del .amount', '[class*="old-price"]', '[class*="was-price"]', '[class*="strike"]']);
    const id = (url.match(store.productUrlRe) || [])[1] || null;
    return {
      id,
      title: text(first(doc, ['h1'])),
      price: priceFromEl(priceEl),
      was: priceFromEl(wasEl),
      currency: L.detectCurrency(text(priceEl)) || store.currency,
      image: meta(doc, 'og:image'),
      rating: null,
      ratingCount: null,
      histogram: null,
      reviews: [],
    };
  }


  /**
   * تاجر علي إكسبريس من الصفحة المعروضة: رقم المتجر واسمه ونسبة التقييم الإيجابي.
   * ما نخمّن شي: النسبة ما نقبلها إلا إذا جنبها كلمة "Positive" أو "إيجابي".
   */
  function aliSeller(doc) {
    const okName = (n) => n && n.length <= 80 && !/^(visit|زيارة|زر|follow|تابع|message|store)\b/i.test(n) && !/^\d/.test(n);
    const ratingNear = (el) => {
      for (let i = 0; i < 6 && el; i++, el = el.parentElement) {
        const t = L.normalizeDigits(el.textContent || '');
        const r = t.match(/(\d{2,3}(?:[.,]\d+)?)\s*[%٪]\s*(?:Positive|إيجاب|(?:تقييمات?|تعليقات?|ردود(?: فعل)?)\s+إيجاب)/i)
          || t.match(/(?:Positive[^\d%]{0,20}|إيجابي[^\d%]{0,12})(\d{2,3}(?:[.,]\d+)?)\s*[%٪]/i);
        if (r) {
          const v = parseFloat(r[1].replace(',', '.'));
          return v <= 100 ? v : null;
        }
      }
      return null;
    };
    const byId = new Map();
    for (const a of doc.querySelectorAll('a[href*="/store/"]')) {
      const m = (a.getAttribute('href') || '').match(/\/store\/(\d{3,})/);
      if (!m) continue;
      const s = byId.get(m[1]) || { storeId: m[1], name: null, rating: null };
      const n = (a.textContent || '').replace(/\s+/g, ' ').trim();
      if (!s.name && okName(n)) s.name = n;
      if (s.rating == null) s.rating = ratingNear(a);
      byId.set(m[1], s);
    }
    // المتجر اللي له تقييم أو اسم أولاً (روابط "متاجر مقترحة" غالباً بدونهم)
    const all = [...byId.values()];
    return all.find((s) => s.rating != null) || all.find((s) => s.name) || null;
  }

  const PRODUCT_EXTRACTORS = { amazon: extractAmazon, noon: extractNoon, aliexpress: extractAliExpress };

  /** يستخرج بيانات المنتج من الصفحة مع الرجوع لـ JSON-LD عند نقص الحقول. */
  /**
   * @param {object} [opts]
   * @param {boolean} [opts.generic] اسمح بقراءة أي موقع غير المتاجر المعرّفة (المواقع اللي فعّلها المستخدم)
   */
  function extractProduct(doc, url, opts = {}) {
    const store = storeForUrl(url) || (opts.generic ? genericStore(url) : null);
    if (!store) return null;
    if (store.generic && !isProductLike(doc)) return null;
    const ids = productIdFromUrl(url);
    let p = {};
    try {
      p = (PRODUCT_EXTRACTORS[store.id] || ((d, u) => extractGeneric(d, u, store)))(doc, url) || {};
    } catch (e) {
      p = {};
    }
    const ld = jsonLdProduct(doc);
    if (ld) {
      p.title = p.title || ld.title;
      p.price = p.price || ld.price;
      p.currency = p.currency || ld.currency;
      p.image = p.image || ld.image;
      p.rating = p.rating || ld.rating;
      p.ratingCount = p.ratingCount || ld.ratingCount;
    }
    p.title = p.title || meta(doc, 'og:title') || (doc.title || '').trim();
    p.price = p.price || L.parsePrice(meta(doc, 'product:price:amount') || meta(doc, 'og:price:amount') || meta(doc, 'price'));
    p.currency = p.currency || meta(doc, 'product:price:currency') || meta(doc, 'og:price:currency');
    p.id = p.id || (ids && ids.id);
    if (!p.id && store.generic) {
      // رقم المنتج: SKU من البيانات القياسية، وإلا مسار الرابط الأساسي
      const canon = (doc.querySelector('link[rel="canonical"]') || {}).href || url;
      let path = '';
      try {
        path = new URL(canon, url).pathname.replace(/\/+$/, '');
      } catch (_) {}
      p.id = (ld && ld.sku ? String(ld.sku) : path).slice(0, 120) || null;
    }
    if (!p.id || !p.price) return { ok: false, store: store.id, partial: p };
    if (p.was && p.was <= p.price) p.was = null;
    return {
      ok: true,
      store: store.id,
      storeName: store.name,
      key: `${store.id}:${p.id}`,
      url: store.optional ? String(url).split('#')[0] : store.canonical(p.id),
      currency: p.currency || store.currency || 'SAR',
      ...p,
    };
  }

  /* ---------------- صفحات البحث (للمقارنة بين المتاجر) ---------------- */

  // العملة قبل الرقم أولاً، ثم الرقم قبل العملة (حتى لا نلتقط "Pro 2" من العنوان كسعر)
  const PRICE_CUR_FIRST = /(?:SAR|ر\.?\s?س\.?|ريال|US\s?\$|\$|AED|د\.?\s?إ)\s*\d[\d.,\s]*/i;
  const PRICE_NUM_FIRST = /(?:^|[^\w.,])(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)\s*(?:SAR|ر\.?\s?س|ريال|AED)/i;
  function findPrice(str) {
    const s = L.normalizeDigits(str);
    const a = s.match(PRICE_CUR_FIRST);
    if (a) return a[0];
    const b = s.match(PRICE_NUM_FIRST);
    return b ? b[1] : null;
  }

  // كلمات الإكسسوارات: إذا ظهرت في النتيجة وليست في المنتج الأصلي فهي غالباً جراب/شاحن وليست المنتج
  // كلمات الإكسسوارات. نقارن الكلمات نفسها: إذا النتيجة فيها كلمة إكسسوار مو موجودة في عنوان منتجك، فهي إكسسوار.
  // (مثال: منتجك "PC Case" والنتيجة "Front Glass Panel for PC Case" → فيها panel زيادة = لوح بس، مو الكيس)
  const ACCESSORY_WORDS = /\b(case|cover|protector|strap|band|charger|cable|skin|sticker|holder|replacement|compatible|panel|bracket|mount|stand|adapter|shell|frame|lens)s?\b|جراب|غطاء|كفر|حافظة|واقي|لاصقة|شاحن|كابل|سير|حامل|متوافق|قطعة غيار|إطار|لوحة?(?!ة)(?!\s*(?:مفاتيح|المفاتيح|أم|ام|الأم|رسم|تحكم))/gi;
  // علي إكسبريس العربي يترجم العناوين، فنوحّد الكلمة العربية مع الإنجليزية عشان نقارن صح
  const ACC_SAME = { جراب: 'case', كفر: 'case', حافظة: 'case', غطاء: 'cover', واقي: 'protector', لاصقة: 'sticker', شاحن: 'charger', كابل: 'cable', سير: 'strap', حامل: 'holder', متوافق: 'compatible', إطار: 'frame', لوح: 'panel', لوحة: 'panel', 'قطعة غيار': 'replacement' };
  // عبارات صريحة إن المنتج قطعة أو إكسسوار مو الجهاز نفسه
  const ACCESSORY_STRONG = /\ba+ccessor(y|ies)\b|\bnot\s+(?:a\s+|the\s+|include\w*\s+)?(?:pc\s+)?(?:case|console|phone|device|laptop|camera)\b|\b(?:panel|cover|glass|case|shell)\s+only\b|\bonly\s+(?:the\s+)?(?:panel|glass|cover|case|shell)\b|إكسسوار|اكسسوار|ملحق|بدون\s+(?:الجهاز|الكيس|الهاتف|الحافظة)|غير\s+شامل|ليس[تا]?\s+(?:ال)?(?:حافظة|كيس|صندوق|جهاز|هاتف|كمبيوتر)|(?:اللوح|الغطاء|الزجاج)\s+فقط/i;
  const accWords = (t) => new Set((String(t || '').match(ACCESSORY_WORDS) || []).map((w) => {
    const k = w.toLowerCase().replace(/s$/, '');
    return ACC_SAME[k] || k;
  }));
  function isAccessoryOf(resultTitle, sourceTitle) {
    if (ACCESSORY_STRONG.test(resultTitle) && !ACCESSORY_STRONG.test(sourceTitle || '')) return true;
    const src = accWords(sourceTitle);
    for (const w of accWords(resultTitle)) if (!src.has(w)) return true;
    return false;
  }

  /**
   * طريقة عامة: نمر على روابط المنتجات، نصعد للبطاقة الحاوية، ونقرأ العنوان والسعر.
   * تعمل مع أمازون ونون وعلي إكسبريس دون الاعتماد على classes متغيرة.
   */
  /* ---------- عروض الدفع وكوبونات المتجر المكتوبة في الصفحة ---------- */
  const PAY_RE = /(بطاق|card|بنك|bank|مدى|mada|الراجحي|alrajhi|الأهلي|snb|الإنماء|alinma|الرياض|riyad|البلاد|albilad|الجزيرة|aljazira|الفرنسي|ساب|sab\b|العربي الوطني|anb\b|الاستثمار|saib|ميم|meem|الخليج الدولي|gib\b|d360|stc\s?(?:pay|bank)|urpay|barq|apple\s?pay|تابي|tabby|تمارا|tamara|كاش\s?باك|cashback|استرداد نقدي)/i;
  const SAVE_RE = /(خصم|off\b|وفّر|وفر|استرداد|كاش\s?باك|cashback|\d\s*%)/i;
  const INSTALL_RE = /(قسط|دفعات|installment|بدون فوائد|interest)/i;
  const THRESHOLD_RE = /(off\s*over|orders?\s*over|min\.?\s*spend|فوق|للطلبات|عند\s*(?:ال)?شراء|عند\s*الطلب|بقيمة)/i;

  /** يجمع عروض البطاقات وكوبونات المتجر المكتوبة في صفحة المنتج (نصوص المتجر نفسه، بدون تخمين). */
  function pageOffers(doc) {
    const body = doc.body;
    if (!body) return [];
    const lines = (body.innerText || '').slice(0, 150000).split('\n');
    const out = [];
    const seen = new Set();
    for (let raw of lines) {
      const t = raw.replace(/\s+/g, ' ').trim();
      if (t.length < 8 || t.length > 180 || !/\d/.test(t) || !SAVE_RE.test(t)) continue;
      let kind = null;
      if (PAY_RE.test(t) && !(INSTALL_RE.test(t) && !/(خصم|off\b|كاش|cashback|استرداد)/i.test(t))) kind = 'card';
      else if (THRESHOLD_RE.test(t) && (t.match(/\d+(?:[.,]\d+)?/g) || []).length >= 2) kind = 'store';
      if (!kind) continue;
      const key = t.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ kind, text: t });
      if (out.length >= 3) break;
    }
    return out;
  }

  /* ---------- متى ينتهي العرض؟ ---------- */
  const DEAL_END_RE = [
    // "ينتهي خلال 05:12:30" / "Ends in 05:12:30" / "ينتهي العرض بعد 1 يوم 02:10:00"
    /(?:ينتهي|ينتهى|تنتهي|ends?\s+in|deal\s+ends\s+in|ending\s+in)[^\d\n]{0,20}(?:(\d{1,2})\s*(?:d|days?|يوم|أيام|ايام)\s*)?(\d{1,2}):(\d{2})(?::(\d{2}))?/i,
    // "ينتهي خلال 3 ساعات" / "Ends in 3 hours"
    /(?:ينتهي|ينتهى|تنتهي|ends?\s+in|ending\s+in)[^\d\n]{0,20}(\d{1,3})\s*(ساعات|ساعة|hours?|hrs?|أيام|ايام|يوم|days?|دقائق|دقيقة|minutes?|mins?)/i,
  ];

  const UNIT_MS = [
    [/^(?:أيام|ايام|يوم|days?)$/i, 86400e3],
    [/^(?:ساعات|ساعة|hours?|hrs?)$/i, 3600e3],
    [/^(?:دقائق|دقيقة|minutes?|mins?)$/i, 60e3],
    [/^(?:ثواني|ثوان|ثانية|seconds?|secs?)$/i, 1e3],
  ];
  /** عداد مكتوب بوحدات (رقم + يوم/ساعة/دقيقة) بعد كلمة "ينتهي"، حتى لو كل رقم في سطر. */
  function unitCountdown(txt) {
    const k = txt.search(/ينتهي|ينتهى|تنتهي|ends?\s+in|ending\s+in/i);
    if (k < 0) return null;
    const seg = txt.slice(k, k + 160);
    const re = /(\d{1,3})\s*(أيام|ايام|يوم|days?|ساعات|ساعة|hours?|hrs?|دقائق|دقيقة|minutes?|mins?|ثواني|ثوان|ثانية|seconds?|secs?)/gi;
    let ms = 0;
    let n = 0;
    for (const m of seg.matchAll(re)) {
      const u = UNIT_MS.find(([r]) => r.test(m[2]));
      if (u) {
        ms += +m[1] * u[1];
        n++;
      }
    }
    return n >= 2 ? ms : null;
  }

  /** يرجّع وقت انتهاء العرض (ms) إذا الصفحة فيها عداد واضح، وإلا null. */
  function dealEndsAt(doc, now = Date.now()) {
    const body = doc.body;
    if (!body) return null;
    const txt = L.normalizeDigits((body.innerText || body.textContent || '').slice(0, 200000));
    let ms = null;
    let m = txt.match(DEAL_END_RE[0]);
    if (m) {
      ms = ((+(m[1] || 0) * 24 + +m[2]) * 60 + +m[3]) * 60000 + (m[4] ? +m[4] * 1000 : 0);
    } else if ((ms = unitCountdown(txt))) {
      /* "ينتهي خلال 1 أيام : 5 ساعات : 11 دقيقة : 30 ثانية" (إكسترا) */
    } else if ((m = txt.match(DEAL_END_RE[1]))) {
      const n = +m[1];
      const u = m[2].toLowerCase();
      const unit = /^(ساع|hour|hr)/.test(u) ? 3600e3 : /^(دق|min)/.test(u) ? 60e3 : 86400e3;
      ms = n * unit;
    }
    if (!ms || ms < 60e3 || ms > 30 * 86400e3) return null;
    return now + ms;
  }

  /* ---------- نتائج البحث من JSON المضمّن في الصفحة ---------- */
  function scriptJsons(doc) {
    const out = [];
    for (const sc of doc.querySelectorAll('script')) {
      const t = sc.textContent || '';
      if (t.length < 50) continue;
      const type = (sc.getAttribute('type') || '').toLowerCase();
      if (sc.id === '__NEXT_DATA__' || type === 'application/json') {
        try {
          out.push(JSON.parse(t));
        } catch (_) {}
        continue;
      }
      // window._dida_config_._init_data_ = { ... } (علي إكسبريس) وأمثالها
      const m = t.match(/_init_data_\s*=\s*\{/);
      if (m) {
        const obj = balancedJson(t, m.index + m[0].length - 1);
        if (obj) out.push(obj);
      }
    }
    return out;
  }

  function balancedJson(t, start) {
    let depth = 0;
    let inStr = false;
    for (let i = start; i < t.length && i - start < 3e6; i++) {
      const c = t[i];
      if (inStr) {
        if (c === '\\') i++;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        const chunk = t.slice(start, i + 1);
        try {
          return JSON.parse(chunk);
        } catch (_) {}
        try {
          // مفاتيح بدون علامات تنصيص مثل { data: ... }
          return JSON.parse(chunk.replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":'));
        } catch (_) {
          return null;
        }
      }
    }
    return null;
  }

  const pick = (o, keys) => {
    for (const k of keys) {
      const v = k.split('.').reduce((x, p) => (x == null ? x : x[p]), o);
      if (v != null && v !== '') return v;
    }
    return null;
  };

  function jsonPrice(v) {
    if (v == null) return null;
    if (typeof v === 'number') return v > 0 ? v : null;
    if (typeof v === 'string') return L.parsePrice(v);
    if (typeof v === 'object') return jsonPrice(pick(v, ['minPrice', 'value', 'amount', 'formattedPrice', 'price']));
    return null;
  }

  function jsonSearchResults(doc, storeId, store, base) {
    if (storeId !== 'noon' && storeId !== 'aliexpress') return [];
    const out = [];
    const seenObj = new Set();
    const walk = (o, depth) => {
      if (!o || typeof o !== 'object' || depth > 14 || seenObj.has(o) || out.length > 40) return;
      seenObj.add(o);
      if (Array.isArray(o)) {
        for (const x of o) walk(x, depth + 1);
        return;
      }
      const r = storeId === 'noon' ? noonItem(o) : aliItem(o);
      if (r) {
        out.push(r);
        return;
      }
      for (const k in o) walk(o[k], depth + 1);
    };
    for (const j of scriptJsons(doc)) walk(j, 0);
    return out;

    function noonItem(o) {
      const title = pick(o, ['name', 'name_ar', 'title']);
      const sku = pick(o, ['sku', 'catalog_sku']);
      const price = jsonPrice(pick(o, ['sale_price', 'salePrice'])) || jsonPrice(pick(o, ['price']));
      if (typeof title !== 'string' || typeof sku !== 'string' || !price || title.length < 8) return null;
      const url = store.canonical(sku);
      return { store: storeId, id: sku.toUpperCase(), title: title.slice(0, 200), price, currency: 'SAR', url, image: null };
    }

    function aliItem(o) {
      const id = pick(o, ['productId', 'itemId']);
      const title = pick(o, ['title.displayTitle', 'title.seoTitle', 'productTitle', 'title']);
      const price = jsonPrice(pick(o, ['prices.salePrice', 'prices.salePrice.minPrice', 'salePrice', 'price']));
      if (!id || !/^\d{6,}$/.test(String(id)) || typeof title !== 'string' || !price || title.length < 8) return null;
      const cur = pick(o, ['prices.salePrice.currencyCode', 'currencyCode']);
      const img = pick(o, ['image.imgUrl', 'imageUrl']);
      return {
        store: storeId,
        id: String(id),
        title: title.slice(0, 200),
        price,
        currency: typeof cur === 'string' ? cur : null,
        url: store.canonical(String(id)),
        image: typeof img === 'string' ? (img.startsWith('//') ? 'https:' + img : img) : null,
      };
    }
  }

  function extractSearchResults(doc, storeId, limit = 8) {
    const store = STORES[storeId];
    const base = store.searchUrl('x');
    const results = [];
    const seen = new Set();

    if (storeId === 'amazon') {
      for (const card of doc.querySelectorAll('[data-component-type="s-search-result"][data-asin]')) {
        const asin = card.getAttribute('data-asin');
        if (!asin || seen.has(asin) || card.querySelector('.puis-sponsored-label-text, [aria-label="Sponsored"]')) continue;
        const price = priceFromEl(card.querySelector('.a-price:not(.a-text-price) .a-offscreen'));
        const title = text(card.querySelector('h2')) || (card.querySelector('img.s-image') || {}).alt;
        if (!price || !title) continue;
        seen.add(asin);
        results.push({ store: storeId, id: asin, title, price, url: store.canonical(asin), image: (card.querySelector('img.s-image') || {}).src || null });
        if (results.length >= limit) break;
      }
      if (results.length) return results;
    }

    // متاجر تبني الصفحة بالجافاسكربت (نون، علي إكسبريس): النتائج موجودة كـ JSON داخل الصفحة
    for (const r of jsonSearchResults(doc, storeId, store, base)) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      results.push(r);
      if (results.length >= limit) return results;
    }

    for (const a of doc.querySelectorAll('a[href]')) {
      let href;
      try {
        href = new URL(a.getAttribute('href'), base).href;
      } catch (_) {
        continue;
      }
      const m = href.match(store.productUrlRe);
      if (!m || seen.has(m[1])) continue;
      // البطاقة = أقرب أب يحتوي على سعر
      let card = a;
      let priceMatch = null;
      for (let i = 0; i < 6 && card; i++) {
        priceMatch = findPrice(text(card));
        if (priceMatch) break;
        card = card.parentElement;
      }
      if (!priceMatch) continue;
      const img = card.querySelector('img');
      const title =
        a.getAttribute('title') ||
        text(card.querySelector('h2, h3, [data-qa="product-name"], [title]')) ||
        (img && img.getAttribute('alt')) ||
        text(a);
      const price = L.parsePrice(priceMatch);
      if (!price || !title || title.length < 8) continue;
      seen.add(m[1]);
      results.push({
        store: storeId,
        id: m[1].toUpperCase(),
        title: title.slice(0, 200),
        price,
        currency: L.detectCurrency(priceMatch),
        url: store.optional ? href.split('#')[0] : store.canonical(m[1]),
        image: img ? img.getAttribute('src') || img.getAttribute('data-src') : null,
      });
      if (results.length >= limit) break;
    }
    return results;
  }

  Object.assign(L, { aliSeller, pageOffers, dealEndsAt, STORES, storeForUrl, productIdFromUrl, extractProduct, extractSearchResults, jsonLdProduct, isAccessoryOf, isProductLike, genericStore });
  if (typeof module !== 'undefined' && module.exports) module.exports = L;
})(typeof globalThis !== 'undefined' ? globalThis : self);

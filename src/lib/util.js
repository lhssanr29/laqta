/*
 * لقطة — أدوات عامة مشتركة بين كل أجزاء الإضافة.
 * ملف "classic script" يضيف دواله على globalThis.Laqta حتى يعمل في
 * content scripts و service worker و offscreen و Node (للاختبارات).
 */
(function (root) {
  const L = (root.Laqta = root.Laqta || {});

  const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
  const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

  /** يحوّل الأرقام العربية/الفارسية إلى لاتينية ويوحّد الفواصل. */
  function normalizeDigits(str) {
    if (str == null) return '';
    return String(str)
      .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
      .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
      .replace(/٫/g, '.') // فاصلة عشرية عربية
      .replace(/٬/g, ',') // فاصل آلاف عربي
      .replace(/ |‏|‎| /g, ' ');
  }

  const CURRENCY_PATTERNS = [
    ['SAR', /SAR|ر\.?\s?س|ريال|﷼/i],
    ['AED', /AED|د\.?\s?إ|درهم/i],
    ['EGP', /EGP|ج\.?\s?م|جنيه/i],
    ['KWD', /KWD|د\.?\s?ك/i],
    ['USD', /US\s?\$|USD|\$/],
    ['EUR', /€|EUR/],
  ];

  function detectCurrency(str) {
    const s = normalizeDigits(str);
    for (const [code, re] of CURRENCY_PATTERNS) if (re.test(s)) return code;
    return null;
  }

  /**
   * يستخرج رقم السعر من نص مثل "SAR 1,299.00" أو "١٬٢٩٩٫٠٠ ر.س" أو "1.299,00 €".
   * يرجع null إذا لم يجد رقماً منطقياً.
   */
  function parsePrice(input) {
    if (input == null) return null;
    if (typeof input === 'number') return Number.isFinite(input) && input > 0 ? input : null;
    let s = normalizeDigits(input).replace(/\s+/g, ' ');
    const m = s.match(/\d[\d.,\s]*/);
    if (!m) return null;
    let num = m[0].replace(/\s/g, '');
    const lastDot = num.lastIndexOf('.');
    const lastComma = num.lastIndexOf(',');
    if (lastDot !== -1 && lastComma !== -1) {
      // الفاصل الأخير هو الفاصلة العشرية
      if (lastComma > lastDot) num = num.replace(/\./g, '').replace(',', '.');
      else num = num.replace(/,/g, '');
    } else if (lastComma !== -1) {
      // "1,299" آلاف ، "12,50" عشري
      const decimals = num.length - lastComma - 1;
      num = decimals === 3 || (num.match(/,/g) || []).length > 1 ? num.replace(/,/g, '') : num.replace(',', '.');
    } else if ((num.match(/\./g) || []).length > 1) {
      num = num.replace(/\./g, '');
    }
    num = num.replace(/[.,]$/, '');
    const v = parseFloat(num);
    return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null;
  }

  const STOP_WORDS = new Set(
    (
      'the a an and or for with of in on to by from new 2024 2025 2026 2027 pcs pc set pack ' +
      'من في على مع و او أو الى إلى عن هذا هذه جديد جديدة اصلي أصلي لون مقاس قطعة قطع'
    ).split(' ')
  );

  /** يقسّم عنوان المنتج إلى كلمات مفتاحية للمطابقة والبحث. */
  function tokenize(title) {
    return normalizeDigits(title || '')
      .toLowerCase()
      .replace(/[()[\]{}|,،؛;:!?"'“”«»/\\+*_–—-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
  }

  function similarity(a, b) {
    const A = new Set(tokenize(a));
    const B = new Set(tokenize(b));
    if (!A.size || !B.size) return 0;
    let inter = 0;
    for (const w of A) if (B.has(w)) inter++;
    // نسبة التغطية من العنوان الأقصر — العناوين في المتاجر تختلف كثيراً في الطول
    return inter / Math.min(A.size, B.size);
  }

  /** يبني نص بحث قصير من العنوان (أول الكلمات المهمة: الماركة + الموديل غالباً). */
  function searchQueryFromTitle(title, maxWords = 7) {
    return tokenize(title).slice(0, maxWords).join(' ');
  }

  function median(arr) {
    if (!arr.length) return null;
    const s = [...arr].sort((x, y) => x - y);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  /*
   * عملة العرض: 'auto' (عملة المتجر) أو 'SAR' أو 'USD'.
   * الريال مربوط بالدولار رسمياً (1$ = 3.75 ر.س)، فالتحويل ثابت وما نحتاج إنترنت.
   * العملات الثانية (درهم، يورو…) تنعرض زي ما هي.
   */
  const PEG = { SAR: 1, USD: 3.75 };
  function convertMoney(value, currency = 'SAR') {
    // خيارين بس: ريال (الافتراضي) أو دولار
    const to = L.displayCurrency === 'USD' ? 'USD' : 'SAR';
    if (value == null || to === currency || !PEG[currency] || !PEG[to]) return [value, currency];
    return [(value * PEG[currency]) / PEG[to], to];
  }

  /*
   * شكل الأرقام: نكتبها زي ما يكتبها المتجر نفسه.
   * 'latn' = 100 (أمازون ونون وعلي إكسبريس غالباً)، 'arab' = ١٠٠.
   */
  L.digits = 'latn'; // أغلب المتاجر السعودية تكتب الأسعار بأرقام إنجليزية
  /** يعرف شكل الأرقام من نص السعر في الصفحة */
  function detectDigits(str) {
    const s = String(str || '');
    const ar = (s.match(/[\u0660-\u0669\u06F0-\u06F9]/g) || []).length;
    const en = (s.match(/[0-9]/g) || []).length;
    if (!ar && !en) return null;
    return ar > en ? 'arab' : 'latn';
  }
  const numLocale = (base, digits) => `${base}-u-nu-${digits || L.digits || 'arab'}`;
  /** تاريخ قصير بنفس شكل أرقام المتجر */
  function formatDate(t, opts, digits) {
    return new Date(t).toLocaleDateString(`ar-SA-u-ca-gregory-nu-${digits || L.digits || 'arab'}`, opts);
  }

  /**
   * نلصق الرقم بالكلمة اللي قبله (مسافة ما تنكسر)، عشان ما ينزل لحاله سطر جديد.
   * إذا انكسر السطر بين كلمة عربية ورقم، الأقواس تنقلب: "(مثل 102.45)" تطلع "(102.45".
   */
  function glueNums(t) {
    return String(t).replace(/ (?=[\u200f\u200e]?[0-9\u0660-\u0669$])/g, '\u00a0');
  }

  /** '0.5.2' < '0.5.10' */
  function versionLess(a, b) {
    const x = String(a || '0').split('.').map(Number), y = String(b || '0').split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
    return false;
  }
  /** التغييرات اللي صارت بعد نسخة المستخدم القديمة */
  function changesSince(from) {
    return ((L.CONFIG && L.CONFIG.changelog) || []).filter((c) => !from || versionLess(from, c.v));
  }

  function formatMoney(value, currency = 'SAR', digits) {
    if (value == null) return '—';
    const locale = numLocale('ar-SA', digits);
    [value, currency] = convertMoney(value, currency);
    try {
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        // الهللات تطلع إذا السعر فيه كسور (102.45)، والسعر الصحيح يطلع بدونها (899)
        minimumFractionDigits: Number.isInteger(Math.round(value * 100) / 100) ? 0 : 2,
        maximumFractionDigits: 2,
      })
        .format(value)
        .replace('US$', '$'); // "$" أوضح للناس من "US$"
    } catch (_) {
      return `${value.toFixed(2)} ${currency}`;
    }
  }

  const DAY = 24 * 60 * 60 * 1000;

  /* ---------- هل هو نفس المنتج؟ ---------- */
  const SPEC_RE = /^(\d+(?:\.\d+)?)(gb|tb|mb|ml|mah|w|hz|mm|inch|بوصة|جيجابايت|جيجا|تيرابايت|مل)$/;
  const UNIT = { جيجابايت: 'gb', جيجا: 'gb', تيرابايت: 'tb', مل: 'ml', بوصة: 'inch' };

  /** يقرأ من العنوان: أرقام الموديل (SM-S928B, A2894) والمواصفات (128GB, 500ml). */
  function productSignature(title) {
    const raw = normalizeDigits(title || '').toLowerCase();
    // "128 GB" → "128gb"
    const joined = raw.replace(/(\d)\s+(gb|tb|mb|ml|mah|hz|mm|inch|جيجابايت|جيجا|تيرابايت|مل|بوصة)\b/g, '$1$2');
    const specs = {};
    const codes = new Set();
    for (const w of joined.split(/[\s,،()[\]{}|/\\+*_–—]+/)) {
      if (!w) continue;
      const m = w.match(SPEC_RE);
      if (m) {
        const unit = UNIT[m[2]] || m[2];
        (specs[unit] = specs[unit] || new Set()).add(Number(m[1]));
        continue;
      }
      const code = w.replace(/[^a-z0-9-]/g, '');
      // رقم موديل = حروف وأرقام مع بعض، 4 خانات على الأقل (مثل sm-s928b أو mu7a3)
      if (code.length >= 4 && /[a-z]/.test(code) && /\d/.test(code)) codes.add(code.replace(/-/g, ''));
    }
    return { specs, codes };
  }

  /**
   * 'same'      = نفس رقم الموديل
   * 'different' = المواصفات أو رقم الموديل مختلفة (مثلاً 128GB ضد 256GB)
   * 'similar'   = يشبهه، والمستخدم لازم يتأكد
   */
  function sameProduct(a, b) {
    const A = productSignature(a);
    const B = productSignature(b);
    for (const unit of Object.keys(A.specs)) {
      if (!B.specs[unit]) continue;
      const shared = [...A.specs[unit]].some((v) => B.specs[unit].has(v));
      if (!shared) return 'different';
    }
    if (A.codes.size && B.codes.size) {
      for (const c of A.codes) if (B.codes.has(c)) return 'same';
      // موديلات متقاربة بس مختلفة: wh1000xm5 ضد wh1000xm4
      for (const c of A.codes) for (const d of B.codes) if (c.length >= 5 && c.slice(0, 5) === d.slice(0, 5)) return 'different';
    }
    return 'similar';
  }

  Object.assign(L, {
    normalizeDigits,
    detectCurrency,
    parsePrice,
    tokenize,
    similarity,
    productSignature,
    sameProduct,
    searchQueryFromTitle,
    median,
    formatMoney,
    formatDate,
    changesSince,
    glueNums,
    versionLess,
    detectDigits,
    convertMoney,
    DAY,
  });

  if (typeof module !== 'undefined' && module.exports) module.exports = L;
})(typeof globalThis !== 'undefined' ? globalThis : self);

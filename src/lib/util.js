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

  function formatMoney(value, currency = 'SAR', locale = 'ar-SA') {
    if (value == null) return '—';
    try {
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        minimumFractionDigits: value >= 100 || Number.isInteger(value) ? 0 : 2,
        maximumFractionDigits: value >= 100 ? 0 : 2,
      }).format(value);
    } catch (_) {
      return `${value.toFixed(2)} ${currency}`;
    }
  }

  const DAY = 24 * 60 * 60 * 1000;

  Object.assign(L, {
    normalizeDigits,
    detectCurrency,
    parsePrice,
    tokenize,
    similarity,
    searchQueryFromTitle,
    median,
    formatMoney,
    DAY,
  });

  if (typeof module !== 'undefined' && module.exports) module.exports = L;
})(typeof globalThis !== 'undefined' ? globalThis : self);

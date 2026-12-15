/*
 * لقطة — إعدادات المشروع (يعدلها صاحب النسخة المنشورة).
 *
 * ⚠️ روابط العمولة: لا تُضاف إلا عندما يضغط المستخدم بنفسه على زر داخل
 * لوحة لقطة (مثلاً "اذهب لأرخص سعر")، ويُكتب ذلك بوضوح، ويستطيع إيقافها
 * من الإعدادات. لا نعدّل أي رابط في صفحات المتاجر ولا نستبدل عمولة أحد.
 * هذا شرط سياسات Chrome Web Store (2025) وبرامج الأفلييت، ويحمينا من
 * فضيحة شبيهة بما حدث لـ Honey.
 */
(function (root) {
  const L = (root.Laqta = root.Laqta || {});

  L.CONFIG = {
    version: '0.5.14',
    // سجل التغييرات: يطلع للمستخدم مرة وحدة بعد التحديث، بس اللي تغيّر من نسخته القديمة.
    // k: new = جديد، fix = إصلاح، better = تحسين. الجملة قصيرة وبكلام بسيط، والإصلاح نكتبه بالنتيجة (وش صار يشتغل) مو بالمشكلة.
    changelog: [
      { v: '0.5.14', k: 'new', t: 'زر "🩺 تقرير المقارنة" في الإعدادات: إذا المقارنة ما اشتغلت، انسخه وأرسله لنا' },
      { v: '0.5.13', k: 'fix', t: 'المقارنة ما عاد تقترح قطعة أو إكسسوار بدل المنتج نفسه، حتى لو العنوان بالعربي' },
      { v: '0.5.11', k: 'fix', t: 'الأقواس والأرقام ما عاد تتلخبط لما ينكسر السطر' },
      { v: '0.5.10', k: 'fix', t: 'الهللات صارت تطلع في الأسعار فوق 100 ريال' },
      { v: '0.5.9', k: 'fix', t: 'أسعار منتجاتك القديمة صارت تنكتب بنفس أرقام المتجر' },
      { v: '0.5.9', k: 'better', t: 'بطاقة التحديث تعرض كل اللي تغيّر من آخر مرة' },
      { v: '0.5.8', k: 'better', t: 'الأرقام تنكتب زي ما يكتبها المتجر (100 أو ١٠٠)' },
      { v: '0.5.7', k: 'fix', t: 'الأرقام في "ليش؟" صارت مرتبة وما تنزل لحالها سطر' },
      { v: '0.5.6', k: 'fix', t: 'اللوحة ما عاد تلصق بطرف الشاشة في النوافذ الضيقة' },
      { v: '0.5.5', k: 'better', t: 'زر لقطة صار أوضح وبلون الحكم' },
      { v: '0.5.4', k: 'new', t: 'مرّر على رسم السعر (أو المسه) تشوف سعره بكل يوم 📈' },
      { v: '0.5.3', k: 'new', t: 'في علي إكسبريس: اسم التاجر وتقييمه، وتنبيه إذا أقل من ٩٠٪ 🏪' },
      { v: '0.5.2', k: 'new', t: 'روابط علي إكسبريس تدعم لقطة إذا فعّلت "ادعم لقطة"' },
      { v: '0.5.1', k: 'fix', t: 'المنتج اللي عليه خصم ما عاد يقول "أول مرة نشوفه"' },
      { v: '0.5.1', k: 'better', t: '"منتجاتي" صارت للي عليها 🔔 بس' },
      { v: '0.5.0', k: 'new', t: 'أول ما تفتح منتج نقارنه لك ونقولك كم توفّر 💰' },
    ],

    // رابط المستودع على GitHub — غيّره بعد رفع المشروع
    repoUrl: 'https://github.com/lhssanr29/laqta',

    // قائمة الكوبونات المجتمعية تُقرأ من المستودع مباشرة؛ لا تحتاج تحديث للإضافة
    couponsUrl: 'https://raw.githubusercontent.com/lhssanr29/laqta/main/data/coupons.json',

    affiliate: {
      // Amazon Associates (affiliate-program.amazon.sa): ضع الـ tag الخاص بك مثل "laqta-21"
      amazon: { tag: '' },
      // نون وعلي إكسبريس عبر شبكات مثل Admitad / Noon Affiliates / AliExpress Portals:
      // ضع قالب deeplink يحتوي {url}، مثال: "https://ad.admitad.com/g/XXXXXXXX/?ulp={url}"
      noon: { template: '' },
      // AliExpress Portals: رابط deeplink بمفتاح الحساب (aff_short_key) من Link Generator
      aliexpress: { template: 'https://s.click.aliexpress.com/deep_link.htm?aff_short_key=_c4SZdBf7&dl_target_url={url}' },
      jarir: { template: '' },
      extra: { template: '' },
    },

    // روابط الدعم — تظهر في النافذة المنبثقة فقط إذا لم تكن فارغة
    donate: [
      { label: 'ادعم لقطة ☕', url: 'https://ko-fi.com/laqta_sa' },
    ],

    // الإعدادات الافتراضية — كل شيء "هادئ" وخصوصي افتراضياً
    defaults: {
      theme: 'auto', // auto | light | dark
      displayCurrency: 'SAR', // SAR | USD (auto = عملة المتجر، للقديم)
      textSize: 'md', // sm | md | lg — حجم الخط والأرقام في النافذة واللوحة
      panelMode: 'pill', // pill: زر صغير | quiet: يظهر فقط عند صفقة مميزة أو خصم مشبوه | off: أيقونة الشريط فقط
      compareEnabled: true,
      notifyEnabled: true,
      affiliateEnabled: false, // لا عمولة إلا بموافقة صريحة
      onboarded: false,
    },

    textSizes: { sm: 0.9, md: 1, lg: 1.2, xl: 1.2 },

    issuesUrl: 'https://github.com/lhssanr29/laqta/issues/new',

    refreshMinutes: 360, // تحديث أسعار المنتجات المتتبعة كل 6 ساعات
    compareCacheHours: 6,
    maxHistoryPoints: 400,
    maxItems: 1500, // حد أقصى للمنتجات المحفوظة حتى لا يكبر التخزين
    pruneAfterDays: 120, // حذف المنتجات غير المتابعة التي لم تُزر منذ 4 شهور
  };

  /**
   * يبني الرابط الخارجي. العمولة "اختيارية بموافقة": لا تُضاف إلا إذا وافق
   * المستخدم صراحة (affiliateEnabled === true) في صفحة الترحيب أو الإعدادات.
   */
  L.outboundUrl = function outboundUrl(url, storeId, settings = {}) {
    if (settings.affiliateEnabled !== true) return url;
    const aff = L.CONFIG.affiliate[storeId] || {};
    try {
      if (storeId === 'amazon' && aff.tag) {
        const u = new URL(url);
        if (!u.searchParams.has('tag')) u.searchParams.set('tag', aff.tag);
        return u.href;
      }
      if (aff.template && aff.template.includes('{url}')) return aff.template.replace('{url}', encodeURIComponent(url));
    } catch (_) {
      /* رابط غير صالح */
    }
    return url;
  };

  L.hasAffiliate = (storeId) => {
    const aff = L.CONFIG.affiliate[storeId] || {};
    return Boolean(aff.tag || aff.template);
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = L;
})(typeof globalThis !== 'undefined' ? globalThis : self);

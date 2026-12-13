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
    version: '0.5.10',
    // سجل التغييرات: يطلع للمستخدم مرة وحدة بعد التحديث، بس اللي تغيّر من نسخته القديمة.
    // k: new = جديد، fix = إصلاح، better = تحسين. بصيغة رسمية مختصرة.
    changelog: [
      { v: '0.5.10', k: 'fix', t: 'إصلاح عدم ظهور الهللات في الأسعار التي تتجاوز 100 ريال.' },
      { v: '0.5.9', k: 'fix', t: 'إصلاح ظهور أسعار المنتجات المحفوظة سابقاً بأرقام لا تطابق صيغة المتجر.' },
      { v: '0.5.9', k: 'better', t: 'عرض جميع التغييرات منذ آخر إصدار مثبّت في بطاقة التحديث.' },
      { v: '0.5.8', k: 'better', t: 'عرض الأرقام بالصيغة نفسها المستخدمة في المتجر.' },
      { v: '0.5.7', k: 'fix', t: 'إصلاح تنسيق الأرقام وانقسام الأسطر في قسم «ليش؟».' },
      { v: '0.5.6', k: 'fix', t: 'إصلاح التصاق اللوحة بحافة الشاشة في النوافذ الضيقة.' },
      { v: '0.5.5', k: 'better', t: 'تحسين وضوح زر لقطة وتلوينه بحسب نتيجة التحليل.' },
      { v: '0.5.4', k: 'new', t: 'عرض السعر والتاريخ عند تمرير المؤشر على الرسم البياني.' },
      { v: '0.5.3', k: 'new', t: 'عرض اسم التاجر وتقييمه في علي إكسبريس، مع تنبيه عند انخفاض التقييم عن 90%.' },
      { v: '0.5.2', k: 'new', t: 'دعم روابط علي إكسبريس ضمن خيار «ادعم لقطة».' },
      { v: '0.5.1', k: 'fix', t: 'إصلاح ظهور عبارة «أول مرة نشوفه» لمنتجات لها سجل أسعار سابق.' },
      { v: '0.5.1', k: 'better', t: 'اقتصار قائمة «منتجاتي» على المنتجات المفعّل لها التنبيه.' },
      { v: '0.5.0', k: 'new', t: 'مقارنة السعر تلقائياً عند فتح المنتج وعرض مقدار التوفير.' },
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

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
    version: '0.2.0',

    // رابط المستودع على GitHub — غيّره بعد رفع المشروع
    repoUrl: 'https://github.com/YOUR_GITHUB_USERNAME/laqta',

    // قائمة الكوبونات المجتمعية تُقرأ من المستودع مباشرة؛ لا تحتاج تحديث للإضافة
    couponsUrl: 'https://raw.githubusercontent.com/YOUR_GITHUB_USERNAME/laqta/main/data/coupons.json',

    affiliate: {
      // Amazon Associates (affiliate-program.amazon.sa): ضع الـ tag الخاص بك مثل "laqta-21"
      amazon: { tag: '' },
      // نون وعلي إكسبريس عبر شبكات مثل Admitad / Noon Affiliates / AliExpress Portals:
      // ضع قالب deeplink يحتوي {url}، مثال: "https://ad.admitad.com/g/XXXXXXXX/?ulp={url}"
      noon: { template: '' },
      aliexpress: { template: '' },
      jarir: { template: '' },
      extra: { template: '' },
    },

    // روابط الدعم — تظهر في النافذة المنبثقة فقط إذا لم تكن فارغة
    donate: [
      // { label: 'ادعمنا على Ko-fi', url: 'https://ko-fi.com/...' },
      // { label: 'GitHub Sponsors', url: 'https://github.com/sponsors/...' },
    ],

    // الإعدادات الافتراضية — كل شيء "هادئ" وخصوصي افتراضياً
    defaults: {
      theme: 'auto', // auto | light | dark
      panelMode: 'pill', // pill: زر صغير | quiet: يظهر فقط عند صفقة مميزة أو خصم مشبوه | off: أيقونة الشريط فقط
      compareEnabled: true,
      notifyEnabled: true,
      affiliateEnabled: false, // لا عمولة إلا بموافقة صريحة
      onboarded: false,
    },

    issuesUrl: 'https://github.com/YOUR_GITHUB_USERNAME/laqta/issues/new',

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

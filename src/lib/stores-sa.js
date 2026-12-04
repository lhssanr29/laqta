/*
 * لقطة — قائمة المتاجر السعودية المعروفة.
 *
 * هذي المتاجر تُقرأ بالمستخرج العام (JSON-LD / OpenGraph / microdata) اللي تستخدمه
 * أغلب منصات المتاجر: سلة، زد، Shopify، WooCommerce، Magento، Salesforce Commerce.
 * ما تشتغل إلا إذا المستخدم فعّلها بنفسه (صلاحية اختيارية).
 *
 * تبي تضيف متجر؟ أضف سطر هنا وافتح Pull Request (راجع CONTRIBUTING.md).
 * tested: true تعني إن أحد جرّبه فعلياً وتأكد إن السعر ينقرأ صح.
 */
(function (root) {
  const L = (root.Laqta = root.Laqta || {});

  // [النطاق, الاسم, الفئة]
  const LIST = [
    // أسواق عامة
    ['temu.com', 'تيمو', 'عام'],
    ['shein.com', 'شي إن', 'أزياء'],
    ['trendyol.com', 'ترينديول', 'أزياء'],
    // إلكترونيات (جرير وإكسترا لهم تعريف خاص في extractors.js)
    ['almanea.sa', 'المنيع', 'إلكترونيات'],
    ['blackbox.com.sa', 'بلاك بوكس', 'إلكترونيات'],
    ['virginmegastore.sa', 'فيرجن ميجاستور', 'إلكترونيات'],
    ['saco.sa', 'ساكو', 'منزل وعدد'],
    // سوبرماركت
    ['carrefourksa.com', 'كارفور', 'سوبرماركت'],
    ['luluhypermarket.com', 'لولو', 'سوبرماركت'],
    ['danube.sa', 'الدانوب', 'سوبرماركت'],
    ['tamimimarkets.com', 'أسواق التميمي', 'سوبرماركت'],
    ['othaimmarkets.com', 'أسواق العثيم', 'سوبرماركت'],
    ['nana.sa', 'نعناع', 'سوبرماركت'],
    // أزياء
    ['namshi.com', 'نمشي', 'أزياء'],
    ['ounass.sa', 'أناس', 'أزياء'],
    ['centrepointstores.com', 'سنتربوينت', 'أزياء'],
    ['maxfashion.com', 'ماكس', 'أزياء'],
    ['splashfashions.com', 'سبلاش', 'أزياء'],
    ['6thstreet.com', '6th Street', 'أزياء'],
    ['stylishop.com', 'ستايلي', 'أزياء'],
    ['vogacloset.com', 'فوغا كلوسيت', 'أزياء'],
    ['hm.com', 'H&M', 'أزياء'],
    ['zara.com', 'زارا', 'أزياء'],
    ['babyshopstores.com', 'بيبي شوب', 'أطفال'],
    // رياضة
    ['sssports.com', 'صن أند ساند', 'رياضة'],
    ['decathlon.sa', 'ديكاثلون', 'رياضة'],
    // منزل وأثاث
    ['ikea.com', 'ايكيا', 'منزل'],
    ['homecentre.com', 'هوم سنتر', 'منزل'],
    ['homeboxstores.com', 'هوم بوكس', 'منزل'],
    ['abyat.com', 'أبيات', 'منزل'],
    ['danubehome.com', 'دانوب هوم', 'منزل'],
    // عطور وتجميل
    ['niceonesa.com', 'نايس ون', 'تجميل'],
    ['goldenscent.com', 'قولدن سنت', 'تجميل'],
    ['sephora.sa', 'سيفورا', 'تجميل'],
    ['arabianoud.com', 'العربية للعود', 'عطور'],
    ['ajmalperfume.com', 'أجمل', 'عطور'],
    ['asqgrp.com', 'عبدالصمد القرشي', 'عطور'],
    // صيدليات
    ['nahdionline.com', 'النهدي', 'صيدلية'],
    ['al-dawaa.com', 'الدواء', 'صيدلية'],
    // أطفال
    ['mumzworld.com', 'ممزورلد', 'أطفال'],
    ['firstcry.sa', 'فيرست كراي', 'أطفال'],
  ];

  L.SA_STORES = LIST.map(([domain, name, cat]) => ({
    id: domain,
    domain,
    name,
    cat,
    origins: [`https://${domain}/*`, `https://*.${domain}/*`],
    tested: false,
  }));

  /** يبحث عن المتجر المعروف لاسم نطاق معين (يشمل النطاقات الفرعية مثل sa.shein.com). */
  L.saStoreForHost = (host) => L.SA_STORES.find((s) => host === s.domain || host.endsWith(`.${s.domain}`)) || null;

  if (typeof module !== 'undefined' && module.exports) module.exports = L;
})(typeof globalThis !== 'undefined' ? globalThis : self);

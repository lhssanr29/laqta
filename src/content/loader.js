/*
 * لقطة — المحمّل الخفيف (أقل من 1KB).
 * يعمل في صفحات المتاجر، لكنه لا يحمّل أي شيء إلا إذا كانت الصفحة صفحة منتج.
 * باقي الأكواد (التحليل واللوحة) تُحقن عند الحاجة فقط، فلا تستهلك ذاكرة في صفحات البحث والتصفح.
 */
(() => {
  if (window.__laqtaLoader) return;
  window.__laqtaLoader = true;
  const PRODUCT = [
    /amazon\.sa\/(?:.*\/)?(?:dp|gp\/product|gp\/aw\/d)\/[A-Z0-9]{10}/i,
    /noon\.com\/.*\/[A-Z0-9]{8,}[A-Z]\/p/i,
    /aliexpress\.[a-z]+\/item\/\d{6,}\.html/i,
    /jarir\.com\/.*-\d{6,}\.html/i,
    /extra\.com\/(?:ar|en)-sa\/.*\/p\/\d{6,}/i,
  ];
  let last = '';
  let requested = false;
  function check() {
    const url = location.href;
    if (url === last) return;
    last = url;
    const L = window.Laqta;
    if (L && L.onUrlChange) return L.onUrlChange(); // اللوحة محمّلة مسبقاً
    if (!requested && PRODUCT.some((re) => re.test(url))) {
      requested = true;
      try {
        chrome.runtime.sendMessage({ type: 'inject' });
      } catch (_) {
        /* تم تحديث الإضافة؛ يلزم تحديث الصفحة */
      }
    }
  }
  check();
  // نون وعلي إكسبريس تتنقل بدون إعادة تحميل الصفحة
  if (window.navigation) window.navigation.addEventListener('navigatesuccess', () => setTimeout(check, 400));
  setInterval(check, 3000); // احتياط خفيف جداً: مقارنة نص فقط
})();

/*
 * لقطة — المحمّل الخفيف (~2KB).
 * يشتغل في المتاجر اللي سمحت لها، وما يحمّل اللوحة إلا إذا الصفحة صفحة منتج.
 * في صفحات البحث والتصفح ما يسوي شي غير مقارنة الرابط.
 */
(() => {
  if (window.__laqtaLoader) return;
  window.__laqtaLoader = true;
  // المتاجر الكبيرة: نعرف صفحة المنتج من الرابط
  const BIG = [
    [/(^|\.)amazon\.sa$/, /\/(?:dp|gp\/product|gp\/aw\/d)\/[A-Z0-9]{10}/i],
    [/(^|\.)noon\.com$/, /\/[A-Z0-9]{8,}[A-Z]\/p/i],
    [/(^|\.)aliexpress\.[a-z]+$/, /\/item\/\d{6,}\.html/i],
    [/(^|\.)jarir\.com$/, /-\d{6,}\.html/i],
    [/(^|\.)extra\.com$/, /^\/(?:ar|en)-sa\/.*\/p\/\d{6,}/i],
  ];
  // باقي المتاجر (سلة، زد، Shopify...): نعرفها من بيانات المنتج القياسية في الصفحة
  const looksLikeProduct = () =>
    Boolean(
      document.querySelector(
        'meta[property="og:type"][content^="product"],meta[property="product:price:amount"],meta[property="og:price:amount"],[itemtype*="schema.org/Product"]'
      )
    ) || [...document.querySelectorAll('script[type="application/ld+json"]')].some((s) => /"@type"\s*:\s*\[?\s*"Product"/.test(s.textContent));

  let last = '';
  let requested = false;
  function check() {
    const url = location.href;
    if (url === last) return;
    last = url;
    const L = window.Laqta;
    if (L && L.onUrlChange) return L.onUrlChange(); // اللوحة محمّلة مسبقاً
    if (requested) return;
    const big = BIG.find(([host]) => host.test(location.hostname));
    const isProduct = big ? big[1].test(location.pathname) : looksLikeProduct();
    if (isProduct) {
      requested = true;
      try {
        chrome.runtime.sendMessage({ type: 'inject' }).catch(() => {});
      } catch (_) {
        /* تم تحديث الإضافة؛ يلزم تحديث الصفحة */
      }
    }
  }
  check();
  if (window.navigation) window.navigation.addEventListener('navigatesuccess', () => setTimeout(check, 400));
  setInterval(check, 3000);
})();

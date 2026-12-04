/* لقطة — مستند خفي يحلل HTML المتاجر بـ DOMParser (غير متاح داخل service worker). */
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.target !== 'offscreen' || msg.type !== 'parse') return false;
  try {
    const doc = new DOMParser().parseFromString(msg.html, 'text/html');
    const L = self.Laqta;
    const out = msg.mode === 'product' ? L.extractProduct(doc, msg.url, { generic: true }) : L.extractSearchResults(doc, msg.store);
    sendResponse(out);
  } catch (e) {
    sendResponse(null);
  }
  return false;
});

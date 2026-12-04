/*
 * لقطة — الخلفية (Manifest V3 service worker).
 * مسؤولة عن: سجل الأسعار، التتبع الدوري والتنبيهات، المقارنة بين المتاجر، الكوبونات.
 * كل البيانات تبقى على جهاز المستخدم (chrome.storage.local) — لا سيرفر ولا تتبع.
 */
importScripts('../lib/util.js', '../lib/seasons.js', '../lib/config.js', '../lib/extractors.js', '../lib/analysis.js');
const L = self.Laqta;
const DAY = L.DAY;

/* ------------------------- التخزين ------------------------- */

const hKey = (key) => `h:${key}`;

async function getItem(key) {
  const k = hKey(key);
  return (await chrome.storage.local.get(k))[k] || null;
}

async function saveItem(item) {
  await chrome.storage.local.set({ [hKey(item.key)]: item });
}

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { affiliateEnabled: true, compareEnabled: true, notifyEnabled: true, ...(settings || {}) };
}

/** يضيف قراءة سعر جديدة (يتجاهل التكرار خلال 3 ساعات إذا لم يتغير السعر). */
async function recordPrice(product, source = 'visit') {
  const now = Date.now();
  const item = (await getItem(product.key)) || {
    key: product.key,
    store: product.store,
    id: product.id,
    points: [],
    createdAt: now,
    watch: null,
  };
  Object.assign(item, {
    title: product.title || item.title,
    url: product.url || item.url,
    image: product.image || item.image,
    currency: product.currency || item.currency,
    lastWas: product.was || null,
    updatedAt: now,
  });
  const last = item.points[item.points.length - 1];
  if (!last || last.p !== product.price || now - last.t > 3 * 60 * 60 * 1000) {
    item.points.push({ t: now, p: product.price, ...(product.was ? { w: product.was } : {}), s: source === 'visit' ? 'v' : 'a' });
    if (item.points.length > L.CONFIG.maxHistoryPoints) item.points = thin(item.points, L.CONFIG.maxHistoryPoints);
  }
  await saveItem(item);
  return item;
}

/** تقليل النقاط القديمة مع الحفاظ على نقاط التغير. */
function thin(points, max) {
  const keep = points.filter((p, i) => i === 0 || i === points.length - 1 || p.p !== points[i - 1].p);
  return keep.length <= max ? keep : keep.slice(keep.length - max);
}

/* ------------------------- offscreen لتحليل HTML ------------------------- */

let creatingOffscreen = null;
async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (contexts.length) return;
  if (!creatingOffscreen) {
    creatingOffscreen = chrome.offscreen
      .createDocument({
        url: 'src/offscreen/offscreen.html',
        reasons: ['DOM_PARSER'],
        justification: 'تحليل صفحات المتاجر لاستخراج الأسعار للمقارنة والتتبع',
      })
      .finally(() => (creatingOffscreen = null));
  }
  await creatingOffscreen;
}

async function fetchAndParse(url, mode, storeId) {
  const res = await fetch(url, {
    credentials: 'omit',
    headers: { 'Accept-Language': 'ar-SA,ar;q=0.9,en;q=0.8' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  await ensureOffscreen();
  return chrome.runtime.sendMessage({ target: 'offscreen', type: 'parse', html, url, mode, store: storeId });
}

/* ------------------------- المقارنة بين المتاجر ------------------------- */

async function compare(product) {
  const settings = await getSettings();
  if (!settings.compareEnabled) return { disabled: true, results: [] };

  const cacheKey = `c:${product.key}`;
  const cached = (await chrome.storage.local.get(cacheKey))[cacheKey];
  if (cached && Date.now() - cached.t < L.CONFIG.compareCacheHours * 60 * 60 * 1000) return cached.data;

  const query = L.searchQueryFromTitle(product.title);
  const others = Object.values(L.STORES).filter((s) => s.id !== product.store);
  const settled = await Promise.allSettled(
    others.map(async (s) => {
      const results = (await fetchAndParse(s.searchUrl(query), 'search', s.id)) || [];
      return results
        .map((r) => ({ ...r, storeName: s.name, match: L.similarity(product.title, r.title) }))
        .filter((r) => r.match >= 0.35 && !L.isAccessoryOf(r.title, product.title))
        // سعر أقل من ثلث سعر المنتج = غالباً إكسسوار أو منتج مختلف
        .filter((r) => !r.currency || r.currency !== product.currency || r.price >= product.price * 0.33)
        .sort((a, b) => b.match - a.match || a.price - b.price)
        .slice(0, 3);
    })
  );

  const data = {
    query,
    results: settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])),
    errors: settled
      .map((r, i) => (r.status === 'rejected' ? { store: others[i].id, storeName: others[i].name, error: String(r.reason && r.reason.message) } : null))
      .filter(Boolean),
  };
  data.results.forEach((r) => (r.outUrl = L.outboundUrl(r.url, r.store, settings)));
  await chrome.storage.local.set({ [cacheKey]: { t: Date.now(), data } });
  return data;
}

/* ------------------------- الكوبونات ------------------------- */

async function getCoupons(storeId) {
  const { couponsCache } = await chrome.storage.local.get('couponsCache');
  let list = couponsCache && Date.now() - couponsCache.t < 12 * 60 * 60 * 1000 ? couponsCache.list : null;
  if (!list) {
    try {
      const res = await fetch(L.CONFIG.couponsUrl, { cache: 'no-cache' });
      if (!res.ok) throw new Error(res.status);
      list = (await res.json()).coupons || [];
    } catch (_) {
      // رجوع للنسخة المضمّنة مع الإضافة
      const res = await fetch(chrome.runtime.getURL('data/coupons.json'));
      list = (await res.json()).coupons || [];
    }
    await chrome.storage.local.set({ couponsCache: { t: Date.now(), list } });
  }
  const today = new Date().toISOString().slice(0, 10);
  return list.filter((c) => c.store === storeId && (!c.expires || c.expires >= today));
}

/* ------------------------- التتبع الدوري والتنبيهات ------------------------- */

async function refreshWatched() {
  const all = await chrome.storage.local.get(null);
  const watched = Object.values(all).filter((v) => v && v.key && v.watch);
  const settings = await getSettings();
  for (const item of watched) {
    try {
      const p = await fetchAndParse(item.url, 'product', item.store);
      if (!p || !p.ok) continue;
      const before = item.points.length ? item.points[item.points.length - 1].p : null;
      const updated = await recordPrice(p, 'alarm');
      const now = p.price;
      const hitTarget = item.watch.target && now <= item.watch.target && (!before || before > item.watch.target);
      const bigDrop = before && now <= before * 0.9;
      if (settings.notifyEnabled && (hitTarget || bigDrop)) {
        chrome.notifications.create(`laqta:${item.key}:${Date.now()}`, {
          type: 'basic',
          iconUrl: chrome.runtime.getURL('icons/icon128.png'),
          title: hitTarget ? 'لقطة 🎯 وصل السعر لهدفك!' : 'لقطة 📉 نزل السعر',
          message: `${(updated.title || '').slice(0, 70)}\n${L.formatMoney(before, updated.currency)} ← ${L.formatMoney(now, updated.currency)}`,
          priority: 2,
        });
      }
      await new Promise((r) => setTimeout(r, 1500 + Math.random() * 2500)); // لا نضغط على المتاجر
    } catch (e) {
      console.warn('[laqta] refresh failed', item.key, e);
    }
  }
}

chrome.notifications.onClicked.addListener(async (nid) => {
  const key = nid.split(':').slice(1, 3).join(':');
  const item = await getItem(key);
  if (item) chrome.tabs.create({ url: L.outboundUrl(item.url, item.store, await getSettings()) });
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create('laqta-refresh', { periodInMinutes: L.CONFIG.refreshMinutes, delayInMinutes: 5 });
});
chrome.alarms.onAlarm.addListener((a) => a.name === 'laqta-refresh' && refreshWatched());

/* ------------------------- الرسائل ------------------------- */

const handlers = {
  async 'product:seen'({ product }) {
    const item = await recordPrice(product, 'visit');
    const deal = L.analyzeDeal({ current: product.price, was: product.was, history: item.points, store: product.store });
    const reviews = L.analyzeReviews({ rating: product.rating, count: product.ratingCount, histogram: product.histogram, texts: product.reviews || [] });
    return { item, deal, reviews, settings: await getSettings() };
  },
  compare: ({ product }) => compare(product),
  'coupons:get': ({ store }) => getCoupons(store),
  async 'watch:set'({ key, target }) {
    const item = await getItem(key);
    if (!item) return null;
    item.watch = { target: target || null, since: Date.now() };
    await saveItem(item);
    return item;
  },
  async 'watch:remove'({ key }) {
    const item = await getItem(key);
    if (item) {
      item.watch = null;
      await saveItem(item);
    }
    return item;
  },
  async 'outbound:open'({ url, store }) {
    await chrome.tabs.create({ url: L.outboundUrl(url, store, await getSettings()) });
    return true;
  },
  async 'items:list'() {
    const all = await chrome.storage.local.get(null);
    return Object.entries(all)
      .filter(([k]) => k.startsWith('h:'))
      .map(([, v]) => v)
      .sort((a, b) => (b.watch ? 1 : 0) - (a.watch ? 1 : 0) || b.updatedAt - a.updatedAt);
  },
  async 'item:delete'({ key }) {
    await chrome.storage.local.remove([hKey(key), `c:${key}`]);
    return true;
  },
  'settings:get': () => getSettings(),
  async 'settings:set'({ settings }) {
    const merged = { ...(await getSettings()), ...settings };
    await chrome.storage.local.set({ settings: merged });
    return merged;
  },
  'refresh:now': () => refreshWatched().then(() => true),
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.target === 'offscreen') return false;
  const h = handlers[msg.type];
  if (!h) return false;
  Promise.resolve(h(msg))
    .then((data) => sendResponse({ ok: true, data }))
    .catch((e) => sendResponse({ ok: false, error: String(e && e.message) }));
  return true;
});

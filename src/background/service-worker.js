/*
 * لقطة — الخلفية (Manifest V3 service worker).
 * مسؤولة عن: حقن اللوحة عند الحاجة، سجل الأسعار، التتبع الدوري والتنبيهات،
 * المقارنة بين المتاجر، الكوبونات، شارة الأيقونة، وتنظيف التخزين.
 * كل البيانات تبقى على جهاز المستخدم (chrome.storage.local) — لا سيرفر ولا تتبع.
 */
importScripts('../lib/util.js', '../lib/seasons.js', '../lib/config.js', '../lib/stores-sa.js', '../lib/extractors.js', '../lib/analysis.js');
const L = self.Laqta;
const DAY = L.DAY;

const PANEL_FILES = [
  'src/lib/util.js',
  'src/lib/seasons.js',
  'src/lib/config.js',
  'src/lib/stores-sa.js',
  'src/lib/extractors.js',
  'src/lib/analysis.js',
  'src/content/content.js',
];

/* ------------------------- الإعدادات والتخزين ------------------------- */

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
  const s = { ...L.CONFIG.defaults, ...(settings || {}) };
  L.displayCurrency = s.displayCurrency;
  return s;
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
    storeName: product.storeName || item.storeName,
    title: product.title || item.title,
    url: product.url || item.url,
    image: product.image || item.image,
    currency: product.currency || item.currency,
    lastWas: product.was || null,
    digits: product.digits || item.digits || null,
    updatedAt: now,
  });
  const last = item.points[item.points.length - 1];
  // تغيّر السعر خلال نفس الزيارة غالباً = المستخدم غيّر اللون أو المقاس (كل خيار له سعر)،
  // أو تذبذب تحويل العملة. ما نسجّله كتغيّر حقيقي، ونعتمد أول سعر شفناه في الصفحة.
  const sameVisit = last && source === 'visit' && last.s === 'v' && now - last.t < 30 * 60 * 1000;
  // فرق أقل من 1.5% خلال يوم = تذبذب عملة (علي إكسبريس يحوّل من الدولار)، مو تغيّر سعر
  const jitter = last && Math.abs(product.price - last.p) / last.p < 0.015 && now - last.t < 24 * 60 * 60 * 1000;
  const changed = last && last.p !== product.price && !jitter;
  if (!last || (!sameVisit && (changed || now - last.t > 3 * 60 * 60 * 1000))) {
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

/** تنظيف دوري حتى لا يكبر التخزين مع الوقت. */
async function prune() {
  const all = await chrome.storage.local.get(null);
  const now = Date.now();
  const remove = [];
  const items = [];
  for (const [k, v] of Object.entries(all)) {
    if (k.startsWith('c:') && (!v || now - v.t > DAY)) remove.push(k);
    else if (k.startsWith('h:') && v) {
      if (!v.watch && now - (v.updatedAt || v.createdAt || 0) > L.CONFIG.pruneAfterDays * DAY) remove.push(k);
      else items.push([k, v]);
    }
  }
  if (items.length > L.CONFIG.maxItems) {
    items
      .filter(([, v]) => !v.watch)
      .sort((a, b) => (a[1].updatedAt || 0) - (b[1].updatedAt || 0))
      .slice(0, items.length - L.CONFIG.maxItems)
      .forEach(([k]) => remove.push(k));
  }
  if (remove.length) await chrome.storage.local.remove(remove);
  return remove.length;
}

/* ------------------------- المتاجر المفعّلة ------------------------- */

async function enabledStores() {
  const out = [];
  for (const s of Object.values(L.STORES)) {
    if (!s.optional) out.push(s);
    else if (await chrome.permissions.contains({ origins: s.origins })) out.push(s);
  }
  return out;
}

const MANIFEST = chrome.runtime.getManifest();
// الصلاحيات الأساسية: host_permissions + مواقع content_scripts (كروم يحسبها كلها "مطلوبة" وما تنشال)
const CORE_ORIGINS = [...MANIFEST.host_permissions, ...MANIFEST.content_scripts.flatMap((c) => c.matches)];

/** المواقع الإضافية اللي وافق عليها المستخدم (جرير، إكسترا، المتاجر السعودية، أو أي موقع فعّله). */
async function grantedExtraOrigins() {
  const { origins = [] } = await chrome.permissions.getAll();
  return origins.filter((o) => !CORE_ORIGINS.includes(o) && /^https:\/\//.test(o) && o !== 'https://*/*');
}

/** تسجيل المحمّل الخفيف على كل المواقع الإضافية المسموحة (سكربت واحد لكلها). */
async function syncOptionalStoreScripts() {
  const id = 'laqta-loader-extra';
  const origins = await grantedExtraOrigins();
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [id] }).catch(() => []);
  if (registered.length) await chrome.scripting.unregisterContentScripts({ ids: [id] });
  // تنظيف نسخ قديمة (v0.2)
  const old = (await chrome.scripting.getRegisteredContentScripts()).filter((r) => r.id.startsWith('laqta-loader-') && r.id !== id);
  if (old.length) await chrome.scripting.unregisterContentScripts({ ids: old.map((r) => r.id) });
  if (origins.length) {
    await chrome.scripting.registerContentScripts([{ id, matches: origins, js: ['src/content/loader.js'], runAt: 'document_idle' }]);
  }
}
chrome.permissions.onAdded.addListener(syncOptionalStoreScripts);
chrome.permissions.onRemoved.addListener(syncOptionalStoreScripts);

/* ------------------------- offscreen لتحليل HTML ------------------------- */

let creatingOffscreen = null;
let offscreenTimer = null;
async function ensureOffscreen() {
  clearTimeout(offscreenTimer);
  // نغلق المستند الخفي بعد 20 ثانية بدون استخدام لتوفير الذاكرة
  offscreenTimer = setTimeout(() => chrome.offscreen.closeDocument().catch(() => {}), 20000);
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

/*
 * حماية من "التحقق البشري" (Captcha):
 * إذا متجر رد بحظر أو صفحة تحقق، نوقف كل طلباتنا له 12 ساعة.
 * كذا ما نزيد الطين بلة على عنوان IP حق المستخدم، والمتصفح نفسه يبقى طبيعي.
 */
const BLOCK_HOURS = 12;
const CAPTCHA_RE = /validateCaptcha|captcha|robot check|_____tmd_____|\/punish|slide to verify|unusual traffic|حركة مرور غير عادية/i;

async function storeBlockedUntil(storeId) {
  const { blocks } = await chrome.storage.local.get('blocks');
  const until = (blocks || {})[storeId] || 0;
  return until > Date.now() ? until : 0;
}
async function blockStore(storeId, why) {
  const { blocks } = await chrome.storage.local.get('blocks');
  await chrome.storage.local.set({ blocks: { ...(blocks || {}), [storeId]: Date.now() + BLOCK_HOURS * 3600e3 } });
  console.warn(`[laqta] ${storeId} طلب تحقق/حظر (${why}). نوقف الطلبات له ${BLOCK_HOURS} ساعة.`);
}

/**
 * تشخيص المقارنة: نسجّل ليش فشل كل متجر (بدون أي بيانات شخصية)، عشان المستخدم يرسل التقرير
 * ونعرف وش نصلّح بدل ما نخمّن. diag: كائن نعبّيه بالمعلومات.
 */
const diagErr = (msg, diag) => Object.assign(new Error(msg), { diag });
async function fetchAndParse(url, mode, storeId, diag = {}) {
  const until = storeId && (await storeBlockedUntil(storeId));
  if (until) {
    diag.why = 'paused';
    diag.untilH = Math.round((until - Date.now()) / 3600e3 * 10) / 10;
    throw diagErr('store-paused', diag);
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      credentials: 'omit', // لا نرسل حساباتك أو الكوكيز للمتاجر
      signal: ctrl.signal,
      headers: { 'Accept-Language': 'ar-SA,ar;q=0.9,en;q=0.8' },
    });
    diag.status = res.status;
    diag.redirected = res.redirected ? new URL(res.url).pathname.slice(0, 40) : undefined;
    if (res.status === 429 || res.status === 503) {
      diag.why = 'blocked';
      if (storeId) await blockStore(storeId, `HTTP ${res.status}`);
      throw diagErr('store-paused', diag);
    }
    if (!res.ok) {
      diag.why = 'http';
      throw diagErr(`HTTP ${res.status}`, diag);
    }
    const html = await res.text();
    diag.kb = Math.round(html.length / 1024);
    diag.title = ((html.match(/<title[^>]*>([^<]{0,80})/i) || [])[1] || '').trim();
    // تلميحات: هل الصفحة تُرسم بجافاسكربت (فاضية من النتائج)؟
    diag.hints = ['__NEXT_DATA__', '__NUXT__', 'ng-version', 'application/ld+json', 'window.__INITIAL_STATE__', 'data-component-type="s-search-result"']
      .filter((h) => html.includes(h)).join(',');
    // صفحة تحقق بشري: صغيرة وفيها كلمات التحقق (صفحات المنتجات الحقيقية كبيرة)
    if (storeId && html.length < 60000 && CAPTCHA_RE.test(html)) {
      diag.why = 'captcha';
      await blockStore(storeId, 'captcha');
      throw diagErr('store-paused', diag);
    }
    await ensureOffscreen();
    const out = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'parse', html, url, mode, store: storeId });
    diag.found = Array.isArray(out) ? out.length : out ? 1 : 0;
    return out;
  } catch (e) {
    if (!diag.why) diag.why = e.name === 'AbortError' ? 'timeout' : e.message === 'Failed to fetch' ? 'network' : 'error';
    if (!e.diag) e.diag = diag;
    throw e;
  } finally {
    diag.ms = Date.now() - t0;
    clearTimeout(timer);
  }
}

/* ------------------------- المقارنة بين المتاجر ------------------------- */

const MAX_COMPARES_PER_HOUR = 20;
async function takeCompareSlot() {
  const now = Date.now();
  const { cmpRate } = await chrome.storage.session.get('cmpRate');
  const r = cmpRate && now - cmpRate.start < 3600e3 ? cmpRate : { start: now, n: 0 };
  if (r.n >= MAX_COMPARES_PER_HOUR) return false;
  await chrome.storage.session.set({ cmpRate: { ...r, n: r.n + 1 } });
  return true;
}

async function compare(product) {
  const settings = await getSettings();
  if (!settings.compareEnabled) return { disabled: true, results: [] };

  const cacheKey = `c:${product.key}`;
  const cached = (await chrome.storage.local.get(cacheKey))[cacheKey];
  if (cached && Date.now() - cached.t < L.CONFIG.compareCacheHours * 60 * 60 * 1000) {
    // نفلتر المحفوظ بعد، عشان لو تحسّن كشف الإكسسوارات ما يطلع لك اقتراح غلط من قبل
    const data = { ...cached.data, results: cached.data.results.filter((r) => !L.isAccessoryOf(r.title, product.title)) };
    return decorate(data, settings);
  }

  // حد أقصى للمقارنات التلقائية بالساعة، عشان اللي يتصفح منتجات كثير ورا بعض ما يكثّر الطلبات
  if (!(await takeCompareSlot())) return { limited: true, results: [] };

  const query = L.searchQueryFromTitle(product.title);
  const others = (await enabledStores()).filter((s) => s.id !== product.store);
  const diags = [];
  const settled = await Promise.allSettled(
    others.map(async (s) => {
      const diag = { store: s.id };
      diags.push(diag);
      const raw = (await fetchAndParse(s.searchUrl(query), 'search', s.id, diag)) || [];
      // صفحة بدون أي نتائج غالباً = المتجر حجب الطلب أو غيّر تصميمه، مو "ما فيه أرخص"
      if (!raw.length) {
        diag.why = 'no-results';
        throw diagErr('no-results', diag);
      }
      diag.why = 'ok';
      return raw
        .map((r) => {
          const same = L.sameProduct(product.title, r.title);
          return { ...r, storeName: s.name, beta: Boolean(s.beta), match: L.similarity(product.title, r.title), sameModel: same === 'same', _same: same };
        })
        // نفس رقم الموديل = نقبله حتى لو العنوان بلغة ثانية. والمختلف (128GB ضد 256GB) نستبعده
        .filter((r) => r._same !== 'different' && (r.sameModel || r.match >= 0.35) && !L.isAccessoryOf(r.title, product.title))
        // سعر أقل من ثلث سعر المنتج = غالباً إكسسوار أو منتج مختلف
        .filter((r) => !r.currency || r.currency !== product.currency || r.price >= product.price * 0.33)
        .sort((a, b) => b.sameModel - a.sameModel || b.match - a.match || a.price - b.price)
        .slice(0, 2);
    })
  );

  const data = {
    query,
    results: settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])),
    // المتاجر اللي فعلاً قرينا نتائجها
    searched: others.filter((_, i) => settled[i].status === 'fulfilled').map((s) => s.name),
    // المتاجر اللي ما قدرنا نقرأها هالمرة (نقولها بصراحة)
    failed: others.filter((_, i) => settled[i].status === 'rejected').map((s) => s.name),
  };
  await logCompare(product.store, diags, query);
  // ما نخزّن الفشل: المحاولة الجاية تجرب من جديد
  if (data.searched.length) await chrome.storage.local.set({ [cacheKey]: { t: Date.now(), data } });
  return decorate(data, settings);
}

/** آخر 15 مقارنة: لكل متجر وش صار (بدون أسماء منتجات أو روابط) */
async function logCompare(from, diags, query) {
  // نشيل كلمات البحث (اسم المنتج) من عنوان الصفحة، ونخلي اسم الصفحة بس
  const q = String(query || '').toLowerCase();
  for (const d of diags) {
    if (d.title) d.title = d.title.split(/\s+/).filter((w) => w.length < 2 || !q.includes(w.toLowerCase())).join(' ').slice(0, 40);
  }
  const { cmpLog } = await chrome.storage.local.get('cmpLog');
  const log = [{ t: Date.now(), from, stores: diags }, ...(cmpLog || [])].slice(0, 15);
  await chrome.storage.local.set({ cmpLog: log });
}

/** نضيف معلومة "رابط عمولة" لكل نتيجة حتى نعرضها للمستخدم بشفافية. */
function decorate(data, settings) {
  return {
    ...data,
    results: data.results.map((r) => ({ ...r, affiliate: L.outboundUrl(r.url, r.store, settings) !== r.url })),
  };
}

/* ------------------------- الكوبونات ------------------------- */

async function getCoupons(storeId) {
  const { couponsCache } = await chrome.storage.local.get('couponsCache');
  let list = couponsCache && Date.now() - couponsCache.t < 6 * 60 * 60 * 1000 ? couponsCache.list : null;
  if (!list) {
    try {
      // ملف بيانات JSON فقط (ليس كوداً) — raw.githubusercontent يسمح بـ CORS بدون صلاحيات إضافية
      const res = await fetch(L.CONFIG.couponsUrl, { cache: 'no-cache', credentials: 'omit' });
      if (!res.ok) throw new Error(res.status);
      list = (await res.json()).coupons || [];
    } catch (_) {
      const res = await fetch(chrome.runtime.getURL('data/coupons.json'));
      list = (await res.json()).coupons || [];
    }
    // نقبل بس كوبونات شكلها سليم ومجرّبة خلال آخر 45 يوم
    list = list.filter(
      (c) =>
        c &&
        typeof c.store === 'string' &&
        typeof c.code === 'string' &&
        /^[A-Za-z0-9_-]{2,30}$/.test(c.code) &&
        typeof c.verified_at === 'string' &&
        Date.now() - Date.parse(c.verified_at) < 45 * 864e5
    );
    await chrome.storage.local.set({ couponsCache: { t: Date.now(), list } });
  }
  const today = new Date().toISOString().slice(0, 10);
  return list.filter((c) => c.store === storeId && (!c.expires || c.expires >= today));
}

/* ------------------------- شارة الأيقونة + نتيجة التبويب ------------------------- */

const BADGE = {
  fake: { text: '!', color: '#b3261e' },
  suspicious: { text: '!', color: '#c25b00' },
  great: { text: '✓', color: '#0a7d45' },
  good: { text: '✓', color: '#2f8f4e' },
};

async function setTabResult(tabId, payload) {
  if (tabId == null) return;
  const b = payload && BADGE[payload.deal.verdict];
  chrome.action.setBadgeText({ tabId, text: b ? b.text : '' }).catch(() => {});
  if (b) chrome.action.setBadgeBackgroundColor({ tabId, color: b.color }).catch(() => {});
  await chrome.storage.session.set({ [`tab:${tabId}`]: payload }).catch(() => {});
}

chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove(`tab:${tabId}`).catch(() => {}));

/* ------------------------- التتبع الدوري والتنبيهات ------------------------- */

const MAX_CHECKS_PER_RUN = 25; // كل 6 ساعات بحد أقصى 25 منتج (100 باليوم)

async function refreshWatched() {
  const all = await chrome.storage.local.get(null);
  const watched = Object.values(all).filter((v) => v && v.key && v.watch);
  const settings = await getSettings();
  const canNotify = settings.notifyEnabled && (await chrome.permissions.contains({ permissions: ['notifications'] }));
  // بس المنتجات اللي ضغط عليها المستخدم 🔔، وبحد أقصى كل دورة، والأقدم فحصاً أول
  watched.sort((a, b) => (a.checkedAt || 0) - (b.checkedAt || 0));
  const paused = new Set();
  for (const item of watched.slice(0, MAX_CHECKS_PER_RUN)) {
    if (paused.has(item.store)) continue;
    try {
      item.checkedAt = Date.now();
      await saveItem(item);
      const p = await fetchAndParse(item.url, 'product', item.store);
      if (!p || !p.ok) continue;
      const before = item.points.length ? item.points[item.points.length - 1].p : null;
      const updated = await recordPrice(p, 'alarm');
      const now = p.price;
      const prevMin = item.points.length ? Math.min(...item.points.map((x) => x.p)) : null;
      const hitTarget = item.watch.target && now <= item.watch.target && (!before || before > item.watch.target);
      // بدون هدف: ننبه إذا نزل 3% أو أكثر، أو صار أرخص سعر شفناه
      const dropped = before && (now <= before * 0.97 || (prevMin && now < prevMin));
      if (canNotify && (hitTarget || dropped)) {
        chrome.notifications.create(`laqta|${item.key}|${Date.now()}`, {
          type: 'basic',
          iconUrl: chrome.runtime.getURL('icons/icon128.png'),
          title: hitTarget ? 'لقطة: وصل السعر لهدفك 🎯' : 'لقطة: نزل السعر 📉',
          message: `${(updated.title || '').slice(0, 70)}\n${L.formatMoney(before, updated.currency, updated.digits)} ← ${L.formatMoney(now, updated.currency, updated.digits)}`,
        });
      }
    } catch (e) {
      if (e && e.message === 'store-paused') paused.add(item.store); // نوقف هالمتجر لباقي الدورة
      else console.warn('[laqta] refresh failed', item.key, e);
    }
    // طلب وحد كل 4-9 ثواني، عشان يكون مثل تصفح إنسان عادي
    await new Promise((r) => setTimeout(r, 4000 + Math.random() * 5000));
  }
}

if (chrome.notifications) {
  chrome.notifications.onClicked.addListener(async (nid) => {
    const key = nid.split('|')[1];
    const item = await getItem(key);
    if (item) chrome.tabs.create({ url: item.url }); // رابط مباشر — التنبيهات بدون عمولة
  });
}

chrome.runtime.onInstalled.addListener(async ({ reason, previousVersion }) => {
  // بعد التحديث: نعلّم النافذة تعرض "تحدّثت لقطة" مرة وحدة
  const version = chrome.runtime.getManifest().version;
  if (reason === 'update' && previousVersion !== version) {
    // إذا حدّث كذا مرة بدون ما يفتح النافذة، نحتفظ بأقدم نسخة عشان نوريه كل اللي تغيّر
    const { justUpdated: old } = await chrome.storage.local.get('justUpdated');
    await chrome.storage.local.set({ justUpdated: { from: (old && old.from) || previousVersion, to: version } });
  }
  chrome.alarms.create('laqta-refresh', { periodInMinutes: L.CONFIG.refreshMinutes, delayInMinutes: 5 });
  chrome.alarms.create('laqta-prune', { periodInMinutes: 24 * 60, delayInMinutes: 30 });
  await syncOptionalStoreScripts();
  if (reason === 'update') {
    // 0.4.2: رجّعنا الزر الصغير كافتراضي (اللوحة ما تنفتح إلا إذا ضغطه المستخدم).
    // اللي حوّلناهم لـ"بس إذا فيه شي مهم" في 0.4.1 بدون ما يختارون، نرجّعهم للزر.
    const { settings } = await chrome.storage.local.get('settings');
    if (settings && settings.quietDefault && settings.panelMode === 'quiet' && !settings.pillBack)
      await chrome.storage.local.set({ settings: { ...settings, panelMode: 'pill', pillBack: true } });
  }
  if (reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('src/welcome/welcome.html') });
});
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name.startsWith('laqta-deal|')) deadlineAlarm(a.name.slice('laqta-deal|'.length));
  if (a.name === 'laqta-refresh') refreshWatched();
  if (a.name === 'laqta-prune') prune();
});

/* ------------------------- مهلة العرض (العداد) ------------------------- */

/** نسجّل وقت انتهاء العرض، ونحسب كم مرة العداد "تجدد" بعد ما خلص. */
function noteDeadline(item, endsAt, now = Date.now()) {
  item.ends = item.ends || [];
  const last = item.ends[item.ends.length - 1];
  if (!last || Math.abs(last.at - endsAt) > 10 * 60e3) {
    item.ends.push({ t: now, at: endsAt });
    if (item.ends.length > 10) item.ends = item.ends.slice(-10);
  }
  return deadlineInfo(item, now);
}

function deadlineInfo(item, now = Date.now()) {
  const ends = item.ends || [];
  let resets = 0;
  for (let i = 1; i < ends.length; i++) {
    // العداد الأول خلص، وبعدها طلع عداد جديد لنفس المنتج = تجدد
    if (ends[i - 1].at <= ends[i].t && ends[i].at > ends[i - 1].at + 30 * 60e3) resets++;
  }
  const cur = ends.length && ends[ends.length - 1].at > now ? ends[ends.length - 1].at : null;
  return { endsAt: cur, resets, remind: item.remind && item.remind.at > now ? item.remind : null };
}

async function deadlineAlarm(key) {
  const item = await getItem(key);
  if (!item || !item.remind) return;
  const left = Math.max(1, Math.round((item.remind.at - Date.now()) / 60e3));
  const price = item.points.length ? item.points[item.points.length - 1].p : null;
  await getSettings();
  const deal = price ? L.analyzeDeal({ current: price, was: item.lastWas, history: item.points, store: item.store, currency: item.currency, digits: item.digits }) : null;
  const fake = deal && (deal.verdict === 'fake' || deal.verdict === 'suspicious');
  item.remind = null;
  await saveItem(item);
  if (!(await chrome.permissions.contains({ permissions: ['notifications'] }))) return;
  chrome.notifications.create(`laqta|${item.key}|${Date.now()}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: '⏰ لقطة: العرض قرّب يخلص',
    message:
      `${(item.title || '').slice(0, 70)}\nباقي حوالي ${left < 60 ? `${left} دقيقة` : `${Math.round(left / 60)} ساعة`}` +
      (price ? ` · آخر سعر شفناه ${L.formatMoney(price, item.currency, item.digits)}` : '') +
      (fake ? '\nوترى الخصم مو حقيقي حسب سجل السعر، لا تستعجل.' : ''),
  });
}

/* ------------------------- الرسائل ------------------------- */

const handlers = {
  async inject(_msg, sender) {
    if (!sender.tab) return false;
    // المحمّل ما يشتغل إلا في مواقع عندنا صلاحيتها، ونتأكد مرة ثانية
    const origin = new URL(sender.url || sender.tab.url).origin;
    if (!(await chrome.permissions.contains({ origins: [`${origin}/*`] }))) return false;
    await chrome.scripting.executeScript({ target: { tabId: sender.tab.id, frameIds: [sender.frameId || 0] }, files: PANEL_FILES });
    return true;
  },
  async 'product:seen'({ product }, sender) {
    const item = await recordPrice(product, 'visit');
    const settings = await getSettings(); // يضبط عملة العرض قبل كتابة الأسباب
    const deal = L.analyzeDeal({ current: product.price, was: product.was, history: item.points, store: product.store, currency: product.currency, digits: product.digits });
    const reviews = L.analyzeReviews({ rating: product.rating, count: product.ratingCount, histogram: product.histogram, texts: product.reviews || [] });
    const payload = { item, deal, reviews, product: { key: product.key, title: product.title, price: product.price, was: product.was, currency: product.currency, storeName: product.storeName } };
    await setTabResult(sender.tab && sender.tab.id, payload);
    return { item, deal, reviews, settings };
  },
  async 'tab:offers'({ offers }, sender) {
    const id = sender.tab && sender.tab.id;
    if (id == null) return false;
    const k = `tab:${id}`;
    const cur = (await chrome.storage.session.get(k))[k];
    if (cur) await chrome.storage.session.set({ [k]: { ...cur, offers: (offers || []).slice(0, 3) } }).catch(() => {});
    return true;
  },
  // أرخص سعر لقيناه للمنتج المفتوح، عشان النافذة الصغيرة تعرضه بعد
  async 'tab:compare'({ best, searched }, sender) {
    const id = sender.tab && sender.tab.id;
    if (id == null) return false;
    const k = `tab:${id}`;
    const cur = (await chrome.storage.session.get(k))[k];
    if (cur) await chrome.storage.session.set({ [k]: { ...cur, best: best || null, searched: (searched || []).slice(0, 6) } }).catch(() => {});
    return true;
  },
  /** تقرير قصير يرسله المستخدم لنا لما المقارنة ما تشتغل (ما فيه منتجات ولا روابط) */
  async 'diag:report'() {
    const { cmpLog, blocks } = await chrome.storage.local.get(['cmpLog', 'blocks']);
    const chrome_v = (navigator.userAgent.match(/Chrome\/(\d+)/) || [])[1] || '?';
    const lines = [`لقطة ${chrome.runtime.getManifest().version} · Chrome ${chrome_v}`];
    const now = Date.now();
    for (const [k, v] of Object.entries(blocks || {})) if (v > now) lines.push(`موقوف: ${k} (${Math.round((v - now) / 360e4) / 10} ساعة)`);
    for (const e of cmpLog || []) {
      const ago = Math.round((now - e.t) / 60e3);
      lines.push(`— من ${e.from} قبل ${ago} د`);
      for (const d of e.stores) {
        const bits = [d.why, d.status && `HTTP ${d.status}`, d.kb != null && `${d.kb}KB`, d.found != null && `found ${d.found}`, d.ms != null && `${d.ms}ms`, d.untilH && `${d.untilH}h`, d.redirected && `→${d.redirected}`, d.hints && `[${d.hints}]`, d.title && `"${d.title}"`].filter(Boolean);
        lines.push(`  ${d.store}: ${bits.join(' · ')}`);
      }
    }
    if (!(cmpLog || []).length) lines.push('ما فيه مقارنات مسجّلة للحين. افتح كم منتج وجرّب مرة ثانية.');
    return lines.join('\n');
  },
  async 'update:seen'() {
    const { justUpdated } = await chrome.storage.local.get('justUpdated');
    if (justUpdated) await chrome.storage.local.remove('justUpdated');
    return justUpdated || null;
  },
  'tab:result': async ({ tabId }) => (await chrome.storage.session.get(`tab:${tabId}`))[`tab:${tabId}`] || null,
  compare: ({ product }) => compare(product),
  'coupons:get': ({ store }) => getCoupons(store),
  async 'watch:set'({ key, target }) {
    const item = await getItem(key);
    if (!item) return null;
    item.watch = { target: target || null, since: Date.now() };
    await saveItem(item);
    return item;
  },
  async 'deadline:seen'({ key, endsAt }) {
    const item = await getItem(key);
    if (!item) return null;
    const info = endsAt ? noteDeadline(item, endsAt) : deadlineInfo(item);
    if (endsAt) await saveItem(item);
    return info;
  },
  async 'deadline:remind'({ key }) {
    const item = await getItem(key);
    if (!item) return null;
    const { endsAt } = deadlineInfo(item);
    if (!endsAt) return null;
    if (!(await chrome.permissions.contains({ permissions: ['notifications'] }))) return { needPermission: true };
    const left = endsAt - Date.now();
    // نذكّرك قبلها بساعة، أو بربع الوقت الباقي لو العرض قصير
    const lead = Math.min(60 * 60e3, left / 4);
    item.remind = { at: endsAt, notifyAt: Math.max(Date.now() + 60e3, endsAt - lead) };
    await saveItem(item);
    await chrome.alarms.create(`laqta-deal|${key}`, { when: item.remind.notifyAt });
    return deadlineInfo(item);
  },
  async 'deadline:cancel'({ key }) {
    const item = await getItem(key);
    if (!item) return null;
    item.remind = null;
    await saveItem(item);
    await chrome.alarms.clear(`laqta-deal|${key}`);
    return deadlineInfo(item);
  },
  async 'watch:remove'({ key }) {
    const item = await getItem(key);
    if (item) {
      item.watch = null;
      await saveItem(item);
    }
    return item;
  },
  async 'outbound:open'({ url, store, plain }, sender) {
    const known = L.storeForUrl(url);
    if (!known || known.id !== store) return false; // لا نفتح إلا روابط المتاجر المعروفة
    await chrome.tabs.create({ url: plain ? url : L.outboundUrl(url, store, await getSettings()), index: sender.tab ? sender.tab.index + 1 : undefined });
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
  async 'data:export'() {
    const all = await chrome.storage.local.get(null);
    return Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith('h:') || k === 'settings'));
  },
  // استرجاع نسخة: يدمج مع الموجود (ما يمسح شي)، والقراءات تنضم حسب الوقت
  async 'data:import'(msg) {
    const data = msg && msg.data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { error: 'bad' };
    const incoming = Object.entries(data).filter(([k, v]) => k.startsWith('h:') && v && typeof v === 'object' && Array.isArray(v.points) && typeof v.key === 'string' && k === hKey(v.key));
    if (!incoming.length) return { error: 'empty' };
    const current = await chrome.storage.local.get(incoming.map(([k]) => k));
    const out = {};
    for (const [k, v] of incoming) {
      const pts = v.points.filter((x) => x && Number.isFinite(x.t) && Number.isFinite(x.p) && x.p > 0);
      const old = current[k];
      if (!old) { out[k] = { ...v, points: pts }; continue; }
      const byT = new Map();
      for (const x of [...(old.points || []), ...pts]) byT.set(x.t, x);
      let merged = [...byT.values()].sort((a, b) => a.t - b.t);
      if (merged.length > L.CONFIG.maxHistoryPoints) merged = thin(merged, L.CONFIG.maxHistoryPoints);
      out[k] = { ...v, ...old, watch: old.watch || v.watch || null, points: merged };
    }
    await chrome.storage.local.set(out);
    return { ok: true, count: incoming.length };
  },
  async 'data:clear'() {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.clear();
    if (settings) await chrome.storage.local.set({ settings });
    await chrome.storage.session.clear().catch(() => {});
    return true;
  },
  async 'storage:usage'() {
    const bytes = await chrome.storage.local.getBytesInUse(null);
    const all = await chrome.storage.local.get(null);
    return { bytes, items: Object.keys(all).filter((k) => k.startsWith('h:')).length };
  },
  'settings:get': () => getSettings(),
  async 'settings:set'({ settings }) {
    const merged = { ...(await getSettings()), ...settings };
    await chrome.storage.local.set({ settings: merged });
    L.displayCurrency = merged.displayCurrency;
    return merged;
  },
  'stores:list': async () => {
    const enabled = new Set((await enabledStores()).map((s) => s.id));
    const big = Object.values(L.STORES).map((s) => ({ id: s.id, name: s.name, optional: Boolean(s.optional), beta: Boolean(s.beta), origins: s.origins || [], enabled: enabled.has(s.id) }));
    const sa = [];
    for (const s of L.SA_STORES) sa.push({ ...s, enabled: await chrome.permissions.contains({ origins: s.origins }) });
    const known = new Set([...big.flatMap((s) => s.origins), ...sa.flatMap((s) => s.origins)]);
    const custom = (await grantedExtraOrigins()).filter((o) => !known.has(o)).map((o) => ({ origin: o, name: o.replace(/^https:\/\/(\*\.)?/, '').replace(/\/\*$/, '') }));
    return { big, sa, custom };
  },
  'stores:sync': () => syncOptionalStoreScripts().then(() => true),
  /** بعد ما المستخدم يفعّل الموقع الحالي من النافذة: نشغّل لقطة فيه فوراً بدون تحديث الصفحة. */
  async 'site:activate'({ tabId }) {
    await syncOptionalStoreScripts();
    await chrome.scripting.executeScript({ target: { tabId }, files: ['src/content/loader.js'] }).catch(() => {});
    return true;
  },
  'refresh:now': () => refreshWatched().then(() => true),
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target === 'offscreen') return false;
  // نقبل الرسائل من الإضافة نفسها فقط (وليس من صفحات الويب)
  if (sender.id !== chrome.runtime.id) return false;
  const h = handlers[msg.type];
  if (!h) return false;
  Promise.resolve(h(msg, sender))
    .then((data) => sendResponse({ ok: true, data }))
    .catch((e) => sendResponse({ ok: false, error: String(e && e.message) }));
  return true;
});

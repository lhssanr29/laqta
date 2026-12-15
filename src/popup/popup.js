/* لقطة — النافذة: الصفحة الحالية + منتجاتي، والإعدادات خلف زر ⚙︎. */
const L = window.Laqta;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const send = (type, payload = {}) =>
  chrome.runtime.sendMessage({ type, ...payload }).then((r) => (r && r.ok ? r.data : null)).catch(() => null);

let settings = { ...L.CONFIG.defaults };

function applyTheme() {
  document.documentElement.setAttribute('data-theme', settings.theme || 'auto');
  L.displayCurrency = settings.displayCurrency;
  // نعرض خيارين بس: "تلقائي" ينحسب على اللي ظاهر فعلاً
  const cur = settings.displayCurrency === 'USD' ? 'USD' : 'SAR';
  const theme = settings.theme === 'auto' || !settings.theme ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : settings.theme;
  document.querySelectorAll('[data-cur-set]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.curSet === cur)));
  document.querySelectorAll('[data-theme-set]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.themeSet === theme)));
  // حجم الخط والأرقام: نكبّر/نصغّر النافذة كلها بنفس النسبة
  const size = settings.textSize === 'xl' ? 'lg' : settings.textSize || 'md';
  document.body.style.zoom = (L.CONFIG.textSizes || {})[size] || 1;
  document.querySelectorAll('[data-size-set]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.sizeSet === size)));
}
async function saveSettings(patch) {
  settings = (await send('settings:set', { settings: patch })) || { ...settings, ...patch };
  applyTheme();
}

/* ---------------- الصفحة الحالية ---------------- */
async function renderCurrent() {
  const box = $('#current');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const r = tab ? await send('tab:result', { tabId: tab.id }) : null;
  if (r) {
    const live = ((await send('items:list')) || []).find((x) => x.key === r.product.key);
    if (live && live.points && live.points.length) {
      // نعيد الحكم هنا بنفس السجل، عشان الأرقام داخل الأسباب تتبع العملة المختارة
      r.deal = L.analyzeDeal({ current: r.product.price, was: r.product.was, history: live.points, store: live.store, currency: r.product.currency, digits: live.digits });
      r.item = live;
      if (live.digits) L.digits = live.digits;
    }
    let v = L.VERDICT_LABELS[r.deal.verdict];
    const p = r.product;
    // منتج جديد: نبدأ بالتوفير (اللي يفيد الحين)، وملاحظة "أول مرة نشوفه" تنزل تحت
    const isNew = r.deal.verdict === 'insufficient';
    let bestHtml = '';
    if (isNew && r.best && r.best.price < p.price) {
      const save = L.formatMoney(p.price - r.best.price, p.currency);
      v = { ...v, color: '#0a7d45', emoji: '💰', text: `وفّر ${save}`, line: `${r.best.sameModel ? 'نفس المنتج' : 'منتج مشابه'} أرخص عند ${r.best.storeName}: ${L.formatMoney(r.best.price, p.currency)}` };
      bestHtml = `<button class="btn wide ghost" id="goBest">روح له في ${esc(r.best.storeName)}</button>${r.best.sameModel ? '' : '<p class="muted small">تأكد إنه نفس الموديل قبل لا تشتري.</p>'}`;
    } else if (r.deal.verdict === 'tracking' && r.best && r.best.price < p.price) {
      // نتابعه: الحكم يبقى، ونضيف تحته وين أرخص
      bestHtml = `<p class="reason">💰 ${r.best.sameModel ? 'نفس المنتج' : 'منتج مشابه'} أرخص عند ${esc(r.best.storeName)}: ${L.formatMoney(r.best.price, p.currency)}</p><button class="btn wide ghost" id="goBest">روح له في ${esc(r.best.storeName)}</button>`;
    } else if (isNew && r.searched && r.searched.length) {
      v = { ...v, color: '#0f766e', emoji: '✓', text: 'ما لقينا أرخص منه', line: `قارنّاه مع ${r.searched.join('، ')}.` };
    }
    const newNote = isNew && v.text !== L.VERDICT_LABELS.insufficient.text ? '<p class="muted small">🆕 أول مرة نشوفه، وسجّلنا سعره. مع الوقت نقولك إذا خصمه حقيقي.</p>' : '';
    const was = p.was && p.was > p.price ? `<s>${L.formatMoney(p.was, p.currency)}</s>` : '';
    box.innerHTML = `<section class="hero" style="--v:${v.color}">
      <div class="hero-top">
        ${r.item && r.item.image ? `<img src="${esc(r.item.image)}" alt="" referrerpolicy="no-referrer">` : ''}
        <div class="hero-info">
          <span class="pill">${v.emoji} ${esc(v.text)}</span>
          <div class="hero-price">${L.formatMoney(p.price, p.currency)} ${was}</div>
          <div class="hero-store" dir="auto">${esc(p.storeName)}</div>
        </div>
      </div>
      <p class="reason">${esc(v.line)}</p>
      ${bestHtml}
      ${extraHtml(L.verdictExtra(r.deal, p.currency))}
      ${newNote}
      <div id="watchbox"></div>
    </section>
    ${offersHtml(r.offers)}`;
    if (bestHtml) $('#goBest').onclick = () => send('outbound:open', { url: r.best.url, store: r.best.store }).then(() => window.close());
    renderWatch(p.key, Boolean(live ? live.watch : r.item && r.item.watch));
    return;
  }
  // صفحة في موقع ما فعّلناه: نعرض زر "شغّل لقطة هنا"
  let origin = null;
  try {
    const u = new URL(tab && tab.url);
    if (u.protocol === 'https:') origin = `${u.origin}/*`;
  } catch (_) {}
  if (origin && !(await chrome.permissions.contains({ origins: [origin] }))) {
    const host = new URL(tab.url).hostname.replace(/^www\./, '');
    const known = L.saStoreForHost(host);
    box.innerHTML = `<div class="card">
      <b>لقطة مو شغالة في ${esc(known ? known.name : host)}</b>
      <p class="muted">إذا هذا متجر، شغّلها هنا وبتسجّل الأسعار في صفحات المنتجات.</p>
      <button class="btn wide" id="activate">شغّل لقطة هنا</button></div>`;
    $('#activate').onclick = async () => {
      const ok = await chrome.permissions.request({ origins: [origin] });
      if (!ok) return;
      await send('site:activate', { tabId: tab.id });
      box.innerHTML = `<div class="card"><b>تمام ✓</b><p class="muted">إذا هذي صفحة منتج، بيطلع زر لقطة خلال ثواني.</p></div>`;
    };
    return;
  }
  box.innerHTML = '';
}

/** عروض البطاقات وكوبونات المتجر المكتوبة في الصفحة، مع إخلاء المسؤولية */
function offersHtml(offers) {
  if (!offers || !offers.length) return '';
  const row = (o) => `<div class="offer">${o.kind === 'card' ? '💳' : '🏷️'} <span dir="auto">${esc(o.text)}</span></div>`;
  const cards = offers.filter((o) => o.kind === 'card');
  const store = offers.filter((o) => o.kind !== 'card');
  return `<section class="offers">
    ${cards.length ? `${cards.map(row).join('')}<p class="muted small">عروض البنوك غالباً لها حد أقصى للخصم، وممكن تستثني منتجات (مثل أبل). تأكد من شروط البنك قبل الدفع.</p>` : ''}
    ${store.length ? `${store.map(row).join('')}<p class="muted small">مكتوبة في صفحة المتجر. تأكد من الشروط قبل الدفع.</p>` : ''}</section>`;
}

/** كان/صار ومن متى، أو تنويه قصير */
function extraHtml(x) {
  if (!x) return '';
  if (x.drop) return `<div class="drop"><s>${esc(x.drop.from)}</s> ← <b>${esc(x.drop.to)}</b> <span>${esc(x.drop.since)}</span></div>`;
  return `<p class="note">${esc(L.glueNums(x.note))}</p>`;
}

/** زر "بلغني إذا نزل" للمنتج المفتوح */
function renderWatch(key, on) {
  const box = $('#watchbox');
  if (!box) return;
  box.innerHTML = on
    ? `<p class="watching">🔔 نراقب سعره، وبنبلغك إذا نزل. <a href="#" id="unwatch">إلغاء</a></p>`
    : `<button class="btn wide" id="watch">🔔 بلغني إذا نزل سعره</button>`;
  const w = $('#watch');
  if (w)
    w.onclick = async () => {
      // نطلب إذن التنبيهات هنا مع الضغطة (Chrome يطلب ضغطة من المستخدم)
      let ok = await chrome.permissions.contains({ permissions: ['notifications'] }).catch(() => false);
      if (!ok) ok = await chrome.permissions.request({ permissions: ['notifications'] }).catch(() => false);
      if (ok && !settings.notifyEnabled) await saveSettings({ notifyEnabled: true });
      await send('watch:set', { key, target: null });
      renderWatch(key, true);
      if (!ok) box.insertAdjacentHTML('beforeend', '<p class="muted small">ما سمحت بالتنبيهات، فبنعلّمك هنا في القائمة بس.</p>');
      renderItems();
    };
  const u = $('#unwatch');
  if (u)
    u.onclick = async (e) => {
      e.preventDefault();
      await send('watch:remove', { key });
      renderWatch(key, false);
      renderItems();
    };
}

/* ---------------- منتجاتي ---------------- */
async function renderItems() {
  const items = (await send('items:list')) || [];
  const box = $('#items');
  // "منتجاتي" = اللي عليها 🔔 بس. اللي زرتها بس تنحفظ بهدوء تحت "شفتها مؤخراً"
  const watched = items.filter((it) => it.watch);
  const seen = items.filter((it) => !it.watch).slice(0, 30);
  $('#count').textContent = watched.length ? watched.length : '';
  if (!items.length) {
    box.innerHTML = `<div class="empty"><div class="empty-ic">🔍</div>
      <b>ما فيه منتجات للحين</b>
      <p>افتح صفحة أي منتج، ولقطة تقارن سعره فوراً. اضغط 🔔 ويطلع هنا.</p>
      <div class="chips"><span>أمازون</span><span>نون</span><span>علي إكسبريس</span><span>جرير</span><span>إكسترا</span></div></div>`;
    return;
  }
  const row = (it) => {
    const prices = it.points.map((p) => p.p);
    const cur = prices[prices.length - 1];
    const first = prices[0];
    const low = prices.length > 1 && cur <= Math.min(...prices) && cur < Math.max(...prices);
    const store = (L.STORES[it.store] && L.STORES[it.store].name) || it.storeName || it.store || '';
    const pct = first ? Math.round(((cur - first) / first) * 100) : 0;
    const trend = pct <= -1 ? `<span class="tr down">↓ ${Math.abs(pct)}%</span>` : pct >= 1 ? `<span class="tr up">↑ ${pct}%</span>` : '';
    const tags = `${it.watch ? '<span class="tag" title="نراقب سعره">🔔</span>' : ''}${it.remind && it.remind.at > Date.now() ? '<span class="tag" title="تذكير بنهاية العرض">⏰</span>' : ''}`;
    return `<div class="item" data-open="${esc(it.key)}" role="link" tabindex="0" title="${esc(it.title)}">
      <div class="thumb">${it.image ? `<img src="${esc(it.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '🛍️'}</div>
      <div class="t"><div class="name" dir="auto">${esc(it.title)}</div>
        <div class="meta"><span class="store">${esc(store)}</span>${low ? '<span class="low">أرخص سعر 👌</span>' : ''}${tags}</div></div>
      <div class="p">${L.formatMoney(cur, it.currency, it.digits)}${trend}</div>
      <button class="x" data-del="${esc(it.key)}" aria-label="حذف">×</button></div>`;
  };
  const watchedHtml = watched.length
    ? watched.map(row).join('')
    : `<p class="muted small hint">اضغط 🔔 على أي منتج، ويطلع هنا ونبلغك إذا نزل سعره.</p>`;
  const seenHtml = seen.length
    ? `<details class="seen"${watched.length ? '' : ' open'}><summary>شفتها مؤخراً (${seen.length})</summary><div class="seen-list">${seen.map(row).join('')}</div></details>`
    : '';
  box.innerHTML = watchedHtml + seenHtml;
  box.onclick = async (e) => {
    const del = e.target.closest('[data-del]');
    const open = !del && e.target.closest('[data-open]');
    if (open) {
      e.preventDefault();
      const it = items.find((x) => x.key === open.dataset.open);
      if (it) chrome.tabs.create({ url: it.url });
    } else if (del) {
      await send('item:delete', { key: del.dataset.del });
      renderItems();
    }
  };
  box.onkeydown = (e) => {
    if (e.key === 'Enter' && e.target.matches('[data-open]')) e.target.click();
  };
}

/* ---------------- المتاجر ---------------- */
async function renderStores() {
  const { big, sa, custom } = (await send('stores:list')) || { big: [], sa: [], custom: [] };
  const optional = [...big.filter((s) => s.optional), ...sa];
  const off = optional.filter((s) => !s.enabled);
  const btn = $('#enableAll');
  btn.textContent = off.length ? `شغّل كل المتاجر السعودية (${optional.length} متجر)` : `✓ كل المتاجر شغالة (${optional.length + 3})`;
  btn.disabled = !off.length;
  btn.onclick = async () => {
    const ok = await chrome.permissions.request({ origins: off.flatMap((s) => s.origins) });
    if (ok) await send('stores:sync');
    renderStores();
  };

  const byCat = {};
  for (const s of optional) (byCat[s.cat || 'إلكترونيات'] = byCat[s.cat || 'إلكترونيات'] || []).push(s);
  $('#stores').innerHTML =
    Object.entries(byCat)
      .map(
        ([cat, list]) =>
          `<div class="cat">${esc(cat)}</div>` +
          list.map((s) => `<label class="opt"><input type="checkbox" data-store="${esc(s.id)}" ${s.enabled ? 'checked' : ''}> ${esc(s.name)}</label>`).join('')
      )
      .join('') +
    (custom.length
      ? `<div class="cat">مواقع شغّلتها أنت</div>` +
        custom.map((c) => `<label class="opt"><input type="checkbox" data-custom="${esc(c.origin)}" checked> ${esc(c.name)}</label>`).join('')
      : '') +
    `<p class="muted">أي متجر ثاني؟ افتحه واضغط أيقونة لقطة ← "شغّل لقطة هنا".</p>`;

  document.querySelectorAll('[data-store]').forEach((el) => {
    el.onchange = async () => {
      const s = optional.find((x) => x.id === el.dataset.store);
      const ok = await (el.checked ? chrome.permissions.request({ origins: s.origins }) : chrome.permissions.remove({ origins: s.origins })).catch(() => false);
      if (!ok) el.checked = !el.checked;
      await send('stores:sync');
      renderStores();
    };
  });
  document.querySelectorAll('[data-custom]').forEach((el) => {
    el.onchange = async () => {
      await chrome.permissions.remove({ origins: [el.dataset.custom] }).catch(() => {});
      await send('stores:sync');
      renderStores();
    };
  });
}

/* ---------------- الإعدادات ---------------- */
async function renderSettings() {
  settings = (await send('settings:get')) || settings;
  document.querySelectorAll('[data-size-set]').forEach((b) => (b.onclick = () => saveSettings({ textSize: b.dataset.sizeSet })));
  const legend = $('#legend');
  if (legend && !legend.innerHTML)
    legend.innerHTML = Object.values(L.VERDICT_LABELS)
      .map((v) => `<div class="lg" style="--v:${v.color}"><span class="pill">${v.emoji} ${esc(v.text)}</span><p>${esc(v.line)}</p></div>`)
      .join('');
  applyTheme();
  document.querySelectorAll('[data-theme-set]').forEach((b) => (b.onclick = () => saveSettings({ theme: b.dataset.themeSet })));
  document.querySelectorAll('[data-cur-set]').forEach(
    (b) =>
      (b.onclick = async () => {
        await saveSettings({ displayCurrency: b.dataset.curSet });
        renderCurrent();
        renderItems();
      })
  );
  document.querySelectorAll('input[name=panelMode]').forEach((r) => {
    r.checked = r.value === settings.panelMode;
    r.onchange = () => saveSettings({ panelMode: r.value });
  });
  document.querySelectorAll('[data-setting]').forEach((el) => {
    el.checked = settings[el.dataset.setting] === true;
    el.onchange = () => saveSettings({ [el.dataset.setting]: el.checked });
  });
  const notify = $('#notify');
  notify.checked = settings.notifyEnabled && (await chrome.permissions.contains({ permissions: ['notifications'] }));
  notify.onchange = async () => {
    const ok = notify.checked ? await chrome.permissions.request({ permissions: ['notifications'] }) : false;
    notify.checked = ok;
    await saveSettings({ notifyEnabled: ok });
  };
  $('#diag').onclick = async () => {
    const text = await send('diag:report');
    try {
      await navigator.clipboard.writeText(text);
      alert('نسخنا تقرير المقارنة ✓\nالصقه وأرسله لنا. ما فيه أسماء منتجات ولا روابط، بس وش صار مع كل متجر.');
    } catch (_) {
      prompt('انسخ التقرير من هنا:', text);
    }
  };
  $('#export').onclick = async () => {
    const data = await send('data:export');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    a.download = `laqta-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  $('#import').onclick = () => $('#importFile').click();
  $('#importFile').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let data = null;
    try { data = JSON.parse(await file.text()); } catch {}
    const r = data ? await send('data:import', { data }) : null;
    if (r && r.ok) {
      alert(`تم ✓ رجّعنا ${r.count} منتج.`);
      renderItems();
      renderUsage();
    } else {
      alert('هذا الملف مو نسخة من لقطة. اختر ملف laqta-….json');
    }
  };
  $('#clear').onclick = async () => {
    if (!confirm('أكيد؟ بينمسح سجل الأسعار وكل المنتجات.')) return;
    await send('data:clear');
    renderItems();
    renderUsage();
  };
  renderUsage();
}

async function renderUsage() {
  const u = await send('storage:usage');
  if (u) $('#usage').textContent = `${u.items} منتج · ${Math.max(1, Math.round(u.bytes / 1024))} كيلوبايت على جهازك.`;
}

function renderSeason() {
  const ctx = L.seasonContext(new Date());
  const s = ctx.inSeason || ctx.next;
  if (!s) return;
  $('#season').textContent = ctx.inSeason ? `🗓️ حنا في ${s.name}` : `🗓️ ${s.name} بعد ${ctx.daysToNext} يوم`;
}

/** زر "ادعم لقطة": يظهر بس إذا فيه رابط دعم في config.js */
function renderDonate() {
  const links = (L.CONFIG.donate || []).filter((d) => d && /^https:\/\//.test(d.url));
  $('#donate').innerHTML = links.map((d, i) => `<a href="#" data-donate="${i}">${esc(d.label || 'ادعم لقطة ☕')}</a>`).join('');
  $('#donate').onclick = (e) => {
    const a = e.target.closest('[data-donate]');
    if (!a) return;
    e.preventDefault();
    chrome.tabs.create({ url: links[+a.dataset.donate].url });
  };
}

/* ---------------- تشغيل ---------------- */
/* ---------------- التنقل: الرئيسية / الإعدادات / الأحكام ---------------- */
function show(view) {
  for (const id of ['home', 'settings', 'guide']) $(`#${id}`).hidden = id !== view;
  $('#gear').setAttribute('aria-expanded', String(view === 'settings'));
  $('#gear').textContent = view === 'home' ? '⚙︎' : '✕';
  if (view === 'settings') renderStores();
}
$('#gear').onclick = () => show($('#home').hidden ? 'home' : 'settings');
$('#guideLink').onclick = (e) => {
  e.preventDefault();
  show('guide');
};


/** "تحدّثت لقطة": يطلع مرة وحدة بعد كل تحديث، ويختفي بعدها */
async function renderUpdated() {
  $('#version').textContent = `الإصدار ${chrome.runtime.getManifest().version}`;
  const u = await send('update:seen');
  if (!u) return;
  const changes = L.changesSince(u.from);
  // الجديد أول، بعدين الإصلاحات، بعدين التحسينات. نعرض 4 والباقي مطوي
  const order = { new: 0, fix: 1, better: 2 };
  changes.sort((x, y) => order[x.k] - order[y.k]);
  const TAG = { new: ['جديد', 'new'], fix: ['إصلاح', 'fix'], better: ['تحسين', 'better'] };
  const li = (c) => `<li><span class="ctag ${TAG[c.k][1]}">${TAG[c.k][0]}</span>${esc(L.glueNums(c.t))}</li>`;
  const top = changes.slice(0, 4), rest = changes.slice(4);
  $('#updated').innerHTML = `<div class="updated"><div class="u-head"><b>✨ تحدّثت لقطة إلى ${esc(u.to)}</b>
      <button class="x-upd" id="updClose" aria-label="إخفاء">×</button></div>
    ${top.length ? `<ul class="changes">${top.map(li).join('')}</ul>` : ''}
    ${rest.length ? `<details class="more"><summary>وكمان ${rest.length} ${rest.length <= 10 && rest.length > 2 ? 'تعديلات' : 'تعديل'}</summary><ul class="changes">${rest.map(li).join('')}</ul></details>` : ''}</div>`;
  $('#updClose').onclick = () => ($('#updated').innerHTML = '');
}

// نجيب الإعدادات أول (العملة والمظهر) وبعدين نرسم
renderUpdated();
renderSettings().then(() => {
  renderCurrent();
  renderItems();
});
renderSeason();
renderDonate();

/* لقطة — النافذة: الصفحة الحالية + منتجاتي، والإعدادات خلف زر ⚙︎. */
const L = window.Laqta;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const send = (type, payload = {}) =>
  chrome.runtime.sendMessage({ type, ...payload }).then((r) => (r && r.ok ? r.data : null)).catch(() => null);

let settings = { ...L.CONFIG.defaults };

function applyTheme() {
  document.documentElement.setAttribute('data-theme', settings.theme || 'auto');
  document.querySelectorAll('[data-theme-set]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.themeSet === (settings.theme || 'auto'))));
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
    const v = L.VERDICT_LABELS[r.deal.verdict];
    const main = r.deal.reasons.find((x) => x.level === 'bad') || r.deal.reasons.find((x) => x.level === 'good') || r.deal.reasons[0];
    box.innerHTML = `<div class="card" style="--v:${v.color}">
      <div class="v">${v.emoji} ${esc(v.text)}</div>
      <p>${esc(main ? main.text : '')}</p>
      <p class="muted" dir="auto">${esc(r.product.storeName)} · ${L.formatMoney(r.product.price, r.product.currency)}</p>
      <div id="watchbox"></div></div>`;
    // نقرأ حالة المراقبة من التخزين (نسخة التبويب ممكن تكون قديمة)
    const live = ((await send('items:list')) || []).find((x) => x.key === r.product.key);
    renderWatch(r.product.key, Boolean(live ? live.watch : r.item && r.item.watch));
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
  if (!items.length) {
    box.innerHTML = '<p class="empty-state">افتح أي منتج في أمازون أو نون أو علي إكسبريس، وبيطلع هنا مع سجل سعره.</p>';
    return;
  }
  box.innerHTML = items
    .slice(0, 60)
    .map((it) => {
      const prices = it.points.map((p) => p.p);
      const cur = prices[prices.length - 1];
      const low = prices.length > 1 && cur <= Math.min(...prices);
      const store = (L.STORES[it.store] && L.STORES[it.store].name) || it.storeName || it.store || '';
      return `<div class="item">
        ${it.image ? `<img src="${esc(it.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
        <div class="t"><a href="#" data-open="${esc(it.key)}" title="${esc(it.title)}" dir="auto">${it.watch ? '🔔 ' : ''}${it.remind && it.remind.at > Date.now() ? '⏰ ' : ''}${esc(it.title)}</a>
          <span class="store">${esc(store)}</span> · ${low ? '<span class="low">أرخص سعر شفناه 👌</span>' : `<span class="muted">${it.points.length} قراءة</span>`}</div>
        <div class="p">${L.formatMoney(cur, it.currency)}</div>
        <button class="x" data-del="${esc(it.key)}" aria-label="حذف">×</button></div>`;
    })
    .join('');
  box.onclick = async (e) => {
    const open = e.target.closest('[data-open]');
    const del = e.target.closest('[data-del]');
    if (open) {
      e.preventDefault();
      const it = items.find((x) => x.key === open.dataset.open);
      if (it) chrome.tabs.create({ url: it.url });
    } else if (del) {
      await send('item:delete', { key: del.dataset.del });
      renderItems();
    }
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
  applyTheme();
  document.querySelectorAll('[data-theme-set]').forEach((b) => (b.onclick = () => saveSettings({ theme: b.dataset.themeSet })));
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
  $('#export').onclick = async () => {
    const data = await send('data:export');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    a.download = `laqta-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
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
$('#gear').onclick = () => {
  const open = $('#settings').hidden;
  $('#settings').hidden = !open;
  $('#home').hidden = open;
  $('#gear').setAttribute('aria-expanded', String(open));
  $('#gear').textContent = open ? '✕' : '⚙︎';
  if (open) renderStores();
};

renderSettings();
renderCurrent();
renderItems();
renderSeason();
renderDonate();

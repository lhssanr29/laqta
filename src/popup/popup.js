/* لقطة — النافذة المنبثقة: الصفحة الحالية، المنتجات المتتبعة، المواسم، الإعدادات. */
const L = window.Laqta;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const send = (type, payload = {}) => chrome.runtime.sendMessage({ type, ...payload }).then((r) => (r && r.ok ? r.data : null));
const STORE_NAMES = Object.fromEntries(Object.entries({ amazon: 'أمازون', noon: 'نون', aliexpress: 'علي إكسبريس', jarir: 'جرير', extra: 'إكسترا' }));
const THEME_NEXT = { auto: 'dark', dark: 'light', light: 'auto' };
const THEME_LABEL = { auto: '◐ تلقائي', dark: '☾ داكن', light: '☀ فاتح' };

let settings = { ...L.CONFIG.defaults };

function applyTheme() {
  document.documentElement.setAttribute('data-theme', settings.theme || 'auto');
  $('#themeBtn').textContent = THEME_LABEL[settings.theme || 'auto'];
  document.querySelectorAll('input[name=theme]').forEach((r) => (r.checked = r.value === (settings.theme || 'auto')));
}

async function saveSettings(patch) {
  settings = (await send('settings:set', { settings: patch })) || { ...settings, ...patch };
  applyTheme();
}

/* ---------------- هذه الصفحة ---------------- */
async function renderCurrent() {
  const box = $('#current');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const r = tab ? await send('tab:result', { tabId: tab.id }) : null;
  if (!r) {
    box.innerHTML = '<p class="muted">افتح صفحة منتج في أمازون السعودية أو نون أو علي إكسبريس، وبيطلع تحليل السعر هنا.</p>';
    return;
  }
  const v = L.VERDICT_LABELS[r.deal.verdict];
  const money = (x) => L.formatMoney(x, r.product.currency);
  const s = r.deal.stats;
  box.innerHTML = `
    <div dir="auto" style="font-weight:600">${esc(r.product.title)}</div>
    <div class="muted">${esc(r.product.storeName)}</div>
    <p><span class="price">${money(r.product.price)}</span> <span class="verdict" style="background:${v.color}">${esc(v.text)}</span></p>
    ${s ? `<p class="muted">أقل سعر: ${money(s.min)} · المعتاد: ${money(s.median)} · أعلى: ${money(s.max)}</p>` : ''}
    <ul class="reasons">${r.deal.reasons.map((x) => `<li class="${x.level}">${esc(x.text)}</li>`).join('')}</ul>`;
}

/* ---------------- منتجاتي ---------------- */
async function renderItems() {
  const items = (await send('items:list')) || [];
  const box = $('#items');
  if (!items.length) {
    box.innerHTML = '<p class="muted">المنتجات اللي تزورها تنحفظ هنا مع سجل أسعارها، على جهازك فقط.</p>';
    return;
  }
  box.innerHTML = items
    .slice(0, 100)
    .map((it) => {
      const prices = it.points.map((p) => p.p);
      const cur = prices[prices.length - 1];
      const min = Math.min(...prices);
      return `<div class="item">
        ${it.image ? `<img src="${esc(it.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
        <div class="t"><a href="#" data-open="${esc(it.key)}" title="${esc(it.title)}" dir="auto">${it.watch ? '🔔 ' : ''}${esc(it.title)}</a>
          <span class="muted">${STORE_NAMES[it.store] || esc(it.store)} · ${it.points.length} قراءة</span>
          ${cur <= min && prices.length > 1 ? '<div class="low">أقل سعر مرصود الآن</div>' : ''}</div>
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

/* ---------------- المواسم ---------------- */
function renderSeasons() {
  const now = new Date();
  const fmt = (d) => d.toLocaleDateString('ar-SA-u-ca-gregory', { day: 'numeric', month: 'long', year: 'numeric' });
  const list = L.upcomingSeasons(now).filter((s) => s.start.getTime() + s.days * L.DAY >= now.getTime());
  $('#seasons').innerHTML =
    '<p class="muted">مواعيد تقريبية. نصيحة: ابدأ تتابع المنتج قبل الموسم بشهر، عشان تعرف هل الخصم حقيقي.</p>' +
    list
      .map((s) => {
        const days = Math.ceil((s.start - now) / L.DAY);
        return `<div class="season"><span>${esc(s.name)}</span><span class="muted">${days <= 0 ? 'جارٍ الآن' : `${fmt(s.start)} · بعد ${days} يوم`}</span></div>`;
      })
      .join('');
}

/* ---------------- الإعدادات ---------------- */
async function renderStores() {
  const stores = (await send('stores:list')) || [];
  $('#stores').innerHTML = stores
    .map(
      (s) => `<label class="toggle"><input type="checkbox" data-store="${esc(s.id)}" ${s.enabled ? 'checked' : ''} ${s.optional ? '' : 'disabled'}>
        ${esc(s.name)}${s.beta ? ' <span class="muted">(تجريبي — يطلب صلاحية الموقع عند التفعيل)</span>' : ''}</label>`
    )
    .join('');
  document.querySelectorAll('[data-store]').forEach((el) => {
    el.onchange = async () => {
      const s = stores.find((x) => x.id === el.dataset.store);
      const ok = el.checked ? await chrome.permissions.request({ origins: s.origins }) : await chrome.permissions.remove({ origins: s.origins });
      if (!ok) el.checked = !el.checked;
      await send('stores:sync');
    };
  });
}

async function renderUsage() {
  const u = await send('storage:usage');
  if (u) $('#usage').textContent = `${u.items} منتج محفوظ · ${(u.bytes / 1024).toFixed(0)} كيلوبايت. المنتجات غير المتابعة تنحذف تلقائياً بعد ${L.CONFIG.pruneAfterDays} يوم.`;
}

async function renderSettings() {
  settings = (await send('settings:get')) || settings;
  applyTheme();
  document.querySelectorAll('input[name=theme]').forEach((r) => (r.onchange = () => saveSettings({ theme: r.value })));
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
    if (notify.checked) {
      const ok = await chrome.permissions.request({ permissions: ['notifications'] });
      notify.checked = ok;
      await saveSettings({ notifyEnabled: ok });
    } else {
      await saveSettings({ notifyEnabled: false });
    }
  };

  $('#refresh').onclick = async (e) => {
    e.target.disabled = true;
    e.target.textContent = 'جاري التحديث…';
    await send('refresh:now');
    e.target.textContent = 'تم ✓';
    renderItems();
  };
  $('#export').onclick = async () => {
    const data = await send('data:export');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `laqta-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  $('#clear').onclick = async () => {
    if (!confirm('متأكد؟ بينحذف سجل الأسعار وكل المنتجات المتابعة. ما يمكن التراجع.')) return;
    await send('data:clear');
    renderItems();
    renderUsage();
    renderCurrent();
  };
  renderStores();
  renderUsage();
}

/* ---------------- تشغيل ---------------- */
document.querySelectorAll('[role=tab]').forEach((tab) => {
  tab.onclick = () => {
    document.querySelectorAll('[role=tab]').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
    document.querySelectorAll('main > section').forEach((s) => (s.hidden = s.id !== tab.dataset.tab));
  };
});
$('#themeBtn').onclick = () => saveSettings({ theme: THEME_NEXT[settings.theme || 'auto'] });
$('#repo').href = L.CONFIG.repoUrl;
$('#trust').href = `${L.CONFIG.repoUrl}/blob/main/docs/TRUST.md`;
$('#donate').innerHTML = L.CONFIG.donate.map((d) => `<a href="${esc(d.url)}" target="_blank" rel="noopener">💚 ${esc(d.label)}</a>`).join(' · ');

renderSettings();
renderCurrent();
renderItems();
renderSeasons();

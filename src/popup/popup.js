/* لقطة — النافذة المنبثقة: المنتجات المتتبعة، المواسم القادمة، الإعدادات. */
const L = window.Laqta;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const send = (type, payload = {}) => chrome.runtime.sendMessage({ type, ...payload }).then((r) => (r && r.ok ? r.data : null));
const STORE_NAMES = { amazon: 'أمازون', noon: 'نون', aliexpress: 'علي إكسبريس' };

async function renderItems() {
  const items = (await send('items:list')) || [];
  const box = $('#items');
  if (!items.length) {
    box.innerHTML = '<p class="muted">افتح أي منتج في أمازون السعودية أو نون أو علي إكسبريس، وبتظهر لك لوحة لقطة أسفل الصفحة. المنتجات اللي تزورها تُحفظ هنا مع سجل أسعارها.</p>';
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
        <div class="t"><a href="#" data-open="${esc(it.key)}" title="${esc(it.title)}">${it.watch ? '🔔 ' : ''}${esc(it.title)}</a>
          <span class="muted">${STORE_NAMES[it.store] || it.store} · ${it.points.length} قراءة</span>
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

function renderSeasons() {
  const now = new Date();
  const fmt = (d) => d.toLocaleDateString('ar-SA-u-ca-gregory', { day: 'numeric', month: 'long', year: 'numeric' });
  const list = L.upcomingSeasons(now).filter((s) => s.start.getTime() + s.days * L.DAY >= now.getTime());
  $('#seasons').innerHTML =
    '<p class="muted">مواعيد تقريبية. نصيحة لقطة: ابدأ تتبع المنتج قبل الموسم بشهر لتعرف هل الخصم حقيقي.</p>' +
    list
      .map((s) => {
        const days = Math.ceil((s.start - now) / L.DAY);
        return `<div class="season"><span>${esc(s.name)}</span><span class="muted">${days <= 0 ? 'جارٍ الآن' : `${fmt(s.start)} · بعد ${days} يوم`}</span></div>`;
      })
      .join('');
}

async function renderSettings() {
  const s = (await send('settings:get')) || {};
  document.querySelectorAll('[data-setting]').forEach((el) => {
    el.checked = s[el.dataset.setting] !== false;
    el.onchange = () => send('settings:set', { settings: { [el.dataset.setting]: el.checked } });
  });
  $('#refresh').onclick = async (e) => {
    e.target.disabled = true;
    e.target.textContent = 'جاري التحديث…';
    await send('refresh:now');
    e.target.textContent = 'تم ✓';
    renderItems();
  };
}

document.querySelectorAll('[role=tab]').forEach((tab) => {
  tab.onclick = () => {
    document.querySelectorAll('[role=tab]').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
    document.querySelectorAll('main > section').forEach((s) => (s.hidden = s.id !== tab.dataset.tab));
  };
});

$('#repo').href = L.CONFIG.repoUrl;
$('#donate').innerHTML = L.CONFIG.donate.map((d) => `<a href="${esc(d.url)}" target="_blank" rel="noopener">💚 ${esc(d.label)}</a>`).join(' · ');
renderItems();
renderSeasons();
renderSettings();

/*
 * لقطة — content script: يقرأ المنتج من الصفحة ويعرض لوحة "لقطة" العائمة.
 * اللوحة داخل Shadow DOM حتى لا تتأثر بتنسيقات المتجر ولا تؤثر عليها.
 */
(() => {
  if (window.__laqtaLoaded) return;
  window.__laqtaLoaded = true;
  const L = window.Laqta;

  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const send = (type, payload = {}) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type, ...payload }, (res) => resolve(res && res.ok ? res.data : null));
      } catch (_) {
        resolve(null); // تم تحديث الإضافة — الصفحة تحتاج إعادة تحميل
      }
    });

  let host = null;
  let shadow = null;
  let state = { open: false, product: null, result: null, compare: null, coupons: null };

  async function mount() {
    if (host) return;
    host = document.createElement('laqta-panel');
    shadow = host.attachShadow({ mode: 'open' });
    const css = await fetch(chrome.runtime.getURL('src/content/panel.css')).then((r) => r.text());
    shadow.innerHTML = `<style>${css}</style><div class="root"></div>`;
    document.documentElement.appendChild(host);
    shadow.addEventListener('click', onClick);
  }

  function unmount() {
    if (host) host.remove();
    host = shadow = null;
  }

  const money = (v) => L.formatMoney(v, (state.product && state.product.currency) || 'SAR');

  /* ---------------- الرسم البياني (SVG بدون مكتبات) ---------------- */
  function chart(points) {
    if (!points || points.length < 2) return `<p class="empty">الرسم البياني يظهر بعد قراءتين للسعر على الأقل.</p>`;
    const W = 340, H = 118, P = 8, B = 14; // B: مساحة التواريخ أسفل الرسم
    const ts = points.map((p) => p.t), ps = points.map((p) => p.p);
    const t0 = Math.min(...ts), t1 = Math.max(...ts) || t0 + 1;
    const lo = Math.min(...ps), hi = Math.max(...ps);
    const pad = (hi - lo) * 0.15 || hi * 0.05 || 1;
    const x = (t) => P + ((t - t0) / (t1 - t0 || 1)) * (W - 2 * P);
    const y = (p) => H - B - ((p - (lo - pad)) / (hi - lo + 2 * pad)) * (H - B - P);
    // خط "سلّمي": السعر يبقى ثابتاً حتى القراءة التالية
    let d = `M${x(points[0].t)},${y(points[0].p)}`;
    for (let i = 1; i < points.length; i++) d += ` H${x(points[i].t)} V${y(points[i].p)}`;
    d += ` H${W - P}`;
    const minY = y(lo);
    const last = points[points.length - 1];
    const fmtDate = (t) => new Date(t).toLocaleDateString('ar-SA-u-ca-gregory', { day: 'numeric', month: 'short' });
    return `<svg class="chart" direction="ltr" style="direction:ltr" viewBox="0 0 ${W} ${H}" role="img" aria-label="سجل السعر: أقل ${money(lo)} وأعلى ${money(hi)}">
      <line x1="${P}" x2="${W - P}" y1="${minY}" y2="${minY}" stroke="var(--good)" stroke-dasharray="3 4" stroke-width="1"/>
      <path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
      <circle cx="${x(last.t)}" cy="${y(last.p)}" r="3.5" fill="var(--accent)"/>
      <text x="${P}" y="${H - 3}" font-size="9.5" fill="var(--muted)" text-anchor="start">${fmtDate(t0)}</text>
      <text x="${W - P}" y="${H - 3}" font-size="9.5" fill="var(--muted)" text-anchor="end">${fmtDate(t1)}</text>
    </svg>`;
  }

  /* ---------------- عرض اللوحة ---------------- */
  function render() {
    if (!shadow) return;
    const root = shadow.querySelector('.root');
    const { product: p, result: r } = state;
    if (!p) return;
    const verdict = r ? L.VERDICT_LABELS[r.deal.verdict] : { text: 'جاري التحليل…', color: '#5f6368' };

    if (!state.open) {
      root.innerHTML = `<button class="pill" data-act="open" aria-label="افتح لوحة لقطة">
        <span class="dot" style="background:${verdict.color}"></span><span class="logo">لقطة</span><span>${esc(verdict.text)}</span></button>`;
      return;
    }

    const stats = r && r.deal.stats;
    const watch = r && r.item.watch;
    root.innerHTML = `<div class="panel" role="dialog" aria-label="لقطة — تحليل السعر">
      <div class="head"><span class="logo">🎯 لقطة</span><button data-act="close" aria-label="إغلاق">×</button></div>

      <section>
        <div class="price-row">
          <span class="price">${money(p.price)}</span>
          ${p.was ? `<span class="was">${money(p.was)}</span>` : ''}
          <span class="badge" style="background:${verdict.color}">${esc(verdict.text)}</span>
        </div>
        ${r ? `<div class="score">مؤشر الصفقة: ${r.deal.score}/100</div>
        <ul class="reasons">${r.deal.reasons.map((x) => `<li class="${x.level}">${esc(x.text)}</li>`).join('')}</ul>` : '<span class="spinner"></span>'}
      </section>

      <section>
        <h3>سجل السعر</h3>
        ${r ? chart(r.item.points) : ''}
        ${stats ? `<div class="stats">
          <div class="stat"><span>أقل سعر</span><b>${money(stats.min)}</b></div>
          <div class="stat"><span>المعتاد</span><b>${money(stats.median)}</b></div>
          <div class="stat"><span>أعلى سعر</span><b>${money(stats.max)}</b></div></div>` : ''}
        <div class="row" style="margin-top:10px">
          ${
            watch
              ? `<span>🔔 نتابع السعر${watch.target ? ` — هدفك ${money(watch.target)}` : ''}</span><button class="btn ghost" data-act="unwatch">إيقاف</button>`
              : `<input type="number" min="1" step="any" placeholder="السعر المطلوب" aria-label="السعر المطلوب" data-field="target">
                 <button class="btn" data-act="watch">نبّهني إذا نزل</button>`
          }
        </div>
      </section>

      <section>
        <h3>نفس المنتج في متاجر ثانية</h3>
        ${renderCompare()}
      </section>

      <section>
        <h3>كوبونات ${esc(p.storeName)}</h3>
        ${renderCoupons()}
      </section>

      <section>
        <h3>تحليل التقييمات ${r && r.reviews.trust != null ? `— موثوقية ${r.reviews.trust}/100` : ''}</h3>
        ${r ? `<ul class="reasons">${r.reviews.flags.map((x) => `<li class="${x.level}">${esc(x.text)}</li>`).join('')}</ul>` : ''}
        ${
          r && r.reviews.complaints.length
            ? `<p class="empty">أكثر الشكاوى: ${r.reviews.complaints.slice(0, 3).map((c) => `${esc(c.label)} (${c.count})`).join('، ')}</p>`
            : ''
        }
      </section>

      <div class="foot">
        بياناتك تبقى على جهازك. ${
          L.hasAffiliate('amazon') || L.hasAffiliate('noon') || L.hasAffiliate('aliexpress')
            ? 'أزرار "اذهب" قد تحتوي رابط عمولة يدعم المشروع بدون أي تكلفة عليك (تقدر توقفها من الإعدادات).'
            : ''
        }
        <a href="${esc(L.CONFIG.repoUrl)}" target="_blank" rel="noopener">مفتوح المصدر</a>
      </div>
    </div>`;
  }

  function renderCompare() {
    const c = state.compare;
    if (c === null) return `<p class="empty"><span class="spinner"></span> نبحث في المتاجر الثانية…</p>`;
    if (c.disabled) return `<p class="empty">المقارنة متوقفة من الإعدادات.</p>`;
    if (!c.results.length) {
      const errs = c.errors && c.errors.length ? ` (تعذر الوصول إلى: ${c.errors.map((e) => esc(e.storeName)).join('، ')})` : '';
      return `<p class="empty">ما لقينا منتج مطابق بشكل كافٍ${errs}.</p>`;
    }
    const sorted = [...c.results].sort((a, b) => a.price - b.price);
    return (
      sorted
        .map((o) => {
          const sameCur = !o.currency || o.currency === state.product.currency;
          const diff = sameCur ? state.product.price - o.price : null;
          return `<div class="offer">
          ${o.image ? `<img src="${esc(o.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
          <div class="t"><div dir="auto" title="${esc(o.title)}">${esc(o.title)}</div>
            <div class="s">${esc(o.storeName)} · تطابق ${Math.round(o.match * 100)}%
            ${diff > 0 ? ` · <span class="cheaper">أرخص بـ ${money(diff)}</span>` : ''}</div></div>
          <div><div class="p">${sameCur ? money(o.price) : esc(`${o.price} ${o.currency}`)}</div>
          <button class="btn ghost" data-act="go" data-url="${esc(o.url)}" data-store="${esc(o.store)}">اذهب</button></div>
        </div>`;
        })
        .join('') + `<p class="empty">النتائج "مشابهة" حسب العنوان — تأكد من الموديل والمواصفات قبل الشراء.</p>`
    );
  }

  function renderCoupons() {
    const list = state.coupons;
    if (list === null) return `<p class="empty"><span class="spinner"></span></p>`;
    if (!list.length)
      return `<p class="empty">ما فيه كوبونات موثّقة حالياً. لقيت كوبون شغّال؟ <a href="${esc(L.CONFIG.repoUrl)}/blob/main/CONTRIBUTING.md" target="_blank" rel="noopener" style="color:var(--accent)">أضفه للمجتمع</a>.</p>`;
    return list
      .map(
        (c) => `<div class="coupon"><div><code>${esc(c.code)}</code><div class="empty">${esc(c.title_ar || '')}${
          c.expires ? ` · ينتهي ${esc(c.expires)}` : ''
        }</div></div><button class="btn" data-act="copy" data-code="${esc(c.code)}">نسخ</button></div>`
      )
      .join('');
  }

  /* ---------------- التفاعل ---------------- */
  async function onClick(e) {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.getAttribute('data-act');
    if (act === 'open') {
      state.open = true;
      render();
      loadExtras();
    } else if (act === 'close') {
      state.open = false;
      render();
    } else if (act === 'watch') {
      const input = shadow.querySelector('[data-field="target"]');
      const target = L.parsePrice(input && input.value);
      const item = await send('watch:set', { key: state.product.key, target });
      if (item && state.result) state.result.item = item;
      render();
    } else if (act === 'unwatch') {
      const item = await send('watch:remove', { key: state.product.key });
      if (item && state.result) state.result.item = item;
      render();
    } else if (act === 'go') {
      send('outbound:open', { url: el.getAttribute('data-url'), store: el.getAttribute('data-store') });
    } else if (act === 'copy') {
      const code = el.getAttribute('data-code');
      try {
        await navigator.clipboard.writeText(code);
        el.textContent = 'تم ✓';
      } catch (_) {
        el.textContent = code;
      }
    }
  }

  let extrasFor = null;
  function loadExtras() {
    const p = state.product;
    if (!p || extrasFor === p.key) return;
    extrasFor = p.key;
    send('compare', { product: p }).then((c) => {
      if (state.product && state.product.key === p.key) {
        state.compare = c || { results: [], errors: [] };
        render();
      }
    });
    send('coupons:get', { store: p.store }).then((list) => {
      if (state.product && state.product.key === p.key) {
        state.coupons = list || [];
        render();
      }
    });
  }

  /* ---------------- اكتشاف المنتج (مع دعم صفحات SPA) ---------------- */
  let lastUrl = null;
  let attempt = 0;

  async function detect() {
    const url = location.href;
    if (url !== lastUrl) {
      lastUrl = url;
      attempt = 0;
      state = { open: state.open, product: null, result: null, compare: null, coupons: null };
      extrasFor = null;
    }
    if (state.product) return;
    if (!L.productIdFromUrl(url)) {
      unmount();
      return;
    }
    const p = L.extractProduct(document, url);
    if (!p || !p.ok) {
      // الأسعار في نون وعلي إكسبريس تظهر بعد تحميل JavaScript — نعيد المحاولة
      if (attempt++ < 15) setTimeout(detect, 800);
      return;
    }
    state.product = p;
    await mount();
    render();
    const result = await send('product:seen', { product: p });
    if (state.product !== p) return;
    state.result = result;
    render();
    if (state.open) loadExtras();
  }

  detect();
  setInterval(() => location.href !== lastUrl && detect(), 1000);
})();

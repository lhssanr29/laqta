/*
 * لقطة — لوحة صفحة المنتج. تُحقن فقط في صفحات المنتجات (عبر loader.js).
 * اللوحة داخل Shadow DOM حتى لا تتأثر بتنسيقات المتجر ولا تؤثر عليها.
 * مبادئها: هادئة (زر صغير مطوي افتراضياً)، خفيفة (لا شيء يعمل حتى تفتحها)، وشفافة.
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
        chrome.runtime.sendMessage({ type, ...payload }, (res) => {
          // نقرأ lastError عشان ما يطلع "Unchecked runtime.lastError" في صفحة الأخطاء
          if (chrome.runtime.lastError) return resolve(null);
          resolve(res && res.ok ? res.data : null);
        });
      } catch (_) {
        resolve(null); // تم تحديث الإضافة — الصفحة تحتاج إعادة تحميل
      }
    });

  const NOTABLE = new Set(['fake', 'suspicious', 'great']);
  // لا نطلب المقارنة إلا لما تنفتح اللوحة
  const THEME_NEXT = { auto: 'dark', dark: 'light', light: 'auto' };
  const THEME_ICON = { auto: '◐', dark: '☾', light: '☀' };
  // المتاجر الموثوقة اللي نقارن معها ونعرض روابط البحث فيها
  const TRUSTED = ['amazon', 'noon', 'jarir', 'extra', 'aliexpress'];

  let host = null;
  let shadow = null;
  let settings = { ...L.CONFIG.defaults };
  let dismissed = false;
  let state = { open: false, product: null, result: null, compare: null, coupons: null, deadline: null };

  let mounting = null;
  let cssText = null; // نحمّل التنسيق مرة وحدة فقط
  function mount() {
    if (mounting) return mounting;
    mounting = (async () => {
      cssText = cssText || (await fetch(chrome.runtime.getURL('src/content/panel.css')).then((r) => r.text()));
      host = document.createElement('laqta-panel');
      const sr = host.attachShadow({ mode: 'open' });
      sr.innerHTML = `<style>${cssText}</style><div class="root"></div>`;
      sr.addEventListener('click', onClick);
      sr.addEventListener('pointermove', onChartMove);
      sr.addEventListener('pointerdown', onChartMove);
      sr.addEventListener('pointerout', (e) => e.pointerType !== 'touch' && onChartLeave(e));
      sr.addEventListener('keydown', (e) => e.key === 'Escape' && state.open && ((state.open = false), render()));
      document.documentElement.appendChild(host);
      shadow = sr;
    })();
    return mounting;
  }

  function unmount() {
    if (host) host.remove();
    host = shadow = mounting = null;
  }

  const money = (v) => L.formatMoney(v, (state.product && state.product.currency) || 'SAR');

  /* ---------------- الرسم البياني (SVG بدون مكتبات) ---------------- */
  const fmtDate = (t) => L.formatDate(t, { day: 'numeric', month: 'short' });
  const CH = { W: 340, H: 118, P: 8, B: 14 }; // B: مساحة التواريخ أسفل الرسم

  function chart(points) {
    if (!points || points.length < 2) return '';
    const { W, H, P, B } = CH;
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
    // نحفظ موقع كل نقطة عشان لما يمرّر المستخدم على الرسم نعرض سعرها وتاريخها
    chartPts = points.map((p) => ({ x: x(p.t), y: y(p.p), t: p.t, p: p.p }));
    return `<div class="chart-wrap"><svg class="chart" style="direction:ltr" viewBox="0 0 ${W} ${H}" role="img" aria-label="سجل السعر: أقل ${money(lo)} وأعلى ${money(hi)}">
      <line x1="${P}" x2="${W - P}" y1="${minY}" y2="${minY}" stroke="var(--good)" stroke-dasharray="3 4" stroke-width="1"/>
      <path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
      <line class="cur-line" x1="0" x2="0" y1="${P}" y2="${H - B}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="2 3" visibility="hidden"/>
      <circle class="cur" cx="${x(last.t)}" cy="${y(last.p)}" r="4" fill="var(--accent)"/>
      <text x="${P}" y="${H - 3}" font-size="9.5" fill="var(--muted)" text-anchor="start">${fmtDate(t0)}</text>
      <text x="${W - P}" y="${H - 3}" font-size="9.5" fill="var(--muted)" text-anchor="end">${fmtDate(t1)}</text>
      <rect class="hit" x="0" y="0" width="${W}" height="${H}" fill="transparent"/>
    </svg><div class="tip">${tipText(chartPts.length - 1, true)}</div></div>`;
  }

  let chartPts = [];
  function tipText(i, idle) {
    const pt = chartPts[i];
    if (!pt) return '';
    const when = i === chartPts.length - 1 ? 'الحين' : fmtDate(pt.t);
    return `<b>${esc(when)}: ${esc(money(pt.p))}</b>${idle ? ' <span class="muted">· مرّر على الرسم تشوف سعر كل يوم</span>' : ''}`;
  }

  /** تمرير الماوس أو الإصبع على الرسم: نوري السعر والتاريخ لأقرب نقطة */
  function onChartMove(e) {
    const svg = e.target.closest && e.target.closest('svg.chart');
    if (!svg || !chartPts.length) return;
    const box = svg.getBoundingClientRect();
    const vx = ((e.clientX - box.left) / box.width) * CH.W;
    // السعر في هذا الوقت = آخر قراءة قبله (الخط سلّمي)
    let i = 0;
    for (let k = 0; k < chartPts.length; k++) if (chartPts[k].x <= vx + 0.5) i = k;
    const pt = chartPts[i];
    const c = svg.querySelector('.cur'), ln = svg.querySelector('.cur-line');
    c.setAttribute('cx', Math.min(Math.max(vx, CH.P), CH.W - CH.P));
    c.setAttribute('cy', pt.y);
    ln.setAttribute('x1', c.getAttribute('cx'));
    ln.setAttribute('x2', c.getAttribute('cx'));
    ln.setAttribute('visibility', 'visible');
    svg.parentNode.querySelector('.tip').innerHTML = tipText(i, false);
  }
  function onChartLeave(e) {
    const svg = e.target.closest && e.target.closest('svg.chart');
    if (!svg || !chartPts.length) return;
    const last = chartPts[chartPts.length - 1];
    const c = svg.querySelector('.cur');
    c.setAttribute('cx', last.x);
    c.setAttribute('cy', last.y);
    svg.querySelector('.cur-line').setAttribute('visibility', 'hidden');
    svg.parentNode.querySelector('.tip').innerHTML = tipText(chartPts.length - 1, true);
  }

  /* ---------------- عرض اللوحة ---------------- */
  function shouldShow() {
    if (dismissed || settings.panelMode === 'off') return false;
    if (settings.panelMode === 'quiet' && !state.open) return Boolean(state.result && NOTABLE.has(state.result.deal.verdict));
    return true;
  }

  /** أهم سبب واحد يطلع للمستخدم، والباقي تحت "ليش؟". */
  function mainReason(reasons) {
    return reasons.find((x) => x.level === 'bad') || reasons.find((x) => x.level === 'good') || reasons.find((x) => x.level === 'warn') || reasons[0];
  }

  function cheapest() {
    const c = state.compare;
    if (!c || !c.results) return null;
    return [...c.results]
      .filter((o) => (!o.currency || o.currency === state.product.currency) && o.price < state.product.price)
      // نفس الموديل أولاً، بعدين الأرخص
      .sort((a, b) => (b.sameModel ? 1 : 0) - (a.sameModel ? 1 : 0) || a.price - b.price)[0] || null;
  }

  /** عنوان المنتج الجديد: كم توفر وين، بدل "أول مرة نشوفه" */
  function newHeadline() {
    const c = state.compare;
    const best = cheapest();
    const offers = state.offers || [];
    const hasCard = offers.some((o) => o.kind === 'card');
    if (best) {
      const save = money(state.product.price - best.price);
      return { color: '#0a7d45', short: `وفّر ${save}`, title: `💰 وفّر ${esc(save)}`,
        sub: `${best.sameModel ? 'نفس المنتج' : 'منتج مشابه'} أرخص عند ${best.storeName}.` };
    }
    if (c === null && settings.compareEnabled !== false) {
      return { color: '#475569', short: 'ندوّر لك…', title: '🔎 ندوّر لك على أرخص سعر…', sub: '' };
    }
    if (c && c.searched && c.searched.length) {
      return { color: '#0f766e', short: 'ما فيه أرخص', title: '✓ ما لقينا أرخص منه',
        sub: `قارنّاه مع ${c.searched.join('، ')}${hasCard ? '، وفيه عرض بطاقة تحت.' : '.'}` };
    }
    if (hasCard) return { color: '#0f766e', short: 'عرض بطاقة', title: '💳 فيه عرض بطاقة على هالمنتج', sub: '' };
    const v = L.VERDICT_LABELS.insufficient;
    return { color: v.color, short: v.short, title: `${v.emoji} ${esc(v.text)}`, sub: v.line };
  }

  /** تاجر علي إكسبريس: الاسم والتقييم كما هو في الصفحة، بدون تخمين */
  function renderSeller() {
    const s = state.seller;
    if (!s || (!s.name && s.rating == null)) return '';
    const low = s.rating != null && s.rating < 90;
    const rate = s.rating != null ? ` · <b class="${low ? 'low' : 'ok'}">${s.rating}٪ تقييم إيجابي</b>` : '';
    return `<section class="seller">🏪 ${s.name ? esc(s.name) : 'التاجر'}${rate}${low ? '<p class="warn small">⚠️ تقييمه أقل من ٩٠٪، اقرأ التعليقات قبل تشتري.</p>' : ''}</section>`;
  }

  /** علي إكسبريس يحمّل قسم التاجر متأخر تحت الصفحة، فنحاول كم مرة */
  function watchSeller(p, n = 0) {
    if (p.store !== 'aliexpress' || state.product !== p) return;
    const s = L.aliSeller(document);
    if (s && (s.rating != null || n >= 4)) {
      state.seller = s;
      return render();
    }
    if (n < 12) setTimeout(() => watchSeller(p, n + 1), 1500);
    else if (s) { state.seller = s; render(); }
  }

  /** كان/صار ومن متى، أو تنويه قصير */
  function extraHtml(x) {
    if (!x) return '';
    if (x.drop) return `<div class="drop"><s>${esc(x.drop.from)}</s> ← <b>${esc(x.drop.to)}</b> <span>${esc(x.drop.since)}</span></div>`;
    return `<p class="note">${esc(L.glueNums(x.note))}</p>`;
  }

  let pillShown = false;
  function render() {
    if (!state.product) return;
    if (!shouldShow()) return unmount();
    if (!shadow) return mount().then(render);
    const root = shadow.querySelector('.root');
    root.setAttribute('data-theme', settings.theme || 'auto');
    // حجم الخط اللي اختاره المستخدم (والطول نقسمه على نفس النسبة عشان اللوحة ما تطلع برا الشاشة)
    const z = (L.CONFIG.textSizes || {})[settings.textSize || 'md'] || 1;
    root.style.zoom = z;
    root.style.setProperty('--z', z);
    const { product: p, result: r } = state;
    const v = r ? L.VERDICT_LABELS[r.deal.verdict] : { text: 'لحظة…', short: '…', emoji: '', color: '#5f6368' };
    const isNew = r && r.deal.verdict === 'insufficient';
    const nh = isNew ? newHeadline() : null;
    // الزر الصغير: إذا لقينا أرخص للمنتج اللي نتابعه، نقوله بدل "نتابعه"
    const early = r && r.deal.verdict === 'tracking' && cheapest();
    const pillText = nh ? nh.short : early ? `وفّر ${money(state.product.price - early.price)}` : v.short;
    const pillColor = nh ? nh.color : early ? '#0a7d45' : v.color;

    if (!state.open) {
      const pillEmoji = nh ? (nh.title.match(/^\S+/) || [''])[0] : early ? '💰' : v.emoji;
      // الحركة مرة وحدة بس أول ما يطلع الحكم، عشان ينتبه له وما يزعج بعدها.
      // على .root لأنه ما يتبدّل مع كل رسم، فالحركة ما تنقطع
      root.style.setProperty('--v', pillColor);
      if (r && !pillShown) {
        pillShown = true;
        root.classList.add('fresh');
        setTimeout(() => root.classList.remove('fresh'), 3500);
      }
      root.innerHTML = `<div class="pill-wrap">
        <button class="pill" data-act="open" aria-label="افتح لقطة: ${esc(v.text)}">
          <span class="logo">لقطة</span><span class="sep"></span><span class="pv">${pillEmoji ? `${pillEmoji} ` : ''}${esc(pillText)}</span></button>
        <button class="pill-x" data-act="dismiss" aria-label="إخفاء في هذه الصفحة" title="إخفاء في هذه الصفحة">×</button></div>`;
      return;
    }

    const stats = r && r.deal.stats;
    const watch = r && r.item.watch;
    const theme = settings.theme || 'auto';
    // التفاصيل والأرقام مخفية تحت "ليش؟"، والأهم أول
    const main = r && mainReason(r.deal.reasons);
    const reasons = r ? [main, ...r.deal.reasons.filter((x) => x !== main)].filter(Boolean) : [];
    const revWarn = r && r.reviews.flags.find((f) => f.level === 'bad' || f.level === 'warn');
    const best = cheapest();
    const coupons = state.coupons || [];

    // الرسم والأرقام يطلعون بس من قراءتين وأكثر، عشان أول زيارة تكون اللوحة أنحف
    const history = r && r.item.points.length >= 2
      ? `<section>${chart(r.item.points)}${stats ? `<div class="nums"><span>أرخص <b>${money(stats.min)}</b></span><span>المعتاد <b>${money(stats.median)}</b></span><span>أغلى <b>${money(stats.max)}</b></span></div>` : ''}</section>`
      : '';

    root.innerHTML = `<div class="panel" role="dialog" aria-label="لقطة">
      <div class="head"><span class="logo">لقطة</span>
        <span><button data-act="theme" aria-label="تغيير المظهر" title="المظهر">${THEME_ICON[theme]}</button>
        <button data-act="close" aria-label="تصغير">−</button></span></div>

      ${isNew ? `<section class="hero" style="--v:${nh.color}">
        <div class="verdict">${nh.title}</div>${nh.sub ? `<p class="why">${esc(nh.sub)}</p>` : ''}
      </section>
      ${((x) => (x ? `<section>${x}</section>` : ''))(renderCompare(best, true))}
      ${renderOffers()}
      ${coupons.length ? `<section>${coupons.map(renderCoupon).join('')}</section>` : ''}
      <section class="newnote"><p class="muted small">🆕 أول مرة نشوفه، وسجّلنا سعره اليوم. مع الوقت نقولك إذا خصمه حقيقي.</p>${extraHtml(L.verdictExtra(r.deal, p.currency))}</section>
      ${renderDeadline(r)}
      ${history}` : `
      <section class="hero" style="--v:${v.color}">
        <div class="verdict">${v.emoji} ${esc(v.text)}</div>
        ${r ? `<p class="why">${esc(v.line)}</p>${extraHtml(L.verdictExtra(r.deal, p.currency))}` : '<span class="spinner"></span>'}
        ${reasons.length ? `<details><summary>ليش؟</summary><ul class="reasons">${reasons.map((x) => `<li class="${x.level}">${esc(x.text)}</li>`).join('')}</ul></details>` : ''}
      </section>

      ${renderDeadline(r)}

      ${history}

      <section>${renderCompare(best)}</section>

      ${renderOffers()}

      ${coupons.length ? `<section>${coupons.map(renderCoupon).join('')}</section>` : ''}`}

      ${renderSeller()}

      ${revWarn ? `<section class="rev">⭐ ${esc(revWarn.text)}</section>` : ''}

      <section class="actions">
        ${watch ? `<span class="watching">🔔 نراقب السعر، ونعلمك إذا نزل</span><button class="link" data-act="unwatch">إلغاء</button>` : `<button class="btn wide" data-act="watch">🔔 نبّهني إذا نزل السعر</button>`}
      </section>

      <div class="foot">🔒 بياناتك في جهازك · <a href="${esc(reportUrl())}" target="_blank" rel="noopener">الحكم غلط؟</a></div>
    </div>`;
  }

  function reportUrl() {
    const p = state.product;
    const r = state.result;
    const title = `حكم غلط: ${p.storeName} ${p.id}`;
    const body = `الرابط: ${p.url}\nحكم لقطة: ${r ? L.VERDICT_LABELS[r.deal.verdict].text : '-'}\nالسعر: ${p.price}\n\nوش الصح برأيك؟\n`;
    return `${L.CONFIG.issuesUrl}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  }

  // العدد بالعربي: 1 ساعة، 2 ساعتين، 3-10 ساعات، 11+ ساعة
  const arCount = (n, one, two, few) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${one}`);

  /** عروض البطاقات وكوبونات المتجر المكتوبة في الصفحة نفسها */
  function renderOffers() {
    const offers = state.offers || [];
    if (!offers.length) return '';
    const row = (o) => `<div class="offer">${o.kind === 'card' ? '💳' : '🏷️'} <span dir="auto">${esc(o.text)}</span></div>`;
    const cards = offers.filter((o) => o.kind === 'card');
    const store = offers.filter((o) => o.kind !== 'card');
    // إخلاء مسؤولية: إحنا ننقل المكتوب في الصفحة بس، والشروط عند البنك أو المتجر
    return `<section class="offers">
      ${cards.length ? `${cards.map(row).join('')}<p class="muted small">عروض البنوك غالباً لها حد أقصى للخصم، وممكن تستثني منتجات (مثل أبل). تأكد من شروط البنك قبل الدفع.</p>` : ''}
      ${store.length ? `${store.map(row).join('')}<p class="muted small">مكتوبة في صفحة المتجر. تأكد من الشروط قبل الدفع.</p>` : ''}</section>`;
  }

  function daysAgo(dateStr) {
    const d = Math.floor((Date.now() - Date.parse(dateStr)) / 864e5);
    return d <= 0 ? 'اليوم' : d === 1 ? 'أمس' : d === 2 ? 'قبل يومين' : `قبل ${d} ${d <= 10 ? 'أيام' : 'يوم'}`;
  }

  function renderCoupon(c) {
    const meta = [
      c.min_order ? `للطلبات فوق ${money(c.min_order)}` : '',
      c.expires ? `ينتهي ${esc(c.expires)}` : '',
      c.verified_at ? `جرّبناه ${daysAgo(c.verified_at)}` : '',
    ].filter(Boolean).join(' · ');
    return `<div class="coupon">
      <span>🎟️ <code>${esc(c.code)}</code> ${esc(c.title_ar || '')}${c.affiliate ? ' <span title="كود عمولة: تاخذ نفس الخصم، ولقطة تاخذ عمولة صغيرة من المتجر">🔗</span>' : ''}
        ${meta ? `<br><small class="muted">${meta}</small>` : ''}</span>
      <button class="btn small" data-act="copy" data-code="${esc(c.code)}">نسخ</button></div>`;
  }

  function timeLeft(ms) {
    const min = Math.max(1, Math.round(ms / 60e3));
    if (min < 60) return arCount(min, 'دقيقة', 'دقيقتين', 'دقايق');
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (h < 48) return arCount(h, 'ساعة', 'ساعتين', 'ساعات') + (m ? ` و${arCount(m, 'دقيقة', 'دقيقتين', 'دقايق')}` : '');
    return arCount(Math.round(h / 24), 'يوم', 'يومين', 'أيام');
  }

  function renderDeadline(r) {
    const d = state.deadline;
    if (!d || !d.endsAt) return '';
    const lines = [];
    if (d.resets) lines.push(`<p class="warn small">⚠️ شفنا عداد هالعرض يخلص ويرجع يتجدد${d.resets > 1 ? ` (${d.resets} مرات)` : ''}. غالباً الاستعجال وهمي.</p>`);
    const btn = d.remind
      ? `<span class="watching">⏰ بنذكّرك قبل ما يخلص</span><button class="link" data-act="uncountdown">إلغاء</button>`
      : `<button class="btn wide ghost" data-act="countdown">⏰ ذكّرني قبل ما يخلص العرض</button>`;
    return `<section class="deadline">
      <div class="dl">⏳ العرض يخلص بعد <b>${esc(timeLeft(d.endsAt - Date.now()))}</b></div>
      ${lines.join('')}
      ${state.needNotify ? `<p class="muted small">فعّل التنبيهات أول: اضغط أيقونة لقطة ← ⚙︎ ← التنبيهات.</p>` : ''}
      <div class="actions">${btn}</div></section>`;
  }

  /** روابط بحث في المتاجر الموثوقة: تشتغل دايماً حتى لو المقارنة التلقائية فشلت. */
  function searchLinks() {
    const q = L.searchQueryFromTitle(state.product.title);
    const links = TRUSTED.filter((id) => id !== state.product.store && L.STORES[id])
      .map((id) => `<button class="link" data-act="search" data-store="${id}" data-url="${esc(L.STORES[id].searchUrl(q))}">${esc(L.STORES[id].name)}</button>`)
      .join(' · ');
    return `<p class="muted small search">🔎 دوّر عليه بنفسك: ${links}</p>`;
  }

  function renderCompare(best, compact) {
    const c = state.compare;
    if (c === null) return compact ? '' : `<p class="muted"><span class="spinner"></span> ندوّر عليه في متاجر ثانية…</p>`;
    if (c.disabled) return '';
    if (c.limited) return `<p class="muted small">قارنّا كثير هالساعة، فوقّفنا المقارنة التلقائية شوي عشان المتاجر ما تحظرك.</p>${searchLinks()}`;
    const failed = c.failed && c.failed.length ? `<p class="muted small">ما قدرنا نقرأ ${esc(c.failed.join('، '))} هالمرة.</p>` : '';
    if (!best) {
      if (!c.searched || !c.searched.length) {
        return `<p class="muted">ما قدرنا نقارن مع المتاجر الثانية الحين. <button class="link" data-act="retry">جرّب مرة ثانية</button></p>${searchLinks()}`;
      }
      return `${compact ? '' : `<p class="muted">✓ ما لقينا أرخص منه في ${esc(c.searched.join('، '))}.</p>`}${failed}${searchLinks()}`;
    }
    const save = state.product.price - best.price;
    return `<div class="best">
      <div class="t"><b>${compact ? '' : 'أرخص عند '}${esc(best.storeName)}: ${money(best.price)}</b>
        <div class="muted" dir="auto" title="${esc(best.title)}">${compact ? '' : `توفّر ${money(save)} · `}${esc(best.title)}</div></div>
      <button class="btn" data-act="go" data-url="${esc(best.url)}" data-store="${esc(best.store)}"
        title="${best.affiliate ? 'رابط عمولة يدعم لقطة، وما يغيّر السعر عليك' : 'رابط مباشر'}">روح له${best.affiliate ? ' 🔗' : ''}</button>
    </div><p class="muted small">${best.sameModel ? '✓ نفس رقم الموديل' : 'منتج مشابه، تأكد إنه نفس الموديل قبل لا تشتري.'}</p>${failed}${searchLinks()}`;
  }

  /* ---------------- التفاعل ---------------- */
  async function onClick(e) {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.getAttribute('data-act');
    if (act === 'open') {
      state.open = true;
      render();
      loadExtras(); // المقارنة والكوبونات لا تعمل إلا عند فتح اللوحة
      if (!state.deadline || !state.deadline.endsAt) checkDeadline();
    } else if (act === 'close') {
      state.open = false;
      render();
    } else if (act === 'dismiss') {
      dismissed = true;
      unmount();
    } else if (act === 'theme') {
      settings.theme = THEME_NEXT[settings.theme || 'auto'];
      send('settings:set', { settings: { theme: settings.theme } });
      render();
    } else if (act === 'watch') {
      const item = await send('watch:set', { key: state.product.key, target: null });
      if (item && state.result) state.result.item = item;
      render();
    } else if (act === 'unwatch') {
      const item = await send('watch:remove', { key: state.product.key });
      if (item && state.result) state.result.item = item;
      render();
    } else if (act === 'retry') {
      state.compare = null;
      extrasFor = null;
      pillShown = false;
      render();
      loadExtras();
    } else if (act === 'countdown') {
      const info = await send('deadline:remind', { key: state.product.key });
      if (info && info.needPermission) state.needNotify = true;
      else if (info) {
        state.deadline = info;
        state.needNotify = false;
      }
      render();
    } else if (act === 'uncountdown') {
      const info = await send('deadline:cancel', { key: state.product.key });
      if (info) state.deadline = info;
      render();
    } else if (act === 'search') {
      // رابط بحث عادي بدون عمولة
      send('outbound:open', { url: el.getAttribute('data-url'), store: el.getAttribute('data-store'), plain: true });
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
        const b = cheapest();
        send('tab:compare', { best: b ? { storeName: b.storeName, price: b.price, url: b.url, store: b.store, sameModel: b.sameModel } : null, searched: state.compare.searched || [] });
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
  let retryTimer = null;

  async function detect() {
    const url = location.href;
    if (url !== lastUrl) {
      lastUrl = url;
      attempt = 0;
      dismissed = false;
      state = { open: false, product: null, result: null, compare: null, coupons: null };
      extrasFor = null;
      clearTimeout(retryTimer);
    }
    if (state.product) return;
    const builtin = L.storeForUrl(url);
    if (builtin && !L.productIdFromUrl(url)) return unmount();
    const p = L.extractProduct(document, url, { generic: true });
    if (!p || !p.ok) {
      // الأسعار في بعض المواقع تظهر بعد تحميل JavaScript — نعيد المحاولة لفترة محدودة
      if (p !== null && attempt++ < 12) retryTimer = setTimeout(detect, 700 + attempt * 150);
      return;
    }
    // الأرقام نكتبها زي ما يكتبها المتجر: 100 أو ١٠٠
    p.digits = L.detectDigits((document.body && document.body.innerText || '').slice(0, 30000)) || 'latn';
    L.digits = p.digits;
    state.product = p;
    render();
    const result = await send('product:seen', { product: p });
    if (state.product !== p || !result) return;
    state.result = result;
    settings = { ...settings, ...(result.settings || {}) };
    L.displayCurrency = settings.displayCurrency;
    render();
    checkDeadline();
    watchSeller(p);
    // منتج جديد ما عندنا له تاريخ: الفايدة الفورية هي "وين أرخص"، فنقارن بدون ما ينتظر ضغطة
    if (result.deal.verdict === 'insufficient' || result.deal.verdict === 'tracking') loadExtras();
  }

  /** إذا الصفحة فيها عداد للعرض، نسجّله ونعرضه. */
  async function checkDeadline() {
    const p = state.product;
    if (!p) return;
    const endsAt = L.dealEndsAt(document);
    state.offers = L.pageOffers(document);
    send('tab:offers', { offers: state.offers });
    const info = await send('deadline:seen', { key: p.key, endsAt });
    if (state.product !== p) return;
    state.deadline = info;
    render();
  }

  // المحمّل (loader.js) يستدعي هذه الدالة عند تغيّر الرابط
  L.onUrlChange = detect;
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.settings && changes.settings.newValue) {
      const curChanged = (changes.settings.newValue.displayCurrency || 'auto') !== (settings.displayCurrency || 'auto');
      settings = { ...settings, ...changes.settings.newValue };
      L.displayCurrency = settings.displayCurrency;
      // تغيّرت العملة: نعيد التحليل عشان الأرقام داخل الأسباب تتحوّل بعد
      if (curChanged && state.product) {
        const p = state.product;
        render();
        send('product:seen', { product: p }).then((r) => {
          if (r && state.product === p) {
            state.result = r;
            render();
          }
        });
      } else if (state.product) render();
    }
  });
  send('settings:get').then((s) => {
    if (s) settings = s;
    L.displayCurrency = settings.displayCurrency;
    detect();
  });
})();

/*
 * لقطة — تقويم مواسم التخفيضات في السعودية والخليج.
 * المواسم الهجرية (رمضان، العيدين) تُحسب بتقويم أم القرى عبر Intl
 * فلا نحتاج تحديث التواريخ يدوياً كل سنة.
 */
(function (root) {
  const L = (root.Laqta = root.Laqta || {});
  const DAY = 24 * 60 * 60 * 1000;

  let hijriFmt = null;
  function hijri(date) {
    try {
      hijriFmt =
        hijriFmt ||
        new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric', timeZone: 'Asia/Riyadh' });
      const parts = hijriFmt.formatToParts(date);
      return {
        month: Number(parts.find((p) => p.type === 'month').value),
        day: Number(parts.find((p) => p.type === 'day').value),
      };
    } catch (_) {
      return null; // متصفح بدون دعم التقويم الهجري
    }
  }

  /** أول يوم (من اليوم وحتى horizon يوماً) يحقق الشرط الهجري. */
  function nextHijri(now, predicate, horizon = 400) {
    for (let i = 0; i <= horizon; i++) {
      const d = new Date(now.getTime() + i * DAY);
      const h = hijri(d);
      if (h && predicate(h)) return d;
    }
    return null;
  }

  function utcDate(y, m, d) {
    return new Date(Date.UTC(y, m, d, 12));
  }

  /** الجمعة السوداء/البيضاء: اليوم التالي لرابع خميس في نوفمبر. */
  function blackFriday(year) {
    const nov1 = utcDate(year, 10, 1);
    const firstThu = 1 + ((4 - nov1.getUTCDay() + 7) % 7);
    return utcDate(year, 10, firstThu + 21 + 1);
  }

  function nextFixed(now, month, day) {
    let d = utcDate(now.getUTCFullYear(), month, day);
    if (d.getTime() + 3 * DAY < now.getTime()) d = utcDate(now.getUTCFullYear() + 1, month, day);
    return d;
  }

  /** قائمة المواسم القادمة مع تاريخ البداية ومدة الموسم بالأيام. */
  function upcomingSeasons(now = new Date()) {
    const list = [];
    let bf = blackFriday(now.getUTCFullYear());
    if (bf.getTime() + 10 * DAY < now.getTime()) bf = blackFriday(now.getUTCFullYear() + 1);
    list.push({ id: 'white_friday', name: 'الجمعة البيضاء / الصفراء', start: new Date(bf.getTime() - 7 * DAY), days: 11 });
    list.push({ id: '11_11', name: 'عروض 11.11 (علي إكسبريس)', start: nextFixed(now, 10, 11), days: 2 });
    list.push({ id: 'founding_day', name: 'يوم التأسيس', start: nextFixed(now, 1, 22), days: 3 });
    list.push({ id: 'national_day', name: 'اليوم الوطني', start: nextFixed(now, 8, 20), days: 6 });

    const ramadan = nextHijri(now, (h) => h.month === 9 && h.day === 1) || nextHijri(now, (h) => h.month === 9);
    if (ramadan) list.push({ id: 'ramadan', name: 'رمضان', start: ramadan, days: 30 });
    const adha = nextHijri(now, (h) => h.month === 12 && h.day === 1);
    if (adha) list.push({ id: 'eid_adha', name: 'عيد الأضحى', start: adha, days: 13 });

    // إذا كنا داخل رمضان الآن، نضيفه كموسم جارٍ
    const h = hijri(now);
    if (h && h.month === 9) list.push({ id: 'ramadan', name: 'رمضان', start: new Date(now.getTime() - (h.day - 1) * DAY), days: 30 });

    return list.sort((a, b) => a.start - b.start);
  }

  /**
   * حالة الموسم الآن: داخل موسم؟ قبل موسم بأيام قليلة (فترة يكثر فيها رفع الأسعار)؟
   * @returns {{inSeason: object|null, preSeason: object|null, daysToNext: number|null, next: object|null}}
   */
  function seasonContext(now = new Date(), preWindowDays = 30) {
    const seasons = upcomingSeasons(now);
    let inSeason = null;
    let preSeason = null;
    let next = null;
    for (const s of seasons) {
      const startMs = s.start.getTime();
      const endMs = startMs + s.days * DAY;
      if (now.getTime() >= startMs && now.getTime() <= endMs) inSeason = inSeason || s;
      else if (startMs > now.getTime()) {
        next = next || s;
        if (startMs - now.getTime() <= preWindowDays * DAY) preSeason = preSeason || s;
      }
    }
    const daysToNext = next ? Math.ceil((next.start.getTime() - now.getTime()) / DAY) : null;
    return { inSeason, preSeason, next, daysToNext };
  }

  Object.assign(L, { upcomingSeasons, seasonContext, blackFriday });
  if (typeof module !== 'undefined' && module.exports) module.exports = L;
})(typeof globalThis !== 'undefined' ? globalThis : self);

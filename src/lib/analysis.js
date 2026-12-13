/*
 * لقطة — محرك كشف الخصومات الوهمية وتحليل التقييمات.
 * قواعد شفافة وقابلة للاختبار (بدون ذكاء اصطناعي) — كل حكم يأتي مع أسبابه.
 */
(function (root) {
  const L = (root.Laqta = root.Laqta || {});
  const DAY = 24 * 60 * 60 * 1000;
  const median = (a) => L.median(a);
  // تنسيق الأرقام داخل النصوص: بدون كسور للأسعار الكبيرة
  // إذا المستخدم اختار عملة غير عملة المتجر، نحوّل ونكتب الرمز عشان ما يلتبس
  let CUR = 'SAR';
  // الأرقام داخل الأسباب بنفس شكل باقي اللوحة (أرقام عربية + العملة)
  const n = (v) => (v == null ? '—' : L.formatMoney(v, CUR));
  // نلصق الرقم بالكلمة اللي قبله عشان ما ينزل لحاله في سطر جديد
  // و"ر.س." قبل نقطة أو فاصلة نشيل نقطتها عشان ما تطلع "ر.س.."
  const glue = (t) => t.replace(/ (?=[\u200f\u200e]?[0-9\u0660-\u0669$])/g, '\u00a0').replace(/ر\.س\.(\u200f?)(?=[.،])/g, 'ر.س$1');

  /**
   * إحصائيات السعر خلال نافذة زمنية.
   * @param {{t:number,p:number}[]} points
   */
  function priceStats(points, now = Date.now(), windowDays = 90) {
    const pts = (points || []).filter((x) => x && x.p > 0 && now - x.t <= windowDays * DAY).sort((a, b) => a.t - b.t);
    if (!pts.length) return null;
    const prices = pts.map((x) => x.p);
    return {
      count: pts.length,
      min: Math.min(...prices),
      max: Math.max(...prices),
      median: median(prices),
      first: pts[0],
      last: pts[pts.length - 1],
      coverageDays: (pts[pts.length - 1].t - pts[0].t) / DAY,
      points: pts,
    };
  }

  /**
   * يحكم على الخصم الحالي.
   * @param {object} p
   * @param {number} p.current  السعر الحالي
   * @param {number|null} p.was السعر "قبل الخصم" الذي يعرضه المتجر
   * @param {{t:number,p:number}[]} p.history سجل الأسعار المرصود
   * @param {string} p.store amazon|noon|aliexpress
   * @param {Date} [p.now]
   */
  function analyzeDeal({ current, was = null, history = [], store = '', currency = 'SAR', digits, now = new Date() }) {
    CUR = currency || 'SAR';
    if (digits) L.digits = digits;
    const nowMs = now.getTime();
    const reasons = []; // {level: good|warn|bad|info, text}
    let score = 50;

    const claimedPct = was && current && was > current ? Math.round((1 - current / was) * 100) : 0;
    const stats = priceStats(history, nowMs, 120);
    const enoughHistory = stats && stats.count >= 3 && stats.coverageDays >= 7;
    const season = L.seasonContext ? L.seasonContext(now) : {};

    // 1) نسبة الخصم المعلنة
    if (claimedPct > 0) {
      const inflatedThreshold = store === 'aliexpress' ? 55 : 70;
      if (claimedPct >= inflatedThreshold) {
        score -= 15;
        reasons.push({
          level: 'warn',
          text:
            store === 'aliexpress'
              ? `خصم ${claimedPct}% في علي إكسبريس غالباً محسوب من سعر مرفوع. لا تصدق النسبة، شوف السعر نفسه.`
              : `خصم ${claimedPct}% كبير مرة. غالباً "السعر قبل الخصم" مضخّم.`,
        });
      }
    }

    let inflated = false;
    let misleadingWas = false;
    let realPct = null;
    if (enoughHistory) {
      const { min, max, median: med } = stats;

      // أ) رفع السعر ثم "تخفيضه" (أشهر حيلة قبل المواسم)
      const pts = stats.points;
      const recent = pts.filter((x) => nowMs - x.t <= 45 * DAY);
      const older = pts.filter((x) => nowMs - x.t > 45 * DAY);
      const baseline = older.length >= 2 ? median(older.map((x) => x.p)) : null;
      const recentPeak = recent.length ? Math.max(...recent.map((x) => x.p)) : null;
      if (baseline && recentPeak && recentPeak >= baseline * 1.1 && current >= baseline * 0.97) {
        inflated = true;
        score -= 30;
        reasons.push({
          level: 'bad',
          text: `رفعوا السعر لـ ${n(recentPeak)} قبل كم أسبوع، وبعدين "خفّضوه" لـ ${n(current)}. وقبلها كان حوالي ${n(baseline)}.`,
        });
      }

      // ب) مقارنة بأقل سعر وبالمعتاد
      if (inflated) {
        // لا نكافئ "أقل سعر" إذا كان مجرد رجوع للسعر الطبيعي
      } else if (current <= min * 1.01) {
        score += 25;
        reasons.push({ level: 'good', text: `أرخص سعر شفناه له من ${Math.round(stats.coverageDays)} يوم.` });
      } else if (current <= med * 0.95) {
        score += 12;
        reasons.push({ level: 'good', text: `أرخص من سعره المعتاد (${n(med)}) بـ ${Math.round((1 - current / med) * 100)}%.` });
      } else if (current > med * 1.03) {
        score -= 15;
        reasons.push({ level: 'bad', text: `أغلى من سعره المعتاد (${n(med)}). نزل قبل لـ ${n(min)}، انتظر شوي.` });
      } else {
        reasons.push({ level: 'info', text: `قريب من سعره المعتاد (${n(med)}). أرخص سعر شفناه ${n(min)}.` });
      }

      // ج) "السعر قبل الخصم" لم يُشاهد فعلياً
      if (was && stats.coverageDays >= 14 && max < was * 0.95) {
        realPct = Math.max(0, Math.round((1 - current / max) * 100));
        misleadingWas = realPct < 15;
        score -= 20;
        reasons.push({
          level: 'bad',
          text: `"السعر قبل الخصم" (${n(was)}) ما شفناه أبداً. أعلى سعر فعلي كان ${n(max)}، يعني الخصم الحقيقي ${realPct}% بس مو ${claimedPct}%.`,
        });
      }
    } else {
      reasons.push({
        level: 'info',
        text:
          !stats || stats.count <= 1
            ? 'أول مرة نشوف هذا المنتج، فما نقدر نحكم على سعره للحين. اضغط 🔔 ونراقب سعره لك، وبنقولك إذا نزل.'
            : `سجّلنا سعره ${stats.count === 2 ? 'مرتين' : stats.count <= 10 ? `${stats.count} مرات` : `${stats.count} مرة`} بس. كل ما زرته أو راقبته، صار الحكم أدق.`,
      });
    }

    // 5) سياق الموسم
    if (season.preSeason) {
      reasons.push({
        level: 'warn',
        text: `باقي ${Math.ceil((season.preSeason.start - now) / DAY)} يوم على ${season.preSeason.name}. بعض المتاجر ترفع أسعارها قبل الموسم.`,
      });
      if (!enoughHistory) score -= 5;
    } else if (season.inSeason) {
      reasons.push({ level: 'info', text: `حنا في ${season.inSeason.name}. قارن بسعر ما قبل الموسم، مو بنسبة الخصم.` });
    }

    score = Math.max(0, Math.min(100, score));
    let verdict;
    const calm = !reasons.some((r) => r.level === 'warn' || r.level === 'bad');
    // قراءتين أو أكثر على يوم أو أكثر: مو "أول مرة"، بس للحين ما يكفي لحكم كامل
    if (!enoughHistory && calm && stats && stats.count >= 2 && stats.coverageDays >= 1) verdict = 'tracking';
    else if (!enoughHistory && calm) verdict = 'insufficient';
    else if (inflated || (reasons.some((r) => r.level === 'bad') && score < 35)) verdict = 'fake';
    else if (misleadingWas) verdict = 'suspicious';
    else if (score >= 70) verdict = 'great';
    else if (score >= 55) verdict = 'good';
    else if (score < 40) verdict = 'suspicious';
    else verdict = 'normal';

    // متى نزل للسعر الحالي؟ نرجع في السجل لين نلقى سعر أعلى منه بوضوح
    let drop = null;
    if (stats) {
      const pts = stats.points;
      let i = pts.length;
      while (i > 0 && pts[i - 1].p <= current * 1.01) i--;
      if (i > 0 && i < pts.length && pts[i - 1].p > current * 1.02) drop = { from: pts[i - 1].p, to: current, since: pts[i].t };
    }
    const facts = stats ? { median: stats.median, min: stats.min, max: stats.max, claimedPct, realPct, drop, was } : { claimedPct, realPct, drop, was };
    for (const r of reasons) r.text = glue(r.text);
    return { verdict, score, claimedPct, stats, reasons, facts };
  }

  /** "من يوم الثلاثاء ٢ ديسمبر" / "من اليوم" / "من أمس" */
  function sinceText(t, now = Date.now()) {
    const day = (x) => new Date(x).toDateString();
    if (day(t) === day(now)) return 'من اليوم';
    if (day(t) === day(now - DAY)) return 'من أمس';
    const d = L.formatDate(t, { weekday: 'long', day: 'numeric', month: 'long' });
    return `من يوم ${d.replace('،', '')}`;
  }

  /**
   * اللي يطلع تحت الحكم: للسعر الزين "كان/صار ومن متى"، وللسعر العادي والخصم المبالغ فيه تنويه قصير.
   * @returns {{drop?:{from:string,to:string,since:string}, note?:string}|null}
   */
  function verdictExtra(deal, currency = 'SAR', now = Date.now()) {
    if (!deal) return null;
    const f = deal.facts || {};
    const m = (v) => L.formatMoney(v, currency);
    // داخل الجملة: "٨٩٩ ريال" أسهل من "٨٩٩ ر.س.،"
    const mt = (v) => m(v).replace(/ر\.س\./, 'ريال');
    if ((deal.verdict === 'good' || deal.verdict === 'great') && f.drop)
      return { drop: { from: m(f.drop.from), to: m(f.drop.to), since: sinceText(f.drop.since, now) } };
    if (deal.verdict === 'normal') {
      const cur = f.drop ? f.drop.to : deal.stats && deal.stats.last && deal.stats.last.p;
      const lower = f.min && cur && f.min < cur * 0.98;
      return {
        note: lower
          ? `تنويه: ينباع عادةً بحوالي ${mt(f.median)}، ونزل قبل لـ ${mt(f.min)}، فإذا مو مستعجل اضغط 🔔 ونقولك إذا نزل.`
          : 'تنويه: هذا سعره من فترة. إذا مو مستعجل، اضغط 🔔 ونقولك إذا نزل.',
      };
    }
    // نتابعه من كم يوم: نقول اللي شفناه بالأرقام، بدون حكم
    if (deal.verdict === 'tracking' && deal.stats) {
      const st = deal.stats;
      const d = Math.max(1, Math.round(st.coverageDays));
      const days = d === 1 ? 'يوم' : d === 2 ? 'يومين' : d <= 10 ? `${d} أيام` : `${d} يوم`;
      const cur = st.last.p;
      let note;
      if (st.max > st.min * 1.01) {
        const where = cur <= st.min * 1.01 ? 'الحين على أرخص سعر شفناه' : cur >= st.max * 0.99 ? 'الحين على أغلى سعر شفناه' : 'الحين بالنص';
        note = `من ${days} وسعره بين ${mt(st.min)} و${mt(st.max)}، و${where}.`;
      } else {
        note = `من ${days} وسعره ثابت على ${mt(st.min)}.`;
      }
      if (f.claimedPct > 0 && f.was && f.was > st.max * 1.05) note += ` المتجر يقول كان ${mt(f.was)}، وما شفناه بهالسعر.`;
      return { note };
    }
    // منتج جديد والمتجر كاتب خصم: نقوله بصدق إنا شفناه بس ما نقدر نتأكد للحين
    if (deal.verdict === 'insufficient' && f.claimedPct > 0 && f.was)
      return { note: `المتجر يقول خصم ${f.claimedPct}% (كان ${mt(f.was)})، بس ما نقدر نتأكد منه للحين.` };
    if (deal.verdict === 'suspicious') {
      if (f.realPct != null && f.claimedPct) return { note: `تنويه: الخصم الحقيقي ${f.realPct}% بس، مو ${f.claimedPct}% زي ما يقول المتجر.` };
      if (f.claimedPct) return { note: `تنويه: خصم ${f.claimedPct}% غالباً محسوب من سعر مرفوع. قارن السعر نفسه، مو النسبة.` };
      return { note: 'تنويه: السعر مو أرخص من المعتاد زي ما يبيّن. قارن قبل تشتري.' };
    }
    return null;
  }

  const VERDICT_LABELS = {
    // text: عنوان قصير · line: جملة وحدة بسيطة تكفي المستخدم بدون شرح
    great: { text: 'لقطة!', short: 'لقطة!', emoji: '👌', color: '#0a7d45', line: 'أرخص سعر شفناه له. وقت ممتاز تشتري.' },
    good: { text: 'سعر زين', short: 'سعر زين', emoji: '👍', color: '#2f8f4e', line: 'أرخص من سعره المعتاد.' },
    normal: { text: 'سعر عادي', short: 'عادي', emoji: '😐', color: '#8a6d00', line: 'سعره المعتاد، ما فيه خصم حقيقي.' },
    suspicious: { text: 'خصم مبالغ فيه', short: 'انتبه', emoji: '🤔', color: '#c25b00', line: 'فيه خصم، بس أقل من اللي مكتوب.' },
    fake: { text: 'خصم وهمي', short: 'خصم وهمي', emoji: '⚠️', color: '#b3261e', line: 'هذا سعره العادي، لا تستعجل.' },
    tracking: { text: 'نتابع سعره', short: 'نتابعه', emoji: '📈', color: '#475569', line: 'سجّلنا سعره كم مرة. بعد أسبوع نعطيك حكم كامل.' },
    insufficient: { text: 'منتج جديد', short: 'جديد', emoji: '👀', color: '#5f6368', line: 'أول مرة نشوفه. اضغط 🔔 ونقولك إذا نزل.' },
  };

  /* ------------------------- تحليل التقييمات ------------------------- */

  const COMPLAINT_PATTERNS = [
    ['تقليد / غير أصلي', /مقلد|تقليد|مو اصلي|مو أصلي|غير اصلي|غير أصلي|fake|counterfeit|replica|not original/i],
    ['لا يعمل / تالف', /لا يعمل|ما يشتغل|مايشتغل|ما تشتغل|ماتشتغل|خربان|خرب|تالف|مكسور|broken|stopped working|not working|defective|dead on arrival/i],
    ['غير مطابق للصور/الوصف', /غير مطابق|مو نفس|ليس كما|مختلف عن الصور?ة?|not as described|different from (the )?pictures?|not the same/i],
    ['مشاكل المقاس', /المقاس صغير|المقاس كبير|مقاس غلط|too small|too big|size is wrong|runs small|runs large/i],
    ['تأخر أو مشاكل الشحن', /تأخر|متأخر|ما وصل|لم يصل|late delivery|never arrived|shipping took/i],
    ['جودة رديئة', /رديء|رديئة|سيء|سيئة|خامة ضعيفة|poor quality|cheap quality|bad quality|flimsy/i],
  ];

  const GENERIC_SHORT = /^(good|nice|great|ok|okay|excellent|perfect|very good|love it|ممتاز|ممتازة|حلو|حلوة|رائع|رائعة|جيد|جميل|جميلة|تمام|كويس|👍|❤️|\s)+[.!]*$/i;

  /**
   * @param {object} r
   * @param {number|null} r.rating متوسط التقييم من 5
   * @param {number|null} r.count عدد التقييمات
   * @param {number[]|null} r.histogram نسب النجوم [5★,4★,3★,2★,1★] كنسب مئوية
   * @param {string[]} r.texts نصوص المراجعات الظاهرة في الصفحة
   */
  function analyzeReviews({ rating = null, count = null, histogram = null, texts = [] }) {
    const flags = [];
    let trust = 70;

    if (rating == null || !count) {
      return { trust: null, flags: [{ level: 'info', text: 'ما فيه تقييمات كافية.' }], complaints: [] };
    }

    if (count < 15 && rating >= 4.7) {
      trust -= 20;
      flags.push({ level: 'warn', text: `تقييم ${rating} من ${count} مراجعات بس. عدد قليل وسهل يتزوّر.` });
    } else if (count >= 500) {
      trust += 10;
      flags.push({ level: 'good', text: `${count} تقييم، عدد كبير ويعتمد عليه.` });
    }

    if (histogram && histogram.length === 5) {
      const [s5, s4, s3, s2, s1] = histogram;
      if (s5 >= 75 && s1 >= 10 && s2 + s3 + s4 <= 15) {
        trust -= 20;
        flags.push({
          level: 'warn',
          text: `${s5}% خمس نجوم و${s1}% نجمة وحدة والباقي قليل. هذا النمط يتكرر مع التقييمات المدفوعة أو الجودة اللي تختلف من قطعة لقطعة.`,
        });
      }
      if (s1 + s2 >= 25) {
        trust -= 10;
        flags.push({ level: 'bad', text: `${s1 + s2}% من المشترين عطوه نجمة أو نجمتين.` });
      }
    }

    const clean = texts.map((t) => L.normalizeDigits(t).trim()).filter(Boolean);
    if (clean.length >= 5) {
      const generic = clean.filter((t) => t.length < 25 && GENERIC_SHORT.test(t)).length;
      if (generic / clean.length >= 0.4) {
        trust -= 10;
        flags.push({ level: 'warn', text: `${generic} من ${clean.length} مراجعات مجرد "ممتاز" أو "good" بدون تفاصيل.` });
      }
      const seen = new Map();
      let dupes = 0;
      for (const t of clean) {
        const key = t.toLowerCase().replace(/\s+/g, ' ').slice(0, 80);
        if (key.length < 15) continue;
        if (seen.has(key)) dupes++;
        seen.set(key, true);
      }
      if (dupes >= 1) {
        trust -= dupes >= 2 ? 15 : 10;
        flags.push({
          level: dupes >= 2 ? 'bad' : 'warn',
          text: `لقينا ${dupes === 1 ? 'مراجعتين بنفس النص' : `${dupes + 1} مراجعات بنفس النص`}. غالباً تقييمات مزيفة.`,
        });
      }
    }

    const complaints = [];
    for (const [label, re] of COMPLAINT_PATTERNS) {
      const n = clean.filter((t) => re.test(t)).length;
      if (n) complaints.push({ label, count: n });
    }
    complaints.sort((a, b) => b.count - a.count);
    if (complaints.length && complaints[0].count >= 2) {
      trust -= 5 * Math.min(3, complaints[0].count);
      flags.push({ level: 'warn', text: `فيه ناس يشتكون: ${complaints[0].label} (${complaints[0].count} مرات).` });
    }

    if (!flags.length) flags.push({ level: 'good', text: 'التقييمات تبان طبيعية.' });
    return { trust: Math.max(0, Math.min(100, trust)), flags, complaints };
  }

  Object.assign(L, { priceStats, analyzeDeal, analyzeReviews, verdictExtra, sinceText, VERDICT_LABELS });
  if (typeof module !== 'undefined' && module.exports) module.exports = L;
})(typeof globalThis !== 'undefined' ? globalThis : self);

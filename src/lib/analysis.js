/*
 * لقطة — محرك كشف الخصومات الوهمية وتحليل التقييمات.
 * قواعد شفافة وقابلة للاختبار (بدون ذكاء اصطناعي) — كل حكم يأتي مع أسبابه.
 */
(function (root) {
  const L = (root.Laqta = root.Laqta || {});
  const DAY = 24 * 60 * 60 * 1000;
  const median = (a) => L.median(a);
  // تنسيق الأرقام داخل النصوص: بدون كسور للأسعار الكبيرة
  const n = (v) => (v == null ? '—' : v >= 100 ? String(Math.round(v)) : String(Math.round(v * 100) / 100));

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
  function analyzeDeal({ current, was = null, history = [], store = '', now = new Date() }) {
    const nowMs = now.getTime();
    const reasons = []; // {level: good|warn|bad|info, text}
    let score = 50;

    const claimedPct = was && current && was > current ? Math.round((1 - current / was) * 100) : 0;
    const stats = priceStats(history, nowMs, 120);
    const enoughHistory = stats && stats.count >= 3 && stats.coverageDays >= 7;
    const season = L.seasonContext ? L.seasonContext(now) : {};

    // 1) نسبة الخصم المعلنة
    if (claimedPct > 0) {
      reasons.push({ level: 'info', text: `المتجر يعلن خصم ${claimedPct}% (من ${n(was)} إلى ${n(current)}).` });
      const inflatedThreshold = store === 'aliexpress' ? 55 : 70;
      if (claimedPct >= inflatedThreshold) {
        score -= 15;
        reasons.push({
          level: 'warn',
          text:
            store === 'aliexpress'
              ? 'خصومات علي إكسبريس فوق 55% غالباً محسوبة من "سعر أصلي" مرفوع وهمياً — قارن بالسعر الفعلي لا بالنسبة.'
              : 'نسبة خصم كبيرة جداً — غالباً السعر "قبل الخصم" مضخّم.',
        });
      }
    }

    let inflated = false;
    let misleadingWas = false;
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
          text: `تم رفع السعر إلى ${n(recentPeak)} مؤخراً ثم "خُفّض" إلى ${n(current)}، بينما كان قبلها حوالي ${n(baseline)}. يعني السعر رجع لطبيعته فقط — خصم وهمي.`,
        });
      }

      // ب) مقارنة بأقل سعر وبالمعتاد
      if (inflated) {
        // لا نكافئ "أقل سعر" إذا كان مجرد رجوع للسعر الطبيعي
      } else if (current <= min * 1.01) {
        score += 25;
        reasons.push({ level: 'good', text: `هذا أقل سعر رصدناه خلال ${Math.round(stats.coverageDays)} يوم.` });
      } else if (current <= med * 0.95) {
        score += 12;
        reasons.push({ level: 'good', text: `أقل من السعر المعتاد (${n(med)}) بنسبة ${Math.round((1 - current / med) * 100)}%.` });
      } else if (current > med * 1.03) {
        score -= 15;
        reasons.push({ level: 'bad', text: `السعر الحالي أعلى من المعتاد (${n(med)}). انتظر — نزل سابقاً إلى ${n(min)}.` });
      } else {
        reasons.push({ level: 'info', text: `السعر قريب من المعتاد (${n(med)}). أقل سعر مرصود: ${n(min)}.` });
      }

      // ج) "السعر قبل الخصم" لم يُشاهد فعلياً
      if (was && stats.coverageDays >= 14 && max < was * 0.95) {
        const realPct = Math.max(0, Math.round((1 - current / max) * 100));
        misleadingWas = realPct < 15;
        score -= 20;
        reasons.push({
          level: 'bad',
          text: `السعر "قبل الخصم" (${n(was)}) لم يظهر أبداً في سجلنا — أعلى سعر فعلي كان ${n(max)}. الخصم الحقيقي ${realPct}% فقط وليس ${claimedPct}%.`,
        });
      }
    } else {
      reasons.push({
        level: 'info',
        text: stats
          ? `سجل الأسعار قصير (${stats.count} قراءات). فعّل "تتبع السعر" لتصير الأحكام أدق.`
          : 'ما عندنا سجل أسعار لهذا المنتج بعد — بدأنا التسجيل من الآن. فعّل التتبع ليرصد السعر تلقائياً.',
      });
    }

    // 5) سياق الموسم
    if (season.preSeason) {
      reasons.push({
        level: 'warn',
        text: `باقي ${Math.ceil((season.preSeason.start - now) / DAY)} يوم على ${season.preSeason.name}. بعض المتاجر ترفع الأسعار قبل المواسم — راقب قبل الشراء.`,
      });
      if (!enoughHistory) score -= 5;
    } else if (season.inSeason) {
      reasons.push({ level: 'info', text: `نحن في موسم ${season.inSeason.name}. قارن بسعر ما قبل الموسم لا بالنسبة المعلنة.` });
    }

    score = Math.max(0, Math.min(100, score));
    let verdict;
    if (!enoughHistory && !reasons.some((r) => r.level === 'warn' || r.level === 'bad')) verdict = 'insufficient';
    else if (inflated || (reasons.some((r) => r.level === 'bad') && score < 35)) verdict = 'fake';
    else if (misleadingWas) verdict = 'suspicious';
    else if (score >= 70) verdict = 'great';
    else if (score >= 55) verdict = 'good';
    else if (score < 40) verdict = 'suspicious';
    else verdict = 'normal';

    return { verdict, score, claimedPct, stats, reasons };
  }

  const VERDICT_LABELS = {
    great: { text: 'صفقة ممتازة', color: '#0a7d45' },
    good: { text: 'سعر جيد', color: '#2f8f4e' },
    normal: { text: 'سعر عادي', color: '#8a6d00' },
    suspicious: { text: 'خصم مشكوك فيه', color: '#c25b00' },
    fake: { text: 'خصم وهمي غالباً', color: '#b3261e' },
    insufficient: { text: 'نجمع البيانات', color: '#5f6368' },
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
      return { trust: null, flags: [{ level: 'info', text: 'لا توجد تقييمات كافية للتحليل.' }], complaints: [] };
    }

    if (count < 15 && rating >= 4.7) {
      trust -= 20;
      flags.push({ level: 'warn', text: `تقييم ${rating} من ${count} مراجعات فقط — العينة صغيرة وسهل تزويرها.` });
    } else if (count >= 500) {
      trust += 10;
      flags.push({ level: 'good', text: `عدد كبير من التقييمات (${count}) — التقييم أكثر موثوقية.` });
    }

    if (histogram && histogram.length === 5) {
      const [s5, s4, s3, s2, s1] = histogram;
      if (s5 >= 75 && s1 >= 10 && s2 + s3 + s4 <= 15) {
        trust -= 20;
        flags.push({
          level: 'warn',
          text: `توزيع مستقطب (${s5}% خمس نجوم و ${s1}% نجمة وحدة والباقي قليل) — نمط شائع عند التقييمات المدفوعة أو تفاوت الجودة بين القطع.`,
        });
      }
      if (s1 + s2 >= 25) {
        trust -= 10;
        flags.push({ level: 'bad', text: `${s1 + s2}% من المشترين أعطوا نجمة أو نجمتين.` });
      }
    }

    const clean = texts.map((t) => L.normalizeDigits(t).trim()).filter(Boolean);
    if (clean.length >= 5) {
      const generic = clean.filter((t) => t.length < 25 && GENERIC_SHORT.test(t)).length;
      if (generic / clean.length >= 0.4) {
        trust -= 10;
        flags.push({ level: 'warn', text: `${generic} من ${clean.length} مراجعات قصيرة وعامة ("ممتاز"، "good") بلا تفاصيل.` });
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
          text: `وجدنا ${dupes === 1 ? 'مراجعتين بنفس النص' : `${dupes + 1} مراجعات مكررة بنفس النص تقريباً`} — مؤشر على تقييمات مزيفة.`,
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
      flags.push({ level: 'warn', text: `شكوى متكررة في المراجعات: ${complaints[0].label} (${complaints[0].count} مرات).` });
    }

    if (!flags.length) flags.push({ level: 'good', text: 'ما لقينا مؤشرات واضحة على تقييمات مزيفة.' });
    return { trust: Math.max(0, Math.min(100, trust)), flags, complaints };
  }

  Object.assign(L, { priceStats, analyzeDeal, analyzeReviews, VERDICT_LABELS });
  if (typeof module !== 'undefined' && module.exports) module.exports = L;
})(typeof globalThis !== 'undefined' ? globalThis : self);

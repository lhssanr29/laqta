<div dir="rtl">

# ملف النشر في Chrome Web Store — جاهز للنسخ واللصق

## قبل الرفع (مهم)
1. **روابط GitHub:** في `src/lib/config.js` غيّر `YOUR_GITHUB_USERNAME` لاسم حسابك في GitHub، وارفع المشروع هناك. هذي الروابط تطلع للمستخدمين في زر "الحكم غلط؟"، والمتجر يطلب رابط سياسة خصوصية.
2. **الملف:** شغّل `npm run zip`، وبيطلع لك `laqta.zip`.
3. **الظهور:** أول نشر خله **Unlisted (غير مُدرج)**. ما يطلع في البحث، ويقدر يثبّته بس اللي معه الرابط. جرّبه أنت وأصحابك على المواقع الحقيقية، وبعدين حوّله **Public**.

## خطوات الرفع
1. ادخل https://chrome.google.com/webstore/devconsole وسجّل بحساب Google.
2. ادفع رسوم التسجيل (مرة وحدة) وأكّد هويتك.
3. اضغط **New item** وارفع `laqta.zip`.
4. عبّي الخانات تحت، وارفع الصور اللي في مجلد `store/`.
5. اضغط **Submit for review**. المراجعة تاخذ عادة من أيام لأسبوعين.

---

## Store listing

**Language:** Arabic

**Category:** Shopping

**Name** (يجي من الإضافة تلقائياً): لقطة — كاشف الخصومات الوهمية ومقارنة الأسعار

**Short description** (حد أقصى 132 حرف):
```
هل الخصم حقيقي؟ لقطة تسجّل أسعار أمازون السعودية ونون وعلي إكسبريس، وتكشف الخصم الوهمي، وتوريك أرخص مكان.
```

**Detailed description:**
```
لقطة تقولك بكلمة وحدة: هل الخصم اللي قدامك حقيقي ولا لا.

وش تسوي؟
• تسجّل سعر المنتج كل ما تزوره، وتوريك رسم بسيط لسعره.
• تكشف الحيلة المشهورة: رفع السعر قبل الموسم ثم "تخفيضه".
• تقولك إذا "السعر قبل الخصم" ما ظهر أبداً.
• توريك إذا المنتج أرخص في متجر ثاني.
• تنبّهك إذا نزل سعر منتج تراقبه.
• تنبّهك قبل المواسم: الجمعة البيضاء، 11.11، رمضان، اليوم الوطني.

المتاجر:
أمازون السعودية، نون، علي إكسبريس. وبضغطة وحدة: جرير، إكسترا، نمشي، النهدي، ساكو، نايس ون، وأكثر من 40 متجر سعودي. وتقدر تشغّلها على أي متجر ثاني من زر "شغّل لقطة هنا".

خصوصيتك:
• بياناتك تبقى في جهازك. ما فيه حسابات ولا سيرفر ولا تتبع.
• ما نعدّل أي رابط أو زر في المتاجر.
• روابط العمولة مطفأة، وما تشتغل إلا إذا وافقت، وتنعلّم بـ 🔗.

خفيفة: ما تشتغل إلا في صفحة المنتج، وفيها وضع داكن وفاتح.

مفتوحة المصدر ومجانية.
```

**Screenshots** (1280×800): `store/screenshot-1.png`، `screenshot-2.png`، `screenshot-3.png`

**Small promo tile** (440×280): `store/promo-small.png`

**Marquee promo tile** (1400×560، اختياري): `store/promo-marquee.png`

---

## Privacy practices (تبويب الخصوصية)

**Single purpose:**
```
Shows the price history of products on Saudi online stores and tells the user whether a displayed discount is real, with the cheapest alternative store.
```

**Permission justifications:**

| Permission | Justification (انسخها كما هي) |
|---|---|
| storage | Stores the user's price history, watched products and settings locally on the device. |
| alarms | Periodically re-checks prices of products the user chose to watch. |
| offscreen | Parses store HTML (DOMParser) to read product prices for comparison and watched-price checks. |
| scripting | Injects the price panel only on product pages, and on additional store sites only after the user grants access. |
| notifications (optional) | Notifies the user when a watched product's price drops. Requested only when the user enables alerts. |
| Host permissions (amazon.sa, noon.com, aliexpress.com) | Reads the product price on product pages of these stores and searches them to compare prices. |
| Optional host permissions (https://*/*) | Requested per site, only when the user clicks "enable on this site" or enables the Saudi stores list. Never requested automatically. |

**Remote code:** No, I am not using remote code.
(ملف الكوبونات يُقرأ من GitHub كبيانات JSON فقط، ما يتنفذ.)

**Data usage:** لا تختار أي نوع بيانات، لأن الإضافة ما تجمع ولا ترسل بيانات المستخدم. وأكّد الثلاث إقرارات:
- I do not sell or transfer user data to third parties…
- I do not use or transfer user data for purposes unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness…

**Privacy policy URL:**
```
https://github.com/YOUR_GITHUB_USERNAME/laqta/blob/main/PRIVACY.md
```

**Affiliate disclosure:** إذا حطيت أكواد عمولة في `config.js`، اكتب في الوصف سطر مثل:
```
بعض روابط "روح له" قد تكون روابط عمولة إذا وافقت عليها، وتدعم المشروع بدون أي تكلفة عليك.
```

</div>

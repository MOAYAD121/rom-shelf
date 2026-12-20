# ربط التطبيق بـ Vercel (مجاني) وSupabase (مجاني)

هذا الدليل يشرح الإعداد الإداري الحالي. **لا تُستخدم Supabase للنسخ الاحتياطي
أو مزامنة مكتبة المستخدم**؛ المكتبة تبقى في IndexedDB داخل الجهاز. قاعدة
البيانات مخصّصة لثلاثة أشياء:

- إدارة التطبيق: إحصائيات مجهولة، وملاحظات/أخطاء، وإعدادات عامة مثل الإعلان.
- **ذاكرة بيانات الألعاب المشتركة (Vercel Blob)**: مشروعك يحتوي مخزن
  **Vercel Blob** عام باسم `rom-shelf-cache` مربوطًا بالمشروع (متغيرات
  `BLOB_READ_WRITE_TOKEN` و`BLOB_STORE_ID`). يُحفظ لكل لعبة ملف JSON صغير في
  `game-cache/v1/<sha256(cache_key)>.json` ويُقرأ من CDN فورًا. هذا هو
  الباك-إند الافتراضي تلقائيًا دون أي إعداد إضافي.
- **ذاكرة بيانات الألعاب المشتركة (`game_cache` — بديل Supabase)**: إن أضفت
  `SUPABASE_URL` و`SUPABASE_SERVICE_ROLE_KEY` فسيُستخدم جدول Supabase بدل
  Vercel Blob (أولوية أعلى). يُحفظ فيه أيضًا بيانات وروابط فقط، بصلاحية 45
  يومًا، ولا يصل إليه المفتاح العام `anon` إطلاقًا.

## 1. Vercel — استضافة الواجهة (خطة Hobby المجانية)

المشروع الحالي: `moayad11/rom-shelf` على خطة **Hobby**. الموقع:
https://rom-shelf.vercel.app

إعدادات المشروع في Vercel:

| الإعداد | القيمة |
| --- | --- |
| Framework Preset | Other |
| Build Command | `node scripts/vercel-build.mjs` |
| Output Directory | `public` |
| Install Command | تلقائي (المشروع لا يحتاج تبعيات للنشر) |

ملفات النشر ثابتة فقط (HTML/CSS/JS)؛ لا توجد دوال Serverless مدفوعة.

### إضافة متغيرات البيئة

من لوحة Vercel:

1. افتح المشروع `rom-shelf`.
2. **Settings → Environment Variables**.
3. أضف المتغيرات التالية لكل من Production وPreview (وDevelopment إن أردت):
   - `SUPABASE_URL` = `https://<project-ref>.supabase.co`
   - `SUPABASE_ANON_KEY` = المفتاح العام `anon` (لإدارة التطبيق من المتصفح)
   - `SUPABASE_SERVICE_ROLE_KEY` = مفتاح `service_role` (**سيرفر فقط**) لكتابة
     وقراءة جدول `game_cache` من داخل دوال `/api/*`. يبقى في متغيرات Vercel
     ولا يُكتب في أي ملف عام ولا يصل إلى المتصفح إطلاقًا.
   - `STEAMGRIDDB_API_KEY` و`THEGAMESDB_API_KEY` (إن لم تكونا مضافتين).
4. **Deployments → Redeploy** بعد إضافة المتغيرات، ثم نفّذ `supabase/schema.sql`
   المحدّث مرة أخرى لإنشاء جدول `game_cache`.

`scripts/vercel-build.mjs` يقرأ المتغيرين ويكتب ملفًا عامًا
`assets/admin-defaults.js` يحتوي:

```js
window.ROM_SHELF_ADMIN_DEFAULTS = { url: "https://…supabase.co", key: "anon…" };
```

هذا الملف يمكن رؤيته من المتصفح؛ لذلك لا تضع فيه `service_role` أبدًا.

## 2. Supabase — قاعدة بيانات إدارية (خطة Free)

### إنشاء المشروع

1. أنشئ مشروعًا جديدًا على https://supabase.com (خطة Free).
2. انتظر حتى تجهز قاعدة البيانات.
3. من **SQL Editor → New query**، الصق كامل محتوى `supabase/schema.sql`
   ثم اضغط **Run**.

> **تحذير:** السكربت يحذف جداول النسخ الاحتياطي القديمة
> (`rom_libraries` و`rom_roots` و`rom_items`) والـ RPCs القديمة. هذه النسخة
> لم تعد تستخدمها. إن كان لديك مشروع قديم به بيانات مهمة فصدّرها أولًا.

### الجداول الناتجة

- `app_events`: أحداث استخدام مجهولة (`app_open`، `game_view`، …) مع الإصدار
  واللغة ونوع الجهاز. لا تحتوي ملفات أو مسارات.
- `app_feedback`: ملاحظات المستخدمين (التصنيف، الرسالة، الحالة، الإصدار،
  الجهاز). يدير المالك الحالة من Table Editor.
- `app_config`: إعدادات عامة. القيمة الافتراضية للإعلان فارغة. الصفوف التي
  `is_public = true` فقط تُقرأ من المتصفح.
- `app_events_daily`: عرض جاهز لملخص يومي حسب الحدث/الإصدار/اللغة/الجهاز.
  غير متاح للمفتاح العام.
- `game_cache`: ذاكرة بيانات الألعاب المشتركة (مفتاح `cache_key` = عنوان مطبّع
  + منصة، `payload` = البيانات والروابط، `expires_at` = صلاحية 45 يومًا).
  يقرأها ويكتبها فقط سيرفر `/api/game-data` و`/api/game-art` عبر
  `SUPABASE_SERVICE_ROLE_KEY`؛ المفتاح العام `anon` لا يملك أي صلاحية عليها
  (RLS مفعّل و`revoke` صريح). عند غياب المتغيرات يعمل الـAPI كالمعتاد بلا كاش
  مشترك.

### سياسات RLS

- `anon` و`authenticated` يستطيعان **الإدخال فقط** في `app_events` و`app_feedback`.
- لا توجد سياسة قراءة للأحداث أو الملاحظات، لذلك لا يستطيع المفتاح العام
  قراءتها أو حذفها.
- `app_config` قراءة عامة للصفوف العامة فقط، ولا توجد سياسة كتابة للعامة.
- `game_cache` ممنوعة كليًا على `anon`/`authenticated`، ومتاحة لـ`service_role` فقط.
- المالك يرى كل شيء ويعدّله من لوحة Supabase (service role / SQL Editor).

### الحصول على القيم

من **Project Settings → API**:

- Project URL → `SUPABASE_URL`
- `anon` public key → `SUPABASE_ANON_KEY`
- `service_role` secret key → `SUPABASE_SERVICE_ROLE_KEY` (متغير بيئة على Vercel فقط؛
  لا تنسخه إلى `assets/` ولا إلى أي ملف يُخدم للمتصفح، ولا إلى `admin-defaults.js`).

## 3. إدارة التطبيق من Supabase

من **Table Editor** أو **SQL Editor**:

- راقب الأحداث في `app_events` أو `app_events_daily`.
- راجع الملاحظات في `app_feedback` وغيّر `status` إلى `reviewing/resolved/archived`.
- أضف/عدّل إعلانًا عامًا في `app_config`:

```sql
update public.app_config
set value = '{"text":"تحديث جديد متاح الآن","url":"https://example.com"}'::jsonb,
    updated_at = now()
where key = 'announcement';
```

لإخفاء الإعلان اجعل القيمة `{}`:

```sql
update public.app_config
set value = '{}'::jsonb, updated_at = now()
where key = 'announcement';
```

أمثلة استعلامات مفيدة:

```sql
-- آخر الأحداث
select created_at, event, version, locale, platform
from public.app_events
order by created_at desc
limit 50;

-- استخدام الميزات خلال آخر 30 يومًا
select event, count(*) as events, count(distinct client_id) as clients
from public.app_events
where created_at > now() - interval '30 days'
group by event
order by events desc;

-- ملاحظات جديدة
select created_at, category, message, version, locale, platform
from public.app_feedback
where status = 'new'
order by created_at desc;

-- تنظيف دوري (اختياري)
delete from public.app_events where created_at < now() - interval '90 days';
delete from public.app_feedback where status = 'archived';
```

## 4. سلوك التطبيق

- إذا لم يكن `SUPABASE_URL` و`SUPABASE_ANON_KEY` موجودين، يعمل التطبيق كالمعتاد
  ولا يرسل أي شيء (وضع صامت).
- عند التهيئة، تظهر في **الإعدادات** شريحة «تحسين التطبيق»:
  - مفتاح لتشغيل/إيقاف الإحصائيات المجهولة (**متوقف افتراضيًا**).
  - نموذج لإرسال ملاحظة (عام/خطأ/فكرة/محتوى/أداء).
  - الإعلان العام يظهر شريطًا أعلى المحتوى إن وُجد.
- **كاش الألعاب المشترك**: أول طلب لصفحة لعبة يستدعي المزوّدين ثم يخزّن
  النتيجة في `game_cache` (ترويسة `X-RomShelf-Cache: stored`)، والطلبات
  التالية من أي مستخدم تُخدم من الجدول فورًا (`hit`). إن تعطّل المزوّدون
  تُخدم نسخة قديمة منتهية الصلاحية إن وُجدت (`stale`) بدل إظهار خطأ.
- لا توجد أي شاشة تسجيل دخول إلى Supabase ولا رفع للمكتبة.

## 5. بناء نسخ سطح المكتب والجوال

نسخة سطح المكتب المدمجة وAPK تحملان نسخة الويب داخل `www/`. لتعريفهما
بالمشروع الإداري مرّر نفس المتغيرين قبل بناء الويب:

```powershell
$env:SUPABASE_URL = "https://<project-ref>.supabase.co"
$env:SUPABASE_ANON_KEY = "<anon-key>"
node build/prepare-www.js
```

ثم:

- Windows: أعد ZIP النسخة المدمجة باستخدام `build/www`.
- Android: `npx cap sync android` ثم أعد بناء APK.

## 6. حدود الخطة المجانية

- Vercel Hobby: مناسب للموقع الثابت. قد تختلف شروط الاستخدام التجاري حسب
  سياسة Vercel الحالية.
- Supabase Free: مساحة قاعدة بيانات محدودة (عادة 500 MB) وقد يتوقف المشروع
  مؤقتًا بعد فترة خمول (عادة أسبوع) حسب سياسة Supabase الحالية. افتح المشروع
  دوريًا أو استخدمه إن كان الإيقاف يؤثر.
- `game_cache` يخزّن روابط وبيانات فقط (~2–5 KB لكل لعبة)؛ ~20 ألف لعبة ≈
  40–100 MB. يمكن حذف الصفوف المنتهية دوريًا:
  `delete from public.game_cache where expires_at < now() - interval '30 days';`
- الإحصائيات مقصودة لتكون صغيرة؛ استخدم التنظيف الدوري إن اقتربت من الحد.

## 7. الحالة الحالية

- Vercel: مهيأ على خطة Hobby والمشروع منشور.
- Supabase: الكود والسكربت جاهزان، لكن **إنشاء المشروع وربط المفاتيح يحتاج
  حساب Supabase/رمز وصول**. بعد توفيرهما أضف المتغيرين إلى Vercel ثم أعد النشر.

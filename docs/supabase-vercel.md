# ربط التطبيق بـ Vercel (مجاني) وSupabase (مجاني)

هذا الدليل يشرح الإعداد الإداري الحالي. **لا تُستخدم Supabase للنسخ الاحتياطي
أو مزامنة مكتبة المستخدم**؛ المكتبة تبقى في IndexedDB داخل الجهاز. قاعدة
البيانات مخصّصة لإدارة التطبيق: إحصائيات مجهولة، وملاحظات/أخطاء، وإعدادات عامة
مثل الإعلان الظاهر داخل التطبيق.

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
3. أضف المتغيرين التاليين لكل من Production وPreview (وDevelopment إن أردت):
   - `SUPABASE_URL` = `https://<project-ref>.supabase.co`
   - `SUPABASE_ANON_KEY` = المفتاح العام `anon`
4. **Deployments → Redeploy** بعد إضافة المتغيرات.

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

### سياسات RLS

- `anon` و`authenticated` يستطيعان **الإدخال فقط** في `app_events` و`app_feedback`.
- لا توجد سياسة قراءة للأحداث أو الملاحظات، لذلك لا يستطيع المفتاح العام
  قراءتها أو حذفها.
- `app_config` قراءة عامة للصفوف العامة فقط، ولا توجد سياسة كتابة للعامة.
- المالك يرى كل شيء ويعدّله من لوحة Supabase (service role / SQL Editor).

### الحصول على القيم

من **Project Settings → API**:

- Project URL → `SUPABASE_URL`
- `anon` public key → `SUPABASE_ANON_KEY`

لا تنسخ `service_role` إلى Vercel أو إلى أي ملف في الواجهة.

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
  - مفتاح لتشغيل/إيقاف الإحصائيات المجهولة (مفعّل افتراضيًا).
  - نموذج لإرسال ملاحظة (عام/خطأ/فكرة/محتوى/أداء).
  - الإعلان العام يظهر شريطًا أعلى المحتوى إن وُجد.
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
- الإحصائيات مقصودة لتكون صغيرة؛ استخدم التنظيف الدوري إن اقتربت من الحد.

## 7. الحالة الحالية

- Vercel: مهيأ على خطة Hobby والمشروع منشور.
- Supabase: الكود والسكربت جاهزان، لكن **إنشاء المشروع وربط المفاتيح يحتاج
  حساب Supabase/رمز وصول**. بعد توفيرهما أضف المتغيرين إلى Vercel ثم أعد النشر.

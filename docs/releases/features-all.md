# ROM Shelf — Features by Version (English, then Arabic)

## English

### 6.0.0
- Full Material 3 redesign: tokens, light/dark themes, six accent seeds.
- Adaptive navigation: bottom bar, rail, permanent drawer.
- Rebuilt buttons, fields, dialogs, menus, snackbars, loading states and settings.

### 6.1.0
- Large game page (1260px), hero cover/facts/actions, story + HLTB.
- Download section split into game downloads and ROM-hack sources.
- Material 3 visual refresh, new violet/green seeds, responsive sizing.

### 6.1.1
- Fixed filter-tab overlap, search-field icon spacing and region field shape.
- Full download URLs; even gallery rows; badges next to titles.
- Fixed lightbox stretched counter, z-index and raw-HTML subtitle.
- Added collapsible sections; HLTB moved beside story; Mothdex restored.

### 6.1.2
- Fixed long filter menus closing while scrolling inside them.

### 6.1.3
- Downloads fall back to the browser when CORS/network blocks `fetch`.
- Added “open in browser” action and manual browser-download mode.

### 6.1.4
- Removed the ROM-hacks column from the game page.

### 6.1.5
- Second column now lists DLC, updates and specific versions parsed from file names.

### 6.1.6
- Added external game sources: LoLRoms, DLPSGame, RomsHQ (search links).

### 6.2.0
- Rich motion layer: ambient background, staggered entrances, scroll reveals,
  hover lift, cover zoom, dialog/menu choreography, progress shimmer.
- Offline Web Audio UI sounds, with sound toggle and volume in Settings.

### 6.2.1
- Fast covers through WebP resizing, wider Libretro/title fallbacks, timed
  candidate switching, auto re-render when the art index arrives.

### 6.2.2
- Box-Front/Reconstructed-only covers; portrait frames; contain (no crop).

### 6.2.3
- 2D cover priority, 16:9 card frames, adaptive hero frame, larger list art.

### 6.2.4
- Restored the exact 6.2.0 display: grid 3:2 (252×168), list 48×48,
  game hero 248×331 (3:4), image `cover`, original insets.

### 6.2.5
- Restored Cards mode to 6.2.0: 3:4 cover (252×336), 10px inset, contain,
  legacy image fetch order.
- Added all missing GitHub releases (Assets: APK for every version; Lite for
  6.2.x; full set for 6.2.5).

### 6.2.6
- Faster downloads: no full shell rebuild on every progress tick.
- Deferred 18 MB art-index parsing to idle time.
- Added `docs/launchbox-games.json`: 38,944 games with title, platform and
  LaunchBox GamesDB URL.
- GameDB (niemasd) is metadata-only and contains no images, so it cannot be an
  image source; covers remain LaunchBox 2D / Libretro.

---

## العربية

### 6.0.0
- إعادة تصميم كاملة بـMaterial 3: الرموز، السمة الفاتحة/الداكنة، ستة ألوان.
- تنقّل تكيّفي: شريط سفلي، شريط جانبي مصغّر، درج دائم.
- إعادة بناء الأزرار والحقول والحوارات والقوائم والـSnackbar وحالات التحميل
  والإعدادات.

### 6.1.0
- صفحة لعبة كبيرة (1260px)، غلاف وبطاقة حقائق وأزرار، القصة + HLTB.
- قسم التحميلات بعمودين: تحميل اللعبة ومصادر ROM Hacks.
- تحديث بصري M3 وبذور بنفسجية/خضراء وقياسات متجاوبة.

### 6.1.1
- إصلاح تداخل أزرار الفلترة، مسافة أيقونة البحث، وشكل حقل المنطقة.
- روابط تحميل كاملة، صفوف معرض متساوية، وشارات العدّ بجوار العناوين.
- إصلاح عدّاد العارض الممدود و`z-index` ووسم HTML الخام.
- أقسام قابلة للطي، HLTB بجانب القصة، واستعادة Mothdex.

### 6.1.2
- إصلاح إغلاق قوائم الفلاتر الطويلة أثناء التمرير داخلها.

### 6.1.3
- تراجع تلقائي إلى المتصفح عند منع CORS/الشبكة للـ`fetch`.
- زر «فتح في المتصفح» ووضع تحميل عبر المتصفح.

### 6.1.4
- إزالة عمود ROM Hacks من صفحة اللعبة.

### 6.1.5
- العمود الثاني يعرض DLC والتحديثات والإصدارات المستخرجة من أسماء الملفات.

### 6.1.6
- إضافة مصادر ألعاب خارجية: LoLRoms، DLPSGame، RomsHQ (روابط بحث).

### 6.2.0
- طبقة حركة غنية: خلفية محيطة، دخول متدرّج، ظهور عند التمرير، رفع البطاقات،
  تكبير الأغلفة، تنسيق الحوارات/القوائم، ولمعة التحميل.
- أصوات واجهة Web Audio دون ملفات، مع تشغيل/إيقاف ومستوى صوت في الإعدادات.

### 6.2.1
- أغلفة سريعة عبر تصغير WebP، بدائل Libretro/العنوان أوسع، مهلة لكل مرشح،
  وإعادة رسم تلقائية عند وصول فهرس الصور.

### 6.2.2
- أغلفة Box-Front/Reconstructed فقط، إطارات عمودية، و`contain` بلا قص.

### 6.2.3
- أولوية أغلفة 2D، إطار 16:9 للبطاقات، إطار متكيّف لصفحة اللعبة، وصور قائمة أكبر.

### 6.2.4
- استعادة عرض 6.2.0 بالضبط: الشبكة 3:2 (252×168)، القائمة 48×48،
  غلاف اللعبة 248×331 (3:4)، `cover`، والهوامش الأصلية.

### 6.2.5
- استعادة وضع البطاقات كما في 6.2.0: غلاف 3:4 (252×336)، هامش 10px،
  `contain`، وترتيب جلب الصور القديم.
- إنشاء كل إصدارات GitHub الناقصة (APK لكل إصدار، Lite لإصدارات 6.2.x،
  وثلاثة ملفات لـ6.2.5).

### 6.2.6
- تحميل أسرع: لا إعادة بناء كاملة للواجهة مع كل تحديث تقدم.
- تأجيل تحليل فهرس الصور (18MB) إلى وقت الخمول.
- إضافة `docs/launchbox-games.json`: 38,944 لعبة بالاسم والمنصة ورابط GamesDB.
- GameDB بيانات وصفية فقط ولا تحتوي صورًا؛ لذلك لا تصلح مصدرًا للصور،
  وتبقى الأغلفة من LaunchBox 2D / Libretro.

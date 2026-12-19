# ROM Shelf Download Engine

محرك تحميل موحّد لـ HTTP/HTTPS/FTP + BitTorrent، مصمّم ليُدمج في ROM Shelf (Electron على ويندوز، وWebView2/Android عبر جسر). المحرك معزول عن الواجهة بالكامل ويتواصل عبر Events.

> ملاحظة صادقة: السرعة تعتمد على السيرفر/الـ peers وعدد الأجزاء والشبكة؛ لا يمكن ضمان «نفس سرعة IDM» على كل رابط. المحرك ينفّذ نفس تقنياتها (Range متعدد، Dynamic segmentation، Resume، Backoff، limiter).

## هيكل المشروع

```
download-engine/
├── package.json
├── README.md
├── examples/demo.js
├── src/
│   ├── index.js              # Public API
│   ├── Logger.js             # Logging (console + file)
│   ├── utils.js              # filenames, backoff, throttle, checksum
│   ├── Database.js           # SQLite (node:sqlite) state store
│   ├── DownloadTask.js       # Unified interface + STATUS
│   ├── HttpDownloader.js     # Segmented HTTP/HTTPS + FTP
│   ├── TorrentDownloader.js  # WebTorrent backend
│   └── DownloadManager.js    # Queue, concurrency, scheduling
├── bridge/
│   ├── electron-main.js      # IPC handlers for Electron main process
│   ├── preload.js            # contextBridge API for renderer
│   └── download-center.html  # Minimal Arabic RTL demo UI
└── tests/
    ├── http-downloader.test.js
    └── manager.test.js
```

## التثبيت والتشغيل

يتطلب Node.js **22.5+** (`node:sqlite` مدمج)، أو Electron 30+.

```bat
cd download-engine
npm install
npm test
node examples/demo.js
```

الدمج في Electron:

```js
// build/desktop/main.js — بعد إنشاء BrowserWindow
const { registerDownloadEngine, shutdownDownloadEngine } = require("../../download-engine/bridge/electron-main");
registerDownloadEngine({
  root: "E:\\rom-shelf-downloads",
  maxConcurrent: 3,
  segments: 8,
  speedLimit: 0,
  categorize: true
});
app.on("before-quit", shutdownDownloadEngine);
```

وفي `new BrowserWindow({ webPreferences: { preload: path.join(__dirname, "../../download-engine/bridge/preload.js"), contextIsolation: true } })`.

## الاستخدام من الواجهة

```js
const status = await window.DownloadBridge.create({
  url: "https://example.com/game.zip",
  name: "game.zip",
  segments: 16,
  speedLimit: 5 * 1024 * 1024,
  checksum: { algorithm: "sha256", expected: "..." }
});
window.DownloadBridge.on("progress", render);
window.DownloadBridge.on("complete", notify);
```

للتورنت:

```js
await window.DownloadBridge.create({
  url: "magnet:?xt=urn:btih:…",
  sequential: true,
  seedRatio: 1.5,
  downloadLimit: 10 * 1024 * 1024,
  uploadLimit: 2 * 1024 * 1024
});
const files = await window.DownloadBridge.preview({ url: "magnet:…" });
await window.DownloadBridge.selectFiles(id, [0, 2]);
```

## ما يوفّره المحرك

- **HTTP:** 1–32 جزءًا، HEAD/fallback، Dynamic segmentation، Resume من SQLite، Exponential backoff، pre-allocation للملفات الضخمة، checksum، redirects/cookies/headers/user-agent/referer، Basic Auth، speed limiter، Content-Disposition، تجنّب تعارض الأسماء.
- **FTP:** تيار واحد مع استئناف عبر `basic-ftp`.
- **Torrent:** magnet و`.torrent`، اختيار الملفات، DHT، Speed/ratio limits، sequential، Fast Resume (إعادة فحص الملفات الموجودة)، Force Recheck، إيقاف/استئناف/حذف.
- **إدارة:** طابور مع حد التزامن، جدولة، تصنيف تلقائي، إشعارات، شريط لكل تحميل، واجهة عربية RTL، إعدادات محفوظة.

## حدود معروفة

- WebTorrent يوفّر DHT وWebRTC peers، لكن **PEX/LSD/UPnP/NAT-PMP** ميزات libtorrent أصلية غير متوفرة في WebRTC swarm. إذا احتجتها فعليًا، أضف محرّك aria2 خلف نفس `TorrentDownloader` interface (لا تغيير في الواجهة).
- لا يمكن تجاوز سرعة السيرفر أو ندرة الـ seeds؛ التحسينات تزيد الاستغلال لا تخلق عرضًا جديدًا.
- Speed limiter للتورنت تقريبي (pause/resume كل ثانية) لأن WebTorrent لا يوفّر throttle أصليًا لكل torrent.

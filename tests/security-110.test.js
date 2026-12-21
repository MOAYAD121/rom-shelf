"use strict";

/* Regression tests for the 2.0.0 security and performance hardening. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: "",
    ended: false,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(chunk) { if (chunk !== undefined) this.body += String(chunk); this.ended = true; }
  };
}

test("API CORS helper only allows app origins and rate limits strangers", () => {
  const Sec = require("../api/_security.js");
  const good = [
    "https://rom-shelf.vercel.app",
    "https://rom-shelf-git-main.vercel.app",
    "http://127.0.0.1:8080",
    "http://localhost:41731",
    "https://localhost"
  ];
  const bad = ["https://evil.example", "http://rom-shelf.vercel.app.evil.example", "null", "file://"];
  for (const origin of good) assert.equal(Sec.isAllowedOrigin(origin), true, origin);
  for (const origin of bad) assert.equal(Sec.isAllowedOrigin(origin), false, origin);

  // A foreign browser origin is refused before any provider is called.
  const res = mockRes();
  const req = { method: "GET", headers: { origin: "https://evil.example", "x-forwarded-for": "203.0.113.9" } };
  assert.equal(Sec.guard(req, res), false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.headers["access-control-allow-origin"], undefined);
  assert.equal(Sec.guard({ method: "OPTIONS", headers: { origin: "https://evil.example" } }, mockRes()), false);

  // The app's own origin is echoed back instead of a wildcard.
  const okRes = mockRes();
  assert.equal(Sec.guard({ method: "GET", headers: { origin: "https://rom-shelf.vercel.app" } }, okRes), true);
  assert.equal(okRes.headers["access-control-allow-origin"], "https://rom-shelf.vercel.app");
  assert.notEqual(okRes.headers["access-control-allow-origin"], "*");

  // Scripted clients from one IP are throttled.
  Sec._resetRateLimit();
  const ip = "198.51.100.7";
  let allowed = 0;
  let limited = false;
  for (let index = 0; index < 120; index += 1) {
    const r = mockRes();
    const passed = Sec.guard({ method: "GET", headers: { origin: "https://rom-shelf.vercel.app", "x-forwarded-for": ip } }, r);
    if (passed) allowed += 1;
    else if (r.statusCode === 429) { limited = true; break; }
  }
  assert.equal(limited, true);
  assert.ok(allowed <= 90);
  Sec._resetRateLimit();
});

test("serverless API routes use the guard and never send wildcard CORS", () => {
  for (const file of ["api/game-data.js", "api/game-art.js"]) {
    const source = read(file);
    assert.match(source, /require\("\.\/_security\.js"\)/);
    assert.match(source, /guard\(req, res\)/);
    assert.doesNotMatch(source, /Access-Control-Allow-Origin", "\*"/);
  }
});

test("vercel.json sets a CSP, clickjacking, HSTS and immutable asset caching", () => {
  const config = JSON.parse(read("vercel.json"));
  const all = config.headers.flatMap((entry) => entry.headers.map((header) => `${header.key}: ${header.value}`));
  const joined = all.join("\n");
  assert.match(joined, /Content-Security-Policy: .*script-src 'self'/);
  assert.match(joined, /Content-Security-Policy: .*frame-ancestors 'none'/);
  assert.match(joined, /X-Frame-Options: DENY/);
  assert.match(joined, /Strict-Transport-Security: max-age=/);
  assert.match(joined, /Permissions-Policy:/);
  const assets = config.headers.find((entry) => entry.source === "/assets/(.*)");
  assert.match(assets.headers[0].value, /immutable/);
  const data = config.headers.find((entry) => entry.source === "/assets/data/(.*)");
  assert.match(data.headers[0].value, /max-age=3600/);
});

test("Rust localhost server validates Host/Origin and compares tokens in constant time", () => {
  const source = read("rust/src/native_server.rs");
  assert.match(source, /fn request_is_same_origin/);
  assert.match(source, /fn constant_time_eq/);
  assert.match(source, /allowed_hosts/);
  assert.match(source, /eq_ignore_ascii_case\("cross-site"\)/);
  assert.match(source, /CONTENT_SECURITY_POLICY/);
  assert.match(source, /frame-ancestors 'none'/);
  assert.match(source, /constant_time_eq\(candidate\.value\.as_str\(\), token\)/);
  assert.doesNotMatch(source, /candidate\.value\.as_str\(\) == token/);
  assert.doesNotMatch(source, /query_token != state\.token/);
});

test("telemetry is opt-in and Supabase limits anonymous inserts", () => {
  const app = read("assets/app.js");
  assert.match(app, /adminTelemetry: false/);
  assert.doesNotMatch(app, /setTelemetryEnabled\([^)]*!== false/);
  const sql = read("supabase/schema.sql");
  assert.match(sql, /enforce_anonymous_rate_limit/);
  assert.match(sql, /app_events_rate_limit/);
  assert.match(sql, /app_feedback_rate_limit/);
});

test("1.1.0 performance: deferred scripts, tolerant Service Worker cache", () => {
  const html = read("index.html");
  const scripts = html.match(/<script[^>]*src="assets\//g) || [];
  assert.ok(scripts.length >= 25);
  assert.ok(scripts.every((tag) => /\bdefer\b/.test(tag)), "every asset script is deferred");
  assert.match(html, /\?v=2\.0\.0/);
  assert.doesNotMatch(html, /wsrv\.nl/);

  const sw = read("sw.js");
  assert.match(sw, /CACHE = "rom-shelf-shell-v2\.0\.0"/);
  assert.match(sw, /Promise\.allSettled\(ASSETS\.map/);
  assert.doesNotMatch(sw, /cache\.addAll\(ASSETS\)\.catch\(\(\) => undefined\)/);
});

test("1.1.0 repository hygiene: license, CI and root scripts are present", () => {
  assert.match(read("LICENSE"), /MIT License/);
  assert.match(read("THIRD_PARTY_NOTICES.md"), /Third-party notices/);
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.version, "2.0.0");
  assert.equal(pkg.scripts.test, "node --test tests");
  assert.match(read(".github/workflows/ci.yml"), /node --test tests/);
  assert.equal(fs.existsSync(path.join(root, "assets/igdb.js")), false);
  assert.equal(fs.existsSync(path.join(root, "assets/metadata.js")), false);
  assert.equal(fs.existsSync(path.join(root, "assets/steamgriddb.js")), false);
  assert.equal(fs.existsSync(path.join(root, "ui")), false);
  assert.equal(fs.existsSync(path.join(root, "download-engine")), false);
  assert.equal(fs.existsSync(path.join(root, "tests/release-6316.test.js")), false);
});

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("the user cloud backup is replaced by anonymous app-improvement admin features", () => {
  const app = read("assets/app.js");
  assert.doesNotMatch(app, /RomShelfCloud|settings\.cloud|cloudUrl|cloudKey|cloudEmail|cloudSignIn|cloud-signin/);
  assert.match(app, /window\.RomShelfAdmin/);
  assert.match(app, /function adminConfigured\(/);
  assert.match(app, /data-setting="adminTelemetry"/);
  assert.match(app, /id="adminFeedbackMessage"/);
  assert.match(app, /data-action="admin-feedback-send"/);
  assert.match(app, /data-action="admin-banner-close"/);
  assert.match(app, /Admin\.track\("app_open"/);
  assert.match(app, /Admin\.track\("game_view"/);
  assert.match(app, /Admin\.loadConfig\(\)/);
  assert.match(app, /async function adminSendFeedback\(/);

  const i18n = read("assets/i18n.js");
  assert.equal((i18n.match(/"settings\.admin"/g) || []).length, 4);
  assert.equal((i18n.match(/"settings\.cloud"/g) || []).length, 0);
});

test("index and service worker load the admin modules and remove legacy cloud files", () => {
  const html = read("index.html");
  assert.match(html, /assets\/admin-defaults\.js/);
  assert.match(html, /assets\/admin-client\.js/);
  assert.doesNotMatch(html, /cloud-defaults\.js|cloud-sync\.js/);
  assert.match(html, /id="adminBanner"/);
  assert.match(html, /id="i-send"/);

  const sw = read("sw.js");
  assert.match(sw, /\.\/assets\/admin-defaults\.js/);
  assert.match(sw, /\.\/assets\/admin-client\.js/);
  assert.doesNotMatch(sw, /cloud-defaults|cloud-sync/);
});

test("the Supabase schema stores admin events, feedback and config only", () => {
  const sql = read("supabase/schema.sql");
  assert.doesNotMatch(sql, /auth\.users/);
  assert.doesNotMatch(sql, /create table[^;]*public\.rom_/i);
  assert.match(sql, /drop table if exists public\.rom_items/);
  assert.match(sql, /create table if not exists public\.app_events/);
  assert.match(sql, /create table if not exists public\.app_feedback/);
  assert.match(sql, /create table if not exists public\.app_config/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.app_events from anon, authenticated;/);
  assert.match(sql, /revoke all on public\.app_feedback from anon, authenticated;/);
  assert.match(sql, /grant insert on public\.app_events to anon, authenticated;/);
  assert.match(sql, /grant insert on public\.app_feedback to anon, authenticated;/);
  assert.match(sql, /grant select on public\.app_config to anon, authenticated;/);
  assert.doesNotMatch(sql, /grant select on public\.app_events/);
  assert.match(sql, /announcement/);
});

test("Vercel and shared builds emit the admin defaults from Supabase env vars", () => {
  const vercel = read("scripts/vercel-build.mjs");
  assert.match(vercel, /SUPABASE_URL/);
  assert.match(vercel, /SUPABASE_ANON_KEY/);
  assert.match(vercel, /admin-defaults\.js/);
  assert.match(vercel, /ROM_SHELF_ADMIN_DEFAULTS/);
  assert.doesNotMatch(vercel, /cloud-defaults\.js/);

  const prepare = read("build/prepare-www.js");
  assert.match(prepare, /admin-defaults\.js/);
  assert.match(prepare, /ROM_SHELF_ADMIN_DEFAULTS/);
});

test("release 1.0.0 identifiers are aligned", () => {
  assert.match(read("assets/app.js"), /const VERSION = "2\.3\.2";/);
  assert.match(read("rust/Cargo.toml"), /version = "2\.3\.2"/);
  assert.match(read("rust/src/model.rs"), /APP_VERSION: &str = "2\.3\.2"/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionCode 66/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionName "2\.3\.2"/);
  assert.match(read("build/webview2/Program.cs"), /AssemblyVersion\("1\.0\.0\.0"\)/);
  assert.ok((read("index.html").match(/\?v=2\.3\.2/g) || []).length >= 20);
});

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");

function loadAdmin(config, responses = {}) {
  const calls = [];
  const store = new Map();
  const windowObj = {
    ROM_SHELF_ADMIN_DEFAULTS: config || { url: "", key: "" },
    localStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => { store.set(key, String(value)); }
    },
    navigator: { userAgent: "Mozilla/5.0", language: "en-US" },
    crypto: { randomUUID: () => "11111111-1111-4111-8111-111111111111" },
    setTimeout: () => 0,
    clearTimeout: () => {},
    addEventListener: () => {}
  };
  const fetchMock = async (url, options) => {
    calls.push({ url, options, body: options && options.body ? JSON.parse(options.body) : null });
    const key = Object.keys(responses).find((fragment) => String(url).includes(fragment));
    const response = key ? responses[key] : { status: 201, body: null };
    return {
      ok: (response.status || 200) >= 200 && (response.status || 200) < 300,
      status: response.status || 200,
      json: async () => response.body,
      text: async () => (response.body == null ? "" : JSON.stringify(response.body))
    };
  };
  const context = {
    window: windowObj,
    fetch: fetchMock,
    console,
    setTimeout,
    clearTimeout,
    crypto: windowObj.crypto
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, "assets", "admin-client.js"), "utf8"), context, {
    filename: "admin-client.js"
  });
  return { admin: windowObj.RomShelfAdmin, calls, window: windowObj };
}

test("admin client is a silent no-op until the deployment is configured", async () => {
  const { admin, calls, window } = loadAdmin();
  assert.equal(admin.isConfigured(), false);
  assert.equal(admin.track("app_open", { view: "dashboard" }), false);
  assert.equal(JSON.stringify(await admin.loadConfig()), "{}");
  assert.equal((await admin.flush()).count, 0);
  assert.equal(admin.pending(), 0);
  assert.equal(calls.length, 0);
  await assert.rejects(() => admin.sendFeedback("bug", "Something broke"), (error) => error.code === "admin-config");
  window.RomShelfNative = { available: true };
});

test("anonymous events are batched with version, locale, platform and client id", async () => {
  const { admin, calls, window } = loadAdmin({ url: "https://demo.supabase.co/", key: "anon-key" });
  window.RomShelf = { version: "2.3.0", state: { settings: { locale: "ar" } } };
  window.document = { documentElement: { lang: "ar" } };
  window.RomShelfNative = { available: true };
  assert.equal(admin.isConfigured(), true);
  admin.setTelemetryEnabled(true);
  assert.equal(admin.track("app_open", { view: "dashboard" }), true);
  assert.equal(admin.track("game_view", { platform: "3ds" }), true);
  const result = await admin.flush();
  assert.equal(result.count, 2);
  assert.equal(admin.pending(), 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://demo.supabase.co/rest/v1/app_events");
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].options.headers.apikey, "anon-key");
  assert.equal(calls[0].options.headers.Authorization, "Bearer anon-key");
  assert.equal(calls[0].body.length, 2);
  assert.equal(calls[0].body[0].client_id, "11111111-1111-4111-8111-111111111111");
  assert.equal(calls[0].body[0].event, "app_open");
  assert.equal(calls[0].body[0].version, "2.3.0");
  assert.equal(calls[0].body[0].locale, "ar");
  assert.equal(calls[0].body[0].platform, "desktop");
  assert.deepEqual(calls[0].body[0].detail, { view: "dashboard" });
});

test("disabling telemetry drops queued events and never calls the network", async () => {
  const { admin, calls } = loadAdmin({ url: "https://demo.supabase.co", key: "anon-key" });
  admin.setTelemetryEnabled(true);
  admin.track("app_open", {});
  admin.setTelemetryEnabled(false);
  assert.equal(admin.pending(), 0);
  assert.equal(admin.track("game_view", {}), false);
  assert.equal((await admin.flush()).count, 0);
  assert.equal(calls.length, 0);
});

test("feedback is validated and sent to the admin inbox", async () => {
  const { admin, calls } = loadAdmin({ url: "https://demo.supabase.co", key: "anon-key" });
  await assert.rejects(() => admin.sendFeedback("bug", "  "), (error) => error.code === "admin-message");
  const result = await admin.sendFeedback("unknown", "A useful message");
  assert.equal(result.ok, true);
  assert.equal(calls[0].url, "https://demo.supabase.co/rest/v1/app_feedback");
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].body.category, "general");
  assert.equal(calls[0].body.message, "A useful message");
  assert.equal(calls[0].body.client_id, "11111111-1111-4111-8111-111111111111");
});

test("public remote configuration is read without service credentials", async () => {
  const { admin, calls } = loadAdmin(
    { url: "https://demo.supabase.co", key: "anon-key" },
    { "/rest/v1/app_config?select=key,value&is_public=eq.true": { status: 200, body: [
      { key: "announcement", value: { text: "Hello", url: "https://example.com" } }
    ] } }
  );
  const config = await admin.loadConfig();
  assert.equal(JSON.stringify(config), JSON.stringify({ announcement: { text: "Hello", url: "https://example.com" } }));
  assert.equal(calls[0].options.method, "GET");
  assert.equal(calls[0].options.headers.apikey, "anon-key");
  assert.equal(calls[0].options.headers.Authorization, "Bearer anon-key");
});

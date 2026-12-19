/* ROM Shelf — optional admin backend client (Supabase free plan).
   This is NOT a user backup/sync service. It only sends anonymous product
   diagnostics and feedback to the app owner's database, and reads public
   remote configuration. It never sends ROM files, library paths, or account
   data. Configure the deployment with SUPABASE_URL + SUPABASE_ANON_KEY.

   Expected schema: supabase/schema.sql (RLS: insert-only events/feedback,
   public-read config). */
(function (root) {
  "use strict";

  const CLIENT_KEY = "rom-shelf-admin-client-id";
  const BATCH_DELAY = 1400;
  const MAX_QUEUE = 100;
  const FEEDBACK_CATEGORIES = ["general", "bug", "idea", "content", "performance"];

  let telemetryEnabled = true;
  let queue = [];
  let flushTimer = 0;
  let flushing = null;
  let context = {};

  function defaults() {
    return (root.ROM_SHELF_ADMIN_DEFAULTS && typeof root.ROM_SHELF_ADMIN_DEFAULTS === "object")
      ? root.ROM_SHELF_ADMIN_DEFAULTS
      : {};
  }

  function config() {
    const value = defaults();
    const url = String(value.url || "").trim().replace(/\/+$/, "");
    const key = String(value.key || "").trim();
    if (!/^https?:\/\//i.test(url) || !key) return null;
    return { url, key };
  }

  function isConfigured() {
    return Boolean(config());
  }

  function randomId() {
    const cryptoObj = root.crypto || (typeof crypto !== "undefined" ? crypto : null);
    if (cryptoObj && typeof cryptoObj.randomUUID === "function") return cryptoObj.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
      const random = Math.random() * 16 | 0;
      const value = char === "x" ? random : (random & 0x3 | 0x8);
      return value.toString(16);
    });
  }

  function clientId() {
    try {
      const storage = root.localStorage;
      if (storage) {
        const existing = storage.getItem(CLIENT_KEY);
        if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
        const created = randomId();
        storage.setItem(CLIENT_KEY, created);
        return created;
      }
    } catch (_) { /* private mode / quota */ }
    return randomId();
  }

  function platform() {
    if (context.platform) return String(context.platform).slice(0, 32);
    if (root.RomShelfNative && root.RomShelfNative.available) return "desktop";
    const userAgent = (root.navigator && root.navigator.userAgent) || "";
    if (/Android/i.test(userAgent)) return "android";
    if (/iPhone|iPad|iPod/i.test(userAgent)) return "ios";
    return "web";
  }

  function version() {
    if (context.version) return String(context.version).slice(0, 32);
    return String((root.RomShelf && root.RomShelf.version) || "unknown").slice(0, 32);
  }

  function locale() {
    if (context.locale) return String(context.locale).slice(0, 20);
    const documentObj = root.document;
    const fromDocument = documentObj && documentObj.documentElement && documentObj.documentElement.lang;
    if (fromDocument) return String(fromDocument).slice(0, 20);
    const fromApp = root.RomShelf && root.RomShelf.state && root.RomShelf.state.settings && root.RomShelf.state.settings.locale;
    if (fromApp) return String(fromApp).slice(0, 20);
    return String((root.navigator && root.navigator.language) || "en").slice(0, 20);
  }

  function headers(cfg, extra) {
    return Object.assign({
      apikey: cfg.key,
      Authorization: "Bearer " + cfg.key,
      Accept: "application/json"
    }, extra || {});
  }

  async function request(cfg, path, options) {
    const response = await fetch(cfg.url + path, Object.assign({}, options, {
      headers: headers(cfg, options && options.headers)
    }));
    if (!response.ok) {
      const error = new Error("admin-http-" + response.status);
      error.code = response.status === 429 ? "rate" : "admin-http";
      error.status = response.status;
      throw error;
    }
    return response;
  }

  async function send(table, payload) {
    const cfg = config();
    if (!cfg) {
      const error = new Error("admin-not-configured");
      error.code = "admin-config";
      throw error;
    }
    return request(cfg, "/rest/v1/" + table, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Prefer: "return=minimal"
      },
      body: JSON.stringify(payload),
      keepalive: true
    });
  }

  function setTelemetryEnabled(enabled) {
    telemetryEnabled = enabled !== false;
    if (!telemetryEnabled) {
      queue = [];
      if (flushTimer && root.clearTimeout) root.clearTimeout(flushTimer);
      flushTimer = 0;
    }
  }

  function setContext(patch) {
    if (patch && typeof patch === "object") context = Object.assign({}, context, patch);
  }

  function scheduleFlush(delay) {
    if (!config() || !telemetryEnabled || flushTimer) return;
    const setTimer = root.setTimeout || setTimeout;
    flushTimer = setTimer(() => {
      flushTimer = 0;
      flush().catch(() => {});
    }, typeof delay === "number" ? delay : BATCH_DELAY);
  }

  function track(event, detail) {
    if (!config() || !telemetryEnabled) return false;
    if (queue.length >= MAX_QUEUE) queue.shift();
    queue.push({
      client_id: clientId(),
      event: String(event || "event").slice(0, 64),
      version: version(),
      locale: locale(),
      platform: platform(),
      detail: detail && typeof detail === "object" ? detail : {}
    });
    scheduleFlush();
    return true;
  }

  async function flush() {
    if (flushing) return flushing;
    if (!queue.length || !config() || !telemetryEnabled) return { ok: true, count: 0 };
    const batch = queue.splice(0, queue.length);
    flushing = send("app_events", batch)
      .then(() => ({ ok: true, count: batch.length }))
      .catch((error) => {
        queue = batch.concat(queue).slice(-MAX_QUEUE);
        throw error;
      })
      .finally(() => { flushing = null; });
    return flushing;
  }

  async function sendFeedback(category, message) {
    const text = String(message || "").trim();
    if (text.length < 3) {
      const error = new Error("feedback-empty");
      error.code = "admin-message";
      throw error;
    }
    const normalizedCategory = FEEDBACK_CATEGORIES.includes(category) ? category : "general";
    await send("app_feedback", {
      client_id: clientId(),
      category: normalizedCategory,
      message: text.slice(0, 4000),
      version: version(),
      locale: locale(),
      platform: platform()
    });
    return { ok: true };
  }

  async function loadConfig() {
    const cfg = config();
    if (!cfg) return {};
    try {
      const response = await request(cfg, "/rest/v1/app_config?select=key,value&is_public=eq.true", {
        method: "GET",
        headers: { Accept: "application/json" }
      });
      const rows = await response.json();
      if (!Array.isArray(rows)) return {};
      const result = {};
      for (const row of rows) {
        if (row && typeof row.key === "string" && row.key) result[row.key] = row.value;
      }
      return result;
    } catch (_) {
      return {};
    }
  }

  function flushOnHide() {
    if (root.document && root.document.visibilityState === "hidden") flush().catch(() => {});
  }

  if (root.addEventListener) {
    root.addEventListener("visibilitychange", flushOnHide);
    root.addEventListener("pagehide", () => flush().catch(() => {}));
  }

  root.RomShelfAdmin = {
    isConfigured,
    track,
    flush,
    pending: () => queue.length,
    sendFeedback,
    loadConfig,
    setTelemetryEnabled,
    setContext,
    clientId
  };
})(typeof window !== "undefined" ? window : globalThis);

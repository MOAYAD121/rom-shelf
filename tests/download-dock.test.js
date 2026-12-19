"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const app = fs.readFileSync(path.join(ROOT, "assets", "app.js"), "utf8");
const css = fs.readFileSync(path.join(ROOT, "assets", "design-6.css"), "utf8");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

function loadDock() {
  const start = app.indexOf("  function activeDownloadJobs() {");
  const end = app.indexOf("  function refreshDownloadsView() {", start);
  assert.ok(start >= 0 && end > start, "download dock source not found");
  const code = app.slice(start, end);

  const elements = [];
  const makeElement = () => {
    const fill = { style: {} };
    const bar = {
      attrs: {},
      toggles: 0,
      classList: { toggle() { this.toggles += 1; }, get count() { return this.toggles; } },
      setAttribute(key, value) { this.attrs[key] = value; },
      removeAttribute(key) { delete this.attrs[key]; },
      querySelector(selector) { return selector === "span" ? fill : null; }
    };
    const status = { innerHTML: "" };
    return {
      status,
      bar,
      fill,
      querySelector(selector) {
        if (selector === ".dl-dock-status") return status;
        if (selector === ".download-progress") return bar;
        return null;
      }
    };
  };

  const dock = {
    hidden: true,
    dataset: {},
    labels: {},
    markup: "",
    cards: [],
    setAttribute(key, value) { this.labels[key] = value; },
    querySelectorAll(selector) {
      return selector === ".dl-dock-card" ? this.cards : [];
    },
    set innerHTML(value) {
      this.markup = value;
      this.cards = (value.match(/class="dl-dock-card"/g) || []).map(() => {
        const card = makeElement();
        elements.push(card);
        return card;
      });
    },
    get innerHTML() { return this.markup; }
  };

  const state = { downloads: [], settings: { locale: "ar" } };
  const torrents = [];
  const t = (key) => ({
    "downloads.active": "التحميلات النشطة",
    "downloads.status.downloading": "جارٍ التحميل",
    "downloads.status.queued": "في الانتظار",
    "download.kindUpdate": "تحديث",
    "download.kindDlc": "إضافة DLC",
    "type.torrent": "تورنت"
  }[key] || key);
  const effectiveDownloadTotal = (job) => Number(job && job.total) || Number(job && job.estimatedTotal) || 0;
  const downloadPercent = (job) => {
    const total = effectiveDownloadTotal(job);
    const received = Number(job && job.received) || 0;
    if (job && (job.status === "done" || job.status === "completed")) return 100;
    return total > 0 ? Math.max(0, Math.min(100, (received / total) * 100)) : 0;
  };
  const downloadPercentLabel = (job) => (job && (job.status === "done" || job.status === "completed"))
    ? "100%"
    : effectiveDownloadTotal(job) > 0
      ? Math.round(downloadPercent(job)) + "%"
      : Number(job && job.received) > 0 ? "…%" : "0%";

  const factory = new Function(
    "state", "$", "t", "esc", "icon", "fmtNum", "torrentJobs",
    "downloadPercent", "downloadPercentLabel", "effectiveDownloadTotal",
    code + "\nreturn { syncDownloadDock, downloadDockCard, activeDownloadJobs };"
  );
  const api = factory(
    state,
    () => dock,
    t,
    String,
    () => "",
    (value) => String(value),
    () => torrents.slice(),
    downloadPercent,
    downloadPercentLabel,
    effectiveDownloadTotal
  );
  return { api, dock, state, elements, torrents };
}

test("download dock markup, styles and entry point exist", () => {
  assert.match(html, /id="downloadDock"/);
  assert.match(html, /class="dl-dock"/);
  assert.match(app, /case "open-downloads":/);
  assert.match(app, /data-action="open-downloads"/);
  assert.match(app, /syncDownloadDock\(\);/);
  assert.match(css, /\.dl-dock \{[\s\S]*?position: fixed;/);
  assert.match(css, /\.dl-dock\[hidden\] \{ display: none; \}/);
  assert.match(css, /inset-inline-start: calc\(var\(--sidebar/);
  assert.match(css, /\.dl-dock \.download-progress \{[\s\S]*?height: 4px;/);
});

test("dock shows three jobs, patches progress and hides when idle", () => {
  const { api, dock, state, elements } = loadDock();
  assert.equal(api.syncDownloadDock(), undefined);
  assert.equal(dock.hidden, true);

  state.downloads = [
    { id: "a", title: "Orbit Runner Update", kind: "update", status: "downloading", received: 56, total: 100 },
    { id: "b", title: "Tiny Kingdom", status: "queued" },
    { id: "c", title: "Extra Pack", kind: "dlc", status: "downloading", received: 0, total: 0 },
    { id: "d", title: "Fourth", status: "downloading", received: 10, total: 50 }
  ];
  api.syncDownloadDock();

  assert.equal(dock.hidden, false);
  assert.equal(dock.cards.length, 3);
  assert.match(dock.markup, /تحديث/);
  assert.match(dock.markup, /إضافة DLC/);
  assert.match(dock.markup, /56%/);
  assert.match(dock.markup, /is-indeterminate/);
  assert.match(dock.markup, /التحميلات النشطة · 1/);
  assert.equal(dock.labels["aria-label"], "التحميلات النشطة");

  // The next progress tick must patch the existing cards, not rebuild them.
  state.downloads[0].received = 90;
  const first = elements[0];
  api.syncDownloadDock();
  assert.equal(elements.length, 3);
  assert.match(first.status.innerHTML, /90%/);
  assert.equal(first.fill.style.width, "90.00%");
  assert.equal(first.bar.attrs["aria-valuenow"], "90");

  state.downloads.forEach((job) => { job.status = "done"; });
  api.syncDownloadDock();
  assert.equal(dock.hidden, true);
  assert.equal(dock.markup, "");
});

test("dock lists a torrent as a normal job with the torrent type", () => {
  const { api, dock, torrents } = loadDock();
  torrents.push({
    id: "t1", torrent: true, kind: "torrent", title: "Crash Bandicoot",
    status: "downloading", received: 5, total: 10
  });
  api.syncDownloadDock();
  assert.equal(dock.hidden, false);
  assert.equal(dock.cards.length, 1);
  assert.match(dock.markup, /تورنت/);
  assert.match(dock.markup, /50%/);
});

#!/usr/bin/env node
/**
 * Minimal CDP screenshot / evaluate driver for local visual audits.
 * Uses the installed Microsoft Edge (Chromium) in headless mode.
 *
 * Usage:
 *   node tools/cdp-shot.mjs --url http://127.0.0.1:8099/#/dashboard --out shot.png \
 *     [--w 1440] [--h 900] [--wait 1200] [--eval "js"] [--evalfile prep.js] \
 *     [--full] [--dark] [--light] [--json]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EDGE_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      out[key] = next;
      i++;
    } else {
      out[key] = true;
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const url = args.url || 'http://127.0.0.1:8099/';
const outFile = args.out || 'shot.png';
const width = Number(args.w || 1440);
const height = Number(args.h || 900);
const waitMs = Number(args.wait || 1500);
const scale = Number(args.scale || 1);
const browserPath = args.browser || EDGE_CANDIDATES.find((p) => fs.existsSync(p));
if (!browserPath) {
  console.error('No Chromium browser found');
  process.exit(2);
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-shot-'));
const port = 9333 + Math.floor(Math.random() * 500);
const child = spawn(
  browserPath,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--hide-scrollbars',
    '--force-device-scale-factor=' + scale,
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWsUrl() {
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(100);
  }
  throw new Error('CDP endpoint not ready');
}

let ws;
let seq = 0;
const pending = new Map();
const events = [];
function send(method, params = {}, sessionId) {
  const id = ++seq;
  const msg = { id, method, params };
  ws.send(JSON.stringify(msg));
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error('timeout ' + method));
      }
    }, 60000);
  });
}

function onEvent(fn) {
  events.push(fn);
}

async function main() {
  const wsUrl = await getWsUrl();
  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
      else p.resolve(msg.result);
    } else if (msg.method) {
      for (const fn of events) fn(msg);
    }
  });

  await send('Page.enable');
  await send('Runtime.enable');

  if (args.console) {
    onEvent((msg) => {
      if (msg.method === 'Runtime.consoleAPICalled') {
        const type = msg.params.type;
        if (type === 'error' || type === 'warning') {
          const text = (msg.params.args || [])
            .map((a) => a.value ?? a.description ?? a.type)
            .join(' ');
          console.log(`[console.${type}] ${String(text).slice(0, 500)}`);
        }
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        console.log('[pageerror] ' + (d.exception?.description || d.text || '').slice(0, 800));
      }
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        console.log('[log] ' + msg.params.entry.text.slice(0, 500));
      }
    });
    await send('Log.enable');
  }

  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: scale,
    mobile: false,
  });

  const loaded = new Promise((resolve) => {
    onEvent((msg) => {
      if (msg.method === 'Page.loadEventFired') resolve();
    });
  });
  await send('Page.navigate', { url });
  await Promise.race([loaded, sleep(8000)]);
  await sleep(waitMs);

  if (args.evalfile) {
    const src = fs.readFileSync(args.evalfile, 'utf8');
    const r = await send('Runtime.evaluate', {
      expression: `(async () => { ${src} })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (args.json) console.log(JSON.stringify(r.result?.value ?? r, null, 2));
    await sleep(400);
  } else if (args.eval) {
    const r = await send('Runtime.evaluate', {
      expression: `(async () => { ${args.eval} })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (args.json) console.log(JSON.stringify(r.result?.value ?? r, null, 2));
    await sleep(400);
  }

  if (!args['no-shot']) {
    const shot = await send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: Boolean(args.full),
    });
    fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
    fs.writeFileSync(outFile, Buffer.from(shot.data, 'base64'));
    console.log('saved ' + outFile);
  }

  if (args.savehtml) {
    const r = await send('Runtime.evaluate', {
      expression: 'document.documentElement.outerHTML',
      returnByValue: true,
    });
    const html = r.result?.value || '';
    fs.mkdirSync(path.dirname(path.resolve(args.savehtml)), { recursive: true });
    fs.writeFileSync(args.savehtml, html);
    console.log('saved html ' + args.savehtml + ' (' + html.length + ' chars)');
  }

  if (args.dump) {
    const r = await send('Runtime.evaluate', {
      expression: `document.body.innerText.slice(0, 20000)`,
      returnByValue: true,
    });
    console.log(r.result?.value || '');
  }
}

try {
  await main();
} catch (e) {
  console.error('ERROR', e.message);
  process.exitCode = 1;
} finally {
  try { ws?.close(); } catch {}
  try { child.kill(); } catch {}
  await sleep(200);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  process.exit(process.exitCode || 0);
}

#!/usr/bin/env node
/**
 * Attach to an already-running Chromium/Electron CDP endpoint, evaluate a
 * small probe and optionally capture a screenshot.
 *
 * Usage:
 *   node tools/probe-running.mjs --port 9333 [--out shot.png] [--json]
 */
import fs from 'node:fs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, all) => {
    if (cur.startsWith('--')) {
      const next = all[i + 1];
      if (next && !next.startsWith('--')) acc.push([cur.slice(2), next]);
      else acc.push([cur.slice(2), true]);
    }
    return acc;
  }, [])
);
const port = Number(args.port || 9333);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  let targets = [];
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      targets = await res.json();
      if (targets.some((t) => t.type === 'page')) break;
    } catch {}
    await sleep(250);
  }
  const page = targets.find((t) => t.type === 'page');
  if (!page) {
    console.log(JSON.stringify({ ok: false, reason: 'no page target', targets }, null, 2));
    return;
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
    }
  });
  const send = (method, params = {}) => {
    const callId = ++id;
    ws.send(JSON.stringify({ id: callId, method, params }));
    return new Promise((resolve, reject) => {
      pending.set(callId, { resolve, reject });
      setTimeout(() => pending.has(callId) && (pending.delete(callId), reject(new Error('timeout ' + method))), 30000);
    });
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await sleep(1500);
  const result = await send('Runtime.evaluate', {
    expression: `(() => ({
      url: location.href,
      title: document.title,
      ready: Boolean(window.RomShelf && window.RomShelf.state.ready),
      items: window.RomShelf ? window.RomShelf.state.items.length : null,
      view: window.RomShelf ? window.RomShelf.state.view : null,
      versionBadge: (() => {
        const b = [...document.querySelectorAll('.badge')].find((el) => /\\d+\\.\\d+\\.\\d+/.test(el.textContent));
        return b ? b.textContent.trim() : null;
      })(),
      m3: Boolean(window.M3),
      m3Selects: document.querySelectorAll('select[data-m3-enhanced]').length,
      swCache: document.querySelector('link[href*="m3.css"]') ? document.querySelector('link[href*="m3.css"]').getAttribute('href') : null,
      overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      viewport: [window.innerWidth, window.innerHeight]
    }))()`,
    returnByValue: true
  });
  const value = result.result?.value;
  if (args.json) console.log(JSON.stringify(value, null, 2));
  else console.log(value);

  if (args.script) {
    const src = fs.readFileSync(args.script, 'utf8');
    const custom = await send('Runtime.evaluate', {
      expression: `(async () => { ${src} })()`,
      awaitPromise: true,
      returnByValue: true
    });
    console.log(JSON.stringify(custom.result?.value ?? custom, null, 2));
  }

  if (args.out) {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(args.out, Buffer.from(shot.data, 'base64'));
    console.log('saved ' + args.out);
  }
  ws.close();
}

main().catch((e) => {
  console.error('ERROR', e.message);
  process.exitCode = 1;
});

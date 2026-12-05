return await (async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const g = (el, p) => (el ? getComputedStyle(el).getPropertyValue(p).trim() : null);
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x) };
  };

  const report = { width: window.innerWidth, height: window.innerHeight, steps: [] };

  const shot = (label) => {
    const pageTitle = document.querySelector('.page-head h1, .view-head h1, .game-hero h1');
    const nav = document.querySelector('.side-link.active');
    const panel = document.querySelector('.panel');
    const sidebar = document.querySelector('.sidebar');
    report.steps.push({
      label,
      pageTitle: pageTitle ? { size: g(pageTitle, 'font-size'), weight: g(pageTitle, 'font-weight'), lines: Math.round(pageTitle.getBoundingClientRect().height / parseFloat(g(pageTitle, 'line-height') || 1)) } : null,
      nav: nav ? { bg: g(nav, 'background-color'), radius: g(nav, 'border-radius'), box: box(nav) } : null,
      panel: panel ? { bg: g(panel, 'background-color'), radius: g(panel, 'border-radius'), shadow: g(panel, 'box-shadow'), padding: g(panel, 'padding') } : null,
      sidebar: sidebar ? { display: g(sidebar, 'display'), width: box(sidebar)?.w, pos: g(sidebar, 'position'), brandCopy: g(document.querySelector('.brand-copy'), 'display') } : null,
      mobileNav: g(document.querySelector('.mobile-nav'), 'display'),
      menuButton: g(document.querySelector('.topbar-menu'), 'display'),
      contentPad: g(document.querySelector('.content'), 'padding'),
      overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      bodyBg: g(document.body, 'background-color'),
      beforeBg: g(document.body, '::before')
    });
  };

  await sleep(1500);
  shot('dashboard');

  location.hash = '#/settings';
  await sleep(700);
  shot('settings');

  // Select + menu
  const nativeSelect = document.querySelector('select.select');
  report.select = {
    present: Boolean(nativeSelect),
    enhanced: Boolean(nativeSelect?.dataset.m3Enhanced),
    buttonBox: box(document.querySelector('.m3-select-button'))
  };
  const selBtn = document.querySelector('.m3-select-button');
  if (selBtn) {
    selBtn.click();
    await sleep(250);
    const menu = document.querySelector('.m3-menu');
    report.select.menu = menu ? { items: menu.querySelectorAll('.m3-menu-item').length, radius: g(menu, 'border-radius'), bg: g(menu, 'background-color'), box: box(menu), overflowRight: Math.max(0, menu.getBoundingClientRect().right - window.innerWidth) } : null;
    if (menu) {
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await sleep(150);
      report.select.escaped = !document.querySelector('.m3-menu');
    }
  }

  // Download dialog
  location.hash = '#/downloads';
  await sleep(900);
  const dl = document.querySelector('[data-action="open-download"]');
  if (dl) dl.click();
  await sleep(400);
  const modal = document.querySelector('#modalRoot .modal');
  report.dialog = modal ? {
    bg: g(modal, 'background-color'),
    radius: g(modal, 'border-radius'),
    shadow: g(modal, 'box-shadow'),
    box: box(modal),
    maxHeight: g(modal, 'max-height'),
    padding: g(modal, 'padding'),
    scrim: g(document.querySelector('.modal-overlay'), 'background-color'),
    bodyOverflow: g(document.querySelector('.modal-body'), 'overflow-y')
  } : null;
  const close = document.querySelector('#modalRoot [data-action="close-modal"]');
  if (close) close.click();
  await sleep(250);

  // Snackbar via the app's own clear-history action
  const clearHistory = document.querySelector('[data-action="clear-downloads"]');
  if (clearHistory) clearHistory.click();
  await sleep(350);
  const toast = document.querySelector('.toast');
  report.snackbar = toast ? { bg: g(toast, 'background-color'), color: g(toast, 'color'), radius: g(toast, 'border-radius'), box: box(toast) } : null;

  // Tap targets + focus ring
  const small = [];
  document.querySelectorAll('.icon-btn, .btn, .side-link, .mobile-nav a, .filter-chip, .text-btn').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width && r.height && (r.height < 40 || r.width < 40)) small.push({ cls: String(el.className).slice(0, 36), w: Math.round(r.width), h: Math.round(r.height) });
  });
  report.smallTargets = small.slice(0, 10);
  report.smallTargetCount = small.length;
  // Snackbar style probe (the app's own toast is only shown on specific flows)
  const toastRoot = document.querySelector('#toastRoot');
  if (toastRoot && !document.querySelector('.toast')) {
    toastRoot.innerHTML = '<div class="toast success"><span class="toast-icon"></span><span class="toast-copy"><strong>Probe</strong><small>Material 3 snackbar</small></span><button class="toast-action" type="button">Open</button><button class="toast-close" type="button">x</button></div>';
    await sleep(120);
    const probe = document.querySelector('.toast');
    report.snackbar = { bg: g(probe, 'background-color'), color: g(probe, 'color'), radius: g(probe, 'border-radius'), box: box(probe), shadow: g(probe, 'box-shadow') };
    toastRoot.innerHTML = '';
  }

  report.sidebarTransform = g(document.querySelector('.sidebar'), 'transform');
  report.js = { m3: Boolean(window.M3), enhancedSelects: document.querySelectorAll('select[data-m3-enhanced]').length };
  return report;
})();

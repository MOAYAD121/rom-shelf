return await (async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const g = (el, p) => (el ? getComputedStyle(el).getPropertyValue(p).trim() : null);
  const out = {};

  await sleep(1500);

  // --- Select menu: choose the second option and verify app reaction -------
  location.hash = '#/settings';
  await sleep(700);
  const select = document.querySelector('select.select');
  const before = select ? select.value : null;
  const btn = document.querySelector('.m3-select-button');
  if (btn) {
    btn.click();
    await sleep(200);
    const items = Array.from(document.querySelectorAll('.m3-menu-item'));
    out.menuItems = items.map((i) => i.textContent.trim());
    const target = items[1];
    if (target) target.click();
    await sleep(500);
    out.select = {
      before,
      after: select.value,
      buttonValue: btn.querySelector('.m3-select-value').textContent.trim(),
      expanded: btn.getAttribute('aria-expanded'),
      menuRemoved: !document.querySelector('.m3-menu'),
      storedLocale: (() => {
        try {
          const raw = window.localStorage.getItem('rom-shelf') || '';
          return raw.includes('locale') ? 'set' : 'unknown';
        } catch { return 'unavailable'; }
      })()
    };
  }

  // --- Compact: search expands on focus ------------------------------------
  const search = document.querySelector('.search-field');
  const input = document.querySelector('#globalSearch');
  if (search && input) {
    out.searchCollapsed = { w: Math.round(search.getBoundingClientRect().width) };
    input.focus();
    await sleep(250);
    out.searchFocused = {
      w: Math.round(search.getBoundingClientRect().width),
      inputW: Math.round(input.getBoundingClientRect().width),
      opacity: g(input, 'opacity')
    };
    input.blur();
  }

  // --- Drawer opens from the menu button ----------------------------------
  const menuBtn = document.querySelector('[data-action="open-sidebar"]');
  if (menuBtn) {
    menuBtn.click();
    await sleep(400);
    const sidebar = document.querySelector('.sidebar');
    const scrim = document.querySelector('.sidebar-scrim');
    out.drawer = {
      open: document.body.classList.contains('sidebar-open'),
      transform: g(sidebar, 'transform'),
      width: Math.round(sidebar.getBoundingClientRect().width),
      scrim: scrim ? g(scrim, 'display') : null
    };
    const close = document.querySelector('[data-action="close-sidebar"]');
    if (close) close.click();
    await sleep(300);
    out.drawer.closed = !document.body.classList.contains('sidebar-open');
  } else {
    out.drawer = 'no-menu-button';
  }

  // --- Dialog focus containment -------------------------------------------
  location.hash = '#/downloads';
  await sleep(800);
  const dl = document.querySelector('[data-action="open-download"]');
  if (dl) dl.click();
  await sleep(300);
  const modal = document.querySelector('#modalRoot .modal');
  out.modalFocus = modal ? modal.contains(document.activeElement) : null;
  const close = document.querySelector('#modalRoot [data-action="close-modal"]');
  if (close) close.click();

  out.consoleReady = true;
  return out;
})();

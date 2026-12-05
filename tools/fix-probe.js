return await (async () => {
  const s = (m) => new Promise((r) => setTimeout(r, m));
  const g = (el, p) => (el ? getComputedStyle(el).getPropertyValue(p).trim() : null);
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height) };
  };
  const waitFor = async (sel, ms) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const el = document.querySelector(sel);
      if (el) return el;
      await s(250);
    }
    return null;
  };

  await s(1800);
  location.hash = '#/classics';
  await waitFor('[data-action="classic-open"]', 15000);
  await s(600);

  const out = { filterbar: {}, search: {} };

  // --- classics toolbar ---------------------------------------------------
  const bar = document.querySelector('.classics-filterbar');
  out.filterbar = {
    box: box(bar),
    overflow: bar ? Math.max(0, bar.scrollWidth - bar.clientWidth) : null,
    tabs: box(document.querySelector('.classics-filterbar .cfilter-tabs')),
    tabHeights: [...document.querySelectorAll('.classics-filterbar .cfilter-tab')].map((b) => Math.round(b.getBoundingClientRect().height)),
    tabsBelowSelects: (() => {
      const tabs = document.querySelector('.classics-filterbar .cfilter-tabs');
      const firstSelect = document.querySelector('.classics-filterbar .cf-select');
      if (!tabs || !firstSelect) return null;
      return tabs.getBoundingClientRect().top >= firstSelect.getBoundingClientRect().bottom - 4;
    })()
  };
  const searchField = document.querySelector('.classics-search-field');
  const searchInput = searchField?.querySelector('input');
  const searchIcon = searchField?.querySelector('.icon');
  out.search = {
    field: box(searchField),
    input: box(searchInput),
    iconBox: box(searchIcon),
    iconRight: searchIcon ? Math.round(searchIcon.getBoundingClientRect().right) : null,
    inputTextLeft: searchInput ? parseInt(getComputedStyle(searchInput).paddingInlineStart || '0', 10) : null,
    inputW: box(searchInput)?.w,
    placeholder: searchInput?.placeholder
  };

  // --- open game ----------------------------------------------------------
  document.querySelector('[data-action="classic-open"]')?.click();
  await waitFor('#modalRoot .modal.game', 25000);
  await s(900);

  const modal = document.querySelector('.modal.game');
  out.game = {
    modal: box(modal),
    heroCols: g(modal.querySelector('.classic-hero'), 'grid-template-columns'),
    titleSize: g(modal.querySelector('.classic-title'), 'font-size'),
    storyCols: (() => {
      const el = modal.querySelector('.classic-story-columns');
      if (!el) return null;
      const kids = [...el.children].map((k) => ({ cls: k.className.slice(0, 26), box: box(k) }));
      return { columns: g(el, 'grid-template-columns'), kids };
    })(),
    hltbInStory: Boolean(modal.querySelector('.classic-story-columns .hltb-section')),
    sectionToggles: modal.querySelectorAll('.section-toggle-btn').length,
    collapsibleSections: modal.querySelectorAll('.classic-section .section-collapse').length,
    mothdex: {
      present: Boolean(modal.querySelector('.mothdex-links')),
      status: modal.querySelector('.mothdex-status')?.textContent?.trim() || null,
      rows: modal.querySelectorAll('.mothdex-row').length
    },
    urlsFull: (() => {
      const url = modal.querySelector('#classicDownloads .dl-link-url');
      if (!url) return null;
      return { text: url.textContent.trim(), box: box(url), wrap: g(url, 'white-space'), overflow: g(url, 'overflow') };
    })(),
    sectionHeadBadge: (() => {
      const head = modal.querySelector('.classic-shots')?.closest('.classic-section')?.querySelector('.classic-section-head');
      if (!head) return null;
      const h = head.querySelector('h3');
      const b = head.querySelector('.badge');
      return { justify: g(head, 'justify-content'), titleRight: Math.round(h?.getBoundingClientRect().right || 0), badgeRight: Math.round(b?.getBoundingClientRect().right || 0) };
    })(),
    gallery: (() => {
      const grid = modal.querySelector('.classic-shots');
      if (!grid) return null;
      const items = [...grid.children].map((c) => Math.round(c.getBoundingClientRect().top));
      const rows = {};
      items.forEach((t) => (rows[t] = (rows[t] || 0) + 1));
      return { display: g(grid, 'display'), children: grid.children.length, rows };
    })(),
    subtitleRawHtml: /<span/i.test(modal.querySelector('.modal-head p')?.textContent || ''),
    subtitleHtmlChildren: modal.querySelector('.modal-head p .bidi-title') ? true : false
  };

  // collapse the story section and confirm it hides
  const storyHead = modal.querySelector('.classic-story .section-toggle') || modal.querySelector('.classic-section .section-toggle');
  if (storyHead) {
    storyHead.click();
    await s(250);
    out.collapse = {
      collapsed: Boolean(modal.querySelector('.classic-section.is-collapsed')),
      expanded: storyHead.getAttribute('aria-expanded'),
      bodyDisplay: (() => {
        const sec = storyHead.closest('.classic-section');
        const body = sec?.querySelector('.section-collapse');
        return body ? g(body, 'display') : null;
      })()
    };
    storyHead.click();
  }

  // --- lightbox -----------------------------------------------------------
  const img = modal.querySelector('.classic-shots img');
  if (img) {
    img.click();
    await waitFor('#imageLightbox', 4000);
    await s(400);
    const lb = document.querySelector('#imageLightbox');
    const counter = lb?.querySelector('.lightbox-counter');
    out.lightbox = {
      z: g(lb, 'z-index'),
      counter: counter ? { text: counter.textContent, box: box(counter), top: g(counter, 'top'), bottom: g(counter, 'bottom'), height: Math.round(counter.getBoundingClientRect().height) } : null,
      image: box(lb?.querySelector('.lightbox-image')),
      modalHeaderZ: g(modal.querySelector('.modal-head'), 'z-index')
    };
    document.querySelector('[data-action="lightbox-close"]')?.click();
    await s(200);
  }

  out.overflowPage = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
  return out;
})();

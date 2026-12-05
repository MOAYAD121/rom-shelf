return await (async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const g = (el, p) => (el ? getComputedStyle(el).getPropertyValue(p).trim() : null);
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height) };
  };

  await sleep(2600);
  location.hash = '#/classics';
  await sleep(3000);
  document.querySelector('[data-action="classic-open"]')?.click();
  let tries = 0;
  while (tries < 60 && !document.querySelector('#modalRoot .modal.game')) {
    await sleep(300);
    tries++;
  }
  await sleep(900);

  const modal = document.querySelector('#modalRoot .modal.game');
  const out = {
    modalClass: modal ? modal.className : null,
    modal: modal ? { box: box(modal), radius: g(modal, 'border-radius'), padding: g(modal, 'padding') } : null,
    hero: (() => {
      const h = document.querySelector('.modal.game .classic-hero');
      return h ? { display: g(h, 'display'), columns: g(h, 'grid-template-columns'), box: box(h), radius: g(h, 'border-radius') } : null;
    })(),
    cover: box(document.querySelector('.modal.game .classic-main-cover, .modal.game .classic-cover-wrapper')),
    title: (() => {
      const t = document.querySelector('.modal.game .classic-title, .modal.game .classic-hero-info h1, .modal.game .classic-hero-info h2');
      return t ? { text: t.textContent.slice(0, 40), size: g(t, 'font-size') } : null;
    })(),
    facts: {
      count: document.querySelectorAll('.modal.game .classic-facts > div').length,
      columns: g(document.querySelector('.modal.game .classic-facts'), 'grid-template-columns'),
      values: [...document.querySelectorAll('.modal.game .classic-facts dd')].map((d) => d.textContent.trim())
    },
    split: (() => {
      const s = document.querySelector('.game-downloads-split');
      return s ? { columns: g(s, 'grid-template-columns'), box: box(s) } : null;
    })(),
    panes: {
      downloads: box(document.querySelector('.game-downloads-pane')),
      hacks: box(document.querySelector('.game-hacks-pane')),
      hackLinks: [...document.querySelectorAll('.hack-source')].map((a) => ({ name: a.querySelector('strong')?.textContent, href: a.getAttribute('href'), target: a.getAttribute('target') })),
      downloadRows: document.querySelectorAll('#classicDownloads .classic-dl-row').length
    },
    progressBars: document.querySelectorAll('.download-progress').length,
    shots: (() => {
      const s = document.querySelector('.classic-shots');
      return s ? { columns: g(s, 'grid-template-columns'), images: s.querySelectorAll('img').length } : null;
    })(),
    overflowModal: modal ? modal.scrollWidth - modal.clientWidth : null,
    overflowPage: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    h3: (() => { const h = document.querySelector('.classic-section-head h3'); return h ? g(h, 'font-size') : null; })()
  };
  return out;
})();

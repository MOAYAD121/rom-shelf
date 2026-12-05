return await (async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = {};

  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(',').map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p[3] === undefined ? 1 : p[3] };
  };
  const blend = (fg, bg) => ({
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1
  });
  const lum = (c) => {
    const f = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const bgOf = (el) => {
    let node = el;
    let acc = null;
    while (node && node !== document.documentElement) {
      const c = parse(getComputedStyle(node).backgroundColor);
      if (c && c.a > 0) acc = acc ? blend(acc, c) : c;
      if (acc && acc.a >= 1) break;
      node = node.parentElement;
    }
    const root = parse(getComputedStyle(document.body).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };
    return acc ? blend(acc, root) : root;
  };
  const check = () => {
    const issues = [];
    const nodes = document.querySelectorAll('#main h1, #main h2, #main h3, #main h4, #main p, #main span, #main strong, #main small, #main b, .side-link, .topbar h1, .badge, .tag, .btn, .toast-copy strong');
    for (const el of nodes) {
      if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') continue;
      const text = (el.textContent || '').trim();
      if (!text || text.length > 80) continue;
      if (el.children.length && !Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const st = getComputedStyle(el);
      const size = parseFloat(st.fontSize);
      const weight = parseInt(st.fontWeight, 10) || 400;
      const large = size >= 24 || (size >= 18.66 && weight >= 700);
      const fg0 = parse(st.color);
      if (!fg0) continue;
      const bg = bgOf(el);
      const fg = blend(fg0, bg);
      const ratio = (Math.max(lum(fg), lum(bg)) + 0.05) / (Math.min(lum(fg), lum(bg)) + 0.05);
      const threshold = large ? 3 : 4.5;
      if (ratio + 0.01 < threshold) {
        issues.push({ text: text.slice(0, 40), cls: String(el.className).slice(0, 36), size, weight, ratio: Math.round(ratio * 100) / 100, need: threshold, fg: st.color, bg: `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)})` });
      }
    }
    issues.sort((a, b) => a.ratio - b.ratio);
    return { count: issues.length, worst: issues.slice(0, 8) };
  };

  await sleep(1800);
  out.theme = document.documentElement.dataset.theme;
  out.dashboard = check();

  location.hash = '#/classics';
  await sleep(1800);
  out.classics = check();
  out.classicCard = (() => {
    const el = document.querySelector('.classic-card');
    return el ? { box: Math.round(el.getBoundingClientRect().width) + 'x' + Math.round(el.getBoundingClientRect().height) } : null;
  })();

  // Open the first game and report the resulting view
  const first = document.querySelector('[data-action="classic-open"]');
  if (first) { first.click(); await sleep(1800); }
  out.afterOpen = {
    hash: location.hash,
    view: document.body.dataset.view,
    gameHero: Boolean(document.querySelector('.game-hero')),
    gameCover: document.querySelector('.game-hero-cover') ? Math.round(document.querySelector('.game-hero-cover').getBoundingClientRect().width) + 'x' + Math.round(document.querySelector('.game-hero-cover').getBoundingClientRect().height) : null,
    title: document.querySelector('.game-hero-info h1')?.textContent?.slice(0, 40) || null
  };
  out.game = check();

  location.hash = '#/settings';
  await sleep(700);
  out.settings = check();
  return out;
})();

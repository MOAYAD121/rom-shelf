return await (async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(',').map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p[3] === undefined ? 1 : p[3] };
  };
  const blend = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const bgOf = (el) => {
    let node = el, acc = null;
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
    document.querySelectorAll('#main h1, #main h2, #main h3, #main h4, #main p, #main span, #main strong, #main small, #main b, .topbar h1, .topbar-kicker, .badge, .tag, .side-link, .mobile-nav a, .btn, .settings-section .setting-copy small').forEach((el) => {
      if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') return;
      const ownText = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').trim();
      if (!ownText) return;
      const st = getComputedStyle(el);
      if (el.closest('[disabled], .btn:disabled, [aria-disabled="true"]')) return;
      const size = parseFloat(st.fontSize);
      const weight = parseInt(st.fontWeight, 10) || 400;
      const large = size >= 24 || (size >= 18.66 && weight >= 700);
      const fg0 = parse(st.color);
      if (!fg0) return;
      const bg = bgOf(el);
      const fg = blend(fg0, bg);
      const ratio = (Math.max(lum(fg), lum(bg)) + 0.05) / (Math.min(lum(fg), lum(bg)) + 0.05);
      const need = large ? 3 : 4.5;
      if (ratio + 0.01 < need) issues.push({ text: ownText.slice(0, 34), cls: String(el.className).slice(0, 30), size, ratio: Math.round(ratio * 100) / 100, need });
    });
    issues.sort((a, b) => a.ratio - b.ratio);
    return { count: issues.length, worst: issues.slice(0, 6) };
  };

  await sleep(1600);
  const btn = document.querySelector('[data-action="toggle-theme"]');
  if (document.documentElement.dataset.theme !== 'light') { btn?.click(); await sleep(800); }
  const out = { theme: document.documentElement.dataset.theme, pages: [] };
  for (const [hash, label] of [['#/dashboard', 'dashboard'], ['#/classics', 'classics'], ['#/settings', 'settings'], ['#/downloads', 'downloads']]) {
    location.hash = hash;
    await sleep(1600);
    out.pages.push({ label, ...check() });
  }
  return out;
})();

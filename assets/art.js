/* ROM Shelf 4.0 — illustration layer.
   Hand-drawn SVG artwork used across the interface. Everything is inline so it
   inherits the active accent colour and stays crisp at any size. */
(function () {
  "use strict";

  let uid = 0;
  const nextId = (prefix) => prefix + "-" + (++uid);

  function star(x, y, r, cls) {
    return `<path class="${cls || ""}" d="M${x} ${y - r} L${x + r * 0.28} ${y - r * 0.28} L${x + r} ${y} L${x + r * 0.28} ${y + r * 0.28} L${x} ${y + r} L${x - r * 0.28} ${y + r * 0.28} L${x - r} ${y} L${x - r * 0.28} ${y - r * 0.28} Z" />`;
  }

  /* The main dashboard illustration: an arcade cabinet, a shelf of carts and a
     pixel landscape playing on the screen. */
  function heroScene() {
    const sky = nextId("sky");
    const glow = nextId("glow");
    const marquee = nextId("marquee");
    const cartA = nextId("cartA");
    const cartB = nextId("cartB");
    return `
<svg class="art art-hero" viewBox="0 0 620 500" role="img" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="${sky}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="var(--art-sky-1)"/>
      <stop offset="1" stop-color="var(--art-sky-2)"/>
    </linearGradient>
    <linearGradient id="${marquee}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="var(--accent)"/>
      <stop offset="1" stop-color="var(--hot)"/>
    </linearGradient>
    <linearGradient id="${cartA}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="var(--accent)"/>
      <stop offset="1" stop-color="var(--accent-2)"/>
    </linearGradient>
    <linearGradient id="${cartB}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="var(--hot)"/>
      <stop offset="1" stop-color="var(--amber)"/>
    </linearGradient>
    <radialGradient id="${glow}" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="var(--accent)" stop-opacity=".5"/>
      <stop offset="1" stop-color="var(--accent)" stop-opacity="0"/>
    </radialGradient>
    <pattern id="${sky}-dots" width="14" height="14" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1.2" fill="var(--accent)" opacity=".28"/>
    </pattern>
  </defs>

  <circle cx="392" cy="238" r="212" fill="url(#${glow})" class="art-hero-halo"/>
  <circle cx="392" cy="238" r="188" fill="none" stroke="var(--line-strong)" stroke-dasharray="2 10" class="art-hero-ring"/>
  <rect x="212" y="60" width="150" height="120" fill="url(#${sky}-dots)" opacity=".55"/>

  <!-- perspective floor -->
  <g stroke="var(--line)" stroke-width="1.4" opacity=".75">
    <path d="M96 438h452"/>
    <path d="M132 468h380"/>
    <path d="M186 438 130 500M262 438 236 500M338 438 342 500M414 438 448 500M490 438 554 500"/>
  </g>

  <!-- arcade cabinet -->
  <g class="art-cabinet">
    <rect x="322" y="84" width="252" height="352" rx="26" fill="var(--art-cab)" stroke="var(--line-strong)" stroke-width="2"/>
    <rect x="322" y="84" width="252" height="352" rx="26" fill="none" stroke="rgba(255,255,255,.10)" stroke-width="1"/>
    <rect x="344" y="104" width="208" height="52" rx="12" fill="url(#${marquee})"/>
    <text x="448" y="138" text-anchor="middle" font-family="Bahnschrift, 'Segoe UI Variable Display', 'Segoe UI', sans-serif" font-size="21" font-weight="700" letter-spacing="4" fill="var(--accent-ink)">ROM SHELF</text>
    <rect x="344" y="172" width="208" height="152" rx="12" fill="url(#${sky})" stroke="rgba(255,255,255,.16)"/>
    <g clip-path="none">
      <circle cx="500" cy="214" r="20" fill="var(--amber)" opacity=".95"/>
      <path d="M344 300 396 236l38 42 30-30 88 76v26H344z" fill="var(--accent)" opacity=".55"/>
      <path d="M344 316 400 272l44 40 34-24 74 50v12H344z" fill="var(--hot)" opacity=".5"/>
      <g stroke="rgba(255,255,255,.22)" stroke-width="1">
        <path d="M344 286h208M344 304h208M376 258v66M420 244v80M464 250v74M508 240v84"/>
      </g>
      <g fill="#fff" opacity=".9">
        <rect x="360" y="188" width="5" height="5"/><rect x="372" y="196" width="4" height="4"/>
        <rect x="520" y="186" width="5" height="5"/><rect x="508" y="200" width="3" height="3"/>
      </g>
      <text x="448" y="258" text-anchor="middle" font-family="Bahnschrift, 'Segoe UI', sans-serif" font-size="15" font-weight="700" letter-spacing="3" fill="#fff" opacity=".92">PLAYER 1</text>
    </g>
    <rect x="344" y="342" width="208" height="44" rx="12" fill="var(--art-deck)" stroke="var(--line)"/>
    <g>
      <circle cx="378" cy="364" r="11" fill="var(--hot)"/>
      <rect x="375" y="336" width="6" height="22" rx="3" fill="var(--muted)"/>
      <circle cx="424" cy="364" r="8" fill="var(--amber)"/>
      <circle cx="452" cy="364" r="8" fill="var(--lime)"/>
      <circle cx="480" cy="364" r="8" fill="var(--accent)"/>
    </g>
    <rect x="344" y="400" width="208" height="14" rx="7" fill="var(--art-deck)" stroke="var(--line)"/>
    <rect x="428" y="404" width="40" height="4" rx="2" fill="var(--muted-2)"/>
  </g>

  <!-- cartridge shelf, left -->
  <g class="art-carts">
    <g transform="rotate(-9 190 300)">
      <rect x="128" y="196" width="126" height="150" rx="12" fill="url(#${cartA})"/>
      <rect x="128" y="196" width="126" height="150" rx="12" fill="none" stroke="rgba(0,0,0,.25)"/>
      <rect x="144" y="214" width="94" height="72" rx="6" fill="var(--art-cab)" opacity=".78"/>
      <rect x="156" y="230" width="70" height="7" rx="3.5" fill="rgba(255,255,255,.75)"/>
      <rect x="156" y="246" width="46" height="5" rx="2.5" fill="rgba(255,255,255,.45)"/>
      <rect x="156" y="258" width="58" height="5" rx="2.5" fill="rgba(255,255,255,.3)"/>
      <g fill="rgba(0,0,0,.22)">
        <rect x="148" y="304" width="10" height="26" rx="3"/><rect x="164" y="304" width="10" height="26" rx="3"/>
        <rect x="180" y="304" width="10" height="26" rx="3"/><rect x="196" y="304" width="10" height="26" rx="3"/>
      </g>
    </g>
    <g transform="rotate(7 104 336)">
      <rect x="42" y="268" width="118" height="138" rx="12" fill="url(#${cartB})"/>
      <rect x="58" y="286" width="86" height="66" rx="6" fill="var(--art-cab)" opacity=".8"/>
      <rect x="70" y="302" width="60" height="7" rx="3.5" fill="rgba(255,255,255,.8)"/>
      <rect x="70" y="318" width="40" height="5" rx="2.5" fill="rgba(255,255,255,.45)"/>
    </g>
    <g>
      <rect x="196" y="382" width="104" height="26" rx="7" fill="var(--panel-3)" stroke="var(--line)"/>
      <rect x="208" y="392" width="42" height="4" rx="2" fill="var(--muted-2)"/>
    </g>
  </g>

  ${star(268, 118, 9, "art-spark")}
  ${star(566, 300, 7, "art-spark")}
  ${star(74, 180, 6, "art-spark")}
  <circle cx="292" cy="392" r="4" fill="var(--lime)"/>
  <circle cx="586" cy="150" r="3.4" fill="var(--hot)"/>
  <circle cx="62" cy="438" r="3.4" fill="var(--accent)"/>
</svg>`;
  }

  function emptyLibrary() {
    return `
<svg class="art art-empty" viewBox="0 0 320 220" aria-hidden="true" focusable="false">
  <rect x="34" y="40" width="252" height="146" rx="14" fill="var(--panel-2)" stroke="var(--line-strong)"/>
  <path d="M34 110h252M34 150h252" stroke="var(--line)" stroke-width="2"/>
  <g fill="var(--panel-3)" stroke="var(--line)">
    <rect x="52" y="70" width="22" height="40" rx="4"/>
    <rect x="80" y="62" width="22" height="48" rx="4"/>
    <rect x="108" y="76" width="22" height="34" rx="4"/>
    <rect x="196" y="66" width="22" height="44" rx="4"/>
    <rect x="224" y="74" width="22" height="36" rx="4"/>
    <rect x="252" y="60" width="22" height="50" rx="4"/>
  </g>
  <g transform="rotate(-8 168 152)">
    <rect x="130" y="126" width="76" height="58" rx="8" fill="var(--accent)" opacity=".92"/>
    <rect x="142" y="138" width="52" height="26" rx="4" fill="var(--art-cab)" opacity=".6"/>
    <rect x="150" y="146" width="30" height="4" rx="2" fill="#fff" opacity=".8"/>
  </g>
  ${star(70, 44, 8, "art-spark")}
  ${star(268, 196, 6, "art-spark")}
  <circle cx="286" cy="52" r="4" fill="var(--hot)"/>
</svg>`;
  }

  function emptySearch() {
    return `
<svg class="art art-empty" viewBox="0 0 320 220" aria-hidden="true" focusable="false">
  <circle cx="140" cy="104" r="62" fill="none" stroke="var(--line-strong)" stroke-width="10"/>
  <circle cx="140" cy="104" r="46" fill="var(--panel-2)"/>
  <path d="M186 150l42 42" stroke="var(--accent)" stroke-width="14" stroke-linecap="round"/>
  <g fill="var(--panel-3)">
    <rect x="104" y="78" width="30" height="42" rx="5"/>
    <rect x="142" y="70" width="30" height="50" rx="5"/>
  </g>
  <path d="M110 90h18M110 100h12M148 84h18M148 94h12" stroke="var(--muted-2)" stroke-width="3" stroke-linecap="round"/>
  ${star(252, 62, 9, "art-spark")}
  <circle cx="58" cy="170" r="5" fill="var(--hot)"/>
</svg>`;
  }

  function emptyDownloads() {
    return `
<svg class="art art-empty" viewBox="0 0 320 220" aria-hidden="true" focusable="false">
  <rect x="76" y="140" width="168" height="48" rx="12" fill="var(--panel-2)" stroke="var(--line-strong)"/>
  <path d="M160 42v78" stroke="var(--accent)" stroke-width="10" stroke-linecap="round"/>
  <path d="M128 94l32 32 32-32" fill="none" stroke="var(--accent)" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M112 164h96" stroke="var(--muted-2)" stroke-width="6" stroke-linecap="round"/>
  ${star(232, 60, 8, "art-spark")}
  ${star(86, 74, 6, "art-spark")}
</svg>`;
  }

  function spark(kind) {
    const paths = {
      a: "M0 34 L14 26 L28 30 L42 16 L56 21 L70 10 L84 14 L98 4",
      b: "M0 30 L12 32 L24 20 L36 24 L48 12 L60 18 L72 8 L84 13 L98 3",
      c: "M0 32 L16 18 L32 24 L48 12 L64 20 L80 9 L98 6",
      d: "M0 28 L10 14 L22 22 L34 10 L46 18 L58 6 L72 14 L86 8 L98 4"
    };
    return `<svg class="stat-spark" viewBox="0 0 98 38" preserveAspectRatio="none" aria-hidden="true"><path d="${paths[kind] || paths.a}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }

  function logo() {
    return `<svg class="icon brand-glyph" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect x="3" y="4" width="26" height="7" rx="3.5" fill="currentColor" opacity=".95"/>
      <rect x="3" y="14" width="17" height="6" rx="3" fill="currentColor" opacity=".7"/>
      <rect x="3" y="23" width="10" height="5" rx="2.5" fill="currentColor" opacity=".45"/>
      <path d="M23.5 15.5l1.9 4 4.3.5-3.2 2.9.9 4.2-3.9-2.2-3.9 2.2.9-4.2-3.2-2.9 4.3-.5z" fill="currentColor" transform="translate(2 -1) scale(.78)"/>
    </svg>`;
  }

  function shelfDivider() {
    return `<svg class="art-divider" viewBox="0 0 1200 26" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 13h470" stroke="var(--line-strong)" stroke-width="1"/>
      <path d="M730 13h470" stroke="var(--line-strong)" stroke-width="1"/>
      <path d="M600 3l8 10-8 10-8-10z" fill="var(--accent)"/>
      <circle cx="574" cy="13" r="3" fill="var(--line-strong)"/>
      <circle cx="626" cy="13" r="3" fill="var(--line-strong)"/>
    </svg>`;
  }

  window.RomShelfArt = {
    heroScene, emptyLibrary, emptySearch, emptyDownloads, spark, logo, shelfDivider, star
  };
})();

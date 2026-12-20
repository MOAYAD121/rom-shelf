/* ==========================================================================
   ROM Shelf — motion orchestration
   Adds staggered grid timing, scroll reveals for below-the-fold cards, a
   gentle theme-change flash, and page-level micro choreography. All effects
   are skipped when the user prefers reduced motion.
   ========================================================================== */
(() => {
  "use strict";

  // The settings toggle is an explicit opt-out that wins over every effect,
  // including the theme flash and accent pop which are not scroll-driven.
  const reduced = () =>
    document.documentElement.dataset.motion === "off" ||
    Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  const revealObserver =
    "IntersectionObserver" in window
      ? new IntersectionObserver(
          (entries) => {
            entries.forEach((entry) => {
              if (!entry.isIntersecting) return;
              entry.target.classList.add("is-visible");
              revealObserver.unobserve(entry.target);
            });
          },
          { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
        )
      : null;

  function stagger(scope) {
    const grids = scope.querySelectorAll(
      ".rom-grid, .classic-grid, .classic-poster-grid, .system-grid, .quick-grid, .source-grid, .catalog-list, .dl-done-list, .classic-list, .m3-skeleton-grid, .ra-grid"
    );
    grids.forEach((grid) => {
      Array.from(grid.children).forEach((child, index) => {
        if (!(child instanceof HTMLElement)) return;
        child.style.setProperty("--stagger", String(index % 14));
      });
    });
  }

  function reveal(scope) {
    if (!revealObserver || reduced()) return;
    const targets = scope.querySelectorAll(
      "#main > .panel, #main > .settings-grid > .settings-section, .classic-story-columns, .classic-downloads-section, .dl-hero, .dl-done-row, .empty-state, .game-hero, .source-card"
    );
    let below = 0;
    targets.forEach((el) => {
      if (!(el instanceof HTMLElement)) return;
      if (el.classList.contains("m3-reveal") || el.dataset.motionBound === "1") return;
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.92) return;
      el.dataset.motionBound = "1";
      el.classList.add("m3-reveal");
      el.style.setProperty("--m3-reveal-delay", String(below % 8));
      below += 1;
      revealObserver.observe(el);
    });
  }

  let scheduled = 0;
  function enhance(scope) {
    stagger(scope);
    reveal(scope);
  }

  function scheduleEnhance(scope) {
    window.clearTimeout(scheduled);
    scheduled = window.setTimeout(() => {
      if (document.hidden) return;
      enhance(scope || document);
    }, 60);
  }

  function watchVisibility() {
    const sync = () => {
      const hidden = document.hidden;
      // CSS pauses every animation while hidden; JS skips reveal work too.
      document.documentElement.classList.toggle("rs-page-hidden", hidden);
      if (!hidden) scheduleEnhance(document);
    };
    document.addEventListener("visibilitychange", sync);
    sync();
  }

  function watchThemeFlash() {
    let last = document.documentElement.dataset.theme;
    new MutationObserver(() => {
      const next = document.documentElement.dataset.theme;
      if (next === last || reduced()) {
        last = next;
        return;
      }
      last = next;
      const flash = document.createElement("div");
      flash.className = "m3-theme-flash";
      flash.setAttribute("aria-hidden", "true");
      document.body.appendChild(flash);
      window.setTimeout(() => flash.remove(), 620);
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }

  function watchAccents() {
    document.addEventListener(
      "click",
      (event) => {
        const swatch = event.target instanceof Element ? event.target.closest(".accent-swatch") : null;
        if (!swatch || reduced()) return;
        swatch.animate(
          [
            { transform: "scale(1)" },
            { transform: "scale(1.35)", offset: 0.4 },
            { transform: "scale(1)" }
          ],
          { duration: 460, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" }
        );
      },
      true
    );
  }

  function start() {
    enhance(document);
    const main = document.querySelector("#main");
    if (main) {
      new MutationObserver(() => scheduleEnhance(main)).observe(main, { childList: true });
    }
    new MutationObserver(() => scheduleEnhance(document)).observe(document.body, {
      childList: true,
      subtree: false
    });
    window.addEventListener("resize", () => scheduleEnhance(document), { passive: true });
    watchVisibility();
    watchThemeFlash();
    watchAccents();
    document.body.classList.add("motion-ready");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }

  window.UIMotion = { enhance, scheduleEnhance };
})();

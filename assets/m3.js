/* ==========================================================================
   ROM Shelf — Material 3 interaction layer
   Progressive enhancement on top of assets/m3.css.

   What it adds
   --------------------------------------------------------------------------
   * State layers / ripples on every action surface (M3 pressed feedback).
   * Real Material 3 menus for native <select> elements: a combobox button,
     a listbox menu with keyboard navigation, and the native control kept in
     sync so forms, change handlers, and assistive tech keep working.
   * Focus containment + focus restore for dialogs and side sheets.
   * aria-current on the active destination (drawer, rail, navigation bar).

   Every feature is optional: if this file fails to load, the app still works
   with the styled native controls from m3.css.
   ========================================================================== */
(() => {
  "use strict";

  const root = document.documentElement;
  const reducedMotion = () =>
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ------------------------------------------------------------------------
     1. State layers / ripple
     ------------------------------------------------------------------------ */
  const RIPPLE_SELECTOR = [
    ".btn",
    ".icon-btn",
    ".fav-btn",
    ".text-btn",
    ".side-link",
    ".mobile-nav a",
    ".filter-chip",
    ".segmented button",
    ".classic-sort-btn",
    ".classic-sort-option",
    ".modal-option",
    ".m3-menu-item",
    ".quick-card",
    ".system-tile",
    ".root-card",
    ".cfilter-tab",
    ".theme-options button",
    ".toast-action",
    ".lightbox-nav",
    ".lightbox-close",
    ".m3-select-button"
  ].join(",");

  document.addEventListener(
    "pointerdown",
    (event) => {
      if (reducedMotion() || event.button !== 0) return;
      const host = event.target instanceof Element ? event.target.closest(RIPPLE_SELECTOR) : null;
      if (!host || host.disabled || host.getAttribute("aria-disabled") === "true") return;
      const rect = host.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      host.classList.add("m3-ripple-host");
      const ripple = document.createElement("span");
      const size = Math.max(rect.width, rect.height) * 2;
      ripple.className = "m3-ripple";
      ripple.style.width = ripple.style.height = `${size}px`;
      ripple.style.left = `${event.clientX - rect.left - size / 2}px`;
      ripple.style.top = `${event.clientY - rect.top - size / 2}px`;
      ripple.setAttribute("aria-hidden", "true");
      host.appendChild(ripple);
      window.setTimeout(() => ripple.remove(), 620);
    },
    { passive: true }
  );

  /* ------------------------------------------------------------------------
     2. M3 select menus
     ------------------------------------------------------------------------ */
  let openMenu = null; // { select, button, menu, activeIndex }

  function closeMenu(restoreFocus) {
    if (!openMenu) return;
    const { button, menu, select } = openMenu;
    menu.remove();
    button.setAttribute("aria-expanded", "false");
    openMenu = null;
    if (restoreFocus) {
      if (select.isConnected) button.focus({ preventScroll: true });
    }
  }

  function syncSelectLabel(select, button) {
    const option = select.options[select.selectedIndex];
    const value = option ? option.textContent.trim() : "";
    const label = button.querySelector(".m3-select-value");
    if (label) label.textContent = value || "\u2014";
    button.disabled = select.disabled;

    let fieldLabel = "";
    try {
      if (select.id) {
        const explicit = document.querySelector(`label[for="${CSS.escape(select.id)}"]`);
        if (explicit) fieldLabel = explicit.textContent.trim();
      }
      if (!fieldLabel && select.labels && select.labels.length) {
        fieldLabel = Array.from(select.labels).map((node) => node.textContent.trim()).join(" ").trim();
      }
    } catch (_) {
      fieldLabel = "";
    }
    if (!fieldLabel) fieldLabel = select.getAttribute("aria-label") || "";
    button.setAttribute("aria-label", fieldLabel ? `${fieldLabel}: ${value}` : value);
  }

  function positionMenu(menu, button) {
    const rect = button.getBoundingClientRect();
    const margin = 8;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    menu.style.minWidth = `${Math.max(rect.width, 200)}px`;
    const menuRect = menu.getBoundingClientRect();
    let left = rect.left;
    if (left + menuRect.width > viewportW - margin) left = viewportW - menuRect.width - margin;
    if (left < margin) left = margin;
    let top = rect.bottom + 4;
    if (top + menuRect.height > viewportH - margin) {
      top = Math.max(margin, rect.top - menuRect.height - 4);
    }
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  function openSelectMenu(select, button) {
    if (openMenu && openMenu.select === select) {
      closeMenu(true);
      return;
    }
    closeMenu(false);

    const menu = document.createElement("div");
    menu.className = "m3-menu";
    menu.setAttribute("role", "listbox");
    menu.tabIndex = -1;

    const options = Array.from(select.options);
    options.forEach((option, index) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "m3-menu-item";
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(index === select.selectedIndex));
      const text = document.createElement("span");
      text.textContent = option.textContent.trim();
      item.appendChild(text);
      if (index === select.selectedIndex) {
        item.insertAdjacentHTML(
          "beforeend",
          '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="m4.8 12.4 4.6 4.6L19.3 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
        );
      }
      item.addEventListener("click", () => {
        if (select.selectedIndex !== index) {
          select.selectedIndex = index;
          select.dispatchEvent(new Event("input", { bubbles: true }));
          select.dispatchEvent(new Event("change", { bubbles: true }));
        }
        syncSelectLabel(select, button);
        closeMenu(true);
      });
      menu.appendChild(item);
    });

    document.body.appendChild(menu);
    button.setAttribute("aria-expanded", "true");
    positionMenu(menu, button);

    const items = Array.from(menu.querySelectorAll(".m3-menu-item"));
    let active = Math.max(0, select.selectedIndex);
    const setActive = (index) => {
      if (!items.length) return;
      active = (index + items.length) % items.length;
      items.forEach((item, i) => {
        item.classList.toggle("is-active", i === active);
        if (i === active) {
          item.scrollIntoView({ block: "nearest" });
        }
      });
    };
    setActive(active);

    menu.addEventListener("keydown", (event) => {
      switch (event.key) {
        case "ArrowDown":
          event.preventDefault();
          setActive(active + 1);
          break;
        case "ArrowUp":
          event.preventDefault();
          setActive(active - 1);
          break;
        case "Home":
          event.preventDefault();
          setActive(0);
          break;
        case "End":
          event.preventDefault();
          setActive(items.length - 1);
          break;
        case "Enter":
        case " ":
          event.preventDefault();
          items[active]?.click();
          break;
        case "Escape":
          event.preventDefault();
          closeMenu(true);
          break;
        case "Tab":
          closeMenu(false);
          break;
        default:
          break;
      }
    });

    openMenu = { select, button, menu, activeIndex: active };
    menu.focus({ preventScroll: true });
  }

  function enhanceSelect(select) {
    if (!(select instanceof HTMLSelectElement)) return;
    if (select.dataset.m3Enhanced === "1") return;
    if (select.closest(".m3-select")) return;

    select.dataset.m3Enhanced = "1";
    const wrap = document.createElement("div");
    wrap.className = "m3-select";
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "m3-select-button";
    button.setAttribute("role", "combobox");
    button.setAttribute("aria-haspopup", "listbox");
    button.setAttribute("aria-expanded", "false");
    button.innerHTML =
      '<span class="m3-select-value"></span>' +
      '<svg class="icon m3-select-chevron" aria-hidden="true" viewBox="0 0 24 24"><path d="m7 10 5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    wrap.appendChild(button);
    select.classList.add("m3-select-native");
    select.setAttribute("tabindex", "-1");

    syncSelectLabel(select, button);

    button.addEventListener("click", () => {
      if (select.disabled) return;
      openSelectMenu(select, button);
    });

    button.addEventListener("keydown", (event) => {
      if (select.disabled) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openSelectMenu(select, button);
      }
    });

    select.addEventListener("change", () => syncSelectLabel(select, button));
    select.addEventListener("m3:sync", () => syncSelectLabel(select, button));

    // Option lists can be rewritten in place (filters, systems, locales).
    const optionObserver = new MutationObserver(() => syncSelectLabel(select, button));
    optionObserver.observe(select, { childList: true });

    // Keep a programmatic write in sync with the visible value.
    const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
    if (descriptor && descriptor.set && descriptor.configurable) {
      try {
        Object.defineProperty(select, "value", {
          configurable: true,
          get() {
            return descriptor.get.call(this);
          },
          set(next) {
            descriptor.set.call(this, next);
            syncSelectLabel(select, button);
          }
        });
      } catch (_) {
        /* getter/setter override is best-effort */
      }
    }
  }

  function enhanceAllSelects(scope) {
    (scope || document).querySelectorAll("select.select:not([data-m3-enhanced])").forEach(enhanceSelect);
  }

  document.addEventListener("click", (event) => {
    if (!openMenu) return;
    const target = event.target;
    if (openMenu.menu.contains(target) || openMenu.button.contains(target)) return;
    closeMenu(false);
  });

  // Menus close before the app's own Escape handling closes a dialog.
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && openMenu) {
        event.stopPropagation();
        event.preventDefault();
        closeMenu(true);
      }
    },
    true
  );

  window.addEventListener("resize", () => closeMenu(false), { passive: true });
  window.addEventListener(
    "scroll",
    (event) => {
      if (!openMenu) return;
      // A capturing window listener also receives scroll events from the menu
      // itself. Closing on those made long option lists impossible to scroll.
      const target = event.target;
      if (target === openMenu.menu || (target instanceof Node && openMenu.menu.contains(target))) {
        return;
      }
      closeMenu(false);
    },
    { passive: true, capture: true }
  );

  /* ------------------------------------------------------------------------
     3. Focus containment for dialogs and sheets
     ------------------------------------------------------------------------ */
  const FOCUSABLE = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled]):not([type=hidden])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]:not([tabindex='-1'])"
  ].join(",");

  function activeOverlay() {
    const modal = document.querySelector("#modalRoot .modal");
    if (modal) return modal;
    const drawer = document.querySelector("#drawerRoot .drawer");
    if (drawer) return drawer;
    return null;
  }

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    const overlay = activeOverlay();
    if (!overlay) return;
    const nodes = Array.from(overlay.querySelectorAll(FOCUSABLE)).filter(
      (node) => node.offsetParent !== null || node === document.activeElement
    );
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  /* ------------------------------------------------------------------------
     4. Route progress for slow actions
     ------------------------------------------------------------------------ */
  let routeBar = null;
  let routeShowTimer = 0;
  let routeSafetyTimer = 0;

  function ensureRouteBar() {
    if (routeBar && routeBar.isConnected) return routeBar;
    routeBar = document.querySelector(".m3-route-progress");
    if (!routeBar) {
      routeBar = document.createElement("div");
      routeBar.className = "m3-route-progress";
      routeBar.setAttribute("role", "progressbar");
      routeBar.setAttribute("aria-label", "Loading");
      routeBar.setAttribute("aria-hidden", "true");
      document.body.appendChild(routeBar);
    }
    return routeBar;
  }

  function hideRouteProgress() {
    window.clearTimeout(routeShowTimer);
    window.clearTimeout(routeSafetyTimer);
    const bar = ensureRouteBar();
    bar.classList.remove("is-active");
    bar.setAttribute("aria-hidden", "true");
    document.documentElement.removeAttribute("aria-busy");
    const main = document.querySelector("#main");
    if (main) main.removeAttribute("aria-busy");
  }

  function showRouteProgress() {
    window.clearTimeout(routeShowTimer);
    // Do not flash for instant renders.
    routeShowTimer = window.setTimeout(() => {
      const bar = ensureRouteBar();
      bar.classList.add("is-active");
      bar.setAttribute("aria-hidden", "false");
      document.documentElement.setAttribute("aria-busy", "true");
      const main = document.querySelector("#main");
      if (main) main.setAttribute("aria-busy", "true");
    }, 180);
    window.clearTimeout(routeSafetyTimer);
    routeSafetyTimer = window.setTimeout(hideRouteProgress, 30000);
  }

  const SLOW_ACTIONS = [
    '[data-action="classic-open"]',
    '[data-action="classic-search"]',
    '[data-action="dl-open-options"]',
    '[data-action="open-game"]',
    '[data-action="cover-auto"]'
  ].join(",");

  document.addEventListener(
    "click",
    (event) => {
      const trigger = event.target instanceof Element ? event.target.closest(SLOW_ACTIONS) : null;
      if (trigger) showRouteProgress();
    },
    true
  );

  /* ------------------------------------------------------------------------
     5. Destination semantics + theme colour + live region polish
     ------------------------------------------------------------------------ */
  function syncThemeColor() {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) return;
    const surface = getComputedStyle(document.documentElement).getPropertyValue("--md-surface").trim();
    if (surface) meta.setAttribute("content", surface);
  }

  function markCurrentDestination() {
    const active =
      document.querySelector(".side-link.active") ||
      document.querySelector(".mobile-nav a.active");
    if (!active) return;
    document.querySelectorAll(".side-link, .mobile-nav a").forEach((link) => {
      if (link === active || link.dataset.nav === active.dataset.nav) {
        link.setAttribute("aria-current", "page");
      } else {
        link.removeAttribute("aria-current");
      }
    });
  }

  /* ------------------------------------------------------------------------
     5. Boot: observe re-renders
     ------------------------------------------------------------------------ */
  function boot() {
    enhanceAllSelects(document);
    markCurrentDestination();
    syncThemeColor();
    document.body.classList.add("m3-ready");
  }

  const observer = new MutationObserver((mutations) => {
    let needsSelects = false;
    let needsNav = false;
    let overlayOpened = false;
    for (const mutation of mutations) {
      if (mutation.type !== "childList" || !mutation.addedNodes.length) continue;
      for (const node of mutation.addedNodes) {
        if (!(node instanceof Element)) continue;
        if (node.matches?.("select.select") || node.querySelector?.("select.select")) needsSelects = true;
        if (node.matches?.(".side-link, .mobile-nav a") || node.querySelector?.(".side-link, .mobile-nav a")) needsNav = true;
        if (
          node.matches?.(".modal, .drawer, .classic-detail, .m3-loading-block") ||
          node.querySelector?.(".modal, .drawer, .classic-detail")
        ) {
          overlayOpened = true;
        }
      }
    }
    if (needsSelects) enhanceAllSelects(document);
    if (needsNav) markCurrentDestination();
    if (overlayOpened) hideRouteProgress();

    // A re-render can replace the select while its menu is open.
    if (openMenu && (!openMenu.select.isConnected || !openMenu.button.isConnected)) {
      closeMenu(false);
    }
  });

  function start() {
    boot();
    observer.observe(document.body, { childList: true, subtree: true });
    new MutationObserver(syncThemeColor).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-accent"]
    });
    const main = document.querySelector("#main");
    if (main) {
      new MutationObserver(() => hideRouteProgress()).observe(main, { childList: true, subtree: true });
    }
    // The app re-renders the shell on navigation; keep semantics in sync.
    window.addEventListener("hashchange", () => {
      closeMenu(false);
      hideRouteProgress();
      window.setTimeout(markCurrentDestination, 0);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }

  window.M3 = {
    closeMenu,
    enhanceAllSelects,
    markCurrentDestination,
    showRouteProgress,
    hideRouteProgress,
    syncSelect(select) {
      if (select && select.closest(".m3-select")) {
        select.dispatchEvent(new CustomEvent("m3:sync"));
      }
    }
  };
})();

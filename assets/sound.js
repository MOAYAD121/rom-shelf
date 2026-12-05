/* ==========================================================================
   ROM Shelf — interface sound engine
   Small, offline Web Audio cues for taps, navigation, dialogs, toasts and
   downloads. No audio files are downloaded; every cue is synthesized.
   The engine stays silent until the first user gesture (autoplay policy) and
   can be disabled or turned down from Settings.
   ========================================================================== */
(() => {
  "use strict";

  const state = {
    enabled: true,
    volume: 0.5,
    ctx: null,
    master: null,
    unlocked: false
  };

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function ensureContext() {
    if (!state.ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      state.ctx = new Ctor();
      state.master = state.ctx.createGain();
      state.master.gain.value = state.volume * 0.22;
      state.master.connect(state.ctx.destination);
    }
    if (state.ctx.state === "suspended") state.ctx.resume().catch(() => undefined);
    return state.ctx;
  }

  function applyVolume() {
    if (state.master) {
      const now = state.ctx.currentTime;
      state.master.gain.cancelScheduledValues(now);
      state.master.gain.setTargetAtTime(state.volume * 0.22, now, 0.02);
    }
  }

  function tone(freq, start, duration, type, gain, endFreq) {
    const ctx = ensureContext();
    if (!ctx) return;
    const t0 = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + duration);
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain || 0.12), t0 + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(env);
    env.connect(state.master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  const CUES = {
    tap() {
      tone(880, 0, 0.055, "triangle", 0.045, 780);
    },
    nav() {
      tone(520, 0, 0.09, "sine", 0.09, 660);
      tone(780, 0.02, 0.1, "sine", 0.05, 880);
    },
    toggle() {
      tone(660, 0, 0.07, "triangle", 0.08, 880);
    },
    open() {
      tone(392, 0, 0.12, "sine", 0.09, 587);
      tone(587, 0.05, 0.14, "sine", 0.055, 784);
    },
    close() {
      tone(587, 0, 0.1, "sine", 0.075, 392);
    },
    success() {
      tone(523.25, 0, 0.11, "sine", 0.1);
      tone(659.25, 0.09, 0.12, "sine", 0.09);
      tone(783.99, 0.18, 0.18, "sine", 0.08, 880);
    },
    error() {
      tone(233, 0, 0.16, "sawtooth", 0.055, 174);
      tone(174, 0.12, 0.2, "sawtooth", 0.04, 130);
    },
    warn() {
      tone(440, 0, 0.1, "triangle", 0.07, 415);
    },
    info() {
      tone(587, 0, 0.09, "sine", 0.06, 659);
    },
    download() {
      tone(330, 0, 0.1, "triangle", 0.08, 440);
      tone(495, 0.07, 0.12, "triangle", 0.07, 660);
    },
    copy() {
      tone(1046, 0, 0.05, "square", 0.03, 1318);
    }
  };

  function play(name) {
    if (!state.enabled || state.volume <= 0) return;
    if (!state.unlocked) return;
    const cue = CUES[name] || CUES.tap;
    try {
      cue();
    } catch (_) {
      /* Audio is optional. */
    }
  }

  function unlock() {
    if (state.unlocked) return;
    const ctx = ensureContext();
    if (!ctx) return;
    state.unlocked = true;
    applyVolume();
  }

  function configure(settings) {
    if (!settings) return;
    state.enabled = settings.sound !== false;
    const volume = Number(settings.soundVolume);
    state.volume = Number.isFinite(volume) ? clamp(volume, 0, 1) : 0.5;
    if (state.master) applyVolume();
  }

  function soundForAction(action) {
    if (!action) return "tap";
    if (action === "classic-copy" || action === "copy-link" || action === "copy") return "copy";
    if (
      action === "classic-download" ||
      action === "open-download" ||
      action === "retry-download" ||
      action === "start-download"
    ) return "download";
    if (action === "set-theme" || action === "toggle-theme" || action === "set-accent") return "toggle";
    if (action === "classic-search") return "nav";
    return "tap";
  }

  function interactiveTarget(node) {
    if (!(node instanceof Element)) return null;
    return node.closest(
      'button, a[href], .side-link, .mobile-nav a, [data-action], .classic-card, .rom-card, .system-tile, .quick-card, .filter-chip, .m3-menu-item, .section-toggle, .pane-head'
    );
  }

  function onPointerDown(event) {
    unlock();
    const target = interactiveTarget(event.target);
    if (!target || target.disabled) return;
    if (target.closest("input, textarea, select")) return;
    const action = target.getAttribute("data-action") || "";
    play(soundForAction(action));
  }

  function watchToasts() {
    const seen = new WeakSet();
    const scan = () => {
      document.querySelectorAll(".toast").forEach((toast) => {
        if (seen.has(toast)) return;
        seen.add(toast);
        const kind = toast.classList.contains("success")
          ? "success"
          : toast.classList.contains("error")
            ? "error"
            : toast.classList.contains("warn")
              ? "warn"
              : "info";
        play(kind);
      });
    };
    scan();
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  }

  function watchOverlays() {
    let modalOpen = false;
    let drawerOpen = false;
    const check = () => {
      const hasModal = Boolean(document.querySelector("#modalRoot .modal"));
      const hasDrawer = Boolean(document.querySelector("#drawerRoot .drawer"));
      if (hasModal && !modalOpen) play("open");
      if (!hasModal && modalOpen) play("close");
      if (hasDrawer && !drawerOpen) play("open");
      if (!hasDrawer && drawerOpen) play("close");
      modalOpen = hasModal;
      drawerOpen = hasDrawer;
    };
    check();
    new MutationObserver(check).observe(document.body, { childList: true, subtree: true });
  }

  function start() {
    document.addEventListener("pointerdown", onPointerDown, { passive: true, capture: true });
    document.addEventListener("keydown", unlock, { passive: true, once: true });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && state.ctx && state.ctx.state === "suspended") {
        state.ctx.resume().catch(() => undefined);
      }
    });
    watchToasts();
    watchOverlays();
    if (document.body) document.body.classList.add("sound-ready");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }

  window.UISound = {
    play,
    configure,
    setEnabled(enabled) {
      state.enabled = Boolean(enabled);
      if (state.enabled) unlock();
    },
    setVolume(value) {
      state.volume = clamp(Number(value) || 0, 0, 1);
      applyVolume();
    },
    get enabled() {
      return state.enabled;
    },
    get volume() {
      return state.volume;
    }
  };
})();

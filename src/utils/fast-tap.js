/**
 * دين (Deen) — Global Zero-Latency Fast-Tap & Instant Tactile Press Engine
 *
 * Eliminates Android WebView's ~60-150ms synthetic `click` and `:active` delays:
 * 1. Applies `.is-pressed` synchronously on `pointerdown` (0ms visual feedback).
 * 2. Fires fixed-chrome buttons (header, audio player, context bubble) immediately
 *    on `pointerdown` or `pointerup` with zero synthetic click wait, while preserving
 *    100% native scrolling on scrollable lists and preventing ghost-clicks.
 */

const PRESSABLE_SELECTOR = [
  'button',
  'a[href]',
  '.zikr-card',
  '.surah-card',
  '.azkar-editorial-row',
  '.reciter-row__select',
  '.reciter-preview-btn',
  '.story-row',
  '.story-chapter__play',
  '.story-ayah-link',
  '.bubble-btn',
  '.ap-btn',
  '.ap-pill-btn',
  '.icon-btn',
  '.mushaf-nav-btn',
  '.mushaf-theme-chip',
  '.btn',
  '.header-action-pill',
  '.cal-cell',
  '.cal-nav-btn',
  '.tasbeeh-dhikr-chip__main',
  '.adhan-voice-select',
  '.adhan-preview-btn',
  '.floating-dhikr-chip',
  '.juz-card',
  '.rub-card',
  '.bookmark-card',
  '.prayer-row',
  '.prayer-tracker-pill',
  '.theme-mode-btn',
  '.lang-btn',
  '.nav-tab',
  '.khatmah-day-card',
  '.quran-list-tab',
  '.quran-top-btn',
  '.back-btn',
  '.story-back-link',
].join(', ');

const FIXED_INSTANT_SELECTOR = [
  '#theme-toggle-btn',
  '#lang-toggle-btn',
  '.mushaf-header .icon-btn',
  '.ap-btn',
  '.ap-pill-btn',
  '.story-audio-bar button',
].join(', ');

// Elements that already handle pointerdown/touchstart natively or require native browser behavior
const NATIVE_SKIP_SELECTOR = [
  'input',
  'select',
  'textarea',
  'label',
  'a[href^="#/"]',
  '.bottom-nav',
  '.mushaf-viewport',
  '#mushaf-prev-page',
  '#mushaf-next-page',
  '.mushaf-theme-chip',
  '.mushaf-style-card',
  '.mushaf-zoom-step-btn',
  '.mushaf-zoom-step-val',
  '#mushaf-appearance-close',
  '#mushaf-zoom-slider',
  '#btn-mushaf-appearance',
  '#mushaf-sheet-backdrop',
  '#mushaf-zoom-pill',
  '.clock-picker-backdrop',
  '.quran-list-tab',
  '#home-clock-btn',
  '.clock-picker-carousel',
  '#tasbeeh-ring-btn',
  '.pin-input',
].join(', ');

let initialized = false;

export function initFastTap() {
  if (initialized) return;
  initialized = true;

  let pressedEl = null;
  let downTarget = null;
  let downX = 0;
  let downY = 0;
  let downPointerId = null;
  let pendingGhostClick = null;
  let lastScrollAt = 0;
  let isDispatchingFastClick = false;

  // Immediately cancel any pending tap whenever ANY scrollable container moves
  document.addEventListener(
    'scroll',
    () => {
      lastScrollAt = performance.now();
      if (pressedEl || downTarget) {
        clearPressed();
        downTarget = null;
        downPointerId = null;
      }
    },
    { passive: true, capture: true }
  );

  const clearPressed = () => {
    if (pressedEl) {
      pressedEl.classList.remove('is-pressed');
      pressedEl = null;
    }
  };

  const triggerFastClick = (target, clientX = 0, clientY = 0) => {
    if (!target || target.disabled || target.getAttribute('aria-disabled') === 'true') return;
    pendingGhostClick = { target, x: clientX, y: clientY, until: performance.now() + 450 };
    isDispatchingFastClick = true;
    try {
      target.click();
    } finally {
      isDispatchingFastClick = false;
    }
  };

  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      pendingGhostClick = null;
      downX = e.clientX;
      downY = e.clientY;

      // 1. Instant 0ms visual pressed state
      const visualTarget = e.target.closest(PRESSABLE_SELECTOR);
      if (visualTarget && !visualTarget.disabled) {
        clearPressed();
        pressedEl = visualTarget;
        pressedEl.classList.add('is-pressed');
      }

      // Skip elements with dedicated native pointer/touch handlers or form inputs
      if (e.target.closest(NATIVE_SKIP_SELECTOR)) {
        downTarget = null;
        downPointerId = null;
        return;
      }

      const tapTarget = e.target.closest(
        'button, .zikr-card, .context-menu-backdrop, .mushaf-sheet-backdrop, .audio-settings-backdrop, .reciter-row__select, .reciter-preview-btn, .adhan-voice-select, .adhan-preview-btn, .floating-dhikr-chip, .cal-cell, .tasbeeh-dhikr-chip__main, .prayer-tracker-pill, .khatmah-day-card, .quran-top-btn'
      );
      if (!tapTarget) {
        downTarget = null;
        downPointerId = null;
        return;
      }

      // 2. Fire fixed chrome buttons immediately on pointerdown (0ms latency), and scrollable items on pointerup
      if (e.pointerType !== 'mouse') {
        if (e.target.closest(FIXED_INSTANT_SELECTOR)) {
          downTarget = null;
          downPointerId = null;
          triggerFastClick(tapTarget, e.clientX, e.clientY);
          return;
        }
        downTarget = tapTarget;
        downPointerId = e.pointerId;
      } else {
        downTarget = null;
        downPointerId = null;
      }
    },
    { passive: true }
  );

  document.addEventListener(
    'pointermove',
    (e) => {
      if (!pressedEl && !downTarget) return;
      if (downPointerId !== null && e.pointerId !== downPointerId) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 28) {
        clearPressed();
        downTarget = null;
        downPointerId = null;
      }
    },
    { passive: true }
  );

  document.addEventListener(
    'pointerup',
    (e) => {
      if (downPointerId !== null && e.pointerId !== downPointerId) return;
      clearPressed();
      if (!downTarget) return;
      const target = downTarget;
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      downTarget = null;
      downPointerId = null;

      if (dist > 28 || performance.now() - lastScrollAt < 35 || !target.isConnected) return;
      // Bounding-box hit test with 14px margin so .is-pressed scale transforms never drop taps
      const rect = target.getBoundingClientRect();
      if (
        e.clientX < rect.left - 14 ||
        e.clientX > rect.right + 14 ||
        e.clientY < rect.top - 14 ||
        e.clientY > rect.bottom + 14
      ) {
        return;
      }
      triggerFastClick(target, e.clientX, e.clientY);
    },
    { passive: true }
  );

  document.addEventListener(
    'pointercancel',
    () => {
      clearPressed();
      downTarget = null;
      downPointerId = null;
    },
    { passive: true }
  );

  // Suppress ONLY the redundant delayed synthetic click on the SAME originating target
  // or at the exact same screen coordinates if a modal/sheet just opened or closed underneath
  document.addEventListener(
    'click',
    (e) => {
      if (isDispatchingFastClick) return;
      if (pendingGhostClick) {
        if (performance.now() <= pendingGhostClick.until) {
          const sameTarget =
            pendingGhostClick.target &&
            (e.target === pendingGhostClick.target || pendingGhostClick.target.contains(e.target));
          const sameSpot =
            (e.clientX !== 0 || e.clientY !== 0) &&
            Math.hypot(e.clientX - pendingGhostClick.x, e.clientY - pendingGhostClick.y) < 48;
          if (sameTarget || sameSpot) {
            pendingGhostClick = null;
            e.preventDefault();
            e.stopImmediatePropagation();
            return;
          }
        } else {
          pendingGhostClick = null;
        }
      }
    },
    true
  );
}

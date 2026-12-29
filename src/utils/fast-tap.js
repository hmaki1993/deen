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
  '.quran-list-tab',
  '#home-clock-btn',
  '.clock-picker-carousel',
  '#tasbeeh-ring-btn',
  '.pin-input',
].join(', ');

// Fixed non-scrolling controls where firing on pointerdown (0ms) is safe & instant
const INSTANT_DOWN_SELECTOR = [
  '.app-header button',
  '.mushaf-header button',
  '.audio-player button',
  '.audio-settings-card .ap-pill-btn',
  '.context-menu-bubble .bubble-btn',
  '.header-action-pill',
  '.cal-nav-btn',
  '.cal-today-pill',
  '#tafsir-prev-ayah',
  '#tafsir-next-ayah',
  '#tafsir-sheet-close',
  '#tafsir-fs-dec',
  '#tafsir-fs-inc',
  '#tafsir-copy-btn',
  '#close-reciter-modal',
  '#story-fs-dec',
  '#story-fs-inc',
  '#global-story-mp3-open',
  '#global-story-mp3-prev',
  '#global-story-mp3-play',
  '#global-story-mp3-next',
  '#global-story-mp3-speed',
  '#global-story-mp3-stop',
  '#story-mark-read',
  '#bookmarks-sheet-close',
  '#btn-bookmark-current-page',
  '#khatmah-open-modal',
  '#quran-search-toggle',
  '#surah-search-clear',
  '.khatmah-modal-close',
  '.khatmah-preset-btn',
  '#mushaf-jump-page-go',
  '.mushaf-zoom-pill.is-resettable',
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
  let suppressedUntil = 0;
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

  let lastFastTarget = null;
  let lastFastX = 0;
  let lastFastY = 0;

  const triggerFastClick = (target, clientX = 0, clientY = 0) => {
    if (!target || target.disabled || target.getAttribute('aria-disabled') === 'true') return;
    suppressedUntil = performance.now() + 360;
    lastFastTarget = target;
    lastFastX = clientX;
    lastFastY = clientY;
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

      const tapTarget = e.target.closest('button, .zikr-card, .context-menu-backdrop, .mushaf-sheet-backdrop, .audio-settings-backdrop');
      if (!tapTarget) {
        downTarget = null;
        downPointerId = null;
        return;
      }

      // 2. Fixed non-scrolling controls: fire on pointerdown (literal 0ms latency!)
      if (e.pointerType !== 'mouse' && tapTarget.matches(INSTANT_DOWN_SELECTOR)) {
        downTarget = null;
        downPointerId = null;
        triggerFastClick(tapTarget, e.clientX, e.clientY);
        return;
      }

      // 3. All other buttons/cards (scrollable lists, overlays, backdrops): track for 0ms pointerup
      if (e.pointerType !== 'mouse') {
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
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 10) {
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

      if (dist > 10 || performance.now() - lastScrollAt < 140) return;
      // Ensure finger lifted on or inside the same button/card
      if (!target.isConnected || (e.target && !target.contains(e.target))) return;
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

  // Suppress ONLY the redundant delayed synthetic click on the SAME target/coordinates (never swallow taps on other controls!)
  document.addEventListener(
    'click',
    (e) => {
      if (isDispatchingFastClick) return;
      if (performance.now() < suppressedUntil) {
        const sameTarget = lastFastTarget && (e.target === lastFastTarget || lastFastTarget.contains(e.target));
        const sameSpot = Math.hypot((e.clientX || 0) - lastFastX, (e.clientY || 0) - lastFastY) < 28;
        if (sameTarget || sameSpot) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      }
    },
    true
  );
}

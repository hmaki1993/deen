/**
 * دين (Deen) — Open Tasbeeh & Daily Dhikr Calendar Page
 * - Mounts shell once & patches dynamic DOM regions surgically (never wipes custom input or causes flicker)
 * - Circular SVG 100-milestone ring, 2-step reset confirmation, localized numerals
 * - Collapsible Android permissions card once all 3 permissions are granted
 * - Saturday-first monthly calendar matching the Home Screen Widget, with Today button & proportional breakdown bars
 */

import { t, getLang } from '../i18n/index.js';
import { formatNum, escapeHtml } from '../utils/helpers.js';
import { showToast } from '../utils/toast.js';
import {
  isNativeTasbeehAvailable,
  getTasbeehState,
  toggleTasbeehMode,
  selectTasbeehDhikr,
  addCustomDhikr,
  removeCustomDhikr,
  incrementTasbeehManual,
  resetTodayTasbeehDhikr,
  openOverlaySettings,
  requestTasbeehNotifications,
  requestPinTasbeehWidget,
  setTasbeehOverlayAppearance,
  subscribeTasbeehChanges,
} from '../api/tasbeeh.js';

const NOTCH_STYLES = [
  {
    id: 'edge_notch',
    labelKey: 'tasbeeh_style_edge_notch',
    svg: `<svg viewBox="0 0 40 56" width="32" height="44" aria-hidden="true">
      <path d="M40 2 C40 10 34 12 22 12 C16 12 14 14 14 20 L14 34 C14 40 16 42 22 42 C34 42 40 44 40 52 Z" fill="currentColor" opacity="0.92"/>
      <circle cx="27" cy="18" r="4" fill="none" stroke="#FF5A2C" stroke-width="1.8"/>
      <circle cx="27" cy="27" r="4" fill="none" stroke="#E2C992" stroke-width="1.8"/>
      <circle cx="27" cy="36" r="4" fill="none" stroke="#EAB308" stroke-width="1.8"/>
      <circle cx="27" cy="49" r="5" fill="currentColor" opacity="0.92"/>
    </svg>`,
  },
  {
    id: 'slim_edge',
    labelKey: 'tasbeeh_style_slim_edge',
    svg: `<svg viewBox="0 0 40 56" width="32" height="44" aria-hidden="true">
      <path d="M40 6 C40 13 35 15 26 15 C22 15 20 17 20 21 L20 33 C20 37 22 39 26 39 C35 39 40 41 40 48 Z" fill="currentColor" opacity="0.92"/>
      <circle cx="30" cy="24" r="4.2" fill="none" stroke="#E2C992" stroke-width="1.8"/>
      <rect x="24" y="32" width="12" height="3.2" rx="1.6" fill="#CBD5E1" opacity="0.55"/>
      <circle cx="30" cy="46" r="4.2" fill="currentColor" opacity="0.92"/>
    </svg>`,
  },
  {
    id: 'liquid_capsule',
    labelKey: 'tasbeeh_style_liquid_capsule',
    svg: `<svg viewBox="0 0 40 56" width="32" height="44" aria-hidden="true">
      <rect x="9" y="5" width="22" height="46" rx="11" fill="currentColor" opacity="0.88" stroke="#E5C158" stroke-opacity="0.45" stroke-width="1"/>
      <circle cx="20" cy="17" r="7" fill="none" stroke="#E5C158" stroke-width="1.9"/>
      <rect x="13" y="28" width="14" height="5" rx="2.5" fill="none" stroke="#E5C158" stroke-opacity="0.7" stroke-width="1"/>
      <circle cx="20" cy="42" r="5" fill="none" stroke="#FF6B63" stroke-width="1.4"/>
    </svg>`,
  },
  {
    id: 'glow_island',
    labelKey: 'tasbeeh_style_glow_island',
    svg: `<svg viewBox="0 0 40 56" width="32" height="44" aria-hidden="true">
      <rect x="8" y="6" width="24" height="44" rx="7" fill="currentColor" opacity="0.9" stroke="#38BDF8" stroke-width="1.3"/>
      <rect x="13" y="13" width="14" height="4.5" rx="2" fill="#F8FAFC" opacity="0.85"/>
      <rect x="12" y="22" width="16" height="3" rx="1.5" fill="#38BDF8"/>
      <rect x="12" y="29" width="16" height="6" rx="3" fill="#94A3B8" opacity="0.35"/>
      <rect x="12" y="39" width="16" height="6" rx="3" fill="#FF6B63" opacity="0.5"/>
    </svg>`,
  },
];

const NOTCH_COLOR_PRESETS = [
  '#000000',
  '#0B132B',
  '#1A1612',
  '#1F140A',
  '#1E102E',
  '#1C1F26',
  '#2A0B14',
];

const NOTCH_EXTENDED_COLORS = [
  '#0F172A', '#1E3A5F', '#26211A', '#2B2218',
  '#4A3820', '#713F12', '#7C2D12', '#7F1D1D',
  '#831843', '#581C87', '#312E81', '#F8FAFC',
];

function hslToHex(h, s, l) {
  const sNorm = Math.max(0, Math.min(100, s)) / 100;
  const lNorm = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * lNorm - 1)) * sNorm;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lNorm - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToHsl(hex) {
  const clean = String(hex || '#000000').replace('#', '');
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return { h: 210, s: 75, l: 18 };
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
    if (h < 0) h += 360;
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

const RING_RADIUS = 58;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const TASBEEH_UI_CACHE_KEY = 'deen-tasbeeh-ui-cache';

let isMounted = false;
let state = null;
let lastMemoryState = null;
let lastKnownTodayKey = '';
let viewYear = new Date().getFullYear();
let viewMonth = new Date().getMonth();
let selectedDateKey = '';
let permsExpandedManually = false;
let resetConfirmPending = false;
let resetConfirmTimer = null;
let unsubscribeNative = null;
let visibilityRefreshHandler = null;
let rootContainer = null;
let lastPermsSignature = null;
let calendarSyncTimer = null;
let cacheSaveTimer = null;
let pulseResetTimer = null;
let opacitySyncTimer = null;
let colorSyncTimer = null;
let customPaletteOpen = false;

function loadCachedTasbeehState() {
  if (lastMemoryState) return lastMemoryState;
  try {
    const raw = localStorage.getItem(TASBEEH_UI_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      lastMemoryState = parsed;
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function scheduleSaveCachedTasbeehState() {
  if (cacheSaveTimer) clearTimeout(cacheSaveTimer);
  cacheSaveTimer = setTimeout(() => {
    cacheSaveTimer = null;
    if (!state) return;
    try {
      localStorage.setItem(TASBEEH_UI_CACHE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }, 450);
}

function scheduleCalendarCoalescedPatch() {
  if (calendarSyncTimer) return;
  calendarSyncTimer = setTimeout(() => {
    calendarSyncTimer = null;
    if (isMounted && state) {
      patchCalendar();
    }
  }, 240);
}

function formatDateKey(year, monthZeroIndexed, day) {
  return `${year}-${String(monthZeroIndexed + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getDhikrLabelById(id, lang) {
  const fromList = state?.dhikrs?.find((d) => d.id === id);
  if (fromList) return lang === 'ar' ? fromList.labelAr : fromList.labelEn;
  const archived = state?.labelsArchive?.[id];
  if (archived) return lang === 'ar' ? archived.labelAr || id : archived.labelEn || archived.labelAr || id;
  return id;
}

function getDayTotal(dayObj) {
  if (!dayObj || typeof dayObj !== 'object') return 0;
  return Object.values(dayObj).reduce((sum, n) => sum + Math.max(0, Number(n) || 0), 0);
}

function formatMonthTitle(year, monthZeroIndexed, lang) {
  const date = new Date(year, monthZeroIndexed, 1);
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return `${year}-${String(monthZeroIndexed + 1).padStart(2, '0')}`;
  }
}

function formatReadableDate(dateKey, lang) {
  if (!dateKey || !dateKey.includes('-')) return dateKey;
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return dateKey;
  }
}

// Saturday-first weekday headers matching Egyptian/Arab calendars and the Home Screen Widget
function getWeekdayHeaders(lang) {
  if (lang === 'ar') {
    return ['سبت', 'أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة'];
  }
  return ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
}

function computeStrokeOffset(mod100) {
  const ratio = Math.min(1, Math.max(0, mod100 / 100));
  return (RING_CIRCUMFERENCE * (1 - ratio)).toFixed(2);
}

function clearResetConfirm() {
  resetConfirmPending = false;
  if (resetConfirmTimer) {
    clearTimeout(resetConfirmTimer);
    resetConfirmTimer = null;
  }
}

function applyState(nextState) {
  if (!isMounted || !nextState) return;
  const prevToday = lastKnownTodayKey;

  if ((nextState.fastTick || nextState.quickUpdate) && state) {
    // Merge lightweight native updates into existing state in O(1) without wiping calendar/history!
    const todayKey = nextState.todayKey || state.todayKey;
    const dhikrId = nextState.selectedDhikrId || state.selectedDhikrId;
    const countVal = Math.max(0, Number(nextState.todayCount) || 0);
    const totalVal = Math.max(0, Number(nextState.todayTotal) || 0);

    // Protect optimistic UI increments from stale out-of-order resolves on the same day & dhikr
    const sameDhikrAndDay = dhikrId === state.selectedDhikrId && todayKey === state.todayKey;
    const effectiveCount =
      nextState.fastTick && sameDhikrAndDay ? Math.max(countVal, Number(state.todayCount) || 0) : countVal;
    const effectiveTotal =
      nextState.fastTick && sameDhikrAndDay ? Math.max(totalVal, Number(state.todayTotal) || 0) : totalVal;

    state.active = Boolean(nextState.active);
    state.todayKey = todayKey;
    state.selectedDhikrId = dhikrId;
    if (nextState.selectedLabelAr) state.selectedLabelAr = nextState.selectedLabelAr;
    if (nextState.selectedLabelEn) state.selectedLabelEn = nextState.selectedLabelEn;
    state.todayCount = effectiveCount;
    state.todayTotal = effectiveTotal;

    if (typeof nextState.overlayGranted === 'boolean') state.overlayGranted = nextState.overlayGranted;
    if (typeof nextState.accessibilityGranted === 'boolean') {
      state.accessibilityGranted = nextState.accessibilityGranted;
    }
    if (typeof nextState.notificationsGranted === 'boolean') {
      state.notificationsGranted = nextState.notificationsGranted;
    }
    if (typeof nextState.overlayStyle === 'string') {
      state.overlayStyle = nextState.overlayStyle;
    }
    if (typeof nextState.overlayOpacity === 'number') {
      state.overlayOpacity = nextState.overlayOpacity;
    }
    if (typeof nextState.overlayColor === 'string') {
      state.overlayColor = nextState.overlayColor;
    }

    if (Array.isArray(state.dhikrs)) {
      const chipEntry = state.dhikrs.find((d) => d.id === dhikrId);
      if (chipEntry) chipEntry.todayCount = effectiveCount;
    }
    if (!state.history) state.history = {};
    if (!state.history[todayKey]) state.history[todayKey] = {};
    state.history[todayKey][dhikrId] = effectiveCount;

    if (todayKey) {
      if (prevToday && prevToday !== todayKey && selectedDateKey === prevToday) {
        const [y, m] = todayKey.split('-').map(Number);
        viewYear = y;
        viewMonth = (m || 1) - 1;
        selectedDateKey = todayKey;
      }
      lastKnownTodayKey = todayKey;
    }

    patchHero();
    patchDhikrGridCountsAndSelection();
    patchAppearanceCard();
    if (isNativeTasbeehAvailable()) {
      patchPermissions();
    }
    patchTodayCalendarCellFast(todayKey, effectiveTotal);
    scheduleCalendarCoalescedPatch();
    scheduleSaveCachedTasbeehState();
    return;
  }

  state = nextState;
  lastMemoryState = nextState;

  if (nextState.todayKey) {
    // Auto-follow midnight rollover if user was viewing the previous "today"
    if (prevToday && prevToday !== nextState.todayKey && selectedDateKey === prevToday) {
      const [y, m] = nextState.todayKey.split('-').map(Number);
      viewYear = y;
      viewMonth = (m || 1) - 1;
      selectedDateKey = nextState.todayKey;
    }
    lastKnownTodayKey = nextState.todayKey;
  }

  patchUI();
  scheduleSaveCachedTasbeehState();
}

function loadCachedTasbeehStateLocal(todayKey) {
  const cached = loadCachedTasbeehState();
  if (!cached) return null;
  if (cached.todayKey && cached.todayKey !== todayKey) {
    return {
      ...cached,
      active: false,
      todayKey,
      todayCount: 0,
      todayTotal: 0,
      dhikrs: Array.isArray(cached.dhikrs)
        ? cached.dhikrs.map((d) => ({ ...d, todayCount: 0 }))
        : [],
    };
  }
  return cached;
}

let isTabActive = false;
let mutationEpoch = 0;
let pendingDelDhikrId = null;
let pendingDelDhikrTimer = null;

export async function render(container) {
  cleanup();
  isMounted = true;
  isTabActive = false;
  rootContainer = container;
  permsExpandedManually = false;
  lastPermsSignature = null;

  const now = new Date();
  viewYear = now.getFullYear();
  viewMonth = now.getMonth();
  selectedDateKey = formatDateKey(viewYear, viewMonth, now.getDate());

  // Render immediately from localStorage cache on Frame 0 (zero blank screen wait!)
  const cached = loadCachedTasbeehStateLocal(selectedDateKey);
  state = cached || {
    active: false,
    todayKey: selectedDateKey,
    selectedDhikrId: 'istighfar',
    selectedLabelAr: 'أستغفر الله',
    selectedLabelEn: 'Astaghfirullah',
    todayCount: 0,
    todayTotal: 0,
    dhikrs: [],
    history: {},
    labelsArchive: {},
  };
  if (state?.todayKey) {
    lastKnownTodayKey = state.todayKey;
    selectedDateKey = state.todayKey;
    const [y, m] = state.todayKey.split('-').map(Number);
    viewYear = y;
    viewMonth = (m || 1) - 1;
  }
  renderShell();
  patchUI();

  // Subscribe & sync live native state concurrently (guard against rapid re-mount listener leaks!)
  const prevUnsub = unsubscribeNative;
  unsubscribeNative = null;
  if (typeof prevUnsub === 'function') {
    try { prevUnsub(); } catch {}
  }
  const myMountToken = Symbol('tasbeehMount');
  container._tasbeehMountToken = myMountToken;
  subscribeTasbeehChanges((newState) => {
    if (isMounted && container._tasbeehMountToken === myMountToken) applyState(newState);
  }).then((unsub) => {
    if (isMounted && container._tasbeehMountToken === myMountToken) {
      unsubscribeNative = unsub;
    } else if (typeof unsub === 'function') {
      unsub();
    }
  });

  visibilityRefreshHandler = async () => {
    if (!isMounted || !isTabActive || document.visibilityState === 'hidden') return;
    const reqEpoch = mutationEpoch;
    try {
      const latest = await getTasbeehState();
      if (isMounted && reqEpoch === mutationEpoch && latest) applyState(latest);
    } catch {}
  };
  document.addEventListener('visibilitychange', visibilityRefreshHandler);
  window.addEventListener('focus', visibilityRefreshHandler);

  const initEpoch = mutationEpoch;
  getTasbeehState()
    .then((fresh) => {
      if (isMounted && initEpoch === mutationEpoch && fresh) applyState(fresh);
    })
    .catch(() => {});
}

/**
 * Renders the static skeleton ONCE on mount so inputs, scroll position, and animations
 * are never destroyed during live volume presses or state updates.
 */
function renderShell() {
  if (!rootContainer) return;
  const isNative = isNativeTasbeehAvailable();

  rootContainer.innerHTML = `
    <div class="page page--tasbeeh fade-in">
      <div class="page-header page-header--spread">
        <h2 class="page-title">${t('tasbeeh_title')}</h2>
        ${
          isNative
            ? `<button type="button" id="tasbeeh-pin-widget" class="header-action-pill">📌 ${t('tasbeeh_add_widget')}</button>`
            : ''
        }
      </div>

      <!-- ✦ Hero Counter Card (patched in place) ✦ -->
      <section class="tasbeeh-hero glass-card" id="tasbeeh-hero-card">
        <div class="tasbeeh-hero__top">
          <span class="tasbeeh-status-pill" id="tasbeeh-status-pill">
            <span class="tasbeeh-status-dot"></span>
            <span id="tasbeeh-status-label"></span>
          </span>
          <span class="tasbeeh-total-chip">
            ${t('tasbeeh_today_total')}: <strong id="tasbeeh-today-total">0</strong>
          </span>
        </div>

        <div class="tasbeeh-hero__dhikr" id="tasbeeh-selected-dhikr"></div>

        <button type="button" class="tasbeeh-ring-tap" id="tasbeeh-ring-btn" aria-label="${t('tasbeeh_tap_plus')}">
          <svg class="tasbeeh-ring-svg" viewBox="0 0 132 132" aria-hidden="true">
            <circle class="tasbeeh-ring-track" cx="66" cy="66" r="${RING_RADIUS}" />
            <circle
              class="tasbeeh-ring-progress"
              id="tasbeeh-ring-progress"
              cx="66"
              cy="66"
              r="${RING_RADIUS}"
              stroke-dasharray="${RING_CIRCUMFERENCE.toFixed(2)}"
              stroke-dashoffset="${RING_CIRCUMFERENCE.toFixed(2)}"
            />
          </svg>
          <span class="tasbeeh-ring-count" id="tasbeeh-hero-count" dir="ltr">0</span>
          <span class="tasbeeh-ring-hint">+${formatNum(1)}</span>
        </button>

        <div class="tasbeeh-hero__meta">
          <span>${t('tasbeeh_next_100')}: <strong id="tasbeeh-rem-100">100</strong></span>
          <span>•</span>
          <span>${t('tasbeeh_hundreds_done')}: <strong id="tasbeeh-hundreds">0</strong></span>
        </div>

        <div class="tasbeeh-hero__actions">
          <button type="button" id="tasbeeh-toggle-mode" class="btn btn--primary tasbeeh-toggle-btn"></button>
          <div class="tasbeeh-hero__subactions">
            <button type="button" id="tasbeeh-manual-inc" class="btn btn--secondary tasbeeh-subbtn">+${formatNum(1)} ${t('tasbeeh_tap_plus')}</button>
            <button type="button" id="tasbeeh-reset-current" class="btn btn--secondary tasbeeh-subbtn tasbeeh-reset-btn" aria-label="${t('tasbeeh_reset_today')}">
              ${t('tasbeeh_reset_today')}
            </button>
          </div>
        </div>
      </section>

      <!-- ✦ Dhikr Selector & Custom Dhikr (input stays mounted forever!) ✦ -->
      <section class="tasbeeh-section glass-card">
        <div class="tasbeeh-section__head">
          <h3 class="tasbeeh-section__title">${t('tasbeeh_select_dhikr')}</h3>
        </div>

        <div class="tasbeeh-dhikr-grid" id="tasbeeh-dhikr-grid"></div>

        <form id="tasbeeh-custom-form" class="tasbeeh-custom-form">
          <input
            type="text"
            id="tasbeeh-custom-input"
            class="tasbeeh-custom-input"
            maxlength="80"
            placeholder="${t('tasbeeh_add_custom_placeholder')}"
          />
          <button type="submit" class="btn btn--primary tasbeeh-custom-submit">${t('tasbeeh_add_custom_btn')}</button>
        </form>
      </section>

      <!-- ✦ Floating Notch Appearance Card (Android only) ✦ -->
      ${isNative ? `<section class="tasbeeh-section glass-card tasbeeh-appearance-card" id="tasbeeh-appearance-card">` : `<section class="tasbeeh-section glass-card tasbeeh-appearance-card hidden" id="tasbeeh-appearance-card">`}
        <div class="tasbeeh-section__head">
          <h3 class="tasbeeh-section__title">${t('tasbeeh_notch_customize_title')}</h3>
        </div>

        <div class="tasbeeh-appearance-group">
          <span class="tasbeeh-appearance-label">${t('tasbeeh_notch_shape')}</span>
          <div class="tasbeeh-style-grid" id="tasbeeh-style-grid">
            ${NOTCH_STYLES.map(
              (s) => `
              <button type="button" class="tasbeeh-style-option" data-notch-style="${s.id}">
                <span class="tasbeeh-style-preview">${s.svg}</span>
                <span class="tasbeeh-style-name">${t(s.labelKey)}</span>
              </button>
            `
            ).join('')}
          </div>
        </div>

        <div class="tasbeeh-appearance-group">
          <span class="tasbeeh-appearance-label">${t('tasbeeh_notch_color')}</span>
          <div class="tasbeeh-color-row" id="tasbeeh-color-row">
            ${NOTCH_COLOR_PRESETS.map(
              (hex) => `
              <button
                type="button"
                class="tasbeeh-color-swatch"
                data-notch-color="${hex}"
                style="background:${hex}"
                aria-label="${hex}"
              ></button>
            `
            ).join('')}
            <button
              type="button"
              id="tasbeeh-custom-color-toggle"
              class="tasbeeh-color-custom"
              aria-label="${t('tasbeeh_notch_custom_color')}"
              title="${t('tasbeeh_notch_custom_color')}"
            >
              <span>+</span>
            </button>
          </div>
          <div class="tasbeeh-custom-palette" id="tasbeeh-custom-palette" hidden>
            <div class="tasbeeh-custom-palette__grid">
              ${NOTCH_EXTENDED_COLORS.map(
                (hex) => `
                <button
                  type="button"
                  class="tasbeeh-color-swatch tasbeeh-color-swatch--sm"
                  data-notch-color="${hex}"
                  style="background:${hex}"
                  aria-label="${hex}"
                ></button>
              `
              ).join('')}
            </div>
            <div class="tasbeeh-custom-palette__sliders">
              <div class="tasbeeh-palette-preview-row">
                <span class="tasbeeh-palette-dot" id="tasbeeh-palette-dot"></span>
                <code class="tasbeeh-palette-hex" id="tasbeeh-palette-hex" dir="ltr">#000000</code>
              </div>
              <input
                type="range"
                id="tasbeeh-hue-slider"
                class="tasbeeh-hue-slider"
                min="0"
                max="359"
                step="1"
                value="210"
              />
              <input
                type="range"
                id="tasbeeh-light-slider"
                class="tasbeeh-light-slider"
                min="6"
                max="92"
                step="1"
                value="16"
              />
            </div>
          </div>
        </div>

        <div class="tasbeeh-appearance-group">
          <div class="tasbeeh-opacity-head">
            <span class="tasbeeh-appearance-label">${t('tasbeeh_notch_opacity')}</span>
            <strong class="tasbeeh-opacity-val" id="tasbeeh-opacity-val" dir="ltr">100%</strong>
          </div>
          <input
            type="range"
            id="tasbeeh-opacity-slider"
            class="tasbeeh-opacity-slider"
            min="25"
            max="100"
            step="1"
            value="100"
          />
        </div>
      </section>

      <!-- ✦ Android Setup Card (auto-collapses when all 3 granted) ✦ -->
      ${isNative ? '<div id="tasbeeh-perms-host"></div>' : ''}

      <!-- ✦ Interactive Daily Dhikr Calendar ✦ -->
      <div id="tasbeeh-calendar-host"></div>
    </div>
  `;

  bindStaticEvents();
}

function bindStaticEvents() {
  document.getElementById('tasbeeh-toggle-mode')?.addEventListener('click', async () => {
    mutationEpoch++;
    if (state) {
      state.active = !state.active;
      patchHero();
    }
    try {
      const updated = await toggleTasbeehMode();
      applyState(updated);
    } catch {
      getTasbeehState().then((s) => s && applyState(s)).catch(() => {});
    }
  });

  const handleManualInc = async () => {
    mutationEpoch++;
    const ringBtn = document.getElementById('tasbeeh-ring-btn');
    if (ringBtn) {
      ringBtn.classList.add('pulse');
      if (pulseResetTimer) clearTimeout(pulseResetTimer);
      pulseResetTimer = setTimeout(() => {
        pulseResetTimer = null;
        ringBtn.classList.remove('pulse');
      }, 95);
    }
    if (state) {
      const todayKey = state.todayKey || lastKnownTodayKey;
      const dhikrId = state.selectedDhikrId;
      state.todayCount = Math.max(0, Number(state.todayCount) || 0) + 1;
      state.todayTotal = Math.max(0, Number(state.todayTotal) || 0) + 1;
      const chipEntry = state.dhikrs?.find((d) => d.id === dhikrId);
      if (chipEntry) chipEntry.todayCount = state.todayCount;
      if (todayKey && dhikrId) {
        if (!state.history) state.history = {};
        if (!state.history[todayKey]) state.history[todayKey] = {};
        state.history[todayKey][dhikrId] = state.todayCount;
      }
      patchHero();
      patchDhikrGridCountsAndSelection();
      patchTodayCalendarCellFast(todayKey, state.todayTotal);
      scheduleCalendarCoalescedPatch();
    }
    try {
      const updated = await incrementTasbeehManual();
      if (isNativeTasbeehAvailable()) applyState(updated);
    } catch {
      getTasbeehState().then((s) => s && applyState(s)).catch(() => {});
    }
  };

  document.getElementById('tasbeeh-ring-btn')?.addEventListener('click', handleManualInc);
  document.getElementById('tasbeeh-manual-inc')?.addEventListener('click', handleManualInc);

  // Two-step confirmation to prevent accidental reset of today's count
  document.getElementById('tasbeeh-reset-current')?.addEventListener('click', async () => {
    if (!state?.selectedDhikrId) return;
    if ((Number(state.todayCount) || 0) <= 0) return;

    if (!resetConfirmPending) {
      resetConfirmPending = true;
      updateResetButtonVisual();
      resetConfirmTimer = setTimeout(() => {
        resetConfirmPending = false;
        updateResetButtonVisual();
      }, 3500);
      return;
    }

    clearResetConfirm();
    updateResetButtonVisual();
    mutationEpoch++;
    try {
      const updated = await resetTodayTasbeehDhikr(state.selectedDhikrId);
      showToast(t('azkar_reset_done'), 'info', 1800);
      applyState(updated);
    } catch {
      getTasbeehState().then((s) => s && applyState(s)).catch(() => {});
    }
  });

  document.getElementById('tasbeeh-pin-widget')?.addEventListener('click', async () => {
    try {
      const res = await requestPinTasbeehWidget();
      if (res?.supported) {
        showToast(t('tasbeeh_widget_pin_sent'), 'success', 3200);
      } else {
        showToast(t('tasbeeh_widget_pin_manual'), 'info', 4500);
      }
    } catch {
      showToast(t('tasbeeh_widget_pin_manual'), 'info', 4500);
    }
  });

  // Delegated click handler on Dhikr grid
  document.getElementById('tasbeeh-dhikr-grid')?.addEventListener('click', async (e) => {
    const delBtn = e.target.closest('[data-remove-dhikr]');
    if (delBtn) {
      e.stopPropagation();
      const id = delBtn.dataset.removeDhikr;
      if (!id) return;
      if (pendingDelDhikrId !== id) {
        pendingDelDhikrId = id;
        delBtn.textContent = getLang() === 'ar' ? '؟' : '?';
        if (pendingDelDhikrTimer) clearTimeout(pendingDelDhikrTimer);
        pendingDelDhikrTimer = setTimeout(() => {
          pendingDelDhikrId = null;
          pendingDelDhikrTimer = null;
          delBtn.textContent = '×';
        }, 2500);
        return;
      }
      if (pendingDelDhikrTimer) {
        clearTimeout(pendingDelDhikrTimer);
        pendingDelDhikrTimer = null;
      }
      pendingDelDhikrId = null;
      clearResetConfirm();
      mutationEpoch++;
      try {
        const updated = await removeCustomDhikr(id);
        applyState(updated);
      } catch {}
      return;
    }
    const selBtn = e.target.closest('[data-select-dhikr]');
    if (selBtn) {
      const id = selBtn.dataset.selectDhikr;
      if (!id) return;
      clearResetConfirm();
      mutationEpoch++;
      try {
        const updated = await selectTasbeehDhikr(id);
        applyState(updated);
      } catch {}
    }
  });

  document.getElementById('tasbeeh-custom-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('tasbeeh-custom-input');
    const val = input?.value?.trim();
    if (!val) return;
    input.value = '';
    clearResetConfirm();
    mutationEpoch++;
    try {
      const updated = await addCustomDhikr(val);
      applyState(updated);
    } catch {}
  });

  // Delegated click handler on Notch Appearance style buttons
  document.getElementById('tasbeeh-style-grid')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-notch-style]');
    if (!btn) return;
    const style = btn.dataset.notchStyle;
    if (!style) return;
    if (state) {
      state.overlayStyle = style;
      patchAppearanceCard();
    }
    try {
      const updated = await setTasbeehOverlayAppearance({ style });
      applyState(updated);
    } catch {}
  });

  // Delegated click handler on Color preset & extended swatches
  document.getElementById('tasbeeh-appearance-card')?.addEventListener('click', async (e) => {
    const toggleBtn = e.target.closest('#tasbeeh-custom-color-toggle');
    if (toggleBtn) {
      customPaletteOpen = !customPaletteOpen;
      patchAppearanceCard();
      return;
    }
    const swatch = e.target.closest('[data-notch-color]');
    if (!swatch) return;
    const color = swatch.dataset.notchColor;
    if (!color) return;
    if (state) {
      state.overlayColor = color;
      patchAppearanceCard();
    }
    try {
      const updated = await setTasbeehOverlayAppearance({ color });
      applyState(updated);
    } catch {}
  });

  // Custom in-app Hue & Brightness sliders (zero native WebView color-dialog glitches)
  const hueSlider = document.getElementById('tasbeeh-hue-slider');
  const lightSlider = document.getElementById('tasbeeh-light-slider');
  const syncCustomHsl = (immediate) => {
    const h = Number(hueSlider?.value) || 0;
    const l = Number(lightSlider?.value) || 16;
    const s = l <= 8 ? 30 : l >= 88 ? 25 : 78;
    const color = hslToHex(h, s, l);
    if (state) state.overlayColor = color;
    patchAppearanceCard(true);
    if (immediate) {
      if (colorSyncTimer) {
        clearTimeout(colorSyncTimer);
        colorSyncTimer = null;
      }
      setTasbeehOverlayAppearance({ color }).catch(() => {});
      return;
    }
    if (!colorSyncTimer) {
      colorSyncTimer = setTimeout(() => {
        colorSyncTimer = null;
        if (state) {
          setTasbeehOverlayAppearance({ color: state.overlayColor }).catch(() => {});
        }
      }, 45);
    }
  };
  hueSlider?.addEventListener('input', () => syncCustomHsl(false));
  hueSlider?.addEventListener('change', () => syncCustomHsl(true));
  lightSlider?.addEventListener('input', () => syncCustomHsl(false));
  lightSlider?.addEventListener('change', () => syncCustomHsl(true));

  // Live Opacity slider (throttled live update during drag + final commit)
  const opacitySlider = document.getElementById('tasbeeh-opacity-slider');
  const sendOpacity = (pctVal, immediate) => {
    const clampedPct = Math.max(25, Math.min(100, Number(pctVal) || 100));
    const opacity = clampedPct / 100;
    if (state) state.overlayOpacity = opacity;
    const valEl = document.getElementById('tasbeeh-opacity-val');
    if (valEl) valEl.textContent = `${Math.round(clampedPct)}%`;
    if (immediate) {
      if (opacitySyncTimer) {
        clearTimeout(opacitySyncTimer);
        opacitySyncTimer = null;
      }
      setTasbeehOverlayAppearance({ opacity }).catch(() => {});
      return;
    }
    if (!opacitySyncTimer) {
      opacitySyncTimer = setTimeout(() => {
        opacitySyncTimer = null;
        if (state) {
          setTasbeehOverlayAppearance({ opacity: state.overlayOpacity }).catch(() => {});
        }
      }, 35);
    }
  };
  opacitySlider?.addEventListener('input', (e) => sendOpacity(e.target.value, false));
  opacitySlider?.addEventListener('change', (e) => sendOpacity(e.target.value, true));

  // Delegated click handler on Permissions host
  document.getElementById('tasbeeh-perms-host')?.addEventListener('click', async (e) => {
    if (e.target.closest('#perm-toggle-expand')) {
      permsExpandedManually = !permsExpandedManually;
      patchPermissions();
      return;
    }
    if (e.target.closest('#perm-btn-overlay')) {
      openOverlaySettings().catch(() => {});
      return;
    }
    if (e.target.closest('#perm-btn-notif')) {
      try {
        const updated = await requestTasbeehNotifications();
        applyState(updated);
      } catch {}
    }
  });

  // Delegated click handler on Calendar host
  document.getElementById('tasbeeh-calendar-host')?.addEventListener('click', (e) => {
    if (e.target.closest('#cal-prev-month')) {
      viewMonth--;
      if (viewMonth < 0) {
        viewMonth = 11;
        viewYear--;
      }
      const prefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-`;
      selectedDateKey = state?.todayKey?.startsWith(prefix) ? state.todayKey : `${prefix}01`;
      patchCalendar();
      return;
    }
    if (e.target.closest('#cal-next-month')) {
      viewMonth++;
      if (viewMonth > 11) {
        viewMonth = 0;
        viewYear++;
      }
      const prefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-`;
      selectedDateKey = state?.todayKey?.startsWith(prefix) ? state.todayKey : `${prefix}01`;
      patchCalendar();
      return;
    }
    if (e.target.closest('#cal-today-btn')) {
      const todayKey = state?.todayKey || formatDateKey(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
      const [y, m] = todayKey.split('-').map(Number);
      viewYear = y;
      viewMonth = (m || 1) - 1;
      selectedDateKey = todayKey;
      patchCalendar();
      return;
    }
    const dayCell = e.target.closest('[data-cal-date]');
    if (dayCell) {
      const key = dayCell.dataset.calDate;
      if (key) {
        selectedDateKey = key;
        patchCalendar();
      }
    }
  });
}

function updateResetButtonVisual() {
  const btn = document.getElementById('tasbeeh-reset-current');
  if (!btn) return;
  if (resetConfirmPending) {
    btn.classList.add('tasbeeh-reset-btn--confirm');
    btn.textContent = `⚠ ${t('tasbeeh_reset_confirm')}`;
  } else {
    btn.classList.remove('tasbeeh-reset-btn--confirm');
    btn.textContent = `↺ ${t('tasbeeh_reset_today')}`;
  }
}

function patchUI() {
  if (!isMounted || !state) return;
  patchHero();
  patchDhikrGrid();
  patchAppearanceCard();
  if (isNativeTasbeehAvailable()) {
    patchPermissions();
  }
  patchCalendar();
}

function patchAppearanceCard(fromSlider = false) {
  const activeStyle = state?.overlayStyle || 'edge_notch';
  const activeColor = String(state?.overlayColor || '#000000').toUpperCase();
  const activeOpacity = typeof state?.overlayOpacity === 'number' ? state.overlayOpacity : 1;
  const pct = Math.round(Math.max(0.25, Math.min(1, activeOpacity)) * 100);

  document.querySelectorAll('#tasbeeh-style-grid [data-notch-style]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.notchStyle === activeStyle);
    const preview = btn.querySelector('.tasbeeh-style-preview');
    if (preview) preview.style.color = activeColor;
  });

  document.querySelectorAll('#tasbeeh-appearance-card [data-notch-color]').forEach((sw) => {
    sw.classList.toggle('is-active', String(sw.dataset.notchColor).toUpperCase() === activeColor);
  });

  const palettePanel = document.getElementById('tasbeeh-custom-palette');
  if (palettePanel) {
    palettePanel.hidden = !customPaletteOpen;
  }
  const toggleBtn = document.getElementById('tasbeeh-custom-color-toggle');
  if (toggleBtn) {
    toggleBtn.classList.toggle('is-open', customPaletteOpen);
  }
  const dot = document.getElementById('tasbeeh-palette-dot');
  if (dot) dot.style.background = activeColor;
  const hexEl = document.getElementById('tasbeeh-palette-hex');
  if (hexEl) hexEl.textContent = activeColor;

  if (!fromSlider) {
    const hsl = hexToHsl(activeColor);
    const hueSlider = document.getElementById('tasbeeh-hue-slider');
    const lightSlider = document.getElementById('tasbeeh-light-slider');
    if (hueSlider && document.activeElement !== hueSlider) {
      hueSlider.value = String(hsl.h);
    }
    if (lightSlider && document.activeElement !== lightSlider) {
      lightSlider.value = String(Math.max(6, Math.min(92, hsl.l)));
    }
  }

  const slider = document.getElementById('tasbeeh-opacity-slider');
  if (slider && document.activeElement !== slider) {
    slider.value = String(pct);
  }
  const valEl = document.getElementById('tasbeeh-opacity-val');
  if (valEl) valEl.textContent = `${pct}%`;
}

function patchHero() {
  const lang = getLang();
  const active = Boolean(state.active);
  const count = Math.max(0, Number(state.todayCount) || 0);
  const todayTotal = Math.max(0, Number(state.todayTotal) || 0);
  const selectedLabel = lang === 'ar' ? state.selectedLabelAr : state.selectedLabelEn;
  const mod100 = count === 0 ? 0 : count % 100 === 0 ? 100 : count % 100;
  const remaining100 = count === 0 ? 100 : 100 - (count % 100);
  const hundredsCount = Math.floor(count / 100);

  document.getElementById('tasbeeh-hero-card')?.classList.toggle('tasbeeh-hero--active', active);

  const statusPill = document.getElementById('tasbeeh-status-pill');
  statusPill?.classList.toggle('tasbeeh-status-pill--on', active);

  const statusLabel = document.getElementById('tasbeeh-status-label');
  if (statusLabel) statusLabel.textContent = active ? t('tasbeeh_status_active') : t('tasbeeh_status_idle');

  const totalEl = document.getElementById('tasbeeh-today-total');
  if (totalEl) totalEl.textContent = formatNum(todayTotal);

  const dhikrEl = document.getElementById('tasbeeh-selected-dhikr');
  if (dhikrEl) dhikrEl.textContent = selectedLabel || '';

  const countEl = document.getElementById('tasbeeh-hero-count');
  if (countEl) countEl.textContent = formatNum(count);

  const ringEl = document.getElementById('tasbeeh-ring-progress');
  if (ringEl) ringEl.setAttribute('stroke-dashoffset', computeStrokeOffset(mod100));

  const remEl = document.getElementById('tasbeeh-rem-100');
  if (remEl) remEl.textContent = formatNum(remaining100);

  const hundEl = document.getElementById('tasbeeh-hundreds');
  if (hundEl) hundEl.textContent = formatNum(hundredsCount);

  const toggleBtn = document.getElementById('tasbeeh-toggle-mode');
  if (toggleBtn) {
    toggleBtn.className = `btn ${active ? 'btn--danger' : 'btn--primary'} tasbeeh-toggle-btn`;
    toggleBtn.textContent = active ? `■ ${t('tasbeeh_stop_btn')}` : `▶ ${t('tasbeeh_start_btn')}`;
  }

  updateResetButtonVisual();
}

function patchDhikrGrid() {
  const grid = document.getElementById('tasbeeh-dhikr-grid');
  if (!grid) return;
  const lang = getLang();

  grid.innerHTML = (state.dhikrs || [])
    .map((d) => {
      const isSelected = d.id === state.selectedDhikrId;
      const dLabel = lang === 'ar' ? d.labelAr : d.labelEn;
      const dCount = Math.max(0, Number(d.todayCount) || 0);
      return `
        <div class="tasbeeh-dhikr-chip ${isSelected ? 'tasbeeh-dhikr-chip--selected' : ''}" data-dhikr-id="${escapeHtml(d.id)}">
          <button type="button" class="tasbeeh-dhikr-chip__main" data-select-dhikr="${escapeHtml(d.id)}">
            <span class="tasbeeh-dhikr-chip__label">${escapeHtml(dLabel)}</span>
            <span class="tasbeeh-dhikr-chip__count">${formatNum(dCount)}</span>
          </button>
          ${
            d.isCustom
              ? `<button type="button" class="tasbeeh-dhikr-chip__del" data-remove-dhikr="${escapeHtml(d.id)}" aria-label="${lang === 'ar' ? 'حذف الذكر' : 'Delete dhikr'}">×</button>`
              : ''
          }
        </div>
      `;
    })
    .join('');
}

function patchDhikrGridCountsAndSelection() {
  const grid = document.getElementById('tasbeeh-dhikr-grid');
  if (!grid || !grid.children.length) {
    patchDhikrGrid();
    return;
  }
  const selectedId = state?.selectedDhikrId;
  for (const chip of grid.children) {
    const id = chip.dataset?.dhikrId;
    if (!id) continue;
    chip.classList.toggle('tasbeeh-dhikr-chip--selected', id === selectedId);
    const entry = state.dhikrs?.find((d) => d.id === id);
    if (entry) {
      const countEl = chip.querySelector('.tasbeeh-dhikr-chip__count');
      if (countEl) countEl.textContent = formatNum(Math.max(0, Number(entry.todayCount) || 0));
    }
  }
}

function patchTodayCalendarCellFast(todayKey, todayTotal) {
  if (!todayKey) return;
  const cell = document.querySelector(`.cal-cell[data-cal-date="${todayKey}"]`);
  if (!cell) return;
  cell.classList.toggle('cal-cell--has-data', todayTotal > 0);
  const badge = cell.querySelector('.cal-cell__badge');
  const compactTotal = todayTotal >= 1000
    ? (getLang() === 'ar' ? `${formatNum((todayTotal / 1000).toFixed(1))} ألف` : `${(todayTotal / 1000).toFixed(1)}k`)
    : formatNum(todayTotal);
  if (badge) {
    if (todayTotal > 0) {
      badge.textContent = compactTotal;
    } else {
      badge.outerHTML = '<span class="cal-cell__dot"></span>';
    }
  } else if (todayTotal > 0) {
    const dot = cell.querySelector('.cal-cell__dot');
    if (dot) {
      dot.outerHTML = `<span class="cal-cell__badge" dir="ltr">${compactTotal}</span>`;
    }
  }
}

function patchPermissions() {
  const host = document.getElementById('tasbeeh-perms-host');
  if (!host) return;

  const sig = `${Boolean(state.overlayGranted)}_${Boolean(state.notificationsGranted)}_${permsExpandedManually}`;
  if (sig === lastPermsSignature && host.children.length > 0) {
    return;
  }
  lastPermsSignature = sig;

  const allPermsReady =
    Boolean(state.overlayGranted) && Boolean(state.notificationsGranted);

  if (allPermsReady && !permsExpandedManually) {
    host.innerHTML = `
      <section class="tasbeeh-section glass-card tasbeeh-perms-compact">
        <span class="tasbeeh-perm-badge tasbeeh-perm-badge--ok">${t('tasbeeh_perms_all_ready')}</span>
        <button type="button" id="perm-toggle-expand" class="tasbeeh-perms-toggle">${t('tasbeeh_perms_show')}</button>
      </section>
    `;
    return;
  }

  host.innerHTML = `
    <section class="tasbeeh-section glass-card ${allPermsReady ? 'tasbeeh-perms--ready' : ''}">
      <div class="tasbeeh-section__head">
        <h3 class="tasbeeh-section__title">${t('tasbeeh_perms_title')}</h3>
        ${
          allPermsReady
            ? `<button type="button" id="perm-toggle-expand" class="tasbeeh-perms-toggle">${t('tasbeeh_perms_hide')}</button>`
            : ''
        }
      </div>

      <div class="tasbeeh-perm-list">
        <div class="tasbeeh-perm-row">
          <div class="tasbeeh-perm-info">
            <div class="tasbeeh-perm-name">${t('tasbeeh_perm_overlay')}</div>
            <div class="tasbeeh-perm-desc">${t('tasbeeh_perm_overlay_desc')}</div>
          </div>
          ${
            state.overlayGranted
              ? `<span class="tasbeeh-perm-badge tasbeeh-perm-badge--ok">${t('tasbeeh_perm_granted')}</span>`
              : `<button type="button" id="perm-btn-overlay" class="header-action-pill">${t('tasbeeh_perm_enable')}</button>`
          }
        </div>

        <div class="tasbeeh-perm-row">
          <div class="tasbeeh-perm-info">
            <div class="tasbeeh-perm-name">${t('tasbeeh_perm_notif')}</div>
            <div class="tasbeeh-perm-desc">${t('tasbeeh_perm_notif_desc')}</div>
          </div>
          ${
            state.notificationsGranted
              ? `<span class="tasbeeh-perm-badge tasbeeh-perm-badge--ok">${t('tasbeeh_perm_granted')}</span>`
              : `<button type="button" id="perm-btn-notif" class="header-action-pill">${t('tasbeeh_perm_enable')}</button>`
          }
        </div>
      </div>
    </section>
  `;
}

function patchCalendar() {
  const host = document.getElementById('tasbeeh-calendar-host');
  if (!host) return;

  const lang = getLang();
  const isRtl = lang === 'ar';
  const history = state.history || {};
  const todayKey = state.todayKey;
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  // Saturday-first column index: JS getDay() is 0=Sun..6=Sat -> (getDay() + 1) % 7 gives 0=Sat, 1=Sun, ..., 6=Fri
  const firstCol = (new Date(viewYear, viewMonth, 1).getDay() + 1) % 7;
  const weekdays = getWeekdayHeaders(lang);

  let monthTotal = 0;
  let activeDays = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const key = formatDateKey(viewYear, viewMonth, d);
    const total = getDayTotal(history[key]);
    if (total > 0) {
      monthTotal += total;
      activeDays++;
    }
  }

  const cells = [];
  for (let blank = 0; blank < firstCol; blank++) {
    cells.push('<div class="cal-cell cal-cell--empty"></div>');
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const key = formatDateKey(viewYear, viewMonth, day);
    const total = getDayTotal(history[key]);
    const isToday = key === todayKey;
    const isSelected = key === selectedDateKey;
    const hasCount = total > 0;
    const compactTotal = total >= 1000
      ? (lang === 'ar' ? `${formatNum((total / 1000).toFixed(1))} ألف` : `${(total / 1000).toFixed(1)}k`)
      : formatNum(total);

    cells.push(`
      <button
        type="button"
        class="cal-cell ${isToday ? 'cal-cell--today' : ''} ${isSelected ? 'cal-cell--selected' : ''} ${hasCount ? 'cal-cell--has-data' : ''}"
        data-cal-date="${key}"
      >
        <span class="cal-cell__day">${formatNum(day)}</span>
        ${hasCount ? `<span class="cal-cell__badge" dir="ltr">${compactTotal}</span>` : '<span class="cal-cell__dot"></span>'}
      </button>
    `);
  }

  const selectedDayObj = history[selectedDateKey] || {};
  const selectedDayEntries = Object.entries(selectedDayObj)
    .map(([id, val]) => ({ id, count: Math.max(0, Number(val) || 0), label: getDhikrLabelById(id, lang) }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count);
  const selectedDayTotal = selectedDayEntries.reduce((sum, item) => sum + item.count, 0);

  // Outward arrows in both RTL and LTR
  const prevGlyph = isRtl ? '›' : '‹';
  const nextGlyph = isRtl ? '‹' : '›';

  host.innerHTML = `
    <section class="tasbeeh-section glass-card">
      <div class="tasbeeh-section__head">
        <h3 class="tasbeeh-section__title"><svg class="inline-svg-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> ${t('tasbeeh_calendar_title')}</h3>
        <div class="cal-month-stats">
          <span>${t('tasbeeh_calendar_active_days')}: <strong>${formatNum(activeDays)}</strong></span>
          <span>•</span>
          <span>${t('tasbeeh_calendar_month_total')}: <strong>${formatNum(monthTotal)}</strong></span>
        </div>
      </div>

      <div class="cal-nav">
        <button type="button" id="cal-prev-month" class="cal-nav-btn" aria-label="${isRtl ? 'الشهر السابق' : 'Previous Month'}">${prevGlyph}</button>
        <div class="cal-nav-center">
          <span class="cal-month-label">${formatMonthTitle(viewYear, viewMonth, lang)}</span>
          <button type="button" id="cal-today-btn" class="cal-today-pill">${t('tasbeeh_today_btn')}</button>
        </div>
        <button type="button" id="cal-next-month" class="cal-nav-btn" aria-label="${isRtl ? 'الشهر التالي' : 'Next Month'}">${nextGlyph}</button>
      </div>

      <div class="cal-weekdays">
        ${weekdays.map((w) => `<div class="cal-weekday">${w}</div>`).join('')}
      </div>

      <div class="cal-grid">
        ${cells.join('')}
      </div>

      <div class="cal-day-detail">
        <div class="cal-day-detail__head">
          <span class="cal-day-detail__date">${formatReadableDate(selectedDateKey, lang)}</span>
          <span class="cal-day-detail__total">
            ${t('tasbeeh_calendar_day_total')}: <strong>${formatNum(selectedDayTotal)}</strong>
          </span>
        </div>

        ${
          selectedDayEntries.length > 0
            ? `<div class="cal-day-breakdown">
                ${selectedDayEntries
                  .map((entry) => {
                    const pct = selectedDayTotal > 0 ? Math.max(6, Math.round((entry.count / selectedDayTotal) * 100)) : 0;
                    return `
                  <div class="cal-breakdown-row">
                    <div class="cal-breakdown-row__top">
                      <span class="cal-breakdown-row__name">${escapeHtml(entry.label)}</span>
                      <span class="cal-breakdown-row__count">${formatNum(entry.count)}</span>
                    </div>
                    <div class="cal-breakdown-bar">
                      <div class="cal-breakdown-bar__fill" style="width: ${pct}%"></div>
                    </div>
                  </div>
                `;
                  })
                  .join('')}
              </div>`
            : `<p class="cal-day-empty">${t('tasbeeh_calendar_empty_day')}</p>`
        }
      </div>
    </section>
  `;
}

export function activate() {
  if (!isMounted) return;
  isTabActive = true;
  const reqEpoch = mutationEpoch;
  getTasbeehState()
    .then((fresh) => {
      if (isMounted && reqEpoch === mutationEpoch && fresh) applyState(fresh);
    })
    .catch(() => {});
}

export function deactivate() {
  isTabActive = false;
  clearResetConfirm();
  if (pendingDelDhikrTimer) {
    clearTimeout(pendingDelDhikrTimer);
    pendingDelDhikrTimer = null;
  }
  pendingDelDhikrId = null;
}

export function cleanup() {
  isMounted = false;
  isTabActive = false;
  rootContainer = null;
  lastPermsSignature = null;
  clearResetConfirm();
  if (pendingDelDhikrTimer) {
    clearTimeout(pendingDelDhikrTimer);
    pendingDelDhikrTimer = null;
  }
  pendingDelDhikrId = null;
  if (calendarSyncTimer) {
    clearTimeout(calendarSyncTimer);
    calendarSyncTimer = null;
  }
  if (cacheSaveTimer) {
    clearTimeout(cacheSaveTimer);
    cacheSaveTimer = null;
  }
  if (pulseResetTimer) {
    clearTimeout(pulseResetTimer);
    pulseResetTimer = null;
  }
  if (opacitySyncTimer) {
    clearTimeout(opacitySyncTimer);
    opacitySyncTimer = null;
  }
  if (colorSyncTimer) {
    clearTimeout(colorSyncTimer);
    colorSyncTimer = null;
  }
  if (unsubscribeNative) {
    unsubscribeNative();
    unsubscribeNative = null;
  }
  if (visibilityRefreshHandler) {
    document.removeEventListener('visibilitychange', visibilityRefreshHandler);
    window.removeEventListener('focus', visibilityRefreshHandler);
    visibilityRefreshHandler = null;
  }
}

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
  openAccessibilitySettings,
  requestTasbeehNotifications,
  requestPinTasbeehWidget,
  subscribeTasbeehChanges,
} from '../api/tasbeeh.js';

const RING_RADIUS = 58;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

let isMounted = false;
let state = null;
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
  state = nextState;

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
}

export async function render(container) {
  cleanup();
  isMounted = true;
  rootContainer = container;
  permsExpandedManually = false;

  const now = new Date();
  viewYear = now.getFullYear();
  viewMonth = now.getMonth();
  selectedDateKey = formatDateKey(viewYear, viewMonth, now.getDate());

  state = await getTasbeehState();
  if (!isMounted) return;
  if (state?.todayKey) {
    lastKnownTodayKey = state.todayKey;
    selectedDateKey = state.todayKey;
    const [y, m] = state.todayKey.split('-').map(Number);
    viewYear = y;
    viewMonth = (m || 1) - 1;
  }

  renderShell();
  patchUI();

  unsubscribeNative = await subscribeTasbeehChanges((newState) => {
    applyState(newState);
  });

  visibilityRefreshHandler = async () => {
    if (!isMounted || document.visibilityState === 'hidden') return;
    const fresh = await getTasbeehState();
    applyState(fresh);
  };
  document.addEventListener('visibilitychange', visibilityRefreshHandler);
  window.addEventListener('focus', visibilityRefreshHandler);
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
        <div>
          <h2 class="page-title">${t('tasbeeh_title')}</h2>
          <p class="tasbeeh-page-sub">${t('tasbeeh_subtitle')}</p>
        </div>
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
              ↺ ${t('tasbeeh_reset_today')}
            </button>
          </div>
        </div>

        <p class="tasbeeh-screenoff-note">${t('tasbeeh_screen_off_note')}</p>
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
    const updated = await toggleTasbeehMode();
    applyState(updated);
  });

  const handleManualInc = async () => {
    const ringBtn = document.getElementById('tasbeeh-ring-btn');
    if (ringBtn) {
      ringBtn.classList.remove('pulse');
      void ringBtn.offsetWidth;
      ringBtn.classList.add('pulse');
      setTimeout(() => ringBtn.classList.remove('pulse'), 180);
    }
    const updated = await incrementTasbeehManual();
    applyState(updated);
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
    const updated = await resetTodayTasbeehDhikr(state.selectedDhikrId);
    showToast(t('azkar_reset_done'), 'info', 1800);
    applyState(updated);
  });

  document.getElementById('tasbeeh-pin-widget')?.addEventListener('click', async () => {
    const res = await requestPinTasbeehWidget();
    if (res?.supported) {
      showToast(t('tasbeeh_widget_pin_sent'), 'success', 3200);
    } else {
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
      clearResetConfirm();
      const updated = await removeCustomDhikr(id);
      applyState(updated);
      return;
    }
    const selBtn = e.target.closest('[data-select-dhikr]');
    if (selBtn) {
      const id = selBtn.dataset.selectDhikr;
      if (!id) return;
      clearResetConfirm();
      const updated = await selectTasbeehDhikr(id);
      applyState(updated);
    }
  });

  document.getElementById('tasbeeh-custom-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('tasbeeh-custom-input');
    const val = input?.value?.trim();
    if (!val) return;
    input.value = '';
    clearResetConfirm();
    const updated = await addCustomDhikr(val);
    applyState(updated);
  });

  // Delegated click handler on Permissions host
  document.getElementById('tasbeeh-perms-host')?.addEventListener('click', async (e) => {
    if (e.target.closest('#perm-toggle-expand')) {
      permsExpandedManually = !permsExpandedManually;
      patchPermissions();
      return;
    }
    if (e.target.closest('#perm-btn-overlay')) {
      openOverlaySettings();
      return;
    }
    if (e.target.closest('#perm-btn-a11y')) {
      openAccessibilitySettings();
      return;
    }
    if (e.target.closest('#perm-btn-notif')) {
      const updated = await requestTasbeehNotifications();
      applyState(updated);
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
  if (isNativeTasbeehAvailable()) {
    patchPermissions();
  }
  patchCalendar();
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
              ? `<button type="button" class="tasbeeh-dhikr-chip__del" data-remove-dhikr="${escapeHtml(d.id)}" aria-label="Delete">×</button>`
              : ''
          }
        </div>
      `;
    })
    .join('');
}

function patchPermissions() {
  const host = document.getElementById('tasbeeh-perms-host');
  if (!host) return;

  const allPermsReady =
    Boolean(state.overlayGranted) && Boolean(state.accessibilityGranted) && Boolean(state.notificationsGranted);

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
            <div class="tasbeeh-perm-name">${t('tasbeeh_perm_a11y')}</div>
            <div class="tasbeeh-perm-desc">${t('tasbeeh_perm_a11y_desc')}</div>
          </div>
          ${
            state.accessibilityGranted
              ? `<span class="tasbeeh-perm-badge tasbeeh-perm-badge--ok">${t('tasbeeh_perm_granted')}</span>`
              : `<button type="button" id="perm-btn-a11y" class="header-action-pill">${t('tasbeeh_perm_enable')}</button>`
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
    const compactTotal = total >= 1000 ? `${(total / 1000).toFixed(1)}k` : formatNum(total);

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
        <h3 class="tasbeeh-section__title">📅 ${t('tasbeeh_calendar_title')}</h3>
        <div class="cal-month-stats">
          <span>${t('tasbeeh_calendar_active_days')}: <strong>${formatNum(activeDays)}</strong></span>
          <span>•</span>
          <span>${t('tasbeeh_calendar_month_total')}: <strong>${formatNum(monthTotal)}</strong></span>
        </div>
      </div>

      <div class="cal-nav">
        <button type="button" id="cal-prev-month" class="cal-nav-btn" aria-label="Previous Month">${prevGlyph}</button>
        <div class="cal-nav-center">
          <span class="cal-month-label">${formatMonthTitle(viewYear, viewMonth, lang)}</span>
          <button type="button" id="cal-today-btn" class="cal-today-pill">${t('tasbeeh_today_btn')}</button>
        </div>
        <button type="button" id="cal-next-month" class="cal-nav-btn" aria-label="Next Month">${nextGlyph}</button>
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

export function cleanup() {
  isMounted = false;
  rootContainer = null;
  clearResetConfirm();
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

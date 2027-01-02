/**
 * دين — Quran List Page
 * Displays all 114 surahs with debounced, diacritic-insensitive Arabic & English search.
 */

import { t, getLang } from '../i18n/index.js';
import {
  getSurahListSync,
  searchSurahs,
  searchAyahs,
  warmAyahSearchIndex,
  resolvePageToSurahAyah,
  getJuzForPage,
  downloadFullQuranOffline,
  getSurahMeta,
  getPage,
  getPageSync,
  getSurahStartPage,
  getPageForAyahSync,
} from '../api/quran.js';
import {
  isFullQuranDownloaded,
  getLastRead,
  getBookmarks,
  removeBookmark,
  getQuranSearchHistory,
  addQuranSearchHistory,
  removeQuranSearchHistory,
  clearQuranSearchHistory,
  getKhatmahPlan,
  saveKhatmahPlan,
  clearKhatmahPlan,
  getKhatmahDayRange,
  getKhatmahTodaySummary,
} from '../utils/storage.js';
import { syncPrayerNotificationsIfEnabled } from '../api/prayer.js';
import { JUZ_LIST } from '../utils/quran-metadata.js';
import { HIZB_QUARTERS } from '../utils/hizb-quarters.js';
import { normalizeArabicWords } from '../utils/arabic.js';
import { formatNum, escapeHtml } from '../utils/helpers.js';
import { showToast } from '../utils/toast.js';
import { renderSurahCard } from '../components/surah-card.js';

let allSurahs = getSurahListSync();
let activeTab = 'surahs'; // 'surahs' | 'juz' | 'bookmarks'
let isMounted = false;
let searchDebounceTimer = null;
let autoWarmTimer = null;
let pageWarmTimer = null;
let ayahSearchSeq = 0;

function prefetchQuranHash(href) {
  const m = String(href || '').match(/^#\/quran\/(\d+)(?:\/(\d+))?$/);
  if (!m) return;
  const surahNum = parseInt(m[1], 10);
  const ayahNum = m[2] ? parseInt(m[2], 10) : 1;
  if (!Number.isFinite(surahNum) || surahNum < 1 || surahNum > 114) return;
  const targetPage =
    (ayahNum > 1 ? getPageForAyahSync(surahNum, ayahNum) : null) ||
    getSurahStartPage(surahNum);
  if (targetPage >= 1 && targetPage <= 604 && !getPageSync(targetPage)) {
    getPage(targetPage).catch(() => {});
  }
}

function warmLikelyQuranPages() {
  if (pageWarmTimer) clearTimeout(pageWarmTimer);
  pageWarmTimer = setTimeout(() => {
    pageWarmTimer = null;
    if (!isMounted) return;
    const lr = getLastRead();
    const lastPage =
      lr?.pageNumber ||
      (lr?.surahNumber ? getPageForAyahSync(lr.surahNumber, lr.ayahNumber || 1) || getSurahStartPage(lr.surahNumber) : 1);
    if (lastPage >= 1 && lastPage <= 604 && !getPageSync(lastPage)) {
      getPage(lastPage).catch(() => {});
    }
    if (!getPageSync(1)) {
      getPage(1).catch(() => {});
    }
  }, 120);
}
const cachedSurahsHtml = new Map();
const cachedJuzHtml = new Map();

/**
 * Apple iOS 4-segment Activity / Gauge Ring for each Rub' al-Hizb:
 * - rub 1 (1st quarter / start of Hizb): 4/4 active arcs
 * - rub 2 (2nd quarter): 3/4 active arcs
 * - rub 3 (3rd quarter): 2/4 active arcs
 * - rub 4 (4th quarter): 1/4 active arc
 */
function buildRubPieSvg(rub, hizb) {
  const activeCount = rub === 1 ? 4 : rub === 2 ? 3 : rub === 3 ? 2 : 1;
  const segPaths = [
    'M 22.51 4.93 A 14.5 14.5 0 0 1 33.07 15.49',
    'M 33.07 22.51 A 14.5 14.5 0 0 1 22.51 33.07',
    'M 15.49 33.07 A 14.5 14.5 0 0 1 4.93 22.51',
    'M 4.93 15.49 A 14.5 14.5 0 0 1 15.49 4.93',
  ];
  const arcs = segPaths
    .map(
      (d, i) =>
        `<path class="juz-quarter-ring__seg${i < activeCount ? ' is-active' : ''}" d="${d}" />`
    )
    .join('');

  return `<svg viewBox="0 0 38 38" aria-hidden="true">
    ${arcs}
    <text x="19" y="19.6" text-anchor="middle" dominant-baseline="central" class="juz-quarter-ring__num">${hizb ? formatNum(hizb) : ''}</text>
  </svg>`;
}

function getRubOrdinalLabel(rub, isAr) {
  if (isAr) {
    if (rub === 1) return 'الربع الأول';
    if (rub === 2) return 'الربع الثاني';
    if (rub === 3) return 'الربع الثالث';
    return 'الربع الرابع';
  }
  if (rub === 1) return '1st Quarter';
  if (rub === 2) return '2nd Quarter';
  if (rub === 3) return '3rd Quarter';
  return '4th Quarter';
}

function buildFridayKahfMarkup() {
  if (new Date().getDay() !== 5) return '';
  return `<a href="#/quran/18" class="quran-kahf-pill quran-top-btn">
      <span class="quran-kahf-pill__dot" aria-hidden="true">✦</span>
      <span class="quran-kahf-pill__text">${t('quran_kahf_pill')}</span>
    </a>`;
}

function parseTime24ToParts(hhmm) {
  const [rawH, rawM] = String(hhmm || '21:00').split(':').map(Number);
  const h24 = Number.isFinite(rawH) ? ((rawH % 24) + 24) % 24 : 21;
  const m = Number.isFinite(rawM) ? ((rawM % 60) + 60) % 60 : 0;
  return {
    h12: h24 % 12 || 12,
    minute: m,
    period: h24 >= 12 ? 'PM' : 'AM',
  };
}

function partsToTime24(h12, minute, period) {
  const safeH12 = Math.max(1, Math.min(12, parseInt(h12, 10) || 9));
  const safeMin = Math.max(0, Math.min(59, parseInt(minute, 10) || 0));
  let h24 = safeH12 % 12;
  if (period === 'PM') h24 += 12;
  return `${String(h24).padStart(2, '0')}:${String(safeMin).padStart(2, '0')}`;
}

function formatKhatmahTime12(hhmm, isAr) {
  const { h12, minute, period } = parseTime24ToParts(hhmm);
  const mm = String(minute).padStart(2, '0');
  if (isAr) {
    return `${formatNum(h12)}:${formatNum(mm)} ${period === 'PM' ? 'م' : 'ص'}`;
  }
  return `${h12}:${mm} ${period}`;
}

function buildKhatmahDaysPreview(totalDays, isAr) {
  const safeDays = Math.max(1, Math.min(365, parseInt(totalDays, 10) || 30));
  const ppd = Math.max(1, Math.round(604 / safeDays));
  const endDate = new Date();
  endDate.setDate(endDate.getDate() + safeDays - 1);
  let dateLabel = '';
  try {
    dateLabel = new Intl.DateTimeFormat(isAr ? 'ar-EG' : 'en-US', {
      day: 'numeric',
      month: 'short',
    }).format(endDate);
  } catch {
    dateLabel = '';
  }
  if (isAr) {
    return `${formatNum(ppd)} صفحة يومياً${dateLabel ? ` • الختم يوم ${dateLabel}` : ''}`;
  }
  return `${ppd} pages / day${dateLabel ? ` • Finishes ${dateLabel}` : ''}`;
}

function buildKhatmahScheduleRows(plan, summary, isAr) {
  const rows = [];
  const totalDays = plan.totalDays;
  for (let d = 1; d <= totalDays; d++) {
    const { startPage: startP, endPage: endP } = getKhatmahDayRange(d, totalDays);
    const isToday = d === summary.dayNumber;
    const isDone = plan.pagesCompleted >= endP;
    const jStart = getJuzForPage(startP);
    const jEnd = getJuzForPage(endP);
    const juzStr =
      jStart === jEnd
        ? `${t('quran_juz')} ${formatNum(jStart)}`
        : `${t('quran_juz')} ${formatNum(jStart)} – ${formatNum(jEnd)}`;
    const dayTitle = isAr
      ? `اليوم ${formatNum(d)}${isToday ? ' (اليوم)' : ''}`
      : `Day ${d}${isToday ? ' (Today)' : ''}`;
    const pageStr = isAr
      ? `ص ${formatNum(startP)} – ${formatNum(endP)}`
      : `P. ${startP} – ${endP}`;
    rows.push(`
      <button type="button" class="khatmah-day-row${isToday ? ' is-today' : ''}${isDone ? ' is-done' : ''}" data-khatmah-day-page="${startP}">
        <span class="khatmah-day-row__dot" aria-hidden="true"></span>
        <span class="khatmah-day-row__info">
          <span class="khatmah-day-row__title">${dayTitle}</span>
          <span class="khatmah-day-row__sub">${juzStr}</span>
        </span>
        <span class="khatmah-day-row__pages">${pageStr}</span>
      </button>
    `);
    if (endP >= 604) break;
  }
  return rows.join('');
}

function buildKhatmahMarkup(isAr) {
  const plan = getKhatmahPlan();
  const summary = getKhatmahTodaySummary(plan);
  const label = plan && summary
    ? `${t('khatmah_title')} (${formatNum(summary.pct)}%)`
    : `${t('khatmah_title')} — ${t('khatmah_start')}`;

  return `
    <button
      type="button"
      class="quran-icon-btn quran-top-btn${plan && summary ? ' is-active' : ''}"
      id="khatmah-open-modal"
      aria-label="${escapeHtml(label)}"
      title="${escapeHtml(label)}"
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="3.5" y="4.5" width="17" height="16" rx="3"/>
        <path d="M8 2.5v4M16 2.5v4M3.5 9.5h17"/>
        <path d="M9.5 15l2 2 3.5-4"/>
      </svg>
      ${plan && summary ? `<span class="quran-icon-btn__progress" aria-hidden="true"><span class="quran-icon-btn__progress-fill" style="width: ${summary.pct}%"></span></span>` : ''}
    </button>
  `;
}

function closeKhatmahModal() {
  const modal = document.getElementById('khatmah-modal-sheet');
  if (modal) modal.remove();
  document.body.classList.remove('modal-open');
}

function openKhatmahModal(forceEditor = false) {
  closeKhatmahModal();
  const isAr = getLang() === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const plan = getKhatmahPlan();
  let mode = forceEditor || !plan ? 'edit' : 'plan';

  const modal = document.createElement('div');
  modal.id = 'khatmah-modal-sheet';
  modal.className = 'khatmah-modal-sheet';
  modal.setAttribute('dir', dir);

  const renderModalContent = () => {
    const curPlan = getKhatmahPlan();
    const summary = getKhatmahTodaySummary(curPlan);

    if (mode === 'plan' && curPlan && summary) {
      const rangeStr = isAr
        ? `ص ${formatNum(summary.targetStartPage)} – ${formatNum(summary.targetEndPage)}`
        : `P. ${summary.targetStartPage} – ${summary.targetEndPage}`;
      const metaLine = isAr
        ? `اليوم ${formatNum(summary.dayNumber)} من ${formatNum(summary.totalDays)} • ${formatNum(summary.pagesPerDay)} صفحة/يوم • ${formatNum(summary.pct)}%`
        : `Day ${summary.dayNumber} of ${summary.totalDays} • ${summary.pagesPerDay} pages/day • ${summary.pct}%`;
      const remBadge = curPlan.reminderEnabled
        ? isAr
          ? `تذكير يومي الساعة ${formatKhatmahTime12(curPlan.reminderTime, true)}`
          : `Daily reminder at ${formatKhatmahTime12(curPlan.reminderTime, false)}`
        : isAr
          ? 'التذكير اليومي متوقف'
          : 'Daily reminder off';

      modal.innerHTML = `
        <div class="khatmah-modal-backdrop" id="khatmah-modal-backdrop"></div>
        <div class="khatmah-modal-card" role="dialog" aria-label="${t('khatmah_title')}">
          <div class="khatmah-modal-handle"></div>
          <div class="khatmah-modal-head">
            <div>
              <div class="khatmah-modal-title">${t('khatmah_title')}</div>
              <div class="khatmah-modal-sub">${metaLine}</div>
            </div>
            <button type="button" class="khatmah-modal-close" id="khatmah-modal-close" aria-label="${t('cancel')}">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
          </div>

          <div class="khatmah-progress-track khatmah-progress-track--lg">
            <div class="khatmah-progress-fill" style="width: ${summary.pct}%"></div>
          </div>

          <div class="khatmah-modal-cta-row">
            <button type="button" class="khatmah-action-primary khatmah-action-full" id="khatmah-modal-read-now" data-khatmah-page="${Math.max(summary.targetStartPage, Math.min(summary.targetEndPage, summary.currentPage))}">
              ${isAr ? `اقرأ ورد اليوم الآن (${rangeStr})` : `Read Today's Wird (${rangeStr})`}
            </button>
          </div>

          <div class="khatmah-modal-rem-meta">
            <span>${remBadge}</span>
            <button type="button" class="khatmah-link-btn" id="khatmah-switch-edit">${isAr ? 'تعديل الخطة والوقت' : 'Edit Plan & Time'}</button>
          </div>

          <div class="khatmah-schedule-title">${isAr ? 'جدول الخطة بالأيام' : 'Day-by-Day Schedule'}</div>
          <div class="khatmah-schedule-list">
            ${buildKhatmahScheduleRows(curPlan, summary, isAr)}
          </div>
        </div>
      `;
      // Scroll today's row into center smoothly
      requestAnimationFrame(() => {
        modal.querySelector('.khatmah-day-row.is-today')?.scrollIntoView({ block: 'center', behavior: 'instant' });
      });
      return;
    }

    const curDays = curPlan?.totalDays || 30;
    const curRem = curPlan ? Boolean(curPlan.reminderEnabled) : true;
    const timeParts = parseTime24ToParts(curPlan?.reminderTime || '21:00');

    modal.innerHTML = `
      <div class="khatmah-modal-backdrop" id="khatmah-modal-backdrop"></div>
      <div class="khatmah-modal-card" role="dialog" aria-label="${t('khatmah_title')}">
        <div class="khatmah-modal-handle"></div>
        <div class="khatmah-modal-head">
          <div>
            <div class="khatmah-modal-title">${t('khatmah_title')}</div>
            <div class="khatmah-modal-sub" id="khatmah-days-preview">${buildKhatmahDaysPreview(curDays, isAr)}</div>
          </div>
          <button type="button" class="khatmah-modal-close" id="khatmah-modal-close" aria-label="${t('cancel')}">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>

        <div class="khatmah-field-block">
          <div class="khatmah-field-label">${isAr ? 'مدة الختمة (بالأيام)' : 'Khatmah Duration (Days)'}</div>
          <div class="khatmah-presets">
            ${[7, 15, 30, 60]
              .map(
                (d) =>
                  `<button type="button" class="khatmah-preset-btn${curDays === d ? ' is-selected' : ''}" data-khatmah-days="${d}">${formatNum(d)} ${t('khatmah_days')}</button>`
              )
              .join('')}
            <label class="khatmah-days-custom">
              <input type="number" id="khatmah-custom-days" class="khatmah-days-input" inputmode="numeric" min="1" max="365" value="${curDays}" aria-label="${t('khatmah_days')}" />
              <span class="khatmah-days-custom__unit">${isAr ? 'يوم' : 'd'}</span>
            </label>
          </div>
        </div>

        <div class="khatmah-field-block khatmah-field-block--last">
          <div class="khatmah-reminder-row">
            <span class="khatmah-field-label" style="margin:0">${t('khatmah_reminder')}</span>
            <div class="khatmah-reminder-inline">
              <div class="khatmah-inline-time" id="khatmah-ios-timepicker" dir="ltr" style="opacity: ${curRem ? '1' : '0.35'}; pointer-events: ${curRem ? 'auto' : 'none'};">
                <input type="number" id="khatmah-tp-hour" class="khatmah-inline-num" inputmode="numeric" min="1" max="12" value="${String(timeParts.h12).padStart(2, '0')}" aria-label="${isAr ? 'الساعة' : 'Hour'}" />
                <span class="khatmah-inline-colon">:</span>
                <input type="number" id="khatmah-tp-min" class="khatmah-inline-num" inputmode="numeric" min="0" max="59" value="${String(timeParts.minute).padStart(2, '0')}" aria-label="${isAr ? 'الدقيقة' : 'Minute'}" />
                <button type="button" class="khatmah-inline-ampm" id="khatmah-tp-period" data-period="${timeParts.period}" data-tp-toggle-ampm="1">
                  ${timeParts.period === 'AM' ? (isAr ? 'ص' : 'AM') : (isAr ? 'م' : 'PM')}
                </button>
              </div>
              <label class="deen-switch" aria-label="${t('khatmah_reminder')}">
                <input type="checkbox" id="khatmah-rem-check" ${curRem ? 'checked' : ''} />
                <span class="deen-switch__slider"></span>
              </label>
            </div>
          </div>
        </div>

        <div class="khatmah-editor-actions khatmah-editor-actions--modal">
          <button type="button" id="khatmah-save-btn" class="khatmah-action-primary khatmah-action-full">
            ${isAr ? 'حفظ وعرض الخطة' : 'Save & View Plan'}
          </button>
          ${curPlan ? `<button type="button" id="khatmah-clear-btn" class="khatmah-action-subtle">${t('khatmah_reset')}</button>` : ''}
        </div>
      </div>
    `;
  };

  renderModalContent();
  document.body.appendChild(modal);
  document.body.classList.add('modal-open');

  modal.addEventListener('focus', (e) => {
    const id = e.target.id;
    if (id === 'khatmah-tp-hour' || id === 'khatmah-tp-min' || id === 'khatmah-custom-days') {
      // Clear-on-focus with placeholder preview: avoids Android's Cut/Copy/Paste selection bar completely!
      if (e.target.value) {
        e.target.dataset.prev = e.target.value;
        e.target.placeholder = e.target.value;
        e.target.value = '';
      }
    }
  }, true);

  modal.addEventListener('blur', (e) => {
    const id = e.target.id;
    if (id === 'khatmah-tp-hour') {
      const raw = e.target.value.trim() || e.target.dataset.prev || '09';
      const v = Math.max(1, Math.min(12, parseInt(raw, 10) || 9));
      e.target.value = String(v).padStart(2, '0');
    } else if (id === 'khatmah-tp-min') {
      const raw = e.target.value.trim() !== '' ? e.target.value.trim() : (e.target.dataset.prev || '00');
      const parsed = parseInt(raw, 10);
      const v = Number.isFinite(parsed) ? Math.max(0, Math.min(59, parsed)) : 0;
      e.target.value = String(v).padStart(2, '0');
    } else if (id === 'khatmah-custom-days') {
      const raw = e.target.value.trim() || e.target.dataset.prev || '30';
      const v = Math.max(1, Math.min(365, parseInt(raw, 10) || 30));
      e.target.value = String(v);
      const preview = document.getElementById('khatmah-days-preview');
      if (preview) preview.textContent = buildKhatmahDaysPreview(v, isAr);
    }
  }, true);

  modal.addEventListener('change', (e) => {
    if (e.target.id === 'khatmah-rem-check') {
      const tp = document.getElementById('khatmah-ios-timepicker');
      if (tp) {
        tp.style.opacity = e.target.checked ? '1' : '0.4';
        tp.style.pointerEvents = e.target.checked ? 'auto' : 'none';
      }
    }
  });

  modal.addEventListener('input', (e) => {
    if (e.target.id === 'khatmah-custom-days') {
      const days = Math.max(1, Math.min(365, parseInt(e.target.value, 10) || 1));
      const preview = document.getElementById('khatmah-days-preview');
      if (preview) preview.textContent = buildKhatmahDaysPreview(days, isAr);
      modal.querySelectorAll('[data-khatmah-days]').forEach((b) => {
        b.classList.toggle('is-selected', parseInt(b.dataset.khatmahDays, 10) === days);
      });
    }
  });

  modal.addEventListener('click', async (e) => {
    if (e.target.id === 'khatmah-modal-backdrop' || e.target.closest('#khatmah-modal-close')) {
      closeKhatmahModal();
      return;
    }

    if (e.target.closest('#khatmah-switch-edit')) {
      mode = 'edit';
      renderModalContent();
      return;
    }

    const readNowBtn = e.target.closest('#khatmah-modal-read-now, [data-khatmah-day-page]');
    if (readNowBtn) {
      const pg = parseInt(readNowBtn.dataset.khatmahPage || readNowBtn.dataset.khatmahDayPage, 10) || 1;
      closeKhatmahModal();
      const loc = await resolvePageToSurahAyah(pg);
      window.location.hash = `#/quran/${loc.surah}/${loc.ayah}`;
      return;
    }

    const presetBtn = e.target.closest('[data-khatmah-days]');
    if (presetBtn) {
      const days = parseInt(presetBtn.dataset.khatmahDays, 10) || 30;
      const input = document.getElementById('khatmah-custom-days');
      if (input) input.value = String(days);
      const preview = document.getElementById('khatmah-days-preview');
      if (preview) preview.textContent = buildKhatmahDaysPreview(days, isAr);
      modal.querySelectorAll('[data-khatmah-days]').forEach((b) => {
        b.classList.toggle('is-selected', b === presetBtn);
      });
      return;
    }

    const hStep = e.target.closest('[data-tp-hour]');
    if (hStep) {
      const hEl = document.getElementById('khatmah-tp-hour');
      if (hEl) {
        const cur = parseInt(hEl.value || hEl.dataset.prev, 10) || 9;
        const delta = parseInt(hStep.dataset.tpHour, 10) || 1;
        let next = cur + delta;
        if (next > 12) next = 1;
        if (next < 1) next = 12;
        const formatted = String(next).padStart(2, '0');
        hEl.value = formatted;
        hEl.dataset.prev = formatted;
      }
      return;
    }

    const mStep = e.target.closest('[data-tp-min]');
    if (mStep) {
      const mEl = document.getElementById('khatmah-tp-min');
      if (mEl) {
        const raw = mEl.value !== '' ? mEl.value : mEl.dataset.prev;
        const cur = parseInt(raw, 10);
        const base = Number.isFinite(cur) ? cur : 0;
        const delta = parseInt(mStep.dataset.tpMin, 10) || 1;
        const next = ((base + delta) % 60 + 60) % 60;
        const formatted = String(next).padStart(2, '0');
        mEl.value = formatted;
        mEl.dataset.prev = formatted;
      }
      return;
    }

    const ampmToggle = e.target.closest('[data-tp-toggle-ampm]');
    if (ampmToggle) {
      const next = ampmToggle.dataset.period === 'AM' ? 'PM' : 'AM';
      ampmToggle.dataset.period = next;
      ampmToggle.textContent = next === 'AM' ? (isAr ? 'ص' : 'AM') : (isAr ? 'م' : 'PM');
      return;
    }

    const ampmBtn = e.target.closest('[data-tp-ampm]');
    if (ampmBtn) {
      const wrap = document.getElementById('khatmah-tp-period');
      if (wrap) {
        wrap.dataset.period = ampmBtn.dataset.tpAmpm;
        wrap.querySelectorAll('[data-tp-ampm]').forEach((b) => {
          b.classList.toggle('is-selected', b === ampmBtn);
        });
      }
      return;
    }

    if (e.target.closest('#khatmah-save-btn')) {
      const daysEl = document.getElementById('khatmah-custom-days');
      const hEl = document.getElementById('khatmah-tp-hour');
      const mEl = document.getElementById('khatmah-tp-min');
      const daysVal = Math.max(1, Math.min(365, parseInt(daysEl?.value || daysEl?.dataset?.prev, 10) || 30));
      const remEnabled = Boolean(document.getElementById('khatmah-rem-check')?.checked);
      const h12Val = parseInt(hEl?.value || hEl?.dataset?.prev, 10) || 9;
      const rawMin = mEl?.value !== '' ? mEl?.value : mEl?.dataset?.prev;
      const minVal = parseInt(rawMin, 10);
      const safeMin = Number.isFinite(minVal) ? Math.max(0, Math.min(59, minVal)) : 0;
      const periodVal = document.getElementById('khatmah-tp-period')?.dataset?.period || 'PM';
      const remTime = partsToTime24(h12Val, safeMin, periodVal);
      const existing = getKhatmahPlan();
      saveKhatmahPlan({
        totalDays: daysVal,
        currentPage: existing ? existing.currentPage : 1,
        reminderEnabled: remEnabled,
        reminderTime: remTime,
        keepStart: Boolean(existing),
      });
      const slot = document.getElementById('quran-khatmah-slot');
      if (slot) slot.innerHTML = buildKhatmahMarkup(isAr);
      syncPrayerNotificationsIfEnabled().catch(() => {});
      mode = 'plan';
      renderModalContent();
      showToast(isAr ? 'تم حفظ خطة الختمة بنجاح' : 'Khatmah plan saved', 'success', 1800);
      return;
    }

    if (e.target.closest('#khatmah-clear-btn')) {
      clearKhatmahPlan();
      const slot = document.getElementById('quran-khatmah-slot');
      if (slot) slot.innerHTML = buildKhatmahMarkup(isAr);
      syncPrayerNotificationsIfEnabled().catch(() => {});
      closeKhatmahModal();
      showToast(isAr ? 'تم إلغاء الخطة' : 'Khatmah plan cleared', 'info', 1600);
    }
  });
}

function buildLastReadBannerMarkup() {
  const lastRead = getLastRead();
  const isAr = getLang() === 'ar';
  const bookmarkSvg = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`;
  if (!lastRead) {
    return `<span class="quran-icon-btn quran-top-btn is-disabled" aria-label="${escapeHtml(t('quran_continue'))}" title="${escapeHtml(t('quran_continue'))}" aria-disabled="true">${bookmarkSvg}</span>`;
  }
  const safeLastSurah = parseInt(lastRead?.surahNumber, 10) || 1;
  const safeLastAyah = parseInt(lastRead?.ayahNumber, 10) || 0;
  const meta = getSurahMeta(safeLastSurah);
  const surahLabel = meta ? (isAr ? meta.name : meta.englishName) : lastRead.surahName;
  const label = `${t('quran_continue')}: ${surahLabel}${safeLastAyah ? ` • ${t('quran_ayah_single')} ${formatNum(safeLastAyah)}` : ''}`;
  return `<a href="#/quran/${safeLastSurah}${safeLastAyah ? `/${safeLastAyah}` : ''}" class="quran-icon-btn quran-top-btn is-active" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
      ${bookmarkSvg}
      <span class="quran-icon-btn__dot" aria-hidden="true"></span>
    </a>`;
}

function renderOfflineBarMarkup() {
  if (isFullQuranDownloaded()) {
    return `
      <div class="offline-quran-bar offline-quran-bar--ready" id="offline-quran-bar">
        <span>${t('quran_offline_ready')}</span>
      </div>
    `;
  }
  return `
    <div class="offline-quran-bar" id="offline-quran-bar">
      <button id="btn-download-quran" class="offline-quran-btn">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        <span id="offline-quran-btn-label">${t('quran_download_offline')}</span>
      </button>
    </div>
  `;
}

export function render(container) {
  cleanup();
  isMounted = true;

  const isAr = getLang() === 'ar';
  const bookmarksCount = getBookmarks().length;
  allSurahs = getSurahListSync();
  const initialListHtml =
    activeTab === 'juz'
      ? getFullJuzHtml()
      : activeTab === 'bookmarks'
        ? buildBookmarksHtml(getBookmarks())
        : getFullSurahsHtml();
  const lastReadBanner = buildLastReadBannerMarkup(isAr);

  const bookmarksTabLabel =
    bookmarksCount > 0
      ? `${t('quran_bookmarks_short')} (${formatNum(bookmarksCount)})`
      : t('quran_bookmarks_short');

  const activeIdx = activeTab === 'juz' ? 1 : activeTab === 'bookmarks' ? 2 : 0;

  container.innerHTML = `
    <div class="page page--quran-list fade-in">
      <div id="quran-kahf-slot">${buildFridayKahfMarkup(isAr)}</div>
      <div class="quran-header-row">
        <h2 class="page-title quran-page-title">${t('quran_title')}</h2>
        <div class="quran-quick-actions">
          <div id="quran-continue-slot" class="quran-quick-actions__slot">${lastReadBanner}</div>
          <div id="quran-khatmah-slot" class="quran-quick-actions__slot">${buildKhatmahMarkup(isAr)}</div>
          <div class="quran-quick-actions__slot">
            <a
              href="#/stories"
              id="quran-stories-btn"
              class="quran-icon-btn quran-top-btn"
              aria-label="${isAr ? 'قصص الأنبياء' : "Prophets' Stories"}"
              title="${isAr ? 'قصص الأنبياء' : "Prophets' Stories"}"
            >
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/>
                <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>
              </svg>
            </a>
          </div>
          <div class="quran-quick-actions__slot">
            <button
              type="button"
              id="quran-search-toggle"
              class="quran-icon-btn quran-top-btn${getQuranSearchHistory().length > 0 ? ' has-history' : ''}"
              aria-label="${escapeHtml(t('quran_search'))}"
              title="${escapeHtml(t('quran_search'))}"
              aria-expanded="false"
              aria-controls="quran-search-box"
            >
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7.5"/>
                <path d="M20 20l-3.5-3.5"/>
              </svg>
              <span class="quran-icon-btn__dot" aria-hidden="true"></span>
            </button>
          </div>
        </div>
      </div>

      <div class="search-box quran-search-box" id="quran-search-box">
        <input
          type="search"
          id="surah-search"
          class="search-input"
          placeholder="${t('quran_search')}"
          autocomplete="off"
        />
        <button type="button" id="surah-search-clear" class="search-clear-btn" aria-label="${t('cancel')}">×</button>
      </div>

      <div class="quran-search-history hidden" id="quran-search-history"></div>

      <div class="quran-list-tabs quran-list-tabs--3" role="tablist" style="--tab-idx: ${activeIdx}">
        <button type="button" class="quran-list-tab ${activeTab === 'surahs' ? 'active' : ''}" data-qtab="surahs" role="tab">
          ${isAr ? `السور (${formatNum(114)})` : 'Surahs (114)'}
        </button>
        <button type="button" class="quran-list-tab ${activeTab === 'juz' ? 'active' : ''}" data-qtab="juz" role="tab">
          ${isAr ? `الأجزاء (${formatNum(30)})` : 'Juz (30)'}
        </button>
        <button type="button" id="quran-tab-bookmarks" class="quran-list-tab ${activeTab === 'bookmarks' ? 'active' : ''}" data-qtab="bookmarks" role="tab">
          ${bookmarksTabLabel}
        </button>
        <span class="quran-tabs-indicator" aria-hidden="true"></span>
      </div>

      <div class="surah-list" id="surah-list">${initialListHtml}</div>
      <div class="ayah-search-results" id="ayah-search-results"></div>
    </div>
  `;

  const bindKhatmahEvents = () => {
    const slot = document.getElementById('quran-khatmah-slot');
    if (!slot) return;
    slot.addEventListener('click', async (e) => {
      const quickRead = e.target.closest('#khatmah-quick-read');
      if (quickRead) {
        const pg = parseInt(quickRead.dataset.khatmahPage, 10) || 1;
        const loc = await resolvePageToSurahAyah(pg);
        window.location.hash = `#/quran/${loc.surah}/${loc.ayah}`;
        return;
      }

      if (e.target.closest('#khatmah-open-modal')) {
        openKhatmahModal(false);
      }
    });
  };
  bindKhatmahEvents();

  container.addEventListener(
    'pointerdown',
    (e) => {
      const link = e.target.closest('a[href^="#/quran/"]');
      if (link) prefetchQuranHash(link.getAttribute('href'));
    },
    { passive: true }
  );
  warmLikelyQuranPages();

  const triggerOfflineDownload = async (silent = false) => {
    const btn = document.getElementById('btn-download-quran');
    const lbl = document.getElementById('offline-quran-btn-label');
    if (btn) btn.disabled = true;
    if (lbl) lbl.textContent = t('quran_downloading_offline');

    try {
      const ok = await downloadFullQuranOffline();
      if (!isMounted) return;
      if (ok) {
        const bar = document.getElementById('offline-quran-bar');
        if (bar) bar.outerHTML = renderOfflineBarMarkup();
        if (!silent) showToast(t('quran_offline_ready'), 'success', 2500);
      } else if (!silent) {
        if (btn) btn.disabled = false;
        if (lbl) lbl.textContent = t('quran_download_offline');
        showToast(t('quran_download_failed'), 'error');
      }
    } catch {
      if (!isMounted) return;
      if (btn) btn.disabled = false;
      if (lbl) lbl.textContent = t('quran_download_offline');
      if (!silent) showToast(t('quran_download_failed'), 'error');
    }
  };

  document.getElementById('btn-download-quran')?.addEventListener('click', () => {
    triggerOfflineDownload(false);
  });

  if (!isFullQuranDownloaded() && typeof navigator !== 'undefined' && navigator.onLine !== false) {
    autoWarmTimer = setTimeout(() => {
      if (isMounted && !isFullQuranDownloaded()) {
        triggerOfflineDownload(true);
      }
    }, 2200);
  } else {
    autoWarmTimer = setTimeout(() => {
      if (isMounted) warmAyahSearchIndex();
    }, 900);
  }

  const renderAyahSearchSection = async (query) => {
    const box = document.getElementById('ayah-search-results');
    const list = document.getElementById('surah-list');
    if (!box) return;
    const trimmed = (query || '').trim();
    const mySeq = ++ayahSearchSeq;

    if (trimmed.length < 2 || /^\d+$/.test(trimmed)) {
      box.innerHTML = '';
      return;
    }

    // Show subtle loading text only if index needs a moment (e.g. first-time offline warm-up)
    const hintTimer = setTimeout(() => {
      if (isMounted && mySeq === ayahSearchSeq) {
        box.innerHTML = `<p class="empty-state">${t('quran_searching_ayahs')}</p>`;
      }
    }, 180);

    const matches = await searchAyahs(trimmed, 30);
    clearTimeout(hintTimer);
    if (!isMounted || mySeq !== ayahSearchSeq) return;

    if (!matches || matches.length === 0) {
      box.innerHTML = '';
      // If neither surah/juz/bookmark list nor ayahs matched, show empty state once cleanly
      if (list && list.children.length === 0) {
        list.innerHTML = `<p class="empty-state">${t('quran_no_results')}</p>`;
      }
      return;
    }

    // Hide any "no results" placeholder when Ayah matches exist so results sit right under the search bar!
    const emptyEl = list?.querySelector('.empty-state');
    if (emptyEl) emptyEl.remove();

    const isArNow = getLang() === 'ar';
    box.innerHTML = `
      <div class="juz-group-header ayah-search-results__head">
        <span class="juz-group-header__title">${t('quran_ayah_results')}</span>
        <span class="juz-group-header__hizb">${formatNum(matches.length)}</span>
      </div>
      ${matches
        .map((m) => {
          const sTitle = isArNow ? m.surahName : m.surahEn;
          const ref = `${sTitle} • ${t('quran_ayah_single')} ${formatNum(m.ayah)}`;
          const pg = isArNow ? `ص ${formatNum(m.page)}` : `${t('quran_page')} ${m.page}`;
          return `
            <a
              href="#/quran/${m.surah}/${m.ayah}"
              class="surah-card ayah-search-card"
              data-surah="${m.surah}"
              data-ayah="${m.ayah}"
              data-page="${m.page}"
              data-surah-ar="${escapeHtml(m.surahName)}"
              data-surah-en="${escapeHtml(m.surahEn)}"
              data-text="${escapeHtml(m.text)}"
            >
              <div class="surah-card__info">
                <div class="rub-card__excerpt" dir="rtl">${escapeHtml(m.text)}</div>
                <div class="surah-card__name-en">${escapeHtml(ref)}</div>
              </div>
              <div class="surah-card__meta">
                <span class="surah-card__ayahs">${pg}</span>
              </div>
            </a>
          `;
        })
        .join('')}
    `;
  };

  const renderCurrentTab = (query = '') => {
    const trimmed = (query || '').trim();
    const willSearchAyahs = trimmed.length >= 2 && !/^\d+$/.test(trimmed);
    if (activeTab === 'juz') {
      renderJuzList(query, !willSearchAyahs);
    } else if (activeTab === 'bookmarks') {
      renderBookmarksList(query, !willSearchAyahs);
    } else {
      const filtered = query ? searchSurahs(allSurahs, query) : allSurahs;
      renderSurahList(filtered, false, !willSearchAyahs);
    }
    renderAyahSearchSection(query);
  };

  // Delegated bookmark delete inside list
  const listEl = document.getElementById('surah-list');
  // Save search history reliably on deen:link-activate (fast pointerup) AND click
  const onListCardActivate = (e) => {
    if (e.target.closest('.bookmark-card__delete')) return;
    const card = e.target.closest('a.surah-card[href^="#/quran/"]');
    if (!card) return;
    const q = (document.getElementById('surah-search')?.value || '').trim();
    const href = card.getAttribute('href') || '';
    const m = href.match(/^#\/quran\/(\d+)(?:\/(\d+))?$/);
    if (m && m[2]) {
      const sNum = parseInt(m[1], 10);
      const aNum = parseInt(m[2], 10);
      if (Number.isFinite(sNum)) {
        window.__deenSpotlightAyah = { surahNum: sNum, ayahNum: aNum };
      }
    }
    if (q.length >= 2) {
      addQuranSearchHistory({ type: 'query', query: q });
      syncSearchHistoryDot();
    }
  };
  listEl?.addEventListener('deen:link-activate', onListCardActivate, true);
  listEl?.addEventListener('click', onListCardActivate, true);

  listEl?.addEventListener('click', (e) => {
    const delBtn = e.target.closest('.bookmark-card__delete');
    if (!delBtn) return;
    e.preventDefault();
    e.stopPropagation();
    const surahNum = parseInt(delBtn.dataset.surah, 10);
    const ayahNum = parseInt(delBtn.dataset.ayah, 10);
    if (!Number.isFinite(surahNum) || !Number.isFinite(ayahNum)) return;
    const updated = removeBookmark(surahNum, ayahNum);
    const tabBtn = document.getElementById('quran-tab-bookmarks');
    if (tabBtn) {
      tabBtn.textContent =
        updated.length > 0
          ? `${t('quran_bookmarks_short')} (${formatNum(updated.length)})`
          : t('quran_bookmarks_short');
    }
    const q = document.getElementById('surah-search')?.value || '';
    renderBookmarksList(q);
    showToast(t('quran_bookmark_removed'), 'info', 1600);
  });

  const tabsBar = container.querySelector('.quran-list-tabs');
  container.querySelectorAll('.quran-list-tab').forEach((tabBtn) => {
    const activateTab = () => {
      const nextTab = tabBtn.dataset.qtab;
      if (!nextTab || nextTab === activeTab) return;
      activeTab = nextTab;
      const nextIdx = activeTab === 'juz' ? 1 : activeTab === 'bookmarks' ? 2 : 0;
      if (tabsBar) tabsBar.style.setProperty('--tab-idx', String(nextIdx));
      container.querySelectorAll('.quran-list-tab').forEach((b) => {
        const isSel = b.dataset.qtab === activeTab;
        b.classList.toggle('active', isSel);
        b.setAttribute('aria-selected', String(isSel));
      });
      const q = document.getElementById('surah-search')?.value || '';
      renderCurrentTab(q);
    };
    tabBtn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      activateTab();
    });
    tabBtn.addEventListener('click', activateTab);
  });

  const searchInput = document.getElementById('surah-search');
  const searchClearBtn = document.getElementById('surah-search-clear');
  const searchToggleBtn = document.getElementById('quran-search-toggle');
  const searchBox = document.getElementById('quran-search-box');
  const historyBox = document.getElementById('quran-search-history');
  const ayahResultsBox = document.getElementById('ayah-search-results');

  const renderSearchHistory = () => {
    if (!historyBox) return;
    const isOpen = Boolean(searchBox?.classList.contains('is-open'));
    const hasQuery = Boolean((searchInput?.value || '').trim());
    const items = getQuranSearchHistory();
    if (!isOpen || hasQuery || items.length === 0) {
      historyBox.classList.add('hidden');
      historyBox.innerHTML = '';
      return;
    }

    const isArNow = getLang() === 'ar';
    const clockSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>';
    const closeSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>';

    historyBox.classList.remove('hidden');
    historyBox.innerHTML = `
      <div class="quran-history-head">
        <span class="quran-history-title">${isArNow ? 'عمليات البحث الأخيرة' : 'Recent Searches'}</span>
        <button type="button" class="quran-history-clear" id="quran-history-clear-all">${isArNow ? 'مسح الكل' : 'Clear All'}</button>
      </div>
      <div class="quran-history-list">
        ${items
          .map((item) => {
            if (item.type === 'ayah') {
              const sTitle = isArNow ? (item.surahName || '') : (item.surahEn || item.surahName || '');
              const pgStr = item.page ? (isArNow ? ` • ص ${formatNum(item.page)}` : ` • P. ${item.page}`) : '';
              const sub = `${sTitle} • ${t('quran_ayah_single')} ${formatNum(item.ayah)}${pgStr}`;
              return `
                <div class="quran-history-row">
                  <a href="#/quran/${item.surah}/${item.ayah}" class="quran-history-row__main" data-history-ayah="${item.surah}:${item.ayah}">
                    <span class="quran-history-row__icon">${clockSvg}</span>
                    <span class="quran-history-row__body">
                      <span class="quran-history-row__text" dir="rtl">${escapeHtml(item.text || item.query || '')}</span>
                      <span class="quran-history-row__sub">${escapeHtml(sub)}</span>
                    </span>
                  </a>
                  <button type="button" class="quran-history-row__del" data-del-history="${escapeHtml(item.id)}" aria-label="${isArNow ? 'حذف' : 'Remove'}">${closeSvg}</button>
                </div>
              `;
            }
            return `
              <div class="quran-history-row">
                <button type="button" class="quran-history-row__main" data-history-query="${escapeHtml(item.query)}">
                  <span class="quran-history-row__icon">${clockSvg}</span>
                  <span class="quran-history-row__body">
                    <span class="quran-history-row__text">${escapeHtml(item.query)}</span>
                  </span>
                </button>
                <button type="button" class="quran-history-row__del" data-del-history="${escapeHtml(item.id)}" aria-label="${isArNow ? 'حذف' : 'Remove'}">${closeSvg}</button>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  };

  const syncSearchHistoryDot = () => {
    searchToggleBtn?.classList.toggle('has-history', getQuranSearchHistory().length > 0);
  };

  historyBox?.addEventListener('deen:link-activate', (e) => {
    const ayahLink = e.target.closest('[data-history-ayah]');
    if (!ayahLink) return;
    const [sStr, aStr] = String(ayahLink.dataset.historyAyah || '').split(':');
    const surahNum = parseInt(sStr, 10);
    const ayahNum = parseInt(aStr, 10) || 1;
    if (Number.isFinite(surahNum)) {
      window.__deenSpotlightAyah = { surahNum, ayahNum };
    }
  }, true);

  historyBox?.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-del-history]');
    if (delBtn) {
      e.preventDefault();
      e.stopPropagation();
      removeQuranSearchHistory(delBtn.dataset.delHistory);
      syncSearchHistoryDot();
      renderSearchHistory();
      return;
    }
    if (e.target.closest('#quran-history-clear-all')) {
      clearQuranSearchHistory();
      syncSearchHistoryDot();
      renderSearchHistory();
      return;
    }
    const qBtn = e.target.closest('[data-history-query]');
    if (qBtn && searchInput) {
      const q = qBtn.dataset.historyQuery || '';
      searchInput.value = q;
      prevQueryLen = q.length;
      syncClearBtn();
      renderSearchHistory();
      renderCurrentTab(q);
      return;
    }
    const ayahLink = e.target.closest('[data-history-ayah]');
    if (ayahLink) {
      const [sStr, aStr] = String(ayahLink.dataset.historyAyah || '').split(':');
      const surahNum = parseInt(sStr, 10);
      const ayahNum = parseInt(aStr, 10) || 1;
      if (Number.isFinite(surahNum)) {
        window.__deenSpotlightAyah = { surahNum, ayahNum };
      }
    }
  });

  const onAyahResultActivate = (e) => {
    const card = e.target.closest('.ayah-search-card');
    if (!card) return;
    const surah = parseInt(card.dataset.surah, 10);
    const ayah = parseInt(card.dataset.ayah, 10) || 1;
    const page = parseInt(card.dataset.page, 10) || 1;
    if (Number.isFinite(surah)) {
      window.__deenSpotlightAyah = { surahNum: surah, ayahNum: ayah };
      addQuranSearchHistory({
        type: 'ayah',
        query: (searchInput?.value || '').trim(),
        surah,
        ayah,
        page,
        surahName: card.dataset.surahAr || '',
        surahEn: card.dataset.surahEn || '',
        text: card.dataset.text || '',
      });
      syncSearchHistoryDot();
    }
  };
  ayahResultsBox?.addEventListener('deen:link-activate', onAyahResultActivate, true);
  ayahResultsBox?.addEventListener('click', onAyahResultActivate, true);

  const syncClearBtn = () => {
    if (!searchClearBtn || !searchInput) return;
    searchClearBtn.classList.toggle('is-visible', Boolean(searchInput.value.length));
  };
  let prevQueryLen = 0;
  let emptyRestoreRaf = null;

  searchToggleBtn?.addEventListener('click', () => {
    if (!searchBox || !searchToggleBtn) return;
    const willOpen = !searchBox.classList.contains('is-open');
    searchBox.classList.toggle('is-open', willOpen);
    searchToggleBtn.classList.toggle('is-active', willOpen);
    searchToggleBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    if (willOpen) {
      renderSearchHistory();
      requestAnimationFrame(() => searchInput?.focus());
    } else if (searchInput) {
      if (searchDebounceTimer) {
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = null;
      }
      if (searchInput.value) {
        searchInput.value = '';
        prevQueryLen = 0;
        syncClearBtn();
        if (ayahResultsBox) ayahResultsBox.innerHTML = '';
        renderCurrentTab('');
      }
      renderSearchHistory();
      searchInput.blur();
    }
  });
  searchClearBtn?.addEventListener('click', () => {
    if (!searchInput) return;
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    searchInput.value = '';
    prevQueryLen = 0;
    syncClearBtn();
    if (ayahResultsBox) ayahResultsBox.innerHTML = '';
    renderSearchHistory();
    renderCurrentTab('');
    searchInput.focus();
  });
  searchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const q = (searchInput.value || '').trim();
      if (q.length >= 2) {
        addQuranSearchHistory({ type: 'query', query: q });
        syncSearchHistoryDot();
        renderCurrentTab(q);
      }
    }
  });
  searchInput?.addEventListener('search', () => {
    const q = (searchInput.value || '').trim();
    if (q.length >= 2) {
      addQuranSearchHistory({ type: 'query', query: q });
      syncSearchHistoryDot();
    }
  });
  searchInput?.addEventListener('input', (e) => {
    const query = e.target.value;
    const isDeleting = query.length < prevQueryLen;
    prevQueryLen = query.length;
    syncClearBtn();

    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    if (emptyRestoreRaf) {
      cancelAnimationFrame(emptyRestoreRaf);
      emptyRestoreRaf = null;
    }

    // Invalidate any in-flight async ayah search immediately so old results never overwrite
    ayahSearchSeq++;

    if (!query.trim()) {
      if (ayahResultsBox && ayahResultsBox.innerHTML) ayahResultsBox.innerHTML = '';
      renderSearchHistory();
      // Defer restoring 114 surah cards by one frame so final backspace paints at 120fps
      emptyRestoreRaf = requestAnimationFrame(() => {
        emptyRestoreRaf = null;
        if (!isMounted || (searchInput && searchInput.value.trim())) return;
        renderCurrentTab('');
      });
      return;
    }

    renderSearchHistory();
    // While deleting rapidly, wait 210ms so held Backspace NEVER triggers heavy work mid-delete!
    // While typing forward, 140ms feels instant without wasting work between rapid letters.
    const delay = isDeleting ? 210 : 140;
    searchDebounceTimer = setTimeout(() => {
      if (!isMounted) return;
      renderCurrentTab(query);
    }, delay);
  });
}

function getFullSurahsHtml() {
  const lang = getLang();
  if (!cachedSurahsHtml.has(lang)) {
    cachedSurahsHtml.set(lang, allSurahs.map((s) => renderSurahCard(s)).join(''));
  }
  return cachedSurahsHtml.get(lang);
}

function buildJuzQuartersHtml(quarters) {
  const isAr = getLang() === 'ar';
  let lastJuz = -1;
  const parts = [];

  for (const r of quarters) {
    if (r.juz !== lastJuz) {
      lastJuz = r.juz;
      const jInfo = JUZ_LIST[r.juz - 1];
      const hizbStart = (r.juz - 1) * 2 + 1;
      const hizbEnd = hizbStart + 1;
      const juzHeaderTitle = isAr
        ? `${t('quran_juz')} ${formatNum(r.juz)}${jInfo ? ` — ${jInfo.nameAr}` : ''}`
        : `${t('quran_juz')} ${r.juz}${jInfo ? ` • ${jInfo.nameAr}` : ''}`;
      const hizbRange = isAr
        ? `${t('quran_hizb')} ${formatNum(hizbStart)} – ${formatNum(hizbEnd)}`
        : `${t('quran_hizb')} ${hizbStart} – ${hizbEnd}`;
      parts.push(`
        <div class="juz-group-header">
          <span class="juz-group-header__title">${juzHeaderTitle}</span>
          <span class="juz-group-header__hizb">${hizbRange}</span>
        </div>
      `);
    }

    const meta = getSurahMeta(r.surah);
    const surahName = meta ? (isAr ? meta.name : meta.englishName) : '';
    const rubLabel = getRubOrdinalLabel(r.rub, isAr);
    const hizbLabel = `${t('quran_hizb')} ${formatNum(r.hizb)}`;
    const posLine = `${rubLabel} • ${hizbLabel}`;
    const refLine = `${surahName} • ${t('quran_ayah_single')} ${formatNum(r.ayah)}`;
    const pageBadge = isAr ? `ص ${formatNum(r.page)}` : `${t('quran_page')} ${r.page}`;

    parts.push(`
      <a href="#/quran/${r.surah}/${r.ayah}" class="surah-card juz-card rub-card">
        <span class="juz-quarter-pie juz-quarter-pie--static" aria-hidden="true">${buildRubPieSvg(r.rub, r.hizb)}</span>
        <div class="surah-card__info">
          <div class="surah-card__name-ar rub-card__excerpt">${escapeHtml(r.text)}</div>
          <div class="rub-card__pos">${posLine}</div>
          <div class="surah-card__name-en">${refLine}</div>
        </div>
        <div class="surah-card__meta">
          <span class="surah-card__ayahs">${pageBadge}</span>
        </div>
      </a>
    `);
  }

  return parts.join('');
}

function setSlotHtmlIfChanged(el, html) {
  if (!el || el._lastHtml === html) return;
  el._lastHtml = html;
  el.innerHTML = html;
}

export function activate() {
  if (!isMounted) return;
  requestAnimationFrame(() => {
    if (!isMounted) return;
    const isAr = getLang() === 'ar';
    setSlotHtmlIfChanged(document.getElementById('quran-kahf-slot'), buildFridayKahfMarkup(isAr));
    setSlotHtmlIfChanged(document.getElementById('quran-continue-slot'), buildLastReadBannerMarkup(isAr));
    setSlotHtmlIfChanged(document.getElementById('quran-khatmah-slot'), buildKhatmahMarkup(isAr));
    const searchToggleBtn = document.getElementById('quran-search-toggle');
    if (searchToggleBtn) {
      searchToggleBtn.classList.toggle('has-history', getQuranSearchHistory().length > 0);
    }
    const bookmarksCount = getBookmarks().length;
    const tabBtn = document.getElementById('quran-tab-bookmarks');
    if (tabBtn) {
      const nextLabel =
        bookmarksCount > 0
          ? `${t('quran_bookmarks_short')} (${formatNum(bookmarksCount)})`
          : t('quran_bookmarks_short');
      if (tabBtn.textContent !== nextLabel) tabBtn.textContent = nextLabel;
    }
    if (activeTab === 'bookmarks') {
      const q = document.getElementById('surah-search')?.value || '';
      renderBookmarksList(q);
    }
    warmLikelyQuranPages();
  });
}

export function deactivate() {
  closeKhatmahModal();
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }
  if (autoWarmTimer) {
    clearTimeout(autoWarmTimer);
    autoWarmTimer = null;
  }
  if (pageWarmTimer) {
    clearTimeout(pageWarmTimer);
    pageWarmTimer = null;
  }
  ayahSearchSeq++;

  const searchBox = document.getElementById('quran-search-box');
  const searchToggleBtn = document.getElementById('quran-search-toggle');
  const searchInput = document.getElementById('surah-search');
  const searchClearBtn = document.getElementById('surah-search-clear');
  const historyBox = document.getElementById('quran-search-history');
  const ayahResultsBox = document.getElementById('ayah-search-results');

  if (searchBox) searchBox.classList.remove('is-open');
  if (searchToggleBtn) {
    searchToggleBtn.classList.remove('is-active');
    searchToggleBtn.setAttribute('aria-expanded', 'false');
    searchToggleBtn.classList.toggle('has-history', getQuranSearchHistory().length > 0);
  }
  if (historyBox) {
    historyBox.classList.add('hidden');
    historyBox.innerHTML = '';
  }
  if (ayahResultsBox) ayahResultsBox.innerHTML = '';
  if (searchClearBtn) searchClearBtn.classList.remove('is-visible');

  if (searchInput) {
    const hadText = Boolean(searchInput.value);
    searchInput.value = '';
    searchInput.blur();
    if (hadText) {
      if (activeTab === 'juz') renderJuzList('', true);
      else if (activeTab === 'bookmarks') renderBookmarksList('', true);
      else renderSurahList(allSurahs, false, true);
    }
  }
}

function getFullJuzHtml() {
  const lang = getLang();
  if (!cachedJuzHtml.has(lang)) {
    cachedJuzHtml.set(lang, buildJuzQuartersHtml(HIZB_QUARTERS));
  }
  return cachedJuzHtml.get(lang);
}

function renderSurahList(surahs, animate = true, showEmpty = true) {
  const list = document.getElementById('surah-list');
  if (!list) return;

  if (surahs.length === 0) {
    list.classList.remove('stagger-in');
    list.innerHTML = showEmpty ? `<p class="empty-state">${t('quran_no_results')}</p>` : '';
    return;
  }

  list.innerHTML = surahs === allSurahs ? getFullSurahsHtml() : surahs.map((s) => renderSurahCard(s)).join('');
  list.classList.remove('stagger-in');
}

function renderJuzList(query = '', showEmpty = true) {
  const list = document.getElementById('surah-list');
  if (!list) return;

  const trimmed = (query || '').trim();
  if (!trimmed) {
    list.innerHTML = getFullJuzHtml();
    return;
  }

  const qNorm = normalizeArabicWords(trimmed);
  const qLower = trimmed.toLowerCase();

  const items = HIZB_QUARTERS.filter((r) => {
    const meta = getSurahMeta(r.surah);
    const jInfo = JUZ_LIST[r.juz - 1];
    if (String(r.juz) === trimmed || String(r.hizb) === trimmed || String(r.page) === trimmed) return true;
    if (qNorm && normalizeArabicWords(r.text).includes(qNorm)) return true;
    if (jInfo && qNorm && normalizeArabicWords(jInfo.nameAr).includes(qNorm)) return true;
    if (meta && qNorm && normalizeArabicWords(meta.name).includes(qNorm)) return true;
    if (meta && meta.englishName?.toLowerCase().includes(qLower)) return true;
    return false;
  });

  if (items.length === 0) {
    list.innerHTML = showEmpty ? `<p class="empty-state">${t('quran_no_results')}</p>` : '';
    return;
  }

  list.innerHTML = buildJuzQuartersHtml(items);
}

function buildBookmarksHtml(items) {
  if (!items || items.length === 0) {
    return `
      <div class="bookmarks-empty-state">
        <div class="bookmarks-empty-state__icon" aria-hidden="true">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
        </div>
        <p class="bookmarks-empty-state__title">${t('quran_no_bookmarks')}</p>
        <p class="bookmarks-empty-state__hint">${t('quran_bookmarks_empty_hint')}</p>
      </div>
    `;
  }
  const isAr = getLang() === 'ar';
  return items
    .map((b) => {
      const meta = getSurahMeta(b.surahNumber);
      const surahLabel = meta ? (isAr ? meta.name : meta.englishName) : b.surahName || '';
      const subParts = [`${t('quran_ayah_single')} ${formatNum(b.ayahNumber)}`];
      if (b.pageNumber) {
        subParts.push(isAr ? `ص ${formatNum(b.pageNumber)}` : `P. ${b.pageNumber}`);
      }
      return `
        <div class="surah-card bookmark-card">
          <a href="#/quran/${b.surahNumber}/${b.ayahNumber}" class="bookmark-card__link">
            <div class="surah-card__info">
              <div class="surah-card__name-ar">${escapeHtml(surahLabel)}</div>
              <div class="surah-card__name-en">${subParts.join(' • ')}</div>
            </div>
          </a>
          <button type="button" class="bookmark-card__delete deen-close-btn" data-surah="${b.surahNumber}" data-ayah="${b.ayahNumber}" aria-label="${t('quran_remove_bookmark')}" title="${t('quran_remove_bookmark')}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>
      `;
    })
    .join('');
}

function renderBookmarksList(query = '', showEmpty = true) {
  const list = document.getElementById('surah-list');
  if (!list) return;
  const all = getBookmarks();
  const trimmed = (query || '').trim();
  if (!trimmed) {
    list.innerHTML = buildBookmarksHtml(all);
    return;
  }
  const qNorm = normalizeArabicWords(trimmed);
  const qLower = trimmed.toLowerCase();
  const filtered = all.filter((b) => {
    const meta = getSurahMeta(b.surahNumber);
    if (String(b.ayahNumber) === trimmed || String(b.pageNumber || '') === trimmed) return true;
    if (qNorm && normalizeArabicWords(b.surahName || '').includes(qNorm)) return true;
    if (qNorm && normalizeArabicWords(b.ayahText || '').includes(qNorm)) return true;
    if (meta && meta.englishName?.toLowerCase().includes(qLower)) return true;
    return false;
  });
  if (filtered.length === 0) {
    list.innerHTML = showEmpty ? `<p class="empty-state">${t('quran_no_results')}</p>` : '';
    return;
  }
  list.innerHTML = buildBookmarksHtml(filtered);
}

export function cleanup() {
  isMounted = false;
  closeKhatmahModal();
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }
  if (autoWarmTimer) {
    clearTimeout(autoWarmTimer);
    autoWarmTimer = null;
  }
  if (pageWarmTimer) {
    clearTimeout(pageWarmTimer);
    pageWarmTimer = null;
  }
}

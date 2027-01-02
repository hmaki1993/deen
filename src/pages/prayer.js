/**
 * دين — Prayer Times Page
 * Full daily schedule with cached instant load, localized Hijri date,
 * manual location refresh button, and Qibla link.
 */

import { t, getLang } from '../i18n/index.js';
import { normalizeArabicWords } from '../utils/arabic.js';
import {
  getPrayerTimes,
  getPrayerTimesByCity,
  getNextPrayer,
  getUserLocation,
  getLastKnownLocation,
  getInstantCachedPrayerData,
  syncPrayerNotificationsIfEnabled,
  togglePrayerMute,
  ADHAN_VOICES,
  selectAdhanVoice,
  previewAdhanVoice,
  stopAdhanVoice,
  listDownloadedAdhans,
  downloadAdhanVoice,
  syncWidgetPrayerTimes,
  shiftHHMM,
  getSavedLocationLabel,
  checkAlarmReliability,
  openLocationSettings,
  requestIgnoreBatteryOptimization,
  QUICK_CITIES,
} from '../api/prayer.js';
import {
  getPrayerNotificationsEnabled,
  setPrayerNotificationsEnabled,
  getAdhanVoice,
  OBLIGATORY_PRAYERS,
  getPrayerLogForDate,
  togglePrayerLogged,
  syncPrayerLogWithNative,
  getPrayerRecentDays,
  getSunnahReminders,
  setSunnahReminders,
  getPrayerOffsetMinutes,
  getIqamahDelayForPrayer,
  getEffectivePrayerOffset,
  setPerPrayerOffset,
  setPerPrayerIqamah,
  setManualCity,
} from '../utils/storage.js';
import { renderPrayerCard, SPEAKER_ON_SVG, SPEAKER_OFF_SVG } from '../components/prayer-card.js';
import { formatNum, getTimeDiff, formatCountdown, pad, formatPrayerTimeDisplay } from '../utils/helpers.js';
import { computeOfflineDateMeta, computeNaflTimes, getSunnahOccasionForDate } from '../utils/prayer-calc.js';
import { showToast } from '../utils/toast.js';

const PRAYER_ORDER = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
const GREGORIAN_MONTHS_AR = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];
const GREGORIAN_MONTHS_EN = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
const PRAYER_LABEL_KEYS = {
  Fajr: 'prayer_fajr',
  Sunrise: 'prayer_sunrise',
  Dhuhr: 'prayer_dhuhr',
  Asr: 'prayer_asr',
  Maghrib: 'prayer_maghrib',
  Isha: 'prayer_isha',
};

let isMounted = false;
let isTabActive = false;
let activePreviewId = null;
let prayerCountdownTimer = null;
let latestTimings = null;
let latestRawTimings = null;
let lastLoadedAt = 0;
let lastLoadedDateKey = '';
let loadSeq = 0;
let cityPickerReturnHandler = null;
let adhanPreviewResetTimer = null;
let selectedTrackerDateKey = null;

function getLocalDateKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatGregorianReadable(lang) {
  const now = new Date();
  const d = now.getDate();
  const m = now.getMonth();
  const y = now.getFullYear();
  if (lang === 'ar') {
    return `${formatNum(d)} ${GREGORIAN_MONTHS_AR[m]} ${formatNum(y)}`;
  }
  return `${d} ${GREGORIAN_MONTHS_EN[m]} ${y}`;
}

function buildHijriCardHtml(data, locNote = '') {
  const lang = getLang();
  let hijriText = '';
  if (data?.date?.hijri) {
    const h = data.date.hijri;
    hijriText =
      lang === 'ar'
        ? `${formatNum(h.day)} ${h.month.ar} ${formatNum(h.year)} هـ`
        : `${h.day} ${h.month.en} ${h.year} AH`;
  } else {
    const now = new Date();
    const meta = computeOfflineDateMeta(now);
    const h = meta.hijri;
    hijriText =
      lang === 'ar'
        ? `${formatNum(h.day)} ${h.month.ar} ${formatNum(h.year)} هـ`
        : `${h.day} ${h.month.en} ${h.year} AH`;
  }
  const readable = formatGregorianReadable(lang);

  const badges = [];
  const occasion = getSunnahOccasionForDate(new Date(), data?.date?.hijri || null);
  if (occasion) badges.push(lang === 'ar' ? occasion.ar : occasion.en);
  if (locNote) badges.push(locNote);
  if (data?.offline) badges.push(t('prayer_offline_badge'));

  return `
    <div class="hijri-date">
      <span class="hijri-date__label">${t('prayer_hijri')}</span>
      <span class="hijri-date__value">${hijriText}</span>
      <span class="hijri-date__gregorian">${readable}</span>
      ${badges.length > 0 ? `<span class="hijri-date__loc">${badges.join(' • ')}</span>` : ''}
    </div>
  `;
}

function renderNaflStripHtml(timings) {
  const nafl = computeNaflTimes(timings);
  if (!nafl) return '';
  return `
    <div class="nafl-strip">
      <div class="nafl-strip__item">
        <span class="nafl-strip__label">${t('prayer_duha')}</span>
        <span class="nafl-strip__time">${formatPrayerTimeDisplay(nafl.duhaStart)}</span>
      </div>
      <div class="nafl-strip__sep" aria-hidden="true"></div>
      <div class="nafl-strip__item">
        <span class="nafl-strip__label">${t('prayer_midnight')}</span>
        <span class="nafl-strip__time">${formatPrayerTimeDisplay(nafl.midnight)}</span>
      </div>
      <div class="nafl-strip__sep" aria-hidden="true"></div>
      <div class="nafl-strip__item">
        <span class="nafl-strip__label">${t('prayer_qiyam')}</span>
        <span class="nafl-strip__time">${formatPrayerTimeDisplay(nafl.lastThirdStart)}</span>
      </div>
    </div>
  `;
}

const WEEKDAY_SHORT_AR = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
const WEEKDAY_SHORT_EN = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function renderPrayerTrackerStripHtml() {
  const isAr = getLang() === 'ar';
  const days = getPrayerRecentDays(7);
  const todayObj = days[days.length - 1];
  const activeDay =
    (selectedTrackerDateKey && days.find((d) => d.dateKey === selectedTrackerDateKey)) || null;
  const displayDay = activeDay || todayObj;
  const displayCount = displayDay?.count || 0;
  const scoreText = isAr
    ? `${formatNum(displayCount)} من ${formatNum(5)}`
    : `${displayCount} / 5`;

  let checklistHtml = '';
  if (activeDay) {
    const dayLog = getPrayerLogForDate(activeDay.dateKey);
    const isFriday = activeDay.date.getDay() === 5;
    const dayTitle = activeDay.isToday
      ? isAr ? 'اليوم' : 'Today'
      : isAr
        ? `${WEEKDAY_SHORT_AR[activeDay.date.getDay()]} ${formatNum(activeDay.date.getDate())}`
        : `${GREGORIAN_MONTHS_EN[activeDay.date.getMonth()]} ${activeDay.date.getDate()}`;
    checklistHtml = `
      <div class="prayer-tracker-drawer">
        <div class="prayer-tracker-drawer__label">${dayTitle}</div>
        <div class="prayer-tracker-pills">
          ${OBLIGATORY_PRAYERS.map((p) => {
            const done = Boolean(dayLog[p]);
            const lblKey = p === 'Dhuhr' && isFriday ? 'prayer_jummah' : PRAYER_LABEL_KEYS[p];
            return `
              <button
                type="button"
                class="prayer-tracker-pill${done ? ' is-done' : ''}"
                data-tracker-toggle-date="${activeDay.dateKey}"
                data-tracker-toggle-prayer="${p}"
                aria-pressed="${done}"
              >
                <span class="prayer-tracker-pill__check" aria-hidden="true">${done ? '✓' : ''}</span>
                <span>${t(lblKey)}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  return `
    <section class="prayer-tracker-strip">
      <div class="prayer-tracker-strip__head">
        <span class="prayer-tracker-strip__title">${t('prayer_tracker_title')}</span>
        <span class="prayer-tracker-strip__score">${scoreText}</span>
      </div>
      <div class="prayer-tracker-week">
        ${days
          .map((d) => {
            const dow = d.date.getDay();
            const lbl = isAr ? WEEKDAY_SHORT_AR[dow] : WEEKDAY_SHORT_EN[dow];
            const stateClass = d.count >= 5 ? 'is-full' : d.count > 0 ? 'is-partial' : '';
            const isSelected = activeDay?.dateKey === d.dateKey;
            return `
              <button
                type="button"
                class="prayer-tracker-day${d.isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}"
                data-tracker-day="${d.dateKey}"
                aria-pressed="${isSelected}"
              >
                <span class="prayer-tracker-day__dot ${stateClass}">
                  ${d.count > 0 ? `<span class="prayer-tracker-day__num">${formatNum(d.count)}</span>` : ''}
                </span>
                <span class="prayer-tracker-day__lbl">${lbl}</span>
              </button>
            `;
          })
          .join('')}
      </div>
      ${checklistHtml}
    </section>
  `;
}

function renderSunnahRemindersCard() {
  const cfg = getSunnahReminders();
  const rows = [
    { key: 'kahfFriday', title: t('sunnah_kahf_title'), desc: t('sunnah_kahf_desc'), checked: cfg.kahfFriday },
    { key: 'fastingSunnah', title: t('sunnah_fasting_title'), desc: t('sunnah_fasting_desc'), checked: cfg.fastingSunnah },
    { key: 'duhaReminder', title: t('sunnah_duha_title'), desc: t('sunnah_duha_desc'), checked: cfg.duhaReminder },
    { key: 'qiyamReminder', title: t('sunnah_qiyam_title'), desc: t('sunnah_qiyam_desc'), checked: cfg.qiyamReminder },
  ];
  return `
    <section class="sunnah-reminders-card" id="sunnah-reminders-card">
      <div class="adhan-settings-card__head">
        <span class="adhan-settings-card__title">${t('sunnah_section_title')}</span>
      </div>
      ${rows
        .map(
          (r) => `
        <div class="sunnah-reminder-row">
          <div class="prayer-notif-card__info">
            <span class="prayer-notif-card__title">${r.title}</span>
            <span class="prayer-notif-card__desc">${r.desc}</span>
          </div>
          <label class="deen-switch" aria-label="${r.title}">
            <input type="checkbox" data-sunnah-toggle="${r.key}" ${r.checked ? 'checked' : ''} />
            <span class="deen-switch__slider"></span>
          </label>
        </div>
      `
        )
        .join('')}
    </section>
  `;
}

function formatPrayerRemaining(timeStr) {
  if (!timeStr) return '';
  const diff = getTimeDiff(timeStr);
  const { hours, minutes, seconds } = formatCountdown(diff);
  const clock = `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  return getLang() === 'ar' ? `باقي ${formatNum(clock)}` : `in ${clock}`;
}

function renderPrayerListHtml(timings) {
  const next = getNextPrayer(timings);
  return PRAYER_ORDER.map((p) => {
    const isNext = p === next?.name;
    const showCountdown = isNext || p === 'Sunrise';
    const cdText = showCountdown ? formatPrayerRemaining(timings[p]) : '';
    const offsetMin = getEffectivePrayerOffset(p);
    return renderPrayerCard(p, timings[p], isNext, cdText, offsetMin);
  }).join('');
}

function startPrayerCountdowns(timings) {
  latestTimings = timings;
  if (prayerCountdownTimer) clearInterval(prayerCountdownTimer);
  if (!timings) return;
  let activeNextName = getNextPrayer(timings)?.name || '';

  const tick = () => {
    if (!isMounted || !latestTimings) {
      if (prayerCountdownTimer) {
        clearInterval(prayerCountdownTimer);
        prayerCountdownTimer = null;
      }
      return;
    }
    const todayKey = getLocalDateKey();
    if (lastLoadedDateKey && todayKey !== lastLoadedDateKey) {
      loadAndRender(false);
      return;
    }
    const currentNextName = getNextPrayer(latestTimings)?.name || '';
    if (currentNextName && currentNextName !== activeNextName) {
      activeNextName = currentNextName;
      const listEl = document.getElementById('prayer-list');
      if (listEl) listEl.innerHTML = renderPrayerListHtml(latestTimings);
      const naflSlot = document.getElementById('nafl-strip-slot');
      if (naflSlot) naflSlot.innerHTML = renderNaflStripHtml(latestTimings);
      return;
    }
    document.querySelectorAll('[data-prayer-countdown]').forEach((el) => {
      const pName = el.dataset.prayerCountdown;
      if (pName && latestTimings[pName]) {
        el.textContent = formatPrayerRemaining(latestTimings[pName]);
      }
    });
  };
  prayerCountdownTimer = setInterval(tick, 1000);
}

function renderAdhanSelectorCard() {
  const lang = getLang();
  const isAr = lang === 'ar';
  const currentId = getAdhanVoice();
  return `
    <section class="adhan-settings-card glass-card" id="adhan-settings-card">
      <div class="adhan-settings-card__head">
        <span class="adhan-settings-card__title">🕌 ${t('adhan_section_title')}</span>
        <span class="adhan-settings-card__desc">${t('adhan_section_desc')}</span>
      </div>

      <div class="adhan-voice-list" id="adhan-voice-list">
        ${ADHAN_VOICES.map((v) => {
          const isSelected = v.id === currentId;
          const label = lang === 'ar' ? v.nameAr : v.nameEn;
          const tag = lang === 'ar' ? v.tagAr : v.tagEn;
          const canPreview = v.id !== 'default';
          return `
            <div class="adhan-voice-row ${isSelected ? 'is-selected' : ''}" data-adhan-id="${v.id}">
              <button type="button" class="adhan-voice-select" data-select-adhan="${v.id}">
                <span class="adhan-voice-radio">${isSelected ? '✓' : ''}</span>
                <span class="adhan-voice-text-col">
                  <span class="adhan-voice-name-line">
                    <span class="adhan-voice-name">${label}</span>
                    ${tag ? `<span class="adhan-voice-tag">${tag}</span>` : ''}
                    ${!v.bundled ? `<span class="adhan-dl-badge" data-adhan-dl-badge="${v.id}">${isAr ? 'تحميل' : 'Download'}</span>` : ''}
                  </span>
                  <div class="inline-dl-progress hidden" data-adhan-prog="${v.id}">
                    <div class="inline-dl-progress__bar"><div class="inline-dl-progress__fill" style="width:0%"></div></div>
                    <span class="inline-dl-progress__pct" dir="ltr">0%</span>
                  </div>
                </span>
              </button>
              ${
                canPreview
                  ? `<button type="button" class="adhan-preview-btn" data-preview-adhan="${v.id}" aria-label="Preview">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20"></polygon></svg>
                    </button>`
                  : ''
              }
            </div>
          `;
        }).join('')}
      </div>

      <div class="adhan-settings-card__actions hidden" id="adhan-stop-actions">
        <button type="button" id="btn-stop-adhan" class="btn btn--secondary adhan-stop-btn">
          ⏹ ${t('adhan_stop_btn')}
        </button>
      </div>
    </section>
  `;
}

export function render(container) {
  cleanup();
  isMounted = true;
  isTabActive = false;

  const instant = getInstantCachedPrayerData();
  if (instant?.data?.timings) {
    latestTimings = instant.data.timings;
    latestRawTimings = instant.data.rawTimings || instant.data.timings;
  }
  const initialListHtml = instant?.data?.timings
    ? renderPrayerListHtml(instant.data.timings)
    : `
        <div class="loading-spinner">
          <div class="spinner"></div>
          <p>${t('loading')}</p>
        </div>
      `;
  const initialLocLabel = getSavedLocationLabel(getLang());
  const initialHijriHtml = buildHijriCardHtml(instant?.data || null, '');

  container.innerHTML = `
    <div class="page page--prayer fade-in">
      <div class="page-header page-header--spread">
        <h2 class="page-title">${t('prayer_title')}</h2>
        <button id="btn-location-pill" class="header-action-pill" aria-label="${t('prayer_detect')}">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
          <span id="prayer-location-pill-text">${initialLocLabel || t('prayer_detect')}</span>
        </button>
      </div>

      <div id="prayer-hijri" class="prayer-hijri">${initialHijriHtml}</div>

      <div id="prayer-list" class="prayer-list">${initialListHtml}</div>

      <div id="nafl-strip-slot">${renderNaflStripHtml(instant?.data?.timings)}</div>

      <div id="prayer-tracker-slot">${renderPrayerTrackerStripHtml()}</div>

      <div class="prayer-notif-card glass-card">
        <div class="prayer-notif-card__info">
          <span class="prayer-notif-card__title"><svg class="inline-svg-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg> ${t('prayer_notif_title')}</span>
          <span class="prayer-notif-card__desc">${t('prayer_notif_desc')}</span>
        </div>
        <label class="deen-switch" aria-label="${t('prayer_notif_title')}">
          <input type="checkbox" id="prayer-notif-toggle" ${getPrayerNotificationsEnabled() ? 'checked' : ''} />
          <span class="deen-switch__slider"></span>
        </label>
      </div>

      ${renderSunnahRemindersCard()}

      <div id="prayer-reliability-slot"></div>

      ${renderAdhanSelectorCard()}
    </div>
  `;

  document.getElementById('btn-location-pill')?.addEventListener('click', () => {
    openCityPickerModal();
  });

  refreshReliabilityBanner();

  document.getElementById('prayer-notif-toggle')?.addEventListener('change', async (e) => {
    const enabled = Boolean(e.target.checked);
    setPrayerNotificationsEnabled(enabled);
    if (enabled) {
      const granted = await syncPrayerNotificationsIfEnabled();
      if (!isMounted) return;
      if (granted === false && window.Capacitor?.isNativePlatform?.()) {
        e.target.checked = false;
        setPrayerNotificationsEnabled(false);
        showToast(t('prayer_notif_denied'), 'error', 3000);
      } else {
        showToast(t('prayer_notif_enabled'), 'success', 2200);
      }
    } else {
      await syncPrayerNotificationsIfEnabled();
      if (isMounted) showToast(t('prayer_notif_disabled'), 'info', 1800);
    }
  });

  document.getElementById('sunnah-reminders-card')?.addEventListener('change', async (e) => {
    const input = e.target.closest('[data-sunnah-toggle]');
    if (!input) return;
    const key = input.dataset.sunnahToggle;
    if (!key) return;
    setSunnahReminders({ [key]: Boolean(input.checked) });
    await syncPrayerNotificationsIfEnabled();
  });

  bindAdhanVoiceEvents();

  document.getElementById('prayer-list')?.addEventListener('click', (e) => {
    const doneBtn = e.target.closest('[data-toggle-prayer-done]');
    if (doneBtn) {
      e.stopPropagation();
      const pName = doneBtn.dataset.togglePrayerDone;
      if (!pName) return;
      const nowDone = togglePrayerLogged(pName);
      doneBtn.classList.toggle('is-done', nowDone);
      doneBtn.setAttribute('aria-pressed', String(nowDone));
      const circle = doneBtn.querySelector('.prayer-done-dot__circle');
      if (circle) circle.textContent = nowDone ? '✓' : '';
      doneBtn.closest('.prayer-card')?.classList.toggle('is-prayed', nowDone);
      if (navigator.vibrate) {
        try { navigator.vibrate(18); } catch {}
      }
      const trackerSlot = document.getElementById('prayer-tracker-slot');
      if (trackerSlot) trackerSlot.innerHTML = renderPrayerTrackerStripHtml();
      return;
    }

    const btn = e.target.closest('[data-toggle-prayer-sound]');
    if (btn) {
      const prayerName = btn.dataset.togglePrayerSound;
      if (!prayerName) return;
      const nowMuted = togglePrayerMute(prayerName);
      btn.classList.toggle('is-muted', nowMuted);
      btn.setAttribute('aria-pressed', String(!nowMuted));
      btn.innerHTML = nowMuted ? SPEAKER_OFF_SVG : SPEAKER_ON_SVG;
      syncPrayerNotificationsIfEnabled();
      return;
    }

    const card = e.target.closest('.prayer-card[data-prayer-name]');
    if (card && latestTimings) {
      openPrayerCalibrationSheet(card.dataset.prayerName);
    }
  });

  document.getElementById('prayer-tracker-slot')?.addEventListener('click', (e) => {
    const dayBtn = e.target.closest('[data-tracker-day]');
    if (dayBtn) {
      const dk = dayBtn.dataset.trackerDay;
      selectedTrackerDateKey = selectedTrackerDateKey === dk ? null : dk;
      const trackerSlot = document.getElementById('prayer-tracker-slot');
      if (trackerSlot) trackerSlot.innerHTML = renderPrayerTrackerStripHtml();
      return;
    }

    const pillBtn = e.target.closest('[data-tracker-toggle-prayer]');
    if (pillBtn) {
      const dk = pillBtn.dataset.trackerToggleDate;
      const pName = pillBtn.dataset.trackerTogglePrayer;
      if (!dk || !pName) return;
      togglePrayerLogged(pName, dk);
      if (navigator.vibrate) {
        try { navigator.vibrate(18); } catch {}
      }
      const trackerSlot = document.getElementById('prayer-tracker-slot');
      if (trackerSlot) trackerSlot.innerHTML = renderPrayerTrackerStripHtml();
      // Sync top prayer list dots immediately if today was modified
      if (latestTimings) {
        const listEl = document.getElementById('prayer-list');
        if (listEl) listEl.innerHTML = renderPrayerListHtml(latestTimings);
      }
    }
  });

  // Refresh timings quietly in the background without blocking or showing spinners
  loadAndRender(false);

  // Pull any prayer ticks tapped on the Home Screen Widget immediately
  pullWidgetPrayerSync();
}

let visibilitySyncBound = false;
function pullWidgetPrayerSync() {
  syncPrayerLogWithNative()
    .then((changed) => {
      if (!changed || !isMounted) return;
      if (latestTimings) {
        const listEl = document.getElementById('prayer-list');
        if (listEl) listEl.innerHTML = renderPrayerListHtml(latestTimings);
      }
      const trackerSlot = document.getElementById('prayer-tracker-slot');
      if (trackerSlot) trackerSlot.innerHTML = renderPrayerTrackerStripHtml();
    })
    .catch(() => {});
}

if (typeof document !== 'undefined' && !visibilitySyncBound) {
  visibilitySyncBound = true;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && isMounted) {
      pullWidgetPrayerSync();
      refreshReliabilityBanner();
    }
  });
  window.addEventListener('deen-app-resumed', () => {
    if (isMounted) refreshReliabilityBanner();
  });
}

function setHtmlIfChanged(el, html) {
  if (!el || el._lastHtml === html) return;
  el._lastHtml = html;
  el.innerHTML = html;
}

export function activate() {
  if (!isMounted) return;
  isTabActive = true;
  if (latestTimings) {
    startPrayerCountdowns(latestTimings);
  }
  requestAnimationFrame(() => {
    if (!isMounted || !isTabActive) return;
    if (latestTimings) {
      setHtmlIfChanged(document.getElementById('prayer-list'), renderPrayerListHtml(latestTimings));
      setHtmlIfChanged(document.getElementById('nafl-strip-slot'), renderNaflStripHtml(latestTimings));
    }
    setHtmlIfChanged(document.getElementById('prayer-tracker-slot'), renderPrayerTrackerStripHtml());
    pullWidgetPrayerSync();
    const dateChanged = lastLoadedDateKey && getLocalDateKey() !== lastLoadedDateKey;
    if (dateChanged || Date.now() - lastLoadedAt > 5 * 60 * 1000) {
      loadAndRender(false);
    }
  });
}

export function deactivate() {
  isTabActive = false;
  if (prayerCountdownTimer) {
    clearInterval(prayerCountdownTimer);
    prayerCountdownTimer = null;
  }
  if (activePreviewId) {
    activePreviewId = null;
    updatePreviewButtonsUI();
    stopAdhanVoice();
  }
}

function updatePreviewButtonsUI() {
  const stopActions = document.getElementById('adhan-stop-actions');
  if (stopActions) stopActions.classList.toggle('hidden', !activePreviewId);

  document.querySelectorAll('.adhan-preview-btn').forEach((btn) => {
    const isPlaying = btn.dataset.previewAdhan === activePreviewId;
    btn.classList.toggle('is-playing', isPlaying);
    btn.innerHTML = isPlaying
      ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2"></rect></svg>`
      : `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20"></polygon></svg>`;
  });
}

function bindAdhanVoiceEvents() {
  const listEl = document.getElementById('adhan-voice-list');
  const isAr = getLang() === 'ar';
  let downloadedSet = new Set(['adhan_islam_sobhi', 'default']);
  let activeAdhanDl = null;

  const refreshBadges = () => {
    listEl?.querySelectorAll('[data-adhan-dl-badge]').forEach((b) => {
      const id = b.dataset.adhanDlBadge;
      const isDl = downloadedSet.has(id);
      b.classList.toggle('is-offline', isDl);
      b.textContent = isDl ? (isAr ? 'محمّل ✓' : 'Offline ✓') : (isAr ? 'تحميل' : 'Download');
    });
  };

  listDownloadedAdhans().then((set) => {
    downloadedSet = set;
    refreshBadges();
  });

  const setAdhanRowProg = (id, pct, visible) => {
    const box = listEl?.querySelector(`[data-adhan-prog="${id}"]`);
    if (!box) return;
    box.classList.toggle('hidden', !visible);
    const fill = box.querySelector('.inline-dl-progress__fill');
    const lbl = box.querySelector('.inline-dl-progress__pct');
    if (fill) fill.style.width = `${pct}%`;
    if (lbl) lbl.textContent = `${pct}%`;
  };

  const ensureDownloaded = async (id) => {
    if (downloadedSet.has(id)) return true;
    if (activeAdhanDl) return false;
    activeAdhanDl = id;
    setAdhanRowProg(id, 0, true);
    const ok = await downloadAdhanVoice(id, (pct) => setAdhanRowProg(id, pct, true));
    setAdhanRowProg(id, ok ? 100 : 0, false);
    activeAdhanDl = null;
    if (ok) {
      downloadedSet.add(id);
      refreshBadges();
    } else {
      showToast(isAr ? 'تعذر تحميل صوت الأذان' : 'Failed to download Adhan', 'error', 2000);
    }
    return ok;
  };

  listEl?.addEventListener('click', async (e) => {
    const previewBtn = e.target.closest('[data-preview-adhan]');
    if (previewBtn) {
      e.stopPropagation();
      const id = previewBtn.dataset.previewAdhan;
      if (adhanPreviewResetTimer) {
        clearTimeout(adhanPreviewResetTimer);
        adhanPreviewResetTimer = null;
      }
      if (activePreviewId === id) {
        activePreviewId = null;
        updatePreviewButtonsUI();
        await stopAdhanVoice();
      } else {
        if (!(await ensureDownloaded(id))) return;
        activePreviewId = id;
        updatePreviewButtonsUI();
        await previewAdhanVoice(id);
        adhanPreviewResetTimer = setTimeout(() => {
          adhanPreviewResetTimer = null;
          if (activePreviewId === id) {
            activePreviewId = null;
            updatePreviewButtonsUI();
          }
        }, 12000);
      }
      return;
    }

    const selectBtn = e.target.closest('[data-select-adhan]');
    if (selectBtn) {
      const id = selectBtn.dataset.selectAdhan;
      if (!id) return;
      if (!(await ensureDownloaded(id))) return;
      await selectAdhanVoice(id);

      listEl.querySelectorAll('.adhan-voice-row').forEach((row) => {
        const selected = row.dataset.adhanId === id;
        row.classList.toggle('is-selected', selected);
        const radio = row.querySelector('.adhan-voice-radio');
        if (radio) radio.textContent = selected ? '✓' : '';
      });

      if (id === 'default' && activePreviewId) {
        activePreviewId = null;
        updatePreviewButtonsUI();
        await stopAdhanVoice();
      }
      showToast(t('adhan_selected_toast'), 'success', 1800);
    }
  });

  document.getElementById('btn-stop-adhan')?.addEventListener('click', async () => {
    activePreviewId = null;
    updatePreviewButtonsUI();
    await stopAdhanVoice();
  });
}

async function loadAndRender(forceRefresh) {
  const seq = ++loadSeq;
  const list = document.getElementById('prayer-list');
  if (forceRefresh && list) {
    list.innerHTML = `
      <div class="loading-spinner">
        <div class="spinner"></div>
        <p>${t('loading')}</p>
      </div>
    `;
  }

  try {
    let data;
    let locNote = '';
    let resolvedCoords = null;
    try {
      const pos = await getUserLocation(forceRefresh);
      if (!isMounted || seq !== loadSeq) return;
      resolvedCoords = pos;
      if (pos.city) {
        locNote = getLang() === 'ar' ? pos.city : (pos.cityEn || pos.city);
      } else {
        const lbl = getSavedLocationLabel(getLang());
        if (lbl) locNote = lbl;
      }
      // Use auto-detected official country calculation method (parity with Home & Adhan alarms!)
      data = await getPrayerTimes(pos.lat, pos.lng, null, forceRefresh);
    } catch {
      if (!isMounted || seq !== loadSeq) return;
      const lastKnown = !forceRefresh ? getLastKnownLocation() : null;
      if (lastKnown) {
        resolvedCoords = lastKnown;
        locNote = getSavedLocationLabel(getLang()) || t('prayer_gps_loc');
        data = await getPrayerTimes(lastKnown.lat, lastKnown.lng, null, forceRefresh);
      } else {
        locNote = t('prayer_fallback_cairo');
        data = await getPrayerTimesByCity('Cairo', 'Egypt', 5, forceRefresh);
      }
    }

    if (!isMounted || seq !== loadSeq) return;
    lastLoadedAt = Date.now();
    lastLoadedDateKey = getLocalDateKey();
    // Only re-sync 140+ Android AlarmManager entries on explicit user location refresh (startup already syncs!)
    if (forceRefresh) {
      syncPrayerNotificationsIfEnabled(resolvedCoords);
    }

    const pillTextEl = document.getElementById('prayer-location-pill-text');
    if (pillTextEl) {
      const lbl = locNote || getSavedLocationLabel(getLang());
      pillTextEl.textContent = lbl || t('prayer_detect');
    }

    const hijriEl = document.getElementById('prayer-hijri');
    if (hijriEl && data.date?.hijri) {
      hijriEl.innerHTML = buildHijriCardHtml(data, '');
    }

    const listEl = document.getElementById('prayer-list');
    if (listEl) {
      latestTimings = data.timings;
      latestRawTimings = data.rawTimings || data.timings;
      listEl.innerHTML = renderPrayerListHtml(data.timings);
      if (isTabActive) startPrayerCountdowns(data.timings);
    }
    const naflSlot = document.getElementById('nafl-strip-slot');
    if (naflSlot) {
      naflSlot.innerHTML = renderNaflStripHtml(data.timings);
    }
  } catch {
    if (!isMounted) return;
    const listEl = document.getElementById('prayer-list');
    if (listEl) {
      listEl.innerHTML = `
        <div class="error-state">
          <p>${t('error')}</p>
          <button id="prayer-retry-btn" class="btn btn--primary">${t('retry')}</button>
        </div>
      `;
      document.getElementById('prayer-retry-btn')?.addEventListener('click', () => loadAndRender(true));
    }
  }
}

export function cleanup() {
  isMounted = false;
  isTabActive = false;
  latestTimings = null;
  latestRawTimings = null;
  lastLoadedAt = 0;
  lastLoadedDateKey = '';
  loadSeq++;
  if (cityPickerReturnHandler) {
    document.removeEventListener('visibilitychange', cityPickerReturnHandler);
    cityPickerReturnHandler = null;
  }
  if (adhanPreviewResetTimer) {
    clearTimeout(adhanPreviewResetTimer);
    adhanPreviewResetTimer = null;
  }
  document.getElementById('prayer-sheet-backdrop')?.remove();
  if (prayerCountdownTimer) {
    clearInterval(prayerCountdownTimer);
    prayerCountdownTimer = null;
  }
  if (activePreviewId) {
    activePreviewId = null;
    stopAdhanVoice();
  }
}

async function refreshReliabilityBanner() {
  const slot = document.getElementById('prayer-reliability-slot');
  if (!slot) return;
  const status = await checkAlarmReliability();
  if (!isMounted || !document.getElementById('prayer-reliability-slot')) return;
  if (status.batteryIgnored !== false) {
    slot.innerHTML = '';
    return;
  }
  const isAr = getLang() === 'ar';
  slot.innerHTML = `
    <div class="prayer-reliability-card">
      <div class="prayer-reliability-card__info">
        <span class="prayer-reliability-card__title">⚡ ${isAr ? 'تفعيل دقة الأذان في الخلفية' : 'Enable Exact Background Adhan'}</span>
        <span class="prayer-reliability-card__sub">${isAr ? 'استثنِ التطبيق من موفر البطارية ليؤذن في الثانية تماماً' : 'Allow unrestricted battery so Adhan fires on the exact second'}</span>
      </div>
      <button type="button" id="btn-fix-battery-opt" class="prayer-reliability-card__btn">
        ${isAr ? 'تفعيل الآن' : 'Enable'}
      </button>
    </div>
  `;
  document.getElementById('btn-fix-battery-opt')?.addEventListener('click', async () => {
    await requestIgnoreBatteryOptimization();
    await refreshReliabilityBanner();
    setTimeout(refreshReliabilityBanner, 400);
  });
}

function toMinutes24(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return 0;
  const [h, m] = hhmm.replace(/\s*\(.*\)/, '').trim().split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function openPrayerCalibrationSheet(prayerKey) {
  if (!latestTimings || !prayerKey) return;
  document.getElementById('prayer-sheet-backdrop')?.remove();

  const isAr = getLang() === 'ar';
  const isFriday = new Date().getDay() === 5;
  const lblKey =
    prayerKey === 'Dhuhr' && isFriday
      ? 'prayer_jummah'
      : prayerKey === 'Sunrise'
        ? 'prayer_sunrise'
        : (PRAYER_LABEL_KEYS[prayerKey] || prayerKey);
  const prayerLabel = t(lblKey);
  const rawBase = (latestRawTimings && latestRawTimings[prayerKey]) || latestTimings[prayerKey];
  const baseHHMM = rawBase.replace(/\s*\(.*\)/, '').trim();
  const baseMinutes = toMinutes24(baseHHMM);

  let draftOffset = getEffectivePrayerOffset(prayerKey);
  const isSunrise = prayerKey === 'Sunrise';
  let draftIqamah = isSunrise ? 0 : getIqamahDelayForPrayer(prayerKey);

  const backdrop = document.createElement('div');
  backdrop.id = 'prayer-sheet-backdrop';
  backdrop.className = 'prayer-sheet-backdrop';
  backdrop.innerHTML = `
    <div class="prayer-sheet" role="dialog" aria-modal="true">
      <div class="prayer-sheet__handle"></div>
      <div class="prayer-sheet__head">
        <h3 class="prayer-sheet__title">${isAr ? `ضبط وقت ${prayerLabel}` : `Calibrate ${prayerLabel}`}</h3>
        <button type="button" class="prayer-sheet__close" id="prayer-sheet-close" aria-label="Close">✕</button>
      </div>

      <div class="prayer-sheet__hero">
        <div class="prayer-sheet__hero-time" id="prayer-sheet-hero-time"></div>
        <div class="prayer-sheet__hero-meta">
          <span id="prayer-sheet-orig">${isAr ? 'الوقت الأصلي:' : 'Original:'} ${formatPrayerTimeDisplay(baseHHMM)}</span>
          <span class="prayer-sheet__delta-badge" id="prayer-sheet-delta"></span>
        </div>
      </div>

      <div class="prayer-sheet__steppers" dir="ltr">
        <button type="button" class="prayer-sheet__step-btn" data-cal-step="-5">−5</button>
        <button type="button" class="prayer-sheet__step-btn" data-cal-step="-1">−1</button>
        <button type="button" class="prayer-sheet__step-btn" data-cal-step="1">+1</button>
        <button type="button" class="prayer-sheet__step-btn" data-cal-step="5">+5</button>
      </div>

      <div class="prayer-sheet__group">
        <div class="prayer-sheet__time-row">
          <label class="prayer-sheet__time-label" for="prayer-cal-exact-time">${isAr ? 'أو اختر الوقت بالظبط (ساعة : دقيقة)' : 'Or pick exact time (HH:MM)'}</label>
          <input type="time" id="prayer-cal-exact-time" class="prayer-sheet__time-input" dir="ltr" />
        </div>
        ${
          !isSunrise
            ? `
          <div class="prayer-sheet__group-sep"></div>
          <div class="prayer-sheet__iqamah-row">
            <div class="prayer-sheet__iqamah-info">
              <span class="prayer-sheet__iqamah-title">${isAr ? 'الإقامة بعد الأذان' : 'Iqamah Delay'}</span>
              <span class="prayer-sheet__iqamah-sub" id="prayer-sheet-iqamah-preview"></span>
            </div>
            <div class="prayer-cal-stepper" dir="ltr">
              <button type="button" class="prayer-cal-btn" id="sheet-iqamah-dec">−</button>
              <span class="prayer-cal-val" id="sheet-iqamah-val"></span>
              <button type="button" class="prayer-cal-btn" id="sheet-iqamah-inc">+</button>
            </div>
          </div>
        `
            : ''
        }
      </div>

      <div class="prayer-sheet__actions">
        <button type="button" class="prayer-sheet__btn-secondary" id="prayer-sheet-reset">${isAr ? 'إعادة للأصل' : 'Reset'}</button>
        <button type="button" class="prayer-sheet__btn-primary" id="prayer-sheet-save">${isAr ? 'حفظ وتطبيق' : 'Save & Apply'}</button>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);

  const syncSheetUI = () => {
    const targetHHMM = shiftHHMM(baseHHMM, draftOffset);
    const heroEl = document.getElementById('prayer-sheet-hero-time');
    if (heroEl) heroEl.textContent = formatPrayerTimeDisplay(targetHHMM);

    const deltaEl = document.getElementById('prayer-sheet-delta');
    if (deltaEl) {
      if (draftOffset === 0) {
        deltaEl.textContent = isAr ? 'مطابق للأصل' : 'Exact';
      } else {
        const sign = draftOffset > 0 ? '+' : '−';
        const abs = Math.abs(draftOffset);
        deltaEl.textContent = isAr ? `${sign}${formatNum(abs)} د` : `${sign}${abs} min`;
      }
    }

    const timeInput = document.getElementById('prayer-cal-exact-time');
    if (timeInput) timeInput.value = targetHHMM;

    if (!isSunrise) {
      const iqVal = document.getElementById('sheet-iqamah-val');
      if (iqVal) iqVal.textContent = isAr ? `${formatNum(draftIqamah)} د` : `${draftIqamah}m`;
      const iqPrev = document.getElementById('prayer-sheet-iqamah-preview');
      if (iqPrev) {
        const iqTime = shiftHHMM(targetHHMM, draftIqamah);
        iqPrev.textContent = isAr ? `الإقامة: ${formatPrayerTimeDisplay(iqTime)}` : `Iqamah: ${formatPrayerTimeDisplay(iqTime)}`;
      }
    }
  };

  syncSheetUI();

  const closeSheet = () => backdrop.remove();
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeSheet();
  });
  document.getElementById('prayer-sheet-close')?.addEventListener('click', closeSheet);

  backdrop.querySelectorAll('[data-cal-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const step = parseInt(btn.dataset.calStep, 10) || 0;
      draftOffset = Math.max(-60, Math.min(60, draftOffset + step));
      syncSheetUI();
    });
  });

  document.getElementById('prayer-cal-exact-time')?.addEventListener('change', (e) => {
    const val = e.target.value;
    if (!val || !val.includes(':')) return;
    let diff = toMinutes24(val) - baseMinutes;
    if (diff > 720) diff -= 1440;
    if (diff < -720) diff += 1440;
    draftOffset = Math.max(-60, Math.min(60, diff));
    syncSheetUI();
  });

  document.getElementById('sheet-iqamah-dec')?.addEventListener('click', () => {
    draftIqamah = Math.max(1, draftIqamah - 1);
    syncSheetUI();
  });
  document.getElementById('sheet-iqamah-inc')?.addEventListener('click', () => {
    draftIqamah = Math.min(60, draftIqamah + 1);
    syncSheetUI();
  });

  document.getElementById('prayer-sheet-reset')?.addEventListener('click', async () => {
    setPerPrayerOffset(prayerKey, 0);
    if (!isSunrise) setPerPrayerIqamah(prayerKey, null);
    closeSheet();
    await loadAndRender(false);
    window.dispatchEvent(new CustomEvent('deen-location-updated', { detail: { prayerData: { timings: latestTimings } } }));
    await syncPrayerNotificationsIfEnabled();
    showToast(isAr ? 'تمت إعادة التوقيت للأصل' : 'Reset to original time', 'info', 1800);
  });

  document.getElementById('prayer-sheet-save')?.addEventListener('click', async () => {
    const globalOffset = getPrayerOffsetMinutes();
    setPerPrayerOffset(prayerKey, draftOffset - globalOffset);
    if (!isSunrise) setPerPrayerIqamah(prayerKey, draftIqamah);
    const savedHHMM = shiftHHMM(baseHHMM, draftOffset);
    closeSheet();
    await loadAndRender(false);
    if (latestTimings) {
      syncWidgetPrayerTimes(null, latestTimings);
      window.dispatchEvent(new CustomEvent('deen-location-updated', { detail: { prayerData: { timings: latestTimings } } }));
    }
    await syncPrayerNotificationsIfEnabled();
    showToast(
      isAr ? `تم ضبط ${prayerLabel} على ${formatPrayerTimeDisplay(savedHHMM)}` : `${prayerLabel} set to ${formatPrayerTimeDisplay(savedHHMM)}`,
      'success',
      2000
    );
  });
}

function openCityPickerModal() {
  document.getElementById('prayer-sheet-backdrop')?.remove();
  const isAr = getLang() === 'ar';

  const backdrop = document.createElement('div');
  backdrop.id = 'prayer-sheet-backdrop';
  backdrop.className = 'prayer-sheet-backdrop';
  backdrop.innerHTML = `
    <div class="prayer-sheet prayer-sheet--cities" role="dialog" aria-modal="true">
      <div class="prayer-sheet__handle"></div>
      <div class="prayer-sheet__head">
        <h3 class="prayer-sheet__title">${isAr ? 'اختر المحافظة أو المدينة' : 'Select City / Governorate'}</h3>
        <button type="button" class="prayer-sheet__close" id="prayer-sheet-close" aria-label="Close">✕</button>
      </div>
      <button type="button" id="city-picker-auto-gps" class="city-picker-auto-btn">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
        <span>${isAr ? 'تحديد موقعي تلقائياً' : 'Detect My Location Automatically'}</span>
      </button>
      <input
        type="search"
        id="city-picker-search"
        class="city-picker-search"
        placeholder="${isAr ? 'ابحث باسم المحافظة أو المدينة...' : 'Search city...'}"
      />
      <div class="city-picker-list" id="city-picker-list"></div>
    </div>
  `;
  document.body.appendChild(backdrop);

  const renderCities = (q = '') => {
    const listEl = document.getElementById('city-picker-list');
    if (!listEl) return;
    const rawNeedle = q.trim().toLowerCase();
    const normNeedle = normalizeArabicWords(q || '');
    const filtered = QUICK_CITIES.filter((c) => {
      if (!rawNeedle) return true;
      if (c.nameEn.toLowerCase().includes(rawNeedle)) return true;
      if (c.nameAr.includes(rawNeedle)) return true;
      return normNeedle ? normalizeArabicWords(c.nameAr).includes(normNeedle) : false;
    });
    listEl.innerHTML = filtered
      .map(
        (c, idx) => `
      <button type="button" class="city-picker-item" data-city-idx="${idx}" data-lat="${c.lat}" data-lng="${c.lng}" data-ar="${c.nameAr}" data-en="${c.nameEn}">
        <span class="city-picker-item__ar">${isAr ? c.nameAr : c.nameEn}</span>
        <span class="city-picker-item__en">${isAr ? c.nameEn : c.nameAr}</span>
      </button>
    `
      )
      .join('');
  };
  renderCities();

  const closeSheet = () => backdrop.remove();
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeSheet();
  });
  document.getElementById('prayer-sheet-close')?.addEventListener('click', closeSheet);
  document.getElementById('city-picker-auto-gps')?.addEventListener('click', async () => {
    closeSheet();
    const st = await checkAlarmReliability().catch(() => null);
    if (st && st.locationEnabled === false) {
      showToast(
        isAr ? 'شغّل الموقع (GPS) ثم ارجع للتطبيق' : 'Turn on GPS then return to Deen',
        'info',
        2600
      );
      if (cityPickerReturnHandler) {
        document.removeEventListener('visibilitychange', cityPickerReturnHandler);
      }
      cityPickerReturnHandler = () => {
        if (document.visibilityState !== 'visible') return;
        document.removeEventListener('visibilitychange', cityPickerReturnHandler);
        cityPickerReturnHandler = null;
        loadAndRender(true);
      };
      document.addEventListener('visibilitychange', cityPickerReturnHandler);
      const opened = await openLocationSettings().catch(() => false);
      if (!opened && cityPickerReturnHandler) {
        document.removeEventListener('visibilitychange', cityPickerReturnHandler);
        cityPickerReturnHandler = null;
      }
      return;
    }
    await loadAndRender(true);
  });
  document.getElementById('city-picker-search')?.addEventListener('input', (e) => {
    renderCities(e.target.value);
  });

  document.getElementById('city-picker-list')?.addEventListener('click', async (e) => {
    const item = e.target.closest('.city-picker-item');
    if (!item) return;
    const city = {
      nameAr: item.dataset.ar,
      nameEn: item.dataset.en,
      lat: parseFloat(item.dataset.lat),
      lng: parseFloat(item.dataset.lng),
    };
    setManualCity(city);
    closeSheet();
    await loadAndRender(false);
    if (latestTimings) {
      syncWidgetPrayerTimes(city, latestTimings);
      window.dispatchEvent(new CustomEvent('deen-location-updated', { detail: { coords: city, prayerData: { timings: latestTimings } } }));
    }
    await syncPrayerNotificationsIfEnabled(city);
    showToast(isAr ? `تم ضبط المدينة: ${city.nameAr}` : `City set: ${city.nameEn}`, 'success', 2000);
  });
}

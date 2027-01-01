/**
 * دين (Deen) — Prayer Time Card
 * Renders a single prayer time entry with a borderless speaker toggle button,
 * localized name, formatted time, and a "next" badge for the upcoming prayer.
 */

import { t, getLang } from '../i18n/index.js';
import { formatPrayerTimeDisplay, formatNum } from '../utils/helpers.js';
import { isPrayerMuted } from '../api/prayer.js';
import { OBLIGATORY_PRAYERS, isPrayerLoggedToday } from '../utils/storage.js';

const prayerKeyMap = {
  Fajr:    'prayer_fajr',
  Sunrise: 'prayer_sunrise',
  Dhuhr:   'prayer_dhuhr',
  Asr:     'prayer_asr',
  Maghrib: 'prayer_maghrib',
  Isha:    'prayer_isha',
};

export const SPEAKER_ON_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;

export const SPEAKER_OFF_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`;

export function renderPrayerCard(prayerName, time, isNext = false, countdownText = '', offsetMin = 0) {
  const isFriday = new Date().getDay() === 5;
  const labelKey =
    prayerName === 'Dhuhr' && isFriday ? 'prayer_jummah' : (prayerKeyMap[prayerName] || prayerName);
  const muted = isPrayerMuted(prayerName);
  const trackable = OBLIGATORY_PRAYERS.includes(prayerName);
  const doneToday = trackable && isPrayerLoggedToday(prayerName);
  const isAr = getLang() === 'ar';
  const sign = offsetMin > 0 ? '+' : '−';
  const calPill =
    offsetMin !== 0
      ? `<span class="prayer-card__cal-pill">${sign}${isAr ? formatNum(Math.abs(offsetMin)) + ' د' : Math.abs(offsetMin) + 'm'}</span>`
      : '';

  return `
    <div class="prayer-card prayer-card--tappable ${isNext ? 'prayer-card--next' : ''}${doneToday ? ' is-prayed' : ''}" data-prayer-name="${prayerName}">
      <button
        type="button"
        class="prayer-card__speaker ${muted ? 'is-muted' : ''}"
        data-toggle-prayer-sound="${prayerName}"
        aria-label="${isAr ? `تنبيه ${t(labelKey)}` : `Toggle ${t(labelKey)} Adhan`}"
        aria-pressed="${!muted}"
      >${muted ? SPEAKER_OFF_SVG : SPEAKER_ON_SVG}</button>
      <div class="prayer-card__info">
        <div class="prayer-card__title-row">
          <span class="prayer-card__name">${t(labelKey)}</span>
          ${isNext ? `<span class="prayer-card__badge">${t('prayer_next')}</span>` : ''}
          ${calPill}
        </div>
        ${countdownText ? `<span class="prayer-card__countdown" data-prayer-countdown="${prayerName}">${countdownText}</span>` : ''}
      </div>
      <div class="prayer-card__right">
        <div class="prayer-card__time">${formatPrayerTimeDisplay(time)}</div>
        ${
          trackable
            ? `<button
                type="button"
                class="prayer-done-dot${doneToday ? ' is-done' : ''}"
                data-toggle-prayer-done="${prayerName}"
                aria-label="${isAr ? `تحديد ${t(labelKey)} كمُصلّاة` : `Mark ${t(labelKey)} prayed`}"
                aria-pressed="${doneToday}"
              ><span class="prayer-done-dot__circle" aria-hidden="true">${doneToday ? '✓' : ''}</span></button>`
            : `<span class="prayer-done-dot-spacer" aria-hidden="true"></span>`
        }
      </div>
    </div>
  `;
}

/**
 * Helper Utilities
 * Common formatting and calculation functions used across the Deen app.
 */

import { t, getLang } from '../i18n/index.js';

/** Arabic-Indic numeral characters (٠–٩) */
const ARABIC_NUMS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

/**
 * Escape unsafe HTML characters before injecting text into innerHTML templates.
 */
export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Convert a number to Arabic-Indic numerals.
 * @param {number|string} num - Number to convert
 * @returns {string} Number with Arabic-Indic digits
 */
export function toArabicNum(num) {
  return String(num).replace(/[0-9]/g, (d) => ARABIC_NUMS[d]);
}

/**
 * Format a number based on the current language.
 * Arabic → Arabic-Indic numerals, English → Western numerals.
 * @param {number|string} num - Number to format
 * @returns {string} Formatted number string
 */
export function formatNum(num) {
  return getLang() === 'ar' ? toArabicNum(num) : String(num);
}

/**
 * Render an authentic ornate Islamic Rub-el-Hizb (8-pointed star) ayah medallion.
 * Always uses Arabic-Indic numerals inside Quranic text for calligraphic harmony.
 */
export function renderAyahMedallion(ayahNumber, extraClass = '') {
  const digitsStr = toArabicNum(ayahNumber);
  const len = String(ayahNumber).length;
  const sizeAttr = len >= 3 ? ' data-digits="3"' : len === 2 ? ' data-digits="2"' : '';
  const cls = extraClass ? `ayah-medallion ${extraClass}` : 'ayah-medallion';
  return `<span class="${cls}"${sizeAttr}><svg class="ayah-medallion__svg" viewBox="0 0 36 36" aria-hidden="true"><rect x="6" y="6" width="24" height="24" rx="3" fill="none" stroke="currentColor" stroke-width="1.35"/><rect x="6" y="6" width="24" height="24" rx="3" transform="rotate(45 18 18)" fill="none" stroke="currentColor" stroke-width="1.35"/><circle class="ayah-medallion__core" cx="18" cy="18" r="10.6" stroke="currentColor" stroke-width="1.05"/></svg><span class="ayah-medallion__num">${digitsStr}</span></span>`;
}

/**
 * Clean a time string for display.
 * Removes timezone abbreviations like "(EET)" from API responses.
 * @param {string} timeStr - Raw time string (e.g. "05:23 (EET)")
 * @returns {string} Clean time string (e.g. "05:23")
 */
export function formatTime(timeStr) {
  if (!timeStr) return '';
  // Remove any timezone info in parentheses
  const clean = timeStr.replace(/\s*\(.*\)/, '').trim();
  return clean;
}

/**
 * Format an HH:MM 24-hour time string into localized 12-hour display (e.g. "٣:٤٢ م" or "3:42 PM").
 */
export function formatPrayerTimeDisplay(timeStr) {
  const clean = formatTime(timeStr);
  if (!clean || !clean.includes(':')) return clean || '--:--';
  const [rawH, rawM] = clean.split(':').map(Number);
  if (!Number.isFinite(rawH) || !Number.isFinite(rawM)) return clean;

  const isPm = rawH >= 12;
  const hour12 = rawH % 12 === 0 ? 12 : rawH % 12;
  const minPadded = String(rawM).padStart(2, '0');
  const suffix = isPm ? t('time_pm') : t('time_am');
  const formattedClock = `${formatNum(hour12)}:${formatNum(minPadded)}`;
  return `${formattedClock} ${suffix}`;
}

/**
 * Calculate milliseconds until a given HH:MM time today (or tomorrow if passed).
 * @param {string} timeStr - Time in "HH:MM" format
 * @returns {number} Milliseconds until target time
 */
export function getTimeDiff(timeStr) {
  if (!timeStr || typeof timeStr !== 'string' || !timeStr.includes(':')) return 0;
  const clean = formatTime(timeStr);
  const [hours, minutes] = clean.split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0;
  const now = new Date();
  const target = new Date();
  target.setHours(hours, minutes, 0, 0);
  // If the target time has already passed today, set it to tomorrow
  if (target <= now) target.setDate(target.getDate() + 1);
  return target - now;
}

/**
 * Convert milliseconds into hours, minutes, seconds components.
 * @param {number} ms - Milliseconds
 * @returns {{ hours: number, minutes: number, seconds: number }}
 */
export function formatCountdown(ms) {
  if (ms <= 0) return { hours: 0, minutes: 0, seconds: 0 };
  const totalSeconds = Math.floor(ms / 1000);
  return {
    hours: Math.floor(totalSeconds / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  };
}

/**
 * Pad a number with a leading zero (e.g. 5 → "05").
 * @param {number} num - Number to pad
 * @returns {string} Zero-padded string
 */
export function pad(num) {
  return String(num).padStart(2, '0');
}

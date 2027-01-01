/**
 * ════════════════════════════════════════════
 *  دين (Deen) — Surah Card Component
 * ════════════════════════════════════════════
 *  Renders a single surah entry for the Quran
 *  index. Shows surah number, Arabic name,
 *  English name, ayah count & revelation type.
 * ════════════════════════════════════════════
 */

import { t, getLang } from '../i18n/index.js';
import { formatNum, escapeHtml } from '../utils/helpers.js';

// ── Render ─────────────────────────────────

/**
 * Render a surah list-item card
 * @param {Object} surah — Surah data object
 * @param {number} surah.number
 * @param {string} surah.name          — Arabic surah name
 * @param {string} surah.englishName   — English transliteration
 * @param {number} surah.numberOfAyahs
 * @param {string} surah.revelationType — 'Meccan' | 'Medinan'
 * @returns {string} Card markup (anchor link to surah reader)
 */
export function renderSurahCard(surah) {
  if (!surah) return '';
  const isAr = getLang() === 'ar';
  const rawRev = String(surah.revelationType || 'Meccan');
  const revSlug = rawRev.toLowerCase() === 'medinan' ? 'medinan' : 'meccan';
  const revType = revSlug === 'meccan' ? t('quran_meccan') : t('quran_medinan');
  const count = Number(surah.numberOfAyahs) || 0;
  const ayahWord = isAr ? (count > 10 ? 'آية' : 'آيات') : (count === 1 ? 'Ayah' : t('quran_ayahs'));

  return `
    <a href="#/quran/${Number(surah.number) || 1}" class="surah-card glass-card">
      <div class="surah-card__number">
        <span>${formatNum(surah.number)}</span>
      </div>
      <div class="surah-card__info">
        <span class="surah-card__name-ar" dir="rtl">${escapeHtml(surah.name || '')}</span>
        <span class="surah-card__name-en" dir="ltr">${escapeHtml(surah.englishName || '')}</span>
      </div>
      <div class="surah-card__meta">
        <span class="surah-card__ayahs">${formatNum(count)} ${ayahWord}</span>
        <span class="surah-card__type surah-card__type--${revSlug}">${escapeHtml(revType)}</span>
      </div>
    </a>
  `;
}

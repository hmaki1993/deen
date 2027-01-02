/**
 * دين (Deen) — قصص الأنبياء (٢٥ نبياً)
 * Unified, clutter-free iOS list: tap any prophet to Read or Listen.
 */

import { getLang } from '../i18n/index.js';
import { PROPHETS_INDEX, getProphetMetaById } from '../api/stories.js';
import { getReadStories, getLastReadStory } from '../utils/storage.js';
import { normalizeArabicWords } from '../utils/arabic.js';
import { formatNum, escapeHtml } from '../utils/helpers.js';

const HEADPHONE_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>';

function buildContinueMarkup(isAr) {
  const last = getLastReadStory();
  if (!last || !last.id) return '';
  const meta = getProphetMetaById(last.id);
  const displayName = isAr ? (meta?.nameAr || last.nameAr) : (meta?.nameEn || last.nameAr);
  return `
    <a href="#/stories/${encodeURIComponent(last.id)}" class="story-continue-pill">
      <span class="story-continue-pill__icon" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
      </span>
      <span class="story-continue-pill__text">
        <span>${isAr ? 'متابعة القراءة:' : 'Continue:'}</span>
        <strong>${escapeHtml(displayName)}</strong>
      </span>
      <span class="story-continue-pill__arrow" aria-hidden="true">${isAr ? '‹' : '›'}</span>
    </a>
  `;
}

function buildRowsHtml(isAr, query = '') {
  const readSet = new Set(getReadStories());
  const qNorm = normalizeArabicWords(query || '').trim().toLowerCase();

  const filtered = PROPHETS_INDEX.filter((p) => {
    if (!qNorm) return true;
    const hay = normalizeArabicWords(
      `${p.nameAr} ${p.nameEn} ${p.summaryAr} ${p.summaryEn}`
    ).toLowerCase();
    return hay.includes(qNorm);
  });

  if (filtered.length === 0) {
    return `<p class="empty-state">${isAr ? 'لا توجد نتائج مطابقة' : 'No matching prophets'}</p>`;
  }

  return filtered
    .map((p) => {
      const isRead = readSet.has(p.id);
      const orderStr = isAr ? formatNum(p.order) : String(p.order).padStart(2, '0');
      const name = isAr ? p.nameAr : p.nameEn;
      const sub = isAr ? p.summaryAr : p.summaryEn;
      const badge = p.ululAzm
        ? `<span class="story-row__badge">${isAr ? 'أولو العزم' : 'Ulul Azm'}</span>`
        : '';
      const audioChip =
        p.audioIds?.length > 0
          ? `<span class="story-row__audio-tag" title="${isAr ? 'متاح بالصوت' : 'Audio available'}">${HEADPHONE_SVG}</span>`
          : '';
      const readTick = isRead
        ? `<span class="story-row__done" aria-label="${isAr ? 'تمت القراءة' : 'Read'}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>`
        : '';

      return `
        <a href="#/stories/${p.id}" class="story-row${isRead ? ' is-read' : ''}" data-story-id="${p.id}">
          <span class="story-row__idx">${orderStr}</span>
          <div class="story-row__body">
            <div class="story-row__title-line">
              <span class="story-row__name">${escapeHtml(name)}</span>
              ${badge}
              ${audioChip}
            </div>
            <span class="story-row__sub">${escapeHtml(sub)}</span>
          </div>
          ${readTick}
          <span class="story-row__arrow" aria-hidden="true">
            <svg class="icon-back-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
          </span>
        </a>
      `;
    })
    .join('');
}

export function render(container) {
  const isAr = getLang() === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const readCount = getReadStories().length;
  const totalCount = PROPHETS_INDEX.length;

  container.innerHTML = `
    <div class="page page--stories-list fade-in" dir="${dir}">
      <div class="stories-head">
        <div>
          <h2 class="page-title">${isAr ? 'قصص الأنبياء' : "Prophets' Stories"}</h2>
          <p class="stories-head__sub">${isAr ? '٢٥ نبياً • قراءة واستماع' : '25 Prophets • Read & Listen'}</p>
        </div>
        <span class="stories-progress-pill" id="stories-progress-pill">
          ${formatNum(readCount)} / ${formatNum(totalCount)}
        </span>
      </div>

      <div id="stories-continue-slot">${buildContinueMarkup(isAr)}</div>

      <div class="stories-search-wrap">
        <svg class="reciter-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7.5"/><path d="M20 20l-3.5-3.5"/></svg>
        <input type="search" id="stories-search" class="reciter-search-input" placeholder="${isAr ? 'ابحث باسم النبي...' : 'Search prophet...'}" autocomplete="off" />
      </div>

      <div class="stories-list" id="stories-list">${buildRowsHtml(isAr)}</div>
    </div>
  `;

  const listEl = document.getElementById('stories-list');
  const searchEl = document.getElementById('stories-search');

  searchEl?.addEventListener('input', () => {
    if (listEl) listEl.innerHTML = buildRowsHtml(getLang() === 'ar', searchEl.value || '');
  });
}

export function activate(container) {
  if (!container) return;
  requestAnimationFrame(() => {
    if (!container.isConnected) return;
    const isAr = getLang() === 'ar';
    const readIds = getReadStories();
    const pillText = `${formatNum(readIds.length)} / ${formatNum(PROPHETS_INDEX.length)}`;
    const pill = container.querySelector('#stories-progress-pill');
    if (pill && pill.textContent !== pillText) pill.textContent = pillText;
    const contSlot = container.querySelector('#stories-continue-slot');
    if (contSlot) {
      const contHtml = buildContinueMarkup(isAr);
      if (contSlot._lastHtml !== contHtml) {
        contSlot._lastHtml = contHtml;
        contSlot.innerHTML = contHtml;
      }
    }
    const listEl = container.querySelector('#stories-list');
    const searchEl = container.querySelector('#stories-search');
    if (listEl) {
      const q = searchEl?.value || '';
      const sig = `${isAr}|${q}|${readIds.join(',')}`;
      if (listEl._lastSig !== sig) {
        listEl._lastSig = sig;
        listEl.innerHTML = buildRowsHtml(isAr, q);
      }
    }
  });
}

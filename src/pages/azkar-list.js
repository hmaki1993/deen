/**
 * دين — Azkar Categories Page (Editorial Minimalist Layout)
 * Includes Personal Duas (أدعيتي الخاصة) at the top + live daily completion badges.
 */

import { t, getLang } from '../i18n/index.js';
import { getCategories, getAzkarByCategory } from '../api/azkar.js';
import { getAzkarProgress, getPersonalDuas } from '../utils/storage.js';
import { formatNum } from '../utils/helpers.js';

function buildProgressBadge(catId) {
  if (catId === 'my-duas') {
    const duas = getPersonalDuas();
    const prog = getAzkarProgress('my-duas');
    const total = duas.length;
    if (total <= 0) return '';
    let done = 0;
    for (let i = 0; i < duas.length; i++) {
      if ((prog[duas[i].id] || 0) >= (duas[i].count || 1)) done++;
    }
    if (done <= 0) return '';
    const isAllDone = done >= total;
    return `<span class="azkar-cat-progress${isAllDone ? ' is-complete' : ''}">${isAllDone ? formatNum(total) : `${formatNum(done)}/${formatNum(total)}`}</span>`;
  }

  const fullCat = getAzkarByCategory(catId);
  const prog = getAzkarProgress(catId);
  const list = fullCat?.azkar || [];
  const total = list.length;
  let done = 0;
  for (let i = 0; i < list.length; i++) {
    if ((prog[i] || 0) >= (list[i].count || 1)) done++;
  }
  if (done <= 0) return '';
  const isAllDone = total > 0 && done >= total;
  return `<span class="azkar-cat-progress${isAllDone ? ' is-complete' : ''}">${isAllDone ? formatNum(total) : `${formatNum(done)}/${formatNum(total)}`}</span>`;
}

export function render(container) {
  const categories = getCategories();
  const isAr = getLang() === 'ar';
  const myDuasCount = getPersonalDuas().length;

  container.innerHTML = `
    <div class="page page--azkar-list fade-in">
      <div class="azkar-editorial-head">
        <h2 class="page-title">${t('azkar_title')}</h2>
      </div>

      <div class="azkar-editorial-list stagger-in">
        <a href="#/stories" class="azkar-editorial-row azkar-editorial-row--stories">
          <span class="azkar-editorial-row__idx">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
          </span>
          <div class="azkar-editorial-row__body">
            <span class="azkar-editorial-row__name">${isAr ? 'قصص الأنبياء' : "Prophets' Stories"}</span>
            <span class="azkar-editorial-row__count">${isAr ? `${formatNum(25)} قصة مع الاستماع الصوتي` : '25 stories with voice narration'}</span>
          </div>
          <span class="azkar-editorial-row__arrow">
            <svg class="icon-back-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
          </span>
        </a>

        <a href="#/azkar/my-duas" class="azkar-editorial-row azkar-editorial-row--personal" data-azkar-cat-row="my-duas">
          <span class="azkar-editorial-row__idx">✦</span>
          <div class="azkar-editorial-row__body">
            <span class="azkar-editorial-row__name">${t('my_duas_title')}</span>
            <span class="azkar-editorial-row__count" id="my-duas-cat-count">${formatNum(myDuasCount)} ${t('azkar_items')}</span>
          </div>
          <span class="azkar-cat-progress-slot" data-azkar-prog="my-duas">${buildProgressBadge('my-duas')}</span>
          <span class="azkar-editorial-row__arrow">
            <svg class="icon-back-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
          </span>
        </a>

        ${categories
          .map((cat, idx) => {
            const idxLabel = isAr ? formatNum(idx + 1) : String(idx + 1).padStart(2, '0');
            return `
          <a href="#/azkar/${cat.id}" class="azkar-editorial-row" data-azkar-cat-row="${cat.id}">
            <span class="azkar-editorial-row__idx">${idxLabel}</span>
            <div class="azkar-editorial-row__body">
              <span class="azkar-editorial-row__name">${cat.name}</span>
              <span class="azkar-editorial-row__count">${formatNum(cat.count)} ${t('azkar_items')}</span>
            </div>
            <span class="azkar-cat-progress-slot" data-azkar-prog="${cat.id}">${buildProgressBadge(cat.id)}</span>
            <span class="azkar-editorial-row__arrow">
              <svg class="icon-back-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
            </span>
          </a>
        `;
          })
          .join('')}
      </div>
    </div>
  `;
}

export function activate(container) {
  if (!container) return;
  requestAnimationFrame(() => {
    if (!container.isConnected) return;
    const countEl = container.querySelector('#my-duas-cat-count');
    if (countEl) {
      const nextText = `${formatNum(getPersonalDuas().length)} ${t('azkar_items')}`;
      if (countEl.textContent !== nextText) countEl.textContent = nextText;
    }
    container.querySelectorAll('[data-azkar-prog]').forEach((slot) => {
      const catId = slot.dataset.azkarProg;
      if (!catId) return;
      const html = buildProgressBadge(catId);
      if (slot.dataset.lastHtml !== html) {
        slot.dataset.lastHtml = html;
        slot.innerHTML = html;
      }
    });
  });
}

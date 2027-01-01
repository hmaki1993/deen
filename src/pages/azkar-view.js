/**
 * دين — Azkar View Page (includes Personal Duas "أدعيتي الخاصة")
 * Displays azkar with daily progress persistence, RTL-correct back button, and reset-all button.
 */

import { t, getLang } from '../i18n/index.js';
import { getAzkarByCategory } from '../api/azkar.js';
import { renderZikrCard, initZikrCounters, cleanupZikrCounters } from '../components/zikr-card.js';
import {
  getAzkarProgress,
  saveAzkarProgress,
  resetAzkarProgress,
  getPersonalDuas,
  addPersonalDua,
  removePersonalDua,
} from '../utils/storage.js';
import { formatNum, escapeHtml } from '../utils/helpers.js';
import { showToast } from '../utils/toast.js';

let activeResetArmTimer = null;
let pendingDeleteId = null;
let pendingDeleteTimer = null;

export function cleanup() {
  cleanupZikrCounters();
  if (activeResetArmTimer) {
    clearTimeout(activeResetArmTimer);
    activeResetArmTimer = null;
  }
  if (pendingDeleteTimer) {
    clearTimeout(pendingDeleteTimer);
    pendingDeleteTimer = null;
  }
  pendingDeleteId = null;
}

function renderPersonalDuasPage(container) {
  cleanup();
  const duas = getPersonalDuas();
  const savedProgress = getAzkarProgress('my-duas');
  const totalCount = duas.length;
  const completedInitial = duas.reduce(
    (sum, d) => sum + ((savedProgress[d.id] || 0) >= (d.count || 1) ? 1 : 0),
    0
  );
  const pctInitial = totalCount > 0 ? Math.round((completedInitial / totalCount) * 100) : 0;

  container.innerHTML = `
    <div class="page page--azkar-view fade-in">
      <div class="page-header page-header--spread">
        <a href="#/azkar" class="back-btn">
          <svg class="icon-back-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
          <span>${t('back')}</span>
        </a>
        <h2 class="page-title">${t('my_duas_title')}</h2>
        ${
          totalCount > 0
            ? `<button id="azkar-reset-all" class="header-action-pill" aria-label="${t('azkar_reset')}">${t('azkar_reset')}</button>`
            : `<span style="width:44px"></span>`
        }
      </div>

      <form class="personal-dua-form" id="personal-dua-form">
        <textarea
          id="personal-dua-text"
          class="personal-dua-input"
          rows="2"
          maxlength="1000"
          placeholder="${t('my_duas_placeholder')}"
        ></textarea>
        <div class="personal-dua-form__row">
          <input
            type="text"
            id="personal-dua-note"
            class="personal-dua-note-input"
            placeholder="${t('my_duas_note_placeholder')}"
          />
          <div class="personal-dua-counts" id="personal-dua-counts">
            ${[1, 3, 7, 33]
              .map(
                (n, idx) =>
                  `<button type="button" class="khatmah-preset-btn${idx === 0 ? ' is-selected' : ''}" data-dua-count="${n}">${formatNum(n)}×</button>`
              )
              .join('')}
          </div>
        </div>
        <button type="submit" class="khatmah-action-primary personal-dua-submit">${t('my_duas_add')}</button>
      </form>

      ${
        totalCount > 0
          ? `<div class="azkar-progress-strip glass-card">
              <div class="azkar-progress-strip__top">
                <span class="azkar-progress-strip__count" id="azkar-progress-count">${formatNum(completedInitial)} / ${formatNum(totalCount)}</span>
                <span class="azkar-progress-strip__pct" id="azkar-progress-pct">${formatNum(pctInitial)}%</span>
              </div>
              <div class="azkar-progress-bar">
                <div class="azkar-progress-bar__fill" id="azkar-progress-fill" style="width: ${pctInitial}%"></div>
              </div>
            </div>`
          : ''
      }

      <div class="zikr-list" id="personal-dua-list">
        ${
          totalCount > 0
            ? duas
                .map((d, i) => {
                  const cardHtml = renderZikrCard(
                    {
                      id: d.id,
                      text: escapeHtml(d.text),
                      textAr: escapeHtml(d.text),
                      textEn: '',
                      isEn: false,
                      dir: 'auto',
                      count: d.count || 1,
                      reference: d.note ? escapeHtml(d.note) : '',
                    },
                    i,
                    savedProgress[d.id] || 0,
                    d.id
                  );
                  return `<div class="personal-dua-item">
                    ${cardHtml}
                    <button type="button" class="personal-dua-del" data-del-dua="${escapeHtml(d.id)}" aria-label="${getLang() === 'ar' ? 'حذف الدعاء' : 'Delete dua'}">×</button>
                  </div>`;
                })
                .join('')
            : `<p class="empty-state">${t('my_duas_empty')}</p>`
        }
      </div>
    </div>
  `;

  let selectedCount = 1;
  document.getElementById('personal-dua-counts')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dua-count]');
    if (!btn) return;
    selectedCount = parseInt(btn.dataset.duaCount, 10) || 1;
    container.querySelectorAll('[data-dua-count]').forEach((b) => {
      b.classList.toggle('is-selected', b === btn);
    });
  });

  document.getElementById('personal-dua-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const txtEl = document.getElementById('personal-dua-text');
    const noteEl = document.getElementById('personal-dua-note');
    const txt = txtEl?.value?.trim();
    if (!txt) return;
    addPersonalDua(txt, selectedCount, noteEl?.value || '');
    showToast(t('my_duas_added'), 'success', 1600);
    renderPersonalDuasPage(container);
  });

  document.getElementById('personal-dua-list')?.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-del-dua]');
    if (!delBtn) return;
    e.stopPropagation();
    const duaId = delBtn.dataset.delDua;
    if (pendingDeleteId !== duaId) {
      pendingDeleteId = duaId;
      delBtn.classList.add('is-confirming');
      delBtn.textContent = getLang() === 'ar' ? 'تأكيد' : 'Sure?';
      if (pendingDeleteTimer) clearTimeout(pendingDeleteTimer);
      pendingDeleteTimer = setTimeout(() => {
        pendingDeleteId = null;
        pendingDeleteTimer = null;
        delBtn.classList.remove('is-confirming');
        delBtn.textContent = '×';
      }, 2600);
      return;
    }
    if (pendingDeleteTimer) {
      clearTimeout(pendingDeleteTimer);
      pendingDeleteTimer = null;
    }
    pendingDeleteId = null;
    removePersonalDua(duaId);
    const prog = { ...getAzkarProgress('my-duas') };
    delete prog[duaId];
    saveAzkarProgress('my-duas', prog);
    showToast(t('my_duas_deleted'), 'info', 1600);
    renderPersonalDuasPage(container);
  });

  const updateProgressBar = () => {
    const doneCount = container.querySelectorAll('.zikr-card--completed').length;
    const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
    const countEl = document.getElementById('azkar-progress-count');
    const pctEl = document.getElementById('azkar-progress-pct');
    const fillEl = document.getElementById('azkar-progress-fill');
    if (countEl) countEl.textContent = `${formatNum(doneCount)} / ${formatNum(totalCount)}`;
    if (pctEl) pctEl.textContent = `${formatNum(pct)}%`;
    if (fillEl) fillEl.style.width = `${pct}%`;
  };

  if (totalCount > 0) {
    initZikrCounters('my-duas', updateProgressBar);
  }

  let resetArmed = false;
  const resetBtn = document.getElementById('azkar-reset-all');
  resetBtn?.addEventListener('click', () => {
    if (!resetArmed) {
      resetArmed = true;
      resetBtn.classList.add('btn--danger');
      showToast(getLang() === 'ar' ? 'اضغط مرة أخرى لتأكيد التصفير' : 'Tap again to confirm reset', 'info', 2200);
      activeResetArmTimer = setTimeout(() => {
        activeResetArmTimer = null;
        resetArmed = false;
        resetBtn.classList.remove('btn--danger');
      }, 2600);
      return;
    }
    clearTimeout(activeResetArmTimer);
    activeResetArmTimer = null;
    resetArmed = false;
    resetAzkarProgress('my-duas');
    showToast(t('azkar_reset_done'), 'info', 1800);
    renderPersonalDuasPage(container);
  });
}

export function render(container, categoryId) {
  cleanup();
  if (categoryId === 'my-duas') {
    renderPersonalDuasPage(container);
    return;
  }

  const category = getAzkarByCategory(categoryId);

  if (!category) {
    container.innerHTML = `
      <div class="page fade-in">
        <div class="error-state">
          <p>${t('error')}</p>
          <a href="#/azkar" class="btn btn--primary">${t('back')}</a>
        </div>
      </div>
    `;
    return;
  }

  const savedProgress = getAzkarProgress(categoryId);
  const totalCount = category.azkar.length;
  const completedInitial = category.azkar.reduce(
    (sum, z, i) => sum + ((savedProgress[i] || 0) >= z.count ? 1 : 0),
    0
  );
  const pctInitial = totalCount > 0 ? Math.round((completedInitial / totalCount) * 100) : 0;

  container.innerHTML = `
    <div class="page page--azkar-view fade-in">
      <div class="page-header page-header--spread">
        <a href="#/azkar" class="back-btn">
          <svg class="icon-back-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
          <span>${t('back')}</span>
        </a>
        <h2 class="page-title">${category.name}</h2>
        <button id="azkar-reset-all" class="header-action-pill" aria-label="${t('azkar_reset')}">
          ${t('azkar_reset')}
        </button>
      </div>

      <div class="azkar-progress-strip glass-card">
        <div class="azkar-progress-strip__top">
          <span class="azkar-progress-strip__count" id="azkar-progress-count">${formatNum(completedInitial)} / ${formatNum(totalCount)}</span>
          <span class="azkar-progress-strip__pct" id="azkar-progress-pct">${formatNum(pctInitial)}%</span>
        </div>
        <div class="azkar-progress-bar">
          <div class="azkar-progress-bar__fill" id="azkar-progress-fill" style="width: ${pctInitial}%"></div>
        </div>
      </div>

      <div class="zikr-list">
        ${category.azkar.map((z, i) => renderZikrCard(z, i, savedProgress[i] || 0)).join('')}
      </div>
    </div>
  `;

  const updateProgressBar = () => {
    const doneCount = container.querySelectorAll('.zikr-card--completed').length;
    const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
    const countEl = document.getElementById('azkar-progress-count');
    const pctEl = document.getElementById('azkar-progress-pct');
    const fillEl = document.getElementById('azkar-progress-fill');
    if (countEl) countEl.textContent = `${formatNum(doneCount)} / ${formatNum(totalCount)}`;
    if (pctEl) pctEl.textContent = `${formatNum(pct)}%`;
    if (fillEl) fillEl.style.width = `${pct}%`;
  };

  initZikrCounters(categoryId, updateProgressBar);

  let resetArmed = false;
  const resetBtn = document.getElementById('azkar-reset-all');
  resetBtn?.addEventListener('click', () => {
    if (!resetArmed) {
      resetArmed = true;
      resetBtn.classList.add('btn--danger');
      showToast(getLang() === 'ar' ? 'اضغط مرة أخرى لتأكيد التصفير' : 'Tap again to confirm reset', 'info', 2200);
      activeResetArmTimer = setTimeout(() => {
        activeResetArmTimer = null;
        resetArmed = false;
        resetBtn.classList.remove('btn--danger');
      }, 2600);
      return;
    }
    clearTimeout(activeResetArmTimer);
    activeResetArmTimer = null;
    resetArmed = false;
    resetAzkarProgress(categoryId);
    showToast(t('azkar_reset_done'), 'info', 1800);
    render(container, categoryId);
  });
}

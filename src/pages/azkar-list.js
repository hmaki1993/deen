/**
 * دين — Azkar Categories Page
 */

import { t } from '../i18n/index.js';
import { getCategories } from '../api/azkar.js';
import { formatNum } from '../utils/helpers.js';

export function render(container) {
  const categories = getCategories();

  container.innerHTML = `
    <div class="page page--azkar-list fade-in">
      <h2 class="page-title">${t('azkar_title')}</h2>

      <a href="#/tasbeeh" class="tasbeeh-banner-card glass-card">
        <div class="tasbeeh-banner__icon">📿</div>
        <div class="tasbeeh-banner__text">
          <div class="tasbeeh-banner__title">${t('azkar_open_tasbeeh_link')}</div>
          <div class="tasbeeh-banner__sub">${t('azkar_open_tasbeeh_sub')}</div>
        </div>
        <span class="tasbeeh-banner__arrow">
          <svg class="icon-back-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
        </span>
      </a>

      <div class="azkar-grid stagger-in">
        ${categories
          .map(
            (cat) => `
          <a href="#/azkar/${cat.id}" class="azkar-category-card glass-card">
            <span class="azkar-category__icon">${cat.icon}</span>
            <span class="azkar-category__name">${cat.name}</span>
            <span class="azkar-category__count">${formatNum(cat.count)} ${t('azkar_items')}</span>
          </a>
        `
          )
          .join('')}
      </div>
    </div>
  `;
}

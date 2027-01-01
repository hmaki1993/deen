/**
 * دين (Deen) — Bottom Navigation Bar
 * Clean inline SVG icons + readable labels + in-place active state updates (no outerHTML thrash).
 */

import { t, getLang } from '../i18n/index.js';
import homeIconUrl from '../icons/home.png';
import quranIconUrl from '../icons/quran-icon.png';
import tasbihIconUrl from '../icons/tasbih-v2.png';
import duaHandsUrl from '../icons/dua-hands.png';
import prayerIconUrl from '../icons/prayer-icon.png';
import qiblaIconUrl from '../icons/qibla-icon.png';

const tabs = [
  {
    id: 'home',
    hash: '#/',
    labelKey: 'nav_home',
    icon: `<span class="nav-icon-mask" style="-webkit-mask-image: url('${homeIconUrl}'); mask-image: url('${homeIconUrl}');" aria-hidden="true"></span>`,
  },
  {
    id: 'quran',
    hash: '#/quran',
    labelKey: 'nav_quran',
    icon: `<span class="nav-icon-mask" style="-webkit-mask-image: url('${quranIconUrl}'); mask-image: url('${quranIconUrl}');" aria-hidden="true"></span>`,
  },
  {
    id: 'tasbeeh',
    hash: '#/tasbeeh',
    labelKey: 'nav_tasbeeh',
    icon: `<span class="nav-icon-mask" style="-webkit-mask-image: url('${tasbihIconUrl}'); mask-image: url('${tasbihIconUrl}');" aria-hidden="true"></span>`,
  },
  {
    id: 'azkar',
    hash: '#/azkar',
    labelKey: 'nav_azkar',
    icon: `<span class="nav-icon-mask" style="-webkit-mask-image: url('${duaHandsUrl}'); mask-image: url('${duaHandsUrl}');" aria-hidden="true"></span>`,
  },
  {
    id: 'prayer',
    hash: '#/prayer',
    labelKey: 'nav_prayer',
    icon: `<span class="nav-icon-mask" style="-webkit-mask-image: url('${prayerIconUrl}'); mask-image: url('${prayerIconUrl}');" aria-hidden="true"></span>`,
  },
  {
    id: 'qibla',
    hash: '#/qibla',
    labelKey: 'qibla_title',
    icon: `<span class="nav-icon-mask" style="-webkit-mask-image: url('${qiblaIconUrl}'); mask-image: url('${qiblaIconUrl}');" aria-hidden="true"></span>`,
  },
];

function getActiveTab() {
  const hash = window.location.hash || '#/';
  if (hash === '#/' || hash === '') return 'home';
  if (hash.startsWith('#/quran')) return 'quran';
  if (hash.startsWith('#/tasbeeh')) return 'tasbeeh';
  if (hash.startsWith('#/azkar') || hash.startsWith('#/stories')) return 'azkar';
  if (hash.startsWith('#/qibla')) return 'qibla';
  if (hash.startsWith('#/prayer')) return 'prayer';
  return 'home';
}

export function renderNavbar() {
  const active = getActiveTab();
  const isAr = getLang() === 'ar';
  return `
    <nav class="bottom-nav" aria-label="${isAr ? 'التنقل الرئيسي' : 'Main Navigation'}">
      ${tabs
        .map(
          (tab) => `
        <a href="${tab.hash}" class="nav-tab ${active === tab.id ? 'active' : ''}" id="nav-${tab.id}" data-tab="${tab.id}" title="${t(tab.labelKey)}" aria-label="${t(tab.labelKey)}"${active === tab.id ? ' aria-current="page"' : ''}>
          <span class="nav-icon">${tab.icon}</span>
        </a>
      `
        )
        .join('')}
    </nav>
  `;
}

/**
 * Lightweight active-class update without destroying/recreating the navbar DOM.
 */
export function updateNavbarActive() {
  const active = getActiveTab();
  const nav = document.querySelector('.bottom-nav');
  if (!nav) return;
  nav.style.display = '';
  nav.querySelectorAll('.nav-tab').forEach((el) => {
    const isNowActive = el.dataset.tab === active;
    el.classList.toggle('active', isNowActive);
    if (isNowActive) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
}

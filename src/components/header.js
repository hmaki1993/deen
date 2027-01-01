/**
 * دين (Deen) — App Header Component
 * Clean iOS minimal header with app title, Dark/Light Night Mode toggle, and language toggle.
 */

import { t, getLang, toggleLang } from '../i18n/index.js';
import { getTheme, setTheme } from './theme-toggle.js';

const SUN_SVG = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`;
const MOON_SVG = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;

const LAST_DARK_CLOCK_KEY = 'deen_last_dark_clock_style';

export function renderHeader() {
  const isAr = getLang() === 'ar';
  const isLight = getTheme() === 'light';
  return `
    <header class="app-header" dir="${isAr ? 'rtl' : 'ltr'}">
      <h1 class="app-title" dir="${isAr ? 'rtl' : 'ltr'}">${t('app_name')}</h1>
      <div class="header-actions">
        <button id="theme-toggle-btn" class="theme-mode-btn" type="button" aria-pressed="${!isLight}" aria-label="${isAr ? 'تبديل الوضع الليلي والنهاري' : 'Toggle Dark & Light Mode'}" title="${isAr ? 'الوضع الليلي / النهاري' : 'Dark / Light Mode'}">
          ${isLight ? MOON_SVG : SUN_SVG}
        </button>
        <button id="lang-toggle-btn" class="lang-btn" type="button" dir="ltr" aria-label="${t('settings_language')}" title="${t('settings_language')}">
          <svg class="lang-btn__icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M5 8l6 6"/>
            <path d="M4 14l6-6 2-3"/>
            <path d="M2 5h12"/>
            <path d="M7 2h1"/>
            <path d="M22 22l-5-10-5 10"/>
            <path d="M14 18h6"/>
          </svg>
          <span class="lang-btn__label">${isAr ? 'EN' : 'AR'}</span>
        </button>
      </div>
    </header>
  `;
}

let themeListenerBound = false;
function syncThemeIcon() {
  const btn = document.getElementById('theme-toggle-btn');
  const isLight = getTheme() === 'light';
  if (btn) {
    btn.innerHTML = isLight ? MOON_SVG : SUN_SVG;
    btn.setAttribute('aria-pressed', String(!isLight));
  }
}

export function initHeaderEvents() {
  const themeBtn = document.getElementById('theme-toggle-btn');
  themeBtn?.addEventListener('click', () => {
    const nextLight = getTheme() !== 'light';
    let nextClockStyle;
    if (nextLight) {
      try {
        const cur = localStorage.getItem('deen_home_clock_style');
        if (cur && cur !== 'roman_atelier' && cur !== 'kraft_paper') {
          localStorage.setItem(LAST_DARK_CLOCK_KEY, cur);
        }
      } catch {}
      nextClockStyle = 'roman_atelier';
    } else {
      try {
        nextClockStyle = localStorage.getItem(LAST_DARK_CLOCK_KEY) || 'celestial_rings';
      } catch {
        nextClockStyle = 'celestial_rings';
      }
    }
    document.body.setAttribute('data-home-theme', nextClockStyle);
    try { localStorage.setItem('deen_home_clock_style', nextClockStyle); } catch {}
    setTheme(nextLight ? 'light' : 'dark');
    syncThemeIcon();
    window.dispatchEvent(new CustomEvent('deen-clock-style-changed', { detail: { styleId: nextClockStyle } }));
    try {
      window.Capacitor?.Plugins?.Tasbeeh?.setWidgetClockStyle?.({ styleId: nextClockStyle }).catch?.(() => {});
    } catch {}
  });
  if (!themeListenerBound) {
    themeListenerBound = true;
    window.addEventListener('themechange', syncThemeIcon);
  }

  document.getElementById('lang-toggle-btn')?.addEventListener('click', () => {
    toggleLang();
  });
}

/**
 * دين (Deen) — Theme Toggle Module
 * Single source of truth for dark/light theme + meta theme-color sync.
 */

import { Capacitor } from '@capacitor/core';

export function getTheme() {
  return document.documentElement.getAttribute('data-theme') || 'dark';
}

let themeSwitchRaf = null;

export function setTheme(theme, force = false) {
  const valid = theme === 'light' ? 'light' : 'dark';
  const root = document.documentElement;
  if (!force && root.getAttribute('data-theme') === valid) {
    return;
  }

  // Suppress all CSS color/background/border/shadow transitions during the 1-frame theme swap
  // so WebView does ONE crisp instant repaint instead of 15-20 choppy software repaint frames!
  root.classList.add('theme-switching');
  root.setAttribute('data-theme', valid);

  if (themeSwitchRaf) cancelAnimationFrame(themeSwitchRaf);
  themeSwitchRaf = requestAnimationFrame(() => {
    themeSwitchRaf = requestAnimationFrame(() => {
      themeSwitchRaf = null;
      root.classList.remove('theme-switching');
    });
  });

  try {
    localStorage.setItem('deen-theme', valid);
  } catch {
    // Ignore
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', valid === 'light' ? '#F7F5F0' : '#0E0F11');
  }

  // Sync Android native statusBarColor & navigationBarColor + icon contrast immediately!
  if (Capacitor.isNativePlatform() && Capacitor?.Plugins?.DeenSystem) {
    Capacitor.Plugins.DeenSystem.setSystemTheme({ theme: valid }).catch(() => {});
  }

  window.dispatchEvent(new CustomEvent('themechange', { detail: { theme: valid } }));
}

export function toggleTheme() {
  setTheme(getTheme() === 'dark' ? 'light' : 'dark');
}

export function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem('deen-theme');
  } catch {
    // Ignore
  }

  if (saved === 'light' || saved === 'dark') {
    setTheme(saved, true);
  } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
    setTheme('light', true);
  } else {
    setTheme('dark', true);
  }
}

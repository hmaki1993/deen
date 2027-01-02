/**
 * دين (Deen) — Floating Side-Edge Dhikr (3-second slide-in reminder)
 * Syncs admin-managed dhikr_broadcasts from Supabase and schedules both
 * native Android side-edge alarms and in-app 3-second banners.
 */

import { Capacitor } from '@capacitor/core';
import { supabaseSelect } from '../api/supabase.js';
import { getLang } from '../i18n/index.js';
import { escapeHtml } from './helpers.js';

const INTERVAL_KEY = 'deen_fd_admin_interval_min_v2';
const DURATION_KEY = 'deen_fd_admin_duration_sec_v2';
const CACHE_KEY = 'deen_floating_dhikr_cache_v1';
const IDX_KEY = 'deen_floating_dhikr_idx_v1';
const LAST_SEEN_BROADCAST_KEY = 'deen_fd_last_seen_v1';
const CONFIG_MARKER = '__DEEN_CONFIG__';
const DEFAULT_INTERVAL_MIN = 5;
const DEFAULT_DURATION_SEC = 3;
let livePollTimer = null;
let lastNativeSyncKey = '';

const FALLBACK_DHIKR = [
  { text_ar: 'سُبْحَانَ اللَّهِ وَبِحَمْدِهِ، سُبْحَانَ اللَّهِ الْعَظِيمِ', text_en: 'SubhanAllahi wa bihamdihi, SubhanAllahil-Adheem', is_pinned: false },
  { text_ar: 'اللَّهُمَّ صَلِّ وَسَلِّمْ عَلَى نَبِيِّنَا مُحَمَّدٍ', text_en: 'Allahumma salli wa sallim ala Nabiyyina Muhammad', is_pinned: false },
  { text_ar: 'أَسْتَغْفِرُ اللَّهَ الْعَظِيمَ وَأَتُوبُ إِلَيْهِ', text_en: 'Astaghfirullahal-Adheem wa atubu ilayh', is_pinned: false },
  { text_ar: 'لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ', text_en: 'La hawla wa la quwwata illa billah', is_pinned: false },
];

let inAppTimer = null;
let dismissTimer = null;
let started = false;

export function getFloatingDhikrInterval() {
  try {
    const raw = localStorage.getItem(INTERVAL_KEY);
    if (raw === null) return DEFAULT_INTERVAL_MIN;
    const n = parseInt(raw, 10);
    return Number.isFinite(n) && n >= 0 ? Math.min(1440, n) : DEFAULT_INTERVAL_MIN;
  } catch {
    return DEFAULT_INTERVAL_MIN;
  }
}

export function getFloatingDhikrDurationSec() {
  try {
    const raw = localStorage.getItem(DURATION_KEY);
    if (raw === null) return DEFAULT_DURATION_SEC;
    const n = parseInt(raw, 10);
    return Number.isFinite(n) ? Math.max(2, Math.min(30, n)) : DEFAULT_DURATION_SEC;
  } catch {
    return DEFAULT_DURATION_SEC;
  }
}

export function getCachedDhikrList() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.length > 0) return arr;
    }
  } catch {}
  return FALLBACK_DHIKR;
}

export function pickNextDhikrText(list = getCachedDhikrList()) {
  const isAr = getLang() === 'ar';
  const items = Array.isArray(list) && list.length ? list : FALLBACK_DHIKR;
  const pinned = items.find((x) => x && x.is_pinned && (x.text_ar || x.text_en));
  if (pinned) {
    return isAr ? (pinned.text_ar || pinned.text_en) : (pinned.text_en || pinned.text_ar);
  }
  let idx = 0;
  try {
    idx = parseInt(localStorage.getItem(IDX_KEY) || '0', 10) || 0;
    localStorage.setItem(IDX_KEY, String((idx + 1) % items.length));
  } catch {}
  const item = items[idx % items.length] || FALLBACK_DHIKR[0];
  return isAr ? (item.text_ar || item.text_en) : (item.text_en || item.text_ar);
}

export function showInAppFloatingDhikr(customText = null, durationSec = getFloatingDhikrDurationSec()) {
  if (typeof document === 'undefined' || !document.body) return;
  const text = customText || pickNextDhikrText();
  if (!text) return;
  const safeDurationMs = Math.max(2, Math.min(30, Number(durationSec) || DEFAULT_DURATION_SEC)) * 1000;

  const existing = document.getElementById('deen-floating-dhikr');
  if (existing) existing.remove();
  if (dismissTimer) {
    clearTimeout(dismissTimer);
    dismissTimer = null;
  }

  const isAr = getLang() === 'ar';
  const el = document.createElement('div');
  el.id = 'deen-floating-dhikr';
  el.className = 'floating-dhikr-banner';
  el.dir = isAr ? 'rtl' : 'ltr';
  el.setAttribute('role', 'status');
  el.innerHTML = `
    <span class="floating-dhikr-banner__icon" aria-hidden="true">✦</span>
    <div class="floating-dhikr-banner__body">
      <div class="floating-dhikr-banner__text">${escapeHtml(text)}</div>
      <div class="floating-dhikr-banner__sub">${isAr ? 'ذكر الله • اضغط للإخفاء' : 'Remembrance • Tap to dismiss'}</div>
    </div>
  `;

  const hideNow = () => {
    if (dismissTimer) {
      clearTimeout(dismissTimer);
      dismissTimer = null;
    }
    el.classList.remove('is-visible');
    setTimeout(() => el.remove(), 260);
  };

  el.addEventListener('click', hideNow);
  document.body.appendChild(el);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => el.classList.add('is-visible'));
  });
  dismissTimer = setTimeout(hideNow, safeDurationMs);
}

function scheduleInAppTimer() {
  if (inAppTimer) {
    clearInterval(inAppTimer);
    inAppTimer = null;
  }
  if (Capacitor.isNativePlatform()) return;
  const mins = getFloatingDhikrInterval();
  if (mins <= 0) return;
  inAppTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && !window.__deenOnboardingActive) {
      showInAppFloatingDhikr();
    }
  }, mins * 60 * 1000);
}

export async function setFloatingDhikrInterval(minutes) {
  const safe = Math.max(0, Math.min(1440, parseInt(minutes, 10) || 0));
  try {
    localStorage.setItem(INTERVAL_KEY, String(safe));
  } catch {}
  scheduleInAppTimer();
  const list = getCachedDhikrList();
  if (Capacitor.isNativePlatform() && Capacitor.Plugins?.DeenSystem?.configureFloatingDhikr) {
    try {
      await Capacitor.Plugins.DeenSystem.configureFloatingDhikr({
        intervalMinutes: safe,
        durationSeconds: getFloatingDhikrDurationSec(),
        items: list,
      });
    } catch {}
  }
}

function showDhikrNow(text) {
  if (!text) return;
  const durationSeconds = getFloatingDhikrDurationSec();
  if (Capacitor.isNativePlatform() && Capacitor.Plugins?.DeenSystem?.testFloatingDhikr) {
    Capacitor.Plugins.DeenSystem.testFloatingDhikr({ text, durationSeconds })
      .then((res) => {
        if (!res?.shown) showInAppFloatingDhikr(text, durationSeconds);
      })
      .catch(() => showInAppFloatingDhikr(text, durationSeconds));
    return;
  }
  showInAppFloatingDhikr(text, durationSeconds);
}

export async function syncFloatingDhikrFromCloud(allowImmediatePopup = false) {
  try {
    const rows = await supabaseSelect(
      'dhikr_broadcasts',
      '?is_active=eq.true&select=id,text_ar,text_en,is_pinned,priority,updated_at&order=updated_at.desc'
    );
    if (Array.isArray(rows) && rows.length > 0) {
      const cfgRow = rows.find((r) => r && r.text_ar === CONFIG_MARKER);
      if (cfgRow && cfgRow.text_en) {
        try {
          const parsed = JSON.parse(cfgRow.text_en);
          if (Number.isFinite(Number(parsed?.interval_min))) {
            const safeInt = Math.max(0, Math.min(1440, parseInt(parsed.interval_min, 10) || 0));
            localStorage.setItem(INTERVAL_KEY, String(safeInt));
          }
          if (Number.isFinite(Number(parsed?.duration_sec))) {
            const safeDur = Math.max(2, Math.min(30, parseInt(parsed.duration_sec, 10) || DEFAULT_DURATION_SEC));
            localStorage.setItem(DURATION_KEY, String(safeDur));
          }
        } catch {}
      }

      const dhikrRows = rows.filter((r) => r && r.text_ar !== CONFIG_MARKER);
      if (dhikrRows.length > 0) {
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(dhikrRows));
        } catch {}
      }
      const latest = dhikrRows[0] || null;
      const stamp = latest ? `${latest.id || ''}:${latest.updated_at || ''}:${latest.text_ar || ''}` : '';
      let prevStamp = '';
      try {
        prevStamp = localStorage.getItem(LAST_SEEN_BROADCAST_KEY) || '';
        if (stamp) localStorage.setItem(LAST_SEEN_BROADCAST_KEY, stamp);
      } catch {}
      const intervalMin = getFloatingDhikrInterval();
      const durationSec = getFloatingDhikrDurationSec();
      if (Capacitor.isNativePlatform() && Capacitor.Plugins?.DeenSystem?.configureFloatingDhikr) {
        const nativeKey = `${intervalMin}|${durationSec}|${stamp}|${dhikrRows.length}`;
        if (nativeKey !== lastNativeSyncKey) {
          lastNativeSyncKey = nativeKey;
          await Capacitor.Plugins.DeenSystem.configureFloatingDhikr({
            intervalMinutes: intervalMin,
            durationSeconds: durationSec,
            items: dhikrRows,
            latestStamp: stamp,
          }).catch(() => {});
        }
      }
      if (allowImmediatePopup && intervalMin > 0 && prevStamp && stamp && prevStamp !== stamp && !window.__deenOnboardingActive) {
        const isEn = (document.documentElement?.lang || '').toLowerCase().startsWith('en');
        const immediateText = (isEn && latest.text_en) ? latest.text_en : (latest.text_ar || latest.text_en || pickNextDhikrText());
        showDhikrNow(immediateText);
      }
      return dhikrRows.length > 0 ? dhikrRows : getCachedDhikrList();
    }
  } catch {}
  return getCachedDhikrList();
}

export async function previewFloatingDhikrNow() {
  await syncFloatingDhikrFromCloud(false).catch(() => {});
  const text = pickNextDhikrText();
  showDhikrNow(text);
}

export function initFloatingDhikr() {
  if (started) return;
  started = true;
  scheduleInAppTimer();
  setTimeout(() => {
    syncFloatingDhikrFromCloud(false).catch(() => {});
  }, 800);

  const triggerSync = () => {
    if (document.visibilityState === 'hidden') return;
    syncFloatingDhikrFromCloud(true).catch(() => {});
  };
  document.addEventListener('visibilitychange', triggerSync);
  window.addEventListener('deen-app-resumed', () => {
    syncFloatingDhikrFromCloud(true).catch(() => {});
  });

  if (livePollTimer) clearInterval(livePollTimer);
  livePollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') {
      syncFloatingDhikrFromCloud(true).catch(() => {});
    }
  }, 5000);
}

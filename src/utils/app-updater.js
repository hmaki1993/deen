/**
 * دين (Deen) — Play-Protect-Safe In-App Update Checker
 * Checks version.json on GitHub master and presents an iOS bottom sheet
 * linking to the signed release APK in the system browser.
 */

import { Capacitor } from '@capacitor/core';
import { getLang } from '../i18n/index.js';
import { escapeHtml } from './helpers.js';
import { showToast } from './toast.js';

const UPDATE_MANIFEST_URLS = [
  'https://raw.githubusercontent.com/hmaki1993/deen/master/version.json',
  'https://cdn.jsdelivr.net/gh/hmaki1993/deen@master/version.json',
];

const DISMISS_KEY = 'deen_update_dismissed_v1';
const DISMISS_TTL_MS = 24 * 60 * 60 * 1000;

async function getInstalledVersion() {
  if (Capacitor.isNativePlatform() && Capacitor.Plugins?.DeenSystem?.getAppVersion) {
    try {
      const res = await Capacitor.Plugins.DeenSystem.getAppVersion();
      const code = Number(res?.versionCode);
      const name = String(res?.versionName || '1.0').trim() || '1.0';
      if (Number.isFinite(code) && code > 0) {
        return { versionCode: code, versionName: name };
      }
    } catch {
      // Fallback below
    }
  }
  return { versionCode: 1, versionName: '1.0' };
}

async function fetchRemoteManifest() {
  for (const baseUrl of UPDATE_MANIFEST_URLS) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 7000) : null;
    try {
      const url = `${baseUrl}?t=${Date.now()}`;
      const res = await fetch(url, {
        cache: 'no-store',
        signal: controller ? controller.signal : undefined,
      });
      if (!res.ok) continue;
      const data = await res.json();
      const code = Number(data?.versionCode);
      const downloadUrl = typeof data?.downloadUrl === 'string' ? data.downloadUrl.trim() : '';
      if (Number.isFinite(code) && code > 0 && downloadUrl.startsWith('https://')) {
        return data;
      }
    } catch {
      // Try next mirror
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return null;
}

function isDismissedRecently(versionCode) {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (Number(parsed?.versionCode) !== Number(versionCode)) return false;
    return Date.now() - Number(parsed?.ts || 0) < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

function saveDismissal(versionCode) {
  try {
    localStorage.setItem(
      DISMISS_KEY,
      JSON.stringify({ versionCode: Number(versionCode), ts: Date.now() })
    );
  } catch {
    // Ignore storage errors
  }
}

function showUpdateSheet(remote, current) {
  const isAr = getLang() === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const remoteCode = Number(remote.versionCode);
  const remoteName = String(remote.versionName || remoteCode).trim();
  const currentName = String(current?.versionName || '1.0').trim();
  const mandatory = Boolean(remote.mandatory);
  const notesRaw = isAr ? remote.notesAr : (remote.notesEn || remote.notesAr);
  const notes = Array.isArray(notesRaw) ? notesRaw.filter(Boolean) : [];

  document.getElementById('deen-update-backdrop')?.remove();

  const notesHtml = notes.length
    ? `<ul class="update-sheet__notes">${notes.map((n) => `<li>${escapeHtml(String(n))}</li>`).join('')}</ul>`
    : '';

  const backdrop = document.createElement('div');
  backdrop.id = 'deen-update-backdrop';
  backdrop.className = 'perms-sheet-backdrop';
  backdrop.dir = dir;
  backdrop.innerHTML = `
    <div class="perms-sheet update-sheet" role="dialog" aria-modal="true" aria-labelledby="update-sheet-title">
      <div class="prayer-sheet__handle"></div>
      <div class="perms-sheet__head">
        <div class="perms-sheet__emblem" aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"></circle>
            <polyline points="8 12 12 16 16 12"></polyline>
            <line x1="12" y1="8" x2="12" y2="16"></line>
          </svg>
        </div>
        <h3 class="perms-sheet__title" id="update-sheet-title">${isAr ? 'تحديث جديد متاح' : 'New Update Available'}</h3>
        <div class="update-sheet__ver-pill" dir="ltr">v${escapeHtml(currentName)} → v${escapeHtml(remoteName)}</div>
        <p class="perms-sheet__sub">${
          isAr
            ? 'تتوفر نسخة أحدث من تطبيق دين مع تحسينات ومميزات جديدة'
            : 'A newer version of Deen is ready with new improvements and features'
        }</p>
      </div>

      ${notesHtml}

      <button type="button" id="update-sheet-cta" class="perms-sheet__cta">${isAr ? 'تحديث الآن' : 'Update Now'}</button>
      ${
        mandatory
          ? ''
          : `<button type="button" id="update-sheet-later" class="perms-sheet__skip">${isAr ? 'لاحقاً' : 'Later'}</button>`
      }
    </div>
  `;

  document.body.appendChild(backdrop);

  const closeSheet = () => {
    backdrop.classList.add('is-closing');
    setTimeout(() => backdrop.remove(), 220);
  };

  backdrop.querySelector('#update-sheet-cta')?.addEventListener('click', async () => {
    const url = String(remote.downloadUrl || '').trim();
    showToast(isAr ? 'جاري فتح رابط التحديث...' : 'Opening update download...', 'info', 2200);
    try {
      if (Capacitor.isNativePlatform() && Capacitor.Plugins?.DeenSystem?.openExternalUrl) {
        const res = await Capacitor.Plugins.DeenSystem.openExternalUrl({ url });
        if (!res?.success) {
          window.open(url, '_blank');
        }
      } else {
        window.open(url, '_blank');
      }
    } catch {
      window.open(url, '_blank');
    }
    if (!mandatory) closeSheet();
  });

  backdrop.querySelector('#update-sheet-later')?.addEventListener('click', () => {
    saveDismissal(remoteCode);
    closeSheet();
  });

  if (!mandatory) {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        saveDismissal(remoteCode);
        closeSheet();
      }
    });
  }
}

let lastCheckAt = 0;
let resumeListenerBound = false;

export async function checkForAppUpdate({ force = false } = {}) {
  if (!force && !Capacitor.isNativePlatform()) return null;

  if (!resumeListenerBound && typeof document !== 'undefined') {
    resumeListenerBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheckAt >= 10 * 60 * 1000) {
        checkForAppUpdate().catch(() => {});
      }
    });
  }

  lastCheckAt = Date.now();
  const [current, remote] = await Promise.all([
    getInstalledVersion(),
    fetchRemoteManifest(),
  ]);

  if (!remote) return null;

  const remoteCode = Number(remote.versionCode);
  const currentCode = Number(current.versionCode || 1);
  if (!Number.isFinite(remoteCode) || remoteCode <= currentCode) {
    return null;
  }

  if (!force && !remote.mandatory && isDismissedRecently(remoteCode)) {
    return null;
  }

  showUpdateSheet(remote, current);
  return { current, remote };
}

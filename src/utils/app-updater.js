/**
 * دين (Deen) — In-App Updater
 * Checks version.json on GitHub master, downloads the signed APK directly
 * inside the app with live progress, and triggers Android's native installer.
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

function formatMb(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0.0';
  return (n / (1024 * 1024)).toFixed(1);
}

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

const ALLOWED_DOWNLOAD_URL_RE = /^https:\/\/github\.com\/hmaki1993\/deen\/releases\/download\//;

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
      if (Number.isFinite(code) && code > 0 && ALLOWED_DOWNLOAD_URL_RE.test(downloadUrl)) {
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
  const url = String(remote.downloadUrl || '').trim();
  const sha256 = typeof remote.sha256 === 'string' ? remote.sha256.trim().toLowerCase() : '';

  if (document.getElementById('deen-update-backdrop')) return;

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

      <div id="update-progress-box" class="update-sheet__progress hidden">
        <div class="update-sheet__progress-top">
          <span id="update-progress-label">${isAr ? 'جاري التحميل...' : 'Downloading...'}</span>
          <span id="update-progress-pct" dir="ltr">0%</span>
        </div>
        <div class="update-sheet__bar">
          <div id="update-progress-fill" class="update-sheet__bar-fill" style="width: 0%;"></div>
        </div>
        <div id="update-progress-meta" class="update-sheet__progress-meta" dir="ltr"></div>
      </div>

      <button type="button" id="update-sheet-cta" class="perms-sheet__cta">${isAr ? 'تحديث الآن' : 'Update Now'}</button>
      ${
        mandatory
          ? ''
          : `<button type="button" id="update-sheet-later" class="perms-sheet__skip">${isAr ? 'لاحقاً' : 'Later'}</button>`
      }
    </div>
  `;

  document.body.appendChild(backdrop);

  const ctaBtn = backdrop.querySelector('#update-sheet-cta');
  const laterBtn = backdrop.querySelector('#update-sheet-later');
  const progressBox = backdrop.querySelector('#update-progress-box');
  const progressLabel = backdrop.querySelector('#update-progress-label');
  const progressPct = backdrop.querySelector('#update-progress-pct');
  const progressFill = backdrop.querySelector('#update-progress-fill');
  const progressMeta = backdrop.querySelector('#update-progress-meta');

  let mode = 'idle'; // 'idle' | 'downloading' | 'needs_perm' | 'ready'
  let nativeSub = null;
  let permReturnHandler = null;

  const cleanupListeners = () => {
    try { nativeSub?.remove?.(); } catch {}
    nativeSub = null;
    if (permReturnHandler) {
      document.removeEventListener('visibilitychange', permReturnHandler);
      permReturnHandler = null;
    }
  };

  const closeSheet = () => {
    cleanupListeners();
    backdrop.classList.add('is-closing');
    setTimeout(() => backdrop.remove(), 220);
  };

  const DeenSystem = Capacitor.isNativePlatform() ? Capacitor.Plugins?.DeenSystem : null;

  if (DeenSystem?.addListener) {
    Promise.resolve(
      DeenSystem.addListener('appUpdateProgress', (ev) => {
        const status = String(ev?.status || '');
        const pct = Math.max(0, Math.min(100, Number(ev?.progress) || 0));
        const dl = Number(ev?.downloadedBytes) || 0;
        const tot = Number(ev?.totalBytes) || 0;

        if (status === 'downloading') {
          mode = 'downloading';
          progressBox?.classList.remove('hidden');
          if (progressLabel) progressLabel.textContent = isAr ? 'جاري تحميل التحديث...' : 'Downloading update...';
          if (progressPct) progressPct.textContent = `${pct}%`;
          if (progressFill) progressFill.style.width = `${pct}%`;
          if (progressMeta) {
            progressMeta.textContent = tot > 0 ? `${formatMb(dl)} / ${formatMb(tot)} MB` : `${formatMb(dl)} MB`;
          }
          if (ctaBtn) {
            ctaBtn.disabled = true;
            ctaBtn.textContent = isAr ? 'جاري تحميل التحديث...' : 'Downloading update...';
          }
          if (laterBtn) laterBtn.textContent = isAr ? 'إلغاء التحميل' : 'Cancel Download';
          return;
        }

        if (status === 'needs_install_permission') {
          mode = 'needs_perm';
          progressBox?.classList.remove('hidden');
          if (progressPct) progressPct.textContent = '100%';
          if (progressFill) progressFill.style.width = '100%';
          if (progressLabel) {
            progressLabel.textContent = isAr
              ? 'اسمح بالتثبيت من هذا المصدر لإكمال التحديث'
              : 'Allow installing from this source to complete update';
          }
          if (ctaBtn) {
            ctaBtn.disabled = false;
            ctaBtn.textContent = isAr ? 'السماح بالتثبيت الآن' : 'Allow Install Now';
          }
          if (laterBtn) laterBtn.textContent = isAr ? 'لاحقاً' : 'Later';
          return;
        }

        if (status === 'ready_to_install') {
          mode = 'ready';
          progressBox?.classList.remove('hidden');
          if (progressPct) progressPct.textContent = '100%';
          if (progressFill) progressFill.style.width = '100%';
          if (progressLabel) {
            progressLabel.textContent = isAr
              ? 'تم التحميل — اضغط تثبيت في النافذة الظاهرة'
              : 'Downloaded — tap Install in the prompt';
          }
          if (ctaBtn) {
            ctaBtn.disabled = false;
            ctaBtn.textContent = isAr ? 'تثبيت الآن' : 'Install Now';
          }
          if (laterBtn) laterBtn.textContent = isAr ? 'إغلاق' : 'Close';
          return;
        }

        if (status === 'cancelled') {
          mode = 'idle';
          progressBox?.classList.add('hidden');
          if (ctaBtn) {
            ctaBtn.disabled = false;
            ctaBtn.textContent = isAr ? 'تحديث الآن' : 'Update Now';
          }
          if (laterBtn) laterBtn.textContent = isAr ? 'لاحقاً' : 'Later';
          return;
        }

        if (status === 'error') {
          mode = 'idle';
          if (progressLabel) {
            progressLabel.textContent = isAr ? 'تعذر تحميل التحديث — حاول مرة أخرى' : 'Download failed — try again';
          }
          if (ctaBtn) {
            ctaBtn.disabled = false;
            ctaBtn.textContent = isAr ? 'إعادة المحاولة' : 'Retry';
          }
          if (laterBtn) laterBtn.textContent = isAr ? 'لاحقاً' : 'Later';
          showToast(isAr ? 'تعذر تحميل التحديث، تأكد من الإنترنت' : 'Update download failed, check connection', 'error', 2600);
        }
      })
    )
      .then((handle) => {
        nativeSub = handle;
      })
      .catch(() => {});
  }

  ctaBtn?.addEventListener('click', async () => {
    if (mode === 'needs_perm' && DeenSystem?.openInstallPermissionSettings) {
      if (!permReturnHandler) {
        permReturnHandler = () => {
          if (document.visibilityState !== 'visible') return;
          document.removeEventListener('visibilitychange', permReturnHandler);
          permReturnHandler = null;
          DeenSystem.installDownloadedUpdate?.()
            .then((r) => {
              if (r?.launched) {
                mode = 'ready';
                if (progressLabel) {
                  progressLabel.textContent = isAr
                    ? 'تم التحميل — اضغط تثبيت في النافذة الظاهرة'
                    : 'Downloaded — tap Install in the prompt';
                }
                if (ctaBtn) ctaBtn.textContent = isAr ? 'تثبيت الآن' : 'Install Now';
              }
            })
            .catch(() => {});
        };
        document.addEventListener('visibilitychange', permReturnHandler);
      }
      await DeenSystem.openInstallPermissionSettings().catch(() => {});
      return;
    }

    if (mode === 'ready' && DeenSystem?.installDownloadedUpdate) {
      const r = await DeenSystem.installDownloadedUpdate().catch(() => null);
      if (r?.needsPermission) {
        mode = 'needs_perm';
        if (progressLabel) {
          progressLabel.textContent = isAr
            ? 'اسمح بالتثبيت من هذا المصدر لإكمال التحديث'
            : 'Allow installing from this source to complete update';
        }
        if (ctaBtn) ctaBtn.textContent = isAr ? 'السماح بالتثبيت الآن' : 'Allow Install Now';
      }
      return;
    }

    if (DeenSystem?.downloadAndInstallUpdate) {
      mode = 'downloading';
      progressBox?.classList.remove('hidden');
      if (progressLabel) progressLabel.textContent = isAr ? 'جاري بدء التحميل...' : 'Starting download...';
      if (progressPct) progressPct.textContent = '0%';
      if (progressFill) progressFill.style.width = '0%';
      if (progressMeta) progressMeta.textContent = '';
      if (ctaBtn) {
        ctaBtn.disabled = true;
        ctaBtn.textContent = isAr ? 'جاري تحميل التحديث...' : 'Downloading update...';
      }
      if (laterBtn) laterBtn.textContent = isAr ? 'إلغاء التحميل' : 'Cancel Download';

      const res = await DeenSystem.downloadAndInstallUpdate({ url, sha256 }).catch(() => null);
      if (!res?.started) {
        mode = 'idle';
        if (ctaBtn) {
          ctaBtn.disabled = false;
          ctaBtn.textContent = isAr ? 'تحديث الآن' : 'Update Now';
        }
        if (laterBtn) laterBtn.textContent = isAr ? 'لاحقاً' : 'Later';
      }
      return;
    }

    // Web fallback
    window.open(url, '_blank', 'noopener,noreferrer');
    if (!mandatory) closeSheet();
  });

  laterBtn?.addEventListener('click', async () => {
    if (mode === 'downloading' && DeenSystem?.cancelUpdateDownload) {
      await DeenSystem.cancelUpdateDownload().catch(() => {});
      return;
    }
    if (!mandatory) saveDismissal(remoteCode);
    closeSheet();
  });

  if (!mandatory) {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop && mode !== 'downloading') {
        saveDismissal(remoteCode);
        closeSheet();
      }
    });
  }
}

let lastCheckAt = 0;
let resumeListenerBound = false;
let checkInFlightPromise = null;

export async function checkForAppUpdate({ force = false } = {}) {
  if (!force && !Capacitor.isNativePlatform()) return null;
  if (document.getElementById('deen-update-backdrop')) return null;
  if (checkInFlightPromise) return checkInFlightPromise;

  if (!resumeListenerBound && typeof document !== 'undefined') {
    resumeListenerBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheckAt >= 10 * 60 * 1000) {
        checkForAppUpdate().catch(() => {});
      }
    });
  }

  checkInFlightPromise = (async () => {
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
  })().finally(() => {
    checkInFlightPromise = null;
  });

  return checkInFlightPromise;
}

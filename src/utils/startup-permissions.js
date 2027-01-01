/**
 * دين (Deen) — First-Launch Guided Permissions Sheet
 * Prompts for Notifications, Location, Side-Edge Overlay, and Battery Exemption
 * on the first app launch so Adhan & Iqamah alarms work reliably from day one.
 */

import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { getLang } from '../i18n/index.js';
import {
  checkAlarmReliability,
  requestNotificationsPermission,
  requestOverlayPermission,
  requestIgnoreBatteryOptimization,
  openLocationSettings,
} from '../api/prayer.js';

const ONBOARDING_PERMS_KEY = 'deen_onboarding_perms_v1';

export async function maybeRunFirstLaunchPermissionsFlow(onFinished) {
  const finish = (forceLocation = false) => {
    if (typeof onFinished === 'function') onFinished(forceLocation);
  };

  if (!Capacitor.isNativePlatform()) {
    finish(false);
    return;
  }

  try {
    if (localStorage.getItem(ONBOARDING_PERMS_KEY) === 'done') {
      finish(false);
      return;
    }
  } catch {
    // Ignore storage error
  }

  let status = await checkAlarmReliability();
  const isLocationReady = (st) => Boolean(st?.location && st?.locationEnabled !== false);
  if (status.notifications && isLocationReady(status) && status.canDrawOverlays && status.batteryIgnored) {
    try {
      localStorage.setItem(ONBOARDING_PERMS_KEY, 'done');
    } catch {}
    finish(false);
    return;
  }

  window.__deenOnboardingActive = true;
  const isAr = getLang() === 'ar';
  document.getElementById('onboarding-perms-backdrop')?.remove();

  const backdrop = document.createElement('div');
  backdrop.id = 'onboarding-perms-backdrop';
  backdrop.className = 'perms-sheet-backdrop';
  backdrop.innerHTML = `
    <div class="perms-sheet" role="dialog" aria-modal="true" aria-labelledby="perms-sheet-title">
      <div class="prayer-sheet__handle"></div>
      <div class="perms-sheet__head">
        <div class="perms-sheet__emblem" aria-hidden="true">☾</div>
        <h3 class="perms-sheet__title" id="perms-sheet-title">${isAr ? 'أهلاً بك في دين' : 'Welcome to Deen'}</h3>
        <p class="perms-sheet__sub">${
          isAr
            ? 'فعّل الأذونات المطلوبة مرة واحدة عشان الأذان والتنبيهات تشتغل في معادها بالثانية'
            : 'Enable required permissions once so Adhan and Iqamah alerts fire on the exact second'
        }</p>
      </div>

      <div class="perms-sheet__list" id="perms-sheet-list">
        <button type="button" class="perms-sheet__row" data-perm="notifications">
          <div class="perms-sheet__row-info">
            <span class="perms-sheet__row-title">${isAr ? 'الإشعارات والأذان' : 'Notifications & Adhan'}</span>
            <span class="perms-sheet__row-sub">${isAr ? 'لتنبيهك عند دخول وقت الصلاة والإقامة' : 'Alert you at Adhan & Iqamah times'}</span>
          </div>
          <span class="perms-sheet__badge" data-perm-badge="notifications"></span>
        </button>

        <button type="button" class="perms-sheet__row" data-perm="location">
          <div class="perms-sheet__row-info">
            <span class="perms-sheet__row-title">${isAr ? 'الموقع الجغرافي' : 'Location'}</span>
            <span class="perms-sheet__row-sub">${isAr ? 'لضبط مواقيت الصلاة واتجاه القبلة لمدينتك' : 'Accurate prayer times & Qibla for your city'}</span>
          </div>
          <span class="perms-sheet__badge" data-perm-badge="location"></span>
        </button>

        <button type="button" class="perms-sheet__row" data-perm="overlay">
          <div class="perms-sheet__row-info">
            <span class="perms-sheet__row-title">${isAr ? 'التنبيهات الجانبية' : 'Side-Edge Alerts'}</span>
            <span class="perms-sheet__row-sub">${
              isAr
                ? 'اختياري لشريط الـ ١٠ دقائق والإقامة • لو مقفول: معلومات التطبيق ← ⋮ ← السماح بالإعدادات المقيدة'
                : 'Optional for 10m & Iqamah banner • If locked: App Info → ⋮ → Allow restricted settings'
            }</span>
          </div>
          <span class="perms-sheet__badge" data-perm-badge="overlay"></span>
        </button>

        <button type="button" class="perms-sheet__row" data-perm="battery">
          <div class="perms-sheet__row-info">
            <span class="perms-sheet__row-title">${isAr ? 'دقة الأذان في الخلفية' : 'Background Accuracy'}</span>
            <span class="perms-sheet__row-sub">${isAr ? 'استثناء التطبيق من موفر البطارية' : 'Exempt from battery optimization'}</span>
          </div>
          <span class="perms-sheet__badge" data-perm-badge="battery"></span>
        </button>
      </div>

      <button type="button" id="perms-sheet-cta" class="perms-sheet__cta"></button>
      <button type="button" id="perms-sheet-skip" class="perms-sheet__skip">${isAr ? 'المتابعة للتطبيق' : 'Continue to App'}</button>
    </div>
  `;
  document.body.appendChild(backdrop);

  const setBadge = (key, granted) => {
    const el = backdrop.querySelector(`[data-perm-badge="${key}"]`);
    if (!el) return;
    el.classList.toggle('is-granted', Boolean(granted));
    el.textContent = granted ? (isAr ? '✓ مفعّل' : '✓ Enabled') : (isAr ? 'تفعيل' : 'Enable');
  };

  const syncUI = () => {
    const locReady = isLocationReady(status);
    setBadge('notifications', status.notifications);
    const locBadge = backdrop.querySelector('[data-perm-badge="location"]');
    if (locBadge) {
      locBadge.classList.toggle('is-granted', locReady);
      if (!status.location) {
        locBadge.textContent = isAr ? 'تفعيل الإذن' : 'Allow';
      } else if (status.locationEnabled === false) {
        locBadge.textContent = isAr ? 'تشغيل الـ GPS' : 'Turn On GPS';
      } else {
        locBadge.textContent = isAr ? '✓ مفعّل' : '✓ Enabled';
      }
    }
    setBadge('overlay', status.canDrawOverlays);
    setBadge('battery', status.batteryIgnored);

    const coreDone = status.notifications && locReady && status.batteryIgnored;
    const cta = document.getElementById('perms-sheet-cta');
    if (cta) {
      cta.textContent = coreDone
        ? (isAr ? 'تم التفعيل • ابدأ الاستخدام' : 'All Set • Start Using Deen')
        : (isAr ? 'تفعيل الأذونات الآن' : 'Enable Permissions Now');
    }
  };

  const refreshStatus = async () => {
    status = await checkAlarmReliability();
    syncUI();
  };

  const closeAndFinish = () => {
    window.__deenOnboardingActive = false;
    document.removeEventListener('visibilitychange', onVisChange);
    window.removeEventListener('deen-app-resumed', refreshStatus);
    window.removeEventListener('focus', refreshStatus);
    backdrop.remove();
    try {
      localStorage.setItem(ONBOARDING_PERMS_KEY, 'done');
    } catch {}
    finish(isLocationReady(status));
  };

  const onVisChange = () => {
    if (!document.hidden) {
      refreshStatus();
    }
  };
  document.addEventListener('visibilitychange', onVisChange);
  window.addEventListener('deen-app-resumed', refreshStatus);
  window.addEventListener('focus', refreshStatus);

  syncUI();

  const requestLocation = async () => {
    try {
      if (!status.location) {
        await Geolocation.requestPermissions();
        await refreshStatus();
      }
      if (status.location && status.locationEnabled === false) {
        await openLocationSettings();
      }
    } catch {}
  };

  let permBusy = false;
  const runGuardedPerm = async (fn) => {
    if (permBusy) return;
    permBusy = true;
    const ctaBtn = document.getElementById('perms-sheet-cta');
    if (ctaBtn) ctaBtn.disabled = true;
    try {
      await fn();
    } finally {
      permBusy = false;
      if (ctaBtn) ctaBtn.disabled = false;
    }
  };

  backdrop.querySelector('[data-perm="notifications"]')?.addEventListener('click', () =>
    runGuardedPerm(async () => {
      await requestNotificationsPermission();
      await refreshStatus();
    })
  );
  backdrop.querySelector('[data-perm="location"]')?.addEventListener('click', () =>
    runGuardedPerm(async () => {
      await requestLocation();
      await refreshStatus();
    })
  );
  backdrop.querySelector('[data-perm="overlay"]')?.addEventListener('click', () =>
    runGuardedPerm(async () => {
      await requestOverlayPermission();
    })
  );
  backdrop.querySelector('[data-perm="battery"]')?.addEventListener('click', () =>
    runGuardedPerm(async () => {
      await requestIgnoreBatteryOptimization();
      await refreshStatus();
      setTimeout(refreshStatus, 400);
    })
  );

  document.getElementById('perms-sheet-cta')?.addEventListener('click', () =>
    runGuardedPerm(async () => {
      if (!status.notifications) {
        await requestNotificationsPermission();
        await refreshStatus();
      }
      if (!isLocationReady(status)) {
        await requestLocation();
        await refreshStatus();
        if (status.location && status.locationEnabled === false) {
          return;
        }
      }
      if (!status.batteryIgnored) {
        await requestIgnoreBatteryOptimization();
        await refreshStatus();
        setTimeout(refreshStatus, 400);
        return;
      }
      if (status.notifications && isLocationReady(status) && status.batteryIgnored) {
        closeAndFinish();
      }
    })
  );

  document.getElementById('perms-sheet-skip')?.addEventListener('click', closeAndFinish);
}

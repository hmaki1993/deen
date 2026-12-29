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
} from '../api/prayer.js';

const ONBOARDING_PERMS_KEY = 'deen_onboarding_perms_v1';

export async function maybeRunFirstLaunchPermissionsFlow(onFinished) {
  const finish = () => {
    if (typeof onFinished === 'function') onFinished();
  };

  if (!Capacitor.isNativePlatform()) {
    finish();
    return;
  }

  try {
    if (localStorage.getItem(ONBOARDING_PERMS_KEY) === 'done') {
      finish();
      return;
    }
  } catch {
    // Ignore storage error
  }

  let status = await checkAlarmReliability();
  if (status.notifications && status.location && status.canDrawOverlays && status.batteryIgnored) {
    try {
      localStorage.setItem(ONBOARDING_PERMS_KEY, 'done');
    } catch {}
    finish();
    return;
  }

  const isAr = getLang() === 'ar';
  document.getElementById('onboarding-perms-backdrop')?.remove();

  const backdrop = document.createElement('div');
  backdrop.id = 'onboarding-perms-backdrop';
  backdrop.className = 'perms-sheet-backdrop';
  backdrop.innerHTML = `
    <div class="perms-sheet" role="dialog" aria-modal="true">
      <div class="prayer-sheet__handle"></div>
      <div class="perms-sheet__head">
        <div class="perms-sheet__emblem" aria-hidden="true">☾</div>
        <h3 class="perms-sheet__title">${isAr ? 'أهلاً بك في دين' : 'Welcome to Deen'}</h3>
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
    setBadge('notifications', status.notifications);
    setBadge('location', status.location);
    setBadge('overlay', status.canDrawOverlays);
    setBadge('battery', status.batteryIgnored);

    const coreDone = status.notifications && status.location && status.batteryIgnored;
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
    document.removeEventListener('visibilitychange', onVisChange);
    window.removeEventListener('deen-app-resumed', refreshStatus);
    window.removeEventListener('focus', refreshStatus);
    backdrop.remove();
    try {
      localStorage.setItem(ONBOARDING_PERMS_KEY, 'done');
    } catch {}
    finish();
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
      await Geolocation.requestPermissions();
    } catch {}
  };

  backdrop.querySelector('[data-perm="notifications"]')?.addEventListener('click', async () => {
    await requestNotificationsPermission();
    await refreshStatus();
  });
  backdrop.querySelector('[data-perm="location"]')?.addEventListener('click', async () => {
    await requestLocation();
    await refreshStatus();
  });
  backdrop.querySelector('[data-perm="overlay"]')?.addEventListener('click', async () => {
    await requestOverlayPermission();
  });
  backdrop.querySelector('[data-perm="battery"]')?.addEventListener('click', async () => {
    await requestIgnoreBatteryOptimization();
    await refreshStatus();
    setTimeout(refreshStatus, 400);
  });

  document.getElementById('perms-sheet-cta')?.addEventListener('click', async () => {
    if (!status.notifications) {
      await requestNotificationsPermission();
      await refreshStatus();
    }
    if (!status.location) {
      await requestLocation();
      await refreshStatus();
    }
    if (status.notifications && status.location && status.batteryIgnored) {
      closeAndFinish();
      return;
    }
    if (!status.batteryIgnored) {
      await requestIgnoreBatteryOptimization();
      await refreshStatus();
      setTimeout(refreshStatus, 400);
      return;
    }
    if (!status.canDrawOverlays) {
      await requestOverlayPermission();
    }
  });

  document.getElementById('perms-sheet-skip')?.addEventListener('click', closeAndFinish);
}

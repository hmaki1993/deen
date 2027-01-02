/**
 * دين (Deen) — Anonymous Privacy-Safe Telemetry
 * Logs app_open and throttled section views to Supabase RPC so the admin
 * dashboard shows installs, active sections, device models, and OS versions.
 */

import { Capacitor } from '@capacitor/core';
import { supabaseRpc } from '../api/supabase.js';
import { getLang } from '../i18n/index.js';

const DEVICE_ID_KEY = 'deen_anon_device_id_v1';
const SECTION_COOLDOWN_MS = 25 * 1000;
const lastSectionLog = new Map();

let cachedDeviceInfo = null;
let appVersionCache = { versionName: '1.6.0', versionCode: 12 };
let started = false;

function getOrCreateDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (id && id.length >= 8) return id;
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      id = crypto.randomUUID();
    } else {
      id = `deen-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    }
    localStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    return `deen-mem-${Date.now().toString(36)}`;
  }
}

async function resolveDeviceInfo() {
  if (cachedDeviceInfo) return cachedDeviceInfo;
  if (Capacitor.isNativePlatform() && Capacitor.Plugins?.DeenSystem?.getDeviceInfo) {
    try {
      const info = await Capacitor.Plugins.DeenSystem.getDeviceInfo();
      cachedDeviceInfo = {
        platform: info?.platform || 'android',
        manufacturer: String(info?.manufacturer || '').trim(),
        deviceModel: String(info?.model || '').trim(),
        osVersion: String(info?.osVersion || '').trim(),
      };
      return cachedDeviceInfo;
    } catch {}
  }
  const ua = typeof navigator !== 'undefined' ? String(navigator.userAgent || '') : '';
  const isAndroid = /Android/i.test(ua);
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  cachedDeviceInfo = {
    platform: isAndroid ? 'web-android' : isIos ? 'web-ios' : 'web',
    manufacturer: '',
    deviceModel: isIos ? 'iPhone/iPad' : isAndroid ? 'Android Browser' : 'Desktop Browser',
    osVersion: '',
  };
  return cachedDeviceInfo;
}

async function resolveAppVersion() {
  if (Capacitor.isNativePlatform() && Capacitor.Plugins?.DeenSystem?.getAppVersion) {
    try {
      const v = await Capacitor.Plugins.DeenSystem.getAppVersion();
      if (v?.versionName) {
        appVersionCache = {
          versionName: String(v.versionName),
          versionCode: Number(v.versionCode) || 12,
        };
      }
    } catch {}
  }
  return appVersionCache;
}

export function normalizeSectionFromHash(hash) {
  const h = String(hash || window.location.hash || '#/').replace(/^#/, '') || '/';
  if (h === '/' || h === '') return 'home';
  if (/^\/quran\/\d+/.test(h)) return 'mushaf';
  if (h.startsWith('/quran')) return 'quran';
  if (h.startsWith('/stories')) return 'stories';
  if (h.startsWith('/azkar')) return 'azkar';
  if (h.startsWith('/tasbeeh')) return 'tasbeeh';
  if (h.startsWith('/prayer')) return 'prayer';
  if (h.startsWith('/qibla')) return 'qibla';
  return 'other';
}

export async function trackEvent(eventType, section = null, meta = {}) {
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const deviceId = getOrCreateDeviceId();
    const [dev, ver] = await Promise.all([resolveDeviceInfo(), resolveAppVersion()]);
    await supabaseRpc('log_deen_telemetry', {
      p_device_id: deviceId,
      p_event_type: eventType,
      p_section: section,
      p_platform: dev.platform,
      p_device_model: dev.deviceModel,
      p_manufacturer: dev.manufacturer,
      p_os_version: dev.osVersion,
      p_app_version: ver.versionName,
      p_app_version_code: ver.versionCode,
      p_lang: getLang(),
      p_meta: meta || {},
    });
  } catch {
    // Silent background failure
  }
}

export function trackSectionView(hash) {
  const section = normalizeSectionFromHash(hash);
  const now = Date.now();
  const prev = lastSectionLog.get(section) || 0;
  if (now - prev < SECTION_COOLDOWN_MS) return;
  lastSectionLog.set(section, now);
  trackEvent('section_view', section);
}

export function initAnalytics() {
  if (started) return;
  started = true;
  setTimeout(() => {
    trackEvent('app_open', normalizeSectionFromHash(window.location.hash));
  }, 1500);
  window.addEventListener('hashchange', () => {
    const h = window.location.hash;
    setTimeout(() => trackSectionView(h), 150);
  });
}

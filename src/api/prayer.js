/**
 * Deen App — Prayer Times & Geolocation Service
 * Uses Capacitor Geolocation on native Android (with Web fallback),
 * caches coordinates & daily prayer schedules for instant page load,
 * and enforces fetch timeouts to prevent UI hangs on weak mobile networks.
 */

import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import {
  save,
  load,
  getPrayerNotificationsEnabled,
  getAdhanVoice,
  setAdhanVoice as saveAdhanVoiceStorage,
  getSunnahReminders,
  getKhatmahPlan,
  getPrayerOffsetMinutes,
  getIqamahMode,
  getIqamahDelayForPrayer,
  getPerPrayerOffsets,
  getPerPrayerOffset,
  getEffectivePrayerOffset,
  getPerPrayerIqamah,
  getManualCity,
  clearManualCity,
} from '../utils/storage.js';
import {
  computeOfflinePrayerData,
  computeQiblaBearing,
  computeNaflTimes,
  getTomorrowFastingOccasion,
} from '../utils/prayer-calc.js';
import { t, getLang } from '../i18n/index.js';

const BASE_URL = 'https://api.aladhan.com/v1';
const FETCH_TIMEOUT_MS = 6500;
const LOCATION_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes (fast travel detection)
export const CAIRO_COORDS = { lat: 30.0444, lng: 31.2357 };

export const QUICK_CITIES = [
  { nameAr: 'القاهرة', nameEn: 'Cairo', lat: 30.0444, lng: 31.2357 },
  { nameAr: 'الجيزة', nameEn: 'Giza', lat: 30.0131, lng: 31.2089 },
  { nameAr: 'الإسكندرية', nameEn: 'Alexandria', lat: 31.2001, lng: 29.9187 },
  { nameAr: 'المنصورة (الدقهلية)', nameEn: 'Mansoura', lat: 31.0409, lng: 31.3785 },
  { nameAr: 'طنطا (الغربية)', nameEn: 'Tanta', lat: 30.7865, lng: 31.0004 },
  { nameAr: 'الزقازيق (الشرقية)', nameEn: 'Zagazig', lat: 30.5877, lng: 31.5020 },
  { nameAr: 'بورسعيد', nameEn: 'Port Said', lat: 31.2653, lng: 32.3019 },
  { nameAr: 'السويس', nameEn: 'Suez', lat: 29.9668, lng: 32.5498 },
  { nameAr: 'الإسماعيلية', nameEn: 'Ismailia', lat: 30.5965, lng: 32.2715 },
  { nameAr: 'دمياط', nameEn: 'Damietta', lat: 31.4175, lng: 31.8144 },
  { nameAr: 'كفر الشيخ', nameEn: 'Kafr El-Sheikh', lat: 31.1107, lng: 30.9388 },
  { nameAr: 'بنها (القليوبية)', nameEn: 'Banha', lat: 30.4660, lng: 31.1848 },
  { nameAr: 'شبين الكوم (المنوفية)', nameEn: 'Shibin El-Kom', lat: 30.5503, lng: 31.0106 },
  { nameAr: 'دمنهور (البحيرة)', nameEn: 'Damanhour', lat: 31.0341, lng: 30.4682 },
  { nameAr: 'الفيوم', nameEn: 'Faiyum', lat: 29.3084, lng: 30.8428 },
  { nameAr: 'بني سويف', nameEn: 'Beni Suef', lat: 29.0661, lng: 31.0994 },
  { nameAr: 'المنيا', nameEn: 'Minya', lat: 28.1099, lng: 30.7503 },
  { nameAr: 'أسيوط', nameEn: 'Asyut', lat: 27.1783, lng: 31.1859 },
  { nameAr: 'سوهاج', nameEn: 'Sohag', lat: 26.5569, lng: 31.6948 },
  { nameAr: 'قنا', nameEn: 'Qena', lat: 26.1551, lng: 32.7160 },
  { nameAr: 'الأقصر', nameEn: 'Luxor', lat: 25.6872, lng: 32.6396 },
  { nameAr: 'أسوان', nameEn: 'Aswan', lat: 24.0889, lng: 32.8998 },
  { nameAr: 'الغردقة (البحر الأحمر)', nameEn: 'Hurghada', lat: 27.2579, lng: 33.8116 },
  { nameAr: 'شرم الشيخ (جنوب سيناء)', nameEn: 'Sharm El-Sheikh', lat: 27.9158, lng: 34.3300 },
  { nameAr: 'العريش (شمال سيناء)', nameEn: 'El-Arish', lat: 31.1321, lng: 33.8033 },
  { nameAr: 'مرسى مطروح', nameEn: 'Marsa Matruh', lat: 31.3543, lng: 27.2373 },
  { nameAr: 'الوادي الجديد (الخارجة)', nameEn: 'New Valley', lat: 25.4390, lng: 30.5586 },
  { nameAr: 'مكة المكرمة', nameEn: 'Makkah', lat: 21.3891, lng: 39.8579 },
  { nameAr: 'المدينة المنورة', nameEn: 'Madinah', lat: 24.5247, lng: 39.5692 },
  { nameAr: 'الرياض', nameEn: 'Riyadh', lat: 24.7136, lng: 46.6753 },
  { nameAr: 'جدة', nameEn: 'Jeddah', lat: 21.4858, lng: 39.1925 },
  { nameAr: 'دبي', nameEn: 'Dubai', lat: 25.2048, lng: 55.2708 },
  { nameAr: 'أبو ظبي', nameEn: 'Abu Dhabi', lat: 24.4539, lng: 54.3773 },
  { nameAr: 'الكويت', nameEn: 'Kuwait City', lat: 29.3759, lng: 47.9774 },
  { nameAr: 'الدوحة', nameEn: 'Doha', lat: 25.2854, lng: 51.5310 },
  { nameAr: 'عمّان', nameEn: 'Amman', lat: 31.9454, lng: 35.9284 },
  { nameAr: 'بيروت', nameEn: 'Beirut', lat: 33.8938, lng: 35.5018 },
  { nameAr: 'تونس', nameEn: 'Tunis', lat: 36.8065, lng: 10.1815 },
  { nameAr: 'الجزائر', nameEn: 'Algiers', lat: 36.7538, lng: 3.0588 },
  { nameAr: 'الدار البيضاء', nameEn: 'Casablanca', lat: 33.5731, lng: -7.5898 },
  { nameAr: 'لندن', nameEn: 'London', lat: 51.5072, lng: -0.1276 },
  { nameAr: 'باريس', nameEn: 'Paris', lat: 48.8566, lng: 2.3522 },
  { nameAr: 'نيويورك', nameEn: 'New York', lat: 40.7128, lng: -74.0060 },
];

export function findNearestKnownCity(lat, lng, maxKm = 55) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  let best = null;
  let bestDist = Infinity;
  for (const c of QUICK_CITIES) {
    const d = approxDistanceKm(lat, lng, c.lat, c.lng);
    if (d < bestDist && d <= maxKm) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

function getCurrentTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
}

function approxDistanceKm(lat1, lng1, lat2, lng2) {
  const dLat = (lat2 - lat1) * 111.32;
  const dLng = (lng2 - lng1) * 111.32 * Math.cos(((lat1 + lat2) * 0.5 * Math.PI) / 180);
  return Math.sqrt(dLat * dLat + dLng * dLng);
}

const ADHAN_CDN_BASE = 'https://raw.githubusercontent.com/hmaki1993/deen/master/cloud-data/adhan/';

export const ADHAN_VOICES = [
  { id: 'adhan_islam_sobhi', nameAr: 'الشيخ إسلام صبحي', nameEn: 'Sheikh Islam Sobhi', tagAr: 'افتراضي • أوفلاين', tagEn: 'Default • Offline', bundled: true },
  { id: 'adhan_dosari', nameAr: 'الشيخ ياسر الدوسري', nameEn: 'Sheikh Yasser Al-Dosari', tagAr: '', tagEn: '', url: `${ADHAN_CDN_BASE}adhan_dosari.mp3` },
  { id: 'adhan_nafees', nameAr: 'الشيخ أحمد النفيس', nameEn: 'Sheikh Ahmad Al-Nafees', tagAr: '', tagEn: '', url: `${ADHAN_CDN_BASE}adhan_nafees.mp3` },
  { id: 'adhan_zahrani', nameAr: 'الشيخ منصور الزهراني', nameEn: 'Sheikh Mansour Al-Zahrani', tagAr: '', tagEn: '', url: `${ADHAN_CDN_BASE}adhan_zahrani.mp3` },
  { id: 'adhan_alafasy', nameAr: 'الشيخ مشاري العفاسي (دبي)', nameEn: 'Mishary Alafasy (Dubai)', tagAr: '', tagEn: '', url: `${ADHAN_CDN_BASE}adhan_alafasy.mp3` },
  { id: 'adhan_alafasy_classic', nameAr: 'الشيخ مشاري العفاسي (الكويت)', nameEn: 'Mishary Alafasy (Classic)', tagAr: '', tagEn: '', url: `${ADHAN_CDN_BASE}adhan_alafasy_classic.mp3` },
  { id: 'adhan_makkah', nameAr: 'أذان المسجد الحرام (مكة)', nameEn: 'Masjid Al-Haram (Makkah)', tagAr: '', tagEn: '', url: `${ADHAN_CDN_BASE}adhan_makkah.mp3` },
  { id: 'adhan_madinah', nameAr: 'أذان المسجد النبوي (المدينة)', nameEn: 'Masjid An-Nabawi (Madinah)', tagAr: '', tagEn: '', url: `${ADHAN_CDN_BASE}adhan_madinah.mp3` },
  { id: 'adhan_turkey', nameAr: 'الحافظ مصطفى أوزجان (تركيا)', nameEn: 'Hafiz Mustafa Özcan (Turkey)', tagAr: '', tagEn: '', url: `${ADHAN_CDN_BASE}adhan_turkey.mp3` },
  { id: 'adhan_abdulbasit', nameAr: 'الشيخ عبد الباسط عبد الصمد', nameEn: 'Sheikh Abdul Basit', tagAr: 'تراثي', tagEn: 'Classic', url: `${ADHAN_CDN_BASE}adhan_abdulbasit.mp3` },
  { id: 'adhan_refaat', nameAr: 'الشيخ محمد رفعت', nameEn: 'Sheikh Muhammad Rifaat', tagAr: 'تراثي', tagEn: 'Classic', url: `${ADHAN_CDN_BASE}adhan_refaat.mp3` },
  { id: 'adhan_husary', nameAr: 'الشيخ محمود خليل الحصري', nameEn: 'Sheikh Mahmoud Al-Husary', tagAr: 'تراثي', tagEn: 'Classic', url: `${ADHAN_CDN_BASE}adhan_husary.mp3` },
  { id: 'adhan_minshawi', nameAr: 'الشيخ محمد صديق المنشاوي', nameEn: 'Sheikh Mohamed El-Minshawi', tagAr: 'تراثي', tagEn: 'Classic', url: `${ADHAN_CDN_BASE}adhan_minshawi.mp3` },
  { id: 'adhan_banna', nameAr: 'الشيخ محمود علي البنا', nameEn: 'Sheikh Mahmoud Al-Banna', tagAr: 'تراثي', tagEn: 'Classic', url: `${ADHAN_CDN_BASE}adhan_banna.mp3` },
  { id: 'adhan_naina', nameAr: 'الشيخ أحمد نعينع', nameEn: 'Sheikh Ahmad Naina', tagAr: 'تراثي', tagEn: 'Classic', url: `${ADHAN_CDN_BASE}adhan_naina.mp3` },
  { id: 'adhan_tobar', nameAr: 'الشيخ نصر الدين طوبار', nameEn: 'Sheikh Nasr El-Din Tobar', tagAr: 'تراثي', tagEn: 'Classic', url: `${ADHAN_CDN_BASE}adhan_tobar.mp3` },
  { id: 'adhan_aqsa', nameAr: 'أذان المسجد الأقصى (القدس)', nameEn: 'Al-Aqsa Mosque (Jerusalem)', tagAr: 'القدس', tagEn: 'Al-Aqsa', url: `${ADHAN_CDN_BASE}adhan_aqsa.mp3` },
  { id: 'adhan_qatami', nameAr: 'الشيخ ناصر القطامي', nameEn: 'Sheikh Nasser Al-Qatami', tagAr: '', tagEn: '', url: `${ADHAN_CDN_BASE}adhan_qatami.mp3` },
  { id: 'adhan_haram_raml', nameAr: 'الشيخ محمد رمل (المسجد الحرام)', nameEn: 'Sheikh Muhammad Raml (Makkah)', tagAr: '', tagEn: '', url: `${ADHAN_CDN_BASE}adhan_haram_raml.mp3` },
  { id: 'adhan_emadi', nameAr: 'الشيخ أحمد العمادي', nameEn: 'Sheikh Ahmad Al-Emadi', tagAr: '', tagEn: '', url: `${ADHAN_CDN_BASE}adhan_emadi.mp3` },
  { id: 'adhan_hamathani', nameAr: 'الشيخ ماجد الهمذاني', nameEn: 'Sheikh Majed Al-Hamathani', tagAr: '', tagEn: '', url: `${ADHAN_CDN_BASE}adhan_hamathani.mp3` },
  { id: 'default', nameAr: 'نغمة إشعار عادية (بدون أذان)', nameEn: 'Standard Tone (No Adhan)', tagAr: '', tagEn: '', bundled: true },
];

export async function listDownloadedAdhans() {
  const set = new Set(['adhan_islam_sobhi', 'default']);
  if (Capacitor.isNativePlatform() && Capacitor?.Plugins?.DeenSystem?.listDownloadedAdhans) {
    try {
      const res = await Capacitor.Plugins.DeenSystem.listDownloadedAdhans();
      for (const id of (res?.ids || [])) set.add(id);
    } catch {}
  }
  return set;
}

export async function downloadAdhanVoice(adhanId, onProgress) {
  const voice = ADHAN_VOICES.find((v) => v.id === adhanId);
  if (!voice) return false;
  if (voice.bundled || !voice.url) return true;
  if (!Capacitor.isNativePlatform() || !Capacitor?.Plugins?.DeenSystem?.downloadAdhanAudio) {
    return true;
  }
  return new Promise(async (resolve) => {
    let sub = null;
    const finish = (ok) => {
      try { sub?.remove?.(); } catch {}
      resolve(ok);
    };
    try {
      sub = await Capacitor.Plugins.DeenSystem.addListener('adhanDownloadProgress', (ev) => {
        if (ev?.id !== adhanId) return;
        if (ev.status === 'downloading') onProgress?.(Number(ev.progress) || 0);
        else if (ev.status === 'done') {
          onProgress?.(100);
          finish(true);
        } else if (ev.status === 'error' || ev.status === 'cancelled') {
          finish(false);
        }
      });
      const res = await Capacitor.Plugins.DeenSystem.downloadAdhanAudio({ id: adhanId, url: voice.url });
      if (res?.alreadyDownloaded) {
        onProgress?.(100);
        finish(true);
      } else if (!res?.started && !res?.alreadyDownloading) {
        finish(false);
      }
    } catch {
      finish(false);
    }
  });
}

export async function selectAdhanVoice(adhanId) {
  saveAdhanVoiceStorage(adhanId);
  if (Capacitor.isNativePlatform() && Capacitor?.Plugins?.DeenSystem?.setAdhanVoice) {
    try {
      await Capacitor.Plugins.DeenSystem.setAdhanVoice({ adhanId });
    } catch {
      // Ignore bridge error
    }
  }
}

export async function previewAdhanVoice(adhanId) {
  if (!adhanId || adhanId === 'default') return;
  if (Capacitor.isNativePlatform() && Capacitor?.Plugins?.DeenSystem?.previewAdhan) {
    try {
      await Capacitor.Plugins.DeenSystem.previewAdhan({ adhanId });
    } catch {
      // Ignore
    }
  }
}

export async function stopAdhanVoice() {
  if (Capacitor.isNativePlatform() && Capacitor?.Plugins?.DeenSystem?.stopAdhan) {
    try {
      await Capacitor.Plugins.DeenSystem.stopAdhan();
    } catch {
      // Ignore
    }
  }
}

export async function triggerTestPreReminderVoice() {
  if (Capacitor.isNativePlatform() && Capacitor?.Plugins?.DeenSystem?.testPreReminderVoice) {
    try {
      await Capacitor.Plugins.DeenSystem.testPreReminderVoice();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function triggerTestIqamahBanner() {
  if (Capacitor.isNativePlatform() && Capacitor?.Plugins?.DeenSystem?.testIqamahBanner) {
    try {
      await Capacitor.Plugins.DeenSystem.testIqamahBanner();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function triggerTestAdhanNotification(adhanId, title, body) {
  if (Capacitor.isNativePlatform() && Capacitor?.Plugins?.DeenSystem?.testAdhanNotification) {
    try {
      await Capacitor.Plugins.DeenSystem.testAdhanNotification({
        adhanId: adhanId || getAdhanVoice(),
        title,
        body,
      });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

function getDateKey() {
  const today = new Date();
  return `${String(today.getDate()).padStart(2, '0')}-${String(today.getMonth() + 1).padStart(2, '0')}-${today.getFullYear()}`;
}

function getIsoDateKey() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
}

export function shiftHHMM(rawTime, offsetMin = 0) {
  if (typeof rawTime !== 'string' || !rawTime.includes(':')) return rawTime;
  const clean = rawTime.replace(/\s*\(.*\)/, '').trim();
  const [h, m] = clean.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return clean;
  if (!offsetMin) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  const total = (((h * 60 + m + offsetMin) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export async function checkAlarmReliability() {
  if (!Capacitor.isNativePlatform() || !Capacitor?.Plugins?.DeenSystem?.checkAlarmReliability) {
    return { batteryIgnored: true, canScheduleExact: true, canDrawOverlays: true, notifications: true, location: true, locationEnabled: true };
  }
  try {
    return await Capacitor.Plugins.DeenSystem.checkAlarmReliability();
  } catch {
    return { batteryIgnored: true, canScheduleExact: true, canDrawOverlays: true, notifications: true, location: true, locationEnabled: true };
  }
}

export async function openLocationSettings() {
  if (!Capacitor.isNativePlatform() || !Capacitor?.Plugins?.DeenSystem?.openLocationSettings) {
    return false;
  }
  try {
    const res = await Capacitor.Plugins.DeenSystem.openLocationSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function requestNotificationsPermission() {
  if (!Capacitor.isNativePlatform() || !Capacitor?.Plugins?.DeenSystem?.requestNotificationsPermission) {
    return true;
  }
  try {
    const res = await Capacitor.Plugins.DeenSystem.requestNotificationsPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function requestOverlayPermission() {
  if (!Capacitor.isNativePlatform() || !Capacitor?.Plugins?.DeenSystem?.requestOverlayPermission) {
    return false;
  }
  try {
    const res = await Capacitor.Plugins.DeenSystem.requestOverlayPermission();
    return Boolean(res?.requested);
  } catch {
    return false;
  }
}

export async function requestExactAlarmPermission() {
  if (!Capacitor.isNativePlatform() || !Capacitor?.Plugins?.DeenSystem?.requestExactAlarmPermission) {
    return false;
  }
  try {
    const res = await Capacitor.Plugins.DeenSystem.requestExactAlarmPermission();
    return Boolean(res?.requested);
  } catch {
    return false;
  }
}

export async function requestIgnoreBatteryOptimization() {
  if (!Capacitor.isNativePlatform() || !Capacitor?.Plugins?.DeenSystem?.requestIgnoreBatteryOptimization) {
    return false;
  }
  try {
    const res = await Capacitor.Plugins.DeenSystem.requestIgnoreBatteryOptimization();
    return Boolean(res?.requested);
  } catch {
    return false;
  }
}

export async function openAppSettings() {
  if (!Capacitor.isNativePlatform() || !Capacitor?.Plugins?.DeenSystem?.openAppSettings) return false;
  try {
    const res = await Capacitor.Plugins.DeenSystem.openAppSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function openNotificationSettings() {
  if (!Capacitor.isNativePlatform() || !Capacitor?.Plugins?.DeenSystem?.openNotificationSettings) return false;
  try {
    const res = await Capacitor.Plugins.DeenSystem.openNotificationSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export function applyOffsetToTimings(timings, overrideGlobalOffset = null) {
  if (!timings || typeof timings !== 'object') return timings;
  const keys = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
  const copy = { ...timings };
  for (const k of keys) {
    if (!copy[k]) continue;
    const delta =
      overrideGlobalOffset !== null
        ? overrideGlobalOffset + getPerPrayerOffset(k)
        : getEffectivePrayerOffset(k);
    copy[k] = shiftHHMM(copy[k], delta);
  }
  return copy;
}

export function syncWidgetPrayerTimes(coords = null, timings = null) {
  if (!Capacitor.isNativePlatform() || !Capacitor?.Plugins?.DeenSystem?.syncWidgetPrayerData) return;
  const loc = coords || getManualCity() || getLastKnownLocation() || CAIRO_COORDS;
  const payload = {
    lat: loc.lat,
    lng: loc.lng,
    isManualCity: Boolean(getManualCity()),
    methodId: getDetectedPrayerMethod(),
    offsetMinutes: getPrayerOffsetMinutes(),
    iqamahMode: getIqamahMode(),
    perPrayerOffsets: getPerPrayerOffsets(),
    perPrayerIqamah: getPerPrayerIqamah(),
    dateKey: getIsoDateKey(),
  };
  if (timings && timings.Fajr && timings.Dhuhr && timings.Asr && timings.Maghrib && timings.Isha) {
    payload.timings = {
      Fajr: timings.Fajr,
      Sunrise: timings.Sunrise || '',
      Dhuhr: timings.Dhuhr,
      Asr: timings.Asr,
      Maghrib: timings.Maghrib,
      Isha: timings.Isha,
    };
  }
  try {
    Capacitor.Plugins.DeenSystem.syncWidgetPrayerData(payload);
  } catch {
    // Ignore bridge error
  }
}

async function fetchJsonWithTimeout(url, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export function getCachedLocation() {
  const cached = load('last-location', null);
  if (
    cached &&
    cached.source !== 'ip' &&
    typeof cached.lat === 'number' &&
    typeof cached.lng === 'number' &&
    Date.now() - cached.timestamp < LOCATION_CACHE_TTL_MS
  ) {
    // If the phone's timezone changed (user traveled to another country), bypass cache immediately!
    const currentTz = getCurrentTimezone();
    if (currentTz && cached.timezone && cached.timezone !== currentTz) {
      return null;
    }
    return { lat: cached.lat, lng: cached.lng };
  }
  return null;
}

/**
 * Return the user's last known GPS coordinates regardless of TTL,
 * so indoor/offline sessions still use their real city rather than Cairo.
 */
export function getLastKnownLocation() {
  const cached = load('last-location', null);
  if (cached && typeof cached.lat === 'number' && typeof cached.lng === 'number') {
    return { lat: cached.lat, lng: cached.lng };
  }
  return null;
}

export function getDetectedPrayerMethod() {
  const saved = load('detected-prayer-method', null);
  return typeof saved === 'number' && saved > 0 ? saved : 5;
}

/**
 * Synchronous 0ms fast-path for Home dashboard first frame:
 * Returns today's cached prayer data (or instant offline astronomical schedule
 * for the user's last known coordinates & detected country method) so Home never flashes "--:--"!
 */
export function getInstantCachedPrayerData(method = null) {
  const date = getDateKey();
  const manual = getManualCity();
  const lastKnown = manual || getLastKnownLocation();
  const effectiveMethod = method || getDetectedPrayerMethod();
  const wrapWithOffset = (dataObj) =>
    dataObj?.timings
      ? { ...dataObj, rawTimings: dataObj.timings, timings: applyOffsetToTimings(dataObj.timings) }
      : dataObj;
  if (lastKnown) {
    const latKey = Number(lastKnown.lat).toFixed(2);
    const lngKey = Number(lastKnown.lng).toFixed(2);
    const autoCached = load(`prayer-${date}-${latKey}-${lngKey}-auto`, null);
    if (autoCached?.timings) return { data: wrapWithOffset(autoCached), fromCache: true };
    const cached = load(`prayer-${date}-${latKey}-${lngKey}-${effectiveMethod}`, null);
    if (cached?.timings) return { data: wrapWithOffset(cached), fromCache: true };
    return {
      data: wrapWithOffset(computeOfflinePrayerData(lastKnown.lat, lastKnown.lng, new Date(), effectiveMethod)),
      fromCache: true,
    };
  }
  const cairoCached = load(`prayer-city-${date}-cairo-egypt-5`, null);
  if (cairoCached?.timings) return { data: wrapWithOffset(cairoCached), fromCache: true, isCairoFallback: true };
  return {
    data: wrapWithOffset(computeOfflinePrayerData(CAIRO_COORDS.lat, CAIRO_COORDS.lng, new Date(), 5)),
    fromCache: true,
    isCairoFallback: true,
  };
}

export async function getPrayerTimes(latitude, longitude, method = null, forceRefresh = false) {
  const date = getDateKey();
  const latKey = Number(latitude).toFixed(2);
  const lngKey = Number(longitude).toFixed(2);
  const methodTag = method ? String(method) : 'auto';
  const cacheKey = `prayer-${date}-${latKey}-${lngKey}-${methodTag}`;

  if (!forceRefresh) {
    const cached = load(cacheKey, null);
    if (cached) {
      const adjusted = { ...cached, rawTimings: cached.timings, timings: applyOffsetToTimings(cached.timings) };
      syncWidgetPrayerTimes({ lat: latitude, lng: longitude }, adjusted.timings);
      return adjusted;
    }
  }

  try {
    // Omitting `&method=` lets AlAdhan automatically select the official prayer method for the user's country!
    const methodQuery = method ? `&method=${method}` : '';
    const json = await fetchJsonWithTimeout(
      `${BASE_URL}/timings/${date}?latitude=${latitude}&longitude=${longitude}${methodQuery}`
    );

    if (json.code === 200 && json.data) {
      const apiMethodId = json.data?.meta?.method?.id;
      if (typeof apiMethodId === 'number' && apiMethodId > 0) {
        save('detected-prayer-method', apiMethodId);
      }
      save(cacheKey, json.data);
      const adjusted = { ...json.data, rawTimings: json.data.timings, timings: applyOffsetToTimings(json.data.timings) };
      syncWidgetPrayerTimes({ lat: latitude, lng: longitude }, adjusted.timings);
      return adjusted;
    }
  } catch {
    // Offline or weak network: compute exact astronomical schedule locally using detected country method!
  }

  const offlineData = computeOfflinePrayerData(
    latitude,
    longitude,
    new Date(),
    method || getDetectedPrayerMethod()
  );
  const adjustedOffline = { ...offlineData, rawTimings: offlineData.timings, timings: applyOffsetToTimings(offlineData.timings) };
  syncWidgetPrayerTimes({ lat: latitude, lng: longitude }, adjustedOffline.timings);
  return adjustedOffline;
}

export async function getPrayerTimesByCity(city, country, method = 5, forceRefresh = false) {
  const date = getDateKey();
  const cacheKey = `prayer-city-${date}-${city.toLowerCase()}-${country.toLowerCase()}-${method}`;

  if (!forceRefresh) {
    const cached = load(cacheKey, null);
    if (cached) {
      const adjusted = { ...cached, rawTimings: cached.timings, timings: applyOffsetToTimings(cached.timings) };
      syncWidgetPrayerTimes(CAIRO_COORDS, adjusted.timings);
      return adjusted;
    }
  }

  try {
    const json = await fetchJsonWithTimeout(
      `${BASE_URL}/timingsByCity/${date}?city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}&method=${method}`
    );

    if (json.code === 200 && json.data) {
      save(cacheKey, json.data);
      const adjusted = { ...json.data, rawTimings: json.data.timings, timings: applyOffsetToTimings(json.data.timings) };
      syncWidgetPrayerTimes(CAIRO_COORDS, adjusted.timings);
      return adjusted;
    }
  } catch {
    // Offline fallback for Cairo
  }

  const offlineCairo = computeOfflinePrayerData(CAIRO_COORDS.lat, CAIRO_COORDS.lng, new Date());
  const adjustedCairo = { ...offlineCairo, rawTimings: offlineCairo.timings, timings: applyOffsetToTimings(offlineCairo.timings) };
  syncWidgetPrayerTimes(CAIRO_COORDS, adjustedCairo.timings);
  return adjustedCairo;
}

export function getQiblaDirectionSync(latitude, longitude) {
  return {
    latitude,
    longitude,
    direction: computeQiblaBearing(latitude, longitude),
  };
}

export async function getQiblaDirection(latitude, longitude) {
  return getQiblaDirectionSync(latitude, longitude);
}

/**
 * Schedule 7 days of local Prayer & Morning/Evening Azkar notifications via DeenSystem Android plugin.
 */
const MUTED_PRAYERS_KEY = 'deen_muted_prayers';

export function getMutedPrayers() {
  try {
    const raw = localStorage.getItem(MUTED_PRAYERS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function isPrayerMuted(prayerName) {
  return Boolean(getMutedPrayers()[prayerName]);
}

export function togglePrayerMute(prayerName) {
  const map = getMutedPrayers();
  const nextMuted = !map[prayerName];
  map[prayerName] = nextMuted;
  try {
    localStorage.setItem(MUTED_PRAYERS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
  return nextMuted;
}

async function getOfficialMonthTimingsMap(lat, lng, year, month) {
  const latKey = Number(lat).toFixed(2);
  const lngKey = Number(lng).toFixed(2);
  const cacheKey = `prayer-cal-${year}-${month}-${latKey}-${lngKey}`;
  const cached = load(cacheKey, null);
  if (cached && typeof cached === 'object') return cached;

  try {
    const json = await fetchJsonWithTimeout(
      `${BASE_URL}/calendar/${year}/${month}?latitude=${lat}&longitude=${lng}`
    );
    if (json?.code === 200 && Array.isArray(json.data)) {
      const map = {};
      for (const dayEntry of json.data) {
        const dStr = dayEntry?.date?.gregorian?.date; // DD-MM-YYYY
        if (dStr && dayEntry?.timings) {
          map[dStr] = {
            Fajr: String(dayEntry.timings.Fajr || '').replace(/\s*\(.*\)/, '').trim(),
            Sunrise: String(dayEntry.timings.Sunrise || '').replace(/\s*\(.*\)/, '').trim(),
            Dhuhr: String(dayEntry.timings.Dhuhr || '').replace(/\s*\(.*\)/, '').trim(),
            Asr: String(dayEntry.timings.Asr || '').replace(/\s*\(.*\)/, '').trim(),
            Maghrib: String(dayEntry.timings.Maghrib || '').replace(/\s*\(.*\)/, '').trim(),
            Isha: String(dayEntry.timings.Isha || '').replace(/\s*\(.*\)/, '').trim(),
          };
        }
      }
      save(cacheKey, map);
      return map;
    }
  } catch {
    // Offline: caller falls back to exact astronomical formula
  }
  return null;
}

export async function syncPrayerNotificationsIfEnabled(coords = null) {
  if (!Capacitor.isNativePlatform() || !Capacitor?.Plugins?.DeenSystem) return false;

  const mainEnabled = getPrayerNotificationsEnabled();
  const sunnah = getSunnahReminders();
  const khatmah = getKhatmahPlan();
  const anyExtraEnabled =
    sunnah.kahfFriday ||
    sunnah.fastingSunnah ||
    sunnah.duhaReminder ||
    sunnah.qiyamReminder ||
    Boolean(khatmah?.reminderEnabled);

  if (!mainEnabled && !anyExtraEnabled) {
    try {
      await Capacitor.Plugins.DeenSystem.cancelNotifications();
    } catch {
      // Ignore
    }
    return false;
  }

  const loc = coords || getManualCity() || getLastKnownLocation() || CAIRO_COORDS;
  const isAr = getLang() === 'ar';
  const nowMs = Date.now();
  const alarms = [];
  const prayerDefs = [
    { key: 'Fajr', labelKey: 'prayer_fajr', ar: 'صلاة الفجر', en: 'Fajr' },
    { key: 'Sunrise', labelKey: 'prayer_sunrise', ar: 'الشروق', en: 'Sunrise' },
    { key: 'Dhuhr', labelKey: 'prayer_dhuhr', ar: 'صلاة الظهر', en: 'Dhuhr' },
    { key: 'Asr', labelKey: 'prayer_asr', ar: 'صلاة العصر', en: 'Asr' },
    { key: 'Maghrib', labelKey: 'prayer_maghrib', ar: 'صلاة المغرب', en: 'Maghrib' },
    { key: 'Isha', labelKey: 'prayer_isha', ar: 'صلاة العشاء', en: 'Isha' },
  ];

  // Fetch official AlAdhan monthly schedule(s) so alarms match local official authority to the EXACT minute!
  const monthMaps = {};
  const todayRef = new Date();
  const endRef = new Date(todayRef.getTime() + 6 * 86400000);
  const ymKeys = new Set([
    `${todayRef.getFullYear()}-${todayRef.getMonth() + 1}`,
    `${endRef.getFullYear()}-${endRef.getMonth() + 1}`,
  ]);
  for (const ym of ymKeys) {
    const [y, m] = ym.split('-').map(Number);
    monthMaps[ym] = await getOfficialMonthTimingsMap(loc.lat, loc.lng, y, m);
  }

  for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
    const targetDate = new Date();
    targetDate.setDate(targetDate.getDate() + dayOffset);
    targetDate.setHours(12, 0, 0, 0);

    const dd = String(targetDate.getDate()).padStart(2, '0');
    const mm = String(targetDate.getMonth() + 1).padStart(2, '0');
    const yyyy = targetDate.getFullYear();
    const dKey = `${dd}-${mm}-${yyyy}`;
    const ymKey = `${yyyy}-${targetDate.getMonth() + 1}`;
    const officialTimings = monthMaps[ymKey]?.[dKey] || null;

    const rawSchedule = officialTimings
      ? { timings: officialTimings }
      : computeOfflinePrayerData(loc.lat, loc.lng, targetDate, getDetectedPrayerMethod());
    const schedule = { timings: applyOffsetToTimings(rawSchedule.timings) };
    const iqamahMode = getIqamahMode();
    const isFriday = targetDate.getDay() === 5;
    if (mainEnabled) {
      let maghribHour = 18;
      for (let pIdx = 0; pIdx < prayerDefs.length; pIdx++) {
        const def = prayerDefs[pIdx];
        if (isPrayerMuted(def.key)) continue;
        const raw = schedule.timings[def.key];
        if (!raw) continue;
        const [h, m] = raw.split(':').map(Number);
        if (def.key === 'Maghrib') maghribHour = h;
        const fireAt = new Date(targetDate);
        fireAt.setHours(h, m, 0, 0);
        // Post-midnight Isha (e.g. 00:15 in UK/Northern Europe summer) belongs to the night after Maghrib
        if (def.key === 'Isha' && h < maghribHour && h < 12) {
          fireAt.setDate(fireAt.getDate() + 1);
        }

        const isSunrise = def.key === 'Sunrise';
        const isJummah = def.key === 'Dhuhr' && isFriday;
        const effLabelKey = isJummah ? 'prayer_jummah' : def.labelKey;
        const effAr = isJummah ? 'صلاة الجمعة' : def.ar;
        const effEn = isJummah ? "Jumu'ah" : def.en;

        // 10-minute side-edge sliding pre-reminder for ALL 6 times (including Sunrise!)
        const preAtMs = fireAt.getTime() - 10 * 60 * 1000;
        if (preAtMs > nowMs + 15000) {
          const pName = t(effLabelKey);
          alarms.push({
            id: 3000 + dayOffset * 10 + pIdx,
            triggerAt: preAtMs,
            title: `${t('app_name')} — ${pName}`,
            body: isAr ? `متبقي ١٠ دقائق على ${effAr}` : `10 minutes until ${effEn}`,
            isPrayer: false,
            isPreReminder: true,
            isSunrise,
            prayerNameAr: effAr,
            prayerNameEn: effEn,
          });
        }

        if (fireAt.getTime() > nowMs + 15000) {
          const pName = t(effLabelKey);
          alarms.push({
            id: 1000 + dayOffset * 10 + pIdx,
            triggerAt: fireAt.getTime(),
            title: `${t('app_name')} — ${pName}`,
            body: `${t('notif_prayer_time')} ${pName}`,
            isPrayer: true,
            isSunrise,
            prayerNameAr: effAr,
            prayerNameEn: effEn,
          });
        }

        // Iqamah side-edge notification for the 5 obligatory prayers
        if (!isSunrise) {
          const iqamahMins = getIqamahDelayForPrayer(def.key, iqamahMode);
          const iqAtMs = fireAt.getTime() + iqamahMins * 60 * 1000;
          if (iqAtMs > nowMs + 15000) {
            alarms.push({
              id: 4000 + dayOffset * 10 + pIdx,
              triggerAt: iqAtMs,
              title: isAr ? `إقامة ${effAr}` : `${effEn} Iqamah`,
              body: isAr ? `حان الآن وقت إقامة ${effAr}` : `Time for ${effEn} Iqamah`,
              isPrayer: false,
              isIqamah: true,
              prayerNameAr: effAr,
              prayerNameEn: effEn,
            });
          }
        }
      }
    }

    // Morning Azkar (06:45 AM) & Evening Azkar (04:45 PM)
    if (mainEnabled) {
      const morningAt = new Date(targetDate);
      morningAt.setHours(6, 45, 0, 0);
      if (morningAt.getTime() > nowMs + 15000) {
        alarms.push({
          id: 2000 + dayOffset * 10 + 1,
          triggerAt: morningAt.getTime(),
          title: `${t('app_name')} — ${t('azkar_morning')}`,
          body: t('notif_morning_azkar'),
          isPrayer: false,
        });
      }

      const eveningAt = new Date(targetDate);
      eveningAt.setHours(16, 45, 0, 0);
      if (eveningAt.getTime() > nowMs + 15000) {
        alarms.push({
          id: 2000 + dayOffset * 10 + 2,
          triggerAt: eveningAt.getTime(),
          title: `${t('app_name')} — ${t('azkar_evening')}`,
          body: t('notif_evening_azkar'),
          isPrayer: false,
        });
      }
    }

    // ─── Sunnah, Nafl & Khatmah Side-Edge Reminders (IDs 5000..5999) ───
    const nafl = computeNaflTimes(schedule.timings);

    if (sunnah.kahfFriday && isFriday) {
      const kahfAt = new Date(targetDate);
      kahfAt.setHours(9, 0, 0, 0);
      if (kahfAt.getTime() > nowMs + 15000) {
        alarms.push({
          id: 5000 + dayOffset * 10 + 1,
          triggerAt: kahfAt.getTime(),
          title: isAr ? 'ورد الجمعة • سورة الكهف' : 'Friday Wird • Surah Al-Kahf',
          body: isAr ? 'نور ما بين الجمعتين • اضغط لقراءة سورة الكهف' : 'Light between two Fridays • Tap to read Surah Al-Kahf',
          isPrayer: false,
          openRoute: '#/quran/18',
        });
      }
    }

    if (sunnah.fastingSunnah) {
      const tmrFast = getTomorrowFastingOccasion(targetDate);
      if (tmrFast) {
        const fastAt = new Date(targetDate);
        fastAt.setHours(20, 30, 0, 0);
        if (fastAt.getTime() > nowMs + 15000) {
          alarms.push({
            id: 5000 + dayOffset * 10 + 2,
            triggerAt: fastAt.getTime(),
            title: isAr ? `غداً ${tmrFast.ar}` : `Tomorrow: ${tmrFast.en}`,
            body: isAr ? 'لا تنسَ نية الصيام والسحور' : "Don't forget your fasting intention & Suhoor",
            isPrayer: false,
          });
        }
      }
    }

    if (sunnah.duhaReminder && nafl?.duhaStart) {
      const [dh, dm] = nafl.duhaStart.split(':').map(Number);
      const duhaAt = new Date(targetDate);
      duhaAt.setHours(dh, dm, 0, 0);
      if (duhaAt.getTime() > nowMs + 15000) {
        alarms.push({
          id: 5000 + dayOffset * 10 + 3,
          triggerAt: duhaAt.getTime(),
          title: isAr ? 'حان وقت صلاة الضحى' : 'Duha Prayer Time',
          body: isAr ? 'صلاة الأوابين • ركعتان صدقة عن كل مفصل' : 'Prayer of the penitent • Two rakahs of charity',
          isPrayer: false,
        });
      }
    }

    if (sunnah.qiyamReminder && nafl?.lastThirdStart) {
      const [qh, qm] = nafl.lastThirdStart.split(':').map(Number);
      const qiyamAt = new Date(targetDate);
      qiyamAt.setHours(qh, qm, 0, 0);
      // If lastThirdStart is after midnight (e.g. 02:15), it belongs to the night following Maghrib
      if (qh < 12) qiyamAt.setDate(qiyamAt.getDate() + 1);
      if (qiyamAt.getTime() > nowMs + 15000) {
        alarms.push({
          id: 5000 + dayOffset * 10 + 4,
          triggerAt: qiyamAt.getTime(),
          title: isAr ? 'الثلث الأخير من الليل' : 'Last Third of the Night',
          body: isAr ? 'وقت قيام الليل والدعاء المستجاب' : 'Time for Qiyam al-Layl & answered supplication',
          isPrayer: false,
        });
      }
    }

    if (khatmah?.reminderEnabled && khatmah.reminderTime) {
      const [kh, km] = khatmah.reminderTime.split(':').map(Number);
      const khAt = new Date(targetDate);
      khAt.setHours(Number.isFinite(kh) ? kh : 21, Number.isFinite(km) ? km : 0, 0, 0);
      if (khAt.getTime() > nowMs + 15000) {
        alarms.push({
          id: 5000 + dayOffset * 10 + 5,
          triggerAt: khAt.getTime(),
          title: isAr ? 'ورد الختمة اليومي' : 'Daily Khatmah Wird',
          body: isAr ? 'اضغط لمتابعة وردك اليومي من القرآن الكريم' : 'Tap to continue your daily Quran reading goal',
          isPrayer: false,
          openRoute: '#/quran',
        });
      }
    }
  }

  try {
    if (Capacitor.Plugins.DeenSystem.setAdhanVoice) {
      await Capacitor.Plugins.DeenSystem.setAdhanVoice({ adhanId: getAdhanVoice() });
    }
    const res = await Capacitor.Plugins.DeenSystem.scheduleNotifications({
      alarms,
      mainEnabled,
      mutedPrayers: getMutedPrayers(),
    });
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function getApproxLocationByIP() {
  const endpoints = [
    async () => {
      const data = await fetchJsonWithTimeout('https://get.geojs.io/v1/ip/geo.json', 4000);
      const lat = parseFloat(data?.latitude);
      const lng = parseFloat(data?.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return { lat, lng, city: data?.city || '', country: data?.country || '', source: 'ip' };
      }
      return null;
    },
    async () => {
      const data = await fetchJsonWithTimeout('https://ipwho.is/', 4000);
      const lat = parseFloat(data?.latitude);
      const lng = parseFloat(data?.longitude);
      if (data?.success !== false && Number.isFinite(lat) && Number.isFinite(lng)) {
        return { lat, lng, city: data?.city || '', country: data?.country || '', source: 'ip' };
      }
      return null;
    },
  ];
  for (const fn of endpoints) {
    try {
      const res = await fn();
      if (res) return res;
    } catch {
      // Try next IP geolocation provider
    }
  }
  return null;
}

export function getSavedLocationLabel(lang = 'ar') {
  const manual = getManualCity();
  if (manual) {
    return lang === 'ar' ? (manual.nameAr || manual.nameEn) : (manual.nameEn || manual.nameAr);
  }
  const cached = load('last-location', null);
  if (cached) {
    if (lang === 'ar' && cached.city) return cached.city;
    if (lang !== 'ar' && (cached.cityEn || cached.city)) return cached.cityEn || cached.city;
    if (typeof cached.lat === 'number' && typeof cached.lng === 'number') {
      const nearest = findNearestKnownCity(cached.lat, cached.lng, 55);
      if (nearest) return lang === 'ar' ? nearest.nameAr : nearest.nameEn;
    }
  }
  return '';
}

async function getNativeLastLocation() {
  if (!Capacitor.isNativePlatform() || !Capacitor?.Plugins?.DeenSystem?.getNativeLastLocation) {
    return null;
  }
  try {
    const res = await Capacitor.Plugins.DeenSystem.getNativeLastLocation();
    if (res?.found && Number.isFinite(res.lat) && Number.isFinite(res.lng)) {
      return res;
    }
  } catch {
    // Ignore
  }
  return null;
}

/**
 * Retrieve GPS coordinates using Capacitor Geolocation on native Android,
 * with manual city, cached fast-path, native Android last-known fused/network fix,
 * IP geolocation fallback ONLY if device location is off/unavailable, and Web API fallback.
 */
export async function getUserLocation(forceRefresh = false) {
  if (forceRefresh) {
    clearManualCity();
  } else {
    const manual = getManualCity();
    if (manual) {
      return { lat: manual.lat, lng: manual.lng, city: manual.nameAr, cityEn: manual.nameEn, source: 'manual' };
    }
    const cached = getCachedLocation();
    if (cached) return cached;
  }

  let coords = null;
  let nativeCityAr = '';
  let nativeCityEn = '';

  try {
    if (Capacitor.isNativePlatform()) {
      const perms = await Geolocation.checkPermissions();
      if (perms.location !== 'granted' && perms.coarseLocation !== 'granted') {
        const req = await Geolocation.requestPermissions();
        if (req.location !== 'granted' && req.coarseLocation !== 'granted') {
          throw new Error('Location permission denied');
        }
      }
      const locStatus = await checkAlarmReliability();
      if (locStatus && locStatus.locationEnabled === false) {
        throw new Error('Location services disabled');
      }
      try {
        // Fast fused network/Wi-Fi location works indoors in <1s without GPS satellite timeout
        const pos = await Geolocation.getCurrentPosition({
          enableHighAccuracy: false,
          timeout: 7500,
          maximumAge: forceRefresh ? 10000 : 120000,
        });
        coords = { lat: pos.coords.latitude, lng: pos.coords.longitude, source: 'gps' };
      } catch {
        try {
          const pos = await Geolocation.getCurrentPosition({
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: forceRefresh ? 10000 : 120000,
          });
          coords = { lat: pos.coords.latitude, lng: pos.coords.longitude, source: 'gps' };
        } catch {
          // Fallback to Android's native fused/network last-known fix if live GPS fix timed out
          const nativeLoc = await getNativeLastLocation();
          if (nativeLoc) {
            coords = { lat: nativeLoc.lat, lng: nativeLoc.lng, source: 'gps' };
            nativeCityAr = nativeLoc.cityAr || '';
            nativeCityEn = nativeLoc.cityEn || '';
          } else {
            throw new Error('GPS unavailable');
          }
        }
      }
    } else {
      coords = await new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
          reject(new Error('Geolocation not supported'));
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, source: 'gps' }),
          (err) => reject(err),
          { enableHighAccuracy: true, timeout: 8000, maximumAge: forceRefresh ? 60000 : 300000 }
        );
      });
    }
  } catch {
    // Location Services off or GPS unavailable -> fallback to approximate IP city geolocation!
    const ipLoc = await getApproxLocationByIP();
    if (ipLoc) {
      coords = ipLoc;
    } else {
      throw new Error('Location unavailable');
    }
  }

  // Resolve clean Arabic & English city label for the coordinates
  const nearest = findNearestKnownCity(coords.lat, coords.lng, 55);
  if (nearest) {
    coords.city = nearest.nameAr;
    coords.cityEn = nearest.nameEn;
  } else if (nativeCityAr || nativeCityEn) {
    coords.city = nativeCityAr || nativeCityEn;
    coords.cityEn = nativeCityEn || nativeCityAr;
  } else if (coords.source === 'gps') {
    const nativeLoc = await getNativeLastLocation();
    if (nativeLoc) {
      coords.city = nativeLoc.cityAr || nativeLoc.cityEn || '';
      coords.cityEn = nativeLoc.cityEn || nativeLoc.cityAr || '';
    }
  }

  if (coords.source === 'ip') {
    const prevSaved = load('last-location', null);
    if (prevSaved && prevSaved.source === 'gps' && typeof prevSaved.lat === 'number' && typeof prevSaved.lng === 'number') {
      return prevSaved;
    }
  }

  save('last-location', {
    ...coords,
    timezone: getCurrentTimezone(),
    timestamp: Date.now(),
  });
  syncWidgetPrayerTimes(coords, null);
  return coords;
}

let startupLocationPromise = null;

/**
 * Called right after app startup:
 * 1. Prompts for Location permission immediately if not granted yet
 * 2. Detects travel automatically (timezone change, >30 min elapsed, or >5 km moved)
 * 3. Fetches the new country's official calculation method & updates Home, Widget, and 7-day Adhan alarms
 */
export function initStartupLocationAndAdhanSync(forceRefresh = false) {
  if (forceRefresh) {
    startupLocationPromise = null;
  }
  if (startupLocationPromise) return startupLocationPromise;
  startupLocationPromise = (async () => {
    try {
      const prevRaw = load('last-location', null);
      const prev = getLastKnownLocation();
      const shouldForce = Boolean(forceRefresh || !prev || prevRaw?.source === 'ip');
      const coords = await getUserLocation(shouldForce);
      const movedFar = prev ? approxDistanceKm(prev.lat, prev.lng, coords.lat, coords.lng) > 5 : true;
      const prayerData = await getPrayerTimes(coords.lat, coords.lng, null, movedFar || shouldForce);
      if (prayerData?.timings) {
        syncWidgetPrayerTimes(coords, prayerData.timings);
        window.dispatchEvent(
          new CustomEvent('deen-location-updated', { detail: { coords, prayerData } })
        );
      }
      await syncPrayerNotificationsIfEnabled(coords);
    } catch {
      // Allow future retries if startup sync failed
      startupLocationPromise = null;
      await syncPrayerNotificationsIfEnabled();
    }
  })();
  return startupLocationPromise;
}

/**
 * Determine which prayer is coming up next (null-safe).
 */
export function getNextPrayer(timings) {
  const prayers = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
  if (!timings) {
    return { name: 'Fajr', time: '--:--', tomorrow: false };
  }

  const now = new Date();
  const nowSeconds = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  let maghribSeconds = -1;

  for (const prayer of prayers) {
    const raw = timings[prayer];
    if (typeof raw !== 'string') continue;
    const timeStr = raw.replace(/\s*\(.*\)/, '').trim();
    const [h, m] = timeStr.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) continue;

    let prayerSec = h * 3600 + m * 60;
    if (prayer === 'Maghrib') maghribSeconds = prayerSec;
    // Post-midnight Isha (e.g. 00:15) occurs after Maghrib on the next calendar morning
    if (prayer === 'Isha' && maghribSeconds >= 0 && prayerSec < maghribSeconds && h < 12) {
      prayerSec += 86400;
    }

    if (prayerSec > nowSeconds) {
      return { name: prayer, time: timeStr, tomorrow: false };
    }
  }

  const fajrRaw = typeof timings.Fajr === 'string' ? timings.Fajr : '05:00';
  return {
    name: 'Fajr',
    time: fajrRaw.replace(/\s*\(.*\)/, '').trim(),
    tomorrow: true,
  };
}

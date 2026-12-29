/**
 * دين (Deen) — Open Tasbeeh & Daily Dhikr Calendar API
 * Bridges to native Android TasbeehPlugin when running in Capacitor,
 * with a clean localStorage fallback for browser/PWA preview.
 */

import { Capacitor } from '@capacitor/core';

const WEB_STORAGE_KEY = 'deen-tasbeeh-web-state';

const BUILTIN_DHIKRS = [
  { id: 'istighfar', labelAr: 'أستغفر الله', labelEn: 'Astaghfirullah', shortAr: 'أستغفر الله', isCustom: false },
  { id: 'tasbeeh', labelAr: 'سبحان الله', labelEn: 'SubhanAllah', shortAr: 'سبحان الله', isCustom: false },
  { id: 'tahmid', labelAr: 'الحمد لله', labelEn: 'Alhamdulillah', shortAr: 'الحمد لله', isCustom: false },
  { id: 'takbir', labelAr: 'الله أكبر', labelEn: 'Allahu Akbar', shortAr: 'الله أكبر', isCustom: false },
  { id: 'tahlil', labelAr: 'لا إله إلا الله', labelEn: 'La ilaha illa Allah', shortAr: 'لا إله إلا الله', isCustom: false },
  { id: 'subhan_wabihamdih', labelAr: 'سبحان الله وبحمده', labelEn: 'SubhanAllahi wa bihamdih', shortAr: 'سبحان الله وبحمده', isCustom: false },
  { id: 'salawat', labelAr: 'اللهم صلِّ على محمد', labelEn: 'Salawat upon the Prophet', shortAr: 'الصلاة على النبي', isCustom: false },
  { id: 'hawqala', labelAr: 'لا حول ولا قوة إلا بالله', labelEn: 'La hawla wa la quwwata illa billah', shortAr: 'الحوقلة', isCustom: false },
];

export function isNativeTasbeehAvailable() {
  return Boolean(Capacitor.isNativePlatform() && Capacitor?.Plugins?.Tasbeeh);
}

function getTodayKeyLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function loadWebRaw() {
  try {
    const raw = localStorage.getItem(WEB_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        active: Boolean(parsed.active),
        selectedDhikrId: parsed.selectedDhikrId || 'istighfar',
        customDhikrs: Array.isArray(parsed.customDhikrs) ? parsed.customDhikrs : [],
        history: parsed.history && typeof parsed.history === 'object' ? parsed.history : {},
        labelsArchive: parsed.labelsArchive && typeof parsed.labelsArchive === 'object' ? parsed.labelsArchive : {},
        overlayStyle: parsed.overlayStyle || 'edge_notch',
        overlayOpacity: typeof parsed.overlayOpacity === 'number' ? parsed.overlayOpacity : 1,
        overlayColor: parsed.overlayColor || '#000000',
      };
    }
  } catch {
    // Ignore storage error
  }
  return {
    active: false,
    selectedDhikrId: 'istighfar',
    customDhikrs: [],
    history: {},
    labelsArchive: {},
    overlayStyle: 'edge_notch',
    overlayOpacity: 1,
    overlayColor: '#000000',
  };
}

function saveWebRaw(raw) {
  try {
    localStorage.setItem(WEB_STORAGE_KEY, JSON.stringify(raw));
  } catch {
    // Ignore storage error
  }
  window.dispatchEvent(new CustomEvent('tasbeeh-web-change'));
}

function buildWebState() {
  const raw = loadWebRaw();
  const todayKey = getTodayKeyLocal();
  const todayObj = raw.history[todayKey] || {};
  const allDhikrs = [...BUILTIN_DHIKRS, ...raw.customDhikrs];
  const selected = allDhikrs.find((d) => d.id === raw.selectedDhikrId) || allDhikrs[0];
  const todayTotal = Object.values(todayObj).reduce((acc, val) => acc + Math.max(0, Number(val) || 0), 0);

  return {
    active: raw.active,
    todayKey,
    selectedDhikrId: selected.id,
    selectedLabelAr: selected.labelAr,
    selectedLabelEn: selected.labelEn,
    todayCount: Math.max(0, Number(todayObj[selected.id]) || 0),
    todayTotal,
    dhikrs: allDhikrs.map((d) => ({
      ...d,
      todayCount: Math.max(0, Number(todayObj[d.id]) || 0),
    })),
    history: raw.history,
    labelsArchive: raw.labelsArchive,
    overlayGranted: false,
    accessibilityGranted: false,
    notificationsGranted: false,
    overlayStyle: raw.overlayStyle || 'edge_notch',
    overlayOpacity: typeof raw.overlayOpacity === 'number' ? raw.overlayOpacity : 1,
    overlayColor: raw.overlayColor || '#000000',
  };
}

export function getBuiltinDhikrs() {
  return BUILTIN_DHIKRS;
}

export async function getTasbeehState() {
  if (isNativeTasbeehAvailable()) {
    return Capacitor.Plugins.Tasbeeh.getState();
  }
  return buildWebState();
}

export async function startTasbeehMode() {
  if (isNativeTasbeehAvailable()) {
    return Capacitor.Plugins.Tasbeeh.startMode();
  }
  const raw = loadWebRaw();
  raw.active = true;
  saveWebRaw(raw);
  return buildWebState();
}

export async function stopTasbeehMode() {
  if (isNativeTasbeehAvailable()) {
    return Capacitor.Plugins.Tasbeeh.stopMode();
  }
  const raw = loadWebRaw();
  raw.active = false;
  saveWebRaw(raw);
  return buildWebState();
}

export async function toggleTasbeehMode() {
  if (isNativeTasbeehAvailable()) {
    return Capacitor.Plugins.Tasbeeh.toggleMode();
  }
  const raw = loadWebRaw();
  raw.active = !raw.active;
  saveWebRaw(raw);
  return buildWebState();
}

export async function selectTasbeehDhikr(dhikrId) {
  if (isNativeTasbeehAvailable()) {
    return Capacitor.Plugins.Tasbeeh.selectDhikr({ dhikrId });
  }
  const raw = loadWebRaw();
  raw.selectedDhikrId = dhikrId;
  saveWebRaw(raw);
  return buildWebState();
}

export async function addCustomDhikr(label) {
  const clean = String(label || '').trim().replace(/\s+/g, ' ');
  if (!clean) return getTasbeehState();
  if (isNativeTasbeehAvailable()) {
    return Capacitor.Plugins.Tasbeeh.addCustomDhikr({ label: clean });
  }
  const raw = loadWebRaw();
  const norm = clean.toLowerCase();
  const existing = [...BUILTIN_DHIKRS, ...raw.customDhikrs].find(
    (d) => d.labelAr.trim().toLowerCase() === norm || d.labelEn.trim().toLowerCase() === norm
  );
  if (existing) {
    raw.selectedDhikrId = existing.id;
    saveWebRaw(raw);
    return buildWebState();
  }
  const id = `custom_${Date.now()}`;
  const shortAr = clean.length > 16 ? `${clean.slice(0, 15)}…` : clean;
  raw.customDhikrs.push({ id, labelAr: clean, labelEn: clean, shortAr, isCustom: true });
  raw.labelsArchive[id] = { labelAr: clean, labelEn: clean };
  raw.selectedDhikrId = id;
  saveWebRaw(raw);
  return buildWebState();
}

export async function removeCustomDhikr(dhikrId) {
  if (isNativeTasbeehAvailable()) {
    return Capacitor.Plugins.Tasbeeh.removeCustomDhikr({ dhikrId });
  }
  const raw = loadWebRaw();
  raw.customDhikrs = raw.customDhikrs.filter((d) => d.id !== dhikrId);
  if (raw.selectedDhikrId === dhikrId) raw.selectedDhikrId = 'istighfar';
  saveWebRaw(raw);
  return buildWebState();
}

export async function incrementTasbeehManual() {
  if (isNativeTasbeehAvailable()) {
    return Capacitor.Plugins.Tasbeeh.incrementManual();
  }
  const raw = loadWebRaw();
  const todayKey = getTodayKeyLocal();
  if (!raw.history[todayKey]) raw.history[todayKey] = {};
  const id = raw.selectedDhikrId || 'istighfar';
  const next = Math.max(0, Number(raw.history[todayKey][id]) || 0) + 1;
  raw.history[todayKey][id] = next;
  saveWebRaw(raw);
  return buildWebState();
}

export async function resetTodayTasbeehDhikr(dhikrId) {
  if (isNativeTasbeehAvailable()) {
    return Capacitor.Plugins.Tasbeeh.resetTodayDhikr({ dhikrId });
  }
  const raw = loadWebRaw();
  const todayKey = getTodayKeyLocal();
  if (raw.history[todayKey]) {
    delete raw.history[todayKey][dhikrId];
    if (Object.keys(raw.history[todayKey]).length === 0) {
      delete raw.history[todayKey];
    }
  }
  saveWebRaw(raw);
  return buildWebState();
}

export async function openOverlaySettings() {
  if (isNativeTasbeehAvailable()) {
    return Capacitor.Plugins.Tasbeeh.openOverlaySettings();
  }
  return { success: false };
}

export async function openAccessibilitySettings() {
  if (isNativeTasbeehAvailable()) {
    return Capacitor.Plugins.Tasbeeh.openAccessibilitySettings();
  }
  return { success: false };
}

export async function requestTasbeehNotifications() {
  if (isNativeTasbeehAvailable()) {
    return Capacitor.Plugins.Tasbeeh.requestNotificationPermission();
  }
  return buildWebState();
}

export async function requestPinTasbeehWidget() {
  if (isNativeTasbeehAvailable()) {
    return Capacitor.Plugins.Tasbeeh.requestPinWidget();
  }
  return { supported: false };
}

export async function setTasbeehOverlayAppearance({ style, opacity, color } = {}) {
  const payload = {};
  if (style !== undefined) payload.style = style;
  if (opacity !== undefined) payload.opacity = Number(opacity);
  if (color !== undefined) payload.color = color;

  if (isNativeTasbeehAvailable()) {
    return Capacitor.Plugins.Tasbeeh.setOverlayAppearance(payload);
  }
  const raw = loadWebRaw();
  if (payload.style !== undefined) raw.overlayStyle = payload.style;
  if (payload.opacity !== undefined) raw.overlayOpacity = Math.max(0.25, Math.min(1, payload.opacity));
  if (payload.color !== undefined) raw.overlayColor = payload.color;
  saveWebRaw(raw);
  return buildWebState();
}

export async function subscribeTasbeehChanges(callback) {
  let handle = null;
  if (isNativeTasbeehAvailable() && Capacitor.Plugins.Tasbeeh.addListener) {
    try {
      handle = await Capacitor.Plugins.Tasbeeh.addListener('tasbeehStateChanged', (payload) => {
        callback(payload);
      });
    } catch {
      handle = null;
    }
  }

  const webHandler = () => {
    callback(buildWebState());
  };
  window.addEventListener('tasbeeh-web-change', webHandler);

  return () => {
    window.removeEventListener('tasbeeh-web-change', webHandler);
    if (handle && typeof handle.remove === 'function') {
      try {
        handle.remove();
      } catch {
        // Ignore cleanup failure
      }
    }
  };
}

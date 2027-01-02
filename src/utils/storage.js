/**
 * Storage Utility
 * Namespaced localStorage wrapper with JSON serialization.
 * All keys are prefixed with 'deen-' to avoid collisions.
 */

const PREFIX = 'deen-';
const memCache = new Map();

export function save(key, value) {
  if (value === undefined) {
    remove(key);
    return;
  }
  const prevCached = memCache.has(key) ? memCache.get(key) : undefined;
  memCache.set(key, value);
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch (e) {
    if (prevCached === undefined) memCache.delete(key);
    else memCache.set(key, prevCached);
    console.warn('Storage save failed:', e);
  }
}

export function load(key, defaultValue = null) {
  if (memCache.has(key)) {
    const cached = memCache.get(key);
    return cached !== undefined ? cached : defaultValue;
  }
  try {
    const item = localStorage.getItem(PREFIX + key);
    if (item === null) {
      memCache.set(key, undefined);
      return defaultValue;
    }
    const parsed = JSON.parse(item);
    memCache.set(key, parsed);
    return parsed;
  } catch {
    return defaultValue;
  }
}

export function remove(key) {
  memCache.set(key, undefined);
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    // Ignore
  }
}

export function saveLastRead(
  surahNumber,
  surahName,
  ayahNumber = null,
  ayahText = null,
  pageNumber = null,
  isManual = false
) {
  save('last-read', {
    surahNumber,
    surahName,
    ayahNumber,
    ayahText,
    pageNumber,
    isManual: Boolean(isManual),
    timestamp: Date.now(),
  });
  if (Number.isFinite(pageNumber) && pageNumber >= 1 && pageNumber <= 604) {
    advanceKhatmahPage(pageNumber);
  }
}

export function getLastRead() {
  return load('last-read', null);
}

function syncBookmarksToNativeWidget(bookmarks) {
  try {
    window.Capacitor?.Plugins?.DeenSystem?.syncWidgetBookmarks?.({
      bookmarks: Array.isArray(bookmarks) ? bookmarks : [],
    })?.catch?.(() => {});
  } catch {
    // Ignore on web
  }
}

export function addBookmark(surahNumber, surahName, ayahNumber, ayahText, pageNumber = null) {
  const bookmarks = load('bookmarks', []).filter(
    (b) => !(b.surahNumber === surahNumber && b.ayahNumber === ayahNumber)
  );
  bookmarks.unshift({
    surahNumber,
    surahName,
    ayahNumber,
    ayahText,
    pageNumber,
    timestamp: Date.now(),
  });
  save('bookmarks', bookmarks);
  syncBookmarksToNativeWidget(bookmarks);
  return bookmarks;
}

export function isBookmarked(surahNumber, ayahNumber) {
  const bookmarks = load('bookmarks', []);
  return bookmarks.some((b) => b.surahNumber === surahNumber && b.ayahNumber === ayahNumber);
}

export function getBookmarks() {
  const list = load('bookmarks', []);
  return Array.isArray(list) ? [...list].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)) : [];
}

export function removeBookmark(surahNumber, ayahNumber) {
  const bookmarks = load('bookmarks', []).filter(
    (b) => !(b.surahNumber === surahNumber && b.ayahNumber === ayahNumber)
  );
  save('bookmarks', bookmarks);
  syncBookmarksToNativeWidget(bookmarks);
  return bookmarks;
}

export function setReciter(reciterId) {
  save('reciter', reciterId);
}

export function getReciter() {
  const saved = load('reciter', 'ar.alafasy');
  // Migrate removed duplicate '-2' reciter IDs cleanly
  if (typeof saved === 'string' && saved.endsWith('-2')) {
    const cleaned = saved.slice(0, -2);
    save('reciter', cleaned);
    return cleaned;
  }
  return saved || 'ar.alafasy';
}

function hashPinSync(pin) {
  const salted = `deen-lock-v2:${String(pin)}:786`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < salted.length; i++) {
    const ch = salted.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function saveParentalLock(pin, surahNumber, ayahIndex = 0, pageNum = null) {
  const validSurah = parseInt(surahNumber, 10);
  if (!pin || !/^\d{4}$/.test(String(pin)) || !Number.isFinite(validSurah) || validSurah < 1 || validSurah > 114) {
    console.warn('Invalid parental lock data ignored');
    return;
  }
  const validPage = pageNum ? Math.min(604, Math.max(1, parseInt(pageNum, 10) || 1)) : null;
  save('parental-lock', {
    pinHash: hashPinSync(pin),
    surahNumber: validSurah,
    ayahIndex: Math.max(0, parseInt(ayahIndex, 10) || 0),
    pageNum: validPage,
  });
}

export function updateParentalLockProgress(ayahIndex, pageNum = null) {
  const current = load('parental-lock', null);
  if (!current) return;
  current.ayahIndex = Math.max(0, parseInt(ayahIndex, 10) || 0);
  if (pageNum) {
    current.pageNum = Math.min(604, Math.max(1, parseInt(pageNum, 10) || 1));
  }
  save('parental-lock', current);
}

export function verifyParentalPin(inputPin) {
  if (!inputPin || String(inputPin).length !== 4) return false;
  const data = load('parental-lock', null);
  if (!data) return false;
  if (typeof data.pinHash === 'string') {
    return data.pinHash === hashPinSync(inputPin);
  }
  if (typeof data.pin === 'string') {
    return data.pin === String(inputPin);
  }
  return false;
}

export function getParentalLock() {
  const data = load('parental-lock', null);
  if (!data) return null;
  const surahNum = parseInt(data.surahNumber, 10);
  // Migrate legacy plaintext pin to hashed format automatically
  if (typeof data.pin === 'string' && data.pin.length === 4 && !data.pinHash) {
    data.pinHash = hashPinSync(data.pin);
    delete data.pin;
    save('parental-lock', data);
  }
  if (
    typeof data.pinHash !== 'string' ||
    !Number.isFinite(surahNum) ||
    surahNum < 1 ||
    surahNum > 114
  ) {
    clearParentalLock();
    return null;
  }
  return {
    pinHash: data.pinHash,
    surahNumber: surahNum,
    ayahIndex: Math.max(0, parseInt(data.ayahIndex, 10) || 0),
    pageNum: data.pageNum ? Math.min(604, Math.max(1, parseInt(data.pageNum, 10) || 1)) : null,
  };
}

export function clearParentalLock() {
  remove('parental-lock');
}

export function isFullQuranDownloaded() {
  return Boolean(load('quran-offline-complete', false));
}

export function setFullQuranDownloaded(done) {
  save('quran-offline-complete', Boolean(done));
}

export function getPrayerNotificationsEnabled() {
  return Boolean(load('prayer-notifications-enabled', true));
}

export function setPrayerNotificationsEnabled(enabled) {
  save('prayer-notifications-enabled', Boolean(enabled));
}

export function getAdhanVoice() {
  try {
    if (!localStorage.getItem('deen_adhan_default_v2')) {
      localStorage.setItem('deen_adhan_default_v2', '1');
      save('adhan-voice', 'adhan_islam_sobhi');
      return 'adhan_islam_sobhi';
    }
  } catch {}
  return load('adhan-voice', 'adhan_islam_sobhi') || 'adhan_islam_sobhi';
}

export function setAdhanVoice(adhanId) {
  try {
    localStorage.setItem('deen_adhan_default_v2', '1');
  } catch {}
  save('adhan-voice', adhanId || 'adhan_islam_sobhi');
}

// ─── Azkar Daily Progress Persistence ─────────────────────────

function getTodayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function getAzkarProgress(categoryId) {
  const stored = load(`azkar-progress-${categoryId}`, null);
  if (!stored || stored.date !== getTodayKey()) {
    return {};
  }
  return stored.counts || {};
}

export function saveAzkarProgress(categoryId, counts) {
  save(`azkar-progress-${categoryId}`, {
    date: getTodayKey(),
    counts,
  });
}

export function resetAzkarProgress(categoryId) {
  remove(`azkar-progress-${categoryId}`);
}

// ─── Khatmah Plan & Daily Wird ─────────────────────────────────

export function getKhatmahPlan() {
  const plan = load('khatmah-plan', null);
  if (!plan || !plan.active) return null;
  return {
    active: true,
    totalDays: Math.max(1, Math.min(365, parseInt(plan.totalDays, 10) || 30)),
    startDate: plan.startDate || getTodayKey(),
    currentPage: Math.max(1, Math.min(604, parseInt(plan.currentPage, 10) || 1)),
    pagesCompleted: Math.max(0, Math.min(604, parseInt(plan.pagesCompleted, 10) || 0)),
    reminderEnabled: Boolean(plan.reminderEnabled),
    reminderTime: typeof plan.reminderTime === 'string' && /^\d{2}:\d{2}$/.test(plan.reminderTime)
      ? plan.reminderTime
      : '21:00',
  };
}

export function saveKhatmahPlan({ totalDays = 30, currentPage = 1, reminderEnabled = false, reminderTime = '21:00', keepStart = false } = {}) {
  const existing = getKhatmahPlan();
  const safePage = Math.max(1, Math.min(604, parseInt(currentPage, 10) || 1));
  const safeDays = Math.max(1, Math.min(365, parseInt(totalDays, 10) || 30));
  const completedAll = keepStart && existing && existing.pagesCompleted >= 604 && safePage === 604;
  const plan = {
    active: true,
    totalDays: safeDays,
    startDate: keepStart && existing?.startDate ? existing.startDate : getTodayKey(),
    currentPage: safePage,
    pagesCompleted: completedAll ? 604 : Math.max(0, safePage - 1),
    reminderEnabled: Boolean(reminderEnabled),
    reminderTime: /^\d{2}:\d{2}$/.test(String(reminderTime)) ? String(reminderTime) : '21:00',
  };
  save('khatmah-plan', plan);
  return plan;
}

export function clearKhatmahPlan() {
  remove('khatmah-plan');
}

export function advanceKhatmahPage(pageNumber) {
  const plan = getKhatmahPlan();
  if (!plan) return;
  const p = Math.max(1, Math.min(604, parseInt(pageNumber, 10) || 1));
  // Only auto-advance on sequential reading (prevent jumping to Friday Al-Kahf or search results from corrupting Khatmah!)
  if (p > plan.currentPage && p <= plan.currentPage + 5) {
    plan.currentPage = p;
    plan.pagesCompleted = p === 604 ? 604 : Math.max(plan.pagesCompleted, p - 1);
    save('khatmah-plan', plan);
  }
}

export function getKhatmahDayRange(dayNumber, totalDays) {
  const safeTotal = Math.max(1, Math.min(365, parseInt(totalDays, 10) || 30));
  const safeDay = Math.max(1, Math.min(safeTotal, parseInt(dayNumber, 10) || 1));
  const startPage = Math.min(604, Math.floor(((safeDay - 1) * 604) / safeTotal) + 1);
  const endPage = safeDay === safeTotal ? 604 : Math.min(604, Math.max(startPage, Math.floor((safeDay * 604) / safeTotal)));
  return { startPage, endPage };
}

export function getKhatmahTodaySummary(plan = getKhatmahPlan()) {
  if (!plan) return null;
  const pagesPerDay = Math.max(1, Math.round(604 / plan.totalDays));
  const [sy, sm, sd] = (plan.startDate || getTodayKey()).split('-').map(Number);
  const startMs = Date.UTC(sy || 2026, (sm || 1) - 1, sd || 1);
  const now = new Date();
  const todayMs = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const rawDay = Math.max(1, Math.floor((todayMs - startMs) / 86400000) + 1);
  const dayNumber = Math.min(plan.totalDays, rawDay);
  const { startPage: targetStartPage, endPage: targetEndPage } = getKhatmahDayRange(dayNumber, plan.totalDays);
  const remainingToday = Math.max(0, targetEndPage - plan.pagesCompleted);
  const pct = Math.min(100, Math.round((plan.pagesCompleted / 604) * 100));
  return {
    pagesPerDay,
    dayNumber,
    totalDays: plan.totalDays,
    targetStartPage,
    targetEndPage,
    currentPage: plan.currentPage,
    pagesCompleted: plan.pagesCompleted,
    remainingToday,
    pct,
    todayDone: remainingToday === 0,
    khatmahDone: plan.pagesCompleted >= 604,
  };
}

// ─── Daily 5-Prayer Tracker ────────────────────────────────────

export const OBLIGATORY_PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

export function getPrayerLogAll() {
  const all = load('prayer-tracker-log', null);
  return all && typeof all === 'object' ? all : {};
}

export function getPrayerLogForDate(dateKey = getTodayKey()) {
  const all = getPrayerLogAll();
  const day = all[dateKey];
  return day && typeof day === 'object' ? day : {};
}

export function isPrayerLoggedToday(prayerName) {
  return Boolean(getPrayerLogForDate(getTodayKey())[prayerName]);
}

export function togglePrayerLogged(prayerName, dateKey = getTodayKey()) {
  if (!OBLIGATORY_PRAYERS.includes(prayerName)) return false;
  const all = { ...getPrayerLogAll() };
  const day = { ...(all[dateKey] || {}) };
  const next = !day[prayerName];
  if (next) day[prayerName] = true;
  else delete day[prayerName];
  all[dateKey] = day;
  const keys = Object.keys(all).sort();
  if (keys.length > 120) {
    for (const oldKey of keys.slice(0, keys.length - 120)) {
      delete all[oldKey];
    }
  }
  const now = Date.now();
  save('prayer-tracker-log', all);
  save('prayer-tracker-updated-at', now);
  pushPrayerLogToNative(all, now);
  return next;
}

export function pushPrayerLogToNative(logObj = getPrayerLogAll(), updatedAt = load('prayer-tracker-updated-at', 0)) {
  try {
    const plugin = window?.Capacitor?.Plugins?.DeenSystem;
    if (plugin?.syncPrayerLog) {
      plugin
        .syncPrayerLog({
          logJson: JSON.stringify(logObj || {}),
          updatedAt: Number(updatedAt) || Date.now(),
        })
        .catch(() => {});
    }
  } catch {}
}

/**
 * Conflict-free two-way sync between WebView localStorage and Android Home Screen Widget.
 * Returns true if local state was updated from Widget taps.
 */
export async function syncPrayerLogWithNative() {
  try {
    const plugin = window?.Capacitor?.Plugins?.DeenSystem;
    if (!plugin?.getPrayerLog) return false;
    const res = await plugin.getPrayerLog();
    const nativeTs = Number(res?.updatedAt) || 0;
    const localTs = Number(load('prayer-tracker-updated-at', 0)) || 0;
    if (nativeTs !== localTs && res?.logJson) {
      const parsed = JSON.parse(res.logJson);
      if (parsed && typeof parsed === 'object') {
        const local = getPrayerLogAll();
        const preferNative = nativeTs > localTs;
        const merged = { ...local };
        let changed = false;
        for (const [dateKey, dayVal] of Object.entries(parsed)) {
          if (!dayVal || typeof dayVal !== 'object') continue;
          const base = { ...(merged[dateKey] || {}) };
          for (const p of OBLIGATORY_PRAYERS) {
            if (preferNative) {
              if (dayVal[p]) {
                if (!base[p]) { base[p] = true; changed = true; }
              } else if (base[p] && Object.prototype.hasOwnProperty.call(dayVal, p) === false) {
                // Keep widget toggle-off if native explicitly updated this date
                delete base[p];
                changed = true;
              }
            } else if (dayVal[p] && !base[p]) {
              base[p] = true;
              changed = true;
            }
          }
          merged[dateKey] = base;
        }
        if (changed || preferNative) {
          const ts = Math.max(nativeTs, localTs);
          save('prayer-tracker-log', merged);
          save('prayer-tracker-updated-at', ts);
          if (!preferNative) pushPrayerLogToNative(merged, ts);
          return true;
        }
      }
    } else if (localTs > nativeTs) {
      pushPrayerLogToNative(getPrayerLogAll(), localTs);
    }
  } catch {}
  return false;
}

export function getPrayerRecentDays(days = 7) {
  const all = getPrayerLogAll();
  const out = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const dayObj = all[key] || {};
    let count = 0;
    for (const p of OBLIGATORY_PRAYERS) {
      if (dayObj[p]) count++;
    }
    out.push({ dateKey: key, date: d, count, isToday: i === 0 });
  }
  return out;
}

// ─── Sunnah & Nafl Reminder Toggles ────────────────────────────

export function getSunnahReminders() {
  const saved = load('sunnah-reminders', null);
  return {
    kahfFriday: saved?.kahfFriday !== undefined ? Boolean(saved.kahfFriday) : true,
    fastingSunnah: Boolean(saved?.fastingSunnah),
    duhaReminder: Boolean(saved?.duhaReminder),
    qiyamReminder: Boolean(saved?.qiyamReminder),
  };
}

export function setSunnahReminders(patch) {
  const merged = { ...getSunnahReminders(), ...(patch || {}) };
  save('sunnah-reminders', merged);
  return merged;
}

// ─── Personal Duas (أدعيتي الخاصة) ─────────────────────────────

export function getPersonalDuas() {
  const list = load('personal-duas', null);
  return Array.isArray(list) ? list : [];
}

export function addPersonalDua(text, count = 1, note = '') {
  const cleanText = String(text || '').trim();
  if (!cleanText) return getPersonalDuas();
  const cleanNote = String(note || '').trim();
  const safeCount = Math.max(1, Math.min(1000, parseInt(count, 10) || 1));
  const list = [
    {
      id: `dua-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: cleanText,
      count: safeCount,
      note: cleanNote,
      createdAt: Date.now(),
    },
    ...getPersonalDuas(),
  ];
  save('personal-duas', list);
  return list;
}

export function removePersonalDua(duaId) {
  const list = getPersonalDuas().filter((d) => d.id !== duaId);
  save('personal-duas', list);
  return list;
}

// ─── Prophets' Stories Progress ────────────────────────────────

export function getReadStories() {
  const list = load('stories-read', null);
  return Array.isArray(list) ? list : [];
}

export function isStoryRead(storyId) {
  return getReadStories().includes(storyId);
}

export function toggleStoryRead(storyId) {
  const current = getReadStories();
  const exists = current.includes(storyId);
  const next = exists ? current.filter((id) => id !== storyId) : [...current, storyId];
  save('stories-read', next);
  return !exists;
}

export function markStoryRead(storyId) {
  const current = getReadStories();
  if (!current.includes(storyId)) {
    save('stories-read', [...current, storyId]);
  }
}

export function getLastReadStory() {
  return load('stories-last', null);
}

export function saveLastReadStory(id, nameAr, titleAr) {
  save('stories-last', { id, nameAr, titleAr, timestamp: Date.now() });
}

// ─── Prayer Time Calibration & Iqamah Delay ────────────────────

export function getPrayerOffsetMinutes() {
  const raw = load('prayer-offset-min', 0);
  const num = parseInt(raw, 10);
  if (!Number.isFinite(num)) return 0;
  return Math.max(-15, Math.min(15, num));
}

export function setPrayerOffsetMinutes(minutes) {
  const num = parseInt(minutes, 10);
  const clamped = Number.isFinite(num) ? Math.max(-15, Math.min(15, num)) : 0;
  save('prayer-offset-min', clamped);
  return clamped;
}

export function getIqamahMode() {
  const mode = load('iqamah-mode', 'standard');
  return mode === 'fast' || mode === 'long' ? mode : 'standard';
}

export function setIqamahMode(mode) {
  const valid = mode === 'fast' || mode === 'long' ? mode : 'standard';
  save('iqamah-mode', valid);
  return valid;
}

export function getIqamahDelayForPrayer(prayerKey, mode = getIqamahMode()) {
  const custom = getPerPrayerIqamahMinutes(prayerKey);
  if (custom !== null) return custom;
  if (mode === 'fast') {
    if (prayerKey === 'Fajr') return 15;
    if (prayerKey === 'Maghrib') return 5;
    return 10;
  }
  if (mode === 'long') {
    if (prayerKey === 'Fajr') return 25;
    if (prayerKey === 'Maghrib') return 10;
    return 20;
  }
  if (prayerKey === 'Fajr') return 20;
  if (prayerKey === 'Maghrib') return 10;
  return 15;
}

export function getPerPrayerOffsets() {
  const raw = load('prayer-per-offsets', null);
  return raw && typeof raw === 'object' ? raw : {};
}

export function getPerPrayerOffset(prayerKey) {
  const val = parseInt(getPerPrayerOffsets()[prayerKey], 10);
  if (!Number.isFinite(val)) return 0;
  return Math.max(-60, Math.min(60, val));
}

export function setPerPrayerOffset(prayerKey, deltaMinutes) {
  const map = { ...getPerPrayerOffsets() };
  const val = parseInt(deltaMinutes, 10);
  const clamped = Number.isFinite(val) ? Math.max(-60, Math.min(60, val)) : 0;
  if (clamped === 0) {
    delete map[prayerKey];
  } else {
    map[prayerKey] = clamped;
  }
  save('prayer-per-offsets', map);
  return clamped;
}

export function getEffectivePrayerOffset(prayerKey) {
  return Math.max(-60, Math.min(60, getPrayerOffsetMinutes() + getPerPrayerOffset(prayerKey)));
}

export function getPerPrayerIqamah() {
  const raw = load('prayer-per-iqamah', null);
  return raw && typeof raw === 'object' ? raw : {};
}

export function getPerPrayerIqamahMinutes(prayerKey) {
  const val = parseInt(getPerPrayerIqamah()[prayerKey], 10);
  if (!Number.isFinite(val) || val <= 0) return null;
  return Math.max(1, Math.min(60, val));
}

export function setPerPrayerIqamah(prayerKey, minutes) {
  const map = { ...getPerPrayerIqamah() };
  const val = minutes === null || minutes === undefined ? 0 : parseInt(minutes, 10);
  if (!Number.isFinite(val) || val <= 0) {
    delete map[prayerKey];
    save('prayer-per-iqamah', map);
    return null;
  }
  const clamped = Math.max(1, Math.min(60, val));
  map[prayerKey] = clamped;
  save('prayer-per-iqamah', map);
  return clamped;
}

export function getManualCity() {
  const raw = load('prayer-manual-city', null);
  if (raw && typeof raw.lat === 'number' && typeof raw.lng === 'number') {
    return raw;
  }
  return null;
}

export function setManualCity(cityObj) {
  if (!cityObj || typeof cityObj.lat !== 'number' || typeof cityObj.lng !== 'number') return null;
  save('prayer-manual-city', cityObj);
  return cityObj;
}

export function clearManualCity() {
  save('prayer-manual-city', null);
}

// ─── Quran Search History ───────────────────────────────────────
const QURAN_SEARCH_HISTORY_KEY = 'quran-search-history';
const MAX_SEARCH_HISTORY = 15;

export function getQuranSearchHistory() {
  const list = load(QURAN_SEARCH_HISTORY_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function addQuranSearchHistory(entry) {
  if (!entry) return getQuranSearchHistory();
  const type = entry.type === 'ayah' ? 'ayah' : 'query';
  const query = String(entry.query || '').trim();
  const id = type === 'ayah'
    ? `ayah:${Number(entry.surah)}:${Number(entry.ayah)}`
    : `q:${query.toLowerCase()}`;
  if (type === 'query' && query.length < 2) return getQuranSearchHistory();

  const list = getQuranSearchHistory().filter((item) => item && item.id !== id);
  list.unshift({
    ...entry,
    type,
    query,
    id,
    timestamp: Date.now(),
  });
  const trimmed = list.slice(0, MAX_SEARCH_HISTORY);
  save(QURAN_SEARCH_HISTORY_KEY, trimmed);
  return trimmed;
}

export function removeQuranSearchHistory(id) {
  const list = getQuranSearchHistory().filter((item) => item && item.id !== id);
  save(QURAN_SEARCH_HISTORY_KEY, list);
  return list;
}

export function clearQuranSearchHistory() {
  save(QURAN_SEARCH_HISTORY_KEY, []);
  return [];
}

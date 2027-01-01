/**
 * دين (Deen) — Prophets' Stories & Sheikh Audio API
 * Powered by:
 * - mohammed-2-5/islamic-library-data (MIT) — 25 Prophets (Adult & Kids, AR & EN)
 * - 4i8/QuranBot (qasas.json) — 48 MP3 episodes by Sheikh Nabil Al-Awadi & Dr. Tareq Al-Suwaidan
 *
 * Stories text & Sheikh MP3s are downloaded ON-DEMAND and persisted offline
 * (IndexedDB for stories text, native app filesDir / Cache API for MP3s).
 */

import { Capacitor } from '@capacitor/core';
import { SURAH_META_LIST } from '../utils/quran-metadata.js';
import { normalizeArabicWords } from '../utils/arabic.js';
import { showToast } from '../utils/toast.js';
import { getLang } from '../i18n/index.js';
import { audioPlayer } from './audio.js';

export const PROPHETS_INDEX = [
  {
    id: 'adam',
    order: 1,
    nameAr: 'آدم عليه السلام',
    nameEn: 'Adam (peace be upon him)',
    summaryAr: 'أبو البشرية، خلقه الله بيده من طين ونفخ فيه من روحه، وعلّمه الأسماء كلها، وأسجد له الملائكة',
    summaryEn: 'Father of humanity, created by Allah from clay, taught all the names, and honored by the angels',
    ululAzm: false,
    audioIds: [3, 20, 21, 22, 23],
  },
  {
    id: 'idris',
    order: 2,
    nameAr: 'إدريس عليه السلام',
    nameEn: 'Idris (Enoch)',
    summaryAr: 'أول من خطّ بالقلم، صدّيق نبي، رفعه الله مكاناً علياً',
    summaryEn: 'First to write with the pen, truthful prophet, raised to a high station by Allah',
    ululAzm: false,
    audioIds: [2, 24],
  },
  {
    id: 'nuh',
    order: 3,
    nameAr: 'نوح عليه السلام',
    nameEn: 'Nuh (Noah)',
    summaryAr: 'أول الرسل إلى أهل الأرض، دعا قومه ٩٥٠ عاماً وصنع الفلك بأمر الله',
    summaryEn: 'First messenger to mankind, called his people for 950 years and built the Ark',
    ululAzm: true,
    audioIds: [2, 24, 25],
  },
  {
    id: 'hud',
    order: 4,
    nameAr: 'هود عليه السلام',
    nameEn: 'Hud',
    summaryAr: 'نبي عربي أُرسل إلى قوم عاد بالأحقاف، أهلك الله المكذبين بالريح الصرصر',
    summaryEn: 'Sent to the mighty tribe of Ad in Al-Ahqaf; the deniers were destroyed by a fierce wind',
    ululAzm: false,
    audioIds: [16, 26],
  },
  {
    id: 'salih',
    order: 5,
    nameAr: 'صالح عليه السلام',
    nameEn: 'Salih',
    summaryAr: 'أُرسل إلى قوم ثمود في الحِجر، وآتاه الله معجزة الناقة التي خرجت من الصخرة',
    summaryEn: 'Sent to Thamud with the miraculous she-camel emerging from solid rock',
    ululAzm: false,
    audioIds: [10, 27, 28],
  },
  {
    id: 'ibrahim',
    order: 6,
    nameAr: 'إبراهيم عليه السلام',
    nameEn: 'Ibrahim (Abraham)',
    summaryAr: 'خليل الرحمن وأبو الأنبياء، حطّم الأصنام ونجاه الله من النار وبنى الكعبة المشرفة',
    summaryEn: 'Friend of Allah and father of prophets; saved from the fire and built the Kaaba',
    ululAzm: true,
    audioIds: [1, 29, 30, 31],
  },
  {
    id: 'lut',
    order: 7,
    nameAr: 'لوط عليه السلام',
    nameEn: 'Lut (Lot)',
    summaryAr: 'ابن أخي إبراهيم، بعثه الله إلى أهل سدوم ونجّاه وأهله إلا امرأته',
    summaryEn: 'Nephew of Ibrahim, sent to Sodom and saved with his believing family',
    ululAzm: false,
    audioIds: [12, 32, 33],
  },
  {
    id: 'ismail',
    order: 8,
    nameAr: 'إسماعيل عليه السلام',
    nameEn: 'Ismail (Ishmael)',
    summaryAr: 'الذبيح الصابر، تفجّر زمزم عند قدميه وشارك أباه إبراهيم في بناء الكعبة',
    summaryEn: 'The patient son, Zamzam sprang beneath his feet and he helped build the Kaaba',
    ululAzm: false,
    audioIds: [30, 31],
  },
  {
    id: 'ishaq',
    order: 9,
    nameAr: 'إسحاق عليه السلام',
    nameEn: 'Ishaq (Isaac)',
    summaryAr: 'البشارة الإلهية لإبراهيم وسارة على كبر، ومن نسله يعقوب والأسباط',
    summaryEn: 'Glad tidings to Ibrahim and Sarah in old age; forefather of Yaqub and the tribes',
    ululAzm: false,
    audioIds: [],
  },
  {
    id: 'yaqub',
    order: 10,
    nameAr: 'يعقوب عليه السلام',
    nameEn: 'Yaqub (Jacob)',
    summaryAr: 'إسرائيل بن إسحاق، ضرب أروع مثال في الصبر الجميل وحسن الظن بالله',
    summaryEn: 'Israel son of Ishaq; exemplar of beautiful patience and unwavering trust in Allah',
    ululAzm: false,
    audioIds: [34, 36, 37],
  },
  {
    id: 'yusuf',
    order: 11,
    nameAr: 'يوسف عليه السلام',
    nameEn: 'Yusuf (Joseph)',
    summaryAr: 'أحسن القصص: من البئر والسجن إلى خزائن الأرض، وعفا عن إخوته',
    summaryEn: 'Best of stories: from the well and prison to Egypt’s treasury, forgiving his brothers',
    ululAzm: false,
    audioIds: [17, 34, 35, 36, 37],
  },
  {
    id: 'ayyub',
    order: 12,
    nameAr: 'أيوب عليه السلام',
    nameEn: 'Ayyub (Job)',
    summaryAr: 'إمام الصابرين، ابتُلي في ماله وولده وجسده فصبر وشكر حتى كشف الله ضره',
    summaryEn: 'Paragon of patience through severe trials in wealth, family, and health',
    ululAzm: false,
    audioIds: [5, 38],
  },
  {
    id: 'dhul_kifl',
    order: 13,
    nameAr: 'ذو الكفل عليه السلام',
    nameEn: 'Dhul-Kifl',
    summaryAr: 'نبي من الصابرين الأخيار، تكفّل بالقيام بالحق والقضاء بالعدل بين الناس',
    summaryEn: 'Righteous, patient prophet who upheld justice and fulfilled every covenant',
    ululAzm: false,
    audioIds: [],
  },
  {
    id: 'shuaib',
    order: 14,
    nameAr: 'شعيب عليه السلام',
    nameEn: 'Shuaib',
    summaryAr: 'خطيب الأنبياء، دعا أهل مدين إلى التوحيد والعدل في المكيال والميزان',
    summaryEn: 'Orator of the prophets, called Midian to monotheism and fair trade',
    ululAzm: false,
    audioIds: [9, 40],
  },
  {
    id: 'musa',
    order: 15,
    nameAr: 'موسى عليه السلام',
    nameEn: 'Musa (Moses)',
    summaryAr: 'كليم الله وأكثر الأنبياء ذكراً في القرآن، واجه فرعون وأنقذ بني إسرائيل',
    summaryEn: 'Spoke directly with Allah; confronted Pharaoh and delivered the Children of Israel',
    ululAzm: true,
    audioIds: [15, 4, 18, 41, 42, 43, 44, 45],
  },
  {
    id: 'harun',
    order: 16,
    nameAr: 'هارون عليه السلام',
    nameEn: 'Harun (Aaron)',
    summaryAr: 'أخو موسى ووزيره الفصيح، شدّ الله به أزر أخيه في دعوة فرعون',
    summaryEn: 'Eloquent brother and partner of Musa in his mission before Pharaoh',
    ululAzm: false,
    audioIds: [43, 44, 45],
  },
  {
    id: 'dawud',
    order: 17,
    nameAr: 'داود عليه السلام',
    nameEn: 'Dawud (David)',
    summaryAr: 'جمع الله له الملك والنبوة والزبور، وألان له الحديد وسبّحت معه الجبال والطير',
    summaryEn: 'Granted kingship, prophethood, the Zabur, softened iron, and mountains praising with him',
    ululAzm: false,
    audioIds: [6, 46],
  },
  {
    id: 'sulaiman',
    order: 18,
    nameAr: 'سليمان عليه السلام',
    nameEn: 'Sulaiman (Solomon)',
    summaryAr: 'ورث داود وآتاه الله ملكاً عظيماً؛ علّمه منطق الطير وسخّر له الريح والجن',
    summaryEn: 'Taught the speech of birds, and given command over the wind and jinn',
    ululAzm: false,
    audioIds: [8, 47],
  },
  {
    id: 'ilyas',
    order: 19,
    nameAr: 'إلياس عليه السلام',
    nameEn: 'Ilyas (Elijah)',
    summaryAr: 'دعا قومه في بعلبك إلى ترك عبادة الصنم بعل وعبادة الله أحسن الخالقين',
    summaryEn: 'Called his people in Baalbek away from idol worship to Allah alone',
    ululAzm: false,
    audioIds: [],
  },
  {
    id: 'alyasa',
    order: 20,
    nameAr: 'اليسع عليه السلام',
    nameEn: 'Al-Yasa (Elisha)',
    summaryAr: 'خلف إلياس عليه السلام في دعوة بني إسرائيل وفضّله الله على العالمين',
    summaryEn: 'Succeeded Ilyas in guiding the Children of Israel with steadfastness',
    ululAzm: false,
    audioIds: [],
  },
  {
    id: 'yunus',
    order: 21,
    nameAr: 'يونس عليه السلام',
    nameEn: 'Yunus (Jonah)',
    summaryAr: 'ذو النون، نادى في الظلمات لا إله إلا أنت سبحانك إني كنت من الظالمين',
    summaryEn: 'Companion of the whale who called from the depths of darkness and was saved',
    ululAzm: false,
    audioIds: [19],
  },
  {
    id: 'zakariyya',
    order: 22,
    nameAr: 'زكريا عليه السلام',
    nameEn: 'Zakariyya (Zechariah)',
    summaryAr: 'كافل مريم عليها السلام، دعا ربه خفياً فبشّره الله بيحيى على كبر سنه',
    summaryEn: 'Guardian of Maryam, blessed with Yahya in old age after sincere prayer',
    ululAzm: false,
    audioIds: [7, 48],
  },
  {
    id: 'yahya',
    order: 23,
    nameAr: 'يحيى عليه السلام',
    nameEn: 'Yahya (John)',
    summaryAr: 'آتاه الله الحكم صبياً وحناناً وزكاةً وكان تقياً وبراً بوالديه',
    summaryEn: 'Granted wisdom in childhood, purity, compassion, and devotion to his parents',
    ululAzm: false,
    audioIds: [7, 48],
  },
  {
    id: 'isa',
    order: 24,
    nameAr: 'عيسى عليه السلام',
    nameEn: 'Isa (Jesus)',
    summaryAr: 'كلمة الله وروحه، تكلم في المهد وأبرأ الأكمه والأبرص وأحيا الموتى بإذن الله',
    summaryEn: 'Word of Allah; spoke in the cradle and performed miracles by Allah’s permission',
    ululAzm: true,
    audioIds: [14, 11],
  },
  {
    id: 'muhammad',
    order: 25,
    nameAr: 'محمد ﷺ',
    nameEn: 'Muhammad ﷺ',
    summaryAr: 'خاتم الأنبياء والمرسلين ورحمة الله للعالمين، أُنزل عليه القرآن الكريم هدىً للناس',
    summaryEn: 'Seal of the Prophets and Mercy to the Worlds, upon whom the Noble Quran was revealed',
    ululAzm: true,
    audioIds: [13],
  },
];

// ─── Remote Cloud Data (GitHub + jsDelivr fallback) ─────────────
const STORY_REMOTE_BASES = [
  'https://raw.githubusercontent.com/hmaki1993/deen/master/cloud-data/prophets',
  'https://cdn.jsdelivr.net/gh/hmaki1993/deen@master/cloud-data/prophets',
];

const STORIES_DB_NAME = 'deen-stories-offline-db';
const STORIES_DB_VERSION = 1;
const STORIES_STORE = 'stories';
const WEB_AUDIO_CACHE = 'deen-story-audio-v1';

const storyMemoryCache = new Map();
const downloadedStoryIds = new Set();
const downloadingStoryIds = new Set();
const downloadedAudioMap = new Map(); // epId -> { path, sizeBytes, blobUrl? }
const audioDownloadProgress = new Map(); // epId -> { progress, status }
const offlineListeners = new Set();

let storiesDbPromise = null;
let offlineInitPromise = null;
let nativeProgressBound = false;
let batchCancelFlag = false;
let isBatchDownloading = false;
let audioListCache = null;

function notifyOfflineListeners() {
  for (const fn of offlineListeners) {
    try {
      fn();
    } catch {
      // Ignore subscriber error
    }
  }
}

export function subscribeOfflineState(fn) {
  if (typeof fn === 'function') {
    offlineListeners.add(fn);
  }
  return () => offlineListeners.delete(fn);
}

// ─── IndexedDB Helpers for Story Text ───────────────────────────
function openStoriesDB() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (storiesDbPromise) return storiesDbPromise;
  storiesDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(STORIES_DB_NAME, STORIES_DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORIES_STORE)) {
          db.createObjectStore(STORIES_STORE);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => { storiesDbPromise = null; };
        db.onversionchange = () => {
          try { db.close(); } catch {}
          storiesDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => { storiesDbPromise = null; resolve(null); };
      req.onblocked = () => { storiesDbPromise = null; resolve(null); };
    } catch {
      storiesDbPromise = null;
      resolve(null);
    }
  });
  return storiesDbPromise;
}

async function idbGetStory(id) {
  const db = await openStoriesDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORIES_STORE, 'readonly');
      const req = tx.objectStore(STORIES_STORE).get(id);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPutStory(id, data) {
  const db = await openStoriesDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORIES_STORE, 'readwrite');
      tx.objectStore(STORIES_STORE).put(data, id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbDeleteStory(id) {
  const db = await openStoriesDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORIES_STORE, 'readwrite');
      tx.objectStore(STORIES_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbClearAllStories() {
  const db = await openStoriesDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORIES_STORE, 'readwrite');
      tx.objectStore(STORIES_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbGetAllStoryKeys() {
  const db = await openStoriesDB();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORIES_STORE, 'readonly');
      const req = tx.objectStore(STORIES_STORE).getAllKeys();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function bindNativeAudioDownloadListener() {
  if (nativeProgressBound) return;
  if (!Capacitor.isNativePlatform() || !Capacitor.Plugins?.DeenSystem?.addListener) return;
  nativeProgressBound = true;
  Capacitor.Plugins.DeenSystem.addListener('storyAudioDownloadProgress', (ev) => {
    if (!ev || !ev.id) return;
    const epId = Number(ev.id);
    const status = String(ev.status || '');
    if (status === 'downloading') {
      audioDownloadProgress.set(epId, {
        progress: Number(ev.progress) || 0,
        status: 'downloading',
      });
      notifyOfflineListeners();
    } else if (status === 'done') {
      audioDownloadProgress.delete(epId);
      if (ev.path) {
        downloadedAudioMap.set(epId, {
          path: String(ev.path),
          sizeBytes: Number(ev.sizeBytes) || 0,
        });
      }
      notifyOfflineListeners();
      const isAr = getLang() === 'ar';
      showToast(isAr ? 'تم حفظ الحلقة للاستماع بدون إنترنت ✓' : 'Episode saved for offline listening ✓', 'success', 2000);
    } else if (status === 'cancelled') {
      audioDownloadProgress.delete(epId);
      notifyOfflineListeners();
    } else if (status === 'error') {
      audioDownloadProgress.delete(epId);
      notifyOfflineListeners();
      const isAr = getLang() === 'ar';
      showToast(
        isAr ? 'تعذر تحميل الحلقة — تأكد من الاتصال بالإنترنت' : 'Failed to download episode — check internet',
        'error',
        2600
      );
    }
  });
}

export async function initStoriesOfflineState() {
  if (offlineInitPromise) return offlineInitPromise;
  offlineInitPromise = (async () => {
    bindNativeAudioDownloadListener();

    // 1. Load saved prophet IDs from IndexedDB
    const keys = await idbGetAllStoryKeys();
    downloadedStoryIds.clear();
    for (const k of keys) {
      downloadedStoryIds.add(String(k));
    }

    // 2. Load saved Sheikh MP3s from native filesDir or Web Cache API
    downloadedAudioMap.clear();
    if (Capacitor.isNativePlatform() && Capacitor.Plugins?.DeenSystem?.listDownloadedStoryAudio) {
      try {
        const res = await Capacitor.Plugins.DeenSystem.listDownloadedStoryAudio();
        const files = Array.isArray(res?.files) ? res.files : [];
        for (const f of files) {
          const epId = Number(f.id);
          if (epId > 0 && f.path) {
            downloadedAudioMap.set(epId, {
              path: String(f.path),
              sizeBytes: Number(f.sizeBytes) || 0,
            });
          }
        }
      } catch {
        // Ignore bridge error
      }
    } else if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(WEB_AUDIO_CACHE);
        const reqs = await cache.keys();
        for (const r of reqs) {
          const m = r.url.match(/ep_(\d+)\.mp3$/);
          if (m) {
            downloadedAudioMap.set(Number(m[1]), { path: r.url, sizeBytes: 0 });
          }
        }
      } catch {
        // Ignore cache error
      }
    }

    notifyOfflineListeners();
  })();
  return offlineInitPromise;
}

export function getProphetMetaById(id) {
  return PROPHETS_INDEX.find((p) => p.id === id) || PROPHETS_INDEX[0];
}

export function isStoryDownloaded(id) {
  return downloadedStoryIds.has(String(id));
}

export function isStoryDownloading(id) {
  return downloadingStoryIds.has(String(id));
}

export function getDownloadedStoryCount() {
  return downloadedStoryIds.size;
}

export function isDownloadingAllStories() {
  return isBatchDownloading;
}

export function cancelDownloadAllStories() {
  batchCancelFlag = true;
}

export async function getOfflineProphetStory(id) {
  const meta = getProphetMetaById(id);
  if (storyMemoryCache.has(meta.id)) {
    return storyMemoryCache.get(meta.id);
  }
  const saved = await idbGetStory(meta.id);
  if (saved && (Array.isArray(saved.adult) || Array.isArray(saved.kids))) {
    storyMemoryCache.set(meta.id, saved);
    downloadedStoryIds.add(meta.id);
    return saved;
  }
  return null;
}

async function fetchRemoteStoryJson(id) {
  let lastErr = null;
  for (const base of STORY_REMOTE_BASES) {
    try {
      const res = await fetch(`${base}/${encodeURIComponent(id)}.json`, { cache: 'no-store' });
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status}`);
        continue;
      }
      const data = await res.json();
      if (!data || (!Array.isArray(data.adult) && !Array.isArray(data.kids))) {
        lastErr = new Error('Invalid story schema');
        continue;
      }
      return data;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Failed to fetch story');
}

export async function downloadProphetStory(id) {
  const meta = getProphetMetaById(id);
  const existing = await getOfflineProphetStory(meta.id);
  if (existing) return existing;

  if (downloadingStoryIds.has(meta.id)) return null;
  downloadingStoryIds.add(meta.id);
  notifyOfflineListeners();

  try {
    const data = await fetchRemoteStoryJson(meta.id);
    await idbPutStory(meta.id, data);
    storyMemoryCache.set(meta.id, data);
    downloadedStoryIds.add(meta.id);
    notifyOfflineListeners();
    return data;
  } finally {
    downloadingStoryIds.delete(meta.id);
    notifyOfflineListeners();
  }
}

export async function downloadAllProphetStories(onProgress) {
  if (isBatchDownloading) return;
  isBatchDownloading = true;
  batchCancelFlag = false;
  notifyOfflineListeners();

  const missing = PROPHETS_INDEX.filter((p) => !downloadedStoryIds.has(p.id));
  const total = missing.length;
  let done = 0;
  let failed = 0;

  try {
    for (const p of missing) {
      if (batchCancelFlag) break;
      if (typeof onProgress === 'function') {
        onProgress({ done, total, currentId: p.id });
      }
      try {
        await downloadProphetStory(p.id);
        done++;
      } catch {
        failed++;
      }
      if (typeof onProgress === 'function') {
        onProgress({ done, total, currentId: p.id });
      }
    }
  } finally {
    isBatchDownloading = false;
    notifyOfflineListeners();
  }
  return { done, total, failed, cancelled: batchCancelFlag };
}

export async function deleteProphetStory(id) {
  const meta = getProphetMetaById(id);
  storyMemoryCache.delete(meta.id);
  downloadedStoryIds.delete(meta.id);
  await idbDeleteStory(meta.id);
  notifyOfflineListeners();
}

export async function deleteAllProphetStories() {
  batchCancelFlag = true;
  storyMemoryCache.clear();
  downloadedStoryIds.clear();
  await idbClearAllStories();
  notifyOfflineListeners();
}

// ─── Sheikh MP3 Catalog & Offline Audio Downloads ───────────────
export async function loadProphetsAudio() {
  if (audioListCache) return audioListCache;
  const res = await fetch('./data/prophets/audio.json');
  if (!res.ok) throw new Error('Failed to load audio catalog');
  const raw = await res.json();
  audioListCache = (Array.isArray(raw) ? raw : []).map((ep) => ({
    id: Number(ep.id),
    sheikh: String(ep.name || '').trim(),
    title: String(ep.qsa || '').trim(),
    url: encodeURI(String(ep.server || '').trim()),
    prophetId: String(ep.prophetId || '').trim(),
  }));
  return audioListCache;
}

export function getProphetIdForEpisode(episode) {
  if (!episode) return null;
  if (episode.prophetId && PROPHETS_INDEX.some((p) => p.id === episode.prophetId)) {
    return episode.prophetId;
  }
  const epId = Number(episode.id);
  const found = PROPHETS_INDEX.find((p) => Array.isArray(p.audioIds) && p.audioIds.includes(epId));
  return found ? found.id : null;
}

export function isAudioDownloaded(epId) {
  return downloadedAudioMap.has(Number(epId));
}

export function getAudioDownloadProgress(epId) {
  return audioDownloadProgress.get(Number(epId)) || null;
}

export function getDownloadedAudioCount() {
  return downloadedAudioMap.size;
}

export async function downloadAudioEpisode(episode) {
  if (!episode || !episode.id || !episode.url) return;
  const epId = Number(episode.id);
  if (downloadedAudioMap.has(epId) || audioDownloadProgress.has(epId)) return;

  bindNativeAudioDownloadListener();

  if (Capacitor.isNativePlatform() && Capacitor.Plugins?.DeenSystem?.downloadStoryAudio) {
    audioDownloadProgress.set(epId, { progress: 0, status: 'downloading' });
    notifyOfflineListeners();
    try {
      const res = await Capacitor.Plugins.DeenSystem.downloadStoryAudio({
        id: epId,
        url: episode.url,
      });
      if (res?.alreadyDownloaded && res.path) {
        audioDownloadProgress.delete(epId);
        downloadedAudioMap.set(epId, {
          path: String(res.path),
          sizeBytes: Number(res.sizeBytes) || 0,
        });
        notifyOfflineListeners();
      }
    } catch {
      audioDownloadProgress.delete(epId);
      notifyOfflineListeners();
      const isAr = getLang() === 'ar';
      showToast(isAr ? 'تعذر بدء التحميل' : 'Unable to start download', 'error', 2200);
    }
    return;
  }

  // Web / Browser fallback using Cache API
  audioDownloadProgress.set(epId, { progress: 15, status: 'downloading' });
  notifyOfflineListeners();
  try {
    const resp = await fetch(episode.url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const blob = await resp.blob();
    if (typeof caches !== 'undefined') {
      const cache = await caches.open(WEB_AUDIO_CACHE);
      const cacheKey = `${location.origin}/__offline_story_audio/ep_${epId}.mp3`;
      await cache.put(cacheKey, new Response(blob, { headers: { 'Content-Type': 'audio/mpeg' } }));
      downloadedAudioMap.set(epId, { path: cacheKey, sizeBytes: blob.size });
    }
    audioDownloadProgress.delete(epId);
    notifyOfflineListeners();
    const isAr = getLang() === 'ar';
    showToast(isAr ? 'تم حفظ الحلقة للاستماع بدون إنترنت ✓' : 'Saved for offline listening ✓', 'success', 2000);
  } catch {
    audioDownloadProgress.delete(epId);
    notifyOfflineListeners();
    const isAr = getLang() === 'ar';
    showToast(isAr ? 'التحميل المباشر متاح على تطبيق الأندرويد' : 'Direct download requires Android app or CORS', 'error', 2500);
  }
}

export async function cancelAudioDownload(epId) {
  const id = Number(epId);
  audioDownloadProgress.delete(id);
  notifyOfflineListeners();
  if (Capacitor.isNativePlatform() && Capacitor.Plugins?.DeenSystem?.cancelStoryAudioDownload) {
    try {
      await Capacitor.Plugins.DeenSystem.cancelStoryAudioDownload({ id });
    } catch {
      // Ignore
    }
  }
}

export async function deleteAudioEpisode(epId) {
  const id = Number(epId);
  downloadedAudioMap.delete(id);
  audioDownloadProgress.delete(id);
  notifyOfflineListeners();

  if (Capacitor.isNativePlatform() && Capacitor.Plugins?.DeenSystem?.deleteStoryAudio) {
    try {
      await Capacitor.Plugins.DeenSystem.deleteStoryAudio({ id });
    } catch {
      // Ignore
    }
  } else if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(WEB_AUDIO_CACHE);
      await cache.delete(`${location.origin}/__offline_story_audio/ep_${id}.mp3`);
    } catch {
      // Ignore
    }
  }
}

export async function resolveAudioPlaySrc(episode) {
  if (!episode) return { src: '', isOffline: false };
  const epId = Number(episode.id);
  const entry = downloadedAudioMap.get(epId);
  if (entry) {
    if (Capacitor.isNativePlatform()) {
      return { src: Capacitor.convertFileSrc(entry.path), isOffline: true };
    }
    if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(WEB_AUDIO_CACHE);
        const match = await cache.match(entry.path);
        if (match) {
          const blob = await match.blob();
          return { src: URL.createObjectURL(blob), isOffline: true };
        }
      } catch {
        // Fallback to stream
      }
    }
  }
  return { src: episode.url, isOffline: false };
}

// ─── Quran Reference Link Parser ────────────────────────────────
let normalizedSurahMap = null;
let normalizedBareSurahMap = null;
function getSurahLookup() {
  if (normalizedSurahMap && normalizedBareSurahMap) {
    return { map: normalizedSurahMap, bareMap: normalizedBareSurahMap };
  }
  normalizedSurahMap = new Map();
  normalizedBareSurahMap = new Map();
  for (const s of SURAH_META_LIST) {
    const clean = normalizeArabicWords(s.name).replace(/^سوره\s+/, '').trim();
    normalizedSurahMap.set(clean, s);
    const bare = clean.replace(/^ال/, '');
    if (bare && !normalizedBareSurahMap.has(bare)) {
      normalizedBareSurahMap.set(bare, s);
    }
  }
  return { map: normalizedSurahMap, bareMap: normalizedBareSurahMap };
}

export function parseQuranRef(refStr) {
  const raw = String(refStr || '').trim();
  if (!raw) return { surah: null, ayah: null, label: '' };
  const m =
    raw.match(/^(.+?)\s*[:：]\s*(\d+)/) ||
    raw.match(/^(.+?)\s+(\d+)(?:\s*[-–]\s*\d+)?/);
  if (m) {
    const surahPart = normalizeArabicWords(m[1]).replace(/^سوره\s+/, '').trim();
    const ayahNum = parseInt(m[2], 10) || 1;
    const { map, bareMap } = getSurahLookup();
    let match = map.get(surahPart) || bareMap.get(surahPart.replace(/^ال/, ''));
    if (!match && surahPart.length >= 3) {
      for (const [k, v] of map.entries()) {
        if (k === surahPart || k.includes(surahPart) || surahPart.includes(k)) {
          match = v;
          break;
        }
      }
    }
    if (match) {
      return { surah: match.number, ayah: ayahNum, label: raw };
    }
  }
  return { surah: null, ayah: null, label: raw };
}

// ─── Shared MP3 Audio Player for Sheikh Episodes ────────────────
const SPEEDS = [1, 1.25, 1.5];

class StoryAudioPlayer {
  constructor() {
    this.audio = null;
    this.episodes = [];
    this.currentIndex = -1;
    this.sourceProphetId = null;
    this.isActive = false;
    this.isPlaying = false;
    this.isLoading = false;
    this.isOffline = false;
    this.currentTime = 0;
    this.duration = 0;
    this.rateIndex = 0;
    this.listeners = new Set();
    this._playToken = 0;
    this._objectUrl = null;
    this._syncedDurationForEpisode = false;
    if (typeof window !== 'undefined') {
      window.addEventListener('deen:stop-story-audio', () => {
        if (this.isActive) this.stop();
      });
    }
  }

  _revokeObjectUrl() {
    if (this._objectUrl) {
      try {
        URL.revokeObjectURL(this._objectUrl);
      } catch {
        // Ignore
      }
      this._objectUrl = null;
    }
  }

  _ensureAudio() {
    if (this.audio) return this.audio;
    const a = new Audio();
    a.preload = 'metadata';
    a.addEventListener('loadedmetadata', () => {
      this.duration = Number.isFinite(a.duration) ? a.duration : 0;
      if (this.duration > 0) this._syncedDurationForEpisode = true;
      this._syncNativeBg();
      this._emit();
    });
    a.addEventListener('durationchange', () => {
      if (Number.isFinite(a.duration) && a.duration > 0) {
        this.duration = a.duration;
        this._syncedDurationForEpisode = true;
        this._syncNativeBg();
      }
      this._emit();
    });
    a.addEventListener('seeked', () => {
      this.currentTime = a.currentTime || 0;
      this._syncNativeBg();
      this._emit();
    });
    a.addEventListener('timeupdate', () => {
      this.currentTime = a.currentTime || 0;
      if (Number.isFinite(a.duration) && a.duration > 0) {
        this.duration = a.duration;
        if (!this._syncedDurationForEpisode) {
          this._syncedDurationForEpisode = true;
          this._syncNativeBg();
        }
      }
      this._emit();
    });
    a.addEventListener('waiting', () => {
      this.isLoading = true;
      this._emit();
    });
    a.addEventListener('playing', () => {
      this.isLoading = false;
      this.isPlaying = true;
      this._syncNativeBg();
      this._emit();
    });
    a.addEventListener('pause', () => {
      this.isPlaying = false;
      this.isLoading = false;
      this._syncNativeBg();
      this._emit();
    });
    a.addEventListener('ended', () => {
      if (this.currentIndex + 1 < this.episodes.length) {
        this.playIndex(this.currentIndex + 1);
      } else {
        this.isPlaying = false;
        this.currentTime = 0;
        this._syncNativeBg();
        this._emit();
      }
    });
    a.addEventListener('error', () => {
      this.isLoading = false;
      this.isPlaying = false;
      this._syncNativeBg();
      this._emit();
      const isAr = getLang() === 'ar';
      showToast(
        isAr ? 'تعذر تشغيل الحلقة — تأكد من الاتصال بالإنترنت' : 'Unable to play episode — check internet connection',
        'error',
        2600
      );
    });
    this.audio = a;
    return a;
  }

  _syncNativeBg(forceActive) {
    const isActive = typeof forceActive === 'boolean' ? forceActive : Boolean(this.isActive);
    const ep = this.episodes[this.currentIndex];
    const title = ep ? ep.title : 'قصص الأنبياء';
    const subtitle = ep ? ep.sheikh : '';
    const a = this.audio;
    const durSec = Number.isFinite(a?.duration) && a.duration > 0 ? a.duration : this.duration;
    const curSec = Number.isFinite(a?.currentTime) ? a.currentTime : this.currentTime;
    const durationMs = Number.isFinite(durSec) && durSec > 0 ? Math.round(durSec * 1000) : 0;
    const positionMs = Number.isFinite(curSec) && curSec >= 0 ? Math.round(curSec * 1000) : 0;
    const rate = SPEEDS[this.rateIndex] || 1;

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        if (isActive && ep) {
          navigator.mediaSession.metadata = new MediaMetadata({
            title,
            artist: subtitle || 'قصص الأنبياء',
            album: 'دين — قصص الأنبياء',
          });
          navigator.mediaSession.playbackState = this.isPlaying ? 'playing' : 'paused';
          if (durSec > 0 && typeof navigator.mediaSession.setPositionState === 'function') {
            navigator.mediaSession.setPositionState({
              duration: durSec,
              playbackRate: rate,
              position: Math.min(durSec, Math.max(0, curSec)),
            });
          }
        } else {
          navigator.mediaSession.playbackState = 'none';
        }
      } catch {
        // Ignore MediaSession errors
      }
    }

    if (!Capacitor.isNativePlatform() || !Capacitor?.Plugins?.DeenSystem?.setBackgroundAudio) return;
    try {
      Capacitor.Plugins.DeenSystem.setBackgroundAudio({
        active: isActive,
        isPlaying: Boolean(isActive && this.isPlaying),
        title,
        subtitle,
        durationMs,
        positionMs,
        rate,
      });
    } catch {
      // Ignore bridge error
    }
  }

  getState() {
    const ep = this.episodes[this.currentIndex] || null;
    return {
      isActive: this.isActive,
      isPlaying: this.isPlaying,
      isLoading: this.isLoading,
      isOffline: this.isOffline,
      episode: ep,
      currentIndex: this.currentIndex,
      sourceProphetId: this.sourceProphetId,
      total: this.episodes.length,
      currentTime: this.currentTime,
      duration: this.duration,
      rate: SPEEDS[this.rateIndex],
    };
  }

  subscribe(fn) {
    if (typeof fn === 'function') {
      this.listeners.add(fn);
      fn(this.getState());
    }
    return () => this.listeners.delete(fn);
  }

  _emit() {
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('story-audio-active', Boolean(this.isActive));
    }
    const st = this.getState();
    for (const fn of this.listeners) {
      try {
        fn(st);
      } catch {
        // Ignore subscriber error
      }
    }
  }

  playList(episodes, startIndex = 0, sourceProphetId = null) {
    if (!Array.isArray(episodes) || episodes.length === 0) return;
    const idx = Math.max(0, Math.min(episodes.length - 1, startIndex));
    const prevCurrent = this.episodes[this.currentIndex] || null;
    const target = episodes[idx];
    if (sourceProphetId) this.sourceProphetId = sourceProphetId;
    if (this.isActive && prevCurrent && target && prevCurrent.id === target.id && this.audio?.src) {
      this.episodes = episodes;
      this.currentIndex = idx;
      this.toggle();
      return;
    }
    this.episodes = episodes;
    this.playIndex(idx);
  }

  async playIndex(idx) {
    if (idx < 0 || idx >= this.episodes.length) return;
    if (audioPlayer?.isPlaying || audioPlayer?.currentAyah) {
      try { audioPlayer.stop(); } catch {}
    }

    const token = ++this._playToken;
    const ep = this.episodes[idx];
    const a = this._ensureAudio();
    try { a.pause(); } catch {}

    this.currentIndex = idx;
    this.isActive = true;
    this.isPlaying = false;
    this.isLoading = true;
    this.isOffline = isAudioDownloaded(ep.id);
    this.currentTime = 0;
    this.duration = 0;
    this._syncedDurationForEpisode = false;
    this._emit();

    const resolved = await resolveAudioPlaySrc(ep);
    if (token !== this._playToken || !this.isActive) return;

    this._revokeObjectUrl();
    if (resolved.src.startsWith('blob:')) {
      this._objectUrl = resolved.src;
    }
    this.isOffline = resolved.isOffline;
    a.src = resolved.src;
    a.playbackRate = SPEEDS[this.rateIndex];
    this._emit();
    a.play().catch(() => {
      if (token !== this._playToken) return;
      this.isLoading = false;
      this.isPlaying = false;
      this._emit();
    });
  }

  toggle() {
    if (!this.audio || !this.isActive) return;
    if (this.isPlaying) {
      this.audio.pause();
    } else {
      if (audioPlayer?.isPlaying || audioPlayer?.currentAyah) {
        try { audioPlayer.stop(); } catch {}
      }
      this.audio.play().catch(() => {});
    }
  }

  next() {
    if (this.currentIndex + 1 < this.episodes.length) {
      this.playIndex(this.currentIndex + 1);
    }
  }

  prev() {
    if (this.currentTime > 5 && this.audio) {
      this.audio.currentTime = 0;
      return;
    }
    if (this.currentIndex > 0) {
      this.playIndex(this.currentIndex - 1);
    }
  }

  seek(seconds) {
    if (!this.audio || !Number.isFinite(seconds)) return;
    this.audio.currentTime = Math.max(0, seconds);
    this.currentTime = this.audio.currentTime;
    this._syncNativeBg();
    this._emit();
  }

  cycleSpeed() {
    this.rateIndex = (this.rateIndex + 1) % SPEEDS.length;
    if (this.audio) {
      this.audio.playbackRate = SPEEDS[this.rateIndex];
    }
    this._syncNativeBg();
    this._emit();
  }

  stop() {
    this._playToken++;
    if (this.audio) {
      try {
        this.audio.pause();
        this.audio.removeAttribute('src');
        this.audio.load();
      } catch {
        // Ignore
      }
    }
    this._revokeObjectUrl();
    this.isActive = false;
    this.isPlaying = false;
    this.isLoading = false;
    this.isOffline = false;
    this.currentTime = 0;
    this.duration = 0;
    this.currentIndex = -1;
    this.sourceProphetId = null;
    this._syncNativeBg(false);
    this._emit();
  }
}

export const storyAudioPlayer = new StoryAudioPlayer();

export function formatAudioClock(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

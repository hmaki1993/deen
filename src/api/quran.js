/**
 * Deen App — Quran API Service
 * Fetches Quran data from AlQuran Cloud API with non-blocking IndexedDB +
 * In-Memory LRU caching and in-flight request deduplication.
 */

import { SURAH_START_PAGES, SURAH_META_LIST } from '../utils/quran-metadata.js';
import { getQuranCache, getQuranMemoryCache, setQuranCache, setQuranCacheBulk, getAllCachedSurahs } from '../utils/quran-db.js';
import { setFullQuranDownloaded } from '../utils/storage.js';
import { normalizeArabicWords, stripBismillah } from '../utils/arabic.js';

const BASE_URL = 'https://api.alquran.cloud/v1';
const FETCH_TIMEOUT_MS = 12000;

/** Deduplicate concurrent requests for the same resource */
const inflightRequests = new Map();

async function fetchJsonWithTimeout(url, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function cachedFetch(cacheKey, url, errorLabel, transformFn = null) {
  const cached = await getQuranCache(cacheKey);
  if (cached) return cached;

  if (inflightRequests.has(cacheKey)) {
    return inflightRequests.get(cacheKey);
  }

  const req = (async () => {
    try {
      const json = await fetchJsonWithTimeout(url);
      if (transformFn) {
        const transformed = transformFn(json);
        if (transformed) {
          await setQuranCache(cacheKey, transformed);
          return transformed;
        }
      } else if (json && json.code === 200 && json.data) {
        await setQuranCache(cacheKey, json.data);
        return json.data;
      }
      throw new Error(`Failed to fetch ${errorLabel}`);
    } finally {
      inflightRequests.delete(cacheKey);
    }
  })();

  inflightRequests.set(cacheKey, req);
  return req;
}

export function getSurahListSync() {
  return SURAH_META_LIST;
}

export async function getSurahList() {
  return SURAH_META_LIST;
}

export function getSurahMeta(number) {
  const validNum = Math.min(114, Math.max(1, parseInt(number, 10) || 1));
  return SURAH_META_LIST[validNum - 1] || SURAH_META_LIST[0];
}

let fullDownloadInflight = null;

/**
 * Download the complete Uthmani Mushaf (all 114 Surahs + all 604 Mushaf pages)
 * in a single compressed payload and persist into IndexedDB for 100% offline reading.
 */
export async function downloadFullQuranOffline() {
  if (fullDownloadInflight) return fullDownloadInflight;

  fullDownloadInflight = (async () => {
    try {
      const json = await fetchJsonWithTimeout(`${BASE_URL}/quran/quran-uthmani`, 45000);
      const surahs = json?.data?.surahs;
      if (json?.code !== 200 || !Array.isArray(surahs) || surahs.length !== 114) {
        throw new Error('Invalid full Quran payload');
      }

      const bulkEntries = [];
      const pagesMap = new Map();
      for (let p = 1; p <= 604; p++) {
        pagesMap.set(p, []);
      }

      for (const s of surahs) {
        const surahMeta = {
          number: s.number,
          name: s.name,
          englishName: s.englishName,
          englishNameTranslation: s.englishNameTranslation,
          revelationType: s.revelationType,
          numberOfAyahs: s.ayahs.length,
        };

        bulkEntries.push([
          `surah-${s.number}`,
          {
            ...surahMeta,
            ayahs: s.ayahs,
          },
        ]);

        for (const a of s.ayahs) {
          const pageList = pagesMap.get(a.page);
          if (pageList) {
            pageList.push({
              ...a,
              surah: surahMeta,
            });
          }
        }
      }

      for (let p = 1; p <= 604; p++) {
        bulkEntries.push([
          `page-${p}`,
          {
            number: p,
            ayahs: pagesMap.get(p) || [],
          },
        ]);
      }

      bulkEntries.push(['surah-list', SURAH_META_LIST]);
      const ok = await setQuranCacheBulk(bulkEntries);
      if (ok) {
        setFullQuranDownloaded(true);
        invalidateAyahSearchIndex();
      }
      return ok;
    } finally {
      fullDownloadInflight = null;
    }
  })();

  return fullDownloadInflight;
}

export function getSurahSync(number) {
  const validNum = Math.min(114, Math.max(1, parseInt(number, 10) || 1));
  return getQuranMemoryCache(`surah-${validNum}`);
}

export function getPageSync(number, edition = 'uthmani') {
  const validPage = Math.min(604, Math.max(1, parseInt(number, 10) || 1));
  const key =
    edition === 'indopak'
      ? `indopak-v2-page-${validPage}`
      : edition === 'madinah15'
        ? `madinah15-page-${validPage}`
        : `page-${validPage}`;
  return getQuranMemoryCache(key);
}

export async function getSurah(number) {
  const validNum = Math.min(114, Math.max(1, parseInt(number, 10) || 1));
  return cachedFetch(
    `surah-${validNum}`,
    `${BASE_URL}/surah/${validNum}/quran-uthmani`,
    `surah ${validNum}`
  );
}

function transformQuranComIndoPakPage(json, validPage) {
  if (!json || !Array.isArray(json.verses) || json.verses.length === 0) return null;
  const ayahs = json.verses.map((v) => {
    const meta = getSurahMeta(v.chapter_id) || {
      number: v.chapter_id,
      name: '',
      englishName: '',
      englishNameTranslation: '',
      numberOfAyahs: 0,
      revelationType: 'Meccan',
    };
    return {
      number: v.id,
      numberInSurah: v.verse_number,
      text: (v.text_indopak || '').replace(/[\u0000-\u001F\u061C\u200E\u200F]/g, ''),
      juz: v.juz_number || 1,
      hizbQuarter: v.rub_el_hizb_number || 1,
      page: v.page_number || validPage,
      sajda: v.sajdah_number != null,
      surah: {
        number: meta.number,
        name: meta.name,
        englishName: meta.englishName,
        englishNameTranslation: meta.englishNameTranslation || '',
        numberOfAyahs: meta.numberOfAyahs,
        revelationType: meta.revelationType,
      },
    };
  });
  return { number: validPage, ayahs };
}

function transformMadinah15LinePage(json, validPage) {
  if (!json || !Array.isArray(json.verses) || json.verses.length === 0) return null;
  const ayahs = [];
  const linesMap = new Map();

  for (const v of json.verses) {
    const [sStr, aStr] = String(v.verse_key || '1:1').split(':');
    const surahNum = parseInt(sStr, 10) || 1;
    const ayahNum = parseInt(aStr, 10) || v.verse_number || 1;
    const meta = getSurahMeta(surahNum) || {
      number: surahNum,
      name: '',
      englishName: '',
      englishNameTranslation: '',
      numberOfAyahs: 0,
      revelationType: 'Meccan',
    };
    const words = Array.isArray(v.words) ? v.words : [];
    const fullText = words
      .filter((w) => w.char_type_name !== 'end')
      .map((w) => w.text_uthmani || w.text || '')
      .join(' ')
      .trim();

    ayahs.push({
      number: v.id,
      numberInSurah: ayahNum,
      text: fullText,
      juz: v.juz_number || 1,
      hizbQuarter: v.rub_el_hizb_number || 1,
      page: v.page_number || validPage,
      sajda: v.sajdah_number != null,
      surah: {
        number: meta.number,
        name: meta.name,
        englishName: meta.englishName,
        englishNameTranslation: meta.englishNameTranslation || '',
        numberOfAyahs: meta.numberOfAyahs,
        revelationType: meta.revelationType,
      },
    });

    for (const w of words) {
      const ln = w.line_number || 1;
      if (!linesMap.has(ln)) linesMap.set(ln, []);
      linesMap.get(ln).push({
        surahNum,
        ayahNum,
        ayahAbs: v.id,
        surahName: meta.name,
        text: w.text_uthmani || w.text || '',
        isEnd: w.char_type_name === 'end',
      });
    }
  }

  const lines = Array.from(linesMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([lineNumber, tokens]) => ({ lineNumber, tokens }));

  return { number: validPage, ayahs, lines, is15Line: true };
}

export async function getPage(number, edition = 'uthmani') {
  const validPage = Math.min(604, Math.max(1, parseInt(number, 10) || 1));
  if (edition === 'indopak') {
    return cachedFetch(
      `indopak-v2-page-${validPage}`,
      `https://api.quran.com/api/v4/verses/by_page/${validPage}?words=false&fields=text_indopak,chapter_id,verse_number,juz_number,page_number`,
      `indopak page ${validPage}`,
      (json) => transformQuranComIndoPakPage(json, validPage)
    );
  }
  if (edition === 'madinah15') {
    try {
      return await cachedFetch(
        `madinah15-page-${validPage}`,
        `https://api.quran.com/api/v4/verses/by_page/${validPage}?words=true&word_fields=text_uthmani,line_number,char_type_name`,
        `madinah15 page ${validPage}`,
        (json) => transformMadinah15LinePage(json, validPage)
      );
    } catch {
      // Graceful fallback to offline Uthmani cache if network is unavailable
    }
  }
  return cachedFetch(
    `page-${validPage}`,
    `${BASE_URL}/page/${validPage}/quran-uthmani`,
    `page ${validPage}`
  );
}

export function getSurahStartPage(number) {
  const validNum = Math.min(114, Math.max(1, parseInt(number, 10) || 1));
  return SURAH_START_PAGES[String(validNum)] || 1;
}

const JUZ_START_PAGES = [
  1, 22, 42, 62, 82, 102, 121, 142, 162, 182,
  201, 222, 242, 262, 282, 302, 322, 342, 362, 382,
  402, 422, 442, 462, 482, 502, 522, 542, 562, 582,
];

let pageToSurahTable = null;

function ensurePageToSurahTable() {
  if (pageToSurahTable) return pageToSurahTable;
  pageToSurahTable = new Array(605);
  // Record the FIRST surah present on each page (matches pageData.ayahs[0].surah.number on multi-surah Juz Amma pages!)
  let currentSurah = 1;
  for (let p = 1; p <= 604; p++) {
    let firstOnPage = currentSurah;
    let advanced = false;
    while (currentSurah < 114 && (SURAH_START_PAGES[String(currentSurah + 1)] || 999) <= p) {
      currentSurah++;
      if (!advanced && (SURAH_START_PAGES[String(currentSurah)] || 999) === p) {
        // If previous surah ended on p-1, this new surah is the first on page p
        const prevStart = SURAH_START_PAGES[String(currentSurah - 1)] || 1;
        if (prevStart < p) {
          firstOnPage = currentSurah - 1;
        } else {
          firstOnPage = currentSurah;
        }
        advanced = true;
      }
    }
    // Better exact rule: if a surah starts on p AND the previous surah started on < p, previous surah may continue onto p;
    // for pages 591-604 where multiple short surahs share a page, pick the smallest surah starting on p if prev started earlier on p-1
    let smallestStartingOnP = 0;
    for (let s = 1; s <= 114; s++) {
      if (SURAH_START_PAGES[String(s)] === p) {
        smallestStartingOnP = s;
        break;
      }
    }
    pageToSurahTable[p] = smallestStartingOnP > 0 ? smallestStartingOnP : currentSurah;
  }
  return pageToSurahTable;
}

/**
 * O(1) synchronous lookup of the Surah metadata for any Mushaf page (1..604).
 */
export function getSurahMetaForPage(pageNum) {
  const p = Math.min(604, Math.max(1, Math.round(pageNum) || 1));
  const table = ensurePageToSurahTable();
  return getSurahMeta(table[p] || 1);
}

/**
 * O(1) synchronous lookup of the Juz number (1..30) for any Mushaf page (1..604).
 */
export function getJuzForPage(pageNum) {
  const p = Math.min(604, Math.max(1, Math.round(pageNum) || 1));
  for (let i = JUZ_START_PAGES.length - 1; i >= 0; i--) {
    if (p >= JUZ_START_PAGES[i]) return i + 1;
  }
  return 1;
}

/**
 * Resolve exact Mushaf page number for a given (surahNumber, ayahNumber).
 */
export function getPageForAyahSync(surahNumber, ayahNumber) {
  const startPage = getSurahStartPage(surahNumber);
  if (!ayahNumber || ayahNumber <= 1) return startPage;
  const surah = getSurahSync(surahNumber);
  const ayah = surah?.ayahs?.find((a) => a.numberInSurah === ayahNumber);
  return ayah && ayah.page ? ayah.page : null;
}

export async function getPageForAyah(surahNumber, ayahNumber) {
  const startPage = getSurahStartPage(surahNumber);
  if (!ayahNumber || ayahNumber <= 1) return startPage;

  const syncPage = getPageForAyahSync(surahNumber, ayahNumber);
  if (syncPage) return syncPage;

  try {
    const surah = await getSurah(surahNumber);
    const ayah = surah?.ayahs?.find((a) => a.numberInSurah === ayahNumber);
    if (ayah && ayah.page) return ayah.page;
  } catch {
    // Fallback to surah start page
  }
  return startPage;
}

/**
 * Normalized Arabic + English + numeric surah search (strips diacritics & unifies Alef forms).
 */
export function searchSurahs(surahs, query) {
  const trimmed = (query || '').trim();
  if (!trimmed) return surahs;

  const qLower = trimmed.toLowerCase();
  const qNormAr = normalizeArabicWords(trimmed);

  return surahs.filter((s) => {
    if (String(s.number) === trimmed) return true;
    if (s.englishName?.toLowerCase().includes(qLower)) return true;
    if (s.englishNameTranslation?.toLowerCase().includes(qLower)) return true;
    if (s.name?.includes(trimmed)) return true;
    if (qNormAr && normalizeArabicWords(s.name).includes(qNormAr)) return true;
    return false;
  });
}

/**
 * Fetch Tafsir (Al-Muyassar for Arabic, Sahih International for English) for a single ayah,
 * cached permanently in IndexedDB via cachedFetch.
 */
export async function getAyahTafsir(surahNumber, ayahNumber, lang = 'ar') {
  const edition = lang === 'en' ? 'en.sahih' : 'ar.muyassar';
  const cacheKey = `tafsir_${edition}_${surahNumber}_${ayahNumber}`;
  const data = await cachedFetch(
    cacheKey,
    `${BASE_URL}/ayah/${surahNumber}:${ayahNumber}/${edition}`,
    `tafsir ${surahNumber}:${ayahNumber}`
  );
  return {
    text: data?.text || '',
    editionName: lang === 'en' ? 'Sahih International' : 'التفسير الميسر',
  };
}

// ─── Global 6,236-Ayah Smart Offline Search Engine ─────────────

let ayahSearchIndex = null;
let ayahIndexPromise = null;
const ayahSearchCache = new Map();
const MAX_AYAH_SEARCH_CACHE = 40;
const ED_PREV = new Int32Array(64);
const ED_CURR = new Int32Array(64);

const AYAH_STOP_WORDS = new Set([
  'من', 'في', 'علي', 'الي', 'عن', 'ما', 'لا', 'ان', 'انما', 'هو', 'هي', 'هم', 'كم',
  'له', 'لها', 'لهم', 'به', 'بها', 'بهم', 'كل', 'قد', 'لم', 'لن', 'اذ', 'اذا', 'او',
  'ثم', 'بل', 'حتي', 'كان', 'كانوا', 'الذي', 'الذين', 'التي', 'هذا', 'هذه', 'ذلك',
  'تلك', 'يا', 'ايها', 'يايها', 'الا',
]);

// Official Uthmani open-taa nouns written with ت instead of ة in Mushaf (e.g. نِعْمَتَ ٱللَّهِ, رَحْمَتَ ٱللَّهِ)
const UTHMANI_OPEN_TAA_RE = /(^|\s)(نعم|رحم|سن|امرا|جن|لعن|معصي|شجر|قر|بقي|فطر|كلم|ابن)ت(?=\s|$)/g;

function normAyahCommon(text, expandDagger) {
  let s = String(text || '');
  // 1. Uthmani special letter+dagger sequences BEFORE stripping diacritics:
  //    وٰ (الصلوٰة / الزكوٰة / الحيوٰة) -> ا
  s = s.replace(/\u0648\u0670/g, 'ا');
  //    ىٰ medial (followed by an Arabic letter, e.g. وَءَاتَىٰكُم / مَوْلَىٰكُمْ / هُدَىٰهُمْ / أَحْيَىٰكُم) -> ا
  s = s.replace(/\u0649\u0670(?=[\u064B-\u065F\u06D6-\u06ED]*[\u0621-\u064A])/g, 'ا');
  //    ىٰ final (at word end, e.g. مُوسَىٰ / عِيسَىٰ / تَوَلَّىٰ) -> ي
  s = s.replace(/\u0649\u0670/g, 'ي');
  //    Small yeh (إِبْرَٰهِۧمُ / يَسْتَحْىِۦ) -> ي
  s = s.replace(/\u06E6/g, 'ي');
  //    Small waw & standalone dagger alef in expanded Imla'i form
  if (expandDagger) {
    s = s.replace(/\u06E5/g, 'و');
    s = s.replace(/\u0670/g, 'ا');
  }
  // 2. Strip Arabic diacritics, Quranic annotation marks, tatweel, rub/sajdah marks
  s = s.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u06DE\u06E9]/g, '');
  // 3. Unify Alefs (أ إ آ ٱ -> ا) & strip standalone hamza ء (ءَامَنُوا -> امنوا, وَءَاتَىٰكُم -> واتاكم, الْقُرْءَان -> القران)
  s = s.replace(/[\u0623\u0625\u0622\u0671]/g, 'ا');
  s = s.replace(/\u0621/g, '');
  // 4. Unify ة -> ه, ى -> ي, ؤ -> و, ئ -> ي
  s = s.replace(/\u0629/g, 'ه');
  s = s.replace(/\u0649/g, 'ي');
  s = s.replace(/\u0624/g, 'و');
  s = s.replace(/\u0626/g, 'ي');
  // 5. Keep only Arabic letters, digits, whitespace
  s = s.replace(/[^\u0621-\u064A0-9\s]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  // 6. Join separated Arabic proclitics ("و اتاكم" -> "واتاكم", "و الله" -> "والله", "ف اذا" -> "فاذا")
  s = s.replace(/(^|\s)([وف])\s+(?=[\u0621-\u064A])/g, '$1$2');
  // 7. Common spoken/typed Arabic spacing variants
  s = s.replace(/(^|\s)يا\s+ايها?(?=\s|$)/g, '$1يايها');
  s = s.replace(/(^|\s)(ما|ان)شاء(?=\s|$)/g, '$1$2 شاء');
  s = s.replace(/(^|\s)لااله(?=\s|$)/g, '$1لا اله');
  if (expandDagger) {
    s = s.replace(UTHMANI_OPEN_TAA_RE, '$1$2ه');
  }
  return s;
}

function wordToSkeleton(w) {
  if (!w) return '';
  if (w.length <= 2) return w;
  let s = w;
  // Normalize leading definite article ال -> ل so الليل & واليل both contain ليل, الله & والله contain له
  if (s.length >= 4 && s.startsWith('ال')) {
    s = s.slice(1);
  }
  // Normalize plural verb trailing وا -> و (امنوا / امنو, قالوا / قالو)
  if (s.length >= 4 && s.endsWith('وا')) {
    s = s.slice(0, -1);
  }
  const head = s[0];
  const rest = s.slice(1).replace(/ا/g, '');
  return (head + rest)
    .replace(/لل+/g, 'ل')
    .replace(/يي+/g, 'ي')
    .replace(/نن+/g, 'ن')
    .replace(/وو+/g, 'و');
}

function stripArabicPrefix(w) {
  let s = w;
  if (s.length >= 4 && (s[0] === 'و' || s[0] === 'ف')) {
    s = s.slice(1);
  }
  if (s.length >= 5 && s.startsWith('ال')) {
    s = s.slice(2);
  }
  return s;
}

function boundedEditDistance(a, b, maxD) {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxD) return maxD + 1;
  if (a === b) return 0;
  if (lb >= 63) return maxD + 1;
  let prev = ED_PREV;
  let curr = ED_CURR;
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      let v = prev[j] + 1;
      const ins = curr[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      if (ins < v) v = ins;
      if (sub < v) v = sub;
      curr[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > maxD) return maxD + 1;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[lb];
}

function wordSimilarity(qw, qSkel, qStem, qStemSkel, aw, aSkel, aStem, aStemSkel, allowFuzzy) {
  if (aw === qw || aSkel === qSkel) return 1.0;
  if (qw.length >= 3 && qw.endsWith('ه') && aw === qw.slice(0, -1) + 'ت') return 0.98;
  if (aw.length >= 3 && aw.endsWith('ه') && qw === aw.slice(0, -1) + 'ت') return 0.98;
  if (qStem.length >= 3 && (aStem === qStem || aStemSkel === qStemSkel)) return 0.92;
  if (qw.length >= 3 && (aw.startsWith(qw) || aSkel.startsWith(qSkel))) return 0.86;
  if (qStem.length >= 3 && (aStem.startsWith(qStem) || aStemSkel.startsWith(qStemSkel))) return 0.82;
  if (qStem.length >= 3 && (aStem.includes(qStem) || aStemSkel.includes(qStemSkel))) return 0.77;
  if (allowFuzzy && qStem.length >= 4 && aStem.length >= 3 && qStem.charCodeAt(0) === aStem.charCodeAt(0)) {
    const maxD = qStem.length >= 6 ? 2 : 1;
    if (Math.abs(qStem.length - aStem.length) <= maxD) {
      const d1 = boundedEditDistance(qStem, aStem, maxD);
      if (d1 <= maxD) {
        const suffixMatch = qStem.length >= 4 && aStem.length >= 4 && qStem.slice(-2) === aStem.slice(-2);
        return (d1 === 1 ? 0.76 : 0.65) + (suffixMatch ? 0.12 : 0);
      }
    }
    if (Math.abs(qStemSkel.length - aStemSkel.length) <= maxD) {
      const d2 = boundedEditDistance(qStemSkel, aStemSkel, maxD);
      if (d2 <= maxD) {
        const suffixMatch = qStem.length >= 4 && aStem.length >= 4 && qStem.slice(-2) === aStem.slice(-2);
        return (d2 === 1 ? 0.74 : 0.63) + (suffixMatch ? 0.12 : 0);
      }
    }
  }
  return 0;
}

export function invalidateAyahSearchIndex() {
  ayahSearchIndex = null;
  ayahSearchCache.clear();
}

function buildEntriesFromSurahs(surahs) {
  const entries = [];
  for (const s of surahs) {
    const sNum = s.number;
    const meta = getSurahMeta(sNum);
    const sName = s.name || meta.name;
    const sEn = s.englishName || meta.englishName;
    for (const a of s.ayahs || []) {
      let text = a.text || '';
      if (sNum !== 1 && sNum !== 9 && a.numberInSurah === 1) {
        text = stripBismillah(text);
      }
      const n1 = normAyahCommon(text, false);
      const n2 = normAyahCommon(text, true);
      const words = n2.split(' ').filter(Boolean);
      const skels = words.map(wordToSkeleton);
      const stems = words.map(stripArabicPrefix);
      const stemSkels = stems.map(wordToSkeleton);
      const key = skels.join(' ');
      const compact = key.replace(/\s+/g, '');
      entries.push({
        surah: sNum,
        surahName: sName,
        surahEn: sEn,
        ayah: a.numberInSurah,
        page: a.page || getSurahStartPage(sNum),
        text,
        n1,
        n2,
        key,
        compact,
        words,
        skels,
        stems,
        stemSkels,
      });
    }
  }
  return entries;
}

async function ensureAyahSearchIndex() {
  if (ayahSearchIndex && ayahSearchIndex.length >= 6000) return ayahSearchIndex;
  if (ayahIndexPromise) return ayahIndexPromise;

  ayahIndexPromise = (async () => {
    try {
      let surahs = await getAllCachedSurahs();
      // If full 114-surah offline cache isn't complete yet and we're online, download once so ALL 6,236 ayahs are searchable!
      if (surahs.length < 114 && typeof navigator !== 'undefined' && navigator.onLine !== false) {
        const ok = await downloadFullQuranOffline().catch(() => false);
        if (ok) {
          surahs = await getAllCachedSurahs();
        }
      }
      if (!surahs || surahs.length === 0) return [];
      const entries = buildEntriesFromSurahs(surahs);
      if (entries.length >= 6000) {
        ayahSearchIndex = entries;
      }
      return entries;
    } catch {
      return [];
    } finally {
      ayahIndexPromise = null;
    }
  })();

  return ayahIndexPromise;
}

/**
 * Pre-warm the 6,236-ayah search index in memory during idle time so the first search is instant.
 */
export function warmAyahSearchIndex() {
  if (ayahSearchIndex && ayahSearchIndex.length >= 6000) return;
  getAllCachedSurahs()
    .then((surahs) => {
      if (surahs && surahs.length >= 114 && !ayahSearchIndex) {
        ayahSearchIndex = buildEntriesFromSurahs(surahs);
      }
    })
    .catch(() => {});
}

/**
 * Smart offline search across all 6,236 ayahs:
 * - Full Uthmani-to-Imla'i normalization (ىٰ medial->ا / final->ي, وٰ->ا, ءَا->ا, open ت->ه, dagger alef, small yeh/waw)
 * - Joins separated Arabic proclitics ("و اتاكم" -> "واتاكم", "و الله" -> "والله")
 * - Phonetic skeleton + spaceless matching ("ماشاء الله", "لااله الا الله", "الليل اذا يغشى")
 * - Intent-aware multi-word & fuzzy typo matching ("واتيناكم من كل ما سالتموه" -> 14:34 وَءَاتَىٰكُم مِّن كُلِّ مَا سَأَلْتُمُوهُ)
 */
export async function searchAyahs(query, limit = 35) {
  const qBase = normAyahCommon(query, false);
  const qExpanded = normAyahCommon(query, true);
  const qWords = qExpanded.split(' ').filter(Boolean);
  const qKey = qWords.map(wordToSkeleton).join(' ');
  const qCompact = qKey.replace(/\s+/g, '');
  if (!qBase || qBase.length < 2) return [];

  const cacheKey = `${qExpanded}|${limit}`;
  if (ayahSearchCache.has(cacheKey)) {
    return ayahSearchCache.get(cacheKey);
  }

  const index = await ensureAyahSearchIndex();
  if (index.length > 0) {
    const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const scored = [];
    const seen = new Set();
    const qBasePad = ' ' + qBase;
    const qKeyPad = ' ' + qKey;

    // Pass 1: Exact Imla'i, Uthmani-expanded, Phonetic Skeleton, and Spaceless matching
    for (let i = 0; i < index.length; i++) {
      const e = index[i];
      let score = 0;
      const hitN1 = e.n1.includes(qBase);
      const hitN2 = e.n2.includes(qBase) || (qExpanded !== qBase && e.n2.includes(qExpanded));
      if (hitN1 || hitN2) {
        const atBoundary = (' ' + e.n1).includes(qBasePad) || (' ' + e.n2).includes(qBasePad);
        score = atBoundary ? 1050 : 940;
        if (e.n1.startsWith(qBase) || e.n2.startsWith(qBase)) score += 50;
      } else if (qKey.length >= 2 && e.key.includes(qKey)) {
        const atBoundary = (' ' + e.key).includes(qKeyPad);
        if (atBoundary || qWords.length > 1 || qKey.length >= 6) {
          score = atBoundary ? 860 : 790;
        }
      } else if (qCompact.length >= 5 && e.compact.includes(qCompact)) {
        score = 760;
      }
      if (score > 0) {
        scored.push({ e, score });
        seen.add(i);
      }
    }

    // Pass 2: Always enrich with similar / root / prefix / fuzzy matches from the very first word
    // Strict 28ms time budget + zero-alloc edit distance so typing & backspacing stay 120fps!
    if (scored.length < limit) {
      const qMeta = qWords.map((w) => {
        const sk = wordToSkeleton(w);
        const st = stripArabicPrefix(w);
        const stSk = wordToSkeleton(st);
        const weight = AYAH_STOP_WORDS.has(w) ? 0.45 : w.length >= 5 ? 2.0 : 1.3;
        return { w, sk, st, stSk, weight };
      });
      const totalWeight = qMeta.reduce((acc, m) => acc + m.weight, 0);
      const allowFuzzy = qWords.length > 1 || (qWords[0] && qWords[0].length >= 4);

      if (totalWeight > 0) {
        const nowFn = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now();
        for (let i = 0; i < index.length; i++) {
          if ((i & 255) === 255 && nowFn() - tStart > 28) break;
          if (seen.has(i)) continue;
          const e = index[i];
          const awLen = e.words.length;
          let matchedWeight = 0;
          let matchedCount = 0;
          let lastPos = -1;
          let inOrderHits = 0;
          let strongWordHits = 0;

          for (let qi = 0; qi < qMeta.length; qi++) {
            const qm = qMeta[qi];
            let bestSim = 0;
            let bestPos = -1;
            for (let j = 0; j < awLen; j++) {
              const sim = wordSimilarity(
                qm.w, qm.sk, qm.st, qm.stSk,
                e.words[j], e.skels[j], e.stems[j], e.stemSkels[j],
                allowFuzzy
              );
              if (sim > bestSim) {
                bestSim = sim;
                bestPos = j;
                if (sim >= 0.99) break;
              }
            }
            if (bestSim >= 0.60) {
              matchedWeight += qm.weight * bestSim;
              matchedCount++;
              if (qm.weight > 0.5) strongWordHits++;
              if (bestPos > lastPos) {
                inOrderHits++;
                lastPos = bestPos;
              }
            }
          }

          const ratio = matchedWeight / totalWeight;
          const ok =
            qMeta.length === 1
              ? matchedCount === 1 && ratio >= 0.62
              : ratio >= 0.52 && (strongWordHits >= 1 || matchedCount >= 2);
          if (ok) {
            const orderBonus = qMeta.length > 1 ? (inOrderHits / qMeta.length) * 120 : 0;
            const score = Math.round(ratio * 600 + orderBonus);
            scored.push({ e, score });
          }
        }
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const result = scored.slice(0, limit).map((x) => x.e);
    if (ayahSearchCache.size >= MAX_AYAH_SEARCH_CACHE) {
      const oldest = ayahSearchCache.keys().next().value;
      ayahSearchCache.delete(oldest);
    }
    ayahSearchCache.set(cacheKey, result);
    return result;
  }

  // Online fallback if IndexedDB unavailable
  if (typeof navigator !== 'undefined' && navigator.onLine !== false) {
    try {
      const json = await fetchJsonWithTimeout(
        `${BASE_URL}/search/${encodeURIComponent(qBase)}/all/quran-simple-clean`,
        6500
      );
      const rawMatches = json?.data?.matches;
      if (Array.isArray(rawMatches)) {
        return rawMatches.slice(0, limit).map((m) => {
          const sNum = m.surah?.number || 1;
          const meta = getSurahMeta(sNum);
          return {
            surah: sNum,
            surahName: m.surah?.name || meta.name,
            surahEn: m.surah?.englishName || meta.englishName,
            ayah: m.numberInSurah || 1,
            page: getSurahStartPage(sNum),
            text: m.text || '',
          };
        });
      }
    } catch {
      // Offline
    }
  }
  return [];
}

/**
 * Resolve a Mushaf page number (1..604) to a { surah, ayah } pair for deep-linking.
 */
export async function resolvePageToSurahAyah(pageNum) {
  const safePage = Math.max(1, Math.min(604, parseInt(pageNum, 10) || 1));
  try {
    const cached = getPageSync(safePage) || (await getPage(safePage));
    const first = cached?.ayahs?.[0];
    if (first?.surah?.number) {
      return { surah: first.surah.number, ayah: first.numberInSurah || 1 };
    }
  } catch {
    // Fallback to nearest surah start page
  }
  let bestSurah = 1;
  for (let s = 1; s <= 114; s++) {
    const sp = SURAH_START_PAGES[String(s)];
    if (sp && sp <= safePage) bestSurah = s;
  }
  return { surah: bestSurah, ayah: 1 };
}

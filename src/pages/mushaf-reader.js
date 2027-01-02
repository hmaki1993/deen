/**
 * دين — Mushaf Page-by-Page Reader
 * - Smooth horizontal snap paging across all 604 pages
 * - O(1) DOM windowing via loadedPages Set (zero 604-iteration loops)
 * - Single delegated touch/click/long-press handler on viewport (zero listener duplication)
 * - Lazy word-span wrapping ONLY in Memorize Mode (90% fewer DOM nodes in reading mode)
 * - Exact ayah jump support for Last Read & Bookmarks
 * - Leak-proof observers, speech engine, WakeLock, and VolumeControl cleanup
 */

import { t, getLang } from '../i18n/index.js';
import {
  getPage,
  getPageSync,
  getSurahStartPage,
  getPageForAyah,
  getPageForAyahSync,
  getSurah,
  getSurahSync,
  getSurahMeta,
  getSurahMetaForPage,
  getJuzForPage,
  downloadFullQuranOffline,
  getAyahTafsir,
} from '../api/quran.js';
import { formatNum, toArabicNum, renderAyahMedallion, escapeHtml } from '../utils/helpers.js';
import { shareAyahAsCard } from '../utils/ayah-share.js';
import { audioPlayer } from '../api/audio.js';
import {
  renderAudioPlayer,
  initAudioPlayerEvents,
  updateAudioPlayerUI,
  scrollMushafViewportToPage,
} from '../components/audio-player.js';
import {
  renderReciterModal,
  initReciterModalEvents,
  openReciterModal,
  closeReciterModal,
} from '../components/reciter-modal.js';
import {
  saveLastRead,
  getLastRead,
  addBookmark,
  getBookmarks,
  removeBookmark,
  isBookmarked,
  saveParentalLock,
  updateParentalLockProgress,
  verifyParentalPin,
  getParentalLock,
  clearParentalLock,
  isFullQuranDownloaded,
} from '../utils/storage.js';
import {
  cleanUthmaniDisplayText,
  normalizeArabicWords,
  normalizeArabicForMatching,
  stripBismillah,
  matchAyahPrefix,
  compareTexts,
  calcSimilarity,
} from '../utils/arabic.js';
import {
  createSpeechController,
  renderMemorizeDock,
  renderPinModal,
  wrapWordsInElement,
  unwrapWordsInElement,
} from '../utils/memorize-engine.js';
import { enableWakeLock, disableWakeLock } from '../utils/wakelock.js';
import { showToast } from '../utils/toast.js';
import rotateScreenIconUrl from '../icons/rotate-screen.png';

let isMounted = false;
let activeSurahNum = 1;
let activePageNum = 1;
let pendingHighlightAyah = null; // { surahNum, ayahNum, spotlight? }
let searchSpotlightTimer = null;
let activeSpotlightEls = [];
let activeSpotlightContainer = null;

function clearSearchSpotlight() {
  if (searchSpotlightTimer) {
    clearTimeout(searchSpotlightTimer);
    searchSpotlightTimer = null;
  }
  for (const el of activeSpotlightEls) {
    el?.classList.remove('ayah-search-spotlight');
  }
  if (activeSpotlightContainer && !lastSelectedAyahEl) {
    activeSpotlightContainer.classList.remove('mushaf-has-focus');
  }
  activeSpotlightEls = [];
  activeSpotlightContainer = null;
}

function centerAyahInsideWrapper(firstEl, wrapperEl, behavior = 'smooth') {
  if (!firstEl) return;
  if (wrapperEl && wrapperEl.scrollHeight > wrapperEl.clientHeight + 4) {
    const elRect = firstEl.getBoundingClientRect();
    const wrapRect = wrapperEl.getBoundingClientRect();
    const targetTop =
      elRect.top - wrapRect.top + wrapperEl.scrollTop - wrapperEl.clientHeight / 2 + elRect.height / 2;
    const maxScroll = Math.max(0, wrapperEl.scrollHeight - wrapperEl.clientHeight);
    wrapperEl.scrollTo({
      top: Math.max(0, Math.min(maxScroll, targetTop)),
      behavior,
    });
  } else {
    firstEl.scrollIntoView({ behavior, block: 'center', inline: 'nearest' });
  }
}

function scrollAndSpotlightAyah(surahNum, ayahNum, wrapperEl) {
  clearSearchSpotlight();
  const scope = wrapperEl || document;
  let els = Array.from(
    scope.querySelectorAll(`.mushaf-ayah[data-surah="${surahNum}"][data-ayah="${ayahNum}"]`)
  );
  if (!els.length) {
    const byId = document.getElementById(`ayah-${surahNum}-${ayahNum}`);
    if (byId) els = [byId];
  }
  if (!els.length) return false;

  for (const el of els) {
    el.classList.add('ayah-search-spotlight');
  }
  const containerEl = els[0].closest('.mushaf-text-container');
  if (containerEl) {
    containerEl.classList.add('mushaf-has-focus');
    activeSpotlightContainer = containerEl;
  }
  activeSpotlightEls = els;

  requestAnimationFrame(() => {
    centerAyahInsideWrapper(els[0], wrapperEl, 'smooth');
  });

  searchSpotlightTimer = setTimeout(() => {
    clearSearchSpotlight();
  }, 2800);
  return true;
}

let orientationResizeHandler = null;
let orientationResizeObserver = null;
let orientationMediaQuery = null;
let orientationMediaHandler = null;
let orientationNeighborTimer = null;
let fontsLoadingDoneHandler = null;
let pendingMushafWindowTheme = null;
let windowBgSyncTimer = null;
let stageSlots = { prev: null, curr: null, next: null };
let stageAnimating = false;
let stageAnimTimer = null;
let pendingStageFinish = null;
let mushafLandscapeMode = false;

function getAyahElements(surahNum, ayahNum, scope = document) {
  return Array.from(
    scope.querySelectorAll(`.mushaf-ayah[data-surah="${surahNum}"][data-ayah="${ayahNum}"]`)
  );
}

function setMushafOrientation(landscape) {
  mushafLandscapeMode = Boolean(landscape);
  const btn = document.getElementById('btn-mushaf-rotate');
  if (btn) btn.classList.toggle('is-rotated', mushafLandscapeMode);
  try {
    window.Capacitor?.Plugins?.DeenSystem?.setOrientation?.({
      mode: mushafLandscapeMode ? 'landscape' : 'portrait',
    })?.catch?.(() => {});
  } catch {}
}
let mushafZoom = 1.0;
const MUSHAF_ZOOM_STOPS = [1.0, 1.3, 1.6, 1.9, 2.2];
const MUSHAF_ZOOM_MIN = MUSHAF_ZOOM_STOPS[0];
const MUSHAF_ZOOM_MAX = MUSHAF_ZOOM_STOPS[MUSHAF_ZOOM_STOPS.length - 1];

function nearestZoomStopIdx(val) {
  const num = Number(val) || 1.0;
  let bestIdx = 0;
  let bestDiff = Math.abs(num - MUSHAF_ZOOM_STOPS[0]);
  for (let i = 1; i < MUSHAF_ZOOM_STOPS.length; i++) {
    const diff = Math.abs(num - MUSHAF_ZOOM_STOPS[i]);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function triggerZoomHaptic(style = 'step') {
  try {
    const plugin = window.Capacitor?.Plugins?.DeenSystem;
    if (plugin?.hapticTick) {
      plugin.hapticTick({ style }).catch(() => {});
      return;
    }
  } catch {}
  try {
    if (navigator.vibrate) navigator.vibrate(style === 'bound' ? 18 : 12);
  } catch {}
}
const loadedPages = new Set();
const pageCache = new Map();
const pageFitCache = new Map();
const MAX_LOCAL_PAGE_CACHE = 80;
const tafsirMemCache = new Map();
const MAX_TAFSIR_MEM_CACHE = 200;
function setTafsirMemCache(key, value) {
  if (tafsirMemCache.size >= MAX_TAFSIR_MEM_CACHE) {
    const firstKey = tafsirMemCache.keys().next().value;
    if (firstKey !== undefined) tafsirMemCache.delete(firstKey);
  }
  tafsirMemCache.set(key, value);
}
let warmWindowTimer = null;
let offlinePrefetchTimer = null;
let mountDeferredRaf = null;
let zoomPersistTimer = null;
let zoomNeighborTimer = null;
let zoomPillTimer = null;
let themeSnapRaf = null;
let pinchResetTimer = null;
let pinchRafId = null;
let swipeRafId = null;
let pressTimer = null;
let scrubRafId = null;
let toolsSheetCloseTimer = null;

let selectedAyahData = null;
let lastSelectedAyahEl = null;
let lastSelectedContainerEl = null;

// Memorization State
let isMemorizeMode = false;
let currentMemorizeIndex = 0;
let pageAyahs = [];
let speechController = null;
let sessionTargetWords = [];
let sessionTargetMapping = [];
let sessionBlockedBridgeIndices = new Set();
let sessionMaxTargetReached = 0;
let revealedWordCount = 0;
let sessionSpokenOffset = 0;
let lastObservedSpokenCount = 0;
let lastActiveMemorizeEl = null;
let pendingAutoFlipResume = false;
let autoFlipMemorizeTimer = null;

// Parental Lock State
let isParentalLocked = false;
let pendingPinAction = null; // 'lock' | 'unlock' | 'hint' | 'exit' | 'back'
let autoSaveReadTimer = null;

function getLocalizedSurahTitle(surahNum) {
  const meta = getSurahMeta(surahNum);
  return getLang() === 'ar' ? meta.name : meta.englishName;
}

const MUSHAF_THEME_ICONS = {
  madinah: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
  sepia: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
  night: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>`,
  oled: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/></svg>`,
};

const MUSHAF_THEMES = [
  { id: 'madinah', labelAr: 'المدينة', labelEn: 'Madinah', swatch: '#FBF5E6', ink: '#16120B', paper: '#FBF5E6', isLight: true },
  { id: 'sepia', labelAr: 'دافئ', labelEn: 'Sepia', swatch: '#F3E7CE', ink: '#2A1F12', paper: '#F5EAD4', isLight: true },
  { id: 'night', labelAr: 'ليلي', labelEn: 'Night', swatch: '#111318', ink: '#E7E1D3', paper: '#0F131A', isLight: false },
  { id: 'oled', labelAr: 'أسود', labelEn: 'OLED', swatch: '#000000', ink: '#DDD5C3', paper: '#000000', isLight: false },
];

const MUSHAF_STYLES = [
  { id: 'madinah-emerald', labelAr: 'زمردي', labelEn: 'Emerald', dot1: '#1F6E56' },
  { id: 'tajweed', labelAr: 'قرمزي', labelEn: 'Crimson', dot1: '#8E2434' },
  { id: 'shamrali-egypt', labelAr: 'عنبري', labelEn: 'Amber', dot1: '#9B5B24' },
  { id: 'indopak', labelAr: 'نيلي', labelEn: 'Indigo', dot1: '#2B4C7E' },
  { id: 'tahajjud-bold', labelAr: 'سادة', labelEn: 'Plain', dot1: '#8E8A80', isPlain: true },
];

function getActiveMushafStyle() {
  return document.querySelector('.page--mushaf-reader')?.dataset?.mushafStyle || getInitialMushafStyle();
}

function isTajweedStyle(styleId) {
  return styleId !== 'tahajjud-bold';
}

function getActiveEdition() {
  return 'uthmani';
}

function getPageCacheKey(pageNum, edition = getActiveEdition()) {
  return `${edition}:${pageNum}`;
}

function getCachedPageLocal(pageNum, edition = getActiveEdition()) {
  return pageCache.get(getPageCacheKey(pageNum, edition));
}

function getInitialMushafStyle() {
  try {
    const saved = localStorage.getItem('deen-mushaf-style');
    if (saved && MUSHAF_STYLES.some((s) => s.id === saved)) return saved;
  } catch {}
  return 'madinah-emerald';
}

/**
 * Lightweight, zero-shaping-break Dar Al-Maarifah Tajweed Colorizer (CSS color-only spans):
 * - Red/Crimson (.tj-madd): Madd letters carrying U+0653 (ـٓ)
 * - Emerald Green (.tj-ghunnah): Noon / Meem with Shaddah (نّ / مّ)
 * - Sky/Royal Blue (.tj-qalqalah): Qalqalah letters (ق ط ب ج د) carrying Sukun (ْ or ۡ)
 * - Soft Gray (.tj-silent): Silent alif / rounded zero (U+06DF)
 */
function formatAyahTajweedHtml(rawText) {
  if (!rawText) return '';
  let out = cleanUthmaniDisplayText(rawText)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  // 1. Madd (letter + optional marks + maddah U+0653 + optional marks)
  out = out.replace(/([\u0621-\u064A\u0670-\u0671][\u064B-\u0652\u0670]*\u0653[\u064B-\u0652\u0670]*)/g, '<span class="tj-madd">$1</span>');
  // 2. Ghunnah (Noon or Meem with Shaddah U+0651 + vowel)
  out = out.replace(/([نم]\u0651[\u064B-\u0650\u0670]?)/g, '<span class="tj-ghunnah">$1</span>');
  // 3. Qalqalah (ق ط ب ج د with Sukun U+0652 or U+06E1)
  out = out.replace(/([قطبجد][\u0652\u06E1])/g, '<span class="tj-qalqalah">$1</span>');
  // 4. Silent Alif / Rounded Zero (ا۟)
  out = out.replace(/(ا\u06DF)/g, '<span class="tj-silent">$1</span>');
  return out;
}

function syncTajweedMarkupOnSlot(slotEl, isTajweed) {
  if (!slotEl || !slotEl.dataset.loaded || isMemorizeMode) return;
  slotEl.querySelectorAll('.mushaf-ayah').forEach((ayahEl) => {
    const body = ayahEl.querySelector('.mushaf-ayah-body');
    const raw = ayahEl.dataset.segtext || ayahEl.dataset.text || '';
    if (!body || !raw) return;
    if (isTajweed) {
      if (!body.dataset.tajweed) {
        body.innerHTML = formatAyahTajweedHtml(raw);
        body.dataset.tajweed = '1';
      }
    } else if (body.dataset.tajweed) {
      body.textContent = raw;
      delete body.dataset.tajweed;
    }
  });
}

function syncMushafWindowBg(themeId) {
  const th = MUSHAF_THEMES.find((t) => t.id === themeId);
  if (!th) return;
  const sysTheme = th.isLight ? 'light' : 'dark';
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', th.paper);
  // Paint html, body & #app immediately so NO black line/flash can ever show behind WebView during rotation
  document.documentElement.style.backgroundColor = th.paper;
  document.body.style.backgroundColor = th.paper;
  const appEl = document.getElementById('app');
  if (appEl) appEl.style.backgroundColor = th.paper;
  try {
    window.Capacitor?.Plugins?.DeenSystem?.setWindowBackground?.({ color: th.paper }).catch?.(() => {});
    window.Capacitor?.Plugins?.DeenSystem?.setSystemTheme?.({ theme: sysTheme }).catch?.(() => {});
  } catch {
    // Ignore on web
  }
}

function scheduleMushafWindowBgSync(themeId, delayMs = 700) {
  pendingMushafWindowTheme = themeId;
  if (windowBgSyncTimer) clearTimeout(windowBgSyncTimer);
  windowBgSyncTimer = setTimeout(() => {
    windowBgSyncTimer = null;
    if (isMounted && pendingMushafWindowTheme) {
      const target = pendingMushafWindowTheme;
      pendingMushafWindowTheme = null;
      syncMushafWindowBg(target);
    }
  }, delayMs);
}

function flushMushafWindowBgSync() {
  if (windowBgSyncTimer) {
    clearTimeout(windowBgSyncTimer);
    windowBgSyncTimer = null;
  }
  if (isMounted && pendingMushafWindowTheme) {
    const target = pendingMushafWindowTheme;
    pendingMushafWindowTheme = null;
    syncMushafWindowBg(target);
  }
}

function restoreAppWindowTheme() {
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const appTheme = isLight ? 'light' : 'dark';
  const barBg = isLight ? '#F7F5F0' : '#0E0F11';
  const winBg = isLight ? '#F7F5F0' : '#0A0A0F';
  document.documentElement.style.backgroundColor = '';
  document.body.style.backgroundColor = '';
  const appEl = document.getElementById('app');
  if (appEl) appEl.style.backgroundColor = '';
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', barBg);
  try {
    window.Capacitor?.Plugins?.DeenSystem?.setWindowBackground?.({ color: winBg }).catch?.(() => {});
    window.Capacitor?.Plugins?.DeenSystem?.setSystemTheme?.({ theme: appTheme }).catch?.(() => {});
  } catch {
    // Ignore on web
  }
}

function getInitialMushafTheme() {
  try {
    const saved = localStorage.getItem('deen-mushaf-theme');
    if (MUSHAF_THEMES.some((th) => th.id === saved)) return saved;
  } catch {}
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'madinah' : 'night';
}

function formatHizbQuarterBadge(hizbQuarter) {
  const q = ((hizbQuarter - 1) % 4);
  const hizb = Math.ceil(hizbQuarter / 4);
  const isAr = getLang() === 'ar';
  if (!isAr) return `${t('quran_hizb')} ${hizb}`;
  const quarterPrefix = q === 1 ? '¼ ' : q === 2 ? '½ ' : q === 3 ? '¾ ' : '';
  return `${quarterPrefix}${t('quran_hizb')} ${toArabicNum(hizb)}`;
}

/**
 * Luxury Minimal Royal Madinah Surah Plaque — sleek, slim, high-craft (36px height).
 */
function renderMadinahSurahBanner(surah) {
  const meta = getSurahMeta(surah.number) || {};
  const isMeccan = (meta.revelationType || surah.revelationType || '').toLowerCase() === 'meccan';
  const typeLabel = getLang() === 'ar' ? (isMeccan ? 'مكية' : 'مدنية') : (isMeccan ? 'Meccan' : 'Medinan');
  const ayahCount = meta.numberOfAyahs || surah.numberOfAyahs || '';
  const countLabel = ayahCount
    ? (getLang() === 'ar' ? `${toArabicNum(ayahCount)} آية` : `${ayahCount} Ayahs`)
    : '';

  return `
    <div class="mushaf-surah-header mushaf-royal-plaque">
      <span class="mushaf-royal-plaque__wing mushaf-royal-plaque__wing--r" aria-hidden="true">
        <svg viewBox="0 0 36 18" width="28" height="14" fill="none">
          <path d="M2 9 C10 2, 18 2, 26 9 C18 16, 10 16, 2 9 Z" stroke="currentColor" stroke-width="1.2" opacity="0.7"/>
          <path d="M26 9 L34 9" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
          <circle cx="14" cy="9" r="2.2" fill="currentColor" opacity="0.85"/>
        </svg>
      </span>
      <span class="mushaf-royal-plaque__meta">${typeLabel}</span>
      <h2>${surah.name}</h2>
      <span class="mushaf-royal-plaque__meta">${countLabel}</span>
      <span class="mushaf-royal-plaque__wing mushaf-royal-plaque__wing--l" aria-hidden="true">
        <svg viewBox="0 0 36 18" width="28" height="14" fill="none">
          <path d="M34 9 C26 2, 18 2, 10 9 C18 16, 26 16, 34 9 Z" stroke="currentColor" stroke-width="1.2" opacity="0.7"/>
          <path d="M10 9 L2 9" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
          <circle cx="22" cy="9" r="2.2" fill="currentColor" opacity="0.85"/>
        </svg>
      </span>
    </div>
  `;
}

function updateMushafChromeMeta(pageNum, pageData) {
  const subEl = document.getElementById('mushaf-header-sub');
  const firstAyah = pageData?.ayahs?.[0];
  const lastAyah = pageData?.ayahs?.[pageData.ayahs.length - 1];
  const juz = lastAyah?.juz || firstAyah?.juz;
  const isAr = getLang() === 'ar';

  if (subEl) {
    const pageStr = isAr ? `ص ${toArabicNum(pageNum)}` : `P. ${pageNum}`;
    const juzStr = juz ? (isAr ? ` • ${t('quran_juz')} ${toArabicNum(juz)}` : ` • ${t('quran_juz')} ${juz}`) : '';
    subEl.textContent = `${pageStr}${juzStr}`;
  }

  const slider = document.getElementById('mushaf-page-slider');
  if (slider && document.activeElement !== slider) {
    slider.value = String(pageNum);
  }
  const pagePill = document.getElementById('mushaf-bottom-page-label');
  if (pagePill) {
    pagePill.textContent = isAr
      ? `${toArabicNum(pageNum)} / ${toArabicNum(604)}`
      : `${pageNum} / 604`;
  }
}

function configureStageSlot(el, role, pageNum) {
  if (!el) return;
  el.className = `mushaf-page-container mushaf-slot-${role}`;
  el.dataset.slot = role;
  if (pageNum < 1 || pageNum > 604) {
    el.style.display = 'none';
    el.removeAttribute('id');
    delete el.dataset.page;
    delete el.dataset.side;
    delete el.dataset.loaded;
    el.innerHTML = '';
    return;
  }
  el.style.display = '';
  const prevPage = parseInt(el.dataset.page, 10);
  el.id = `page-wrapper-${pageNum}`;
  el.dataset.page = String(pageNum);
  el.dataset.side = pageNum % 2 === 1 ? 'odd' : 'even';
  if (prevPage !== pageNum) {
    if (el._fitRO) {
      el._fitRO.disconnect();
      el._fitRO = null;
    }
    el.innerHTML = '';
    delete el.dataset.loaded;
    el.style.removeProperty('--mushaf-fit-fs');
    el.scrollTop = 0;
  }
}

function rebuildLoadedPagesSet() {
  loadedPages.clear();
  for (const slot of [stageSlots.prev, stageSlots.curr, stageSlots.next]) {
    if (slot && slot.dataset.loaded && slot.dataset.page) {
      loadedPages.add(parseInt(slot.dataset.page, 10));
    }
  }
}

function warmPageWindow(centerPage) {
  // 1. Ensure current page is rendered immediately
  if (stageSlots.curr) {
    configureStageSlot(stageSlots.curr, 'curr', centerPage);
    if (!stageSlots.curr.dataset.loaded) loadPageContent(centerPage, stageSlots.curr);
  }

  // 2. Stagger neighbor DOM rendering across separate frames so neither swipe nor settle ever drops a frame!
  const warmNext = () => {
    if (!isMounted || activePageNum !== centerPage || stageAnimating) return;
    if (stageSlots.next) {
      const nextPg = centerPage + 1;
      const alreadyReady =
        nextPg <= 604 &&
        parseInt(stageSlots.next.dataset.page, 10) === nextPg &&
        stageSlots.next.dataset.loaded === 'true';
      if (!alreadyReady) {
        configureStageSlot(stageSlots.next, 'next', nextPg);
        if (nextPg <= 604) loadPageContent(nextPg, stageSlots.next);
      }
    }
    rebuildLoadedPagesSet();
  };

  const warmPrev = () => {
    if (!isMounted || activePageNum !== centerPage || stageAnimating) return;
    if (stageSlots.prev) {
      const prevPg = centerPage - 1;
      const alreadyReady =
        prevPg >= 1 &&
        parseInt(stageSlots.prev.dataset.page, 10) === prevPg &&
        stageSlots.prev.dataset.loaded === 'true';
      if (!alreadyReady) {
        configureStageSlot(stageSlots.prev, 'prev', prevPg);
        if (prevPg >= 1) loadPageContent(prevPg, stageSlots.prev);
      }
    }
    rebuildLoadedPagesSet();
  };

  // Next page first (most common reading direction), then prev page on a subsequent frame
  requestAnimationFrame(() => {
    warmNext();
    setTimeout(() => {
      requestAnimationFrame(warmPrev);
    }, 32);
  });

  // 3. Silently prefetch data for nearby pages into RAM cache without blocking UI frames
  const prefetchData = () => {
    if (!isMounted || activePageNum !== centerPage) return;
    const edition = getActiveEdition();
    const dataStart = Math.max(1, centerPage - 3);
    const dataEnd = Math.min(604, centerPage + 6);
    for (let p = dataStart; p <= dataEnd; p++) {
      if (!getCachedPageLocal(p, edition)) {
        getPage(p, edition)
          .then((d) => {
            if (isMounted && d) cachePageLocally(p, d, edition);
          })
          .catch(() => {});
      }
    }
  };
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(prefetchData, { timeout: 220 });
  } else {
    setTimeout(prefetchData, 90);
  }
}

function rotateStageSlots(delta) {
  const stage = document.getElementById('mushaf-stage');
  if (!stage || !stageSlots.curr) return;

  const nextActive = Math.min(604, Math.max(1, activePageNum + delta));
  if (nextActive === activePageNum) return;
  activePageNum = nextActive;

  // Rotate DOM nodes in-place: the page the user just swiped to is ALREADY rendered — zero re-render!
  let recycledSlot = null;
  if (delta === 1) {
    recycledSlot = stageSlots.prev;
    stageSlots.prev = stageSlots.curr;
    stageSlots.curr = stageSlots.next;
    stageSlots.next = recycledSlot;
  } else if (delta === -1) {
    recycledSlot = stageSlots.next;
    stageSlots.next = stageSlots.curr;
    stageSlots.curr = stageSlots.prev;
    stageSlots.prev = recycledSlot;
  }

  // Synchronously swap slot classes & reset stage transform in the EXACT same frame (0.2ms, zero flash!)
  // Do NOT wipe recycledSlot.innerHTML here — defer heavy DOM teardown/build until after this frame paints!
  stage.style.transition = 'none';
  stage.style.transform = 'translate3d(0, 0, 0)';

  if (stageSlots.prev) {
    stageSlots.prev.className = 'mushaf-page-container mushaf-slot-prev';
    stageSlots.prev.dataset.slot = 'prev';
    if (activePageNum - 1 < 1) stageSlots.prev.style.display = 'none';
    else stageSlots.prev.style.display = '';
  }
  if (stageSlots.curr) {
    stageSlots.curr.className = 'mushaf-page-container mushaf-slot-curr';
    stageSlots.curr.dataset.slot = 'curr';
    stageSlots.curr.style.display = '';
  }
  if (stageSlots.next) {
    stageSlots.next.className = 'mushaf-page-container mushaf-slot-next';
    stageSlots.next.dataset.slot = 'next';
    if (activePageNum + 1 > 604) stageSlots.next.style.display = 'none';
    else stageSlots.next.style.display = '';
  }

  if (stageSlots.curr && (parseInt(stageSlots.curr.dataset.page, 10) !== activePageNum || !stageSlots.curr.dataset.loaded)) {
    configureStageSlot(stageSlots.curr, 'curr', activePageNum);
    loadPageContent(activePageNum, stageSlots.curr);
  }
  rebuildLoadedPagesSet();

  // Defer non-visual chrome/context/audio sync & recycled neighbor rendering off the swap frame!
  const targetPageForPost = activePageNum;
  requestAnimationFrame(() => {
    if (isMounted && activePageNum === targetPageForPost) {
      updateInstantChromeForPage(targetPageForPost);
    }
  });
  if (warmWindowTimer) clearTimeout(warmWindowTimer);
  warmWindowTimer = setTimeout(() => {
    warmWindowTimer = null;
    if (!isMounted || activePageNum !== targetPageForPost) return;
    if (stageSlots.prev && stageSlots.prev.scrollTop > 0) stageSlots.prev.scrollTop = 0;
    if (stageSlots.next && stageSlots.next.scrollTop > 0) stageSlots.next.scrollTop = 0;
    syncActivePageContext(targetPageForPost);
    if (isMemorizeMode) {
      resetMemorizeForPage(targetPageForPost);
      if (isParentalLocked) {
        updateParentalLockProgress(0, targetPageForPost);
      }
      if (pendingAutoFlipResume) {
        pendingAutoFlipResume = false;
        startListening();
      }
    }
    warmPageWindow(targetPageForPost);
  }, 70);
}

function animateStageToNeighbor(delta, durationMs = 200) {
  const stage = document.getElementById('mushaf-stage');
  if (!stage) return false;
  const target = activePageNum + delta;
  if (target < 1 || target > 604) return false;

  // Commit any previous in-flight page turn cleanly first so rapid flicks NEVER drop or stutter!
  if (stageAnimating && pendingStageFinish) {
    pendingStageFinish();
  }
  if (stageAnimTimer) {
    clearTimeout(stageAnimTimer);
    stageAnimTimer = null;
  }

  // Ensure neighbor slot is loaded BEFORE sliding so the incoming page is already crisp!
  const targetSlot = delta > 0 ? stageSlots.next : stageSlots.prev;
  if (targetSlot) {
    configureStageSlot(targetSlot, delta > 0 ? 'next' : 'prev', target);
    if (!targetSlot.dataset.loaded) loadPageContent(target, targetSlot);
  }

  // Smooth Apple Books / iOS 120fps GPU page-turn slide (permanent GPU layer, zero willChange churn!)
  const endPct = delta > 0 ? 100 : -100;
  stageAnimating = true;
  stage.classList.add('is-swiping');
  stage.classList.toggle('is-flipping-next', delta > 0);
  stage.classList.toggle('is-flipping-prev', delta < 0);

  let settled = false;
  const finalizeTurn = () => {
    if (settled) return;
    settled = true;
    if (stageAnimTimer) {
      clearTimeout(stageAnimTimer);
      stageAnimTimer = null;
    }
    stageAnimating = false;
    pendingStageFinish = null;
    stage.classList.remove('is-swiping', 'is-flipping-next', 'is-flipping-prev');
    stage.style.transition = 'none';
    stage.style.transform = 'translate3d(0, 0, 0)';
    if (isMounted) rotateStageSlots(delta);
  };

  pendingStageFinish = finalizeTurn;

  const applyTransition = () => {
    if (settled || !isMounted) return;
    stage.style.transition = `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`;
    stage.style.transform = `translate3d(${endPct}%, 0, 0)`;
    const onEnd = (ev) => {
      if (ev && ev.target !== stage) return;
      stage.removeEventListener('transitionend', onEnd);
      finalizeTurn();
    };
    stage.addEventListener('transitionend', onEnd);
    stageAnimTimer = setTimeout(() => {
      stage.removeEventListener('transitionend', onEnd);
      finalizeTurn();
    }, durationMs + 45);
  };

  // If already interactively dragged, animate immediately from finger's exact pixel; otherwise start next rAF without forced reflow!
  if (stage.style.transform && stage.style.transform !== 'translate3d(0, 0, 0)' && stage.style.transform !== 'translate3d(0px, 0, 0)') {
    applyTransition();
  } else {
    stage.style.transition = 'none';
    stage.style.transform = 'translate3d(0, 0, 0)';
    requestAnimationFrame(() => applyTransition());
  }
  return true;
}

function updateInstantChromeForPage(pageNum) {
  const isAr = getLang() === 'ar';
  const surahMeta = getSurahMetaForPage(pageNum);
  const juz = getJuzForPage(pageNum);
  const titleEl = document.getElementById('mushaf-surah-title');
  if (titleEl && surahMeta) {
    titleEl.textContent = isAr ? surahMeta.name : surahMeta.englishName;
  }
  const subEl = document.getElementById('mushaf-header-sub');
  if (subEl) {
    const pageStr = isAr ? `ص ${toArabicNum(pageNum)}` : `P. ${pageNum}`;
    const juzStr = isAr ? `${t('quran_juz')} ${toArabicNum(juz)}` : `${t('quran_juz')} ${juz}`;
    subEl.textContent = `${pageStr} • ${juzStr}`;
  }
  const slider = document.getElementById('mushaf-page-slider');
  if (slider && document.activeElement !== slider) {
    slider.value = String(pageNum);
  }
  const pagePill = document.getElementById('mushaf-bottom-page-label');
  if (pagePill) {
    pagePill.textContent = isAr
      ? `${toArabicNum(pageNum)} / ${toArabicNum(604)}`
      : `${pageNum} / 604`;
  }
}

function jumpToMushafPage(targetPage, smooth = false) {
  const clamped = Math.min(604, Math.max(1, Math.round(targetPage)));
  const stage = document.getElementById('mushaf-stage');
  if (!stage || !stageSlots.curr) return false;

  if (clamped === activePageNum && stageSlots.curr.dataset.loaded) {
    return false;
  }

  // Smooth GPU slide when stepping to immediate neighbor
  if (smooth && Math.abs(clamped - activePageNum) === 1 && !stageAnimating) {
    return animateStageToNeighbor(clamped - activePageNum, 200);
  }

  // Cancel any in-flight stage animation
  if (stageAnimTimer) {
    clearTimeout(stageAnimTimer);
    stageAnimTimer = null;
  }
  stageAnimating = false;
  pendingStageFinish = null;
  stage.classList.remove('is-swiping');
  stage.style.transition = 'none';
  stage.style.transform = 'translate3d(0, 0, 0)';

  activePageNum = clamped;
  clearSearchSpotlight();
  updateInstantChromeForPage(clamped);

  // Instant 0ms swap of center slot
  configureStageSlot(stageSlots.curr, 'curr', clamped);
  stageSlots.curr.scrollTop = 0;
  if (!stageSlots.curr.dataset.loaded) {
    loadPageContent(clamped, stageSlots.curr);
  }
  syncActivePageContext(clamped);

  // Defer neighbor slot rendering so rapid arrow/slider jumps never block on off-screen pages
  if (warmWindowTimer) clearTimeout(warmWindowTimer);
  warmWindowTimer = setTimeout(() => {
    warmWindowTimer = null;
    if (isMounted && activePageNum === clamped) {
      warmPageWindow(clamped);
    }
  }, 60);
  return true;
}

function syncActivePageContext(pageNum) {
  const pageData = getCachedPageLocal(pageNum);
  if (!pageData || !Array.isArray(pageData.ayahs) || pageData.ayahs.length === 0) return;

  const hasCurrentSurah = pageData.ayahs.some((a) => a.surah.number === activeSurahNum);
  if (!hasCurrentSurah) {
    activeSurahNum = pageData.ayahs[0].surah.number;
  }

  const titleEl = document.getElementById('mushaf-surah-title');
  if (titleEl) {
    titleEl.textContent = getLocalizedSurahTitle(activeSurahNum);
  }
  updateMushafChromeMeta(pageNum, pageData);
  updateHeaderBookmarkState(pageNum);

  if (!audioPlayer.isPlaying && audioPlayer.surahNumber !== activeSurahNum) {
    const targetSurah = activeSurahNum;
    getSurah(targetSurah)
      .then((surq) => {
        if (!isMounted || audioPlayer.isPlaying || activeSurahNum !== targetSurah) return;
        audioPlayer.init(surq.ayahs, surq.number, (state) => updateAudioPlayerUI(state));
      })
      .catch(() => {});
  }

  // Debounced auto-save of "Last Read" so reading progress is never lost on exit!
  if (autoSaveReadTimer) clearTimeout(autoSaveReadTimer);
  autoSaveReadTimer = setTimeout(() => {
    if (!isMounted || activePageNum !== pageNum) return;
    // Never overwrite a manual stop-mark on the same page with the page's first ayah
    const prevLastRead = getLastRead();
    if (prevLastRead && prevLastRead.isManual && prevLastRead.pageNumber === pageNum) return;
    const targetAyah =
      pageData.ayahs.find((a) => a.surah.number === activeSurahNum) || pageData.ayahs[0];
    if (!targetAyah) return;
    let cleanText = targetAyah.text || '';
    if (
      targetAyah.numberInSurah === 1 &&
      targetAyah.surah.number !== 1 &&
      targetAyah.surah.number !== 9
    ) {
      cleanText = stripBismillah(cleanText);
    }
    const snippet = cleanText.length > 38 ? `${cleanText.substring(0, 38)}...` : cleanText;
    saveLastRead(
      targetAyah.surah.number,
      targetAyah.surah.name,
      targetAyah.numberInSurah,
      snippet,
      pageNum,
      false
    );
    try {
      const compactAyahs = pageData.ayahs.map((a) => ({
        text: a.text || '',
        numberInSurah: a.numberInSurah || 1,
        juz: a.juz || 1,
        surahNumber: a.surah?.number || targetAyah.surah.number,
        surahName: a.surah?.name || targetAyah.surah.name,
      }));
      window.Capacitor?.Plugins?.DeenSystem?.syncWidgetMushafPage?.({
        pageNum,
        surahNum: targetAyah.surah.number,
        surahName: targetAyah.surah.name,
        ayahNum: targetAyah.numberInSurah,
        juzNum: targetAyah.juz || 1,
        ayahs: compactAyahs,
      })?.catch?.(() => {});
    } catch {
      // Ignore on web
    }
  }, 850);
}

function cachePageLocally(pageNum, data, edition = getActiveEdition()) {
  const key = getPageCacheKey(pageNum, edition);
  if (pageCache.has(key)) pageCache.delete(key);
  pageCache.set(key, data);
  if (pageCache.size > MAX_LOCAL_PAGE_CACHE) {
    const oldest = pageCache.keys().next().value;
    pageCache.delete(oldest);
  }
}

export async function render(container, surahNumber, targetAyahNumber = null, startInMemorize = false) {
  cleanup();
  isMounted = true;

  activeSurahNum = surahNumber || 1;
  activePageNum = getSurahStartPage(activeSurahNum);
  let resolvedPageSync = !targetAyahNumber || targetAyahNumber <= 1;
  if (!resolvedPageSync) {
    const syncExactPage = getPageForAyahSync(activeSurahNum, targetAyahNumber);
    if (syncExactPage) {
      activePageNum = syncExactPage;
      resolvedPageSync = true;
    }
  }

  const initialLock = getParentalLock();
  if (!targetAyahNumber && initialLock && initialLock.surahNumber === activeSurahNum && initialLock.pageNum) {
    activePageNum = initialLock.pageNum;
  }

  const spotlightReq = window.__deenSpotlightAyah;
  window.__deenSpotlightAyah = null;

  pendingHighlightAyah = targetAyahNumber
    ? { surahNum: activeSurahNum, ayahNum: targetAyahNumber, spotlight: true }
    : (spotlightReq && Number.isFinite(spotlightReq.surahNum)
      ? { surahNum: spotlightReq.surahNum, ayahNum: spotlightReq.ayahNum || 1, spotlight: true }
      : null);

  // Open directly in pure distraction-free full-page Mushaf mode (tap anywhere to show floating controls)
  document.body.classList.add('fullscreen-mushaf');

  // Non-blocking screen wake lock
  enableWakeLock();

  const dir = getLang() === 'ar' ? 'rtl' : 'ltr';
  const isAr = getLang() === 'ar';
  const initialPaperTheme = getInitialMushafTheme();
  const initialMushafStyle = getInitialMushafStyle();
  // Sync html/body/#app/native window background IMMEDIATELY before first paint
  syncMushafWindowBg(initialPaperTheme);

  container.innerHTML = `
    <div class="page page--mushaf-reader page-enter" data-mushaf-theme="${initialPaperTheme}" data-mushaf-style="${initialMushafStyle}">
      <div class="mushaf-header">
        <button id="quran-back-btn" class="icon-btn" aria-label="${t('back')}">
          <svg class="icon-back-arrow" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
        </button>
        <button id="mushaf-title-trigger" class="mushaf-header__title-stack" type="button" aria-label="${t('quran_title')}">
          <h1 class="page-title" id="mushaf-surah-title">${getLocalizedSurahTitle(activeSurahNum)}</h1>
          <span class="mushaf-header__sub" id="mushaf-header-sub">${isAr ? `ص ${toArabicNum(activePageNum)}` : `P. ${activePageNum}`}</span>
        </button>
        <div class="mushaf-header__actions">
          <button id="btn-play-page" class="icon-btn" aria-label="${t('quran_play_surah')}" title="${t('quran_play_surah')}">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20"></polygon></svg>
          </button>
          <button id="btn-mushaf-bookmarks" class="icon-btn" aria-label="${t('quran_bookmarks')}" title="${t('quran_bookmarks')}">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
          </button>
          <button id="btn-mushaf-rotate" class="icon-btn" aria-label="${isAr ? 'تدوير المصحف' : 'Rotate Mushaf'}" title="${isAr ? 'تدوير المصحف' : 'Rotate Mushaf'}">
            <span class="mushaf-icon-mask" style="-webkit-mask-image: url('${rotateScreenIconUrl}'); mask-image: url('${rotateScreenIconUrl}');" aria-hidden="true"></span>
          </button>
          <button id="btn-mushaf-appearance" class="icon-btn" aria-label="${isAr ? 'مظهر المصحف' : 'Appearance'}" title="${isAr ? 'مظهر المصحف' : 'Mushaf Appearance'}">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
          </button>
          <button id="btn-switch-read" class="icon-btn" aria-label="${t('quran_memorize')}" title="${t('quran_memorize')}">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/>
              <path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 23h8"/>
            </svg>
          </button>
          <button id="btn-reciter" class="icon-btn" aria-label="${t('quran_reciter')}" title="${t('quran_reciter')}">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
              <circle cx="12" cy="7" r="4"></circle>
            </svg>
          </button>
        </div>
      </div>

      <div class="mushaf-viewport" id="mushaf-viewport" dir="rtl">
        <div class="mushaf-stage" id="mushaf-stage">
          <div class="mushaf-page-container mushaf-slot-prev" data-slot="prev"></div>
          <div class="mushaf-page-container mushaf-slot-curr" data-slot="curr"></div>
          <div class="mushaf-page-container mushaf-slot-next" data-slot="next"></div>
        </div>
      </div>

      <div class="mushaf-scrub-preview" id="mushaf-scrub-preview" dir="${dir}" aria-hidden="true">
        <span class="mushaf-scrub-preview__surah" id="mushaf-scrub-surah"></span>
        <span class="mushaf-scrub-preview__meta" id="mushaf-scrub-meta"></span>
      </div>

      <div class="mushaf-zoom-pill" id="mushaf-zoom-pill" aria-hidden="true"></div>

      <div class="mushaf-bottom-bar" id="mushaf-bottom-bar" dir="rtl">
        <button id="mushaf-prev-page" class="mushaf-nav-btn" type="button" aria-label="${isAr ? 'الصفحة السابقة' : 'Previous Page'}">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
        </button>
        <div class="mushaf-scrubber-wrap">
          <input type="range" id="mushaf-page-slider" class="mushaf-page-slider" min="1" max="604" value="${activePageNum}" dir="rtl" aria-label="${isAr ? 'الانتقال إلى صفحة' : 'Jump to page'}" />
          <span class="mushaf-bottom-page-label" id="mushaf-bottom-page-label" dir="${dir}">${isAr ? `${toArabicNum(activePageNum)} / ${toArabicNum(604)}` : `${activePageNum} / 604`}</span>
        </div>
        <button id="mushaf-next-page" class="mushaf-nav-btn" type="button" aria-label="${isAr ? 'الصفحة التالية' : 'Next Page'}">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
        </button>
      </div>

      <div id="mushaf-tools-sheet" class="mushaf-tools-sheet hidden" dir="${dir}">
        <div id="mushaf-sheet-backdrop" class="mushaf-sheet-backdrop"></div>
        <div class="mushaf-sheet-card mushaf-theme-dock-card mushaf-ios-sheet" role="dialog" aria-label="${isAr ? 'مظهر المصحف' : 'Mushaf Appearance'}">
          <div class="mushaf-sheet-handle"></div>

          <div class="mushaf-appearance-head">
            <span class="mushaf-appearance-head__title">${isAr ? 'مظهر المصحف' : 'Mushaf Appearance'}</span>
            <button type="button" id="mushaf-appearance-close" class="mushaf-ios-close-btn" aria-label="${isAr ? 'إغلاق' : 'Close'}">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
            </button>
          </div>

          <div class="mushaf-sheet-section-flat">
            <div class="mushaf-sheet-group__head">
              <span class="mushaf-ios-section__title">${isAr ? 'حجم الخط والتكبير' : 'Text Size'}</span>
              <button type="button" id="mushaf-zoom-reset-btn" class="mushaf-zoom-step-val mushaf-zoom-badge" aria-label="${isAr ? 'إعادة للوضع الطبيعي' : 'Reset zoom'}">${isAr ? '١٠٠٪' : '100%'}</button>
            </div>
            <div class="mushaf-zoom-bar" role="group" aria-label="${isAr ? 'التكبير والتصغير' : 'Zoom controls'}">
              <button type="button" id="mushaf-zoom-out-btn" class="mushaf-zoom-step-btn" aria-label="${isAr ? 'تصغير' : 'Zoom out'}">${isAr ? 'أ' : 'A'}</button>
              <input type="range" id="mushaf-zoom-slider" class="mushaf-zoom-slider" min="100" max="220" step="2" value="${Math.round(mushafZoom * 100)}" dir="ltr" aria-label="${isAr ? 'نسبة التكبير' : 'Zoom level'}" />
              <button type="button" id="mushaf-zoom-in-btn" class="mushaf-zoom-step-btn" aria-label="${isAr ? 'تكبير' : 'Zoom in'}">${isAr ? 'أ' : 'A'}</button>
            </div>
          </div>

          <div class="mushaf-ios-sep"></div>

          <div class="mushaf-sheet-section-flat">
            <div class="mushaf-sheet-group__head">
              <span class="mushaf-ios-section__title">${isAr ? 'لون الورق' : 'Paper Tone'}</span>
            </div>
            <div class="mushaf-theme-grid">
              ${MUSHAF_THEMES.map(
                (th) => `
                <button type="button" class="mushaf-theme-chip ${th.id === initialPaperTheme ? 'active' : ''}" data-paper-theme="${th.id}" style="--chip-bg:${th.swatch};--chip-ink:${th.ink};" title="${isAr ? th.labelAr : th.labelEn}" aria-label="${isAr ? th.labelAr : th.labelEn}">
                  <span class="mushaf-theme-orb" aria-hidden="true">${MUSHAF_THEME_ICONS[th.id] || ''}</span>
                  <span class="mushaf-theme-chip__label">${isAr ? th.labelAr : th.labelEn}</span>
                </button>
              `
              ).join('')}
            </div>
          </div>

          <div class="mushaf-ios-sep"></div>

          <div class="mushaf-sheet-section-flat">
            <div class="mushaf-sheet-group__head">
              <span class="mushaf-ios-section__title">${isAr ? 'ألوان المصحف' : 'Mushaf Palette'}</span>
            </div>
            <div class="mushaf-style-carousel" id="mushaf-style-carousel">
              ${MUSHAF_STYLES.map(
                (st) => `
                <button type="button" class="mushaf-style-card ${st.id === initialMushafStyle ? 'active' : ''}" data-style-id="${st.id}" style="--sw-color:${st.dot1};" aria-label="${isAr ? st.labelAr : st.labelEn}">
                  <span class="mushaf-style-swatch${st.isPlain ? ' is-plain' : ''}" aria-hidden="true"></span>
                  <span class="mushaf-style-card__name">${isAr ? st.labelAr : st.labelEn}</span>
                </button>
              `
              ).join('')}
            </div>
          </div>
        </div>
      </div>

      <div id="mushaf-jumper-sheet" class="mushaf-tools-sheet hidden" dir="${dir}">
        <div id="mushaf-jumper-backdrop" class="mushaf-sheet-backdrop"></div>
        <div class="mushaf-sheet-card mushaf-ios-sheet mushaf-jumper-card" role="dialog" aria-label="${isAr ? 'الانتقال السريع' : 'Quick Jump'}">
          <div class="mushaf-sheet-handle"></div>
          <div class="mushaf-ios-section__title" style="margin-bottom:10px;">${isAr ? 'الانتقال السريع للسورة أو الصفحة' : 'Quick Jump to Surah or Page'}</div>
          <div class="mushaf-jumper-page-row">
            <input type="number" id="mushaf-jump-page-input" class="search-input" min="1" max="604" inputmode="numeric" placeholder="${isAr ? 'رقم الصفحة (١ - ٦٠٤)...' : 'Page (1 - 604)...'}" />
            <button type="button" id="mushaf-jump-page-go" class="btn btn--primary">${isAr ? 'انتقال' : 'Go'}</button>
          </div>
          <div class="mushaf-jumper-list" id="mushaf-jumper-list"></div>
        </div>
      </div>

      ${renderAudioPlayer()}
      ${renderReciterModal()}
      ${renderMemorizeDock()}
      ${renderPinModal()}
    </div>

    <div id="ayah-context-menu" class="ayah-context-menu hidden" dir="${dir}">
      <div class="context-menu-backdrop" id="ctx-backdrop"></div>
      <div class="context-menu-bubble" id="ctx-bubble">
        <button id="bubble-play-btn" class="bubble-btn">
          <span class="btn-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20"/></svg></span>
          <span class="btn-label">${t('quran_play_short')}</span>
        </button>
        <div class="bubble-separator"></div>
        <button id="bubble-bookmark-btn" class="bubble-btn">
          <span class="btn-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg></span>
          <span class="btn-label">${t('quran_bookmark_short')}</span>
        </button>
        <div class="bubble-separator"></div>
        <button id="bubble-copy-btn" class="bubble-btn">
          <span class="btn-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></span>
          <span class="btn-label">${isAr ? 'نسخ' : 'Copy'}</span>
        </button>
        <div class="bubble-separator"></div>
        <button id="bubble-share-card-btn" class="bubble-btn">
          <span class="btn-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg></span>
          <span class="btn-label">${t('quran_share_card')}</span>
        </button>
        <div class="bubble-separator"></div>
        <button id="bubble-tafsir-btn" class="bubble-btn">
          <span class="btn-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg></span>
          <span class="btn-label">${isAr ? 'تفسير' : 'Tafsir'}</span>
        </button>
      </div>
    </div>

    <div id="mushaf-tafsir-sheet" class="mushaf-tools-sheet hidden" dir="${dir}">
      <div id="tafsir-sheet-backdrop" class="mushaf-sheet-backdrop"></div>
      <div class="mushaf-sheet-card mushaf-tafsir-card" role="dialog" aria-label="${isAr ? 'تفسير الآية' : 'Ayah Tafsir'}">
        <div class="mushaf-tafsir-head">
          <div class="mushaf-tafsir-head__info">
            <div class="mushaf-tafsir-title" id="tafsir-sheet-title"></div>
            <div class="mushaf-tafsir-source" id="tafsir-sheet-source"></div>
          </div>
          <div class="mushaf-tafsir-head__actions">
            <div class="mushaf-tafsir-fs-group" role="group" aria-label="${isAr ? 'حجم خط التفسير' : 'Tafsir Font Size'}">
              <button type="button" id="tafsir-fs-dec" class="mushaf-tafsir-fs-btn" aria-label="${isAr ? 'تصغير خط التفسير' : 'Smaller Tafsir font'}">A−</button>
              <button type="button" id="tafsir-fs-inc" class="mushaf-tafsir-fs-btn" aria-label="${isAr ? 'تكبير خط التفسير' : 'Larger Tafsir font'}">A+</button>
            </div>
            <button type="button" id="tafsir-sheet-close" class="mushaf-tafsir-close deen-close-btn" aria-label="Close">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
            </button>
          </div>
        </div>

        <div class="mushaf-tafsir-scroll" id="tafsir-sheet-scroll">
          <div class="mushaf-tafsir-ayah-card">
            <div class="mushaf-tafsir-ayah" id="tafsir-sheet-ayah"></div>
          </div>
          <div class="mushaf-tafsir-body-card">
            <div class="mushaf-tafsir-body-head">
              <span class="mushaf-tafsir-body-label">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
                <span id="tafsir-body-label">${isAr ? 'التفسير الميسر' : 'Tafsir'}</span>
              </span>
              <button type="button" id="tafsir-copy-btn" class="mushaf-tafsir-copy-btn" aria-label="${isAr ? 'نسخ التفسير' : 'Copy Tafsir'}">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                <span>${isAr ? 'نسخ' : 'Copy'}</span>
              </button>
            </div>
            <div class="mushaf-tafsir-body" id="tafsir-sheet-body"></div>
          </div>
        </div>

        <div class="mushaf-tafsir-footer">
          <button type="button" id="tafsir-prev-ayah" class="mushaf-tafsir-foot-btn">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${isAr ? 'M9 18l6-6-6-6' : 'M15 18l-6-6 6-6'}"/></svg>
            <span>${isAr ? 'الآية السابقة' : 'Previous Ayah'}</span>
          </button>
          <button type="button" id="tafsir-next-ayah" class="mushaf-tafsir-foot-btn">
            <span>${isAr ? 'الآية التالية' : 'Next Ayah'}</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${isAr ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6'}"/></svg>
          </button>
        </div>
      </div>
    </div>

    <div id="mushaf-bookmarks-sheet" class="mushaf-tools-sheet hidden" dir="${dir}">
      <div id="bookmarks-sheet-backdrop" class="mushaf-sheet-backdrop"></div>
      <div class="mushaf-sheet-card mushaf-bookmarks-card" role="dialog" aria-label="${t('quran_bookmarks')}">
        <div class="mushaf-sheet-handle"></div>
        <div class="mushaf-tafsir-head">
          <div>
            <div class="mushaf-tafsir-title">${t('quran_bookmarks')}</div>
            <div class="mushaf-tafsir-source" id="bookmarks-sheet-count"></div>
          </div>
          <button type="button" id="bookmarks-sheet-close" class="mushaf-tafsir-close deen-close-btn" aria-label="Close">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>
        <button type="button" id="btn-bookmark-current-page" class="mushaf-bookmark-page-btn">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
          <span>${t('quran_bookmark_this_page')}</span>
        </button>
        <div class="mushaf-bookmarks-list" id="mushaf-bookmarks-list"></div>
      </div>
    </div>
  `;

  // Resolve exact page if jumping to a specific bookmarked / last-read ayah not yet in RAM
  if (!resolvedPageSync && targetAyahNumber && targetAyahNumber > 1) {
    try {
      const exactPage = await getPageForAyah(activeSurahNum, targetAyahNumber);
      if (!isMounted) return;
      activePageNum = exactPage;
    } catch {
      // Keep surah start page
    }
  }

  bindHeaderAndModalEvents(container);
  initAudioPlayerEvents();
  initContextMenuEvents();

  const viewport = document.getElementById('mushaf-viewport');
  const stage = document.getElementById('mushaf-stage');
  if (!viewport || !stage) return;

  stageSlots = {
    prev: stage.querySelector('.mushaf-slot-prev'),
    curr: stage.querySelector('.mushaf-slot-curr'),
    next: stage.querySelector('.mushaf-slot-next'),
  };
  viewport._goToPage = (pageNum, smooth = false) => jumpToMushafPage(pageNum, smooth);

  setupDelegatedViewportEvents(viewport);

  // Immediately mount & render active page on Frame 1 (0ms!)
  configureStageSlot(stageSlots.curr, 'curr', activePageNum);
  configureStageSlot(stageSlots.prev, 'prev', activePageNum - 1);
  configureStageSlot(stageSlots.next, 'next', activePageNum + 1);
  if (stageSlots.curr) {
    loadPageContent(activePageNum, stageSlots.curr);
  }

  // Defer secondary setup (neighbor warm-up, reciter modal, audio surah preload) off Frame 1
  if (mountDeferredRaf) cancelAnimationFrame(mountDeferredRaf);
  mountDeferredRaf = requestAnimationFrame(() => {
    mountDeferredRaf = null;
    if (!isMounted) return;
    warmPageWindow(activePageNum);
    initReciterModalEvents(
      (shouldAutoPlay) => {
        if (shouldAutoPlay) {
          const targetSurah = Number(audioPlayer?.surahNumber) || activeSurahNum || 1;
          audioPlayer.playFullSurah(targetSurah);
        } else {
          audioPlayer.switchReciter();
        }
      },
      () => activeSurahNum
    );

    const syncSurah = getSurahSync(activeSurahNum);
    if (syncSurah) {
      if (!audioPlayer.isPlaying || audioPlayer.surahNumber !== activeSurahNum) {
        audioPlayer.init(syncSurah.ayahs, syncSurah.number, (state) => updateAudioPlayerUI(state));
        updateAudioPlayerUI({
          surahNumber: syncSurah.number,
          currentAyah: null,
          isPlaying: false,
          isSurahMode: false,
        });
      }
    } else {
      getSurah(activeSurahNum)
        .then((surq) => {
          if (!isMounted) return;
          if (!audioPlayer.isPlaying || audioPlayer.surahNumber !== activeSurahNum) {
            audioPlayer.init(surq.ayahs, surq.number, (state) => updateAudioPlayerUI(state));
            updateAudioPlayerUI({
              surahNumber: surq.number,
              currentAyah: null,
              isPlaying: false,
              isSurahMode: false,
            });
          }
        })
        .catch((e) => console.warn('Error preloading surah for audio:', e));
    }
  });

  // Silently cache all 604 pages offline into IndexedDB once so future page flips NEVER wait on network!
  if (!isFullQuranDownloaded()) {
    offlinePrefetchTimer = setTimeout(() => {
      if (isMounted) {
        downloadFullQuranOffline().catch(() => {});
      }
    }, 1400);
  }

  // Resume parental lock session automatically if active for this surah (or explicit /memorize route)
  const savedLock = getParentalLock();
  if (startInMemorize || (savedLock && savedLock.surahNumber === activeSurahNum)) {
    setTimeout(() => {
      if (isMounted && !isMemorizeMode) {
        toggleMemorizeMode(true);
      }
    }, 350);
  }
}

function bindHeaderAndModalEvents(container) {
  document.getElementById('quran-back-btn')?.addEventListener('click', (e) => {
    e.preventDefault();
    if (isMemorizeMode && isParentalLocked) {
      showPinModal('back');
    } else {
      window.location.hash = '#/quran';
    }
  });

  document.getElementById('btn-reciter')?.addEventListener('click', openReciterModal);
  document.getElementById('btn-switch-read')?.addEventListener('click', () => toggleMemorizeMode());

  // Mushaf Appearance & Quick Tools Bottom Sheet (Apple Books inspired, 0ms instant)
  const toolsSheet = document.getElementById('mushaf-tools-sheet');
  let toolsSheetOpenedAt = 0;
  const runInstantThemeSnap = (fn) => {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    fn();
    if (themeSnapRaf) cancelAnimationFrame(themeSnapRaf);
    themeSnapRaf = requestAnimationFrame(() => {
      themeSnapRaf = null;
      root.classList.remove('theme-switching');
    });
  };
  const openToolsSheet = (e) => {
    if (e) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      e.stopPropagation();
    }
    if (!toolsSheet) return;
    if (toolsSheetCloseTimer) {
      clearTimeout(toolsSheetCloseTimer);
      toolsSheetCloseTimer = null;
    }
    toolsSheetOpenedAt = performance.now();
    toolsSheet.classList.remove('hidden');
    void toolsSheet.offsetWidth;
    toolsSheet.classList.add('active');
  };
  const closeToolsSheet = (e) => {
    if (e) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      e.stopPropagation();
    }
    if (!toolsSheet || !toolsSheet.classList.contains('active')) return;
    if (e && performance.now() - toolsSheetOpenedAt < (e.type === 'click' ? 280 : 80)) return;
    toolsSheet.classList.remove('active');
    flushMushafWindowBgSync();
    if (toolsSheetCloseTimer) clearTimeout(toolsSheetCloseTimer);
    toolsSheetCloseTimer = setTimeout(() => {
      toolsSheetCloseTimer = null;
      if (toolsSheet && !toolsSheet.classList.contains('active')) {
        toolsSheet.classList.add('hidden');
      }
    }, 130);
  };
  const appearanceBtn = document.getElementById('btn-mushaf-appearance');
  appearanceBtn?.addEventListener('pointerdown', openToolsSheet);
  appearanceBtn?.addEventListener('click', (e) => {
    if (e.detail === 0) openToolsSheet(e);
  });
  const sheetBackdrop = document.getElementById('mushaf-sheet-backdrop');
  sheetBackdrop?.addEventListener('pointerdown', closeToolsSheet);
  sheetBackdrop?.addEventListener('click', closeToolsSheet);
  const appearanceCloseBtn = document.getElementById('mushaf-appearance-close');
  appearanceCloseBtn?.addEventListener('pointerdown', closeToolsSheet);
  appearanceCloseBtn?.addEventListener('click', closeToolsSheet);

  // Wire #mushaf-title-trigger -> Quick Surah / Page Jumper sheet!
  const jumperSheet = document.getElementById('mushaf-jumper-sheet');
  const jumperList = document.getElementById('mushaf-jumper-list');
  const jumperInput = document.getElementById('mushaf-jump-page-input');
  const closeJumper = () => {
    if (!jumperSheet) return;
    jumperSheet.classList.remove('active');
    jumperSheet.classList.add('hidden');
  };
  document.getElementById('mushaf-title-trigger')?.addEventListener('click', () => {
    if (isMemorizeMode && isParentalLocked) {
      showPinModal('unlock');
      return;
    }
    if (!jumperSheet || !jumperList) return;
    const isArLang = getLang() === 'ar';
    if (!jumperList.dataset.populated) {
      let rows = '';
      for (let s = 1; s <= 114; s++) {
        const meta = getSurahMeta(s);
        const startPg = getSurahStartPage(s);
        const label = isArLang ? meta.name : meta.englishName;
        rows += `<button type="button" class="mushaf-jumper-item" data-jump-page="${startPg}" data-jump-surah="${s}">
          <span class="mushaf-jumper-item__num">${formatNum(s)}</span>
          <span class="mushaf-jumper-item__name">${escapeHtml(label)}</span>
          <span class="mushaf-jumper-item__page">${isArLang ? `ص ${toArabicNum(startPg)}` : `P. ${startPg}`}</span>
        </button>`;
      }
      jumperList.innerHTML = rows;
      jumperList.dataset.populated = '1';
      jumperList.addEventListener(
        'pointerdown',
        (ev) => {
          const item = ev.target.closest('.mushaf-jumper-item');
          if (!item) return;
          const pg = parseInt(item.dataset.jumpPage, 10);
          if (pg >= 1 && pg <= 604 && !getPageSync(pg)) {
            getPage(pg).catch(() => {});
          }
        },
        { passive: true }
      );
      jumperList.addEventListener('click', (ev) => {
        const item = ev.target.closest('.mushaf-jumper-item');
        if (!item) return;
        const pg = parseInt(item.dataset.jumpPage, 10) || 1;
        const sNum = parseInt(item.dataset.jumpSurah, 10) || 1;
        activeSurahNum = sNum;
        closeJumper();
        jumpToMushafPage(pg, false);
      });
    }
    jumperList.querySelectorAll('.mushaf-jumper-item').forEach((el) => {
      el.classList.toggle('active', parseInt(el.dataset.jumpSurah, 10) === activeSurahNum);
    });
    if (jumperInput) jumperInput.value = '';
    jumperSheet.classList.remove('hidden');
    jumperSheet.classList.add('active');
    const activeItem = jumperList.querySelector('.mushaf-jumper-item.active');
    if (activeItem) {
      requestAnimationFrame(() => activeItem.scrollIntoView({ block: 'center', behavior: 'auto' }));
    }
  });
  document.getElementById('mushaf-jumper-backdrop')?.addEventListener('click', closeJumper);
  const goJumpPage = () => {
    const val = parseInt(jumperInput?.value, 10);
    if (!Number.isFinite(val) || val < 1 || val > 604) {
      const isArLang = getLang() === 'ar';
      showToast(isArLang ? 'أدخل رقم صفحة بين ١ و ٦٠٤' : 'Enter a page between 1 and 604', 'error', 1800);
      return;
    }
    closeJumper();
    jumpToMushafPage(val, false);
  };
  document.getElementById('mushaf-jump-page-go')?.addEventListener('click', goJumpPage);
  jumperInput?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') goJumpPage(); });

  // Paper Theme Picker (Madinah Parchment / Sepia / Night / OLED) — 1-frame instant CSS variable swap
  const themeChips = container.querySelectorAll('.mushaf-theme-chip');
  themeChips.forEach((chip) => {
    chip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      e.stopPropagation();
      const chosen = chip.dataset.paperTheme;
      if (!chosen) return;
      themeChips.forEach((c) => c.classList.toggle('active', c === chip));
      const pageRoot = container.querySelector('.page--mushaf-reader');
      if (pageRoot && pageRoot.dataset.mushafTheme !== chosen) {
        runInstantThemeSnap(() => {
          pageRoot.dataset.mushafTheme = chosen;
        });
        requestAnimationFrame(() => {
          if (!isMounted) return;
          const th = MUSHAF_THEMES.find((m) => m.id === chosen);
          if (th) {
            document.documentElement.style.backgroundColor = th.paper;
            document.body.style.backgroundColor = th.paper;
            const appEl = document.getElementById('app');
            if (appEl) appEl.style.backgroundColor = th.paper;
          }
          scheduleMushafWindowBgSync(chosen, 350);
          try { localStorage.setItem('deen-mushaf-theme', chosen); } catch {}
        });
      }
    });
  });

  // Pre-warm all bundled Mushaf edition fonts silently in background so switching editions is 0ms instant!
  if (document.fonts && document.fonts.load) {
    try {
      document.fonts.load('700 20px "Amiri"', 'بِسْمِ');
      document.fonts.load('400 20px "Amiri Quran"', 'ۖ');
    } catch {}
    setTimeout(() => {
      try {
        document.fonts.load('400 18px "Uthmanic Hafs"', 'بِسْمِ');
      } catch {}
    }, 300);
  }
  if (document.fonts) {
    if (fontsLoadingDoneHandler && document.fonts.removeEventListener) {
      document.fonts.removeEventListener('loadingdone', fontsLoadingDoneHandler);
    }
    fontsLoadingDoneHandler = () => {
      if (!isMounted) return;
      pageFitCache.clear();
      requestAnimationFrame(() => {
        if (!isMounted) return;
        for (const slot of [stageSlots.curr, stageSlots.prev, stageSlots.next]) {
          if (slot && slot.dataset.loaded === 'true') {
            autoFitMushafPage(slot, mushafZoom > 1.0, false, true);
          }
        }
      });
    };
    document.fonts.addEventListener?.('loadingdone', fontsLoadingDoneHandler);
  }

  // Mushaf Palette Picker — literal 0ms pure CSS variable swap (zero reflow, zero DOM churn!)
  const styleCarousel = container.querySelector('#mushaf-style-carousel');
  const styleCards = container.querySelectorAll('.mushaf-style-card');
  if (styleCarousel && styleCards.length) {
    styleCarousel.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const card = e.target.closest('.mushaf-style-card');
      if (!card) return;
      e.preventDefault();
      e.stopPropagation();
      const chosenStyle = card.dataset.styleId;
      if (!chosenStyle) return;
      const pageRoot = container.querySelector('.page--mushaf-reader');
      if (pageRoot && pageRoot.dataset.mushafStyle === chosenStyle) return;

      styleCards.forEach((c) => c.classList.toggle('active', c === card));
      if (pageRoot) {
        runInstantThemeSnap(() => {
          pageRoot.dataset.mushafStyle = chosenStyle;
        });
      }
      requestAnimationFrame(() => {
        try { localStorage.setItem('deen-mushaf-style', chosenStyle); } catch {}
      });
    });
  }

  // Bottom Page Scrubber & Prev/Next Page Tap Buttons
  // 120fps zero-lag scrubbing: O(1) text/GPU preview while dragging, single instant jump on release!
  const pageSlider = document.getElementById('mushaf-page-slider');
  const pageLabel = document.getElementById('mushaf-bottom-page-label');
  const scrubPreview = document.getElementById('mushaf-scrub-preview');
  const scrubSurahEl = document.getElementById('mushaf-scrub-surah');
  const scrubMetaEl = document.getElementById('mushaf-scrub-meta');
  const titleEl = document.getElementById('mushaf-surah-title');
  const subEl = document.getElementById('mushaf-header-sub');

  if (pageSlider) {
    let isScrubbing = false;
    let pendingScrubPage = activePageNum;

    const renderScrubFrame = () => {
      scrubRafId = null;
      const targetPage = Math.min(604, Math.max(1, pendingScrubPage));
      const isAr = getLang() === 'ar';
      const surahMeta = getSurahMetaForPage(targetPage);
      const juz = getJuzForPage(targetPage);
      const surahTitle = surahMeta ? (isAr ? surahMeta.name : surahMeta.englishName) : '';
      const pageStr = isAr ? `ص ${toArabicNum(targetPage)}` : `P. ${targetPage}`;
      const juzStr = isAr ? `${t('quran_juz')} ${toArabicNum(juz)}` : `${t('quran_juz')} ${juz}`;

      if (pageLabel) {
        pageLabel.textContent = isAr
          ? `${toArabicNum(targetPage)} / ${toArabicNum(604)}`
          : `${targetPage} / 604`;
      }
      if (titleEl && surahTitle) {
        titleEl.textContent = surahTitle;
      }
      if (subEl) {
        subEl.textContent = `${pageStr} • ${juzStr}`;
      }
      if (scrubSurahEl) {
        scrubSurahEl.textContent = surahTitle || pageStr;
      }
      if (scrubMetaEl) {
        scrubMetaEl.textContent = `${pageStr} • ${juzStr}`;
      }
    };

    const commitScrub = () => {
      if (!isScrubbing) return;
      isScrubbing = false;
      if (scrubRafId) {
        cancelAnimationFrame(scrubRafId);
        scrubRafId = null;
      }
      if (scrubPreview) scrubPreview.classList.remove('visible');
      if (isMemorizeMode && isParentalLocked) {
        pageSlider.value = String(activePageNum);
        showPinModal('unlock');
        return;
      }
      const targetPage = Math.min(604, Math.max(1, parseInt(pageSlider.value, 10) || pendingScrubPage));
      if (isMounted) {
        const meta = getSurahMetaForPage(targetPage);
        if (meta?.number) activeSurahNum = meta.number;
        jumpToMushafPage(targetPage, false);
      }
    };

    pageSlider.addEventListener('input', () => {
      if (isMemorizeMode && isParentalLocked) {
        pageSlider.value = String(activePageNum);
        return;
      }
      pendingScrubPage = parseInt(pageSlider.value, 10) || activePageNum;
      if (!isScrubbing) {
        isScrubbing = true;
        if (scrubPreview) scrubPreview.classList.add('visible');
      }
      if (!scrubRafId) {
        scrubRafId = requestAnimationFrame(renderScrubFrame);
      }
    });

    pageSlider.addEventListener('change', commitScrub);
    pageSlider.addEventListener('pointerup', commitScrub);
    pageSlider.addEventListener('touchend', commitScrub, { passive: true });
    pageSlider.addEventListener('pointercancel', commitScrub);
  }
  // Instant 0ms arrow buttons with smooth iOS page-flip animation!
  const bindInstantArrowBtn = (btnId, delta) => {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    let lastHandledAt = 0;
    const stepPage = () => {
      if (isMemorizeMode && isParentalLocked) {
        showPinModal('unlock');
        return;
      }
      const target = activePageNum + delta;
      if (target >= 1 && target <= 604) {
        animateStageToNeighbor(delta, 200);
      }
    };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      lastHandledAt = Date.now();
      stepPage();
    });
    btn.addEventListener('click', () => {
      if (Date.now() - lastHandledAt < 400) return;
      stepPage();
    });
  };
  bindInstantArrowBtn('mushaf-prev-page', -1);
  bindInstantArrowBtn('mushaf-next-page', 1);

  // Continuous Smooth Mushaf Zoom (1.00x full-page fit -> 2.20x crisp vector zoom)
  mushafZoom = 1.0;
  try {
    const storedZoom = parseFloat(localStorage.getItem('deen-mushaf-zoom'));
    if (Number.isFinite(storedZoom) && storedZoom >= MUSHAF_ZOOM_MIN && storedZoom <= MUSHAF_ZOOM_MAX) {
      mushafZoom = storedZoom <= 1.04 ? 1.0 : Number(storedZoom.toFixed(2));
    } else {
      // Backwards-compatible migration from legacy discrete font modes
      const legacy = localStorage.getItem('deen-mushaf-font');
      if (legacy === 'md') mushafZoom = 1.25;
      else if (legacy === 'lg') mushafZoom = 1.55;
      else if (legacy === 'xl') mushafZoom = 1.9;
    }
  } catch {}

  let lastZoomPillPct = -1;
  const hideZoomPill = (delayMs = 0) => {
    if (zoomPillTimer) {
      clearTimeout(zoomPillTimer);
      zoomPillTimer = null;
    }
    const pill = document.getElementById('mushaf-zoom-pill');
    if (!pill) return;
    if (delayMs <= 0) {
      pill.classList.remove('is-visible', 'is-resettable');
      lastZoomPillPct = -1;
      return;
    }
    zoomPillTimer = setTimeout(() => {
      zoomPillTimer = null;
      pill.classList.remove('is-visible', 'is-resettable');
      lastZoomPillPct = -1;
    }, delayMs);
  };

  const showZoomPill = (zoomVal, isLivePinch = false) => {
    const pill = document.getElementById('mushaf-zoom-pill');
    if (!pill) return;
    const pct = Math.round(zoomVal * 100);

    if (isLivePinch) {
      if (!pill.classList.contains('is-visible')) {
        pill.setAttribute('dir', 'ltr');
        pill.classList.remove('is-resettable');
        pill.classList.add('is-visible');
        lastZoomPillPct = -10;
      }
      if (pct !== lastZoomPillPct) {
        lastZoomPillPct = pct;
        pill.textContent = pct <= 102 ? '100%' : `${pct}%`;
      }
      // Safety watchdog: never leave pill stuck if a touch gesture is interrupted/canceled
      if (zoomPillTimer) clearTimeout(zoomPillTimer);
      zoomPillTimer = setTimeout(() => {
        zoomPillTimer = null;
        pill.classList.remove('is-visible', 'is-resettable');
        lastZoomPillPct = -1;
      }, 1500);
      return;
    }

    const isResettable = pct > 102;
    if (pct !== lastZoomPillPct || pill.classList.contains('is-resettable') !== isResettable) {
      lastZoomPillPct = pct;
      const pctText = pct <= 102 ? '100%' : `${pct}%`;
      pill.setAttribute('dir', 'ltr');
      pill.textContent = isResettable ? `↺ ${pctText}` : pctText;
      pill.classList.toggle('is-resettable', isResettable);
    }

    if (!pill.classList.contains('is-visible')) {
      pill.classList.add('is-visible');
    }
    if (zoomPillTimer) clearTimeout(zoomPillTimer);
    zoomPillTimer = setTimeout(() => {
      zoomPillTimer = null;
      pill.classList.remove('is-visible', 'is-resettable');
      lastZoomPillPct = -1;
    }, isResettable ? 1200 : 650);
  };

  const zoomPillEl = document.getElementById('mushaf-zoom-pill');
  if (zoomPillEl) {
    zoomPillEl.addEventListener('pointerdown', (e) => {
      if (!zoomPillEl.classList.contains('is-resettable')) return;
      e.preventDefault();
      e.stopPropagation();
      applyMushafZoom(1.0, { showPill: true, persist: true });
    });
  }

  const updateZoomStepperUI = (zoomVal) => {
    const valEl = document.getElementById('mushaf-zoom-reset-btn');
    const outBtn = document.getElementById('mushaf-zoom-out-btn');
    const inBtn = document.getElementById('mushaf-zoom-in-btn');
    const sliderEl = document.getElementById('mushaf-zoom-slider');
    const pct = Math.round(zoomVal * 100);
    if (valEl) {
      const baseText = getLang() === 'ar' ? `${toArabicNum(pct)}٪` : `${pct}%`;
      valEl.textContent = pct > 102 ? `↺ ${baseText}` : baseText;
      valEl.classList.toggle('is-resettable', pct > 102);
    }
    if (sliderEl) {
      sliderEl.value = String(pct);
      const fillPct = Math.max(0, Math.min(100, ((pct - 100) / 120) * 100));
      sliderEl.style.setProperty('--zoom-pct', `${fillPct.toFixed(1)}%`);
    }
    if (outBtn) outBtn.disabled = zoomVal <= MUSHAF_ZOOM_MIN + 0.01;
    if (inBtn) inBtn.disabled = zoomVal >= MUSHAF_ZOOM_MAX - 0.01;
  };

  const applyMushafZoom = (nextZoom, { showPill = false, persist = true } = {}) => {
    const clamped = Math.max(MUSHAF_ZOOM_MIN, Math.min(MUSHAF_ZOOM_MAX, Number(nextZoom) || 1.0));
    mushafZoom = MUSHAF_ZOOM_STOPS[nearestZoomStopIdx(clamped)];
    const isFit = mushafZoom === 1.0;

    const vp = document.getElementById('mushaf-viewport');
    if (vp) {
      vp.dataset.fontScale = isFit ? 'fit' : 'zoomed';
      if (mushafZoom >= 1.4) {
        vp.dataset.zoomAlign = 'center';
      } else {
        delete vp.dataset.zoomAlign;
      }
      vp.style.setProperty('--mushaf-zoom', String(mushafZoom));
    }
    updateZoomStepperUI(mushafZoom);
    if (persist) {
      if (zoomPersistTimer) clearTimeout(zoomPersistTimer);
      const zoomToSave = String(mushafZoom);
      zoomPersistTimer = setTimeout(() => {
        zoomPersistTimer = null;
        try { localStorage.setItem('deen-mushaf-zoom', zoomToSave); } catch {}
      }, 220);
    }

    const isLand = window.matchMedia('(orientation: landscape) and (max-height: 599px)').matches;
    const updateSingleSlot = (pageEl) => {
      if (!pageEl || !pageEl.dataset.loaded) return;
      if (isFit) {
        if (!isLand && pageEl.scrollTop > 0) {
          pageEl.scrollTop = 0;
        }
        autoFitMushafPage(pageEl);
      } else {
        // Ensure BOTH portrait & landscape have an accurate --mushaf-fit-fs base before scaling!
        if (isLand) {
          pageEl.style.setProperty('--mushaf-fit-fs', '25px');
        } else if (!pageEl.style.getPropertyValue('--mushaf-fit-fs')) {
          autoFitMushafPage(pageEl, true);
        }
        pageEl.querySelectorAll('.mushaf-text-container').forEach((tc) => {
          if (tc.style.fontSize) tc.style.fontSize = '';
          if (tc.style.lineHeight) tc.style.lineHeight = '';
        });
      }
    };

    // Update ONLY active slot synchronously (zero off-screen reflow!)
    updateSingleSlot(stageSlots.curr);

    // Debounce neighbor slot updates so rapid pinch/stepper zooms stay 120fps smooth
    if (zoomNeighborTimer) clearTimeout(zoomNeighborTimer);
    zoomNeighborTimer = setTimeout(() => {
      zoomNeighborTimer = null;
      if (!isMounted) return;
      updateSingleSlot(stageSlots.prev);
      updateSingleSlot(stageSlots.next);
    }, 90);

    const playingEl =
      stageSlots.curr?.querySelector('.mushaf-ayah.ayah-playing') ||
      document.querySelector('#mushaf-viewport .mushaf-ayah.ayah-playing');
    const isPlayingFocus = mushafZoom >= 1.65 && Boolean(audioPlayer.isPlaying && playingEl);
    if (vp) vp.classList.toggle('mushaf-zoom-playing-focus', isPlayingFocus);

    if (showPill) showZoomPill(mushafZoom);
  };

  document.getElementById('mushaf-zoom-out-btn')?.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
    const curIdx = nearestZoomStopIdx(mushafZoom);
    const nextIdx = Math.max(0, curIdx - 1);
    if (nextIdx !== curIdx) {
      triggerZoomHaptic(nextIdx === 0 ? 'bound' : 'step');
      applyMushafZoom(MUSHAF_ZOOM_STOPS[nextIdx], { showPill: false, persist: true });
    }
  });
  document.getElementById('mushaf-zoom-in-btn')?.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
    const curIdx = nearestZoomStopIdx(mushafZoom);
    const nextIdx = Math.min(MUSHAF_ZOOM_STOPS.length - 1, curIdx + 1);
    if (nextIdx !== curIdx) {
      triggerZoomHaptic(nextIdx === MUSHAF_ZOOM_STOPS.length - 1 ? 'bound' : 'step');
      applyMushafZoom(MUSHAF_ZOOM_STOPS[nextIdx], { showPill: false, persist: true });
    }
  });
  document.getElementById('mushaf-zoom-reset-btn')?.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
    triggerZoomHaptic('bound');
    applyMushafZoom(1.0, { showPill: false, persist: true });
  });
  document.getElementById('mushaf-zoom-slider')?.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    if (Number.isFinite(val)) {
      const nextIdx = nearestZoomStopIdx(val / 100);
      const nextStop = MUSHAF_ZOOM_STOPS[nextIdx];
      if (Math.abs(nextStop - mushafZoom) >= 0.01) {
        triggerZoomHaptic(nextIdx === 0 || nextIdx === MUSHAF_ZOOM_STOPS.length - 1 ? 'bound' : 'step');
        applyMushafZoom(nextStop, { showPill: false, persist: true });
      }
    }
  });

  applyMushafZoom(mushafZoom, { showPill: false, persist: false });

  const vpForZoom = document.getElementById('mushaf-viewport');
  if (vpForZoom) {
    let lastVpW = vpForZoom.clientWidth;
    let lastVpH = vpForZoom.clientHeight;
    let lastIsLandscape = window.matchMedia ? window.matchMedia('(orientation: landscape)').matches : false;

    const handleViewportResize = () => {
      if (!isMounted) return;
      const vpNow = document.getElementById('mushaf-viewport');
      if (!vpNow) return;

      const curW = vpNow.clientWidth;
      const curH = vpNow.clientHeight;
      const curLand = window.matchMedia ? window.matchMedia('(orientation: landscape)').matches : curW > curH;
      if (curW <= 0 || curH <= 0) return;
      if (Math.abs(curW - lastVpW) < 1 && Math.abs(curH - lastVpH) < 1 && curLand === lastIsLandscape) {
        return;
      }
      const orientationFlipped = curLand !== lastIsLandscape;
      lastVpW = curW;
      lastVpH = curH;
      lastIsLandscape = curLand;

      // Cancel any in-flight swipe animation cleanly so center page is locked at translate3d(0,0,0)
      const stage = document.getElementById('mushaf-stage');
      if (stage) {
        if (stageAnimTimer) {
          clearTimeout(stageAnimTimer);
          stageAnimTimer = null;
        }
        stageAnimating = false;
        pendingStageFinish = null;
        stage.classList.remove('is-swiping');
        stage.style.transition = 'none';
        stage.style.transform = 'translate3d(0, 0, 0)';
        stage.style.willChange = '';
      }

      if (orientationNeighborTimer) {
        clearTimeout(orientationNeighborTimer);
        orientationNeighborTimer = null;
      }

      // Hide off-screen neighbor slots & freeze chrome transitions until OS rotation finishes (~300ms)
      const pageRoot = vpNow.closest('.page--mushaf-reader');
      if (orientationFlipped && pageRoot) {
        pageRoot.classList.add('is-rotating');
      }

      // Fit active center slot in O(1) with ZERO forced scrollHeight reflow on the rotation frame!
      let needsActiveRefine = false;
      const activeWrap = stageSlots.curr;
      if (activeWrap && activeWrap.dataset.loaded) {
        const hadScroll = activeWrap.scrollTop > 0;
        const scrollRatio = hadScroll
          ? activeWrap.scrollTop / Math.max(1, activeWrap.scrollHeight - activeWrap.clientHeight)
          : 0;

        if (!curLand && mushafZoom === 1.0 && hadScroll) {
          activeWrap.scrollTop = 0;
        }
        if (mushafZoom === 1.0) {
          const hitCache = autoFitMushafPage(activeWrap, false, orientationFlipped);
          needsActiveRefine = orientationFlipped && !curLand && !hitCache;
        } else {
          if (!curLand) {
            const hitCache = autoFitMushafPage(activeWrap, true, orientationFlipped);
            needsActiveRefine = orientationFlipped && !hitCache;
          }
          activeWrap.querySelectorAll('.mushaf-text-container').forEach((tc) => {
            tc.style.fontSize = '';
            tc.style.lineHeight = '';
          });
        }

        if (hadScroll && (curLand || mushafZoom > 1.0)) {
          const maxScroll = Math.max(0, activeWrap.scrollHeight - activeWrap.clientHeight);
          activeWrap.scrollTop = Math.round(scrollRatio * maxScroll);
        }
      }

      // Wait until Android's 1.0x OS rotation animation is 100% done (420ms) before unhiding & pre-fitting neighbors one by one
      if (orientationFlipped && pageRoot) {
        orientationNeighborTimer = setTimeout(() => {
          orientationNeighborTimer = null;
          pageRoot.classList.remove('is-rotating');
          if (!isMounted) return;

          if (needsActiveRefine && stageSlots.curr && stageSlots.curr.dataset.loaded) {
            if (mushafZoom === 1.0) autoFitMushafPage(stageSlots.curr, false, false);
            else if (!curLand) autoFitMushafPage(stageSlots.curr, true, false);
          }

          const fitNeighborSlot = (neighbor) => {
            if (!isMounted || !neighbor || !neighbor.dataset.loaded) return;
            if (mushafZoom === 1.0) {
              autoFitMushafPage(neighbor, false, false);
            } else {
              if (!curLand) autoFitMushafPage(neighbor, true, false);
              neighbor.querySelectorAll('.mushaf-text-container').forEach((tc) => {
                tc.style.fontSize = '';
                tc.style.lineHeight = '';
              });
            }
          };

          // Stagger prev & next across separate frames so idle pre-fit NEVER drops a frame
          requestAnimationFrame(() => {
            fitNeighborSlot(stageSlots.next);
            setTimeout(() => {
              requestAnimationFrame(() => fitNeighborSlot(stageSlots.prev));
            }, 48);
          });
        }, 420);
      }
    };

    window.__deenSyncMushafViewport = handleViewportResize;

    if (typeof ResizeObserver !== 'undefined') {
      orientationResizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry || entry.contentRect.width <= 0) return;
        handleViewportResize();
      });
      orientationResizeObserver.observe(vpForZoom);
    } else {
      orientationResizeHandler = handleViewportResize;
      window.addEventListener('resize', orientationResizeHandler, { passive: true });
    }

    vpForZoom._getZoom = () => mushafZoom;
    vpForZoom._previewZoom = (z) => showZoomPill(z, true);
    vpForZoom._hideZoomPill = hideZoomPill;
    vpForZoom._setZoom = (z, showPill = true) => applyMushafZoom(z, { showPill, persist: true });
  }

  document.getElementById('btn-play-page')?.addEventListener('click', async () => {
    if (isMemorizeMode) return;
    if (audioPlayer.isPlaying) {
      audioPlayer.togglePlay();
      return;
    }
    const pageData = getCachedPageLocal(activePageNum);
    const startAyahOnPage =
      pageData?.ayahs?.find((a) => a.surah.number === activeSurahNum) || pageData?.ayahs?.[0];
    const targetSurahNum = startAyahOnPage?.surah?.number || activeSurahNum;
    const startNum = startAyahOnPage?.numberInSurah || null;

    // Fast synchronous path: if surah metadata is already loaded in audioPlayer, play immediately inside click gesture!
    if (audioPlayer.surahNumber === targetSurahNum && audioPlayer.surahAyahs.length > 0) {
      audioPlayer.playFullSurah(targetSurahNum, false, startNum);
      return;
    }

    try {
      const surah = await getSurah(targetSurahNum);
      if (!isMounted) return;
      activeSurahNum = surah.number;
      audioPlayer.init(surah.ayahs, surah.number, (state) => updateAudioPlayerUI(state));
      audioPlayer.playFullSurah(surah.number, false, startNum);
    } catch (err) {
      console.warn('Error starting page audio:', err);
    }
  });

  document.getElementById('memorize-mic-btn')?.addEventListener('click', () => {
    if (speechController?.isListening()) {
      stopListening(true);
    } else {
      startListening();
    }
  });

  document.getElementById('memorize-lock-btn')?.addEventListener('click', () => {
    showPinModal(isParentalLocked ? 'unlock' : 'lock');
  });

  document.getElementById('memorize-hint-btn')?.addEventListener('click', () => {
    if (isParentalLocked) {
      showPinModal('hint');
    } else {
      revealAyah(currentMemorizeIndex, true);
    }
  });

  const pinInputs = container.querySelectorAll('.pin-input');
  pinInputs.forEach((input, index) => {
    input.addEventListener('input', (e) => {
      e.target.value = e.target.value.replace(/\D/g, '').slice(0, 1);
      if (e.target.value.length === 1 && index < pinInputs.length - 1) {
        pinInputs[index + 1].focus();
      }
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !e.target.value && index > 0) {
        pinInputs[index - 1].focus();
      } else if (e.key === 'Enter') {
        handlePinSubmit();
      }
    });
  });

  document.getElementById('pin-cancel-btn')?.addEventListener('click', hidePinModal);
  document.getElementById('pin-confirm-btn')?.addEventListener('click', handlePinSubmit);
}

/**
 * Unified 120fps Touch / Swipe / Continuous Pinch-to-Zoom / Tap / Long-Press Controller
 * - Single-finger horizontal drag: GPU translate3d stage paging with velocity physics (ViewPager2-grade)
 * - Single-finger vertical drag: 100% native overflow-y scrolling
 * - Two-finger pinch: 1:1 continuous GPU scale -> synchronous crisp vector font reflow (1.00x - 2.20x)
 * - Single-tap: 0ms fullscreen chrome toggle | Long-press: ayah context menu
 */
function setupDelegatedViewportEvents(viewport) {
  const stage = document.getElementById('mushaf-stage');
  let isLongPress = false;
  let gestureMode = 'idle'; // 'idle' | 'swipe' | 'vertical' | 'pinch'
  let touchStartPos = null;
  let touchStartTime = 0;
  let lastTouchHandledAt = 0;

  // Horizontal swipe state
  let swipeDx = 0;
  let swipeOriginX = 0;
  let swipeLastX = 0;
  let swipeLastTime = 0;
  let swipeStartTime = 0;
  let swipeVelocity = 0;

  // Continuous pinch-to-zoom state
  let pinchSessionBlocked = false;
  let pinchStartDist = 0;
  let pinchStartZoom = 1.0;
  let pinchTargetZoom = 1.0;
  let pinchVisualScale = 1.0;
  let pinchSmoothedScale = 1.0;
  let pinchTargetInner = null;
  let pinchTargetPage = null;
  let pinchAnchorViewportY = 0;
  let pinchHitBound = false;

  const getTouchDist = (t1, t2) => Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);

  const clearLongPress = () => {
    if (pressTimer) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }
  };

  const clearPinchInlineStyles = (el) => {
    viewport.classList.remove('is-pinching');
    if (!el) return;
    el.style.transition = '';
    el.style.transform = '';
    el.style.transformOrigin = '';
    el.style.willChange = '';
    el.style.backfaceVisibility = '';
  };

  const cancelSwipeVisual = () => {
    if (swipeRafId) {
      cancelAnimationFrame(swipeRafId);
      swipeRafId = null;
    }
    swipeDx = 0;
    swipeVelocity = 0;
    if (stage && !stageAnimating) {
      stage.classList.remove('is-swiping');
      stage.style.transition = 'none';
      stage.style.transform = 'translate3d(0, 0, 0)';
    }
  };

  const finishSwipe = () => {
    if (swipeRafId) {
      cancelAnimationFrame(swipeRafId);
      swipeRafId = null;
    }
    if (stage && Math.abs(swipeDx) > 0.5) {
      stage.style.transition = 'none';
      stage.style.transform = `translate3d(${swipeDx.toFixed(1)}px, 0, 0)`;
    }
    // In RTL: swiping RIGHT (dx > 0) goes to next page (+1); swiping LEFT (dx < 0) goes to prev page (-1)
    const dir = swipeDx > 0 ? 1 : swipeDx < 0 ? -1 : 0;
    const canMove = dir !== 0 && activePageNum + dir >= 1 && activePageNum + dir <= 604;
    const elapsedMs = Math.max(1, performance.now() - swipeStartTime);
    const avgVelocity = swipeDx / elapsedMs;
    const effectiveVel = Math.abs(swipeVelocity) >= Math.abs(avgVelocity) ? swipeVelocity : avgVelocity;
    const vpW = Math.max(240, viewport.clientWidth || window.innerWidth || 360);
    const fastFlick = Math.abs(effectiveVel) > 0.18 && Math.sign(effectiveVel) === dir && Math.abs(swipeDx) > 12;
    const pastThreshold = Math.abs(swipeDx) > Math.min(58, vpW * 0.16);
    const remainingFrac = Math.max(0.25, Math.min(1, 1 - Math.abs(swipeDx) / vpW));

    swipeDx = 0;
    swipeVelocity = 0;
    if (canMove && (fastFlick || pastThreshold)) {
      const dur = Math.round(Math.max(135, Math.min(220, remainingFrac * 215)));
      animateStageToNeighbor(dir, dur);
    } else if (stage && !stageAnimating) {
      // Smooth Apple-Books snap back to 0 when swipe didn't pass threshold
      stage.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
      stage.style.transform = 'translate3d(0, 0, 0)';
      setTimeout(() => {
        if (!stageAnimating && gestureMode !== 'swipe') {
          stage.classList.remove('is-swiping');
          stage.style.transition = 'none';
        }
      }, 190);
    }
  };

  let pinchAnchorAyahId = null;
  let pinchAnchorAyahTopOffset = 0;
  let pinchStartStopIdx = 0;
  let pinchCurrentStopIdx = 0;
  let pinchLockedStepDir = 0;

  const commitPinch = (shouldCommit) => {
    if (pinchRafId) {
      cancelAnimationFrame(pinchRafId);
      pinchRafId = null;
    }
    const el = pinchTargetInner;
    const pageEl = pinchTargetPage;
    const anchorY = pinchAnchorViewportY;
    const anchorAyahId = pinchAnchorAyahId;
    const anchorAyahOffset = pinchAnchorAyahTopOffset;
    const nextZoom = MUSHAF_ZOOM_STOPS[pinchCurrentStopIdx] ?? 1.0;
    const changed = Math.abs(nextZoom - pinchStartZoom) >= 0.01;
    pinchTargetInner = null;
    pinchTargetPage = null;
    pinchAnchorAyahId = null;

    if (shouldCommit && changed) {
      // Preserve exact vertical reading position using the anchored ayah (or fallback ratio) across the crisp vector reflow!
      const oldScrollH = pageEl ? Math.max(1, pageEl.scrollHeight) : 1;
      const oldAnchorRatio = pageEl ? (pageEl.scrollTop + anchorY) / oldScrollH : 0;

      clearPinchInlineStyles(el);
      viewport._setZoom?.(nextZoom, true);

      if (pageEl && (nextZoom > 1.0 || window.matchMedia('(orientation: landscape)').matches)) {
        const anchoredEl = anchorAyahId ? pageEl.querySelector(`#${CSS.escape(anchorAyahId)}`) : null;
        if (anchoredEl) {
          const pageRect = pageEl.getBoundingClientRect();
          const ayahRect = anchoredEl.getBoundingClientRect();
          const currentOffset = ayahRect.top - pageRect.top;
          const deltaScroll = currentOffset - anchorAyahOffset;
          const maxScroll = Math.max(0, pageEl.scrollHeight - pageEl.clientHeight);
          pageEl.scrollTop = Math.max(0, Math.min(maxScroll, Math.round(pageEl.scrollTop + deltaScroll)));
        } else {
          const newScrollH = pageEl.scrollHeight;
          const maxScroll = Math.max(0, newScrollH - pageEl.clientHeight);
          pageEl.scrollTop = Math.max(0, Math.min(maxScroll, Math.round(oldAnchorRatio * newScrollH - anchorY)));
        }
      }
      return;
    }

    // Always dismiss the zoom pill cleanly when pinch ends with no step change (e.g., stuck at 100%)
    viewport._hideZoomPill?.(220);

    if (!el || !el.style.transform) {
      clearPinchInlineStyles(el);
      return;
    }
    el.style.transition = 'transform 140ms cubic-bezier(0.22, 1, 0.36, 1)';
    el.style.transform = 'translate3d(0, 0, 0) scale(1)';
    if (pinchResetTimer) clearTimeout(pinchResetTimer);
    pinchResetTimer = setTimeout(() => {
      pinchResetTimer = null;
      clearPinchInlineStyles(el);
    }, 150);
  };

  const startLongPress = (e) => {
    if (isMemorizeMode) return;
    if (e.type === 'mousedown' && e.button !== 0) return;
    if (e.touches && e.touches.length > 1) {
      clearLongPress();
      return;
    }
    const ayahEl = e.target.closest('.mushaf-ayah');
    if (!ayahEl) return;

    isLongPress = false;
    const pt = e.touches && e.touches[0] ? e.touches[0] : e;
    touchStartPos = { x: pt.clientX, y: pt.clientY };

    clearLongPress();
    pressTimer = setTimeout(() => {
      if (gestureMode !== 'idle') return;
      isLongPress = true;
      if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) {
        try { navigator.vibrate(14); } catch {}
      }
      showAyahMenu(touchStartPos.x, touchStartPos.y, ayahEl);
    }, 270);
  };

  const startPinch = (e) => {
    if (e.cancelable) e.preventDefault();
    clearLongPress();
    if (gestureMode === 'swipe') cancelSwipeVisual();
    if (pinchResetTimer) {
      clearTimeout(pinchResetTimer);
      pinchResetTimer = null;
    }
    if (pinchRafId) {
      cancelAnimationFrame(pinchRafId);
      pinchRafId = null;
    }

    gestureMode = 'pinch';
    pinchSessionBlocked = true;
    pinchStartDist = Math.max(20, getTouchDist(e.touches[0], e.touches[1]));
    pinchStartZoom = viewport._getZoom ? viewport._getZoom() : mushafZoom;
    pinchStartStopIdx = nearestZoomStopIdx(pinchStartZoom);
    pinchCurrentStopIdx = pinchStartStopIdx;
    pinchLockedStepDir = 0;
    pinchTargetZoom = MUSHAF_ZOOM_STOPS[pinchStartStopIdx];
    pinchVisualScale = 1.0;
    pinchSmoothedScale = 1.0;
    pinchHitBound = false;
    viewport.classList.add('is-pinching');

    const pageEl = stageSlots.curr || document.getElementById(`page-wrapper-${activePageNum}`);
    pinchTargetPage = pageEl || null;
    pinchTargetInner = pageEl?.querySelector('.mushaf-page-inner') || null;
    if (pinchTargetInner && pageEl) {
      pinchTargetInner.classList.remove('mushaf-zoom-animating', 'mushaf-zoom-animating--out');
      const midX = (e.touches[0].clientX + e.touches[1].clientX) * 0.5;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) * 0.5;
      const pageRect = pageEl.getBoundingClientRect();
      pinchAnchorViewportY = Math.max(0, Math.min(pageRect.height, midY - pageRect.top));
      // Capture exact ayah under pinch midpoint so reflow keeps the user's reading line locked in place!
      const hitEl = document.elementFromPoint(midX, midY)?.closest?.('.mushaf-ayah');
      if (hitEl && hitEl.id && pageEl.contains(hitEl)) {
        pinchAnchorAyahId = hitEl.id;
        pinchAnchorAyahTopOffset = hitEl.getBoundingClientRect().top - pageRect.top;
      } else {
        pinchAnchorAyahId = null;
      }
      const originY = Math.max(
        0,
        Math.min(pinchTargetInner.offsetHeight || pageRect.height, pageEl.scrollTop + pinchAnchorViewportY)
      );
      pinchTargetInner.style.willChange = 'transform';
      pinchTargetInner.style.backfaceVisibility = 'hidden';
      pinchTargetInner.style.transition = 'none';
      pinchTargetInner.style.transformOrigin = `50% ${Math.round(originY)}px`;
    }
  };

  const stepPinchFrame = () => {
    pinchRafId = null;
    if (!pinchTargetInner || gestureMode !== 'pinch') return;
    const diff = pinchVisualScale - pinchSmoothedScale;
    if (Math.abs(diff) < 0.002) {
      pinchSmoothedScale = pinchVisualScale;
    } else {
      pinchSmoothedScale += diff * 0.48;
      pinchRafId = requestAnimationFrame(stepPinchFrame);
    }
    pinchTargetInner.style.transform = `translate3d(0, 0, 0) scale(${pinchSmoothedScale.toFixed(4)})`;
    viewport._previewZoom?.(pinchTargetZoom);
  };

  const handleMove = (e) => {
    if (e.touches && e.touches.length >= 2) {
      if (e.cancelable) e.preventDefault();
      if (gestureMode !== 'pinch') {
        startPinch(e);
        return;
      }
      const dist = getTouchDist(e.touches[0], e.touches[1]);
      const rawRatio = dist / pinchStartDist;
      if (pinchLockedStepDir === 0) {
        if (rawRatio >= 1.12) pinchLockedStepDir = 1;
        else if (rawRatio <= 0.88) pinchLockedStepDir = -1;
      } else if (pinchLockedStepDir === 1 && rawRatio <= 1.03) {
        pinchLockedStepDir = 0;
      } else if (pinchLockedStepDir === -1 && rawRatio >= 0.97) {
        pinchLockedStepDir = 0;
      }

      const unclampedIdx = pinchStartStopIdx + pinchLockedStepDir;
      const nextStopIdx = Math.max(0, Math.min(MUSHAF_ZOOM_STOPS.length - 1, unclampedIdx));
      if (nextStopIdx !== pinchCurrentStopIdx) {
        pinchCurrentStopIdx = nextStopIdx;
        pinchTargetZoom = MUSHAF_ZOOM_STOPS[nextStopIdx];
        triggerZoomHaptic(
          nextStopIdx === 0 || nextStopIdx === MUSHAF_ZOOM_STOPS.length - 1 ? 'bound' : 'step'
        );
      }

      if (unclampedIdx < 0 || unclampedIdx >= MUSHAF_ZOOM_STOPS.length) {
        if (!pinchHitBound) {
          pinchHitBound = true;
          triggerZoomHaptic('bound');
        }
      } else {
        pinchHitBound = false;
      }

      const visualScale = Math.max(0.45, Math.min(2.25, pinchTargetZoom / pinchStartZoom));
      pinchVisualScale = visualScale;

      if (!pinchRafId && pinchTargetInner) {
        pinchRafId = requestAnimationFrame(stepPinchFrame);
      }
      return;
    }

    if (pinchSessionBlocked) return;
    const pt = e.touches && e.touches[0] ? e.touches[0] : e;
    if (!touchStartPos) return;

    const dx = pt.clientX - touchStartPos.x;
    const dy = pt.clientY - touchStartPos.y;

    if (gestureMode === 'idle') {
      const moveDist = Math.hypot(dx, dy);
      if (moveDist > 6) {
        clearLongPress();
      }
      if (moveDist > 8) {
        if (!isMemorizeMode && e.touches && Math.abs(dx) > Math.abs(dy) * 1.15) {
          clearLongPress();
          if (stageAnimating && pendingStageFinish) {
            pendingStageFinish();
          }
          gestureMode = 'swipe';
          swipeOriginX = pt.clientX;
          swipeStartTime = performance.now();
          swipeLastX = pt.clientX;
          swipeLastTime = swipeStartTime;
          swipeVelocity = 0;
          swipeDx = 0;
          // Pre-warm target neighbor immediately so instant 0ms flip on release is ready
          const swipeDir0 = dx > 0 ? 1 : -1;
          const targetPg0 = activePageNum + swipeDir0;
          const targetSlot0 = swipeDir0 > 0 ? stageSlots.next : stageSlots.prev;
          if (targetSlot0 && targetPg0 >= 1 && targetPg0 <= 604) {
            if (parseInt(targetSlot0.dataset.page, 10) !== targetPg0 || !targetSlot0.dataset.loaded) {
              configureStageSlot(targetSlot0, swipeDir0 > 0 ? 'next' : 'prev', targetPg0);
              loadPageContent(targetPg0, targetSlot0);
            }
          }
        } else if (moveDist > 12) {
          gestureMode = 'vertical';
        }
      }
    }

    if (gestureMode === 'swipe') {
      if (e.cancelable) e.preventDefault();
      const now = performance.now();
      const dt = now - swipeLastTime;
      if (dt >= 2) {
        const instVel = (pt.clientX - swipeLastX) / dt;
        swipeVelocity = swipeVelocity === 0 ? instVel : instVel * 0.65 + swipeVelocity * 0.35;
        swipeLastX = pt.clientX;
        swipeLastTime = now;
      }
      // Interactive 1:1 120fps GPU page-drag tracking starting cleanly at 0px with smooth rubber-band resistance at edges!
      const rawDragDx = pt.clientX - swipeOriginX;
      const dragDir = rawDragDx > 0 ? 1 : -1;
      const atEdge = (dragDir > 0 && activePageNum >= 604) || (dragDir < 0 && activePageNum <= 1);
      swipeDx = atEdge ? rawDragDx * 0.24 : rawDragDx;
      if (!swipeRafId && stage) {
        swipeRafId = requestAnimationFrame(() => {
          swipeRafId = null;
          if (gestureMode !== 'swipe' || !stage) return;
          stage.classList.add('is-swiping');
          stage.style.transition = 'none';
          stage.style.transform = `translate3d(${swipeDx.toFixed(1)}px, 0, 0)`;
        });
      }
    }
  };

  const handleTapAction = (target) => {
    if (
      target.closest('.audio-player') ||
      target.closest('.mushaf-header') ||
      target.closest('.mushaf-bottom-bar') ||
      target.closest('.mushaf-tools-sheet') ||
      target.closest('.ayah-context-menu') ||
      target.closest('.reciter-page') ||
      target.closest('.audio-settings-card') ||
      target.closest('.memorize-dock') ||
      target.closest('.pin-modal-overlay')
    ) {
      return;
    }

    const menu = document.getElementById('ayah-context-menu');
    if (menu && !menu.classList.contains('hidden')) {
      hideAyahMenu();
      return;
    }

    if (isMemorizeMode) {
      const ayahEl = target.closest('.mushaf-ayah');
      if (ayahEl) {
        jumpMemorizeToAyahElement(ayahEl);
      }
      return;
    }

    document.body.classList.toggle('fullscreen-mushaf');
  };

  viewport.addEventListener('contextmenu', (e) => {
    if (isMemorizeMode) return;
    const ayahEl = e.target.closest('.mushaf-ayah');
    if (ayahEl) {
      e.preventDefault();
      const x = e.clientX || touchStartPos?.x || window.innerWidth / 2;
      const y = e.clientY || touchStartPos?.y || window.innerHeight / 2;
      showAyahMenu(x, y, ayahEl);
    }
  });

  viewport.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches && e.touches.length >= 2) {
        startPinch(e);
        return;
      }
      if (pinchSessionBlocked) return;
      // Interruptible swiping: commit any in-flight page turn synchronously so rapid flips are NEVER blocked!
      if (stageAnimating && pendingStageFinish) {
        pendingStageFinish();
      }
      gestureMode = 'idle';
      swipeDx = 0;
      swipeVelocity = 0;
      touchStartTime = Date.now();
      const pt = e.touches && e.touches[0];
      if (pt) {
        touchStartPos = { x: pt.clientX, y: pt.clientY };
        swipeLastX = pt.clientX;
        swipeLastTime = performance.now();
        swipeStartTime = swipeLastTime;
      }
      startLongPress(e);
    },
    { passive: false }
  );

  viewport.addEventListener('touchmove', handleMove, { passive: false });

  viewport.addEventListener(
    'touchcancel',
    (e) => {
      clearLongPress();
      if (gestureMode === 'pinch') {
        gestureMode = 'idle';
        commitPinch(false);
      } else if (gestureMode === 'swipe') {
        gestureMode = 'idle';
        finishSwipe();
      } else {
        gestureMode = 'idle';
      }
      if (!e.touches || e.touches.length === 0) {
        pinchSessionBlocked = false;
      }
    },
    { passive: true }
  );

  // Cancel long-press immediately on vertical scroll inside any page slot
  viewport.addEventListener('scroll', clearLongPress, { passive: true, capture: true });

  viewport.addEventListener(
    'touchend',
    (e) => {
      clearLongPress();
      if (gestureMode === 'pinch' || pinchSessionBlocked) {
        if (gestureMode === 'pinch' && (!e.touches || e.touches.length < 2)) {
          gestureMode = 'idle';
          commitPinch(true);
        }
        if (!e.touches || e.touches.length === 0) {
          pinchSessionBlocked = false;
        }
        lastTouchHandledAt = Date.now();
        return;
      }
      if (gestureMode === 'swipe') {
        gestureMode = 'idle';
        finishSwipe();
        lastTouchHandledAt = Date.now();
        return;
      }
      if (gestureMode === 'vertical') {
        gestureMode = 'idle';
        lastTouchHandledAt = Date.now();
        return;
      }
      if (isLongPress) {
        isLongPress = false;
        lastTouchHandledAt = Date.now();
        return;
      }

      const pt = e.changedTouches && e.changedTouches[0];
      const dist =
        pt && touchStartPos
          ? Math.hypot(pt.clientX - touchStartPos.x, pt.clientY - touchStartPos.y)
          : 0;

      // Zero dead-zone tap: if finger didn't drag and long-press didn't fire, toggle bar immediately!
      if (dist <= 18) {
        lastTouchHandledAt = Date.now();
        handleTapAction(e.target);
      }
    },
    { passive: true }
  );

  // Desktop / trackpad pinch-to-zoom (Ctrl + Wheel)
  viewport.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const cur = viewport._getZoom ? viewport._getZoom() : mushafZoom;
      const factor = Math.exp(-e.deltaY * 0.004);
      const next = Math.max(MUSHAF_ZOOM_MIN, Math.min(MUSHAF_ZOOM_MAX, cur * factor));
      viewport._setZoom?.(next, true);
    },
    { passive: false }
  );

  viewport.addEventListener('mousedown', startLongPress);
  viewport.addEventListener('mousemove', handleMove);
  viewport.addEventListener('mouseup', clearLongPress);

  viewport.addEventListener('click', (e) => {
    if (Date.now() - lastTouchHandledAt < 320) return;
    handleTapAction(e.target);
  });
}

/**
 * O(1) single-pass Mushaf typography distribution:
 * Computes optimal font size mathematically (ZERO 8-step binary-search reflow loops!),
 * then does at most ONE proportional correction if needed so every page fills cleanly
 * edge-to-edge with zero vertical scroll and zero main-thread jank.
 */
function autoFitMushafPage(wrapper, computeBaseOnly = false, fastRotationPass = false, forceRecalc = false) {
  if (!wrapper) return true;
  const vp = document.getElementById('mushaf-viewport');
  if (!vp) return true;
  if (!computeBaseOnly && vp.dataset.fontScale !== 'fit') return true;

  const inner = wrapper.querySelector('.mushaf-page-inner');
  const bodyEl = wrapper.querySelector('.mushaf-page-body');
  const textContainers = wrapper.querySelectorAll('.mushaf-text-container');
  if (!inner || !bodyEl || textContainers.length === 0) return true;

  // In short-phone landscape reading mode, CSS handles comfortable scrolling typography directly;
  // tall tablets (>=600px) in landscape still use crisp full-page Mushaf auto-fit!
  const isShortLandscape = () => window.matchMedia('(orientation: landscape) and (max-height: 599px)').matches;
  if (isShortLandscape()) {
    textContainers.forEach((tc) => {
      tc.style.fontSize = '';
      tc.style.lineHeight = '';
    });
    return true;
  }

  const availW = wrapper.clientWidth;
  const availH = wrapper.clientHeight;
  if (availH <= 0 || availW <= 0) return true;

  const isTabletVp = availW >= 600;
  const pageNum = wrapper.dataset.page;
  const activeStyleId = wrapper.closest('.page--mushaf-reader')?.dataset?.mushafStyle || getInitialMushafStyle();
  const fitKey = `v17:${activeStyleId}:${pageNum}:${availW}x${availH}`;
  const fontsLoaded = !document.fonts || document.fonts.status === 'loaded';
  const cachedFit = !forceRecalc ? pageFitCache.get(fitKey) : null;
  if (cachedFit) {
    wrapper.style.setProperty('--mushaf-fit-fs', cachedFit.fontSize);
    if (!computeBaseOnly) {
      textContainers.forEach((tc) => {
        tc.style.fontSize = cachedFit.fontSize;
        tc.style.lineHeight = cachedFit.lineHeight;
      });
      const frameElCheck = wrapper.querySelector('.mushaf-page-frame');
      const kids = Array.from(bodyEl.children);
      const contentHCheck = kids.reduce((sum, el) => sum + el.offsetHeight, 0) + Math.max(0, kids.length - 1) * 4;
      if (frameElCheck && frameElCheck.clientHeight > 0 && contentHCheck > frameElCheck.clientHeight - 2) {
        pageFitCache.delete(fitKey);
      } else {
        return true;
      }
    } else {
      textContainers.forEach((tc) => {
        tc.style.fontSize = '';
        tc.style.lineHeight = '';
      });
      return true;
    }
  }

  let baseChars = 0;
  let ayahCount = 0;
  textContainers.forEach((tc) => {
    const raw = tc.textContent || '';
    const stripped = raw.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u06DF\u06E0\u06E5\u06E6]/g, '');
    baseChars += stripped.length;
    ayahCount += tc.querySelectorAll('.mushaf-ayah').length;
  });

  const isShortPage = baseChars < 340 || Number(pageNum) <= 2;
  bodyEl.classList.toggle('mushaf-page-body--centered', isShortPage);
  const headerBanners = wrapper.querySelectorAll('.mushaf-surah-header').length;
  const bismillahs = wrapper.querySelectorAll('.bismillah-mushaf').length;
  // Compact full-viewport chrome reserves only slim top/bottom margin (~62px total) so Quran text is BIG & CLEAR!
  const reservedH = 68 + headerBanners * 42 + bismillahs * 28;
  const usableH = Math.max(280, availH - reservedH);
  const usableW = Math.min(720, Math.max(240, availW - 16));

  // Breathable Mushaf line rhythm — prevents high waqf marks (ۖ ۗ ۚ) from touching the line above!
  const targetLh = isShortPage ? 2.26 : 2.2;
  const effectiveChars = Math.max(40, baseChars + ayahCount * 1.9);
  let sz = Math.sqrt((usableW * usableH) / (effectiveChars * 0.44 * targetLh));
  sz = Math.min(isShortPage ? (isTabletVp ? 34.5 : 26.5) : (isTabletVp ? 30.5 : 24.5), Math.max(15.5, sz));

  const applySize = (px) => {
    const lhVal = isShortPage ? 2.26 : 2.2;
    const lh = String(lhVal);
    const pxStr = `${px.toFixed(1)}px`;
    textContainers.forEach((tc) => {
      if (computeBaseOnly) {
        // Override zoomed CSS !important rule during base 1.0x measurement so newly loaded pages measure accurately!
        tc.style.setProperty('font-size', pxStr, 'important');
        tc.style.setProperty('line-height', lh, 'important');
      } else {
        tc.style.fontSize = pxStr;
        tc.style.lineHeight = lh;
      }
    });
    return { fontSize: pxStr, lineHeight: lh };
  };

  // During live rotation frame, skip synchronous scrollHeight measurements completely (zero stall!)
  if (fastRotationPass) {
    const est = applySize(sz);
    wrapper.style.setProperty('--mushaf-fit-fs', est.fontSize);
    if (computeBaseOnly) {
      textContainers.forEach((tc) => {
        tc.style.fontSize = '';
        tc.style.lineHeight = '';
      });
    }
    return false;
  }

  const prevScale = vp.dataset.fontScale;
  const switchedScaleForMeasure = computeBaseOnly && prevScale !== 'fit';
  const prevJustify = bodyEl.style.justifyContent;
  const prevOverflow = wrapper.style.overflowY;
  let result;
  let skipCache = false;

  try {
    if (switchedScaleForMeasure) {
      vp.dataset.fontScale = 'fit';
    }
    bodyEl.style.justifyContent = 'flex-start';
    wrapper.style.overflowY = 'auto';

    const frameEl = wrapper.querySelector('.mushaf-page-frame');
    const fifteenEl = wrapper.querySelector('.mushaf-15lines');
    const getContentH = () => {
      const kids = Array.from(bodyEl.children);
      const gap = Math.max(0, kids.length - 1) * 4;
      return kids.reduce((sum, el) => sum + el.offsetHeight, 0) + gap;
    };
    const cs = getComputedStyle(wrapper);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const metaEl = wrapper.querySelector('.mushaf-page-meta-header');
    const footEl = wrapper.querySelector('.mushaf-page-footer');
    const metaH = metaEl
      ? metaEl.offsetHeight + (parseFloat(getComputedStyle(metaEl).marginBottom) || 0)
      : 0;
    const footH = footEl ? footEl.offsetHeight : 0;
    const computedFrameMaxH = Math.max(240, availH - padY - metaH - footH - 18);
    const frameMaxH =
      frameEl && frameEl.clientHeight >= computedFrameMaxH * 0.75
        ? Math.min(frameEl.clientHeight - 4, computedFrameMaxH)
        : computedFrameMaxH;
    const fits = () => {
      if (getContentH() > frameMaxH) return false;
      if (fifteenEl && fifteenEl.clientWidth > 0 && fifteenEl.scrollWidth > fifteenEl.clientWidth + 1) {
        return false;
      }
      return true;
    };

    // Direct O(1) mathematical fit calibrated for Amiri Bold (zero multi-reflow loop bugs!)
    const mathSz = Math.min(
      isShortPage ? (isTabletVp ? 34.0 : 26.0) : (isTabletVp ? 29.5 : 23.0),
      Math.max(15.0, Math.sqrt((usableW * frameMaxH) / (effectiveChars * 0.42 * targetLh)))
    );
    result = applySize(mathSz);
    let curPx = mathSz;

    // If synchronous layout is already live and overflowing (vertically OR horizontally), shrink proportionally
    const initialH = getContentH();
    const horizOverflow = Boolean(fifteenEl && fifteenEl.clientWidth > 0 && fifteenEl.scrollWidth > fifteenEl.clientWidth + 1);
    if ((initialH > frameMaxH && initialH < frameMaxH * 3) || horizOverflow) {
      let ratio = initialH > frameMaxH ? Math.sqrt((frameMaxH - 12) / initialH) : 1;
      if (horizOverflow) {
        const hr = (fifteenEl.clientWidth - 2) / Math.max(1, fifteenEl.scrollWidth);
        ratio = Math.min(ratio, hr);
      }
      curPx = Math.max(13.2, Math.min(curPx - 0.4, curPx * ratio * 0.98));
      result = applySize(curPx);
      const h2 = getContentH();
      const horiz2 = Boolean(fifteenEl && fifteenEl.clientWidth > 0 && fifteenEl.scrollWidth > fifteenEl.clientWidth + 1);
      if ((h2 > frameMaxH && h2 < initialH) || horiz2) {
        let r2 = h2 > frameMaxH ? Math.sqrt((frameMaxH - 12) / h2) : 1;
        if (horiz2) {
          r2 = Math.min(r2, (fifteenEl.clientWidth - 2) / Math.max(1, fifteenEl.scrollWidth));
        }
        curPx = Math.max(13.0, Math.min(curPx - 0.3, curPx * r2 * 0.98));
        result = applySize(curPx);
      }
    }

    // Center vertically only if content is genuinely shorter than the frame (e.g. Al-Fatiha, start of Al-Baqarah, short surahs)
    const finalContentH = getContentH();
    delete wrapper.dataset.fitDebug;
    bodyEl.classList.toggle(
      'mushaf-page-body--centered',
      Boolean(isShortPage || (frameMaxH > 0 && finalContentH < frameMaxH * 0.82))
    );

    // Self-healing ResizeObserver: if web-font swap later expands content beyond frameMaxH, shrink smoothly on that exact frame!
    if (!computeBaseOnly && typeof ResizeObserver !== 'undefined') {
      if (wrapper._fitRO) {
        wrapper._fitRO.disconnect();
        wrapper._fitRO = null;
      }
      let roSteps = 0;
      const ro = new ResizeObserver(() => {
        if (!isMounted || vp.dataset.fontScale !== 'fit') return;
        if (isShortLandscape()) return;
        const hNow = getContentH();
        if (hNow <= frameMaxH) return;
        if (roSteps >= 4) {
          ro.disconnect();
          return;
        }
        roSteps++;
        const nowPx = parseFloat(textContainers[0]?.style.fontSize) || curPx;
        const nextPx = Math.max(13.2, Math.min(nowPx - 0.4, nowPx * Math.sqrt((frameMaxH - 14) / hNow) * 0.98));
        const nextRes = applySize(nextPx);
        wrapper.style.setProperty('--mushaf-fit-fs', nextRes.fontSize);
        pageFitCache.set(fitKey, nextRes);
        const afterH = getContentH();
        bodyEl.classList.toggle(
          'mushaf-page-body--centered',
          Boolean(isShortPage || (frameMaxH > 0 && afterH < frameMaxH * 0.82))
        );
      });
      textContainers.forEach((tc) => ro.observe(tc));
      wrapper._fitRO = ro;
    }
  } finally {
    bodyEl.style.justifyContent = prevJustify;
    wrapper.style.overflowY = prevOverflow;
    if (switchedScaleForMeasure) {
      vp.dataset.fontScale = prevScale;
    }
    if (computeBaseOnly) {
      textContainers.forEach((tc) => {
        tc.style.fontSize = '';
        tc.style.lineHeight = '';
      });
    }
  }
  wrapper.style.setProperty('--mushaf-fit-fs', result.fontSize);
  if (fontsLoaded && !skipCache) {
    pageFitCache.set(fitKey, result);
  }
  return true;
}

function renderMadinah15LineBody(pageNum, pageData, surahsOnPage, bookmarkSet, isTajweedNow) {
  const ayahLookup = new Map();
  for (const a of pageData.ayahs) {
    ayahLookup.set(`${a.surah.number}:${a.numberInSurah}`, a);
  }

  const renderedBanners = new Set();
  const seenAyahIds = new Set();
  const isFatiha = pageNum === 1;
  const isOpeningSpread = pageNum <= 2;
  let out = `<div class="mushaf-text-container mushaf-15lines ${isFatiha ? 'mushaf-fatiha' : ''}">`;

  for (const line of pageData.lines) {
    // Emit Surah banner + Bismillah right before the line where Ayah 1 begins
    for (const tok of line.tokens) {
      if (tok.ayahNum === 1 && !renderedBanners.has(tok.surahNum)) {
        renderedBanners.add(tok.surahNum);
        const sGroup = surahsOnPage.get(tok.surahNum);
        if (sGroup) {
          out += renderMadinahSurahBanner(sGroup.surah);
          if (tok.surahNum !== 1 && tok.surahNum !== 9) {
            out += `<div class="bismillah-mushaf">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>`;
          }
        }
      }
    }

    // Group consecutive tokens on this line by (surahNum, ayahNum)
    const groups = [];
    for (const tok of line.tokens) {
      const key = `${tok.surahNum}:${tok.ayahNum}`;
      const last = groups[groups.length - 1];
      if (last && last.key === key) {
        last.tokens.push(tok);
      } else {
        groups.push({ key, surahNum: tok.surahNum, ayahNum: tok.ayahNum, ayahAbs: tok.ayahAbs, surahName: tok.surahName, tokens: [tok] });
      }
    }

    const wordCount = line.tokens.filter((t) => !t.isEnd).length;
    const isCenterLine = isOpeningSpread || wordCount <= 3;
    out += `<div class="mushaf-line ${isCenterLine ? 'mushaf-line--center' : 'mushaf-line--justify'}" data-line="${line.lineNumber}">`;

    const lineSegments = [];
    for (const grp of groups) {
      const wordsText = cleanUthmaniDisplayText(
        grp.tokens
          .filter((t) => !t.isEnd)
          .map((t) => t.text)
          .join(' ')
          .trim()
      );
      const hasEnd = grp.tokens.some((t) => t.isEnd);
      const ayahObj = ayahLookup.get(grp.key);
      const fullText = cleanUthmaniDisplayText(ayahObj?.text || wordsText);
      const safeFullText = escapeHtml(fullText);
      const bodyHtml = isTajweedNow ? formatAyahTajweedHtml(wordsText) : escapeHtml(wordsText);
      const isMarked = bookmarkSet.has(grp.key);
      const isFirstSegment = !seenAyahIds.has(grp.key);
      if (isFirstSegment) seenAyahIds.add(grp.key);
      const idAttr = isFirstSegment ? `id="ayah-${grp.surahNum}-${grp.ayahNum}"` : '';

      lineSegments.push(`<span class="mushaf-ayah${isMarked ? ' ayah-bookmarked' : ''}" ${idAttr} data-abs="${grp.ayahAbs}" data-surah="${grp.surahNum}" data-surahname="${escapeHtml(grp.surahName)}" data-ayah="${grp.ayahNum}" data-text="${safeFullText}" data-segtext="${escapeHtml(wordsText)}"><span class="mushaf-ayah-body"${isTajweedNow ? ' data-tajweed="1"' : ''}>${bodyHtml}</span>${hasEnd ? renderAyahMedallion(grp.ayahNum, 'mushaf-ayah-num') : ''}</span>`);
    }
    out += lineSegments.join(' ');

    out += `</div>`;
  }

  out += `</div>`;
  return out;
}

function renderMushafPageIntoWrapper(pageNum, wrapper, pageData) {
  const surahsOnPage = new Map();
  for (const ayah of pageData.ayahs) {
    if (!surahsOnPage.has(ayah.surah.number)) {
      surahsOnPage.set(ayah.surah.number, {
        surah: ayah.surah,
        ayahs: [],
      });
    }
    surahsOnPage.get(ayah.surah.number).ayahs.push(ayah);
  }

  const isOpeningSpread = pageNum <= 2;
  const pageSide = pageNum % 2 === 1 ? 'right' : 'left';
  let html = `<div class="mushaf-page-inner ${isOpeningSpread ? 'mushaf-page-inner--opening' : ''}" data-page-side="${pageSide}">`;

  if (pageData.ayahs && pageData.ayahs.length > 0) {
    const firstAyah = pageData.ayahs[0];
    const lastAyah = pageData.ayahs[pageData.ayahs.length - 1];
    const juz = lastAyah.juz || firstAyah.juz;
    const hizbQuarter = lastAyah.hizbQuarter || firstAyah.hizbQuarter || 1;
    const startsWithSurahBanner = firstAyah.numberInSurah === 1;
    const surahLabel = startsWithSurahBanner ? '' : (firstAyah.surah?.name || '');

    html += `
      <div class="mushaf-page-meta-header${startsWithSurahBanner ? ' mushaf-page-meta-header--compact' : ''}">
        <span class="meta-item meta-right">${t('quran_juz')} ${toArabicNum(juz)}</span>
        <span class="meta-item meta-center">${surahLabel}</span>
        <span class="meta-item meta-left">${formatHizbQuarterBadge(hizbQuarter)}</span>
      </div>
    `;
  }

  const bookmarkSet = new Set(getBookmarks().map((b) => `${b.surahNumber}:${b.ayahNumber}`));
  const totalSurahsOnPage = surahsOnPage.size;
  const totalPageChars = pageData.ayahs.reduce((acc, a) => acc + (a.text?.length || 0), 0);
  const isShortPageLayout = pageNum <= 2 || totalPageChars < 420;
  html += `<div class="mushaf-page-frame ${isOpeningSpread ? 'mushaf-page-frame--opening' : ''}"><div class="mushaf-page-body ${isShortPageLayout ? 'mushaf-page-body--centered' : ''}">`;

  const activeMushafStyleNow = wrapper.closest('.page--mushaf-reader')?.dataset?.mushafStyle || getInitialMushafStyle();
  // Always emit Tajweed spans in reading mode so CSS palette swaps are pure 0ms variable flips!
  const isTajweedNow = !isMemorizeMode;
  const use15Line = pageData.is15Line && Array.isArray(pageData.lines) && pageData.lines.length > 0 && !isMemorizeMode;

  if (use15Line) {
    html += renderMadinah15LineBody(pageNum, pageData, surahsOnPage, bookmarkSet, isTajweedNow);
  } else {
    for (const surahGroup of surahsOnPage.values()) {
      const isStartOfSurah = surahGroup.ayahs.some((a) => a.numberInSurah === 1);
      const isFatiha = surahGroup.surah.number === 1;
      const isFullBlock = !isFatiha && !isShortPageLayout && totalSurahsOnPage === 1;

      if (isStartOfSurah) {
        html += renderMadinahSurahBanner(surahGroup.surah);
        if (!isFatiha && surahGroup.surah.number !== 9) {
          html += `<div class="bismillah-mushaf">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>`;
        }
      }

      html += `<div class="mushaf-text-container ${isFatiha ? 'mushaf-fatiha' : isFullBlock ? 'mushaf-text--full' : ''}">`;
      html += surahGroup.ayahs
        .map((ayah) => {
          let text = ayah.text;
          if (isStartOfSurah && !isFatiha && surahGroup.surah.number !== 9 && ayah.numberInSurah === 1) {
            text = stripBismillah(text);
          }
          text = cleanUthmaniDisplayText(text.trim());
          const safeText = escapeHtml(text);
          const bodyHtml = isTajweedNow ? formatAyahTajweedHtml(text) : safeText;
          const isMarked = bookmarkSet.has(`${ayah.surah.number}:${ayah.numberInSurah}`);
          return `<span class="mushaf-ayah${isMarked ? ' ayah-bookmarked' : ''}" id="ayah-${ayah.surah.number}-${ayah.numberInSurah}" data-abs="${ayah.number}" data-surah="${ayah.surah.number}" data-surahname="${escapeHtml(surahGroup.surah.name)}" data-ayah="${ayah.numberInSurah}" data-text="${safeText}"><span class="mushaf-ayah-body"${isTajweedNow ? ' data-tajweed="1"' : ''}>${bodyHtml}</span>${renderAyahMedallion(ayah.numberInSurah, 'mushaf-ayah-num')}</span>`;
        })
        .join(' ');
      html += `</div>`;
    }
  }

  html += `</div></div><div class="mushaf-page-footer"><span class="mushaf-page-num-text">— ${toArabicNum(pageNum)} —</span></div></div>`;

  wrapper.innerHTML = html;
  wrapper.dataset.loaded = 'true';
  loadedPages.add(pageNum);

  // Fit SYNCHRONOUSLY before browser paint so zero 1-frame size jumps or white flashes occur!
  autoFitMushafPage(wrapper, mushafZoom > 1.0);
  if (document.fonts) {
    Promise.allSettled([
      document.fonts.load('700 20px "Amiri"', 'بِسْمِ'),
      document.fonts.load('400 20px "Amiri Quran"', 'ۖ'),
      document.fonts.ready,
    ]).then(() => {
      requestAnimationFrame(() => {
        if (isMounted && wrapper.dataset.loaded === 'true') {
          autoFitMushafPage(wrapper, mushafZoom > 1.0, false, true);
          if (activeSpotlightEls.length > 0 && pageNum === activePageNum) {
            centerAyahInsideWrapper(activeSpotlightEls[0], wrapper, 'auto');
          }
        }
      });
    });
  }

  if (pageNum === activePageNum) {
    syncActivePageContext(pageNum);
    if (audioPlayer.isPlaying && audioPlayer.currentAyah) {
      window.__deenReapplyAyahHighlight?.();
    }
  }

  if (isMemorizeMode && pageNum === activePageNum) {
    prepareActivePageWordsForMemorize();
    syncMemorizeVisibility();
    updateMemorizeUI();
  }

  if (pendingHighlightAyah && pageNum === activePageNum) {
    const { surahNum: hlSurah, ayahNum: hlAyah } = pendingHighlightAyah;
    const matched = scrollAndSpotlightAyah(hlSurah, hlAyah, wrapper);
    if (matched) {
      if (isBookmarked(hlSurah, hlAyah)) {
        activeSpotlightEls.forEach((el) => el.classList.add('ayah-bookmarked'));
      }
      pendingHighlightAyah = null;
    }
  }
}

async function loadPageContent(pageNum, wrapper) {
  if (!isMounted || !wrapper || wrapper.dataset.loaded) return;

  const edition = getActiveEdition();
  // Synchronous 0ms fast path when page is already cached in RAM (local or quran-db)!
  const cached = getCachedPageLocal(pageNum, edition) || getPageSync(pageNum, edition);
  if (cached) {
    if (!getCachedPageLocal(pageNum, edition)) cachePageLocally(pageNum, cached, edition);
    renderMushafPageIntoWrapper(pageNum, wrapper, cached);
    return;
  }

  wrapper.dataset.loaded = 'loading';
  const loadToken = `${edition}_${pageNum}_${Date.now()}_${Math.random()}`;
  wrapper.dataset.loadToken = loadToken;
  // Show subtle warm Mushaf frame skeleton instead of stark blank white page while fetching cold network page
  wrapper.innerHTML = `<div class="mushaf-page-inner"><div class="mushaf-page-meta-header"><span class="meta-item meta-right"></span><span class="meta-item meta-center"></span><span class="meta-item meta-left"></span></div><div class="mushaf-page-frame mushaf-page-frame--loading"><div class="mushaf-skeleton-lines">${'<div class="mushaf-skeleton-line"></div>'.repeat(11)}</div></div><div class="mushaf-page-footer"><span class="mushaf-page-num-text">— ${toArabicNum(pageNum)} —</span></div></div>`;

  try {
    const pageData = await getPage(pageNum, edition);
    // Strict page & token check prevents stale async response from overwriting a recycled slot!
    if (!isMounted || wrapper.dataset.loaded !== 'loading' || Number(wrapper.dataset.page) !== pageNum || wrapper.dataset.loadToken !== loadToken) return;
    cachePageLocally(pageNum, pageData, edition);
    renderMushafPageIntoWrapper(pageNum, wrapper, pageData);
  } catch (err) {
    if (!isMounted || Number(wrapper.dataset.page) !== pageNum || wrapper.dataset.loadToken !== loadToken) return;
    console.error('Failed to load page', pageNum, err);
    wrapper.innerHTML = `<div class="mushaf-error">${t('quran_page_load_error')} ${formatNum(pageNum)}</div>`;
    delete wrapper.dataset.loaded;
  }
}

// ─── Memorization Mode ────────────────────────────────────────

function prepareActivePageWordsForMemorize() {
  const wrapper = document.getElementById(`page-wrapper-${activePageNum}`);
  if (!wrapper) return;
  wrapper.querySelectorAll('.mushaf-ayah-body').forEach((bodyEl) => {
    wrapWordsInElement(bodyEl);
  });
}

function unwrapAllMushafWords() {
  document.querySelectorAll('.mushaf-ayah-body[data-words-wrapped="true"]').forEach((bodyEl) => {
    unwrapWordsInElement(bodyEl);
  });
}

function resetMemorizeForPage(pageNum) {
  pageAyahs = getCachedPageLocal(pageNum)?.ayahs || [];
  currentMemorizeIndex = 0;
  revealedWordCount = 0;
  sessionSpokenOffset = lastObservedSpokenCount;
  sessionMaxTargetReached = 0;

  prepareActivePageWordsForMemorize();
  buildSessionTargets();
  syncMemorizeVisibility();
  updateMemorizeUI();

  if (speechController?.isListening()) {
    stopListening();
    startListening();
  }
}

function jumpMemorizeToAyahElement(ayahEl) {
  const surahNum = parseInt(ayahEl.dataset.surah, 10);
  const ayahNum = parseInt(ayahEl.dataset.ayah, 10);

  if (pageAyahs.length === 0) {
    pageAyahs = getCachedPageLocal(activePageNum)?.ayahs || [];
  }
  const idx = pageAyahs.findIndex(
    (a) => a.surah.number === surahNum && a.numberInSurah === ayahNum
  );
  if (idx < 0) return;

  currentMemorizeIndex = idx;
  revealedWordCount = 0;
  sessionSpokenOffset = lastObservedSpokenCount;
  sessionMaxTargetReached = 0;
  buildSessionTargets();

  if (speechController?.isListening()) {
    stopListening();
    startListening();
  }

  syncMemorizeVisibility();
  updateMemorizeUI();
}

function toggleMemorizeMode(forceOpen = false) {
  if (isMemorizeMode && !forceOpen && isParentalLocked) {
    showPinModal('exit');
    return;
  }

  isMemorizeMode = forceOpen ? true : !isMemorizeMode;
  document.body.classList.toggle('memorize-active', isMemorizeMode);
  const btn = document.getElementById('btn-switch-read');
  const dock = document.getElementById('quran-memorize-dock');
  const player = document.getElementById('quran-audio-player');
  const viewport = document.getElementById('mushaf-viewport');

  pageAyahs = getCachedPageLocal(activePageNum)?.ayahs || [];

    if (isMemorizeMode) {
      audioPlayer.isBlocked = true;
      audioPlayer.stop();
      if (player) player.classList.add('hidden');
      if (btn) btn.classList.add('icon-btn--recording');
      if (dock) dock.classList.remove('hidden');

      if (viewport) {
        viewport.style.overflowX = 'hidden';
        viewport.style.scrollSnapType = 'none';
      }

      // If page was rendered in 15-line mode (multi-span ayahs), re-render cleanly into single-span reading DOM first
      const currSlot = stageSlots.curr || document.getElementById(`page-wrapper-${activePageNum}`);
      if (currSlot && currSlot.querySelector('.mushaf-15lines')) {
        const cachedPageData = getCachedPageLocal(activePageNum) || getPageSync(activePageNum);
        if (cachedPageData) {
          renderMushafPageIntoWrapper(activePageNum, currSlot, cachedPageData);
        }
      }

      const savedLock = getParentalLock();
      if (savedLock && savedLock.surahNumber === activeSurahNum) {
        isParentalLocked = true;
        currentMemorizeIndex = Math.min(savedLock.ayahIndex || 0, Math.max(0, pageAyahs.length - 1));
        updateLockUI();
      } else {
        // Start at the first ayah of the active surah on this page (important for Juz Amma multi-surah pages!)
        const surahStartIdx = pageAyahs.findIndex((a) => a.surah.number === activeSurahNum);
        currentMemorizeIndex = surahStartIdx >= 0 ? surahStartIdx : 0;
      }

      revealedWordCount = 0;
      sessionSpokenOffset = 0;
      lastObservedSpokenCount = 0;
      sessionMaxTargetReached = 0;

      prepareActivePageWordsForMemorize();
      buildSessionTargets();
      syncMemorizeVisibility();
      document.body.classList.remove('memorize-revealed');

      updateMicUI(false);
      updateMemorizeUI();
    } else {
      stopListening();
      audioPlayer.isBlocked = false;
      if (btn) btn.classList.remove('icon-btn--recording');
      if (dock) dock.classList.add('hidden');

      if (viewport) {
        viewport.style.overflowX = '';
        viewport.style.scrollSnapType = '';
      }

      unwrapAllMushafWords();
      // Re-render current page cleanly back into reading mode (restores 15-line layout & Tajweed spans)
      const currSlot = stageSlots.curr || document.getElementById(`page-wrapper-${activePageNum}`);
      const cachedPageData = getCachedPageLocal(activePageNum) || getPageSync(activePageNum);
      if (currSlot && cachedPageData) {
        renderMushafPageIntoWrapper(activePageNum, currSlot, cachedPageData);
      } else {
        const activeStyle = document.querySelector('.page--mushaf-reader')?.dataset?.mushafStyle;
        if (isTajweedStyle(activeStyle)) {
          document.querySelectorAll('.mushaf-ayah-body').forEach((bodyEl) => {
            delete bodyEl.dataset.tajweed;
            const raw = bodyEl.dataset.rawText ?? bodyEl.textContent ?? '';
            bodyEl.innerHTML = formatAyahTajweedHtml(raw);
            bodyEl.dataset.tajweed = '1';
          });
        }
      }
      document.querySelectorAll('.mushaf-ayah').forEach((el) => {
        el.classList.remove('ayah-active-memorize', 'mushaf-ayah--hidden');
      });
      lastActiveMemorizeEl = null;
      document.body.classList.remove('memorize-revealed', 'memorize-listening');
    }
}

function buildSessionTargets() {
  sessionTargetWords = [];
  sessionTargetMapping = [];
  sessionBlockedBridgeIndices = new Set();
  for (let i = currentMemorizeIndex; i < pageAyahs.length; i++) {
    const ayah = pageAyahs[i];
    let text = ayah.text;
    if (ayah.numberInSurah === 1 && ayah.surah.number !== 1 && ayah.surah.number !== 9) {
      text = stripBismillah(text);
    }
    const words = normalizeArabicWords(text).split(' ').filter(Boolean);
    const startIdx = i === currentMemorizeIndex ? revealedWordCount : 0;
    for (let w = startIdx; w < words.length; w++) {
      if (w === 0) {
        // Never allow ASR 1-word drop bridge to skip across the start of an unstarted ayah
        sessionBlockedBridgeIndices.add(sessionTargetWords.length);
      }
      sessionTargetWords.push(words[w]);
      sessionTargetMapping.push({ ayahIndex: i, wordIndex: w, ayahTotalWords: words.length });
    }
  }
}

function revealAyah(index, isHint = false) {
  if (index < 0 || index >= pageAyahs.length) return;
  const targetAyah = pageAyahs[index];
  const wrapper = document.getElementById(`ayah-${targetAyah.surah.number}-${targetAyah.numberInSurah}`);
  if (!wrapper) return;

  wrapper.querySelectorAll('.quran-word').forEach((w) => {
    w.classList.remove('quran-word--hidden');
    w.classList.add('quran-word--revealed');
    if (isHint) {
      w.classList.add('ayah-text--hinted');
    }
  });

  if (!isHint) {
    wrapper.classList.add('ayah-success-flash');
    setTimeout(() => wrapper.classList.remove('ayah-success-flash'), 900);
  }

  wrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (navigator.vibrate) {
    try { navigator.vibrate(60); } catch {}
  }

  currentMemorizeIndex++;
  revealedWordCount = 0;
  sessionSpokenOffset = lastObservedSpokenCount;
  sessionMaxTargetReached = 0;
  buildSessionTargets();

  if (isParentalLocked) {
    updateParentalLockProgress(currentMemorizeIndex, activePageNum);
  }

  const wasListening = Boolean(speechController?.isListening());
  syncMemorizeVisibility();
  updateMemorizeUI();

  if (currentMemorizeIndex >= pageAyahs.length) {
    celebrateCompletion(wasListening);
  }
}

function updateMemorizeUI() {
  const statusEl = document.getElementById('memorize-status-text');
  if (!statusEl) return;

  if (lastActiveMemorizeEl) {
    lastActiveMemorizeEl.classList.remove('ayah-active-memorize');
    lastActiveMemorizeEl = null;
  }

  if (currentMemorizeIndex < pageAyahs.length) {
    const targetAyah = pageAyahs[currentMemorizeIndex];
    const listening = speechController?.isListening();
    statusEl.textContent = `${listening ? t('mem_listening_ayah') : t('mem_ready_ayah')} ${formatNum(targetAyah.numberInSurah)}...`;

    const activeWrapper = document.getElementById(
      `ayah-${targetAyah.surah.number}-${targetAyah.numberInSurah}`
    );
    if (activeWrapper) {
      activeWrapper.classList.add('ayah-active-memorize');
      lastActiveMemorizeEl = activeWrapper;
      activeWrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  } else if (pageAyahs.length > 0) {
    statusEl.textContent = t('mem_completed');
    stopListening();
  }
}

async function celebrateCompletion(wasListeningOverride = null) {
  const wasListening =
    wasListeningOverride !== null
      ? Boolean(wasListeningOverride)
      : Boolean(speechController?.isListening());
  stopListening(false);
  if (navigator.vibrate) {
    try { navigator.vibrate([80, 40, 80, 40, 160]); } catch {}
  }

  // Check if the current Surah continues onto the next Mushaf page (auto-flip!)
  const completedSurah = pageAyahs[pageAyahs.length - 1]?.surah?.number || activeSurahNum;
  if (activePageNum < 604) {
    try {
      const nextPageNum = activePageNum + 1;
      const edition = getActiveEdition();
      let nextPageData = getCachedPageLocal(nextPageNum, edition);
      if (!nextPageData) {
        nextPageData = await getPage(nextPageNum, edition);
        if (!isMounted) return;
        cachePageLocally(nextPageNum, nextPageData, edition);
      }

      const continuesNextPage = nextPageData?.ayahs?.some(
        (a) => a.surah.number === completedSurah
      );
      if (continuesNextPage && isMemorizeMode) {
        // Ensure the completed last ayah is clearly visible before flipping to the next page
        const lastAyahObj = pageAyahs[pageAyahs.length - 1];
        if (lastAyahObj) {
          const lastEl = document.getElementById(`ayah-${lastAyahObj.surah.number}-${lastAyahObj.numberInSurah}`);
          lastEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        showToast(t('mem_next_page'), 'success', 2000);
        if (autoFlipMemorizeTimer) clearTimeout(autoFlipMemorizeTimer);
        autoFlipMemorizeTimer = setTimeout(() => {
          autoFlipMemorizeTimer = null;
          if (!isMounted || !isMemorizeMode) return;
          pendingAutoFlipResume = wasListening;
          // Let rotateStageSlots finish the GPU slide cleanly, then reset & resume mic ONCE (zero double-restart!)
          jumpToMushafPage(nextPageNum, true);
        }, 1150);
        return;
      }
    } catch {
      // Fallback to standard page completion toast
    }
  }

  showToast(isParentalLocked ? t('mem_surah_done') : t('mem_page_done'), 'success', 4000);
}

function ensureSpeechController() {
  if (speechController) return speechController;

  speechController = createSpeechController({
    onStart: () => {
      sessionSpokenOffset = 0;
      lastObservedSpokenCount = 0;
      sessionMaxTargetReached = 0;
      buildSessionTargets();
      updateMemorizeUI();
    },
    onStatus: (msg) => {
      const statusEl = document.getElementById('memorize-status-text');
      if (statusEl) statusEl.textContent = msg;
    },
    onStateChange: (listening) => {
      updateMicUI(listening);
      if (isMemorizeMode) updateMemorizeUI();
    },
    onResult: (e) => {
      if (!isMemorizeMode || sessionTargetWords.length === 0) return;

      // Combine ALL finalized + LIVE interim results for instant zero-pause reveal!
      const primaryWords = [];
      let finalWordCount = 0;
      const altCandidates = [];
      let prevFinalText = '';
      let prevWasFinal = false;

      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        const raw = res[0]?.transcript || '';
        const norm = normalizeArabicWords(raw);
        if (!norm) continue;

        // Guard against Android WebView emitting duplicate consecutive final entries
        if (res.isFinal && prevWasFinal && norm === prevFinalText) {
          continue;
        }
        if (res.isFinal) {
          prevFinalText = norm;
          prevWasFinal = true;
        } else {
          prevWasFinal = false;
        }

        const words = norm.split(' ').filter(Boolean);
        // Capture ALL alternative transcripts (up to maxAlternatives=4) for the latest active segment
        if (i === e.results.length - 1 && res.length > 1) {
          for (let altIdx = 1; altIdx < Math.min(res.length, 4); altIdx++) {
            const altRaw = res[altIdx]?.transcript;
            if (!altRaw) continue;
            const altNorm = normalizeArabicWords(altRaw);
            if (altNorm && altNorm !== norm) {
              altCandidates.push(primaryWords.concat(altNorm.split(' ').filter(Boolean)));
            }
          }
        }
        primaryWords.push(...words);
        if (res.isFinal) {
          finalWordCount = primaryWords.length;
        }
      }

      const prevObservedCount = lastObservedSpokenCount;
      lastObservedSpokenCount = primaryWords.length;
      if (primaryWords.length < prevObservedCount && sessionSpokenOffset > 0) {
        // Android SpeechRecognizer merged/shortened an interim segment (or restarted buffer):
        // pull sessionSpokenOffset back by the shrinkage so word #0 of the next ayah is NEVER chopped off!
        const shrinkDelta = prevObservedCount - primaryWords.length;
        sessionSpokenOffset = Math.max(0, sessionSpokenOffset - shrinkDelta);
      }
      // Never let sessionSpokenOffset drift past finalWordCount when ASR contracts interim -> final!
      if (sessionSpokenOffset > finalWordCount && finalWordCount > 0 && primaryWords.length === finalWordCount) {
        sessionSpokenOffset = Math.max(0, finalWordCount - 2);
      }
      if (primaryWords.length < sessionSpokenOffset) {
        sessionSpokenOffset = Math.min(sessionSpokenOffset, finalWordCount);
      }
      // Always include at least a 1-word safety overlap behind sessionSpokenOffset if activeSpoken would be empty
      const effectiveOffset =
        sessionSpokenOffset >= primaryWords.length && primaryWords.length > 0
          ? Math.max(0, primaryWords.length - 2)
          : sessionSpokenOffset;
      const activeSpoken = primaryWords.slice(effectiveOffset);
      if (activeSpoken.length === 0) return;

      let result = matchAyahPrefix(activeSpoken, sessionTargetWords, sessionBlockedBridgeIndices);
      for (const altWords of altCandidates) {
        const altActive = altWords.slice(Math.min(effectiveOffset, altWords.length));
        const altResult = matchAyahPrefix(altActive, sessionTargetWords, sessionBlockedBridgeIndices);
        if (
          altResult.targetCount > result.targetCount ||
          (altResult.targetCount === result.targetCount && altResult.actualWordsMatched > result.actualWordsMatched)
        ) {
          result = altResult;
        }
      }

      const matchedCount = result.targetCount;
      const currentAyahBefore = pageAyahs[currentMemorizeIndex];
      const isLastAyahOfSurahOrPage =
        currentMemorizeIndex === pageAyahs.length - 1 ||
        (currentAyahBefore &&
          pageAyahs[currentMemorizeIndex + 1]?.surah?.number !== currentAyahBefore.surah?.number);

      // Rescue fallback so recitation NEVER freezes permanently on an ayah when ASR garbles a word:
      // 1. On the final ayah of the page/surah when almost all words were spoken.
      // 2. On ANY ayah when user spoke enough words and whole-ayah fuzzy match confirms it.
      let forceCompleteCurrentAyah = false;
      if (matchedCount <= sessionMaxTargetReached && currentAyahBefore) {
        let curClean = currentAyahBefore.text || '';
        if (
          currentAyahBefore.numberInSurah === 1 &&
          currentAyahBefore.surah.number !== 1 &&
          currentAyahBefore.surah.number !== 9
        ) {
          curClean = stripBismillah(curClean);
        }
        const curTargetWords = normalizeArabicWords(curClean).split(' ').filter(Boolean);
        const totalCurWords = curTargetWords.length;

        if (isLastAyahOfSurahOrPage && totalCurWords >= 1 && revealedWordCount >= totalCurWords - 1) {
          // Instant last-word check even on live interim speech (zero wait for isFinal!)
          const finalTargetNorm = normalizeArabicForMatching(curTargetWords[totalCurWords - 1] || '');
          const tailSpoken = activeSpoken.slice(-3);
          const interimFinalHit = tailSpoken.some((w) => {
            const nw = normalizeArabicForMatching(w);
            if (!nw || !finalTargetNorm) return false;
            if (nw === finalTargetNorm) return true;
            if (nw.length >= 3 && finalTargetNorm.startsWith(nw)) return true;
            if (finalTargetNorm.length >= 3 && nw.startsWith(finalTargetNorm.slice(0, 3))) return true;
            return nw.length >= 3 && finalTargetNorm.length >= 3 && calcSimilarity(nw, finalTargetNorm) >= 0.56;
          });
          if (interimFinalHit || compareTexts(activeSpoken.join(' '), curClean)) {
            forceCompleteCurrentAyah = true;
          }
        } else if (
          totalCurWords >= 2 &&
          activeSpoken.length >= totalCurWords &&
          finalWordCount > sessionSpokenOffset &&
          compareTexts(activeSpoken.join(' '), curClean)
        ) {
          forceCompleteCurrentAyah = true;
        }
        if (!forceCompleteCurrentAyah) return;
      }

      let advancedAyah = false;

      if (!forceCompleteCurrentAyah) {
        sessionMaxTargetReached = matchedCount;
        const reachedDest = sessionTargetMapping[sessionMaxTargetReached - 1];
        if (!reachedDest) return;

        // Complete any ayahs we moved past seamlessly in one breath
        while (currentMemorizeIndex < reachedDest.ayahIndex) {
          const prevAyah = pageAyahs[currentMemorizeIndex];
          const oldWrapper = document.getElementById(
            `ayah-${prevAyah.surah.number}-${prevAyah.numberInSurah}`
          );
          if (oldWrapper) {
            oldWrapper.querySelectorAll('.quran-word').forEach((w) => {
              w.classList.remove('quran-word--hidden');
              w.classList.add('quran-word--revealed');
            });
            oldWrapper.classList.add('ayah-success-flash');
            setTimeout(() => oldWrapper.classList.remove('ayah-success-flash'), 800);
          }
          currentMemorizeIndex++;
          advancedAyah = true;
        }

        // Reveal spoken words in current ayah IMMEDIATELY
        revealedWordCount = reachedDest.wordIndex + 1;
      }

      const currentAyah = pageAyahs[currentMemorizeIndex];
      const activeWrapper = currentAyah
        ? document.getElementById(`ayah-${currentAyah.surah.number}-${currentAyah.numberInSurah}`)
        : null;

      if (activeWrapper && !forceCompleteCurrentAyah) {
        const wordEls = activeWrapper.querySelectorAll('.quran-word');
        for (let idx = 0; idx < wordEls.length; idx++) {
          wordEls[idx].classList.toggle('quran-word--hidden', idx >= revealedWordCount);
          wordEls[idx].classList.toggle('quran-word--revealed', idx < revealedWordCount);
        }
      }

      // Check if current ayah is now completed (100% match OR >= 78% on final ayah of surah/page)
      let currentAyahEndTarget = 0;
      let currentAyahTotalWords = 0;
      for (let i = 0; i < sessionTargetMapping.length; i++) {
        if (sessionTargetMapping[i].ayahIndex === currentMemorizeIndex) {
          currentAyahEndTarget = i + 1;
          currentAyahTotalWords = sessionTargetMapping[i].ayahTotalWords;
        } else if (sessionTargetMapping[i].ayahIndex > currentMemorizeIndex) {
          break;
        }
      }

      const isCurrentLastOfSurahOrPage =
        currentMemorizeIndex === pageAyahs.length - 1 ||
        (currentAyah &&
          pageAyahs[currentMemorizeIndex + 1]?.surah?.number !== currentAyah.surah?.number);

      // Instant last-word completion on the last ayah of the page/surah (checks live interim word too!)
      let lastWordInstantHit = false;
      if (
        isCurrentLastOfSurahOrPage &&
        currentAyah &&
        currentAyahTotalWords >= 2 &&
        revealedWordCount === currentAyahTotalWords - 1
      ) {
        let curCleanNow = currentAyah.text || '';
        if (currentAyah.numberInSurah === 1 && currentAyah.surah.number !== 1 && currentAyah.surah.number !== 9) {
          curCleanNow = stripBismillah(curCleanNow);
        }
        const cw = normalizeArabicWords(curCleanNow).split(' ').filter(Boolean);
        const lastTargetNorm = normalizeArabicForMatching(cw[cw.length - 1] || '');
        const extraSpokenAfterPrev = activeSpoken.slice(Math.max(0, result.spokenCount || 0));
        if (extraSpokenAfterPrev.length > 0 && lastTargetNorm) {
          lastWordInstantHit = extraSpokenAfterPrev.some((w) => {
            const nw = normalizeArabicForMatching(w);
            if (!nw) return false;
            if (nw === lastTargetNorm) return true;
            if (nw.length >= 3 && lastTargetNorm.startsWith(nw)) return true;
            if (lastTargetNorm.length >= 3 && nw.startsWith(lastTargetNorm.slice(0, 3))) return true;
            return nw.length >= 3 && lastTargetNorm.length >= 3 && calcSimilarity(nw, lastTargetNorm) >= 0.56;
          });
        }
      }

      const lastAyahNearComplete =
        lastWordInstantHit ||
        (isCurrentLastOfSurahOrPage &&
          currentAyahTotalWords >= 3 &&
          revealedWordCount >= currentAyahTotalWords - 1 &&
          finalWordCount > sessionSpokenOffset);

      if (
        forceCompleteCurrentAyah ||
        lastAyahNearComplete ||
        (matchedCount >= currentAyahEndTarget && currentAyahEndTarget > 0)
      ) {
        if (activeWrapper) {
          activeWrapper.querySelectorAll('.quran-word').forEach((w) => {
            w.classList.remove('quran-word--hidden');
            w.classList.add('quran-word--revealed');
          });
          activeWrapper.classList.add('ayah-success-flash');
          setTimeout(() => activeWrapper.classList.remove('ayah-success-flash'), 800);
        }
        if (navigator.vibrate) {
          try { navigator.vibrate(40); } catch {}
        }

        currentMemorizeIndex++;
        revealedWordCount = 0;
        advancedAyah = true;
      }

      // Rebase spoken offset & targets whenever an ayah completes so the next/last ayah
      // starts fresh (never blocked by earlier stumbles or long 15-line page history!)
      if (advancedAyah) {
        const consumedWords = forceCompleteCurrentAyah
          ? activeSpoken.length
          : Math.min(activeSpoken.length, result.spokenCount || 0);
        sessionSpokenOffset = Math.min(primaryWords.length, effectiveOffset + consumedWords);
        sessionMaxTargetReached = 0;
        buildSessionTargets();
      }

      syncMemorizeVisibility();
      if (advancedAyah) {
        const wasListeningNow = Boolean(speechController?.isListening());
        if (isParentalLocked) {
          updateParentalLockProgress(currentMemorizeIndex, activePageNum);
        }
        updateMemorizeUI();
        if (currentMemorizeIndex >= pageAyahs.length) {
          celebrateCompletion(wasListeningNow);
        }
      }
    },
  });

  return speechController;
}

async function startListening() {
  document.body.classList.remove('memorize-revealed');
  await ensureSpeechController().start();
}

function stopListening(withChime = false) {
  speechController?.stop(withChime);
  document.body.classList.add('memorize-revealed');
  updateMicUI(false);
}

function updateMicUI(listening) {
  const btn = document.getElementById('memorize-mic-btn');
  if (!btn) return;
  document.body.classList.toggle('memorize-listening', listening);
  btn.classList.toggle('listening', listening);
  btn.innerHTML = listening
    ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2"></rect></svg>`
    : `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20"></polygon></svg>`;
}

function updateLockUI() {
  const lockBtn = document.getElementById('memorize-lock-btn');
  if (lockBtn) lockBtn.textContent = isParentalLocked ? '🔒' : '🔓';
}

function showPinModal(action) {
  pendingPinAction = action;
  const overlay = document.getElementById('pin-modal-overlay');
  const title = document.getElementById('pin-modal-title');
  const inputs = document.querySelectorAll('.pin-input');

  if (title) {
    title.textContent = action === 'lock' ? t('mem_set_pin_title') : t('mem_enter_pin_title');
  }
  inputs.forEach((input) => (input.value = ''));
  overlay?.classList.add('active');
  setTimeout(() => inputs[0]?.focus(), 100);
}

function hidePinModal() {
  document.getElementById('pin-modal-overlay')?.classList.remove('active');
  pendingPinAction = null;
}

function handlePinSubmit() {
  const pinInputs = document.querySelectorAll('.pin-input');
  const pin = Array.from(pinInputs)
    .map((i) => i.value)
    .join('');

  if (pin.length !== 4) {
    showToast(t('mem_pin_4digits'), 'error');
    return;
  }

  if (pendingPinAction === 'lock') {
    isParentalLocked = true;
    updateLockUI();
    const currentSurahForLock = pageAyahs[currentMemorizeIndex]?.surah?.number || activeSurahNum;
    activeSurahNum = currentSurahForLock;
    saveParentalLock(pin, currentSurahForLock, currentMemorizeIndex, activePageNum);
    hidePinModal();
    showToast(t('mem_pin_locked'), 'success');
    return;
  }

  if (!verifyParentalPin(pin)) {
    showToast(t('mem_pin_wrong'), 'error');
    pinInputs.forEach((i) => (i.value = ''));
    pinInputs[0]?.focus();
    return;
  }

  const action = pendingPinAction;
  hidePinModal();

  if (action === 'unlock') {
    isParentalLocked = false;
    updateLockUI();
    clearParentalLock();
    showToast(t('mem_pin_unlocked'), 'success');
  } else if (action === 'hint') {
    revealAyah(currentMemorizeIndex, true);
  } else if (action === 'exit') {
    isParentalLocked = false;
    updateLockUI();
    clearParentalLock();
    toggleMemorizeMode(false);
  } else if (action === 'back') {
    isParentalLocked = false;
    clearParentalLock();
    window.location.hash = '#/quran';
  }
}

function syncMemorizeVisibility() {
  if (!isMemorizeMode) return;
  if (!pageAyahs || pageAyahs.length === 0) {
    pageAyahs = getCachedPageLocal(activePageNum)?.ayahs || [];
  }
  if (!pageAyahs || pageAyahs.length === 0) return;

  pageAyahs.forEach((a, i) => {
    const wrapper = document.getElementById(`ayah-${a.surah.number}-${a.numberInSurah}`);
    if (!wrapper) return;

    if (i < currentMemorizeIndex) {
      wrapper.classList.remove('mushaf-ayah--hidden');
      wrapper.querySelectorAll('.quran-word').forEach((el) => {
        el.classList.remove('quran-word--hidden');
        el.classList.add('quran-word--revealed');
      });
    } else if (i === currentMemorizeIndex) {
      wrapper.classList.remove('mushaf-ayah--hidden');
      const wordEls = wrapper.querySelectorAll('.quran-word');
      for (let wIdx = 0; wIdx < wordEls.length; wIdx++) {
        wordEls[wIdx].classList.toggle('quran-word--hidden', wIdx >= revealedWordCount);
        wordEls[wIdx].classList.toggle('quran-word--revealed', wIdx < revealedWordCount);
      }
    } else {
      wrapper.classList.add('mushaf-ayah--hidden');
      wrapper.querySelectorAll('.quran-word').forEach((el) => {
        el.classList.add('quran-word--hidden');
        el.classList.remove('quran-word--revealed');
      });
    }
  });
}

// ─── Context Menu ─────────────────────────────────────────────

function showAyahMenu(clientX, clientY, ayahEl) {
  clearSearchSpotlight();
  if (lastSelectedAyahEl) {
    getAyahElements(
      parseInt(lastSelectedAyahEl.dataset.surah, 10),
      parseInt(lastSelectedAyahEl.dataset.ayah, 10)
    ).forEach((el) => el.classList.remove('ayah-selected'));
  }
  if (lastSelectedContainerEl) lastSelectedContainerEl.classList.remove('mushaf-has-focus');
  const selSurah = parseInt(ayahEl.dataset.surah, 10);
  const selAyah = parseInt(ayahEl.dataset.ayah, 10);
  getAyahElements(selSurah, selAyah).forEach((el) => el.classList.add('ayah-selected'));
  lastSelectedAyahEl = ayahEl;
  const containerEl = ayahEl.closest('.mushaf-text-container');
  if (containerEl) {
    containerEl.classList.add('mushaf-has-focus');
    lastSelectedContainerEl = containerEl;
  }

  selectedAyahData = {
    surahNum: parseInt(ayahEl.dataset.surah, 10),
    surahName: ayahEl.dataset.surahname,
    ayahNum: parseInt(ayahEl.dataset.ayah, 10),
    text: ayahEl.dataset.text || '',
    el: ayahEl,
  };

  // Prefetch Tafsir immediately when the ayah menu opens so tapping Tafsir is 0ms instant!
  const prefetchLang = getLang();
  const prefetchKey = `${prefetchLang}:${selectedAyahData.surahNum}:${selectedAyahData.ayahNum}`;
  if (!tafsirMemCache.has(prefetchKey)) {
    getAyahTafsir(selectedAyahData.surahNum, selectedAyahData.ayahNum, prefetchLang)
      .then((res) => setTafsirMemCache(prefetchKey, res))
      .catch(() => {});
  }

  // Sync Bookmark button label & filled state for already-bookmarked ayahs
  const bmBtn = document.getElementById('bubble-bookmark-btn');
  if (bmBtn) {
    const marked = isBookmarked(selectedAyahData.surahNum, selectedAyahData.ayahNum);
    bmBtn.classList.toggle('is-active', marked);
    const bmIcon = bmBtn.querySelector('.btn-icon');
    const bmLabel = bmBtn.querySelector('.btn-label');
    if (bmIcon) {
      bmIcon.innerHTML = marked
        ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>'
        : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
    }
    if (bmLabel) {
      bmLabel.textContent = marked ? t('quran_bookmark_remove_short') : t('quran_bookmark_short');
    }
  }

  const menu = document.getElementById('ayah-context-menu');
  const bubble = document.getElementById('ctx-bubble');
  if (!menu) return;

  // Prevent Android WebView native text selection handles on long-press
  try {
    window.getSelection?.()?.removeAllRanges?.();
  } catch {}

  menu.classList.remove('hidden');

  if (bubble) {
    const rects = ayahEl.getClientRects ? Array.from(ayahEl.getClientRects()).filter((r) => r.width > 0 && r.height > 0) : [];
    const fallbackRect = ayahEl.getBoundingClientRect();
    const ayahMinTop = rects.length ? Math.min(...rects.map((r) => r.top)) : fallbackRect.top;
    const ayahMaxBottom = rects.length ? Math.max(...rects.map((r) => r.bottom)) : fallbackRect.bottom;
    const medallion = ayahEl.querySelector('.ayah-medallion') || ayahEl;
    const medRect = medallion.getBoundingClientRect();
    const anchorX = medRect.width > 0 ? medRect.left + medRect.width * 0.5 : clientX;

    const bubbleWidth = bubble.offsetWidth || 260;
    const bubbleHeight = bubble.offsetHeight || 48;
    let left = anchorX - bubbleWidth * 0.5;

    if (left < 10) left = 10;
    else if (left + bubbleWidth > window.innerWidth - 10) {
      left = window.innerWidth - bubbleWidth - 10;
    }

    const isFullscreen = document.body.classList.contains('fullscreen-mushaf');
    const headerEl = !isFullscreen ? document.querySelector('.page--mushaf-reader .mushaf-header') : null;
    const headerBottom = headerEl ? Math.ceil(headerEl.getBoundingClientRect().bottom) : 0;
    const safeTop = isFullscreen ? 40 : Math.max(88, headerBottom + 10);
    const safeBottom = isFullscreen ? 32 : 84;
    const maxTop = Math.max(safeTop, window.innerHeight - bubbleHeight - safeBottom);

    // Prefer placing the bar BELOW the entire ayah so the user can read the whole ayah clearly!
    let top = ayahMaxBottom + 12;
    let tailSide = 'top';

    // If the ayah is near/at the very bottom of the page and bar would clip off-screen, flip cleanly ABOVE the ayah
    if (top > maxTop) {
      const aboveTop = ayahMinTop - bubbleHeight - 12;
      if (aboveTop >= safeTop) {
        top = aboveTop;
        tailSide = 'bottom';
      } else {
        // Ultra-long ayah filling the screen: clamp safely inside viewport so bar is NEVER cut off!
        top = Math.max(safeTop, Math.min(maxTop, clientY + 18));
        tailSide = 'top';
      }
    }

    const tailX = Math.max(18, Math.min(bubbleWidth - 18, anchorX - left));
    bubble.dataset.tail = tailSide;
    bubble.style.setProperty('--tail-x', `${tailX.toFixed(1)}px`);
    bubble.style.transformOrigin =
      tailSide === 'bottom'
        ? `${tailX.toFixed(1)}px calc(100% + 12px)`
        : `${tailX.toFixed(1)}px -12px`;
    bubble.style.left = `${left.toFixed(1)}px`;
    bubble.style.top = `${top.toFixed(1)}px`;
    menu.classList.add('active');
  } else {
    void menu.offsetWidth;
    menu.classList.add('active');
  }
}

function hideAyahMenu() {
  const menu = document.getElementById('ayah-context-menu');
  if (!menu) return;
  menu.classList.remove('active');
  if (lastSelectedAyahEl) {
    getAyahElements(
      parseInt(lastSelectedAyahEl.dataset.surah, 10),
      parseInt(lastSelectedAyahEl.dataset.ayah, 10)
    ).forEach((el) => el.classList.remove('ayah-selected'));
    lastSelectedAyahEl = null;
  }
  if (lastSelectedContainerEl) {
    lastSelectedContainerEl.classList.remove('mushaf-has-focus');
    lastSelectedContainerEl = null;
  }
  setTimeout(() => {
    if (!menu.classList.contains('active')) {
      menu.classList.add('hidden');
    }
  }, 85);
}

function updateHeaderBookmarkState(pageNum = activePageNum) {
  const btn = document.getElementById('btn-mushaf-bookmarks');
  if (!btn) return;
  const pageData = getCachedPageLocal(pageNum);
  const bookmarks = getBookmarks();
  let pageHasBookmark = bookmarks.some((b) => b.pageNumber === pageNum);
  if (!pageHasBookmark && pageData?.ayahs?.length) {
    const bmSet = new Set(bookmarks.map((b) => `${b.surahNumber}:${b.ayahNumber}`));
    pageHasBookmark = pageData.ayahs.some((a) => bmSet.has(`${a.surah.number}:${a.numberInSurah}`));
  }
  btn.classList.toggle('is-bookmarked-page', pageHasBookmark);
  btn.innerHTML = pageHasBookmark
    ? '<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>'
    : '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
}

function initContextMenuEvents() {
  document.getElementById('ctx-backdrop')?.addEventListener('click', hideAyahMenu);

  document.getElementById('bubble-play-btn')?.addEventListener('click', async () => {
    const data = selectedAyahData;
    hideAyahMenu();
    if (!data) return;

    // Fast synchronous path inside click gesture
    if (audioPlayer.surahNumber === data.surahNum && audioPlayer.surahAyahs.length > 0) {
      audioPlayer.playFullSurah(data.surahNum, false, data.ayahNum);
      return;
    }

    try {
      const surah = await getSurah(data.surahNum);
      if (!isMounted) return;
      audioPlayer.init(surah.ayahs, surah.number, (state) => updateAudioPlayerUI(state));
      // Play continuous full-surah stream starting seamlessly at the selected ayah!
      audioPlayer.playFullSurah(surah.number, false, data.ayahNum);
    } catch (e) {
      console.error('Error playing ayah', e);
    }
  });

  document.getElementById('bubble-bookmark-btn')?.addEventListener('click', () => {
    const data = selectedAyahData;
    hideAyahMenu();
    if (!data) return;

    const alreadyMarked = isBookmarked(data.surahNum, data.ayahNum);
    if (alreadyMarked) {
      removeBookmark(data.surahNum, data.ayahNum);
      getAyahElements(data.surahNum, data.ayahNum).forEach((el) => el.classList.remove('ayah-bookmarked'));
      updateHeaderBookmarkState(activePageNum);
      showToast(t('quran_bookmark_removed'), 'info', 1800);
      if (navigator.vibrate) {
        try { navigator.vibrate(15); } catch {}
      }
      return;
    }

    const snippet = data.text.length > 42 ? `${data.text.substring(0, 42)}...` : data.text;
    getAyahElements(data.surahNum, data.ayahNum).forEach((el) => el.classList.add('ayah-bookmarked'));

    saveLastRead(data.surahNum, data.surahName, data.ayahNum, snippet, activePageNum, true);
    addBookmark(data.surahNum, data.surahName, data.ayahNum, snippet, activePageNum);
    updateHeaderBookmarkState(activePageNum);
    showToast(t('quran_bookmarked'), 'success', 2000);

    if (navigator.vibrate) {
      try { navigator.vibrate([30, 20, 30]); } catch {}
    }
  });

  // In-Mushaf Bookmarks Sheet (instant view, 1-tap page bookmark, jump, and delete)
  const bookmarksSheet = document.getElementById('mushaf-bookmarks-sheet');
  const closeBookmarksSheet = () => {
    if (!bookmarksSheet) return;
    bookmarksSheet.classList.remove('active');
    setTimeout(() => {
      if (!bookmarksSheet.classList.contains('active')) {
        bookmarksSheet.classList.add('hidden');
      }
    }, 170);
  };

  const renderBookmarksSheetList = () => {
    const listEl = document.getElementById('mushaf-bookmarks-list');
    const countEl = document.getElementById('bookmarks-sheet-count');
    if (!listEl) return;
    const isAr = getLang() === 'ar';
    const items = getBookmarks();
    if (countEl) {
      countEl.textContent =
        items.length > 0
          ? isAr
            ? `${toArabicNum(items.length)} علامة محفوظة`
            : `${items.length} saved`
          : '';
    }
    if (items.length === 0) {
      listEl.innerHTML = `
        <div class="bookmarks-empty-state bookmarks-empty-state--sheet">
          <p class="bookmarks-empty-state__title">${t('quran_no_bookmarks')}</p>
          <p class="bookmarks-empty-state__hint">${t('quran_bookmarks_empty_hint')}</p>
        </div>
      `;
      return;
    }
    listEl.innerHTML = items
      .map((b) => {
        const meta = getSurahMeta(b.surahNumber);
        const surahLabel = meta ? (isAr ? meta.name : meta.englishName) : b.surahName || '';
        const ayahStr = isAr
          ? `${t('quran_ayah_single')} ${toArabicNum(b.ayahNumber)}`
          : `${t('quran_ayah_single')} ${b.ayahNumber}`;
        const pageStr = b.pageNumber
          ? isAr
            ? ` • ص ${toArabicNum(b.pageNumber)}`
            : ` • P. ${b.pageNumber}`
          : '';
        return `
          <div class="mushaf-bm-row" data-surah="${b.surahNumber}" data-ayah="${b.ayahNumber}" data-page="${b.pageNumber || ''}">
            <button type="button" class="mushaf-bm-row__main">
              <div class="mushaf-bm-row__head">
                <span class="mushaf-bm-row__surah">${escapeHtml(surahLabel)}</span>
                <span class="mushaf-bm-row__meta">${ayahStr}${pageStr}</span>
              </div>
            </button>
            <button type="button" class="mushaf-bm-row__del deen-close-btn" data-surah="${b.surahNumber}" data-ayah="${b.ayahNumber}" aria-label="${t('quran_remove_bookmark')}">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
            </button>
          </div>
        `;
      })
      .join('');
  };

  document.getElementById('btn-mushaf-rotate')?.addEventListener('click', () => {
    const currentlyLand = window.matchMedia?.('(orientation: landscape)')?.matches;
    setMushafOrientation(typeof currentlyLand === 'boolean' ? !currentlyLand : !mushafLandscapeMode);
  });

  document.getElementById('btn-mushaf-bookmarks')?.addEventListener('click', () => {
    if (isMemorizeMode && isParentalLocked) {
      showPinModal('unlock');
      return;
    }
    if (!bookmarksSheet) return;
    renderBookmarksSheetList();
    bookmarksSheet.classList.remove('hidden');
    void bookmarksSheet.offsetWidth;
    bookmarksSheet.classList.add('active');
  });
  document.getElementById('bookmarks-sheet-backdrop')?.addEventListener('click', closeBookmarksSheet);
  document.getElementById('bookmarks-sheet-close')?.addEventListener('click', closeBookmarksSheet);

  document.getElementById('btn-bookmark-current-page')?.addEventListener('click', () => {
    const pageData = getCachedPageLocal(activePageNum);
    const firstAyah = pageData?.ayahs?.[0];
    if (!firstAyah) return;
    let cleanText = firstAyah.text || '';
    if (firstAyah.numberInSurah === 1 && firstAyah.surah.number !== 1 && firstAyah.surah.number !== 9) {
      cleanText = stripBismillah(cleanText);
    }
    const snippet = cleanText.length > 42 ? `${cleanText.substring(0, 42)}...` : cleanText;
    addBookmark(firstAyah.surah.number, firstAyah.surah.name, firstAyah.numberInSurah, snippet, activePageNum);
    saveLastRead(firstAyah.surah.number, firstAyah.surah.name, firstAyah.numberInSurah, snippet, activePageNum, true);
    getAyahElements(firstAyah.surah.number, firstAyah.numberInSurah).forEach((el) => el.classList.add('ayah-bookmarked'));
    updateHeaderBookmarkState(activePageNum);
    renderBookmarksSheetList();
    showToast(t('quran_bookmarked'), 'success', 1800);
  });

  document.getElementById('mushaf-bookmarks-list')?.addEventListener('click', async (e) => {
    const delBtn = e.target.closest('.mushaf-bm-row__del');
    if (delBtn) {
      e.stopPropagation();
      const sNum = parseInt(delBtn.dataset.surah, 10);
      const aNum = parseInt(delBtn.dataset.ayah, 10);
      removeBookmark(sNum, aNum);
      getAyahElements(sNum, aNum).forEach((el) => el.classList.remove('ayah-bookmarked'));
      updateHeaderBookmarkState(activePageNum);
      renderBookmarksSheetList();
      showToast(t('quran_bookmark_removed'), 'info', 1600);
      return;
    }

    const row = e.target.closest('.mushaf-bm-row');
    if (!row) return;
    const sNum = parseInt(row.dataset.surah, 10);
    const aNum = parseInt(row.dataset.ayah, 10);
    let targetPage = parseInt(row.dataset.page, 10);
    closeBookmarksSheet();

    if (!Number.isFinite(targetPage) || targetPage < 1 || targetPage > 604) {
      targetPage = getPageForAyahSync(sNum, aNum) || (await getPageForAyah(sNum, aNum).catch(() => getSurahStartPage(sNum)));
    }
    if (!isMounted || !targetPage) return;

    activeSurahNum = sNum;
    pendingHighlightAyah = { surahNum: sNum, ayahNum: aNum };
    if (targetPage === activePageNum) {
      const targetEl = document.getElementById(`ayah-${sNum}-${aNum}`);
      if (targetEl) {
        targetEl.classList.add('ayah-bookmarked');
        pendingHighlightAyah = null;
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } else {
      jumpToMushafPage(targetPage, false);
    }
  });

  const formatShareText = (data) =>
    `﴿ ${data.text} ﴾\n[${data.surahName} : ${toArabicNum(data.ayahNum)}]`;

  const tafsirSheet = document.getElementById('mushaf-tafsir-sheet');
  const tafsirCard = tafsirSheet?.querySelector('.mushaf-tafsir-card');
  let activeTafsirTarget = null;
  let tafsirLoadSeq = 0;

  let tafsirFontSize = 21;
  try {
    const savedFs = parseInt(localStorage.getItem('deen-tafsir-fs'), 10);
    if (Number.isFinite(savedFs) && savedFs >= 17 && savedFs <= 28) {
      tafsirFontSize = savedFs;
    }
  } catch {}
  const applyTafsirFontSize = (nextFs, persist = false) => {
    tafsirFontSize = Math.max(17, Math.min(28, nextFs));
    if (tafsirSheet) {
      tafsirSheet.style.setProperty('--tafsir-fs', `${tafsirFontSize}px`);
    }
    const decBtn = document.getElementById('tafsir-fs-dec');
    const incBtn = document.getElementById('tafsir-fs-inc');
    if (decBtn) decBtn.disabled = tafsirFontSize <= 17;
    if (incBtn) incBtn.disabled = tafsirFontSize >= 28;
    if (persist) {
      try { localStorage.setItem('deen-tafsir-fs', String(tafsirFontSize)); } catch {}
    }
  };
  applyTafsirFontSize(tafsirFontSize, false);

  const closeTafsirSheet = () => {
    if (!tafsirSheet) return;
    tafsirSheet.classList.remove('active');
    setTimeout(() => {
      if (!tafsirSheet.classList.contains('active')) {
        tafsirSheet.classList.add('hidden');
      }
    }, 170);
  };
  document.getElementById('tafsir-sheet-backdrop')?.addEventListener('click', closeTafsirSheet);
  document.getElementById('tafsir-sheet-close')?.addEventListener('click', closeTafsirSheet);
  document.getElementById('tafsir-prev-ayah')?.addEventListener('click', () => stepTafsirAyah(-1));
  document.getElementById('tafsir-next-ayah')?.addEventListener('click', () => stepTafsirAyah(1));
  document.getElementById('tafsir-fs-dec')?.addEventListener('click', () => applyTafsirFontSize(tafsirFontSize - 2, true));
  document.getElementById('tafsir-fs-inc')?.addEventListener('click', () => applyTafsirFontSize(tafsirFontSize + 2, true));
  document.getElementById('tafsir-copy-btn')?.addEventListener('click', async () => {
    if (!activeTafsirTarget) return;
    const isArLang = getLang() === 'ar';
    const bodyText = document.getElementById('tafsir-sheet-body')?.textContent?.trim() || '';
    const ayahClean = activeTafsirTarget.text || '';
    const numStr = isArLang ? toArabicNum(activeTafsirTarget.ayahNum) : String(activeTafsirTarget.ayahNum);
    const copyStr = `﴿ ${ayahClean} ﴾\n[${activeTafsirTarget.surahName} : ${numStr}]\n\n${isArLang ? 'التفسير:' : 'Tafsir:'}\n${bodyText}`;
    try {
      await navigator.clipboard.writeText(copyStr);
      showToast(isArLang ? 'تم نسخ الآية والتفسير' : 'Ayah & Tafsir copied', 'success', 1800);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = copyStr;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch {}
      ta.remove();
      showToast(isArLang ? 'تم نسخ الآية والتفسير' : 'Ayah & Tafsir copied', 'success', 1800);
    }
  });

  const resolveAyahTextSync = (surahNum, ayahNum) => {
    const domEl = document.getElementById(`ayah-${surahNum}-${ayahNum}`);
    if (domEl?.dataset?.text) return domEl.dataset.text;
    const sData = getSurahSync(surahNum);
    const found = sData?.ayahs?.find((a) => a.numberInSurah === ayahNum);
    if (found?.text) {
      let txt = found.text;
      if (ayahNum === 1 && surahNum !== 1 && surahNum !== 9) {
        txt = stripBismillah(txt);
      }
      return txt.trim();
    }
    return '';
  };

  const openTafsirForAyah = (surahNum, ayahNum, initialText = '') => {
    if (!tafsirSheet) return;
    const lang = getLang();
    const isAr = lang === 'ar';
    const meta = getSurahMeta(surahNum);
    const surahName = meta ? (isAr ? meta.name : meta.englishName) : '';
    const textNow = cleanUthmaniDisplayText(initialText || resolveAyahTextSync(surahNum, ayahNum));
    activeTafsirTarget = { surahNum, ayahNum, surahName, text: textNow };

    const seq = ++tafsirLoadSeq;
    const cacheKey = `${lang}:${surahNum}:${ayahNum}`;
    const cached = tafsirMemCache.get(cacheKey);
    const titleEl = document.getElementById('tafsir-sheet-title');
    const sourceEl = document.getElementById('tafsir-sheet-source');
    const bodyLabelEl = document.getElementById('tafsir-body-label');
    const ayahTextEl = document.getElementById('tafsir-sheet-ayah');
    const bodyEl = document.getElementById('tafsir-sheet-body');
    const scrollEl = document.getElementById('tafsir-sheet-scroll');
    const prevBtn = document.getElementById('tafsir-prev-ayah');
    const nextBtn = document.getElementById('tafsir-next-ayah');

    if (prevBtn) prevBtn.disabled = surahNum <= 1 && ayahNum <= 1;
    if (nextBtn) nextBtn.disabled = surahNum >= 114 && ayahNum >= (meta?.numberOfAyahs || 6);
    if (scrollEl) scrollEl.scrollTop = 0;

    if (titleEl) {
      titleEl.textContent = isAr
        ? `${surahName} • آية ${toArabicNum(ayahNum)}`
        : `${surahName} • Ayah ${ayahNum}`;
    }
    const edLabel = cached?.editionName || (isAr ? 'التفسير الميسر' : 'Sahih International');
    if (sourceEl) sourceEl.textContent = edLabel;
    if (bodyLabelEl) bodyLabelEl.textContent = edLabel;
    if (ayahTextEl) {
      ayahTextEl.textContent = textNow ? `﴿ ${textNow} ﴾` : '';
    }
    if (bodyEl) {
      bodyEl.scrollTop = 0;
      bodyEl.classList.remove('is-loaded');
      bodyEl.textContent = cached?.text || (isAr ? 'جاري تحميل التفسير...' : 'Loading Tafsir...');
    }

    const totalInSurah = meta?.numberOfAyahs || 0;
    if (ayahNum < totalInSurah) {
      const nextKey = `${lang}:${surahNum}:${ayahNum + 1}`;
      if (!tafsirMemCache.has(nextKey)) {
        getAyahTafsir(surahNum, ayahNum + 1, lang)
          .then((r) => setTafsirMemCache(nextKey, r))
          .catch(() => {});
      }
    }
    if (ayahNum > 1) {
      const prevKey = `${lang}:${surahNum}:${ayahNum - 1}`;
      if (!tafsirMemCache.has(prevKey)) {
        getAyahTafsir(surahNum, ayahNum - 1, lang)
          .then((r) => setTafsirMemCache(prevKey, r))
          .catch(() => {});
      }
    }

    if (!textNow) {
      getSurah(surahNum)
        .then((sData) => {
          if (!isMounted || seq !== tafsirLoadSeq) return;
          const found = sData?.ayahs?.find((a) => a.numberInSurah === ayahNum);
          if (found?.text && ayahTextEl) {
            let txt = found.text;
            if (ayahNum === 1 && surahNum !== 1 && surahNum !== 9) txt = stripBismillah(txt);
            const cleaned = cleanUthmaniDisplayText(txt.trim());
            if (activeTafsirTarget && activeTafsirTarget.surahNum === surahNum && activeTafsirTarget.ayahNum === ayahNum) {
              activeTafsirTarget.text = cleaned;
            }
            ayahTextEl.textContent = `﴿ ${cleaned} ﴾`;
          }
        })
        .catch(() => {});
    }

    if (cached) {
      if (bodyEl) bodyEl.classList.add('is-loaded');
      return;
    }

    (async () => {
      try {
        const res = await getAyahTafsir(surahNum, ayahNum, lang);
        setTafsirMemCache(cacheKey, res);
        if (!isMounted || seq !== tafsirLoadSeq || !tafsirSheet.classList.contains('active')) return;
        if (res.editionName) {
          if (sourceEl) sourceEl.textContent = res.editionName;
          if (bodyLabelEl) bodyLabelEl.textContent = res.editionName;
        }
        if (bodyEl) {
          bodyEl.textContent = res.text || (isAr ? 'لا يتوفر تفسير لهذه الآية حالياً' : 'Tafsir unavailable');
          bodyEl.classList.add('is-loaded');
        }
      } catch {
        if (!isMounted || seq !== tafsirLoadSeq || !tafsirSheet.classList.contains('active')) return;
        if (bodyEl) {
          bodyEl.textContent = isAr
            ? 'تعذر تحميل التفسير — تأكد من الاتصال بالإنترنت'
            : 'Could not load Tafsir — please check your connection';
          bodyEl.classList.add('is-loaded');
        }
      }
    })();
  };

  const stepTafsirAyah = (delta) => {
    if (!activeTafsirTarget) return;
    let { surahNum, ayahNum } = activeTafsirTarget;
    const meta = getSurahMeta(surahNum);
    const maxAyah = meta?.numberOfAyahs || 1;
    let nextAyah = ayahNum + delta;
    let nextSurah = surahNum;
    if (nextAyah > maxAyah) {
      if (surahNum >= 114) return;
      nextSurah = surahNum + 1;
      nextAyah = 1;
    } else if (nextAyah < 1) {
      if (surahNum <= 1) return;
      nextSurah = surahNum - 1;
      nextAyah = getSurahMeta(nextSurah)?.numberOfAyahs || 1;
    }
    if (tafsirCard) {
      tafsirCard.style.transition = 'none';
      tafsirCard.style.transform = `translate3d(${delta > 0 ? '-14px' : '14px'}, 0, 0)`;
      requestAnimationFrame(() => {
        tafsirCard.style.transition = 'transform 140ms cubic-bezier(0.16, 1, 0.3, 1)';
        tafsirCard.style.transform = 'translate3d(0, 0, 0)';
      });
    }
    openTafsirForAyah(nextSurah, nextAyah);
  };

  if (tafsirCard) {
    let tStartX = 0;
    let tStartY = 0;
    let tSwiping = false;
    tafsirCard.addEventListener('touchstart', (e) => {
      const pt = e.touches?.[0];
      if (!pt) return;
      tStartX = pt.clientX;
      tStartY = pt.clientY;
      tSwiping = true;
    }, { passive: true });
    tafsirCard.addEventListener('touchend', (e) => {
      if (!tSwiping) return;
      tSwiping = false;
      const pt = e.changedTouches?.[0];
      if (!pt) return;
      const dx = pt.clientX - tStartX;
      const dy = pt.clientY - tStartY;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.35) {
        const isRtl = (tafsirSheet?.getAttribute('dir') || 'rtl') === 'rtl';
        const delta = isRtl ? (dx > 0 ? 1 : -1) : (dx < 0 ? 1 : -1);
        stepTafsirAyah(delta);
      }
    }, { passive: true });
  }

  document.getElementById('bubble-tafsir-btn')?.addEventListener('click', () => {
    const data = selectedAyahData;
    hideAyahMenu();
    if (!data || !tafsirSheet) return;
    tafsirSheet.classList.remove('hidden');
    tafsirSheet.classList.add('active');
    openTafsirForAyah(data.surahNum, data.ayahNum, data.text);
  });

  document.getElementById('bubble-share-card-btn')?.addEventListener('click', async () => {
    const data = selectedAyahData;
    hideAyahMenu();
    if (!data) return;
    try {
      const pageEl = document.querySelector('.page--mushaf-reader');
      const activeTheme = pageEl?.getAttribute('data-mushaf-theme') || 'night';
      await shareAyahAsCard({
        text: data.text,
        surahName: data.surahName,
        surahNum: data.surahNum,
        ayahNum: data.ayahNum,
        theme: activeTheme,
      });
    } catch {
      showToast(getLang() === 'ar' ? 'تعذر إنشاء صورة الآية' : 'Could not share ayah card', 'error', 2000);
    }
  });

  document.getElementById('bubble-copy-btn')?.addEventListener('click', async () => {
    const data = selectedAyahData;
    hideAyahMenu();
    if (!data) return;
    const formatted = formatShareText(data);
    let copied = false;
    try {
      await navigator.clipboard.writeText(formatted);
      copied = true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = formatted;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { copied = Boolean(document.execCommand('copy')); } catch {}
      ta.remove();
    }
    showToast(
      copied
        ? (getLang() === 'ar' ? 'تم نسخ الآية' : 'Ayah copied')
        : (getLang() === 'ar' ? 'تعذر النسخ' : 'Copy failed'),
      copied ? 'success' : 'error',
      1800
    );
  });
}

export function cleanup() {
  isMounted = false;
  audioPlayer.isBlocked = false;
  if (mushafLandscapeMode) {
    setMushafOrientation(false);
  }
  audioPlayer.stop();
  closeReciterModal();

  if (stageAnimTimer) {
    clearTimeout(stageAnimTimer);
    stageAnimTimer = null;
  }
  stageAnimating = false;
  pendingStageFinish = null;
  for (const slot of [stageSlots.prev, stageSlots.curr, stageSlots.next]) {
    if (slot?._fitRO) {
      slot._fitRO.disconnect();
      slot._fitRO = null;
    }
  }
  stageSlots = { prev: null, curr: null, next: null };
  if (warmWindowTimer) {
    clearTimeout(warmWindowTimer);
    warmWindowTimer = null;
  }
  if (offlinePrefetchTimer) {
    clearTimeout(offlinePrefetchTimer);
    offlinePrefetchTimer = null;
  }
  if (mountDeferredRaf) {
    cancelAnimationFrame(mountDeferredRaf);
    mountDeferredRaf = null;
  }
  if (zoomPersistTimer) {
    clearTimeout(zoomPersistTimer);
    zoomPersistTimer = null;
  }
  if (zoomNeighborTimer) {
    clearTimeout(zoomNeighborTimer);
    zoomNeighborTimer = null;
  }
  if (zoomPillTimer) {
    clearTimeout(zoomPillTimer);
    zoomPillTimer = null;
  }
  if (themeSnapRaf) {
    cancelAnimationFrame(themeSnapRaf);
    themeSnapRaf = null;
    document.documentElement.classList.remove('theme-switching');
  }
  if (pinchResetTimer) {
    clearTimeout(pinchResetTimer);
    pinchResetTimer = null;
  }
  if (pinchRafId) {
    cancelAnimationFrame(pinchRafId);
    pinchRafId = null;
  }
  if (swipeRafId) {
    cancelAnimationFrame(swipeRafId);
    swipeRafId = null;
  }
  if (pressTimer) {
    clearTimeout(pressTimer);
    pressTimer = null;
  }
  if (scrubRafId) {
    cancelAnimationFrame(scrubRafId);
    scrubRafId = null;
  }
  if (toolsSheetCloseTimer) {
    clearTimeout(toolsSheetCloseTimer);
    toolsSheetCloseTimer = null;
  }
  if (orientationResizeObserver) {
    orientationResizeObserver.disconnect();
    orientationResizeObserver = null;
  }
  if (orientationNeighborTimer) {
    clearTimeout(orientationNeighborTimer);
    orientationNeighborTimer = null;
  }
  if (windowBgSyncTimer) {
    clearTimeout(windowBgSyncTimer);
    windowBgSyncTimer = null;
  }
  pendingMushafWindowTheme = null;
  if (orientationResizeHandler) {
    window.removeEventListener('resize', orientationResizeHandler);
    window.removeEventListener('orientationchange', orientationResizeHandler);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', orientationResizeHandler);
    }
    orientationResizeHandler = null;
  }
  if (orientationMediaQuery && orientationMediaHandler) {
    orientationMediaQuery.removeEventListener?.('change', orientationMediaHandler);
    orientationMediaQuery = null;
    orientationMediaHandler = null;
  }
  if (fontsLoadingDoneHandler && document.fonts?.removeEventListener) {
    document.fonts.removeEventListener('loadingdone', fontsLoadingDoneHandler);
    fontsLoadingDoneHandler = null;
  }
  delete window.__deenSyncMushafViewport;

  loadedPages.clear();

  if (speechController) {
    speechController.destroy();
    speechController = null;
  }

  if (autoSaveReadTimer) {
    clearTimeout(autoSaveReadTimer);
    autoSaveReadTimer = null;
  }
  if (autoFlipMemorizeTimer) {
    clearTimeout(autoFlipMemorizeTimer);
    autoFlipMemorizeTimer = null;
  }
  pendingAutoFlipResume = false;

  isMemorizeMode = false;
  isParentalLocked = false;
  pendingPinAction = null;
  pageAyahs = [];
  selectedAyahData = null;
  lastSelectedAyahEl = null;
  lastSelectedContainerEl = null;
  lastActiveMemorizeEl = null;
  pendingHighlightAyah = null;
  clearSearchSpotlight();

  disableWakeLock();
  restoreAppWindowTheme();
  document.body.classList.remove(
    'memorize-active',
    'memorize-revealed',
    'memorize-listening',
    'fullscreen-mushaf',
    'ayah-menu-open'
  );
}

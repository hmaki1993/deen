/**
 * دين (Deen) — Main Application Entry
 */

import './fonts.css';
import './style.css';
import { route, initRouter, setCleanup, prewarmTabs, invalidateTabCache } from './router.js';
import { initTheme } from './components/theme-toggle.js';
import { renderHeader, initHeaderEvents } from './components/header.js';
import { renderNavbar, updateNavbarActive } from './components/navbar.js';
import { closeReciterModal } from './components/reciter-modal.js';
import { getParentalLock, getBookmarks } from './utils/storage.js';
import { initStartupLocationAndAdhanSync, getInstantCachedPrayerData } from './api/prayer.js';
import { maybeRunFirstLaunchPermissionsFlow } from './utils/startup-permissions.js';
import { checkForAppUpdate } from './utils/app-updater.js';
import { getSurahList } from './api/quran.js';
import { getCategories } from './api/azkar.js';
import { getTasbeehState } from './api/tasbeeh.js';
import { initFastTap } from './utils/fast-tap.js';
import { syncWidgetLang } from './i18n/index.js';
import { initStoryAudioBar } from './components/story-audio-bar.js';
import { initStoriesOfflineState, storyAudioPlayer } from './api/stories.js';
import { audioPlayer } from './api/audio.js';

// Pages (Root keep-alive tabs eager; heavy subpages lazy-loaded for fast cold boot & low RAM)
import { render as renderHome, activate as activateHome, deactivate as deactivateHome, cleanup as cleanupHome } from './pages/home.js';
import { render as renderQuranList, activate as activateQuranList, deactivate as deactivateQuranList, cleanup as cleanupQuranList } from './pages/quran-list.js';
import { render as renderAzkarList, activate as activateAzkarList } from './pages/azkar-list.js';
import { render as renderTasbeeh, activate as activateTasbeeh, deactivate as deactivateTasbeeh, cleanup as cleanupTasbeeh } from './pages/tasbeeh.js';
import { render as renderPrayer, activate as activatePrayer, deactivate as deactivatePrayer, cleanup as cleanupPrayer } from './pages/prayer.js';
import { render as renderQibla, activate as activateQibla, deactivate as deactivateQibla, cleanup as cleanupQibla } from './pages/qibla.js';
import { render as renderStoriesList, activate as activateStoriesList } from './pages/stories-list.js';

let _mushafModPromise = null;
const loadMushafReader = () => (_mushafModPromise ??= import('./pages/mushaf-reader.js'));
let _quranReaderModPromise = null;
const loadQuranReader = () => (_quranReaderModPromise ??= import('./pages/quran-reader.js'));
let _azkarViewModPromise = null;
const loadAzkarView = () => (_azkarViewModPromise ??= import('./pages/azkar-view.js'));
let _storyViewModPromise = null;
const loadStoryView = () => (_storyViewModPromise ??= import('./pages/story-view.js'));

function parseSurahId(raw) {
  const num = parseInt(raw, 10);
  if (!Number.isFinite(num) || num < 1 || num > 114) return 1;
  return num;
}

function parseAyahId(raw) {
  const num = parseInt(raw, 10);
  if (!Number.isFinite(num) || num < 1) return null;
  return num;
}

/**
 * Global Android hardware Back button handler invoked from MainActivity.java.
 * Returns true if back was consumed internally; false lets Android minimize the app.
 */
window.__deenHandleBack = function () {
  // 1. Close open PIN modal
  const pinOverlay = document.getElementById('pin-modal-overlay');
  if (pinOverlay && pinOverlay.classList.contains('active')) {
    document.getElementById('pin-cancel-btn')?.click();
    return true;
  }

  // 1b. Close open Prayer calibration / city / onboarding permissions sheet if open
  const onboardingPerms = document.getElementById('onboarding-perms-backdrop');
  if (onboardingPerms) {
    onboardingPerms.querySelector('#perms-sheet-skip')?.click();
    return true;
  }

  const prayerSheet = document.getElementById('prayer-sheet-backdrop');
  if (prayerSheet) {
    prayerSheet.remove();
    return true;
  }

  // 1c. Close Khatmah Plan modal sheet if open
  const khatmahModal = document.getElementById('khatmah-modal-sheet');
  if (khatmahModal) {
    khatmahModal.remove();
    document.body.classList.remove('modal-open');
    return true;
  }

  // 2. Close open Reciter modal
  const reciterModal = document.getElementById('reciter-modal');
  if (reciterModal && !reciterModal.classList.contains('hidden')) {
    closeReciterModal();
    return true;
  }

  // 3. Close open Audio Settings drawer & backdrop
  const audioSettings = document.getElementById('audio-settings-card');
  if (audioSettings && !audioSettings.classList.contains('hidden')) {
    audioSettings.classList.add('hidden');
    document.getElementById('audio-settings-backdrop')?.classList.add('hidden');
    return true;
  }

  // 4. Close open Mushaf Appearance / Tafsir / Bookmarks sheets
  const tafsirSheet = document.getElementById('mushaf-tafsir-sheet');
  if (tafsirSheet && !tafsirSheet.classList.contains('hidden')) {
    document.getElementById('tafsir-sheet-close')?.click();
    return true;
  }

  const bookmarksSheet = document.getElementById('mushaf-bookmarks-sheet');
  if (bookmarksSheet && !bookmarksSheet.classList.contains('hidden')) {
    document.getElementById('bookmarks-sheet-close')?.click();
    return true;
  }

  const mushafPopover = document.getElementById('mushaf-tools-sheet');
  if (mushafPopover && !mushafPopover.classList.contains('hidden')) {
    document.getElementById('mushaf-sheet-backdrop')?.click();
    return true;
  }

  // 4b. Close Home Clock Style Picker if open
  const clockPicker = document.getElementById('clock-picker-backdrop');
  if (clockPicker && !clockPicker.classList.contains('hidden')) {
    if (typeof window.__deenCloseClockPicker === 'function') {
      window.__deenCloseClockPicker();
    } else {
      clockPicker.classList.remove('is-open');
      clockPicker.classList.add('hidden');
      document.body.classList.remove('modal-open');
    }
    return true;
  }

  // 4c. Close Mushaf Quick Surah Jumper if open
  const surahJumper = document.getElementById('mushaf-jumper-sheet');
  if (surahJumper && !surahJumper.classList.contains('hidden')) {
    surahJumper.classList.remove('active');
    surahJumper.classList.add('hidden');
    return true;
  }

  // 5. Close open Ayah context menu
  const ctxMenu = document.getElementById('ayah-context-menu');
  if (ctxMenu && !ctxMenu.classList.contains('hidden')) {
    document.getElementById('ctx-backdrop')?.click();
    return true;
  }

  // 5. Respect Parental Lock when inside reader
  if (getParentalLock()) {
    document.getElementById('quran-back-btn')?.click();
    return true;
  }

  // 6. Navigate cleanly up hierarchy
  const hash = window.location.hash || '#/';
  if (/^#\/quran\/\d+/.test(hash)) {
    window.location.hash = '#/quran';
    return true;
  }
  if (/^#\/azkar\/.+/.test(hash)) {
    window.location.hash = '#/azkar';
    return true;
  }
  if (/^#\/stories\/.+/.test(hash)) {
    window.location.hash = '#/stories';
    return true;
  }
  if (hash !== '#/' && hash !== '') {
    window.location.hash = '#/';
    return true;
  }

  // On Home screen -> allow Android to move app to background
  return false;
};

function initApp() {
  initTheme();
  initFastTap();

  const app = document.getElementById('app');
  app.innerHTML = `
    ${renderHeader()}
    <main id="page-container"></main>
    ${renderNavbar()}
  `;

  initHeaderEvents();

  const pageContainer = document.getElementById('page-container');

  route('/', {
    keepAlive: true,
    render: renderHome,
    onActivate: activateHome,
    onDeactivate: deactivateHome,
    cleanup: cleanupHome,
  });

  route('/quran', {
    keepAlive: true,
    render: renderQuranList,
    onActivate: activateQuranList,
    onDeactivate: deactivateQuranList,
    cleanup: cleanupQuranList,
  });

  route('/quran/:id', (container, params) => {
    const expectedHash = window.location.hash;
    loadQuranReader; // ensure bundler keeps reference
    loadMushafReader().then((mod) => {
      if ((window.location.hash || '#/') !== expectedHash) return;
      mod.render(container, parseSurahId(params.id));
      setCleanup(mod.cleanup);
    });
  });

  route('/quran/:id/read', (container, params) => {
    const expectedHash = window.location.hash;
    loadQuranReader().then((mod) => {
      if ((window.location.hash || '#/') !== expectedHash) return;
      mod.render(container, parseSurahId(params.id));
      setCleanup(mod.cleanup);
    });
  });

  route('/quran/:id/memorize', (container, params) => {
    const expectedHash = window.location.hash;
    loadQuranReader().then((mod) => {
      if ((window.location.hash || '#/') !== expectedHash) return;
      mod.render(container, parseSurahId(params.id), null, true);
      setCleanup(mod.cleanup);
    });
  });

  route('/quran/:id/:ayah', (container, params) => {
    const expectedHash = window.location.hash;
    loadMushafReader().then((mod) => {
      if ((window.location.hash || '#/') !== expectedHash) return;
      mod.render(container, parseSurahId(params.id), parseAyahId(params.ayah));
      setCleanup(mod.cleanup);
    });
  });

  route('/azkar', {
    keepAlive: true,
    render: renderAzkarList,
    onActivate: activateAzkarList,
  });

  route('/azkar/:category', (container, params) => {
    const expectedHash = window.location.hash;
    loadAzkarView().then((mod) => {
      if ((window.location.hash || '#/') !== expectedHash) return;
      mod.render(container, params.category);
    });
  });

  route('/stories', {
    keepAlive: true,
    render: renderStoriesList,
    onActivate: activateStoriesList,
  });

  route('/stories/:id', (container, params) => {
    const expectedHash = window.location.hash;
    loadStoryView().then((mod) => {
      if ((window.location.hash || '#/') !== expectedHash) return;
      mod.render(container, params.id);
      setCleanup(mod.cleanup);
    });
  });

  route('/tasbeeh', {
    keepAlive: true,
    render: renderTasbeeh,
    onActivate: activateTasbeeh,
    onDeactivate: deactivateTasbeeh,
    cleanup: cleanupTasbeeh,
  });

  route('/prayer', {
    keepAlive: true,
    render: renderPrayer,
    onActivate: activatePrayer,
    onDeactivate: deactivatePrayer,
    cleanup: cleanupPrayer,
  });

  route('/qibla', {
    keepAlive: true,
    render: renderQibla,
    onActivate: activateQibla,
    onDeactivate: deactivateQibla,
    cleanup: cleanupQibla,
  });

  // Enforce Parental Lock initial route (or honor pending route from Widget/Notification cold start)
  const parentalLock = getParentalLock();
  if (parentalLock) {
    window.location.hash = `#/quran/${parentalLock.surahNumber}`;
  } else if (
    typeof window.__deenPendingRoute === 'string' &&
    /^#\/(tasbeeh|prayer|qibla|quran(\/\d+(\/\d+)?)?|azkar(\/(morning|evening|my-duas))?)$/.test(window.__deenPendingRoute)
  ) {
    const nextRoute = window.__deenPendingRoute;
    window.__deenPendingRoute = null;
    window.location.hash = nextRoute;
  }

  initRouter(pageContainer);
  initStoryAudioBar();
  initStoriesOfflineState().catch(() => {});
  try {
    window.Capacitor?.Plugins?.DeenSystem?.addListener?.('mediaControlAction', (ev) => {
      const action = String(ev?.action || '').trim();
      if (!action) return;
      const storyActive = Boolean(storyAudioPlayer?.isActive);
      const quranActive = Boolean(audioPlayer?.currentAyah || audioPlayer?.isSurahMode);
      if (storyActive) {
        if (action === 'play') {
          if (!storyAudioPlayer.isPlaying) storyAudioPlayer.toggle();
        } else if (action === 'pause') {
          if (storyAudioPlayer.isPlaying) storyAudioPlayer.toggle();
        } else if (action === 'toggle') {
          storyAudioPlayer.toggle();
        } else if (action === 'next') {
          storyAudioPlayer.next();
        } else if (action === 'prev') {
          storyAudioPlayer.prev();
        } else if (action === 'stop') {
          storyAudioPlayer.stop();
        } else if (action === 'seek') {
          const posMs = Number(ev?.positionMs);
          if (Number.isFinite(posMs) && posMs >= 0) {
            storyAudioPlayer.seek(posMs / 1000);
          }
        }
        return;
      }
      if (quranActive) {
        if (action === 'play') {
          if (!audioPlayer.isPlaying) audioPlayer.togglePlay?.();
        } else if (action === 'pause') {
          if (audioPlayer.isPlaying) audioPlayer.togglePlay?.();
        } else if (action === 'toggle') {
          audioPlayer.togglePlay?.();
        } else if (action === 'next') {
          audioPlayer.playNext?.();
        } else if (action === 'prev') {
          audioPlayer.playPrevious?.();
        } else if (action === 'stop') {
          audioPlayer.stop?.();
        } else if (action === 'seek') {
          const posMs = Number(ev?.positionMs);
          if (
            Number.isFinite(posMs) &&
            posMs >= 0 &&
            audioPlayer.activeAudio &&
            Number.isFinite(audioPlayer.activeAudio.duration) &&
            audioPlayer.activeAudio.duration > 0
          ) {
            audioPlayer.activeAudio.currentTime = Math.min(audioPlayer.activeAudio.duration, posMs / 1000);
            audioPlayer._syncMediaSessionAndBackground?.(true);
          }
        }
      }
    });
  } catch {
    // Ignore native media listener errors on web
  }
  try {
    const savedTheme = localStorage.getItem('deen_home_clock_style') || 'celestial_rings';
    document.body.setAttribute('data-home-theme', savedTheme);
    window.Capacitor?.Plugins?.Tasbeeh?.setWidgetClockStyle?.({ styleId: savedTheme }).catch?.(() => {});
    syncWidgetLang();
    window.Capacitor?.Plugins?.DeenSystem?.syncWidgetBookmarks?.({
      bookmarks: getBookmarks(),
    })?.catch?.(() => {});
  } catch {
    // Ignore storage errors
  }
  window.__deenAppReady = true;

  // Re-render header, navbar, and active route on language change
  window.addEventListener('langchange', () => {
    const header = document.querySelector('.app-header');
    if (header) {
      header.outerHTML = renderHeader();
      initHeaderEvents();
    }

    const navbar = document.querySelector('.bottom-nav');
    if (navbar) {
      navbar.outerHTML = renderNavbar();
    }

    invalidateTabCache();
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    prewarmTabs(['/', '/quran', '/tasbeeh', '/azkar', '/prayer', '/qibla']);
  });

  // Lightweight active tab toggle (zero DOM rebuild on route change!)
  window.addEventListener('hashchange', updateNavbarActive);

  // Pre-warm all 6 root tab panes + fonts right after first paint so even the VERY FIRST tap is 0ms!
  requestAnimationFrame(() => {
    setTimeout(() => {
      try {
        getSurahList().catch(() => {});
        getCategories();
        getInstantCachedPrayerData();
        getTasbeehState().catch(() => {});
        prewarmTabs(['/', '/quran', '/tasbeeh', '/azkar', '/prayer', '/qibla']);
        if (document.fonts && document.fonts.load) {
          document.fonts.load('700 1.7rem "Aref Ruqaa"', 'دِينٌ').catch(() => {});
          document.fonts.load('700 1.15rem "Amiri"', 'سورة الفاتحة').catch(() => {});
          document.fonts.load('400 1.15rem "Amiri"', 'سورة الفاتحة').catch(() => {});
          document.fonts.load('400 1.2rem "Uthmanic Hafs"', 'بسم الله').catch(() => {});
          document.fonts.load('400 1.2rem "Amiri Quran"', 'بسم الله').catch(() => {});
          document.fonts.load('700 1rem "Cairo"', 'دين').catch(() => {});
          document.fonts.load('600 0.85rem "Plus Jakarta Sans"', 'Al-Fatiha').catch(() => {});
        }
      } catch {
        // Ignore warmup failures
      }
    }, 10);
    setTimeout(() => {
      loadMushafReader().catch(() => {});
    }, 900);
  });

  // On first launch, prompt for required permissions upfront, then sync location & 7-day Adhan alarms
  window.__deenCheckUpdate = () => checkForAppUpdate({ force: true });
  setTimeout(() => {
    maybeRunFirstLaunchPermissionsFlow((forceLocation) => {
      initStartupLocationAndAdhanSync(Boolean(forceLocation));
      setTimeout(() => {
        checkForAppUpdate().catch(() => {});
      }, 1200);
    });
  }, 350);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}

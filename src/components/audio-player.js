/**
 * Deen App — Audio Player & Settings Drawer Component
 * Fully localized (AR/EN), O(1) active-ayah highlighting, and working Play Full Surah reset.
 */

import { audioPlayer, getCurrentReciterName } from '../api/audio.js';
import { getSurahMeta } from '../api/quran.js';
import { formatNum } from '../utils/helpers.js';
import { t, getLang } from '../i18n/index.js';

let lastHighlightedAyahEl = null;
let lastHighlightedContainerEl = null;
let pageFlipTimer = null;

/**
 * Zero-reflow 140ms GPU-composited Mushaf page turn!
 * Avoids Chromium's sluggish ~750ms scrollIntoView, avoids scroll-snap-type thrashing
 * across 604 children, and defers DOM windowing until the 140ms GPU glide finishes.
 */
export function scrollMushafViewportToPage(viewport, pageWrapper, animate = false) {
  if (!viewport || !pageWrapper) return false;

  // Support GPU 3-slot stage controller directly
  const targetPageNum = parseInt(pageWrapper.dataset?.page, 10);
  if (typeof viewport._goToPage === 'function' && targetPageNum >= 1 && targetPageNum <= 604) {
    return viewport._goToPage(targetPageNum, animate);
  }

  // Fallback for legacy horizontal scroll container
  const vpRect = viewport.getBoundingClientRect();
  const pageRect = pageWrapper.getBoundingClientRect();
  const delta = pageRect.left - vpRect.left;
  if (Math.abs(delta) <= 8) return false;

  const targetLeft = viewport.scrollLeft + delta;

  if (pageWrapper.scrollTop > 0) {
    pageWrapper.scrollTop = 0;
  }

  if (pageFlipTimer) {
    clearTimeout(pageFlipTimer);
    pageFlipTimer = null;
  }

  if (!animate) {
    delete viewport.dataset.flipping;
    viewport.scrollTo({ left: targetLeft, behavior: 'instant' });
    return true;
  }

  viewport.dataset.flipping = '1';
  viewport.scrollTo({ left: targetLeft, behavior: 'instant' });

  const inner = pageWrapper.querySelector('.mushaf-page-inner');
  if (inner) {
    const slideFromX = delta < 0 ? '-18px' : '18px';
    inner.style.transition = 'none';
    inner.style.transform = `translate3d(${slideFromX}, 0, 0)`;
    requestAnimationFrame(() => {
      inner.style.transition = 'transform 95ms cubic-bezier(0.22, 1, 0.36, 1)';
      inner.style.transform = 'translate3d(0, 0, 0)';
    });
  }

  pageFlipTimer = setTimeout(() => {
    pageFlipTimer = null;
    if (inner) {
      inner.style.transition = '';
      inner.style.transform = '';
    }
    delete viewport.dataset.flipping;
    viewport.dispatchEvent(new CustomEvent('mushaf-page-settled'));
  }, 105);

  return true;
}

const SPEED_OPTIONS = [
  { value: 0.75, label: '0.75×' },
  { value: 1, label: '1×' },
  { value: 1.25, label: '1.25×' },
  { value: 1.5, label: '1.5×' },
  { value: 1.75, label: '1.75×' },
  { value: 2, label: '2×' },
];

const REPEAT_OPTIONS = [
  { value: 1, label: '1×' },
  { value: 2, label: '2×' },
  { value: 3, label: '3×' },
  { value: 5, label: '5×' },
  { value: 10, label: '10×' },
  { value: 999, label: '∞' },
];

export function renderAudioPlayer() {
  const dir = getLang() === 'ar' ? 'rtl' : 'ltr';
  const isAr = getLang() === 'ar';
  return `
    <!-- Click-outside backdrop for settings drawer -->
    <div id="audio-settings-backdrop" class="audio-settings-backdrop hidden"></div>

    <!-- Settings Drawer Card (Instant Tactile Speed & Repeat Pills) -->
    <div id="audio-settings-card" class="audio-settings-card hidden" dir="${dir}">
      <div class="settings-card-header">
        <h3>${t('audio_settings_title')}</h3>
        <button id="close-settings-card" class="card-close-btn deen-close-btn" aria-label="${t('cancel')}">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
        </button>
      </div>

      <div class="settings-card-body">
        <div class="settings-block">
          <div class="settings-block__head">
            <label>${t('audio_speed')}</label>
            <span id="ap-speed-value-label" class="settings-block__val">1×</span>
          </div>
          <div id="audio-speed-pills" class="ap-pills-grid" dir="ltr">
            ${SPEED_OPTIONS.map(
              (opt) =>
                `<button type="button" class="ap-pill-btn ${opt.value === 1 ? 'active' : ''}" data-speed="${opt.value}">${opt.label}</button>`
            ).join('')}
          </div>
        </div>

        <div class="settings-block">
          <div class="settings-block__head">
            <label>${t('audio_repeat')}</label>
            <span id="ap-repeat-value-label" class="settings-block__val">1×</span>
          </div>
          <div id="audio-repeat-pills" class="ap-pills-grid" dir="ltr">
            ${REPEAT_OPTIONS.map(
              (opt) =>
                `<button type="button" class="ap-pill-btn ${opt.value === 1 ? 'active' : ''}" data-repeat="${opt.value}">${opt.label}</button>`
            ).join('')}
          </div>
        </div>

        <div class="settings-row range-row">
          <label>${t('audio_range')}</label>
          <div class="range-inputs">
            <div class="select-wrapper range-select">
              <select id="audio-range-start"></select>
            </div>
            <span class="range-sep">${t('audio_to')}</span>
            <div class="select-wrapper range-select">
              <select id="audio-range-end"></select>
            </div>
          </div>
        </div>
      </div>

      <div class="settings-card-footer">
        <button id="btn-play-all" class="btn-all">${t('audio_play_all')}</button>
        <button id="btn-apply-settings" class="btn-apply">${t('audio_apply')}</button>
      </div>
    </div>

    <!-- Main Audio Player Capsule -->
    <div id="quran-audio-player" class="audio-player hidden" dir="${dir}">
      <div class="audio-player__info">
        <span id="ap-ayah-number" class="ap-ayah-number"></span>
        <span id="ap-reciter-name" class="ap-reciter-name"></span>
      </div>
      <div class="audio-player__controls">
        <button id="ap-prev" class="ap-btn" aria-label="${isAr ? 'الآية السابقة' : 'Previous'}">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="19 20 9 12 19 4"></polygon><rect x="5" y="4" width="2" height="16"></rect></svg>
        </button>
        <button id="ap-play-pause" class="ap-btn ap-btn--main" aria-label="${isAr ? 'تشغيل / إيقاف' : 'Play/Pause'}">
          <svg id="ap-play-icon" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21"></polygon></svg>
        </button>
        <button id="ap-next" class="ap-btn" aria-label="${isAr ? 'الآية التالية' : 'Next'}">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 4 15 12 5 20"></polygon><rect x="17" y="4" width="2" height="16"></rect></svg>
        </button>
      </div>

      <div class="audio-player__meta-actions">
        <button id="ap-settings" class="ap-settings-btn" aria-label="${t('audio_settings_title')}" title="${t('audio_settings_title')}">
          <span id="ap-speed-badge" class="ap-speed-badge hidden">1×</span>
          <svg id="ap-settings-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="4" y1="21" x2="4" y2="14"></line>
            <line x1="4" y1="10" x2="4" y2="3"></line>
            <line x1="12" y1="21" x2="12" y2="12"></line>
            <line x1="12" y1="8" x2="12" y2="3"></line>
            <line x1="20" y1="21" x2="20" y2="16"></line>
            <line x1="20" y1="12" x2="20" y2="3"></line>
            <line x1="1" y1="14" x2="7" y2="14"></line>
            <line x1="9" y1="8" x2="15" y2="8"></line>
            <line x1="17" y1="16" x2="23" y2="16"></line>
          </svg>
        </button>
        <button id="ap-close" class="player-corner-close" aria-label="${t('quran_stop')}">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
        </button>
      </div>
    </div>
  `;
}

function syncAudioSettingsPills() {
  const rate = audioPlayer.playbackRate || 1;
  const repeat = audioPlayer.ayahRepeatCount || 1;

  document.querySelectorAll('#audio-speed-pills .ap-pill-btn').forEach((btn) => {
    const val = parseFloat(btn.dataset.speed);
    btn.classList.toggle('active', Math.abs(val - rate) < 0.02);
  });
  const speedValLabel = document.getElementById('ap-speed-value-label');
  if (speedValLabel) speedValLabel.textContent = `${rate}×`;

  document.querySelectorAll('#audio-repeat-pills .ap-pill-btn').forEach((btn) => {
    const val = parseInt(btn.dataset.repeat, 10);
    btn.classList.toggle('active', val === repeat);
  });
  const repeatValLabel = document.getElementById('ap-repeat-value-label');
  if (repeatValLabel) repeatValLabel.textContent = repeat >= 999 ? '∞' : `${repeat}×`;

  const speedBadge = document.getElementById('ap-speed-badge');
  const settingsIcon = document.getElementById('ap-settings-icon');
  if (speedBadge && settingsIcon) {
    const showBadge = Math.abs(rate - 1) > 0.02;
    speedBadge.textContent = `${rate}×`;
    speedBadge.classList.toggle('hidden', !showBadge);
    settingsIcon.classList.toggle('hidden', showBadge);
  }
}

export function populateRangeSelects() {
  syncAudioSettingsPills();

  const startSelect = document.getElementById('audio-range-start');
  const endSelect = document.getElementById('audio-range-end');
  if (!startSelect || !endSelect) return;

  const totalAyahs = audioPlayer.surahAyahs.length;
  if (totalAyahs === 0) return;

  if (startSelect.dataset.surah !== String(audioPlayer.surahNumber) || startSelect.options.length !== totalAyahs) {
    const fragStart = document.createDocumentFragment();
    const fragEnd = document.createDocumentFragment();

    for (let i = 1; i <= totalAyahs; i++) {
      const label = `${t('quran_ayah_single')} ${formatNum(i)}`;

      const optStart = document.createElement('option');
      optStart.value = i;
      optStart.textContent = label;
      fragStart.appendChild(optStart);

      const optEnd = document.createElement('option');
      optEnd.value = i;
      optEnd.textContent = label;
      if (i === totalAyahs) optEnd.selected = true;
      fragEnd.appendChild(optEnd);
    }

    startSelect.innerHTML = '';
    endSelect.innerHTML = '';
    startSelect.appendChild(fragStart);
    endSelect.appendChild(fragEnd);
    startSelect.dataset.surah = String(audioPlayer.surahNumber);
  }

  startSelect.value = String(audioPlayer.startAyahNum || 1);
  endSelect.value = String(audioPlayer.endAyahNum || totalAyahs);
}

export function initAudioPlayerEvents() {
  lastHighlightedAyahEl = null;
  lastHighlightedContainerEl = null;

  const closeSettingsDrawer = () => {
    document.getElementById('audio-settings-card')?.classList.add('hidden');
    document.getElementById('audio-settings-backdrop')?.classList.add('hidden');
  };

  document.getElementById('ap-play-pause')?.addEventListener('click', () => audioPlayer.togglePlay());
  document.getElementById('ap-next')?.addEventListener('click', () => audioPlayer.playNext());
  document.getElementById('ap-prev')?.addEventListener('click', () => audioPlayer.playPrevious());

  document.getElementById('ap-close')?.addEventListener('click', () => {
    try { navigator.vibrate?.(18); } catch {}
    audioPlayer.stop();
    closeSettingsDrawer();
  });

  document.getElementById('ap-settings')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const card = document.getElementById('audio-settings-card');
    const backdrop = document.getElementById('audio-settings-backdrop');
    if (card) {
      const willOpen = card.classList.contains('hidden');
      card.classList.toggle('hidden', !willOpen);
      backdrop?.classList.toggle('hidden', !willOpen);
      if (willOpen) {
        populateRangeSelects();
      }
    }
  });

  document.getElementById('close-settings-card')?.addEventListener('click', closeSettingsDrawer);
  document.getElementById('audio-settings-backdrop')?.addEventListener('click', closeSettingsDrawer);

  // Instant 0ms speed selection — applies immediately on tap!
  document.getElementById('audio-speed-pills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.ap-pill-btn[data-speed]');
    if (!btn) return;
    const rate = parseFloat(btn.dataset.speed);
    if (!Number.isFinite(rate)) return;
    audioPlayer.setSpeed(rate);
    syncAudioSettingsPills();
  });

  // Instant 0ms repeat selection — applies immediately on tap!
  document.getElementById('audio-repeat-pills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.ap-pill-btn[data-repeat]');
    if (!btn) return;
    const repeat = parseInt(btn.dataset.repeat, 10);
    if (!Number.isFinite(repeat)) return;
    audioPlayer.setRepeat(repeat);
    syncAudioSettingsPills();
  });

  document.getElementById('audio-range-start')?.addEventListener('change', (e) => {
    const startVal = parseInt(e.target.value, 10);
    const endSelect = document.getElementById('audio-range-end');
    if (endSelect && parseInt(endSelect.value, 10) < startVal) {
      endSelect.value = startVal;
    }
  });

  document.getElementById('audio-range-end')?.addEventListener('change', (e) => {
    const endVal = parseInt(e.target.value, 10);
    const startSelect = document.getElementById('audio-range-start');
    if (startSelect && parseInt(startSelect.value, 10) > endVal) {
      startSelect.value = endVal;
    }
  });

  document.getElementById('btn-apply-settings')?.addEventListener('click', () => {
    const rangeStart = document.getElementById('audio-range-start')?.value;
    const rangeEnd = document.getElementById('audio-range-end')?.value;
    const total = audioPlayer.surahAyahs.length;
    const startNum = rangeStart ? parseInt(rangeStart, 10) : 1;
    const endNum = rangeEnd ? parseInt(rangeEnd, 10) : total;
    const isCustomRange = startNum > 1 || (total > 0 && endNum < total);

    audioPlayer.updateSettings({
      rangeStart: isCustomRange ? startNum : null,
      rangeEnd: isCustomRange ? endNum : null,
    });
    closeSettingsDrawer();

    if (total > 0 && isCustomRange) {
      const curNum = audioPlayer.currentAyah?.numberInSurah;
      if (!curNum || curNum < startNum || curNum > endNum) {
        audioPlayer.playFullSurah(audioPlayer.surahNumber, false, startNum);
      }
    }
  });

  document.getElementById('btn-play-all')?.addEventListener('click', () => {
    const startSelect = document.getElementById('audio-range-start');
    const endSelect = document.getElementById('audio-range-end');

    if (startSelect) startSelect.value = '1';
    if (endSelect && audioPlayer.surahAyahs.length > 0) {
      endSelect.value = String(audioPlayer.surahAyahs.length);
    }

    audioPlayer.resetRange();
    syncAudioSettingsPills();
    closeSettingsDrawer();
    audioPlayer.playFullSurah(audioPlayer.surahNumber, false, 1);
  });
}

export function updateAudioPlayerUI(state) {
  const playerEl = document.getElementById('quran-audio-player');
  const playPauseBtn = document.getElementById('ap-play-pause');
  const ayahNumEl = document.getElementById('ap-ayah-number');
  const reciterNameEl = document.getElementById('ap-reciter-name');
  const prevBtn = document.getElementById('ap-prev');
  const nextBtn = document.getElementById('ap-next');

  if (!playerEl) return;

  if (reciterNameEl) {
    reciterNameEl.textContent = getCurrentReciterName();
  }

  if (state.isSurahMode) {
    playerEl.classList.remove('hidden');
    if (ayahNumEl) {
      const meta = state.surahNumber ? getSurahMeta(state.surahNumber) : null;
      const surahLabel = meta ? (getLang() === 'ar' ? meta.name : meta.englishName) : t('audio_full_surah');
      const rangeSuffix = (audioPlayer.startAyahNum || audioPlayer.endAyahNum)
        ? ` (${formatNum(audioPlayer.startAyahNum || 1)}-${formatNum(audioPlayer.endAyahNum || audioPlayer.surahAyahs.length)})`
        : '';
      ayahNumEl.textContent = state.currentAyah
        ? `${surahLabel} • ${t('quran_ayah_single')} ${formatNum(state.currentAyah.numberInSurah)}${rangeSuffix}`
        : surahLabel;
    }
    const canSeek = audioPlayer.surahTimestamps && audioPlayer.surahTimestamps.length > 0;
    if (prevBtn) prevBtn.style.opacity = canSeek ? '1' : '0.3';
    if (nextBtn) nextBtn.style.opacity = canSeek ? '1' : '0.3';
  } else if (state.currentAyah) {
    playerEl.classList.remove('hidden');

    if (ayahNumEl) {
      const meta = state.surahNumber ? getSurahMeta(state.surahNumber) : null;
      const surahLabel = meta ? (getLang() === 'ar' ? meta.name : meta.englishName) : '';
      const prefix = surahLabel ? `${surahLabel} • ` : '';
      if (audioPlayer.startAyahNum || audioPlayer.endAyahNum) {
        const start = audioPlayer.startAyahNum || 1;
        const end = audioPlayer.endAyahNum || audioPlayer.surahAyahs.length;
        ayahNumEl.textContent = `${prefix}${t('quran_ayah_single')} ${formatNum(state.currentAyah.numberInSurah)} (${formatNum(start)}-${formatNum(end)})`;
      } else {
        ayahNumEl.textContent = `${prefix}${t('quran_ayah_single')} ${formatNum(state.currentAyah.numberInSurah)}`;
      }
    }

    if (prevBtn) prevBtn.style.opacity = '1';
    if (nextBtn) nextBtn.style.opacity = '1';
  } else {
    playerEl.classList.add('hidden');
    document.getElementById('audio-settings-card')?.classList.add('hidden');
    document.getElementById('audio-settings-backdrop')?.classList.add('hidden');
  }
  syncAudioSettingsPills();

  if (playPauseBtn) {
    if (state.isPlaying) {
      playPauseBtn.innerHTML = `<svg id="ap-pause-icon" width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>`;
    } else {
      playPauseBtn.innerHTML = `<svg id="ap-play-icon" width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21"></polygon></svg>`;
    }
  }

  // O(1) active ayah highlight update — scoped to single text container (ZERO full-document reflow!)
  const clearHighlight = () => {
    if (lastHighlightedAyahEl) {
      lastHighlightedAyahEl.classList.remove('ayah-playing');
      lastHighlightedAyahEl = null;
    }
    if (lastHighlightedContainerEl) {
      lastHighlightedContainerEl.classList.remove('mushaf-has-focus');
      lastHighlightedContainerEl = null;
    }
    document.getElementById('mushaf-viewport')?.classList.remove('mushaf-zoom-playing-focus');
  };

  if (!state.currentAyah) {
    clearHighlight();
    return;
  }

  const setHighlightEl = (el) => {
    if (!el) return;
    if (lastHighlightedAyahEl !== el) {
      if (lastHighlightedAyahEl) {
        lastHighlightedAyahEl.classList.remove('ayah-playing');
      }
      el.classList.add('ayah-playing');
      lastHighlightedAyahEl = el;
    }
    const containerEl = el.closest('.mushaf-text-container, .ayah-container');
    if (lastHighlightedContainerEl !== containerEl) {
      if (lastHighlightedContainerEl) {
        lastHighlightedContainerEl.classList.remove('mushaf-has-focus');
      }
      if (containerEl) {
        containerEl.classList.add('mushaf-has-focus');
      }
      lastHighlightedContainerEl = containerEl;
    }
  };

  const scopedId = state.surahNumber
    ? `ayah-${state.surahNumber}-${state.currentAyah.numberInSurah}`
    : null;
  const localId = `ayah-${state.currentAyah.numberInSurah}`;
  const activeAyahEl = (scopedId && document.getElementById(scopedId)) || document.getElementById(localId);

  if (typeof window !== 'undefined') {
    window.__deenReapplyAyahHighlight = () => {
      if (!audioPlayer?.currentAyah) return;
      const sid = audioPlayer.surahNumber
        ? `ayah-${audioPlayer.surahNumber}-${audioPlayer.currentAyah.numberInSurah}`
        : null;
      const lid = `ayah-${audioPlayer.currentAyah.numberInSurah}`;
      const el = (sid && document.getElementById(sid)) || document.getElementById(lid);
      if (el) setHighlightEl(el);
    };
  }

  const flipToPageIfNeeded = (pageNum) => {
    if (!pageNum) return false;
    const viewport = document.getElementById('mushaf-viewport');
    if (!viewport) return false;
    if (typeof viewport._goToPage === 'function') {
      return viewport._goToPage(pageNum, true);
    }
    const pageWrapper = document.getElementById(`page-wrapper-${pageNum}`);
    if (!pageWrapper) return false;
    return scrollMushafViewportToPage(viewport, pageWrapper, true);
  };

  const scrollIfClippedVertically = (el, scrollParent) => {
    if (!el || !scrollParent) return;
    if (scrollParent.scrollHeight <= scrollParent.clientHeight + 24) return;
    const vp = document.getElementById('mushaf-viewport');
    const zoomVal = parseFloat(vp?.style?.getPropertyValue('--mushaf-zoom') || '1') || 1;
    if (vp?.dataset.fontScale === 'xl' || zoomVal >= 1.65) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      return;
    }
    const pRect = scrollParent.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const padTop = 74;
    const padBottom = 104;
    if (eRect.top < pRect.top + padTop || eRect.bottom > pRect.bottom - padBottom) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    }
  };

  if (activeAyahEl) {
    setHighlightEl(activeAyahEl);
    const vp = document.getElementById('mushaf-viewport');
    if (vp) {
      const zoomVal = parseFloat(vp.style?.getPropertyValue('--mushaf-zoom') || '1') || 1;
      vp.classList.toggle('mushaf-zoom-playing-focus', Boolean(state.isPlaying && (vp.dataset.fontScale === 'xl' || zoomVal >= 1.65)));
    }

    const pageContainer = activeAyahEl.closest('.mushaf-page-container');
    if (pageContainer) {
      const pageNum = parseInt(pageContainer.dataset.page, 10);
      const flipped = flipToPageIfNeeded(pageNum);
      if (!flipped) {
        scrollIfClippedVertically(activeAyahEl, pageContainer);
      }
    } else {
      const readerVp = activeAyahEl.closest('.quran-reader-viewport');
      scrollIfClippedVertically(activeAyahEl, readerVp || document.documentElement);
    }
  } else if (state.currentAyah.page) {
    clearHighlight();
    const viewport = document.getElementById('mushaf-viewport');
    if (viewport) {
      if (typeof viewport._goToPage === 'function') {
        viewport._goToPage(state.currentAyah.page, true);
      } else {
        const pageWrapper = document.getElementById(`page-wrapper-${state.currentAyah.page}`);
        if (pageWrapper) scrollMushafViewportToPage(viewport, pageWrapper, true);
      }
      const targetId = scopedId || localId;
      const tryHighlight = () => {
        const loadedEl = document.getElementById(targetId);
        if (loadedEl) {
          setHighlightEl(loadedEl);
          const pc = loadedEl.closest('.mushaf-page-container');
          scrollIfClippedVertically(loadedEl, pc);
          return true;
        }
        return false;
      };
      requestAnimationFrame(() => {
        if (!tryHighlight()) {
          setTimeout(tryHighlight, 90);
        }
      });
    }
  }
}

/**
 * Deen App — Reciter Selection Fullscreen Sheet
 * Clean borderless iOS style with instant diacritic-insensitive search
 * and live Voice Preview next to every reciter.
 */

import { Capacitor } from '@capacitor/core';
import { t, getLang } from '../i18n/index.js';
import {
  RECITERS,
  getReciterPreviewUrl,
  audioPlayer,
  isReciterAvailableForSurah,
  getReciterUnavailableMessage,
  isSurahDownloadedForReciter,
  loadDownloadedSurahsForReciter,
  loadAllDownloadedQuranSurahs,
  getFullSurahAudioUrlForReciter,
  setDownloadedSurahPath,
  setWebSurahBlobUrl,
} from '../api/audio.js';
import { getReciter, setReciter } from '../utils/storage.js';
import { normalizeArabicWords } from '../utils/arabic.js';
import { escapeHtml } from '../utils/helpers.js';
import { showToast } from '../utils/toast.js';

let previewAudio = null;
let previewingId = null;
let previewAutoStopTimer = null;
let lastClosedAt = 0;
let activeSurahGetter = null;
let syncedNativeDownloads = false;

const PLAY_ICON_SVG =
  '<svg class="reciter-preview-ico-play" width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="7 4 20 12 7 20"/></svg>';
const STOP_ICON_SVG =
  '<svg class="reciter-preview-ico-stop" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2.5"/></svg>';
const CHECK_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';

function clearPreviewButtonStates() {
  document.querySelectorAll('.reciter-preview-btn.is-loading, .reciter-preview-btn.is-playing').forEach((btn) => {
    btn.classList.remove('is-loading', 'is-playing');
    btn.innerHTML = PLAY_ICON_SVG;
  });
}

export function stopReciterPreview() {
  if (previewAutoStopTimer) {
    clearTimeout(previewAutoStopTimer);
    previewAutoStopTimer = null;
  }
  if (previewAudio) {
    try {
      previewAudio._stopped = true;
      previewAudio.pause();
      previewAudio.removeAttribute('src');
      previewAudio.load();
    } catch {}
    previewAudio = null;
  }
  previewingId = null;
  clearPreviewButtonStates();
}

function toggleReciterPreview(reciterId, btn) {
  if (!reciterId || !btn) return;
  if (previewingId === reciterId) {
    stopReciterPreview();
    return;
  }

  stopReciterPreview();

  if (audioPlayer && audioPlayer.isPlaying) {
    try {
      audioPlayer.pause();
    } catch {}
  }
  try {
    window.dispatchEvent(new CustomEvent('deen:stop-story-audio'));
  } catch {}

  const url = getReciterPreviewUrl(reciterId);
  if (!url) {
    showToast(t('audio_error'), 'error');
    return;
  }

  previewingId = reciterId;
  btn.classList.add('is-loading');
  btn.innerHTML = '<span class="reciter-preview-spinner" aria-hidden="true"></span>';

  const audio = new Audio(url);
  audio.preload = 'auto';
  previewAudio = audio;

  const isCurrent = () => !audio._stopped && previewAudio === audio && previewingId === reciterId;

  audio.addEventListener('playing', () => {
    if (!isCurrent()) return;
    btn.classList.remove('is-loading');
    btn.classList.add('is-playing');
    btn.innerHTML = STOP_ICON_SVG;
    if (previewAutoStopTimer) clearTimeout(previewAutoStopTimer);
    previewAutoStopTimer = setTimeout(() => {
      if (isCurrent()) stopReciterPreview();
    }, 14000);
  });

  audio.addEventListener('ended', () => {
    if (isCurrent()) stopReciterPreview();
  });

  audio.addEventListener('error', () => {
    if (!isCurrent()) return;
    stopReciterPreview();
    showToast(t('audio_error'), 'error');
  });

  audio.play().catch((err) => {
    if (!isCurrent() || (err && err.name === 'AbortError')) return;
    stopReciterPreview();
    showToast(t('audio_error'), 'error');
  });
}

function getReciterDisplayLabel(rec, isAr) {
  if (!rec) return '';
  const name = isAr ? rec.nameAr : rec.nameEn;
  const tag = isAr ? rec.tagAr : rec.tagEn;
  return tag ? `${name} • ${tag}` : name;
}

export function renderReciterModal() {
  const currentId = getReciter();
  const lang = getLang();
  const isAr = lang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const currentRec = RECITERS.find((r) => r.id === currentId) || RECITERS[0];

  return `
    <div id="reciter-modal" class="reciter-page hidden" dir="${dir}" role="dialog" aria-modal="true" aria-label="${t('quran_reciter')}">
      <div class="reciter-page-header">
        <div class="reciter-page-header__text">
          <h3 class="reciter-page-title">${t('quran_reciter')}</h3>
          <div class="reciter-page-sub" id="reciter-current-sub">${escapeHtml(getReciterDisplayLabel(currentRec, isAr))}</div>
        </div>
        <button type="button" id="close-reciter-modal" class="mushaf-ios-close-btn" aria-label="${t('back')}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
        </button>
      </div>

      <div class="reciter-search-wrap">
        <svg class="reciter-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7.5"/><path d="M20 20l-3.5-3.5"/></svg>
        <input type="search" id="reciter-search" class="reciter-search-input" placeholder="${isAr ? 'ابحث عن قارئ...' : 'Search reciters...'}" autocomplete="off" />
        <button type="button" id="reciter-search-clear" class="reciter-search-clear hidden" aria-label="${isAr ? 'مسح البحث' : 'Clear search'}">×</button>
      </div>

      <div class="reciter-page-content">
        <div class="reciter-list" id="reciter-list">
          ${RECITERS.map((r) => {
            const active = r.id === currentId;
            const name = isAr ? r.nameAr : r.nameEn;
            const meta = isAr ? r.tagAr : r.tagEn;
            const searchKey = normalizeArabicWords(`${r.nameAr} ${r.nameEn} ${r.tagAr || ''} ${r.tagEn || ''}`).toLowerCase();
            return `
            <div class="reciter-row ${active ? 'active' : ''}" data-id="${r.id}" data-search="${escapeHtml(searchKey)}">
              <button type="button" class="reciter-row__select" data-id="${r.id}">
                <span class="reciter-row__info">
                  <span class="reciter-row__name">${escapeHtml(name)}</span>
                  ${meta ? `<span class="reciter-row__meta">${escapeHtml(meta)}</span>` : ''}
                  <div class="inline-dl-progress hidden" data-reciter-prog="${r.id}">
                    <div class="inline-dl-progress__bar"><div class="inline-dl-progress__fill" style="width:0%"></div></div>
                    <span class="inline-dl-progress__pct" dir="ltr">0%</span>
                  </div>
                  <span class="reciter-row__dl-done hidden" data-reciter-done="${r.id}">✓ ${isAr ? 'اكتمل التحميل' : 'Download complete'}</span>
                </span>
                <span class="reciter-row__check" aria-hidden="true">${CHECK_SVG}</span>
              </button>
              <button type="button" class="reciter-preview-btn" data-preview-id="${r.id}" aria-label="${isAr ? `استمع لصوت ${name}` : `Preview ${name}`}">
                ${PLAY_ICON_SVG}
              </button>
            </div>`;
          }).join('')}
        </div>
      </div>
    </div>
  `;
}

export function closeReciterModal() {
  lastClosedAt = performance.now();
  stopReciterPreview();
  document.getElementById('reciter-search')?.blur?.();
  const modal = document.getElementById('reciter-modal');
  if (modal) modal.classList.add('hidden');
  document.body.classList.remove('modal-open');
}

function getModalTargetSurahNum() {
  return (
    Number(audioPlayer?.surahNumber) ||
    (typeof activeSurahGetter === 'function' ? Number(activeSurahGetter()) : 0) ||
    1
  );
}

function syncDownloadedBadges() {
  const modal = document.getElementById('reciter-modal');
  if (!modal) return;
  const surahNum = getModalTargetSurahNum();
  modal.querySelectorAll('[data-reciter-done]').forEach((el) => {
    const id = el.dataset.reciterDone;
    const isDl = Boolean(id && isSurahDownloadedForReciter(id, surahNum));
    el.classList.toggle('hidden', !isDl);
  });
}

export function openReciterModal() {
  if (performance.now() - lastClosedAt < 380) return;
  const modal = document.getElementById('reciter-modal');
  if (!modal) return;

  const searchInput = document.getElementById('reciter-search');
  if (searchInput && searchInput.value) {
    searchInput.value = '';
  }
  document.getElementById('reciter-search-clear')?.classList.add('hidden');
  const currentId = getReciter();
  const isAr = getLang() === 'ar';
  const currentRec = RECITERS.find((r) => r.id === currentId) || RECITERS[0];
  const subEl = document.getElementById('reciter-current-sub');
  if (subEl) subEl.textContent = getReciterDisplayLabel(currentRec, isAr);

  modal.querySelectorAll('.reciter-row').forEach((row) => {
    row.style.display = '';
    row.classList.toggle('active', row.dataset.id === currentId);
  });

  syncDownloadedBadges();
  if (!syncedNativeDownloads) {
    loadAllDownloadedQuranSurahs()
      .then(() => {
        syncedNativeDownloads = true;
        syncDownloadedBadges();
      })
      .catch(() => {});
  }

  modal.classList.remove('hidden');
  document.body.classList.add('modal-open');

  requestAnimationFrame(() => {
    const activeRow = modal.querySelector('.reciter-row.active');
    if (activeRow) {
      activeRow.scrollIntoView({ block: 'center', behavior: 'auto' });
    }
  });
}

export function initReciterModalEvents(onReciterChanged, getActiveSurahNum) {
  activeSurahGetter = typeof getActiveSurahNum === 'function' ? getActiveSurahNum : null;
  document.getElementById('close-reciter-modal')?.addEventListener('click', closeReciterModal);

  const searchInput = document.getElementById('reciter-search');
  const searchClearBtn = document.getElementById('reciter-search-clear');
  const list = document.getElementById('reciter-list');
  const scrollWrap = list?.closest('.reciter-page-content');

  const filterList = () => {
    if (!list) return;
    const raw = searchInput?.value || '';
    if (searchClearBtn) searchClearBtn.classList.toggle('hidden', !raw.trim());
    const q = normalizeArabicWords(raw).trim().toLowerCase();
    const rows = list.querySelectorAll('.reciter-row');
    for (const row of rows) {
      if (!q) {
        row.style.display = '';
        continue;
      }
      const hay = row.dataset.search || '';
      row.style.display = hay.includes(q) ? '' : 'none';
    }
  };

  searchInput?.addEventListener('input', filterList);
  searchClearBtn?.addEventListener('click', () => {
    if (searchInput) searchInput.value = '';
    filterList();
    searchInput?.focus();
  });

  let lastReciterScrollAt = 0;
  let touchStartY = 0;
  let touchStartX = 0;
  let didDrag = false;

  scrollWrap?.addEventListener(
    'scroll',
    () => {
      lastReciterScrollAt = performance.now();
      didDrag = true;
    },
    { passive: true }
  );

  list?.addEventListener(
    'pointerdown',
    (e) => {
      touchStartX = e.clientX || 0;
      touchStartY = e.clientY || 0;
      didDrag = false;
    },
    { passive: true }
  );

  list?.addEventListener(
    'touchstart',
    (e) => {
      const t0 = e.touches && e.touches[0];
      touchStartX = t0 ? t0.clientX : 0;
      touchStartY = t0 ? t0.clientY : 0;
      didDrag = false;
    },
    { passive: true }
  );

  list?.addEventListener(
    'touchmove',
    (e) => {
      const t0 = e.touches && e.touches[0];
      if (!t0) return;
      if (Math.hypot(t0.clientX - touchStartX, t0.clientY - touchStartY) > 8) {
        didDrag = true;
      }
    },
    { passive: true }
  );

  const finishSelection = (chosenId) => {
    list.querySelectorAll('.reciter-row').forEach((row) => {
      row.classList.toggle('active', row.dataset.id === chosenId);
    });
    const isAr = getLang() === 'ar';
    const chosenRec = RECITERS.find((r) => r.id === chosenId);
    const subEl = document.getElementById('reciter-current-sub');
    if (subEl && chosenRec) {
      subEl.textContent = getReciterDisplayLabel(chosenRec, isAr);
    }
    setReciter(chosenId);
    syncDownloadedBadges();
    // Stay inside the reciter list so user sees "✓ اكتمل التحميل" & closes with X whenever ready
    if (onReciterChanged) onReciterChanged(false);
  };

  let activeReciterDl = null;
  const setReciterRowProg = (id, pct, visible) => {
    const box = list?.querySelector(`[data-reciter-prog="${id}"]`);
    if (!box) return;
    box.classList.toggle('hidden', !visible);
    const fill = box.querySelector('.inline-dl-progress__fill');
    const lbl = box.querySelector('.inline-dl-progress__pct');
    if (fill) fill.style.width = `${pct}%`;
    if (lbl) lbl.textContent = `${pct}%`;
  };

  list?.addEventListener('click', async (e) => {
    if (e.detail > 0 && (didDrag || performance.now() - lastReciterScrollAt < 160)) {
      didDrag = false;
      return;
    }
    didDrag = false;

    const previewBtn = e.target.closest('.reciter-preview-btn');
    if (previewBtn) {
      e.stopPropagation();
      toggleReciterPreview(previewBtn.dataset.previewId, previewBtn);
      return;
    }

    const selectBtn = e.target.closest('.reciter-row__select');
    if (!selectBtn) return;

    const chosenId = selectBtn.dataset.id;
    if (!chosenId) return;

    stopReciterPreview();
    const surahNum =
      Number(audioPlayer?.surahNumber) ||
      (typeof getActiveSurahNum === 'function' ? Number(getActiveSurahNum()) : 0) ||
      0;
    if (surahNum && !isReciterAvailableForSurah(chosenId, surahNum)) {
      showToast(getReciterUnavailableMessage(chosenId), 'info', 2600);
      return;
    }

    const dlUrl = surahNum ? getFullSurahAudioUrlForReciter(chosenId, surahNum) : null;
    if (!surahNum || !dlUrl) {
      finishSelection(chosenId);
      return;
    }

    await loadDownloadedSurahsForReciter(chosenId);
    if (isSurahDownloadedForReciter(chosenId, surahNum)) {
      finishSelection(chosenId);
      return;
    }

    if (activeReciterDl) return;
    activeReciterDl = chosenId;
    setReciterRowProg(chosenId, 0, true);

    if (Capacitor.isNativePlatform() && Capacitor.Plugins?.DeenSystem?.downloadQuranSurah) {
      let sub = null;
      const done = (ok, path) => {
        try { sub?.remove?.(); } catch {}
        activeReciterDl = null;
        if (ok) {
          if (path) setDownloadedSurahPath(chosenId, surahNum, path);
          setReciterRowProg(chosenId, 0, false);
          finishSelection(chosenId);
        } else {
          setReciterRowProg(chosenId, 0, false);
          showToast(t('audio_error'), 'error', 2200);
        }
      };
      try {
        sub = await Capacitor.Plugins.DeenSystem.addListener('quranAudioDownloadProgress', (ev) => {
          if (ev?.reciterId !== chosenId || Number(ev?.surah) !== surahNum) return;
          if (ev.status === 'downloading') setReciterRowProg(chosenId, Number(ev.progress) || 0, true);
          else if (ev.status === 'done') done(true, ev.path);
          else if (ev.status === 'error' || ev.status === 'cancelled') done(false);
        });
        const res = await Capacitor.Plugins.DeenSystem.downloadQuranSurah({ reciterId: chosenId, surah: surahNum, url: dlUrl });
        if (res?.alreadyDownloaded) done(true, res.path);
        else if (!res?.started && !res?.alreadyDownloading) done(false);
      } catch {
        done(false);
      }
      return;
    }

    // Web progressive download with live % bar
    try {
      const resp = await fetch(dlUrl);
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const total = Number(resp.headers.get('content-length')) || 0;
      if (resp.body && total > 0) {
        const reader = resp.body.getReader();
        const chunks = [];
        let loaded = 0;
        while (true) {
          const { done: fin, value } = await reader.read();
          if (fin) break;
          chunks.push(value);
          loaded += value.length;
          setReciterRowProg(chosenId, Math.min(99, Math.round((loaded / total) * 100)), true);
        }
        const blob = new Blob(chunks, { type: 'audio/mpeg' });
        setWebSurahBlobUrl(chosenId, surahNum, URL.createObjectURL(blob));
      }
      setReciterRowProg(chosenId, 0, false);
      activeReciterDl = null;
      finishSelection(chosenId);
    } catch {
      setReciterRowProg(chosenId, 0, false);
      activeReciterDl = null;
      finishSelection(chosenId);
    }
  });
}

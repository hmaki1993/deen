/**
 * دين (Deen) — قصص الأنبياء (٢٥ نبياً + ٤٨ حلقة صوتية بصوت المشايخ)
 * Borderless iOS layout with on-demand offline download for both text stories and Sheikh MP3s.
 */

import { getLang } from '../i18n/index.js';
import {
  PROPHETS_INDEX,
  loadProphetsAudio,
  storyAudioPlayer,
  initStoriesOfflineState,
  subscribeOfflineState,
  isStoryDownloaded,
  isStoryDownloading,
  getDownloadedStoryCount,
  isDownloadingAllStories,
  downloadProphetStory,
  downloadAllProphetStories,
  cancelDownloadAllStories,
  deleteProphetStory,
  deleteAllProphetStories,
  isAudioDownloaded,
  getAudioDownloadProgress,
  getDownloadedAudioCount,
  downloadAudioEpisode,
  cancelAudioDownload,
  deleteAudioEpisode,
} from '../api/stories.js';
import { getReadStories, getLastReadStory } from '../utils/storage.js';
import { normalizeArabicWords } from '../utils/arabic.js';
import { formatNum, escapeHtml } from '../utils/helpers.js';
import { showToast } from '../utils/toast.js';

let activeMode = 'read'; // 'read' | 'audio'
let activeFilter = 'all'; // 'all' | 'ulul_azm' | 'unread'
let activeSheikh = 'all'; // 'all' | 'نبيل العوضي' | 'طارق السويدان' | 'downloaded'
let allAudioEpisodes = [];
let unsubAudio = null;
let unsubOffline = null;
let confirmDeleteKey = null;
let confirmDeleteTimer = null;

const PLAY_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20"/></svg>';
const PAUSE_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';
const HEADPHONE_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>';
const DL_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
const SAVED_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';
const SPINNER_SVG = '<svg class="story-dl-spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>';

function setConfirmDelete(key) {
  if (confirmDeleteTimer) clearTimeout(confirmDeleteTimer);
  confirmDeleteKey = key;
  confirmDeleteTimer = setTimeout(() => {
    confirmDeleteKey = null;
    const btn = document.querySelector(`[data-confirm-key="${CSS.escape(key)}"]`);
    if (btn) btn.classList.remove('is-confirm-del');
  }, 3000);
}

function clearConfirmDelete() {
  if (confirmDeleteTimer) clearTimeout(confirmDeleteTimer);
  confirmDeleteTimer = null;
  confirmDeleteKey = null;
}

function buildContinueMarkup(isAr) {
  const last = getLastReadStory();
  if (!last || !last.id) return '';
  return `
    <a href="#/stories/${encodeURIComponent(last.id)}" class="story-continue-pill">
      <span class="story-continue-pill__icon" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
      </span>
      <span class="story-continue-pill__text">
        <span>${isAr ? 'متابعة القراءة:' : 'Continue:'}</span>
        <strong>${escapeHtml(last.nameAr)}</strong>
      </span>
      <span class="story-continue-pill__arrow" aria-hidden="true">${isAr ? '‹' : '›'}</span>
    </a>
  `;
}

function buildOfflineBannerHtml(isAr) {
  const saved = getDownloadedStoryCount();
  const total = PROPHETS_INDEX.length;
  const busy = isDownloadingAllStories();
  const allSaved = saved >= total;

  let actionLabel = '';
  let actionCls = 'story-offline-banner__btn';
  if (busy) {
    actionLabel = isAr ? `إيقاف (${formatNum(saved)}/${formatNum(total)})` : `Stop (${saved}/${total})`;
    actionCls += ' is-busy';
  } else if (allSaved) {
    const isConfirm = confirmDeleteKey === 'all-stories';
    actionLabel = isConfirm
      ? (isAr ? 'اضغط للتأكيد' : 'Tap to confirm')
      : (isAr ? 'حذف الكل' : 'Remove All');
    actionCls += isConfirm ? ' is-confirm-del' : ' is-done';
  } else {
    actionLabel = isAr ? 'تحميل الكل' : 'Download All';
  }

  return `
    <div class="story-offline-banner">
      <span class="story-offline-banner__text">
        ${isAr ? `محفوظة بدون إنترنت: ${formatNum(saved)} / ${formatNum(total)}` : `Saved offline: ${saved} / ${total}`}
      </span>
      <button type="button" id="stories-dl-all-btn" class="${actionCls}" data-confirm-key="all-stories">
        ${escapeHtml(actionLabel)}
      </button>
    </div>
  `;
}

function buildRowsHtml(isAr, query = '') {
  const readSet = new Set(getReadStories());
  const qNorm = normalizeArabicWords(query || '').trim().toLowerCase();

  const filtered = PROPHETS_INDEX.filter((p) => {
    if (activeFilter === 'ulul_azm' && !p.ululAzm) return false;
    if (activeFilter === 'unread' && readSet.has(p.id)) return false;
    if (!qNorm) return true;
    const hay = normalizeArabicWords(
      `${p.nameAr} ${p.nameEn} ${p.summaryAr} ${p.summaryEn}`
    ).toLowerCase();
    return hay.includes(qNorm);
  });

  if (filtered.length === 0) {
    return `<p class="empty-state">${isAr ? 'لا توجد نتائج مطابقة' : 'No matching stories'}</p>`;
  }

  return filtered
    .map((p) => {
      const isRead = readSet.has(p.id);
      const orderStr = isAr ? formatNum(p.order) : String(p.order).padStart(2, '0');
      const name = isAr ? p.nameAr : p.nameEn;
      const sub = isAr ? p.summaryAr : p.summaryEn;
      const badge = p.ululAzm
        ? `<span class="story-row__badge">${isAr ? 'أولو العزم' : 'Ulul Azm'}</span>`
        : '';
      const audioChip =
        p.audioIds?.length > 0
          ? `<span class="story-row__audio-tag" title="${isAr ? 'متاح بالصوت' : 'Audio available'}">${HEADPHONE_SVG}</span>`
          : '';
      const readTick = isRead
        ? `<span class="story-row__done" aria-label="${isAr ? 'تمت القراءة' : 'Read'}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>`
        : '';

      const saved = isStoryDownloaded(p.id);
      const downloading = isStoryDownloading(p.id);
      const cKey = `story:${p.id}`;
      const isConfirm = confirmDeleteKey === cKey;
      let dlIcon = DL_SVG;
      let dlCls = 'story-dl-btn';
      let dlLabel = isAr ? `تحميل قصة ${name}` : `Download ${name}`;
      if (downloading) {
        dlIcon = SPINNER_SVG;
        dlCls += ' is-downloading';
        dlLabel = isAr ? 'جاري التحميل' : 'Downloading';
      } else if (saved) {
        dlIcon = isConfirm ? `<span class="story-dl-confirm">${isAr ? 'حذف؟' : 'Del?'}</span>` : SAVED_SVG;
        dlCls += isConfirm ? ' is-saved is-confirm-del' : ' is-saved';
        dlLabel = isAr ? 'محفوظة بدون إنترنت' : 'Saved offline';
      }

      return `
        <div class="story-row${isRead ? ' is-read' : ''}" data-story-id="${p.id}">
          <a href="#/stories/${p.id}" class="story-row__main">
            <span class="story-row__idx">${orderStr}</span>
            <div class="story-row__body">
              <div class="story-row__title-line">
                <span class="story-row__name">${escapeHtml(name)}</span>
                ${badge}
                ${audioChip}
              </div>
              <span class="story-row__sub">${escapeHtml(sub)}</span>
            </div>
            ${readTick}
          </a>
          <button type="button" class="${dlCls}" data-dl-story="${p.id}" data-confirm-key="${cKey}" aria-label="${escapeHtml(dlLabel)}" title="${escapeHtml(dlLabel)}">
            ${dlIcon}
          </button>
        </div>
      `;
    })
    .join('');
}

function getFilteredAudio(query = '') {
  const qNorm = normalizeArabicWords(query || '').trim().toLowerCase();
  return allAudioEpisodes.filter((ep) => {
    if (activeSheikh === 'downloaded') {
      if (!isAudioDownloaded(ep.id)) return false;
    } else if (activeSheikh !== 'all' && ep.sheikh !== activeSheikh) {
      return false;
    }
    if (!qNorm) return true;
    const hay = normalizeArabicWords(`${ep.title} ${ep.sheikh}`).toLowerCase();
    return hay.includes(qNorm);
  });
}

function buildAudioRowsHtml(isAr, query = '') {
  if (allAudioEpisodes.length === 0) {
    return `<div class="loading-spinner"><div class="spinner"></div><p>${isAr ? 'جاري تحميل الحلقات الصوتية...' : 'Loading audio episodes...'}</p></div>`;
  }
  const filtered = getFilteredAudio(query);
  if (filtered.length === 0) {
    const emptyMsg = activeSheikh === 'downloaded'
      ? (isAr ? 'لا توجد حلقات محفوظة بعد — اضغط على زر التحميل لحفظ أي حلقة' : 'No saved episodes yet — tap download on any episode')
      : (isAr ? 'لا توجد حلقات مطابقة' : 'No matching episodes');
    return `<p class="empty-state">${emptyMsg}</p>`;
  }

  const st = storyAudioPlayer.getState();
  const activeId = st.isActive && st.episode ? st.episode.id : -1;

  return filtered
    .map((ep, idx) => {
      const isActive = ep.id === activeId;
      const isPlaying = isActive && st.isPlaying;
      const sheikhLbl = ep.sheikh === 'طارق السويدان' ? 'د. طارق السويدان' : `الشيخ ${ep.sheikh}`;
      const numStr = isAr ? formatNum(idx + 1) : String(idx + 1).padStart(2, '0');

      const saved = isAudioDownloaded(ep.id);
      const prog = getAudioDownloadProgress(ep.id);
      const cKey = `ep:${ep.id}`;
      const isConfirm = confirmDeleteKey === cKey;

      let dlContent = DL_SVG;
      let dlCls = 'story-dl-btn';
      let dlLabel = isAr ? 'تحميل للاستماع بدون إنترنت' : 'Download for offline listening';
      if (prog) {
        dlContent = `<span class="story-dl-pct">${prog.progress > 0 ? `${prog.progress}%` : '...'}</span>`;
        dlCls += ' is-downloading';
        dlLabel = isAr ? 'إلغاء التحميل' : 'Cancel download';
      } else if (saved) {
        dlContent = isConfirm ? `<span class="story-dl-confirm">${isAr ? 'حذف؟' : 'Del?'}</span>` : SAVED_SVG;
        dlCls += isConfirm ? ' is-saved is-confirm-del' : ' is-saved';
        dlLabel = isAr ? 'محفوظة بدون إنترنت' : 'Saved offline';
      }

      return `
        <div class="story-audio-row${isActive ? ' is-playing' : ''}" data-ep-id="${ep.id}" data-ep-idx="${idx}">
          <button type="button" class="story-audio-row__main" data-play-idx="${idx}">
            <span class="story-row__idx">${numStr}</span>
            <div class="story-row__body">
              <div class="story-row__title-line">
                <span class="story-row__name">${escapeHtml(ep.title)}</span>
              </div>
              <span class="story-row__sub">${escapeHtml(sheikhLbl)}${saved ? (isAr ? ' • بدون إنترنت' : ' • Offline') : ''}</span>
            </div>
          </button>
          <div class="story-audio-row__actions">
            <button type="button" class="${dlCls}" data-dl-ep="${ep.id}" data-confirm-key="${cKey}" aria-label="${escapeHtml(dlLabel)}" title="${escapeHtml(dlLabel)}">
              ${dlContent}
            </button>
            <button type="button" class="story-audio-row__btn" data-play-idx="${idx}" aria-label="${isPlaying ? (isAr ? 'إيقاف' : 'Pause') : (isAr ? 'تشغيل' : 'Play')}">
              ${isPlaying ? PAUSE_SVG : PLAY_SVG}
            </button>
          </div>
        </div>
      `;
    })
    .join('');
}

export function render(container) {
  if (unsubAudio) {
    unsubAudio();
    unsubAudio = null;
  }
  if (unsubOffline) {
    unsubOffline();
    unsubOffline = null;
  }

  const isAr = getLang() === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const readCount = getReadStories().length;
  const totalCount = PROPHETS_INDEX.length;
  const savedAudioCount = getDownloadedAudioCount();

  container.innerHTML = `
    <div class="page page--stories-list fade-in" dir="${dir}">
      <div class="stories-head">
        <div>
          <h2 class="page-title">${isAr ? 'قصص الأنبياء' : "Prophets' Stories"}</h2>
          <p class="stories-head__sub">${isAr ? 'للكبار والأطفال • ٢٥ نبياً + ٤٨ حلقة صوتية للمشايخ' : 'Adult & Kids • 25 Prophets + 48 Sheikh Audio Episodes'}</p>
        </div>
        <span class="stories-progress-pill" id="stories-progress-pill">
          ${formatNum(readCount)} / ${formatNum(totalCount)}
        </span>
      </div>

      <div class="stories-mode-switch" role="tablist">
        <button type="button" class="stories-mode-btn ${activeMode === 'read' ? 'active' : ''}" data-smode="read">
          ${isAr ? `القراءة (${formatNum(25)})` : 'Reading (25)'}
        </button>
        <button type="button" class="stories-mode-btn ${activeMode === 'audio' ? 'active' : ''}" data-smode="audio">
          ${isAr ? `استماع صوتي (${formatNum(48)})` : 'Audio (48)'}
        </button>
      </div>

      <div id="stories-continue-slot" class="${activeMode === 'read' ? '' : 'hidden'}">${buildContinueMarkup(isAr)}</div>

      <div class="stories-search-wrap">
        <svg class="reciter-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7.5"/><path d="M20 20l-3.5-3.5"/></svg>
        <input type="search" id="stories-search" class="reciter-search-input" placeholder="${isAr ? 'ابحث باسم النبي أو الحلقة...' : 'Search prophet or episode...'}" autocomplete="off" />
      </div>

      <div id="stories-read-pane" class="${activeMode === 'read' ? '' : 'hidden'}">
        <div class="stories-filter-bar" role="tablist">
          <button type="button" class="stories-filter-tab ${activeFilter === 'all' ? 'active' : ''}" data-sfilter="all">
            ${isAr ? `الكل (${formatNum(totalCount)})` : `All (${totalCount})`}
          </button>
          <button type="button" class="stories-filter-tab ${activeFilter === 'ulul_azm' ? 'active' : ''}" data-sfilter="ulul_azm">
            ${isAr ? `أولو العزم (${formatNum(5)})` : 'Ulul Azm (5)'}
          </button>
          <button type="button" class="stories-filter-tab ${activeFilter === 'unread' ? 'active' : ''}" data-sfilter="unread">
            ${isAr ? 'لم تُقرأ' : 'Unread'}
          </button>
        </div>
        <div id="stories-offline-banner-slot">${buildOfflineBannerHtml(isAr)}</div>
        <div class="stories-list" id="stories-list">${buildRowsHtml(isAr)}</div>
      </div>

      <div id="stories-audio-pane" class="${activeMode === 'audio' ? '' : 'hidden'}">
        <div class="story-sheikh-pills" role="tablist">
          <button type="button" class="stories-filter-tab ${activeSheikh === 'all' ? 'active' : ''}" data-sheikh="all">
            ${isAr ? `الكل (${formatNum(48)})` : 'All (48)'}
          </button>
          <button type="button" class="stories-filter-tab ${activeSheikh === 'نبيل العوضي' ? 'active' : ''}" data-sheikh="نبيل العوضي">
            ${isAr ? `نبيل العوضي (${formatNum(19)})` : 'Nabil Al-Awadi (19)'}
          </button>
          <button type="button" class="stories-filter-tab ${activeSheikh === 'طارق السويدان' ? 'active' : ''}" data-sheikh="طارق السويدان">
            ${isAr ? `طارق السويدان (${formatNum(29)})` : 'Tareq Al-Suwaidan (29)'}
          </button>
          <button type="button" id="story-sheikh-saved-pill" class="stories-filter-tab ${activeSheikh === 'downloaded' ? 'active' : ''}" data-sheikh="downloaded">
            ${isAr ? `المحفوظة (${formatNum(savedAudioCount)})` : `Saved (${savedAudioCount})`}
          </button>
        </div>
        <div class="stories-list" id="stories-audio-list">${buildAudioRowsHtml(isAr)}</div>
      </div>
    </div>
  `;

  const listEl = document.getElementById('stories-list');
  const audioListEl = document.getElementById('stories-audio-list');
  const searchEl = document.getElementById('stories-search');
  const readPane = document.getElementById('stories-read-pane');
  const audioPane = document.getElementById('stories-audio-pane');
  const contSlot = document.getElementById('stories-continue-slot');
  const bannerSlot = document.getElementById('stories-offline-banner-slot');
  const savedAudioPill = document.getElementById('story-sheikh-saved-pill');

  const refreshActiveList = () => {
    const curAr = getLang() === 'ar';
    const q = searchEl?.value || '';
    if (bannerSlot) bannerSlot.innerHTML = buildOfflineBannerHtml(curAr);
    if (savedAudioPill) {
      const cnt = getDownloadedAudioCount();
      savedAudioPill.textContent = curAr ? `المحفوظة (${formatNum(cnt)})` : `Saved (${cnt})`;
    }
    if (activeMode === 'read') {
      if (listEl) listEl.innerHTML = buildRowsHtml(curAr, q);
    } else {
      if (audioListEl) audioListEl.innerHTML = buildAudioRowsHtml(curAr, q);
    }
  };

  searchEl?.addEventListener('input', refreshActiveList);

  container.querySelectorAll('[data-smode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.smode;
      if (!next || next === activeMode) return;
      activeMode = next;
      container.querySelectorAll('[data-smode]').forEach((b) => b.classList.toggle('active', b.dataset.smode === activeMode));
      readPane?.classList.toggle('hidden', activeMode !== 'read');
      audioPane?.classList.toggle('hidden', activeMode !== 'audio');
      contSlot?.classList.toggle('hidden', activeMode !== 'read');
      refreshActiveList();
    });
  });

  container.querySelectorAll('[data-sfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.sfilter;
      if (!next || next === activeFilter) return;
      activeFilter = next;
      container.querySelectorAll('[data-sfilter]').forEach((b) => b.classList.toggle('active', b.dataset.sfilter === activeFilter));
      refreshActiveList();
    });
  });

  container.querySelectorAll('[data-sheikh]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.sheikh;
      if (!next || next === activeSheikh) return;
      activeSheikh = next;
      container.querySelectorAll('[data-sheikh]').forEach((b) => b.classList.toggle('active', b.dataset.sheikh === activeSheikh));
      refreshActiveList();
    });
  });

  // Download All / Cancel / Remove All stories
  bannerSlot?.addEventListener('click', async (e) => {
    const btn = e.target.closest('#stories-dl-all-btn');
    if (!btn) return;
    const curAr = getLang() === 'ar';
    if (isDownloadingAllStories()) {
      cancelDownloadAllStories();
      return;
    }
    if (getDownloadedStoryCount() >= PROPHETS_INDEX.length) {
      if (confirmDeleteKey === 'all-stories') {
        clearConfirmDelete();
        await deleteAllProphetStories();
        showToast(curAr ? 'تم حذف القصص المحفوظة' : 'Saved stories removed', 'info', 1800);
      } else {
        setConfirmDelete('all-stories');
        refreshActiveList();
      }
      return;
    }
    const res = await downloadAllProphetStories();
    if (res && !res.cancelled) {
      if (res.failed === 0) {
        showToast(curAr ? 'تم تحميل جميع القصص للعمل بدون إنترنت ✓' : 'All stories saved offline ✓', 'success', 2200);
      } else {
        showToast(
          curAr ? `تم تحميل ${formatNum(res.done)} وتعذر ${formatNum(res.failed)}` : `Downloaded ${res.done}, failed ${res.failed}`,
          'error',
          2400
        );
      }
    }
  });

  // Individual Prophet Story download / delete
  listEl?.addEventListener('click', async (e) => {
    const dlBtn = e.target.closest('[data-dl-story]');
    if (!dlBtn) return;
    e.preventDefault();
    e.stopPropagation();
    const id = dlBtn.dataset.dlStory;
    if (!id || isStoryDownloading(id)) return;
    const curAr = getLang() === 'ar';

    if (isStoryDownloaded(id)) {
      const key = `story:${id}`;
      if (confirmDeleteKey === key) {
        clearConfirmDelete();
        await deleteProphetStory(id);
        showToast(curAr ? 'تم حذف النسخة المحفوظة' : 'Offline copy removed', 'info', 1600);
      } else {
        setConfirmDelete(key);
        refreshActiveList();
      }
      return;
    }

    try {
      await downloadProphetStory(id);
      showToast(curAr ? 'تم حفظ القصة بدون إنترنت ✓' : 'Story saved offline ✓', 'success', 1800);
    } catch {
      showToast(curAr ? 'تعذر التحميل — تأكد من الاتصال بالإنترنت' : 'Download failed — check internet', 'error', 2400);
    }
  });

  // Audio list: play or download/cancel/delete MP3
  audioListEl?.addEventListener('click', async (e) => {
    const dlBtn = e.target.closest('[data-dl-ep]');
    if (dlBtn) {
      e.preventDefault();
      e.stopPropagation();
      const epId = Number(dlBtn.dataset.dlEp);
      const ep = allAudioEpisodes.find((x) => x.id === epId);
      if (!ep) return;
      const curAr = getLang() === 'ar';

      if (getAudioDownloadProgress(epId)) {
        await cancelAudioDownload(epId);
        return;
      }
      if (isAudioDownloaded(epId)) {
        const key = `ep:${epId}`;
        if (confirmDeleteKey === key) {
          clearConfirmDelete();
          await deleteAudioEpisode(epId);
          showToast(curAr ? 'تم حذف الملف الصوتي المحفوظ' : 'Saved audio removed', 'info', 1600);
        } else {
          setConfirmDelete(key);
          refreshActiveList();
        }
        return;
      }
      await downloadAudioEpisode(ep);
      return;
    }

    const playTarget = e.target.closest('[data-play-idx]');
    if (!playTarget) return;
    const idx = parseInt(playTarget.dataset.playIdx, 10) || 0;
    const list = getFilteredAudio(searchEl?.value || '');
    storyAudioPlayer.playList(list, idx);
  });

  unsubAudio = storyAudioPlayer.subscribe((st) => {
    if (activeMode === 'audio' && audioListEl && allAudioEpisodes.length > 0) {
      const activeId = st.isActive && st.episode ? st.episode.id : -1;
      audioListEl.querySelectorAll('.story-audio-row').forEach((r) => {
        const rId = Number(r.dataset.epId);
        const on = rId === activeId;
        r.classList.toggle('is-playing', on);
        const btnIcon = r.querySelector('.story-audio-row__btn');
        if (btnIcon) btnIcon.innerHTML = on && st.isPlaying ? PAUSE_SVG : PLAY_SVG;
      });
    }
  });

  unsubOffline = subscribeOfflineState(refreshActiveList);

  initStoriesOfflineState().then(refreshActiveList).catch(() => {});

  loadProphetsAudio()
    .then((eps) => {
      allAudioEpisodes = eps;
      if (activeMode === 'audio' && audioListEl) {
        audioListEl.innerHTML = buildAudioRowsHtml(getLang() === 'ar', searchEl?.value || '');
      }
    })
    .catch(() => {});
}

export function activate(container) {
  if (!container) return;
  const isAr = getLang() === 'ar';
  const readCount = getReadStories().length;
  const pill = container.querySelector('#stories-progress-pill');
  if (pill) pill.textContent = `${formatNum(readCount)} / ${formatNum(PROPHETS_INDEX.length)}`;
  const contSlot = container.querySelector('#stories-continue-slot');
  if (contSlot) contSlot.innerHTML = buildContinueMarkup(isAr);
  const bannerSlot = container.querySelector('#stories-offline-banner-slot');
  if (bannerSlot) bannerSlot.innerHTML = buildOfflineBannerHtml(isAr);
  const listEl = container.querySelector('#stories-list');
  const searchEl = container.querySelector('#stories-search');
  if (activeMode === 'read' && listEl) {
    listEl.innerHTML = buildRowsHtml(isAr, searchEl?.value || '');
  }
}

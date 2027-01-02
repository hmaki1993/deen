/**
 * دين (Deen) — قارئ قصة النبي
 * Clean 2-tab iOS layout inside each prophet:
 * - قراءة (auto-downloads & caches offline silently on open, Adult/Kids toggle)
 * - استماع (real Sheikh MP3 episodes for this prophet with offline download)
 */

import { getLang } from '../i18n/index.js';
import {
  PROPHETS_INDEX,
  getProphetMetaById,
  getOfflineProphetStory,
  downloadProphetStory,
  loadProphetsAudio,
  parseQuranRef,
  storyAudioPlayer,
  initStoriesOfflineState,
  subscribeOfflineState,
  isAudioDownloaded,
  getAudioDownloadProgress,
  downloadAudioEpisode,
  cancelAudioDownload,
  deleteAudioEpisode,
} from '../api/stories.js';
import { isStoryRead, toggleStoryRead, saveLastReadStory } from '../utils/storage.js';
import { formatNum, escapeHtml } from '../utils/helpers.js';
import { showToast } from '../utils/toast.js';

const STORY_FS_KEY = 'deen-story-fs';
const STORY_AUDIENCE_KEY = 'deen-story-audience';

const PLAY_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20"/></svg>';
const PAUSE_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';
const DL_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
const SAVED_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';

let isMounted = false;
let unsubMp3 = null;
let unsubOffline = null;
let focusAudioHandler = null;
let confirmEpKey = null;
let confirmEpTimer = null;

function getSavedAudience() {
  try {
    return localStorage.getItem(STORY_AUDIENCE_KEY) === 'kids' ? 'kids' : 'adult';
  } catch {
    return 'adult';
  }
}

export async function render(container, storyId) {
  cleanup();
  isMounted = true;

  const isAr = getLang() === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const meta = getProphetMetaById(storyId);
  const idx = PROPHETS_INDEX.findIndex((p) => p.id === meta.id);
  const prevProphet = idx > 0 ? PROPHETS_INDEX[idx - 1] : null;
  const nextProphet = idx >= 0 && idx < PROPHETS_INDEX.length - 1 ? PROPHETS_INDEX[idx + 1] : null;
  const hasAudio = Array.isArray(meta.audioIds) && meta.audioIds.length > 0;

  saveLastReadStory(meta.id, meta.nameAr, isAr ? meta.summaryAr : meta.summaryEn);

  let fontSize = 20;
  try {
    const saved = parseInt(localStorage.getItem(STORY_FS_KEY), 10);
    if (Number.isFinite(saved) && saved >= 17 && saved <= 28) fontSize = saved;
  } catch {}

  let audience = getSavedAudience();
  let activeTab = hasAudio && window.__deenFocusStoryAudio ? 'audio' : 'read';
  window.__deenFocusStoryAudio = false;
  const readNow = isStoryRead(meta.id);

  container.innerHTML = `
    <div class="page page--story-view fade-in" id="story-view-root" dir="${dir}" style="--story-fs: ${fontSize}px;">
      <div class="story-reader-head">
        <a href="#/stories" class="story-back-link" aria-label="${isAr ? 'رجوع للقصص' : 'Back to stories'}">
          <svg class="icon-back-arrow" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>
          <span>${isAr ? 'القصص' : 'Stories'}</span>
        </a>
        <div class="story-reader-head__actions${activeTab === 'audio' ? ' hidden' : ''}" id="story-fs-controls">
          <div class="mushaf-tafsir-fs-group" role="group" aria-label="${isAr ? 'حجم الخط' : 'Font Size'}">
            <button type="button" id="story-fs-dec" class="mushaf-tafsir-fs-btn" ${fontSize <= 17 ? 'disabled' : ''}>A−</button>
            <button type="button" id="story-fs-inc" class="mushaf-tafsir-fs-btn" ${fontSize >= 28 ? 'disabled' : ''}>A+</button>
          </div>
        </div>
      </div>

      <div class="story-hero-card">
        <div class="story-hero-card__meta" id="story-hero-meta">
          <span>${isAr ? `النبي رقم ${formatNum(meta.order)}` : `Prophet #${meta.order}`}</span>
          ${meta.ululAzm ? `<span>•</span><span class="story-hero-card__ulul">${isAr ? 'من أولي العزم' : 'Ulul Azm'}</span>` : ''}
          ${!hasAudio ? `<span>•</span><span>${isAr ? 'قراءة فقط' : 'Text only'}</span>` : ''}
        </div>
        <h1 class="story-hero-card__title">${escapeHtml(isAr ? meta.nameAr : meta.nameEn)}</h1>
        <p class="story-hero-card__summary">${escapeHtml(isAr ? meta.summaryAr : meta.summaryEn)}</p>
      </div>

      ${
        hasAudio
          ? `<div class="stories-mode-switch story-view-tabs" id="story-view-tabs" role="tablist">
              <button type="button" class="stories-mode-btn ${activeTab === 'read' ? 'active' : ''}" data-svtab="read">
                ${isAr ? 'قراءة' : 'Read'}
              </button>
              <button type="button" class="stories-mode-btn ${activeTab === 'audio' ? 'active' : ''}" data-svtab="audio">
                ${isAr ? `استماع (${formatNum(meta.audioIds.length)})` : `Listen (${meta.audioIds.length})`}
              </button>
            </div>`
          : ''
      }

      <div id="story-read-pane" class="${activeTab === 'read' ? '' : 'hidden'}">
        <div class="story-audience-pills" id="story-audience-switch" role="tablist">
          <button type="button" class="story-audience-pill ${audience === 'adult' ? 'active' : ''}" data-aud="adult">
            ${isAr ? 'للكبار' : 'Adults'}
          </button>
          <button type="button" class="story-audience-pill ${audience === 'kids' ? 'active' : ''}" data-aud="kids">
            ${isAr ? 'للأطفال' : 'Kids'}
          </button>
        </div>

        <div class="story-chapters" id="story-chapters">
          <div class="loading-spinner"><div class="spinner"></div><p>${isAr ? 'جاري تحميل القصة...' : 'Loading story...'}</p></div>
        </div>

        <div class="story-footer-actions">
          <button type="button" id="story-mark-read" class="story-mark-read-btn ${readNow ? 'is-done' : ''}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>
            <span id="story-mark-read-label">${readNow ? (isAr ? 'تمت القراءة ✓' : 'Completed ✓') : (isAr ? 'تحديد كمقروءة' : 'Mark as Read')}</span>
          </button>

          <div class="story-prev-next">
            ${
              prevProphet
                ? `<a href="#/stories/${prevProphet.id}" class="story-nav-card">${isAr ? 'السابق:' : 'Prev:'} <strong>${escapeHtml(isAr ? prevProphet.nameAr : prevProphet.nameEn)}</strong></a>`
                : '<span></span>'
            }
            ${
              nextProphet
                ? `<a href="#/stories/${nextProphet.id}" class="story-nav-card story-nav-card--next">${isAr ? 'التالي:' : 'Next:'} <strong>${escapeHtml(isAr ? nextProphet.nameAr : nextProphet.nameEn)}</strong></a>`
                : '<span></span>'
            }
          </div>
        </div>
      </div>

      <div id="story-audio-pane" class="${activeTab === 'audio' ? '' : 'hidden'}">
        <div id="story-sheikh-audio-slot"></div>
      </div>
    </div>
  `;

  const rootEl = document.getElementById('story-view-root');
  const decBtn = document.getElementById('story-fs-dec');
  const incBtn = document.getElementById('story-fs-inc');
  const fsControls = document.getElementById('story-fs-controls');
  const readPane = document.getElementById('story-read-pane');
  const audioPane = document.getElementById('story-audio-pane');

  const applyFs = (next) => {
    fontSize = Math.max(17, Math.min(28, next));
    if (rootEl) rootEl.style.setProperty('--story-fs', `${fontSize}px`);
    if (decBtn) decBtn.disabled = fontSize <= 17;
    if (incBtn) incBtn.disabled = fontSize >= 28;
    try { localStorage.setItem(STORY_FS_KEY, String(fontSize)); } catch {}
  };
  decBtn?.addEventListener('click', () => applyFs(fontSize - 2));
  incBtn?.addEventListener('click', () => applyFs(fontSize + 2));

  const switchViewTab = (tab) => {
    if (tab !== 'read' && tab !== 'audio') return;
    if (tab === 'audio' && !hasAudio) return;
    activeTab = tab;
    document.querySelectorAll('#story-view-tabs [data-svtab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.svtab === activeTab);
    });
    readPane?.classList.toggle('hidden', activeTab !== 'read');
    audioPane?.classList.toggle('hidden', activeTab !== 'audio');
    fsControls?.classList.toggle('hidden', activeTab !== 'read');
  };

  document.getElementById('story-view-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-svtab]');
    if (!btn) return;
    switchViewTab(btn.dataset.svtab);
  });

  document.getElementById('story-mark-read')?.addEventListener('click', () => {
    const nowDone = toggleStoryRead(meta.id);
    const btn = document.getElementById('story-mark-read');
    const lbl = document.getElementById('story-mark-read-label');
    if (btn) btn.classList.toggle('is-done', nowDone);
    if (lbl) lbl.textContent = nowDone ? (isAr ? 'تمت القراءة ✓' : 'Completed ✓') : (isAr ? 'تحديد كمقروءة' : 'Mark as Read');
    if (nowDone) {
      showToast(isAr ? 'تم حفظ القصة كمقروءة' : 'Marked as read', 'success', 1500);
    }
  });

  let matchingEpisodes = [];
  const audioSlot = document.getElementById('story-sheikh-audio-slot');

  const renderSheikhStrip = () => {
    if (!isMounted || !audioSlot) return;
    if (!matchingEpisodes.length) {
      audioSlot.innerHTML = `<p class="empty-state">${isAr ? 'جاري تحميل الحلقات الصوتية...' : 'Loading episodes...'}</p>`;
      return;
    }
    const st = storyAudioPlayer.getState();
    const activeId = st.isActive && st.episode ? st.episode.id : -1;

    audioSlot.innerHTML = `
      <div class="stories-list story-audio-pane-list">
        ${matchingEpisodes
          .map((ep, eIdx) => {
            const on = ep.id === activeId;
            const sh = ep.sheikh === 'طارق السويدان'
              ? (isAr ? 'د. طارق السويدان' : 'Dr. Tareq Al-Suwaidan')
              : (ep.sheikh === 'نبيل العوضي'
                ? (isAr ? 'الشيخ نبيل العوضي' : 'Sheikh Nabil Al-Awadi')
                : ep.sheikh);
            const saved = isAudioDownloaded(ep.id);
            const prog = getAudioDownloadProgress(ep.id);
            const isConfirm = confirmEpKey === `ep:${ep.id}`;

            let dlContent = DL_SVG;
            let dlCls = 'story-dl-btn';
            if (prog) {
              dlContent = `<span class="story-dl-pct">${prog.progress > 0 ? `${prog.progress}%` : '...'}</span>`;
              dlCls += ' is-downloading';
            } else if (saved) {
              dlContent = isConfirm ? `<span class="story-dl-confirm">${isAr ? 'حذف؟' : 'Del?'}</span>` : SAVED_SVG;
              dlCls += isConfirm ? ' is-saved is-confirm-del' : ' is-saved';
            }

            const pctVal = prog ? Math.max(0, Math.min(100, Number(prog.progress) || 0)) : 0;
            return `
              <div class="story-audio-row${on ? ' is-playing' : ''}" data-ep-id="${ep.id}" data-ep-idx="${eIdx}">
                <div class="story-audio-row__top">
                  <button type="button" class="story-audio-row__main" data-play-ep-idx="${eIdx}">
                    <span class="story-row__idx">${isAr ? formatNum(eIdx + 1) : String(eIdx + 1).padStart(2, '0')}</span>
                    <div class="story-row__body">
                      <div class="story-row__title-line">
                        <span class="story-row__name">${escapeHtml(ep.title)}</span>
                      </div>
                      <span class="story-row__sub">${escapeHtml(sh)}${saved ? (isAr ? ' • بدون إنترنت' : ' • Offline') : ''}</span>
                    </div>
                  </button>
                  <div class="story-audio-row__actions">
                    <button type="button" class="${dlCls}" data-dl-ep="${ep.id}" aria-label="${isAr ? 'تحميل الحلقة' : 'Download episode'}">
                      ${dlContent}
                    </button>
                    <button type="button" class="story-audio-row__btn" data-play-ep-idx="${eIdx}" aria-label="${on && st.isPlaying ? (isAr ? 'إيقاف' : 'Pause') : (isAr ? 'تشغيل' : 'Play')}">
                      ${on && st.isPlaying ? PAUSE_SVG : PLAY_SVG}
                    </button>
                  </div>
                </div>
                ${
                  prog
                    ? `<div class="inline-dl-progress story-audio-row__prog">
                        <div class="inline-dl-progress__bar"><div class="inline-dl-progress__fill" style="width:${pctVal}%"></div></div>
                        <span class="inline-dl-progress__pct" dir="ltr">${pctVal}%</span>
                      </div>`
                    : ''
                }
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  };

  audioSlot?.addEventListener('click', async (e) => {
    const dlBtn = e.target.closest('[data-dl-ep]');
    if (dlBtn) {
      e.preventDefault();
      e.stopPropagation();
      const epId = Number(dlBtn.dataset.dlEp);
      const ep = matchingEpisodes.find((x) => x.id === epId);
      if (!ep) return;
      if (getAudioDownloadProgress(epId)) {
        await cancelAudioDownload(epId);
        return;
      }
      if (isAudioDownloaded(epId)) {
        const k = `ep:${epId}`;
        if (confirmEpKey === k) {
          if (confirmEpTimer) clearTimeout(confirmEpTimer);
          confirmEpKey = null;
          await deleteAudioEpisode(epId);
          showToast(isAr ? 'تم حذف الملف الصوتي المحفوظ' : 'Saved audio removed', 'info', 1600);
        } else {
          if (confirmEpTimer) clearTimeout(confirmEpTimer);
          confirmEpKey = k;
          confirmEpTimer = setTimeout(() => {
            confirmEpKey = null;
            renderSheikhStrip();
          }, 3000);
          renderSheikhStrip();
        }
        return;
      }
      await downloadAudioEpisode(ep);
      return;
    }

    const playTarget = e.target.closest('[data-play-ep-idx]');
    if (!playTarget) return;
    const eIdx = parseInt(playTarget.dataset.playEpIdx, 10) || 0;
    storyAudioPlayer.playList(matchingEpisodes, eIdx, meta.id);
  });

  unsubMp3 = storyAudioPlayer.subscribe(() => renderSheikhStrip());
  unsubOffline = subscribeOfflineState(() => renderSheikhStrip());

  focusAudioHandler = () => {
    switchViewTab('audio');
    requestAnimationFrame(() => {
      const playingRow = audioSlot?.querySelector('.story-audio-row.is-playing') || audioSlot;
      playingRow?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };
  window.addEventListener('deen:focus-story-audio', focusAudioHandler);

  // Story text: auto-load from IndexedDB or download & cache silently on open
  let storyData = null;

  const markHeroOfflineBadge = () => {
    const heroMeta = document.getElementById('story-hero-meta');
    if (!heroMeta || heroMeta.querySelector('.story-hero-card__offline')) return;
    heroMeta.insertAdjacentHTML(
      'beforeend',
      `<span>•</span><span class="story-hero-card__offline">${isAr ? 'محفوظة بدون إنترنت ✓' : 'Saved offline ✓'}</span>`
    );
  };

  const renderChapters = () => {
    const chHost = document.getElementById('story-chapters');
    if (!chHost || !storyData) return;
    const list = (audience === 'kids' ? storyData.kids : storyData.adult) || storyData.adult || [];

    chHost.innerHTML = list
      .map((ch, cIdx) => {
        const title = isAr ? ch.titleAr : (ch.titleEn || ch.titleAr);
        const body = isAr ? ch.contentAr : (ch.contentEn || ch.contentAr);
        const refs = Array.isArray(ch.quranReferences) ? ch.quranReferences : [];
        const lessons = isAr
          ? (Array.isArray(ch.lessonsAr) ? ch.lessonsAr : [])
          : (Array.isArray(ch.lessonsEn) ? ch.lessonsEn : []);

        const refsHtml = refs.length
          ? `<div class="story-chapter__refs">
              ${refs
                .map((r) => {
                  const parsed = parseQuranRef(r);
                  return parsed.surah
                    ? `<a href="#/quran/${parsed.surah}/${parsed.ayah}" class="story-ref-pill" data-ref-surah="${parsed.surah}" data-ref-ayah="${parsed.ayah}">﴿ ${escapeHtml(parsed.label)} ﴾</a>`
                    : `<span class="story-ref-pill story-ref-pill--static">${escapeHtml(parsed.label)}</span>`;
                })
                .join('')}
            </div>`
          : '';

        const hadiths = Array.isArray(ch.hadithReferences) ? ch.hadithReferences : [];
        const hadithsHtml = hadiths.length
          ? `<div class="story-chapter__refs">
              ${hadiths.map((h) => `<span class="story-ref-pill story-ref-pill--static">${escapeHtml(String(h))}</span>`).join('')}
            </div>`
          : '';

        const lessonsHtml = lessons.length
          ? `<ul class="story-chapter__lessons">${lessons.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>`
          : '';

        return `
          <section class="story-chapter">
            <div class="story-chapter__head">
              <h2 class="story-chapter__title">${isAr ? formatNum(cIdx + 1) : cIdx + 1}. ${escapeHtml(title)}</h2>
            </div>
            <p class="story-chapter__body">${escapeHtml(body)}</p>
            ${refsHtml}
            ${hadithsHtml}
            ${lessonsHtml}
          </section>
        `;
      })
      .join('');
  };

  const onStoryRefActivate = (e) => {
    const refLink = e.target.closest('.story-ref-pill[data-ref-surah]');
    if (!refLink) return;
    const surahNum = parseInt(refLink.dataset.refSurah, 10);
    const ayahNum = parseInt(refLink.dataset.refAyah, 10) || 1;
    if (Number.isFinite(surahNum)) {
      window.__deenSpotlightAyah = { surahNum, ayahNum };
    }
  };
  document.getElementById('story-chapters')?.addEventListener('deen:link-activate', onStoryRefActivate, true);
  document.getElementById('story-chapters')?.addEventListener('click', onStoryRefActivate, true);

  const renderRetryCard = () => {
    const chHost = document.getElementById('story-chapters');
    if (!chHost) return;
    chHost.innerHTML = `
      <div class="story-download-card">
        <div class="story-download-card__icon" aria-hidden="true">${DL_SVG}</div>
        <h3 class="story-download-card__title">${isAr ? 'تعذر تحميل القصة' : 'Unable to load story'}</h3>
        <p class="story-download-card__sub">
          ${isAr
            ? 'تأكد من الاتصال بالإنترنت للتحميل لأول مرة — وبعدها ستعمل بدون إنترنت دائماً'
            : 'Check your internet connection for first-time download — it works offline forever after'}
        </p>
        <button type="button" id="story-retry-now" class="story-download-card__cta">
          ${isAr ? 'إعادة المحاولة' : 'Retry'}
        </button>
      </div>
    `;
    document.getElementById('story-retry-now')?.addEventListener('click', async () => {
      chHost.innerHTML = `<div class="loading-spinner"><div class="spinner"></div><p>${isAr ? 'جاري تحميل القصة...' : 'Loading story...'}</p></div>`;
      try {
        const fetched = await downloadProphetStory(meta.id);
        if (!isMounted || !fetched) return;
        storyData = fetched;
        markHeroOfflineBadge();
        renderChapters();
      } catch {
        if (isMounted) renderRetryCard();
      }
    });
  };

  document.getElementById('story-audience-switch')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-aud]');
    if (!btn) return;
    const next = btn.dataset.aud;
    if (!next || next === audience) return;
    audience = next;
    try { localStorage.setItem(STORY_AUDIENCE_KEY, audience); } catch {}
    document.querySelectorAll('#story-audience-switch [data-aud]').forEach((b) => {
      b.classList.toggle('active', b.dataset.aud === audience);
    });
    if (storyData) renderChapters();
  });

  const loadAudioPromise = hasAudio ? loadProphetsAudio().catch(() => []) : Promise.resolve([]);
  const loadStoryPromise = (async () => {
    const cached = await getOfflineProphetStory(meta.id);
    if (cached) return cached;
    return downloadProphetStory(meta.id);
  })();

  const [, loadedAudio] = await Promise.all([
    initStoriesOfflineState().catch(() => {}),
    loadAudioPromise,
  ]);
  if (!isMounted) return;

  if (hasAudio && loadedAudio.length) {
    matchingEpisodes = meta.audioIds
      .map((id) => loadedAudio.find((ep) => ep.id === id))
      .filter(Boolean);
    renderSheikhStrip();
    if (activeTab === 'audio') {
      requestAnimationFrame(() => {
        const playingRow = audioSlot?.querySelector('.story-audio-row.is-playing');
        playingRow?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
  }

  try {
    const loadedStory = await loadStoryPromise;
    if (!isMounted) return;
    if (loadedStory) {
      storyData = loadedStory;
      markHeroOfflineBadge();
      renderChapters();
    } else {
      renderRetryCard();
    }
  } catch {
    if (isMounted) renderRetryCard();
  }
}

export function cleanup() {
  isMounted = false;
  if (confirmEpTimer) clearTimeout(confirmEpTimer);
  confirmEpTimer = null;
  confirmEpKey = null;
  if (focusAudioHandler) {
    window.removeEventListener('deen:focus-story-audio', focusAudioHandler);
    focusAudioHandler = null;
  }
  if (unsubMp3) {
    unsubMp3();
    unsubMp3 = null;
  }
  if (unsubOffline) {
    unsubOffline();
    unsubOffline = null;
  }
}

/**
 * دين (Deen) — قارئ قصة النبي
 * Powered by mohammed-2-5/islamic-library-data (Adult & Kids) + 4i8/QuranBot Sheikh MP3s + Offline TTS.
 */

import { getLang } from '../i18n/index.js';
import {
  PROPHETS_INDEX,
  getProphetMetaById,
  loadProphetStory,
  loadProphetsAudio,
  parseQuranRef,
  storyAudioPlayer,
  formatAudioClock,
} from '../api/stories.js';
import { isStoryRead, toggleStoryRead, saveLastReadStory } from '../utils/storage.js';
import { storyNarrator } from '../utils/story-tts.js';
import { formatNum, escapeHtml } from '../utils/helpers.js';
import { showToast } from '../utils/toast.js';

const STORY_FS_KEY = 'deen-story-fs';
const STORY_AUDIENCE_KEY = 'deen-story-audience';

const PLAY_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20"/></svg>';
const PAUSE_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';
const SPEAKER_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';

let isMounted = false;
let unsubMp3 = null;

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

  saveLastReadStory(meta.id, meta.nameAr, isAr ? meta.summaryAr : meta.summaryEn);

  let fontSize = 20;
  try {
    const saved = parseInt(localStorage.getItem(STORY_FS_KEY), 10);
    if (Number.isFinite(saved) && saved >= 17 && saved <= 28) fontSize = saved;
  } catch {}

  let audience = getSavedAudience();
  const readNow = isStoryRead(meta.id);

  container.innerHTML = `
    <div class="page page--story-view fade-in" id="story-view-root" dir="${dir}" style="--story-fs: ${fontSize}px;">
      <div class="story-reader-head">
        <a href="#/stories" class="story-back-link" aria-label="${isAr ? 'رجوع للقصص' : 'Back to stories'}">
          <svg class="icon-back-arrow" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>
          <span>${isAr ? 'القصص' : 'Stories'}</span>
        </a>
        <div class="story-reader-head__actions">
          <div class="mushaf-tafsir-fs-group" role="group" aria-label="${isAr ? 'حجم الخط' : 'Font Size'}">
            <button type="button" id="story-fs-dec" class="mushaf-tafsir-fs-btn" ${fontSize <= 17 ? 'disabled' : ''}>A−</button>
            <button type="button" id="story-fs-inc" class="mushaf-tafsir-fs-btn" ${fontSize >= 28 ? 'disabled' : ''}>A+</button>
          </div>
          <button type="button" id="story-listen-btn" class="story-listen-pill">
            ${SPEAKER_SVG}
            <span id="story-listen-label">${isAr ? 'قراءة صوتية' : 'Read Aloud'}</span>
          </button>
        </div>
      </div>

      <div class="story-hero-card">
        <div class="story-hero-card__meta">
          <span>${isAr ? `النبي رقم ${formatNum(meta.order)}` : `Prophet #${meta.order}`}</span>
          ${meta.ululAzm ? `<span>•</span><span class="story-hero-card__ulul">${isAr ? 'من أولي العزم' : 'Ulul Azm'}</span>` : ''}
        </div>
        <h1 class="story-hero-card__title">${escapeHtml(isAr ? meta.nameAr : meta.nameEn)}</h1>
        <p class="story-hero-card__summary">${escapeHtml(isAr ? meta.summaryAr : meta.summaryEn)}</p>

        <div class="story-audience-switch" id="story-audience-switch" role="tablist">
          <button type="button" class="stories-mode-btn ${audience === 'adult' ? 'active' : ''}" data-aud="adult">
            ${isAr ? 'القصة الكاملة (للكبار)' : 'Full Story (Adults)'}
          </button>
          <button type="button" class="stories-mode-btn ${audience === 'kids' ? 'active' : ''}" data-aud="kids">
            ${isAr ? 'مبسطة (للأطفال)' : 'Simplified (Kids)'}
          </button>
        </div>
      </div>

      <div id="story-sheikh-audio-slot"></div>

      <div class="story-chapters" id="story-chapters">
        <div class="loading-spinner"><div class="spinner"></div><p>${isAr ? 'جاري تحميل الفصول...' : 'Loading chapters...'}</p></div>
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

      <div class="story-tts-bar hidden" id="story-tts-bar" dir="${dir}">
        <div class="story-tts-bar__info">
          <span class="story-tts-bar__dot" aria-hidden="true"></span>
          <span class="story-tts-bar__title" id="story-tts-title"></span>
        </div>
        <div class="story-tts-bar__controls">
          <button type="button" id="story-tts-prev" class="story-tts-btn" aria-label="${isAr ? 'الفصل السابق' : 'Previous'}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="${isAr ? 'M5 12l10-7v14zm11-7h2v14h-2z' : 'M6 5h2v14H6zm3 7l10-7v14z'}"/></svg>
          </button>
          <button type="button" id="story-tts-play" class="story-tts-btn story-tts-btn--main" aria-label="${isAr ? 'تشغيل / إيقاف مؤقت' : 'Play / Pause'}">
            ${PAUSE_SVG}
          </button>
          <button type="button" id="story-tts-next" class="story-tts-btn" aria-label="${isAr ? 'الفصل التالي' : 'Next'}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="${isAr ? 'M6 5h2v14H6zm3 7l10-7v14z' : 'M5 12l10-7v14zm11-7h2v14h-2z'}"/></svg>
          </button>
          <button type="button" id="story-tts-speed" class="story-tts-speed" aria-label="${isAr ? 'سرعة القراءة' : 'Speed'}">1.0×</button>
          <button type="button" id="story-tts-stop" class="story-tts-btn" aria-label="${isAr ? 'إغلاق الصوت' : 'Stop'}">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>
      </div>

      <div class="story-mp3-bar hidden" id="story-mp3-bar" dir="${dir}">
        <div class="story-mp3-bar__top">
          <div class="story-mp3-bar__info">
            <span class="story-tts-bar__dot" id="story-mp3-dot" aria-hidden="true"></span>
            <div class="story-mp3-bar__titles">
              <span class="story-mp3-bar__title" id="story-mp3-title"></span>
              <span class="story-mp3-bar__sub" id="story-mp3-sub"></span>
            </div>
          </div>
          <div class="story-tts-bar__controls">
            <button type="button" id="story-mp3-prev" class="story-tts-btn" aria-label="${isAr ? 'السابق' : 'Previous'}">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="${isAr ? 'M5 12l10-7v14zm11-7h2v14h-2z' : 'M6 5h2v14H6zm3 7l10-7v14z'}"/></svg>
            </button>
            <button type="button" id="story-mp3-play" class="story-tts-btn story-tts-btn--main" aria-label="${isAr ? 'تشغيل / إيقاف' : 'Play / Pause'}">
              ${PAUSE_SVG}
            </button>
            <button type="button" id="story-mp3-next" class="story-tts-btn" aria-label="${isAr ? 'التالي' : 'Next'}">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="${isAr ? 'M6 5h2v14H6zm3 7l10-7v14z' : 'M5 12l10-7v14zm11-7h2v14h-2z'}"/></svg>
            </button>
            <button type="button" id="story-mp3-speed" class="story-tts-speed" aria-label="${isAr ? 'السرعة' : 'Speed'}">1×</button>
            <button type="button" id="story-mp3-stop" class="story-tts-btn" aria-label="${isAr ? 'إغلاق' : 'Close'}">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
            </button>
          </div>
        </div>
        <div class="story-mp3-bar__seek" dir="ltr">
          <span class="story-mp3-bar__time" id="story-mp3-cur">00:00</span>
          <input type="range" id="story-mp3-range" class="story-mp3-bar__range" min="0" max="100" value="0" />
          <span class="story-mp3-bar__time" id="story-mp3-dur">00:00</span>
        </div>
      </div>
    </div>
  `;

  const rootEl = document.getElementById('story-view-root');
  const decBtn = document.getElementById('story-fs-dec');
  const incBtn = document.getElementById('story-fs-inc');
  const applyFs = (next) => {
    fontSize = Math.max(17, Math.min(28, next));
    if (rootEl) rootEl.style.setProperty('--story-fs', `${fontSize}px`);
    if (decBtn) decBtn.disabled = fontSize <= 17;
    if (incBtn) incBtn.disabled = fontSize >= 28;
    try { localStorage.setItem(STORY_FS_KEY, String(fontSize)); } catch {}
  };
  decBtn?.addEventListener('click', () => applyFs(fontSize - 2));
  incBtn?.addEventListener('click', () => applyFs(fontSize + 2));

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

  // TTS Bar bindings
  const ttsBar = document.getElementById('story-tts-bar');
  const ttsTitle = document.getElementById('story-tts-title');
  const ttsPlayBtn = document.getElementById('story-tts-play');
  const ttsSpeedBtn = document.getElementById('story-tts-speed');
  const listenBtn = document.getElementById('story-listen-btn');
  const listenLabel = document.getElementById('story-listen-label');
  let lastScrolledSeg = -1;
  let currentSegments = [];

  const syncNarrationUI = (state) => {
    if (!isMounted) return;
    if (ttsBar) ttsBar.classList.toggle('hidden', !state.isActive);
    if (ttsTitle) ttsTitle.textContent = state.segmentTitle || meta.nameAr;
    if (ttsPlayBtn) ttsPlayBtn.innerHTML = state.isPlaying ? PAUSE_SVG : PLAY_SVG;
    if (ttsSpeedBtn) ttsSpeedBtn.textContent = `${state.rate}×`;
    if (listenBtn) listenBtn.classList.toggle('is-active', state.isActive);
    if (listenLabel) {
      listenLabel.textContent = state.isActive
        ? (state.isPaused ? (isAr ? 'متوقف' : 'Paused') : (isAr ? 'جاري القراءة' : 'Playing'))
        : (isAr ? 'قراءة صوتية' : 'Read Aloud');
    }
    container.querySelectorAll('.story-chapter[data-seg-idx]').forEach((el) => {
      const segIdx = parseInt(el.dataset.segIdx, 10);
      el.classList.toggle('is-speaking', state.isActive && segIdx === state.segmentIndex);
    });
    if (state.isActive && state.segmentIndex !== lastScrolledSeg) {
      lastScrolledSeg = state.segmentIndex;
      const activeEl = container.querySelector(`.story-chapter[data-seg-idx="${state.segmentIndex}"]`);
      if (activeEl) activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (!state.isActive) {
      lastScrolledSeg = -1;
    }
  };

  const startNarrationAt = (segIdx = 0) => {
    if (!currentSegments.length) return;
    storyAudioPlayer.stop();
    storyNarrator.start(currentSegments, segIdx, syncNarrationUI);
  };

  listenBtn?.addEventListener('click', () => {
    const st = storyNarrator.getState();
    if (st.isActive) {
      storyNarrator.togglePause();
    } else {
      startNarrationAt(0);
    }
  });
  ttsPlayBtn?.addEventListener('click', () => storyNarrator.togglePause());
  document.getElementById('story-tts-prev')?.addEventListener('click', () => storyNarrator.prev());
  document.getElementById('story-tts-next')?.addEventListener('click', () => storyNarrator.next());
  ttsSpeedBtn?.addEventListener('click', () => storyNarrator.cycleRate());
  document.getElementById('story-tts-stop')?.addEventListener('click', () => storyNarrator.stop());

  // Sheikh MP3 Bar bindings
  const mp3Bar = document.getElementById('story-mp3-bar');
  const mp3Title = document.getElementById('story-mp3-title');
  const mp3Sub = document.getElementById('story-mp3-sub');
  const mp3Play = document.getElementById('story-mp3-play');
  const mp3Speed = document.getElementById('story-mp3-speed');
  const mp3Cur = document.getElementById('story-mp3-cur');
  const mp3Dur = document.getElementById('story-mp3-dur');
  const mp3Range = document.getElementById('story-mp3-range');
  const mp3Dot = document.getElementById('story-mp3-dot');
  let isSeeking = false;
  let matchingEpisodes = [];

  const syncMp3UI = (st) => {
    if (!isMounted || !mp3Bar) return;
    mp3Bar.classList.toggle('hidden', !st.isActive);
    if (st.isActive && st.episode) {
      if (mp3Title) mp3Title.textContent = st.episode.title;
      if (mp3Sub) {
        mp3Sub.textContent = st.isLoading
          ? (isAr ? 'جاري التحميل...' : 'Loading...')
          : (st.episode.sheikh === 'طارق السويدان' ? 'د. طارق السويدان' : `الشيخ ${st.episode.sheikh}`);
      }
      if (mp3Play) mp3Play.innerHTML = st.isPlaying ? PAUSE_SVG : PLAY_SVG;
      if (mp3Speed) mp3Speed.textContent = `${st.rate}×`;
      if (mp3Dot) mp3Dot.classList.toggle('is-loading', st.isLoading);
      if (mp3Cur) mp3Cur.textContent = formatAudioClock(st.currentTime);
      if (mp3Dur) mp3Dur.textContent = formatAudioClock(st.duration);
      if (mp3Range && !isSeeking) {
        const pct = st.duration > 0 ? Math.min(100, Math.round((st.currentTime / st.duration) * 1000) / 10) : 0;
        mp3Range.value = String(pct);
      }
    }
    const activeId = st.isActive && st.episode ? st.episode.id : -1;
    container.querySelectorAll('.story-sheikh-ep').forEach((btn) => {
      const on = Number(btn.dataset.epId) === activeId;
      btn.classList.toggle('is-playing', on);
      const iconEl = btn.querySelector('.story-audio-row__btn');
      if (iconEl) iconEl.innerHTML = on && st.isPlaying ? PAUSE_SVG : PLAY_SVG;
    });
  };

  unsubMp3 = storyAudioPlayer.subscribe(syncMp3UI);
  mp3Play?.addEventListener('click', () => storyAudioPlayer.toggle());
  document.getElementById('story-mp3-prev')?.addEventListener('click', () => storyAudioPlayer.prev());
  document.getElementById('story-mp3-next')?.addEventListener('click', () => storyAudioPlayer.next());
  mp3Speed?.addEventListener('click', () => storyAudioPlayer.cycleSpeed());
  document.getElementById('story-mp3-stop')?.addEventListener('click', () => storyAudioPlayer.stop());
  mp3Range?.addEventListener('pointerdown', () => { isSeeking = true; });
  mp3Range?.addEventListener('change', (e) => {
    isSeeking = false;
    const st = storyAudioPlayer.getState();
    if (st.duration > 0) {
      const pct = parseFloat(e.target.value) || 0;
      storyAudioPlayer.seek((pct / 100) * st.duration);
    }
  });

  // Load prophet JSON + Sheikh audio in parallel
  let storyData = null;
  const renderChapters = () => {
    const chHost = document.getElementById('story-chapters');
    if (!chHost || !storyData) return;
    const list = (audience === 'kids' ? storyData.kids : storyData.adult) || storyData.adult || [];

    currentSegments = list.map((ch, i) => ({
      index: i,
      title: isAr ? ch.titleAr : (ch.titleEn || ch.titleAr),
      text: isAr ? ch.contentAr : (ch.contentEn || ch.contentAr),
    }));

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
                    ? `<a href="#/quran/${parsed.surah}/${parsed.ayah}" class="story-ref-pill">﴿ ${escapeHtml(parsed.label)} ﴾</a>`
                    : `<span class="story-ref-pill story-ref-pill--static">${escapeHtml(parsed.label)}</span>`;
                })
                .join('')}
            </div>`
          : '';

        const lessonsHtml = lessons.length
          ? `<ul class="story-chapter__lessons">${lessons.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>`
          : '';

        return `
          <section class="story-chapter" data-seg-idx="${cIdx}">
            <div class="story-chapter__head">
              <h2 class="story-chapter__title">${isAr ? formatNum(cIdx + 1) : cIdx + 1}. ${escapeHtml(title)}</h2>
              <button type="button" class="story-chapter__play" data-seg-idx="${cIdx}" aria-label="${isAr ? `استمع لفصل ${title}` : `Listen to ${title}`}">
                ${PLAY_SVG}
              </button>
            </div>
            <p class="story-chapter__body">${escapeHtml(body)}</p>
            ${refsHtml}
            ${lessonsHtml}
          </section>
        `;
      })
      .join('');

    chHost.querySelectorAll('.story-chapter__play').forEach((btn) => {
      btn.addEventListener('click', () => {
        const segIdx = parseInt(btn.dataset.segIdx, 10) || 0;
        startNarrationAt(segIdx);
      });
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
    storyNarrator.stop();
    renderChapters();
  });

  try {
    const [loadedStory, loadedAudio] = await Promise.all([
      loadProphetStory(meta.id),
      meta.audioIds?.length ? loadProphetsAudio().catch(() => []) : Promise.resolve([]),
    ]);
    if (!isMounted) return;
    storyData = loadedStory;
    renderChapters();

    if (meta.audioIds?.length && loadedAudio.length) {
      matchingEpisodes = meta.audioIds
        .map((id) => loadedAudio.find((ep) => ep.id === id))
        .filter(Boolean);
      const audioSlot = document.getElementById('story-sheikh-audio-slot');
      if (audioSlot && matchingEpisodes.length) {
        const st = storyAudioPlayer.getState();
        const activeId = st.isActive && st.episode ? st.episode.id : -1;
        audioSlot.innerHTML = `
          <section class="story-sheikh-strip">
            <div class="story-sheikh-strip__head">
              <span>🎧 ${isAr ? 'استمع بصوت المشايخ (MP3)' : 'Listen to Scholars (MP3)'}</span>
            </div>
            <div class="story-sheikh-strip__list">
              ${matchingEpisodes
                .map((ep, eIdx) => {
                  const on = ep.id === activeId;
                  const sh = ep.sheikh === 'طارق السويدان' ? 'د. طارق السويدان' : `الشيخ ${ep.sheikh}`;
                  return `
                    <button type="button" class="story-sheikh-ep${on ? ' is-playing' : ''}" data-ep-id="${ep.id}" data-ep-idx="${eIdx}">
                      <div class="story-sheikh-ep__info">
                        <span class="story-sheikh-ep__title">${escapeHtml(ep.title)}</span>
                        <span class="story-sheikh-ep__sub">${escapeHtml(sh)}</span>
                      </div>
                      <span class="story-audio-row__btn" aria-hidden="true">${on && st.isPlaying ? PAUSE_SVG : PLAY_SVG}</span>
                    </button>
                  `;
                })
                .join('')}
            </div>
          </section>
        `;
        audioSlot.addEventListener('click', (e) => {
          const btn = e.target.closest('.story-sheikh-ep[data-ep-idx]');
          if (!btn) return;
          const eIdx = parseInt(btn.dataset.epIdx, 10) || 0;
          storyAudioPlayer.playList(matchingEpisodes, eIdx);
        });
      }
    }
  } catch {
    if (!isMounted) return;
    const chHost = document.getElementById('story-chapters');
    if (chHost) {
      chHost.innerHTML = `<p class="empty-state">${isAr ? 'تعذر تحميل القصة' : 'Failed to load story'}</p>`;
    }
  }
}

export function cleanup() {
  isMounted = false;
  if (unsubMp3) {
    unsubMp3();
    unsubMp3 = null;
  }
  storyNarrator.stop();
}

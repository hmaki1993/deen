/**
 * دين (Deen) — Global Floating Sheikh Story Audio Bar
 * Clean Apple iOS mini-player mounted on document.body with universal LTR media controls
 * (Prev ⏮ • Play/Pause ▶/⏸ • Next ⏭ • Close ×) and compact seek + speed row.
 */

import { storyAudioPlayer, formatAudioClock, getProphetIdForEpisode } from '../api/stories.js';
import { getLang } from '../i18n/index.js';

const PLAY_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="7.5 4.5 20 12 7.5 19.5"/></svg>';
const PAUSE_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4" height="15" rx="1.3"/><rect x="14" y="4.5" width="4" height="15" rx="1.3"/></svg>';
const PREV_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4" y="5" width="2.4" height="14" rx="1.2"/><polygon points="19.5 5.2 8.5 12 19.5 18.8"/></svg>';
const NEXT_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="4.5 5.2 15.5 12 4.5 18.8"/><rect x="17.6" y="5" width="2.4" height="14" rx="1.2"/></svg>';
const HEADPHONE_SVG = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>';

let barInitialized = false;

export function initStoryAudioBar() {
  if (barInitialized || typeof document === 'undefined') return;
  barInitialized = true;

  const existing = document.getElementById('global-story-mp3-bar');
  if (existing) existing.remove();

  const bar = document.createElement('div');
  bar.id = 'global-story-mp3-bar';
  bar.className = 'story-mp3-bar hidden';
  bar.setAttribute('role', 'region');

  const renderInner = () => {
    const isAr = getLang() === 'ar';
    bar.dir = isAr ? 'rtl' : 'ltr';
    bar.setAttribute('aria-label', isAr ? 'مشغل قصص الأنبياء الصوتي' : 'Prophet Stories Audio Player');
    bar.innerHTML = `
      <div class="story-mp3-bar__top">
        <button type="button" id="global-story-mp3-open" class="story-mp3-bar__info" aria-label="${isAr ? 'فتح قصة النبي' : 'Open prophet story'}">
          <span class="story-mp3-bar__art" id="global-story-mp3-dot" aria-hidden="true">${HEADPHONE_SVG}</span>
          <div class="story-mp3-bar__titles">
            <span class="story-mp3-bar__title" id="global-story-mp3-title"></span>
            <span class="story-mp3-bar__sub" id="global-story-mp3-sub"></span>
          </div>
        </button>
        <div class="story-mp3-bar__controls" dir="ltr">
          <button type="button" id="global-story-mp3-prev" class="story-mp3-btn" aria-label="${isAr ? 'السابق' : 'Previous'}">
            ${PREV_SVG}
          </button>
          <button type="button" id="global-story-mp3-play" class="story-mp3-btn story-mp3-btn--main" aria-label="${isAr ? 'تشغيل / إيقاف' : 'Play / Pause'}">
            ${PAUSE_SVG}
          </button>
          <button type="button" id="global-story-mp3-next" class="story-mp3-btn" aria-label="${isAr ? 'التالي' : 'Next'}">
            ${NEXT_SVG}
          </button>
          <button type="button" id="global-story-mp3-stop" class="story-mp3-btn story-mp3-btn--close" aria-label="${isAr ? 'إغلاق' : 'Close'}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>
      </div>
      <div class="story-mp3-bar__seek" dir="ltr">
        <span class="story-mp3-bar__time" id="global-story-mp3-cur">00:00</span>
        <input type="range" id="global-story-mp3-range" class="story-mp3-bar__range" min="0" max="1000" value="0" aria-label="Seek" />
        <span class="story-mp3-bar__time" id="global-story-mp3-dur">00:00</span>
        <button type="button" id="global-story-mp3-speed" class="story-mp3-speed" dir="ltr" aria-label="${isAr ? 'السرعة' : 'Speed'}">1×</button>
      </div>
    `;
  };

  renderInner();
  document.body.appendChild(bar);

  let isSeeking = false;

  const syncUI = (st) => {
    const isAr = getLang() === 'ar';
    bar.classList.toggle('hidden', !st.isActive);
    if (!st.isActive || !st.episode) return;

    const titleEl = bar.querySelector('#global-story-mp3-title');
    const subEl = bar.querySelector('#global-story-mp3-sub');
    const playEl = bar.querySelector('#global-story-mp3-play');
    const prevEl = bar.querySelector('#global-story-mp3-prev');
    const nextEl = bar.querySelector('#global-story-mp3-next');
    const speedEl = bar.querySelector('#global-story-mp3-speed');
    const dotEl = bar.querySelector('#global-story-mp3-dot');
    const curEl = bar.querySelector('#global-story-mp3-cur');
    const durEl = bar.querySelector('#global-story-mp3-dur');
    const rangeEl = bar.querySelector('#global-story-mp3-range');

    if (titleEl) titleEl.textContent = st.episode.title;
    if (subEl) {
      const sheikhLbl = st.episode.sheikh === 'طارق السويدان'
        ? (isAr ? 'د. طارق السويدان' : 'Dr. Tareq Al-Suwaidan')
        : (isAr ? `الشيخ ${st.episode.sheikh}` : st.episode.sheikh);
      if (st.isLoading) {
        subEl.textContent = isAr ? 'جاري التحميل...' : 'Loading...';
      } else if (st.isOffline) {
        subEl.textContent = isAr ? `${sheikhLbl} • بدون إنترنت` : `${sheikhLbl} • Offline`;
      } else {
        subEl.textContent = sheikhLbl;
      }
    }
    if (playEl) playEl.innerHTML = st.isPlaying ? PAUSE_SVG : PLAY_SVG;
    if (prevEl) prevEl.classList.toggle('is-disabled', st.currentIndex <= 0 && st.currentTime <= 5);
    if (nextEl) nextEl.classList.toggle('is-disabled', st.currentIndex >= st.total - 1);
    if (speedEl) speedEl.textContent = `${st.rate}×`;
    if (dotEl) dotEl.classList.toggle('is-loading', st.isLoading);
    if (curEl) curEl.textContent = formatAudioClock(st.currentTime);
    if (durEl) durEl.textContent = formatAudioClock(st.duration);

    if (rangeEl && !isSeeking) {
      const ratio = st.duration > 0 ? Math.min(1, Math.max(0, st.currentTime / st.duration)) : 0;
      const val = Math.round(ratio * 1000);
      rangeEl.value = String(val);
      rangeEl.style.setProperty('--seek-pct', `${(ratio * 100).toFixed(1)}%`);
    }
  };

  const bindEvents = () => {
    bar.querySelector('#global-story-mp3-open')?.addEventListener('click', () => {
      const st = storyAudioPlayer.getState();
      const prophetId = getProphetIdForEpisode(st.episode);
      if (!prophetId) return;
      const targetHash = `#/stories/${prophetId}`;
      if (window.location.hash === targetHash) {
        window.dispatchEvent(new CustomEvent('deen:focus-story-audio'));
      } else {
        window.__deenFocusStoryAudio = true;
        window.location.hash = targetHash;
      }
    });

    bar.querySelector('#global-story-mp3-prev')?.addEventListener('click', () => storyAudioPlayer.prev());
    bar.querySelector('#global-story-mp3-play')?.addEventListener('click', () => storyAudioPlayer.toggle());
    bar.querySelector('#global-story-mp3-next')?.addEventListener('click', () => storyAudioPlayer.next());
    bar.querySelector('#global-story-mp3-speed')?.addEventListener('click', () => storyAudioPlayer.cycleSpeed());
    bar.querySelector('#global-story-mp3-stop')?.addEventListener('click', () => storyAudioPlayer.stop());

    const rangeEl = bar.querySelector('#global-story-mp3-range');
    const curEl = bar.querySelector('#global-story-mp3-cur');
    const startSeek = () => { isSeeking = true; };
    const endSeek = (commit) => {
      const st = storyAudioPlayer.getState();
      const val = parseFloat(rangeEl?.value || '0') || 0;
      const ratio = Math.min(1, Math.max(0, val / 1000));
      if (rangeEl) rangeEl.style.setProperty('--seek-pct', `${(ratio * 100).toFixed(1)}%`);
      if (st.duration > 0 && curEl) {
        curEl.textContent = formatAudioClock(ratio * st.duration);
      }
      if (commit) {
        isSeeking = false;
        if (st.duration > 0) {
          storyAudioPlayer.seek(ratio * st.duration);
        }
      }
    };

    rangeEl?.addEventListener('pointerdown', startSeek);
    rangeEl?.addEventListener('touchstart', startSeek, { passive: true });
    rangeEl?.addEventListener('input', () => endSeek(false));
    rangeEl?.addEventListener('change', () => endSeek(true));
    rangeEl?.addEventListener('pointerup', () => { isSeeking = false; });
    rangeEl?.addEventListener('pointercancel', () => { isSeeking = false; });
  };

  bindEvents();
  storyAudioPlayer.subscribe(syncUI);

  window.addEventListener('langchange', () => {
    renderInner();
    bindEvents();
    syncUI(storyAudioPlayer.getState());
  });
}

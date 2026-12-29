/**
 * دين (Deen) — Global Floating Sheikh Story Audio Bar
 * Mounted directly on document.body (outside CSS-contained tab panes)
 * so position: fixed stays anchored smoothly above the bottom navigation bar across all routes.
 */

import { storyAudioPlayer, formatAudioClock } from '../api/stories.js';
import { getLang } from '../i18n/index.js';

const PLAY_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20"/></svg>';
const PAUSE_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';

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
        <div class="story-mp3-bar__info">
          <span class="story-mp3-bar__dot" id="global-story-mp3-dot" aria-hidden="true"></span>
          <div class="story-mp3-bar__titles">
            <span class="story-mp3-bar__title" id="global-story-mp3-title"></span>
            <span class="story-mp3-bar__sub" id="global-story-mp3-sub"></span>
          </div>
        </div>
        <div class="story-mp3-bar__controls">
          <button type="button" id="global-story-mp3-prev" class="story-mp3-btn" aria-label="${isAr ? 'السابق' : 'Previous'}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="${isAr ? 'M5 12l10-7v14zm11-7h2v14h-2z' : 'M6 5h2v14H6zm3 7l10-7v14z'}"/></svg>
          </button>
          <button type="button" id="global-story-mp3-play" class="story-mp3-btn story-mp3-btn--main" aria-label="${isAr ? 'تشغيل / إيقاف' : 'Play / Pause'}">
            ${PAUSE_SVG}
          </button>
          <button type="button" id="global-story-mp3-next" class="story-mp3-btn" aria-label="${isAr ? 'التالي' : 'Next'}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="${isAr ? 'M6 5h2v14H6zm3 7l10-7v14z' : 'M5 12l10-7v14zm11-7h2v14h-2z'}"/></svg>
          </button>
          <button type="button" id="global-story-mp3-speed" class="story-mp3-speed" aria-label="${isAr ? 'السرعة' : 'Speed'}">1×</button>
          <button type="button" id="global-story-mp3-stop" class="story-mp3-btn" aria-label="${isAr ? 'إغلاق' : 'Close'}">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>
      </div>
      <div class="story-mp3-bar__seek" dir="ltr">
        <span class="story-mp3-bar__time" id="global-story-mp3-cur">00:00</span>
        <input type="range" id="global-story-mp3-range" class="story-mp3-bar__range" min="0" max="1000" value="0" aria-label="Seek" />
        <span class="story-mp3-bar__time" id="global-story-mp3-dur">00:00</span>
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
    bar.querySelector('#global-story-mp3-play')?.addEventListener('click', () => storyAudioPlayer.toggle());
    bar.querySelector('#global-story-mp3-prev')?.addEventListener('click', () => storyAudioPlayer.prev());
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

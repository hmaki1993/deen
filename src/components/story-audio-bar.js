/**
 * دين (Deen) — Global Floating Sheikh Story Audio Bar
 * Matches the Quran audio player capsule design + red translucent corner close button with haptic.
 */

import { storyAudioPlayer, formatAudioClock, getProphetIdForEpisode } from '../api/stories.js';
import { getLang } from '../i18n/index.js';

const PLAY_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="5 3 19 12 5 21"></polygon></svg>';
const PAUSE_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"></rect><rect x="14" y="4" width="4" height="16" rx="1"></rect></svg>';
const PREV_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="19 20 9 12 19 4"></polygon><rect x="5" y="4" width="2" height="16"></rect></svg>';
const NEXT_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="5 4 15 12 5 20"></polygon><rect x="17" y="4" width="2" height="16"></rect></svg>';

let barInitialized = false;
let closeAnimTimer = null;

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
        <button type="button" id="global-story-mp3-open" class="audio-player__info story-mp3-bar__info-btn" aria-label="${isAr ? 'فتح قصة النبي' : 'Open prophet story'}">
          <span id="global-story-mp3-title" class="ap-ayah-number"></span>
          <span id="global-story-mp3-sub" class="ap-reciter-name"></span>
        </button>
        <div class="audio-player__controls" dir="ltr">
          <button type="button" id="global-story-mp3-prev" class="ap-btn" aria-label="${isAr ? 'السابق' : 'Previous'}">
            ${PREV_SVG}
          </button>
          <button type="button" id="global-story-mp3-play" class="ap-btn ap-btn--main" aria-label="${isAr ? 'تشغيل / إيقاف' : 'Play / Pause'}">
            ${PAUSE_SVG}
          </button>
          <button type="button" id="global-story-mp3-next" class="ap-btn" aria-label="${isAr ? 'التالي' : 'Next'}">
            ${NEXT_SVG}
          </button>
        </div>
        <div class="audio-player__meta-actions">
          <button type="button" id="global-story-mp3-speed" class="ap-speed-badge story-mp3-speed-btn" dir="ltr" aria-label="${isAr ? 'السرعة' : 'Speed'}">1×</button>
          <button type="button" id="global-story-mp3-stop" class="player-corner-close" aria-label="${isAr ? 'إغلاق' : 'Close'}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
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
    if (st.isActive) {
      if (closeAnimTimer) {
        clearTimeout(closeAnimTimer);
        closeAnimTimer = null;
      }
      bar.classList.remove('is-closing');
    }
    bar.classList.toggle('hidden', !st.isActive);
    if (!st.isActive || !st.episode) return;

    const titleEl = bar.querySelector('#global-story-mp3-title');
    const subEl = bar.querySelector('#global-story-mp3-sub');
    const playEl = bar.querySelector('#global-story-mp3-play');
    const prevEl = bar.querySelector('#global-story-mp3-prev');
    const nextEl = bar.querySelector('#global-story-mp3-next');
    const speedEl = bar.querySelector('#global-story-mp3-speed');
    const curEl = bar.querySelector('#global-story-mp3-cur');
    const durEl = bar.querySelector('#global-story-mp3-dur');
    const rangeEl = bar.querySelector('#global-story-mp3-range');

    if (titleEl) titleEl.textContent = st.episode.title;
    if (subEl) {
      const sheikhLbl = st.episode.sheikh === 'طارق السويدان'
        ? (isAr ? 'د. طارق السويدان' : 'Dr. Tareq Al-Suwaidan')
        : (st.episode.sheikh === 'نبيل العوضي'
          ? (isAr ? 'الشيخ نبيل العوضي' : 'Sheikh Nabil Al-Awadi')
          : st.episode.sheikh);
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
      const prophetId = st.sourceProphetId || getProphetIdForEpisode(st.episode);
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
    bar.querySelector('#global-story-mp3-stop')?.addEventListener('click', () => {
      try { navigator.vibrate?.(18); } catch {}
      if (closeAnimTimer) clearTimeout(closeAnimTimer);
      bar.classList.add('is-closing');
      closeAnimTimer = setTimeout(() => {
        closeAnimTimer = null;
        bar.classList.remove('is-closing');
        storyAudioPlayer.stop();
      }, 140);
    });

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

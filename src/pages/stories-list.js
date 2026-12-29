/**
 * دين (Deen) — قصص الأنبياء (٢٥ نبياً + ٤٨ حلقة صوتية بصوت المشايخ)
 * Borderless iOS editorial layout with Reading (Adult/Kids) & Sheikh MP3 Audio tabs.
 */

import { getLang } from '../i18n/index.js';
import {
  PROPHETS_INDEX,
  loadProphetsAudio,
  storyAudioPlayer,
  formatAudioClock,
} from '../api/stories.js';
import { getReadStories, getLastReadStory } from '../utils/storage.js';
import { normalizeArabicWords } from '../utils/arabic.js';
import { formatNum, escapeHtml } from '../utils/helpers.js';

let activeMode = 'read'; // 'read' | 'audio'
let activeFilter = 'all'; // 'all' | 'ulul_azm' | 'unread'
let activeSheikh = 'all'; // 'all' | 'نبيل العوضي' | 'طارق السويدان'
let allAudioEpisodes = [];
let unsubAudio = null;

const PLAY_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20"/></svg>';
const PAUSE_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';
const HEADPHONE_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>';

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

      return `
        <a href="#/stories/${p.id}" class="story-row${isRead ? ' is-read' : ''}" data-story-id="${p.id}">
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
          <span class="story-row__arrow" aria-hidden="true">
            <svg class="icon-back-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
          </span>
        </a>
      `;
    })
    .join('');
}

function getFilteredAudio(query = '') {
  const qNorm = normalizeArabicWords(query || '').trim().toLowerCase();
  return allAudioEpisodes.filter((ep) => {
    if (activeSheikh !== 'all' && ep.sheikh !== activeSheikh) return false;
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
    return `<p class="empty-state">${isAr ? 'لا توجد حلقات مطابقة' : 'No matching episodes'}</p>`;
  }

  const st = storyAudioPlayer.getState();
  const activeId = st.isActive && st.episode ? st.episode.id : -1;

  return filtered
    .map((ep, idx) => {
      const isActive = ep.id === activeId;
      const isPlaying = isActive && st.isPlaying;
      const sheikhLbl = ep.sheikh === 'طارق السويدان' ? 'د. طارق السويدان' : `الشيخ ${ep.sheikh}`;
      const numStr = isAr ? formatNum(idx + 1) : String(idx + 1).padStart(2, '0');
      return `
        <button type="button" class="story-audio-row${isActive ? ' is-playing' : ''}" data-ep-id="${ep.id}" data-ep-idx="${idx}">
          <span class="story-row__idx">${numStr}</span>
          <div class="story-row__body">
            <div class="story-row__title-line">
              <span class="story-row__name">${escapeHtml(ep.title)}</span>
            </div>
            <span class="story-row__sub">${escapeHtml(sheikhLbl)}</span>
          </div>
          <span class="story-audio-row__btn" aria-hidden="true">
            ${isPlaying ? PAUSE_SVG : PLAY_SVG}
          </span>
        </button>
      `;
    })
    .join('');
}

function renderMp3BarMarkup(isAr) {
  const dir = isAr ? 'rtl' : 'ltr';
  return `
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
  `;
}

export function render(container) {
  if (unsubAudio) {
    unsubAudio();
    unsubAudio = null;
  }

  const isAr = getLang() === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const readCount = getReadStories().length;
  const totalCount = PROPHETS_INDEX.length;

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
        </div>
        <div class="stories-list" id="stories-audio-list">${buildAudioRowsHtml(isAr)}</div>
      </div>

      ${renderMp3BarMarkup(isAr)}
    </div>
  `;

  const listEl = document.getElementById('stories-list');
  const audioListEl = document.getElementById('stories-audio-list');
  const searchEl = document.getElementById('stories-search');
  const readPane = document.getElementById('stories-read-pane');
  const audioPane = document.getElementById('stories-audio-pane');
  const contSlot = document.getElementById('stories-continue-slot');

  const refreshActiveList = () => {
    const curAr = getLang() === 'ar';
    const q = searchEl?.value || '';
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

  audioListEl?.addEventListener('click', (e) => {
    const row = e.target.closest('.story-audio-row[data-ep-idx]');
    if (!row) return;
    const idx = parseInt(row.dataset.epIdx, 10) || 0;
    const list = getFilteredAudio(searchEl?.value || '');
    storyAudioPlayer.playList(list, idx);
  });

  // Bind floating MP3 bar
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

  const syncMp3UI = (st) => {
    if (!mp3Bar) return;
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
  };

  unsubAudio = storyAudioPlayer.subscribe(syncMp3UI);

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
  const listEl = container.querySelector('#stories-list');
  const searchEl = container.querySelector('#stories-search');
  if (activeMode === 'read' && listEl) {
    listEl.innerHTML = buildRowsHtml(isAr, searchEl?.value || '');
  }
}

/**
 * دين — Home Page (Full-Screen Luxury Clock + Next Prayer)
 * - Full-page seamless theme (no separate inner card box)
 * - Tap the clock to swipe through tall-card themes (including Kraft Paper & Digital Clock)
 */

import { t, getLang } from '../i18n/index.js';
import { setTheme } from '../components/theme-toggle.js';
import {
  getPrayerTimes,
  getPrayerTimesByCity,
  getNextPrayer,
  getUserLocation,
  getLastKnownLocation,
  getInstantCachedPrayerData,
  getSavedLocationLabel,
} from '../api/prayer.js';
import {
  formatCountdown,
  formatNum,
  pad,
  formatPrayerTimeDisplay,
  getTimeDiff,
  escapeHtml,
} from '../utils/helpers.js';
import { computeOfflineDateMeta } from '../utils/prayer-calc.js';

const CLOCK_STYLE_KEY = 'deen_home_clock_style';

const CLOCK_STYLES = [
  { id: 'kohl_gold', nameAr: 'كحل ودهبي', nameEn: 'Kohl Noir' },
  { id: 'kraft_paper', nameAr: 'ورق كرافت', nameEn: 'Kraft Paper' },
  { id: 'digital_minimal', nameAr: 'ساعة ديجيتال', nameEn: 'Digital Atelier' },
  { id: 'roman_atelier', nameAr: 'أرقام رومانية', nameEn: 'Roman Ivory' },
  { id: 'sunburst_emerald', nameAr: 'برونزي ملكي', nameEn: 'Obsidian Bronze' },
  { id: 'celestial_rings', nameAr: 'سماوي فلكي', nameEn: 'Celestial Night' },
];

const ROMAN_NUMERALS = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];

let countdownInterval = null;
let clockRafId = null;
let isMounted = false;
let isTabActive = false;
let activeTimings = null;
let currentClockStyle = loadSavedClockStyle();
let lastPrayerSnapshot = { name: '--', time: '--:--', h: '00', m: '00', s: '00' };
let locationUpdateHandler = null;
let clockStyleSyncHandler = null;
let carouselPrewarmTimer = null;

const PRAYER_KEYS = {
  Fajr: 'prayer_fajr',
  Sunrise: 'prayer_sunrise',
  Dhuhr: 'prayer_dhuhr',
  Asr: 'prayer_asr',
  Maghrib: 'prayer_maghrib',
  Isha: 'prayer_isha',
};

function getPrayerDisplayKey(prayerName, isTomorrow = false) {
  if (prayerName === 'Dhuhr') {
    const d = new Date();
    if (isTomorrow) d.setDate(d.getDate() + 1);
    if (d.getDay() === 5) return 'prayer_jummah';
  }
  return PRAYER_KEYS[prayerName] || prayerName;
}

function loadSavedClockStyle() {
  try {
    const saved = localStorage.getItem(CLOCK_STYLE_KEY);
    if (saved && CLOCK_STYLES.some((s) => s.id === saved)) return saved;
  } catch {
    // Ignore storage errors
  }
  return 'celestial_rings';
}

let widgetClockSyncTimer = null;
function syncClockStyleToNativeWidget(styleId) {
  if (widgetClockSyncTimer) clearTimeout(widgetClockSyncTimer);
  // Defer native widget bitmap redraw off the tap/close frame so clock selection is 0ms instant!
  widgetClockSyncTimer = setTimeout(() => {
    widgetClockSyncTimer = null;
    try {
      window.Capacitor?.Plugins?.Tasbeeh?.setWidgetClockStyle?.({ styleId }).catch?.(() => {});
    } catch {
      // Ignore on web
    }
  }, 320);
}

function saveClockStyle(styleId) {
  currentClockStyle = styleId;
  try {
    localStorage.setItem(CLOCK_STYLE_KEY, styleId);
  } catch {
    // Ignore storage errors
  }
  syncClockStyleToNativeWidget(styleId);
}

function isLightHomeTheme(styleId) {
  return styleId === 'roman_atelier' || styleId === 'kraft_paper';
}

function swapMainClockStyle(styleId) {
  const pageRoot = document.getElementById('home-page-root');
  if (pageRoot) {
    pageRoot.className = `page page--home page--home-minimal home-theme--${styleId}`;
  }
  const slot = document.getElementById('home-clock-slot');
  if (slot) {
    slot.innerHTML = buildClockSvg(styleId, 'main', null);
    return;
  }
  const stage = document.getElementById('home-clock-stage');
  if (stage) {
    stage.innerHTML = buildStageInner(styleId, 'main', null);
    initClockPickerEvents();
  }
}

function applyBodyTheme(styleId) {
  document.body.setAttribute('data-home-theme', styleId);
  // Keep global light/dark mode + Android status/nav bar icons 100% synced with the active clock theme!
  setTheme(isLightHomeTheme(styleId) ? 'light' : 'dark');
}

function getThemeTokens(styleId) {
  switch (styleId) {
    case 'kraft_paper':
      return {
        dialCenter: '#D9BE94',
        dialMid: '#C7A678',
        dialEdge: '#B08D5E',
        bezelStart: 'rgba(62, 42, 24, 0.45)',
        bezelMid: 'rgba(62, 42, 24, 0.14)',
        bezelEnd: 'rgba(62, 42, 24, 0.42)',
        rim: 'rgba(48, 32, 18, 0.25)',
        ring: 'rgba(48, 32, 18, 0.16)',
        handPrimary: '#24180E',
        handSecond: '#8B3A14',
        tickMajor: '#2C1E12',
        tickMinor: '#4A3522',
        textSub: '#3A2818',
      };
    case 'roman_atelier':
      return {
        dialCenter: '#FCF9F2',
        dialMid: '#F3EDE0',
        dialEdge: '#E5DCC9',
        bezelStart: 'rgba(154, 116, 43, 0.55)',
        bezelMid: 'rgba(154, 116, 43, 0.16)',
        bezelEnd: 'rgba(154, 116, 43, 0.48)',
        rim: 'rgba(40, 32, 20, 0.14)',
        ring: 'rgba(154, 116, 43, 0.18)',
        handPrimary: '#1D1B17',
        handSecond: '#9A742B',
        tickMajor: '#8A6B29',
        tickMinor: '#5C574E',
        textSub: '#2A261F',
      };
    case 'sunburst_emerald':
      return {
        dialCenter: '#2B2016',
        dialMid: '#1C140E',
        dialEdge: '#0E0A07',
        bezelStart: 'rgba(226, 201, 146, 0.60)',
        bezelMid: 'rgba(200, 170, 110, 0.18)',
        bezelEnd: 'rgba(226, 201, 146, 0.45)',
        rim: 'rgba(255, 255, 255, 0.10)',
        ring: 'rgba(226, 201, 146, 0.16)',
        handPrimary: '#F3EFE8',
        handSecond: '#E2C992',
        tickMajor: '#E2C992',
        tickMinor: '#A89782',
        textSub: '#C8AA6E',
      };
    case 'celestial_rings':
      return {
        dialCenter: '#151B2B',
        dialMid: '#0D121E',
        dialEdge: '#070A12',
        bezelStart: 'rgba(226, 201, 146, 0.50)',
        bezelMid: 'rgba(140, 165, 220, 0.16)',
        bezelEnd: 'rgba(226, 201, 146, 0.42)',
        rim: 'rgba(255, 255, 255, 0.10)',
        ring: 'rgba(226, 201, 146, 0.16)',
        handPrimary: '#F0F3FA',
        handSecond: '#E2C992',
        tickMajor: '#E2C992',
        tickMinor: '#8E9BB8',
        textSub: '#C8AA6E',
      };
    case 'digital_minimal':
    case 'kohl_gold':
    default:
      return {
        dialCenter: '#1C1E24',
        dialMid: '#13151A',
        dialEdge: '#0B0C0F',
        bezelStart: 'rgba(226, 201, 146, 0.58)',
        bezelMid: 'rgba(200, 170, 110, 0.16)',
        bezelEnd: 'rgba(226, 201, 146, 0.44)',
        rim: 'rgba(255, 255, 255, 0.11)',
        ring: 'rgba(200, 170, 110, 0.14)',
        handPrimary: '#F3F2EE',
        handSecond: '#E2C992',
        tickMajor: '#E2C992',
        tickMinor: '#98989F',
        textSub: '#C8AA6E',
      };
  }
}

const CLOCK_DAYS_EN = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const CLOCK_DAYS_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const CLOCK_MONTHS_EN = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const CLOCK_MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const DIGITAL_ARC_CIRC = 2 * Math.PI * 112;

function formatDigitalClockParts(date) {
  const isAr = getLang() === 'ar';
  const h24 = date.getHours();
  const h12 = h24 % 12 || 12;
  const m = pad(date.getMinutes());
  const s = pad(date.getSeconds());
  const ampm = isAr ? (h24 >= 12 ? 'م' : 'ص') : (h24 >= 12 ? 'PM' : 'AM');
  const dayName = isAr ? CLOCK_DAYS_AR[date.getDay()] : CLOCK_DAYS_EN[date.getDay()];
  const monthName = isAr ? CLOCK_MONTHS_AR[date.getMonth()] : CLOCK_MONTHS_EN[date.getMonth()];
  const dayNum = isAr ? formatNum(date.getDate()) : date.getDate();
  const dateLine = `${dayName} · ${monthName} ${dayNum}`;
  return {
    hm: isAr ? formatNum(`${pad(h12)}:${m}`) : `${pad(h12)}:${m}`,
    sec: isAr ? formatNum(s) : s,
    ampm,
    dateLine,
  };
}

function buildTicksForStyle(styleId, tk, isPreview = false) {
  if (styleId === 'kraft_paper') {
    const parts = [];
    const step = isPreview ? 5 : 1;
    for (let i = 0; i < 60; i += step) {
      const a = i * 6;
      const isHour = i % 5 === 0;
      const isCard = i % 15 === 0;
      parts.push(
        `<line x1="130" y1="17" x2="130" y2="${isCard ? 30 : isHour ? 25 : 21}" transform="rotate(${a} 130 130)" stroke="${isCard ? tk.tickMajor : tk.tickMinor}" stroke-width="${isCard ? 2.2 : isHour ? 1.4 : 0.8}" stroke-linecap="round" opacity="${isHour ? 0.9 : 0.42}" />`
      );
    }
    for (let h = 0; h < 12; h++) {
      const rad = ((h * 30 - 90) * Math.PI) / 180;
      const x = 130 + 91 * Math.cos(rad);
      const y = 130 + 91 * Math.sin(rad) + 4.5;
      parts.push(
        `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" fill="${tk.tickMajor}" font-family="'Amiri', Georgia, serif" font-size="12.5" font-weight="700" opacity="0.88">${ROMAN_NUMERALS[h]}</text>`
      );
    }
    return parts.join('');
  }

  if (styleId === 'roman_atelier') {
    const parts = [];
    const step = isPreview ? 5 : 1;
    for (let i = 0; i < 60; i += step) {
      const a = i * 6;
      const isHour = i % 5 === 0;
      parts.push(
        `<line x1="130" y1="18" x2="130" y2="${isHour ? 24 : 21}" transform="rotate(${a} 130 130)" stroke="${tk.tickMajor}" stroke-width="${isHour ? 1.3 : 0.7}" opacity="${isHour ? 0.85 : 0.35}" />`
      );
    }
    for (let h = 0; h < 12; h++) {
      const rad = ((h * 30 - 90) * Math.PI) / 180;
      const x = 130 + 91 * Math.cos(rad);
      const y = 130 + 91 * Math.sin(rad) + 4.5;
      parts.push(
        `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" fill="${tk.handPrimary}" font-family="'Amiri', Georgia, serif" font-size="13" font-weight="700" opacity="0.92">${ROMAN_NUMERALS[h]}</text>`
      );
    }
    return parts.join('');
  }

  if (styleId === 'celestial_rings') {
    const parts = [];
    parts.push(`<circle cx="130" cy="130" r="96" fill="none" stroke="rgba(226, 201, 146, 0.18)" stroke-width="0.7" stroke-dasharray="2 4" />`);
    parts.push(`<circle cx="130" cy="130" r="64" fill="none" stroke="rgba(226, 201, 146, 0.14)" stroke-width="0.7" />`);
    for (let h = 0; h < 12; h++) {
      const rad = ((h * 30 - 90) * Math.PI) / 180;
      const x = 130 + 104 * Math.cos(rad);
      const y = 130 + 104 * Math.sin(rad);
      const isCardinal = h % 3 === 0;
      parts.push(
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${isCardinal ? 2.8 : 1.5}" fill="${tk.tickMajor}" opacity="${isCardinal ? 0.95 : 0.65}" />`
      );
    }
    return parts.join('');
  }

  // kohl_gold & sunburst_emerald
  const ticks = [];
  const step = isPreview ? 5 : 1;
  for (let i = 0; i < 60; i += step) {
    const angle = i * 6;
    const isHour = i % 5 === 0;
    const isCardinal = i % 15 === 0;
    if (isCardinal) {
      ticks.push(
        `<line x1="130" y1="16" x2="130" y2="30" transform="rotate(${angle} 130 130)" stroke="${tk.tickMajor}" stroke-width="2.2" stroke-linecap="round" />`
      );
    } else if (isHour) {
      ticks.push(
        `<line x1="130" y1="17" x2="130" y2="27" transform="rotate(${angle} 130 130)" stroke="${tk.tickMajor}" stroke-width="1.4" stroke-linecap="round" opacity="0.82" />`
      );
    } else {
      ticks.push(
        `<line x1="130" y1="18" x2="130" y2="22" transform="rotate(${angle} 130 130)" stroke="${tk.tickMinor}" stroke-width="0.9" stroke-linecap="round" opacity="0.35" />`
      );
    }
  }
  return ticks.join('');
}

function buildClockSvg(styleId, idPrefix, staticAngles) {
  const tk = getThemeTokens(styleId);
  const uid = `${idPrefix}-${styleId}`;
  const isPreview = Boolean(staticAngles);

  if (styleId === 'digital_minimal') {
    const now = new Date();
    const d = formatDigitalClockParts(now);
    const secPct = (now.getSeconds() + now.getMilliseconds() / 1000) / 60;
    const circ = 2 * Math.PI * 112;
    const dashOffset = (circ * (1 - secPct)).toFixed(2);
    const isMain = !staticAngles;

    return `
      <svg class="luxury-clock-svg" viewBox="0 0 260 260" xmlns="http://www.w3.org/2000/svg">
        <circle cx="130" cy="130" r="122" fill="${tk.dialMid}" stroke="${tk.rim}" stroke-width="1" />
        <circle cx="130" cy="130" r="112" fill="none" stroke="rgba(226, 201, 146, 0.14)" stroke-width="2" />
        <circle ${isMain ? 'id="clock-digital-arc"' : ''} cx="130" cy="130" r="112" fill="none" stroke="#E2C992" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${dashOffset}" transform="rotate(-90 130 130)" />

        <text ${isMain ? 'id="clock-digital-date"' : ''} x="130" y="88" text-anchor="middle" fill="#98989F" font-size="11" font-weight="600" letter-spacing="2">${d.dateLine}</text>
        <text ${isMain ? 'id="clock-digital-hm"' : ''} x="130" y="144" text-anchor="middle" fill="#F3F2EE" font-size="48" font-weight="700" letter-spacing="1.5" style="font-variant-numeric: tabular-nums;">${d.hm}</text>
        <text ${isMain ? 'id="clock-digital-sub"' : ''} x="130" y="176" text-anchor="middle" fill="#E2C992" font-size="14" font-weight="700" letter-spacing="2.5">${d.sec} · ${d.ampm}</text>
      </svg>
    `;
  }

  const isCelestial = styleId === 'celestial_rings';
  const hrRot = staticAngles ? staticAngles.hr : 0;
  const minRot = staticAngles ? staticAngles.min : 0;
  const secRot = staticAngles ? staticAngles.sec : 0;

  const hourHandSvg = `<polygon points="127.6,138 128.4,74 130,68 131.6,74 132.4,138" fill="${tk.handPrimary}" />`;
  const minHandSvg = `<polygon points="128.2,140 128.9,44 130,38 131.1,44 131.8,140" fill="${tk.handPrimary}" />`;
  const secHandSvg = isCelestial
    ? `<line x1="130" y1="152" x2="130" y2="33" stroke="${tk.handSecond}" stroke-width="1.35" stroke-linecap="round" />
       <circle cx="130" cy="48" r="3.2" fill="${tk.handSecond}" />`
    : `<line x1="130" y1="152" x2="130" y2="33" stroke="${tk.handSecond}" stroke-width="1.35" stroke-linecap="round" />
       <circle cx="130" cy="146" r="2.2" fill="${tk.handSecond}" />`;

  return `
    <svg class="luxury-clock-svg" viewBox="0 0 260 260" xmlns="http://www.w3.org/2000/svg">
      ${isPreview ? '' : `<defs>
        <radialGradient id="dial-${uid}" cx="50%" cy="38%" r="65%">
          <stop offset="0%" stop-color="${tk.dialCenter}" />
          <stop offset="72%" stop-color="${tk.dialMid}" />
          <stop offset="100%" stop-color="${tk.dialEdge}" />
        </radialGradient>
        <linearGradient id="bezel-${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${tk.bezelStart}" />
          <stop offset="50%" stop-color="${tk.bezelMid}" />
          <stop offset="100%" stop-color="${tk.bezelEnd}" />
        </linearGradient>
      </defs>`}

      <circle cx="130" cy="130" r="124" fill="none" stroke="${isPreview ? tk.bezelStart : `url(#bezel-${uid})`}" stroke-width="1.25" />
      <circle cx="130" cy="130" r="118" fill="${isPreview ? tk.dialMid : `url(#dial-${uid})`}" stroke="${tk.rim}" stroke-width="0.9" />
      <circle cx="130" cy="130" r="80" fill="none" stroke="${tk.ring}" stroke-width="0.75" />

      <g>${buildTicksForStyle(styleId, tk, isPreview)}</g>

      <polygon points="130,61 132.4,64.5 130,68 127.6,64.5" fill="${tk.textSub}" opacity="0.72" />
      <text x="130" y="77" text-anchor="middle" fill="${tk.textSub}" font-size="7.2" font-weight="700" letter-spacing="2.4" opacity="0.72">ATELIER</text>

      <g>
        <g ${staticAngles ? '' : 'id="clock-hand-hour"'} transform="rotate(${hrRot} 130 130)">
          ${hourHandSvg}
        </g>
        <g ${staticAngles ? '' : 'id="clock-hand-minute"'} transform="rotate(${minRot} 130 130)">
          ${minHandSvg}
        </g>
        <g ${staticAngles ? '' : 'id="clock-hand-second"'} transform="rotate(${secRot} 130 130)">
          ${secHandSvg}
        </g>
      </g>

      <circle cx="130" cy="130" r="5.2" fill="${tk.handSecond}" />
      <circle cx="130" cy="130" r="2.1" fill="${tk.dialEdge}" />
    </svg>
  `;
}

let cachedDateLineKey = '';
let cachedDateLineVal = null;

function getTodayDatesLine(lang) {
  const now = new Date();
  const key = `${lang}:${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  if (cachedDateLineKey === key && cachedDateLineVal) {
    return cachedDateLineVal;
  }
  const isAr = lang === 'ar';
  let hijri = '';
  let greg = '';
  try {
    const meta = computeOfflineDateMeta(now);
    const h = meta.hijri;
    hijri = isAr
      ? `${formatNum(h.day)} ${h.month.ar} ${formatNum(h.year)} هـ`
      : `${h.day} ${h.month.en} ${h.year} AH`;
  } catch {
    hijri = '';
  }
  try {
    greg = new Intl.DateTimeFormat(isAr ? 'ar-EG' : 'en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(now);
  } catch {
    greg = now.toDateString();
  }
  cachedDateLineKey = key;
  cachedDateLineVal = { hijri, greg };
  return cachedDateLineVal;
}

function getHomeLocationText() {
  const lang = getLang();
  return getSavedLocationLabel(lang) || (lang === 'ar' ? 'القاهرة' : 'Cairo');
}

function updateHomeLocationUI() {
  const el = document.getElementById('home-location-text');
  if (el) el.textContent = getHomeLocationText();
}

const LOCATION_PIN_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`;

function buildStageInner(styleId, idPrefix, staticAngles) {
  const isMain = !staticAngles;
  const isAr = getLang() === 'ar';
  const { hijri, greg } = getTodayDatesLine(getLang());
  const locText = getHomeLocationText();
  const safeLoc = escapeHtml(locText);
  const locMarkup = isMain
    ? `<a href="#/prayer" class="home-clock-location">${LOCATION_PIN_SVG}<span id="home-location-text">${safeLoc}</span></a>`
    : `<div class="home-clock-location">${LOCATION_PIN_SVG}<span>${safeLoc}</span></div>`;
  return `
    <div class="home-clock-dates">
      ${locMarkup}
      <div class="home-clock-dates__row">
        ${hijri ? `<span class="home-clock-dates__hijri" ${isMain ? 'id="home-hijri-date"' : ''}>${hijri}</span>` : ''}
        ${hijri && greg ? `<span class="home-clock-dates__sep">•</span>` : ''}
        <span class="home-clock-dates__greg" ${isMain ? 'id="home-greg-date"' : ''}>${greg}</span>
      </div>
    </div>
    <div class="tall-clock-card__clock">
      ${
        isMain
          ? `<button type="button" class="luxury-clock-wrap" id="home-clock-btn" aria-label="${isAr ? 'اختيار شكل الساعة' : 'Choose clock style'}">
               <div class="luxury-clock-slot" id="home-clock-slot">${buildClockSvg(styleId, idPrefix, null)}</div>
             </button>`
          : `<div class="luxury-clock-wrap luxury-clock-wrap--preview">
               ${buildClockSvg(styleId, idPrefix, staticAngles)}
             </div>`
      }
    </div>
    ${
      isMain
        ? `<a href="#/prayer" class="home-clock-prayer">
             <div class="home-clock-prayer__meta">
               <span>${t('home_next_prayer')}</span>
               <span class="home-clock-prayer__dot">•</span>
               <span class="home-clock-prayer__time" id="next-prayer-time">${lastPrayerSnapshot.time}</span>
             </div>
             <div class="home-clock-prayer__hero-row">
               <div class="home-clock-prayer__name" id="next-prayer-name">${lastPrayerSnapshot.name}</div>
               <span class="home-clock-prayer__vsep" aria-hidden="true"></span>
               <div class="home-clock-prayer__timer" id="countdown-timer" dir="ltr">
                 <span id="cd-hours">${lastPrayerSnapshot.h}</span><span class="home-clock-prayer__colon">:</span><span id="cd-minutes">${lastPrayerSnapshot.m}</span><span class="home-clock-prayer__colon">:</span><span id="cd-seconds">${lastPrayerSnapshot.s}</span>
               </div>
             </div>
           </a>`
        : `<div class="home-clock-prayer">
             <div class="home-clock-prayer__meta">
               <span>${t('home_next_prayer')}</span>
               <span class="home-clock-prayer__dot">•</span>
               <span class="home-clock-prayer__time">${lastPrayerSnapshot.time}</span>
             </div>
             <div class="home-clock-prayer__hero-row">
               <div class="home-clock-prayer__name">${lastPrayerSnapshot.name}</div>
               <span class="home-clock-prayer__vsep" aria-hidden="true"></span>
               <div class="home-clock-prayer__timer" dir="ltr">
                 <span>${lastPrayerSnapshot.h}</span><span class="home-clock-prayer__colon">:</span><span>${lastPrayerSnapshot.m}</span><span class="home-clock-prayer__colon">:</span><span>${lastPrayerSnapshot.s}</span>
               </div>
             </div>
           </div>`
    }
  `;
}

export function render(container) {
  cleanup();
  isMounted = true;
  isTabActive = false;

  const instant = getInstantCachedPrayerData();
  if (instant?.data?.timings) {
    activeTimings = instant.data.timings;
    const next = getNextPrayer(activeTimings);
    lastPrayerSnapshot.name = t(getPrayerDisplayKey(next.name, next.tomorrow));
    lastPrayerSnapshot.time = formatPrayerTimeDisplay(next.time);
    const diff = getTimeDiff(next.time);
    const { hours, minutes, seconds } = formatCountdown(diff);
    lastPrayerSnapshot.h = pad(hours);
    lastPrayerSnapshot.m = pad(minutes);
    lastPrayerSnapshot.s = pad(seconds);
  }

  container.innerHTML = `
    <div class="page page--home page--home-minimal home-theme--${currentClockStyle} fade-in" id="home-page-root">
      <div class="home-clock-stage" id="home-clock-stage">
        ${buildStageInner(currentClockStyle, 'main', null)}
      </div>

      <!-- Full Tall-Card Horizontal Swipe Picker (Zero-Lag GPU 120fps, No X Button!) -->
      <div class="clock-picker-backdrop hidden" id="clock-picker-backdrop">
        <div class="clock-picker-modal" id="clock-picker-modal">
          <div class="clock-picker-topbar">
            <span class="clock-picker-title">${getLang() === 'ar' ? 'اختر تصميم الساعة' : 'Choose Clock Design'}</span>
          </div>
          <div class="clock-picker-carousel" id="clock-picker-carousel"></div>
        </div>
      </div>
    </div>
  `;

  initClockPickerEvents();
  locationUpdateHandler = (e) => {
    if (!isMounted) return;
    updateHomeLocationUI();
    const timings = e?.detail?.prayerData?.timings;
    if (timings) {
      activeTimings = timings;
      if (isTabActive) applyCurrentNextPrayer();
    }
  };
  window.addEventListener('deen-location-updated', locationUpdateHandler);
  clockStyleSyncHandler = (e) => {
    if (!isMounted) return;
    const nextId = e?.detail?.styleId;
    if (!nextId || nextId === currentClockStyle) return;
    currentClockStyle = nextId;
    swapMainClockStyle(currentClockStyle);
  };
  window.addEventListener('deen-clock-style-changed', clockStyleSyncHandler);
  loadPrayerData();
}

let lastHomeDateKey = '';

function refreshHomeDatesIfNeeded() {
  const now = new Date();
  const key = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  if (key === lastHomeDateKey) return false;
  lastHomeDateKey = key;
  const { hijri, greg } = getTodayDatesLine(getLang());
  const hijriEl = document.getElementById('home-hijri-date');
  const gregEl = document.getElementById('home-greg-date');
  if (hijriEl && hijri) hijriEl.textContent = hijri;
  if (gregEl && greg) gregEl.textContent = greg;
  return true;
}

export function activate() {
  if (!isMounted) return;
  isTabActive = true;
  document.body.classList.add('home-no-scroll');
  const savedStyle = loadSavedClockStyle();
  if (savedStyle !== currentClockStyle) {
    currentClockStyle = savedStyle;
    swapMainClockStyle(currentClockStyle);
  }
  applyBodyTheme(currentClockStyle);
  updateHomeLocationUI();
  const dayChanged = refreshHomeDatesIfNeeded();
  startClock();
  if (dayChanged) {
    loadPrayerData();
  } else if (activeTimings) {
    applyCurrentNextPrayer();
  }
}

export function deactivate() {
  isTabActive = false;
  document.body.classList.remove('home-no-scroll');
  if (typeof window.__deenCloseClockPicker === 'function') {
    window.__deenCloseClockPicker();
  }
  if (clockRafId) {
    cancelAnimationFrame(clockRafId);
    clockRafId = null;
  }
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
  if (rolloverTimer) {
    clearTimeout(rolloverTimer);
    rolloverTimer = null;
  }
  if (carouselPrewarmTimer) {
    clearTimeout(carouselPrewarmTimer);
    carouselPrewarmTimer = null;
  }
}

function initClockPickerEvents() {
  const pageRoot = document.getElementById('home-page-root');
  if (pageRoot) {
    pageRoot.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  const stage = document.getElementById('home-clock-stage');
  const backdrop = document.getElementById('clock-picker-backdrop');
  if (backdrop && backdrop.parentElement !== document.body) {
    document.body.appendChild(backdrop);
  }
  const carousel = document.getElementById('clock-picker-carousel');
  let carouselBuiltLang = null;
  let pickerOpenedAt = 0;

  const bindMainClockTap = () => {
    const clockBtn = document.getElementById('home-clock-btn');
    if (clockBtn && backdrop && carousel) {
      const openPicker = (e) => {
        if (e.type === 'pointerdown' && e.button !== 0 && e.pointerType === 'mouse') return;
        e.preventDefault();
        e.stopPropagation();
        pickerOpenedAt = performance.now();
        // Pause hidden main clock rAF while picker is open so swiping is pure 120fps!
        if (clockRafId) {
          cancelAnimationFrame(clockRafId);
          clockRafId = null;
        }
        const curLang = getLang();
        if (carouselBuiltLang !== curLang || !carousel.children.length) {
          renderTallCardCarousel(carousel);
          carouselBuiltLang = curLang;
        } else {
          const { hijri, greg } = getTodayDatesLine(curLang);
          const locText = getHomeLocationText();
          carousel.querySelectorAll('.tall-card-slide').forEach((s) => {
            s.classList.toggle('is-selected', s.dataset.styleId === currentClockStyle);
            const locSpan = s.querySelector('.home-clock-location span');
            if (locSpan) locSpan.textContent = locText;
            const hijriSpan = s.querySelector('.home-clock-dates__hijri');
            if (hijriSpan && hijri) hijriSpan.textContent = hijri;
            const gregSpan = s.querySelector('.home-clock-dates__greg');
            if (gregSpan && greg) gregSpan.textContent = greg;
          });
        }
        backdrop.classList.remove('hidden');
        backdrop.classList.add('is-open');
        const activeSlide = carousel.querySelector(`.tall-card-slide[data-style-id="${currentClockStyle}"]`);
        if (activeSlide) {
          activeSlide.scrollIntoView({ behavior: 'instant', inline: 'center', block: 'nearest' });
        }
      };
      clockBtn.addEventListener('pointerdown', openPicker);
      clockBtn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') openPicker(e);
      });
    }
  };

  bindMainClockTap();

  if (carousel && !carousel.children.length) {
    if (carouselPrewarmTimer) clearTimeout(carouselPrewarmTimer);
    carouselPrewarmTimer = setTimeout(() => {
      carouselPrewarmTimer = null;
      if (!isMounted || !carousel.isConnected) return;
      const curLang = getLang();
      if (carouselBuiltLang !== curLang || !carousel.children.length) {
        renderTallCardCarousel(carousel);
        carouselBuiltLang = curLang;
      }
    }, 260);
  }

  const closePicker = () => {
    if (!backdrop) return;
    backdrop.classList.remove('is-open');
    backdrop.classList.add('hidden');
    document.body.classList.remove('modal-open');
    if (isMounted && !clockRafId) {
      startClock();
    }
  };
  window.__deenCloseClockPicker = closePicker;

  if (backdrop) {
    backdrop.addEventListener('pointerdown', (e) => {
      if (performance.now() - pickerOpenedAt < 100) return;
      if (e.target === backdrop || e.target.closest('.clock-picker-topbar')) {
        e.preventDefault();
        closePicker();
      }
    });
  }

  if (carousel) {
    let downX = 0;
    let downY = 0;
    let moved = false;
    let startedInCarousel = false;
    let lastScrollAt = 0;

    carousel.addEventListener('scroll', () => {
      lastScrollAt = performance.now();
      moved = true;
    }, { passive: true });

    carousel.addEventListener('pointerdown', (e) => {
      if (performance.now() - pickerOpenedAt < 100) {
        startedInCarousel = false;
        return;
      }
      downX = e.clientX;
      downY = e.clientY;
      moved = false;
      startedInCarousel = true;
    }, { passive: true });

    carousel.addEventListener('pointermove', (e) => {
      if (startedInCarousel && !moved && Math.hypot(e.clientX - downX, e.clientY - downY) > 10) {
        moved = true;
      }
    }, { passive: true });

    carousel.addEventListener('pointercancel', () => {
      startedInCarousel = false;
      moved = false;
    }, { passive: true });

    carousel.addEventListener('pointerup', (e) => {
      const wasValidDown = startedInCarousel;
      startedInCarousel = false;
      if (!wasValidDown || moved || performance.now() - lastScrollAt < 140) return;
      const slide = e.target.closest('.tall-card-slide');
      if (!slide) return;
      const styleId = slide.dataset.styleId;
      if (!styleId) return;
      // 0ms instant 1-tap selection & close (zero ghost tap, zero stage teardown!)
      saveClockStyle(styleId);
      swapMainClockStyle(styleId);
      applyBodyTheme(styleId);
      closePicker();
    });
  }
}

function renderTallCardCarousel(carousel) {
  const lang = getLang();
  const now = new Date();
  const sec = now.getSeconds();
  const min = now.getMinutes() + sec / 60;
  const hr = (now.getHours() % 12) + min / 60;
  const previewAngles = {
    hr: (hr * 30).toFixed(1),
    min: (min * 6).toFixed(1),
    sec: (sec * 6).toFixed(1),
  };

  carousel.innerHTML = CLOCK_STYLES.map((style) => {
    const active = style.id === currentClockStyle;
    const label = lang === 'ar' ? style.nameAr : style.nameEn;
    return `
      <div class="tall-card-slide ${active ? 'is-selected' : ''}" data-style-id="${style.id}">
        <div class="home-tall-card home-tall-card--slide home-theme--${style.id}">
          ${buildStageInner(style.id, 'prev', previewAngles)}
        </div>
        <div class="tall-card-slide__label">${label}</div>
        <span class="tall-card-slide__dot" aria-hidden="true"></span>
      </div>
    `;
  }).join('');
}

let clockVisibilityHandler = null;

function startClock() {
  if (clockRafId) cancelAnimationFrame(clockRafId);

  let hourEl = document.getElementById('clock-hand-hour');
  let minEl = document.getElementById('clock-hand-minute');
  let secEl = document.getElementById('clock-hand-second');
  let hmEl = document.getElementById('clock-digital-hm');
  let subEl = document.getElementById('clock-digital-sub');
  let dateEl = document.getElementById('clock-digital-date');
  let arcEl = document.getElementById('clock-digital-arc');
  let cachedStyle = currentClockStyle;
  let lastHrRot = '';
  let lastMinRot = '';
  let lastDigitalSec = -1;
  let lastPaintMs = 0;

  if (!clockVisibilityHandler) {
    clockVisibilityHandler = () => {
      if (!isMounted || !isTabActive) return;
      if (document.visibilityState === 'hidden') {
        if (clockRafId) {
          cancelAnimationFrame(clockRafId);
          clockRafId = null;
        }
      } else if (!clockRafId && !document.getElementById('clock-picker-backdrop')?.classList.contains('is-open')) {
        lastPaintMs = 0;
        clockRafId = requestAnimationFrame(frame);
      }
    };
    document.addEventListener('visibilitychange', clockVisibilityHandler);
  }

  function frame(nowTs) {
    if (!isMounted || !isTabActive || document.visibilityState === 'hidden') {
      clockRafId = null;
      return;
    }
    // Smooth 30fps cap for SVG clock hands (silky sweep, 75% less CPU/battery than 120fps SVG mutations!)
    if (nowTs - lastPaintMs < 32) {
      clockRafId = requestAnimationFrame(frame);
      return;
    }
    lastPaintMs = nowTs;
    if (cachedStyle !== currentClockStyle || (currentClockStyle === 'digital_minimal' ? !arcEl?.isConnected : !secEl?.isConnected)) {
      cachedStyle = currentClockStyle;
      hourEl = document.getElementById('clock-hand-hour');
      minEl = document.getElementById('clock-hand-minute');
      secEl = document.getElementById('clock-hand-second');
      hmEl = document.getElementById('clock-digital-hm');
      subEl = document.getElementById('clock-digital-sub');
      dateEl = document.getElementById('clock-digital-date');
      arcEl = document.getElementById('clock-digital-arc');
      lastHrRot = '';
      lastMinRot = '';
      lastDigitalSec = -1;
    }

    const now = new Date();
    const sInt = now.getSeconds();
    const sec = sInt + now.getMilliseconds() / 1000;

    if (currentClockStyle === 'digital_minimal') {
      if (sInt !== lastDigitalSec) {
        lastDigitalSec = sInt;
        const d = formatDigitalClockParts(now);
        if (hmEl && hmEl.textContent !== d.hm) hmEl.textContent = d.hm;
        const subStr = `${d.sec} · ${d.ampm}`;
        if (subEl && subEl.textContent !== subStr) subEl.textContent = subStr;
        if (dateEl && dateEl.textContent !== d.dateLine) dateEl.textContent = d.dateLine;
      }
      if (arcEl) {
        arcEl.setAttribute('stroke-dashoffset', (DIGITAL_ARC_CIRC * (1 - sec / 60)).toFixed(2));
      }
    } else {
      const min = now.getMinutes() + sec / 60;
      const hr = (now.getHours() % 12) + min / 60;
      const hrRot = (hr * 30).toFixed(2);
      const minRot = (min * 6).toFixed(2);

      if (hourEl && hrRot !== lastHrRot) {
        lastHrRot = hrRot;
        hourEl.setAttribute('transform', `rotate(${hrRot} 130 130)`);
      }
      if (minEl && minRot !== lastMinRot) {
        lastMinRot = minRot;
        minEl.setAttribute('transform', `rotate(${minRot} 130 130)`);
      }
      if (secEl) secEl.setAttribute('transform', `rotate(${(sec * 6).toFixed(2)} 130 130)`);
    }

    clockRafId = requestAnimationFrame(frame);
  }

  clockRafId = requestAnimationFrame(frame);
}

async function loadPrayerData() {
  const instant = getInstantCachedPrayerData();
  if (instant?.data?.timings && isMounted) {
    activeTimings = instant.data.timings;
    applyCurrentNextPrayer();
  }

  if (window.__deenOnboardingActive) {
    return;
  }

  try {
    let data;
    try {
      const pos = await getUserLocation();
      data = await getPrayerTimes(pos.lat, pos.lng);
    } catch {
      const lastKnown = getLastKnownLocation();
      if (lastKnown) {
        data = await getPrayerTimes(lastKnown.lat, lastKnown.lng);
      } else {
        data = await getPrayerTimesByCity('Cairo', 'Egypt');
      }
    }

    if (!isMounted || !data?.timings) return;

    updateHomeLocationUI();
    activeTimings = data.timings;
    applyCurrentNextPrayer();

    if (data.date?.hijri) {
      const h = data.date.hijri;
      const hijriEl = document.getElementById('home-hijri-date');
      if (hijriEl) {
        const lang = getLang();
        hijriEl.textContent = lang === 'ar'
          ? `${formatNum(h.day)} ${h.month.ar} ${formatNum(h.year)} هـ`
          : `${h.day} ${h.month.en} ${h.year} AH`;
      }
    }
  } catch {
    // Keep instant cached timings on failure
  }
}

function applyCurrentNextPrayer() {
  if (!isMounted || !activeTimings) return;
  const next = getNextPrayer(activeTimings);

  const nameStr = t(getPrayerDisplayKey(next.name, next.tomorrow));
  const timeStr = formatPrayerTimeDisplay(next.time);
  lastPrayerSnapshot.name = nameStr;
  lastPrayerSnapshot.time = timeStr;

  const nameEl = document.getElementById('next-prayer-name');
  const timeEl = document.getElementById('next-prayer-time');

  if (nameEl) nameEl.textContent = nameStr;
  if (timeEl) timeEl.textContent = timeStr;

  if (isTabActive) {
    startCountdown(next.time);
  }
}

let rolloverTimer = null;

function startCountdown(timeStr) {
  if (countdownInterval) clearInterval(countdownInterval);
  if (rolloverTimer) {
    clearTimeout(rolloverTimer);
    rolloverTimer = null;
  }
  if (!isMounted || !timeStr || timeStr === '--:--') return;

  let prevDiff = getTimeDiff(timeStr);

  function tick() {
    if (!isMounted) {
      clearInterval(countdownInterval);
      countdownInterval = null;
      return;
    }

    const diff = getTimeDiff(timeStr);
    // Avoid synchronous recursion crash 1 second before prayer! Schedule rollover cleanly via setTimeout.
    if (diff <= 1000 || diff > prevDiff + 60000) {
      clearInterval(countdownInterval);
      countdownInterval = null;
      const waitMs = diff <= 1000 ? Math.max(120, diff + 120) : 120;
      rolloverTimer = setTimeout(() => {
        rolloverTimer = null;
        if (isMounted) applyCurrentNextPrayer();
      }, waitMs);
      return;
    }
    prevDiff = diff;

    const { hours, minutes, seconds } = formatCountdown(diff);
    const isAr = getLang() === 'ar';
    lastPrayerSnapshot.h = isAr ? formatNum(pad(hours)) : pad(hours);
    lastPrayerSnapshot.m = isAr ? formatNum(pad(minutes)) : pad(minutes);
    lastPrayerSnapshot.s = isAr ? formatNum(pad(seconds)) : pad(seconds);

    const hEl = document.getElementById('cd-hours');
    const mEl = document.getElementById('cd-minutes');
    const sEl = document.getElementById('cd-seconds');

    if (hEl) hEl.textContent = lastPrayerSnapshot.h;
    if (mEl) mEl.textContent = lastPrayerSnapshot.m;
    if (sEl) sEl.textContent = lastPrayerSnapshot.s;
  }

  tick();
  countdownInterval = setInterval(tick, 1000);
}

export function cleanup() {
  isMounted = false;
  isTabActive = false;
  activeTimings = null;
  delete window.__deenCloseClockPicker;
  if (clockVisibilityHandler) {
    document.removeEventListener('visibilitychange', clockVisibilityHandler);
    clockVisibilityHandler = null;
  }
  if (rolloverTimer) {
    clearTimeout(rolloverTimer);
    rolloverTimer = null;
  }
  if (carouselPrewarmTimer) {
    clearTimeout(carouselPrewarmTimer);
    carouselPrewarmTimer = null;
  }
  if (widgetClockSyncTimer) {
    clearTimeout(widgetClockSyncTimer);
    widgetClockSyncTimer = null;
  }
  if (locationUpdateHandler) {
    window.removeEventListener('deen-location-updated', locationUpdateHandler);
    locationUpdateHandler = null;
  }
  if (clockStyleSyncHandler) {
    window.removeEventListener('deen-clock-style-changed', clockStyleSyncHandler);
    clockStyleSyncHandler = null;
  }
  document.body.classList.remove('home-no-scroll');
  document.getElementById('clock-picker-backdrop')?.remove();
  if (clockRafId) {
    cancelAnimationFrame(clockRafId);
    clockRafId = null;
  }
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
}

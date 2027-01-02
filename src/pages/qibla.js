/**
 * دين — Qibla Compass Page
 * Accurate True-North Qibla compass using deviceorientationabsolute (Android)
 * and webkitCompassHeading (iOS), with continuous unwrapped angle smoothing
 * (no 358° spin-back), alignment indicator, and leak-proof cleanup.
 */

import { t, getLang } from '../i18n/index.js';
import {
  getQiblaDirectionSync,
  getUserLocation,
  getLastKnownLocation,
  getSavedLocationLabel,
  CAIRO_COORDS,
} from '../api/prayer.js';
import { getManualCity } from '../utils/storage.js';
import { formatNum } from '../utils/helpers.js';

let absoluteHandler = null;
let fallbackHandler = null;
let pointerTiltHandler = null;
let pointerLeaveHandler = null;
let unlockAudioHandler = null;
let locationUpdatedHandler = null;
let orientationChangeHandler = null;
let compassAudioCtx = null;
let lastTickStep = null;
let lastTickMs = 0;
let sensorCheckTimer = null;
let compassRafId = null;
let isMounted = false;
let isTabActive = false;
let startQiblaSessionFn = null;
let stopQiblaSessionFn = null;

function ensureCompassAudio() {
  try {
    if (!compassAudioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) compassAudioCtx = new Ctx();
    }
    if (compassAudioCtx && compassAudioCtx.state === 'suspended') {
      compassAudioCtx.resume().catch(() => {});
    }
  } catch {
    // Ignore audio context restriction errors
  }
}

function playCompassTick(isAlignAccent = false) {
  try {
    ensureCompassAudio();
    if (!compassAudioCtx || compassAudioCtx.state !== 'running') return;
    const now = compassAudioCtx.currentTime;

    const osc = compassAudioCtx.createOscillator();
    const gain = compassAudioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isAlignAccent ? 2400 : 1850, now);
    osc.frequency.exponentialRampToValueAtTime(isAlignAccent ? 950 : 620, now + 0.014);

    gain.gain.setValueAtTime(isAlignAccent ? 0.08 : 0.048, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.016);

    osc.connect(gain);
    gain.connect(compassAudioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.018);
  } catch {
    // Ignore playback errors
  }
}

/**
 * Shortest signed angular delta in [-180, 180] from `fromDeg` to `toDeg`.
 */
export function shortestAngleDelta(fromDeg, toDeg) {
  return ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
}

/**
 * Exact, continuous 3D tilt-compensated True-North compass heading from W3C
 * DeviceOrientationEvent (alpha, beta, gamma) in degrees [0..360).
 * Works smoothly from 0° (flat) to 90° (vertical) with ZERO gimbal-lock jumps!
 */
function computeTiltCompensatedHeading(alpha, beta, gamma) {
  const a = (alpha * Math.PI) / 180;
  const b = ((typeof beta === 'number' ? beta : 0) * Math.PI) / 180;
  const g = ((typeof gamma === 'number' ? gamma : 0) * Math.PI) / 180;

  const cA = Math.cos(a);
  const sA = Math.sin(a);
  const cB = Math.cos(b);
  const sB = Math.sin(b);
  const cG = Math.cos(g);
  const sG = Math.sin(g);

  // +Y_device (top of phone) in Earth (East, North, Up)
  const yEast = -sA * cB;
  const yNorth = cA * cB;
  const yUp = sB;

  // -Z_device (back of phone) in Earth (East, North)
  const negZEast = -cA * sG - sA * sB * cG;
  const negZNorth = -sA * sG + cA * sB * cG;
  const zUp = cB * cG;

  // Smooth continuous blend between flat (+Y) and upright (-Z) — zero discontinuity!
  const wFlat = Math.max(0, zUp);
  const wUpright = Math.max(0, yUp);
  let east = yEast * wFlat + negZEast * wUpright;
  let north = yNorth * wFlat + negZNorth * wUpright;

  if (east * east + north * north < 1e-4) {
    // Fallback if phone is tilted face-down
    east = yEast;
    north = yNorth;
  }

  const deg = (Math.atan2(east, north) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

/**
 * Compute needle rotation relative to device heading.
 */
export function computeQiblaNeedleAngle(qiblaBearing, compassHeading) {
  return (((qiblaBearing - compassHeading) % 360) + 360) % 360;
}

function buildCompassDialSvg() {
  const ticks = [];
  for (let deg = 0; deg < 360; deg += 3) {
    const isCardinal = deg % 90 === 0;
    const isMajor = deg % 30 === 0;
    const isMedium = deg % 15 === 0 && !isMajor;
    const y1 = 8;
    const y2 = isCardinal ? 23 : isMajor ? 20 : isMedium ? 15 : 12;
    const stroke = isCardinal
      ? 'var(--accent-highlight)'
      : isMajor
        ? 'var(--accent)'
        : 'var(--text-tertiary)';
    const width = isCardinal ? 2 : isMajor ? 1.4 : isMedium ? 1 : 0.65;
    const opacity = isCardinal ? 1 : isMajor ? 0.85 : isMedium ? 0.5 : 0.25;
    ticks.push(
      `<line x1="140" y1="${y1}" x2="140" y2="${y2}" transform="rotate(${deg} 140 140)" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" opacity="${opacity}" />`
    );
  }

  // Degree numerals every 30° around the dial
  const degreeLabels = [];
  for (let deg = 0; deg < 360; deg += 30) {
    const rad = ((deg - 90) * Math.PI) / 180;
    const r = 104;
    const x = 140 + r * Math.cos(rad);
    const y = 140 + r * Math.sin(rad) + 3.2;
    const isCardinal = deg % 90 === 0;
    degreeLabels.push(
      `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" fill="${isCardinal ? 'var(--accent-highlight)' : 'var(--text-secondary)'}" font-size="${isCardinal ? 9 : 8}" font-weight="${isCardinal ? 800 : 600}" opacity="${isCardinal ? 0.95 : 0.72}" transform="rotate(${deg} ${x.toFixed(1)} ${(y - 3.2).toFixed(1)})">${deg}°</text>`
    );
  }

  // Intercardinal markers (NE, SE, SW, NW)
  const intercardinals = [
    { label: 'NE', deg: 45 },
    { label: 'SE', deg: 135 },
    { label: 'SW', deg: 225 },
    { label: 'NW', deg: 315 },
  ]
    .map(({ label, deg }) => {
      const rad = ((deg - 90) * Math.PI) / 180;
      const r = 82;
      const x = 140 + r * Math.cos(rad);
      const y = 140 + r * Math.sin(rad) + 2.8;
      return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" fill="var(--text-tertiary)" font-size="7.5" font-weight="700" letter-spacing="0.6" opacity="0.7">${label}</text>`;
    })
    .join('');

  return `
    <svg class="compass-dial-svg" viewBox="0 0 280 280" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <circle cx="140" cy="140" r="136" fill="none" stroke="var(--border-light)" stroke-width="1" />
      <circle cx="140" cy="140" r="118" fill="none" stroke="var(--border)" stroke-width="0.7" />
      <circle cx="140" cy="140" r="92" fill="none" stroke="rgba(200, 170, 110, 0.12)" stroke-width="0.7" stroke-dasharray="2 4" />
      <circle cx="140" cy="140" r="48" fill="none" stroke="rgba(200, 170, 110, 0.28)" stroke-width="0.9" />
      <!-- Subtle center instrument crosshairs -->
      <line x1="140" y1="88" x2="140" y2="96" stroke="var(--accent)" stroke-width="0.8" opacity="0.45" />
      <line x1="140" y1="184" x2="140" y2="192" stroke="var(--accent)" stroke-width="0.8" opacity="0.45" />
      <line x1="88" y1="140" x2="96" y2="140" stroke="var(--accent)" stroke-width="0.8" opacity="0.45" />
      <line x1="184" y1="140" x2="192" y2="140" stroke="var(--accent)" stroke-width="0.8" opacity="0.45" />
      <g>${ticks.join('')}</g>
      <g>${degreeLabels.join('')}</g>
      <g>${intercardinals}</g>
    </svg>
  `;
}

let cachedDialSvg = null;
function getCachedCompassDialSvg() {
  if (!cachedDialSvg) cachedDialSvg = buildCompassDialSvg();
  return cachedDialSvg;
}

export function render(container) {
  cleanup();
  isMounted = true;
  isTabActive = false;

  const isAr = getLang() === 'ar';
  const initialPos = getManualCity() || getLastKnownLocation();
  const usingFallbackInit = !initialPos;
  const resolvedInitPos = initialPos || CAIRO_COORDS;
  let direction = getQiblaDirectionSync(resolvedInitPos.lat, resolvedInitPos.lng).direction;
  const savedLocLabel = getSavedLocationLabel(getLang()) || '';

  container.innerHTML = `
    <div class="page page--qibla fade-in">
      <div class="qibla-header">
        <h2 class="page-title">${t('qibla_title')}</h2>
        <a href="#/prayer" class="qibla-loc-pill" id="qibla-loc-label" style="font-size:0.8rem;color:var(--text-secondary);text-decoration:none;margin-top:4px;display:inline-block;">
          ${savedLocLabel || (usingFallbackInit ? t('prayer_fallback_cairo') : '')}
        </a>
      </div>

      <div class="qibla-compass" id="qibla-compass">
        <div class="compass-ring" id="compass-ring">
          <div class="compass-top-marker" aria-hidden="true"></div>
          <div class="compass-dial" id="compass-dial">
            ${getCachedCompassDialSvg()}
            <span class="compass-cardinal compass-cardinal--n">N</span>
            <span class="compass-cardinal compass-cardinal--e">E</span>
            <span class="compass-cardinal compass-cardinal--s">S</span>
            <span class="compass-cardinal compass-cardinal--w">W</span>
          </div>
          <div class="compass-needle" id="compass-needle" style="transform: translateZ(18px) rotate(${direction}deg)">
            <div class="needle-shaft"></div>
            <div class="needle-point" aria-hidden="true">
              <svg width="24" height="24" viewBox="0 0 28 28" fill="none">
                <rect x="4" y="6" width="20" height="18" rx="3" fill="var(--bg-primary)" stroke="var(--accent-highlight)" stroke-width="1.8"/>
                <rect x="4" y="10.5" width="20" height="3.2" fill="var(--accent-highlight)"/>
                <rect x="11.5" y="16" width="5" height="8" rx="1" fill="var(--accent-highlight)" opacity="0.9"/>
              </svg>
            </div>
          </div>
          <div class="compass-degrees" id="compass-degrees">${formatNum(Math.round(direction))}°</div>
        </div>
        <button type="button" id="qibla-enable-ios-btn" class="btn btn--primary hidden" style="margin-top:12px;">
          ${isAr ? 'تفعيل مستشعر البوصلة' : 'Enable Compass Sensor'}
        </button>
        <p class="qibla-status" id="qibla-status"></p>
        <p class="qibla-note" id="qibla-note" style="font-size:0.78rem;color:var(--text-tertiary);margin:4px 0 0;min-height:1em;">${usingFallbackInit ? t('prayer_fallback_cairo') : ''}</p>
        <p class="qibla-instruction">${t('qibla_instruction')}</p>
      </div>
    </div>
  `;

  const needle = document.getElementById('compass-needle');
  const dial = document.getElementById('compass-dial');
  const ring = document.getElementById('compass-ring');
  const statusEl = document.getElementById('qibla-status');
  const noteEl = document.getElementById('qibla-note');
  const locLabelEl = document.getElementById('qibla-loc-label');
  const iosEnableBtn = document.getElementById('qibla-enable-ios-btn');
  const degreesEl = document.getElementById('compass-degrees');

  let smoothedAngle = direction;
  let smoothedDialAngle = 0;
  let smoothedTiltX = 0;
  let smoothedTiltY = 0;
  let targetTiltX = 0;
  let targetTiltY = 0;
  let latestHeading = null;
  let hasReceivedSensor = false;
  let wasAligned = false;
  let iosPermissionGranted = false;
  lastTickStep = null;

  const getScreenRotationDeg = () => {
    const a = window.screen?.orientation?.angle ?? window.orientation ?? 0;
    return ((Number(a) || 0) % 360 + 360) % 360;
  };

  unlockAudioHandler = () => ensureCompassAudio();

  const renderCompassFrame = () => {
    compassRafId = null;
    if (!isMounted || !isTabActive || !needle) return;

    smoothedTiltX += (targetTiltX - smoothedTiltX) * 0.16;
    smoothedTiltY += (targetTiltY - smoothedTiltY) * 0.16;
    if (ring) {
      ring.style.transform = `rotateX(${smoothedTiltX.toFixed(2)}deg) rotateY(${smoothedTiltY.toFixed(2)}deg)`;
    }

    if (latestHeading === null) {
      if (Math.abs(targetTiltX - smoothedTiltX) > 0.05 || Math.abs(targetTiltY - smoothedTiltY) > 0.05) {
        compassRafId = requestAnimationFrame(renderCompassFrame);
      }
      return;
    }

    const targetNeedleAngle = computeQiblaNeedleAngle(direction, latestHeading);
    const needleDelta = shortestAngleDelta(smoothedAngle, targetNeedleAngle);
    smoothedAngle += needleDelta * 0.24;
    needle.style.transform = `translateZ(18px) rotate(${smoothedAngle.toFixed(1)}deg)`;

    let dialDelta = 0;
    if (dial) {
      const targetDialAngle = (360 - latestHeading) % 360;
      dialDelta = shortestAngleDelta(smoothedDialAngle, targetDialAngle);
      smoothedDialAngle += dialDelta * 0.24;
      dial.style.transform = `rotate(${smoothedDialAngle.toFixed(1)}deg)`;

      const step = Math.floor((((smoothedDialAngle % 360) + 360) % 360) / 5);
      const nowMs = performance.now();
      if (lastTickStep === null) {
        lastTickStep = step;
      } else if (step !== lastTickStep && nowMs - lastTickMs >= 48) {
        lastTickStep = step;
        lastTickMs = nowMs;
        playCompassTick(false);
      }
    }

    const offsetFromTop = Math.abs(shortestAngleDelta(0, smoothedAngle));
    const isAligned = wasAligned ? offsetFromTop <= 9 : offsetFromTop <= 5;
    if (ring) ring.classList.toggle('compass-ring--aligned', isAligned);
    if (statusEl) {
      if (isAligned) {
        statusEl.textContent = t('qibla_aligned');
      } else if (statusEl.textContent === t('qibla_aligned')) {
        statusEl.textContent = '';
      }
      statusEl.classList.toggle('qibla-status--aligned', isAligned);
    }
    if (isAligned && !wasAligned) {
      playCompassTick(true);
      if (navigator.vibrate) {
        try { navigator.vibrate(25); } catch {}
      }
    }
    wasAligned = isAligned;

    // Keep converging smoothly until needle, dial, and tilt settle on target (fixes freezing 75% short!)
    const tiltDelta = Math.abs(targetTiltX - smoothedTiltX) + Math.abs(targetTiltY - smoothedTiltY);
    if (Math.abs(needleDelta) > 0.15 || Math.abs(dialDelta) > 0.15 || tiltDelta > 0.08) {
      compassRafId = requestAnimationFrame(renderCompassFrame);
    }
  };

  const applyTilt = (beta, gamma) => {
    if (typeof beta !== 'number' || typeof gamma !== 'number') return;
    targetTiltX = Math.max(-13, Math.min(13, (beta - 25) * 0.28));
    targetTiltY = Math.max(-13, Math.min(13, gamma * 0.35));
    if (!compassRafId) compassRafId = requestAnimationFrame(renderCompassFrame);
  };

  if (ring) {
    let cachedRingRect = null;
    orientationChangeHandler = () => { cachedRingRect = null; };
    window.addEventListener('resize', orientationChangeHandler, { passive: true });
    pointerTiltHandler = (e) => {
      if (e.pointerType !== 'mouse') return;
      if (!cachedRingRect) cachedRingRect = ring.getBoundingClientRect();
      const nx = ((e.clientX - cachedRingRect.left) / Math.max(1, cachedRingRect.width) - 0.5) * 2;
      const ny = ((e.clientY - cachedRingRect.top) / Math.max(1, cachedRingRect.height) - 0.5) * 2;
      targetTiltY = Math.max(-12, Math.min(12, nx * 12));
      targetTiltX = Math.max(-12, Math.min(12, -ny * 12));
      if (!compassRafId) compassRafId = requestAnimationFrame(renderCompassFrame);
    };
    pointerLeaveHandler = () => {
      cachedRingRect = null;
      targetTiltX = 0;
      targetTiltY = 0;
      if (!compassRafId) compassRafId = requestAnimationFrame(renderCompassFrame);
    };
    ring.addEventListener('pointermove', pointerTiltHandler);
    ring.addEventListener('pointerleave', pointerLeaveHandler);
  }

  const applyHeading = (compassHeading) => {
    if (!isMounted || !isTabActive) return;
    hasReceivedSensor = true;
    latestHeading = compassHeading;
    if (!compassRafId) {
      compassRafId = requestAnimationFrame(renderCompassFrame);
    }
  };

  const stopSensors = () => {
    if (compassRafId) {
      cancelAnimationFrame(compassRafId);
      compassRafId = null;
    }
    if (sensorCheckTimer) {
      clearTimeout(sensorCheckTimer);
      sensorCheckTimer = null;
    }
    if (absoluteHandler) {
      window.removeEventListener('deviceorientationabsolute', absoluteHandler, true);
      absoluteHandler = null;
    }
    if (fallbackHandler) {
      window.removeEventListener('deviceorientation', fallbackHandler, true);
      fallbackHandler = null;
    }
  };

  const attachOrientationListeners = () => {
    if (!isMounted || !isTabActive) return;
    let hasAbsoluteEvent = false;
    absoluteHandler = (e) => {
      if (e.alpha !== null && typeof e.alpha === 'number') {
        hasAbsoluteEvent = true;
        const rawHeading = computeTiltCompensatedHeading(e.alpha, e.beta, e.gamma);
        applyHeading((rawHeading + getScreenRotationDeg()) % 360);
      }
      applyTilt(e.beta, e.gamma);
    };
    window.addEventListener('deviceorientationabsolute', absoluteHandler, true);

    // 2. Fallback: iOS webkitCompassHeading or absolute=true deviceorientation (only when absolute event absent)
    fallbackHandler = (e) => {
      if (hasAbsoluteEvent) return;
      if (typeof e.webkitCompassHeading === 'number' && !Number.isNaN(e.webkitCompassHeading)) {
        if (typeof e.webkitCompassAccuracy === 'number' && (e.webkitCompassAccuracy < 0 || e.webkitCompassAccuracy > 20)) {
          if (noteEl) {
            noteEl.textContent = isAr
              ? 'حرّك الهاتف بشكل رقم 8 لمعايرة البوصلة'
              : 'Move phone in a figure-8 to calibrate compass';
          }
        }
        applyHeading((e.webkitCompassHeading + getScreenRotationDeg()) % 360);
      } else if (e.absolute === true && e.alpha !== null) {
        const rawHeading = computeTiltCompensatedHeading(e.alpha, e.beta, e.gamma);
        applyHeading((rawHeading + getScreenRotationDeg()) % 360);
      }
      applyTilt(e.beta, e.gamma);
    };
    window.addEventListener('deviceorientation', fallbackHandler, true);

    // Inform user cleanly if the device lacks a magnetometer / absolute compass sensor
    sensorCheckTimer = setTimeout(() => {
      if (isMounted && isTabActive && !hasReceivedSensor && statusEl) {
        statusEl.textContent = t('qibla_no_sensor');
      }
    }, 2500);
  };

  iosEnableBtn?.addEventListener('click', async () => {
    try {
      const res = await DeviceOrientationEvent.requestPermission();
      if (res === 'granted') {
        iosPermissionGranted = true;
        iosEnableBtn.classList.add('hidden');
        if (statusEl) statusEl.textContent = '';
        attachOrientationListeners();
      } else if (statusEl) {
        statusEl.textContent = t('qibla_no_sensor');
      }
    } catch {
      if (statusEl) statusEl.textContent = t('qibla_no_sensor');
    }
  });

  // Start sensors only when the Qibla tab is actually active (0% battery when pre-warmed/hidden!)
  const startSensors = async () => {
    stopSensors();
    if (!isMounted || !isTabActive) return;
    if (
      typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function' &&
      !iosPermissionGranted
    ) {
      iosEnableBtn?.classList.remove('hidden');
      return;
    }

    attachOrientationListeners();
  };

  const refreshBearing = () => {
    const pos = getManualCity() || getLastKnownLocation();
    if (pos) {
      direction = getQiblaDirectionSync(pos.lat, pos.lng).direction;
      if (degreesEl) degreesEl.textContent = `${formatNum(Math.round(direction))}°`;
      if (locLabelEl) locLabelEl.textContent = getSavedLocationLabel(getLang()) || '';
      if (noteEl && noteEl.textContent === t('prayer_fallback_cairo')) noteEl.textContent = '';
      if (latestHeading === null && needle) {
        smoothedAngle = direction;
        needle.style.transform = `translateZ(18px) rotate(${smoothedAngle}deg)`;
      }
    }
  };

  locationUpdatedHandler = () => {
    if (isMounted) refreshBearing();
  };
  window.addEventListener('deen-location-updated', locationUpdatedHandler);

  startQiblaSessionFn = () => {
    const compassEl = document.getElementById('qibla-compass');
    if (compassEl && unlockAudioHandler) {
      compassEl.addEventListener('pointerdown', unlockAudioHandler, { passive: true });
    }
    refreshBearing();
    startSensors();
    // Refine bearing silently in the background if fresh GPS differs
    getUserLocation()
      .then((pos) => {
        if (!isMounted || !pos) return;
        const fresh = getQiblaDirectionSync(pos.lat, pos.lng).direction;
        direction = fresh;
        if (degreesEl) degreesEl.textContent = `${formatNum(Math.round(direction))}°`;
        if (locLabelEl) {
          locLabelEl.textContent = getSavedLocationLabel(getLang()) || '';
        }
        if (noteEl && noteEl.textContent === t('prayer_fallback_cairo')) {
          noteEl.textContent = '';
        }
        if (latestHeading === null && needle) {
          smoothedAngle = direction;
          needle.style.transform = `translateZ(18px) rotate(${smoothedAngle}deg)`;
        } else if (isTabActive && !compassRafId) {
          compassRafId = requestAnimationFrame(renderCompassFrame);
        }
      })
      .catch(() => {});
  };

  stopQiblaSessionFn = () => {
    stopSensors();
    const compassEl = document.getElementById('qibla-compass');
    if (compassEl && unlockAudioHandler) {
      compassEl.removeEventListener('pointerdown', unlockAudioHandler);
    }
    if (compassAudioCtx && compassAudioCtx.state === 'running') {
      try { compassAudioCtx.suspend(); } catch {}
    }
  };
}

export function activate() {
  if (!isMounted) return;
  isTabActive = true;
  requestAnimationFrame(() => {
    if (isMounted && isTabActive && typeof startQiblaSessionFn === 'function') {
      startQiblaSessionFn();
    }
  });
}

export function deactivate() {
  isTabActive = false;
  if (typeof stopQiblaSessionFn === 'function') stopQiblaSessionFn();
}

export function cleanup() {
  isMounted = false;
  isTabActive = false;
  startQiblaSessionFn = null;
  stopQiblaSessionFn = null;
  lastTickStep = null;
  if (compassRafId) {
    cancelAnimationFrame(compassRafId);
    compassRafId = null;
  }
  if (sensorCheckTimer) {
    clearTimeout(sensorCheckTimer);
    sensorCheckTimer = null;
  }
  if (absoluteHandler) {
    window.removeEventListener('deviceorientationabsolute', absoluteHandler, true);
    absoluteHandler = null;
  }
  if (fallbackHandler) {
    window.removeEventListener('deviceorientation', fallbackHandler, true);
    fallbackHandler = null;
  }
  if (unlockAudioHandler) {
    document.getElementById('qibla-compass')?.removeEventListener('pointerdown', unlockAudioHandler);
    unlockAudioHandler = null;
  }
  if (locationUpdatedHandler) {
    window.removeEventListener('deen-location-updated', locationUpdatedHandler);
    locationUpdatedHandler = null;
  }
  if (orientationChangeHandler) {
    window.removeEventListener('resize', orientationChangeHandler);
    orientationChangeHandler = null;
  }
  const ringEl = document.getElementById('compass-ring');
  if (ringEl && pointerTiltHandler) {
    ringEl.removeEventListener('pointermove', pointerTiltHandler);
  }
  if (ringEl && pointerLeaveHandler) {
    ringEl.removeEventListener('pointerleave', pointerLeaveHandler);
  }
  pointerTiltHandler = null;
  pointerLeaveHandler = null;
  if (compassAudioCtx) {
    try { compassAudioCtx.close(); } catch {}
    compassAudioCtx = null;
  }
}

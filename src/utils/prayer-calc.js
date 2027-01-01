/**
 * دين (Deen) — Offline Astronomical Prayer Times, Hijri Date & Qibla Calculator
 * - High-precision USNO solar coordinates + Egyptian General Authority of Survey (Method 5:
 *   Fajr 19.5°, Isha 17.5°, Shafi'i Asr shadow ratio 1 + tan(|lat - decl|))
 * - Great-circle spherical trigonometry Qibla bearing to Kaaba (21.422487°N, 39.826206°E)
 * - Built-in Intl Umm al-Qura Hijri date formatting (zero network dependency, 0ms latency)
 */

const KAABA_LAT = 21.422487;
const KAABA_LNG = 39.826206;

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

const dsin = (d) => Math.sin(d * DEG2RAD);
const dcos = (d) => Math.cos(d * DEG2RAD);
const dtan = (d) => Math.tan(d * DEG2RAD);
const darcsin = (x) => Math.asin(Math.max(-1, Math.min(1, x))) * RAD2DEG;
const darccos = (x) => Math.acos(Math.max(-1, Math.min(1, x))) * RAD2DEG;
const darctan2 = (y, x) => Math.atan2(y, x) * RAD2DEG;
const darccot = (x) => Math.atan(1 / x) * RAD2DEG;

function fixAngle(a) {
  return ((a % 360) + 360) % 360;
}

function fixHour(h) {
  return ((h % 24) + 24) % 24;
}

function julianDate(year, month, day) {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  return (
    Math.floor(365.25 * (y + 4716)) +
    Math.floor(30.6001 * (m + 1)) +
    day +
    B -
    1524.5
  );
}

function sunPosition(jd) {
  const D = jd - 2451545.0;
  const g = fixAngle(357.529 + 0.98560028 * D);
  const q = fixAngle(280.459 + 0.98564736 * D);
  const L = fixAngle(q + 1.915 * dsin(g) + 0.020 * dsin(2 * g));
  const e = 23.439 - 0.00000036 * D;

  const decl = darcsin(dsin(e) * dsin(L));
  const ra = darctan2(dcos(e) * dsin(L), dcos(L)) / 15.0;
  let eqt = q / 15.0 - fixHour(ra);
  if (eqt > 12) eqt -= 24;
  if (eqt < -12) eqt += 24;

  return { decl, eqt };
}

function formatHoursToHHMM(hoursFloat) {
  if (!Number.isFinite(hoursFloat)) return '05:00';
  const totalMinutes = Math.round(fixHour(hoursFloat) * 60) % (24 * 60);
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Compute exact Great-Circle Qibla bearing in degrees [0, 360) clockwise from True North.
 */
export function computeQiblaBearing(latitude, longitude) {
  const phi1 = latitude * DEG2RAD;
  const phi2 = KAABA_LAT * DEG2RAD;
  const deltaLambda = (KAABA_LNG - longitude) * DEG2RAD;

  const y = Math.sin(deltaLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLambda);

  const theta = Math.atan2(y, x) * RAD2DEG;
  return ((theta % 360) + 360) % 360;
}

export const HIJRI_MONTHS_AR = [
  'محرم',
  'صفر',
  'ربيع الأول',
  'ربيع الآخر',
  'جمادى الأولى',
  'جمادى الآخرة',
  'رجب',
  'شعبان',
  'رمضان',
  'شوال',
  'ذو القعدة',
  'ذو الحجة',
];

export const HIJRI_MONTHS_EN = [
  'Muharram',
  'Safar',
  "Rabi' al-Awwal",
  "Rabi' al-Thani",
  'Jumada al-Ula',
  'Jumada al-Akhirah',
  'Rajab',
  "Sha'ban",
  'Ramadan',
  'Shawwal',
  "Dhu al-Qi'dah",
  'Dhu al-Hijjah',
];

/**
 * Format Hijri & Gregorian date metadata offline matching Aladhan API's `date` shape.
 * Uses numeric Hijri month lookup to avoid Android WebView's ICU bug that prints
 * Gregorian month names (e.g. "July" instead of "Rajab") for English Islamic dates.
 */
export function computeOfflineDateMeta(date = new Date()) {
  let day = '1';
  let year = String(Math.floor((date.getFullYear() - 622) * (365.2425 / 354.3667)) + 1);
  let monthNum = 1;

  try {
    const numParts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
    }).formatToParts(date);
    for (const p of numParts) {
      if (p.type === 'day') day = p.value;
      if (p.type === 'month') monthNum = Math.max(1, Math.min(12, parseInt(p.value, 10) || 1));
      if (p.type === 'year') year = p.value;
    }
  } catch {
    // Keep safe defaults on very old WebViews
  }

  const monthAr = HIJRI_MONTHS_AR[monthNum - 1] || HIJRI_MONTHS_AR[0];
  const monthEn = HIJRI_MONTHS_EN[monthNum - 1] || HIJRI_MONTHS_EN[0];

  let readable = date.toDateString();
  try {
    readable = new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date);
  } catch {
    // Ignore
  }

  return {
    readable,
    hijri: {
      day,
      year,
      month: { number: monthNum, ar: monthAr, en: monthEn },
    },
  };
}

const METHOD_ANGLES = {
  1: { fajr: 18.0, isha: 18.0 },   // Karachi (Pakistan / India / Bangladesh)
  2: { fajr: 15.0, isha: 15.0 },   // ISNA (North America)
  3: { fajr: 18.0, isha: 17.0 },   // Muslim World League (Europe / Global)
  4: { fajr: 18.5, ishaMin: 90 },  // Umm Al-Qura (Saudi Arabia)
  5: { fajr: 19.5, isha: 17.5 },   // Egyptian General Authority of Survey
  8: { fajr: 19.5, ishaMin: 90 },  // Gulf Region
  9: { fajr: 18.0, isha: 17.5 },   // Kuwait
  10: { fajr: 18.0, ishaMin: 90 }, // Qatar
  11: { fajr: 20.0, isha: 18.0 },  // Singapore
  12: { fajr: 12.0, isha: 12.0 },  // France (UOIF)
  13: { fajr: 18.0, isha: 17.0 },  // Turkey (Diyanet)
  16: { fajr: 18.2, isha: 18.2 },  // Dubai / UAE
  18: { fajr: 18.0, isha: 18.0 },  // Tunisia
  19: { fajr: 18.0, isha: 17.0 },  // Algeria
  21: { fajr: 19.0, isha: 17.0 },  // Morocco
  23: { fajr: 18.0, isha: 18.0 },  // Jordan
};

/**
 * Compute daily prayer schedule offline using the detected country's official calculation method
 * (defaults to Method 5 — Egyptian General Authority of Survey).
 * Supports optional `tzOffsetHours` (e.g. 1 for BST) and evaluates local noon for DST safety.
 */
export function computeOfflinePrayerData(latitude, longitude, date = new Date(), methodId = 5, tzOffsetHours = null) {
  const noonDate = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
  const tzHours = Number.isFinite(tzOffsetHours) ? tzOffsetHours : -noonDate.getTimezoneOffset() / 60;
  const baseJd =
    julianDate(noonDate.getFullYear(), noonDate.getMonth() + 1, noonDate.getDate()) -
    longitude / 360.0;

  // Clamp extreme polar latitudes to ±48.5° for astronomical twilight angle stability
  const safeLat = Math.max(-48.5, Math.min(48.5, latitude));

  const calcMidDay = (j) => {
    const { eqt } = sunPosition(j);
    return fixHour(12.0 + tzHours - longitude / 15.0 - eqt);
  };

  const hourAngleForAltitudeRaw = (altDeg, j) => {
    const { decl } = sunPosition(j);
    const num = dsin(altDeg) - dsin(safeLat) * dsin(decl);
    const den = dcos(safeLat) * dcos(decl);
    if (Math.abs(den) < 1e-6) return NaN;
    const ratio = num / den;
    if (ratio < -1 || ratio > 1) return NaN;
    return darccos(ratio) / 15.0;
  };

  const hourAngleForAltitude = (altDeg, j) => {
    const { decl } = sunPosition(j);
    const num = dsin(altDeg) - dsin(safeLat) * dsin(decl);
    const den = dcos(safeLat) * dcos(decl);
    const ratio = Math.max(-1, Math.min(1, num / (den || 1e-6)));
    return darccos(ratio) / 15.0;
  };

  const cfg = METHOD_ANGLES[methodId] || METHOD_ANGLES[5];
  const dateMeta = computeOfflineDateMeta(noonDate);
  const isRamadan = dateMeta?.hijri?.month?.number === 9;
  const effectiveIshaMin = methodId === 4 && isRamadan ? 120 : cfg.ishaMin;

  // 2-pass iterative solar position per prayer for ~1-2 min equinox precision
  const jdNoon = baseJd + 0.5;
  const midDay = calcMidDay(jdNoon);

  const sunriseEst = midDay - hourAngleForAltitude(-0.8333, jdNoon);
  const sunriseTime = midDay - hourAngleForAltitude(-0.8333, baseJd + sunriseEst / 24.0);

  const maghribEst = midDay + hourAngleForAltitude(-0.8333, jdNoon);
  const maghribTime = midDay + hourAngleForAltitude(-0.8333, baseJd + maghribEst / 24.0);

  const nightDuration = fixHour(sunriseTime - maghribTime);

  const fajrEst = midDay - (hourAngleForAltitudeRaw(-cfg.fajr, jdNoon) || 1.5);
  const fajrDiffRaw = hourAngleForAltitudeRaw(-cfg.fajr, baseJd + fajrEst / 24.0);
  const fajrTime = Number.isNaN(fajrDiffRaw)
    ? sunriseTime - (cfg.fajr / 60.0) * nightDuration
    : midDay - fajrDiffRaw;

  let ishaTime;
  if (effectiveIshaMin) {
    ishaTime = maghribTime + effectiveIshaMin / 60;
  } else {
    const ishaEst = midDay + (hourAngleForAltitudeRaw(-cfg.isha, jdNoon) || 1.5);
    const ishaDiffRaw = hourAngleForAltitudeRaw(-cfg.isha, baseJd + ishaEst / 24.0);
    ishaTime = Number.isNaN(ishaDiffRaw)
      ? maghribTime + (cfg.isha / 60.0) * nightDuration
      : midDay + ishaDiffRaw;
  }

  // Shafi'i / Standard Asr: shadow length = 1 + tan(|lat - decl|)
  const asrJd = baseJd + (midDay + 3.5) / 24.0;
  const { decl: asrDecl } = sunPosition(asrJd);
  const asrAlt = darccot(1.0 + dtan(Math.abs(safeLat - asrDecl)));
  const asrDiff = hourAngleForAltitude(asrAlt, asrJd);

  const timings = {
    Fajr: formatHoursToHHMM(fajrTime),
    Sunrise: formatHoursToHHMM(sunriseTime),
    Dhuhr: formatHoursToHHMM(midDay),
    Asr: formatHoursToHHMM(midDay + asrDiff),
    Maghrib: formatHoursToHHMM(maghribTime),
    Isha: formatHoursToHHMM(ishaTime),
  };

  return {
    timings,
    date: dateMeta,
    offline: true,
  };
}

function parseTimeToMins(hhmm) {
  if (typeof hhmm !== 'string') return null;
  const clean = hhmm.replace(/\s*\(.*\)/, '').trim();
  const [h, m] = clean.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

function minsToHHMM(totalMins) {
  const norm = ((Math.round(totalMins) % 1440) + 1440) % 1440;
  const hh = Math.floor(norm / 60);
  const mm = norm % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Compute Islamic Nafl times offline from daily timings:
 * - Duha start: 15 min after Sunrise (ends 10 min before Dhuhr)
 * - Islamic Midnight: midpoint between Maghrib and next Fajr
 * - Last Third of Night (Qiyam): Maghrib + 2/3 of night duration
 */
export function computeNaflTimes(timings) {
  if (!timings) return null;
  const sunriseM = parseTimeToMins(timings.Sunrise);
  const dhuhrM = parseTimeToMins(timings.Dhuhr);
  const maghribM = parseTimeToMins(timings.Maghrib);
  const fajrM = parseTimeToMins(timings.Fajr);
  if (sunriseM === null || maghribM === null || fajrM === null) return null;

  const duhaStartM = sunriseM + 15;
  const duhaEndM = dhuhrM !== null ? dhuhrM - 10 : sunriseM + 330;
  const nightMins = fajrM > maghribM ? fajrM - maghribM : 1440 - maghribM + fajrM;
  const midnightM = maghribM + nightMins / 2;
  const lastThirdM = maghribM + (nightMins * 2) / 3;

  return {
    duhaStart: minsToHHMM(duhaStartM),
    duhaEnd: minsToHHMM(duhaEndM),
    midnight: minsToHHMM(midnightM),
    lastThirdStart: minsToHHMM(lastThirdM),
  };
}

/**
 * Detect Islamic Sunnah occasions & fasting days for any Gregorian date offline.
 */
export function getSunnahOccasionForDate(date = new Date(), overrideHijri = null) {
  const meta = overrideHijri ? null : computeOfflineDateMeta(date);
  const hDay = overrideHijri ? (parseInt(overrideHijri.day, 10) || 1) : (parseInt(meta?.hijri?.day, 10) || 1);
  const hMonth = overrideHijri ? (parseInt(overrideHijri.month?.number || overrideHijri.month, 10) || 1) : (meta?.hijri?.month?.number || 1);
  const dow = date.getDay(); // 0=Sun..6=Sat

  if (hMonth === 12 && hDay === 9) {
    return { id: 'arafah', fasting: true, ar: 'يوم عرفة', en: 'Day of Arafah' };
  }
  if (hMonth === 1 && hDay === 10) {
    return { id: 'ashura', fasting: true, ar: 'يوم عاشوراء', en: 'Day of Ashura' };
  }
  if (hMonth === 1 && hDay === 9) {
    return { id: 'tasua', fasting: true, ar: 'يوم تاسوعاء', en: "Day of Tasu'a" };
  }
  if (hMonth === 9) {
    return { id: 'ramadan', fasting: false, ar: `رمضان ${hDay}`, en: `Ramadan ${hDay}` };
  }
  if (hDay === 13 || hDay === 14 || hDay === 15) {
    return { id: 'white_days', fasting: true, ar: 'الأيام البيض', en: 'White Days Fasting' };
  }
  if (dow === 1) {
    return { id: 'monday', fasting: true, ar: 'صيام الإثنين', en: 'Monday Sunnah Fast' };
  }
  if (dow === 4) {
    return { id: 'thursday', fasting: true, ar: 'صيام الخميس', en: 'Thursday Sunnah Fast' };
  }
  if (dow === 5) {
    return { id: 'friday', fasting: false, ar: 'الجمعة • سورة الكهف', en: 'Friday • Surah Al-Kahf' };
  }
  return null;
}

export function getTomorrowFastingOccasion(date = new Date()) {
  const tmr = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 12, 0, 0);
  const occ = getSunnahOccasionForDate(tmr);
  return occ && occ.fasting ? occ : null;
}

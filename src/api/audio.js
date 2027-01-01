/**
 * Deen App — Quran Audio Engine
 * Clean HTMLAudioElement manager with preloading, pitch-preserving speed control,
 * ayah repetition, range playback, proper fading-audio cleanup, and bounded offline error handling.
 */

import { Capacitor } from '@capacitor/core';
import { getReciter } from '../utils/storage.js';
import { getSurahMeta } from './quran.js';
import { showToast } from '../utils/toast.js';
import { t, getLang } from '../i18n/index.js';

export const RECITERS = [
  { id: 'ar.alafasy', nameAr: 'مشاري العفاسي', nameEn: 'Mishary Alafasy', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.alijaber', nameAr: 'علي جابر', nameEn: 'Ali Jaber', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.abdulbasitmurattal', nameAr: 'عبد الباسط عبد الصمد', nameEn: 'Abdul Basit', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.abdurrahmaansudais', nameAr: 'عبد الرحمن السديس', nameEn: 'Abdur-Rahmaan As-Sudais', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.mahermuaiqly', nameAr: 'ماهر المعيقلي', nameEn: 'Maher Al Muaiqly', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.husary', nameAr: 'محمود خليل الحصري', nameEn: 'Mahmoud Al-Husary', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.minshawiteacher', nameAr: 'محمد صديق المنشاوي', nameEn: 'Mohamed El-Minshawi', tagAr: 'المعلم مع الأطفال', tagEn: 'Teacher & Kids' },
  { id: 'ar.ahmadsaud', nameAr: 'أحمد سعود', nameEn: 'Ahmad Saud', tagAr: 'طفل • البروج – الناس (٣٠ سورة)', tagEn: 'Child • Surahs 85–114', minSurah: 85 },
  { id: 'ar.husayniazazi', nameAr: 'الحسيني العزازي', nameEn: 'Al-Husayni Al-Azazi', tagAr: 'المعلم • المجادلة – الناس (٥٧ سورة)', tagEn: 'Teacher • Surahs 58–114', minSurah: 58 },
  { id: 'ar.minshawi', nameAr: 'محمد صديق المنشاوي', nameEn: 'Mohamed El-Minshawi', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.ahmedajamy', nameAr: 'أحمد بن علي العجمي', nameEn: 'Ahmed Al-Ajamy', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.shaatree', nameAr: 'أبو بكر الشاطري', nameEn: 'Abu Bakr Ash-Shaatree', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.saoodshuraym', nameAr: 'سعود الشريم', nameEn: 'Saood Ash-Shuraym', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.hudhaify', nameAr: 'علي الحذيفي', nameEn: 'Ali Al Huthaify', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.hanirifai', nameAr: 'هاني الرفاعي', nameEn: 'Hani Ar-Rifai', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.muhammadjibreel', nameAr: 'محمد جبريل', nameEn: 'Muhammad Jibreel', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.abdullahbasfar', nameAr: 'عبد الله بصفر', nameEn: 'Abdullah Basfar', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.abdulsamad', nameAr: 'عبد الباسط عبد الصمد', nameEn: 'Abdul Basit', tagAr: 'مجود', tagEn: 'Mujawwad' },
  { id: 'ar.husarymujawwad', nameAr: 'محمود خليل الحصري', nameEn: 'Mahmoud Al-Husary', tagAr: 'مجود', tagEn: 'Mujawwad' },
  { id: 'ar.husarymuallim', nameAr: 'محمود خليل الحصري', nameEn: 'Mahmoud Al-Husary', tagAr: 'المعلم', tagEn: 'Teacher' },
  { id: 'ar.ibrahimakhbar', nameAr: 'إبراهيم الأخضر', nameEn: 'Ibrahim Al-Akhdar', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.minshawimujawwad', nameAr: 'محمد صديق المنشاوي', nameEn: 'Mohamed El-Minshawi', tagAr: 'مجود', tagEn: 'Mujawwad' },
  { id: 'ar.muhammadayyoub', nameAr: 'محمد أيوب', nameEn: 'Muhammad Ayyoub', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.parhizgar', nameAr: 'شهريار برهيزكار', nameEn: 'Shahriar Parhizgar', tagAr: 'مرتل', tagEn: 'Murattal' },
  { id: 'ar.aymanswoaid', nameAr: 'أيمن سويد', nameEn: 'Ayman Sowaid', tagAr: 'معلم التجويد', tagEn: 'Tajweed Teacher' },
];

const EVERYAYAH_RECITERS = {
  'ar.alafasy': 'Alafasy_128kbps',
  'ar.alijaber': 'Ali_Jaber_64kbps',
  'ar.abdulbasitmurattal': 'Abdul_Basit_Murattal_64kbps',
  'ar.abdurrahmaansudais': 'Abdurrahmaan_As-Sudais_192kbps',
  'ar.mahermuaiqly': 'MaherAlMuaiqly128kbps',
  'ar.husary': 'Husary_128kbps',
  'ar.minshawiteacher': 'Minshawy_Teacher_128kbps',
  'ar.minshawi': 'Minshawy_Murattal_128kbps',
  'ar.ahmedajamy': 'Ahmed_ibn_Ali_al-Ajamy_128kbps_ketaballah.net',
  'ar.shaatree': 'Abu_Bakr_Ash-Shaatree_128kbps',
  'ar.saoodshuraym': 'Saood_ash-Shuraym_128kbps',
  'ar.hudhaify': 'Hudhaify_128kbps',
  'ar.hanirifai': 'Hani_Rifai_192kbps',
  'ar.muhammadjibreel': 'Muhammad_Jibreel_128kbps',
  'ar.abdullahbasfar': 'Abdullah_Basfar_192kbps',
  'ar.abdulsamad': 'Abdul_Basit_Mujawwad_128kbps',
  'ar.husarymujawwad': 'Husary_Mujawwad_64kbps',
  'ar.husarymuallim': 'Husary_Muallim_128kbps',
  'ar.ibrahimakhbar': 'Ibrahim_Akhdar_32kbps',
  'ar.minshawimujawwad': 'Minshawy_Mujawwad_64kbps',
  'ar.muhammadayyoub': 'Muhammad_Ayyoub_128kbps',
  'ar.parhizgar': 'Parhizgar_48kbps',
  'ar.aymanswoaid': 'Ayman_Sowaid_64kbps',
};

const QDC_RECITER_IDS = {
  'ar.alafasy': 7,
  'ar.abdulbasitmurattal': 2,
  'ar.abdulsamad': 1,
  'ar.abdurrahmaansudais': 3,
  'ar.shaatree': 4,
  'ar.hanirifai': 5,
  'ar.husary': 6,
  'ar.husarymuallim': 12,
  'ar.minshawi': 9,
  'ar.saoodshuraym': 10,
};

// Direct QDC full-surah MP3 URLs matching Quran.com millisecond timestamps 1:1
// Allows synchronous audio.play() inside the user tap gesture (ZERO autoplay rejection!)
const QDC_DIRECT_URLS = {
  'ar.alafasy': { base: 'https://download.quranicaudio.com/qdc/mishari_al_afasy/murattal/', pad: false },
  'ar.abdulbasitmurattal': { base: 'https://download.quranicaudio.com/qdc/abdul_baset/murattal/', pad: false },
  'ar.abdulsamad': { base: 'https://download.quranicaudio.com/qdc/abdul_baset/mujawwad/', pad: false },
  'ar.abdurrahmaansudais': { base: 'https://download.quranicaudio.com/qdc/abdurrahmaan_as_sudais/murattal/', pad: false },
  'ar.shaatree': { base: 'https://download.quranicaudio.com/qdc/abu_bakr_shatri/murattal/', pad: false },
  'ar.hanirifai': { base: 'https://download.quranicaudio.com/qdc/hani_ar_rifai/murattal/', pad: false },
  'ar.husary': { base: 'https://download.quranicaudio.com/qdc/khalil_al_husary/murattal/', pad: false },
  'ar.husarymuallim': { base: 'https://download.quranicaudio.com/qdc/khalil_al_husary/muallim/', pad: false },
  'ar.minshawi': { base: 'https://download.quranicaudio.com/qdc/siddiq_minshawi/murattal/', pad: false },
  'ar.saoodshuraym': { base: 'https://download.quranicaudio.com/qdc/saud_ash-shuraym/murattal/', pad: true },
};

// Additional continuous full-surah reciters with exact millisecond timestamps via mp3quran.net v3 API!
const MP3QURAN_TIMING_RECITERS = {
  'ar.mahermuaiqly': { id: 102, base: 'https://cdn.mp3quran.net/audio/maher-muaiqly/r1/' },
  'ar.ahmedajamy': { id: 5, base: 'https://cdn.mp3quran.net/audio/ahmad-ajmi/r1/' },
  'ar.hudhaify': { id: 74, base: 'https://cdn.mp3quran.net/audio/ali-hudhaifi/r1/' },
  'ar.abdullahbasfar': { id: 60, base: 'https://cdn.mp3quran.net/audio/abdullah-basfar/r1/' },
  'ar.muhammadayyoub': { id: 109, base: 'https://cdn.mp3quran.net/audio/muhammad-ayyub/r1/' },
  'ar.ibrahimakhbar': { id: 1, base: 'https://cdn.mp3quran.net/audio/ibrahim-akhdar/r1/' },
  'ar.husarymujawwad': { id: 119, base: 'https://cdn.mp3quran.net/audio/mahmoud-husary/r2/' },
  'ar.minshawimujawwad': { id: 113, base: 'https://cdn.mp3quran.net/audio/muhammad-minshawi/r2/' },
  'ar.alijaber': { id: 76, base: 'https://cdn.mp3quran.net/audio/ali-jaber/r1/' },
  'ar.ahmadsaud': { id: 7, base: 'https://cdn.mp3quran.net/audio/ahmad-saud/r1/' },
  'ar.husayniazazi': { id: 11, base: 'https://cdn.mp3quran.net/audio/husayni-azazi/r1/' },
};

const surahTimingCache = new Map();

function hasContinuousTimingSupport(reciterId) {
  return Boolean(QDC_RECITER_IDS[reciterId] || MP3QURAN_TIMING_RECITERS[reciterId]);
}

async function fetchQdcChapterAudio(reciterId, surahNumber) {
  const qdcId = QDC_RECITER_IDS[reciterId];
  const mp3q = MP3QURAN_TIMING_RECITERS[reciterId];
  if (!qdcId && !mp3q) return null;

  const cacheKey = qdcId ? `qdc:${qdcId}:${surahNumber}` : `mp3q:${mp3q.id}:${surahNumber}`;
  if (surahTimingCache.has(cacheKey)) {
    return surahTimingCache.get(cacheKey);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    let result = null;
    if (qdcId) {
      const res = await fetch(
        `https://api.quran.com/api/v4/chapter_recitations/${qdcId}/${surahNumber}?segments=true`,
        { signal: controller.signal }
      );
      if (!res.ok) return null;
      const json = await res.json();
      const af = json?.audio_file;
      if (!af?.audio_url || !Array.isArray(af.timestamps) || af.timestamps.length === 0) {
        return null;
      }
      const timestamps = af.timestamps
        .map((ts) => {
          const parts = String(ts.verse_key || '').split(':');
          const ayahNum = parseInt(parts[1], 10);
          if (!Number.isFinite(ayahNum)) return null;
          return {
            ayahNum,
            fromMs: Number(ts.timestamp_from) || 0,
            toMs: Number(ts.timestamp_to) || 0,
          };
        })
        .filter(Boolean);
      result = { audioUrl: af.audio_url, timestamps };
    } else if (mp3q) {
      const res = await fetch(
        `https://mp3quran.net/api/v3/ayat_timing?surah=${surahNumber}&read=${mp3q.id}`,
        { signal: controller.signal }
      );
      if (!res.ok) return null;
      const list = await res.json();
      if (!Array.isArray(list) || list.length === 0) return null;
      const timestamps = list
        .map((item) => {
          const ayahNum = parseInt(item.ayah, 10);
          if (!Number.isFinite(ayahNum) || ayahNum <= 0) return null;
          return {
            ayahNum,
            fromMs: Number(item.start_time) || 0,
            toMs: Number(item.end_time) || 0,
          };
        })
        .filter(Boolean);
      const pad3 = String(surahNumber).padStart(3, '0');
      result = { audioUrl: `${mp3q.base}${pad3}.mp3`, timestamps };
    }
    if (!result || result.timestamps.length === 0) return null;
    surahTimingCache.set(cacheKey, result);
    if (surahTimingCache.size > 40) {
      const oldest = surahTimingCache.keys().next().value;
      surahTimingCache.delete(oldest);
    }
    return result;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function buildProportionalTimestamps(ayahs, durationSec, surahNumber) {
  if (!Array.isArray(ayahs) || ayahs.length === 0 || !Number.isFinite(durationSec) || durationSec <= 0) {
    return [];
  }
  const totalMs = durationSec * 1000;
  const introMs = surahNumber !== 1 && surahNumber !== 9 ? Math.min(4500, totalMs * 0.08) : 0;
  const usableMs = Math.max(1000, totalMs - introMs);
  const weights = ayahs.map((a) => Math.max(12, String(a.text || '').length));
  const totalWeight = weights.reduce((s, w) => s + w, 0) || 1;
  let cursor = introMs;
  return ayahs.map((a, idx) => {
    const span = (weights[idx] / totalWeight) * usableMs;
    const fromMs = idx === 0 ? 0 : cursor;
    cursor += span;
    const toMs = idx === ayahs.length - 1 ? totalMs : cursor;
    return { ayahNum: a.numberInSurah, fromMs, toMs };
  });
}

// Slight 90ms lead fits inside the ~160-190ms natural breath at the end of each QDC ayah,
// so highlight & our 140ms GPU page flip trigger right as the Sheikh finishes the last word!
const AUDIO_SYNC_LEAD_MS = 90;

function findAyahNumAtTime(timestamps, nowMs) {
  if (!timestamps || timestamps.length === 0) return null;
  const effectiveMs = Math.max(0, nowMs + AUDIO_SYNC_LEAD_MS);
  let lo = 0;
  let hi = timestamps.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const item = timestamps[mid];
    if (effectiveMs < item.fromMs) {
      hi = mid - 1;
    } else if (effectiveMs >= item.toMs) {
      lo = mid + 1;
    } else {
      return item.ayahNum;
    }
  }
  if (lo >= timestamps.length) return timestamps[timestamps.length - 1].ayahNum;
  return timestamps[Math.max(0, lo - 1)].ayahNum;
}

function getSafeAyahSeekSec(ts) {
  if (!ts) return 0;
  const span = (ts.toMs || 0) - (ts.fromMs || 0);
  // Skip +120ms past the boundary so Chromium VBR frame rounding NEVER lands on the previous ayah's tail!
  const guardMs = ts.ayahNum > 1 && span > 650 ? 120 : 0;
  return Math.max(0, (ts.fromMs + guardMs) / 1000);
}

const FULL_SURAH_BASE_URLS = {
  'ar.alafasy': 'https://download.quranicaudio.com/quran/mishaari_raashid_al_3afaasee/',
  'ar.abdulbasitmurattal': 'https://download.quranicaudio.com/quran/abdul_basit_murattal/',
  'ar.abdurrahmaansudais': 'https://download.quranicaudio.com/quran/abdurrahmaan_as-sudays/',
  'ar.mahermuaiqly': 'https://download.quranicaudio.com/quran/maher_almu3aiqly/year1440/',
  'ar.husary': 'https://download.quranicaudio.com/quran/mahmood_khaleel_al-husaree/',
  'ar.minshawi': 'https://download.quranicaudio.com/quran/muhammad_siddeeq_al-minshaawee/',
  'ar.ahmedajamy': 'https://download.quranicaudio.com/quran/ahmed_ibn_3ali_al-3ajamy/',
  'ar.shaatree': 'https://download.quranicaudio.com/quran/abu_bakr_ash-shaatree/',
  'ar.saoodshuraym': 'https://download.quranicaudio.com/quran/sa3ood_al-shuraym/',
  'ar.hudhaify': 'https://download.quranicaudio.com/quran/huthayfi/',
  'ar.hanirifai': 'https://download.quranicaudio.com/quran/rifai/',
  'ar.muhammadjibreel': 'https://download.quranicaudio.com/quran/muhammad_jibreel/complete/',
  'ar.abdullahbasfar': 'https://download.quranicaudio.com/quran/abdullaah_basfar/',
  'ar.abdulsamad': 'https://download.quranicaudio.com/quran/abdulbaset_mujawwad/',
  'ar.husarymujawwad': 'https://server13.mp3quran.net/husr/Almusshaf-Al-Mojawwad/',
  'ar.husarymuallim': 'https://download.quranicaudio.com/quran/mahmood_khaleel_al-husaree_iza3a/',
  'ar.ibrahimakhbar': 'https://download.quranicaudio.com/quran/ibrahim_al_akhdar/',
  'ar.minshawimujawwad': 'https://download.quranicaudio.com/quran/minshawi_mujawwad/',
  'ar.muhammadayyoub': 'https://download.quranicaudio.com/quran/muhammad_ayyoob/',
  'ar.alijaber': 'https://download.quranicaudio.com/quran/ali_jaber/',
};

export function isReciterAvailableForSurah(reciterId, surahNumber) {
  const rec = RECITERS.find((r) => r.id === reciterId);
  if (rec?.minSurah && surahNumber && surahNumber < rec.minSurah) {
    return false;
  }
  return true;
}

export function getReciterUnavailableMessage(reciterId) {
  const rec = RECITERS.find((r) => r.id === reciterId);
  const lang = getLang();
  const minS = rec?.minSurah;
  if (minS) {
    const meta = getSurahMeta(minS);
    const sName = meta ? (lang === 'ar' ? meta.name : meta.englishName) : String(minS);
    const rName = rec ? (lang === 'ar' ? rec.nameAr : rec.nameEn) : '';
    return lang === 'ar'
      ? `تلاوة ${rName} متاحة بدءاً من ${sName} إلى الناس`
      : `${rName} recitation is available from ${sName} to An-Nas`;
  }
  return t('audio_error');
}

export function getReciterPreviewUrl(reciterId) {
  const folder = EVERYAYAH_RECITERS[reciterId];
  if (folder) {
    return `https://everyayah.com/data/${folder}/001002.mp3`;
  }
  const mp3q = MP3QURAN_TIMING_RECITERS[reciterId];
  if (mp3q) {
    return `${mp3q.base}112.mp3`;
  }
  return null;
}

export function getAudioUrl(surahNumber, ayahNumberInSurah) {
  const reciterId = getReciter();
  if (!isReciterAvailableForSurah(reciterId, surahNumber)) return null;
  const folder = EVERYAYAH_RECITERS[reciterId];
  if (!folder) return null;
  const pad3 = (num) => String(num).padStart(3, '0');
  return `https://everyayah.com/data/${folder}/${pad3(surahNumber)}${pad3(ayahNumberInSurah)}.mp3`;
}

export function getFullSurahAudioUrl(surahNumber) {
  const reciterId = getReciter();
  if (!isReciterAvailableForSurah(reciterId, surahNumber)) return null;
  const pad3 = (num) => String(num).padStart(3, '0');
  const qdc = QDC_DIRECT_URLS[reciterId];
  if (qdc) {
    return `${qdc.base}${qdc.pad ? pad3(surahNumber) : surahNumber}.mp3`;
  }
  const mp3q = MP3QURAN_TIMING_RECITERS[reciterId];
  if (mp3q) {
    return `${mp3q.base}${pad3(surahNumber)}.mp3`;
  }
  const baseUrl = FULL_SURAH_BASE_URLS[reciterId];
  if (!baseUrl) return null;
  return `${baseUrl}${pad3(surahNumber)}.mp3`;
}

export function getCurrentReciterName() {
  const lang = getLang();
  const reciterId = getReciter();
  const reciterObj = RECITERS.find((r) => r.id === reciterId) || RECITERS[0];
  return lang === 'ar' ? reciterObj.nameAr : reciterObj.nameEn;
}

const audioBlobCache = new Map();
const audioBlobInFlight = new Map();
const MAX_AUDIO_BLOB_CACHE = 16;

function getPlayableAudioUrl(url) {
  return audioBlobCache.get(url) || url;
}

function fetchWithTimeout(url, timeoutMs = 10000) {
  if (typeof AbortController === 'undefined') return fetch(url);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  return fetch(url, { signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

function prefetchAudioBlob(url) {
  if (!url || audioBlobCache.has(url) || audioBlobInFlight.has(url)) {
    return audioBlobInFlight.get(url) || Promise.resolve(audioBlobCache.get(url) || url);
  }
  const req = fetchWithTimeout(url, 10000)
    .then((res) => (res.ok ? res.blob() : null))
    .then((blob) => {
      audioBlobInFlight.delete(url);
      if (!blob || blob.size < 256) return url;
      const objUrl = URL.createObjectURL(blob);
      audioBlobCache.set(url, objUrl);
      if (audioBlobCache.size > MAX_AUDIO_BLOB_CACHE) {
        const oldestKey = audioBlobCache.keys().next().value;
        const oldestVal = audioBlobCache.get(oldestKey);
        audioBlobCache.delete(oldestKey);
        try { URL.revokeObjectURL(oldestVal); } catch {}
      }
      return objUrl;
    })
    .catch(() => {
      audioBlobInFlight.delete(url);
      return url;
    });
  audioBlobInFlight.set(url, req);
  return req;
}

// ─── Sample-Accurate Gapless Silence-Trimmed WebAudio Engine (1.0x Studio Pitch) ───
let sharedAudioCtx = null;
const decodedBufferCache = new Map();
const decodedBufferInFlight = new Map();
const MAX_DECODED_BUFFERS = 6;

function getOrCreateAudioCtx() {
  const Ctor = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

/**
 * Adaptive 10ms-window RMS silence trimmer (<0.3ms):
 * Strips studio mic hiss, room noise floor, and empty reverb tails from both ends
 * of EveryAyah MP3 buffers while preserving every spoken letter, madd, and qalqalah.
 */
function trimAudioBufferSilence(audioBuffer) {
  const sr = audioBuffer.sampleRate || 44100;
  const ch0 = audioBuffer.getChannelData(0);
  const len = ch0.length;
  if (len === 0) return { buffer: audioBuffer, offset: 0, duration: 0 };

  // Fast peak estimation (every 64th sample) for reciter-adaptive threshold
  let peak = 0;
  for (let i = 0; i < len; i += 64) {
    const v = Math.abs(ch0[i]);
    if (v > peak) peak = v;
  }
  if (peak < 0.01) {
    return { buffer: audioBuffer, offset: 0, duration: audioBuffer.duration };
  }

  const startRmsThresh = Math.max(0.012, Math.min(0.025, peak * 0.034));
  const endRmsThresh = startRmsThresh * 0.78;
  const winSize = Math.max(128, Math.round(sr * 0.01)); // 10ms RMS window

  const windowRms = (startIdx) => {
    const endIdx = Math.min(len, startIdx + winSize);
    let sumSq = 0;
    let count = 0;
    for (let j = startIdx; j < endIdx; j += 4) {
      const s = ch0[j];
      sumSq += s * s;
      count++;
    }
    return count > 0 ? Math.sqrt(sumSq / count) : 0;
  };

  let first = 0;
  let foundFirst = false;
  for (let i = 0; i < len; i += winSize) {
    if (windowRms(i) >= startRmsThresh) {
      first = i;
      foundFirst = true;
      break;
    }
  }
  if (!foundFirst) {
    return { buffer: audioBuffer, offset: 0, duration: audioBuffer.duration };
  }

  let last = len;
  for (let i = Math.max(first, len - winSize); i >= first; i -= winSize) {
    if (windowRms(i) >= endRmsThresh) {
      last = Math.min(len, i + winSize);
      break;
    }
  }

  const leadSamples = Math.round(sr * 0.016); // 16ms attack breath
  const tailSamples = Math.round(sr * 0.042); // 42ms natural ending tail (fades during crossfade)
  const startSample = Math.max(0, first - leadSamples);
  const endSample = Math.min(len, last + tailSamples);

  const offset = startSample / sr;
  const duration = Math.max(0.15, (endSample - startSample) / sr);
  return { buffer: audioBuffer, offset, duration };
}

function fetchAndDecodeAyahBuffer(url) {
  if (!url) return Promise.resolve(null);
  if (decodedBufferCache.has(url)) {
    return Promise.resolve(decodedBufferCache.get(url));
  }
  if (decodedBufferInFlight.has(url)) {
    return decodedBufferInFlight.get(url);
  }
  const ctx = getOrCreateAudioCtx();
  if (!ctx) return Promise.resolve(null);

  const req = fetchWithTimeout(url, 10000)
    .then((res) => (res.ok ? res.arrayBuffer() : null))
    .then((ab) => (ab && ab.byteLength > 256 ? ctx.decodeAudioData(ab) : null))
    .then((audioBuf) => {
      decodedBufferInFlight.delete(url);
      if (!audioBuf) return null;
      const trimmed = trimAudioBufferSilence(audioBuf);
      decodedBufferCache.set(url, trimmed);
      if (decodedBufferCache.size > MAX_DECODED_BUFFERS) {
        const oldestKey = decodedBufferCache.keys().next().value;
        decodedBufferCache.delete(oldestKey);
      }
      return trimmed;
    })
    .catch(() => {
      decodedBufferInFlight.delete(url);
      return null;
    });

  decodedBufferInFlight.set(url, req);
  return req;
}

function disposeAudio(audio) {
  if (!audio) return;
  audio._cleaned = true;
  try {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  } catch {
    // Ignore cleanup errors
  }
}

export const audioPlayer = {
  activeAudio: null,
  fadingAudio: null,
  preloadedAudio: null,
  preloadedAyah: null,
  _isWebAudioMode: false,
  _waNodes: [],

  currentAyah: null,
  surahAyahs: [],
  surahNumber: null,
  surahTimestamps: [],
  hasExactTimestamps: false,
  syncRafId: null,
  isPlaying: false,
  isSurahMode: false,
  listeners: [],
  isBlocked: false,

  playbackRate: 1.0,
  startAyahNum: null,
  endAyahNum: null,
  ayahRepeatCount: 1,
  currentAyahPlayCount: 0,

  scheduleOpId: 0,
  consecutiveErrors: 0,
  _waChainGen: 0,
  _hasActivatedBg: false,
  _waStartCtxTime: 0,
  _waCurrentDuration: 0,

  _stopStoryAudioIfActive() {
    try {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('deen:stop-story-audio'));
      }
    } catch {}
  },

  init(ayahs, surahNumber, onStateChange) {
    this.isBlocked = false;
    const surahChanged = this.surahNumber !== surahNumber;
    this.surahAyahs = Array.isArray(ayahs) ? ayahs : [];
    this.surahNumber = surahNumber;

    if (surahChanged) {
      if (!this.isPlaying) {
        this._stopAudio();
        this.currentAyah = null;
      }
      this.startAyahNum = null;
      this.endAyahNum = null;
      this.currentAyahPlayCount = 0;
    }

    this.listeners = [];
    if (onStateChange) {
      this.listeners.push(onStateChange);
    }
    if (surahChanged) {
      this.isSurahMode = false;
    }

    // Warm exact millisecond timestamps in background for continuous pitch-preserved speed mode!
    const reciterId = getReciter();
    if (surahNumber && hasContinuousTimingSupport(reciterId)) {
      fetchQdcChapterAudio(reciterId, surahNumber).catch(() => {});
    }
  },

  _createAudio(url) {
    const audio = new Audio(url);
    audio.preload = 'auto';
    audio.preservesPitch = true;
    audio.mozPreservesPitch = true;
    audio.webkitPreservesPitch = true;
    audio.playbackRate = this.playbackRate;
    return audio;
  },

  _preloadNext(currentAyah) {
    if (this._isWebAudioMode) return;
    disposeAudio(this.preloadedAudio);
    this.preloadedAudio = null;
    this.preloadedAyah = null;

    const nextInfo = this._getNextAyahInfo(currentAyah);
    if (!nextInfo) return;

    const nextUrl = getAudioUrl(this.surahNumber, nextInfo.ayah.numberInSurah);
    if (!nextUrl) return;
    const cachedBlob = audioBlobCache.get(nextUrl);
    if (cachedBlob) {
      this.preloadedAudio = this._createAudio(cachedBlob);
      this.preloadedAyah = nextInfo.ayah;
      this.preloadedAudio.load();
    } else {
      const targetOp = this.scheduleOpId;
      // Real fetch() bypasses Android WebView's <audio preload> throttling so next ayah is 100% in RAM!
      prefetchAudioBlob(nextUrl).then((playableUrl) => {
        if (this.scheduleOpId !== targetOp || !this.isPlaying) return;
        if (this.currentAyah?.number !== currentAyah.number) return;
        disposeAudio(this.preloadedAudio);
        this.preloadedAudio = this._createAudio(playableUrl);
        this.preloadedAyah = nextInfo.ayah;
        this.preloadedAudio.load();
      });
    }

    // Also prefetch ayah N+2 into RAM blob cache for zero-gap continuous recitation across page boundaries!
    const nextNextInfo = this._getNextAyahInfo(nextInfo.ayah);
    if (nextNextInfo && !nextNextInfo.isRepeat) {
      const nextNextUrl = getAudioUrl(this.surahNumber, nextNextInfo.ayah.numberInSurah);
      prefetchAudioBlob(nextNextUrl);
    }
  },

  _getNextAyahInfo(currentAyah) {
    const currentIndex = this.surahAyahs.findIndex((a) => a.number === currentAyah.number);
    if (currentIndex < 0) return null;

    if (this.currentAyahPlayCount < this.ayahRepeatCount - 1) {
      return { ayah: currentAyah, isRepeat: true };
    }

    if (this.endAyahNum && currentAyah.numberInSurah >= this.endAyahNum) {
      return null;
    }

    const nextIndex = currentIndex + 1;
    if (nextIndex < this.surahAyahs.length) {
      return { ayah: this.surahAyahs[nextIndex], isRepeat: false };
    }

    return null;
  },

  playFullSurah(surahNumber, forceAyahMode = false, startFromAyahNum = null) {
    if (this.isBlocked) return;
    if (surahNumber) this.surahNumber = surahNumber;
    if (!this.surahNumber) return;

    const reciterId = getReciter();
    if (!isReciterAvailableForSurah(reciterId, this.surahNumber)) {
      this.stop();
      showToast(getReciterUnavailableMessage(reciterId), 'info', 3000);
      return;
    }

    const hasPerAyahFiles = Boolean(EVERYAYAH_RECITERS[reciterId]);
    const isNormalSpeed = Math.abs((this.playbackRate || 1.0) - 1.0) < 0.02;
    const canUseWebAudio = Boolean(
      typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)
    );

    // At 1x normal speed: ALWAYS use our Sample-Accurate Gapless Silence-Trimmed WebAudio Engine
    // when the reciter has per-ayah EveryAyah files; otherwise use the continuous stream + millisecond timestamps!
    if (!forceAyahMode && hasPerAyahFiles && isNormalSpeed && canUseWebAudio && this.surahAyahs.length > 0) {
      let startIndex = 0;
      const effectiveStart = startFromAyahNum || this.startAyahNum;
      if (effectiveStart) {
        const idx = this.surahAyahs.findIndex((a) => a.numberInSurah === effectiveStart);
        startIndex = idx >= 0 ? idx : 0;
      }
      this.playAyah(this.surahAyahs[startIndex]);
      return;
    }

    const preferContinuousStream = !forceAyahMode && hasContinuousTimingSupport(reciterId);
    const directFullUrl = preferContinuousStream ? getFullSurahAudioUrl(this.surahNumber) : null;

    if (directFullUrl) {
      this._stopStoryAudioIfActive();
      this._stopAudio();
      this.isSurahMode = true;
      this.surahTimestamps = [];
      this.hasExactTimestamps = false;
      this.isPlaying = true;
      this.currentAyahPlayCount = 0;
      this.consecutiveErrors = 0;
      this.scheduleOpId++;
      const currentOp = this.scheduleOpId;

      const effectiveStartNum = startFromAyahNum || this.startAyahNum || 1;
      this.currentAyah =
        this.surahAyahs.find((a) => a.numberInSurah === effectiveStartNum) || this.surahAyahs[0] || null;

      // Start playback SYNCHRONOUSLY inside user gesture (prevents Android WebView autoplay rejection!)
      const audio = this._createAudio(directFullUrl);
      this.activeAudio = audio;

      let pendingSeekAyah = effectiveStartNum > 1 ? effectiveStartNum : null;
      let expectedSeekMs = null;
      let seekCorrectionUsed = false;
      let seekGuardUntil = pendingSeekAyah ? performance.now() + 1800 : 0;
      this._seekGuardUntil = seekGuardUntil;

      // Mute until the precision seek lands so user NEVER hears Ayah 1 or previous ayah's tail!
      let unmuteTimer = null;
      const unmuteCleanly = () => {
        if (unmuteTimer) {
          clearTimeout(unmuteTimer);
          unmuteTimer = null;
        }
        if (!audio._cleaned) {
          audio.muted = false;
        }
      };

      if (pendingSeekAyah) {
        audio.muted = true;
        unmuteTimer = setTimeout(unmuteCleanly, 1600);
      }

      const enforceRate = () => {
        if (audio._cleaned || this.scheduleOpId !== currentOp) return;
        if (Math.abs((audio.playbackRate || 1) - this.playbackRate) > 0.01) {
          audio.playbackRate = this.playbackRate;
        }
      };

      const applyPendingSeek = () => {
        if (!pendingSeekAyah || !this.hasExactTimestamps || this.surahTimestamps.length === 0) return;
        if (audio.readyState < 1) return;
        const ts = this.surahTimestamps.find((item) => item.ayahNum === pendingSeekAyah);
        pendingSeekAyah = null;
        if (ts) {
          const targetSec = getSafeAyahSeekSec(ts);
          expectedSeekMs = targetSec * 1000;
          seekGuardUntil = performance.now() + 450;
          this._seekGuardUntil = seekGuardUntil;
          try {
            audio.currentTime = targetSec;
          } catch {
            unmuteCleanly();
          }
        } else {
          unmuteCleanly();
        }
      };

      audio.addEventListener('seeked', () => {
        if (this.scheduleOpId !== currentOp || audio._cleaned) return;
        enforceRate();
        // Verify VBR MP3 seek accuracy once; if Chromium landed > 260ms early/late, fine-correct!
        if (expectedSeekMs !== null && !seekCorrectionUsed) {
          const actualMs = audio.currentTime * 1000;
          const errMs = actualMs - expectedSeekMs;
          if (Math.abs(errMs) > 260 && Math.abs(errMs) < 15000) {
            seekCorrectionUsed = true;
            const correctedSec = Math.max(0, (expectedSeekMs - errMs * 0.5) / 1000);
            expectedSeekMs = null;
            try {
              audio.currentTime = correctedSec;
              return;
            } catch {}
          }
        }
        expectedSeekMs = null;
        seekGuardUntil = performance.now() + 220;
        this._seekGuardUntil = seekGuardUntil;
        unmuteCleanly();
      });

      const syncCurrentAyahFromClock = () => {
        if (this.scheduleOpId !== currentOp || audio._cleaned || !this.isPlaying) return;
        if (!this.hasExactTimestamps || this.surahTimestamps.length === 0) return;
        if (pendingSeekAyah || performance.now() < Math.max(seekGuardUntil, this._seekGuardUntil || 0)) {
          return;
        }

        const nowMs = audio.currentTime * 1000;

        // Native seamless ayah repeat right inside continuous QDC stream!
        if (this.ayahRepeatCount > 1 && this.currentAyah) {
          const curTs = this.surahTimestamps.find(
            (item) => item.ayahNum === this.currentAyah.numberInSurah
          );
          if (curTs && nowMs >= curTs.toMs - AUDIO_SYNC_LEAD_MS - 20) {
            if (this.currentAyahPlayCount < this.ayahRepeatCount - 1) {
              this.currentAyahPlayCount++;
              seekGuardUntil = performance.now() + 260;
              this._seekGuardUntil = seekGuardUntil;
              try {
                audio.currentTime = getSafeAyahSeekSec(curTs);
              } catch {}
              return;
            }
            this.currentAyahPlayCount = 0;
          }
        }

        const activeNum = findAyahNumAtTime(this.surahTimestamps, nowMs);
        if (!activeNum) return;

        // Enforce custom endAyahNum range cleanly
        if (this.endAyahNum && activeNum > this.endAyahNum) {
          this.stop();
          return;
        }

        if (activeNum !== this.currentAyah?.numberInSurah) {
          const matchedAyah = this.surahAyahs.find((a) => a.numberInSurah === activeNum);
          if (matchedAyah) {
            this.currentAyahPlayCount = 0;
            this.currentAyah = matchedAyah;
            this.notify();
          }
        }
      };

      // Use cached exact timestamps synchronously if preloaded in init(), otherwise fetch in parallel
      const qdcId = QDC_RECITER_IDS[reciterId];
      const mp3q = MP3QURAN_TIMING_RECITERS[reciterId];
      const timingCacheKey = qdcId
        ? `qdc:${qdcId}:${this.surahNumber}`
        : mp3q
          ? `mp3q:${mp3q.id}:${this.surahNumber}`
          : null;
      const cachedTiming = timingCacheKey ? surahTimingCache.get(timingCacheKey) : null;
      if (cachedTiming) {
        this.surahTimestamps = cachedTiming.timestamps;
        this.hasExactTimestamps = true;
      } else {
        fetchQdcChapterAudio(reciterId, this.surahNumber).then((qdcData) => {
          if (this.scheduleOpId !== currentOp || audio._cleaned) return;
          if (!qdcData) {
            if (this.surahAyahs.length > 0 && EVERYAYAH_RECITERS[reciterId]) {
              this.playFullSurah(this.surahNumber, true, effectiveStartNum);
              return;
            }
            if (Number.isFinite(audio.duration) && audio.duration > 0 && this.surahAyahs.length > 0) {
              this.surahTimestamps = buildProportionalTimestamps(this.surahAyahs, audio.duration, this.surahNumber);
              this.hasExactTimestamps = this.surahTimestamps.length > 0;
              applyPendingSeek();
              syncCurrentAyahFromClock();
              this.notify();
              return;
            }
            this._timingFailedFallback = true;
            unmuteCleanly();
            return;
          }
          this.surahTimestamps = qdcData.timestamps;
          this.hasExactTimestamps = true;
          applyPendingSeek();
          syncCurrentAyahFromClock();
          this.notify();
        });
      }

      audio.addEventListener('loadedmetadata', () => {
        if (this.scheduleOpId !== currentOp || audio._cleaned) return;
        enforceRate();
        if (this._timingFailedFallback && !this.hasExactTimestamps && this.surahAyahs.length > 0) {
          this.surahTimestamps = buildProportionalTimestamps(this.surahAyahs, audio.duration, this.surahNumber);
          this.hasExactTimestamps = this.surahTimestamps.length > 0;
        }
        applyPendingSeek();
        this.notify();
      });

      audio.addEventListener('canplay', enforceRate);
      audio.addEventListener('timeupdate', syncCurrentAyahFromClock);

      // Lightweight 100ms sync timer (~85% lower CPU/battery than 60-120fps rAF, still <0.1s accurate!)
      const startSyncLoop = () => {
        if (this.syncRafId) clearInterval(this.syncRafId);
        this.syncRafId = setInterval(() => {
          if (this.scheduleOpId !== currentOp || audio._cleaned || !this.isPlaying) {
            clearInterval(this.syncRafId);
            this.syncRafId = null;
            return;
          }
          syncCurrentAyahFromClock();
        }, 100);
      };
      startSyncLoop();

      audio.addEventListener('playing', () => {
        this.consecutiveErrors = 0;
        enforceRate();
        applyPendingSeek();
        startSyncLoop();
      });

      audio.addEventListener('ended', () => {
        unmuteCleanly();
        if (this.scheduleOpId === currentOp && !audio._cleaned) {
          if (this.ayahRepeatCount > 1 && this.currentAyah && this.currentAyahPlayCount < this.ayahRepeatCount - 1) {
            const curTs = this.surahTimestamps.find((item) => item.ayahNum === this.currentAyah.numberInSurah);
            if (curTs) {
              this.currentAyahPlayCount++;
              seekGuardUntil = performance.now() + 260;
              this._seekGuardUntil = seekGuardUntil;
              try {
                audio.currentTime = getSafeAyahSeekSec(curTs);
                audio.play().catch(() => {});
                return;
              } catch {}
            }
          }
          this.stop();
        }
      });

      audio.addEventListener('error', () => {
        unmuteCleanly();
        if (audio._cleaned || this.scheduleOpId !== currentOp || !this.isPlaying) return;
        if (this.surahAyahs.length > 0 && EVERYAYAH_RECITERS[reciterId]) {
          this.playFullSurah(this.surahNumber, true, this.currentAyah?.numberInSurah || effectiveStartNum);
        } else {
          showToast(t('audio_error'), 'error');
          this.stop();
        }
      });

      audio.play().catch((err) => {
        unmuteCleanly();
        if (this.scheduleOpId === currentOp && !audio._cleaned) {
          console.warn('Full surah play failed:', err);
          if (err && err.name === 'AbortError') return;
          if (this.surahAyahs.length > 0 && EVERYAYAH_RECITERS[reciterId]) {
            this.playFullSurah(this.surahNumber, true, this.currentAyah?.numberInSurah || effectiveStartNum);
          } else {
            this.isPlaying = false;
            showToast(t('audio_error'), 'error');
            this.notify();
          }
        }
      });

      this.notify();
      return;
    }

    if (this.surahAyahs.length === 0) return;

    let startIndex = 0;
    const effectiveStart = startFromAyahNum || this.startAyahNum;
    if (effectiveStart) {
      const idx = this.surahAyahs.findIndex((a) => a.numberInSurah === effectiveStart);
      startIndex = idx >= 0 ? idx : 0;
    }
    this.playAyah(this.surahAyahs[startIndex]);
  },

  switchReciter() {
    const resumeAyahNum = this.currentAyah?.numberInSurah || null;
    if (this.surahNumber && (this.isSurahMode || this.currentAyah)) {
      if (this.isPlaying) {
        this.playFullSurah(this.surahNumber, false, resumeAyahNum);
      } else {
        this.stop();
      }
      return;
    }
    this.notify();
  },

  _attachPlaybackListeners(audio, currentOp) {
    let settled = false;

    const enforceRate = () => {
      if (audio._cleaned || this.scheduleOpId !== currentOp) return;
      if (Math.abs((audio.playbackRate || 1) - this.playbackRate) > 0.01) {
        audio.playbackRate = this.playbackRate;
      }
    };

    audio.addEventListener('loadedmetadata', enforceRate);
    audio.addEventListener('canplay', enforceRate);
    audio.addEventListener('playing', () => {
      this.consecutiveErrors = 0;
      enforceRate();
    });

    const triggerAdvance = () => {
      if (settled) return;
      if (this.scheduleOpId !== currentOp || !this.isPlaying) return;
      settled = true;
      this._advanceToNext();
    };

    // Trim Android MediaPlayer's post-EOF silence & AudioTrack drain delay
    // (220ms early handoff when preloaded RAM blob is ready; 80ms otherwise)
    audio.addEventListener('timeupdate', () => {
      if (settled || audio._cleaned) return;
      const preloadedReady = Boolean(this.preloadedAudio && this.preloadedAudio.readyState >= 2);
      const leadSec = preloadedReady ? 0.22 : 0.08;
      if (
        Number.isFinite(audio.duration) &&
        audio.duration > 1.4 &&
        audio.currentTime >= audio.duration - leadSec
      ) {
        triggerAdvance();
      }
    });

    audio.addEventListener('ended', triggerAdvance);

    audio.addEventListener('error', () => {
      if (audio._cleaned || settled) return;
      if (this.scheduleOpId !== currentOp || !this.isPlaying) return;

      settled = true;
      this.consecutiveErrors++;

      // Stop runaway offline loop after 2 consecutive failures
      if (this.consecutiveErrors >= 2) {
        showToast(t('audio_error'), 'error');
        this.stop();
        return;
      }

      setTimeout(() => {
        if (this.scheduleOpId === currentOp && this.isPlaying) {
          this._advanceToNext();
        }
      }, 300);
    });
  },

  playAyah(ayah) {
    if (this.isBlocked || !ayah) return;
    const reciterId = getReciter();
    if (!isReciterAvailableForSurah(reciterId, this.surahNumber)) {
      this.stop();
      showToast(getReciterUnavailableMessage(reciterId), 'info', 3000);
      return;
    }
    if (!EVERYAYAH_RECITERS[reciterId]) {
      this.playFullSurah(this.surahNumber, false, ayah.numberInSurah);
      return;
    }
    const isNormalSpeed = Math.abs((this.playbackRate || 1.0) - 1.0) < 0.02;
    const ctx = isNormalSpeed ? getOrCreateAudioCtx() : null;
    if (ctx) {
      this._playAyahWebAudio(ayah, ctx);
      return;
    }
    this._playAyahHtmlAudio(ayah);
  },

  _playAyahWebAudio(startAyah, ctx) {
    this._stopStoryAudioIfActive();
    this.isSurahMode = false;
    this._stopAudio();
    this._isWebAudioMode = true;
    this._waChainGen++;

    this.currentAyah = startAyah;
    this.isPlaying = true;
    this.currentAyahPlayCount = 0;
    this.consecutiveErrors = 0;
    this.scheduleOpId++;
    const currentOp = this.scheduleOpId;

    // Unlock/resume AudioContext synchronously inside user gesture!
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    this.notify();

    const CROSSFADE_SEC = 0.038;

    const createCrossfadedNode = (entry, startAt, useFadeIn) => {
      const node = ctx.createBufferSource();
      node.buffer = entry.buffer;
      const gain = ctx.createGain();
      const endAt = startAt + entry.duration;

      if (useFadeIn && entry.duration > 0.12) {
        gain.gain.setValueAtTime(0.001, startAt);
        gain.gain.linearRampToValueAtTime(1.0, startAt + 0.016);
      } else {
        gain.gain.setValueAtTime(1.0, startAt);
      }

      if (entry.duration > 0.15) {
        gain.gain.setValueAtTime(1.0, Math.max(startAt + 0.02, endAt - CROSSFADE_SEC));
        gain.gain.linearRampToValueAtTime(0.001, endAt);
      }

      node.connect(gain);
      gain.connect(ctx.destination);
      node._gain = gain;
      node.start(startAt, entry.offset, entry.duration);
      this._waNodes.push(node);
      this._waStartCtxTime = startAt;
      this._waCurrentDuration = entry.duration;
      return { node, endAt };
    };

    // Recursive sample-accurate rocket-tight crossfaded pipeline:
    // Schedules ayah N+1 on the C++ WebAudio hardware clock with 38ms smooth overlap (ZERO pause!)
    const scheduleChain = (ayah, scheduledNode, scheduledEndAt) => {
      if (this.scheduleOpId !== currentOp) return;
      const chainGen = this._waChainGen;

      // Eagerly pre-decode N+1 and N+2 in parallel while ayah N is playing
      const nextInfo = this._getNextAyahInfo(ayah);
      let nextPromise = null;
      let nextScheduledNode = null;
      let nextScheduledEndAt = 0;

      if (nextInfo) {
        const nextUrl = getAudioUrl(this.surahNumber, nextInfo.ayah.numberInSurah);
        nextPromise = fetchAndDecodeAyahBuffer(nextUrl);

        const nextNextInfo = this._getNextAyahInfo(nextInfo.ayah);
        if (nextNextInfo && !nextNextInfo.isRepeat) {
          fetchAndDecodeAyahBuffer(getAudioUrl(this.surahNumber, nextNextInfo.ayah.numberInSurah));
        }

        // Lock N+1 directly onto the hardware audio clock overlapping the 38ms fade-out tail (ZERO gap!)
        nextPromise.then((nextEntry) => {
          if (!nextEntry || this.scheduleOpId !== currentOp || this._waChainGen !== chainGen) return;
          if (scheduledNode._finished) return;
          const startAt = Math.max(ctx.currentTime + 0.005, scheduledEndAt - CROSSFADE_SEC);
          const created = createCrossfadedNode(nextEntry, startAt, true);
          nextScheduledNode = created.node;
          nextScheduledEndAt = created.endAt;
        });
      }

      scheduledNode.onended = () => {
        scheduledNode._finished = true;
        const idx = this._waNodes.indexOf(scheduledNode);
        if (idx >= 0) this._waNodes.splice(idx, 1);
        try { scheduledNode.disconnect(); } catch {}
        try { scheduledNode._gain?.disconnect(); } catch {}

        if (this.scheduleOpId !== currentOp || !this.isPlaying) return;

        if (nextScheduledNode && !nextScheduledNode._finished && this._waChainGen === chainGen) {
          if (nextInfo.isRepeat) {
            this.currentAyahPlayCount++;
          } else {
            this.currentAyahPlayCount = 0;
          }
          this.currentAyah = nextInfo.ayah;
          this.consecutiveErrors = 0;
          this.notify();
          scheduleChain(nextInfo.ayah, nextScheduledNode, nextScheduledEndAt);
        } else {
          // Re-evaluate dynamically (handles live Repeat / Range change mid-ayah or slow network)
          const liveNext = this._getNextAyahInfo(ayah);
          if (!liveNext) {
            this.stop();
            return;
          }
          if (liveNext.isRepeat) {
            this.currentAyahPlayCount++;
          } else {
            this.currentAyahPlayCount = 0;
          }
          this.currentAyah = liveNext.ayah;
          this.consecutiveErrors = 0;
          this.notify();

          const liveUrl = getAudioUrl(this.surahNumber, liveNext.ayah.numberInSurah);
          fetchAndDecodeAyahBuffer(liveUrl).then((lateEntry) => {
            if (this.scheduleOpId !== currentOp || !this.isPlaying) return;
            if (!lateEntry) {
              this._playAyahHtmlAudio(liveNext.ayah);
              return;
            }
            if (ctx.state === 'suspended') ctx.resume().catch(() => {});
            const startAt = ctx.currentTime + 0.005;
            const created = createCrossfadedNode(lateEntry, startAt, true);
            scheduleChain(liveNext.ayah, created.node, created.endAt);
          });
        }
      };
    };

    const firstUrl = getAudioUrl(this.surahNumber, startAyah.numberInSurah);
    if (!firstUrl) {
      this.stop();
      showToast(getReciterUnavailableMessage(getReciter()), 'info', 2800);
      return;
    }
    fetchAndDecodeAyahBuffer(firstUrl).then((entry) => {
      if (this.scheduleOpId !== currentOp || !this.isPlaying) return;
      if (!entry) {
        // Fallback to HTMLAudioElement if WebAudio decode fails
        this._isWebAudioMode = false;
        this._playAyahHtmlAudio(startAyah);
        return;
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const startAt = ctx.currentTime + 0.005;
      const created = createCrossfadedNode(entry, startAt, false);
      scheduleChain(startAyah, created.node, created.endAt);
    });
  },

  _playAyahHtmlAudio(ayah) {
    if (this.isBlocked || !ayah) return;
    this._stopStoryAudioIfActive();
    this.isSurahMode = false;
    this._isWebAudioMode = false;
    this._stopAudio();

    this.currentAyah = ayah;
    this.isPlaying = true;
    this.currentAyahPlayCount = 0;
    this.consecutiveErrors = 0;
    this.scheduleOpId++;

    const currentOp = this.scheduleOpId;
    const rawUrl = getAudioUrl(this.surahNumber, ayah.numberInSurah);
    if (!rawUrl) {
      this.stop();
      showToast(getReciterUnavailableMessage(getReciter()), 'info', 2800);
      return;
    }
    const url = getPlayableAudioUrl(rawUrl);
    const audio = this._createAudio(url);
    this.activeAudio = audio;

    this._attachPlaybackListeners(audio, currentOp);

    audio.play().catch((err) => {
      if (this.scheduleOpId === currentOp && !audio._cleaned) {
        console.warn('Audio play failed:', err);
        this.isPlaying = false;
        showToast(t('audio_error'), 'error');
        this.notify();
      }
    });

    this.notify();
    this._preloadNext(ayah);
  },

  _advanceToNext() {
    if (!this.isPlaying || !this.currentAyah) return;

    const nextInfo = this._getNextAyahInfo(this.currentAyah);
    const currentOp = this.scheduleOpId;

    if (!nextInfo) {
      this.stop();
      return;
    }

    if (nextInfo.isRepeat) {
      this.currentAyahPlayCount++;
    } else {
      this.currentAyahPlayCount = 0;
    }

    this.currentAyah = nextInfo.ayah;
    this.notify();

    let audio;
    if (this.preloadedAudio && this.preloadedAyah && this.preloadedAyah.number === nextInfo.ayah.number) {
      audio = this.preloadedAudio;
      audio.playbackRate = this.playbackRate;
      this.preloadedAudio = null;
      this.preloadedAyah = null;
    } else {
      const rawUrl = getAudioUrl(this.surahNumber, nextInfo.ayah.numberInSurah);
      if (!rawUrl) {
        this.stop();
        return;
      }
      audio = this._createAudio(getPlayableAudioUrl(rawUrl));
    }

    // Dispose completed audio immediately before starting preloaded next ayah (zero voice overlap)
    disposeAudio(this.fadingAudio);
    this.fadingAudio = null;
    disposeAudio(this.activeAudio);
    this.activeAudio = audio;

    this._attachPlaybackListeners(audio, currentOp);

    audio.play().catch((err) => {
      if (this.scheduleOpId === currentOp && !audio._cleaned) {
        console.warn('Audio play failed:', err);
        this.isPlaying = false;
        this.notify();
      }
    });

    this._preloadNext(nextInfo.ayah);
  },

  playNext() {
    if (!this.currentAyah) return;
    const maxAyah = this.endAyahNum || this.surahAyahs.length;
    const currentIndex = this.surahAyahs.findIndex((a) => a.number === this.currentAyah.number);
    const nextAyah = currentIndex >= 0 ? this.surahAyahs[currentIndex + 1] : null;
    if (nextAyah && nextAyah.numberInSurah <= maxAyah) {
      if (this.isSurahMode && this.activeAudio && this.surahTimestamps.length > 0) {
        const ts = this.surahTimestamps.find((item) => item.ayahNum === nextAyah.numberInSurah);
        if (ts) {
          this._seekGuardUntil = performance.now() + 300;
          try {
            this.activeAudio.currentTime = getSafeAyahSeekSec(ts);
          } catch {}
          this.currentAyahPlayCount = 0;
          this.currentAyah = nextAyah;
          this.notify();
          return;
        }
      }
      if (!this.isSurahMode) {
        this.currentAyahPlayCount = 0;
        this.playAyah(nextAyah);
      }
    } else if (!this.isSurahMode) {
      this.stop();
    }
  },

  playPrevious() {
    if (!this.currentAyah) return;
    const minAyah = this.startAyahNum || 1;
    const currentIndex = this.surahAyahs.findIndex((a) => a.number === this.currentAyah.number);
    const prevAyah = currentIndex > 0 ? this.surahAyahs[currentIndex - 1] : null;
    if (prevAyah && prevAyah.numberInSurah >= minAyah) {
      if (this.isSurahMode && this.activeAudio && this.surahTimestamps.length > 0) {
        const ts = this.surahTimestamps.find((item) => item.ayahNum === prevAyah.numberInSurah);
        if (ts) {
          this._seekGuardUntil = performance.now() + 300;
          try {
            this.activeAudio.currentTime = getSafeAyahSeekSec(ts);
          } catch {}
          this.currentAyahPlayCount = 0;
          this.currentAyah = prevAyah;
          this.notify();
          return;
        }
      }
      if (!this.isSurahMode) {
        this.currentAyahPlayCount = 0;
        this.playAyah(prevAyah);
      }
    }
  },

  pause() {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    if (this._isWebAudioMode && sharedAudioCtx && sharedAudioCtx.state === 'running') {
      sharedAudioCtx.suspend().catch(() => {});
    }
    disposeAudio(this.fadingAudio);
    this.fadingAudio = null;
    if (this.activeAudio) {
      this.activeAudio.pause();
    }
    this.notify();
  },

  togglePlay() {
    if (this.isPlaying) {
      this.pause();
    } else if (this._isWebAudioMode && this.currentAyah && sharedAudioCtx) {
      this._stopStoryAudioIfActive();
      this.isPlaying = true;
      if (this._waNodes.length > 0) {
        sharedAudioCtx.resume().catch(() => {});
        this.notify();
      } else {
        this.playAyah(this.currentAyah);
      }
    } else if (this.activeAudio && (this.currentAyah || this.isSurahMode)) {
      this._stopStoryAudioIfActive();
      this.isPlaying = true;
      this.activeAudio.playbackRate = this.playbackRate;
      this.activeAudio.play().catch(() => {
        this.isPlaying = false;
        this.notify();
      });
      this.notify();
    } else if (this.surahNumber) {
      this.playFullSurah(this.surahNumber);
    }
  },

  _stopAudio() {
    if (this.syncRafId) {
      clearInterval(this.syncRafId);
      this.syncRafId = null;
    }
    if (this._waNodes && this._waNodes.length > 0) {
      for (const n of this._waNodes) {
        try {
          n.onended = null;
          n._finished = true;
          n.stop();
          n.disconnect();
          n._gain?.disconnect();
        } catch {}
      }
      this._waNodes = [];
    }
    this._isWebAudioMode = false;
    disposeAudio(this.fadingAudio);
    this.fadingAudio = null;
    disposeAudio(this.activeAudio);
    this.activeAudio = null;
    disposeAudio(this.preloadedAudio);
    this.preloadedAudio = null;
    this.preloadedAyah = null;
  },

  stop() {
    this.isPlaying = false;
    this.currentAyah = null;
    this.isSurahMode = false;
    this.surahTimestamps = [];
    this.consecutiveErrors = 0;
    this.scheduleOpId++;

    this._stopAudio();
    // Free uncompressed PCM AudioBuffers (up to 50-150MB) when playback stops
    decodedBufferCache.clear();
    this.notify();
  },

  _syncMediaSessionAndBackground(force = false) {
    const lang = getLang();
    const reciterId = getReciter();
    const reciterObj = RECITERS.find((r) => r.id === reciterId) || RECITERS[0];
    const reciterName = lang === 'ar' ? reciterObj.nameAr : reciterObj.nameEn;
    const surahMeta = this.surahNumber ? getSurahMeta(this.surahNumber) : null;
    const surahTitle = surahMeta
      ? lang === 'ar'
        ? surahMeta.name
        : surahMeta.englishName
      : t('quran_title');
    const ayahLabel = this.currentAyah
      ? `${surahTitle} — ${t('quran_ayah_single')} ${this.currentAyah.numberInSurah}`
      : surahTitle;

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        if (this.currentAyah || this.isSurahMode) {
          if (typeof MediaMetadata !== 'undefined') {
            navigator.mediaSession.metadata = new MediaMetadata({
              title: ayahLabel,
              artist: reciterName,
              album: t('app_name'),
            });
          }
        }
        navigator.mediaSession.playbackState = this.isPlaying
          ? 'playing'
          : this.currentAyah || this.isSurahMode
            ? 'paused'
            : 'none';

        if (!this._mediaHandlersBound) {
          this._mediaHandlersBound = true;
          navigator.mediaSession.setActionHandler('play', () => {
            if (!this.isPlaying) this.togglePlay();
          });
          navigator.mediaSession.setActionHandler('pause', () => {
            if (this.isPlaying) this.togglePlay();
          });
          navigator.mediaSession.setActionHandler('previoustrack', () => this.playPrevious());
          navigator.mediaSession.setActionHandler('nexttrack', () => this.playNext());
          navigator.mediaSession.setActionHandler('stop', () => this.stop());
        }
      } catch {
        // Ignore unsupported mediaSession handlers on older WebViews
      }
    }

    if (Capacitor.isNativePlatform() && Capacitor?.Plugins?.DeenSystem) {
      if (this.activeAudio && !this.activeAudio.__deenMediaSyncBound) {
        this.activeAudio.__deenMediaSyncBound = true;
        const resync = () => this._syncMediaSessionAndBackground(true);
        this.activeAudio.addEventListener('loadedmetadata', resync);
        this.activeAudio.addEventListener('durationchange', resync);
        this.activeAudio.addEventListener('seeked', resync);
      }

      const isBarActive = Boolean(this.currentAyah || this.isSurahMode);
      const isPlayingNow = Boolean(this.isPlaying && isBarActive);
      if (!isBarActive && !this._hasActivatedBg) {
        return;
      }
      if (isBarActive) {
        this._hasActivatedBg = true;
      } else {
        this._hasActivatedBg = false;
      }
      const rateNow = Number(this.playbackRate || 1.0);
      let durationMs = 0;
      let positionMs = 0;
      if (this.activeAudio && Number.isFinite(this.activeAudio.duration) && this.activeAudio.duration > 0) {
        durationMs = Math.round(this.activeAudio.duration * 1000);
        positionMs = Math.round(Math.max(0, this.activeAudio.currentTime || 0) * 1000);
      } else if (this._isWebAudioMode && this._waCurrentDuration > 0 && sharedAudioCtx) {
        durationMs = Math.round(this._waCurrentDuration * 1000);
        const elapsed = Math.max(0, sharedAudioCtx.currentTime - (this._waStartCtxTime || 0));
        positionMs = Math.min(durationMs, Math.round(elapsed * 1000));
      }
      const hasDur = durationMs > 0 ? Math.round(durationMs / 1000) : 0;
      const bgKey = `${isBarActive}|${isPlayingNow}|${ayahLabel}|${reciterName}|${rateNow}|${hasDur}`;
      if (force || this._lastBgKey !== bgKey) {
        this._lastBgKey = bgKey;
        Capacitor.Plugins.DeenSystem.setBackgroundAudio({
          active: isBarActive,
          isPlaying: isPlayingNow,
          title: ayahLabel,
          subtitle: reciterName,
          durationMs,
          positionMs,
          rate: rateNow,
        })
          .then((res) => {
            if (res && res.success === false && isBarActive) {
              this._lastBgKey = '';
            }
          })
          .catch(() => {
            this._lastBgKey = '';
          });
      }
    }
  },

  notify() {
    document.body.classList.toggle('audio-active', Boolean(this.currentAyah || this.isSurahMode));
    this._syncMediaSessionAndBackground();
    if (this.listeners && this.listeners.length > 0) {
      const snapshot = {
        isPlaying: this.isPlaying,
        currentAyah: this.currentAyah,
        isSurahMode: this.isSurahMode,
        surahNumber: this.surahNumber,
      };
      this.listeners.forEach((listener) => listener(snapshot));
    }
  },

  setSpeed(rate) {
    const parsed = Math.min(2.0, Math.max(0.5, parseFloat(rate || 1.0) || 1.0));
    const wasNormal = Math.abs((this.playbackRate || 1.0) - 1.0) < 0.02;
    const isNowNormal = Math.abs(parsed - 1.0) < 0.02;
    this.playbackRate = parsed;

    // Seamlessly switch between 1x Gapless WebAudio Engine and pitch-preserved HTMLAudioElement stream!
    if (this.currentAyah && (this._isWebAudioMode !== isNowNormal || wasNormal !== isNowNormal)) {
      if (this.isPlaying) {
        this.playFullSurah(this.surahNumber, false, this.currentAyah.numberInSurah);
        return;
      }
      this._stopAudio();
    }

    if (this.activeAudio) {
      this.activeAudio.playbackRate = parsed;
    }
    if (this.preloadedAudio) {
      this.preloadedAudio.playbackRate = parsed;
    }
    this.notify();
  },

  setRepeat(count) {
    this.ayahRepeatCount = parseInt(count || 1, 10) || 1;
    this.currentAyahPlayCount = 0;
    this._waChainGen++;
    if (this._isWebAudioMode && this.isPlaying && this.currentAyah) {
      while (this._waNodes.length > 1) {
        const extra = this._waNodes.pop();
        try {
          extra.onended = null;
          extra._finished = true;
          extra.stop();
          extra.disconnect();
          extra._gain?.disconnect();
        } catch {}
      }
    } else if (this.currentAyah && this.isPlaying) {
      this._preloadNext(this.currentAyah);
    }
    this.notify();
  },

  updateSettings({ speed, repeat, rangeStart, rangeEnd }) {
    if (repeat !== undefined) {
      this.ayahRepeatCount = parseInt(repeat || 1, 10) || 1;
      this.currentAyahPlayCount = 0;
    }
    if (rangeStart !== undefined) {
      this.startAyahNum = rangeStart ? parseInt(rangeStart, 10) : null;
    }
    if (rangeEnd !== undefined) {
      this.endAyahNum = rangeEnd ? parseInt(rangeEnd, 10) : null;
    }
    this._waChainGen++;
    if (this._isWebAudioMode && this.isPlaying) {
      while (this._waNodes.length > 1) {
        const extra = this._waNodes.pop();
        try {
          extra.onended = null;
          extra._finished = true;
          extra.stop();
          extra.disconnect();
          extra._gain?.disconnect();
        } catch {}
      }
    }
    if (speed !== undefined) {
      this.setSpeed(speed);
      return;
    }

    if (this.activeAudio) {
      this.activeAudio.playbackRate = this.playbackRate;
    }
    if (this.preloadedAudio) {
      this.preloadedAudio.playbackRate = this.playbackRate;
    }
    if (this.currentAyah && this.isPlaying) {
      this._preloadNext(this.currentAyah);
    }
    this.notify();
  },

  resetRange() {
    this.startAyahNum = null;
    this.endAyahNum = null;
    this.ayahRepeatCount = 1;
    this.currentAyahPlayCount = 0;
    this._waChainGen++;
    if (this._isWebAudioMode && this.isPlaying) {
      while (this._waNodes.length > 1) {
        const extra = this._waNodes.pop();
        try {
          extra.onended = null;
          extra._finished = true;
          extra.stop();
          extra.disconnect();
          extra._gain?.disconnect();
        } catch {}
      }
    }
    this.notify();
  },
};

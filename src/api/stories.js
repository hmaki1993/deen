/**
 * دين (Deen) — Prophets' Stories & Sheikh Audio API
 * Powered by:
 * - mohammed-2-5/islamic-library-data (MIT) — 25 Prophets (Adult & Kids, AR & EN)
 * - 4i8/QuranBot (qasas.json) — 48 MP3 episodes by Sheikh Nabil Al-Awadi & Dr. Tareq Al-Suwaidan
 */

import { Capacitor } from '@capacitor/core';
import { SURAH_META_LIST } from '../utils/quran-metadata.js';
import { normalizeArabicWords } from '../utils/arabic.js';
import { storyNarrator } from '../utils/story-tts.js';
import { showToast } from '../utils/toast.js';
import { getLang } from '../i18n/index.js';

export const PROPHETS_INDEX = [
  {
    id: 'adam',
    order: 1,
    nameAr: 'آدم عليه السلام',
    nameEn: 'Adam (peace be upon him)',
    summaryAr: 'أبو البشرية، خلقه الله بيده من طين ونفخ فيه من روحه، وعلّمه الأسماء كلها، وأسجد له الملائكة',
    summaryEn: 'Father of humanity, created by Allah from clay, taught all the names, and honored by the angels',
    ululAzm: false,
    audioIds: [3, 20, 21, 22, 23],
  },
  {
    id: 'idris',
    order: 2,
    nameAr: 'إدريس عليه السلام',
    nameEn: 'Idris (Enoch)',
    summaryAr: 'أول من خطّ بالقلم، صدّيق نبي، رفعه الله مكاناً علياً',
    summaryEn: 'First to write with the pen, truthful prophet, raised to a high station by Allah',
    ululAzm: false,
    audioIds: [2, 24],
  },
  {
    id: 'nuh',
    order: 3,
    nameAr: 'نوح عليه السلام',
    nameEn: 'Nuh (Noah)',
    summaryAr: 'أول الرسل إلى أهل الأرض، دعا قومه ٩٥٠ عاماً وصنع الفلك بأمر الله',
    summaryEn: 'First messenger to mankind, called his people for 950 years and built the Ark',
    ululAzm: true,
    audioIds: [2, 24, 25],
  },
  {
    id: 'hud',
    order: 4,
    nameAr: 'هود عليه السلام',
    nameEn: 'Hud',
    summaryAr: 'نبي عربي أُرسل إلى قوم عاد بالأحقاف، أهلك الله المكذبين بالريح الصرصر',
    summaryEn: 'Sent to the mighty tribe of Ad in Al-Ahqaf; the deniers were destroyed by a fierce wind',
    ululAzm: false,
    audioIds: [16, 26],
  },
  {
    id: 'salih',
    order: 5,
    nameAr: 'صالح عليه السلام',
    nameEn: 'Salih',
    summaryAr: 'أُرسل إلى قوم ثمود في الحِجر، وآتاه الله معجزة الناقة التي خرجت من الصخرة',
    summaryEn: 'Sent to Thamud with the miraculous she-camel emerging from solid rock',
    ululAzm: false,
    audioIds: [10, 27, 28],
  },
  {
    id: 'ibrahim',
    order: 6,
    nameAr: 'إبراهيم عليه السلام',
    nameEn: 'Ibrahim (Abraham)',
    summaryAr: 'خليل الرحمن وأبو الأنبياء، حطّم الأصنام ونجاه الله من النار وبنى الكعبة المشرفة',
    summaryEn: 'Friend of Allah and father of prophets; saved from the fire and built the Kaaba',
    ululAzm: true,
    audioIds: [1, 29, 30, 31],
  },
  {
    id: 'lut',
    order: 7,
    nameAr: 'لوط عليه السلام',
    nameEn: 'Lut (Lot)',
    summaryAr: 'ابن أخي إبراهيم، بعثه الله إلى أهل سدوم ونجّاه وأهله إلا امرأته',
    summaryEn: 'Nephew of Ibrahim, sent to Sodom and saved with his believing family',
    ululAzm: false,
    audioIds: [12, 32, 33],
  },
  {
    id: 'ismail',
    order: 8,
    nameAr: 'إسماعيل عليه السلام',
    nameEn: 'Ismail (Ishmael)',
    summaryAr: 'الذبيح الصابر، تفجّر زمزم عند قدميه وشارك أباه إبراهيم في بناء الكعبة',
    summaryEn: 'The patient son, Zamzam sprang beneath his feet and he helped build the Kaaba',
    ululAzm: false,
    audioIds: [30, 31],
  },
  {
    id: 'ishaq',
    order: 9,
    nameAr: 'إسحاق عليه السلام',
    nameEn: 'Ishaq (Isaac)',
    summaryAr: 'البشارة الإلهية لإبراهيم وسارة على كبر، ومن نسله يعقوب والأسباط',
    summaryEn: 'Glad tidings to Ibrahim and Sarah in old age; forefather of Yaqub and the tribes',
    ululAzm: false,
    audioIds: [1],
  },
  {
    id: 'yaqub',
    order: 10,
    nameAr: 'يعقوب عليه السلام',
    nameEn: 'Yaqub (Jacob)',
    summaryAr: 'إسرائيل بن إسحاق، ضرب أروع مثال في الصبر الجميل وحسن الظن بالله',
    summaryEn: 'Israel son of Ishaq; exemplar of beautiful patience and unwavering trust in Allah',
    ululAzm: false,
    audioIds: [17, 34, 36, 37],
  },
  {
    id: 'yusuf',
    order: 11,
    nameAr: 'يوسف عليه السلام',
    nameEn: 'Yusuf (Joseph)',
    summaryAr: 'أحسن القصص: من البئر والسجن إلى خزائن الأرض، وعفا عن إخوته',
    summaryEn: 'Best of stories: from the well and prison to Egypt’s treasury, forgiving his brothers',
    ululAzm: false,
    audioIds: [17, 34, 35, 36, 37],
  },
  {
    id: 'ayyub',
    order: 12,
    nameAr: 'أيوب عليه السلام',
    nameEn: 'Ayyub (Job)',
    summaryAr: 'إمام الصابرين، ابتُلي في ماله وولده وجسده فصبر وشكر حتى كشف الله ضره',
    summaryEn: 'Paragon of patience through severe trials in wealth, family, and health',
    ululAzm: false,
    audioIds: [5, 38],
  },
  {
    id: 'dhul_kifl',
    order: 13,
    nameAr: 'ذو الكفل عليه السلام',
    nameEn: 'Dhul-Kifl',
    summaryAr: 'نبي من الصابرين الأخيار، تكفّل بالقيام بالحق والقضاء بالعدل بين الناس',
    summaryEn: 'Righteous, patient prophet who upheld justice and fulfilled every covenant',
    ululAzm: false,
    audioIds: [],
  },
  {
    id: 'shuaib',
    order: 14,
    nameAr: 'شعيب عليه السلام',
    nameEn: 'Shuaib',
    summaryAr: 'خطيب الأنبياء، دعا أهل مدين إلى التوحيد والعدل في المكيال والميزان',
    summaryEn: 'Orator of the prophets, called Midian to monotheism and fair trade',
    ululAzm: false,
    audioIds: [9, 40],
  },
  {
    id: 'musa',
    order: 15,
    nameAr: 'موسى عليه السلام',
    nameEn: 'Musa (Moses)',
    summaryAr: 'كليم الله وأكثر الأنبياء ذكراً في القرآن، واجه فرعون وأنقذ بني إسرائيل',
    summaryEn: 'Spoke directly with Allah; confronted Pharaoh and delivered the Children of Israel',
    ululAzm: true,
    audioIds: [15, 4, 41, 42, 43, 44, 45],
  },
  {
    id: 'harun',
    order: 16,
    nameAr: 'هارون عليه السلام',
    nameEn: 'Harun (Aaron)',
    summaryAr: 'أخو موسى ووزيره الفصيح، شدّ الله به أزر أخيه في دعوة فرعون',
    summaryEn: 'Eloquent brother and partner of Musa in his mission before Pharaoh',
    ululAzm: false,
    audioIds: [15, 43, 44, 45],
  },
  {
    id: 'dawud',
    order: 17,
    nameAr: 'داود عليه السلام',
    nameEn: 'Dawud (David)',
    summaryAr: 'جمع الله له الملك والنبوة والزبور، وألان له الحديد وسبّحت معه الجبال والطير',
    summaryEn: 'Granted kingship, prophethood, the Zabur, softened iron, and mountains praising with him',
    ululAzm: false,
    audioIds: [6, 46],
  },
  {
    id: 'sulaiman',
    order: 18,
    nameAr: 'سليمان عليه السلام',
    nameEn: 'Sulaiman (Solomon)',
    summaryAr: 'ورث داود وآتاه الله ملكاً عظيماً؛ علّمه منطق الطير وسخّر له الريح والجن',
    summaryEn: 'Taught the speech of birds, and given command over the wind and jinn',
    ululAzm: false,
    audioIds: [8, 47],
  },
  {
    id: 'ilyas',
    order: 19,
    nameAr: 'إلياس عليه السلام',
    nameEn: 'Ilyas (Elijah)',
    summaryAr: 'دعا قومه في بعلبك إلى ترك عبادة الصنم بعل وعبادة الله أحسن الخالقين',
    summaryEn: 'Called his people in Baalbek away from idol worship to Allah alone',
    ululAzm: false,
    audioIds: [],
  },
  {
    id: 'alyasa',
    order: 20,
    nameAr: 'اليسع عليه السلام',
    nameEn: 'Al-Yasa (Elisha)',
    summaryAr: 'خلف إلياس عليه السلام في دعوة بني إسرائيل وفضّله الله على العالمين',
    summaryEn: 'Succeeded Ilyas in guiding the Children of Israel with steadfastness',
    ululAzm: false,
    audioIds: [],
  },
  {
    id: 'yunus',
    order: 21,
    nameAr: 'يونس عليه السلام',
    nameEn: 'Yunus (Jonah)',
    summaryAr: 'ذو النون، نادى في الظلمات لا إله إلا أنت سبحانك إني كنت من الظالمين',
    summaryEn: 'Companion of the whale who called from the depths of darkness and was saved',
    ululAzm: false,
    audioIds: [19, 39],
  },
  {
    id: 'zakariyya',
    order: 22,
    nameAr: 'زكريا عليه السلام',
    nameEn: 'Zakariyya (Zechariah)',
    summaryAr: 'كافل مريم عليها السلام، دعا ربه خفياً فبشّره الله بيحيى على كبر سنه',
    summaryEn: 'Guardian of Maryam, blessed with Yahya in old age after sincere prayer',
    ululAzm: false,
    audioIds: [7, 48],
  },
  {
    id: 'yahya',
    order: 23,
    nameAr: 'يحيى عليه السلام',
    nameEn: 'Yahya (John)',
    summaryAr: 'آتاه الله الحكم صبياً وحناناً وزكاةً وكان تقياً وبراً بوالديه',
    summaryEn: 'Granted wisdom in childhood, purity, compassion, and devotion to his parents',
    ululAzm: false,
    audioIds: [7, 48],
  },
  {
    id: 'isa',
    order: 24,
    nameAr: 'عيسى عليه السلام',
    nameEn: 'Isa (Jesus)',
    summaryAr: 'كلمة الله وروحه، تكلم في المهد وأبرأ الأكمه والأبرص وأحيا الموتى بإذن الله',
    summaryEn: 'Word of Allah; spoke in the cradle and performed miracles by Allah’s permission',
    ululAzm: true,
    audioIds: [11, 14],
  },
  {
    id: 'muhammad',
    order: 25,
    nameAr: 'محمد ﷺ',
    nameEn: 'Muhammad ﷺ',
    summaryAr: 'خاتم الأنبياء والمرسلين ورحمة الله للعالمين، أُنزل عليه القرآن الكريم هدىً للناس',
    summaryEn: 'Seal of the Prophets and Mercy to the Worlds, upon whom the Noble Quran was revealed',
    ululAzm: true,
    audioIds: [13],
  },
];

const storyCache = new Map();
let audioListCache = null;

export function getProphetMetaById(id) {
  return PROPHETS_INDEX.find((p) => p.id === id) || PROPHETS_INDEX[0];
}

export async function loadProphetStory(id) {
  const meta = getProphetMetaById(id);
  if (storyCache.has(meta.id)) {
    return storyCache.get(meta.id);
  }
  const res = await fetch(`./data/prophets/${meta.id}.json`);
  if (!res.ok) throw new Error(`Failed to load story ${meta.id}`);
  const data = await res.json();
  storyCache.set(meta.id, data);
  return data;
}

export async function loadProphetsAudio() {
  if (audioListCache) return audioListCache;
  const res = await fetch('./data/prophets/audio.json');
  if (!res.ok) throw new Error('Failed to load audio catalog');
  const raw = await res.json();
  audioListCache = (Array.isArray(raw) ? raw : []).map((ep) => ({
    id: Number(ep.id),
    sheikh: String(ep.name || '').trim(),
    title: String(ep.qsa || '').trim(),
    url: encodeURI(String(ep.server || '').trim()),
  }));
  return audioListCache;
}

let normalizedSurahMap = null;
function getSurahLookup() {
  if (normalizedSurahMap) return normalizedSurahMap;
  normalizedSurahMap = new Map();
  for (const s of SURAH_META_LIST) {
    const clean = normalizeArabicWords(s.name).replace(/^سورة\s+/, '').trim();
    normalizedSurahMap.set(clean, s);
  }
  return normalizedSurahMap;
}

export function parseQuranRef(refStr) {
  const raw = String(refStr || '').trim();
  if (!raw) return { surah: null, ayah: null, label: '' };
  const parts = raw.split(':');
  if (parts.length >= 2) {
    const surahPart = normalizeArabicWords(parts[0]).replace(/^سورة\s+/, '').trim();
    const ayahMatch = parts[1].match(/\d+/);
    const ayahNum = ayahMatch ? parseInt(ayahMatch[0], 10) : 1;
    const map = getSurahLookup();
    let match = map.get(surahPart);
    if (!match) {
      for (const [k, v] of map.entries()) {
        if (k === surahPart || k.includes(surahPart) || surahPart.includes(k)) {
          match = v;
          break;
        }
      }
    }
    if (match) {
      return { surah: match.number, ayah: ayahNum, label: raw };
    }
  }
  return { surah: null, ayah: null, label: raw };
}

// ─── Shared MP3 Audio Player for Sheikh Episodes ────────────────

const SPEEDS = [1, 1.25, 1.5];

class StoryAudioPlayer {
  constructor() {
    this.audio = null;
    this.episodes = [];
    this.currentIndex = -1;
    this.isActive = false;
    this.isPlaying = false;
    this.isLoading = false;
    this.currentTime = 0;
    this.duration = 0;
    this.rateIndex = 0;
    this.listeners = new Set();
  }

  _ensureAudio() {
    if (this.audio) return this.audio;
    const a = new Audio();
    a.preload = 'metadata';
    a.addEventListener('loadedmetadata', () => {
      this.duration = Number.isFinite(a.duration) ? a.duration : 0;
      this._emit();
    });
    a.addEventListener('timeupdate', () => {
      this.currentTime = a.currentTime || 0;
      if (Number.isFinite(a.duration) && a.duration > 0) this.duration = a.duration;
      this._emit();
    });
    a.addEventListener('waiting', () => {
      this.isLoading = true;
      this._emit();
    });
    a.addEventListener('playing', () => {
      this.isLoading = false;
      this.isPlaying = true;
      this._syncNativeBg(true);
      this._emit();
    });
    a.addEventListener('pause', () => {
      this.isPlaying = false;
      this.isLoading = false;
      this._syncNativeBg(false);
      this._emit();
    });
    a.addEventListener('ended', () => {
      if (this.currentIndex + 1 < this.episodes.length) {
        this.playIndex(this.currentIndex + 1);
      } else {
        this.isPlaying = false;
        this.currentTime = 0;
        this._syncNativeBg(false);
        this._emit();
      }
    });
    a.addEventListener('error', () => {
      this.isLoading = false;
      this.isPlaying = false;
      this._syncNativeBg(false);
      this._emit();
      const isAr = getLang() === 'ar';
      showToast(
        isAr ? 'تعذر تشغيل الحلقة — تأكد من الاتصال بالإنترنت' : 'Unable to play episode — check internet connection',
        'error',
        2600
      );
    });
    this.audio = a;
    return a;
  }

  _syncNativeBg(active) {
    if (!Capacitor.isNativePlatform() || !Capacitor?.Plugins?.DeenSystem?.setBackgroundAudio) return;
    const ep = this.episodes[this.currentIndex];
    try {
      Capacitor.Plugins.DeenSystem.setBackgroundAudio({
        active: Boolean(active),
        title: ep ? ep.title : 'قصص الأنبياء',
        subtitle: ep ? ep.sheikh : '',
      });
    } catch {
      // Ignore bridge error
    }
  }

  getState() {
    const ep = this.episodes[this.currentIndex] || null;
    return {
      isActive: this.isActive,
      isPlaying: this.isPlaying,
      isLoading: this.isLoading,
      episode: ep,
      currentIndex: this.currentIndex,
      total: this.episodes.length,
      currentTime: this.currentTime,
      duration: this.duration,
      rate: SPEEDS[this.rateIndex],
    };
  }

  subscribe(fn) {
    if (typeof fn === 'function') {
      this.listeners.add(fn);
      fn(this.getState());
    }
    return () => this.listeners.delete(fn);
  }

  _emit() {
    const st = this.getState();
    for (const fn of this.listeners) {
      try {
        fn(st);
      } catch {
        // Ignore subscriber error
      }
    }
  }

  playList(episodes, startIndex = 0) {
    if (!Array.isArray(episodes) || episodes.length === 0) return;
    storyNarrator.stop();
    this.episodes = episodes;
    const idx = Math.max(0, Math.min(episodes.length - 1, startIndex));
    const current = this.episodes[this.currentIndex];
    const target = this.episodes[idx];
    if (this.isActive && current && target && current.id === target.id && this.audio?.src) {
      this.toggle();
      return;
    }
    this.playIndex(idx);
  }

  playIndex(idx) {
    if (idx < 0 || idx >= this.episodes.length) return;
    const ep = this.episodes[idx];
    const a = this._ensureAudio();
    this.currentIndex = idx;
    this.isActive = true;
    this.isLoading = true;
    this.currentTime = 0;
    this.duration = 0;
    a.src = ep.url;
    a.playbackRate = SPEEDS[this.rateIndex];
    this._emit();
    a.play().catch(() => {
      this.isLoading = false;
      this.isPlaying = false;
      this._emit();
    });
  }

  toggle() {
    if (!this.audio || !this.isActive) return;
    if (this.isPlaying) {
      this.audio.pause();
    } else {
      storyNarrator.stop();
      this.audio.play().catch(() => {});
    }
  }

  next() {
    if (this.currentIndex + 1 < this.episodes.length) {
      this.playIndex(this.currentIndex + 1);
    }
  }

  prev() {
    if (this.currentTime > 5 && this.audio) {
      this.audio.currentTime = 0;
      return;
    }
    if (this.currentIndex > 0) {
      this.playIndex(this.currentIndex - 1);
    }
  }

  seek(seconds) {
    if (!this.audio || !Number.isFinite(seconds)) return;
    this.audio.currentTime = Math.max(0, seconds);
    this.currentTime = this.audio.currentTime;
    this._emit();
  }

  cycleSpeed() {
    this.rateIndex = (this.rateIndex + 1) % SPEEDS.length;
    if (this.audio) {
      this.audio.playbackRate = SPEEDS[this.rateIndex];
    }
    this._emit();
  }

  stop() {
    if (this.audio) {
      try {
        this.audio.pause();
        this.audio.removeAttribute('src');
        this.audio.load();
      } catch {
        // Ignore
      }
    }
    this.isActive = false;
    this.isPlaying = false;
    this.isLoading = false;
    this.currentTime = 0;
    this.duration = 0;
    this.currentIndex = -1;
    this._syncNativeBg(false);
    this._emit();
  }
}

export const storyAudioPlayer = new StoryAudioPlayer();

export function formatAudioClock(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

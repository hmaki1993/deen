/**
 * Unified Arabic Text Normalization, Bismillah Stripping, and Recitation Matching.
 * Single source of truth shared across Quran search, Mushaf reader, and Quran reader.
 */

export const DISJOINTED_LETTERS_MAP = {
  'الم': ['الف لام ميم', 'الف لا ميم'],
  'المص': ['الف لام ميم صاد'],
  'الر': ['الف لام را', 'الف لا را', 'الف لام ر'],
  'المر': ['الف لام ميم را', 'الف لا ميم را', 'الف لام ميم ر'],
  'كهيعص': ['كاف ها يا عين صاد', 'كاف ه ي ع صاد'],
  'طه': ['طه', 'طا ها', 'ط ه'],
  'طسم': ['طسم', 'طا سين ميم', 'ط س م'],
  'طس': ['طس', 'طا سين', 'ط س'],
  'يس': ['يس', 'ياسين', 'يا سين', 'ي س'],
  'ص': ['صاد', 'ص'],
  'حم': ['حم', 'حا ميم', 'ح ميم'],
  'حم عسق': ['حم عسق', 'حا ميم عين سين قاف'],
  'عسق': ['عين سين قاف', 'ع س ق'],
  'ق': ['قاف', 'ق'],
  'ن': ['نون', 'ن'],
};

/**
 * Clean legacy me_quran sequential-tanween markers and double-space waqf gaps from Uthmani display text:
 * - U+06ED after fathatan/dammatan (ًۭ / ٌۭ) -> keep tanween only
 * - U+06E2 after kasratan (ٍۢ) -> keep tanween only
 * - Attach waqf signs (U+06D6–U+06DB) to the preceding word so justify never creates 2x wide holes or orphaned signs
 * Preserves ALL genuine Iqlab marks (نۢ, ًۢ, ٌۢ, ٍۭ) and all Waqf/Quranic signs.
 */
export function cleanUthmaniDisplayText(text) {
  if (!text) return '';
  return String(text)
    .replace(/([\u064B\u064C])\u06ED/g, '$1')
    .replace(/\u064D\u06E2/g, '\u064D')
    .replace(/\s+([\u06D6-\u06DB])/g, '$1');
}

/**
 * Normalize Arabic text into space-separated plain words without diacritics/tashkeel.
 * Used for both Arabic Surah search and word-level recitation matching.
 */
export function normalizeArabicWords(text) {
  if (!text) return '';
  return String(text)
    .replace(/\u0648\u0670/g, 'ا') // Waw + dagger alef (e.g. صلوة -> صلاة)
    .replace(/\u0649\u0670(?=[\u064B-\u065F\u06D6-\u06ED]*[\u0621-\u064A])/g, 'ا') // Medial ىٰ (e.g. وَءَاتَىٰكُم -> واتاكم)
    .replace(/\u0649\u0670/g, '\u064A') // Final ىٰ (e.g. علىٰ / إلىٰ / الأعلىٰ / الضحىٰ -> ي)
    .replace(/[\u06E6\u06E7]/g, '\u064A') // Small yeh (e.g. إِبْرَٰهِۦمَ / إِبْرَٰهِۧمُ -> ابراهيم)
    .replace(/[\u064B-\u065F\u0656-\u065E\u06D6-\u06ED\u0670\u0640\u06DF\u06E0\u06E5]/g, '') // Diacritics, Quranic marks, tatweel, small alef/waw
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627') // Alef forms + Alef wasla -> ا
    .replace(/\u0621(?=\u0627)/g, '') // Uthmani ءا / ءأ (e.g. ءامنوا -> امنوا, ءأنذرتهم -> انذرتهم)
    .replace(/\u0629/g, '\u0647') // Teh marbuta -> ه
    .replace(/\u0649/g, '\u064A') // Alef maksura -> ي
    .replace(/\u0624/g, '\u0648') // Waw hamza -> و
    .replace(/\u0626/g, '\u064A') // Yeh hamza -> ي
    .replace(/[.,\-?!()[\]﴿﴾«»؛،]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Consonant skeleton for Uthmani vs. Modern Standard Arabic (ASR) equivalence.
 * Handles Uthmani omitted alefs (ملك/مالك, صرط/صراط, سموت/سماوات, الكتب/الكتاب,
 * الشيطن/الشيطان, العلمين/العالمين) and single-lam اليل/الليل with zero false positives.
 */
function toUthmaniSkeleton(word) {
  if (!word || word.length <= 2) return word;
  // Keep leading alef if present, strip internal alefs, and normalize اليل/الليل & trailing ي/ا
  const head = word[0];
  const rest = word.slice(1).replace(/\u0627/g, '');
  return (head + rest).replace(/^\u0627\u0644\u0644/, '\u0627\u0644');
}

function isUthmaniEquivalent(normSpoken, normTarget) {
  if (!normSpoken || !normTarget) return false;
  if (normSpoken === normTarget) return true;
  if (Math.abs(normSpoken.length - normTarget.length) <= 2) {
    const skS = toUthmaniSkeleton(normSpoken);
    const skT = toUthmaniSkeleton(normTarget);
    if (skS.length >= 2 && skS === skT) return true;
  }
  return false;
}

/**
 * Normalize Arabic text into a compact continuous character string (no spaces).
 */
export function normalizeArabicForMatching(text) {
  return normalizeArabicWords(text).replace(/\s+/g, '');
}

/**
 * Strip Bismillah prefix from Ayah 1 of non-Fatiha / non-Tawbah surahs.
 */
export function stripBismillah(text) {
  if (!text) return '';
  const src = String(text).trimStart();
  const exactStrings = [
    'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ ',
    'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ',
    'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ ',
    'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
  ];

  for (const str of exactStrings) {
    if (src.startsWith(str)) {
      return src.substring(str.length).trim();
    }
  }

  const diacritics = /[\u064B-\u065F\u0670\u0640\u06D6-\u06ED]/;
  const clean = src.replace(/[\u064B-\u065F\u0670\u0640\u06D6-\u06ED]/g, '');
  const normalized = clean.replace(/[\u0671\u0622\u0623\u0625]/g, 'ا').replace(/[\u0649\u06CC]/g, 'ي');

  if (normalized.startsWith('بسم الله الرحمن الرحيم')) {
    let nonDiacriticCount = 0;
    let originalIndex = 0;
    while (nonDiacriticCount < 22 && originalIndex < src.length) {
      if (!diacritics.test(src[originalIndex])) {
        nonDiacriticCount++;
      }
      originalIndex++;
    }
    // Skip any trailing diacritics attached to the final 'م' (e.g. kasrah \u0650)
    while (originalIndex < src.length && diacritics.test(src[originalIndex])) {
      originalIndex++;
    }
    return src.substring(originalIndex).trim();
  }
  return src;
}

/**
 * Ignore spoken Bismillah at the start of recitation when target ayah does not start with "بسم".
 */
export function stripSpokenBismillah(spokenWords, targetWords) {
  if (targetWords.length > 0 && normalizeArabicForMatching(targetWords[0]) === 'بسم') {
    return spokenWords;
  }

  const norm = spokenWords.map((w) => normalizeArabicForMatching(w));

  if (
    norm.length >= 4 &&
    norm[0] === 'بسم' &&
    norm[1] === 'الله' &&
    (norm[2] === 'رحمن' || norm[2] === 'الرحمن') &&
    (norm[3] === 'رحيم' || norm[3] === 'الرحيم')
  ) {
    return spokenWords.slice(4);
  }
  if (norm.length >= 2 && norm[0] === 'بسم' && norm[1] === 'الله') {
    return spokenWords.slice(2);
  }
  if (norm.length >= 1 && norm[0] === 'بسم') {
    return spokenWords.slice(1);
  }
  return spokenWords;
}

/**
 * Levenshtein-based normalized similarity in [0, 1].
 */
export function calcSimilarity(a, b) {
  if (a.length === 0) return b.length === 0 ? 1.0 : 0.0;
  if (b.length === 0) return 0.0;

  let prev = new Array(a.length + 1);
  let curr = new Array(a.length + 1);
  for (let j = 0; j <= a.length; j++) prev[j] = j;

  for (let i = 1; i <= b.length; i++) {
    curr[0] = i;
    const bChar = b.charAt(i - 1);
    for (let j = 1; j <= a.length; j++) {
      if (bChar === a.charAt(j - 1)) {
        curr[j] = prev[j - 1];
      } else {
        curr[j] = 1 + Math.min(prev[j - 1], curr[j - 1], prev[j]);
      }
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  const maxLen = Math.max(a.length, b.length);
  return 1.0 - prev[a.length] / maxLen;
}

/**
 * Check if a single normalized spoken word matches a normalized target word.
 */
function isSingleWordMatch(normSpoken, normTarget) {
  if (!normSpoken || !normTarget) return false;
  if (isUthmaniEquivalent(normSpoken, normTarget)) return true;
  if (normTarget.length >= 3 && normSpoken.length >= 3) {
    if (calcSimilarity(normSpoken, normTarget) >= 0.72) return true;
  }
  if (normTarget.length >= 4) {
    if (normSpoken.includes(normTarget)) return true;
    if (normTarget.includes(normSpoken) && normTarget.length - normSpoken.length <= 1) return true;
  }
  return false;
}

/**
 * Try matching a target word (including disjointed letters & split-word concatenation)
 * within a bounded lookahead window starting at `startIndex`.
 * Returns { matchedIdx, consumedEnd, isSubstring } or null.
 */
function findTargetInSpoken(normSpokenList, startIndex, normTarget, maxLookahead = 6) {
  const limit = Math.min(normSpokenList.length, startIndex + maxLookahead);

  // Check disjointed letters (الحروف المقطعة) like الم -> الف لام ميم
  for (const [key, variations] of Object.entries(DISJOINTED_LETTERS_MAP)) {
    if (normTarget === normalizeArabicForMatching(key)) {
      for (const variation of variations) {
        const varWords = normalizeArabicWords(variation).split(' ').filter(Boolean);
        if (varWords.length === 0) continue;
        for (let j = startIndex; j < limit; j++) {
          if (j + varWords.length <= normSpokenList.length) {
            let allOk = true;
            for (let k = 0; k < varWords.length; k++) {
              if (!isSingleWordMatch(normSpokenList[j + k], normalizeArabicForMatching(varWords[k]))) {
                allOk = false;
                break;
              }
            }
            if (allOk) {
              return { matchedIdx: j, consumedEnd: j + varWords.length - 1, isSubstring: false };
            }
          }
          // Also check joined single spoken token (e.g. "ياسين" for "يس")
          const joinedVar = normalizeArabicForMatching(variation);
          if (normSpokenList[j] === joinedVar || normSpokenList[j].includes(joinedVar)) {
            return { matchedIdx: j, consumedEnd: j, isSubstring: false };
          }
        }
      }
    }
  }

  for (let j = startIndex; j < limit; j++) {
    const normSpoken = normSpokenList[j];
    if (!normSpoken) continue;

    if (isUthmaniEquivalent(normSpoken, normTarget)) {
      return { matchedIdx: j, consumedEnd: j, isSubstring: false };
    }

    if (normTarget.length >= 3 && normSpoken.length >= 3 && calcSimilarity(normSpoken, normTarget) >= 0.72) {
      return { matchedIdx: j, consumedEnd: j, isSubstring: false };
    }

    if (normTarget.length >= 4) {
      if (normSpoken.includes(normTarget)) {
        return { matchedIdx: j, consumedEnd: j, isSubstring: true };
      }
      if (normTarget.includes(normSpoken) && normTarget.length - normSpoken.length <= 1) {
        return { matchedIdx: j, consumedEnd: j, isSubstring: false };
      }
      // Instant live-interim prefix match on the newest spoken word (reveals AS you speak!)
      if (j === normSpokenList.length - 1 && normSpoken.length >= 3 && normTarget.startsWith(normSpoken)) {
        return { matchedIdx: j, consumedEnd: j, isSubstring: false };
      }
    }

    // Concatenation check for words split by ASR (e.g. "ال عالمين" -> "العالمين", "يا ايها" -> "يايها")
    if (normTarget.length >= 3 && j + 1 < normSpokenList.length) {
      const combined = normSpoken + (normSpokenList[j + 1] || '');
      if (
        isUthmaniEquivalent(combined, normTarget) ||
        (normTarget.length >= 4 && calcSimilarity(combined, normTarget) >= 0.78)
      ) {
        return { matchedIdx: j, consumedEnd: j + 1, isSubstring: false };
      }
    }
  }

  return null;
}

/**
 * Sequential prefix word matcher for live word-by-word memorization reveal.
 * Supports:
 * - Instant partial/interim live streams
 * - Self-corrections & restarts (if user recites an ayah wrong then repeats it right!)
 * - Disjointed letters (الم، يس، طه...)
 * - Split-word concatenation
 * - 1-word ASR drop bridging (never across unstarted ayah boundaries)
 */
export function matchAyahPrefix(recentSpokenWords, targetWords, blockedBridgeIndices = null) {
  const spoken = stripSpokenBismillah(recentSpokenWords, targetWords);
  const bismillahTrimmedCount = Math.max(0, recentSpokenWords.length - spoken.length);
  const normSpokenList = spoken.map((w) => normalizeArabicForMatching(w));
  const normTargetList = targetWords.map((w) => normalizeArabicForMatching(w));

  if (normTargetList.length === 0 || normSpokenList.length === 0) {
    return { targetCount: 0, spokenCount: 0, actualWordsMatched: 0 };
  }

  // Run greedy sequential matching starting from a given index in normSpokenList
  const runMatchFrom = (initialSpokenStart) => {
    let maxTargetIndexReached = 0;
    let lastSpokenIdx = initialSpokenStart - 1;
    let lastSpokenMatchedSubstring = false;
    let actualWordsMatched = 0;

    for (let targetIdx = 0; targetIdx < normTargetList.length; targetIdx++) {
      const normTarget = normTargetList[targetIdx];
      if (normTarget.length === 0) {
        maxTargetIndexReached = Math.max(maxTargetIndexReached, targetIdx + 1);
        continue;
      }

      const startIndex = Math.max(0, lastSpokenMatchedSubstring ? lastSpokenIdx : lastSpokenIdx + 1);
      if (startIndex >= normSpokenList.length) break;

      // For the very first word, search across the entire spoken window so wrong attempts
      // before a correct restart never block recognition. Mid-ayah uses tight lookahead (4)
      // so unspoken words are NEVER matched prematurely.
      const lookahead = targetIdx === 0 ? normSpokenList.length - startIndex : 4;
      const hit = findTargetInSpoken(normSpokenList, startIndex, normTarget, lookahead);
      if (hit) {
        maxTargetIndexReached = Math.max(maxTargetIndexReached, targetIdx + 1);
        lastSpokenIdx = hit.consumedEnd;
        lastSpokenMatchedSubstring = hit.isSubstring;
        actualWordsMatched++;
        continue;
      }

      // 1-word ASR drop bridge:
      // - Mid-ayah: bridge 1 dropped/misheard word if the next 2 words (or final word) match.
      // - Start of current ayah (targetIdx === 0): NEVER let a single misheard first word freeze
      //   the entire ayah! Allow bridging word #0 ONLY when the next 2 consecutive words (target[1]
      //   and target[2]) both match in order (or target[1] with length >= 4 for a 2-word ayah).
      // - Still NEVER bridge across a *subsequent* unstarted ayah boundary (targetIdx > 0 in blockedBridgeIndices).
      const isStartOfCurrentAyah = targetIdx === 0;
      const canBridge = isStartOfCurrentAyah
        ? true
        : actualWordsMatched > 0 && !(blockedBridgeIndices && blockedBridgeIndices.has(targetIdx));

      const nextIdx = targetIdx + 1;
      if (canBridge && nextIdx < normTargetList.length && normTargetList[nextIdx].length >= 2) {
        const nextLookahead = isStartOfCurrentAyah ? normSpokenList.length - startIndex : 6;
        const nextHit = findTargetInSpoken(normSpokenList, startIndex, normTargetList[nextIdx], nextLookahead);
        if (nextHit) {
          const next2Idx = targetIdx + 2;
          let bridged = false;
          if (next2Idx < normTargetList.length && normTargetList[next2Idx].length > 0) {
            const next2Start = nextHit.isSubstring ? nextHit.consumedEnd : nextHit.consumedEnd + 1;
            const next2Hit = findTargetInSpoken(normSpokenList, next2Start, normTargetList[next2Idx], 6);
            if (next2Hit) {
              maxTargetIndexReached = Math.max(maxTargetIndexReached, next2Idx + 1);
              lastSpokenIdx = next2Hit.consumedEnd;
              lastSpokenMatchedSubstring = next2Hit.isSubstring;
              actualWordsMatched += 2;
              targetIdx = next2Idx;
              bridged = true;
            }
          } else if (nextIdx === normTargetList.length - 1 && normTargetList[nextIdx].length >= 4) {
            maxTargetIndexReached = Math.max(maxTargetIndexReached, nextIdx + 1);
            lastSpokenIdx = nextHit.consumedEnd;
            lastSpokenMatchedSubstring = nextHit.isSubstring;
            actualWordsMatched++;
            targetIdx = nextIdx;
            bridged = true;
          }
          if (bridged) continue;
        }
      }

      break;
    }

    return {
      targetCount: maxTargetIndexReached,
      spokenCount: lastSpokenIdx >= 0 ? bismillahTrimmedCount + lastSpokenIdx + 1 : 0,
      actualWordsMatched,
    };
  };

  // Try starting from the first occurrence of target[0], AND if the user restarted the ayah
  // later in the same speech buffer, try subsequent occurrences and pick the best match!
  let best = runMatchFrom(0);
  const firstTarget = normTargetList[0];
  if (firstTarget) {
    let searchFrom = best.spokenCount > 0 ? Math.min(best.spokenCount, normSpokenList.length) : 0;
    // Also check if another occurrence of firstTarget exists after index 0 (e.g., user restarted after a mistake)
    let nextStart = 1;
    let attempts = 0;
    while (nextStart < normSpokenList.length && attempts < 6) {
      const hit = findTargetInSpoken(normSpokenList, nextStart, firstTarget, normSpokenList.length - nextStart);
      if (!hit) break;
      attempts++;
      const candidate = runMatchFrom(hit.matchedIdx);
      if (
        candidate.targetCount > best.targetCount ||
        (candidate.targetCount === best.targetCount && candidate.actualWordsMatched > best.actualWordsMatched)
      ) {
        best = candidate;
      }
      nextStart = hit.consumedEnd + 1;
    }
    void searchFrom;
  }

  return best;
}

/**
 * Whole-ayah fuzzy matcher (including disjointed letters).
 */
export function compareTexts(spoken, target) {
  const spokenWords = normalizeArabicWords(spoken).split(' ').filter(Boolean);
  const targetWords = normalizeArabicWords(target).split(' ').filter(Boolean);
  if (targetWords.length === 0) return false;

  const recentSpokenWords = spokenWords.slice(-(Math.max(targetWords.length * 2, 24) + 8));
  const normalizedRecentSpoken = normalizeArabicForMatching(recentSpokenWords.join(' '));
  const normalizedTarget = normalizeArabicForMatching(target);

  if (normalizedRecentSpoken.includes(normalizedTarget)) return true;

  for (const [key, variations] of Object.entries(DISJOINTED_LETTERS_MAP)) {
    if (normalizedTarget === normalizeArabicForMatching(key)) {
      for (const variation of variations) {
        if (normalizedRecentSpoken.includes(normalizeArabicForMatching(variation))) {
          return true;
        }
      }
    }
  }

  let matchCount = 0;
  const used = new Set();

  for (const targetWord of targetWords) {
    let matched = false;
    for (let i = 0; i < recentSpokenWords.length; i++) {
      if (used.has(i)) continue;
      const spokenWord = recentSpokenWords[i];
      if (targetWord.length >= 3) {
        if (spokenWord.includes(targetWord) || targetWord.includes(spokenWord)) {
          matched = true;
          used.add(i);
          break;
        }
        if (targetWord.length >= 4 && spokenWord.length >= 3 && calcSimilarity(spokenWord, targetWord) >= 0.7) {
          matched = true;
          used.add(i);
          break;
        }
      } else if (spokenWord === targetWord) {
        matched = true;
        used.add(i);
        break;
      }
    }
    if (matched) matchCount++;
  }

  const requiredRatio = targetWords.length <= 2 ? 0.7 : 0.55;
  return matchCount / targetWords.length >= requiredRatio;
}

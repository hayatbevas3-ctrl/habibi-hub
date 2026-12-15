// High-Speed Arabic Orthography Normalizer & Pre-Indexed Speech Matcher for Quran Recitation

// Common Quranic Uthmani -> Standard Arabic (ASR ar-SA) orthographic equivalences
const UTHMANI_EQUIVALENCES: Record<string, string[]> = {
  'الرحمن': ['الرحمان'],
  'الرحمان': ['الرحمن'],
  'الصلوه': ['الصلاه'],
  'الصلاه': ['الصلوه'],
  'الزكوه': ['الزكاه'],
  'الزكاه': ['الزكوه'],
  'الحيوه': ['الحياه'],
  'الحياه': ['الحيوه'],
  'السموت': ['السماوات', 'السموات'],
  'السماوات': ['السموت', 'السموات'],
  'سموت': ['سماوات', 'سموات'],
  'سماوات': ['سموت', 'سموات'],
  'ذلك': ['ذالك'],
  'ذالك': ['ذلك'],
  'هذا': ['هاذا'],
  'هاذا': ['هذا'],
  'هذه': ['هاذه'],
  'هولاء': ['هاولاء'],
  'اوليك': ['اولائك', 'اولئك'],
  'اولئك': ['اوليك', 'اولائك'],
  'لكن': ['لاكن'],
  'اله': ['الاه'],
  'الاه': ['اله'],
  'العلمين': ['العالمين'],
  'العالمين': ['العلمين'],
  'الكتب': ['الكتاب'],
  'الكتاب': ['الكتب'],
  'ملك': ['مالك'],
  'مالك': ['ملك'],
  'الصراط': ['السراط'],
  'صراط': ['سراط'],
  'يايها': ['ياايها'],
  'ياايها': ['يايها'],
  'يابني': ['ياابني'],
  'ياقوم': ['يااقوم'],
  'ابرهيم': ['ابراهيم', 'ابراهم'],
  'ابراهيم': ['ابرهيم', 'ابراهم'],
  'اسمعيل': ['اسماعيل'],
  'اسماعيل': ['اسمعيل'],
  'اسحق': ['اسحاق'],
  'اسحاق': ['اسحق'],
  'هرون': ['هارون'],
  'هارون': ['هرون'],
  'سليمن': ['سليمان'],
  'سليمان': ['سليمن'],
  'لقمن': ['لقمان'],
  'لقمان': ['لقمن'],
  'قرءان': ['قران'],
  'قران': ['قرءان'],
  'القرءان': ['القران'],
  'القران': ['القرءان'],
  'شيء': ['شي', 'شيا'],
  'شي': ['شيء'],
  'مومنون': ['مؤمنون'],
  'مؤمنون': ['مومنون'],
  'مومنين': ['مؤمنين'],
  'مؤمنين': ['مومنين'],
  'يومنون': ['يؤمنون'],
  'يؤمنون': ['يومنون'],
  'داود': ['داوود'],
  'داوود': ['داود'],
  'سبحن': ['سبحان'],
  'سبحان': ['سبحن'],
  'شيطن': ['شيطان'],
  'شيطان': ['شيطن'],
  'الشيطن': ['الشيطان'],
  'الشيطان': ['الشيطن'],
  'ايت': ['ايات'],
  'ايات': ['ايت'],
  'جنت': ['جنات'],
  'جنات': ['جنت'],
  'صلحت': ['صالحات'],
  'صالحات': ['صلحت'],
  'ظلمين': ['ظالمين'],
  'ظالمين': ['ظلمين'],
  'قيمه': ['قيامه'],
  'القيامه': ['القيمه'],
  'القيمه': ['القيامه'],
  'الم': ['الف لام ميم'],
  'يس': ['ياسين'],
  'طه': ['طاها'],
  'حم': ['حاميم', 'حا ميم'],
  'ق': ['قاف'],
  'ن': ['نون'],
  'ص': ['صاد'],
};

const NORM_CACHE = new Map<string, string>();
const VARIANT_CACHE = new Map<string, string[]>();
const PREPARED_CACHE = new Map<string, PreparedWord>();
const MAX_CACHE_SIZE = 2500;

function setBounded<K, V>(map: Map<K, V>, key: K, val: V) {
  if (map.size >= MAX_CACHE_SIZE) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
  map.set(key, val);
}

function normalizeBaseArabic(text: string): string {
  return text
    // Remove Quranic annotation signs & Stop Marks, Sajdah, Small high letters, and Tajweed symbols
    .replace(/[\u0610-\u061A\u06D6-\u06ED\u06DF\u06E0\u06E2\u06E3\u06E5\u06E6\u06E8\u06EA-\u06ED]/g, '')
    // Remove all Tashkeel / Harakat (Fatha, Damma, Kasra, Sukun, Shaddah, Tanween, Dagger Alif)
    .replace(/[\u064B-\u065F\u0670]/g, '')
    // Standardize all forms of Alif (Wasl, Maddah, Hamza above/below) -> Bare Alif
    .replace(/[\u0622\u0623\u0625\u0671\u0672\u0673\u0675]/g, 'ا')
    // Standardize Alif Maqsura, Farsi Yeh, and dotted Ya -> Bare Ya
    .replace(/[\u0649\u064A\u06CC\u06D0]/g, 'ي')
    // Standardize Hamza on Ya / Waw -> Base letter
    .replace(/[\u0626]/g, 'ي')
    .replace(/[\u0624]/g, 'و')
    // Standardize Ta Marbuta -> Ha
    .replace(/[\u0629]/g, 'ه')
    // Remove tatweel (kashida)
    .replace(/\u0640/g, '')
    // Remove punctuation, numbers, braces, brackets
    .replace(/[٠-٩0-9\(\)\[\]\{\}«»\.,;:\?!_"\-—۝۞۩،؛؟]/g, '')
    // Collapse multiple spaces
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strips all Quranic diacritics, harakat, tanween, tajweed markers,
 * waqf symbols, small letters, and normalizes various orthographic glyphs
 * (Alif variations, Ta Marbuta, Ya/Alif Maqsura). Memoized for O(1) repeated lookups.
 */
export function normalizeArabicText(text: string): string {
  if (!text) return '';
  const cached = NORM_CACHE.get(text);
  if (cached !== undefined) return cached;
  const result = normalizeBaseArabic(text);
  setBounded(NORM_CACHE, text, result);
  return result;
}

/**
 * Consonant-leaning phonetic skeleton for tolerant comparison of Arabic words.
 */
function toPhoneticSkeleton(normalizedWord: string): string {
  return normalizedWord
    .replace(/ء/g, '')
    .replace(/(.)\1+/g, '$1');
}

/**
 * Drops medial bare Alif in longer words (>= 5 chars) to bridge Uthmani vs Imla'i long-a spelling
 * (e.g. سُبْحَٰنَ / سبحن vs سبحان, صَٰلِحَٰتِ / صلحت vs صالحات).
 */
function toMedialAlifDroppedSkeleton(normalizedWord: string): string {
  if (normalizedWord.length < 4) return normalizedWord;
  const first = normalizedWord[0];
  const rest = normalizedWord.slice(1).replace(/ا/g, '');
  return (first + rest).replace(/ء/g, '').replace(/(.)\1+/g, '$1');
}

/**
 * Returns accepted normalized orthographic variants for a Quranic word.
 */
export function expandUthmaniVariants(word: string): string[] {
  if (!word) return [];
  const cached = VARIANT_CACHE.get(word);
  if (cached) return cached;

  const norm = normalizeArabicText(word);
  if (!norm) return [];
  const variants = new Set<string>([norm]);

  // Automatically expand Uthmani Dagger Alif (\u0670) -> full Alif ('ا') when present in raw word
  if (word.includes('\u0670')) {
    const withAlif = normalizeBaseArabic(word.replace(/\u0670/g, 'ا'));
    if (withAlif) variants.add(withAlif);
    // Also handle و + dagger alif (صلوة -> صلاة -> الصلاه)
    const wawAsAlif = normalizeBaseArabic(word.replace(/و\u0670/g, 'ا').replace(/\u0670/g, 'ا'));
    if (wawAsAlif) variants.add(wawAsAlif);
  }

  const direct = UTHMANI_EQUIVALENCES[norm];
  if (direct) {
    for (let i = 0; i < direct.length; i++) variants.add(direct[i]);
  }

  // Handle "و" / "ف" / "ب" / "ل" / "ك" prefix followed by a word in UTHMANI_EQUIVALENCES
  const prefixMatch = norm.match(/^([وفبلك])(.{3,})$/);
  if (prefixMatch) {
    const [, pfx, stem] = prefixMatch;
    const stemEquiv = UTHMANI_EQUIVALENCES[stem];
    if (stemEquiv) {
      for (let i = 0; i < stemEquiv.length; i++) variants.add(pfx + stemEquiv[i]);
    }
  }

  // Handle standalone hamza variants
  if (norm.includes('ء')) {
    variants.add(norm.replace(/ء/g, ''));
    variants.add(norm.replace(/ء/g, 'ا'));
  }

  const result = Array.from(variants);
  setBounded(VARIANT_CACHE, word, result);
  return result;
}

// Reusable 1D DP buffer to eliminate array allocations on hot paths
let dpRow = new Int32Array(128);

/**
 * Computes Levenshtein Distance using a single rolling 1D buffer (zero per-call 2D allocations).
 */
export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (a === b) return 0;

  // Keep shorter string as columns so buffer stays tiny
  if (m < n) {
    return levenshteinDistance(b, a);
  }

  if (dpRow.length <= n) {
    dpRow = new Int32Array(n + 32);
  }

  for (let j = 0; j <= n; j++) dpRow[j] = j;

  for (let i = 1; i <= m; i++) {
    let prevDiag = dpRow[0];
    dpRow[0] = i;
    const ai = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const temp = dpRow[j];
      if (ai === b.charCodeAt(j - 1)) {
        dpRow[j] = prevDiag;
      } else {
        const del = dpRow[j];
        const ins = dpRow[j - 1];
        const sub = prevDiag;
        dpRow[j] = 1 + (del < ins ? (del < sub ? del : sub) : (ins < sub ? ins : sub));
      }
      prevDiag = temp;
    }
  }
  return dpRow[n];
}

export interface PreparedWord {
  raw: string;
  normalized: string;
  variants: string[];
  variantSet: Set<string>;
  skeleton: string;
  alifDroppedSkeleton: string;
  stem: string;
}

const stripSinglePrefix = (w: string) => w.replace(/^(و|ف|ب|ل|ك)(?=.{3,})/, '');

/**
 * Pre-indexes an expected Mushaf word once at page-load time for microsecond live matching.
 */
export function prepareWordMatcher(arabicWord: string): PreparedWord {
  const cached = PREPARED_CACHE.get(arabicWord);
  if (cached) return cached;

  const normalized = normalizeArabicText(arabicWord);
  const variants = expandUthmaniVariants(arabicWord);
  const variantSet = new Set(variants);
  const skeleton = toPhoneticSkeleton(normalized);
  const alifDroppedSkeleton = toMedialAlifDroppedSkeleton(normalized);
  const stem = stripSinglePrefix(normalized);

  const prepared: PreparedWord = {
    raw: arabicWord,
    normalized,
    variants,
    variantSet,
    skeleton,
    alifDroppedSkeleton,
    stem
  };
  setBounded(PREPARED_CACHE, arabicWord, prepared);
  return prepared;
}

/**
 * Calculates similarity coefficient (0.0 to 1.0) between two Arabic strings
 */
export function calculateArabicSimilarity(s1: string, s2: string): number {
  const n1 = normalizeArabicText(s1);
  const n2 = normalizeArabicText(s2);
  if (!n1 || !n2) return 0;
  if (n1 === n2) return 1.0;

  const p1 = prepareWordMatcher(s1);
  const p2 = prepareWordMatcher(s2);
  for (let i = 0; i < p2.variants.length; i++) {
    if (p1.variantSet.has(p2.variants[i])) return 1.0;
  }

  let bestSim = 0;
  for (let i = 0; i < p1.variants.length; i++) {
    const v1 = p1.variants[i];
    for (let j = 0; j < p2.variants.length; j++) {
      const v2 = p2.variants[j];
      const maxLen = v1.length > v2.length ? v1.length : v2.length;
      if (maxLen === 0) continue;
      const dist = levenshteinDistance(v1, v2);
      const levSim = 1 - dist / maxLen;
      if (levSim > bestSim) bestSim = levSim;

      const sk1 = toPhoneticSkeleton(v1);
      const sk2 = toPhoneticSkeleton(v2);
      if (sk1 && sk2) {
        const skMax = sk1.length > sk2.length ? sk1.length : sk2.length;
        const skSim = 1 - levenshteinDistance(sk1, sk2) / skMax;
        if (skSim > bestSim) bestSim = skSim;
      }
    }
  }

  return Math.min(1.0, Math.max(0, bestSim));
}

export interface WordMatchOptions {
  /** Use stricter verification (e.g. when checking if a reciter self-corrected a red mistake word). */
  strict?: boolean;
}

/**
 * Ultra-fast pre-indexed Arabic word match using O(1) hash/skeleton/stem checks before fuzzy fallback.
 */
export function isPreparedWordMatch(
  exp: PreparedWord,
  spokenNorm: string,
  strict = false
): boolean {
  const normExp = exp.normalized;
  if (!normExp || !spokenNorm) return false;

  // 1. O(1) Exact & Variant Set lookup
  if (normExp === spokenNorm || exp.variantSet.has(spokenNorm)) return true;

  const spkVariants = expandUthmaniVariants(spokenNorm);
  for (let i = 0; i < spkVariants.length; i++) {
    if (exp.variantSet.has(spkVariants[i])) return true;
  }

  // 2. O(1) Phonetic skeleton match (hamza/doubled letters)
  const skSpk = toPhoneticSkeleton(spokenNorm);
  if (exp.skeleton && exp.skeleton === skSpk) return true;

  // 3. O(1) Dagger-Alif / Medial-Alif bridge for >= 4 char words (سبحن <-> سبحان, جنت <-> جنات)
  if (normExp.length >= 4 && spokenNorm.length >= 4) {
    const alifDroppedSpk = toMedialAlifDroppedSkeleton(spokenNorm);
    if (exp.alifDroppedSkeleton && exp.alifDroppedSkeleton === alifDroppedSpk) {
      return true;
    }
  }

  // Short words (1-2 chars like و، في، من، عن، قد، قل، هم، ما، لا): require exact or variant match only
  if (normExp.length <= 2 || spokenNorm.length <= 2) {
    return false;
  }

  // 4. Single conjunction/preposition prefix tolerance when remaining stem >= 3 chars
  const spkStem = stripSinglePrefix(spokenNorm);
  if (exp.stem.length >= 3 && spkStem.length >= 3 && exp.stem === spkStem) {
    return true;
  }

  // 5. Length-difference fast rejection before Levenshtein
  const lenDiff = Math.abs(normExp.length - spokenNorm.length);
  const maxAllowedDiff = strict
    ? Math.max(1, Math.floor(normExp.length * 0.25))
    : Math.max(2, Math.floor(normExp.length * 0.38));
  if (lenDiff > maxAllowedDiff) {
    return false;
  }

  // 6. Fast 1D Levenshtein similarity across primary & variants
  const spkPrepared = prepareWordMatcher(spokenNorm);
  let bestSim = 0;
  for (let i = 0; i < exp.variants.length; i++) {
    const v1 = exp.variants[i];
    for (let j = 0; j < spkPrepared.variants.length; j++) {
      const v2 = spkPrepared.variants[j];
      const maxLen = v1.length > v2.length ? v1.length : v2.length;
      if (maxLen === 0) continue;
      const dist = levenshteinDistance(v1, v2);
      const sim = 1 - dist / maxLen;
      if (sim > bestSim) bestSim = sim;
      if (bestSim >= 0.85) return true;
    }
  }

  if (strict) {
    return normExp.length >= 5 ? bestSim >= 0.78 : bestSim >= 0.85;
  }

  if (normExp.length === 3) {
    return bestSim >= 0.75 || (exp.skeleton.length === 3 && levenshteinDistance(exp.skeleton, skSpk) === 0);
  }

  if (bestSim >= 0.68) return true;

  const dist = levenshteinDistance(normExp, spokenNorm);
  if (normExp.length >= 6 && dist <= 2) return true;
  if (normExp.length >= 4 && dist <= 1) return true;

  return false;
}

/**
 * Checks if a spoken token matches an expected Quranic word with Arabic ASR tolerance.
 */
export function isWordMatch(expected: string, spoken: string, options?: WordMatchOptions): boolean {
  const normSpk = normalizeArabicText(spoken);
  if (!normSpk) return false;
  const prepared = prepareWordMatcher(expected);
  return isPreparedWordMatch(prepared, normSpk, Boolean(options?.strict));
}

const OPENING_DEVOTIONAL_WORDS = new Set([
  'اعوذ',
  'بالله',
  'من',
  'الشيطان',
  'الرجيم',
  'بسم',
  'الله',
  'الرحمن',
  'الرحمان',
  'الرحيم',
]);

/**
 * Checks whether spoken tokens represent a standard Isti'adha or Basmala opening
 * so reciters starting a page with "A'udhu billah" or "Bismillah" aren't penalized on Ayah 1.
 */
export function isOpeningDevotionalWord(token: string): boolean {
  const norm = normalizeArabicText(token);
  return OPENING_DEVOTIONAL_WORDS.has(norm);
}

/**
 * Analyzes pronunciation discrepancies to generate actionable Tajweed tips
 */
export function diagnoseTajweedDiscrepancy(expected: string, spoken: string): { reason: string; tip: string } {
  const exp = normalizeArabicText(expected);
  const spk = normalizeArabicText(spoken);

  if (!spk || spk === '(Skipped)') {
    return {
      reason: 'Word Skipped or Missed',
      tip: `Recite "${expected}" clearly in its verse order.`
    };
  }

  if (/[عحغخ]/.test(exp) && !/[عحغخ]/.test(spk)) {
    return {
      reason: 'Throat Articulation (Makhraj Al-Halq)',
      tip: 'Focus on clear articulation from the throat for letters like ع and ح.'
    };
  }

  if (/[صضطظق]/.test(exp) && !/[صضطظق]/.test(spk)) {
    return {
      reason: 'Heavy Letter Resonance (Tafkheem)',
      tip: 'Elevate the back of the tongue for deep Tafkheem resonance.'
    };
  }

  if (/[قطبجد]/.test(exp)) {
    return {
      reason: 'Qalqalah & Letter Clarity',
      tip: `Enunciate "${expected}" with crisp articulation and balanced vowel length.`
    };
  }

  if (/[نم]/.test(exp)) {
    return {
      reason: 'Nasalization (Ghunnah Timing)',
      tip: 'Hold Ghunnah with steady nasal resonance (2 counts) on Noon and Meem.'
    };
  }

  return {
    reason: 'Word Mismatch',
    tip: `Expected "${expected}". Re-read this word to turn it green.`
  };
}

export function toArabicDigits(num: number | string): string {
  const digits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(num).replace(/[0-9]/g, (d) => digits[parseInt(d, 10)]);
}

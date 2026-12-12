// Advanced Arabic Orthography Normalizer & Speech Matcher for Quran Recitation

// Common Quranic Uthmani -> Standard Arabic (Web Speech ar-SA) orthographic equivalences
const UTHMANI_EQUIVALENCES: Record<string, string[]> = {
  'الرحمن': ['الرحمان'],
  'الرحمان': ['الرحمن'],
  'الصلوه': ['الصلاه'],
  'الصلاه': ['الصلوه'],
  'الزكوه': ['الزكاه'],
  'الزكاه': ['الزكوه'],
  'الحيوه': ['الحياة', 'الحياه'],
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
  'هولاء': ['هاولاء', 'هاؤلاء'],
  'اوليك': ['اولائك'],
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
  'الم': ['الف لام ميم'],
  'يس': ['ياسين'],
  'طه': ['طاها'],
  'حم': ['حاميم', 'حا ميم'],
  'ق': ['قاف'],
  'ن': ['نون'],
  'ص': ['صاد'],
};

/**
 * Strips all Quranic diacritics, harakat, tanween, tajweed markers,
 * waqf symbols, small letters, and normalizes various orthographic glyphs
 * (Alif variations, Ta Marbuta, Ya/Alif Maqsura).
 */
export function normalizeArabicText(text: string): string {
  if (!text) return '';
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
 * Consonant-leaning phonetic skeleton for tolerant comparison of Arabic words
 * (strips standalone hamza/dagger-alif spelling differences while preserving word structure).
 */
function toPhoneticSkeleton(normalizedWord: string): string {
  return normalizedWord
    .replace(/ء/g, '')
    .replace(/(.)\1+/g, '$1'); // collapse accidental doubled letters from ASR
}

/**
 * Returns accepted normalized orthographic variants for a Quranic word.
 */
export function expandUthmaniVariants(word: string): string[] {
  const norm = normalizeArabicText(word);
  if (!norm) return [];
  const variants = new Set<string>([norm]);

  const direct = UTHMANI_EQUIVALENCES[norm];
  if (direct) direct.forEach((v) => variants.add(v));

  // Handle "و" / "ف" / "ب" / "ل" / "ك" prefix followed by a word in UTHMANI_EQUIVALENCES
  const prefixMatch = norm.match(/^([وفبلك])(.{3,})$/);
  if (prefixMatch) {
    const [, pfx, stem] = prefixMatch;
    const stemEquiv = UTHMANI_EQUIVALENCES[stem];
    if (stemEquiv) {
      stemEquiv.forEach((v) => variants.add(pfx + v));
    }
  }

  // Handle Uthmani "يا" + "ايها" / "ال" / standalone hamza
  if (norm.includes('ء')) {
    variants.add(norm.replace(/ء/g, ''));
    variants.add(norm.replace(/ء/g, 'ا'));
  }

  return Array.from(variants);
}

/**
 * Computes Levenshtein Distance for fuzzy Arabic word matching
 */
export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));

  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        dp[i][j] = 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
      }
    }
  }
  return dp[m][n];
}

/**
 * Calculates similarity coefficient (0.0 to 1.0) between two Arabic strings
 */
export function calculateArabicSimilarity(s1: string, s2: string): number {
  const n1 = normalizeArabicText(s1);
  const n2 = normalizeArabicText(s2);
  if (!n1 || !n2) return 0;
  if (n1 === n2) return 1.0;

  const variants1 = expandUthmaniVariants(n1);
  const variants2 = expandUthmaniVariants(n2);
  for (const v1 of variants1) {
    for (const v2 of variants2) {
      if (v1 === v2) return 1.0;
    }
  }

  let bestSim = 0;
  for (const v1 of variants1) {
    for (const v2 of variants2) {
      const maxLen = Math.max(v1.length, v2.length);
      if (maxLen === 0) continue;
      const dist = levenshteinDistance(v1, v2);
      const levSim = 1 - dist / maxLen;
      if (levSim > bestSim) bestSim = levSim;

      const sk1 = toPhoneticSkeleton(v1);
      const sk2 = toPhoneticSkeleton(v2);
      if (sk1 && sk2) {
        const skMax = Math.max(sk1.length, sk2.length);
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
 * Checks if a spoken token matches an expected Quranic word with Arabic ASR tolerance
 */
export function isWordMatch(expected: string, spoken: string, options?: WordMatchOptions): boolean {
  const normExp = normalizeArabicText(expected);
  const normSpk = normalizeArabicText(spoken);

  if (!normExp || !normSpk) return false;
  if (normExp === normSpk) return true;

  const expVariants = expandUthmaniVariants(normExp);
  const spkVariants = expandUthmaniVariants(normSpk);

  for (const ev of expVariants) {
    for (const sv of spkVariants) {
      if (ev === sv) return true;
    }
  }

  // Exact phonetic skeleton match (handles Uthmani hamza/alif quirks like السما/السماء)
  const skExp = toPhoneticSkeleton(normExp);
  const skSpk = toPhoneticSkeleton(normSpk);
  if (skExp && skExp === skSpk) return true;

  // Short words (1-2 chars like و، في، من، عن، قد، قل، هم، ما، لا): require exact or variant match only
  // Prevents false matches like "من" == "عن" or "في" == "لي".
  if (normExp.length <= 2 || normSpk.length <= 2) {
    return false;
  }

  // Handle single conjunction/preposition prefix discrepancy only when remaining stem is >= 3 chars
  const stripSinglePrefix = (w: string) => w.replace(/^(و|ف|ب|ل|ك)(?=.{3,})/, '');
  const expStem = stripSinglePrefix(normExp);
  const spkStem = stripSinglePrefix(normSpk);
  if (expStem.length >= 3 && spkStem.length >= 3 && expStem === spkStem) {
    return true;
  }

  const sim = calculateArabicSimilarity(normExp, normSpk);
  if (options?.strict) {
    if (normExp.length >= 5 && sim >= 0.78) return true;
    return sim >= 0.85;
  }

  // Standard live recitation tolerance
  if (normExp.length === 3) {
    // For 3-letter words (e.g. قال، كان، خلق، ربك) avoid false matches between different roots
    return sim >= 0.75 || (skExp.length === 3 && levenshteinDistance(skExp, skSpk) === 0);
  }

  if (sim >= 0.68) return true;

  const dist = levenshteinDistance(normExp, normSpk);
  if (normExp.length >= 6 && dist <= 2) return true;
  if (normExp.length >= 4 && dist <= 1) return true;

  return false;
}

/**
 * Checks whether spoken tokens represent a standard Isti'adha or Basmala opening
 * so reciters starting a page with "A'udhu billah" or "Bismillah" aren't penalized on Ayah 1.
 */
export function isOpeningDevotionalWord(token: string): boolean {
  const norm = normalizeArabicText(token);
  const openingWords = new Set([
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
  return openingWords.has(norm);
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

  // Throat letters (Halq): 'Ayn, Haa, Ghayn, Khaa
  if (/[عحغخ]/.test(exp) && !/[عحغخ]/.test(spk)) {
    return {
      reason: 'Throat Articulation (Makhraj Al-Halq)',
      tip: 'Focus on clear articulation from the throat for letters like ع and ح.'
    };
  }

  // Heavy vs Light (Tafkheem / Tarqeeq): Saad, Daad, Taa, Dhaa, Qaf
  if (/[صضطظق]/.test(exp) && !/[صضطظق]/.test(spk)) {
    return {
      reason: 'Heavy Letter Resonance (Tafkheem)',
      tip: 'Elevate the back of the tongue for deep Tafkheem resonance.'
    };
  }

  // Qalqalah Letters: Qaf, Taa, Baa, Jeem, Daal (قطب جد)
  if (/[قطبجد]/.test(exp)) {
    return {
      reason: 'Qalqalah & Letter Clarity',
      tip: `Enunciate "${expected}" with crisp articulation and balanced vowel length.`
    };
  }

  // Nasalization (Ghunnah): Noon / Meem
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

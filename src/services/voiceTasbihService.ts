import { NativeAudioBridge } from './nativeAudioService';
import { getUserScopedItem, setUserScopedItem } from '../lib/userStorage.ts';

export interface RecognizedSupplication {
  id: string;
  name: string;
  arabic: string;
  transliteration: string;
  meaning: string;
  count: number;
  isCustom?: boolean;
  keywords?: string[];
}

export type VoiceRecognitionLanguage = 'en-US' | 'ar-SA';

export const DEFAULT_SUPPLICATIONS: Omit<RecognizedSupplication, 'count'>[] = [
  {
    id: 'subhanallah',
    name: 'SubhanAllah',
    arabic: 'سُبْحَانَ اللَّهِ',
    transliteration: 'Subḥānallāh',
    meaning: 'Glory be to Allah'
  },
  {
    id: 'alhamdulillah',
    name: 'Alhamdulillah',
    arabic: 'الْحَمْدُ لِلَّهِ',
    transliteration: 'Alḥamdulillāh',
    meaning: 'Praise be to Allah'
  },
  {
    id: 'allahuakbar',
    name: 'Allahu Akbar',
    arabic: 'اللَّهُ أَكْبَرُ',
    transliteration: 'Allāhu Akbar',
    meaning: 'Allah is the Greatest'
  },
  {
    id: 'astaghfirullah',
    name: 'Astaghfirullah',
    arabic: 'أَسْتَغْفِرُ اللَّهَ',
    transliteration: 'Astaghfirullāh',
    meaning: 'I seek the forgiveness of Allah'
  },
  {
    id: 'lailahaillallah',
    name: 'La ilaha illa Allah',
    arabic: 'لَا إِلَهَ إِلَّا اللَّهُ',
    transliteration: 'Lā ilāha illallāh',
    meaning: 'There is no god but Allah'
  },
  {
    id: 'subhanallahi_wa_bihamdihi',
    name: 'SubhanAllahi wa bihamdihi',
    arabic: 'سُبْحَانَ اللَّهِ وَبِحَمْدِهِ',
    transliteration: 'Subḥānallāhi wa bi-ḥamdih',
    meaning: 'Glory be to Allah and all praise is His'
  },
  {
    id: 'subhanallahil_adheem',
    name: 'SubhanAllahil Adheem',
    arabic: 'سُبْحَانَ اللَّهِ الْعَظِيمِ',
    transliteration: 'Subḥānallāhil ‘Aẓīm',
    meaning: 'Glory be to Allah the Almighty'
  },
  {
    id: 'lahawla',
    name: 'La hawla wa la quwwata illa billah',
    arabic: 'لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ',
    transliteration: 'Lā ḥawla wa lā quwwata illā billāh',
    meaning: 'There is no power nor strength except with Allah'
  },
  {
    id: 'salawat',
    name: 'Allahumma Salli Ala Muhammad',
    arabic: 'اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ',
    transliteration: 'Allāhumma ṣalli ‘alā Muḥammad',
    meaning: 'O Allah, send blessings upon Muhammad'
  },
  {
    id: 'hasbunallah',
    name: 'Hasbunallahu wa Ni\'mal Wakeel',
    arabic: 'حَسْبُنَا اللَّهُ وَنِعْمَ الْوَكِيلُ',
    transliteration: 'Ḥasbunallāhu wa ni‘mal wakīl',
    meaning: 'Allah is sufficient for us, and He is the best disposer of affairs'
  },
  {
    id: 'yahayyu_yaqayyum',
    name: 'Ya Hayyu Ya Qayyum',
    arabic: 'يَا حَيُّ يَا قَيُّومُ',
    transliteration: 'Yā Ḥayyu Yā Qayyūm',
    meaning: 'O Ever-Living, O Sustainer of all existence'
  },
  {
    id: 'rabbi_ighfirli',
    name: 'Rabbi Ighfir Li',
    arabic: 'رَبِّ اغْفِرْ لِي',
    transliteration: 'Rabbi-ghfir lī',
    meaning: 'My Lord, forgive me'
  }
];

export const KNOWN_SUPPLICATIONS = DEFAULT_SUPPLICATIONS;

export interface VoiceTasbihListener {
  onStatusChange?: (isListening: boolean) => void;
  onSupplicationRecognized?: (supplication: Omit<RecognizedSupplication, 'count'>, countToAdd: number, rawTranscript: string) => void;
  onInterimTranscript?: (transcript: string) => void;
  onError?: (err: string) => void;
}

const LANG_STORAGE_KEY = 'sanctuary_voice_tasbih_lang';

const BUILTIN_PATTERNS: { id: string; keywords: string[] }[] = [
  {
    id: 'subhanallahi_wa_bihamdihi',
    keywords: [
      'subhanallahi wa bihamdihi',
      'subhanallahi wabihamdihi',
      'subhan allah wa bihamdihi',
      'subhanallahi wa bihamdih',
      'subhan allah wa bihamdih',
      'subhanallah wa bihamdihi',
      'subhana allah wa bihamdihi',
      'سبحان الله وبحمده',
      'سبحان الله و بحمده'
    ]
  },
  {
    id: 'subhanallahil_adheem',
    keywords: [
      'subhanallahil adheem',
      'subhanallahil azim',
      'subhanallahi al adheem',
      'subhanallahi al azeem',
      'subhan allahil adheem',
      'subhan allah al azeem',
      'subhanallah al azeem',
      'subhanallah al adheem',
      'سبحان الله العظيم'
    ]
  },
  {
    id: 'lahawla',
    keywords: [
      'la hawla wa la quwwata illa billah',
      'la hawla wala quwwata illa billah',
      'la hawla wa la quwwata',
      'la hawla wala quwwata',
      'la hawla',
      'lahawla',
      'لا حول ولا قوة إلا بالله',
      'لا حول ولا قوة الا بالله',
      'لا حول ولاقوة الا بالله'
    ]
  },
  {
    id: 'salawat',
    keywords: [
      'allahumma salli ala muhammad',
      'allahumma salli ala sayyidina muhammad',
      'allahumma barik ala muhammad',
      'sallallahu alayhi wa sallam',
      'sallallahu alaihi wasallam',
      'salli ala muhammad',
      'allahumma salli',
      'اللهم صل على محمد',
      'اللهم صل وسلم على نبينا محمد',
      'اللهم صل وسلم',
      'صلى الله عليه وسلم'
    ]
  },
  {
    id: 'hasbunallah',
    keywords: [
      'hasbunallahu wa nimal wakeel',
      'hasbunallah wa nimal wakeel',
      'hasbunallah wa ni mal wakeel',
      'hasbunallahu',
      'hasbunallah',
      'hasbiyallahu',
      'hasbiyallah',
      'حسبنا الله ونعم الوكيل',
      'حسبنا الله و نعم الوكيل',
      'حسبنا الله',
      'حسبي الله ونعم الوكيل',
      'حسبي الله'
    ]
  },
  {
    id: 'yahayyu_yaqayyum',
    keywords: [
      'ya hayyu ya qayyum',
      'ya hayy ya qayyum',
      'ya hayyu ya qayoom',
      'يا حي يا قيوم',
      'ياحي ياقيوم'
    ]
  },
  {
    id: 'rabbi_ighfirli',
    keywords: [
      'rabbi ighfirli',
      'rabbighfirli',
      'rabbi ighfir li',
      'rabbi ghfirli',
      'rabbi ghfir li',
      'رب اغفر لي',
      'ربي اغفر لي',
      'رب اغفرلي'
    ]
  },
  {
    id: 'lailahaillallah',
    keywords: [
      'la ilaha illallah muhammadur rasulullah',
      'la ilaha illa allah',
      'la ilaha illallah',
      'lailahaillallah',
      'la illaha illallah',
      'la ilaha ila allah',
      'there is no god but allah',
      'لا اله الا الله',
      'لا إله إلا الله',
      'لااله الا الله'
    ]
  },
  {
    id: 'astaghfirullah',
    keywords: [
      'astaghfirullah al azeem',
      'astaghfirullah al adheem',
      'astaghfirullahal azeem',
      'astaghfirullahal azim',
      'astaghfirullah',
      'astaghfir ullah',
      'astagfirullah',
      'astagferullah',
      'astaghfarullah',
      'i seek forgiveness from allah',
      'استغفر الله العظيم',
      'استغفر الله',
      'استغفرالله'
    ]
  },
  {
    id: 'allahuakbar',
    keywords: [
      'allahu akbar kabira',
      'allahu akbar',
      'allah hu akbar',
      'allah akbar',
      'allaho akbar',
      'allahuakbar',
      'allah is the greatest',
      'allah is greatest',
      'god is the greatest',
      'الله أكبر',
      'الله اكبر'
    ]
  },
  {
    id: 'alhamdulillah',
    keywords: [
      'alhamdulillah',
      'alhamdu lillah',
      'alhamdu lillahi',
      'al hamdu lillah',
      'alhamdulilah',
      'elhamdulillah',
      'alhamdullilah',
      'alhamdullillah',
      'praise be to allah',
      'all praise be to allah',
      'praise to allah',
      'الحمد لله',
      'الحمدلله'
    ]
  },
  {
    id: 'subhanallah',
    keywords: [
      'subhanallah',
      'subhan allah',
      'subhana allah',
      'subhaanallah',
      'sobhana allah',
      'subhanallahi',
      'glory be to allah',
      'glory to allah',
      'سبحان الله',
      'سبحان الله وبحمده'
    ]
  }
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeSpeechText(input: string): string {
  if (!input) return '';
  return input
    // Strip Arabic diacritics / harakat / tatweel / Quranic annotation marks
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    // Normalize Arabic letter variants
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()'"؟،؛«»\[\]<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export class VoiceTasbihService {
  private static recognition: any = null;
  private static isListening: boolean = false;
  private static listeners: Set<VoiceTasbihListener> = new Set();
  private static shouldKeepListening: boolean = false;
  private static restartTimeout: any = null;
  private static keepAliveInterval: any = null;
  private static audioContext: AudioContext | null = null;
  private static isRestarting: boolean = false;
  private static freeWordMode: boolean = false;

  // Per-resultIndex committed dhikr counts prevent prefix double-counting & missed repetitions
  private static committedByResultIndex: Map<number, Map<string, number>> = new Map();

  static isSupported(): boolean {
    return typeof window !== 'undefined' && ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window);
  }

  static getLanguage(): VoiceRecognitionLanguage {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      if (saved === 'ar-SA' || saved === 'en-US') return saved;
    } catch {}
    return 'en-US';
  }

  static setLanguage(lang: VoiceRecognitionLanguage) {
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {}
    if (this.shouldKeepListening) {
      this.committedByResultIndex.clear();
      this.isRestarting = false;
      this.initRecognitionSession();
    }
  }

  static getFreeWordMode(): boolean {
    return this.freeWordMode;
  }

  static setFreeWordMode(enabled: boolean) {
    this.freeWordMode = enabled;
  }

  static getCustomSupplications(): Omit<RecognizedSupplication, 'count'>[] {
    try {
      const saved = getUserScopedItem('sanctuary_custom_supplications');
      if (saved) {
        return JSON.parse(saved);
      }
    } catch (e) {
      console.warn('Error reading custom supplications:', e);
    }
    return [];
  }

  static saveCustomSupplication(supp: {
    name: string;
    arabic?: string;
    transliteration?: string;
    meaning?: string;
    keywords?: string[];
  }): Omit<RecognizedSupplication, 'count'> {
    const list = this.getCustomSupplications();
    const id = 'custom_' + Date.now();
    const newSupp: Omit<RecognizedSupplication, 'count'> = {
      id,
      name: supp.name.trim(),
      arabic: supp.arabic?.trim() || supp.name.trim(),
      transliteration: supp.transliteration?.trim() || supp.name.trim(),
      meaning: supp.meaning?.trim() || 'Custom Devotional Supplication',
      isCustom: true,
      keywords: supp.keywords && supp.keywords.length > 0 ? supp.keywords : [supp.name.toLowerCase().trim()]
    };
    list.unshift(newSupp);
    setUserScopedItem('sanctuary_custom_supplications', JSON.stringify(list));
    return newSupp;
  }

  static deleteCustomSupplication(id: string) {
    const list = this.getCustomSupplications().filter(s => s.id !== id);
    setUserScopedItem('sanctuary_custom_supplications', JSON.stringify(list));
  }

  static getAllSupplications(): Omit<RecognizedSupplication, 'count'>[] {
    const custom = this.getCustomSupplications();
    return [...custom, ...DEFAULT_SUPPLICATIONS];
  }

  private static lastSoundTime: number = 0;

  static playBeadSound(
    variant: 'onyx' | 'pearl' | 'amber' | 'sandalwood' | 'walnut' | 'tigereye' | 'ruby' | 'wood' | 'crystal' = 'pearl'
  ) {
    try {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - this.lastSoundTime < 24) return;
      this.lastSoundTime = now;

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;

      if (!this.audioContext || this.audioContext.state === 'closed') {
        this.audioContext = new AudioCtx();
      }
      if (this.audioContext.state === 'suspended') {
        void this.audioContext.resume().catch(() => {});
      }

      const ctx = this.audioContext;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      let freq = 980;
      let oscType: OscillatorType = 'sine';
      let duration = 0.065;

      switch (variant) {
        case 'crystal':
        case 'ruby':
          freq = 1280;
          oscType = 'triangle';
          duration = 0.06;
          break;
        case 'pearl':
          freq = 1080;
          oscType = 'sine';
          duration = 0.055;
          break;
        case 'onyx':
        case 'tigereye':
          freq = 780;
          oscType = 'triangle';
          duration = 0.06;
          break;
        case 'wood':
        case 'sandalwood':
          freq = 520;
          oscType = 'sine';
          duration = 0.07;
          break;
        case 'walnut':
          freq = 410;
          oscType = 'sine';
          duration = 0.075;
          break;
        case 'amber':
        default:
          freq = 880;
          oscType = 'sine';
          duration = 0.065;
          break;
      }

      const t0 = ctx.currentTime;
      osc.type = oscType;
      osc.frequency.setValueAtTime(freq, t0);
      osc.frequency.exponentialRampToValueAtTime(140, t0 + duration);

      gain.gain.setValueAtTime(0.11, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {}
      };

      osc.start(t0);
      osc.stop(t0 + duration + 0.005);
    } catch {}
  }

  static subscribe(listener: VoiceTasbihListener): () => void {
    this.listeners.add(listener);
    if (listener.onStatusChange) {
      listener.onStatusChange(this.isListening);
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  private static notifyStatus(status: boolean) {
    this.isListening = status;
    this.listeners.forEach(l => l.onStatusChange?.(status));
  }

  private static notifySupplication(supp: Omit<RecognizedSupplication, 'count'>, countToAdd: number, raw: string) {
    this.listeners.forEach(l => l.onSupplicationRecognized?.(supp, countToAdd, raw));
  }

  private static notifyInterim(transcript: string) {
    this.listeners.forEach(l => l.onInterimTranscript?.(transcript));
  }

  private static notifyError(err: string) {
    this.listeners.forEach(l => l.onError?.(err));
  }

  /**
   * Longest-first, non-overlapping multi-phrase matcher for normalized Arabic + transliteration + English.
   * Ensures e.g. "SubhanAllahi wa bihamdihi" does not double-count as "SubhanAllah",
   * while "SubhanAllah Alhamdulillah Allahu Akbar" counts +1 of each accurately.
   */
  static matchAllSupplications(
    text: string,
    options?: { deferTrailingPrefix?: boolean }
  ): Array<{ supplication: Omit<RecognizedSupplication, 'count'>; count: number }> {
    const clean = normalizeSpeechText(text);
    if (!clean) return [];

    type TriggerEntry = {
      keyword: string;
      supplication: Omit<RecognizedSupplication, 'count'>;
    };

    const entries: TriggerEntry[] = [];
    const customList = typeof localStorage !== 'undefined' ? this.getCustomSupplications() : [];

    for (const cust of customList) {
      const rawTriggers = [cust.name, cust.transliteration, cust.arabic, ...(cust.keywords || [])];
      const seen = new Set<string>();
      for (const t of rawTriggers) {
        const norm = normalizeSpeechText(t);
        if (norm.length >= 2 && !seen.has(norm)) {
          seen.add(norm);
          entries.push({ keyword: norm, supplication: cust });
        }
      }
    }

    for (const pat of BUILTIN_PATTERNS) {
      const supp = DEFAULT_SUPPLICATIONS.find((s) => s.id === pat.id);
      if (!supp) continue;
      const seen = new Set<string>();
      for (const kw of pat.keywords) {
        const norm = normalizeSpeechText(kw);
        if (norm.length >= 2 && !seen.has(norm)) {
          seen.add(norm);
          entries.push({ keyword: norm, supplication: supp });
        }
      }
    }

    // Sort longest keyword first so composite dhikr (e.g. SubhanAllahi wa bihamdihi) consumes span before prefix (SubhanAllah)
    entries.sort((a, b) => b.keyword.length - a.keyword.length);

    let working = ` ${clean} `;
    const hitCounts = new Map<string, { supplication: Omit<RecognizedSupplication, 'count'>; count: number }>();

    // Prefix keywords that may later extend into a longer composite dhikr if currently at the very end of an interim transcript
    const extensibleEndPrefixes = new Set([
      'subhanallah',
      'subhan allah',
      'subhana allah',
      'subhanallahi',
      'سبحان الله',
      'hasbunallah',
      'hasbunallahu',
      'حسبنا الله'
    ]);

    for (const entry of entries) {
      const kw = entry.keyword;
      const regex = new RegExp(`(^|\\s)(${escapeRegex(kw)})(?=\\s|$)`, 'g');
      working = working.replace(regex, (fullMatch, lead: string, matched: string, offset: number, fullStr: string) => {
        if (options?.deferTrailingPrefix && extensibleEndPrefixes.has(kw)) {
          const after = fullStr.slice(offset + fullMatch.length).trim();
          if (after.length === 0) {
            return fullMatch;
          }
        }
        const existing = hitCounts.get(entry.supplication.id);
        if (existing) {
          existing.count += 1;
        } else {
          hitCounts.set(entry.supplication.id, { supplication: entry.supplication, count: 1 });
        }
        return lead + ' '.repeat(matched.length);
      });
    }

    const matches = Array.from(hitCounts.values());

    if (matches.length === 0 && this.freeWordMode && !options?.deferTrailingPrefix) {
      const leftoverWords = working.trim().split(/\s+/).filter((w) => w.length >= 2);
      if (leftoverWords.length > 0) {
        return [{
          supplication: {
            id: 'spoken_dhikr',
            name: 'Spoken Dhikr',
            arabic: 'ذِكْرٌ وَدُعَاء',
            transliteration: clean.charAt(0).toUpperCase() + clean.slice(1),
            meaning: 'Remembrance & Supplication of Allah'
          },
          count: 1
        }];
      }
    }

    return matches;
  }

  /**
   * Backward-compatible single-match helper (returns highest-count / primary matched dhikr).
   */
  static matchSupplication(text: string): { supplication: Omit<RecognizedSupplication, 'count'>; count: number } | null {
    const all = this.matchAllSupplications(text);
    return all.length > 0 ? all[0] : null;
  }

  private static pickBestAlternativeTranscript(result: any): {
    transcript: string;
    matches: Array<{ supplication: Omit<RecognizedSupplication, 'count'>; count: number }>;
  } {
    const isFinal = Boolean(result?.isFinal);
    const primaryTranscript = String(result?.[0]?.transcript || '');
    const length = Number(result?.length || 0);

    let bestTranscript = primaryTranscript;
    let bestMatches = this.matchAllSupplications(primaryTranscript, { deferTrailingPrefix: !isFinal });
    let bestScore = bestMatches.reduce((acc, m) => acc + m.count, 0);

    for (let j = 1; j < length; j++) {
      const altTranscript = String(result[j]?.transcript || '');
      if (!altTranscript.trim()) continue;
      const altMatches = this.matchAllSupplications(altTranscript, { deferTrailingPrefix: !isFinal });
      const altScore = altMatches.reduce((acc, m) => acc + m.count, 0);
      if (altScore > bestScore) {
        bestScore = altScore;
        bestTranscript = altTranscript;
        bestMatches = altMatches;
      }
    }

    return { transcript: bestTranscript, matches: bestMatches };
  }

  /**
   * Computes exact per-resultIndex, per-dhikr deltas across interim updates and final resolution.
   */
  private static processResultEntry(resultIndex: number, result: any): string {
    const isFinal = Boolean(result?.isFinal);
    const { transcript, matches } = this.pickBestAlternativeTranscript(result);
    if (!transcript.trim()) return '';

    const prevMap = this.committedByResultIndex.get(resultIndex) || new Map<string, number>();

    for (const match of matches) {
      const id = match.supplication.id;
      const prevCommitted = prevMap.get(id) || 0;
      if (match.count > prevCommitted) {
        const delta = match.count - prevCommitted;
        prevMap.set(id, match.count);
        this.notifySupplication(match.supplication, delta, transcript);
      }
    }

    if (isFinal) {
      this.committedByResultIndex.delete(resultIndex);
    } else {
      this.committedByResultIndex.set(resultIndex, prevMap);
    }

    return isFinal ? '' : transcript;
  }

  /**
   * Spawns an internal continuous SpeechRecognition instance with seamless self-healing loop.
   */
  private static initRecognitionSession() {
    if (!this.shouldKeepListening) return;
    if (this.isRestarting) return;
    this.isRestarting = true;

    if (this.recognition) {
      try {
        this.recognition.onstart = null;
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.abort();
      } catch {}
      this.recognition = null;
    }

    try {
      const SpeechRecognition = (window as any).webkitSpeechRecognition || (window as any).SpeechRecognition;
      if (!SpeechRecognition) {
        this.isRestarting = false;
        this.notifyError('Speech recognition is not supported in this browser.');
        return;
      }

      const rec = new SpeechRecognition();
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 5;
      rec.lang = this.getLanguage();

      rec.onstart = () => {
        this.isRestarting = false;
        if (this.shouldKeepListening) {
          this.notifyStatus(true);
        }
      };

      rec.onresult = (event: any) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const pieceInterim = this.processResultEntry(i, event.results[i]);
          if (pieceInterim) {
            interim += (interim ? ' ' : '') + pieceInterim;
          }
        }
        if (interim) {
          this.notifyInterim(interim);
        }
      };

      rec.onerror = (e: any) => {
        const errType = e?.error;
        if (errType === 'not-allowed' || errType === 'service-not-allowed') {
          this.shouldKeepListening = false;
          this.isRestarting = false;
          this.notifyError('Microphone permission is required for continuous voice Tasbih.');
          this.stop();
          return;
        }

        if (this.shouldKeepListening) {
          this.scheduleRestart(80);
        }
      };

      rec.onend = () => {
        this.committedByResultIndex.clear();
        this.isRestarting = false;
        if (this.shouldKeepListening) {
          this.scheduleRestart(80);
        } else {
          this.notifyStatus(false);
        }
      };

      this.recognition = rec;
      rec.start();
    } catch {
      this.isRestarting = false;
      if (this.shouldKeepListening) {
        this.scheduleRestart(150);
      }
    }
  }

  private static scheduleRestart(delayMs: number = 80) {
    if (this.restartTimeout) {
      clearTimeout(this.restartTimeout);
    }
    this.restartTimeout = setTimeout(() => {
      if (this.shouldKeepListening) {
        this.isRestarting = false;
        this.initRecognitionSession();
      }
    }, delayMs);
  }

  static async start() {
    if (!this.isSupported()) {
      this.notifyError('Voice recognition is not supported in this environment.');
      return;
    }

    if (NativeAudioBridge.isAndroidNative() && !NativeAudioBridge.hasMicPermission()) {
      const granted = await NativeAudioBridge.requestMicPermission();
      if (!granted) {
        this.notifyError('Microphone permission is required for continuous voice Tasbih.');
        return;
      }
    }

    this.shouldKeepListening = true;
    this.committedByResultIndex.clear();
    this.isRestarting = false;

    this.notifyStatus(true);

    if (this.restartTimeout) {
      clearTimeout(this.restartTimeout);
      this.restartTimeout = null;
    }

    if (!this.keepAliveInterval) {
      this.keepAliveInterval = setInterval(() => {
        if (this.shouldKeepListening && (!this.recognition || !this.isListening)) {
          this.isRestarting = false;
          this.initRecognitionSession();
        }
      }, 2000);
    }

    this.initRecognitionSession();
  }

  static stop() {
    this.shouldKeepListening = false;
    this.isRestarting = false;
    this.committedByResultIndex.clear();

    if (this.restartTimeout) {
      clearTimeout(this.restartTimeout);
      this.restartTimeout = null;
    }

    if (this.keepAliveInterval) {
      clearInterval(this.keepAliveInterval);
      this.keepAliveInterval = null;
    }

    if (this.recognition) {
      try {
        this.recognition.onstart = null;
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.stop();
        this.recognition.abort();
      } catch {}
      this.recognition = null;
    }

    this.notifyStatus(false);
  }

  static toggle() {
    if (this.isListening || this.shouldKeepListening) {
      this.stop();
    } else {
      void this.start();
    }
  }

  static getListeningState(): boolean {
    return this.isListening;
  }
}

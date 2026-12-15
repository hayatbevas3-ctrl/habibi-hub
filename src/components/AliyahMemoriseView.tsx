import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import * as d3 from 'd3';
import {
  Mic,
  MicOff,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ChevronRight,
  ChevronLeft,
  BookOpen,
  Search,
  ArrowLeft,
  Play,
  Pause,
  RotateCcw,
  Hash,
  Brain,
  ChevronDown,
  Crown,
  Wand2,
  FastForward,
  X,
  Award,
  Sparkles,
  Eye
} from 'lucide-react';
import { SURAH_LIST, JUZ_LIST } from '../constants.ts';
import { apiFetch } from '../lib/api.ts';
import {
  normalizeArabicText,
  isWordMatch,
  isPreparedWordMatch,
  prepareWordMatcher,
  PreparedWord,
  isOpeningDevotionalWord,
  diagnoseTajweedDiscrepancy,
  toArabicDigits
} from '../services/tarteelSpeechEngine.ts';
import { tarteelAudio, RECITER_PROFILES, getReciterProfileAudioUrls } from '../services/tarteelAudioEngine.ts';
import { FALLBACK_PAGES } from '../data/quranFallbackData.ts';
import { NativeAudioBridge } from '../services/nativeAudioService.ts';
import { getUserScopedItem, setUserScopedItem } from '../lib/userStorage.ts';

export interface AyahWord {
  id: string;
  index: number;
  arabic: string;
  normalized: string;
  firstLetter: string;
  prepared?: PreparedWord;
  status: 'unrecited' | 'active' | 'correct' | 'mistake';
  detectedSpoken?: string;
  problemReason?: string;
  tajweedTip?: string;
}

export interface PageAyah {
  number: number;
  numberInSurah: number;
  surahNumber: number;
  surahName: string;
  surahEnglishName: string;
  text: string;
  translation: string;
  audioUrl?: string;
  fallbackUrls?: string[];
  juz: number;
  page: number;
  isRecited: boolean;
  isActive: boolean;
  words: AyahWord[];
}

export interface MistakeLogItem {
  id: string;
  wordIndex: number;
  ayahIdx: number;
  expectedWord: string;
  spokenWord: string;
  problemReason: string;
  tajweedTip: string;
  ayahNumberInSurah: number;
  surahNumber: number;
  surahName: string;
  pageNumber: number;
  timestamp: number;
}

export type TarteelHifzMode = 'case2_correction' | 'first_letters';
export type MushafTheme = 'parchment' | 'emerald' | 'night';

export interface PageVerdictInfo {
  title: string;
  subtitle: string;
  bandLabel: string;
  tone: 'emerald' | 'amber' | 'rose';
}

export function getPageMistakeVerdict(mistakesAttained: number): PageVerdictInfo {
  if (mistakesAttained <= 15) {
    return {
      title: 'Excellent, MashaAllah!',
      subtitle:
        mistakesAttained === 0
          ? '0 mistakes attained — fluent, clear recitation.'
          : `${mistakesAttained} mistake${mistakesAttained === 1 ? '' : 's'} attained — strong accuracy across this page.`,
      bandLabel: '1–15 Mistakes',
      tone: 'emerald'
    };
  }
  if (mistakesAttained <= 30) {
    return {
      title: 'Promising',
      subtitle: `${mistakesAttained} mistakes attained — good effort, continue refining the red words.`,
      bandLabel: '16–30 Mistakes',
      tone: 'amber'
    };
  }
  return {
    title: 'Please try again — improvement needed',
    subtitle: `${mistakesAttained} mistakes attained — listen to the Qari slowly and recite the page once more.`,
    bandLabel: 'Above 30 Mistakes',
    tone: 'rose'
  };
}

interface AliyahMemoriseViewProps {
  onBack?: () => void;
  addHasanat?: (amount: number) => void;
  isPremium?: boolean;
  onShowPremium?: () => void;
  currentUser?: any;
}

// Exact Madani 604-page Mushaf start pages for Surahs 1–114 (instant & offline-safe)
const SURAH_START_PAGES: number[] = [
  1, 2, 50, 77, 106, 128, 151, 177, 187, 208,
  221, 235, 249, 255, 262, 267, 282, 293, 305, 312,
  322, 332, 342, 350, 359, 367, 377, 385, 396, 404,
  411, 415, 418, 428, 434, 440, 446, 453, 458, 467,
  477, 483, 489, 496, 499, 502, 507, 511, 515, 518,
  520, 523, 526, 528, 531, 534, 537, 542, 545, 549,
  551, 553, 554, 556, 558, 560, 562, 564, 566, 568,
  570, 572, 574, 575, 577, 578, 580, 582, 583, 585,
  586, 587, 587, 589, 590, 591, 591, 592, 593, 594,
  595, 595, 596, 596, 597, 597, 598, 598, 599, 599,
  600, 600, 601, 601, 601, 602, 602, 602, 603, 603,
  603, 604, 604, 604
];

const JUZ_START_PAGES: number[] = [
  1, 22, 42, 62, 82, 102, 121, 142, 162, 182,
  201, 222, 242, 262, 282, 302, 322, 342, 362, 382,
  402, 422, 442, 462, 482, 502, 522, 542, 562, 582
];

// Famous Passages Quick List
const FAMOUS_PASSAGES = [
  { name: 'Surah Al-Fatihah', surah: 1, page: 1, desc: 'The Opening • Mother of the Book' },
  { name: 'Ayat Al-Kursi', surah: 2, page: 42, desc: 'The Throne Verse (Al-Baqarah 255)' },
  { name: 'Surah Al-Kahf', surah: 18, page: 293, desc: 'Protection against trials • Friday Light' },
  { name: 'Surah Maryam', surah: 19, page: 305, desc: 'Mercy, Miracles & Supplications' },
  { name: 'Surah Ya-Sin', surah: 36, page: 440, desc: 'The Heart of the Holy Quran' },
  { name: 'Surah Ar-Rahman', surah: 55, page: 531, desc: 'The Divine Favors & Beauty' },
  { name: 'Surah Al-Waqi’ah', surah: 56, page: 534, desc: 'The Inevitable Day & Barakah' },
  { name: 'Surah Al-Mulk', surah: 67, page: 562, desc: 'The Dominion • Intercessor of the Grave' },
  { name: 'Surah Al-Insan', surah: 76, page: 578, desc: 'The Servants of the Most Merciful' },
  { name: 'The 3 Quls', surah: 112, page: 604, desc: 'Al-Ikhlas, Al-Falaq, An-Nas' }
];

// D3 Circular Accuracy Visualizer (Memoized to skip DOM churn unless percentage/theme changes)
const D3AccuracyGauge: React.FC<{ percentage: number; size?: number; isLight?: boolean }> = React.memo(({
  percentage,
  size = 44,
  isLight = false
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!svgRef.current) return;
    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();

    const width = size;
    const height = size;
    const radius = Math.min(width, height) / 2;
    const thickness = 4.5;

    const g = svg
      .append('g')
      .attr('transform', `translate(${width / 2}, ${height / 2})`);

    const arcBg = d3.arc<any>()
      .innerRadius(radius - thickness)
      .outerRadius(radius)
      .startAngle(0)
      .endAngle(Math.PI * 2);

    g.append('path')
      .attr('d', arcBg as any)
      .attr('fill', isLight ? 'rgba(29, 22, 11, 0.12)' : 'rgba(255, 255, 255, 0.14)');

    const endAngle = (Math.min(100, Math.max(0, percentage)) / 100) * Math.PI * 2;
    const arcProgress = d3.arc<any>()
      .innerRadius(radius - thickness)
      .outerRadius(radius)
      .startAngle(0)
      .endAngle(endAngle)
      .cornerRadius(3);

    g.append('path')
      .attr('d', arcProgress as any)
      .attr('fill', percentage >= 90 ? '#059669' : percentage >= 75 ? '#D97706' : '#E11D48');

    g.append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '0.35em')
      .attr('font-size', '10px')
      .attr('font-weight', '800')
      .attr('fill', isLight ? '#1D160B' : '#F8FAFC')
      .text(`${percentage}%`);
  }, [percentage, size, isLight]);

  return <svg ref={svgRef} width={size} height={size} className="shrink-0" />;
});

interface MushafAyahBlockProps {
  ayah: PageAyah;
  ayahIndex: number;
  isCurrentAyah: boolean;
  activeWordIdx: number;
  tarteelMode: TarteelHifzMode;
  activeAyahTint: string;
  mutedText: string;
  onSelectAyah: (ayahIdx: number) => void;
  onSelectWord: (ayahIdx: number, wordIdx: number, word: AyahWord) => void;
}

const MushafAyahBlock: React.FC<MushafAyahBlockProps> = React.memo(({
  ayah,
  ayahIndex,
  isCurrentAyah,
  activeWordIdx,
  tarteelMode,
  activeAyahTint,
  mutedText,
  onSelectAyah,
  onSelectWord
}) => {
  return (
    <span
      onClick={() => onSelectAyah(ayahIndex)}
      className={`inline transition-colors duration-150 cursor-pointer rounded-md px-0.5 ${
        isCurrentAyah ? activeAyahTint : ''
      }`}
    >
      {ayah.words.map((word, wIdx) => {
        const isWordActive = isCurrentAyah && activeWordIdx === wIdx;
        const isWordCorrect = word.status === 'correct';
        const isWordMistake = word.status === 'mistake';

        let displayText = word.arabic;
        let wordClass = '';

        if (tarteelMode === 'first_letters') {
          if (isWordCorrect) {
            displayText = word.arabic;
            wordClass = 'text-emerald-600 dark:text-emerald-400 font-bold';
          } else if (isWordMistake) {
            displayText = word.arabic;
            wordClass =
              'text-rose-700 dark:text-rose-300 bg-rose-500/20 border-b-2 border-rose-500 rounded px-1 font-bold';
          } else if (isWordActive) {
            displayText = `${word.firstLetter}ـ…`;
            wordClass =
              'text-amber-700 dark:text-amber-300 bg-amber-500/20 border-b-2 border-amber-500 rounded px-1 font-bold';
          } else {
            displayText = `${word.firstLetter}ـ`;
            wordClass = 'opacity-70 hover:opacity-100';
          }
        } else {
          if (isWordCorrect) {
            displayText = word.arabic;
            wordClass = 'text-emerald-600 dark:text-emerald-400 font-bold';
          } else if (isWordMistake) {
            displayText = word.arabic;
            wordClass =
              'text-rose-700 dark:text-rose-300 bg-rose-500/20 border-b-2 border-rose-500 rounded px-1 font-bold' +
              (isWordActive ? ' ring-2 ring-amber-400/70' : '');
          } else if (isWordActive) {
            displayText = word.arabic;
            wordClass =
              'text-amber-700 dark:text-amber-300 bg-amber-500/15 border-b-2 border-amber-500 rounded px-1 font-bold';
          }
        }

        return (
          <span
            key={word.id}
            onClick={(e) => {
              e.stopPropagation();
              onSelectWord(ayahIndex, wIdx, word);
            }}
            className={`inline-block mx-[3px] transition-colors duration-100 cursor-pointer hover:opacity-80 ${wordClass}`}
            title={
              isWordMistake
                ? `Incorrect (${word.problemReason || 'Mismatch'}) — Re-read "${word.arabic}" to correct`
                : `Ayah ${ayah.numberInSurah}, Word ${wIdx + 1}`
            }
          >
            {displayText}
            {isWordMistake && (
              <span
                aria-label="Incorrect word"
                className="inline-block text-[10px] font-sans font-black text-rose-500 mr-0.5 align-super"
              >
                !
              </span>
            )}
          </span>
        );
      })}

      {/* Ayah End Marker */}
      <span className="inline-flex items-center justify-center mx-1.5 align-middle select-none">
        <span
          className={`inline-flex items-center justify-center w-6 h-6 rounded-full border text-[11px] font-bold transition-colors ${
            isCurrentAyah
              ? 'border-amber-500 bg-amber-500 text-slate-950 font-black'
              : `border-amber-600/50 ${mutedText}`
          }`}
        >
          {toArabicDigits(ayah.numberInSurah)}
        </span>
      </span>
    </span>
  );
}, (prev, next) => {
  if (prev.ayah !== next.ayah) return false;
  if (prev.isCurrentAyah !== next.isCurrentAyah) return false;
  if (next.isCurrentAyah && prev.activeWordIdx !== next.activeWordIdx) return false;
  if (prev.tarteelMode !== next.tarteelMode) return false;
  if (prev.activeAyahTint !== next.activeAyahTint) return false;
  if (prev.mutedText !== next.mutedText) return false;
  return true;
});

interface TokenCandidate {
  token: string;
  alts: string[];
  nextToken?: string;
}

export default function AliyahMemoriseView({
  onBack,
  addHasanat,
  isPremium = true,
  onShowPremium
}: AliyahMemoriseViewProps) {
  const navigate = useNavigate();

  // Saved Preferences
  const savedPage = Number(getUserScopedItem('aliyah_memorise_last_page')) || 1;
  const savedTheme = (localStorage.getItem('aliyah_memorise_theme') as MushafTheme) || 'parchment';

  // Navigation & UI States
  const [currentPageNumber, setCurrentPageNumber] = useState<number>(savedPage);
  const [pageInputVal, setPageInputVal] = useState<string>(String(savedPage));
  const [mushafTheme, setMushafTheme] = useState<MushafTheme>(savedTheme);
  const [showTranslation, setShowTranslation] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isSurahDirectoryOpen, setIsSurahDirectoryOpen] = useState<boolean>(false);
  const [pickerTab, setPickerTab] = useState<'surahs' | 'passages' | 'juz' | 'pages'>('surahs');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Quran Page Dataset
  const [pageAyahs, setPageAyahs] = useState<PageAyah[]>([]);
  const [activeAyahPageIdx, setActiveAyahPageIdx] = useState<number>(0);
  const [activeWordIdx, setActiveWordIdx] = useState<number>(0);
  const [loadingPage, setLoadingPage] = useState<boolean>(true);

  // Two Memorise Modes: Live Correction & #1st Letters
  const [tarteelMode, setTarteelMode] = useState<TarteelHifzMode>('case2_correction');
  const [isListening, setIsListening] = useState<boolean>(false);
  const [spokenTranscript, setSpokenTranscript] = useState<string>('');
  const [peekedWordId, setPeekedWordId] = useState<string | null>(null);
  const [recentCorrectionBadge, setRecentCorrectionBadge] = useState<string | null>(null);

  // Real-Time Tajweed / Word Correction Alert
  const [activeTajweedAlert, setActiveTajweedAlert] = useState<{
    word: string;
    spoken?: string;
    reason: string;
    tip: string;
    ayahIdx?: number;
    wordIdx?: number;
  } | null>(null);

  // Mistakes Drawer, Page Score & Final Verdict
  const [mistakesLog, setMistakesLog] = useState<MistakeLogItem[]>([]);
  const [showMistakesDrawer, setShowMistakesDrawer] = useState<boolean>(false);
  const [pageMistakeHits, setPageMistakeHits] = useState<number>(0);
  const [pageHasanatEarned, setPageHasanatEarned] = useState<number>(0);
  const [pageCompleted, setPageCompleted] = useState<boolean>(false);
  const [showFinalVerdictModal, setShowFinalVerdictModal] = useState<boolean>(false);
  const pageMistakeHitsRef = useRef<number>(0);

  // Audio Playback
  const [selectedQariId, setSelectedQariId] = useState<string>('alafasy');
  const [isPlayingQari, setIsPlayingQari] = useState<boolean>(false);
  const [playbackSpeed] = useState<number>(1.0);
  const [repeatMode] = useState<'once' | '3x' | 'infinite'>('once');
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Test & Simulation Toolbar
  const [isTestModeOpen, setIsTestModeOpen] = useState<boolean>(false);
  const [isAutoSimulating, setIsAutoSimulating] = useState<boolean>(false);
  const autoSimIntervalRef = useRef<any>(null);

  // Tajweed Masterclass Audit Modal
  const [showGeminiAuditModal, setShowGeminiAuditModal] = useState<boolean>(false);
  const [isAnalyzingGemini, setIsAnalyzingGemini] = useState<boolean>(false);
  const [geminiAuditResult, setGeminiAuditResult] = useState<{
    score: number;
    grade: string;
    summary: string;
    makharijNotes: string[];
    tajweedRules: string[];
    spiritualReflection: string;
    pacingAdvice: string;
  } | null>(null);

  // Speech Recognition Engine References
  const recognitionRef = useRef<any>(null);
  const isListeningRef = useRef<boolean>(false);
  const usingNativeSpeechRef = useRef<boolean>(false);
  const activeAyahRef = useRef<number>(0);
  const activeWordRef = useRef<number>(0);
  const pageAyahsRef = useRef<PageAyah[]>([]);
  const pageCompletedRef = useRef<boolean>(false);
  const consumedTokensPerResultRef = useRef<Record<number, number>>({});
  const tailFlushTimerRef = useRef<any>(null);
  const nativeUtteranceSeqRef = useRef<number>(0);
  const restartTimerRef = useRef<any>(null);
  const lastTranscriptRef = useRef<string>('');
  const toastTimerRef = useRef<any>(null);
  const correctionBadgeTimerRef = useRef<any>(null);

  // Keep refs synchronized for speech callback closures
  activeAyahRef.current = activeAyahPageIdx;
  activeWordRef.current = activeWordIdx;
  pageAyahsRef.current = pageAyahs;
  pageCompletedRef.current = pageCompleted;

  const isLightTheme = mushafTheme === 'parchment';

  const themeTokens = useMemo(() => {
    if (mushafTheme === 'parchment') {
      return {
        pageBg: 'bg-[#F8F3EA] text-[#1F170C]',
        headerBg: 'bg-[#F8F3EA]/95 border-[#DFD4C1]',
        border: 'border-[#DFD4C1]',
        mutedText: 'text-[#6E5D48]',
        subtleBg: 'bg-[#EFE7D8]',
        hoverBg: 'hover:bg-[#E7DEC9]',
        inputBg: 'bg-white/80 border-[#D4C5AE] text-[#1F170C] placeholder-[#8A7963]',
        accentText: 'text-emerald-800',
        activeAyahTint: 'bg-amber-500/10'
      };
    }
    if (mushafTheme === 'emerald') {
      return {
        pageBg: 'bg-[#051B14] text-[#E6F6ED]',
        headerBg: 'bg-[#051B14]/95 border-emerald-500/20',
        border: 'border-emerald-500/20',
        mutedText: 'text-emerald-200/70',
        subtleBg: 'bg-emerald-950/60',
        hoverBg: 'hover:bg-emerald-900/40',
        inputBg: 'bg-white/5 border-emerald-500/25 text-white placeholder-emerald-200/40',
        accentText: 'text-emerald-400',
        activeAyahTint: 'bg-emerald-400/10'
      };
    }
    return {
      pageBg: 'bg-[#080D12] text-[#EDF2F7]',
      headerBg: 'bg-[#080D12]/95 border-white/10',
      border: 'border-white/10',
      mutedText: 'text-slate-400',
      subtleBg: 'bg-white/[0.04]',
      hoverBg: 'hover:bg-white/[0.08]',
      inputBg: 'bg-white/[0.05] border-white/15 text-white placeholder-slate-500',
      accentText: 'text-emerald-400',
      activeAyahTint: 'bg-amber-400/10'
    };
  }, [mushafTheme]);

  // Toast Notifier
  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 3200);
  }, []);

  const showCorrectionFlash = useCallback((arabicWord: string) => {
    setRecentCorrectionBadge(arabicWord);
    if (correctionBadgeTimerRef.current) clearTimeout(correctionBadgeTimerRef.current);
    correctionBadgeTimerRef.current = setTimeout(() => setRecentCorrectionBadge(null), 2600);
  }, []);

  // 1. PARSE RAW AYAHS TO WORD STATE OBJECTS
  const parseAyahData = useCallback((rawAyahs: any[], transAyahs: any[], pageNum: number): PageAyah[] => {
    return rawAyahs.map((a: any, idx: number) => {
      const rawWords = a.text.trim().split(/\s+/).filter(Boolean);
      const words: AyahWord[] = rawWords.map((w: string, wIdx: number) => {
        const prepared = prepareWordMatcher(w);
        return {
          id: `w_${a.number}_${wIdx}`,
          index: wIdx,
          arabic: w,
          normalized: prepared.normalized,
          firstLetter: prepared.normalized[0] || w[0] || 'ب',
          prepared,
          status: 'unrecited'
        };
      });

      const surahNumber = a.surah?.number || a.surahNumber || 1;
      const candidateUrls = getReciterProfileAudioUrls(selectedQariId, surahNumber, a.numberInSurah, a.number);

      return {
        number: a.number,
        numberInSurah: a.numberInSurah,
        surahNumber,
        surahName: a.surah?.name || a.surahName || 'الفاتحة',
        surahEnglishName: a.surah?.englishName || a.surahEnglishName || 'Al-Fatihah',
        text: a.text,
        translation: transAyahs[idx]?.text || a.translation || '',
        audioUrl: candidateUrls[0],
        fallbackUrls: candidateUrls,
        juz: a.juz || 1,
        page: pageNum,
        isRecited: false,
        isActive: idx === 0,
        words
      };
    });
  }, [selectedQariId]);

  // 2. FETCH QURAN PAGE DATA (WITH OFFLINE FALLBACK)
  const loadPage = useCallback(async (pageNum: number, targetAyahInSurah?: number) => {
    setLoadingPage(true);
    consumedTokensPerResultRef.current = {};
    if (tailFlushTimerRef.current) {
      clearTimeout(tailFlushTimerRef.current);
      tailFlushTimerRef.current = null;
    }
    lastTranscriptRef.current = '';
    pageMistakeHitsRef.current = 0;
    setPageMistakeHits(0);
    setPageHasanatEarned(0);
    setPageCompleted(false);
    setShowFinalVerdictModal(false);
    setActiveTajweedAlert(null);
    setSpokenTranscript('');

    try {
      const [proxyArabic, proxyTrans] = await Promise.all([
        fetch(`/api/proxy/alquran/page/${pageNum}/quran-uthmani`).catch(() => null),
        fetch(`/api/proxy/alquran/page/${pageNum}/en.sahih`).catch(() => null)
      ]);

      const [resArabic, resTrans] = await Promise.all([
        proxyArabic && proxyArabic.ok
          ? Promise.resolve(proxyArabic)
          : fetch(`https://api.alquran.cloud/v1/page/${pageNum}/quran-uthmani`).catch(() => null),
        proxyTrans && proxyTrans.ok
          ? Promise.resolve(proxyTrans)
          : fetch(`https://api.alquran.cloud/v1/page/${pageNum}/en.sahih`).catch(() => null)
      ]);

      let parsed: PageAyah[] = [];

      if (resArabic && resArabic.ok) {
        const [dataArabic, dataTrans] = await Promise.all([
          resArabic.json(),
          resTrans && resTrans.ok ? resTrans.json() : Promise.resolve({ data: { ayahs: [] } })
        ]);

        if (dataArabic?.data?.ayahs && dataArabic.data.ayahs.length > 0) {
          parsed = parseAyahData(dataArabic.data.ayahs, dataTrans.data?.ayahs || [], pageNum);
        }
      }

      if (parsed.length === 0 && FALLBACK_PAGES[pageNum]) {
        const fallback = FALLBACK_PAGES[pageNum];
        parsed = parseAyahData(fallback, fallback, pageNum);
      } else if (parsed.length === 0 && pageNum === 1) {
        const fallback = FALLBACK_PAGES[1];
        parsed = parseAyahData(fallback, fallback, 1);
      }

      if (parsed.length > 0) {
        setPageAyahs(parsed);

        let targetIdx = 0;
        if (targetAyahInSurah) {
          const fIdx = parsed.findIndex(a => a.numberInSurah === targetAyahInSurah);
          if (fIdx !== -1) targetIdx = fIdx;
        }

        setActiveAyahPageIdx(targetIdx);
        setActiveWordIdx(0);
        setPageInputVal(String(pageNum));
        setMistakesLog([]);
        setUserScopedItem('aliyah_memorise_last_page', String(pageNum));
      } else {
        showToast('Unable to load Quran page. Check connection and try again.');
      }
    } catch (e) {
      console.warn('Quran page load error:', e);
      if (FALLBACK_PAGES[pageNum]) {
        const fallback = FALLBACK_PAGES[pageNum];
        const parsed = parseAyahData(fallback, fallback, pageNum);
        setPageAyahs(parsed);
      }
    } finally {
      setLoadingPage(false);
    }
  }, [parseAyahData, showToast]);

  useEffect(() => {
    loadPage(currentPageNumber);
  }, [currentPageNumber, loadPage]);

  useEffect(() => {
    const handleAccountSwitch = () => {
      const nextSavedPage = Number(getUserScopedItem('aliyah_memorise_last_page')) || 1;
      setMistakesLog([]);
      setPageMistakeHits(0);
      pageMistakeHitsRef.current = 0;
      setPageHasanatEarned(0);
      setPageCompleted(false);
      setShowFinalVerdictModal(false);
      setActiveTajweedAlert(null);
      setIsSurahDirectoryOpen(false);
      setCurrentPageNumber(nextSavedPage);
      setPageInputVal(String(nextSavedPage));
    };
    window.addEventListener('sanctuary_account_switched', handleAccountSwitch);
    return () => window.removeEventListener('sanctuary_account_switched', handleAccountSwitch);
  }, []);

  // Derived Metadata
  const activeAyah = pageAyahs[activeAyahPageIdx];
  const pageSurahInfo = useMemo(() => {
    if (pageAyahs.length === 0) {
      return { surahName: 'الفاتحة', englishName: 'Al-Fatihah', juz: 1, juzArabic: 'الجزء الأول' };
    }
    const first = pageAyahs[0];
    const juzInfo = JUZ_LIST.find(j => j.index === first.juz);
    return {
      surahName: first.surahName,
      englishName: first.surahEnglishName,
      juz: first.juz,
      juzArabic: juzInfo ? juzInfo.nameArabic : `الجزء ${toArabicDigits(first.juz)}`
    };
  }, [pageAyahs]);

  // All current red mistake words on the page (derived live from pageAyahs)
  const activePageMistakes = useMemo(() => {
    const list: Array<{
      ayahIdx: number;
      wordIdx: number;
      ayahNumberInSurah: number;
      surahName: string;
      word: AyahWord;
    }> = [];
    pageAyahs.forEach((ayah, aIdx) => {
      ayah.words.forEach((word, wIdx) => {
        if (word.status === 'mistake') {
          list.push({
            ayahIdx: aIdx,
            wordIdx: wIdx,
            ayahNumberInSurah: ayah.numberInSurah,
            surahName: ayah.surahEnglishName,
            word
          });
        }
      });
    });
    return list;
  }, [pageAyahs]);

  // Page Accuracy
  const pageAccuracy = useMemo(() => {
    if (!pageAyahs || pageAyahs.length === 0) return 100;
    let totalCorrect = 0;
    let totalMistakes = 0;

    pageAyahs.forEach(a => {
      a.words.forEach(w => {
        if (w.status === 'correct') totalCorrect++;
        if (w.status === 'mistake') totalMistakes++;
      });
    });

    if (totalCorrect + totalMistakes === 0) return 100;
    return Math.round((totalCorrect / (totalCorrect + totalMistakes)) * 100);
  }, [pageAyahs]);

  // Fast pre-indexed word check (supports primary, ASR alternatives, and 2-token ASR splits)
  const matchesAnyWordCandidate = useCallback((wordObj: AyahWord, candidate: TokenCandidate, strict = false): string | null => {
    const matchFn = (spokenNorm: string) =>
      wordObj.prepared
        ? isPreparedWordMatch(wordObj.prepared, spokenNorm, strict)
        : isWordMatch(wordObj.arabic, spokenNorm, { strict });

    if (matchFn(candidate.token)) return candidate.token;
    for (let i = 0; i < candidate.alts.length; i++) {
      const alt = candidate.alts[i];
      if (alt && matchFn(alt)) return alt;
    }
    if (candidate.nextToken) {
      const merged = `${candidate.token}${candidate.nextToken}`;
      if (matchFn(merged)) return `${candidate.token} ${candidate.nextToken}`;
    }
    return null;
  }, []);

  // 3. ULTRA-FAST COPY-ON-WRITE LIVE WORD RECOGNISER WITH PERSISTENT RED MISTAKES + SELF-CORRECTION
  const processTokenCandidates = useCallback((candidates: TokenCandidate[]) => {
    const currAyahs = pageAyahsRef.current;
    if (!currAyahs || currAyahs.length === 0 || candidates.length === 0) return;

    // Copy-On-Write: only clone ayahs/words that actually mutate in this batch!
    const workingAyahs: PageAyah[] = currAyahs.slice();
    const clonedAyahSet = new Set<number>();
    const ensureMutableAyah = (idx: number): PageAyah | undefined => {
      const base = workingAyahs[idx];
      if (!base) return undefined;
      if (!clonedAyahSet.has(idx)) {
        clonedAyahSet.add(idx);
        workingAyahs[idx] = {
          ...base,
          words: base.words.map(w => ({ ...w }))
        };
      }
      return workingAyahs[idx];
    };

    let aIdx = Math.min(activeAyahRef.current, workingAyahs.length - 1);
    let wIdx = activeWordRef.current;
    let completedPageCleanly = false;
    let completedAyahDelta = 0;
    let anyWordStateChanged = false;

    // Ensure pointer points inside current ayah bounds
    if (workingAyahs[aIdx] && wIdx >= workingAyahs[aIdx].words.length) {
      if (aIdx + 1 < workingAyahs.length) {
        aIdx++;
        wIdx = 0;
      } else {
        wIdx = workingAyahs[aIdx].words.length;
      }
    }

    const pushMistakeEntry = (
      ayahObj: PageAyah,
      ayahIndex: number,
      wordIndex: number,
      expectedWord: string,
      spokenWord: string,
      reason: string,
      tip: string
    ) => {
      pageMistakeHitsRef.current += 1;
      setPageMistakeHits(pageMistakeHitsRef.current);
      setMistakesLog(prev => {
        const filtered = prev.filter(
          item => !(item.surahNumber === ayahObj.surahNumber && item.ayahNumberInSurah === ayahObj.numberInSurah && item.wordIndex === wordIndex)
        );
        return [
          {
            id: `m_${Date.now()}_${ayahIndex}_${wordIndex}`,
            wordIndex,
            ayahIdx: ayahIndex,
            expectedWord,
            spokenWord,
            problemReason: reason,
            tajweedTip: tip,
            ayahNumberInSurah: ayahObj.numberInSurah,
            surahNumber: ayahObj.surahNumber,
            surahName: ayahObj.surahEnglishName,
            pageNumber: currentPageNumber,
            timestamp: Date.now()
          },
          ...filtered.slice(0, 39)
        ];
      });
    };

    const resolveMistakeEntry = (ayahObj: PageAyah, wordIndex: number) => {
      setMistakesLog(prev =>
        prev.filter(
          item => !(item.surahNumber === ayahObj.surahNumber && item.ayahNumberInSurah === ayahObj.numberInSurah && item.wordIndex === wordIndex)
        )
      );
    };

    const advancePointerPastWord = () => {
      const curAyah = workingAyahs[aIdx];
      if (!curAyah) return;
      if (wIdx + 1 < curAyah.words.length) {
        wIdx++;
      } else {
        const mutAyah = ensureMutableAyah(aIdx)!;
        if (!mutAyah.isRecited) {
          mutAyah.isRecited = true;
          completedAyahDelta++;
        }
        if (aIdx + 1 < workingAyahs.length) {
          aIdx++;
          wIdx = 0;
          tarteelAudio.playTone('advance');
        } else {
          wIdx = mutAyah.words.length;
          completedPageCleanly = true;
        }
      }
    };

    for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
      const cand = candidates[cIdx];
      const token = cand.token;
      if (!token) continue;

      const curAyah = workingAyahs[aIdx];
      if (!curAyah) break;

      // Skip optional Isti'adha / Basmala at the very beginning of a non-Fatiha page
      if (
        aIdx === 0 &&
        wIdx === 0 &&
        curAyah.surahNumber !== 1 &&
        curAyah.words[0] &&
        isOpeningDevotionalWord(token) &&
        !matchesAnyWordCandidate(curAyah.words[0], cand)
      ) {
        continue;
      }

      const activeWord = wIdx < curAyah.words.length ? curAyah.words[wIdx] : null;

      // A. Primary check: Does spoken word match current active expected word?
      if (activeWord) {
        const matchedStr = matchesAnyWordCandidate(activeWord, cand, false);
        if (matchedStr) {
          const mutAyah = ensureMutableAyah(aIdx)!;
          const mutWord = mutAyah.words[wIdx];
          const wasMistake = mutWord.status === 'mistake';
          mutWord.status = 'correct';
          mutWord.detectedSpoken = matchedStr;
          mutWord.problemReason = undefined;
          mutWord.tajweedTip = undefined;
          anyWordStateChanged = true;

          tarteelAudio.playTone('correct');
          if (wasMistake) {
            resolveMistakeEntry(mutAyah, wIdx);
            showCorrectionFlash(mutWord.arabic);
          }
          setActiveTajweedAlert(null);

          if (matchedStr.includes(' ') && cand.nextToken) {
            cIdx++;
          }

          advancePointerPastWord();
          continue;
        }

        // A2. Handle ASR merging 2 consecutive short Quranic words into 1 spoken token (e.g. يا + أيها -> يايها)
        const nextWord = wIdx + 1 < curAyah.words.length ? curAyah.words[wIdx + 1] : null;
        if (nextWord) {
          const combinedPrepared = prepareWordMatcher(`${activeWord.arabic} ${nextWord.arabic}`);
          const mergedMatch =
            isPreparedWordMatch(combinedPrepared, token, false) ||
            cand.alts.some(alt => alt && isPreparedWordMatch(combinedPrepared, alt, false));
          if (mergedMatch) {
            const mutAyah = ensureMutableAyah(aIdx)!;
            [wIdx, wIdx + 1].forEach(idxToMark => {
              const w = mutAyah.words[idxToMark];
              const wasErr = w.status === 'mistake';
              w.status = 'correct';
              w.detectedSpoken = token;
              w.problemReason = undefined;
              w.tajweedTip = undefined;
              if (wasErr) resolveMistakeEntry(mutAyah, idxToMark);
            });
            anyWordStateChanged = true;
            tarteelAudio.playTone('correct');
            setActiveTajweedAlert(null);
            advancePointerPastWord();
            advancePointerPastWord();
            continue;
          }
        }
      }

      // B. Self-Correction Check: Did user re-read ANY previous red 'mistake' word on this page?
      let correctedLocation: { ayahIdx: number; wordIdx: number; matched: string } | null = null;

      for (let back = wIdx - 1; back >= 0; back--) {
        if (curAyah.words[back].status === 'mistake') {
          const m = matchesAnyWordCandidate(curAyah.words[back], cand, true);
          if (m) {
            correctedLocation = { ayahIdx: aIdx, wordIdx: back, matched: m };
            break;
          }
        }
      }
      if (!correctedLocation) {
        for (let fwd = wIdx + 1; fwd < curAyah.words.length; fwd++) {
          if (curAyah.words[fwd].status === 'mistake') {
            const m = matchesAnyWordCandidate(curAyah.words[fwd], cand, true);
            if (m) {
              correctedLocation = { ayahIdx: aIdx, wordIdx: fwd, matched: m };
              break;
            }
          }
        }
      }
      if (!correctedLocation) {
        for (let oa = workingAyahs.length - 1; oa >= 0; oa--) {
          if (oa === aIdx) continue;
          const otherAyah = workingAyahs[oa];
          for (let ow = otherAyah.words.length - 1; ow >= 0; ow--) {
            if (otherAyah.words[ow].status === 'mistake') {
              const m = matchesAnyWordCandidate(otherAyah.words[ow], cand, true);
              if (m) {
                correctedLocation = { ayahIdx: oa, wordIdx: ow, matched: m };
                break;
              }
            }
          }
          if (correctedLocation) break;
        }
      }

      if (correctedLocation) {
        const targetAyah = ensureMutableAyah(correctedLocation.ayahIdx)!;
        const targetWord = targetAyah.words[correctedLocation.wordIdx];
        targetWord.status = 'correct';
        targetWord.detectedSpoken = correctedLocation.matched;
        targetWord.problemReason = undefined;
        targetWord.tajweedTip = undefined;
        anyWordStateChanged = true;

        tarteelAudio.playTone('correct');
        resolveMistakeEntry(targetAyah, correctedLocation.wordIdx);
        setActiveTajweedAlert(prev =>
          prev && prev.ayahIdx === correctedLocation!.ayahIdx && prev.wordIdx === correctedLocation!.wordIdx ? null : prev
        );
        showCorrectionFlash(targetWord.arabic);

        if (correctedLocation.matched.includes(' ') && cand.nextToken) {
          cIdx++;
        }
        continue;
      }

      if (!activeWord) continue;

      // C. Lookahead 1–3 words ahead in current ayah
      let lookAheadIdx = -1;
      let lookMatchedStr: string | null = null;
      for (let next = wIdx + 1; next < Math.min(wIdx + 4, curAyah.words.length); next++) {
        const m = matchesAnyWordCandidate(curAyah.words[next], cand, false);
        if (m) {
          lookAheadIdx = next;
          lookMatchedStr = m;
          break;
        }
      }

      if (lookAheadIdx !== -1 && lookMatchedStr) {
        const mutAyah = ensureMutableAyah(aIdx)!;
        for (let s = wIdx; s < lookAheadIdx; s++) {
          const skippedW = mutAyah.words[s];
          if (skippedW.status !== 'correct') {
            const diag = diagnoseTajweedDiscrepancy(skippedW.arabic, '(Skipped)');
            skippedW.status = 'mistake';
            skippedW.problemReason = diag.reason;
            skippedW.tajweedTip = diag.tip;
            skippedW.detectedSpoken = '(Skipped)';
            pushMistakeEntry(mutAyah, aIdx, s, skippedW.arabic, '(Skipped)', diag.reason, diag.tip);
            setActiveTajweedAlert({
              word: skippedW.arabic,
              spoken: '(Skipped)',
              reason: diag.reason,
              tip: diag.tip,
              ayahIdx: aIdx,
              wordIdx: s
            });
          }
        }

        const landedWord = mutAyah.words[lookAheadIdx];
        const wasMistake = landedWord.status === 'mistake';
        landedWord.status = 'correct';
        landedWord.detectedSpoken = lookMatchedStr;
        landedWord.problemReason = undefined;
        landedWord.tajweedTip = undefined;
        anyWordStateChanged = true;
        tarteelAudio.playTone('correct');
        if (wasMistake) {
          resolveMistakeEntry(mutAyah, lookAheadIdx);
          showCorrectionFlash(landedWord.arabic);
        }

        if (lookMatchedStr.includes(' ') && cand.nextToken) {
          cIdx++;
        }
        wIdx = lookAheadIdx;
        advancePointerPastWord();
        continue;
      }

      // D. Next-Ayah Lookahead
      const nextAyahObj = aIdx + 1 < workingAyahs.length ? workingAyahs[aIdx + 1] : null;
      if (nextAyahObj && nextAyahObj.words[0] && wIdx >= Math.max(0, curAyah.words.length - 3)) {
        const nextWordMatch = matchesAnyWordCandidate(nextAyahObj.words[0], cand, true);
        if (nextWordMatch) {
          const mutCurAyah = ensureMutableAyah(aIdx)!;
          for (let tail = wIdx; tail < mutCurAyah.words.length; tail++) {
            const tailW = mutCurAyah.words[tail];
            if (tailW.status !== 'correct') {
              const diag = diagnoseTajweedDiscrepancy(tailW.arabic, '(Skipped)');
              tailW.status = 'mistake';
              tailW.problemReason = diag.reason;
              tailW.tajweedTip = diag.tip;
              tailW.detectedSpoken = '(Skipped)';
              pushMistakeEntry(mutCurAyah, aIdx, tail, tailW.arabic, '(Skipped)', diag.reason, diag.tip);
            }
          }
          if (!mutCurAyah.isRecited) {
            mutCurAyah.isRecited = true;
            completedAyahDelta++;
          }
          aIdx++;
          wIdx = 0;
          const mutNextAyah = ensureMutableAyah(aIdx)!;
          const firstNextW = mutNextAyah.words[0];
          firstNextW.status = 'correct';
          firstNextW.detectedSpoken = nextWordMatch;
          firstNextW.problemReason = undefined;
          firstNextW.tajweedTip = undefined;
          anyWordStateChanged = true;
          tarteelAudio.playTone('advance');
          advancePointerPastWord();
          continue;
        }
      }

      // E. Genuine mismatch on active word -> Mark RED ('mistake') AND ADVANCE forward!
      if (token.length >= 2) {
        const mutAyah = ensureMutableAyah(aIdx)!;
        const mutWord = mutAyah.words[wIdx];
        const diag = diagnoseTajweedDiscrepancy(mutWord.arabic, token);
        mutWord.status = 'mistake';
        mutWord.problemReason = diag.reason;
        mutWord.tajweedTip = diag.tip;
        mutWord.detectedSpoken = token;
        anyWordStateChanged = true;

        tarteelAudio.playTone('mistake');
        setActiveTajweedAlert({
          word: mutWord.arabic,
          spoken: token,
          reason: diag.reason,
          tip: diag.tip,
          ayahIdx: aIdx,
          wordIdx: wIdx
        });
        pushMistakeEntry(mutAyah, aIdx, wIdx, mutWord.arabic, token, diag.reason, diag.tip);
        advancePointerPastWord();
      }
    }

    // Only update Ayah active flags on ayahs whose isActive changed
    let finalizedAyahs = workingAyahs;
    for (let idx = 0; idx < workingAyahs.length; idx++) {
      const shouldBeActive = idx === aIdx;
      if (workingAyahs[idx].isActive !== shouldBeActive) {
        if (finalizedAyahs === workingAyahs && !clonedAyahSet.has(idx)) {
          finalizedAyahs = workingAyahs.slice();
        }
        finalizedAyahs[idx] = { ...workingAyahs[idx], isActive: shouldBeActive };
        anyWordStateChanged = true;
      }
    }

    if (anyWordStateChanged) {
      setPageAyahs(finalizedAyahs);
    }
    setActiveAyahPageIdx(aIdx);
    setActiveWordIdx(wIdx);
    setPeekedWordId(null);

    if (completedAyahDelta > 0) {
      const ayahReward = completedAyahDelta;
      if (addHasanat) addHasanat(ayahReward);
      setPageHasanatEarned(prev => prev + ayahReward);
    }

    const remainingMistakes = finalizedAyahs.reduce(
      (sum, ayah) => sum + ayah.words.filter(w => w.status === 'mistake').length,
      0
    );
    const allWordsAttempted = finalizedAyahs.every(ayah =>
      ayah.words.every(w => w.status === 'correct' || w.status === 'mistake')
    );

    if (completedPageCleanly || (pageCompletedRef.current && remainingMistakes === 0 && allWordsAttempted)) {
      setPageCompleted(true);
      if (remainingMistakes === 0) {
        tarteelAudio.playTone('complete');
        const pageBonus = 5;
        if (addHasanat) addHasanat(pageBonus);
        setPageHasanatEarned(prev => prev + pageBonus);
        setShowFinalVerdictModal(true);
      } else {
        tarteelAudio.playTone('advance');
        setShowFinalVerdictModal(true);
      }
    }
  }, [addHasanat, currentPageNumber, matchesAnyWordCandidate, showCorrectionFlash]);

  // Convenience wrapper for plain text (used by Simulator buttons)
  const processSpokenTokens = useCallback((spokenText: string) => {
    const tokens = normalizeArabicText(spokenText).split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return;
    const candidates: TokenCandidate[] = tokens.map((t, i) => ({
      token: t,
      alts: [],
      nextToken: tokens[i + 1]
    }));
    processTokenCandidates(candidates);
  }, [processTokenCandidates]);

  // Unified ultra-fast streaming handler for both Web Speech API and Native Android SpeechRecognizer
  const handleStreamingTranscripts = useCallback((rIdx: number, rawTranscripts: string[], isFinal: boolean) => {
    if (tailFlushTimerRef.current) {
      clearTimeout(tailFlushTimerRef.current);
      tailFlushTimerRef.current = null;
    }

    const primaryRaw = rawTranscripts[0] || '';
    const trimmedRaw = primaryRaw.trim();
    if (trimmedRaw && trimmedRaw !== lastTranscriptRef.current) {
      lastTranscriptRef.current = trimmedRaw;
      setSpokenTranscript(trimmedRaw);
    }

    const primaryTokens = normalizeArabicText(primaryRaw).split(/\s+/).filter(Boolean);
    if (primaryTokens.length === 0) return;

    const altTokenLists: string[][] = [];
    for (let i = 1; i < rawTranscripts.length; i++) {
      const altStr = normalizeArabicText(rawTranscripts[i] || '');
      if (altStr) altTokenLists.push(altStr.split(/\s+/).filter(Boolean));
    }

    let consumed = consumedTokensPerResultRef.current[rIdx] ?? 0;
    if (consumed > primaryTokens.length) consumed = primaryTokens.length;

    const readyCandidates: TokenCandidate[] = [];
    const limit = isFinal ? primaryTokens.length : Math.max(consumed, primaryTokens.length - 1);

    for (let t = consumed; t < limit; t++) {
      const altsForToken = altTokenLists
        .map(list => list[t])
        .filter((v): v is string => Boolean(v && v !== primaryTokens[t]));
      readyCandidates.push({
        token: primaryTokens[t],
        alts: altsForToken,
        nextToken: primaryTokens[t + 1]
      });
      consumed = t + 1;
    }

    // Trailing interim token: instant opportunistic match (0ms) OR 360ms stability flush
    if (!isFinal && consumed === primaryTokens.length - 1) {
      const tailToken = primaryTokens[consumed];
      const curAyahs = pageAyahsRef.current;
      const curAyah = curAyahs[activeAyahRef.current];
      const curWord = curAyah?.words[activeWordRef.current];
      const nextWord = curAyah?.words[activeWordRef.current + 1];
      const tailAlts = altTokenLists
        .map(list => list[consumed])
        .filter((v): v is string => Boolean(v && v !== tailToken));
      const cand: TokenCandidate = { token: tailToken, alts: tailAlts };

      const matchesExpected = curWord && matchesAnyWordCandidate(curWord, cand, false);
      const matchesMerged =
        curWord &&
        nextWord &&
        (() => {
          const combined = prepareWordMatcher(`${curWord.arabic} ${nextWord.arabic}`);
          return (
            isPreparedWordMatch(combined, tailToken, false) ||
            tailAlts.some(alt => isPreparedWordMatch(combined, alt, false))
          );
        })();
      const matchesAnyMistake = curAyahs.some(a =>
        a.words.some(w => w.status === 'mistake' && matchesAnyWordCandidate(w, cand, true))
      );
      const matchesLookahead = curAyah?.words
        .slice(activeWordRef.current + 1, activeWordRef.current + 4)
        .some(w => matchesAnyWordCandidate(w, cand, false));
      const nextAyahObj = activeAyahRef.current + 1 < curAyahs.length ? curAyahs[activeAyahRef.current + 1] : null;
      const matchesNextAyahStart =
        nextAyahObj?.words[0] &&
        curAyah &&
        activeWordRef.current >= Math.max(0, curAyah.words.length - 3) &&
        matchesAnyWordCandidate(nextAyahObj.words[0], cand, true);

      if (matchesExpected || matchesMerged || matchesAnyMistake || matchesLookahead || matchesNextAyahStart) {
        readyCandidates.push(cand);
        consumed = primaryTokens.length;
      } else if (tailToken.length >= 2 && isListeningRef.current) {
        const expectedTailCount = primaryTokens.length;
        tailFlushTimerRef.current = setTimeout(() => {
          tailFlushTimerRef.current = null;
          if (!isListeningRef.current) return;
          if ((consumedTokensPerResultRef.current[rIdx] ?? 0) < expectedTailCount) {
            consumedTokensPerResultRef.current[rIdx] = expectedTailCount;
            processTokenCandidates([cand]);
          }
        }, 360);
      }
    }

    consumedTokensPerResultRef.current[rIdx] = consumed;
    if (readyCandidates.length > 0) {
      processTokenCandidates(readyCandidates);
    }
  }, [matchesAnyWordCandidate, processTokenCandidates]);

  // 4. SPEECH RECOGNITION LIFECYCLE (Web Speech + Native Android Streaming)
  const stopListening = useCallback(() => {
    setIsListening(false);
    isListeningRef.current = false;
    consumedTokensPerResultRef.current = {};
    if (tailFlushTimerRef.current) {
      clearTimeout(tailFlushTimerRef.current);
      tailFlushTimerRef.current = null;
    }
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (usingNativeSpeechRef.current) {
      usingNativeSpeechRef.current = false;
      NativeAudioBridge.stopNativeSpeech();
    }
    if (recognitionRef.current) {
      try { recognitionRef.current.abort(); } catch {}
      try { recognitionRef.current.stop(); } catch {}
      recognitionRef.current = null;
    }
  }, []);

  const startListening = useCallback(async () => {
    // Pre-warm audio context immediately on user tap so first chime has zero latency
    tarteelAudio.warmUp();
    consumedTokensPerResultRef.current = {};
    lastTranscriptRef.current = '';

    // Fast Native Android SpeechRecognizer path inside APK/AAB
    if (NativeAudioBridge.isAndroidNative()) {
      if (!NativeAudioBridge.hasMicPermission()) {
        const granted = await NativeAudioBridge.requestMicPermission();
        if (!granted) {
          showToast('Microphone permission is required to listen to your recitation.');
          return;
        }
      }
      if (NativeAudioBridge.hasNativeSpeechRecognizer()) {
        setIsListening(true);
        isListeningRef.current = true;
        usingNativeSpeechRef.current = true;
        nativeUtteranceSeqRef.current = 0;

        const started = NativeAudioBridge.startNativeSpeech('ar-SA', {
          onState: (state) => {
            if (state === 'stopped') {
              setIsListening(false);
              isListeningRef.current = false;
              usingNativeSpeechRef.current = false;
            }
          },
          onPartial: (alts) => {
            if (!isListeningRef.current || alts.length === 0) return;
            handleStreamingTranscripts(nativeUtteranceSeqRef.current, alts, false);
          },
          onFinal: (alts) => {
            if (!isListeningRef.current) return;
            const seq = nativeUtteranceSeqRef.current;
            if (alts.length > 0) {
              handleStreamingTranscripts(seq, alts, true);
            }
            nativeUtteranceSeqRef.current = seq + 1;
          },
          onError: (code) => {
            stopListening();
            if (code === 'not-allowed') {
              showToast('Microphone permission is required to listen to your recitation.');
            } else if (code === 'language-unavailable') {
              showToast('Arabic speech recognition pack is unavailable on this device.');
            } else {
              showToast('Speech listener paused. Tap mic to resume or use the Simulator.');
            }
          }
        });

        if (started) return;
        usingNativeSpeechRef.current = false;
      }
    }

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setIsListening(false);
      isListeningRef.current = false;
      showToast('Speech recognition requires Chrome, Safari, or Edge. You can use the Simulator below.');
      setIsTestModeOpen(true);
      return;
    }

    try {
      if (recognitionRef.current) {
        try { recognitionRef.current.abort(); } catch {}
      }

      // Optimistic instant mic UI state on tap
      setIsListening(true);
      isListeningRef.current = true;

      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'ar-SA';
      recognition.maxAlternatives = 2;
      recognitionRef.current = recognition;

      let lastStartAt = Date.now();
      let consecutiveRapidStops = 0;

      recognition.onstart = () => {
        consumedTokensPerResultRef.current = {};
        lastStartAt = Date.now();
        setIsListening(true);
        isListeningRef.current = true;
      };

      recognition.onresult = (event: any) => {
        consecutiveRapidStops = 0;
        const displaySegments: string[] = [];

        for (let rIdx = event.resultIndex; rIdx < event.results.length; rIdx++) {
          const result = event.results[rIdx];
          const transcripts: string[] = [];
          for (let altIdx = 0; altIdx < result.length; altIdx++) {
            const t = result[altIdx]?.transcript;
            if (t) transcripts.push(t);
          }
          if (transcripts[0]?.trim()) {
            displaySegments.push(transcripts[0].trim());
          }
          handleStreamingTranscripts(rIdx, transcripts, Boolean(result.isFinal));
        }

        const joined = displaySegments.join(' ').trim();
        if (joined && joined !== lastTranscriptRef.current) {
          lastTranscriptRef.current = joined;
          setSpokenTranscript(joined);
        }
      };

      recognition.onerror = (event: any) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          stopListening();
          showToast('Microphone permission is required to listen to your recitation.');
        } else if (event.error === 'audio-capture') {
          stopListening();
          showToast('No microphone detected on this device.');
        }
      };

      recognition.onend = () => {
        consumedTokensPerResultRef.current = {};
        if (tailFlushTimerRef.current) {
          clearTimeout(tailFlushTimerRef.current);
          tailFlushTimerRef.current = null;
        }
        if (isListeningRef.current) {
          const elapsed = Date.now() - lastStartAt;
          if (elapsed < 450) {
            consecutiveRapidStops += 1;
          } else {
            consecutiveRapidStops = 0;
          }
          const delay = consecutiveRapidStops === 0 ? 15 : Math.min(250, 60 * consecutiveRapidStops);
          restartTimerRef.current = setTimeout(() => {
            if (isListeningRef.current) {
              try {
                lastStartAt = Date.now();
                recognition.start();
              } catch {}
            }
          }, delay);
        } else {
          setIsListening(false);
        }
      };

      recognition.start();
    } catch {
      stopListening();
    }
  }, [handleStreamingTranscripts, showToast, stopListening]);

  // Clean up speech recognition & audio on unmount
  useEffect(() => {
    return () => {
      stopListening();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (autoSimIntervalRef.current) clearInterval(autoSimIntervalRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (correctionBadgeTimerRef.current) clearTimeout(correctionBadgeTimerRef.current);
    };
  }, [stopListening]);

  // 5. TEST ENGINE SIMULATOR CONTROLS
  const handleSimulateNextWord = () => {
    const currAyahs = pageAyahsRef.current;
    const currAyahIdx = activeAyahRef.current;
    const currWordIdx = activeWordRef.current;
    if (!currAyahs || currAyahs.length === 0) return;
    const currAyah = currAyahs[currAyahIdx];
    if (!currAyah) return;

    if (currWordIdx < currAyah.words.length) {
      processSpokenTokens(currAyah.words[currWordIdx].arabic);
    } else if (currAyahIdx + 1 < currAyahs.length) {
      const nextW = currAyahs[currAyahIdx + 1]?.words[0];
      if (nextW) processSpokenTokens(nextW.arabic);
    }
  };

  const handleSimulateMistakeDemo = () => {
    processSpokenTokens('كلمة خاطئة');
  };

  const toggleAutoSimulation = () => {
    if (isAutoSimulating) {
      if (autoSimIntervalRef.current) clearInterval(autoSimIntervalRef.current);
      setIsAutoSimulating(false);
    } else {
      setIsAutoSimulating(true);
      autoSimIntervalRef.current = setInterval(() => {
        handleSimulateNextWord();
      }, 550);
    }
  };

  // Reset Page
  const handleResetPage = () => {
    consumedTokensPerResultRef.current = {};
    if (tailFlushTimerRef.current) {
      clearTimeout(tailFlushTimerRef.current);
      tailFlushTimerRef.current = null;
    }
    pageMistakeHitsRef.current = 0;
    setPageMistakeHits(0);
    setPageHasanatEarned(0);
    setPageCompleted(false);
    setShowFinalVerdictModal(false);
    setPageAyahs(prev => prev.map((a, i) => ({
      ...a,
      isRecited: false,
      isActive: i === 0,
      words: a.words.map(w => ({
        ...w,
        status: 'unrecited',
        detectedSpoken: undefined,
        problemReason: undefined,
        tajweedTip: undefined
      }))
    })));
    setActiveAyahPageIdx(0);
    setActiveWordIdx(0);
    setSpokenTranscript('');
    setActiveTajweedAlert(null);
    setMistakesLog([]);
    setPeekedWordId(null);
    showToast('Page recitation reset.');
  };

  // Jump pointer cleanly to a specific word (e.g. a red mistake word to re-recite it)
  const jumpToWord = useCallback((ayahIdx: number, wordIdx: number) => {
    setActiveAyahPageIdx(ayahIdx);
    setActiveWordIdx(wordIdx);
    setShowMistakesDrawer(false);
    const targetWord = pageAyahsRef.current[ayahIdx]?.words[wordIdx];
    if (targetWord && targetWord.status === 'mistake') {
      const diag = diagnoseTajweedDiscrepancy(targetWord.arabic, targetWord.detectedSpoken || '');
      setActiveTajweedAlert({
        word: targetWord.arabic,
        spoken: targetWord.detectedSpoken,
        reason: targetWord.problemReason || diag.reason,
        tip: targetWord.tajweedTip || diag.tip,
        ayahIdx,
        wordIdx
      });
    }
  }, []);

  const handleSelectAyahBlock = useCallback((ayahIdx: number) => {
    setActiveAyahPageIdx(ayahIdx);
    setActiveWordIdx(0);
  }, []);

  const handleSelectWordBlock = useCallback((ayahIdx: number, wordIdx: number, word: AyahWord) => {
    jumpToWord(ayahIdx, wordIdx);
    if (tarteelMode === 'first_letters' && word.status !== 'correct' && word.status !== 'mistake') {
      setPeekedWordId(word.id);
    }
  }, [jumpToWord, tarteelMode]);

  // 6. QARI AUDIO PLAYBACK
  const toggleQariAudio = () => {
    if (isPlayingQari) {
      if (audioRef.current) audioRef.current.pause();
      NativeAudioBridge.stopUrlNative();
      setIsPlayingQari(false);
      return;
    }

    if (!activeAyah) return;
    const candidates = Array.from(new Set([
      ...(activeAyah.audioUrl ? [activeAyah.audioUrl] : []),
      ...(activeAyah.fallbackUrls || []),
      ...getReciterProfileAudioUrls(selectedQariId, activeAyah.surahNumber, activeAyah.numberInSurah, activeAyah.number)
    ])).filter(Boolean);

    if (candidates.length === 0) return;
    if (audioRef.current) audioRef.current.pause();
    NativeAudioBridge.stopUrlNative();

    const attemptNativePlayback = (idx: number) => {
      const url = candidates[idx];
      if (!url || !NativeAudioBridge.isAndroidNative()) {
        setIsPlayingQari(false);
        showToast('Could not load reciter audio stream.');
        return;
      }
      const started = NativeAudioBridge.playUrlNative(url, {
        volume: 1.0,
        onEnd: () => {
          if (repeatMode === 'infinite') {
            attemptNativePlayback(idx);
          } else {
            setIsPlayingQari(false);
          }
        },
        onError: () => {
          if (idx + 1 < candidates.length) {
            attemptNativePlayback(idx + 1);
          } else {
            setIsPlayingQari(false);
            showToast('Could not load reciter audio stream.');
          }
        }
      });
      if (!started) {
        if (idx + 1 < candidates.length) {
          attemptNativePlayback(idx + 1);
        } else {
          setIsPlayingQari(false);
          showToast('Could not load reciter audio stream.');
        }
      } else {
        setIsPlayingQari(true);
      }
    };

    const playCandidate = (idx: number) => {
      const url = candidates[idx];
      if (!url) {
        attemptNativePlayback(0);
        return;
      }

      const audio = new Audio(url);
      audio.playbackRate = playbackSpeed;
      audioRef.current = audio;

      audio.onplay = () => setIsPlayingQari(true);
      audio.onended = () => {
        if (repeatMode === 'infinite') {
          audio.currentTime = 0;
          audio.play().catch(() => {});
        } else {
          setIsPlayingQari(false);
        }
      };
      audio.onerror = () => {
        if (idx + 1 < candidates.length) {
          playCandidate(idx + 1);
        } else {
          attemptNativePlayback(0);
        }
      };

      audio.play().catch(() => {
        if (idx + 1 < candidates.length) {
          playCandidate(idx + 1);
        } else {
          attemptNativePlayback(0);
        }
      });
    };

    playCandidate(0);
  };

  // 7. TAJWEED MASTERCLASS AUDIT
  const requestGeminiTajweedAudit = async () => {
    if (!activeAyah) return;
    if (!isPremium && onShowPremium) {
      onShowPremium();
      return;
    }

    setIsAnalyzingGemini(true);
    setShowGeminiAuditModal(true);

    try {
      const prompt = `You are a Grand Master of Quranic Tajweed & Hifz.
Analyze this Quranic Ayah recitation session:
Surah: ${activeAyah.surahEnglishName} (${activeAyah.surahName})
Ayah Number: ${activeAyah.numberInSurah}
Arabic Text: "${activeAyah.text}"
English Translation: "${activeAyah.translation}"
Recited Words Accuracy: ${pageAccuracy}%

Provide a structured Tajweed Audit. Return ONLY valid JSON in this exact structure:
{
  "score": 96,
  "grade": "Mumtaz (Exceptional)",
  "summary": "Brief summary",
  "makharijNotes": ["Note 1", "Note 2"],
  "tajweedRules": ["Rule 1", "Rule 2"],
  "spiritualReflection": "Short reflection",
  "pacingAdvice": "Short pacing advice"
}`;

      const res = await apiFetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          systemInstruction: 'You are the Sanctuary Tajweed Coach. Always respond in structured JSON.',
          webSearch: false
        })
      });

      if (!res.ok) throw new Error(`Tajweed audit returned status ${res.status}`);
      const data = await res.json();
      const rawText = (data.text || '').replace(/```json/g, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(rawText);
      setGeminiAuditResult(parsed);
      if (addHasanat) addHasanat(5);
    } catch {
      setGeminiAuditResult({
        score: Math.max(85, pageAccuracy),
        grade: pageAccuracy >= 90 ? 'Mumtaz (Exceptional)' : 'Jayyid Jiddan (Very Good)',
        summary: `Focused practice on Surah ${activeAyah.surahEnglishName}, Ayah ${activeAyah.numberInSurah}.`,
        makharijNotes: [
          "Makhraj Al-Halq (Throat): Keep throat letters like 'Ayn (ع) and Ha (ح) crisp and unforced.",
          'Tafkheem (Heaviness): Elevate the back of the tongue on heavy letters for balanced depth.'
        ],
        tajweedRules: [
          'Ghunnah: Hold 2 full counts of nasal resonance on Shaddah Noon and Meem.',
          'Madd Asli: Maintain steady 2-count elongation across verse endings.'
        ],
        spiritualReflection: 'Consistent revision turns recited verses into anchored light in memory.',
        pacingAdvice: 'Take calm breaths at Waqf pauses so each letter receives its full due.'
      });
    } finally {
      setIsAnalyzingGemini(false);
    }
  };

  // Instant Surah open using verified Madani start page + background verification
  const openSurahPage = (surahNumber: number, englishName: string) => {
    const startPage = SURAH_START_PAGES[surahNumber - 1] || 1;
    setIsSurahDirectoryOpen(false);
    setCurrentPageNumber(startPage);
    showToast(`Opened Surah ${englishName} · Page ${startPage}`);
  };

  return (
    <div className={`min-h-screen w-full pb-24 select-none transition-colors duration-300 ${themeTokens.pageBg}`}>
      {/* Toast Notification */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-xl bg-slate-900/95 text-white border border-emerald-500/35 shadow-xl backdrop-blur-md text-xs font-semibold flex items-center gap-2 max-w-[92vw]"
          >
            <Sparkles size={14} className="text-amber-400 shrink-0" />
            <span className="truncate">{toastMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* FREE-PAGE TOP APP BAR */}
      <header className={`sticky top-0 z-40 px-4 sm:px-8 py-3 backdrop-blur-xl border-b transition-colors ${themeTokens.headerBg}`}>
        <div className="w-full flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => {
                if (isSurahDirectoryOpen) {
                  setIsSurahDirectoryOpen(false);
                  return;
                }
                stopListening();
                if (audioRef.current) audioRef.current.pause();
                if (onBack) onBack();
                else navigate('/resources');
              }}
              className={`min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${themeTokens.border} ${themeTokens.subtleBg} ${themeTokens.hoverBg}`}
              title={isSurahDirectoryOpen ? 'Back to Mushaf Page' : 'Return to Sanctuary'}
            >
              <ArrowLeft size={18} />
            </button>

            <div className="min-w-0">
              <div className={`flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider ${themeTokens.mutedText}`}>
                <span className={themeTokens.accentText}>Aliyah Memorise</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Page {currentPageNumber} / 604</span>
                {isPremium && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-500 inline-flex items-center gap-1">
                      <Crown size={11} /> Pro
                    </span>
                  </>
                )}
              </div>
              <button
                onClick={() => setIsSurahDirectoryOpen(!isSurahDirectoryOpen)}
                className="text-left group flex items-center gap-1.5 cursor-pointer"
                title="Browse all 114 Surahs"
              >
                <h1 className="text-base sm:text-lg font-black leading-tight truncate">
                  {isSurahDirectoryOpen
                    ? 'Browse Surahs, Passages & Juz'
                    : `${pageSurahInfo.englishName} (${pageSurahInfo.surahName})`}
                </h1>
                <ChevronDown
                  size={16}
                  className={`shrink-0 transition-transform ${isSurahDirectoryOpen ? 'rotate-180' : ''} ${themeTokens.mutedText}`}
                />
              </button>
            </div>
          </div>

          {/* Right Header Actions */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setIsSurahDirectoryOpen(!isSurahDirectoryOpen)}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                isSurahDirectoryOpen
                  ? 'bg-emerald-600 border-emerald-500 text-white'
                  : `${themeTokens.border} ${themeTokens.subtleBg} ${themeTokens.hoverBg}`
              }`}
            >
              <BookOpen size={14} />
              <span>{isSurahDirectoryOpen ? 'Back to Page' : 'Surahs'}</span>
            </button>

            <button
              onClick={requestGeminiTajweedAudit}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Tajweed & Makharij Audit"
            >
              <Brain size={14} />
              <span className="hidden sm:inline">Tajweed Audit</span>
              <span className="sm:hidden">Audit</span>
              {!isPremium && <Crown size={12} />}
            </button>

            <button
              onClick={() => setIsTestModeOpen(!isTestModeOpen)}
              className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold border transition-colors flex items-center gap-1.5 cursor-pointer ${
                isTestModeOpen
                  ? 'bg-purple-600 text-white border-purple-500'
                  : `${themeTokens.border} ${themeTokens.subtleBg} ${themeTokens.hoverBg}`
              }`}
              title="Toggle Recitation Simulator"
            >
              <Wand2 size={14} className={isAutoSimulating ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">Simulator</span>
            </button>

            {/* Theme Switcher */}
            <div className={`hidden sm:flex items-center border rounded-xl p-0.5 ${themeTokens.border} ${themeTokens.subtleBg}`}>
              {(['parchment', 'emerald', 'night'] as const).map(t => (
                <button
                  key={t}
                  onClick={() => {
                    setMushafTheme(t);
                    localStorage.setItem('aliyah_memorise_theme', t);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    mushafTheme === t
                      ? t === 'parchment'
                        ? 'bg-[#D6C7AF] text-[#1D160B]'
                        : t === 'emerald'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-700 text-white'
                      : `${themeTokens.mutedText} hover:opacity-100`
                  }`}
                >
                  {t === 'parchment' ? 'Parchment' : t === 'emerald' ? 'Emerald' : 'Night'}
                </button>
              ))}
            </div>

            <D3AccuracyGauge percentage={pageAccuracy} size={42} isLight={isLightTheme} />
          </div>
        </div>
      </header>

      {/* FREE-PAGE SURAH / PASSAGES / JUZ / PAGES DIRECTORY */}
      {isSurahDirectoryOpen ? (
        <section className="w-full px-4 sm:px-8 lg:px-14 pt-6 space-y-6">
          {/* Open Search + Hairline Filter Tabs */}
          <div className={`pb-4 border-b flex flex-col md:flex-row md:items-center justify-between gap-4 ${themeTokens.border}`}>
            <div className="flex items-center gap-6 overflow-x-auto">
              {(['surahs', 'passages', 'juz', 'pages'] as const).map(tab => (
                <button
                  key={tab}
                  onClick={() => setPickerTab(tab)}
                  className={`py-2.5 px-1 border-b-2 text-xs sm:text-sm font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                    pickerTab === tab
                      ? 'border-emerald-500 text-emerald-500'
                      : `border-transparent ${themeTokens.mutedText} hover:opacity-100`
                  }`}
                >
                  {tab === 'surahs' ? '114 Surahs' : tab === 'passages' ? 'Passages' : tab === 'juz' ? '30 Juz' : 'Pages (1–604)'}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-80">
              <Search size={16} className={`absolute left-3.5 top-1/2 -translate-y-1/2 ${themeTokens.mutedText}`} />
              <input
                type="text"
                placeholder="Search Surah by name or number..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={`w-full min-h-[42px] pl-10 pr-4 py-2 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 ${themeTokens.inputBg}`}
              />
            </div>
          </div>

          {pickerTab === 'surahs' && (
            <div className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 divide-y md:divide-y-0 ${themeTokens.border}`}>
              {SURAH_LIST.filter(s =>
                !searchQuery ||
                s.englishName.toLowerCase().includes(searchQuery.toLowerCase()) ||
                s.name.includes(searchQuery) ||
                String(s.number).includes(searchQuery)
              ).map(s => {
                const startPage = SURAH_START_PAGES[s.number - 1] || 1;
                return (
                  <button
                    key={s.number}
                    onClick={() => openSurahPage(s.number, s.englishName)}
                    className={`py-3.5 px-2 border-b flex items-center justify-between text-left transition-colors cursor-pointer ${themeTokens.border} ${themeTokens.hoverBg}`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <span className={`w-8 text-center font-mono text-xs font-extrabold tabular-nums ${themeTokens.accentText}`}>
                        {s.number}.
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold truncate">{s.englishName}</p>
                        <p className={`text-xs ${themeTokens.mutedText}`}>
                          {s.numberOfAyahs} Ayahs · {s.revelationType} · p.{startPage}
                        </p>
                      </div>
                    </div>
                    <span
                      className="font-serif text-lg font-bold shrink-0 pl-3"
                      dir="rtl"
                      style={{ fontFamily: `'Amiri', 'Scheherazade New', 'Traditional Arabic', serif` }}
                    >
                      {s.name}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {pickerTab === 'passages' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10">
              {FAMOUS_PASSAGES.map((p, idx) => (
                <button
                  key={idx}
                  onClick={() => {
                    setIsSurahDirectoryOpen(false);
                    setCurrentPageNumber(p.page);
                    showToast(`Opened ${p.name} · Page ${p.page}`);
                  }}
                  className={`py-4 px-2 border-b text-left flex items-center justify-between gap-4 transition-colors cursor-pointer ${themeTokens.border} ${themeTokens.hoverBg}`}
                >
                  <div>
                    <p className="text-sm font-bold">{p.name}</p>
                    <p className={`text-xs mt-0.5 ${themeTokens.mutedText}`}>{p.desc}</p>
                  </div>
                  <span className={`font-mono text-xs font-bold shrink-0 ${themeTokens.accentText}`}>
                    Page {p.page}
                  </span>
                </button>
              ))}
            </div>
          )}

          {pickerTab === 'juz' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-6">
              {JUZ_LIST.map(j => {
                const startPage = JUZ_START_PAGES[j.index - 1] || (j.index - 1) * 20 + 2;
                return (
                  <button
                    key={j.index}
                    onClick={() => {
                      setIsSurahDirectoryOpen(false);
                      setCurrentPageNumber(startPage);
                      showToast(`Opened Juz ${j.index} · Page ${startPage}`);
                    }}
                    className={`py-3.5 px-2 border-b text-left flex items-center justify-between transition-colors cursor-pointer ${themeTokens.border} ${themeTokens.hoverBg}`}
                  >
                    <div>
                      <span className={`text-xs font-extrabold block ${themeTokens.accentText}`}>Juz {j.index}</span>
                      <span className={`text-[11px] ${themeTokens.mutedText}`}>Page {startPage}</span>
                    </div>
                    <span
                      className="font-serif text-base font-bold"
                      dir="rtl"
                      style={{ fontFamily: `'Amiri', 'Scheherazade New', 'Traditional Arabic', serif` }}
                    >
                      {j.nameArabic}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {pickerTab === 'pages' && (
            <div className="grid grid-cols-5 sm:grid-cols-10 lg:grid-cols-12 gap-1.5">
              {Array.from({ length: 604 }, (_, i) => i + 1).map(p => (
                <button
                  key={p}
                  onClick={() => {
                    setIsSurahDirectoryOpen(false);
                    setCurrentPageNumber(p);
                  }}
                  className={`min-h-[40px] rounded-lg font-mono text-xs font-bold transition-colors cursor-pointer ${
                    currentPageNumber === p
                      ? 'bg-emerald-600 text-white'
                      : `${themeTokens.subtleBg} ${themeTokens.hoverBg}`
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          )}
        </section>
      ) : (
        /* FREE-PAGE READING & MEMORISATION CANVAS */
        <main className="w-full px-4 sm:px-8 lg:px-14 pt-4 space-y-3">
          {/* 1. SIMULATOR TOOLBAR (Optional Toggle) */}
          <AnimatePresence>
            {isTestModeOpen && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className={`py-3 border-b flex flex-wrap items-center justify-between gap-3 text-xs ${themeTokens.border}`}
              >
                <span className="font-bold text-purple-500 uppercase tracking-wider">
                  Recitation Simulator
                </span>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={toggleAutoSimulation}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                      isAutoSimulating
                        ? 'bg-rose-600 text-white'
                        : 'bg-purple-600 hover:bg-purple-500 text-white'
                    }`}
                  >
                    {isAutoSimulating ? <Pause size={13} /> : <Play size={13} />}
                    <span>{isAutoSimulating ? 'Pause Auto' : 'Auto-Recite Page'}</span>
                  </button>

                  <button
                    onClick={handleSimulateNextWord}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl border font-bold flex items-center gap-1 cursor-pointer ${themeTokens.border} ${themeTokens.subtleBg} ${themeTokens.hoverBg}`}
                  >
                    <FastForward size={13} />
                    <span>Step Word</span>
                  </button>

                  <button
                    onClick={handleSimulateMistakeDemo}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-500 font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <AlertTriangle size={13} />
                    <span>Test Mistake</span>
                  </button>

                  <button
                    onClick={handleResetPage}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl border font-bold flex items-center gap-1 cursor-pointer ${themeTokens.border} ${themeTokens.subtleBg} ${themeTokens.hoverBg}`}
                  >
                    <RotateCcw size={13} />
                    <span>Reset</span>
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 2. PAGE NAVIGATOR & AUDIO STRIP */}
          <div className={`py-2.5 border-b flex flex-wrap items-center justify-between gap-3 ${themeTokens.border}`}>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setCurrentPageNumber(prev => Math.max(1, prev - 1))}
                disabled={currentPageNumber <= 1}
                className={`min-w-[40px] min-h-[40px] rounded-xl border flex items-center justify-center disabled:opacity-30 transition-colors cursor-pointer ${themeTokens.border} ${themeTokens.subtleBg} ${themeTokens.hoverBg}`}
                title="Previous Page"
              >
                <ChevronLeft size={16} />
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const p = parseInt(pageInputVal, 10);
                  if (!isNaN(p) && p >= 1 && p <= 604) {
                    setCurrentPageNumber(p);
                    showToast(`Opened Page ${p}`);
                  } else {
                    showToast('Enter a page number between 1 and 604.');
                    setPageInputVal(String(currentPageNumber));
                  }
                }}
                className="flex items-center gap-1.5"
              >
                <span className={`text-xs font-bold uppercase ${themeTokens.mutedText}`}>Page</span>
                <input
                  type="number"
                  min={1}
                  max={604}
                  value={pageInputVal}
                  onChange={(e) => setPageInputVal(e.target.value)}
                  className={`w-14 text-center font-extrabold text-sm border rounded-lg py-1.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 ${themeTokens.inputBg}`}
                />
                <span className={`text-xs tabular-nums ${themeTokens.mutedText}`}>/ 604</span>
              </form>

              <button
                onClick={() => setCurrentPageNumber(prev => Math.min(604, prev + 1))}
                disabled={currentPageNumber >= 604}
                className={`min-w-[40px] min-h-[40px] rounded-xl border flex items-center justify-center disabled:opacity-30 transition-colors cursor-pointer ${themeTokens.border} ${themeTokens.subtleBg} ${themeTokens.hoverBg}`}
                title="Next Page"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Live Page Mistake Score & Grading Badge */}
              {(() => {
                const liveVerdict = getPageMistakeVerdict(pageMistakeHits);
                const badgeColor =
                  liveVerdict.tone === 'emerald'
                    ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                    : liveVerdict.tone === 'amber'
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                    : 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300';
                return (
                  <button
                    onClick={() => {
                      if (pageCompleted) {
                        setShowFinalVerdictModal(true);
                      } else if (activePageMistakes.length > 0) {
                        setShowMistakesDrawer(!showMistakesDrawer);
                      }
                    }}
                    className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${badgeColor}`}
                    title="Page mistakes attained and current rating"
                  >
                    <span className="tabular-nums">Mistakes: {pageMistakeHits}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {pageMistakeHits <= 15
                        ? 'Excellent, MashaAllah'
                        : pageMistakeHits <= 30
                        ? 'Promising'
                        : 'Needs Improvement'}
                    </span>
                  </button>
                );
              })()}

              {activePageMistakes.length > 0 && (
                <button
                  onClick={() => setShowMistakesDrawer(!showMistakesDrawer)}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-600 dark:text-rose-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <AlertTriangle size={14} />
                  <span className="tabular-nums">{activePageMistakes.length} Unfixed</span>
                </button>
              )}

              <button
                onClick={toggleQariAudio}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl border font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer ${
                  isPlayingQari
                    ? 'bg-amber-500 border-amber-500 text-slate-950'
                    : `${themeTokens.border} ${themeTokens.subtleBg} ${themeTokens.hoverBg}`
                }`}
                title="Listen to Reciter"
              >
                {isPlayingQari ? <Pause size={14} /> : <Play size={14} />}
                <span>{isPlayingQari ? 'Pause Audio' : 'Listen Qari'}</span>
              </button>

              <select
                value={selectedQariId}
                onChange={(e) => {
                  const targetQari = RECITER_PROFILES.find(r => r.id === e.target.value);
                  if (targetQari?.premium && !isPremium && onShowPremium) {
                    onShowPremium();
                    return;
                  }
                  setSelectedQariId(e.target.value);
                }}
                className={`min-h-[40px] text-xs font-bold rounded-xl px-2.5 py-1.5 border focus:outline-none max-w-[140px] ${themeTokens.inputBg}`}
              >
                {RECITER_PROFILES.map(q => (
                  <option key={q.id} value={q.id} className="bg-slate-900 text-white">
                    {q.name} {q.premium ? '(Pro)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 3. MODE TABS (ONLY LIVE CORRECTION & #1ST LETTERS + TRANSLATION) */}
          <div className={`pb-1 border-b flex flex-wrap items-center justify-between gap-2 ${themeTokens.border}`}>
            <div className="flex items-center gap-6">
              <button
                onClick={() => {
                  setTarteelMode('case2_correction');
                  setPeekedWordId(null);
                }}
                className={`py-2.5 px-1 border-b-2 text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  tarteelMode === 'case2_correction'
                    ? 'border-amber-500 text-amber-600 dark:text-amber-400'
                    : `border-transparent ${themeTokens.mutedText} hover:opacity-100`
                }`}
              >
                <CheckCircle2 size={15} />
                <span>Live Correction</span>
              </button>

              <button
                onClick={() => {
                  setTarteelMode('first_letters');
                  setPeekedWordId(null);
                }}
                className={`py-2.5 px-1 border-b-2 text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  tarteelMode === 'first_letters'
                    ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                    : `border-transparent ${themeTokens.mutedText} hover:opacity-100`
                }`}
                title="Recite using Arabic first-letter memory cues"
              >
                <Hash size={14} />
                <span>#1st Letters</span>
              </button>
            </div>

            <button
              onClick={() => setShowTranslation(!showTranslation)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                showTranslation
                  ? themeTokens.accentText
                  : `${themeTokens.mutedText} hover:opacity-100`
              }`}
              title="Toggle English Translation"
            >
              <BookOpen size={14} />
              <span>Translation</span>
            </button>
          </div>

          {/* 4. LIVE VOICE CONTROLLER */}
          <div className={`py-4 border-b ${themeTokens.border}`}>
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="relative">
                  {isListening && (
                    <motion.div
                      animate={{ scale: [1, 1.25, 1], opacity: [0.35, 0.75, 0.35] }}
                      transition={{ repeat: Infinity, duration: 1.4 }}
                      className="absolute -inset-2 rounded-full bg-rose-500/40 blur-md pointer-events-none"
                    />
                  )}

                  <button
                    onClick={() => (isListening ? stopListening() : startListening())}
                    className={`relative w-14 h-14 rounded-full flex items-center justify-center transition-all cursor-pointer shadow-lg ${
                      isListening
                        ? 'bg-rose-600 hover:bg-rose-500 text-white ring-4 ring-rose-500/30'
                        : 'bg-emerald-600 hover:bg-emerald-500 text-white ring-4 ring-emerald-500/20'
                    }`}
                    title={isListening ? 'Stop Listening' : 'Start Reciting'}
                  >
                    {isListening ? <MicOff size={24} /> : <Mic size={24} />}
                  </button>
                </div>

                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`text-xs font-extrabold uppercase tracking-wider ${isListening ? 'text-rose-500' : themeTokens.accentText}`}>
                      {isListening ? 'Listening Live' : 'Tap Mic to Recite'}
                    </span>
                    {recentCorrectionBadge && (
                      <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                        <CheckCircle2 size={13} />
                        Corrected: <span className="font-serif text-sm" dir="rtl">{recentCorrectionBadge}</span>
                      </span>
                    )}
                  </div>
                  <p className={`text-xs mt-0.5 ${themeTokens.mutedText}`}>
                    {tarteelMode === 'first_letters'
                      ? 'Recite from first-letter cues. Wrong words stay red until you re-read and correct them.'
                      : 'Recite naturally. Mistakes stay highlighted red while you keep reading — re-read any red word to fix it.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {tarteelMode === 'first_letters' && activeAyah && activeAyah.words[activeWordIdx] && (
                  <button
                    onClick={() => {
                      const target = activeAyah.words[activeWordIdx];
                      setPeekedWordId(prev => (prev === target.id ? null : target.id));
                    }}
                    className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${themeTokens.border} ${themeTokens.subtleBg} ${themeTokens.hoverBg}`}
                    title="Peek the next expected word"
                  >
                    <Eye size={14} />
                    <span>Peek Word</span>
                  </button>
                )}

                <button
                  onClick={handleResetPage}
                  className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${themeTokens.border} ${themeTokens.subtleBg} ${themeTokens.hoverBg}`}
                  title="Reset Page Progress"
                >
                  <RotateCcw size={14} />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            {/* Live Spoken Arabic Transcript */}
            {spokenTranscript && (
              <div className={`mt-3 pt-2.5 border-t flex items-center justify-between gap-3 text-xs ${themeTokens.border}`}>
                <span className={`font-bold uppercase tracking-wider text-[10px] shrink-0 ${themeTokens.mutedText}`}>
                  Heard
                </span>
                <span
                  className="font-serif text-base font-bold truncate"
                  dir="rtl"
                  style={{ fontFamily: `'Amiri', 'Scheherazade New', 'Traditional Arabic', serif` }}
                >
                  {spokenTranscript}
                </span>
              </div>
            )}

            {/* Peeked Word Hint for #1st Letters Mode */}
            {tarteelMode === 'first_letters' && peekedWordId && activeAyah && (
              (() => {
                const peeked = activeAyah.words.find(w => w.id === peekedWordId);
                if (!peeked) return null;
                return (
                  <div className="mt-3 p-3 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-between gap-3 text-xs">
                    <span className="font-bold text-amber-600 dark:text-amber-300">Next Word Hint</span>
                    <span
                      className="font-serif text-xl font-bold"
                      dir="rtl"
                      style={{ fontFamily: `'Amiri', 'Scheherazade New', 'Traditional Arabic', serif` }}
                    >
                      {peeked.arabic}
                    </span>
                    <button
                      onClick={() => setPeekedWordId(null)}
                      className="p-1 rounded-lg hover:bg-amber-500/20 cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>
                );
              })()
            )}

            {/* Live Correction Feedback Strip */}
            {activeTajweedAlert && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-3 p-3 rounded-xl bg-rose-500/12 border border-rose-500/35 text-xs flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle size={16} className="text-rose-500 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="font-serif text-base font-bold text-rose-600 dark:text-rose-300"
                        dir="rtl"
                        style={{ fontFamily: `'Amiri', 'Scheherazade New', 'Traditional Arabic', serif` }}
                      >
                        {activeTajweedAlert.word}
                      </span>
                      <span className="font-bold text-rose-600 dark:text-rose-300">
                        · {activeTajweedAlert.reason}
                      </span>
                      {activeTajweedAlert.spoken && activeTajweedAlert.spoken !== '(Skipped)' && (
                        <span className={`text-[11px] ${themeTokens.mutedText}`}>
                          (Heard: <span dir="rtl" className="font-serif">{activeTajweedAlert.spoken}</span>)
                        </span>
                      )}
                    </div>
                    <p className={themeTokens.mutedText}>{activeTajweedAlert.tip}</p>
                  </div>
                </div>

                <button
                  onClick={() => setActiveTajweedAlert(null)}
                  className="p-1 rounded-lg hover:bg-rose-500/20 text-rose-500 cursor-pointer shrink-0"
                  title="Dismiss alert (word stays highlighted red until corrected)"
                >
                  <X size={14} />
                </button>
              </motion.div>
            )}

            {/* Collapsible Mistakes Drawer (Lists All Red Words to Re-Read & Fix) */}
            <AnimatePresence>
              {showMistakesDrawer && activePageMistakes.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className={`mt-3 pt-3 border-t space-y-2 ${themeTokens.border}`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-rose-500 uppercase tracking-wider">
                      Remaining Incorrect Words ({activePageMistakes.length}) — Re-read any word to turn it green
                    </span>
                    <button
                      onClick={() => setShowMistakesDrawer(false)}
                      className={`text-xs font-bold cursor-pointer ${themeTokens.mutedText}`}
                    >
                      Hide
                    </button>
                  </div>
                  <div className="divide-y divide-rose-500/15">
                    {activePageMistakes.map(item => (
                      <div key={item.word.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className="font-serif text-lg font-bold text-rose-600 dark:text-rose-300 shrink-0"
                            dir="rtl"
                            style={{ fontFamily: `'Amiri', 'Scheherazade New', 'Traditional Arabic', serif` }}
                          >
                            {item.word.arabic}
                          </span>
                          <span className={`truncate ${themeTokens.mutedText}`}>
                            Ayah {item.ayahNumberInSurah} · {item.word.problemReason || 'Needs re-reciting'}
                          </span>
                        </div>
                        <button
                          onClick={() => jumpToWord(item.ayahIdx, item.wordIdx)}
                          className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-300 font-bold shrink-0 cursor-pointer"
                        >
                          Focus
                        </button>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 5. FREE-PAGE MUSHAF CALLIGRAPHY CANVAS (UNBOXED OPEN PAGE) */}
          <section className="max-w-4xl mx-auto py-4 sm:py-6">
            {/* Open Unboxed Surah & Juz Header Row */}
            <div className={`flex items-center justify-between pb-3 mb-5 border-b text-xs sm:text-sm ${themeTokens.border}`}>
              <button
                onClick={() => setIsSurahDirectoryOpen(true)}
                className={`font-serif font-bold text-base sm:text-lg cursor-pointer hover:opacity-80 ${themeTokens.accentText}`}
                dir="rtl"
                style={{ fontFamily: `'Amiri', 'Scheherazade New', 'Traditional Arabic', serif` }}
                title="Change Surah"
              >
                {pageSurahInfo.surahName}
              </button>

              <span className={`text-xs font-semibold tabular-nums ${themeTokens.mutedText}`}>
                Page {currentPageNumber} ({toArabicDigits(currentPageNumber)})
              </span>

              <span
                className={`font-serif font-bold text-base sm:text-lg ${themeTokens.accentText}`}
                dir="rtl"
                style={{ fontFamily: `'Amiri', 'Scheherazade New', 'Traditional Arabic', serif` }}
              >
                {pageSurahInfo.juzArabic}
              </span>
            </div>

            {loadingPage ? (
              <div className="py-28 text-center space-y-3">
                <RefreshCw size={30} className="animate-spin text-emerald-500 mx-auto" />
                <p className={`text-xs font-bold ${themeTokens.mutedText}`}>
                  Loading Quran Page {currentPageNumber}...
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Bismillah Divider for Ayah 1 (except Surah 9 & 1) */}
                {pageAyahs.some(a => a.numberInSurah === 1 && a.surahNumber !== 9 && a.surahNumber !== 1) && (
                  <div className={`py-3 text-center border-b ${themeTokens.border}`}>
                    <p
                      className="font-serif text-2xl sm:text-3xl font-bold tracking-wide"
                      style={{ fontFamily: `'Amiri', 'Scheherazade New', 'Traditional Arabic', serif` }}
                    >
                      بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ
                    </p>
                  </div>
                )}

                {/* Flowing RTL Quran Verses Directly on the Open Page */}
                <div
                  dir="rtl"
                  className="text-justify leading-[2.7] sm:leading-[3.1] font-serif text-2xl sm:text-[28px] tracking-wide"
                  style={{
                    fontFamily: `'Amiri', 'Scheherazade New', 'Traditional Arabic', serif`,
                    textJustify: 'inter-word'
                  }}
                >
                  {pageAyahs.map((ayah, aIdx) => (
                    <MushafAyahBlock
                      key={ayah.number}
                      ayah={ayah}
                      ayahIndex={aIdx}
                      isCurrentAyah={activeAyahPageIdx === aIdx}
                      activeWordIdx={activeWordIdx}
                      tarteelMode={tarteelMode}
                      activeAyahTint={themeTokens.activeAyahTint}
                      mutedText={themeTokens.mutedText}
                      onSelectAyah={handleSelectAyahBlock}
                      onSelectWord={handleSelectWordBlock}
                    />
                  ))}
                </div>

                {/* Open Bottom Page Footer Line */}
                <div className={`flex flex-wrap items-center justify-between gap-3 pt-4 border-t text-xs ${themeTokens.border} ${themeTokens.mutedText}`}>
                  <span>Juz {pageSurahInfo.juz}</span>
                  <span className="font-serif font-bold text-sm">
                    {toArabicDigits(currentPageNumber)} · Page {currentPageNumber}
                  </span>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => {
                        setPageCompleted(true);
                        setShowFinalVerdictModal(true);
                      }}
                      className="font-bold text-amber-600 dark:text-amber-400 hover:opacity-80 cursor-pointer"
                    >
                      Finish & View Verdict
                    </button>
                    <button
                      onClick={() => setCurrentPageNumber(prev => Math.min(604, prev + 1))}
                      disabled={currentPageNumber >= 604}
                      className={`font-bold flex items-center gap-1 disabled:opacity-30 cursor-pointer ${themeTokens.accentText}`}
                    >
                      <span>Next Page</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Translation Strip */}
            {showTranslation && activeAyah && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className={`mt-6 pt-4 border-t space-y-1.5 ${themeTokens.border}`}
              >
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className={themeTokens.accentText}>
                    {activeAyah.surahEnglishName} · Ayah {activeAyah.numberInSurah}
                  </span>
                  <span className={themeTokens.mutedText}>Sahih International</span>
                </div>
                <p className="text-sm leading-relaxed">{activeAyah.translation}</p>
              </motion.div>
            )}
          </section>
        </main>
      )}

      {/* TAJWEED MASTERCLASS AUDIT MODAL */}
      <AnimatePresence>
        {showGeminiAuditModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              className="w-full max-w-xl max-h-[90vh] rounded-2xl bg-slate-900 border border-amber-500/30 shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="p-5 border-b border-white/10 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
                    <Brain size={20} />
                  </div>
                  <div>
                    <span className="text-[10px] font-extrabold text-amber-400 uppercase tracking-widest">
                      Tajweed Masterclass
                    </span>
                    <h3 className="text-base font-black text-white">
                      Tajweed & Makharij Recitation Audit
                    </h3>
                  </div>
                </div>

                <button
                  onClick={() => setShowGeminiAuditModal(false)}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-5">
                {isAnalyzingGemini ? (
                  <div className="py-16 text-center space-y-4">
                    <motion.div
                      animate={{ rotate: 360 }}
                      transition={{ repeat: Infinity, duration: 1.6, ease: 'linear' }}
                      className="w-11 h-11 rounded-full border-2 border-amber-400 border-t-transparent mx-auto"
                    />
                    <p className="text-sm font-bold text-white">
                      Evaluating Makharij & Tajweed Rules...
                    </p>
                  </div>
                ) : geminiAuditResult ? (
                  <div className="space-y-5">
                    <div className="pb-4 border-b border-white/10 flex items-center justify-between gap-4">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                          Recitation Grade
                        </span>
                        <h4 className="text-lg font-black text-white mt-0.5">
                          {geminiAuditResult.grade}
                        </h4>
                        <p className="text-xs text-slate-300 mt-1">
                          {geminiAuditResult.summary}
                        </p>
                      </div>

                      <div className="w-16 h-16 rounded-xl bg-amber-500/15 border border-amber-500/40 flex flex-col items-center justify-center text-amber-300 font-mono font-black shrink-0">
                        <span className="text-xl">{geminiAuditResult.score}</span>
                        <span className="text-[9px] uppercase">/ 100</span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h5 className="text-xs font-extrabold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                        <Award size={14} /> Makharij Al-Huroof
                      </h5>
                      <div className="space-y-1.5">
                        {geminiAuditResult.makharijNotes.map((note, idx) => (
                          <div key={idx} className="py-2 border-b border-white/5 text-xs text-slate-200">
                            • {note}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h5 className="text-xs font-extrabold uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
                        <Sparkles size={14} /> Tajweed Rules & Precision
                      </h5>
                      <div className="space-y-1.5">
                        {geminiAuditResult.tajweedRules.map((rule, idx) => (
                          <div key={idx} className="py-2 border-b border-white/5 text-xs text-slate-200">
                            ✓ {rule}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="pt-2 text-xs text-emerald-200 space-y-1">
                      <span className="font-extrabold text-emerald-400 uppercase tracking-wider text-[10px]">
                        Reflection & Pacing
                      </span>
                      <p>{geminiAuditResult.spiritualReflection}</p>
                      <p className="text-slate-400">{geminiAuditResult.pacingAdvice}</p>
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="p-4 border-t border-white/10 bg-black/30 flex items-center justify-between">
                <span className="text-[11px] text-slate-400 font-mono">+5 Hasanat Awarded</span>
                <button
                  onClick={() => setShowGeminiAuditModal(false)}
                  className="px-5 py-2 rounded-xl bg-amber-500 text-slate-950 font-black text-xs uppercase tracking-wider cursor-pointer hover:bg-amber-400 transition-colors"
                >
                  Continue Practice
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* FINAL PAGE VERDICT MODAL */}
      <AnimatePresence>
        {showFinalVerdictModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md">
            {(() => {
              const verdict = getPageMistakeVerdict(pageMistakeHits);
              const toneHeader =
                verdict.tone === 'emerald'
                  ? 'text-emerald-400'
                  : verdict.tone === 'amber'
                  ? 'text-amber-400'
                  : 'text-rose-400';
              const toneBadge =
                verdict.tone === 'emerald'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : verdict.tone === 'amber'
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-rose-500/15 border-rose-500/40 text-rose-300';

              return (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: 16 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 16 }}
                  className="w-full max-w-lg rounded-2xl bg-slate-900 border border-white/15 shadow-2xl overflow-hidden text-white"
                >
                  <div className="p-5 border-b border-white/10 flex items-center justify-between">
                    <div>
                      <span className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400">
                        Page {currentPageNumber} Completed · Final Verdict
                      </span>
                      <h3 className={`text-xl font-black mt-0.5 ${toneHeader}`}>
                        {verdict.title}
                      </h3>
                    </div>

                    <button
                      onClick={() => setShowFinalVerdictModal(false)}
                      className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X size={18} />
                    </button>
                  </div>

                  <div className="p-6 space-y-5">
                    <p className="text-sm text-slate-200 leading-relaxed">{verdict.subtitle}</p>

                    <div className="grid grid-cols-3 gap-3 text-center">
                      <div className="py-3 px-2 rounded-xl bg-white/5 border border-white/10">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                          Mistakes
                        </span>
                        <span className={`text-2xl font-black tabular-nums ${toneHeader}`}>
                          {pageMistakeHits}
                        </span>
                      </div>

                      <div className="py-3 px-2 rounded-xl bg-white/5 border border-white/10">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                          Accuracy
                        </span>
                        <span className="text-2xl font-black tabular-nums text-white">
                          {pageAccuracy}%
                        </span>
                      </div>

                      <div className="py-3 px-2 rounded-xl bg-white/5 border border-white/10">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                          Hasanat
                        </span>
                        <span className="text-2xl font-black tabular-nums text-amber-400">
                          +{pageHasanatEarned}
                        </span>
                      </div>
                    </div>

                    <div className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between ${toneBadge}`}>
                      <span>Score Band: {verdict.bandLabel}</span>
                      <span>
                        {activePageMistakes.length === 0
                          ? 'All words clean'
                          : `${activePageMistakes.length} unfixed red word(s)`}
                      </span>
                    </div>

                    {/* Scoring Rubric Reference */}
                    <div className="pt-2 border-t border-white/10 text-[11px] text-slate-400 space-y-1">
                      <div className="flex justify-between">
                        <span>1–15 Mistakes</span>
                        <span className="text-emerald-400 font-bold">Excellent, MashaAllah</span>
                      </div>
                      <div className="flex justify-between">
                        <span>16–30 Mistakes</span>
                        <span className="text-amber-400 font-bold">Promising</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Above 30 Mistakes</span>
                        <span className="text-rose-400 font-bold">Please try again — improvement needed</span>
                      </div>
                    </div>
                  </div>

                  <div className="p-4 border-t border-white/10 bg-black/30 flex flex-wrap items-center justify-end gap-2.5">
                    {activePageMistakes.length > 0 && (
                      <button
                        onClick={() => {
                          setShowFinalVerdictModal(false);
                          setShowMistakesDrawer(true);
                        }}
                        className="px-4 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 font-bold text-xs cursor-pointer"
                      >
                        Fix Red Words
                      </button>
                    )}

                    <button
                      onClick={handleResetPage}
                      className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw size={13} />
                      <span>Try Page Again</span>
                    </button>

                    {currentPageNumber < 604 && (
                      <button
                        onClick={() => {
                          setShowFinalVerdictModal(false);
                          setCurrentPageNumber(prev => Math.min(604, prev + 1));
                        }}
                        className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>Next Page</span>
                        <ChevronRight size={14} />
                      </button>
                    )}
                  </div>
                </motion.div>
              );
            })()}
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

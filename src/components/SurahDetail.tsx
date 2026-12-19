import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  SURAH_LIST,
  RECITERS,
  TRANSLATIONS,
  getAyahAudioUrl,
  getAyahAudioFallbackUrls,
  isFullSurahReciter,
  isSurahAvailableForReciter,
  getFullSurahAudioUrl,
  resolveReciterInfo
} from '../constants.ts';
import { Surah, Ayah } from '../types.ts';
import { 
  ChevronLeft,
  ChevronRight,
  Share2, 
  Play, 
  Bookmark, 
  Info, 
  Loader2,
  Volume2,
  Settings,
  X,
  Check,
  Pause,
  SkipForward,
  SkipBack,
  Repeat,
  Repeat1,
  BookOpen,
  WifiOff,
  Languages,
  ArrowRight,
  Download,
  Clock,
  Search,
  ChevronDown,
  ChevronUp,
  Crosshair
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { offlineService } from '../services/offlineService';
import { notificationService } from '../services/notificationService';
import { readLaterService } from '../services/readLaterService.ts';
import { getAudioStreamUrl } from '../lib/api';
import { setUserScopedItem } from '../lib/userStorage.ts';
import VerseShareModal from './VerseShareModal.tsx';
import { QuranAudioService, QuranTrack, QuranAudioState } from '../services/quranAudioService.ts';

interface SurahDetailProps {
  surah: Surah;
  onBack: () => void;
  onSelectSurah?: (surah: Surah) => void;
  bookmarks: Ayah[];
  onToggleBookmark: (ayah: Ayah) => void;
  selectedReciter: number;
  onReciterChange: (id: number) => void;
  addHasanat: (amount: number) => void;
  incrementVerse: () => void;
  language: string;
}

export default function SurahDetail({ 
  surah, 
  onBack, 
  onSelectSurah,
  bookmarks, 
  onToggleBookmark,
  selectedReciter,
  onReciterChange,
  addHasanat,
  incrementVerse,
  language
}: SurahDetailProps) {
  const [ayahs, setAyahs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showTafsir, setShowTafsir] = useState<number | null>(null);
  const [playingAyah, setPlayingAyah] = useState<number | null>(null);
  const [autoPlay, setAutoPlay] = useState(true);
  const [showReciters, setShowReciters] = useState(false);
  const [showPlayerReciters, setShowPlayerReciters] = useState(false);
  const [reciterSearch, setReciterSearch] = useState('');
  const [playerReciterSearch, setPlayerReciterSearch] = useState('');
  const [showTranslations, setShowTranslations] = useState(false);
  const [shareAyah, setShareAyah] = useState<any | null>(null);
  const [isPlayerMinimized, setIsPlayerMinimized] = useState(false);
  const loadedSurahKeyRef = useRef<string>('');
  
  const getTranslationForLang = (lang: string) => {
    switch(lang) {
      case 'tr': return 'tr.ozturk';
      case 'id': return 'id.indonesian';
      case 'fr': return 'fr.hamidullah';
      case 'ur': return 'ur.maududi';
      default: return 'en.sahih';
    }
  };

  const [selectedTranslation, setSelectedTranslation] = useState(() => getTranslationForLang(language));

  useEffect(() => {
    setSelectedTranslation(getTranslationForLang(language));
  }, [language]);
  const [readAyahs, setReadAyahs] = useState<Set<number>>(new Set());
  const [scrollPercentage, setScrollPercentage] = useState(0);
  const [hasanatRewarded, setHasanatRewarded] = useState(false);
  const [readLaterIds, setReadLaterIds] = useState<string[]>(() => {
    return readLaterService.getItems().map(i => i.id);
  });

  useEffect(() => {
    return readLaterService.subscribe((items) => {
      setReadLaterIds(items.map(i => i.id));
    });
  }, []);

  const isAyahInReadLater = (ayah: Ayah) => {
    const id = `ayah-${surah.number}-${ayah.numberInSurah || ayah.number}`;
    return readLaterIds.includes(id);
  };

  const handleToggleReadLater = (ayah: Ayah) => {
    const isCurrentlyIn = isAyahInReadLater(ayah);
    readLaterService.toggleAyah(
      surah.number,
      surah.name,
      {
        number: ayah.number,
        numberInSurah: ayah.numberInSurah,
        text: ayah.text,
        translation: (ayah as any).translation
      },
      surah.englishName
    );
    notificationService.notify(
      !isCurrentlyIn ? 'Saved to Read Later' : 'Removed from Read Later',
      !isCurrentlyIn ? `${surah.englishName} ${surah.number}:${ayah.numberInSurah} added to offline study queue.` : 'Removed from queue.',
      'system'
    );
  };

  useEffect(() => {
    setHasanatRewarded(false);
    setScrollPercentage(0);
  }, [surah.number]);

  useEffect(() => {
    let rafId = 0;
    const computeScroll = () => {
      rafId = 0;
      const scrolled = window.scrollY;
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      const nextPct = maxScroll > 0
        ? Math.min(100, Math.max(0, Math.round((scrolled / maxScroll) * 100)))
        : 0;
      setScrollPercentage((prev) => (prev === nextPct ? prev : nextPct));
    };

    const handleScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(computeScroll);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    computeScroll();
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [ayahs, isLoading]);

  useEffect(() => {
    if (scrollPercentage >= 95 && !hasanatRewarded && ayahs.length > 0 && !isLoading) {
      setHasanatRewarded(true);
      const rewardAmount = 15;
      addHasanat(rewardAmount);
      notificationService.notify(
        'Surah Completed! 🌟',
        `Ma sha Allah! You've completed reading Surah ${surah.englishName}. You earned +${rewardAmount} extra Hasanat!`,
        'hadith'
      );
    }
  }, [scrollPercentage, hasanatRewarded, ayahs, isLoading, surah.englishName, addHasanat]);
  const [isAudioLoading, setIsAudioLoading] = useState<number | null>(null);
  const [bufferingProgress, setBufferingProgress] = useState(0);
  const [downloadingAyah, setDownloadingAyah] = useState<number | null>(null);
  const [downloadingAyahProgress, setDownloadingAyahProgress] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const prefetchedAyahsRef = useRef<Set<number>>(new Set());
  const ayahsRef = useRef<any[]>(ayahs);
  const preloadedAudioElementsRef = useRef<Map<number, HTMLAudioElement>>(new Map());

  useEffect(() => {
    ayahsRef.current = ayahs;
  }, [ayahs]);

  const prefetchSingleAyah = (nextAyah: any) => {
    if (!nextAyah || nextAyah.audioBlob || prefetchedAyahsRef.current.has(nextAyah.number)) return;
    
    prefetchedAyahsRef.current.add(nextAyah.number);
    const streamUrl = getAudioStreamUrl(nextAyah.audio);
    if (!streamUrl) return;

    // Use browser native prefetching without forcing React state re-renders (prevents UI freezing)
    if (!preloadedAudioElementsRef.current.has(nextAyah.number)) {
      try {
        const preloadAudio = new Audio();
        preloadAudio.preload = 'auto';
        preloadAudio.src = streamUrl;
        preloadedAudioElementsRef.current.set(nextAyah.number, preloadAudio);
      } catch (e) {
        // ignore
      }
    }
  };

  const prefetchNextAyahs = (currentAyahNumber: number) => {
    const currentAyahs = ayahsRef.current;
    if (!Array.isArray(currentAyahs)) return;
    const currentIndex = currentAyahs.findIndex(a => a && a.number === currentAyahNumber);
    if (currentIndex === -1) return;

    // Prefetch next 2 verses ahead lightly
    const nextIndices = [currentIndex + 1, currentIndex + 2];
    
    for (const idx of nextIndices) {
      if (idx < currentAyahs.length) {
        const nextAyah = currentAyahs[idx];
        if (nextAyah && nextAyah.audio && !nextAyah.audioBlob && downloadingAyah !== nextAyah.number) {
          prefetchSingleAyah(nextAyah);
        }
      }
    }
  };

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = "";
        audioRef.current = null;
      }
      preloadedAudioElementsRef.current.forEach(audio => {
        try {
          audio.pause();
          audio.src = "";
        } catch (e) {}
      });
      preloadedAudioElementsRef.current.clear();
    };
  }, []);

  const handleRead = (num: number) => {
    if (!readAyahs.has(num)) {
      incrementVerse();
      setReadAyahs(prev => new Set(prev).add(num));
    }
  };

  const isBookmarked = (ayahNumber: number) => bookmarks.some(b => b.number === ayahNumber);

  useEffect(() => {
    if (playingAyah && autoPlay) {
      const timer = setTimeout(() => {
        const activeElement = document.getElementById(`ayah-${playingAyah}`);
        if (activeElement) {
          activeElement.scrollIntoView({ 
            behavior: 'smooth', 
            block: 'center' 
          });
        }
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [playingAyah, autoPlay]);

  useEffect(() => {
    if (surah.number) {
      setUserScopedItem('last-read-quran', JSON.stringify({
        type: 'surah',
        number: surah.number,
        title: surah.englishName,
        timestamp: Date.now()
      }));
    }
  }, [surah]);

  useEffect(() => {
    const controller = new AbortController();
    const surahTransKey = `${surah.number}_${selectedTranslation}`;

    const fetchData = async () => {
      const isReciterOnlyUpdate =
        loadedSurahKeyRef.current === surahTransKey && ayahsRef.current.length > 0;

      if (isReciterOnlyUpdate) {
        const cachedMatch = await offlineService.getBestCachedAyahs(surah.number, selectedReciter);
        if (controller.signal.aborted) return;
        const exactCached = cachedMatch?.exactReciterMatch ? cachedMatch.ayahs : null;
        setAyahs(prev =>
          prev.map((a) => {
            const ayahAudio = getAyahAudioUrl(selectedReciter, surah.number, a.numberInSurah, a.number);
            const cached = Array.isArray(exactCached) ? exactCached.find(ca => ca && ca.number === a?.number) : undefined;
            return {
              ...a,
              audio: cached?.audio || ayahAudio,
              audioBlob: cached?.audioBlob ? cached.audioBlob : undefined
            };
          })
        );
        return;
      }

      setIsLoading(true);
      const isOfflineMode = localStorage.getItem('offline-mode') === 'true';
      const isDeviceOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const cachedMatch = await offlineService.getBestCachedAyahs(surah.number, selectedReciter);
      const cachedAyahs = cachedMatch?.ayahs || null;
      const exactCached = cachedMatch?.exactReciterMatch ? cachedMatch.ayahs : null;

      // Always serve downloaded surahs directly from local storage with zero internet required!
      if (cachedAyahs && cachedAyahs.length > 0) {
        const translationMatches = !cachedMatch?.translationId || cachedMatch.translationId === selectedTranslation;
        const readyOffline =
          isOfflineMode ||
          isDeviceOffline ||
          (cachedMatch?.exactReciterMatch && cachedMatch?.hasAllAudio && translationMatches);

        setAyahs(cachedAyahs);
        loadedSurahKeyRef.current = surahTransKey;
        setIsLoading(false);
        if (readyOffline) {
          return;
        }
      }

      if (isDeviceOffline && !cachedAyahs) {
        if (!controller.signal.aborted) setIsLoading(false);
        return;
      }

      try {
        // Fetch Authentic Arabic text (Uthmani)
        const resArabic = await fetch(`/api/proxy/alquran/surah/${surah.number}/quran-uthmani`, { signal: controller.signal });
        const dataArabic = await resArabic.json();
        
        // Fetch translation
        const resTrans = await fetch(`/api/proxy/alquran/surah/${surah.number}/${selectedTranslation}`, { signal: controller.signal });
        const dataTrans = await resTrans.json();

        if (dataArabic?.data?.ayahs && Array.isArray(dataArabic.data.ayahs) && dataTrans?.data) {
          const combined = dataArabic.data.ayahs.map((a: any, idx: number) => {
            const ayahAudio = getAyahAudioUrl(selectedReciter, surah.number, a.numberInSurah, a.number);
            const cached = Array.isArray(exactCached) ? exactCached.find(ca => ca && ca.number === a?.number) : undefined;
            return {
              ...a,
              audio: cached?.audio || ayahAudio,
              translation: dataTrans.data?.ayahs?.[idx]?.text || "",
              audioBlob: (cached && cached.audioBlob) ? cached.audioBlob : undefined
            };
          });
          setAyahs(combined);
          loadedSurahKeyRef.current = surahTransKey;
        }
      } catch (err: any) {
        if (err.name === 'AbortError' || controller.signal.aborted) {
          return;
        }
        console.error("Failed to fetch surah data", err);
        if (cachedAyahs) {
          setAyahs(cachedAyahs);
          loadedSurahKeyRef.current = surahTransKey;
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    };

    fetchData();
    return () => controller.abort();
  }, [surah.number, selectedReciter, selectedTranslation]);

  const [audioState, setAudioState] = useState<QuranAudioState>(QuranAudioService.getState());

  useEffect(() => {
    const unsub = QuranAudioService.subscribe((s) => {
      setAudioState(s);
      if (s.currentTrack && s.currentTrack.surahNumber === surah.number) {
        setPlayingAyah(s.isPlaying ? s.currentTrack.number : null);
      } else if (!s.isPlaying) {
        setPlayingAyah(null);
      }
    });
    return unsub;
  }, [surah.number]);

  const togglePlay = (ayah: any) => {
    if (audioState.isPlaying && audioState.currentTrack?.number === ayah.number) {
      QuranAudioService.pause();
      setPlayingAyah(null);
    } else if (!audioState.isPlaying && audioState.currentTrack?.number === ayah.number) {
      QuranAudioService.resume();
      setPlayingAyah(ayah.number);
    } else {
      playAyah(ayah);
    }
  };

  const playAyah = async (ayah: any) => {
    if (!ayahs || ayahs.length === 0) return;

    const activeReciterObj = resolveReciterInfo(selectedReciter);
    if (isFullSurahReciter(selectedReciter)) {
      const firstAyah = ayahs[0];
      const fullUrl = getFullSurahAudioUrl(selectedReciter, surah.number);
      if (!fullUrl && !firstAyah?.audioBlob) {
        notificationService.notify(
          'Surah Recording Unavailable',
          `${activeReciterObj.name}'s official archive does not include Surah ${surah.englishName}. Try another Surah or switch to a per-verse reciter.`,
          'system'
        );
        return;
      }

      const fullTrack: QuranTrack = {
        number: firstAyah.number,
        numberInSurah: 1,
        surahNumber: surah.number,
        surahName: surah.name,
        surahEnglishName: surah.englishName,
        textArabic: firstAyah.text,
        textTranslation: firstAyah.translation,
        audioUrl: firstAyah.audioBlob ? URL.createObjectURL(firstAyah.audioBlob) : getAudioStreamUrl(fullUrl),
        fallbackUrls: firstAyah.audioBlob ? undefined : (fullUrl ? [fullUrl] : undefined),
        isFullSurahStream: true
      };

      QuranAudioService.setPlaylist([fullTrack], surah, selectedReciter, 0, true);
      setPlayingAyah(firstAyah.number);
      handleRead(ayah.number);
      return;
    }

    const tracks: QuranTrack[] = ayahs.map(a => ({
      number: a.number,
      numberInSurah: a.numberInSurah,
      surahNumber: surah.number,
      surahName: surah.name,
      surahEnglishName: surah.englishName,
      textArabic: a.text,
      textTranslation: a.translation,
      audioUrl: a.audioBlob ? URL.createObjectURL(a.audioBlob) : getAudioStreamUrl(a.audio),
      fallbackUrls: a.audioBlob ? undefined : getAyahAudioFallbackUrls(selectedReciter, surah.number, a.numberInSurah, a.number),
      isFullSurahStream: false
    }));

    const startIndex = ayahs.findIndex(a => a.number === ayah.number);
    QuranAudioService.setPlaylist(
      tracks,
      surah,
      selectedReciter,
      Math.max(0, startIndex),
      true
    );

    setPlayingAyah(ayah.number);
    handleRead(ayah.number);
  };

  /**
   * Starts or toggles audio for the currently opened Surah immediately (works even while ayahs are loading).
   */
  const handleToggleThisSurahPlayback = () => {
    const isPlayingThisSurah = audioState.currentTrack?.surahNumber === surah.number;
    if (isPlayingThisSurah && audioState.currentTrack) {
      QuranAudioService.togglePlay();
      return;
    }
    if (ayahs.length > 0) {
      const target = playingAyah ? ayahs.find(a => a.number === playingAyah) || ayahs[0] : ayahs[0];
      if (target) {
        void playAyah(target);
        return;
      }
    }
    const started = QuranAudioService.playSurah(surah, selectedReciter, 1, true);
    if (!started) {
      const activeReciterObj = resolveReciterInfo(selectedReciter);
      notificationService.notify(
        'Surah Recording Unavailable',
        `${activeReciterObj.name}'s official archive does not include Surah ${surah.englishName}. Try another Surah or switch to a 114-Surah reciter.`,
        'system'
      );
    }
  };

  const formatAudioTime = (secs: number) => {
    if (!secs || !Number.isFinite(secs)) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const handleCyclePlaybackSpeed = () => {
    const speeds = [1.0, 1.25, 1.5, 0.75];
    const curIdx = speeds.indexOf(audioState.playbackRate || 1.0);
    const nextSpeed = speeds[(curIdx + 1) % speeds.length];
    QuranAudioService.setPlaybackRate(nextSpeed);
  };

  const handleCycleRepeatMode = () => {
    const modes: Array<'none' | 'ayah' | 'surah'> = ['none', 'ayah', 'surah'];
    const idx = modes.indexOf(audioState.repeatMode || 'none');
    const nextMode = modes[(idx + 1) % modes.length];
    QuranAudioService.setRepeatMode(nextMode);
  };

  const prevSurahObj = surah.number > 1 ? SURAH_LIST.find(s => s.number === surah.number - 1) || null : null;
  const nextSurahObj = surah.number < 114 ? SURAH_LIST.find(s => s.number === surah.number + 1) || null : null;

  const renderInSurahAudioBar = () => {
    const isPlayingThisSurah = audioState.currentTrack?.surahNumber === surah.number;
    const isPlayingOtherSurah = Boolean(audioState.currentTrack && !isPlayingThisSurah);
    const activeReciterObj = RECITERS.find(r => r.id === selectedReciter) || RECITERS[0];
    const activeReciterShort = activeReciterObj.name.split(' ').slice(-1)[0];
    const progressPct = audioState.currentTrack
      ? Math.max(0, Math.min(100, (audioState.progress || 0) * 100))
      : 0;
    const trackLabel = isPlayingThisSurah && audioState.currentTrack
      ? (audioState.currentTrack.isFullSurahStream
          ? `Surah ${surah.number} · Full Surah`
          : `Surah ${surah.number} · Ayah ${audioState.currentTrack.numberInSurah}/${surah.numberOfAyahs}`)
      : isPlayingOtherSurah && audioState.currentTrack
        ? `Playing S${audioState.currentTrack.surahNumber}${audioState.currentTrack.isFullSurahStream ? ' · Full' : `:${audioState.currentTrack.numberInSurah}`}`
        : `Surah ${surah.number} · ${isFullSurahReciter(selectedReciter) ? 'Full Surah' : `Ayah 1/${surah.numberOfAyahs}`}`;

    const filteredBottomReciters = RECITERS.filter(
      r =>
        !playerReciterSearch ||
        r.name.toLowerCase().includes(playerReciterSearch.toLowerCase()) ||
        r.sub.toLowerCase().includes(playerReciterSearch.toLowerCase())
    );

    const barNode = isPlayerMinimized ? (
      <div data-keep-dark className="fixed bottom-[72px] lg:bottom-3 right-3 sm:right-5 z-[85] pointer-events-auto">
        <div className="flex items-center gap-1.5 bg-[#090d16]/95 border border-brand-primary/40 rounded-full pl-1.5 pr-2 py-1 shadow-2xl backdrop-blur-xl text-white">
          <button
            type="button"
            onClick={handleToggleThisSurahPlayback}
            className="w-8 h-8 bg-brand-primary text-brand-depth rounded-full flex items-center justify-center cursor-pointer shrink-0 shadow-sm"
            title={audioState.isPlaying && isPlayingThisSurah ? 'Pause' : `Play Surah ${surah.englishName}`}
          >
            {audioState.isLoading && isPlayingThisSurah ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (audioState.isPlaying && isPlayingThisSurah) ? (
              <Pause fill="currentColor" size={14} />
            ) : (
              <Play fill="currentColor" size={14} className="ml-0.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setIsPlayerMinimized(false)}
            className="flex items-center gap-1.5 px-1.5 py-0.5 text-[11px] font-bold text-white cursor-pointer"
            title="Expand player"
          >
            <span className="tabular-nums">{trackLabel}</span>
            <span className="text-slate-400">·</span>
            <span className="text-brand-primary max-w-[72px] truncate">{activeReciterShort}</span>
            <ChevronUp size={13} className="text-slate-400" />
          </button>
        </div>
      </div>
    ) : (
      <div data-keep-dark className="fixed bottom-[72px] lg:bottom-3 left-1/2 -translate-x-1/2 z-[85] w-[94%] max-w-lg pointer-events-auto">
        {/* Inline Upward Reciter Switcher Popover */}
        <AnimatePresence>
          {showPlayerReciters && (
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              className="mb-2 rounded-2xl bg-[#0b1322]/98 border border-white/15 shadow-2xl backdrop-blur-2xl overflow-hidden text-white"
            >
              <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-brand-primary">
                  Select Reciter
                </span>
                <button
                  type="button"
                  onClick={() => setShowPlayerReciters(false)}
                  className="text-slate-400 hover:text-white cursor-pointer p-1"
                >
                  <X size={13} />
                </button>
              </div>
              <div className="p-2 border-b border-white/5">
                <div className="flex items-center gap-2 bg-black/40 border border-white/10 rounded-lg px-2.5 py-1.5">
                  <Search size={12} className="text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={playerReciterSearch}
                    onChange={(e) => setPlayerReciterSearch(e.target.value)}
                    placeholder="Search reciter (Alafasy, Sudais, Noreen)..."
                    className="w-full bg-transparent text-xs text-white placeholder:text-slate-500 outline-none"
                    autoFocus
                  />
                  {playerReciterSearch && (
                    <button
                      type="button"
                      onClick={() => setPlayerReciterSearch('')}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>
              <div className="max-h-52 overflow-y-auto no-scrollbar p-1.5 space-y-0.5">
                {filteredBottomReciters.map((r) => {
                  const active = selectedReciter === r.id;
                  const unavailableForSurah =
                    Boolean(r.fullSurahServer && !r.everyAyahFolder) && !isSurahAvailableForReciter(r.id, surah.number);
                  return (
                    <button
                      type="button"
                      key={r.id}
                      onClick={() => {
                        onReciterChange(r.id);
                        setShowPlayerReciters(false);
                        setPlayerReciterSearch('');
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-brand-primary/20 text-brand-primary'
                          : 'hover:bg-white/5 text-slate-200'
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <p className="text-xs font-bold truncate flex items-center gap-1.5">
                          <span>{r.name}</span>
                          {r.fullSurahServer && !r.everyAyahFolder && (
                            <span className="px-1.5 py-0.5 rounded text-[8px] font-black bg-amber-400/20 text-amber-300 border border-amber-400/30 uppercase tracking-wider shrink-0">
                              Full Surah
                            </span>
                          )}
                        </p>
                        <p className="text-[10px] text-slate-400 truncate">
                          {unavailableForSurah ? `Surah ${surah.number} not in archive` : r.sub}
                        </p>
                      </div>
                      {active && <Check size={14} className="shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <motion.div
          initial={{ y: 30, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="bg-[#090d16]/95 border border-brand-primary/35 rounded-2xl shadow-2xl backdrop-blur-2xl overflow-hidden text-white"
        >
          {/* Interactive Progress Scrub Bar */}
          <div
            onClick={(e) => {
              if (!audioState.currentTrack) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              QuranAudioService.seekProgress(frac);
            }}
            className="relative h-2 w-full bg-white/10 cursor-pointer"
            title="Tap or click to seek"
          >
            <div
              className="h-full bg-gradient-to-r from-amber-400 via-brand-primary to-emerald-400 transition-[width] duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {/* Main Compact Row */}
          <div className="px-3 py-2 flex items-center justify-between gap-2">
            {/* Status + Reciter Trigger */}
            <button
              type="button"
              onClick={() => setShowPlayerReciters(prev => !prev)}
              className="min-w-0 flex-1 flex items-center gap-2 text-left hover:bg-white/5 rounded-lg px-1.5 py-1 transition-colors cursor-pointer"
              title="Switch Reciter"
            >
              <Volume2 size={15} className={`shrink-0 ${audioState.isPlaying ? 'text-brand-primary' : 'text-slate-400'}`} />
              <div className="min-w-0 leading-tight">
                <div className="flex items-center gap-1.5">
                  <p className="text-[11px] font-bold text-white truncate tabular-nums">
                    {trackLabel}
                  </p>
                  {audioState.currentTrack && audioState.duration > 0 && (
                    <span className="text-[9px] text-slate-400 font-mono tabular-nums shrink-0 hidden sm:inline">
                      {formatAudioTime(audioState.currentTime)} / {formatAudioTime(audioState.duration)}
                    </span>
                  )}
                </div>
                <p className="text-[10px] text-brand-primary/95 font-semibold truncate">
                  {activeReciterObj.name}
                </p>
              </div>
            </button>

            {/* Primary Transport Controls */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (audioState.currentTrack && isPlayingThisSurah) {
                    QuranAudioService.playPrevious();
                  } else if (prevSurahObj && onSelectSurah) {
                    onSelectSurah(prevSurahObj);
                    QuranAudioService.playSurah(prevSurahObj, selectedReciter, 1, true);
                  } else {
                    handleToggleThisSurahPlayback();
                  }
                }}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                title="Previous Ayah / Surah"
              >
                <SkipBack size={15} fill="currentColor" />
              </button>

              <button
                type="button"
                onClick={handleToggleThisSurahPlayback}
                className="w-9 h-9 bg-brand-primary text-brand-depth rounded-full flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow-md shadow-brand-primary/30 cursor-pointer"
                title={audioState.isPlaying && isPlayingThisSurah ? 'Pause' : `Play Surah ${surah.englishName}`}
              >
                {audioState.isLoading && isPlayingThisSurah ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (audioState.isPlaying && isPlayingThisSurah) ? (
                  <Pause fill="currentColor" size={16} />
                ) : (
                  <Play fill="currentColor" size={16} className="ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (audioState.currentTrack && isPlayingThisSurah) {
                    QuranAudioService.playNext();
                  } else if (nextSurahObj && onSelectSurah) {
                    onSelectSurah(nextSurahObj);
                    QuranAudioService.playSurah(nextSurahObj, selectedReciter, 1, true);
                  } else {
                    handleToggleThisSurahPlayback();
                  }
                }}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                title="Next Ayah / Surah"
              >
                <SkipForward size={15} fill="currentColor" />
              </button>
            </div>

            {/* Utility Controls */}
            <div className="flex items-center gap-0.5 shrink-0 border-l border-white/10 pl-1.5">
              <button
                type="button"
                onClick={handleCyclePlaybackSpeed}
                className="px-1.5 py-1 rounded-md bg-white/5 hover:bg-white/10 text-[10px] font-mono text-slate-200 border border-white/10 transition-colors cursor-pointer tabular-nums"
                title="Playback Speed"
              >
                {audioState.playbackRate || 1}x
              </button>

              <button
                type="button"
                onClick={handleCycleRepeatMode}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  audioState.repeatMode !== 'none'
                    ? 'bg-brand-primary/20 text-brand-primary'
                    : 'text-slate-400 hover:text-white hover:bg-white/5'
                }`}
                title={
                  audioState.repeatMode === 'ayah'
                    ? 'Repeat Ayah: On'
                    : audioState.repeatMode === 'surah'
                      ? 'Repeat Surah: On'
                      : 'Repeat: Off'
                }
              >
                {audioState.repeatMode === 'ayah' ? <Repeat1 size={14} /> : <Repeat size={14} />}
              </button>

              <button
                type="button"
                onClick={() => {
                  const targetId = (isPlayingThisSurah && audioState.currentTrack?.number) || playingAyah || ayahs[0]?.number;
                  if (targetId) {
                    document.getElementById(`ayah-${targetId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-brand-primary hover:bg-white/5 transition-colors cursor-pointer hidden sm:flex"
                title="Scroll to Active Ayah"
              >
                <Crosshair size={14} />
              </button>

              <button
                type="button"
                onClick={() => setIsPlayerMinimized(true)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
                title="Minimize Player"
              >
                <ChevronDown size={14} />
              </button>

              {audioState.currentTrack && (
                <button
                  type="button"
                  onClick={() => {
                    setShowPlayerReciters(false);
                    QuranAudioService.stop();
                  }}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-white/5 transition-colors cursor-pointer"
                  title="Stop Audio"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          {/* Optional Sync Notice if another Surah is currently playing */}
          {isPlayingOtherSurah && audioState.currentTrack && (
            <div className="px-3 py-1.5 bg-brand-primary/10 border-t border-white/10 flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-200 truncate">
                Currently playing <strong className="text-brand-primary">Surah {audioState.currentTrack.surahEnglishName || audioState.currentTrack.surahNumber}</strong>
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleThisSurahPlayback}
                  className="px-2 py-0.5 rounded-md bg-brand-primary text-brand-depth font-bold text-[10px] cursor-pointer"
                >
                  Play {surah.englishName}
                </button>
                {onSelectSurah && (
                  <button
                    type="button"
                    onClick={() => {
                      const playingS = SURAH_LIST.find(s => s.number === audioState.currentTrack?.surahNumber);
                      if (playingS) onSelectSurah(playingS);
                    }}
                    className="text-brand-primary hover:underline font-bold text-[10px] cursor-pointer"
                  >
                    Open
                  </button>
                )}
              </div>
            </div>
          )}
        </motion.div>
      </div>
    );

    if (typeof document !== 'undefined' && document.body) {
      return createPortal(barNode, document.body);
    }
    return barNode;
  };

  const [isDownloadingAll, setIsDownloadingAll] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);

  const isCurrentSurahDownloaded =
    ayahs.length > 0 &&
    (isFullSurahReciter(selectedReciter)
      ? Boolean(ayahs[0]?.audioBlob)
      : ayahs.every((a) => Boolean(a?.audioBlob)));

  const downloadFullSurah = async () => {
    if (isDownloadingAll) return;
    const activeReciterObj = resolveReciterInfo(selectedReciter);

    if (isFullSurahReciter(selectedReciter)) {
      const fullUrl = getFullSurahAudioUrl(selectedReciter, surah.number);
      if (!fullUrl) {
        notificationService.notify(
          'Surah Recording Unavailable',
          `${activeReciterObj.name}'s official archive does not include Surah ${surah.englishName}.`,
          'system'
        );
        return;
      }
      setIsDownloadingAll(true);
      setDownloadProgress(15);
      try {
        const res = await fetch(getAudioStreamUrl(fullUrl));
        if (!res.ok) throw new Error('Download failed');
        const blob = await res.blob();
        const updatedAyahs = ayahs.map((a, idx) =>
          idx === 0 ? { ...a, audio: fullUrl, audioBlob: blob } : { ...a, audio: fullUrl }
        );
        setAyahs(updatedAyahs);
        await offlineService.saveAyahs(surah.number, updatedAyahs, selectedReciter, selectedTranslation);
        setDownloadProgress(100);
        notificationService.notify('Surah Downloaded', `${surah.englishName} (${activeReciterObj.name}) is saved on your device and plays without internet.`, 'system');
      } catch (error) {
        console.error('Full surah download failed', error);
        notificationService.notify('Download Failed', 'Could not download full surah audio right now.', 'system');
      } finally {
        setIsDownloadingAll(false);
      }
      return;
    }

    setIsDownloadingAll(true);
    setDownloadProgress(0);

    try {
      const updatedAyahs = [...ayahs];
      let downloadedAudioCount = 0;
      for (let i = 0; i < updatedAyahs.length; i++) {
        const ayah = updatedAyahs[i];
        if (ayah.audioBlob) {
          downloadedAudioCount++;
        } else {
          const candidates = Array.from(new Set([
            ...(ayah.audio ? [ayah.audio] : []),
            ...getAyahAudioFallbackUrls(selectedReciter, surah.number, ayah.numberInSurah, ayah.number)
          ]));
          for (const candidate of candidates) {
            try {
              const streamUrl = getAudioStreamUrl(candidate);
              const res = await fetch(streamUrl);
              if (res.ok) {
                const blob = await res.blob();
                updatedAyahs[i] = {
                  ...ayah,
                  audio: candidate,
                  audioBlob: blob
                };
                downloadedAudioCount++;
                break;
              }
            } catch {}
          }
        }
        setDownloadProgress(Math.round(((i + 1) / updatedAyahs.length) * 100));
      }

      if (downloadedAudioCount === 0 && updatedAyahs.length > 0) {
        notificationService.notify('Download Failed', 'Could not save audio right now. Check your connection and try again.', 'system');
        return;
      }

      setAyahs(updatedAyahs);
      await offlineService.saveAyahs(surah.number, updatedAyahs, selectedReciter, selectedTranslation);
      if (downloadedAudioCount === updatedAyahs.length) {
        notificationService.notify('Surah Downloaded', `${surah.englishName} is saved on your device and works with no internet.`, 'system');
      } else {
        notificationService.notify('Partially Downloaded', `${downloadedAudioCount}/${updatedAyahs.length} verses of ${surah.englishName} saved offline.`, 'system');
      }
    } catch (error) {
      console.error("Download failed", error);
      notificationService.notify('Download Failed', 'Could not save this surah offline right now.', 'system');
    } finally {
      setIsDownloadingAll(false);
    }
  };

  const downloadSingleAyah = async (ayah: any) => {
    if (downloadingAyah || ayah.audioBlob) return;
    setDownloadingAyah(ayah.number);
    setDownloadingAyahProgress(0);

    try {
      const streamUrl = getAudioStreamUrl(ayah.audio);
      if (!streamUrl) throw new Error("No audio URL found for this verse.");

      const res = await fetch(streamUrl);
      if (!res.ok) throw new Error("Audio download failed");
      
      const contentLength = res.headers.get('content-length');
      const total = contentLength ? parseInt(contentLength, 10) : 0;
      let loaded = 0;

      const reader = res.body?.getReader();
      if (!reader) {
        const blob = await res.blob();
        const updatedAyahs = ayahs.map(a => 
          a.number === ayah.number ? { ...a, audioBlob: blob } : a
        );
        setAyahs(updatedAyahs);
        await offlineService.saveAyahs(surah.number, updatedAyahs, selectedReciter);
        notificationService.notify('Ayah Synchronized', `Ayah ${ayah.numberInSurah} is now available offline.`, 'system');
        return;
      }

      const chunks: Uint8Array[] = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.length;
          if (total > 0) {
            setDownloadingAyahProgress(Math.round((loaded / total) * 100));
          }
        }
      }

      const blob = new Blob(chunks, { type: res.headers.get('content-type') || 'audio/mpeg' });
      
      const updatedAyahs = ayahs.map(a => 
        a.number === ayah.number ? { ...a, audioBlob: blob } : a
      );
      
      setAyahs(updatedAyahs);
      await offlineService.saveAyahs(surah.number, updatedAyahs, selectedReciter);
      notificationService.notify('Ayah Synchronized', `Ayah ${ayah.numberInSurah} is now available offline.`, 'system');
      console.log(`Saved Ayah ${ayah.number} offline.`);
    } catch (error) {
      console.error("Failed to download individual ayah", error);
      notificationService.notify('Offline Save Failed', 'Could not store this verse offline. Please try again.', 'system');
    } finally {
      setDownloadingAyah(null);
      setDownloadingAyahProgress(0);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-12 pb-32 animate-pulse">
        {/* Skeleton Header */}
        <div className="py-3 flex items-center justify-between relative z-40">
          <div className="flex items-center gap-6">
            <div className="w-12 h-12 bg-white/5 rounded-2xl" />
            <div className="space-y-2">
              <div className="w-32 h-6 bg-white/5 rounded-lg" />
              <div className="w-24 h-3 bg-white/5 rounded-lg" />
            </div>
          </div>
          <div className="w-24 h-10 bg-white/5 rounded-xl hidden sm:block" />
        </div>

        {/* Skeleton Bismillah */}
        <div className="flex flex-col items-center py-10 md:py-16 gap-6">
          <div className="w-48 h-4 bg-white/5 rounded-full" />
          <div className="w-64 h-12 bg-white/5 rounded-2xl" />
        </div>

        {/* Skeleton Verses */}
        <div className="space-y-24">
          {[1, 2, 3].map((i) => (
            <div key={i} className="space-y-8">
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-full bg-white/5" />
                <div className="h-[1px] flex-1 bg-white/5" />
                <div className="flex gap-2">
                   {[1,2,3].map(j => <div key={j} className="w-8 h-8 rounded-full bg-white/5" />)}
                </div>
              </div>
              <div className="space-y-4 flex flex-col items-center">
                <div className="w-3/4 h-16 bg-white/5 rounded-2xl" />
                <div className="w-1/2 h-4 bg-white/5 rounded-full mt-8" />
                <div className="w-1/3 h-4 bg-white/5 rounded-full" />
              </div>
            </div>
          ))}
        </div>
        {renderInSurahAudioBar()}
      </div>
    );
  }

  return (
    <div className="space-y-10 pb-32">
      {/* Surah Header (Unboxed, directly over sanctuary canvas) */}
      <div className="py-2 pb-4 flex items-center justify-between relative z-40">
        <div className="flex items-center gap-3 md:gap-5">
          <button onClick={onBack} className="w-10 h-10 md:w-11 md:h-11 rounded-full flex items-center justify-center text-brand-primary hover:bg-white/5 transition-all cursor-pointer">
            <ChevronLeft className="w-5 h-5 md:w-6 md:h-6" />
          </button>
          <div>
            <h2 className="text-lg md:text-2xl font-bold text-white tracking-tight drop-shadow-sm">{surah.englishName}</h2>
            <div className="flex items-center flex-wrap gap-2">
               <span className="text-[11px] sm:text-xs text-brand-primary font-bold uppercase tracking-wider">{surah.revelationType} • {surah.numberOfAyahs} Ayahs</span>
               <span className="text-white/25">·</span>
               <span className="text-[11px] sm:text-xs text-emerald-400 font-bold uppercase tracking-wider tabular-nums">
                 {scrollPercentage}% Read
               </span>
               <span className="text-white/25">·</span>
               <button 
                 onClick={downloadFullSurah}
                 disabled={isDownloadingAll}
                 className={`min-h-[32px] py-1 text-[11px] sm:text-xs font-bold uppercase tracking-wider flex items-center gap-1 transition-colors cursor-pointer ${isDownloadingAll || isCurrentSurahDownloaded ? 'text-emerald-400' : 'text-slate-200 hover:text-brand-primary'}`}
               >
                 {isDownloadingAll ? (
                   <>
                     <Loader2 size={12} className="animate-spin" /> {downloadProgress}%
                   </>
                 ) : isCurrentSurahDownloaded ? (
                   <>
                     <Check size={12} /> Saved Offline
                   </>
                 ) : (
                   <>
                     <ArrowRight size={12} className="rotate-90" /> Download
                   </>
                 )}
               </button>
               <div className="w-1 h-1 bg-slate-600 rounded-full" />
               <button 
                 onClick={() => setShowReciters(!showReciters)}
                 className="min-h-[32px] py-1 text-[11px] sm:text-xs text-slate-200 hover:text-brand-primary font-bold uppercase tracking-wider flex items-center gap-1 transition-colors"
               >
                 <Volume2 className="w-3.5 h-3.5" /> {RECITERS.find(r => r.id === selectedReciter)?.name.split(' ').pop()}
               </button>
               <div className="w-1 h-1 bg-slate-600 rounded-full" />
               <button 
                 onClick={() => setShowTranslations(!showTranslations)}
                 className="min-h-[32px] py-1 text-[11px] sm:text-xs text-slate-200 hover:text-brand-primary font-bold uppercase tracking-wider flex items-center gap-1 transition-colors"
               >
                 <Languages className="w-3.5 h-3.5" /> {TRANSLATIONS.find(t => t.id === selectedTranslation)?.name}
               </button>
               {isCurrentSurahDownloaded && (
                 <>
                   <div className="w-1 h-1 bg-slate-600 rounded-full" />
                   <div className="flex items-center gap-1 text-[11px] sm:text-xs text-emerald-400 font-bold uppercase tracking-wider">
                     <Check size={12} /> No Internet Needed
                   </div>
                 </>
               )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-4 shrink-0">
          {/* Instant Play/Pause Surah Button right in Header */}
          <button
            type="button"
            onClick={handleToggleThisSurahPlayback}
            className="min-h-[40px] px-3.5 sm:px-4 py-2 rounded-full bg-brand-primary text-brand-depth font-bold text-xs flex items-center gap-2 shadow-md shadow-brand-primary/25 hover:opacity-95 active:scale-95 transition-all cursor-pointer shrink-0"
            title={
              audioState.isPlaying && audioState.currentTrack?.surahNumber === surah.number
                ? `Pause Surah ${surah.englishName}`
                : `Play Surah ${surah.englishName}`
            }
          >
            {audioState.isLoading && audioState.currentTrack?.surahNumber === surah.number ? (
              <Loader2 size={14} className="animate-spin" />
            ) : audioState.isPlaying && audioState.currentTrack?.surahNumber === surah.number ? (
              <Pause size={14} fill="currentColor" />
            ) : (
              <Play size={14} fill="currentColor" className="ml-0.5" />
            )}
            <span className="hidden xs:inline sm:inline">
              {audioState.isPlaying && audioState.currentTrack?.surahNumber === surah.number ? 'Pause' : 'Listen'}
            </span>
          </button>

          {onSelectSurah && (
            <div className="hidden md:flex items-center gap-1">
              <button
                type="button"
                disabled={!prevSurahObj}
                onClick={() => prevSurahObj && onSelectSurah(prevSurahObj)}
                className="w-9 h-9 rounded-full border border-white/15 flex items-center justify-center text-slate-300 hover:text-brand-primary hover:border-brand-primary/40 disabled:opacity-30 transition-colors cursor-pointer"
                title={prevSurahObj ? `Previous: Surah ${prevSurahObj.englishName}` : 'First Surah'}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                disabled={!nextSurahObj}
                onClick={() => nextSurahObj && onSelectSurah(nextSurahObj)}
                className="w-9 h-9 rounded-full border border-white/15 flex items-center justify-center text-slate-300 hover:text-brand-primary hover:border-brand-primary/40 disabled:opacity-30 transition-colors cursor-pointer"
                title={nextSurahObj ? `Next: Surah ${nextSurahObj.englishName}` : 'Last Surah'}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}

          <div className="text-right hidden sm:block">
            <p className="arabic-text text-3xl md:text-4xl font-bold text-brand-primary leading-tight drop-shadow-[0_0_15px_rgba(212,175,55,0.3)]">{surah.name}</p>
          </div>
        </div>

        {/* Global Download Progress Bar */}
        {isDownloadingAll && (
          <div className="absolute bottom-0 left-0 w-full h-[2px] bg-brand-primary/10 overflow-hidden">
            <motion.div 
              initial={{ width: 0 }}
              animate={{ width: `${downloadProgress}%` }}
              className="h-full bg-brand-primary shadow-[0_0_10px_rgba(168,85,247,0.5)]"
            />
          </div>
        )}

        {/* Scroll Progress Bar */}
        {!isDownloadingAll && (
          <div className="absolute bottom-0 left-0 w-full h-[2px] bg-white/5 overflow-hidden">
            <motion.div 
              initial={{ width: 0 }}
              animate={{ width: `${scrollPercentage}%` }}
              className="h-full bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.5)]"
              transition={{ ease: "easeOut", duration: 0.1 }}
            />
          </div>
        )}

        {/* Reciter Dropdown */}
        <AnimatePresence>
          {showReciters && (
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.95 }}
              className="absolute top-full mt-4 right-0 w-[calc(100vw-2rem)] max-w-xs sm:w-80 bg-brand-sidebar border border-brand-border rounded-2xl p-2 shadow-2xl z-50"
            >
              <div className="p-3 border-b border-white/5 flex items-center justify-between">
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Select Reciter</p>
                <button onClick={() => setShowReciters(false)}><X size={14} className="text-slate-500 hover:text-white" /></button>
              </div>
              <div className="p-2 border-b border-white/5">
                <div className="flex items-center gap-2 bg-black/40 border border-white/10 rounded-xl px-2.5 py-1.5">
                  <Search size={13} className="text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={reciterSearch}
                    onChange={(e) => setReciterSearch(e.target.value)}
                    placeholder="Search reciters (e.g. Islam Sobhi, Noreen)..."
                    className="w-full bg-transparent text-xs text-white placeholder:text-slate-500 outline-none"
                    autoFocus
                  />
                  {reciterSearch && (
                    <button onClick={() => setReciterSearch('')} className="text-slate-400 hover:text-white">
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>
              <div className="py-2 max-h-64 overflow-y-auto no-scrollbar space-y-1">
                {RECITERS.filter(r => 
                  !reciterSearch ||
                  r.name.toLowerCase().includes(reciterSearch.toLowerCase()) ||
                  r.sub.toLowerCase().includes(reciterSearch.toLowerCase())
                ).map(r => (
                  <button
                    key={r.id}
                    onClick={() => {
                      onReciterChange(r.id);
                      setShowReciters(false);
                    }}
                    className={`w-full flex items-center justify-between p-3 rounded-xl transition-all cursor-pointer ${selectedReciter === r.id ? 'bg-brand-primary/10 text-brand-primary' : 'hover:bg-white/5 text-slate-400'}`}
                  >
                    <div className="text-left min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-bold truncate">{r.name}</p>
                        {r.fullSurahServer && !r.everyAyahFolder && (
                          <span className="px-1.5 py-0.5 rounded text-[8px] font-black bg-amber-400/20 text-amber-400 border border-amber-400/30 uppercase tracking-wider shrink-0">Full Surah</span>
                        )}
                      </div>
                      <p className="text-[9px] uppercase tracking-tighter opacity-60 truncate">{r.sub}</p>
                    </div>
                    {selectedReciter === r.id && <Check size={16} className="shrink-0" />}
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Translation Dropdown */}
        <AnimatePresence>
          {showTranslations && (
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.95 }}
              className="absolute top-full mt-4 right-0 w-[calc(100vw-2rem)] max-w-xs sm:w-72 bg-brand-sidebar border border-brand-border rounded-2xl p-2 shadow-2xl z-50"
            >
              <div className="p-4 border-b border-white/5 flex items-center justify-between">
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Select Translation</p>
                <button onClick={() => setShowTranslations(false)}><X size={14} className="text-slate-500" /></button>
              </div>
              <div className="py-2 max-h-80 overflow-y-auto no-scrollbar">
                {TRANSLATIONS.map(t => (
                  <button
                    key={t.id}
                    onClick={() => {
                      setSelectedTranslation(t.id);
                      setShowTranslations(false);
                    }}
                    className={`w-full flex items-center justify-between p-3 rounded-xl transition-all ${selectedTranslation === t.id ? 'bg-brand-primary/10 text-brand-primary' : 'hover:bg-white/5 text-slate-400'}`}
                  >
                    <div className="text-left">
                      <p className="text-sm font-bold">{t.name}</p>
                      <p className="text-[9px] uppercase tracking-tighter opacity-60">Language: {t.lang.toUpperCase()}</p>
                    </div>
                    {selectedTranslation === t.id && <Check size={16} />}
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Bismillah */}
      {surah.number !== 1 && surah.number !== 9 && (
        <div className="flex flex-col items-center py-10 md:py-16 gap-3 md:gap-4">
          <div className="text-brand-primary/40 text-base md:text-xl font-serif italic mb-2 tracking-widest text-center">Bismillahir Rahmanir Raheem</div>
          <p className="arabic-text text-4xl md:text-5xl text-brand-primary/90 tracking-wide drop-shadow-[0_0_20px_rgba(212,175,55,0.2)] text-center px-4">
            بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
          </p>
        </div>
      )}

      {/* Verses */}
      <div className="divide-y divide-white/[0.07]">
        {ayahs.map((ayah) => (
          <div
            key={ayah.number}
            id={`ayah-${ayah.number}`}
            className="group relative py-8 sm:py-10 px-1 sm:px-2 transition-colors duration-200"
          >
            {/* Verse Number & Actions */}
            <div className="flex items-center gap-3 md:gap-4 mb-6 md:mb-8 relative z-10">
               <div className={`w-8 h-8 md:w-10 md:h-10 border rounded-full flex items-center justify-center text-[10px] md:text-xs font-bold font-mono tabular-nums transition-colors ${playingAyah === ayah.number ? 'bg-brand-primary border-brand-primary text-brand-depth' : 'border-brand-primary/30 text-brand-primary'}`}>
                  {ayah.numberInSurah}
               </div>
               <div className="h-[1px] flex-1 bg-gradient-to-r from-brand-primary/20 to-transparent" />
               <div className="flex items-center gap-1 md:gap-3">
                  <button 
                    onClick={() => togglePlay(ayah)}
                    className={`p-2 transition-all relative ${playingAyah === ayah.number ? 'text-brand-primary scale-110' : 'text-slate-500 hover:text-brand-primary'}`}
                  >
                    {isAudioLoading === ayah.number ? (
                      <div className="relative">
                        <Loader2 size={16} className="animate-spin text-brand-primary" />
                        <span className="absolute -top-4 -right-4 text-[7px] font-black">{bufferingProgress}%</span>
                      </div>
                    ) : playingAyah === ayah.number ? (
                      <Pause size={16} fill="currentColor" />
                    ) : (
                      <Play size={16} fill="currentColor" />
                    )}
                  </button>
                  <button 
                    onClick={() => downloadSingleAyah(ayah)}
                    disabled={!!ayah.audioBlob || downloadingAyah === ayah.number}
                    className={`p-2 transition-all relative ${ayah.audioBlob ? 'text-emerald-500' : downloadingAyah === ayah.number ? 'text-brand-primary' : 'text-slate-500 hover:text-brand-primary'}`}
                    title={ayah.audioBlob ? "Saved Offline" : "Download Verse"}
                  >
                    {downloadingAyah === ayah.number ? (
                       <div className="relative flex items-center justify-center w-5 h-5">
                          <svg className="absolute inset-0 w-full h-full -rotate-90">
                            <circle
                              cx="10"
                              cy="10"
                              r="8"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              className="opacity-20"
                            />
                            <motion.circle
                              cx="10"
                              cy="10"
                              r="8"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeDasharray="50.24"
                              initial={{ strokeDashoffset: 50.24 }}
                              animate={{ strokeDashoffset: 50.24 - (50.24 * downloadingAyahProgress) / 100 }}
                              strokeLinecap="round"
                            />
                          </svg>
                          <span className="text-[6px] font-black">{downloadingAyahProgress}%</span>
                       </div>
                    ) : ayah.audioBlob ? (
                       <Check size={16} />
                    ) : (
                       <Download size={16} />
                    )}
                  </button>
                  <button 
                    onClick={() => onToggleBookmark(ayah)}
                    className={`p-2 transition-colors ${isBookmarked(ayah.number) ? 'text-brand-primary' : 'text-slate-500 hover:text-brand-primary'}`}
                    title={isBookmarked(ayah.number) ? "Bookmarked (Permanent)" : "Bookmark Verse"}
                  >
                    <Bookmark size={16} fill={isBookmarked(ayah.number) ? "currentColor" : "none"} />
                  </button>
                  <button 
                    onClick={() => handleToggleReadLater(ayah)}
                    className={`p-2 transition-colors ${isAyahInReadLater(ayah) ? 'text-amber-400' : 'text-slate-500 hover:text-amber-400'}`}
                    title={isAyahInReadLater(ayah) ? "Saved in Read Later Queue (Offline)" : "Add to Read Later Queue"}
                  >
                    <Clock size={16} className={isAyahInReadLater(ayah) ? "fill-amber-400/20" : ""} />
                  </button>
                  <button 
                    onClick={() => setShareAyah({ ...ayah, surahName: surah.englishName })}
                    className="text-slate-500 hover:text-brand-primary p-2 transition-colors hidden xs:block"
                    title="Share Verse"
                  >
                    <Share2 size={16} />
                  </button>
                  <button 
                    onClick={() => setShowTafsir(showTafsir === ayah.number ? null : ayah.number)}
                    className={`p-2 transition-colors ${showTafsir === ayah.number ? 'text-brand-primary bg-brand-primary/10 rounded-full' : 'text-slate-500 hover:text-brand-primary'}`}
                  >
                    <Info size={16} />
                  </button>
               </div>
            </div>

            {/* Arabic Text Display */}
            <div 
              className="mb-8 md:mb-10 text-center cursor-pointer select-none"
              onClick={() => handleRead(ayah.number)}
            >
              <p className={`arabic-text text-3xl sm:text-4xl md:text-6xl leading-[2] md:leading-[1.8] drop-shadow-[0_0_15px_rgba(212,175,55,0.15)] group-hover:drop-shadow-[0_0_20px_rgba(212,175,55,0.25)] transition-all px-2 ${readAyahs.has(ayah.number) ? 'text-brand-primary' : 'text-sky-200 hover:text-brand-primary/80'}`}>
                {ayah.text}
              </p>
            </div>

            {/* Translation Display */}
            <div className="max-w-3xl mx-auto text-center px-4">
              <p className="text-lg md:text-2xl font-light text-slate-300 italic tracking-tight leading-relaxed">
                "{ayah.translation || "Loading translation..."}"
              </p>
            </div>

            {/* Tafsir Editorial Extract */}
            {showTafsir === ayah.number && (
              <motion.div 
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-8 border-t border-brand-primary/20 pt-6 relative"
              >
                <h4 className="text-[10px] uppercase font-bold text-brand-primary tracking-[0.2em] mb-3">Deep Insight • Tafsir Extract</h4>
                <p className="text-slate-300 leading-relaxed text-sm md:text-base font-medium">
                  This realization highlights the depth of the sacred message. In this context, it serves as a divine reassurance for the heart, emphasizing clarity and guidance.
                </p>
                <button className="mt-4 text-brand-primary text-xs font-bold uppercase tracking-widest hover:underline">Read Complete Tafsir →</button>
              </motion.div>
            )}
          </div>
        ))}
      </div>

      <AnimatePresence>
        {shareAyah && (
          <VerseShareModal 
            ayah={shareAyah} 
            onClose={() => setShareAyah(null)} 
          />
        )}
      </AnimatePresence>

      {/* Compact Sleek In-Surah Audio Player Bar (Portaled, Light/Dark-safe, Background-Ready) */}
      {renderInSurahAudioBar()}
    </div>
  );
}

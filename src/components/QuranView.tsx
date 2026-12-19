import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useLocation } from 'react-router-dom';
import { SURAH_LIST, JUZ_LIST, RECITERS } from '../constants';
import { Surah, Ayah, Juz } from '../types';
import { 
  BookOpen, 
  Hash, 
  ArrowRight, 
  Volume2, 
  Check, 
  Crown, 
  ChevronDown, 
  Sparkles, 
  WifiOff, 
  Layers, 
  FileText,
  Compass,
  Search,
  X,
  Filter,
  Mic,
  MicOff,
  Play,
  Pause,
  Loader2
} from 'lucide-react';
import SurahDetail from './SurahDetail';
import JuzDetail from './JuzDetail';
import { offlineService } from '../services/offlineService';
import { QuranAudioService, QuranAudioState } from '../services/quranAudioService';
import { notificationService } from '../services/notificationService';
import { resolveReciterInfo } from '../constants';

interface QuranViewProps {
  selectedSurah: Surah | null;
  onSelectSurah: (surah: Surah | null) => void;
  searchQuery: string;
  bookmarks: Ayah[];
  onToggleBookmark: (ayah: Ayah) => void;
  selectedReciter: number;
  onReciterChange: (id: number) => void;
  addHasanat: (amount: number) => void;
  incrementVerse: () => void;
  language: string;
}

export default function QuranView({ 
  selectedSurah, 
  onSelectSurah, 
  searchQuery, 
  bookmarks, 
  onToggleBookmark,
  selectedReciter,
  onReciterChange,
  addHasanat,
  incrementVerse,
  language,
  isPremium,
  onShowPremium
}: QuranViewProps & { isPremium: boolean; onShowPremium: () => void }) {
  const location = useLocation();
  const [searchTerm, setSearchTerm] = useState(searchQuery || '');
  const [revelationFilter, setRevelationFilter] = useState<'all' | 'Meccan' | 'Medinan'>('all');

  useEffect(() => {
    if (searchQuery !== undefined) {
      setSearchTerm(searchQuery);
    }
  }, [searchQuery]);

  const [viewMode, setViewMode] = useState<'surah' | 'juz'>(() => {
    if (location.state?.juzIndex) return 'juz';
    return 'surah';
  });
  const [showReciterList, setShowReciterList] = useState(false);
  const [reciterSearchTerm, setReciterSearchTerm] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);

  const [selectedJuz, setSelectedJuz] = useState<number | null>(() => {
    return location.state?.juzIndex || null;
  });
  const [downloadedSurahs, setDownloadedSurahs] = useState<Set<number>>(new Set());
  const [audioState, setAudioState] = useState<QuranAudioState>(QuranAudioService.getState());

  useEffect(() => {
    return QuranAudioService.subscribe((s) => setAudioState(s));
  }, []);

  const handlePlayToggleSurah = (e: React.MouseEvent, surah: Surah) => {
    e.stopPropagation();
    const isCurrentSurah = audioState.currentTrack?.surahNumber === surah.number;
    if (isCurrentSurah) {
      QuranAudioService.togglePlay();
      return;
    }
    const started = QuranAudioService.playSurah(surah, selectedReciter, 1, true);
    if (!started) {
      const rec = resolveReciterInfo(selectedReciter);
      notificationService.notify(
        'Surah Recording Unavailable',
        `${rec.name}'s archive does not include Surah ${surah.englishName}. Switch to Mishary Alafasy or another 114-Surah reciter to play it.`,
        'system'
      );
    }
  };

  // Setup Web Speech API for voice search
  useEffect(() => {
    if (typeof window !== 'undefined' && ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window)) {
      const SpeechRec = (window as any).webkitSpeechRecognition || (window as any).SpeechRecognition;
      const rec = new SpeechRec();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = 'en-US';

      rec.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript.trim();
        setIsListening(false);
        handleVoiceTranscript(transcript);
      };

      rec.onerror = (e: any) => {
        console.warn("Speech recognition error:", e);
        setIsListening(false);
      };
      rec.onend = () => setIsListening(false);
      recognitionRef.current = rec;
    }
  }, []);

  const handleVoiceTranscript = (rawTranscript: string) => {
    const text = rawTranscript.toLowerCase().trim();
    
    // Check if user spoke Noreen Mohammad Siddiq
    if (text.includes('noreen') || text.includes('norin') || text.includes('siddiq')) {
      handleReciterSelect(34);
      setVoiceFeedback("Voice detected: Switched active reciter to Sheikh Noreen Mohammad Siddiq!");
      setTimeout(() => setVoiceFeedback(null), 4000);
      return;
    }

    // Check if user named other reciters
    const matchedReciter = RECITERS.find(r => {
      const lower = r.name.toLowerCase();
      const parts = lower.split(' ');
      return parts.some(p => p.length > 3 && text.includes(p));
    });

    if (matchedReciter) {
      handleReciterSelect(matchedReciter.id);
      setVoiceFeedback(`🎙️ Voice detected: Switched reciter to ${matchedReciter.name}!`);
      setTimeout(() => setVoiceFeedback(null), 4000);
      return;
    }

    // Check if user spoke a Surah name or number
    const cleaned = text.replace(/^(surah|chapter|play|open|search|recite)\s+/i, '').trim();
    const matchedSurah = SURAH_LIST.find(s => 
      s.englishName.toLowerCase() === cleaned ||
      s.englishName.toLowerCase().includes(cleaned) ||
      s.number.toString() === cleaned ||
      s.name.includes(cleaned)
    );

    if (matchedSurah) {
      setSearchTerm(matchedSurah.englishName);
      setVoiceFeedback(`🎙️ Voice found: Surah ${matchedSurah.englishName} (#${matchedSurah.number})`);
      setTimeout(() => setVoiceFeedback(null), 4000);
      return;
    }

    // Fallback: put transcript into the search box
    setSearchTerm(rawTranscript);
    setVoiceFeedback(`🎙️ Searched for: "${rawTranscript}"`);
    setTimeout(() => setVoiceFeedback(null), 4000);
  };

  const toggleVoiceSearch = () => {
    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch (_) {}
      setIsListening(false);
    } else {
      if (!recognitionRef.current) {
        setVoiceFeedback("⚠️ Voice search not supported in this browser. Please type your search.");
        setTimeout(() => setVoiceFeedback(null), 4000);
        return;
      }
      try {
        setVoiceFeedback("Listening... Say 'Islam Sobhi', 'Noreen', or Surah name (e.g. 'Kahf', 'Yasin')");
        recognitionRef.current.start();
        setIsListening(true);
      } catch (err) {
        console.warn("Speech recognition start failed:", err);
        setIsListening(false);
      }
    }
  };

  useEffect(() => {
    if (location.state?.juzIndex) {
      setSelectedJuz(location.state.juzIndex);
      setViewMode('juz');
    }
  }, [location.state]);

  useEffect(() => {
    const loadDownloaded = () => {
      offlineService.getAllDownloadedSurahs().then(metadata => {
        const nums = new Set(
          Object.entries(metadata)
            .filter(([, meta]: any) => meta && (meta.isFullyCached || meta.hasAnyAudio || meta.ayahCount > 0))
            .map(([k]) => Number(k.split('_')[0]))
        );
        setDownloadedSurahs(nums);
      });
    };
    loadDownloaded();
    window.addEventListener('sanctuary_surah_downloaded', loadDownloaded);
    return () => window.removeEventListener('sanctuary_surah_downloaded', loadDownloaded);
  }, [selectedSurah, selectedJuz]);

  const handleReciterSelect = (id: number) => {
    if (id > 2 && !isPremium) {
      onShowPremium();
      return;
    }
    onReciterChange(id);
    setShowReciterList(false);
  };

  const bookmarkIds = bookmarks.map(b => b.number);

  const handleToggleAyahBookmark = (ayahNumber: number) => {
    const existing = bookmarks.find(b => b.number === ayahNumber);
    if (existing) {
      onToggleBookmark(existing);
    } else {
      const dummyAyah: Ayah = {
        number: ayahNumber,
        text: '',
        numberInSurah: ayahNumber,
        juz: 1,
        manzil: 1,
        page: 1,
        ruku: 1,
        hizbQuarter: 1,
        sajda: false
      };
      onToggleBookmark(dummyAyah);
    }
  };

  if (selectedSurah) {
    return (
      <SurahDetail 
        surah={selectedSurah} 
        onBack={() => onSelectSurah(null)} 
        onSelectSurah={onSelectSurah}
        bookmarks={bookmarks} 
        onToggleBookmark={onToggleBookmark}
        selectedReciter={selectedReciter}
        onReciterChange={onReciterChange}
        addHasanat={addHasanat}
        incrementVerse={incrementVerse}
        language={language}
      />
    );
  }

  if (selectedJuz) {
    return (
      <JuzDetail 
        juzIndex={selectedJuz}
        onBack={() => setSelectedJuz(null)}
        bookmarks={bookmarks}
        onToggleBookmark={onToggleBookmark}
        selectedReciter={selectedReciter}
        onReciterChange={onReciterChange}
        addHasanat={addHasanat}
        incrementVerse={incrementVerse}
        language={language}
      />
    );
  }

  const cleanQuery = searchTerm.toLowerCase().trim();

  const filteredSurahs = SURAH_LIST.filter(s => {
    // 1. Search Query Match
    const matchesSearch = !cleanQuery || (
      s.englishName.toLowerCase().includes(cleanQuery) ||
      (s.englishNameTranslation && s.englishNameTranslation.toLowerCase().includes(cleanQuery)) ||
      s.name.includes(cleanQuery) ||
      s.number.toString() === cleanQuery ||
      cleanQuery === `surah ${s.number}` ||
      cleanQuery === `surah ${s.englishName.toLowerCase()}`
    );
    if (!matchesSearch) return false;

    // 2. Revelation Type Filter
    if (revelationFilter !== 'all' && s.revelationType !== revelationFilter) {
      return false;
    }

    return true;
  });

  const filteredJuzList = JUZ_LIST.filter(j => 
    !cleanQuery ||
    j.index.toString().includes(cleanQuery) ||
    j.nameArabic.includes(cleanQuery) ||
    j.nameTransliteration.toLowerCase().includes(cleanQuery) ||
    j.surahs.some(s => s.surahEnglishName.toLowerCase().includes(cleanQuery) || s.surahName.includes(cleanQuery))
  );

  const activeReciter = RECITERS.find(r => r.id === selectedReciter);

  const filteredReciters = RECITERS.filter(r => 
    !reciterSearchTerm ||
    r.name.toLowerCase().includes(reciterSearchTerm.toLowerCase()) ||
    r.sub.toLowerCase().includes(reciterSearchTerm.toLowerCase()) ||
    (r.slug && r.slug.toLowerCase().includes(reciterSearchTerm.toLowerCase()))
  );

  return (
    <motion.div 
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: "easeOut" }}
      className="space-y-8 md:space-y-10"
    >
      {/* Header with Mode Toggles and Reciter Selection */}
      <div className="flex flex-col md:flex-row items-center justify-between gap-4">
        {/* View Toggle */}
        <div className="flex items-center gap-1.5 md:gap-2 p-1 rounded-full w-full sm:w-fit border border-white/10">
          <button 
            onClick={() => setViewMode('surah')}
            className={`flex-1 sm:flex-none px-4 md:px-6 py-2 rounded-full text-[10px] md:text-xs font-bold uppercase tracking-widest transition-all cursor-pointer ${
              viewMode === 'surah' ? 'bg-brand-primary text-brand-depth shadow-lg shadow-brand-primary/20' : 'text-slate-300 hover:text-white'
            }`}
          >
            By Surah
          </button>
          <button 
            onClick={() => setViewMode('juz')}
            className={`flex-1 sm:flex-none px-4 md:px-6 py-2 rounded-full text-[10px] md:text-xs font-bold uppercase tracking-widest transition-all cursor-pointer ${
              viewMode === 'juz' ? 'bg-brand-primary text-brand-depth shadow-lg shadow-brand-primary/20' : 'text-slate-300 hover:text-white'
            }`}
          >
            By Juz (30)
          </button>
        </div>

        {/* Reciter Selector */}
        <div className="relative w-full md:w-fit">
          <button 
            onClick={() => {
              setShowReciterList(!showReciterList);
              if (!showReciterList) setReciterSearchTerm('');
            }}
            className="w-full md:w-80 flex items-center justify-between gap-4 border-b border-white/15 py-2.5 px-1 hover:border-brand-primary/50 transition-all group cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-brand-primary/15 flex items-center justify-center text-brand-primary group-hover:bg-brand-primary/25 transition-all">
                <Volume2 size={18} />
              </div>
              <div className="text-left">
                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Active Reciter</p>
                <p className="text-xs font-bold text-slate-100 truncate max-w-[160px]">{activeReciter?.name}</p>
              </div>
            </div>
            <ChevronDown size={16} className={`text-slate-400 transition-transform ${showReciterList ? 'rotate-180' : ''}`} />
          </button>

          <AnimatePresence>
            {showReciterList && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.95 }}
                className="absolute top-full mt-3 left-0 right-0 md:w-80 bg-brand-sidebar border border-white/10 rounded-2xl p-3 shadow-2xl z-50 backdrop-blur-3xl overflow-hidden"
              >
                {/* Search input in Reciter Dropdown */}
                <div className="p-2 mb-2 bg-black/40 rounded-xl border border-white/10 flex items-center gap-2">
                  <Search size={14} className="text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={reciterSearchTerm}
                    onChange={(e) => setReciterSearchTerm(e.target.value)}
                    placeholder="Search reciters (e.g. Islam Sobhi, Noreen)..."
                    className="w-full bg-transparent text-xs text-white placeholder:text-slate-500 outline-none"
                    autoFocus
                  />
                  {reciterSearchTerm && (
                    <button onClick={() => setReciterSearchTerm('')} className="text-slate-400 hover:text-white cursor-pointer">
                      <X size={12} />
                    </button>
                  )}
                </div>

                <div className="max-h-[350px] overflow-y-auto no-scrollbar space-y-1">
                  {filteredReciters.map(r => (
                    <button
                      key={r.id}
                      onClick={() => handleReciterSelect(r.id)}
                      className={`w-full flex items-center justify-between p-3 rounded-2xl transition-all cursor-pointer ${selectedReciter === r.id ? 'bg-brand-primary text-brand-depth shadow-lg' : 'hover:bg-white/5 text-slate-300'} ${r.id > 2 && !isPremium ? 'opacity-50' : ''}`}
                    >
                      <div className="text-left min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className={`text-xs font-bold truncate ${selectedReciter === r.id ? 'text-brand-depth' : 'text-slate-200'}`}>
                            {r.name} {r.id > 2 && !isPremium && <Crown size={12} className="inline ml-1 text-amber-500" />}
                          </p>
                          {r.fullSurahServer && !r.everyAyahFolder && (
                            <span className="px-1.5 py-0.5 rounded text-[8px] font-black bg-amber-400/20 text-amber-400 border border-amber-400/30 uppercase tracking-wider shrink-0">Full Surah</span>
                          )}
                        </div>
                        <p className={`text-[9px] uppercase font-bold tracking-tighter opacity-60 ${selectedReciter === r.id ? 'text-brand-depth/70' : 'text-slate-500'}`}>{r.sub}</p>
                      </div>
                      {selectedReciter === r.id && <Check size={14} className="flex-shrink-0" />}
                    </button>
                  ))}
                  {filteredReciters.length === 0 && (
                    <div className="py-6 text-center text-xs text-slate-400">
                      No reciter found matching "{reciterSearchTerm}"
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* VIEW 1: SURAH LIST */}
      {viewMode === 'surah' && (
        <div className="space-y-6">
          {/* Surah Search & Quick Filter (Unboxed) */}
          <div className="py-2 space-y-3.5">
            <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
              {/* Surah Search Input with Voice Search */}
              <div className="relative flex-1">
                <div className="absolute inset-y-0 left-0 pl-2 flex items-center pointer-events-none text-slate-400">
                  <Search size={17} className="text-amber-400" />
                </div>
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search Surah, Arabic (الكهف), # number (18), or speak 'Islam Sobhi'..."
                  className="w-full bg-transparent border-b border-white/15 focus:border-amber-400 py-2.5 pl-9 pr-28 text-xs sm:text-sm text-white placeholder:text-slate-400 outline-none transition-colors"
                />
                <div className="absolute inset-y-0 right-1.5 flex items-center gap-1.5">
                  {searchTerm && (
                    <button
                      type="button"
                      onClick={() => setSearchTerm('')}
                      className="p-1.5 text-slate-400 hover:text-white transition-colors cursor-pointer"
                      title="Clear search"
                    >
                      <X size={15} />
                    </button>
                  )}
                  <button
                    onClick={toggleVoiceSearch}
                    type="button"
                    title={isListening ? 'Listening... click to stop' : "Voice Search: Speak Surah name or reciter (e.g. 'Islam Sobhi', 'Al-Kahf')"}
                    className={`px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-semibold ${
                      isListening
                        ? 'bg-red-500 text-white'
                        : 'bg-white/[0.06] hover:bg-amber-400/15 text-slate-300 hover:text-amber-300'
                    }`}
                  >
                    {isListening ? <MicOff size={13} /> : <Mic size={13} className="text-amber-400" />}
                    <span className="text-[11px]">{isListening ? 'Listening' : 'Voice'}</span>
                  </button>
                </div>
              </div>

              <span className="text-xs text-slate-400 font-medium shrink-0 self-end md:self-auto tabular-nums">
                Showing <strong className="text-amber-300 font-mono">{filteredSurahs.length}</strong> / 114
              </span>
            </div>

            {voiceFeedback && (
              <div className="flex items-center gap-2 text-xs text-amber-300 py-1">
                <Sparkles size={13} className="text-amber-400 shrink-0" />
                <span className="font-medium">{voiceFeedback}</span>
              </div>
            )}

            {/* Quick Surah Filter Bar */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar text-xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 shrink-0 mr-1 flex items-center gap-1">
                <Filter size={11} className="text-amber-400" /> Filter
              </span>

              {[
                { id: 'all', label: 'All 114' },
                { id: 'Meccan', label: 'Makki (86)' },
                { id: 'Medinan', label: 'Madani (28)' },
              ].map((pill) => (
                <button
                  type="button"
                  key={pill.id}
                  onClick={() => setRevelationFilter(pill.id as any)}
                  className={`px-2.5 py-1 rounded-lg font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    revelationFilter === pill.id
                      ? 'bg-amber-400 text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
                  }`}
                >
                  {pill.label}
                </button>
              ))}

              <span className="text-slate-700 px-1">|</span>

              {[
                { label: 'Al-Fatiha (1)', query: '1' },
                { label: 'Al-Baqarah (2)', query: '2' },
                { label: 'Al-Kahf (18)', query: '18' },
                { label: 'Yasin (36)', query: '36' },
                { label: 'Ar-Rahman (55)', query: '55' },
                { label: "Al-Waqi'ah (56)", query: '56' },
                { label: 'Al-Mulk (67)', query: '67' },
                { label: 'Al-Ikhlas (112)', query: '112' },
              ].map((chip) => (
                <button
                  type="button"
                  key={chip.label}
                  onClick={() => {
                    setSearchTerm(chip.query);
                    setRevelationFilter('all');
                  }}
                  className="px-2.5 py-1 rounded-lg text-slate-400 hover:text-amber-300 hover:bg-white/[0.04] text-[11px] whitespace-nowrap transition-colors cursor-pointer font-medium"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          {filteredSurahs.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <Search size={24} className="mx-auto text-amber-400" />
              <div>
                <h3 className="text-base font-bold text-white">No Surahs found for "{searchTerm}"</h3>
                <p className="text-xs text-slate-400 max-w-sm mx-auto mt-1">
                  Try searching by Surah name (e.g. Al-Kahf), translation (e.g. The Cave), Arabic (الكهف), or number (18).
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setRevelationFilter('all');
                }}
                className="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs transition-colors cursor-pointer"
              >
                Show All 114 Surahs
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-1.5">
              {filteredSurahs.map((surah) => {
                const isThisSurahLoaded = audioState.currentTrack?.surahNumber === surah.number;
                const isThisSurahPlaying = isThisSurahLoaded && audioState.isPlaying;
                const isThisSurahLoading = isThisSurahLoaded && audioState.isLoading;

                return (
                  <div
                    key={surah.number}
                    onClick={() => onSelectSurah(surah)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectSurah(surah);
                      }
                    }}
                    className={`group py-3 px-2 rounded-xl border-b transition-all text-left flex items-center justify-between gap-2 cursor-pointer min-h-[72px] ${
                      isThisSurahLoaded
                        ? 'border-brand-primary/60 bg-brand-primary/[0.08]'
                        : 'border-white/[0.08] hover:border-brand-primary/50 hover:bg-white/[0.02]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={(e) => handlePlayToggleSurah(e, surah)}
                        aria-label={isThisSurahPlaying ? `Pause Surah ${surah.englishName}` : `Play Surah ${surah.englishName}`}
                        title={isThisSurahPlaying ? `Pause Surah ${surah.englishName}` : `Play Surah ${surah.englishName}`}
                        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-all cursor-pointer active:scale-95 ${
                          isThisSurahPlaying
                            ? 'bg-brand-primary text-brand-depth shadow-md shadow-brand-primary/30'
                            : isThisSurahLoaded
                              ? 'bg-brand-primary/25 text-brand-primary border border-brand-primary/60'
                              : 'border border-brand-primary/35 text-brand-primary hover:bg-brand-primary hover:text-brand-depth'
                        }`}
                      >
                        {isThisSurahLoading ? (
                          <Loader2 size={15} className="animate-spin" />
                        ) : isThisSurahPlaying ? (
                          <Pause size={15} fill="currentColor" />
                        ) : (
                          <Play size={15} fill="currentColor" className="ml-0.5" />
                        )}
                      </button>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[11px] font-bold text-brand-primary/90 tabular-nums shrink-0">
                            {surah.number}.
                          </span>
                          <h3 className={`font-bold text-sm sm:text-base transition-colors truncate ${isThisSurahLoaded ? 'text-brand-primary' : 'text-slate-100 group-hover:text-brand-primary'}`}>
                            {surah.englishName}
                          </h3>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-400">
                          <span>{surah.revelationType} · {surah.numberOfAyahs} Ayahs</span>
                          {isThisSurahPlaying && (
                            <span className="text-[10px] text-brand-primary font-bold uppercase tracking-wider">
                              Playing
                            </span>
                          )}
                          {downloadedSurahs.has(surah.number) && (
                            <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400 font-medium">
                              <WifiOff size={10} /> Offline
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="text-right pl-1 shrink-0">
                      <p className="arabic-text text-xl md:text-2xl font-bold text-brand-primary">{surah.name}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: FULL COMPILED JUZ BROWSER */}
      {viewMode === 'juz' && (
        <div className="space-y-6">
          <div className="py-3 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold text-brand-primary uppercase tracking-[0.2em]">Complete Compilation</span>
              <h3 className="text-xl font-bold text-white">All 30 Juz of the Holy Quran</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Every Juz compiled with contained Surahs, verse ranges, and Mushaf page bounds.
              </p>
            </div>
            <span className="text-xs font-bold text-brand-primary tabular-nums shrink-0">
              30 / 30 Juz Ready
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2">
            {filteredJuzList.map((juz) => (
              <div
                key={juz.index}
                className="py-5 px-1 border-b border-white/10 hover:border-brand-primary/40 transition-all flex flex-col justify-between gap-4 group"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full border border-brand-primary/35 flex items-center justify-center text-brand-primary font-bold text-xs tabular-nums shrink-0 group-hover:bg-brand-primary group-hover:text-brand-depth transition-colors">
                        #{juz.index}
                      </div>
                      <div>
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="font-bold text-brand-primary uppercase tracking-wider">Juz {juz.index}</span>
                          <span className="text-slate-500 tabular-nums">· Pages {juz.startPage}–{juz.endPage}</span>
                        </div>
                        <h4 className="text-base font-bold text-white">{juz.nameTransliteration}</h4>
                        <p className="text-xs text-slate-400">{juz.nameTranslation}</p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="arabic-text text-xl sm:text-2xl font-bold text-brand-primary">{juz.nameArabic}</p>
                      <span className="text-[10px] text-slate-500 tabular-nums">{juz.totalAyahs} Ayahs</span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                      {juz.surahs.length} {juz.surahs.length === 1 ? 'Surah' : 'Surahs'}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {juz.surahs.map((s) => (
                        <button
                          type="button"
                          key={s.surahNumber}
                          onClick={() => {
                            const found = SURAH_LIST.find(sl => sl.number === s.surahNumber);
                            if (found) onSelectSurah(found);
                          }}
                          className="px-2 py-1 hover:bg-brand-primary/15 rounded-lg text-[11px] font-medium text-slate-300 hover:text-white transition-colors flex items-center gap-1 cursor-pointer border border-white/10"
                          title={`Read Surah ${s.surahEnglishName} (Ayahs ${s.startAyah} - ${s.endAyah})`}
                        >
                          <span className="text-brand-primary font-bold tabular-nums">{s.surahNumber}.</span>
                          <span>{s.surahEnglishName}</span>
                          <span className="text-[10px] text-slate-500 tabular-nums">({s.startAyah}:{s.endAyah})</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2">
                  <span className="text-[11px] text-slate-400 flex items-center gap-1.5 tabular-nums">
                    <FileText size={12} className="text-brand-primary" /> Pages {juz.startPage}–{juz.endPage}
                  </span>

                  <div className="flex items-center gap-2">
                    {juz.surahs[0] && (() => {
                      const firstSurah = SURAH_LIST.find(sl => sl.number === juz.surahs[0].surahNumber);
                      if (!firstSurah) return null;
                      const isPlayingJuzStart =
                        audioState.isPlaying && audioState.currentTrack?.surahNumber === firstSurah.number;
                      return (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isPlayingJuzStart) {
                              QuranAudioService.pause();
                            } else {
                              const ok = QuranAudioService.playSurah(
                                firstSurah,
                                selectedReciter,
                                juz.surahs[0].startAyah || 1,
                                true
                              );
                              if (!ok) {
                                const rec = resolveReciterInfo(selectedReciter);
                                notificationService.notify(
                                  'Surah Recording Unavailable',
                                  `${rec.name}'s archive does not include Surah ${firstSurah.englishName}.`,
                                  'system'
                                );
                              }
                            }
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-full border border-brand-primary/40 text-brand-primary hover:bg-brand-primary/15 font-bold text-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                          title={isPlayingJuzStart ? `Pause Juz ${juz.index}` : `Listen to Juz ${juz.index}`}
                        >
                          {isPlayingJuzStart ? <Pause size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
                          <span>{isPlayingJuzStart ? 'Pause' : 'Listen'}</span>
                        </button>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => setSelectedJuz(juz.index)}
                      className="min-h-[36px] px-4 py-1.5 bg-brand-primary text-brand-depth font-bold text-xs rounded-full hover:opacity-95 transition-opacity flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>Read Entire Juz</span>
                      <ArrowRight size={12} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </motion.div>
  );
}

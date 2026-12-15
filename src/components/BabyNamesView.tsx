import React, { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Baby,
  Search,
  Heart,
  BookOpen,
  Check,
  Share2,
  Volume2,
  X,
  ChevronDown,
} from 'lucide-react';
import { ISLAMIC_BABY_NAMES, BabyNameItem } from '../data/islamicBabyNamesData';
import { VoiceService } from '../services/voiceService';
import { getUserScopedItem, setUserScopedItem } from '../lib/userStorage.ts';

interface BabyNamesViewProps {
  onBack?: () => void;
  addHasanat?: (amount: number) => void;
}

const INITIAL_PAGE_SIZE = 48;
const PAGE_INCREMENT = 48;

const TOTAL_NAMES_COUNT = ISLAMIC_BABY_NAMES.length;
const BOY_NAMES_COUNT = ISLAMIC_BABY_NAMES.filter((n) => n.gender === 'boy').length;
const GIRL_NAMES_COUNT = ISLAMIC_BABY_NAMES.filter((n) => n.gender === 'girl').length;
const ALPHABET_LETTERS = [
  'ALL',
  ...Array.from(new Set(ISLAMIC_BABY_NAMES.map((n) => n.name[0].toUpperCase()))).sort(),
];

interface BabyNameCardProps {
  item: BabyNameItem;
  isFav: boolean;
  isSpeaking: boolean;
  isCopied: boolean;
  onToggleFavorite: (id: string) => void;
  onSpeak: (name: string, arabic: string, id: string) => void;
  onCopy: (item: BabyNameItem) => void;
}

const BabyNameCard = memo(function BabyNameCard({
  item,
  isFav,
  isSpeaking,
  isCopied,
  onToggleFavorite,
  onSpeak,
  onCopy,
}: BabyNameCardProps) {
  const isBoy = item.gender === 'boy';

  return (
    <div
      className={`p-4 sm:p-5 rounded-2xl border flex flex-col justify-between space-y-3 shadow-lg transition-colors duration-100 ${
        isBoy
          ? 'bg-gradient-to-br from-[#0b1d2e]/85 via-brand-sidebar/75 to-brand-depth/90 border-sky-400/20 hover:border-sky-400/45'
          : 'bg-gradient-to-br from-[#231224]/75 via-brand-sidebar/75 to-brand-depth/90 border-pink-400/20 hover:border-pink-400/45'
      }`}
    >
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className={`text-lg sm:text-xl font-black tracking-tight ${isBoy ? 'text-sky-200' : 'text-pink-200'}`}>
                {item.name}
              </h3>
              {item.isQuranic && (
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                  &bull; Quranic
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 font-mono mt-0.5">
              {item.pronunciation}
            </p>
          </div>

          <div className="text-right shrink-0">
            <span className="text-2xl font-serif font-black text-amber-300 font-arabic" dir="rtl">
              {item.arabic}
            </span>
          </div>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-bold text-slate-200 leading-relaxed">
            <span className="text-slate-500 font-medium">Meaning: </span>
            {item.meaning}
          </p>
          <p className="text-[11px] text-slate-400 font-medium">
            <span className="text-slate-500">Origin: </span>
            {item.origin}
          </p>
          {item.virtue && (
            <p className="text-[11px] text-emerald-300/90 font-medium">
              <span className="text-emerald-400/80">Virtue: </span>
              {item.virtue}
            </p>
          )}
        </div>
      </div>

      <div className="pt-2 border-t border-white/5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onSpeak(item.name, item.arabic, item.id)}
            className={`min-h-[38px] min-w-[38px] p-2 rounded-lg transition-transform duration-75 active:scale-90 cursor-pointer flex items-center justify-center ${
              isSpeaking
                ? 'bg-emerald-500/20 text-emerald-400'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
            title="Pronounce Name"
          >
            <Volume2 size={15} />
          </button>
          <button
            type="button"
            onClick={() => onCopy(item)}
            className="min-h-[38px] min-w-[38px] p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-transform duration-75 active:scale-90 cursor-pointer flex items-center justify-center"
            title="Copy Name Details"
          >
            {isCopied ? <Check size={15} className="text-emerald-400" /> : <Share2 size={15} />}
          </button>
        </div>

        <button
          type="button"
          onClick={() => onToggleFavorite(item.id)}
          className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-transform duration-75 active:scale-90 cursor-pointer ${
            isFav
              ? 'text-pink-300 bg-pink-500/15 border border-pink-400/25'
              : 'text-slate-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <Heart size={14} className={isFav ? 'fill-pink-400 text-pink-400' : ''} />
          <span>{isFav ? 'Saved' : 'Save'}</span>
        </button>
      </div>
    </div>
  );
});

export default function BabyNamesView({ addHasanat }: BabyNamesViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearch = useDeferredValue(searchQuery);
  const [selectedGender, setSelectedGender] = useState<'all' | 'boy' | 'girl'>('all');
  const [quranicOnly, setQuranicOnly] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [selectedLetter, setSelectedLetter] = useState<string>('ALL');
  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_PAGE_SIZE);

  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const saved = getUserScopedItem('sanctuary_fav_baby_names');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const favoritesSet = useMemo(() => new Set(favorites), [favorites]);
  const addHasanatRef = useRef(addHasanat);
  addHasanatRef.current = addHasanat;
  const speakingIdRef = useRef(speakingId);
  speakingIdRef.current = speakingId;

  useEffect(() => {
    const reload = () => {
      try {
        const saved = getUserScopedItem('sanctuary_fav_baby_names');
        setFavorites(saved ? JSON.parse(saved) : []);
      } catch {
        setFavorites([]);
      }
    };
    window.addEventListener('sanctuary_account_switched', reload);
    return () => window.removeEventListener('sanctuary_account_switched', reload);
  }, []);

  // Reset pagination window whenever filters change so switching tabs is instantaneous
  useEffect(() => {
    setVisibleCount(INITIAL_PAGE_SIZE);
  }, [deferredSearch, selectedGender, quranicOnly, savedOnly, selectedLetter]);

  const toggleFavorite = useCallback((id: string) => {
    let added = false;
    setFavorites((prev) => {
      const exists = prev.includes(id);
      added = !exists;
      const next = exists ? prev.filter((x) => x !== id) : [...prev, id];
      setUserScopedItem('sanctuary_fav_baby_names', JSON.stringify(next));
      return next;
    });
    if (added && addHasanatRef.current) {
      addHasanatRef.current(1);
    }
  }, []);

  const handleSpeak = useCallback((name: string, arabic: string, id: string) => {
    if (speakingIdRef.current === id) {
      VoiceService.stop();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(id);
    if (arabic) {
      VoiceService.speakBoth(arabic, name, `baby-${id}`, () => setSpeakingId(null));
    } else {
      VoiceService.speakEnglish(name, `baby-${id}`, () => setSpeakingId(null));
    }
  }, []);

  const copyTimerRef = useRef<number | null>(null);
  const handleCopy = useCallback((item: BabyNameItem) => {
    navigator.clipboard.writeText(`${item.name} (${item.arabic}) - ${item.meaning}. Origin: ${item.origin}`);
    setCopiedId(item.id);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1800);
  }, []);

  const filteredNames = useMemo(() => {
    const q = deferredSearch.toLowerCase().trim();
    return ISLAMIC_BABY_NAMES.filter((item) => {
      if (selectedGender !== 'all' && item.gender !== selectedGender) return false;
      if (quranicOnly && !item.isQuranic) return false;
      if (savedOnly && !favoritesSet.has(item.id)) return false;
      if (selectedLetter !== 'ALL' && !item.name.toUpperCase().startsWith(selectedLetter)) return false;

      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.arabic.includes(q) ||
        item.meaning.toLowerCase().includes(q) ||
        item.origin.toLowerCase().includes(q) ||
        item.pronunciation.toLowerCase().includes(q)
      );
    });
  }, [deferredSearch, selectedGender, quranicOnly, savedOnly, selectedLetter, favoritesSet]);

  const visibleNames = useMemo(
    () => filteredNames.slice(0, visibleCount),
    [filteredNames, visibleCount]
  );

  const remainingCount = Math.max(0, filteredNames.length - visibleNames.length);

  const clearAllFilters = useCallback(() => {
    setSearchQuery('');
    setSelectedGender('all');
    setSelectedLetter('ALL');
    setQuranicOnly(false);
    setSavedOnly(false);
  }, []);

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-2 sm:px-4 pb-20">
      {/* Header Section */}
      <div className="p-5 sm:p-7 rounded-3xl bg-gradient-to-br from-brand-sidebar/85 via-[#081a28]/80 to-brand-depth/95 border border-white/10 shadow-2xl space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-brand-primary/15 flex items-center justify-center text-brand-primary shrink-0">
              <Baby size={26} />
            </div>
            <div>
              <p className="text-[11px] font-black uppercase tracking-[0.2em] text-brand-primary mb-1 tabular-nums">
                {TOTAL_NAMES_COUNT} Verified Names &bull; Boys ({BOY_NAMES_COUNT}) &bull; Girls ({GIRL_NAMES_COUNT})
              </p>
              <h1 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                Sacred Islamic Baby Names
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 max-w-xl font-medium mt-1">
                Prophetic, Quranic, and Sahaba names with authentic Arabic typography, noble meanings, and pronunciation guides.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap self-start md:self-auto">
            <button
              type="button"
              onClick={() => setQuranicOnly((prev) => !prev)}
              className={`min-h-[44px] px-4 py-2 rounded-xl border font-black text-xs uppercase tracking-wider transition-transform duration-75 active:scale-95 cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                quranicOnly
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              <BookOpen size={14} />
              <span>Quranic Only</span>
            </button>

            <button
              type="button"
              onClick={() => setSavedOnly((prev) => !prev)}
              className={`min-h-[44px] px-4 py-2 rounded-xl border font-black text-xs uppercase tracking-wider transition-transform duration-75 active:scale-95 cursor-pointer flex items-center gap-2 whitespace-nowrap tabular-nums ${
                savedOnly
                  ? 'bg-pink-500/20 border-pink-400/50 text-pink-200'
                  : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              <Heart size={14} className={savedOnly || favorites.length > 0 ? 'fill-pink-400 text-pink-400' : ''} />
              <span>Saved ({favorites.length})</span>
            </button>
          </div>
        </div>

        {/* Search Bar */}
        <div className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={18} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by English name, Arabic (مُحَمَّد), meaning, or Sahaba origin..."
            className="w-full min-h-[46px] pl-12 pr-11 py-3 bg-white/[0.04] border border-white/10 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:border-brand-primary/50"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
            >
              <X size={16} />
            </button>
          )}
        </div>

        {/* Gender Filter Underline Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10">
          <div className="flex items-center gap-6 overflow-x-auto scrollbar-none">
            {[
              { id: 'all', label: `All Names (${TOTAL_NAMES_COUNT})` },
              { id: 'boy', label: `Boys (${BOY_NAMES_COUNT})` },
              { id: 'girl', label: `Girls (${GIRL_NAMES_COUNT})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedGender(tab.id as 'all' | 'boy' | 'girl')}
                className={`min-h-[44px] pb-2 text-xs sm:text-sm font-black uppercase tracking-wider transition-transform duration-75 active:scale-95 cursor-pointer border-b-2 whitespace-nowrap tabular-nums ${
                  selectedGender === tab.id
                    ? 'border-brand-primary text-brand-primary'
                    : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <span className="text-[11px] font-semibold text-slate-400 pb-2 tabular-nums">
            Showing {visibleNames.length} of {filteredNames.length}
          </span>
        </div>

        {/* Alphabet Letter Filter */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          {ALPHABET_LETTERS.map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setSelectedLetter(l)}
              className={`min-h-[36px] min-w-[34px] px-2.5 py-1 rounded-lg text-xs font-black transition-transform duration-75 active:scale-90 cursor-pointer shrink-0 ${
                selectedLetter === l
                  ? 'bg-brand-primary text-brand-depth'
                  : 'text-slate-400 hover:text-white hover:bg-white/5'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {/* Grid of Baby Names */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {visibleNames.map((item) => (
          <BabyNameCard
            key={item.id}
            item={item}
            isFav={favoritesSet.has(item.id)}
            isSpeaking={speakingId === item.id}
            isCopied={copiedId === item.id}
            onToggleFavorite={toggleFavorite}
            onSpeak={handleSpeak}
            onCopy={handleCopy}
          />
        ))}
      </div>

      {remainingCount > 0 && (
        <div className="flex items-center justify-center gap-3 pt-2 flex-wrap">
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + PAGE_INCREMENT)}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-brand-primary text-[var(--color-on-primary)] font-black text-xs uppercase tracking-wider flex items-center gap-2 cursor-pointer active:scale-95 transition-transform duration-75 shadow-lg"
          >
            <ChevronDown size={15} />
            <span>Load {Math.min(PAGE_INCREMENT, remainingCount)} More Names ({remainingCount} left)</span>
          </button>
          <button
            type="button"
            onClick={() => setVisibleCount(filteredNames.length)}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-slate-300 font-bold text-xs uppercase tracking-wider cursor-pointer active:scale-95 transition-transform duration-75"
          >
            Show All ({filteredNames.length})
          </button>
        </div>
      )}

      {filteredNames.length === 0 && (
        <div className="text-center py-16 border-y border-white/10 space-y-3">
          <Baby size={36} className="text-slate-500 mx-auto opacity-50" />
          <h4 className="text-lg font-black text-white">
            {savedOnly
              ? 'No saved names match these filters'
              : `No names match "${searchQuery}"`}
          </h4>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            Try adjusting your search query, selecting "All Names", or clearing the active filters.
          </p>
          <button
            type="button"
            onClick={clearAllFilters}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs cursor-pointer active:scale-95 transition-transform duration-75"
          >
            Clear All Filters
          </button>
        </div>
      )}
    </div>
  );
}

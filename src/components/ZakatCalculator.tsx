import { useState, useEffect, useMemo } from 'react';
import {
  Calculator,
  Coins,
  Info,
  RefreshCw,
  Copy,
  Check,
  RotateCcw,
  BookmarkCheck,
  Trash2,
  Users,
  Calendar,
  HeartHandshake,
  ChevronDown,
  Search,
  Sparkles,
  Scale
} from 'lucide-react';
import { notificationService } from '../services/notificationService';

interface CurrencyConfig {
  code: string;
  name: string;
  symbol: string;
  fallbackPerUsd: number;
  decimals: number;
}

const CURRENCIES: CurrencyConfig[] = [
  { code: 'USD', name: 'US Dollar', symbol: '$', fallbackPerUsd: 1, decimals: 2 },
  { code: 'EUR', name: 'Euro', symbol: '€', fallbackPerUsd: 0.92, decimals: 2 },
  { code: 'GBP', name: 'British Pound', symbol: '£', fallbackPerUsd: 0.79, decimals: 2 },
  { code: 'SAR', name: 'Saudi Riyal', symbol: '﷼', fallbackPerUsd: 3.75, decimals: 2 },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED ', fallbackPerUsd: 3.6725, decimals: 2 },
  { code: 'KWD', name: 'Kuwaiti Dinar', symbol: 'KWD ', fallbackPerUsd: 0.31, decimals: 3 },
  { code: 'QAR', name: 'Qatari Riyal', symbol: 'QAR ', fallbackPerUsd: 3.64, decimals: 2 },
  { code: 'BHD', name: 'Bahraini Dinar', symbol: 'BHD ', fallbackPerUsd: 0.376, decimals: 3 },
  { code: 'OMR', name: 'Omani Rial', symbol: 'OMR ', fallbackPerUsd: 0.385, decimals: 3 },
  { code: 'JOD', name: 'Jordanian Dinar', symbol: 'JOD ', fallbackPerUsd: 0.709, decimals: 3 },
  { code: 'EGP', name: 'Egyptian Pound', symbol: 'E£', fallbackPerUsd: 49.5, decimals: 2 },
  { code: 'TRY', name: 'Turkish Lira', symbol: '₺', fallbackPerUsd: 34.5, decimals: 2 },
  { code: 'PKR', name: 'Pakistani Rupee', symbol: '₨', fallbackPerUsd: 278.5, decimals: 0 },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹', fallbackPerUsd: 84.5, decimals: 2 },
  { code: 'BDT', name: 'Bangladeshi Taka', symbol: '৳', fallbackPerUsd: 119.5, decimals: 0 },
  { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM ', fallbackPerUsd: 4.42, decimals: 2 },
  { code: 'IDR', name: 'Indonesian Rupiah', symbol: 'Rp ', fallbackPerUsd: 15850, decimals: 0 },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', fallbackPerUsd: 1.34, decimals: 2 },
  { code: 'NGN', name: 'Nigerian Naira', symbol: '₦', fallbackPerUsd: 1620, decimals: 0 },
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh ', fallbackPerUsd: 129, decimals: 2 },
  { code: 'TZS', name: 'Tanzanian Shilling', symbol: 'TSh ', fallbackPerUsd: 2650, decimals: 0 },
  { code: 'UGX', name: 'Ugandan Shilling', symbol: 'USh ', fallbackPerUsd: 3680, decimals: 0 },
  { code: 'GHS', name: 'Ghanaian Cedi', symbol: '₵', fallbackPerUsd: 15.6, decimals: 2 },
  { code: 'ZAR', name: 'South African Rand', symbol: 'R ', fallbackPerUsd: 18.1, decimals: 2 },
  { code: 'MAD', name: 'Moroccan Dirham', symbol: 'MAD ', fallbackPerUsd: 9.95, decimals: 2 },
  { code: 'DZD', name: 'Algerian Dinar', symbol: 'DZD ', fallbackPerUsd: 134, decimals: 2 },
  { code: 'TND', name: 'Tunisian Dinar', symbol: 'TND ', fallbackPerUsd: 3.12, decimals: 3 },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$', fallbackPerUsd: 1.4, decimals: 2 },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', fallbackPerUsd: 1.54, decimals: 2 },
  { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$', fallbackPerUsd: 1.69, decimals: 2 },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF ', fallbackPerUsd: 0.88, decimals: 2 },
  { code: 'SEK', name: 'Swedish Krona', symbol: 'kr ', fallbackPerUsd: 10.9, decimals: 2 },
  { code: 'NOK', name: 'Norwegian Krone', symbol: 'kr ', fallbackPerUsd: 11.0, decimals: 2 },
  { code: 'DKK', name: 'Danish Krone', symbol: 'kr ', fallbackPerUsd: 6.9, decimals: 2 },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥', fallbackPerUsd: 153, decimals: 0 },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥', fallbackPerUsd: 7.24, decimals: 2 },
  { code: 'BRL', name: 'Brazilian Real', symbol: 'R$', fallbackPerUsd: 5.8, decimals: 2 },
  { code: 'SOM', name: 'Somali Shilling', symbol: 'SOS ', fallbackPerUsd: 571, decimals: 0 }
];

// Reference USD per gram bullion benchmarks (user-editable per currency inside calculator)
const BASE_GOLD_USD_PER_GRAM = 85.0;
const BASE_SILVER_USD_PER_GRAM = 1.02;
const BASE_FITR_USD_PER_PERSON = 12.0;

const GOLD_NISAB_GRAMS = 87.48;
const SILVER_NISAB_GRAMS_HANAFI = 612.36;
const SILVER_NISAB_GRAMS_MAJORITY = 595.0;

const FX_STORAGE_KEY = 'sanctuary_zakat_fx_v1';
const ZAKAT_HISTORY_KEY = 'sanctuary_zakat_history_v1';
const ZAKAT_PREFS_KEY = 'sanctuary_zakat_prefs_v1';

interface ZakatSnapshot {
  id: string;
  dateIso: string;
  currency: string;
  nisabStandard: 'silver' | 'gold';
  netWealth: number;
  zakatDue: number;
  fitrTotal: number;
}

const ASNAF_RECIPIENTS = [
  { num: 1, arabic: 'الفقراء', title: 'Al-Fuqara (The Destitute)', desc: 'Those who lack sufficient means to meet basic daily needs of food, shelter, or clothing.' },
  { num: 2, arabic: 'المساكين', title: 'Al-Masakin (The Needy)', desc: 'Low-income individuals or families struggling to make ends meet despite working.' },
  { num: 3, arabic: 'العاملين عليها', title: 'Al-Amilin (Zakat Administrators)', desc: 'Those appointed to collect, safeguard, verify, and fairly distribute Zakat.' },
  { num: 4, arabic: 'المؤلفة قلوبهم', title: 'Mu’allafatul Qulub (Reconciled Hearts)', desc: 'New Muslims needing support or strengthening community goodwill.' },
  { num: 5, arabic: 'في الرقاب', title: 'Ar-Riqab (Freeing Captives)', desc: 'Supporting freedom from bondage, trafficking, or oppressive captivity.' },
  { num: 6, arabic: 'الغارمين', title: 'Al-Gharimin (The Indebted)', desc: 'People overwhelmed by lawful essential debt unable to repay without hardship.' },
  { num: 7, arabic: 'في سبيل الله', title: 'Fi Sabilillah (In Allah’s Cause)', desc: 'Beneficial public, educational, humanitarian, and charitable works.' },
  { num: 8, arabic: 'ابن السبيل', title: 'Ibnus-Sabil (Stranded Travelers)', desc: 'Travelers cut off from their resources and needing assistance to reach home safely.' }
];

function loadSavedPrefs() {
  try {
    const raw = localStorage.getItem(ZAKAT_PREFS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export default function ZakatCalculator() {
  const savedPrefs = useMemo(() => loadSavedPrefs(), []);

  const [activeTab, setActiveTab] = useState<'mal' | 'fitr' | 'asnaf'>('mal');
  const [currencyCode, setCurrencyCode] = useState<string>(savedPrefs.currencyCode || 'USD');
  const [showCurrencyPicker, setShowCurrencyPicker] = useState(false);
  const [currencySearch, setCurrencySearch] = useState('');

  // FX rates map keyed by currency code (rate = units of currency per 1 USD)
  const [fxRates, setFxRates] = useState<Record<string, number>>(() => {
    const fallback: Record<string, number> = {};
    CURRENCIES.forEach(c => { fallback[c.code] = c.fallbackPerUsd; });
    try {
      const cached = localStorage.getItem(FX_STORAGE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.rates && typeof parsed.rates === 'object') {
          return { ...fallback, ...parsed.rates };
        }
      }
    } catch {}
    return fallback;
  });
  const [fxUpdatedAt, setFxUpdatedAt] = useState<string | null>(() => {
    try {
      const cached = localStorage.getItem(FX_STORAGE_KEY);
      return cached ? JSON.parse(cached)?.updatedAt || null : null;
    } catch {
      return null;
    }
  });
  const [fxLoading, setFxLoading] = useState(false);

  // Nisab & bullion price state (in active currency)
  const [nisabStandard, setNisabStandard] = useState<'silver' | 'gold'>(savedPrefs.nisabStandard || 'silver');
  const [silverWeightMode, setSilverWeightMode] = useState<'612.36' | '595'>('612.36');

  const activeCurrency = CURRENCIES.find(c => c.code === currencyCode) || CURRENCIES[0];
  const currentFxRate = fxRates[activeCurrency.code] || activeCurrency.fallbackPerUsd;

  const [customGoldPerGram, setCustomGoldPerGram] = useState<number>(() =>
    Number((BASE_GOLD_USD_PER_GRAM * (fxRates[currencyCode] || activeCurrency.fallbackPerUsd)).toFixed(activeCurrency.decimals))
  );
  const [customSilverPerGram, setCustomSilverPerGram] = useState<number>(() =>
    Number((BASE_SILVER_USD_PER_GRAM * (fxRates[currencyCode] || activeCurrency.fallbackPerUsd)).toFixed(Math.max(2, activeCurrency.decimals)))
  );

  // Assets & deductions (in selected currency, metals in grams)
  const [cash, setCash] = useState<number>(0);
  const [bankSavings, setBankSavings] = useState<number>(0);
  const [gold24Grams, setGold24Grams] = useState<number>(0);
  const [gold22Grams, setGold22Grams] = useState<number>(0);
  const [gold21Grams, setGold21Grams] = useState<number>(0);
  const [gold18Grams, setGold18Grams] = useState<number>(0);
  const [silverGrams, setSilverGrams] = useState<number>(0);
  const [investments, setInvestments] = useState<number>(0);
  const [investmentZakatablePct, setInvestmentZakatablePct] = useState<number>(100);
  const [cryptoAssets, setCryptoAssets] = useState<number>(0);
  const [businessInventory, setBusinessInventory] = useState<number>(0);
  const [receivables, setReceivables] = useState<number>(0);
  const [shortTermDebts, setShortTermDebts] = useState<number>(0);

  // Zakat al-Fitr
  const [householdCount, setHouseholdCount] = useState<number>(1);
  const [fitrPerPerson, setFitrPerPerson] = useState<number>(() =>
    Number((BASE_FITR_USD_PER_PERSON * (fxRates[currencyCode] || activeCurrency.fallbackPerUsd)).toFixed(activeCurrency.decimals))
  );

  // Hawl & snapshots
  const [hawlDate, setHawlDate] = useState<string>(savedPrefs.hawlDate || '');
  const [copied, setCopied] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<ZakatSnapshot[]>(() => {
    try {
      const raw = localStorage.getItem(ZAKAT_HISTORY_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const refreshLiveFxRates = async (silent = false) => {
    setFxLoading(true);
    try {
      const res = await fetch('https://open.er-api.com/v6/latest/USD');
      if (!res.ok) throw new Error('FX unavailable');
      const data = await res.json();
      if (data?.rates) {
        const merged: Record<string, number> = { ...fxRates };
        CURRENCIES.forEach(c => {
          if (typeof data.rates[c.code] === 'number' && data.rates[c.code] > 0) {
            merged[c.code] = data.rates[c.code];
          }
        });
        const nowLabel = new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
        setFxRates(merged);
        setFxUpdatedAt(nowLabel);
        try {
          localStorage.setItem(FX_STORAGE_KEY, JSON.stringify({ rates: merged, updatedAt: nowLabel, ts: Date.now() }));
        } catch {}

        const newRate = merged[currencyCode] || activeCurrency.fallbackPerUsd;
        setCustomGoldPerGram(Number((BASE_GOLD_USD_PER_GRAM * newRate).toFixed(activeCurrency.decimals)));
        setCustomSilverPerGram(Number((BASE_SILVER_USD_PER_GRAM * newRate).toFixed(Math.max(2, activeCurrency.decimals))));
        setFitrPerPerson(Number((BASE_FITR_USD_PER_PERSON * newRate).toFixed(activeCurrency.decimals)));
      }
    } catch {
      if (!silent) {
        notificationService.notify('Using Offline Rates', 'Live currency server unreachable; reliable offline benchmark rates applied.', 'system');
      }
    } finally {
      setFxLoading(false);
    }
  };

  useEffect(() => {
    try {
      const cached = localStorage.getItem(FX_STORAGE_KEY);
      const parsed = cached ? JSON.parse(cached) : null;
      const isStale = !parsed?.ts || Date.now() - parsed.ts > 12 * 60 * 60 * 1000;
      if (isStale) {
        void refreshLiveFxRates(true);
      }
    } catch {}
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(ZAKAT_PREFS_KEY, JSON.stringify({ currencyCode, nisabStandard, hawlDate }));
    } catch {}
  }, [currencyCode, nisabStandard, hawlDate]);

  const handleSelectCurrency = (code: string) => {
    const nextCurrency = CURRENCIES.find(c => c.code === code) || CURRENCIES[0];
    const nextRate = fxRates[nextCurrency.code] || nextCurrency.fallbackPerUsd;
    setCurrencyCode(code);
    setCustomGoldPerGram(Number((BASE_GOLD_USD_PER_GRAM * nextRate).toFixed(nextCurrency.decimals)));
    setCustomSilverPerGram(Number((BASE_SILVER_USD_PER_GRAM * nextRate).toFixed(Math.max(2, nextCurrency.decimals))));
    setFitrPerPerson(Number((BASE_FITR_USD_PER_PERSON * nextRate).toFixed(nextCurrency.decimals)));
    setShowCurrencyPicker(false);
    setCurrencySearch('');
  };

  const formatMoney = (value: number) => {
    const formatted = value.toLocaleString(undefined, {
      minimumFractionDigits: activeCurrency.decimals,
      maximumFractionDigits: activeCurrency.decimals
    });
    return `${activeCurrency.symbol}${formatted}`;
  };

  // Accurate gold purity calculation
  const pureGoldEquivalentGrams =
    gold24Grams +
    gold22Grams * (22 / 24) +
    gold21Grams * (21 / 24) +
    gold18Grams * (18 / 24);

  const goldValue = pureGoldEquivalentGrams * Math.max(0, customGoldPerGram);
  const silverValue = silverGrams * Math.max(0, customSilverPerGram);
  const zakatableInvestments = investments * (investmentZakatablePct / 100);

  const totalAssets =
    Math.max(0, cash) +
    Math.max(0, bankSavings) +
    goldValue +
    silverValue +
    Math.max(0, zakatableInvestments) +
    Math.max(0, cryptoAssets) +
    Math.max(0, businessInventory) +
    Math.max(0, receivables);

  const netAssets = Math.max(0, totalAssets - Math.max(0, shortTermDebts));
  const silverNisabGrams = silverWeightMode === '612.36' ? SILVER_NISAB_GRAMS_HANAFI : SILVER_NISAB_GRAMS_MAJORITY;
  const goldNisabValue = GOLD_NISAB_GRAMS * Math.max(0, customGoldPerGram);
  const silverNisabValue = silverNisabGrams * Math.max(0, customSilverPerGram);
  const activeNisabValue = nisabStandard === 'gold' ? goldNisabValue : silverNisabValue;

  const isAboveNisab = netAssets >= activeNisabValue && activeNisabValue > 0;
  const zakatDue = isAboveNisab ? netAssets * 0.025 : 0;
  const fitrTotal = Math.max(0, householdCount) * Math.max(0, fitrPerPerson);
  const nisabProgressPct = activeNisabValue > 0 ? Math.min(100, Math.round((netAssets / activeNisabValue) * 100)) : 0;

  const handleCopySummary = async () => {
    const lines = [
      `Muslim Habibi — Zakat Calculation (${activeCurrency.code})`,
      `Date: ${new Date().toLocaleDateString()}`,
      `Nisab Standard: ${nisabStandard === 'silver' ? `Silver (${silverNisabGrams}g)` : `Gold (${GOLD_NISAB_GRAMS}g)`} = ${formatMoney(activeNisabValue)}`,
      `Total Zakatable Assets: ${formatMoney(totalAssets)}`,
      `Less Short-Term Debts: -${formatMoney(shortTermDebts)}`,
      `Net Zakatable Wealth: ${formatMoney(netAssets)}`,
      `Zakat al-Mal Due (2.5%): ${formatMoney(zakatDue)}`,
      `Zakat al-Fitr (${householdCount} person${householdCount === 1 ? '' : 's'}): ${formatMoney(fitrTotal)}`,
      hawlDate ? `Hawl Anniversary Date: ${hawlDate}` : ''
    ].filter(Boolean);

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {}
  };

  const handleSaveSnapshot = () => {
    const snap: ZakatSnapshot = {
      id: `${Date.now()}`,
      dateIso: new Date().toISOString(),
      currency: activeCurrency.code,
      nisabStandard,
      netWealth: netAssets,
      zakatDue,
      fitrTotal
    };
    const next = [snap, ...history].slice(0, 10);
    setHistory(next);
    try {
      localStorage.setItem(ZAKAT_HISTORY_KEY, JSON.stringify(next));
    } catch {}
    setSavedNotice('Calculation snapshot saved locally.');
    setTimeout(() => setSavedNotice(null), 2800);
  };

  const handleDeleteSnapshot = (id: string) => {
    const next = history.filter(item => item.id !== id);
    setHistory(next);
    try {
      localStorage.setItem(ZAKAT_HISTORY_KEY, JSON.stringify(next));
    } catch {}
  };

  const handleResetAll = () => {
    setCash(0);
    setBankSavings(0);
    setGold24Grams(0);
    setGold22Grams(0);
    setGold21Grams(0);
    setGold18Grams(0);
    setSilverGrams(0);
    setInvestments(0);
    setCryptoAssets(0);
    setBusinessInventory(0);
    setReceivables(0);
    setShortTermDebts(0);
  };

  const filteredCurrencies = CURRENCIES.filter(
    c =>
      !currencySearch ||
      c.code.toLowerCase().includes(currencySearch.toLowerCase()) ||
      c.name.toLowerCase().includes(currencySearch.toLowerCase())
  );

  return (
    <div
      data-keep-dark
      className="w-full min-w-0 max-w-4xl mx-auto p-3.5 sm:p-6 md:p-8 pb-20 sm:pb-8 rounded-2xl sm:rounded-3xl bg-gradient-to-br from-[#0b1829]/95 via-[#081b28]/95 to-[#06121e]/98 border border-white/10 shadow-2xl space-y-5 sm:space-y-6 text-white overflow-x-clip"
    >
      {/* Header + Global Currency Switcher */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-4 pb-4 sm:pb-5 border-b border-white/10">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-10 h-10 sm:w-12 sm:h-12 bg-brand-primary/15 border border-brand-primary/30 rounded-xl sm:rounded-2xl flex items-center justify-center text-brand-primary shrink-0">
            <Calculator className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0">
            <h3 className="text-lg sm:text-xl md:text-2xl font-black text-white tracking-tight leading-tight">
              Global Zakat Calculator
            </h3>
            <p className="text-[11px] sm:text-xs text-slate-300 leading-snug mt-0.5">
              Multi-currency Nisab · Karat gold & silver · Investments & Zakat al-Fitr
            </p>
          </div>
        </div>

        {/* Currency Selector + Refresh FX (Full-width & viewport-safe on mobile) */}
        <div className="relative flex items-center gap-2 w-full md:w-auto">
          <button
            type="button"
            onClick={() => setShowCurrencyPicker(prev => !prev)}
            className="flex-1 md:flex-none min-h-[44px] px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/15 flex items-center justify-between md:justify-start gap-2 text-xs font-bold text-white transition-colors cursor-pointer min-w-0"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-brand-primary font-mono shrink-0">{activeCurrency.code}</span>
              <span className="text-slate-300 truncate">· {activeCurrency.name}</span>
            </div>
            <ChevronDown size={15} className={`text-slate-400 shrink-0 transition-transform ${showCurrencyPicker ? 'rotate-180' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => refreshLiveFxRates(false)}
            disabled={fxLoading}
            title="Refresh live exchange rates"
            aria-label="Refresh live exchange rates"
            className="min-h-[44px] min-w-[44px] rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/15 flex items-center justify-center text-slate-300 hover:text-brand-primary transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw size={15} className={fxLoading ? 'animate-spin text-brand-primary' : ''} />
          </button>

          {showCurrencyPicker && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setShowCurrencyPicker(false)}
              />
              <div className="absolute left-0 right-0 md:left-auto md:right-0 top-full mt-2 md:w-80 rounded-2xl bg-[#09121f] border border-white/15 shadow-2xl z-50 overflow-hidden">
                <div className="p-2.5 border-b border-white/10">
                  <div className="flex items-center gap-2 bg-black/40 border border-white/10 rounded-xl px-2.5 py-2">
                    <Search size={13} className="text-slate-400 shrink-0" />
                    <input
                      type="text"
                      value={currencySearch}
                      onChange={(e) => setCurrencySearch(e.target.value)}
                      placeholder="Search currency (KES, SAR, GBP, PKR...)"
                      className="w-full bg-transparent text-xs text-white placeholder:text-slate-500 outline-none"
                      autoFocus
                    />
                  </div>
                </div>
                <div className="max-h-60 overflow-y-auto no-scrollbar p-1.5 space-y-0.5">
                  {filteredCurrencies.map(c => (
                    <button
                      type="button"
                      key={c.code}
                      onClick={() => handleSelectCurrency(c.code)}
                      className={`w-full min-h-[42px] flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                        c.code === currencyCode
                          ? 'bg-brand-primary/20 text-brand-primary font-bold'
                          : 'text-slate-200 hover:bg-white/5'
                      }`}
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono font-bold mr-2">{c.code}</span>
                        <span className="text-slate-300">{c.name}</span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">{c.symbol.trim()}</span>
                    </button>
                  ))}
                  {filteredCurrencies.length === 0 && (
                    <p className="py-5 text-center text-xs text-slate-400">No currencies found</p>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Mode Tabs — All 3 visible cleanly on mobile without clipping */}
      <div className="grid grid-cols-3 sm:flex sm:items-center gap-1.5 sm:gap-2">
        {[
          { id: 'mal', shortLabel: 'Al-Mal', label: 'Zakat al-Mal (2.5%)', icon: Scale },
          { id: 'fitr', shortLabel: 'Al-Fitr', label: 'Zakat al-Fitr (Eid)', icon: Users },
          { id: 'asnaf', shortLabel: '8 Asnaf', label: '8 Eligible Recipients', icon: HeartHandshake }
        ].map(tab => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              type="button"
              key={tab.id}
              onClick={() => setActiveTab(tab.id as 'mal' | 'fitr' | 'asnaf')}
              className={`min-h-[44px] px-2 sm:px-4 py-2 rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap transition-all cursor-pointer border ${
                active
                  ? 'bg-brand-primary text-brand-depth border-brand-primary shadow-md shadow-brand-primary/20'
                  : 'bg-white/[0.04] text-slate-300 border-white/10 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <Icon size={14} className="shrink-0" />
              <span className="sm:hidden">{tab.shortLabel}</span>
              <span className="hidden sm:inline">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'mal' && (
        <div className="space-y-5 sm:space-y-6">
          {/* Compact Live Summary Strip on Mobile so users see results immediately */}
          <div className="sm:hidden p-3.5 rounded-2xl bg-brand-primary/10 border border-brand-primary/30 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-wider text-brand-primary">Zakat Due (2.5%)</p>
              <p className="text-xl font-black text-white tabular-nums break-words leading-tight mt-0.5">
                {formatMoney(zakatDue)}
              </p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Nisab ({nisabStandard})</p>
              <p className={`text-xs font-black tabular-nums mt-0.5 ${isAboveNisab ? 'text-emerald-400' : 'text-amber-300'}`}>
                {isAboveNisab ? 'Eligible' : `${nisabProgressPct}%`}
              </p>
            </div>
          </div>

          {/* Nisab Standard & Metal Price Bar */}
          <div className="p-3.5 sm:p-5 rounded-2xl bg-black/25 border border-white/10 space-y-3.5 sm:space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-widest text-brand-primary">Nisab Threshold Standard</p>
                <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                  Silver Nisab helps more eligible people; Gold Nisab uses the {GOLD_NISAB_GRAMS}g benchmark.
                </p>
              </div>
              <div className="grid grid-cols-2 sm:flex items-center gap-1.5 bg-black/30 p-1 rounded-xl border border-white/10 w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  onClick={() => setNisabStandard('silver')}
                  className={`min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    nisabStandard === 'silver' ? 'bg-brand-primary text-brand-depth' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Silver ({silverNisabGrams}g)
                </button>
                <button
                  type="button"
                  onClick={() => setNisabStandard('gold')}
                  className={`min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    nisabStandard === 'gold' ? 'bg-brand-primary text-brand-depth' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Gold ({GOLD_NISAB_GRAMS}g)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3 pt-1">
              <div className="space-y-1 min-w-0">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block truncate">
                  24K Gold / g ({activeCurrency.code})
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={customGoldPerGram || ''}
                  onChange={(e) => setCustomGoldPerGram(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full min-h-[44px] bg-black/35 border border-white/10 rounded-xl px-3 text-sm font-bold text-white tabular-nums outline-none focus:border-brand-primary/60"
                />
              </div>

              <div className="space-y-1 min-w-0">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block truncate">
                  Silver / g ({activeCurrency.code})
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={customSilverPerGram || ''}
                  onChange={(e) => setCustomSilverPerGram(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full min-h-[44px] bg-black/35 border border-white/10 rounded-xl px-3 text-sm font-bold text-white tabular-nums outline-none focus:border-brand-primary/60"
                />
              </div>

              <div className="space-y-1 col-span-2 sm:col-span-1 min-w-0">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block truncate">
                  Silver Weight Standard
                </label>
                <select
                  value={silverWeightMode}
                  onChange={(e) => setSilverWeightMode(e.target.value as '612.36' | '595')}
                  className="w-full min-h-[44px] bg-[#0a1624] border border-white/10 rounded-xl px-3 text-xs font-bold text-white outline-none focus:border-brand-primary/60"
                >
                  <option value="612.36">612.36g (Hanafi)</option>
                  <option value="595">595g (Classical)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-1.5 text-[11px] text-slate-400 pt-1">
              <span className="break-words">
                1 USD ≈ <strong className="text-slate-200 font-mono">{currentFxRate.toLocaleString(undefined, { maximumFractionDigits: 3 })} {activeCurrency.code}</strong>
                {fxUpdatedAt ? ` · Live FX (${fxUpdatedAt})` : ' · Offline benchmark rate'}
              </span>
              <span className="tabular-nums break-words">
                Silver: <strong className="text-slate-200">{formatMoney(silverNisabValue)}</strong> · Gold: <strong className="text-slate-200">{formatMoney(goldNisabValue)}</strong>
              </span>
            </div>
          </div>

          {/* 1. Liquid Cash & Savings */}
          <div className="space-y-3">
            <h4 className="text-xs font-black uppercase tracking-widest text-slate-300">1. Cash & Bank Accounts ({activeCurrency.code})</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-400 block">Cash on Hand</label>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={cash || ''}
                  onChange={(e) => setCash(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full min-h-[48px] bg-black/30 border border-white/10 rounded-xl px-3.5 sm:px-4 text-white text-base font-bold outline-none focus:border-brand-primary/60 tabular-nums"
                  placeholder="0"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-400 block">Checking & Savings Balances</label>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={bankSavings || ''}
                  onChange={(e) => setBankSavings(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full min-h-[48px] bg-black/30 border border-white/10 rounded-xl px-3.5 sm:px-4 text-white text-base font-bold outline-none focus:border-brand-primary/60 tabular-nums"
                  placeholder="0"
                />
              </div>
            </div>
          </div>

          {/* 2. Gold by Karat Purity & Silver */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-black uppercase tracking-widest text-slate-300">2. Gold & Silver Weight (Grams)</h4>
              <span className="text-xs font-mono text-amber-300 tabular-nums">
                Metals: {formatMoney(goldValue + silverValue)}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 sm:gap-3">
              {[
                { label: '24K Gold (g)', val: gold24Grams, set: setGold24Grams, spanFullMobile: false },
                { label: '22K Gold (g)', val: gold22Grams, set: setGold22Grams, spanFullMobile: false },
                { label: '21K Gold (g)', val: gold21Grams, set: setGold21Grams, spanFullMobile: false },
                { label: '18K Gold (g)', val: gold18Grams, set: setGold18Grams, spanFullMobile: false },
                { label: 'Silver (g)', val: silverGrams, set: setSilverGrams, spanFullMobile: true }
              ].map((m) => (
                <div key={m.label} className={`space-y-1.5 min-w-0 ${m.spanFullMobile ? 'col-span-2 sm:col-span-1' : ''}`}>
                  <label className="text-[11px] font-bold text-slate-400 block truncate">{m.label}</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={m.val || ''}
                    onChange={(e) => m.set(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full min-h-[46px] bg-black/30 border border-white/10 rounded-xl px-3 text-white text-base sm:text-sm font-bold outline-none focus:border-brand-primary/60 tabular-nums"
                    placeholder="0"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* 3. Investments, Business & Deductions */}
          <div className="space-y-3">
            <h4 className="text-xs font-black uppercase tracking-widest text-slate-300">3. Investments, Business & Deductions ({activeCurrency.code})</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <label className="text-[11px] font-bold text-slate-400">Stocks, Funds & Halal Investments</label>
                  <select
                    value={investmentZakatablePct}
                    onChange={(e) => setInvestmentZakatablePct(Number(e.target.value))}
                    className="bg-[#0a1624] border border-white/15 rounded-lg px-2 py-1 text-[10px] font-bold text-brand-primary outline-none max-w-full"
                    title="Choose 100% for active trading or 25% proxy for long-term equity funds"
                  >
                    <option value={100}>100% (Active Trading)</option>
                    <option value={25}>25% (Long-Term)</option>
                  </select>
                </div>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={investments || ''}
                  onChange={(e) => setInvestments(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full min-h-[48px] bg-black/30 border border-white/10 rounded-xl px-3.5 sm:px-4 text-white text-base font-bold outline-none focus:border-brand-primary/60 tabular-nums"
                  placeholder="0"
                />
              </div>

              <div className="space-y-1.5 min-w-0">
                <label className="text-[11px] font-bold text-slate-400 block">Digital / Crypto Assets (Market Value)</label>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={cryptoAssets || ''}
                  onChange={(e) => setCryptoAssets(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full min-h-[48px] bg-black/30 border border-white/10 rounded-xl px-3.5 sm:px-4 text-white text-base font-bold outline-none focus:border-brand-primary/60 tabular-nums"
                  placeholder="0"
                />
              </div>

              <div className="space-y-1.5 min-w-0">
                <label className="text-[11px] font-bold text-slate-400 block">Business Trade Inventory & Stock</label>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={businessInventory || ''}
                  onChange={(e) => setBusinessInventory(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full min-h-[48px] bg-black/30 border border-white/10 rounded-xl px-3.5 sm:px-4 text-white text-base font-bold outline-none focus:border-brand-primary/60 tabular-nums"
                  placeholder="0"
                />
              </div>

              <div className="space-y-1.5 min-w-0">
                <label className="text-[11px] font-bold text-slate-400 block">Strong Receivables (Owed to You)</label>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={receivables || ''}
                  onChange={(e) => setReceivables(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full min-h-[48px] bg-black/30 border border-white/10 rounded-xl px-3.5 sm:px-4 text-white text-base font-bold outline-none focus:border-brand-primary/60 tabular-nums"
                  placeholder="0"
                />
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <label className="text-[11px] font-bold text-rose-300 block">
                Deductible Short-Term Debts & Immediate Bills Due Now
              </label>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                value={shortTermDebts || ''}
                onChange={(e) => setShortTermDebts(Math.max(0, Number(e.target.value) || 0))}
                className="w-full min-h-[48px] bg-rose-950/20 border border-rose-400/25 rounded-xl px-3.5 sm:px-4 text-white text-base font-bold outline-none focus:border-rose-400/60 tabular-nums"
                placeholder="0"
              />
            </div>
          </div>

          {/* Summary Result Card */}
          <div className="p-4 sm:p-6 rounded-2xl bg-black/30 border border-white/10 space-y-4">
            <div className="space-y-2">
              <div className="flex flex-wrap justify-between items-center gap-1.5 text-xs">
                <span className="text-slate-400 font-bold">
                  Nisab ({nisabStandard === 'silver' ? `Silver ${silverNisabGrams}g` : `Gold ${GOLD_NISAB_GRAMS}g`})
                </span>
                <span className="font-mono font-bold text-amber-300 tabular-nums break-words">{formatMoney(activeNisabValue)}</span>
              </div>
              <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${isAboveNisab ? 'bg-emerald-400' : 'bg-amber-400'}`}
                  style={{ width: `${nisabProgressPct}%` }}
                />
              </div>
              <div className="flex justify-between items-center text-[11px] leading-relaxed">
                <span className={isAboveNisab ? 'text-emerald-400 font-bold' : 'text-slate-400'}>
                  {isAboveNisab
                    ? 'Net wealth meets Nisab — Zakat al-Mal (2.5%) applies after 1 lunar year (Hawl).'
                    : `${nisabProgressPct}% of Nisab threshold reached — no Zakat al-Mal required yet.`}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-3 border-t border-white/10 text-sm">
              <div className="min-w-0 p-2.5 sm:p-0 rounded-xl bg-white/[0.03] sm:bg-transparent">
                <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Total Assets</p>
                <p className="text-sm sm:text-lg font-black text-white tabular-nums break-words mt-0.5">{formatMoney(totalAssets)}</p>
              </div>
              <div className="min-w-0 p-2.5 sm:p-0 rounded-xl bg-white/[0.03] sm:bg-transparent">
                <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Net Wealth</p>
                <p className="text-sm sm:text-lg font-black text-white tabular-nums break-words mt-0.5">{formatMoney(netAssets)}</p>
              </div>
              <div className="col-span-2 sm:col-span-1 sm:text-right min-w-0 p-3 sm:p-0 rounded-xl bg-brand-primary/10 sm:bg-transparent border border-brand-primary/25 sm:border-0">
                <p className="text-[10px] uppercase tracking-wider text-brand-primary font-black">Zakat Due (2.5%)</p>
                <p className="text-2xl sm:text-3xl font-black text-brand-primary tabular-nums break-words mt-0.5">{formatMoney(zakatDue)}</p>
              </div>
            </div>

            {/* Hawl Anniversary + Actions */}
            <div className="pt-3 border-t border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-col xs:flex-row sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
                <div className="flex items-center gap-2">
                  <Calendar size={15} className="text-brand-primary shrink-0" />
                  <label className="text-xs font-semibold text-slate-300 whitespace-nowrap">Hawl Date:</label>
                </div>
                <input
                  type="date"
                  value={hawlDate}
                  onChange={(e) => setHawlDate(e.target.value)}
                  className="w-full sm:w-auto min-h-[42px] bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-white outline-none focus:border-brand-primary"
                />
              </div>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto">
                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveSnapshot}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <BookmarkCheck size={14} className="text-brand-primary" />
                  <span>Save</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetAll}
                  className="col-span-2 sm:col-span-1 min-h-[44px] px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-rose-500/15 border border-white/10 text-xs font-bold text-slate-300 hover:text-rose-200 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw size={14} />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            {savedNotice && (
              <p className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                <Check size={14} /> {savedNotice}
              </p>
            )}
          </div>

          {/* Saved History Snapshots */}
          {history.length > 0 && (
            <div className="space-y-2.5">
              <h4 className="text-[11px] font-black uppercase tracking-widest text-slate-400">Saved Zakat History</h4>
              <div className="space-y-2">
                {history.map(item => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-black/25 border border-white/10 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-white">
                        {new Date(item.dateIso).toLocaleDateString()} · {item.currency} ({item.nisabStandard})
                      </p>
                      <p className="text-slate-400 tabular-nums">
                        Net: {item.netWealth.toLocaleString()} · Zakat: {item.zakatDue.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteSnapshot(item.id)}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-rose-400 cursor-pointer"
                      title="Delete snapshot"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'fitr' && (
        <div className="space-y-5">
          <div className="p-4 sm:p-5 rounded-2xl bg-black/25 border border-white/10 space-y-5">
            <div className="space-y-1">
              <h4 className="text-base font-black text-white flex items-center gap-2">
                <Users size={18} className="text-brand-primary shrink-0" />
                <span>Zakat al-Fitr Calculator ({activeCurrency.code})</span>
              </h4>
              <p className="text-xs text-slate-300 leading-relaxed">
                Obligatory before the Eid al-Fitr prayer on behalf of every member of the household, based on one Sa’ (~2.5–3 kg of staple grain or local monetary equivalent).
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300 block">Household Members (Including Dependents)</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={householdCount || ''}
                  onChange={(e) => setHouseholdCount(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                  className="w-full min-h-[48px] bg-black/35 border border-white/10 rounded-xl px-4 text-white text-lg font-bold tabular-nums outline-none focus:border-brand-primary/60"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300 block">Rate per Person ({activeCurrency.code})</label>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={fitrPerPerson || ''}
                  onChange={(e) => setFitrPerPerson(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full min-h-[48px] bg-black/35 border border-white/10 rounded-xl px-4 text-white text-lg font-bold tabular-nums outline-none focus:border-brand-primary/60"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-widest text-brand-primary">Total Zakat al-Fitr Due</p>
                <p className="text-2xl sm:text-3xl font-black text-white tabular-nums break-words mt-0.5">{formatMoney(fitrTotal)}</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'asnaf' && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-emerald-950/35 border border-emerald-500/25 space-y-1">
            <p className="text-[10px] font-black uppercase tracking-widest text-emerald-300">Surah At-Tawbah 9:60</p>
            <p className="text-xs text-slate-200 leading-relaxed">
              Zakat expenditures are strictly designated by the Qur’an for eight eligible categories (Asnaf):
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {ASNAF_RECIPIENTS.map(cat => (
              <div key={cat.num} className="p-4 rounded-2xl bg-black/25 border border-white/10 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-brand-primary">#{cat.num} · {cat.title}</span>
                  <span className="arabic-text text-sm font-bold text-amber-300">{cat.arabic}</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{cat.desc}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Guidance Footer */}
      <div className="flex gap-3 text-sky-300/90 pt-1">
        <Info size={18} className="shrink-0 mt-0.5" />
        <p className="text-xs font-medium leading-relaxed">
          Zakat al-Mal is obligatory when net eligible wealth meets or exceeds the Nisab for one full Hijri (lunar) year. Consult a trusted local scholar for complex business partnerships or agricultural Zakat.
        </p>
      </div>
    </div>
  );
}

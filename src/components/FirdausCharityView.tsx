import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDown,
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  CreditCard,
  ExternalLink,
  HeartHandshake,
  Lock,
  Mail,
  Megaphone,
  MessageCircle,
  Phone,
  Printer,
  Settings,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import FirdawsLogo from './FirdawsLogo';
import { FIRDAUS_DEFAULT_MEDIA, resolveFirdausCampaignImage } from './firdausMedia';
import { getStoredCoins } from './CoinShopModal';
import { FIRDAUS_CHARITY_PAYMENT_URL, openFirdausDonationCheckout } from '../config/paymentLinks';
import {
  CampaignCategory,
  DonationCurrency,
  DonationFrequency,
  DonationIntention,
  DonationPaymentMethod,
  FIRDAUS_CATEGORY_META,
  FIRDAUS_CURRENCY_META,
  FIRDAUS_DONATION_PAYTRUST_URL,
  FirdausCharityCampaign,
  FirdausCharityConfig,
  FirdausCharityDonation,
  FirdausFieldUpdate,
  firdausCharityService,
} from '../services/firdausCharityService';

interface FirdausCharityViewProps {
  currentUser?: any;
  addHasanat?: (amount: number) => void;
  onBack?: () => void;
  onOpenChatRoom?: () => void;
  embedded?: boolean;
}

const GENERAL_FUND_ID = 'general_fund';
const GENERAL_FUND_TITLE = 'Where Most Needed — General Relief Fund';
const COIN_PRESETS = [100, 250, 500, 1000, 2500];

const INTENTIONS: Array<{ id: DonationIntention; label: string }> = [
  { id: 'sadaqah', label: 'Sadaqah' },
  { id: 'zakat', label: 'Zakat' },
  { id: 'jariyah', label: 'Jariyah' },
  { id: 'lillah', label: 'Lillah' },
];

const PAYMENT_OPTIONS: Array<{
  id: DonationPaymentMethod;
  label: string;
  sublabel: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}> = [
  { id: 'paytrust', label: 'PayTrust', sublabel: 'Card & online', icon: CreditCard },
  { id: 'mobile_money_mtn', label: 'MTN MoMo', sublabel: 'Mobile money', icon: Smartphone },
  { id: 'mobile_money_airtel', label: 'Airtel Money', sublabel: 'Mobile money', icon: Smartphone },
  { id: 'bank_transfer', label: 'Bank / SWIFT', sublabel: 'Direct wire', icon: Building2 },
  { id: 'noor_coins', label: 'Noor Coins', sublabel: 'In-app balance', icon: Coins },
];

const STEWARDSHIP_ROWS = [
  { label: 'Direct Humanitarian Relief', pct: 88, detail: 'Water boreholes, food parcels, tuition fees, medical aid, and masjid materials.' },
  { label: 'Local Logistics & Field Delivery', pct: 7, detail: 'Transport to rural districts, site engineering, and safe local warehousing.' },
  { label: 'Verification & Donor Reporting', pct: 5, detail: 'Auditing receipts, field photo updates, and partner platform operations.' },
];

const safeHttpsUrl = (raw?: string): string => {
  const clean = (raw || '').trim();
  if (!clean.startsWith('https://') || /[\r\n\0]/.test(clean)) return '';
  return clean;
};

const formatCurrencyValue = (amount: number, currency: DonationCurrency): string => {
  const meta = FIRDAUS_CURRENCY_META[currency];
  if (!Number.isFinite(amount) || amount <= 0) return `${meta.symbol}0`;
  const formatted =
    currency === 'UGX' || currency === 'KES'
      ? Math.round(amount).toLocaleString()
      : amount.toLocaleString(undefined, { minimumFractionDigits: amount % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 });
  return `${meta.symbol}${formatted}`;
};

const estimateImpactLine = (usd: number, customImpact?: string): string => {
  if (customImpact && customImpact.trim()) return customImpact.trim();
  if (usd >= 250) return 'Funds a major share of solar clean-water piping and borehole pump hardware.';
  if (usd >= 100) return 'Sponsors a term of orphan tuition, school uniform, books, and warm lunches.';
  if (usd >= 50) return 'Provides a staple food parcel sustaining a vulnerable family for one month.';
  if (usd >= 25) return 'Expands safe daily drinking-water access for an entire rural household.';
  if (usd >= 10) return 'Supplies nutritious warm meals and Quran notebooks for a student.';
  return 'Every sincere Sadaqah combines directly with community relief efforts.';
};

const formatDateShort = (raw: any): string => {
  if (!raw) return 'Recently';
  const d =
    typeof raw === 'string' || typeof raw === 'number'
      ? new Date(raw)
      : typeof raw?.seconds === 'number'
        ? new Date(raw.seconds * 1000)
        : null;
  if (!d || Number.isNaN(d.getTime())) return 'Recently';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

export default function FirdausCharityView({
  currentUser,
  addHasanat,
  onBack,
  onOpenChatRoom,
  embedded = false,
}: FirdausCharityViewProps) {
  const navigate = useNavigate();
  const givePanelRef = useRef<HTMLDivElement | null>(null);
  const logoTapRef = useRef<{ count: number; lastTs: number }>({ count: 0, lastTs: 0 });

  const [config, setConfig] = useState<FirdausCharityConfig>(() => firdausCharityService.getCachedConfig());
  const [campaigns, setCampaigns] = useState<FirdausCharityCampaign[]>(() =>
    firdausCharityService.getCachedCampaigns()
  );
  const [updates, setUpdates] = useState<FirdausFieldUpdate[]>(() => firdausCharityService.getCachedUpdates());
  const [firestoreDonations, setFirestoreDonations] = useState<FirdausCharityDonation[]>([]);
  const [serverDonations, setServerDonations] = useState<FirdausCharityDonation[]>([]);
  const [canManagePortal, setCanManagePortal] = useState(false);

  const [categoryFilter, setCategoryFilter] = useState<'all' | CampaignCategory>('all');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Donation Checkout Console state
  const [selectedCauseId, setSelectedCauseId] = useState<string>(GENERAL_FUND_ID);
  const [intention, setIntention] = useState<DonationIntention>('sadaqah');
  const [frequency, setFrequency] = useState<DonationFrequency>('one_time');
  const [paymentMethod, setPaymentMethod] = useState<DonationPaymentMethod>('paytrust');
  const [currency, setCurrency] = useState<DonationCurrency>('USD');
  const [amountInput, setAmountInput] = useState<string>('25');
  const [coinsInput, setCoinsInput] = useState<string>('500');
  const [coinBalance, setCoinBalance] = useState<number>(() => getStoredCoins(currentUser));
  const [donorName, setDonorName] = useState<string>(() => currentUser?.displayName || '');
  const [donorEmail, setDonorEmail] = useState<string>(() => currentUser?.email || '');
  const [donorPhone, setDonorPhone] = useState<string>('');
  const [anonymous, setAnonymous] = useState<boolean>(false);
  const [transactionRef, setTransactionRef] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string>('');
  const [receipt, setReceipt] = useState<{ donation: FirdausCharityDonation; checkoutUrl?: string } | null>(null);

  useEffect(() => {
    setCoinBalance(getStoredCoins(currentUser));
    setDonorName(currentUser?.displayName || '');
    setDonorEmail(currentUser?.email || '');
    setReceipt(null);
    setFormError('');
  }, [currentUser?.uid]);

  useEffect(() => {
    const unsubCfg = firdausCharityService.subscribeConfig(setConfig);
    const unsubCamp = firdausCharityService.subscribeCampaigns(setCampaigns);
    const unsubDon = firdausCharityService.subscribeDonations(currentUser?.uid, false, setFirestoreDonations);
    const refreshExtras = () => {
      setCoinBalance(getStoredCoins(currentUser));
      setUpdates(firdausCharityService.getCachedUpdates());
    };
    void firdausCharityService.fetchPublicFromServer().then((snap) => {
      if (snap?.updates) setUpdates(snap.updates);
    });
    void firdausCharityService.fetchMyDonations().then(setServerDonations);
    void firdausCharityService.checkManagerAccess().then((status) => {
      const localAdmin = currentUser?.role === 'admin' || currentUser?.isAdmin === true;
      setCanManagePortal(Boolean(localAdmin || status.canAccessDirectly));
    });
    window.addEventListener('sanctuary_firdaus_updated', refreshExtras);
    window.addEventListener('sanctuary_coins_updated', refreshExtras);
    return () => {
      unsubCfg();
      unsubCamp();
      unsubDon();
      window.removeEventListener('sanctuary_firdaus_updated', refreshExtras);
      window.removeEventListener('sanctuary_coins_updated', refreshExtras);
    };
  }, [currentUser]);

  // Invisible keyboard shortcut Ctrl+Shift+C to open standalone Firdaus Partner Portal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        navigate('/firdaus-manage');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate]);

  const handleSecretLogoTap = () => {
    const now = Date.now();
    const state = logoTapRef.current;
    if (now - state.lastTs > 2200) {
      logoTapRef.current = { count: 1, lastTs: now };
    } else {
      const next = state.count + 1;
      logoTapRef.current = { count: next, lastTs: now };
      if (next >= 5) {
        logoTapRef.current = { count: 0, lastTs: 0 };
        navigate('/firdaus-manage');
      }
    }
  };

  const visibleCampaigns = useMemo(() => campaigns.filter((c) => c.status !== 'paused'), [campaigns]);
  const activeCampaigns = useMemo(() => campaigns.filter((c) => c.status === 'active'), [campaigns]);

  useEffect(() => {
    if (selectedCauseId === GENERAL_FUND_ID && activeCampaigns.length > 0) {
      // Keep default pre-selected on the top featured drive if user hasn't picked one yet
      setSelectedCauseId(activeCampaigns[0].id);
    } else if (
      selectedCauseId !== GENERAL_FUND_ID &&
      !activeCampaigns.some((c) => c.id === selectedCauseId)
    ) {
      setSelectedCauseId(GENERAL_FUND_ID);
    }
  }, [activeCampaigns, selectedCauseId]);

  const availableCategories = useMemo(() => {
    const set = new Set<CampaignCategory>();
    for (const c of visibleCampaigns) set.add(c.category);
    return Array.from(set);
  }, [visibleCampaigns]);

  const filteredCampaigns = useMemo(() => {
    if (categoryFilter === 'all') return visibleCampaigns;
    return visibleCampaigns.filter((c) => c.category === categoryFilter);
  }, [visibleCampaigns, categoryFilter]);

  const allowedCurrencies = useMemo<DonationCurrency[]>(() => {
    const list = config.acceptedCurrencies;
    if (Array.isArray(list) && list.length > 0) return list;
    return ['USD', 'UGX', 'GBP', 'EUR', 'KES'];
  }, [config.acceptedCurrencies]);

  useEffect(() => {
    if (!allowedCurrencies.includes(currency)) {
      const fallback = allowedCurrencies[0] || 'USD';
      setCurrency(fallback);
      setAmountInput(String(FIRDAUS_CURRENCY_META[fallback].presets[1] || 25));
    }
  }, [allowedCurrencies, currency]);

  const selectedCampaign = useMemo(
    () => activeCampaigns.find((c) => c.id === selectedCauseId) || null,
    [activeCampaigns, selectedCauseId]
  );

  const selectedCauseTarget = selectedCampaign
    ? { id: selectedCampaign.id, title: selectedCampaign.title }
    : { id: GENERAL_FUND_ID, title: GENERAL_FUND_TITLE };

  const numericAmount = Math.max(0, Number(amountInput) || 0);
  const currencyMeta = FIRDAUS_CURRENCY_META[currency];
  const equivalentUsd = currency === 'USD' ? numericAmount : Number((numericAmount / currencyMeta.perUsd).toFixed(2));
  const numericCoins = Math.max(0, Math.floor(Number(coinsInput) || 0));
  const payTrustBaseUrl = safeHttpsUrl(config.donationUrl) || FIRDAUS_CHARITY_PAYMENT_URL || FIRDAUS_DONATION_PAYTRUST_URL;
  const whatsappHref = safeHttpsUrl(config.whatsappLink);

  const recentContributions = useMemo(() => {
    const map = new Map<string, FirdausCharityDonation>();
    for (const d of firestoreDonations) if (d?.id) map.set(d.id, d);
    for (const d of serverDonations) if (d?.id) map.set(d.id, d);
    return Array.from(map.values())
      .sort((a, b) => {
        const ta = typeof a.createdAt === 'string' ? Date.parse(a.createdAt) : (a.createdAt?.seconds || 0) * 1000;
        const tb = typeof b.createdAt === 'string' ? Date.parse(b.createdAt) : (b.createdAt?.seconds || 0) * 1000;
        return tb - ta;
      })
      .slice(0, 6);
  }, [firestoreDonations, serverDonations]);

  const overallPct = Math.min(100, Math.round(((config.totalRaisedUsd || 0) / Math.max(1, config.totalGoalUsd || 1)) * 100));

  const scrollToGivePanel = () => {
    givePanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSelectCurrency = (next: DonationCurrency) => {
    setCurrency(next);
    setAmountInput(String(FIRDAUS_CURRENCY_META[next].presets[1] || FIRDAUS_CURRENCY_META[next].presets[0]));
    setFormError('');
  };

  const handleCopyValue = async (key: string, value: string) => {
    if (!value.trim()) return;
    try {
      await navigator.clipboard.writeText(value.trim());
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000);
    } catch {
      // clipboard unavailable
    }
  };

  const handleOpenChat = () => {
    if (onOpenChatRoom) {
      onOpenChatRoom();
      return;
    }
    navigate('/chat', { state: { roomId: 'group_firdaws_charity', roomName: config.groupTitle } });
  };

  const handleSubmitDonation = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (config.isPaused) {
      setFormError('Donations are temporarily paused by Firdaus Charity Organisation.');
      return;
    }

    setSubmitting(true);
    try {
      if (paymentMethod === 'noor_coins') {
        const res = await firdausCharityService.submitCoinDonation({
          campaign: selectedCauseTarget,
          user: currentUser,
          coinsAmount: numericCoins,
          intention,
          donorName,
          donorEmail,
          anonymous,
          note,
        });
        if (!res.success || !res.donation) {
          setFormError(res.message);
          return;
        }
        setCoinBalance(getStoredCoins(currentUser));
        addHasanat?.(100);
        setReceipt({ donation: res.donation });
        setNote('');
        void firdausCharityService.fetchMyDonations().then(setServerDonations);
        return;
      }

      if (!Number.isFinite(equivalentUsd) || equivalentUsd < 1) {
        setFormError(`Please enter an amount equal to at least $1 USD (about ${formatCurrencyValue(Math.ceil(currencyMeta.perUsd), currency)}).`);
        return;
      }

      const res = await firdausCharityService.submitFinancialPledge({
        campaign: selectedCauseTarget,
        user: currentUser,
        amountUsd: equivalentUsd,
        displayAmount: numericAmount,
        currency,
        intention,
        frequency,
        paymentMethod,
        donorName,
        donorEmail,
        donorPhone,
        anonymous,
        transactionRef,
        note,
      });

      if (!res.success || !res.donation) {
        setFormError(res.message);
        return;
      }

      let checkoutUrl: string | undefined;
      if (paymentMethod === 'paytrust') {
        checkoutUrl = openFirdausDonationCheckout({
          baseUrl: payTrustBaseUrl,
          amountUsd: equivalentUsd,
          reference: res.referenceCode || res.donationId,
        });
      }

      setReceipt({ donation: res.donation, checkoutUrl });
      setTransactionRef('');
      setNote('');
      void firdausCharityService.fetchMyDonations().then(setServerDonations);
    } catch (err: any) {
      setFormError(err?.message || 'Unable to process donation right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const hasBankDetails = Boolean(config.bankName?.trim() || config.bankAccountNumber?.trim());

  return (
    <div className={`w-full bg-[#06131a] text-slate-100 ${embedded ? '' : 'min-h-screen pb-24'}`}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 pt-5 sm:pt-8 space-y-10 sm:space-y-14">
        {/* Top Utility Bar */}
        {(!embedded || canManagePortal) && (
          <div className="flex items-center justify-between gap-3">
            {onBack && !embedded ? (
              <button
                type="button"
                onClick={onBack}
                className="min-h-[38px] px-3 rounded-lg border border-white/15 text-xs font-semibold text-slate-200 hover:bg-white/5 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft size={14} />
                <span>Back</span>
              </button>
            ) : (
              <div />
            )}

            {canManagePortal && (
              <button
                type="button"
                onClick={() => navigate('/firdaus-manage')}
                className="min-h-[38px] px-3.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Settings size={13} />
                <span>Manage Firdaus</span>
              </button>
            )}
          </div>
        )}

        {/* Editorial Hero Split */}
        <section className="grid grid-cols-1 lg:grid-cols-12 items-stretch gap-8 lg:gap-12">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
            <div className="flex items-center gap-3.5">
              <button
                type="button"
                onClick={handleSecretLogoTap}
                aria-label="Firdaus Charity Organisation emblem"
                className="shrink-0 focus:outline-none cursor-default"
              >
                <FirdawsLogo variant="icon" size="md" dark />
              </button>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-emerald-400">
                {config.isVerified ? 'Verified Humanitarian Partner' : 'Humanitarian Partner'}
                {config.tagline ? (
                  <>
                    <span className="text-white/30 mx-2">·</span>
                    <span className="text-[#d4af37]">{config.tagline}</span>
                  </>
                ) : null}
              </p>
            </div>

            <h1 className="font-serif text-4xl sm:text-5xl lg:text-[3.35rem] font-semibold text-white leading-[1.08] tracking-tight [text-wrap:balance]">
              {config.groupTitle}
            </h1>

            <p className="text-base text-slate-300 leading-relaxed max-w-xl">
              {config.description}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={scrollToGivePanel}
                className="min-h-[46px] px-6 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors"
              >
                <span>Donate Now</span>
                <ArrowDown size={15} />
              </button>

              <button
                type="button"
                onClick={handleOpenChat}
                className="min-h-[46px] px-5 rounded-lg border border-white/20 hover:bg-white/5 text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors"
              >
                <MessageCircle size={15} />
                <span>Open Group Chat</span>
              </button>
            </div>

            {config.chatLocked && (
              <p className="text-xs text-amber-300/90 inline-flex items-center gap-1.5">
                <Lock size={12} />
                <span>Group chat is currently in official broadcast mode.</span>
              </p>
            )}
          </div>

          <div className="lg:col-span-6 relative rounded-2xl overflow-hidden bg-[#091b24] border border-white/10 min-h-[260px] sm:min-h-[340px] lg:min-h-[420px]">
            {heroImgFailed ? (
              <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center text-slate-400">
                <HeartHandshake size={40} className="text-emerald-400/70 mb-3" />
                <p className="font-serif text-lg text-white">{config.groupTitle}</p>
              </div>
            ) : (
              <>
                <img
                  src={FIRDAUS_DEFAULT_MEDIA.heroWater}
                  alt="Solar-powered clean water borehole serving a rural community"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#06131a]/85 via-[#06131a]/15 to-transparent" />
                <figcaption className="absolute bottom-4 left-5 right-5 text-xs font-serif italic text-slate-200/90">
                  Solar-powered clean water station delivering safe daily drinking water across Eastern Uganda.
                </figcaption>
              </>
            )}
          </div>
        </section>

        {/* 4-Column Hairline Metrics Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 border-y border-white/10 divide-y lg:divide-y-0 lg:divide-x divide-white/10">
          <div className="py-5 pr-5 space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">Verified Relief Raised</p>
            <p className="text-2xl sm:text-3xl font-serif font-semibold text-white tabular-nums">
              ${Number(config.totalRaisedUsd || 0).toLocaleString()}
            </p>
            <div className="space-y-1 max-w-[200px]">
              <div className="h-1 bg-white/10 rounded-full overflow-hidden">
                <div className="h-full bg-emerald-400" style={{ width: `${overallPct}%` }} />
              </div>
              <p className="text-[11px] text-slate-400 tabular-nums">
                {overallPct}% of ${Number(config.totalGoalUsd || 0).toLocaleString()} annual goal
              </p>
            </div>
          </div>

          <div className="py-5 pl-5 lg:px-7 space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">Lives Impacted</p>
            <p className="text-2xl sm:text-3xl font-serif font-semibold text-white tabular-nums">
              {Number(config.beneficiariesCount || 0).toLocaleString()}+
            </p>
            <p className="text-[11px] text-slate-400">Households, orphans &amp; students</p>
          </div>

          <div className="py-5 pr-5 lg:px-7 space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">Noor Coins Given</p>
            <p className="text-2xl sm:text-3xl font-serif font-semibold text-[#d4af37] tabular-nums">
              {Number(config.totalCoinsDonated || 0).toLocaleString()}
            </p>
            <p className="text-[11px] text-slate-400">In-app community contributions</p>
          </div>

          <div className="py-5 pl-5 lg:pl-7 space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">Active Drives</p>
            <p className="text-2xl sm:text-3xl font-serif font-semibold text-emerald-400 tabular-nums">
              {activeCampaigns.length}
            </p>
            <p className="text-[11px] text-slate-400">Open for direct support</p>
          </div>
        </section>

        {/* Pinned Official Announcement */}
        {config.bannerAnnouncement?.trim() && (
          <div className="py-4 px-5 border-y border-[#d4af37]/25 bg-[#d4af37]/[0.05] flex items-start gap-3">
            <Megaphone size={16} className="text-[#d4af37] shrink-0 mt-0.5" />
            <p className="text-sm text-slate-200 leading-relaxed">{config.bannerAnnouncement}</p>
          </div>
        )}

        {/* Asymmetric Main Split: Drives & Accountability Left, Donation Console Right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* LEFT COLUMN */}
          <div className="lg:col-span-7 space-y-14 min-w-0">
            {/* Active Humanitarian Drives */}
            <section className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-400">
                    Current Appeals
                  </p>
                  <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-white mt-1">
                    Active Humanitarian Drives
                  </h2>
                </div>
              </div>

              {availableCategories.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('all')}
                    className={`min-h-[34px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      categoryFilter === 'all'
                        ? 'bg-white text-slate-950'
                        : 'border border-white/15 text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    All Causes
                  </button>
                  {availableCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`min-h-[34px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        categoryFilter === cat
                          ? 'bg-white text-slate-950'
                          : 'border border-white/15 text-slate-300 hover:bg-white/5'
                      }`}
                    >
                      {FIRDAUS_CATEGORY_META[cat]?.label || cat}
                    </button>
                  ))}
                </div>
              )}

              {filteredCampaigns.length === 0 ? (
                <p className="py-10 border-y border-white/10 text-sm text-slate-400">
                  No drives are currently published in this category. You may still give to the General Relief Fund.
                </p>
              ) : (
                <div className="space-y-10">
                  {filteredCampaigns.map((camp) => {
                    const pct = Math.min(100, Math.round(((camp.raisedUsd || 0) / Math.max(1, camp.goalUsd)) * 100));
                    const isSelected = selectedCauseId === camp.id;
                    const isCompleted = camp.status === 'completed';
                    const imgSrc = resolveFirdausCampaignImage(camp.imageUrl, camp.category, camp.id);
                    return (
                      <article
                        key={camp.id}
                        className="pb-10 border-b border-white/10 space-y-4 last:border-b-0 last:pb-0"
                      >
                        <div className="aspect-[16/9] w-full rounded-xl overflow-hidden bg-[#091b24] border border-white/10">
                          {failedImages[camp.id] ? (
                            <div className="w-full h-full flex items-center justify-center text-slate-500">
                              <HeartHandshake size={32} />
                            </div>
                          ) : (
                            <img
                              src={imgSrc}
                              alt={camp.title}
                              referrerPolicy="no-referrer"
                              onError={() => setFailedImages((prev) => ({ ...prev, [camp.id]: true }))}
                              className="w-full h-full object-cover"
                            />
                          )}
                        </div>

                        <div className="space-y-2.5">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                            <span className="text-emerald-400">
                              {FIRDAUS_CATEGORY_META[camp.category]?.label || camp.category}
                            </span>
                            {camp.location ? (
                              <>
                                <span className="text-white/25 mx-2">·</span>
                                <span>{camp.location}</span>
                              </>
                            ) : null}
                            {camp.featured && !isCompleted && (
                              <>
                                <span className="text-white/25 mx-2">·</span>
                                <span className="text-[#d4af37]">Priority Appeal</span>
                              </>
                            )}
                            {isCompleted && (
                              <>
                                <span className="text-white/25 mx-2">·</span>
                                <span className="text-emerald-300">Goal Completed</span>
                              </>
                            )}
                          </p>

                          <h3 className="font-serif text-xl sm:text-2xl font-semibold text-white leading-snug">
                            {camp.title}
                          </h3>

                          <p className="text-sm text-slate-300 leading-relaxed">{camp.summary}</p>

                          {camp.impactNote?.trim() && (
                            <p className="text-xs italic text-emerald-300/90">{camp.impactNote}</p>
                          )}
                        </div>

                        <div className="space-y-2 pt-1">
                          <div className="h-1.5 w-full bg-white/10 rounded-full overflow-hidden">
                            <div className="h-full bg-emerald-400 rounded-full" style={{ width: `${pct}%` }} />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                            <p className="tabular-nums text-slate-300">
                              <span className="text-white font-semibold">${Number(camp.raisedUsd || 0).toLocaleString()}</span>
                              <span className="text-slate-400"> raised of ${Number(camp.goalUsd || 0).toLocaleString()}</span>
                              <span className="text-white/25 mx-1.5">·</span>
                              <span className="text-emerald-400 font-semibold">{pct}%</span>
                              <span className="text-white/25 mx-1.5">·</span>
                              <span className="text-slate-400">{Number(camp.donorsCount || 0).toLocaleString()} supporters</span>
                            </p>

                            {!isCompleted && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedCauseId(camp.id);
                                  setReceipt(null);
                                  scrollToGivePanel();
                                }}
                                className={`min-h-[36px] px-4 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                                  isSelected
                                    ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300'
                                    : 'bg-white/10 hover:bg-white/15 text-white'
                                }`}
                              >
                                {isSelected ? 'Selected for Gift' : 'Support This Drive'}
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Stewardship & Transparency */}
            <section className="space-y-6">
              <div className="border-b border-white/10 pb-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#d4af37]">
                  Amanah &amp; Accountability
                </p>
                <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-white mt-1">
                  Where Your Donations Go
                </h2>
              </div>

              <div className="divide-y divide-white/10 border-b border-white/10">
                {STEWARDSHIP_ROWS.map((row) => (
                  <div key={row.label} className="py-4 space-y-2">
                    <div className="flex items-baseline justify-between gap-4">
                      <p className="text-sm font-semibold text-white">{row.label}</p>
                      <span className="text-lg font-serif font-semibold text-emerald-400 tabular-nums">{row.pct}%</span>
                    </div>
                    <div className="h-1 bg-white/10 rounded-full overflow-hidden">
                      <div className="h-full bg-emerald-400/80" style={{ width: `${row.pct}%` }} />
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{row.detail}</p>
                  </div>
                ))}
              </div>

              <blockquote className="py-6 border-y border-white/10 space-y-2">
                <p className="font-serif italic text-lg sm:text-xl text-slate-100 leading-relaxed">
                  “The example of those who spend their wealth in the way of Allah is like a seed of grain that sprouts seven ears; in every ear are a hundred grains.”
                </p>
                <footer className="text-xs uppercase tracking-[0.16em] text-slate-400">
                  Surah Al-Baqarah · 2:261
                </footer>
              </blockquote>
            </section>

            {/* Verified Field Updates */}
            <section className="space-y-5">
              <div className="border-b border-white/10 pb-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-400">
                  Field Reports
                </p>
                <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-white mt-1">
                  Official Updates
                </h2>
              </div>

              {updates.length === 0 ? (
                <p className="text-sm text-slate-400 py-4">
                  Field updates from Firdaus Charity coordinators will appear here as milestones are completed.
                </p>
              ) : (
                <div className="divide-y divide-white/10 border-b border-white/10">
                  {updates.map((upd) => (
                    <article key={upd.id} className="py-5 space-y-1.5">
                      <p className="text-[11px] uppercase tracking-[0.16em] text-slate-400">
                        {formatDateShort(upd.createdAt)}
                        {upd.location ? ` · ${upd.location}` : ''}
                      </p>
                      <h3 className="text-base font-semibold text-white">{upd.title}</h3>
                      <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">{upd.body}</p>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* RIGHT COLUMN: STICKY DONATION CONSOLE */}
          <aside ref={givePanelRef} id="firdaus-give-panel" className="lg:col-span-5 lg:sticky lg:top-6 space-y-8 scroll-mt-6">
            {receipt ? (
              <div className="p-6 sm:p-7 rounded-2xl bg-[#091b24] border border-emerald-500/35 space-y-5">
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-emerald-400">
                    <CheckCircle2 size={16} />
                    <span>
                      {receipt.donation.status === 'verified' ? 'Contribution Verified' : 'Donation Receipt Logged'}
                    </span>
                  </div>
                  <h2 className="font-serif text-2xl font-semibold text-white">JazakAllahu Khairan</h2>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    {receipt.donation.paymentMethod === 'paytrust'
                      ? 'Your pledge is recorded. If the PayTrust checkout did not open automatically, tap the button below to complete your payment.'
                      : receipt.donation.status === 'verified'
                        ? 'Your Noor Coins contribution has been applied directly toward this cause.'
                        : 'Include your reference code with your transfer. Our Firdaus Charity coordinator will verify receipt shortly.'}
                  </p>
                </div>

                <div className="p-3.5 rounded-lg bg-[#051016] border border-white/10 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-400">Reference Code</p>
                    <p className="text-base font-mono font-semibold text-white">
                      {receipt.donation.referenceCode || receipt.donation.id}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyValue('receipt_ref', receipt.donation.referenceCode || receipt.donation.id)}
                    className="min-h-[34px] px-3 rounded-lg border border-white/15 text-xs font-semibold text-slate-200 hover:bg-white/5 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKey === 'receipt_ref' ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                    <span>{copiedKey === 'receipt_ref' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                <dl className="divide-y divide-white/10 border-y border-white/10 text-xs">
                  <div className="py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-400">Cause</dt>
                    <dd className="text-white font-medium text-right">{receipt.donation.campaignTitle}</dd>
                  </div>
                  <div className="py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-400">Amount</dt>
                    <dd className="text-emerald-300 font-mono font-semibold tabular-nums text-right">
                      {receipt.donation.coinsAmount > 0
                        ? `${receipt.donation.coinsAmount.toLocaleString()} Noor Coins (~$${receipt.donation.amountUsd.toFixed(2)})`
                        : `${formatCurrencyValue(receipt.donation.displayAmount || receipt.donation.amountUsd, receipt.donation.currency || 'USD')}${
                            receipt.donation.currency && receipt.donation.currency !== 'USD'
                              ? ` (≈ $${receipt.donation.amountUsd.toFixed(2)} USD)`
                              : ''
                          }`}
                    </dd>
                  </div>
                  <div className="py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-400">Intention</dt>
                    <dd className="text-white capitalize">
                      {receipt.donation.intention || 'sadaqah'} · {receipt.donation.frequency === 'monthly' ? 'Monthly' : 'One-Time'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-400">Donor</dt>
                    <dd className="text-white">{receipt.donation.donorName}</dd>
                  </div>
                  {receipt.donation.transactionRef && (
                    <div className="py-2.5 flex justify-between gap-4">
                      <dt className="text-slate-400">Transfer Ref</dt>
                      <dd className="text-white font-mono">{receipt.donation.transactionRef}</dd>
                    </div>
                  )}
                  <div className="py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-400">Status</dt>
                    <dd className={receipt.donation.status === 'verified' ? 'text-emerald-400 font-semibold' : 'text-amber-300 font-semibold'}>
                      {receipt.donation.status === 'verified' ? 'Verified' : 'Pending Verification'}
                    </dd>
                  </div>
                </dl>

                <div className="space-y-2.5">
                  {receipt.donation.paymentMethod === 'paytrust' && (
                    <button
                      type="button"
                      onClick={() =>
                        openFirdausDonationCheckout({
                          baseUrl: payTrustBaseUrl,
                          amountUsd: receipt.donation.amountUsd,
                          reference: receipt.donation.referenceCode || receipt.donation.id,
                        })
                      }
                      className="w-full min-h-[46px] rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <span>Complete Payment on PayTrust</span>
                      <ExternalLink size={15} />
                    </button>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="min-h-[40px] rounded-lg border border-white/15 text-xs font-semibold text-slate-200 hover:bg-white/5 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Printer size={14} />
                      <span>Print Receipt</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReceipt(null)}
                      className="min-h-[40px] rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer"
                    >
                      Make Another Gift
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleSubmitDonation}
                className="p-6 sm:p-7 rounded-2xl bg-[#091b24] border border-white/10 space-y-5"
              >
                <div className="border-b border-white/10 pb-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-400">
                      Make a Donation
                    </p>
                    <h2 className="font-serif text-2xl font-semibold text-white mt-0.5">Give Directly</h2>
                  </div>
                  <ShieldCheck size={20} className="text-emerald-400 shrink-0" />
                </div>

                {config.isPaused && (
                  <div className="px-3.5 py-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
                    Donations are temporarily paused while Firdaus Charity updates its active drives.
                  </div>
                )}

                {/* 1. Cause */}
                <div className="space-y-1.5">
                  <label htmlFor="firdaus-cause-select" className="text-xs font-medium text-slate-300 block">
                    Select cause
                  </label>
                  <select
                    id="firdaus-cause-select"
                    value={selectedCauseId}
                    onChange={(e) => setSelectedCauseId(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                  >
                    <option value={GENERAL_FUND_ID}>{GENERAL_FUND_TITLE}</option>
                    {activeCampaigns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 2. Intention & Frequency */}
                <div className="grid grid-cols-1 gap-3">
                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-slate-300 block">Intention (Niyyah)</span>
                    <div className="grid grid-cols-4 gap-1.5">
                      {INTENTIONS.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setIntention(item.id)}
                          className={`min-h-[36px] rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                            intention === item.id
                              ? 'bg-emerald-500 text-slate-950'
                              : 'bg-[#051016] border border-white/10 text-slate-300 hover:border-white/25'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {paymentMethod !== 'noor_coins' && (
                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#051016] border border-white/10">
                      <button
                        type="button"
                        onClick={() => setFrequency('one_time')}
                        className={`min-h-[34px] rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                          frequency === 'one_time' ? 'bg-white text-slate-950' : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        One-Time Gift
                      </button>
                      <button
                        type="button"
                        onClick={() => setFrequency('monthly')}
                        className={`min-h-[34px] rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                          frequency === 'monthly' ? 'bg-white text-slate-950' : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        Monthly Pledge
                      </button>
                    </div>
                  )}
                </div>

                {/* 3. Payment Method */}
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-slate-300 block">Payment method</span>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {PAYMENT_OPTIONS.map((opt) => {
                      const Icon = opt.icon;
                      const active = paymentMethod === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setPaymentMethod(opt.id);
                            setFormError('');
                          }}
                          className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-emerald-400 bg-emerald-500/15 text-white'
                              : 'border-white/10 bg-[#051016] text-slate-300 hover:border-white/25'
                          }`}
                        >
                          <Icon size={15} className={active ? 'text-emerald-300' : 'text-slate-400'} />
                          <p className="text-xs font-semibold mt-1 leading-tight">{opt.label}</p>
                          <p className="text-[10px] text-slate-400 leading-tight mt-0.5">{opt.sublabel}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4. Amount & Currency */}
                {paymentMethod === 'noor_coins' ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="firdaus-coins-input" className="font-medium text-slate-300">
                        Noor Coins amount
                      </label>
                      <span className="text-[#d4af37] font-mono tabular-nums">
                        Balance: {coinBalance.toLocaleString()}
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {COIN_PRESETS.map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setCoinsInput(String(val))}
                          className={`min-h-[34px] rounded-lg text-xs font-mono font-semibold tabular-nums cursor-pointer ${
                            Number(coinsInput) === val
                              ? 'bg-[#d4af37] text-slate-950'
                              : 'bg-[#051016] border border-white/10 text-slate-200 hover:border-white/25'
                          }`}
                        >
                          {val.toLocaleString()}
                        </button>
                      ))}
                    </div>
                    <input
                      id="firdaus-coins-input"
                      type="number"
                      min={10}
                      step={10}
                      value={coinsInput}
                      onChange={(e) => setCoinsInput(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-lg bg-[#051016] border border-white/15 text-base font-mono font-semibold text-white tabular-nums outline-none focus:border-emerald-400"
                    />
                    <p className="text-xs text-slate-400 tabular-nums">
                      Equivalent to ≈ ${(numericCoins / 100).toFixed(2)} USD · Earns +100 Hasanat
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="firdaus-amount-input" className="text-xs font-medium text-slate-300">
                        Amount
                      </label>
                      <div className="flex items-center gap-1">
                        {allowedCurrencies.map((code) => (
                          <button
                            key={code}
                            type="button"
                            onClick={() => handleSelectCurrency(code)}
                            className={`px-2 py-1 rounded text-[11px] font-mono font-semibold cursor-pointer ${
                              currency === code ? 'bg-white text-slate-950' : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {code}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                      {currencyMeta.presets.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setAmountInput(String(preset))}
                          className={`min-h-[34px] px-1 rounded-lg text-[11px] font-mono font-semibold tabular-nums cursor-pointer ${
                            Number(amountInput) === preset
                              ? 'bg-emerald-500 text-slate-950'
                              : 'bg-[#051016] border border-white/10 text-slate-200 hover:border-white/25'
                          }`}
                        >
                          {currency === 'UGX' || currency === 'KES' ? `${preset / 1000}k` : `${currencyMeta.symbol}${preset}`}
                        </button>
                      ))}
                    </div>

                    <div className="relative">
                      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-400">
                        {currencyMeta.symbol}
                      </span>
                      <input
                        id="firdaus-amount-input"
                        type="number"
                        min={1}
                        step={currency === 'UGX' || currency === 'KES' ? '500' : 'any'}
                        required
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        className={`w-full min-h-[46px] pr-3.5 rounded-lg bg-[#051016] border border-white/15 text-lg font-mono font-semibold text-white tabular-nums outline-none focus:border-emerald-400 ${
                          currency === 'UGX' || currency === 'KES' ? 'pl-14' : 'pl-8'
                        }`}
                      />
                    </div>

                    {currency !== 'USD' && (
                      <p className="text-xs text-slate-400 font-mono tabular-nums">
                        Approximate USD equivalent: ${equivalentUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
                      </p>
                    )}

                    <p className="text-xs text-emerald-300/90 leading-relaxed">
                      {estimateImpactLine(equivalentUsd, selectedCampaign?.impactNote)}
                    </p>
                  </div>
                )}

                {/* 5. Method Account Details */}
                {paymentMethod === 'paytrust' && (
                  <div className="py-3 border-y border-white/10 text-xs text-slate-300 space-y-1 leading-relaxed">
                    <p>
                      Clicking below logs your unique <span className="font-mono text-white">FRD</span> receipt reference and opens the official PayTrust checkout (<span className="font-mono text-emerald-300 break-all">{payTrustBaseUrl}</span>).
                    </p>
                  </div>
                )}

                {paymentMethod === 'mobile_money_mtn' && (
                  <div className="p-3.5 rounded-lg bg-[#051016] border border-white/10 space-y-2.5 text-xs">
                    <p className="font-semibold text-white">MTN Mobile Money Details</p>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-slate-400">Number</p>
                        <p className="font-mono text-sm text-emerald-300">{config.mtnMomoNumber || config.contactPhone}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyValue('mtn', config.mtnMomoNumber || config.contactPhone)}
                        className="min-h-[30px] px-2.5 rounded border border-white/15 text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === 'mtn' ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                        <span>{copiedKey === 'mtn' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    {config.mtnMomoName && (
                      <p className="text-slate-300">Account name: <span className="text-white">{config.mtnMomoName}</span></p>
                    )}
                    {config.mtnMerchantCode && (
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-slate-300">Merchant code: <span className="font-mono text-white">{config.mtnMerchantCode}</span></p>
                        <button
                          type="button"
                          onClick={() => void handleCopyValue('mtn_code', config.mtnMerchantCode || '')}
                          className="text-emerald-300 hover:underline cursor-pointer"
                        >
                          {copiedKey === 'mtn_code' ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    )}
                    <input
                      type="text"
                      value={transactionRef}
                      onChange={(e) => setTransactionRef(e.target.value)}
                      placeholder="MTN Transaction ID (optional if sending next)"
                      className="w-full min-h-[38px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                )}

                {paymentMethod === 'mobile_money_airtel' && (
                  <div className="p-3.5 rounded-lg bg-[#051016] border border-white/10 space-y-2.5 text-xs">
                    <p className="font-semibold text-white">Airtel Money Details</p>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-slate-400">Number</p>
                        <p className="font-mono text-sm text-emerald-300">{config.airtelMoneyNumber || config.contactPhone}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyValue('airtel', config.airtelMoneyNumber || config.contactPhone)}
                        className="min-h-[30px] px-2.5 rounded border border-white/15 text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === 'airtel' ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                        <span>{copiedKey === 'airtel' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    {config.airtelMoneyName && (
                      <p className="text-slate-300">Account name: <span className="text-white">{config.airtelMoneyName}</span></p>
                    )}
                    {config.airtelMerchantCode && (
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-slate-300">Merchant code: <span className="font-mono text-white">{config.airtelMerchantCode}</span></p>
                        <button
                          type="button"
                          onClick={() => void handleCopyValue('airtel_code', config.airtelMerchantCode || '')}
                          className="text-emerald-300 hover:underline cursor-pointer"
                        >
                          {copiedKey === 'airtel_code' ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    )}
                    <input
                      type="text"
                      value={transactionRef}
                      onChange={(e) => setTransactionRef(e.target.value)}
                      placeholder="Airtel Transaction ID (optional if sending next)"
                      className="w-full min-h-[38px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                )}

                {paymentMethod === 'bank_transfer' && (
                  <div className="p-3.5 rounded-lg bg-[#051016] border border-white/10 space-y-2.5 text-xs">
                    <p className="font-semibold text-white">Bank / SWIFT Wire Details</p>
                    {hasBankDetails ? (
                      <div className="space-y-1.5 text-slate-300">
                        {config.bankName && <p>Bank: <span className="text-white">{config.bankName}</span></p>}
                        {config.bankAccountName && <p>Account name: <span className="text-white">{config.bankAccountName}</span></p>}
                        {config.bankAccountNumber && (
                          <div className="flex items-center justify-between gap-2">
                            <p>Account: <span className="font-mono text-emerald-300">{config.bankAccountNumber}</span></p>
                            <button
                              type="button"
                              onClick={() => void handleCopyValue('bank_acct', config.bankAccountNumber || '')}
                              className="text-emerald-300 hover:underline cursor-pointer"
                            >
                              {copiedKey === 'bank_acct' ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                        )}
                        {config.bankSwiftCode && (
                          <div className="flex items-center justify-between gap-2">
                            <p>SWIFT / BIC: <span className="font-mono text-white">{config.bankSwiftCode}</span></p>
                            <button
                              type="button"
                              onClick={() => void handleCopyValue('bank_swift', config.bankSwiftCode || '')}
                              className="text-emerald-300 hover:underline cursor-pointer"
                            >
                              {copiedKey === 'bank_swift' ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                        )}
                        {config.bankBranch && <p>Branch: <span className="text-white">{config.bankBranch}</span></p>}
                      </div>
                    ) : (
                      <p className="text-slate-400 leading-relaxed">
                        Log your pledge below and our coordinator at {config.contactEmail} will send direct wire details, or switch to PayTrust for instant online payment.
                      </p>
                    )}
                    <input
                      type="text"
                      value={transactionRef}
                      onChange={(e) => setTransactionRef(e.target.value)}
                      placeholder="Wire / Transfer Reference (optional)"
                      className="w-full min-h-[38px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                )}

                {/* 6. Supporter Details */}
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-300">Supporter details</span>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={anonymous}
                        onChange={(e) => setAnonymous(e.target.checked)}
                      />
                      <span>Give anonymously</span>
                    </label>
                  </div>

                  {!anonymous && (
                    <input
                      type="text"
                      value={donorName}
                      onChange={(e) => setDonorName(e.target.value)}
                      placeholder="Full name or display name"
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="email"
                      value={donorEmail}
                      onChange={(e) => setDonorEmail(e.target.value)}
                      placeholder="Email for receipt (optional)"
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
                    />
                    <input
                      type="tel"
                      value={donorPhone}
                      onChange={(e) => setDonorPhone(e.target.value)}
                      placeholder="Phone / WhatsApp (optional)"
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
                    />
                  </div>

                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional dedication or dua note (e.g. On behalf of my parents)"
                    className="w-full min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>

                {formError && (
                  <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
                    {formError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting || config.isPaused}
                  className="w-full min-h-[48px] px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  {submitting ? (
                    <span>Recording Donation...</span>
                  ) : paymentMethod === 'paytrust' ? (
                    <>
                      <span>Continue to PayTrust · {formatCurrencyValue(numericAmount, currency)}</span>
                      <ExternalLink size={15} />
                    </>
                  ) : paymentMethod === 'noor_coins' ? (
                    <span>Give {numericCoins.toLocaleString()} Noor Coins</span>
                  ) : (
                    <span>Log Pledge &amp; Get Reference · {formatCurrencyValue(numericAmount, currency)}</span>
                  )}
                </button>

                {config.paymentInstructions?.trim() && (
                  <p className="text-[11px] text-slate-400 leading-relaxed">{config.paymentInstructions}</p>
                )}
              </form>
            )}

            {/* Direct Donor Support */}
            <div className="pt-5 border-t border-white/10 space-y-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                Direct Donor Support
              </p>
              <div className="space-y-2 text-xs text-slate-300">
                {config.contactEmail && (
                  <a
                    href={`mailto:${config.contactEmail}`}
                    className="flex items-center gap-2 hover:text-emerald-300 transition-colors"
                  >
                    <Mail size={14} className="text-emerald-400 shrink-0" />
                    <span className="truncate">{config.contactEmail}</span>
                  </a>
                )}
                {config.contactPhone && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <Phone size={14} className="text-emerald-400 shrink-0" />
                      <span className="font-mono">{config.contactPhone}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyValue('support_phone', config.contactPhone)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      {copiedKey === 'support_phone' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                )}
                {whatsappHref && (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-emerald-300 hover:underline pt-1"
                  >
                    <span>Message Firdaus on WhatsApp</span>
                    <ExternalLink size={12} />
                  </a>
                )}
              </div>
            </div>

            {/* Recent Personal Contributions */}
            {recentContributions.length > 0 && (
              <div className="pt-5 border-t border-white/10 space-y-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                  Your Recent Contributions
                </p>
                <div className="divide-y divide-white/10 border-b border-white/10">
                  {recentContributions.map((d) => (
                    <div key={d.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-white font-medium truncate">{d.campaignTitle}</p>
                        <p className="text-[11px] text-slate-400 font-mono">
                          {d.referenceCode || d.id.slice(0, 12)} · {formatDateShort(d.createdAt)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-white font-mono font-semibold tabular-nums">
                          {d.coinsAmount > 0 ? `${d.coinsAmount.toLocaleString()} Coins` : `$${Number(d.amountUsd || 0).toFixed(2)}`}
                        </p>
                        <p
                          className={`text-[10px] uppercase tracking-wider font-semibold ${
                            d.status === 'verified'
                              ? 'text-emerald-400'
                              : d.status === 'rejected'
                                ? 'text-rose-400'
                                : 'text-amber-300'
                          }`}
                        >
                          {d.status === 'verified' ? 'Verified' : d.status === 'rejected' ? 'Declined' : 'Pending'}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}

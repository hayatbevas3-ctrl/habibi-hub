import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  increment,
  db,
} from '../lib/sanctuaryStore.ts';
import { auth, onAuthStateChanged } from '../lib/sanctuaryAuth.ts';
import { apiFetch } from '../lib/api.ts';
import { deductStoredCoins } from '../components/CoinShopModal';

export const FIRDAUS_DONATION_PAYTRUST_URL = 'https://paytrust.wrst.app/pay/ASL9AOBWVA';
export type CampaignCategory = 'water' | 'orphans' | 'food' | 'education' | 'medical' | 'mosque';
export type CampaignStatus = 'active' | 'completed' | 'paused';
export type DonationPaymentMethod =
  | 'paytrust'
  | 'mobile_money_mtn'
  | 'mobile_money_airtel'
  | 'mobile_money'
  | 'bank_transfer'
  | 'noor_coins'
  | 'hasanat_waqf'
  | 'pledge'
  | 'cash';
export type FirdausSubRole = 'lead_admin' | 'moderator' | 'finance';
export type DonationStatus = 'pending' | 'verified' | 'rejected';
export type DonationIntention = 'sadaqah' | 'zakat' | 'jariyah' | 'lillah';
export type DonationFrequency = 'one_time' | 'monthly';
export type DonationCurrency = 'USD' | 'UGX' | 'GBP' | 'EUR' | 'KES';

export const FIRDAUS_CURRENCY_META: Record<
  DonationCurrency,
  { code: DonationCurrency; symbol: string; label: string; perUsd: number; presets: number[] }
> = {
  USD: { code: 'USD', symbol: '$', label: 'US Dollar', perUsd: 1, presets: [10, 25, 50, 100, 250] },
  UGX: { code: 'UGX', symbol: 'UGX ', label: 'Ugandan Shilling', perUsd: 3700, presets: [20000, 50000, 100000, 250000, 500000] },
  GBP: { code: 'GBP', symbol: '£', label: 'British Pound', perUsd: 0.79, presets: [10, 20, 50, 100, 200] },
  EUR: { code: 'EUR', symbol: '€', label: 'Euro', perUsd: 0.92, presets: [10, 25, 50, 100, 250] },
  KES: { code: 'KES', symbol: 'KES ', label: 'Kenyan Shilling', perUsd: 129, presets: [1000, 2500, 5000, 10000, 25000] },
};

export interface FirdausGroupAdmin {
  uid: string;
  email: string;
  displayName: string;
  subRole?: FirdausSubRole;
  assignedAt: string;
  assignedBy: string;
}

export interface FirdausModeratedMember {
  key: string;
  uid?: string;
  email?: string;
  displayName?: string;
  reason?: string;
  by?: string;
  createdAt: string;
}

export interface FirdausAuditEntry {
  id: string;
  action: string;
  summary: string;
  actor: string;
  role: string;
  createdAt: string;
}

export interface FirdausFieldUpdate {
  id: string;
  title: string;
  body: string;
  location?: string;
  pinned?: boolean;
  author?: string;
  createdAt: string;
}

export interface FirdausCharityConfig {
  groupTitle: string;
  tagline: string;
  description: string;
  bannerAnnouncement: string;
  isVerified: boolean;
  isPaused: boolean;
  chatLocked: boolean;
  contactEmail: string;
  contactPhone: string;
  whatsappLink: string;
  donationUrl?: string;
  mtnMomoNumber?: string;
  mtnMomoName?: string;
  mtnMerchantCode?: string;
  airtelMoneyNumber?: string;
  airtelMoneyName?: string;
  airtelMerchantCode?: string;
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  bankSwiftCode?: string;
  bankBranch?: string;
  acceptedCurrencies?: DonationCurrency[];
  paymentInstructions: string;
  donationMethods: string[];
  totalRaisedUsd: number;
  totalGoalUsd: number;
  totalCoinsDonated: number;
  beneficiariesCount: number;
  deletedDefaultIds?: string[];
  slowModeSeconds?: number;
  welcomeMessage?: string;
  groupRules?: string;
  blockedWords?: string[];
  allowMediaInChat?: boolean;
  mutedMembers?: FirdausModeratedMember[];
  bannedMembers?: FirdausModeratedMember[];
  mutedUids?: string[];
  bannedUids?: string[];
  mutedEmailHashes?: string[];
  bannedEmailHashes?: string[];
  updatedAt?: any;
  updatedBy?: string;
}

export interface FirdausCharityCampaign {
  id: string;
  title: string;
  category: CampaignCategory;
  summary: string;
  impactNote?: string;
  location: string;
  imageUrl?: string;
  goalUsd: number;
  raisedUsd: number;
  coinsContributed: number;
  donorsCount: number;
  status: CampaignStatus;
  featured: boolean;
  isDefaultSeed?: boolean;
  createdAt?: any;
  updatedAt?: any;
  createdBy?: string;
}

export interface FirdausCharityDonation {
  id: string;
  referenceCode?: string;
  campaignId: string;
  campaignTitle: string;
  donorId: string;
  donorName: string;
  donorEmail?: string;
  donorPhone?: string;
  anonymous?: boolean;
  amountUsd: number;
  displayAmount?: number;
  currency?: DonationCurrency;
  coinsAmount: number;
  intention?: DonationIntention;
  frequency?: DonationFrequency;
  paymentMethod: DonationPaymentMethod;
  transactionRef?: string;
  note?: string;
  adminNote?: string;
  reviewedBy?: string;
  status: DonationStatus;
  createdAt?: any;
  updatedAt?: any;
}

const CONFIG_STORAGE_KEY = 'sanctuary_firdaus_config';
const CAMPAIGNS_STORAGE_KEY = 'sanctuary_firdaus_campaigns';
const DONATIONS_STORAGE_KEY = 'sanctuary_firdaus_donations';
const UPDATES_STORAGE_KEY = 'sanctuary_firdaus_updates';

export const DEFAULT_FIRDAUS_CONFIG: FirdausCharityConfig = {
  groupTitle: 'Firdaus Charity Organisation',
  tagline: 'Empowering Lives, Shaping Futures',
  description:
    'Official Strategic Humanitarian Partner Hub — verified relief initiatives, clean water boreholes, orphan education sponsorship, Ramadan food packs, and masjid construction led in partnership with Habibi Islamic Sanctuary.',
  bannerAnnouncement:
    'Active Drive: Solar Clean Water Boreholes & Orphan Education — Donate directly via PayTrust, Mobile Money, Bank Transfer, or Noor Coins.',
  isVerified: true,
  isPaused: false,
  chatLocked: false,
  contactEmail: 'muslimhabibi06@gmail.com',
  contactPhone: '+256 700 412 890',
  whatsappLink: 'https://wa.me/256700412890',
  donationUrl: FIRDAUS_DONATION_PAYTRUST_URL,
  mtnMomoNumber: '+256 770 412 890',
  mtnMomoName: 'Firdaus Charity Organisation',
  mtnMerchantCode: '',
  airtelMoneyNumber: '+256 700 412 890',
  airtelMoneyName: 'Firdaus Charity Organisation',
  airtelMerchantCode: '',
  bankName: '',
  bankAccountName: 'Firdaus Charity Organisation',
  bankAccountNumber: '',
  bankSwiftCode: '',
  bankBranch: 'Kampala, Uganda',
  acceptedCurrencies: ['USD', 'UGX', 'GBP', 'EUR', 'KES'],
  paymentInstructions:
    'Donate securely online via PayTrust (https://paytrust.wrst.app/pay/ASL9AOBWVA) or send via Mobile Money / Bank Transfer using your generated FRD reference so the Firdaus team can verify your Sadaqah promptly.',
  donationMethods: ['PayTrust Online Donation', 'Noor Coin Sadaqah', 'Mobile Money (MTN / Airtel)', 'Bank / SWIFT Transfer'],
  totalRaisedUsd: 18450,
  totalGoalUsd: 35000,
  totalCoinsDonated: 42500,
  beneficiariesCount: 3200,
  deletedDefaultIds: [],
  slowModeSeconds: 0,
  welcomeMessage: 'Assalamu Alaikum! Welcome to the official Firdaus Charity Organisation community group.',
  groupRules:
    '1. Keep discussions respectful and focused on charity, Sadaqah, and community welfare.\n2. Never post unverified external fundraising links or solicit personal money transfers.\n3. Share official donation references privately or via the Firdaus Charity Hub.',
  blockedWords: [],
  allowMediaInChat: true,
};

export const DEFAULT_FIRDAUS_CAMPAIGNS: FirdausCharityCampaign[] = [
  {
    id: 'camp_water_uganda',
    title: 'Solar Clean Water Borehole — Rural Communities',
    category: 'water',
    summary:
      'Drilling deep solar-powered boreholes to deliver clean, safe drinking water for over 900 villagers and students daily.',
    location: 'Eastern Uganda',
    goalUsd: 8500,
    raisedUsd: 5400,
    coinsContributed: 14200,
    donorsCount: 84,
    status: 'active',
    featured: true,
    isDefaultSeed: true,
  },
  {
    id: 'camp_orphans_edu',
    title: 'Orphan Tuition, Uniforms & Warm Meals Sponsorship',
    category: 'orphans',
    summary:
      'Full annual academic sponsorship, daily nutritious meals, Quran literacy books, and healthcare checkups for orphans.',
    location: 'Kampala & Jinja Districts',
    goalUsd: 12000,
    raisedUsd: 7900,
    coinsContributed: 18500,
    donorsCount: 112,
    status: 'active',
    featured: true,
    isDefaultSeed: true,
  },
  {
    id: 'camp_masjid_roof',
    title: 'Community Masjid & Quran Madrasah Expansion',
    category: 'mosque',
    summary:
      'Expanding prayer hall capacity, solar lighting, wudu stations, and classrooms for evening Hifz students.',
    location: 'East Africa Region',
    goalUsd: 14500,
    raisedUsd: 5150,
    coinsContributed: 9800,
    donorsCount: 59,
    status: 'active',
    featured: false,
    isDefaultSeed: true,
  },
];

export const FIRDAUS_CATEGORY_META: Record<CampaignCategory, { label: string; color: string }> = {
  water: { label: 'Clean Water', color: '#0ea5e9' },
  orphans: { label: 'Orphan Care', color: '#10b981' },
  food: { label: 'Food Relief', color: '#f59e0b' },
  education: { label: 'Education', color: '#8b5cf6' },
  medical: { label: 'Medical Aid', color: '#f43f5e' },
  mosque: { label: 'Masjid Build', color: '#d4af37' },
};

const readLocal = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const writeLocal = (key: string, value: any) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota issues
  }
};

const toMillis = (ts: any): number => {
  if (!ts) return 0;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof ts?.toMillis === 'function') {
    try {
      return ts.toMillis();
    } catch {
      return 0;
    }
  }
  if (typeof ts?.seconds === 'number') {
    return ts.seconds * 1000;
  }
  return 0;
};

let serverOverrideCache: {
  loaded: boolean;
  hasServerChanges: boolean;
  rawConfig: Partial<FirdausCharityConfig> | null;
  rawCampaigns: Record<string, FirdausCharityCampaign>;
} = {
  loaded: false,
  hasServerChanges: false,
  rawConfig: null,
  rawCampaigns: {},
};

const mergeConfigWithServer = (
  baseConfig: FirdausCharityConfig,
  serverRaw: Partial<FirdausCharityConfig> | null
): FirdausCharityConfig => {
  if (!serverRaw) {
    return {
      ...baseConfig,
      donationUrl: baseConfig.donationUrl?.trim() || FIRDAUS_DONATION_PAYTRUST_URL,
    };
  }
  const baseTs = toMillis(baseConfig.updatedAt);
  const srvTs = toMillis(serverRaw.updatedAt);
  const unionDeleted = Array.from(
    new Set([...(baseConfig.deletedDefaultIds || []), ...(serverRaw.deletedDefaultIds || [])])
  );
  const combined =
    srvTs >= baseTs
      ? { ...baseConfig, ...serverRaw, deletedDefaultIds: unionDeleted }
      : { ...serverRaw, ...baseConfig, deletedDefaultIds: unionDeleted };
  return {
    ...DEFAULT_FIRDAUS_CONFIG,
    ...combined,
    donationUrl: combined.donationUrl?.trim() || FIRDAUS_DONATION_PAYTRUST_URL,
  };
};

const mergeCampaignMaps = (
  firestoreMap: Record<string, FirdausCharityCampaign>,
  serverMap: Record<string, FirdausCharityCampaign>,
  deletedIds: Set<string>
): FirdausCharityCampaign[] => {
  const allIds = new Set<string>([
    ...DEFAULT_FIRDAUS_CAMPAIGNS.map((s) => s.id),
    ...Object.keys(firestoreMap),
    ...Object.keys(serverMap),
  ]);
  const seedMap = new Map(DEFAULT_FIRDAUS_CAMPAIGNS.map((s) => [s.id, s]));
  const result: FirdausCharityCampaign[] = [];

  for (const id of allIds) {
    if (deletedIds.has(id)) continue;
    const seed = seedMap.get(id);
    const fsDoc = firestoreMap[id];
    const srvDoc = serverMap[id];
    let chosen: FirdausCharityCampaign | undefined;
    if (fsDoc && srvDoc) {
      chosen = toMillis(srvDoc.updatedAt) >= toMillis(fsDoc.updatedAt) ? { ...seed, ...fsDoc, ...srvDoc } : { ...seed, ...srvDoc, ...fsDoc };
    } else if (srvDoc) {
      chosen = seed ? { ...seed, ...srvDoc } : srvDoc;
    } else if (fsDoc) {
      chosen = seed ? { ...seed, ...fsDoc } : fsDoc;
    } else if (seed) {
      chosen = seed;
    }
    if (chosen) result.push({ ...chosen, id });
  }

  result.sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
  return result;
};

export const firdausCharityService = {
  getCachedConfig(): FirdausCharityConfig {
    const merged = { ...DEFAULT_FIRDAUS_CONFIG, ...readLocal<Partial<FirdausCharityConfig>>(CONFIG_STORAGE_KEY, {}) };
    return {
      ...merged,
      donationUrl: merged.donationUrl?.trim() || FIRDAUS_DONATION_PAYTRUST_URL,
    };
  },

  getCachedCampaigns(): FirdausCharityCampaign[] {
    const cfg = this.getCachedConfig();
    const deletedSet = new Set(cfg.deletedDefaultIds || []);
    const stored = readLocal<FirdausCharityCampaign[]>(CAMPAIGNS_STORAGE_KEY, []);
    if (stored.length > 0) return stored.filter((c) => !deletedSet.has(c.id));
    return DEFAULT_FIRDAUS_CAMPAIGNS.filter((c) => !deletedSet.has(c.id));
  },

  getCachedUpdates(): FirdausFieldUpdate[] {
    return readLocal<FirdausFieldUpdate[]>(UPDATES_STORAGE_KEY, []);
  },

  applyServerSnapshot(
    serverConfig?: Partial<FirdausCharityConfig>,
    serverCampaigns?: FirdausCharityCampaign[],
    serverUpdates?: FirdausFieldUpdate[]
  ): { config: FirdausCharityConfig; campaigns: FirdausCharityCampaign[]; updates: FirdausFieldUpdate[] } {
    const nextConfig: FirdausCharityConfig = {
      ...DEFAULT_FIRDAUS_CONFIG,
      ...(serverConfig || this.getCachedConfig()),
      donationUrl: serverConfig?.donationUrl?.trim() || this.getCachedConfig().donationUrl || FIRDAUS_DONATION_PAYTRUST_URL,
    };
    const nextCampaigns = Array.isArray(serverCampaigns) ? serverCampaigns : this.getCachedCampaigns();
    const nextUpdates = Array.isArray(serverUpdates) ? serverUpdates : this.getCachedUpdates();

    const rawMap: Record<string, FirdausCharityCampaign> = {};
    for (const item of nextCampaigns) {
      if (item?.id) rawMap[item.id] = item;
    }
    serverOverrideCache = {
      loaded: true,
      hasServerChanges: true,
      rawConfig: nextConfig,
      rawCampaigns: rawMap,
    };

    writeLocal(CONFIG_STORAGE_KEY, nextConfig);
    writeLocal(CAMPAIGNS_STORAGE_KEY, nextCampaigns);
    if (Array.isArray(serverUpdates)) {
      writeLocal(UPDATES_STORAGE_KEY, nextUpdates);
    }
    window.dispatchEvent(new CustomEvent('sanctuary_firdaus_updated'));
    return { config: nextConfig, campaigns: nextCampaigns, updates: nextUpdates };
  },

  async fetchPublicFromServer(): Promise<{
    hasServerChanges: boolean;
    config: FirdausCharityConfig;
    campaigns: FirdausCharityCampaign[];
    updates: FirdausFieldUpdate[];
    rawConfig: Partial<FirdausCharityConfig> | null;
    rawCampaigns: Record<string, FirdausCharityCampaign>;
  } | null> {
    try {
      const res = await apiFetch('/api/firdaus/public');
      if (!res.ok) return null;
      const data = await res.json();
      const rawCampaigns: Record<string, FirdausCharityCampaign> = {};
      if (Array.isArray(data?.rawCampaignOverrides)) {
        for (const row of data.rawCampaignOverrides) {
          if (row?.id) rawCampaigns[String(row.id)] = row as FirdausCharityCampaign;
        }
      }
      const rawConfig = data?.rawConfigOverride ? (data.rawConfigOverride as Partial<FirdausCharityConfig>) : null;
      const hasServerChanges = Boolean(data?.hasServerChanges);
      const updates: FirdausFieldUpdate[] = Array.isArray(data?.updates) ? data.updates : [];
      writeLocal(UPDATES_STORAGE_KEY, updates);
      serverOverrideCache = {
        loaded: true,
        hasServerChanges,
        rawConfig,
        rawCampaigns,
      };
      return {
        hasServerChanges,
        config: {
          ...DEFAULT_FIRDAUS_CONFIG,
          ...(data?.config || {}),
          donationUrl: data?.config?.donationUrl?.trim() || FIRDAUS_DONATION_PAYTRUST_URL,
        },
        campaigns: Array.isArray(data?.campaigns) ? data.campaigns : DEFAULT_FIRDAUS_CAMPAIGNS,
        updates,
        rawConfig,
        rawCampaigns,
      };
    } catch {
      return null;
    }
  },

  async checkManagerAccess(): Promise<{
    configured: boolean;
    source: string;
    canAccessDirectly: boolean;
    accessRole: 'app_admin' | 'group_admin' | null;
    subRole?: FirdausSubRole | null;
    actorName: string | null;
  }> {
    try {
      const headers: Record<string, string> = {};
      if (auth.currentUser) {
        const token = await auth.currentUser.getIdToken().catch(() => '');
        if (token) headers.Authorization = `Bearer ${token}`;
      }
      const res = await apiFetch('/api/firdaus/manager/status', { headers });
      if (!res.ok) {
        return { configured: true, source: 'unknown', canAccessDirectly: false, accessRole: null, subRole: null, actorName: null };
      }
      return await res.json();
    } catch {
      return { configured: true, source: 'unknown', canAccessDirectly: false, accessRole: null, subRole: null, actorName: null };
    }
  },

  async fetchMyDonations(): Promise<FirdausCharityDonation[]> {
    try {
      if (!auth.currentUser) return [];
      const token = await auth.currentUser.getIdToken().catch(() => '');
      if (!token) return [];
      const res = await apiFetch('/api/firdaus/my-donations', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data?.donations) ? (data.donations as FirdausCharityDonation[]) : [];
    } catch {
      return [];
    }
  },

  generateReferenceCode(): string {
    const year = new Date().getFullYear();
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let suffix = '';
    for (let i = 0; i < 6; i += 1) {
      suffix += chars[Math.floor(Math.random() * chars.length)];
    }
    return `FRD-${year}-${suffix}`;
  },

  subscribeConfig(onUpdate: (cfg: FirdausCharityConfig) => void): () => void {
    let latestFirestoreCfg: FirdausCharityConfig = this.getCachedConfig();
    const emitMerged = () => {
      const merged = serverOverrideCache.hasServerChanges
        ? mergeConfigWithServer(latestFirestoreCfg, serverOverrideCache.rawConfig)
        : latestFirestoreCfg;
      writeLocal(CONFIG_STORAGE_KEY, merged);
      onUpdate(merged);
    };

    emitMerged();
    let cancelled = false;
    void this.fetchPublicFromServer().then((srv) => {
      if (!cancelled && srv?.hasServerChanges) emitMerged();
    });

    const onLocalSync = () => {
      if (serverOverrideCache.hasServerChanges && serverOverrideCache.rawConfig) {
        emitMerged();
      } else {
        latestFirestoreCfg = this.getCachedConfig();
        onUpdate(latestFirestoreCfg);
      }
    };
    window.addEventListener('sanctuary_firdaus_updated', onLocalSync);

    let unsubDoc: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      if (unsubDoc) {
        unsubDoc();
        unsubDoc = null;
      }
      if (!fbUser) return;
      unsubDoc = onSnapshot(
        doc(db, 'firdaus_charity_config', 'main'),
        (snap) => {
          if (snap.exists()) {
            const rawMerged = { ...DEFAULT_FIRDAUS_CONFIG, ...(snap.data() as Partial<FirdausCharityConfig>) };
            latestFirestoreCfg = {
              ...rawMerged,
              donationUrl: rawMerged.donationUrl?.trim() || FIRDAUS_DONATION_PAYTRUST_URL,
            };
          }
          emitMerged();
        },
        () => {
          emitMerged();
        }
      );
    });
    return () => {
      cancelled = true;
      window.removeEventListener('sanctuary_firdaus_updated', onLocalSync);
      if (unsubDoc) unsubDoc();
      unsubAuth();
    };
  },

  subscribeCampaigns(
    onUpdate: (campaigns: FirdausCharityCampaign[]) => void,
    deletedIdsRef?: { current: string[] }
  ): () => void {
    let latestFirestoreMap: Record<string, FirdausCharityCampaign> = {};
    const emitMerged = () => {
      const deletedIds = new Set<string>([
        ...(deletedIdsRef?.current || []),
        ...(this.getCachedConfig().deletedDefaultIds || []),
        ...(serverOverrideCache.rawConfig?.deletedDefaultIds || []),
      ]);
      const mergedList = mergeCampaignMaps(latestFirestoreMap, serverOverrideCache.rawCampaigns, deletedIds);
      writeLocal(CAMPAIGNS_STORAGE_KEY, mergedList);
      onUpdate(mergedList);
    };

    onUpdate(this.getCachedCampaigns());
    let cancelled = false;
    void this.fetchPublicFromServer().then((srv) => {
      if (!cancelled && srv?.hasServerChanges) emitMerged();
    });

    const onLocalSync = () => {
      if (serverOverrideCache.hasServerChanges) {
        emitMerged();
      } else {
        onUpdate(this.getCachedCampaigns());
      }
    };
    window.addEventListener('sanctuary_firdaus_updated', onLocalSync);

    let unsubCol: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      if (unsubCol) {
        unsubCol();
        unsubCol = null;
      }
      if (!fbUser) return;
      unsubCol = onSnapshot(
        collection(db, 'firdaus_charity_campaigns'),
        (snap) => {
          const firestoreMap: Record<string, FirdausCharityCampaign> = {};
          snap.forEach((d) => {
            firestoreMap[d.id] = { id: d.id, ...(d.data() as any) };
          });
          latestFirestoreMap = firestoreMap;
          emitMerged();
        },
        () => {
          onUpdate(this.getCachedCampaigns());
        }
      );
    });
    return () => {
      cancelled = true;
      window.removeEventListener('sanctuary_firdaus_updated', onLocalSync);
      if (unsubCol) unsubCol();
      unsubAuth();
    };
  },

  subscribeDonations(
    userId: string | undefined,
    isAdmin: boolean,
    onUpdate: (donations: FirdausCharityDonation[]) => void
  ): () => void {
    const localDonations = readLocal<FirdausCharityDonation[]>(DONATIONS_STORAGE_KEY, []);
    onUpdate(
      isAdmin
        ? localDonations
        : userId
        ? localDonations.filter((d) => d.donorId === userId)
        : []
    );

    if (!auth.currentUser && (!userId || userId.startsWith('local_'))) {
      return () => {};
    }

    const uid = auth.currentUser?.uid || userId || '';
    const q = isAdmin
      ? query(collection(db, 'firdaus_charity_donations'), orderBy('createdAt', 'desc'), limit(120))
      : query(
          collection(db, 'firdaus_charity_donations'),
          where('donorId', '==', uid),
          orderBy('createdAt', 'desc'),
          limit(60)
        );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: FirdausCharityDonation[] = [];
        snap.forEach((d) => list.push({ id: d.id, ...(d.data() as any) }));
        if (isAdmin) {
          writeLocal(DONATIONS_STORAGE_KEY, list);
        }
        onUpdate(list);
      },
      () => {
        // Fallback to unordered query if needed
        if (!isAdmin && uid) {
          const fallbackQ = query(collection(db, 'firdaus_charity_donations'), where('donorId', '==', uid));
          getDoc(doc(db, 'firdaus_charity_config', 'main')).catch(() => {});
          getDocs(fallbackQ)
            .then((s) => {
              const rows: FirdausCharityDonation[] = [];
              s.forEach((d) => rows.push({ id: d.id, ...(d.data() as any) }));
              onUpdate(rows);
            })
            .catch(() => {});
        }
      }
    );
    return unsub;
  },

  async saveConfig(partial: Partial<FirdausCharityConfig>, adminUser?: any): Promise<void> {
    const current = this.getCachedConfig();
    const next: FirdausCharityConfig = {
      ...current,
      ...partial,
      updatedBy: adminUser?.displayName || adminUser?.email || 'Sanctuary Admin',
      updatedAt: new Date().toISOString(),
    };
    writeLocal(CONFIG_STORAGE_KEY, next);
    window.dispatchEvent(new CustomEvent('sanctuary_firdaus_updated', { detail: next }));

    await setDoc(
      doc(db, 'firdaus_charity_config', 'main'),
      {
        ...next,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    if (auth.currentUser) {
      auth.currentUser
        .getIdToken()
        .then((idToken) =>
          apiFetch('/api/firdaus/manager/config', {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify(partial),
          })
        )
        .catch(() => {});
    }

    // Keep official partner chat room metadata aligned in Firestore
    try {
      await setDoc(
        doc(db, 'rooms', 'group_firdaws_charity'),
        {
          id: 'group_firdaws_charity',
          name: next.groupTitle || 'Firdaus Charity Organisation',
          type: 'group',
          isPartner: true,
          verified: next.isVerified,
          description: next.description,
          chatLocked: next.chatLocked,
          isPaused: next.isPaused,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch {
      // ignore if user lacks room sync permission or offline
    }
  },

  async upsertCampaign(
    campaign: Omit<FirdausCharityCampaign, 'id'> & { id?: string },
    adminUser?: any
  ): Promise<string> {
    const campaignId = campaign.id?.trim() || `camp_${Date.now()}`;
    const payload: FirdausCharityCampaign = {
      id: campaignId,
      title: campaign.title.trim(),
      category: campaign.category,
      summary: campaign.summary.trim(),
      impactNote: campaign.impactNote?.trim() || '',
      location: campaign.location.trim(),
      imageUrl: campaign.imageUrl?.trim() || '',
      goalUsd: Math.max(10, Number(campaign.goalUsd) || 1000),
      raisedUsd: Math.max(0, Number(campaign.raisedUsd) || 0),
      coinsContributed: Math.max(0, Number(campaign.coinsContributed) || 0),
      donorsCount: Math.max(0, Number(campaign.donorsCount) || 0),
      status: campaign.status || 'active',
      featured: Boolean(campaign.featured),
      createdBy: campaign.createdBy || adminUser?.displayName || adminUser?.email || 'Admin',
      updatedAt: new Date().toISOString(),
      createdAt: campaign.createdAt || new Date().toISOString(),
    };

    const existing = this.getCachedCampaigns();
    const idx = existing.findIndex((c) => c.id === campaignId);
    const updatedList = idx > -1 ? existing.map((c) => (c.id === campaignId ? payload : c)) : [payload, ...existing];
    writeLocal(CAMPAIGNS_STORAGE_KEY, updatedList);
    window.dispatchEvent(new CustomEvent('sanctuary_firdaus_updated'));

    await setDoc(
      doc(db, 'firdaus_charity_campaigns', campaignId),
      {
        ...payload,
        updatedAt: serverTimestamp(),
        createdAt: campaign.createdAt || serverTimestamp(),
      },
      { merge: true }
    );
    if (auth.currentUser) {
      auth.currentUser
        .getIdToken()
        .then((idToken) =>
          apiFetch('/api/firdaus/manager/campaigns', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify(payload),
          })
        )
        .catch(() => {});
    }
    return campaignId;
  },

  async deleteCampaign(campaignId: string, adminUser?: any): Promise<void> {
    const existing = this.getCachedCampaigns().filter((c) => c.id !== campaignId);
    writeLocal(CAMPAIGNS_STORAGE_KEY, existing);

    const isSeed = DEFAULT_FIRDAUS_CAMPAIGNS.some((c) => c.id === campaignId);
    if (isSeed) {
      const cfg = this.getCachedConfig();
      const deleted = Array.from(new Set([...(cfg.deletedDefaultIds || []), campaignId]));
      await this.saveConfig({ deletedDefaultIds: deleted }, adminUser);
    }

    try {
      await deleteDoc(doc(db, 'firdaus_charity_campaigns', campaignId));
    } catch {
      // ignore if seed doc only lived locally
    }
    if (auth.currentUser) {
      auth.currentUser
        .getIdToken()
        .then((idToken) =>
          apiFetch(`/api/firdaus/manager/campaigns/${encodeURIComponent(campaignId)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${idToken}` },
          })
        )
        .catch(() => {});
    }
    window.dispatchEvent(new CustomEvent('sanctuary_firdaus_updated'));
  },

  async submitCoinDonation(params: {
    campaign: Pick<FirdausCharityCampaign, 'id' | 'title'>;
    user: any;
    coinsAmount: number;
    intention?: DonationIntention;
    donorName?: string;
    donorEmail?: string;
    anonymous?: boolean;
    note?: string;
  }): Promise<{ success: boolean; message: string; donation?: FirdausCharityDonation }> {
    const amount = Math.floor(params.coinsAmount);
    if (!Number.isFinite(amount) || amount < 10) {
      return { success: false, message: 'Minimum Noor Coin contribution is 10 Coins.' };
    }

    const ok = deductStoredCoins(amount, params.user);
    if (!ok) {
      return {
        success: false,
        message: 'Insufficient Noor Coins balance. Exchange Hasanat or visit Coin Shop first.',
      };
    }

    const donationId = `don_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const referenceCode = this.generateReferenceCode();
    const uid = auth.currentUser?.uid || params.user?.uid || `local_${Date.now()}`;
    const donorName = params.anonymous
      ? 'Anonymous Supporter'
      : params.donorName?.trim() || params.user?.displayName || params.user?.email?.split('@')[0] || 'Sanctuary Supporter';
    const usdEquiv = Number((amount / 100).toFixed(2));

    const donation: FirdausCharityDonation = {
      id: donationId,
      referenceCode,
      campaignId: params.campaign.id,
      campaignTitle: params.campaign.title,
      donorId: uid,
      donorName,
      donorEmail: params.donorEmail?.trim() || params.user?.email || '',
      anonymous: Boolean(params.anonymous),
      amountUsd: usdEquiv,
      displayAmount: usdEquiv,
      currency: 'USD',
      coinsAmount: amount,
      intention: params.intention || 'sadaqah',
      frequency: 'one_time',
      paymentMethod: 'noor_coins',
      note: params.note?.trim() || 'Sadaqah via Noor Coins',
      status: 'verified',
      createdAt: new Date().toISOString(),
    };

    const cachedDonations = readLocal<FirdausCharityDonation[]>(DONATIONS_STORAGE_KEY, []);
    writeLocal(DONATIONS_STORAGE_KEY, [donation, ...cachedDonations]);

    if (params.campaign.id !== 'general_fund') {
      const campaigns = this.getCachedCampaigns().map((c) =>
        c.id === params.campaign.id
          ? {
              ...c,
              coinsContributed: (c.coinsContributed || 0) + amount,
              donorsCount: (c.donorsCount || 0) + 1,
              raisedUsd: Number(((c.raisedUsd || 0) + usdEquiv).toFixed(2)),
            }
          : c
      );
      writeLocal(CAMPAIGNS_STORAGE_KEY, campaigns);
    }

    const cfg = this.getCachedConfig();
    writeLocal(CONFIG_STORAGE_KEY, {
      ...cfg,
      totalCoinsDonated: (cfg.totalCoinsDonated || 0) + amount,
      totalRaisedUsd: Number(((cfg.totalRaisedUsd || 0) + usdEquiv).toFixed(2)),
    });

    // Mirror to backend ledger so standalone portal managers always see contributions
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (auth.currentUser) {
        const idToken = await auth.currentUser.getIdToken().catch(() => '');
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      }
      await apiFetch('/api/firdaus/donations', {
        method: 'POST',
        headers,
        body: JSON.stringify(donation),
      });
    } catch {
      // non-fatal mirror failure
    }

    if (auth.currentUser && !uid.startsWith('local_')) {
      try {
        await setDoc(doc(db, 'firdaus_charity_donations', donationId), {
          ...donation,
          amount,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (e) {
        console.warn('Could not persist coin donation to Firestore:', e);
      }
      if (params.campaign.id !== 'general_fund') {
        try {
          await updateDoc(doc(db, 'firdaus_charity_campaigns', params.campaign.id), {
            coinsContributed: increment(amount),
            donorsCount: increment(1),
            raisedUsd: increment(usdEquiv),
            updatedAt: serverTimestamp(),
          });
        } catch {
          // campaign doc may not exist in Firestore yet if untouched seed
        }
      }
    }

    window.dispatchEvent(new CustomEvent('sanctuary_firdaus_updated'));
    return {
      success: true,
      donation,
      message: `JazakAllahu Khairan! Contributed ${amount.toLocaleString()} Noor Coins (~$${usdEquiv.toFixed(2)}) toward "${params.campaign.title}".`,
    };
  },

  async submitFinancialPledge(params: {
    campaign: Pick<FirdausCharityCampaign, 'id' | 'title'>;
    user: any;
    amountUsd: number;
    displayAmount?: number;
    currency?: DonationCurrency;
    intention?: DonationIntention;
    frequency?: DonationFrequency;
    paymentMethod: DonationPaymentMethod;
    donorName?: string;
    donorEmail?: string;
    donorPhone?: string;
    anonymous?: boolean;
    transactionRef?: string;
    note?: string;
  }): Promise<{ success: boolean; message: string; donationId?: string; referenceCode?: string; donation?: FirdausCharityDonation }> {
    const usd = Number(params.amountUsd);
    if (!Number.isFinite(usd) || usd < 1) {
      return { success: false, message: 'Minimum donation equivalent is $1 USD.' };
    }

    const donationId = `plg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const referenceCode = this.generateReferenceCode();
    const uid = auth.currentUser?.uid || params.user?.uid || `local_${Date.now()}`;
    const donorName = params.anonymous
      ? 'Anonymous Supporter'
      : params.donorName?.trim() || params.user?.displayName || params.user?.email?.split('@')[0] || 'Sanctuary Supporter';
    const fixedUsd = Number(usd.toFixed(2));
    const currency: DonationCurrency = params.currency || 'USD';
    const displayAmount =
      typeof params.displayAmount === 'number' && Number.isFinite(params.displayAmount) && params.displayAmount > 0
        ? params.displayAmount
        : fixedUsd;

    const donation: FirdausCharityDonation = {
      id: donationId,
      referenceCode,
      campaignId: params.campaign.id,
      campaignTitle: params.campaign.title,
      donorId: uid,
      donorName,
      donorEmail: params.donorEmail?.trim() || params.user?.email || '',
      donorPhone: params.donorPhone?.trim() || '',
      anonymous: Boolean(params.anonymous),
      amountUsd: fixedUsd,
      displayAmount,
      currency,
      coinsAmount: 0,
      intention: params.intention || 'sadaqah',
      frequency: params.frequency || 'one_time',
      paymentMethod: params.paymentMethod,
      transactionRef: params.transactionRef?.trim() || '',
      note:
        params.note?.trim() ||
        (params.paymentMethod === 'paytrust' ? 'PayTrust Online Donation' : 'Humanitarian Donation Pledge'),
      status: 'pending',
      createdAt: new Date().toISOString(),
    };

    const cachedDonations = readLocal<FirdausCharityDonation[]>(DONATIONS_STORAGE_KEY, []);
    writeLocal(DONATIONS_STORAGE_KEY, [donation, ...cachedDonations]);

    // Authoritative server log so standalone Firdaus managers and main admins always see every pledge
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (auth.currentUser) {
        const idToken = await auth.currentUser.getIdToken().catch(() => '');
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      }
      await apiFetch('/api/firdaus/donations', {
        method: 'POST',
        headers,
        body: JSON.stringify(donation),
      });
    } catch {
      // keep local & Firestore write active
    }

    if (auth.currentUser && !uid.startsWith('local_')) {
      try {
        await setDoc(doc(db, 'firdaus_charity_donations', donationId), {
          ...donation,
          amount: fixedUsd,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (e) {
        console.warn('Could not mirror donation pledge to Firestore:', e);
      }
    }

    window.dispatchEvent(new CustomEvent('sanctuary_firdaus_updated'));
    return {
      success: true,
      donationId,
      referenceCode,
      donation,
      message:
        params.paymentMethod === 'paytrust'
          ? `Reference ${referenceCode} logged for $${fixedUsd.toFixed(2)} USD. Complete payment securely on PayTrust.`
          : `Reference ${referenceCode} logged for Firdaus Charity verification.`,
    };
  },

  async verifyDonation(
    donation: FirdausCharityDonation,
    nextStatus: 'verified' | 'rejected',
    adminUser?: any
  ): Promise<void> {
    const prevStatus = donation.status;
    if (prevStatus === nextStatus) return;

    const cached = readLocal<FirdausCharityDonation[]>(DONATIONS_STORAGE_KEY, []).map((d) =>
      d.id === donation.id ? { ...d, status: nextStatus, updatedAt: new Date().toISOString() } : d
    );
    writeLocal(DONATIONS_STORAGE_KEY, cached);

    await updateDoc(doc(db, 'firdaus_charity_donations', donation.id), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });

    if (nextStatus === 'verified' && prevStatus !== 'verified') {
      const campaigns = this.getCachedCampaigns();
      const targetCampaign = campaigns.find((c) => c.id === donation.campaignId);
      if (targetCampaign) {
        await this.upsertCampaign(
          {
            ...targetCampaign,
            raisedUsd: Number(((targetCampaign.raisedUsd || 0) + (donation.amountUsd || 0)).toFixed(2)),
            donorsCount: (targetCampaign.donorsCount || 0) + 1,
          },
          adminUser
        );
      }
      const cfg = this.getCachedConfig();
      await this.saveConfig(
        {
          totalRaisedUsd: Number(((cfg.totalRaisedUsd || 0) + (donation.amountUsd || 0)).toFixed(2)),
        },
        adminUser
      );
    }

    window.dispatchEvent(new CustomEvent('sanctuary_firdaus_updated'));
  },

  async postOfficialRoomUpdate(params: {
    text: string;
    pinToTop?: boolean;
    adminUser?: any;
  }): Promise<void> {
    const cleanText = params.text.trim();
    if (!cleanText) return;

    const senderName = 'Firdaus Charity Organisation (Official)';
    const msgPayload = {
      senderId: 'partner_firdaus',
      senderName,
      text: cleanText,
      timestamp: serverTimestamp(),
      isBusiness: false,
      isPinned: Boolean(params.pinToTop),
    };

    // Ensure official room doc exists
    const cfg = this.getCachedConfig();
    await setDoc(
      doc(db, 'rooms', 'group_firdaws_charity'),
      {
        id: 'group_firdaws_charity',
        name: cfg.groupTitle || 'Firdaus Charity Organisation',
        type: 'group',
        isPartner: true,
        verified: cfg.isVerified,
        description: cfg.description,
        chatLocked: cfg.chatLocked,
        lastMessage: cleanText.slice(0, 140),
        updatedAt: serverTimestamp(),
        ...(params.pinToTop
          ? {
              pinnedMessage: {
                id: `pin_${Date.now()}`,
                senderId: 'partner_firdaus',
                senderName,
                text: cleanText,
                timestamp: new Date().toISOString(),
              },
            }
          : {}),
      },
      { merge: true }
    );

    await addDoc(collection(db, 'rooms/group_firdaws_charity/messages'), msgPayload);

    if (params.pinToTop) {
      await this.saveConfig({ bannerAnnouncement: cleanText.slice(0, 260) }, params.adminUser);
    }
  },
};

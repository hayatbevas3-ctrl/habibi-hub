import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  HeartHandshake,
  History,
  ImageOff,
  LayoutGrid,
  Lock,
  LogOut,
  Megaphone,
  MessageSquareOff,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Smartphone,
  Star,
  Trash2,
  Unlock,
  UserMinus,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import FirdawsLogo from './FirdawsLogo';
import { FIRDAUS_MEDIA_PRESETS, resolveFirdausCampaignImage } from './firdausMedia';
import { apiFetch } from '../lib/api.ts';
import { auth } from '../lib/sanctuaryAuth.ts';
import {
  CampaignCategory,
  CampaignStatus,
  DEFAULT_FIRDAUS_CONFIG,
  DonationCurrency,
  DonationIntention,
  DonationPaymentMethod,
  FIRDAUS_CATEGORY_META,
  FIRDAUS_CURRENCY_META,
  FIRDAUS_DONATION_PAYTRUST_URL,
  FirdausAuditEntry,
  FirdausCharityCampaign,
  FirdausCharityConfig,
  FirdausCharityDonation,
  FirdausFieldUpdate,
  FirdausGroupAdmin,
  FirdausModeratedMember,
  FirdausSubRole,
  firdausCharityService,
} from '../services/firdausCharityService';

type PortalSection = 'drives' | 'donations' | 'payments' | 'updates' | 'group' | 'settings';
type AccessRole = 'portal_manager' | 'group_admin' | 'app_admin';

const SUB_ROLE_LABELS: Record<FirdausSubRole, string> = {
  lead_admin: 'Lead Group Admin',
  finance: 'Finance Officer',
  moderator: 'Group Moderator',
};

const SLOW_MODE_OPTIONS = [
  { value: 0, label: 'Off (No delay)' },
  { value: 15, label: '15 seconds' },
  { value: 30, label: '30 seconds' },
  { value: 60, label: '1 minute' },
  { value: 300, label: '5 minutes' },
];

const escapeCsvCell = (raw: unknown): string => {
  const str = String(raw ?? '').replace(/\r?\n/g, ' ');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
};

const formatDateTimeShort = (raw: any): string => {
  if (!raw) return '—';
  const parsed = typeof raw === 'string' || typeof raw === 'number' ? new Date(raw) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

interface FirdausManagerPageProps {
  currentUser?: any;
}

const ALL_CURRENCIES: DonationCurrency[] = ['USD', 'UGX', 'GBP', 'EUR', 'KES'];

const METHOD_LABELS: Record<string, string> = {
  paytrust: 'PayTrust Online',
  mobile_money_mtn: 'MTN Mobile Money',
  mobile_money_airtel: 'Airtel Money',
  mobile_money: 'Mobile Money',
  bank_transfer: 'Bank / SWIFT',
  cash: 'Cash / Offline Box',
  noor_coins: 'Noor Coins',
  hasanat_waqf: 'Hasanat Waqf',
  pledge: 'Direct Pledge',
};

const formatDateShort = (raw: any): string => {
  if (!raw) return '—';
  const parsed = typeof raw === 'string' || typeof raw === 'number' ? new Date(raw) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

const formatOriginalAmount = (d: FirdausCharityDonation): string => {
  if (d.coinsAmount > 0) return `${d.coinsAmount.toLocaleString()} Coins`;
  const code = (d.currency || 'USD') as DonationCurrency;
  const meta = FIRDAUS_CURRENCY_META[code];
  const val = typeof d.displayAmount === 'number' && d.displayAmount > 0 ? d.displayAmount : d.amountUsd;
  if (!meta) return `$${Number(val || 0).toLocaleString()}`;
  const formatted = code === 'UGX' || code === 'KES' ? Math.round(val).toLocaleString() : Number(val).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return `${meta.symbol}${formatted}`;
};

export default function FirdausManagerPage({ currentUser }: FirdausManagerPageProps) {
  const navigate = useNavigate();

  // Bearer token from standalone username/password login is stored strictly in component memory.
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [authViaFirebase, setAuthViaFirebase] = useState(false);
  const [accessRole, setAccessRole] = useState<AccessRole | null>(null);
  const [subRole, setSubRole] = useState<FirdausSubRole>('lead_admin');
  const [actorLabel, setActorLabel] = useState('');

  const [checkingStatus, setCheckingStatus] = useState(true);
  const [portalConfigured, setPortalConfigured] = useState<boolean>(true);
  const [credentialSource, setCredentialSource] = useState<string>('unknown');
  const [authError, setAuthError] = useState('');
  const [submittingAuth, setSubmittingAuth] = useState(false);

  // Blank auth form fields (no hardcoded defaults or credential hints)
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Workspace data
  const [activeSection, setActiveSection] = useState<PortalSection>('drives');
  const [loadingState, setLoadingState] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [config, setConfig] = useState<FirdausCharityConfig>(DEFAULT_FIRDAUS_CONFIG);
  const [campaigns, setCampaigns] = useState<FirdausCharityCampaign[]>([]);
  const [donations, setDonations] = useState<FirdausCharityDonation[]>([]);
  const [updates, setUpdates] = useState<FirdausFieldUpdate[]>([]);
  const [groupAdmins, setGroupAdmins] = useState<FirdausGroupAdmin[]>([]);
  const [auditLog, setAuditLog] = useState<FirdausAuditEntry[]>([]);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // Drives UI state
  const [driveFilter, setDriveFilter] = useState<'all' | 'active' | 'paused' | 'completed'>('all');
  const [driveSearch, setDriveSearch] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [campTitle, setCampTitle] = useState('');
  const [campCategory, setCampCategory] = useState<CampaignCategory>('water');
  const [campStatus, setCampStatus] = useState<CampaignStatus>('active');
  const [campLocation, setCampLocation] = useState('');
  const [campGoalUsd, setCampGoalUsd] = useState('5000');
  const [campRaisedUsd, setCampRaisedUsd] = useState('0');
  const [campSummary, setCampSummary] = useState('');
  const [campImpactNote, setCampImpactNote] = useState('');
  const [campImageUrl, setCampImageUrl] = useState('');
  const [campFeatured, setCampFeatured] = useState(false);
  const [savingCampaign, setSavingCampaign] = useState(false);
  const [busyDriveId, setBusyDriveId] = useState<string | null>(null);
  const [confirmDeleteDriveId, setConfirmDeleteDriveId] = useState<string | null>(null);

  // Donations UI state
  const [donationFilter, setDonationFilter] = useState<'all' | 'pending' | 'verified' | 'rejected'>('all');
  const [donationSearch, setDonationSearch] = useState('');
  const [busyDonationId, setBusyDonationId] = useState<string | null>(null);
  const [offlineFormOpen, setOfflineFormOpen] = useState(false);
  const [offlineDonorName, setOfflineDonorName] = useState('');
  const [offlineAmount, setOfflineAmount] = useState('');
  const [offlineCurrency, setOfflineCurrency] = useState<DonationCurrency>('USD');
  const [offlineCampaignId, setOfflineCampaignId] = useState('general');
  const [offlineMethod, setOfflineMethod] = useState<DonationPaymentMethod>('cash');
  const [offlineIntention, setOfflineIntention] = useState<DonationIntention>('sadaqah');
  const [offlineRef, setOfflineRef] = useState('');
  const [offlineNote, setOfflineNote] = useState('');
  const [offlineAnonymous, setOfflineAnonymous] = useState(false);
  const [savingOffline, setSavingOffline] = useState(false);

  // Group Chat Moderation & Team Delegation state
  const [blockedWordsInput, setBlockedWordsInput] = useState('');
  const [modIdentifier, setModIdentifier] = useState('');
  const [modDisplayName, setModDisplayName] = useState('');
  const [modReason, setModReason] = useState('');
  const [savingMod, setSavingMod] = useState(false);
  const [teamEmail, setTeamEmail] = useState('');
  const [teamName, setTeamName] = useState('');
  const [teamRole, setTeamRole] = useState<FirdausSubRole>('moderator');
  const [savingTeam, setSavingTeam] = useState(false);
  const [busyTeamEmail, setBusyTeamEmail] = useState<string | null>(null);

  // Payments & Org Settings saving
  const [savingConfig, setSavingConfig] = useState(false);

  // Field Updates composer
  const [updateTitle, setUpdateTitle] = useState('');
  const [updateLocation, setUpdateLocation] = useState('');
  const [updateBody, setUpdateBody] = useState('');
  const [updatePinToBanner, setUpdatePinToBanner] = useState(true);
  const [publishingUpdate, setPublishingUpdate] = useState(false);
  const [confirmDeleteUpdateId, setConfirmDeleteUpdateId] = useState<string | null>(null);

  const notify = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const getAuthHeaders = useCallback(async (overrideToken?: string | null): Promise<Record<string, string>> => {
    const token = overrideToken !== undefined ? overrideToken : sessionToken;
    if (token) {
      return { Authorization: `Bearer ${token}` };
    }
    if (auth.currentUser) {
      const idToken = await auth.currentUser.getIdToken();
      return { Authorization: `Bearer ${idToken}` };
    }
    return {};
  }, [sessionToken]);

  const loadWorkspaceState = useCallback(
    async (opts?: { overrideToken?: string | null; viaFirebase?: boolean }) => {
      setLoadingState(true);
      try {
        const headers = await getAuthHeaders(opts?.viaFirebase ? null : opts?.overrideToken);
        if (!headers.Authorization) {
          setSessionToken(null);
          setAuthViaFirebase(false);
          return false;
        }
        const res = await apiFetch('/api/firdaus/manager/state', { headers });
        if (res.status === 401 || res.status === 403) {
          setSessionToken(null);
          setAuthViaFirebase(false);
          setAccessRole(null);
          setAuthError('Your session expired or lacks portal access. Please sign in.');
          return false;
        }
        const data = await res.json();
        if (!res.ok) {
          notify('err', data?.error || 'Could not load Firdaus portal state.');
          return false;
        }
        const nextCfg: FirdausCharityConfig = { ...DEFAULT_FIRDAUS_CONFIG, ...(data.config || {}) };
        const nextCamps: FirdausCharityCampaign[] = Array.isArray(data.campaigns) ? data.campaigns : [];
        const nextUpdates: FirdausFieldUpdate[] = Array.isArray(data.updates) ? data.updates : [];
        setConfig(nextCfg);
        setBlockedWordsInput(Array.isArray(nextCfg.blockedWords) ? nextCfg.blockedWords.join(', ') : '');
        setCampaigns(nextCamps);
        setDonations(Array.isArray(data.donations) ? data.donations : []);
        setUpdates(nextUpdates);
        setGroupAdmins(Array.isArray(data.groupAdmins) ? data.groupAdmins : []);
        setAuditLog(Array.isArray(data.auditLog) ? data.auditLog : []);
        const resolvedRole = (data.accessRole as AccessRole) || (opts?.viaFirebase ? 'group_admin' : 'portal_manager');
        setAccessRole(resolvedRole);
        const resolvedSub = (data.subRole as FirdausSubRole) || 'lead_admin';
        setSubRole(resolvedRole === 'group_admin' ? resolvedSub : 'lead_admin');
        setActorLabel(String(data.actor || ''));
        firdausCharityService.applyServerSnapshot(nextCfg, nextCamps, nextUpdates);
        return true;
      } catch {
        notify('err', 'Network error loading Firdaus portal data.');
        return false;
      } finally {
        setLoadingState(false);
      }
    },
    [getAuthHeaders, notify]
  );

  // Initial check: auto-enter for verified Firebase main admin or appointed Firdaus Group Admin
  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      setCheckingStatus(true);
      try {
        const status = await firdausCharityService.checkManagerAccess();
        if (cancelled) return;
        setPortalConfigured(Boolean(status.configured));
        setCredentialSource(status.source || 'unknown');
        if (status.canAccessDirectly && auth.currentUser) {
          setAuthViaFirebase(true);
          setAccessRole(status.accessRole || 'group_admin');
          if (status.subRole) setSubRole(status.subRole);
          setActorLabel(status.actorName || currentUser?.displayName || currentUser?.email || '');
          await loadWorkspaceState({ viaFirebase: true });
        }
      } finally {
        if (!cancelled) setCheckingStatus(false);
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, [currentUser?.uid, currentUser?.email, loadWorkspaceState]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const username = usernameInput.trim();
    const password = passwordInput;
    if (username.length < 2 || password.length < 4) {
      setAuthError('Enter a valid username (at least 2 characters) and password (at least 4 characters).');
      return;
    }
    const isSetup = !portalConfigured && credentialSource === 'unset';
    if (isSetup && password !== confirmPasswordInput) {
      setAuthError('Passwords do not match.');
      return;
    }
    setSubmittingAuth(true);
    try {
      const endpoint = isSetup ? '/api/firdaus/manager/setup' : '/api/firdaus/manager/login';
      const res = await apiFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.token) {
        setAuthError(data?.error || 'Could not authenticate.');
        return;
      }
      const token = String(data.token);
      setSessionToken(token);
      setAuthViaFirebase(false);
      setPortalConfigured(true);
      setUsernameInput('');
      setPasswordInput('');
      setConfirmPasswordInput('');
      await loadWorkspaceState({ overrideToken: token, viaFirebase: false });
      notify('ok', isSetup ? 'Portal credentials saved. Welcome to the Firdaus Partner Portal.' : 'Signed in to the Firdaus Partner Portal.');
    } catch {
      setAuthError('Unable to reach server. Check your connection and try again.');
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleSignOut = () => {
    setSessionToken(null);
    setAuthViaFirebase(false);
    setAccessRole(null);
    setSubRole('lead_admin');
    setActorLabel('');
    setDonations([]);
    setGroupAdmins([]);
    setAuditLog([]);
    if (auth.currentUser) {
      navigate('/firdaus-charity');
    }
  };

  const openNewDriveEditor = () => {
    setEditingId(null);
    setCampTitle('');
    setCampCategory('water');
    setCampStatus('active');
    setCampLocation('Kampala, Uganda');
    setCampGoalUsd('5000');
    setCampRaisedUsd('0');
    setCampSummary('');
    setCampImpactNote('');
    setCampImageUrl('');
    setCampFeatured(true);
    setEditorOpen(true);
  };

  const openEditDriveEditor = (camp: FirdausCharityCampaign) => {
    setEditingId(camp.id);
    setCampTitle(camp.title);
    setCampCategory(camp.category);
    setCampStatus(camp.status);
    setCampLocation(camp.location || '');
    setCampGoalUsd(String(camp.goalUsd || 1000));
    setCampRaisedUsd(String(camp.raisedUsd || 0));
    setCampSummary(camp.summary || '');
    setCampImpactNote(camp.impactNote || '');
    setCampImageUrl(camp.imageUrl || '');
    setCampFeatured(Boolean(camp.featured));
    setEditorOpen(true);
  };

  const handleSaveDrive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (campTitle.trim().length < 2) {
      notify('err', 'Please enter a campaign title.');
      return;
    }
    setSavingCampaign(true);
    try {
      const headers = { ...(await getAuthHeaders()), 'Content-Type': 'application/json' };
      const existing = editingId ? campaigns.find((c) => c.id === editingId) : undefined;
      const payload = {
        id: editingId || undefined,
        title: campTitle.trim(),
        category: campCategory,
        status: campStatus,
        location: campLocation.trim() || 'East Africa',
        goalUsd: Math.max(10, Number(campGoalUsd) || 1000),
        raisedUsd: Math.max(0, Number(campRaisedUsd) || 0),
        coinsContributed: existing?.coinsContributed || 0,
        donorsCount: existing?.donorsCount || 0,
        summary: campSummary.trim(),
        impactNote: campImpactNote.trim(),
        imageUrl: campImageUrl.trim(),
        featured: campFeatured,
      };
      const res = await apiFetch('/api/firdaus/manager/campaigns', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify('err', data?.error || 'Could not save drive.');
        return;
      }
      const nextCfg = { ...DEFAULT_FIRDAUS_CONFIG, ...(data.config || config) };
      const nextCamps = Array.isArray(data.campaigns) ? data.campaigns : campaigns;
      const nextUpdates = Array.isArray(data.updates) ? data.updates : updates;
      setConfig(nextCfg);
      setCampaigns(nextCamps);
      setUpdates(nextUpdates);
      firdausCharityService.applyServerSnapshot(nextCfg, nextCamps, nextUpdates);
      if (accessRole === 'app_admin' && data.campaign) {
        void firdausCharityService.upsertCampaign(data.campaign, currentUser).catch(() => {});
      }
      setEditorOpen(false);
      notify('ok', editingId ? 'Humanitarian drive updated for all users.' : 'New humanitarian drive published live.');
    } catch {
      notify('err', 'Network error while saving drive.');
    } finally {
      setSavingCampaign(false);
    }
  };

  const handleToggleDriveVisibility = async (camp: FirdausCharityCampaign) => {
    const nextStatus: CampaignStatus = camp.status === 'active' ? 'paused' : 'active';
    setBusyDriveId(camp.id);
    try {
      const headers = { ...(await getAuthHeaders()), 'Content-Type': 'application/json' };
      const res = await apiFetch('/api/firdaus/manager/campaigns', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...camp, status: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify('err', data?.error || 'Could not update visibility.');
        return;
      }
      setCampaigns(data.campaigns || campaigns);
      firdausCharityService.applyServerSnapshot(data.config || config, data.campaigns || campaigns, data.updates || updates);
      if (accessRole === 'app_admin' && data.campaign) {
        void firdausCharityService.upsertCampaign(data.campaign, currentUser).catch(() => {});
      }
      notify('ok', nextStatus === 'active' ? `"${camp.title}" is now visible to supporters.` : `"${camp.title}" is now hidden from supporters.`);
    } catch {
      notify('err', 'Network error updating visibility.');
    } finally {
      setBusyDriveId(null);
    }
  };

  const handleDeleteDrive = async (campId: string) => {
    setBusyDriveId(campId);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`/api/firdaus/manager/campaigns/${encodeURIComponent(campId)}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify('err', data?.error || 'Could not delete drive.');
        return;
      }
      setConfig({ ...DEFAULT_FIRDAUS_CONFIG, ...(data.config || config) });
      setCampaigns(data.campaigns || []);
      firdausCharityService.applyServerSnapshot(data.config || config, data.campaigns || [], data.updates || updates);
      if (accessRole === 'app_admin') {
        void firdausCharityService.deleteCampaign(campId, currentUser).catch(() => {});
      }
      setConfirmDeleteDriveId(null);
      notify('ok', 'Humanitarian drive removed.');
    } catch {
      notify('err', 'Network error removing drive.');
    } finally {
      setBusyDriveId(null);
    }
  };

  const handleReviewDonation = async (donationId: string, nextStatus: 'verified' | 'rejected') => {
    setBusyDonationId(donationId);
    try {
      const headers = { ...(await getAuthHeaders()), 'Content-Type': 'application/json' };
      const res = await apiFetch(`/api/firdaus/manager/donations/${encodeURIComponent(donationId)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify('err', data?.error || 'Could not update donation status.');
        return;
      }
      setDonations(Array.isArray(data.donations) ? data.donations : donations);
      if (data.config) setConfig({ ...DEFAULT_FIRDAUS_CONFIG, ...data.config });
      if (Array.isArray(data.campaigns)) setCampaigns(data.campaigns);
      firdausCharityService.applyServerSnapshot(data.config || config, data.campaigns || campaigns, data.updates || updates);
      notify('ok', nextStatus === 'verified' ? 'Donation verified and campaign totals updated.' : 'Donation marked as rejected.');
    } catch {
      notify('err', 'Network error updating donation status.');
    } finally {
      setBusyDonationId(null);
    }
  };

  const patchServerConfig = async (partial: Partial<FirdausCharityConfig>, successMessage: string) => {
    setSavingConfig(true);
    try {
      const headers = { ...(await getAuthHeaders()), 'Content-Type': 'application/json' };
      const res = await apiFetch('/api/firdaus/manager/config', {
        method: 'PATCH',
        headers,
        body: JSON.stringify(partial),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify('err', data?.error || 'Could not save settings.');
        return;
      }
      const nextCfg = { ...DEFAULT_FIRDAUS_CONFIG, ...(data.config || config) };
      setConfig(nextCfg);
      if (Array.isArray(nextCfg.blockedWords)) {
        setBlockedWordsInput(nextCfg.blockedWords.join(', '));
      }
      if (Array.isArray(data.auditLog)) setAuditLog(data.auditLog);
      firdausCharityService.applyServerSnapshot(nextCfg, data.campaigns || campaigns, data.updates || updates);
      if (accessRole === 'app_admin') {
        void firdausCharityService.saveConfig(partial, currentUser).catch(() => {});
      }
      notify('ok', successMessage);
    } catch {
      notify('err', 'Network error while saving settings.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleToggleCurrency = (code: DonationCurrency) => {
    const current = Array.isArray(config.acceptedCurrencies) && config.acceptedCurrencies.length > 0
      ? config.acceptedCurrencies
      : ALL_CURRENCIES;
    const exists = current.includes(code);
    if (exists && current.length === 1) return;
    const next = exists ? current.filter((c) => c !== code) : [...current, code];
    setConfig((prev) => ({ ...prev, acceptedCurrencies: next }));
  };

  const handlePublishUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (updateTitle.trim().length < 2 || updateBody.trim().length < 2) {
      notify('err', 'Add a headline and message before publishing.');
      return;
    }
    setPublishingUpdate(true);
    try {
      const headers = { ...(await getAuthHeaders()), 'Content-Type': 'application/json' };
      const res = await apiFetch('/api/firdaus/manager/updates', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: updateTitle.trim(),
          location: updateLocation.trim(),
          body: updateBody.trim(),
          pinToBanner: updatePinToBanner,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify('err', data?.error || 'Could not publish update.');
        return;
      }
      const nextCfg = { ...DEFAULT_FIRDAUS_CONFIG, ...(data.config || config) };
      const nextUpdates: FirdausFieldUpdate[] = Array.isArray(data.updates) ? data.updates : updates;
      setConfig(nextCfg);
      setUpdates(nextUpdates);
      firdausCharityService.applyServerSnapshot(nextCfg, data.campaigns || campaigns, nextUpdates);
      if (accessRole === 'app_admin') {
        void firdausCharityService
          .postOfficialRoomUpdate({
            text: `${updateTitle.trim()}${updateLocation.trim() ? ` (${updateLocation.trim()})` : ''}\n${updateBody.trim()}`,
            pinToTop: updatePinToBanner,
            adminUser: currentUser,
          })
          .catch(() => {});
      }
      setUpdateTitle('');
      setUpdateLocation('');
      setUpdateBody('');
      notify('ok', 'Field update published to the Firdaus Charity hub.');
    } catch {
      notify('err', 'Network error publishing field update.');
    } finally {
      setPublishingUpdate(false);
    }
  };

  const handleDeleteUpdate = async (id: string) => {
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`/api/firdaus/manager/updates/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify('err', data?.error || 'Could not remove update.');
        return;
      }
      const nextUpdates: FirdausFieldUpdate[] = Array.isArray(data.updates) ? data.updates : [];
      setUpdates(nextUpdates);
      if (Array.isArray(data.auditLog)) setAuditLog(data.auditLog);
      firdausCharityService.applyServerSnapshot(config, campaigns, nextUpdates);
      setConfirmDeleteUpdateId(null);
      notify('ok', 'Field update removed.');
    } catch {
      notify('err', 'Network error removing update.');
    }
  };

  const handleLogOfflineDonation = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(offlineAmount);
    if (offlineDonorName.trim().length < 2 || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      notify('err', 'Enter a supporter or collection label and a valid positive amount.');
      return;
    }
    setSavingOffline(true);
    try {
      const headers = { ...(await getAuthHeaders()), 'Content-Type': 'application/json' };
      const res = await apiFetch('/api/firdaus/manager/donations/manual', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          donorName: offlineDonorName.trim(),
          displayAmount: numericAmount,
          currency: offlineCurrency,
          campaignId: offlineCampaignId,
          paymentMethod: offlineMethod,
          intention: offlineIntention,
          transactionRef: offlineRef.trim(),
          note: offlineNote.trim(),
          anonymous: offlineAnonymous,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify('err', data?.error || 'Could not record offline donation.');
        return;
      }
      if (data.config) setConfig({ ...DEFAULT_FIRDAUS_CONFIG, ...data.config });
      if (Array.isArray(data.campaigns)) setCampaigns(data.campaigns);
      if (Array.isArray(data.donations)) setDonations(data.donations);
      if (Array.isArray(data.auditLog)) setAuditLog(data.auditLog);
      firdausCharityService.applyServerSnapshot(data.config || config, data.campaigns || campaigns, data.updates || updates);
      setOfflineDonorName('');
      setOfflineAmount('');
      setOfflineRef('');
      setOfflineNote('');
      setOfflineAnonymous(false);
      setOfflineFormOpen(false);
      notify('ok', 'Offline donation recorded as verified and campaign totals updated.');
    } catch {
      notify('err', 'Network error recording offline donation.');
    } finally {
      setSavingOffline(false);
    }
  };

  const handleExportDonationsCsv = () => {
    const header = [
      'Reference',
      'Date',
      'Supporter',
      'Email',
      'Phone',
      'Campaign',
      'Intention',
      'Frequency',
      'Method',
      'Transaction Ref',
      'Original Amount',
      'Currency',
      'USD Equivalent',
      'Status',
      'Note',
    ];
    const rows = filteredDonations.map((d) => [
      d.referenceCode || d.id,
      formatDateShort(d.createdAt),
      d.anonymous ? 'Anonymous Supporter' : d.donorName,
      d.anonymous ? '' : d.donorEmail || '',
      d.anonymous ? '' : d.donorPhone || '',
      d.campaignTitle || 'General Firdaus Relief Fund',
      d.intention || 'sadaqah',
      d.frequency || 'one_time',
      METHOD_LABELS[d.paymentMethod] || d.paymentMethod,
      d.transactionRef || '',
      typeof d.displayAmount === 'number' && d.displayAmount > 0 ? d.displayAmount : d.amountUsd,
      d.currency || 'USD',
      Number(d.amountUsd || 0).toFixed(2),
      d.status,
      d.note || '',
    ]);
    const csv = [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `firdaus-donations-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    notify('ok', `Exported ${filteredDonations.length} donation record${filteredDonations.length === 1 ? '' : 's'} to CSV.`);
  };

  const handleModerateMember = async (action: 'mute' | 'ban') => {
    const raw = modIdentifier.trim();
    if (!raw) {
      notify('err', 'Enter the member email address or user ID first.');
      return;
    }
    const isEmail = raw.includes('@');
    setSavingMod(true);
    try {
      const headers = { ...(await getAuthHeaders()), 'Content-Type': 'application/json' };
      const res = await apiFetch('/api/firdaus/manager/moderation', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action,
          ...(isEmail ? { email: raw.toLowerCase() } : { uid: raw }),
          displayName: modDisplayName.trim(),
          reason: modReason.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify('err', data?.error || 'Could not apply moderation action.');
        return;
      }
      const nextCfg = { ...DEFAULT_FIRDAUS_CONFIG, ...(data.config || config) };
      setConfig(nextCfg);
      if (Array.isArray(data.auditLog)) setAuditLog(data.auditLog);
      firdausCharityService.applyServerSnapshot(nextCfg, data.campaigns || campaigns, data.updates || updates);
      setModIdentifier('');
      setModDisplayName('');
      setModReason('');
      notify('ok', action === 'ban' ? 'Member restricted from posting in the Firdaus group.' : 'Member muted in the Firdaus group.');
    } catch {
      notify('err', 'Network error updating moderation list.');
    } finally {
      setSavingMod(false);
    }
  };

  const handleRestoreMember = async (key: string, action: 'mute' | 'ban') => {
    setSavingMod(true);
    try {
      const headers = await getAuthHeaders();
      const params = new URLSearchParams({ key, action });
      const res = await apiFetch(`/api/firdaus/manager/moderation?${params.toString()}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify('err', data?.error || 'Could not restore member.');
        return;
      }
      const nextCfg = { ...DEFAULT_FIRDAUS_CONFIG, ...(data.config || config) };
      setConfig(nextCfg);
      if (Array.isArray(data.auditLog)) setAuditLog(data.auditLog);
      firdausCharityService.applyServerSnapshot(nextCfg, data.campaigns || campaigns, data.updates || updates);
      notify('ok', 'Restored group chat posting access.');
    } catch {
      notify('err', 'Network error restoring member.');
    } finally {
      setSavingMod(false);
    }
  };

  const handleAddTeamMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = teamEmail.trim().toLowerCase();
    if (!email) return;
    setSavingTeam(true);
    try {
      const headers = { ...(await getAuthHeaders()), 'Content-Type': 'application/json' };
      const res = await apiFetch('/api/firdaus/manager/team', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email,
          displayName: teamName.trim(),
          subRole: isAppAdmin ? teamRole : teamRole === 'lead_admin' ? 'moderator' : teamRole,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify('err', data?.error || 'Could not add team member.');
        return;
      }
      if (Array.isArray(data.groupAdmins)) setGroupAdmins(data.groupAdmins);
      if (Array.isArray(data.auditLog)) setAuditLog(data.auditLog);
      setTeamEmail('');
      setTeamName('');
      notify('ok', 'Team member access updated.');
    } catch {
      notify('err', 'Network error updating Firdaus team.');
    } finally {
      setSavingTeam(false);
    }
  };

  const handleRemoveTeamMember = async (email: string) => {
    setBusyTeamEmail(email.toLowerCase());
    try {
      const headers = await getAuthHeaders();
      const params = new URLSearchParams({ email });
      const res = await apiFetch(`/api/firdaus/manager/team?${params.toString()}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify('err', data?.error || 'Could not remove team member.');
        return;
      }
      if (Array.isArray(data.groupAdmins)) setGroupAdmins(data.groupAdmins);
      if (Array.isArray(data.auditLog)) setAuditLog(data.auditLog);
      notify('ok', `Removed ${email} from the Firdaus team.`);
    } catch {
      notify('err', 'Network error removing team member.');
    } finally {
      setBusyTeamEmail(null);
    }
  };

  const isAuthenticated = Boolean(sessionToken || authViaFirebase);
  const isAppAdmin = accessRole === 'app_admin';
  const isFullManager =
    accessRole === 'app_admin' ||
    accessRole === 'portal_manager' ||
    (accessRole === 'group_admin' && subRole === 'lead_admin');
  const canWriteDrives = isFullManager || subRole === 'finance';
  const canDeleteDrives = isFullManager;
  const canManageDonations = isFullManager || subRole === 'finance';
  const canWritePayments = isFullManager || subRole === 'finance';
  const canWriteOrg = isFullManager;
  const canModerateGroup = isFullManager || subRole === 'moderator';
  const canWriteUpdates = isFullManager || subRole === 'moderator';
  const canManageTeam = isFullManager;

  const roleBadgeText =
    accessRole === 'app_admin'
      ? 'Sanctuary Admin'
      : accessRole === 'portal_manager'
        ? 'Charity Manager'
        : SUB_ROLE_LABELS[subRole] || 'Lead Group Admin';

  const mutedMembers: FirdausModeratedMember[] = Array.isArray(config.mutedMembers) ? config.mutedMembers : [];
  const bannedMembers: FirdausModeratedMember[] = Array.isArray(config.bannedMembers) ? config.bannedMembers : [];

  const visibleDrivesCount = campaigns.filter((c) => c.status === 'active').length;
  const hiddenDrivesCount = campaigns.filter((c) => c.status === 'paused').length;
  const pendingDonationsCount = donations.filter((d) => d.status === 'pending').length;

  const filteredDrives = useMemo(() => {
    const q = driveSearch.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (driveFilter !== 'all' && c.status !== driveFilter) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        (c.location || '').toLowerCase().includes(q) ||
        (c.category || '').toLowerCase().includes(q)
      );
    });
  }, [campaigns, driveFilter, driveSearch]);

  const filteredDonations = useMemo(() => {
    const q = donationSearch.trim().toLowerCase();
    return donations.filter((d) => {
      if (donationFilter !== 'all' && d.status !== donationFilter) return false;
      if (!q) return true;
      return (
        (d.donorName || '').toLowerCase().includes(q) ||
        (d.referenceCode || '').toLowerCase().includes(q) ||
        (d.campaignTitle || '').toLowerCase().includes(q) ||
        (d.transactionRef || '').toLowerCase().includes(q)
      );
    });
  }, [donations, donationFilter, donationSearch]);

  const navItems: Array<{ id: PortalSection; label: string; icon: React.ComponentType<{ size?: number; className?: string }>; count?: number }> = [
    { id: 'drives', label: 'Drives', icon: LayoutGrid, count: campaigns.length },
    { id: 'donations', label: 'Donations', icon: HeartHandshake, count: pendingDonationsCount > 0 ? pendingDonationsCount : undefined },
    { id: 'payments', label: 'Payment Accounts', icon: CreditCard },
    { id: 'updates', label: 'Field Updates', icon: Megaphone, count: updates.length > 0 ? updates.length : undefined },
    { id: 'group', label: 'Group & Team', icon: Shield, count: mutedMembers.length + bannedMembers.length > 0 ? mutedMembers.length + bannedMembers.length : undefined },
    { id: 'settings', label: 'Organisation', icon: Settings },
  ];

  const activeNavLabel = navItems.find((n) => n.id === activeSection)?.label || 'Drives';

  if (checkingStatus) {
    return (
      <div className="min-h-screen w-full bg-[#06131a] text-slate-100 flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-4">
          <FirdawsLogo variant="icon" size="lg" dark />
          <p className="text-xs tracking-[0.2em] uppercase text-emerald-300/80 font-semibold">
            Opening Firdaus Partner Portal
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    const isSetupMode = !portalConfigured && credentialSource === 'unset';
    return (
      <div className="min-h-screen w-full bg-[#06131a] text-slate-100 flex flex-col">
        <header className="w-full border-b border-white/10 px-5 sm:px-8 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <FirdawsLogo variant="icon" size="sm" dark />
            <div className="min-w-0">
              <p className="text-xs font-bold tracking-[0.14em] uppercase text-white truncate">
                Firdaus Charity Organisation
              </p>
              <p className="text-[11px] text-slate-400">Dedicated Partner Portal</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate(currentUser ? '/firdaus-charity' : '/')}
            className="min-h-[38px] px-3.5 rounded-lg border border-white/15 text-xs font-semibold text-slate-200 hover:bg-white/5 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft size={14} />
            <span>{currentUser ? 'Back to Charity Hub' : 'Back to App'}</span>
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-5 sm:p-8">
          <div className="w-full max-w-md border border-white/10 bg-[#091b24] rounded-2xl p-6 sm:p-8 space-y-6">
            <div className="space-y-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-emerald-400">
                {isSetupMode ? 'Initial Portal Setup' : 'Partner Sign In'}
              </p>
              <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-white leading-tight [text-wrap:balance]">
                {isSetupMode ? 'Create Firdaus portal credentials' : 'Manage Firdaus humanitarian drives'}
              </h1>
              <p className="text-sm text-slate-400 leading-relaxed">
                {isSetupMode
                  ? 'Set the standalone username and password for Firdaus Charity managers. This portal is completely separate from the main app administration panel.'
                  : 'Sign in with your assigned Firdaus portal username and password to manage drives, payment details, donations, and field updates.'}
              </p>
            </div>

            {authError && (
              <div className="px-3.5 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
                {authError}
              </div>
            )}

            <form onSubmit={handleAuthSubmit} autoComplete="off" className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="firdaus-portal-username" className="block text-xs font-medium text-slate-300">
                  Username
                </label>
                <input
                  id="firdaus-portal-username"
                  type="text"
                  name="portal_user"
                  autoComplete="off"
                  required
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="firdaus-portal-password" className="block text-xs font-medium text-slate-300">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="firdaus-portal-password"
                    type={showPassword ? 'text' : 'password'}
                    name="portal_pass"
                    autoComplete="new-password"
                    required
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    className="w-full min-h-[44px] pl-3.5 pr-11 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              {isSetupMode && (
                <div className="space-y-1.5">
                  <label htmlFor="firdaus-portal-confirm" className="block text-xs font-medium text-slate-300">
                    Confirm password
                  </label>
                  <input
                    id="firdaus-portal-confirm"
                    type={showPassword ? 'text' : 'password'}
                    name="portal_pass_confirm"
                    autoComplete="new-password"
                    required
                    value={confirmPasswordInput}
                    onChange={(e) => setConfirmPasswordInput(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submittingAuth}
                className="w-full min-h-[46px] rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-sm font-bold transition-colors cursor-pointer"
              >
                {submittingAuth ? 'Verifying...' : isSetupMode ? 'Save Credentials & Enter Portal' : 'Sign In to Portal'}
              </button>
            </form>

            <p className="text-xs text-slate-400 pt-3 border-t border-white/10 leading-relaxed">
              Appointed Firdaus Group Admins enter automatically when signed in to their account in the app. Changes saved here update live for all supporters.
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-[#06131a] text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Sidebar (completely isolated from main Sanctuary Admin) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-white/10 bg-[#081821]">
        <div className="px-5 py-5 border-b border-white/10 flex items-center gap-3">
          <FirdawsLogo variant="icon" size="sm" dark />
          <div className="min-w-0">
            <p className="text-xs font-bold tracking-[0.12em] uppercase text-white truncate">Firdaus Portal</p>
            <p className="text-[11px] text-emerald-400/90 truncate">{roleBadgeText}</p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`w-full min-h-[42px] px-3 rounded-lg text-sm font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon size={16} className="shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.count === 'number' && (
                  <span className="text-xs font-mono tabular-nums text-slate-400">{item.count}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-2.5">
          {actorLabel && (
            <p className="text-[11px] text-slate-400 truncate" title={actorLabel}>
              Signed in: <span className="text-slate-200">{actorLabel}</span>
            </p>
          )}
          <button
            type="button"
            onClick={() => navigate('/firdaus-charity')}
            className="w-full min-h-[38px] px-3 rounded-lg border border-white/15 text-xs font-semibold text-slate-200 hover:bg-white/5 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>View Public Hub</span>
            <ExternalLink size={13} />
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full min-h-[38px] px-3 rounded-lg text-xs font-semibold text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut size={13} />
            <span>{authViaFirebase ? 'Exit Portal' : 'Sign Out'}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 bg-[#06131a]/95 backdrop-blur border-b border-white/10">
          <div className="px-4 sm:px-8 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="lg:hidden">
                <FirdawsLogo variant="icon" size="sm" dark />
              </div>
              <div className="min-w-0 text-sm truncate">
                <span className="text-slate-400 hidden sm:inline">Firdaus Charity</span>
                <span className="text-white/25 mx-2 hidden sm:inline">/</span>
                <span className="font-semibold text-white">{activeNavLabel}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void loadWorkspaceState({ viaFirebase: authViaFirebase })}
                disabled={loadingState}
                className="min-h-[36px] px-3 rounded-lg border border-white/15 text-xs font-semibold text-slate-200 hover:bg-white/5 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw size={13} className={loadingState ? 'animate-spin' : ''} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('/firdaus-charity')}
                className="lg:hidden min-h-[36px] px-3 rounded-lg border border-white/15 text-xs font-semibold text-slate-200 hover:bg-white/5 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Hub</span>
                <ExternalLink size={12} />
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="lg:hidden min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-rose-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                aria-label="Sign out"
              >
                <LogOut size={14} />
              </button>
            </div>
          </div>

          {/* Mobile Horizontal Nav */}
          <div className="lg:hidden flex items-center gap-1 overflow-x-auto px-4 pb-2.5 border-t border-white/5 pt-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 bg-white/5'
                  }`}
                >
                  <Icon size={14} />
                  <span>{item.label}</span>
                  {typeof item.count === 'number' && (
                    <span className={`font-mono tabular-nums ${active ? 'text-slate-900' : 'text-slate-400'}`}>
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
          {toast && (
            <div
              className={`px-4 py-3 rounded-lg border text-sm flex items-center justify-between gap-3 ${
                toast.kind === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                  : 'bg-rose-500/10 border-rose-500/35 text-rose-200'
              }`}
            >
              <span>{toast.text}</span>
              <button type="button" onClick={() => setToast(null)} className="text-current opacity-70 hover:opacity-100 cursor-pointer">
                <X size={15} />
              </button>
            </div>
          )}

          {/* SECTION 1: DRIVES */}
          {activeSection === 'drives' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-white">Humanitarian Drives</h1>
                  <p className="text-sm text-slate-400 mt-1">
                    Create, update, hide, or complete charity campaigns. Published edits show live across web and mobile.
                  </p>
                </div>
                {canWriteDrives ? (
                  <button
                    type="button"
                    onClick={openNewDriveEditor}
                    className="min-h-[42px] px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus size={15} />
                    <span>New Drive</span>
                  </button>
                ) : (
                  <p className="text-xs text-slate-400">Read-only for {roleBadgeText}.</p>
                )}
              </div>

              {/* KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-white/10 divide-y lg:divide-y-0 lg:divide-x divide-white/10">
                <div className="py-4 pr-4">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">Total Raised</p>
                  <p className="text-2xl font-semibold text-white tabular-nums mt-1">
                    ${Number(config.totalRaisedUsd || 0).toLocaleString()}
                  </p>
                </div>
                <div className="py-4 lg:px-6 pl-4 lg:pl-6">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">Visible Drives</p>
                  <p className="text-2xl font-semibold text-emerald-400 tabular-nums mt-1">{visibleDrivesCount}</p>
                </div>
                <div className="py-4 pr-4 lg:px-6">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">Hidden Drives</p>
                  <p className="text-2xl font-semibold text-amber-300 tabular-nums mt-1">{hiddenDrivesCount}</p>
                </div>
                <div className="py-4 pl-4 lg:pl-6">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">Pending Pledges</p>
                  <p className="text-2xl font-semibold text-white tabular-nums mt-1">{pendingDonationsCount}</p>
                </div>
              </div>

              {/* Inline Create / Edit Form */}
              {editorOpen && (
                <form
                  onSubmit={handleSaveDrive}
                  className="p-5 sm:p-6 rounded-xl border border-emerald-500/30 bg-[#091b24] space-y-4"
                >
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <h2 className="text-base font-semibold text-white">
                      {editingId ? 'Edit Humanitarian Drive' : 'Create Humanitarian Drive'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setEditorOpen(false)}
                      className="text-xs text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <X size={14} /> Close
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5 md:col-span-2">
                      <label className="text-xs text-slate-300 font-medium">Campaign Title</label>
                      <input
                        type="text"
                        required
                        value={campTitle}
                        onChange={(e) => setCampTitle(e.target.value)}
                        placeholder="e.g. Solar Clean Water Borehole — Jinja District"
                        className="w-full min-h-[42px] px-3.5 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs text-slate-300 font-medium">Category</label>
                      <select
                        value={campCategory}
                        onChange={(e) => setCampCategory(e.target.value as CampaignCategory)}
                        className="w-full min-h-[42px] px-3 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                      >
                        {Object.entries(FIRDAUS_CATEGORY_META).map(([key, meta]) => (
                          <option key={key} value={key}>
                            {meta.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs text-slate-300 font-medium">Visibility Status</label>
                      <select
                        value={campStatus}
                        onChange={(e) => setCampStatus(e.target.value as CampaignStatus)}
                        className="w-full min-h-[42px] px-3 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                      >
                        <option value="active">Visible (Active)</option>
                        <option value="paused">Hidden (Paused)</option>
                        <option value="completed">Completed</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs text-slate-300 font-medium">Location</label>
                      <input
                        type="text"
                        value={campLocation}
                        onChange={(e) => setCampLocation(e.target.value)}
                        placeholder="Kampala & Eastern Uganda"
                        className="w-full min-h-[42px] px-3.5 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className="text-xs text-slate-300 font-medium">Goal (USD)</label>
                        <input
                          type="number"
                          min={10}
                          value={campGoalUsd}
                          onChange={(e) => setCampGoalUsd(e.target.value)}
                          className="w-full min-h-[42px] px-3 rounded-lg bg-[#051016] border border-white/15 text-sm text-white font-mono tabular-nums outline-none focus:border-emerald-400"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs text-slate-300 font-medium">Raised (USD)</label>
                        <input
                          type="number"
                          min={0}
                          value={campRaisedUsd}
                          onChange={(e) => setCampRaisedUsd(e.target.value)}
                          className="w-full min-h-[42px] px-3 rounded-lg bg-[#051016] border border-white/15 text-sm text-emerald-300 font-mono tabular-nums outline-none focus:border-emerald-400"
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5 md:col-span-2">
                      <label className="text-xs text-slate-300 font-medium">Summary &amp; Distribution Plan</label>
                      <textarea
                        rows={3}
                        required
                        value={campSummary}
                        onChange={(e) => setCampSummary(e.target.value)}
                        placeholder="Explain who this drive helps and how funds are delivered..."
                        className="w-full p-3.5 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                      />
                    </div>
                    <div className="space-y-1.5 md:col-span-2">
                      <label className="text-xs text-slate-300 font-medium">Tangible Impact Line (optional)</label>
                      <input
                        type="text"
                        value={campImpactNote}
                        onChange={(e) => setCampImpactNote(e.target.value)}
                        placeholder="e.g. $25 provides safe drinking water access for one family"
                        className="w-full min-h-[42px] px-3.5 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                      />
                    </div>
                    <div className="space-y-2 md:col-span-2">
                      <label className="text-xs text-slate-300 font-medium">Campaign Photo (preset or https:// image URL)</label>
                      <input
                        type="text"
                        value={campImageUrl}
                        onChange={(e) => setCampImageUrl(e.target.value)}
                        placeholder="Leave blank to match category photo, or paste https://..."
                        className="w-full min-h-[42px] px-3.5 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                      />
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                        {FIRDAUS_MEDIA_PRESETS.map((preset) => {
                          const selected = campImageUrl === preset.publicPath;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => setCampImageUrl(preset.publicPath)}
                              className={`text-left rounded-lg overflow-hidden border transition-colors cursor-pointer ${
                                selected ? 'border-emerald-400' : 'border-white/10 hover:border-white/30'
                              }`}
                            >
                              <img
                                src={preset.src}
                                alt={preset.label}
                                referrerPolicy="no-referrer"
                                className="w-full h-16 object-cover"
                              />
                              <p className="px-2 py-1.5 text-[11px] text-slate-200 truncate bg-[#051016]">
                                {preset.label}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={campFeatured}
                      onChange={(e) => setCampFeatured(e.target.checked)}
                    />
                    <span>Feature at the top of the Firdaus Charity hub</span>
                  </label>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => setEditorOpen(false)}
                      className="min-h-[40px] px-4 rounded-lg border border-white/15 text-xs font-semibold text-slate-300 hover:bg-white/5 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingCampaign}
                      className="min-h-[40px] px-5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Save size={14} />
                      <span>{savingCampaign ? 'Saving...' : editingId ? 'Save Changes' : 'Publish Drive'}</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Search & Filter Toolbar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 overflow-x-auto">
                  {(
                    [
                      ['all', 'All'],
                      ['active', 'Visible'],
                      ['paused', 'Hidden'],
                      ['completed', 'Completed'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDriveFilter(val)}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                        driveFilter === val
                          ? 'bg-white text-slate-950'
                          : 'bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full sm:w-64">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={driveSearch}
                    onChange={(e) => setDriveSearch(e.target.value)}
                    placeholder="Search drives..."
                    className="w-full min-h-[38px] pl-9 pr-3 rounded-lg bg-[#091b24] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              {/* Drives List */}
              <div className="divide-y divide-white/10 border-y border-white/10">
                {filteredDrives.length === 0 ? (
                  <p className="py-10 text-center text-sm text-slate-400">No humanitarian drives match this filter.</p>
                ) : (
                  filteredDrives.map((camp) => {
                    const pct = Math.min(100, Math.round(((camp.raisedUsd || 0) / Math.max(1, camp.goalUsd)) * 100));
                    const isHidden = camp.status === 'paused';
                    const isBusy = busyDriveId === camp.id;
                    const imgSrc = resolveFirdausCampaignImage(camp.imageUrl, camp.category, camp.id);
                    const statusLabel = camp.status === 'active' ? 'Visible' : camp.status === 'paused' ? 'Hidden' : 'Completed';
                    return (
                      <div key={camp.id} className="py-4 flex flex-col md:flex-row md:items-center gap-4">
                        <div className="w-full md:w-28 h-32 md:h-20 rounded-lg overflow-hidden bg-[#091b24] shrink-0">
                          {failedImages[camp.id] ? (
                            <div className="w-full h-full flex items-center justify-center text-slate-500">
                              <HeartHandshake size={20} />
                            </div>
                          ) : (
                            <img
                              src={imgSrc}
                              alt={camp.title}
                              referrerPolicy="no-referrer"
                              onError={() => setFailedImages((prev) => ({ ...prev, [camp.id]: true }))}
                              className={`w-full h-full object-cover ${isHidden ? 'opacity-50 grayscale' : ''}`}
                            />
                          )}
                        </div>

                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] uppercase tracking-wider">
                            <span className="text-emerald-400 font-semibold">
                              {FIRDAUS_CATEGORY_META[camp.category]?.label || camp.category}
                            </span>
                            <span className="text-white/25">·</span>
                            <span className="text-slate-400">{camp.location || 'East Africa'}</span>
                            <span className="text-white/25">·</span>
                            <span
                              className={
                                camp.status === 'active'
                                  ? 'text-emerald-300 font-semibold'
                                  : camp.status === 'paused'
                                    ? 'text-amber-300 font-semibold'
                                    : 'text-slate-300 font-semibold'
                              }
                            >
                              {statusLabel}
                            </span>
                            {camp.featured && (
                              <>
                                <span className="text-white/25">·</span>
                                <span className="text-[#d4af37] inline-flex items-center gap-1 font-semibold">
                                  <Star size={11} /> Featured
                                </span>
                              </>
                            )}
                          </div>

                          <p className="text-base font-semibold text-white truncate">{camp.title}</p>

                          <div className="flex items-center gap-3 max-w-md">
                            <div className="flex-1 h-1.5 bg-white/10 rounded-full overflow-hidden">
                              <div className="h-full bg-emerald-400 rounded-full" style={{ width: `${pct}%` }} />
                            </div>
                            <span className="text-xs font-mono tabular-nums text-slate-300 whitespace-nowrap">
                              ${Number(camp.raisedUsd || 0).toLocaleString()} / ${Number(camp.goalUsd || 0).toLocaleString()} ({pct}%)
                            </span>
                          </div>
                        </div>

                        {canWriteDrives && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleDriveVisibility(camp)}
                            className="min-h-[36px] px-3 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            {isHidden ? <Eye size={13} /> : <EyeOff size={13} />}
                            <span>{isHidden ? 'Unhide' : 'Hide'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditDriveEditor(camp)}
                            className="min-h-[36px] px-3 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <Edit3 size={13} />
                            <span>Edit</span>
                          </button>
                          {canDeleteDrives && (confirmDeleteDriveId === camp.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDeleteDrive(camp.id)}
                                className="min-h-[36px] px-3 rounded-lg bg-rose-500 text-white text-xs font-bold cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteDriveId(null)}
                                className="min-h-[36px] px-2.5 rounded-lg border border-white/15 text-xs text-slate-300 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDriveId(camp.id)}
                              className="min-h-[36px] px-3 rounded-lg border border-rose-500/30 text-rose-300 hover:bg-rose-500/10 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              <Trash2 size={13} />
                              <span>Delete</span>
                            </button>
                          ))}
                        </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* SECTION 2: DONATIONS LEDGER */}
          {activeSection === 'donations' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-white">Donations &amp; Verification Ledger</h1>
                  <p className="text-sm text-slate-400 mt-1">
                    Review incoming PayTrust, Mobile Money, Bank Transfer, Cash, and Noor Coin gifts. Verifying a pending gift automatically updates campaign totals.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleExportDonationsCsv}
                    disabled={filteredDonations.length === 0}
                    className="min-h-[40px] px-3.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 disabled:opacity-40 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Download size={14} />
                    <span>Export CSV</span>
                  </button>
                  {canManageDonations ? (
                    <button
                      type="button"
                      onClick={() => setOfflineFormOpen((v) => !v)}
                      className="min-h-[40px] px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Plus size={14} />
                      <span>{offlineFormOpen ? 'Close Form' : 'Log Offline Donation'}</span>
                    </button>
                  ) : (
                    <span className="text-xs text-slate-400">Read-only for {roleBadgeText}.</span>
                  )}
                </div>
              </div>

              {offlineFormOpen && canManageDonations && (
                <form
                  onSubmit={handleLogOfflineDonation}
                  className="p-5 rounded-xl border border-emerald-500/30 bg-[#091b24] space-y-4"
                >
                  <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                    <h2 className="text-sm font-semibold text-white">Record Verified Offline / Jummah / Cash Collection</h2>
                    <button
                      type="button"
                      onClick={() => setOfflineFormOpen(false)}
                      className="text-xs text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <X size={14} /> Close
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs text-slate-300">Donor or Collection Label</label>
                      <input
                        type="text"
                        required
                        value={offlineDonorName}
                        onChange={(e) => setOfflineDonorName(e.target.value)}
                        placeholder="e.g. Jummah Box — Central Masjid"
                        className="w-full min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-2 space-y-1">
                        <label className="text-xs text-slate-300">Amount</label>
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          required
                          value={offlineAmount}
                          onChange={(e) => setOfflineAmount(e.target.value)}
                          placeholder="150"
                          className="w-full min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-xs font-mono text-white outline-none focus:border-emerald-400"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs text-slate-300">Currency</label>
                        <select
                          value={offlineCurrency}
                          onChange={(e) => setOfflineCurrency(e.target.value as DonationCurrency)}
                          className="w-full min-h-[40px] px-2 rounded-lg bg-[#051016] border border-white/15 text-xs text-white outline-none"
                        >
                          {ALL_CURRENCIES.map((code) => (
                            <option key={code} value={code}>{code}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs text-slate-300">Campaign</label>
                      <select
                        value={offlineCampaignId}
                        onChange={(e) => setOfflineCampaignId(e.target.value)}
                        className="w-full min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-xs text-white outline-none"
                      >
                        <option value="general">General Firdaus Relief Fund</option>
                        {campaigns.map((c) => (
                          <option key={c.id} value={c.id}>{c.title}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs text-slate-300">Channel</label>
                      <select
                        value={offlineMethod}
                        onChange={(e) => setOfflineMethod(e.target.value as DonationPaymentMethod)}
                        className="w-full min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-xs text-white outline-none"
                      >
                        <option value="cash">Cash / Offline Box</option>
                        <option value="mobile_money_mtn">MTN Mobile Money</option>
                        <option value="mobile_money_airtel">Airtel Money</option>
                        <option value="bank_transfer">Bank / SWIFT</option>
                        <option value="paytrust">PayTrust Online</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs text-slate-300">Intention</label>
                      <select
                        value={offlineIntention}
                        onChange={(e) => setOfflineIntention(e.target.value as DonationIntention)}
                        className="w-full min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-xs text-white outline-none"
                      >
                        <option value="sadaqah">Sadaqah</option>
                        <option value="zakat">Zakat</option>
                        <option value="jariyah">Sadaqah Jariyah</option>
                        <option value="lillah">Lillah</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs text-slate-300">Receipt / Tx Reference (optional)</label>
                      <input
                        type="text"
                        value={offlineRef}
                        onChange={(e) => setOfflineRef(e.target.value)}
                        placeholder="Receipt # or MoMo ID"
                        className="w-full min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-xs font-mono text-white outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                    <input
                      type="text"
                      value={offlineNote}
                      onChange={(e) => setOfflineNote(e.target.value)}
                      placeholder="Optional note (e.g. received by treasurer)..."
                      className="sm:col-span-7 min-h-[38px] px-3 rounded-lg bg-[#051016] border border-white/15 text-xs text-white outline-none"
                    />
                    <label className="sm:col-span-2 inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={offlineAnonymous}
                        onChange={(e) => setOfflineAnonymous(e.target.checked)}
                      />
                      <span>Anonymous</span>
                    </label>
                    <button
                      type="submit"
                      disabled={savingOffline}
                      className="sm:col-span-3 min-h-[40px] px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold uppercase tracking-wider cursor-pointer"
                    >
                      {savingOffline ? 'Recording...' : 'Save Verified Gift'}
                    </button>
                  </div>
                </form>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 overflow-x-auto">
                  {(
                    [
                      ['all', `All (${donations.length})`],
                      ['pending', `Pending (${pendingDonationsCount})`],
                      ['verified', `Verified (${donations.filter((d) => d.status === 'verified').length})`],
                      ['rejected', `Rejected (${donations.filter((d) => d.status === 'rejected').length})`],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDonationFilter(val)}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                        donationFilter === val ? 'bg-white text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="relative w-full sm:w-64">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={donationSearch}
                    onChange={(e) => setDonationSearch(e.target.value)}
                    placeholder="Search reference or donor..."
                    className="w-full min-h-[38px] pl-9 pr-3 rounded-lg bg-[#091b24] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              {filteredDonations.length === 0 ? (
                <div className="py-12 border-y border-white/10 text-center text-sm text-slate-400">
                  No donation records match this view yet.
                </div>
              ) : (
                <div className="overflow-x-auto border-y border-white/10">
                  <table className="w-full text-left text-xs min-w-[780px]">
                    <thead>
                      <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                        <th className="py-3 pr-4">Reference / Date</th>
                        <th className="py-3 px-3">Supporter</th>
                        <th className="py-3 px-3">Cause &amp; Intention</th>
                        <th className="py-3 px-3">Method &amp; Ref</th>
                        <th className="py-3 px-3">Amount</th>
                        <th className="py-3 px-3">Status</th>
                        <th className="py-3 pl-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {filteredDonations.map((d) => (
                        <tr key={d.id} className="hover:bg-white/[0.02] align-top">
                          <td className="py-3.5 pr-4 whitespace-nowrap">
                            <p className="font-mono text-white font-semibold">{d.referenceCode || d.id.slice(0, 12)}</p>
                            <p className="text-[11px] text-slate-400 mt-0.5">{formatDateShort(d.createdAt)}</p>
                          </td>
                          <td className="py-3.5 px-3">
                            <p className="font-semibold text-white">{d.anonymous ? 'Anonymous Supporter' : d.donorName}</p>
                            {!d.anonymous && d.donorEmail && <p className="text-[11px] text-slate-400">{d.donorEmail}</p>}
                            {!d.anonymous && d.donorPhone && <p className="text-[11px] text-slate-400">{d.donorPhone}</p>}
                          </td>
                          <td className="py-3.5 px-3 max-w-[220px]">
                            <p className="text-slate-200 truncate" title={d.campaignTitle}>{d.campaignTitle}</p>
                            <p className="text-[11px] text-slate-400 capitalize mt-0.5">
                              {(d.intention || 'sadaqah')} · {d.frequency === 'monthly' ? 'Monthly' : 'One-Time'}
                            </p>
                            {d.note && <p className="text-[11px] text-slate-400 italic mt-0.5 line-clamp-2">“{d.note}”</p>}
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap">
                            <p className="text-slate-200">{METHOD_LABELS[d.paymentMethod] || d.paymentMethod}</p>
                            {d.transactionRef && (
                              <p className="text-[11px] font-mono text-emerald-300 mt-0.5">Tx: {d.transactionRef}</p>
                            )}
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap font-mono tabular-nums">
                            <p className="text-white font-semibold">{formatOriginalAmount(d)}</p>
                            {(d.currency && d.currency !== 'USD') || d.coinsAmount > 0 ? (
                              <p className="text-[11px] text-slate-400">≈ ${Number(d.amountUsd || 0).toFixed(2)} USD</p>
                            ) : null}
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap">
                            <span
                              className={`text-[11px] font-semibold uppercase tracking-wider ${
                                d.status === 'verified'
                                  ? 'text-emerald-400'
                                  : d.status === 'rejected'
                                    ? 'text-rose-400'
                                    : 'text-amber-300'
                              }`}
                            >
                              {d.status === 'verified' ? 'Verified' : d.status === 'rejected' ? 'Rejected' : 'Pending'}
                            </span>
                          </td>
                          <td className="py-3.5 pl-3 text-right whitespace-nowrap">
                            {canManageDonations ? (
                              <div className="inline-flex items-center gap-1.5">
                                {d.status !== 'verified' && (
                                  <button
                                    type="button"
                                    disabled={busyDonationId === d.id}
                                    onClick={() => void handleReviewDonation(d.id, 'verified')}
                                    className="min-h-[32px] px-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25 font-semibold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <CheckCircle2 size={12} /> Verify
                                  </button>
                                )}
                                {d.status !== 'rejected' && (
                                  <button
                                    type="button"
                                    disabled={busyDonationId === d.id}
                                    onClick={() => void handleReviewDonation(d.id, 'rejected')}
                                    className="min-h-[32px] px-2.5 rounded-lg border border-rose-500/30 text-rose-300 hover:bg-rose-500/10 font-semibold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <XCircle size={12} /> Reject
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-500">View only</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* SECTION 3: PAYMENT ACCOUNTS */}
          {activeSection === 'payments' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void patchServerConfig(
                  {
                    donationUrl: (config.donationUrl || FIRDAUS_DONATION_PAYTRUST_URL).trim(),
                    mtnMomoNumber: config.mtnMomoNumber || '',
                    mtnMomoName: config.mtnMomoName || '',
                    mtnMerchantCode: config.mtnMerchantCode || '',
                    airtelMoneyNumber: config.airtelMoneyNumber || '',
                    airtelMoneyName: config.airtelMoneyName || '',
                    airtelMerchantCode: config.airtelMerchantCode || '',
                    bankName: config.bankName || '',
                    bankAccountName: config.bankAccountName || '',
                    bankAccountNumber: config.bankAccountNumber || '',
                    bankSwiftCode: config.bankSwiftCode || '',
                    bankBranch: config.bankBranch || '',
                    acceptedCurrencies: config.acceptedCurrencies || ALL_CURRENCIES,
                    paymentInstructions: config.paymentInstructions || '',
                  },
                  'Payment accounts updated live on the donation checkout.'
                );
              }}
              className="space-y-8 max-w-3xl"
            >
              <div>
                <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-white">Payment Accounts</h1>
                <p className="text-sm text-slate-400 mt-1">
                  Configure every channel supporters use to send donations to Firdaus Charity Organisation.
                </p>
              </div>

              <section className="space-y-3 pt-4 border-t border-white/10">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <CreditCard size={15} className="text-emerald-400" />
                  <span>PayTrust Online Checkout Link</span>
                </h2>
                <input
                  type="url"
                  required
                  value={config.donationUrl || ''}
                  onChange={(e) => setConfig({ ...config, donationUrl: e.target.value })}
                  placeholder={FIRDAUS_DONATION_PAYTRUST_URL}
                  className="w-full min-h-[42px] px-3.5 rounded-lg bg-[#091b24] border border-white/15 text-sm font-mono text-white outline-none focus:border-emerald-400"
                />
                <p className="text-xs text-slate-400">Must use https://. The checkout appends the selected USD amount and unique FRD reference automatically.</p>
              </section>

              <section className="space-y-4 pt-4 border-t border-white/10">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Smartphone size={15} className="text-emerald-400" />
                  <span>Mobile Money Accounts</span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">MTN MoMo Number</label>
                    <input
                      type="text"
                      value={config.mtnMomoNumber || ''}
                      onChange={(e) => setConfig({ ...config, mtnMomoNumber: e.target.value })}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">MTN Account Name</label>
                    <input
                      type="text"
                      value={config.mtnMomoName || ''}
                      onChange={(e) => setConfig({ ...config, mtnMomoName: e.target.value })}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">MTN Merchant Code</label>
                    <input
                      type="text"
                      value={config.mtnMerchantCode || ''}
                      onChange={(e) => setConfig({ ...config, mtnMerchantCode: e.target.value })}
                      placeholder="Optional"
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">Airtel Money Number</label>
                    <input
                      type="text"
                      value={config.airtelMoneyNumber || ''}
                      onChange={(e) => setConfig({ ...config, airtelMoneyNumber: e.target.value })}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">Airtel Account Name</label>
                    <input
                      type="text"
                      value={config.airtelMoneyName || ''}
                      onChange={(e) => setConfig({ ...config, airtelMoneyName: e.target.value })}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">Airtel Merchant Code</label>
                    <input
                      type="text"
                      value={config.airtelMerchantCode || ''}
                      onChange={(e) => setConfig({ ...config, airtelMerchantCode: e.target.value })}
                      placeholder="Optional"
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>
              </section>

              <section className="space-y-4 pt-4 border-t border-white/10">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Building2 size={15} className="text-emerald-400" />
                  <span>Bank / SWIFT Wire Details</span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">Bank Name</label>
                    <input
                      type="text"
                      value={config.bankName || ''}
                      onChange={(e) => setConfig({ ...config, bankName: e.target.value })}
                      placeholder="e.g. Stanbic Bank Uganda"
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">Account Name</label>
                    <input
                      type="text"
                      value={config.bankAccountName || ''}
                      onChange={(e) => setConfig({ ...config, bankAccountName: e.target.value })}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">Account Number / IBAN</label>
                    <input
                      type="text"
                      value={config.bankAccountNumber || ''}
                      onChange={(e) => setConfig({ ...config, bankAccountNumber: e.target.value })}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm font-mono text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">SWIFT / BIC Code</label>
                    <input
                      type="text"
                      value={config.bankSwiftCode || ''}
                      onChange={(e) => setConfig({ ...config, bankSwiftCode: e.target.value })}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm font-mono text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-xs text-slate-400">Branch / City</label>
                    <input
                      type="text"
                      value={config.bankBranch || ''}
                      onChange={(e) => setConfig({ ...config, bankBranch: e.target.value })}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>
              </section>

              <section className="space-y-3 pt-4 border-t border-white/10">
                <h2 className="text-sm font-semibold text-white">Accepted Display Currencies</h2>
                <div className="flex flex-wrap gap-2">
                  {ALL_CURRENCIES.map((code) => {
                    const active = (config.acceptedCurrencies || ALL_CURRENCIES).includes(code);
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => handleToggleCurrency(code)}
                        className={`min-h-[38px] px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                          active
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                            : 'bg-white/5 border-white/10 text-slate-400'
                        }`}
                      >
                        {active && <Check size={13} />}
                        <span>{code}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="space-y-2 pt-4 border-t border-white/10">
                <label className="text-sm font-semibold text-white block">Supporter Checkout Instructions</label>
                <textarea
                  rows={3}
                  value={config.paymentInstructions || ''}
                  onChange={(e) => setConfig({ ...config, paymentInstructions: e.target.value })}
                  className="w-full p-3.5 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                />
              </section>

              {canWritePayments ? (
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="min-h-[44px] px-6 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer"
                >
                  <Save size={15} />
                  <span>{savingConfig ? 'Saving...' : 'Save Payment Accounts'}</span>
                </button>
              ) : (
                <p className="text-xs text-slate-400">Payment accounts are read-only for {roleBadgeText}.</p>
              )}
            </form>
          )}

          {/* SECTION 4: FIELD UPDATES */}
          {activeSection === 'updates' && (
            <div className="space-y-8 max-w-3xl">
              <div>
                <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-white">Verified Field Updates</h1>
                <p className="text-sm text-slate-400 mt-1">
                  Share borehole milestones, food distribution summaries, or urgent appeals directly on the public Firdaus Charity hub.
                </p>
              </div>

              <form onSubmit={handlePublishUpdate} className="p-5 sm:p-6 rounded-xl border border-white/10 bg-[#091b24] space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs text-slate-300 font-medium">Headline</label>
                    <input
                      type="text"
                      required
                      value={updateTitle}
                      onChange={(e) => setUpdateTitle(e.target.value)}
                      placeholder="e.g. Borehole #7 drilling completed"
                      className="w-full min-h-[42px] px-3.5 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-300 font-medium">Location (optional)</label>
                    <input
                      type="text"
                      value={updateLocation}
                      onChange={(e) => setUpdateLocation(e.target.value)}
                      placeholder="Iganga District, Uganda"
                      className="w-full min-h-[42px] px-3.5 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs text-slate-300 font-medium">Report Message</label>
                  <textarea
                    rows={4}
                    required
                    value={updateBody}
                    onChange={(e) => setUpdateBody(e.target.value)}
                    placeholder="Share verified progress, families served, and next steps..."
                    className="w-full p-3.5 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                  />
                </div>

                <label className="inline-flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={updatePinToBanner}
                    onChange={(e) => setUpdatePinToBanner(e.target.checked)}
                  />
                  <span>Also update the pinned top announcement banner</span>
                </label>

                <div>
                  {canWriteUpdates ? (
                    <button
                      type="submit"
                      disabled={publishingUpdate}
                      className="min-h-[42px] px-5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Megaphone size={14} />
                      <span>{publishingUpdate ? 'Publishing...' : 'Publish Field Update'}</span>
                    </button>
                  ) : (
                    <p className="text-xs text-slate-400">Field updates are read-only for {roleBadgeText}.</p>
                  )}
                </div>
              </form>

              <div className="divide-y divide-white/10 border-y border-white/10">
                {updates.length === 0 ? (
                  <p className="py-10 text-center text-sm text-slate-400">No field updates published yet.</p>
                ) : (
                  updates.map((upd) => (
                    <article key={upd.id} className="py-4 flex items-start justify-between gap-4">
                      <div className="space-y-1 min-w-0">
                        <p className="text-[11px] uppercase tracking-wider text-slate-400">
                          {formatDateShort(upd.createdAt)}
                          {upd.location ? ` · ${upd.location}` : ''}
                          {upd.pinned ? ' · Pinned' : ''}
                        </p>
                        <h3 className="text-base font-semibold text-white">{upd.title}</h3>
                        <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">{upd.body}</p>
                      </div>
                      {canWriteUpdates && (
                      <div className="shrink-0">
                        {confirmDeleteUpdateId === upd.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteUpdate(upd.id)}
                              className="min-h-[32px] px-2.5 rounded-lg bg-rose-500 text-white text-xs font-bold cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUpdateId(null)}
                              className="min-h-[32px] px-2 rounded-lg border border-white/15 text-xs text-slate-300 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUpdateId(upd.id)}
                            className="p-2 text-slate-400 hover:text-rose-300 cursor-pointer"
                            aria-label="Delete update"
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                      )}
                    </article>
                  ))
                )}
              </div>
            </div>
          )}

          {/* SECTION 5: GROUP CHAT MODERATION, TEAM & AUDIT LOG */}
          {activeSection === 'group' && (
            <div className="space-y-8 max-w-4xl">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-white">Group Controls &amp; Team</h1>
                  <p className="text-sm text-slate-400 mt-1">
                    Moderate the live Firdaus Charity Organisation room, manage muted or restricted members, delegate helper roles, and review recent actions.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/chat')}
                  className="min-h-[40px] px-3.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Open Group Chat</span>
                  <ExternalLink size={13} />
                </button>
              </div>

              {/* 1. Live Group Chat Rules & Posting Controls */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const words = blockedWordsInput
                    .split(',')
                    .map((w) => w.trim().toLowerCase())
                    .filter(Boolean)
                    .slice(0, 60);
                  void patchServerConfig(
                    {
                      chatLocked: Boolean(config.chatLocked),
                      allowMediaInChat: config.allowMediaInChat !== false,
                      slowModeSeconds: Number(config.slowModeSeconds || 0),
                      welcomeMessage: (config.welcomeMessage || '').trim(),
                      groupRules: (config.groupRules || '').trim(),
                      blockedWords: words,
                    },
                    'Group chat moderation settings updated live.'
                  );
                }}
                className="p-5 sm:p-6 rounded-xl border border-white/10 bg-[#091b24] space-y-5"
              >
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                    <ShieldCheck size={16} className="text-emerald-400" />
                    <span>Live Group Chat Rules</span>
                  </h2>
                  {!canModerateGroup && (
                    <span className="text-xs text-slate-400">Read-only for {roleBadgeText}</span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    disabled={!canModerateGroup || savingConfig}
                    onClick={() =>
                      void patchServerConfig(
                        { chatLocked: !config.chatLocked },
                        !config.chatLocked ? 'Group chat switched to broadcast-only.' : 'Group chat unlocked for members.'
                      )
                    }
                    className={`min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer ${
                      config.chatLocked
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                        : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    {config.chatLocked ? <Lock size={14} /> : <Unlock size={14} />}
                    <span>{config.chatLocked ? 'Broadcast-Only: On' : 'Broadcast-Only: Off'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!canModerateGroup || savingConfig}
                    onClick={() =>
                      void patchServerConfig(
                        { allowMediaInChat: config.allowMediaInChat === false },
                        config.allowMediaInChat === false ? 'Photos and voice notes allowed for members.' : 'Restricted member photos and voice notes.'
                      )
                    }
                    className={`min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer ${
                      config.allowMediaInChat === false
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                        : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                    }`}
                  >
                    <ImageOff size={14} />
                    <span>{config.allowMediaInChat === false ? 'Member Media: Blocked' : 'Member Media: Allowed'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs text-slate-300 font-medium flex items-center gap-1.5">
                      <Clock size={13} className="text-slate-400" />
                      <span>Slow Mode Cooldown</span>
                    </label>
                    <select
                      disabled={!canModerateGroup}
                      value={Number(config.slowModeSeconds || 0)}
                      onChange={(e) => setConfig({ ...config, slowModeSeconds: Number(e.target.value) })}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400 disabled:opacity-60"
                    >
                      {SLOW_MODE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs text-slate-300 font-medium">Blocked Words (comma-separated)</label>
                    <input
                      type="text"
                      disabled={!canModerateGroup}
                      value={blockedWordsInput}
                      onChange={(e) => setBlockedWordsInput(e.target.value)}
                      placeholder="e.g. spam, scam, crypto"
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400 disabled:opacity-60"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs text-slate-300 font-medium">Welcome Message</label>
                  <input
                    type="text"
                    disabled={!canModerateGroup}
                    value={config.welcomeMessage || ''}
                    onChange={(e) => setConfig({ ...config, welcomeMessage: e.target.value })}
                    placeholder="Assalamu Alaikum and welcome to Firdaus Charity Organisation..."
                    className="w-full min-h-[40px] px-3.5 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400 disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs text-slate-300 font-medium flex items-center gap-1.5">
                    <BookOpen size={13} className="text-slate-400" />
                    <span>Group Guidelines</span>
                  </label>
                  <textarea
                    rows={3}
                    disabled={!canModerateGroup}
                    value={config.groupRules || ''}
                    onChange={(e) => setConfig({ ...config, groupRules: e.target.value })}
                    placeholder="1. Keep discussions respectful.&#10;2. Only share verified donation references."
                    className="w-full p-3.5 rounded-lg bg-[#051016] border border-white/15 text-sm text-white outline-none focus:border-emerald-400 disabled:opacity-60"
                  />
                </div>

                {canModerateGroup && (
                  <button
                    type="submit"
                    disabled={savingConfig}
                    className="min-h-[42px] px-5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Save size={14} />
                    <span>{savingConfig ? 'Saving...' : 'Save Group Rules'}</span>
                  </button>
                )}
              </form>

              {/* 2. Member Moderation (Mute & Restrict) */}
              <section className="p-5 sm:p-6 rounded-xl border border-white/10 bg-[#091b24] space-y-4">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                    <MessageSquareOff size={16} className="text-amber-400" />
                    <span>Member Moderation</span>
                  </h2>
                  <span className="text-xs text-slate-400 tabular-nums">
                    {mutedMembers.length} muted · {bannedMembers.length} restricted
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Mute or restrict disruptive accounts inside the Firdaus Charity chat room (you can also tap a message inside the room). Administrators cannot be muted or restricted.
                </p>

                {canModerateGroup && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        value={modIdentifier}
                        onChange={(e) => setModIdentifier(e.target.value)}
                        placeholder="Member email or user ID"
                        className="min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
                      />
                      <input
                        type="text"
                        value={modDisplayName}
                        onChange={(e) => setModDisplayName(e.target.value)}
                        placeholder="Display name (optional)"
                        className="min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
                      />
                      <input
                        type="text"
                        value={modReason}
                        onChange={(e) => setModReason(e.target.value)}
                        placeholder="Reason (optional)"
                        className="min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={savingMod || !modIdentifier.trim()}
                        onClick={() => void handleModerateMember('mute')}
                        className="min-h-[38px] px-3.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-200 hover:bg-amber-500/25 disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <MessageSquareOff size={13} />
                        <span>Mute in Chat</span>
                      </button>
                      <button
                        type="button"
                        disabled={savingMod || !modIdentifier.trim()}
                        onClick={() => void handleModerateMember('ban')}
                        className="min-h-[38px] px-3.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-200 hover:bg-rose-500/25 disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Ban size={13} />
                        <span>Restrict / Ban</span>
                      </button>
                    </div>
                  </div>
                )}

                {mutedMembers.length === 0 && bannedMembers.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 border-t border-white/10">
                    No members are currently muted or restricted.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-white/10">
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                        Muted ({mutedMembers.length})
                      </p>
                      {mutedMembers.length === 0 ? (
                        <p className="text-xs text-slate-500">None</p>
                      ) : (
                        <div className="divide-y divide-white/10 border-y border-white/10">
                          {mutedMembers.map((m) => (
                            <div key={`m_${m.key}`} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                              <div className="min-w-0">
                                <p className="font-semibold text-white truncate">{m.displayName || m.email || m.uid}</p>
                                <p className="text-[11px] text-slate-400 truncate">{m.reason || 'Muted'}</p>
                              </div>
                              {canModerateGroup && (
                                <button
                                  type="button"
                                  disabled={savingMod}
                                  onClick={() => void handleRestoreMember(m.key, 'mute')}
                                  className="min-h-[30px] px-2.5 rounded-lg border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/10 text-[11px] font-semibold shrink-0 cursor-pointer"
                                >
                                  Restore
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-300">
                        Restricted ({bannedMembers.length})
                      </p>
                      {bannedMembers.length === 0 ? (
                        <p className="text-xs text-slate-500">None</p>
                      ) : (
                        <div className="divide-y divide-white/10 border-y border-white/10">
                          {bannedMembers.map((m) => (
                            <div key={`b_${m.key}`} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                              <div className="min-w-0">
                                <p className="font-semibold text-white truncate">{m.displayName || m.email || m.uid}</p>
                                <p className="text-[11px] text-slate-400 truncate">{m.reason || 'Restricted'}</p>
                              </div>
                              {canModerateGroup && (
                                <button
                                  type="button"
                                  disabled={savingMod}
                                  onClick={() => void handleRestoreMember(m.key, 'ban')}
                                  className="min-h-[30px] px-2.5 rounded-lg border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/10 text-[11px] font-semibold shrink-0 cursor-pointer"
                                >
                                  Restore
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </section>

              {/* 3. Firdaus Team Delegation */}
              <section className="p-5 sm:p-6 rounded-xl border border-white/10 bg-[#091b24] space-y-4">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                    <Users size={16} className="text-emerald-400" />
                    <span>Firdaus Team Roles ({groupAdmins.length})</span>
                  </h2>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  <strong className="text-slate-200">Group Moderators</strong> manage chat rules, pin/delete messages, mute/restrict accounts, and post field updates.{' '}
                  <strong className="text-slate-200">Finance Officers</strong> manage drives, payment accounts, and donations. Only the main app owner can appoint or remove <strong className="text-slate-200">Lead Group Admins</strong>.
                </p>

                {canManageTeam && (
                  <form onSubmit={handleAddTeamMember} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <input
                      type="email"
                      required
                      value={teamEmail}
                      onChange={(e) => setTeamEmail(e.target.value)}
                      placeholder="Team member email..."
                      className="sm:col-span-4 min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
                    />
                    <input
                      type="text"
                      value={teamName}
                      onChange={(e) => setTeamName(e.target.value)}
                      placeholder="Name (optional)"
                      className="sm:col-span-3 min-h-[40px] px-3 rounded-lg bg-[#051016] border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
                    />
                    <select
                      value={isAppAdmin ? teamRole : teamRole === 'lead_admin' ? 'moderator' : teamRole}
                      onChange={(e) => setTeamRole(e.target.value as FirdausSubRole)}
                      className="sm:col-span-3 min-h-[40px] px-2.5 rounded-lg bg-[#051016] border border-white/15 text-xs text-white outline-none"
                    >
                      <option value="moderator">Group Moderator</option>
                      <option value="finance">Finance Officer</option>
                      {isAppAdmin && <option value="lead_admin">Lead Group Admin</option>}
                    </select>
                    <button
                      type="submit"
                      disabled={savingTeam}
                      className="sm:col-span-2 min-h-[40px] px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <UserPlus size={13} />
                      <span>{savingTeam ? 'Saving' : 'Add'}</span>
                    </button>
                  </form>
                )}

                {groupAdmins.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 border-t border-white/10">
                    No individual member accounts are assigned yet.
                  </p>
                ) : (
                  <div className="divide-y divide-white/10 border-y border-white/10">
                    {groupAdmins.map((ga) => {
                      const memberRole: FirdausSubRole = (ga.subRole as FirdausSubRole) || 'lead_admin';
                      const canRemoveThis = canManageTeam && (isAppAdmin || memberRole !== 'lead_admin');
                      return (
                        <div key={ga.email || ga.uid} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold text-white truncate">{ga.displayName || ga.email}</p>
                            <p className="text-slate-400 truncate">{ga.email}</p>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-[11px] font-semibold text-emerald-300">
                              {SUB_ROLE_LABELS[memberRole] || 'Lead Group Admin'}
                            </span>
                            {canRemoveThis && (
                              <button
                                type="button"
                                disabled={busyTeamEmail === ga.email.toLowerCase()}
                                onClick={() => void handleRemoveTeamMember(ga.email)}
                                className="min-h-[30px] px-2.5 rounded-lg border border-rose-500/30 text-rose-300 hover:bg-rose-500/10 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <UserMinus size={12} />
                                <span>Remove</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 4. Recent Activity Log */}
              <section className="space-y-3">
                <div className="flex items-center gap-2">
                  <History size={15} className="text-emerald-400" />
                  <h2 className="text-sm font-semibold text-white">Recent Activity Log</h2>
                </div>
                {auditLog.length === 0 ? (
                  <p className="text-xs text-slate-400 py-5 border-y border-white/10">
                    No recorded admin actions yet.
                  </p>
                ) : (
                  <div className="divide-y divide-white/10 border-y border-white/10 max-h-80 overflow-y-auto">
                    {auditLog.map((entry) => (
                      <div key={entry.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                        <p className="text-slate-200">{entry.summary}</p>
                        <p className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                          {entry.actor} · {formatDateTimeShort(entry.createdAt)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* SECTION 6: ORGANISATION & ACCESS */}
          {activeSection === 'settings' && (
            <div className="space-y-8 max-w-3xl">
              <div>
                <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-white">Organisation &amp; Access</h1>
                <p className="text-sm text-slate-400 mt-1">
                  Update Firdaus Charity profile details, headline counters, contact channels, and operational toggles.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!canWriteOrg || savingConfig}
                  onClick={() =>
                    void patchServerConfig(
                      { isPaused: !config.isPaused },
                      !config.isPaused ? 'Donations paused on the public hub.' : 'Donations resumed.'
                    )
                  }
                  className={`min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer ${
                    config.isPaused
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                      : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                  }`}
                >
                  {config.isPaused ? <PauseCircle size={14} /> : <PlayCircle size={14} />}
                  <span>{config.isPaused ? 'Donations: Paused' : 'Donations: Active'}</span>
                </button>
                <button
                  type="button"
                  disabled={!canModerateGroup || savingConfig}
                  onClick={() =>
                    void patchServerConfig(
                      { chatLocked: !config.chatLocked },
                      !config.chatLocked ? 'Group chat switched to broadcast-only.' : 'Group chat opened to members.'
                    )
                  }
                  className={`min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer ${
                    config.chatLocked
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                      : 'bg-white/5 border-white/15 text-slate-200'
                  }`}
                >
                  {config.chatLocked ? <Lock size={14} /> : <Unlock size={14} />}
                  <span>{config.chatLocked ? 'Chat: Broadcast Only' : 'Chat: Open'}</span>
                </button>
                <button
                  type="button"
                  disabled={!canWriteOrg || savingConfig}
                  onClick={() =>
                    void patchServerConfig(
                      { isVerified: !config.isVerified },
                      !config.isVerified ? 'Verified partner status displayed.' : 'Verified partner label hidden.'
                    )
                  }
                  className={`min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer ${
                    config.isVerified
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                      : 'bg-white/5 border-white/15 text-slate-400'
                  }`}
                >
                  <ShieldCheck size={14} />
                  <span>{config.isVerified ? 'Verified Partner: On' : 'Verified Partner: Off'}</span>
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void patchServerConfig(
                    {
                      groupTitle: config.groupTitle,
                      tagline: config.tagline,
                      description: config.description,
                      bannerAnnouncement: config.bannerAnnouncement,
                      totalRaisedUsd: Number(config.totalRaisedUsd) || 0,
                      totalGoalUsd: Number(config.totalGoalUsd) || 1000,
                      beneficiariesCount: Number(config.beneficiariesCount) || 0,
                      contactEmail: config.contactEmail,
                      contactPhone: config.contactPhone,
                      whatsappLink: config.whatsappLink,
                    },
                    'Organisation profile saved live.'
                  );
                }}
                className="space-y-4 pt-4 border-t border-white/10"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">Organisation Name</label>
                    <input
                      type="text"
                      required
                      value={config.groupTitle}
                      onChange={(e) => setConfig({ ...config, groupTitle: e.target.value })}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">Tagline</label>
                    <input
                      type="text"
                      value={config.tagline}
                      onChange={(e) => setConfig({ ...config, tagline: e.target.value })}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs text-slate-400">Pinned Announcement Banner</label>
                  <input
                    type="text"
                    value={config.bannerAnnouncement}
                    onChange={(e) => setConfig({ ...config, bannerAnnouncement: e.target.value })}
                    className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs text-slate-400">Mission Statement</label>
                  <textarea
                    rows={3}
                    value={config.description}
                    onChange={(e) => setConfig({ ...config, description: e.target.value })}
                    className="w-full p-3 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none focus:border-emerald-400"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">Total Raised (USD)</label>
                    <input
                      type="number"
                      min={0}
                      value={config.totalRaisedUsd}
                      onChange={(e) => setConfig({ ...config, totalRaisedUsd: Number(e.target.value) || 0 })}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm font-mono text-emerald-300 tabular-nums outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">Annual Goal (USD)</label>
                    <input
                      type="number"
                      min={10}
                      value={config.totalGoalUsd}
                      onChange={(e) => setConfig({ ...config, totalGoalUsd: Number(e.target.value) || 1000 })}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm font-mono text-white tabular-nums outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">Lives Impacted</label>
                    <input
                      type="number"
                      min={0}
                      value={config.beneficiariesCount}
                      onChange={(e) => setConfig({ ...config, beneficiariesCount: Number(e.target.value) || 0 })}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm font-mono text-white tabular-nums outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">Support Email</label>
                    <input
                      type="email"
                      value={config.contactEmail}
                      onChange={(e) => setConfig({ ...config, contactEmail: e.target.value })}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">Support Phone</label>
                    <input
                      type="text"
                      value={config.contactPhone}
                      onChange={(e) => setConfig({ ...config, contactPhone: e.target.value })}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">WhatsApp Link (https://)</label>
                    <input
                      type="url"
                      value={config.whatsappLink}
                      onChange={(e) => setConfig({ ...config, whatsappLink: e.target.value })}
                      placeholder="https://wa.me/..."
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#091b24] border border-white/15 text-sm text-white outline-none"
                    />
                  </div>
                </div>

                {canWriteOrg ? (
                  <button
                    type="submit"
                    disabled={savingConfig}
                    className="min-h-[44px] px-6 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Save size={15} />
                    <span>{savingConfig ? 'Saving...' : 'Save Profile'}</span>
                  </button>
                ) : (
                  <p className="text-xs text-slate-400">Organisation profile settings are read-only for {roleBadgeText}.</p>
                )}
              </form>

              {/* Read-only Group Admins Directory */}
              <section className="space-y-3 pt-6 border-t border-white/10">
                <div className="flex items-center gap-2">
                  <Users size={15} className="text-emerald-400" />
                  <h2 className="text-sm font-semibold text-white">Appointed Group Admins ({groupAdmins.length})</h2>
                </div>
                <p className="text-xs text-slate-400">
                  Only the main app owner can appoint or remove Firdaus Group Admins or reset the standalone portal password.
                </p>
                {groupAdmins.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 border-y border-white/10">
                    No individual member accounts are currently delegated.
                  </p>
                ) : (
                  <div className="divide-y divide-white/10 border-y border-white/10">
                    {groupAdmins.map((ga) => (
                      <div key={ga.email || ga.uid} className="py-3 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">{ga.displayName || ga.email}</p>
                          <p className="text-slate-400 truncate">{ga.email}</p>
                        </div>
                        <span className="text-slate-400 whitespace-nowrap">{formatDateShort(ga.assignedAt)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

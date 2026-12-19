import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  HeartHandshake,
  ShieldCheck,
  Lock,
  Unlock,
  PauseCircle,
  PlayCircle,
  Megaphone,
  Plus,
  Trash2,
  Edit3,
  CheckCircle2,
  XCircle,
  Send,
  ExternalLink,
  Save,
  Star,
  Copy,
  Check,
  KeyRound,
  UserPlus,
  UserMinus,
  Search,
  Eye,
  EyeOff,
  History,
  Users,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { auth, onAuthStateChanged } from '../lib/sanctuaryAuth.ts';
import { doc, updateDoc, serverTimestamp, db } from '../lib/sanctuaryStore.ts';
import { AdminConfigService } from '../services/adminConfigService.ts';
import {
  firdausCharityService,
  FirdausAuditEntry,
  FirdausCharityConfig,
  FirdausCharityCampaign,
  FirdausCharityDonation,
  FirdausGroupAdmin,
  FirdausSubRole,
  CampaignCategory,
  CampaignStatus,
  FIRDAUS_CATEGORY_META,
  FIRDAUS_DONATION_PAYTRUST_URL,
} from '../services/firdausCharityService';

const SUB_ROLE_LABELS: Record<FirdausSubRole, string> = {
  lead_admin: 'Lead Group Admin',
  finance: 'Finance Officer',
  moderator: 'Group Moderator',
};

interface AdminUserSummary {
  uid?: string;
  id?: string;
  email?: string;
  displayName?: string;
  name?: string;
}

interface AdminFirdausCharityPanelProps {
  currentUser?: any;
  users?: AdminUserSummary[];
  showActionFeedback: (msg: string) => void;
  logActivity: (type: string, description: string, actor?: string, badge?: string) => void;
}

export default function AdminFirdausCharityPanel({
  currentUser,
  users = [],
  showActionFeedback,
  logActivity,
}: AdminFirdausCharityPanelProps) {
  const navigate = useNavigate();
  const [config, setConfig] = useState<FirdausCharityConfig>(() => firdausCharityService.getCachedConfig());
  const [campaigns, setCampaigns] = useState<FirdausCharityCampaign[]>(() =>
    firdausCharityService.getCachedCampaigns()
  );
  const [firestoreDonations, setFirestoreDonations] = useState<FirdausCharityDonation[]>([]);
  const [serverDonations, setServerDonations] = useState<FirdausCharityDonation[]>([]);

  // Standalone Portal + Group Admins state
  const [groupAdmins, setGroupAdmins] = useState<FirdausGroupAdmin[]>([]);
  const [assignRole, setAssignRole] = useState<FirdausSubRole>('lead_admin');
  const [auditLog, setAuditLog] = useState<FirdausAuditEntry[]>([]);
  const [moderationCounts, setModerationCounts] = useState({ muted: 0, banned: 0 });
  const [credentialSource, setCredentialSource] = useState<string>('unknown');
  const [loadingAccess, setLoadingAccess] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [copiedPortalLink, setCopiedPortalLink] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualName, setManualName] = useState('');
  const [busyAdminKey, setBusyAdminKey] = useState<string | null>(null);

  // Set / Reset Portal Username & Password (blank, masked, zero hardcoded values)
  const [showCredForm, setShowCredForm] = useState(false);
  const [portalUser, setPortalUser] = useState('');
  const [portalPass, setPortalPass] = useState('');
  const [portalPassConfirm, setPortalPassConfirm] = useState('');
  const [revealPass, setRevealPass] = useState(false);
  const [savingCreds, setSavingCreds] = useState(false);

  const [savingConfig, setSavingConfig] = useState(false);
  const [broadcastText, setBroadcastText] = useState('');
  const [pinBroadcast, setPinBroadcast] = useState(true);
  const [sendingBroadcast, setSendingBroadcast] = useState(false);

  // New / Edit Campaign Form State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [campTitle, setCampTitle] = useState('');
  const [campCategory, setCampCategory] = useState<CampaignCategory>('water');
  const [campLocation, setCampLocation] = useState('Kampala, Uganda');
  const [campGoalUsd, setCampGoalUsd] = useState('5000');
  const [campRaisedUsd, setCampRaisedUsd] = useState('0');
  const [campSummary, setCampSummary] = useState('');
  const [campImpactNote, setCampImpactNote] = useState('');
  const [campStatus, setCampStatus] = useState<CampaignStatus>('active');
  const [campFeatured, setCampFeatured] = useState(true);
  const [savingCampaign, setSavingCampaign] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const portalShareUrl = useMemo(() => {
    if (typeof window === 'undefined') return '/#/firdaus-manage';
    return `${window.location.origin}/#/firdaus-manage`;
  }, []);

  const loadServerAdminData = useCallback(async () => {
    setLoadingAccess(true);
    setAccessError(null);
    try {
      if (typeof auth.authStateReady === 'function') {
        await auth.authStateReady();
      }
      if (!auth.currentUser) {
        setAccessError('Sign in with your verified admin account to manage Firdaus group admins and server donations.');
        return;
      }
      const idToken = await auth.currentUser.getIdToken();
      const headers = { Authorization: `Bearer ${idToken}` };
      const [accessRes, donRes] = await Promise.all([
        apiFetch('/api/firdaus/admin/group-admins', { headers }),
        apiFetch('/api/firdaus/manager/donations', { headers }),
      ]);
      if (accessRes.ok) {
        const data = await accessRes.json();
        setGroupAdmins(Array.isArray(data.groupAdmins) ? data.groupAdmins : []);
        setAuditLog(Array.isArray(data.auditLog) ? data.auditLog : []);
        setModerationCounts({
          muted: Array.isArray(data.moderation?.mutedMembers) ? data.moderation.mutedMembers.length : 0,
          banned: Array.isArray(data.moderation?.bannedMembers) ? data.moderation.bannedMembers.length : 0,
        });
        setCredentialSource(String(data.credentialSource || 'unset'));
      } else {
        const errData = await accessRes.json().catch(() => ({}));
        setAccessError(errData?.error || `Could not load Firdaus team access (${accessRes.status}).`);
      }
      if (donRes.ok) {
        const data = await donRes.json();
        setServerDonations(Array.isArray(data.donations) ? data.donations : []);
      }
    } catch {
      setAccessError('Network error while loading Firdaus admin data.');
    } finally {
      setLoadingAccess(false);
    }
  }, []);

  useEffect(() => {
    const unsubCfg = firdausCharityService.subscribeConfig(setConfig);
    const unsubCamp = firdausCharityService.subscribeCampaigns(setCampaigns);
    let unsubDon: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      if (unsubDon) {
        unsubDon();
        unsubDon = null;
      }
      const isVerifiedAdmin = Boolean(fbUser && AdminConfigService.isAdminUser(fbUser));
      unsubDon = firdausCharityService.subscribeDonations(fbUser?.uid || currentUser?.uid, isVerifiedAdmin, setFirestoreDonations);
      if (fbUser) {
        void loadServerAdminData();
      } else {
        setAccessError('Sign in with your verified admin account to manage Firdaus group admins and server donations.');
      }
    });
    return () => {
      unsubCfg();
      unsubCamp();
      unsubAuth();
      if (unsubDon) unsubDon();
    };
  }, [currentUser?.uid, loadServerAdminData]);

  // Merge server SQL donations + Firestore donations keyed by id (server wins when present)
  const donations = useMemo(() => {
    const map = new Map<string, FirdausCharityDonation>();
    for (const d of firestoreDonations) {
      if (d?.id) map.set(d.id, d);
    }
    for (const d of serverDonations) {
      if (d?.id) map.set(d.id, d);
    }
    return Array.from(map.values()).sort((a, b) => {
      const ta = typeof a.createdAt === 'string' ? Date.parse(a.createdAt) : (a.createdAt?.seconds || 0) * 1000;
      const tb = typeof b.createdAt === 'string' ? Date.parse(b.createdAt) : (b.createdAt?.seconds || 0) * 1000;
      return tb - ta;
    });
  }, [firestoreDonations, serverDonations]);

  const groupAdminEmailSet = useMemo(() => new Set(groupAdmins.map((a) => a.email.toLowerCase())), [groupAdmins]);
  const groupAdminUidSet = useMemo(() => new Set(groupAdmins.filter((a) => a.uid).map((a) => a.uid)), [groupAdmins]);

  const matchingUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users.filter((u) => Boolean(u.email || u.displayName || u.uid)).slice(0, 6);
    return users
      .filter((u) => {
        const email = (u.email || '').toLowerCase();
        const name = (u.displayName || u.name || '').toLowerCase();
        const uid = (u.uid || u.id || '').toLowerCase();
        return email.includes(q) || name.includes(q) || uid.includes(q);
      })
      .slice(0, 8);
  }, [users, userSearch]);

  const handleCopyPortalLink = async () => {
    try {
      await navigator.clipboard.writeText(portalShareUrl);
      setCopiedPortalLink(true);
      showActionFeedback('Copied standalone Firdaus portal link.');
      window.setTimeout(() => setCopiedPortalLink(false), 2200);
    } catch {
      showActionFeedback(`Portal path: ${portalShareUrl}`);
    }
  };

  const handleAssignGroupAdmin = async (target: { uid?: string; email: string; displayName?: string; subRole?: FirdausSubRole }) => {
    const email = target.email.trim().toLowerCase();
    if (!email || !auth.currentUser) return;
    const roleToAssign: FirdausSubRole = target.subRole || assignRole;
    setBusyAdminKey(email);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await apiFetch('/api/firdaus/admin/group-admins', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          uid: target.uid || '',
          email,
          displayName: target.displayName || '',
          subRole: roleToAssign,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showActionFeedback(data?.error || 'Could not assign Firdaus team role.');
        return;
      }
      setGroupAdmins(Array.isArray(data.groupAdmins) ? data.groupAdmins : groupAdmins);
      if (Array.isArray(data.auditLog)) setAuditLog(data.auditLog);
      showActionFeedback(`${target.displayName || email} assigned as ${SUB_ROLE_LABELS[roleToAssign]} (isolated from the main Admin Panel).`);
      logActivity('charity', `Assigned Firdaus ${SUB_ROLE_LABELS[roleToAssign]}: ${email}`, currentUser?.displayName || 'Admin', 'GROUP ADMIN');
    } catch {
      showActionFeedback('Network error assigning group admin.');
    } finally {
      setBusyAdminKey(null);
    }
  };

  const handleRemoveGroupAdmin = async (target: { uid?: string; email?: string }) => {
    if (!auth.currentUser) return;
    const key = (target.email || target.uid || '').toLowerCase();
    setBusyAdminKey(key);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const params = new URLSearchParams();
      if (target.email) params.set('email', target.email);
      if (target.uid) params.set('uid', target.uid);
      const res = await apiFetch(`/api/firdaus/admin/group-admins?${params.toString()}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showActionFeedback(data?.error || 'Could not remove group admin.');
        return;
      }
      setGroupAdmins(Array.isArray(data.groupAdmins) ? data.groupAdmins : []);
      showActionFeedback(`Removed Firdaus portal access for ${target.email || target.uid}.`);
      logActivity('charity', `Removed Firdaus Group Admin: ${target.email || target.uid}`, currentUser?.displayName || 'Admin', 'GROUP ADMIN');
    } catch {
      showActionFeedback('Network error removing group admin.');
    } finally {
      setBusyAdminKey(null);
    }
  };

  const handleManualAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualEmail.trim()) return;
    await handleAssignGroupAdmin({ email: manualEmail.trim(), displayName: manualName.trim() });
    setManualEmail('');
    setManualName('');
  };

  const handleSavePortalCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;
    if (portalUser.trim().length < 2 || portalPass.length < 4) {
      showActionFeedback('Username must be at least 2 characters and password at least 4 characters.');
      return;
    }
    if (portalPass !== portalPassConfirm) {
      showActionFeedback('Portal passwords do not match.');
      return;
    }
    setSavingCreds(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await apiFetch('/api/firdaus/admin/set-credentials', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ username: portalUser.trim(), password: portalPass }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showActionFeedback(data?.error || 'Could not save portal login.');
        return;
      }
      setPortalUser('');
      setPortalPass('');
      setPortalPassConfirm('');
      setShowCredForm(false);
      setCredentialSource(data.overriddenByEnv ? 'env' : 'claimed');
      showActionFeedback(
        data.overriddenByEnv
          ? 'Saved backup hash, though server environment secrets currently take priority.'
          : 'Standalone Firdaus portal username and password saved securely.'
      );
      logActivity('charity', 'Updated standalone Firdaus portal login credentials', currentUser?.displayName || 'Admin', 'PORTAL AUTH');
    } catch {
      showActionFeedback('Network error saving portal credentials.');
    } finally {
      setSavingCreds(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await firdausCharityService.saveConfig(config, currentUser);
      showActionFeedback('Firdaus Charity Organisation settings saved & synced live.');
      logActivity(
        'charity',
        `Updated Firdaus Charity configuration (${config.groupTitle})`,
        currentUser?.displayName || 'Admin',
        'FIRDAUS CONFIG'
      );
    } catch (err: any) {
      showActionFeedback(err?.message || 'Saved locally; check admin permissions.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleQuickToggle = async (field: 'chatLocked' | 'isPaused' | 'isVerified') => {
    const nextValue = !config[field];
    const nextConfig = { ...config, [field]: nextValue };
    setConfig(nextConfig);
    try {
      await firdausCharityService.saveConfig({ [field]: nextValue }, currentUser);
      const label =
        field === 'chatLocked'
          ? nextValue
            ? 'Group chat locked (Admin Broadcast-Only)'
            : 'Group chat unlocked for all members'
          : field === 'isPaused'
            ? nextValue
              ? 'Donations paused'
              : 'Donations resumed'
            : nextValue
              ? 'Verified Partner label enabled'
              : 'Verified label hidden';
      showActionFeedback(label);
    } catch (err: any) {
      showActionFeedback(err?.message || 'Could not update setting.');
    }
  };

  const handlePublishRoomUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastText.trim()) return;
    setSendingBroadcast(true);
    try {
      await firdausCharityService.postOfficialRoomUpdate({
        text: broadcastText.trim(),
        pinToTop: pinBroadcast,
        adminUser: currentUser,
      });
      setBroadcastText('');
      showActionFeedback('Official update published to Firdaus Charity Group chat.');
      logActivity('charity', 'Published official Firdaus Charity room announcement', currentUser?.displayName || 'Admin', 'FIRDAUS POST');
    } catch (err: any) {
      showActionFeedback(err?.message || 'Failed to publish to group chat.');
    } finally {
      setSendingBroadcast(false);
    }
  };

  const resetCampaignForm = () => {
    setEditingId(null);
    setCampTitle('');
    setCampCategory('water');
    setCampLocation('Kampala, Uganda');
    setCampGoalUsd('5000');
    setCampRaisedUsd('0');
    setCampSummary('');
    setCampImpactNote('');
    setCampStatus('active');
    setCampFeatured(true);
  };

  const handleStartEditCampaign = (c: FirdausCharityCampaign) => {
    setEditingId(c.id);
    setCampTitle(c.title);
    setCampCategory(c.category);
    setCampLocation(c.location);
    setCampGoalUsd(String(c.goalUsd));
    setCampRaisedUsd(String(c.raisedUsd));
    setCampSummary(c.summary);
    setCampImpactNote(c.impactNote || '');
    setCampStatus(c.status);
    setCampFeatured(Boolean(c.featured));
  };

  const handleToggleHideCampaign = async (camp: FirdausCharityCampaign) => {
    const nextStatus: CampaignStatus = camp.status === 'active' ? 'paused' : 'active';
    try {
      await firdausCharityService.upsertCampaign({ ...camp, status: nextStatus }, currentUser);
      showActionFeedback(nextStatus === 'active' ? `"${camp.title}" is now visible.` : `"${camp.title}" is now hidden.`);
    } catch (err: any) {
      showActionFeedback(err?.message || 'Could not toggle campaign visibility.');
    }
  };

  const handleSaveCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campTitle.trim() || !campSummary.trim()) return;
    setSavingCampaign(true);
    try {
      const existing = editingId ? campaigns.find((c) => c.id === editingId) : undefined;
      await firdausCharityService.upsertCampaign(
        {
          id: editingId || undefined,
          title: campTitle.trim(),
          category: campCategory,
          location: campLocation.trim() || 'Global',
          goalUsd: Number(campGoalUsd) || 5000,
          raisedUsd: Number(campRaisedUsd) || 0,
          coinsContributed: existing?.coinsContributed || 0,
          donorsCount: existing?.donorsCount || 0,
          summary: campSummary.trim(),
          impactNote: campImpactNote.trim(),
          imageUrl: existing?.imageUrl || '',
          status: campStatus,
          featured: campFeatured,
        },
        currentUser
      );
      showActionFeedback(editingId ? `Campaign "${campTitle}" updated.` : `Campaign "${campTitle}" created.`);
      logActivity(
        'charity',
        `${editingId ? 'Updated' : 'Created'} Firdaus Campaign: ${campTitle}`,
        currentUser?.displayName || 'Admin',
        'CAMPAIGN'
      );
      resetCampaignForm();
    } catch (err: any) {
      showActionFeedback(err?.message || 'Failed to save campaign.');
    } finally {
      setSavingCampaign(false);
    }
  };

  const handleVerifyDonation = async (d: FirdausCharityDonation, status: 'verified' | 'rejected') => {
    try {
      let updatedOnServer = false;
      if (auth.currentUser && serverDonations.some((sd) => sd.id === d.id)) {
        const idToken = await auth.currentUser.getIdToken();
        const res = await apiFetch(`/api/firdaus/manager/donations/${encodeURIComponent(d.id)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ status }),
        });
        if (res.ok) {
          const data = await res.json();
          updatedOnServer = true;
          if (Array.isArray(data.donations)) setServerDonations(data.donations);
          firdausCharityService.applyServerSnapshot(data.config, data.campaigns, data.updates);
          // Mirror status only in Firestore without double-counting totals
          void updateDoc(doc(db, 'firdaus_charity_donations', d.id), {
            status,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      }
      if (!updatedOnServer) {
        await firdausCharityService.verifyDonation(d, status, currentUser);
      }
      showActionFeedback(
        status === 'verified'
          ? `Verified donation from ${d.donorName} ($${d.amountUsd}). Campaign progress updated.`
          : `Marked donation from ${d.donorName} as rejected.`
      );
    } catch (err: any) {
      showActionFeedback(err?.message || 'Could not update donation status.');
    }
  };

  const pendingDonations = donations.filter((d) => d.status === 'pending');

  const credentialStatusLabel =
    credentialSource === 'env'
      ? 'Active (server secret override)'
      : credentialSource === 'claimed'
        ? 'Active (saved securely)'
        : 'Not yet configured';

  return (
    <div className="space-y-8">
      {/* Header Strip */}
      <div className="pb-6 border-b border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-black uppercase tracking-widest text-emerald-400">
            <HeartHandshake size={14} />
            <span>Humanitarian Partner Command</span>
            <span className="text-white/25">·</span>
            <span className="text-amber-300 tabular-nums">{campaigns.length} Campaigns</span>
            <span className="text-white/25">·</span>
            <span className="text-rose-300 tabular-nums">{pendingDonations.length} Pending Pledges</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-black text-white">
            Firdaus Charity Group Control
          </h2>
          <p className="text-xs text-slate-400 max-w-2xl">
            Manage Firdaus Charity Organisation drives, payment channels, standalone portal access, delegated group admins, and verify supporter donations in real time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleQuickToggle('chatLocked')}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 border cursor-pointer ${
              config.chatLocked
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
            }`}
          >
            {config.chatLocked ? <Lock size={14} /> : <Unlock size={14} />}
            <span>{config.chatLocked ? 'Chat: Broadcast Only' : 'Chat: Open to Members'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleQuickToggle('isPaused')}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 border cursor-pointer ${
              config.isPaused
                ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
            }`}
          >
            {config.isPaused ? <PauseCircle size={14} /> : <PlayCircle size={14} />}
            <span>{config.isPaused ? 'Donations Paused' : 'Donations Active'}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/firdaus-charity')}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <span>View Public Hub</span>
            <ExternalLink size={13} />
          </button>
        </div>
      </div>

      {/* Section 0: Standalone Partner Portal & Delegated Group Admins */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 p-6 rounded-2xl bg-white/[0.03] border border-white/10 space-y-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h3 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <KeyRound size={15} className="text-emerald-400" />
              <span>Standalone Firdaus Portal</span>
            </h3>
            <span className="text-[11px] font-semibold text-emerald-300">{credentialStatusLabel}</span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Share this dedicated page with Firdaus Charity staff so they can edit drives, payment accounts, updates, and verify pledges without ever accessing your main Admin Panel.
          </p>
          <div className="px-3 py-2.5 rounded-xl bg-black/40 border border-white/10 font-mono text-[11px] text-slate-200 truncate" title={portalShareUrl}>
            {portalShareUrl}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleCopyPortalLink()}
              className="min-h-[38px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedPortalLink ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
              <span>{copiedPortalLink ? 'Copied Link' : 'Copy Link'}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/firdaus-manage')}
              className="min-h-[38px] px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Open Portal</span>
              <ExternalLink size={13} />
            </button>
            <button
              type="button"
              onClick={() => setShowCredForm((v) => !v)}
              className="min-h-[38px] px-3.5 rounded-xl border border-white/15 text-slate-200 hover:bg-white/5 text-xs font-bold cursor-pointer"
            >
              {showCredForm ? 'Cancel' : credentialSource === 'unset' ? 'Set Portal Login' : 'Reset Portal Login'}
            </button>
          </div>

          {showCredForm && (
            <form onSubmit={handleSavePortalCredentials} autoComplete="off" className="pt-3 border-t border-white/10 space-y-2.5">
              <input
                type="text"
                name="new_portal_username"
                autoComplete="off"
                required
                value={portalUser}
                onChange={(e) => setPortalUser(e.target.value)}
                placeholder="New portal username"
                className="w-full min-h-[38px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
              />
              <div className="relative">
                <input
                  type={revealPass ? 'text' : 'password'}
                  name="new_portal_password"
                  autoComplete="new-password"
                  required
                  value={portalPass}
                  onChange={(e) => setPortalPass(e.target.value)}
                  placeholder="New portal password"
                  className="w-full min-h-[38px] pl-3 pr-9 rounded-xl bg-black/50 border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  onClick={() => setRevealPass((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white cursor-pointer"
                  aria-label="Toggle password visibility"
                >
                  {revealPass ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              <input
                type={revealPass ? 'text' : 'password'}
                name="confirm_portal_password"
                autoComplete="new-password"
                required
                value={portalPassConfirm}
                onChange={(e) => setPortalPassConfirm(e.target.value)}
                placeholder="Confirm portal password"
                className="w-full min-h-[38px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                disabled={savingCreds}
                className="w-full min-h-[38px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-black uppercase tracking-wider cursor-pointer"
              >
                {savingCreds ? 'Saving...' : 'Save Portal Username & Password'}
              </button>
            </form>
          )}
        </div>

        {/* Delegated Firdaus Group Admins Picker */}
        <div className="lg:col-span-7 p-6 rounded-2xl bg-white/[0.03] border border-white/10 space-y-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h3 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <Users size={15} className="text-amber-400" />
              <span>Delegated Firdaus Group Admins ({groupAdmins.length})</span>
            </h3>
            {loadingAccess && <span className="text-[11px] text-slate-400">Syncing...</span>}
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Make any Sanctuary member a <strong className="text-white">Firdaus Group Admin</strong> to grant them direct access to the standalone Firdaus portal with their own account. They remain blocked from the main Admin Panel.
          </p>

          {accessError && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-center justify-between gap-3">
              <span>{accessError}</span>
              <button
                type="button"
                onClick={() => void loadServerAdminData()}
                className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-bold text-[11px] shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {/* Active Group Admins List */}
          {groupAdmins.length > 0 && (
            <div className="divide-y divide-white/10 border-y border-white/10">
              {groupAdmins.map((ga) => {
                const currentSub: FirdausSubRole = (ga.subRole as FirdausSubRole) || 'lead_admin';
                return (
                  <div key={ga.email || ga.uid} className="py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{ga.displayName || ga.email}</p>
                      <p className="text-[11px] text-slate-400 truncate">{ga.email}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        aria-label={`Role for ${ga.displayName || ga.email}`}
                        disabled={busyAdminKey === ga.email.toLowerCase()}
                        value={currentSub}
                        onChange={(e) =>
                          void handleAssignGroupAdmin({
                            uid: ga.uid,
                            email: ga.email,
                            displayName: ga.displayName,
                            subRole: e.target.value as FirdausSubRole,
                          })
                        }
                        className="min-h-[32px] px-2 rounded-lg bg-slate-950 border border-white/15 text-[11px] font-semibold text-emerald-300 outline-none cursor-pointer"
                      >
                        <option value="lead_admin">Lead Group Admin</option>
                        <option value="finance">Finance Officer</option>
                        <option value="moderator">Group Moderator</option>
                      </select>
                      <button
                        type="button"
                        disabled={busyAdminKey === ga.email.toLowerCase()}
                        onClick={() => void handleRemoveGroupAdmin({ uid: ga.uid, email: ga.email })}
                        className="min-h-[32px] px-2.5 rounded-lg border border-rose-500/30 text-rose-300 hover:bg-rose-500/10 text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <UserMinus size={12} />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Role Picker + Search Registered Users */}
          <div className="space-y-2">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search Sanctuary users by name or email to appoint..."
                  className="w-full min-h-[38px] pl-9 pr-3 rounded-xl bg-black/40 border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>
              <select
                aria-label="Role for new appointee"
                value={assignRole}
                onChange={(e) => setAssignRole(e.target.value as FirdausSubRole)}
                className="min-h-[38px] px-3 rounded-xl bg-slate-950 border border-white/15 text-xs font-semibold text-white outline-none focus:border-emerald-400"
              >
                <option value="lead_admin">Role: Lead Group Admin</option>
                <option value="finance">Role: Finance Officer</option>
                <option value="moderator">Role: Group Moderator</option>
              </select>
            </div>
            {matchingUsers.length > 0 && (
              <div className="max-h-44 overflow-y-auto divide-y divide-white/5 rounded-xl border border-white/10 bg-black/25">
                {matchingUsers.map((u) => {
                  const email = String(u.email || '').trim().toLowerCase();
                  const uid = String(u.uid || u.id || '').trim();
                  const displayName = u.displayName || u.name || (email ? email.split('@')[0] : uid);
                  const isAssigned = (Boolean(email) && groupAdminEmailSet.has(email)) || (Boolean(uid) && groupAdminUidSet.has(uid));
                  return (
                    <div key={uid || email} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{displayName}</p>
                        <p className="text-[11px] text-slate-400 truncate">{email || `UID: ${uid} (email needed)`}</p>
                      </div>
                      {isAssigned ? (
                        <button
                          type="button"
                          disabled={Boolean(email) && busyAdminKey === email}
                          onClick={() => void handleRemoveGroupAdmin({ uid, email })}
                          className="min-h-[30px] px-2.5 rounded-lg border border-rose-500/30 text-rose-300 text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Remove
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(email) && busyAdminKey === email}
                          onClick={() => {
                            if (!email) {
                              setManualName(displayName);
                              showActionFeedback(`Enter ${displayName}'s email address below to complete appointment.`);
                              return;
                            }
                            void handleAssignGroupAdmin({ uid, email, displayName });
                          }}
                          className="min-h-[30px] px-2.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30 text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <UserPlus size={12} />
                          <span>{email ? 'Make Group Admin' : 'Add Email'}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Direct Assign by Email */}
          <form onSubmit={handleManualAssignSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1">
            <input
              type="email"
              required
              value={manualEmail}
              onChange={(e) => setManualEmail(e.target.value)}
              placeholder="Assign by email address..."
              className="sm:col-span-5 min-h-[38px] px-3 rounded-xl bg-black/40 border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
            />
            <input
              type="text"
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              placeholder="Name (optional)"
              className="sm:col-span-4 min-h-[38px] px-3 rounded-xl bg-black/40 border border-white/15 text-xs text-white outline-none focus:border-emerald-400"
            />
            <button
              type="submit"
              className="sm:col-span-3 min-h-[38px] px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black whitespace-nowrap cursor-pointer"
            >
              Grant Access
            </button>
          </form>
        </div>
      </div>

      {/* Section 1: Group Settings & Official Chat Post */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSaveConfig}
          className="lg:col-span-7 p-6 rounded-2xl bg-white/[0.03] border border-white/10 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h3 className="text-sm font-black uppercase tracking-wider text-white">
              Group Profile &amp; Financial Counters
            </h3>
            <button
              type="button"
              onClick={() => void handleQuickToggle('isVerified')}
              className={`text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                config.isVerified ? 'text-emerald-400' : 'text-slate-400'
              }`}
            >
              <ShieldCheck size={14} />
              <span>{config.isVerified ? 'Verified Partner Active' : 'Mark Unverified'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-400">Organisation / Group Title</label>
              <input
                type="text"
                value={config.groupTitle}
                onChange={(e) => setConfig({ ...config, groupTitle: e.target.value })}
                className="w-full min-h-[40px] bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-white outline-none focus:border-emerald-400"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-400">Tagline</label>
              <input
                type="text"
                value={config.tagline}
                onChange={(e) => setConfig({ ...config, tagline: e.target.value })}
                className="w-full min-h-[40px] bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-white outline-none focus:border-emerald-400"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase text-slate-400">PayTrust Online Donation URL (https://)</label>
            <input
              type="url"
              value={config.donationUrl || FIRDAUS_DONATION_PAYTRUST_URL}
              onChange={(e) => setConfig({ ...config, donationUrl: e.target.value })}
              className="w-full min-h-[40px] bg-black/40 border border-white/15 rounded-xl px-3 text-xs font-mono text-emerald-300 outline-none focus:border-emerald-400"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase text-slate-400">Pinned Hub Announcement Banner</label>
            <input
              type="text"
              value={config.bannerAnnouncement}
              onChange={(e) => setConfig({ ...config, bannerAnnouncement: e.target.value })}
              className="w-full min-h-[40px] bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-white outline-none focus:border-emerald-400"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase text-slate-400">Mission &amp; Group Description</label>
            <textarea
              rows={2}
              value={config.description}
              onChange={(e) => setConfig({ ...config, description: e.target.value })}
              className="w-full bg-black/40 border border-white/15 rounded-xl p-3 text-xs text-white outline-none focus:border-emerald-400"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-400">Total Raised ($)</label>
              <input
                type="number"
                value={config.totalRaisedUsd}
                onChange={(e) => setConfig({ ...config, totalRaisedUsd: Number(e.target.value) || 0 })}
                className="w-full min-h-[40px] bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-emerald-400 font-mono outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-400">Target Goal ($)</label>
              <input
                type="number"
                value={config.totalGoalUsd}
                onChange={(e) => setConfig({ ...config, totalGoalUsd: Number(e.target.value) || 1000 })}
                className="w-full min-h-[40px] bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-white font-mono outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-400">Beneficiaries</label>
              <input
                type="number"
                value={config.beneficiariesCount}
                onChange={(e) => setConfig({ ...config, beneficiariesCount: Number(e.target.value) || 0 })}
                className="w-full min-h-[40px] bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-white font-mono outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-400">Contact Email</label>
              <input
                type="text"
                value={config.contactEmail}
                onChange={(e) => setConfig({ ...config, contactEmail: e.target.value })}
                className="w-full min-h-[40px] bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-white outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-400">Contact Phone / Mobile Money</label>
              <input
                type="text"
                value={config.contactPhone}
                onChange={(e) => setConfig({ ...config, contactPhone: e.target.value })}
                className="w-full min-h-[40px] bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-white outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingConfig}
            className="min-h-[44px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center gap-2 cursor-pointer"
          >
            <Save size={15} />
            <span>{savingConfig ? 'Saving...' : 'Save Firdaus Settings & Sync Room'}</span>
          </button>
        </form>

        {/* Official Chat Announcement Composer */}
        <form
          onSubmit={handlePublishRoomUpdate}
          className="lg:col-span-5 p-6 rounded-2xl bg-white/[0.03] border border-white/10 space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="flex items-center gap-2 border-b border-white/10 pb-3">
              <Megaphone size={16} className="text-amber-400" />
              <h3 className="text-sm font-black uppercase tracking-wider text-white">
                Post to Firdaus Group Chat
              </h3>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Send an official update directly inside the <strong className="text-white">Firdaus Charity Organisation</strong> room in Habibi Chat and optionally pin it to the top banner.
            </p>
            <textarea
              rows={5}
              value={broadcastText}
              onChange={(e) => setBroadcastText(e.target.value)}
              placeholder="Write verified field report, borehole progress, or Ramadan appeal..."
              className="w-full bg-black/40 border border-white/15 rounded-xl p-3 text-xs text-white outline-none focus:border-amber-400"
            />
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={pinBroadcast}
                onChange={(e) => setPinBroadcast(e.target.checked)}
                className="rounded"
              />
              <span>Pin announcement in chat &amp; update Hub banner</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={sendingBroadcast || !broadcastText.trim()}
            className="min-h-[44px] w-full rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer"
          >
            <Send size={15} />
            <span>{sendingBroadcast ? 'Publishing...' : 'Broadcast Official Update'}</span>
          </button>
        </form>
      </div>

      {/* Section 2: Humanitarian Campaigns Manager */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSaveCampaign}
          className="lg:col-span-5 p-6 rounded-2xl bg-white/[0.03] border border-white/10 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h3 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <Plus size={15} className="text-emerald-400" />
              <span>{editingId ? 'Edit Campaign' : 'Create Firdaus Campaign'}</span>
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={resetCampaignForm}
                className="text-[11px] font-bold text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <input
            type="text"
            required
            value={campTitle}
            onChange={(e) => setCampTitle(e.target.value)}
            placeholder="Campaign title (e.g. Borehole #14 in Jinja)..."
            className="w-full min-h-[42px] bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-white outline-none focus:border-emerald-400"
          />

          <div className="grid grid-cols-2 gap-3">
            <select
              value={campCategory}
              onChange={(e) => setCampCategory(e.target.value as CampaignCategory)}
              className="min-h-[42px] bg-slate-950 border border-white/15 rounded-xl px-3 text-xs text-white outline-none"
            >
              {Object.entries(FIRDAUS_CATEGORY_META).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
            <select
              value={campStatus}
              onChange={(e) => setCampStatus(e.target.value as CampaignStatus)}
              className="min-h-[42px] bg-slate-950 border border-white/15 rounded-xl px-3 text-xs text-white outline-none"
            >
              <option value="active">Visible (Active)</option>
              <option value="paused">Hidden (Paused)</option>
              <option value="completed">Completed</option>
            </select>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <input
              type="text"
              value={campLocation}
              onChange={(e) => setCampLocation(e.target.value)}
              placeholder="Location"
              className="col-span-1 min-h-[42px] bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-white outline-none"
            />
            <input
              type="number"
              min={10}
              value={campGoalUsd}
              onChange={(e) => setCampGoalUsd(e.target.value)}
              placeholder="Goal USD"
              className="min-h-[42px] bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-white font-mono outline-none"
            />
            <input
              type="number"
              min={0}
              value={campRaisedUsd}
              onChange={(e) => setCampRaisedUsd(e.target.value)}
              placeholder="Raised USD"
              className="min-h-[42px] bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-emerald-400 font-mono outline-none"
            />
          </div>

          <textarea
            rows={3}
            required
            value={campSummary}
            onChange={(e) => setCampSummary(e.target.value)}
            placeholder="Campaign impact details & distribution plan..."
            className="w-full bg-black/40 border border-white/15 rounded-xl p-3 text-xs text-white outline-none focus:border-emerald-400"
          />

          <input
            type="text"
            value={campImpactNote}
            onChange={(e) => setCampImpactNote(e.target.value)}
            placeholder="Impact line (optional, e.g. $25 provides clean water for 1 family)"
            className="w-full min-h-[40px] bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-white outline-none focus:border-emerald-400"
          />

          <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={campFeatured}
              onChange={(e) => setCampFeatured(e.target.checked)}
            />
            <span>Feature campaign at the top of Firdaus Charity Hub</span>
          </label>

          <button
            type="submit"
            disabled={savingCampaign}
            className="min-h-[44px] w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider cursor-pointer"
          >
            {savingCampaign ? 'Saving...' : editingId ? 'Save Campaign Update' : 'Publish Campaign'}
          </button>
        </form>

        {/* Active Campaigns List */}
        <div className="lg:col-span-7 space-y-3">
          <h3 className="text-sm font-black uppercase tracking-wider text-white">
            Live Campaigns ({campaigns.length})
          </h3>
          <div className="space-y-3">
            {campaigns.map((camp) => {
              const pct = Math.min(100, Math.round(((camp.raisedUsd || 0) / Math.max(1, camp.goalUsd)) * 100));
              const isHidden = camp.status === 'paused';
              return (
                <div
                  key={camp.id}
                  className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-black uppercase tracking-wider">
                      <span className="text-emerald-400">{FIRDAUS_CATEGORY_META[camp.category]?.label || camp.category}</span>
                      <span className="text-white/25">·</span>
                      <span className={camp.status === 'active' ? 'text-emerald-300' : 'text-amber-300'}>
                        {camp.status === 'active' ? 'Visible' : camp.status === 'paused' ? 'Hidden' : 'Completed'}
                      </span>
                      {camp.featured && (
                        <>
                          <span className="text-white/25">·</span>
                          <span className="text-amber-400 flex items-center gap-1">
                            <Star size={11} /> Featured
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-sm font-black text-white truncate">{camp.title}</p>
                    <p className="text-xs text-slate-400 font-mono tabular-nums">
                      ${(camp.raisedUsd || 0).toLocaleString()} / ${camp.goalUsd.toLocaleString()} ({pct}%) ·{' '}
                      {(camp.coinsContributed || 0).toLocaleString()} Coins
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleHideCampaign(camp)}
                      className="min-h-[36px] px-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      {isHidden ? <Eye size={13} /> : <EyeOff size={13} />}
                      <span>{isHidden ? 'Unhide' : 'Hide'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartEditCampaign(camp)}
                      className="min-h-[36px] px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 size={13} />
                      <span>Edit</span>
                    </button>
                    {confirmDeleteId === camp.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            void firdausCharityService.deleteCampaign(camp.id, currentUser);
                            setConfirmDeleteId(null);
                          }}
                          className="min-h-[36px] px-2.5 rounded-xl bg-rose-500 text-white text-xs font-bold cursor-pointer"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[36px] px-2 rounded-xl border border-white/15 text-slate-300 text-xs cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(camp.id)}
                        className="min-h-[36px] px-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 size={13} />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Section 3: Donations & Pledges Verification Ledger */}
      <div className="space-y-3 pt-2 border-t border-white/10">
        <h3 className="text-sm font-black uppercase tracking-wider text-white">
          Donations &amp; Pledges Verification Queue ({donations.length})
        </h3>
        {donations.length === 0 ? (
          <p className="text-xs text-slate-400 py-6 border-y border-white/10">
            No pledges or Noor Coin donations recorded yet. Supporters can contribute from the Firdaus Charity Hub.
          </p>
        ) : (
          <div className="overflow-x-auto border-y border-white/10">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-white/5 text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Supporter</th>
                  <th className="py-3 px-4">Campaign</th>
                  <th className="py-3 px-4">Method</th>
                  <th className="py-3 px-4">Amount</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Admin Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {donations.map((d) => (
                  <tr key={d.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-300">{d.referenceCode || d.id.slice(0, 12)}</td>
                    <td className="py-3 px-4 font-bold text-white">{d.anonymous ? 'Anonymous Supporter' : d.donorName}</td>
                    <td className="py-3 px-4 text-slate-300 max-w-[220px] truncate">{d.campaignTitle}</td>
                    <td className="py-3 px-4 text-slate-400 font-mono text-[11px]">{d.paymentMethod}</td>
                    <td className="py-3 px-4 font-mono font-bold text-amber-300 tabular-nums">
                      {d.coinsAmount > 0 ? `${d.coinsAmount} Coins ($${d.amountUsd})` : `$${d.amountUsd} USD`}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`text-[10px] font-black uppercase ${
                          d.status === 'verified'
                            ? 'text-emerald-400'
                            : d.status === 'rejected'
                              ? 'text-rose-400'
                              : 'text-amber-300'
                        }`}
                      >
                        {d.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {d.status !== 'verified' && (
                          <button
                            type="button"
                            onClick={() => void handleVerifyDonation(d, 'verified')}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-black uppercase cursor-pointer inline-flex items-center gap-1"
                          >
                            <CheckCircle2 size={12} /> Verify
                          </button>
                        )}
                        {d.status !== 'rejected' && (
                          <button
                            type="button"
                            onClick={() => void handleVerifyDonation(d, 'rejected')}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[10px] font-black uppercase cursor-pointer inline-flex items-center gap-1"
                          >
                            <XCircle size={12} /> Reject
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Section 4: Recent Firdaus Team Activity Oversight */}
      <div className="p-6 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <h3 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
            <History size={15} className="text-emerald-400" />
            <span>Recent Firdaus Team Activity</span>
          </h3>
          <span className="text-[11px] text-slate-400 tabular-nums">
            {moderationCounts.muted} muted · {moderationCounts.banned} restricted in group chat
          </span>
        </div>
        {auditLog.length === 0 ? (
          <p className="text-xs text-slate-400 py-3">No recent delegated team activity logged yet.</p>
        ) : (
          <div className="divide-y divide-white/10">
            {auditLog.slice(0, 10).map((entry) => (
              <div key={entry.id} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                <span className="text-slate-200">{entry.summary}</span>
                <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                  {entry.actor} · {new Date(entry.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

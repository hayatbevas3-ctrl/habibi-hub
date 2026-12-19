import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  Copy,
  Check,
  ShieldCheck,
  Search,
  CreditCard,
  AlertTriangle,
  Crown,
  Sparkles,
} from 'lucide-react';
import { auth, onAuthStateChanged } from '../../lib/sanctuaryAuth.ts';
import { db, doc, setDoc, updateDoc, serverTimestamp } from '../../lib/sanctuaryStore.ts';
import { getPublicBackendOrigin } from '../../config/paymentLinks.ts';

export interface PaytrustSessionItem {
  checkoutToken: string;
  planId: 'vip' | 'standard';
  tier: string;
  amount: number;
  daysGranted: number;
  hasanatBonus: number;
  uid?: string;
  email?: string;
  platform: 'apk' | 'web';
  status: 'pending' | 'paid' | 'cancelled' | 'failed';
  transactionId?: string;
  submittedTransactionId?: string;
  submittedAt?: string;
  rejectionReason?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  activatedAt?: string;
  expiresAt?: string;
  verifiedBy?: string;
  createdAt: number;
  updatedAt: number;
}

interface PaytrustAdminResponse {
  sessions: PaytrustSessionItem[];
  summary: {
    total: number;
    pending: number;
    paid: number;
    failed: number;
    cancelled: number;
  };
  config: {
    verifyApiConfigured: boolean;
    webhookConfigured: boolean;
    callbackUrl: string;
    webhookUrl: string;
  };
}

interface AdminPaytrustPanelProps {
  onNotify: (message: string) => void;
  onPendingCountChange?: (pendingCount: number) => void;
}

export default function AdminPaytrustPanel({
  onNotify,
  onPendingCountChange,
}: AdminPaytrustPanelProps) {
  const [sessions, setSessions] = useState<PaytrustSessionItem[]>([]);
  const [summary, setSummary] = useState({ total: 0, pending: 0, paid: 0, failed: 0, cancelled: 0 });
  const [gatewayConfig, setGatewayConfig] = useState<PaytrustAdminResponse['config'] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'pending' | 'paid' | 'failed' | 'cancelled'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyToken, setBusyToken] = useState<string | null>(null);
  const [notesByToken, setNotesByToken] = useState<Record<string, string>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    try {
      if (typeof auth.authStateReady === 'function') {
        await auth.authStateReady();
      }
      const idToken = await auth.currentUser?.getIdToken?.();
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
    } catch {}
    return headers;
  }, []);

  const fetchSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (typeof auth.authStateReady === 'function') {
        await auth.authStateReady();
      }
      if (!auth.currentUser) {
        setError('Sign in with your verified administrator account to load PayTrust payment sessions.');
        return;
      }
      const baseUrl = getPublicBackendOrigin();
      const headers = await getAuthHeaders();
      const resp = await fetch(`${baseUrl}/api/payments/admin/sessions`, {
        method: 'GET',
        headers,
        cache: 'no-store',
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setError(data?.error || `Could not load PayTrust sessions (${resp.status}).`);
        return;
      }
      const typed = data as PaytrustAdminResponse;
      setSessions(Array.isArray(typed.sessions) ? typed.sessions : []);
      if (typed.summary) {
        setSummary(typed.summary);
        onPendingCountChange?.(typed.summary.pending);
      }
      if (typed.config) {
        setGatewayConfig(typed.config);
      }
    } catch {
      setError('Network error while checking PayTrust sessions.');
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders, onPendingCountChange]);

  useEffect(() => {
    let active = true;
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (!active) return;
      if (fbUser) {
        void fetchSessions();
      } else {
        setLoading(false);
        setError('Sign in with your verified administrator account to load PayTrust payment sessions.');
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [fetchSessions]);

  const handleCopy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(label);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {}
  };

  const handleReviewDecision = async (
    session: PaytrustSessionItem,
    decision: 'confirm' | 'reject'
  ) => {
    setBusyToken(session.checkoutToken);
    try {
      const baseUrl = getPublicBackendOrigin();
      const headers = await getAuthHeaders();
      const customNote = (notesByToken[session.checkoutToken] || '').trim();
      const resp = await fetch(`${baseUrl}/api/payments/admin/review`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          checkoutToken: session.checkoutToken,
          decision,
          transactionId: decision === 'confirm' ? customNote || session.submittedTransactionId : undefined,
          reason: decision === 'reject' ? customNote || 'PayTrust payment was not confirmed. Premium was not activated.' : undefined,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.success) {
        onNotify(data?.error || 'Could not update PayTrust payment status.');
        return;
      }

      const updated: PaytrustSessionItem | undefined = data.session;
      const targetUid = updated?.uid || session.uid;
      const isRealUid = Boolean(targetUid && !targetUid.startsWith('local_') && !targetUid.startsWith('guest_'));

      if (isRealUid && targetUid) {
        try {
          const userRef = doc(db, 'users', targetUid);
          if (decision === 'confirm' && updated) {
            const patch = {
              isPremium: true,
              subscriptionExpired: false,
              subscriptionTier: updated.tier,
              premiumActivatedAt: updated.activatedAt || new Date().toISOString(),
              premiumExpiresAt: updated.expiresAt || new Date(Date.now() + updated.daysGranted * 86_400_000).toISOString(),
              updatedAt: serverTimestamp(),
            };
            await updateDoc(userRef, patch).catch(() =>
              setDoc(
                userRef,
                {
                  uid: targetUid,
                  displayName: (session.email || targetUid).split('@')[0] || 'Sanctuary Pilgrim',
                  ...patch,
                },
                { merge: true }
              )
            );
          } else if (decision === 'reject' && session.status === 'paid') {
            const revokePatch = {
              isPremium: false,
              subscriptionTier: 'free',
              premiumExpiresAt: null,
              updatedAt: serverTimestamp(),
            };
            await updateDoc(userRef, revokePatch).catch(() =>
              setDoc(
                userRef,
                {
                  uid: targetUid,
                  displayName: (session.email || targetUid).split('@')[0] || 'Sanctuary Pilgrim',
                  ...revokePatch,
                },
                { merge: true }
              )
            );
          }
        } catch (fsErr) {
          console.warn('Firestore PayTrust sync warning:', fsErr);
        }
      }

      onNotify(
        decision === 'confirm'
          ? `Confirmed PayTrust payment for ${session.email || session.uid || session.checkoutToken} — Premium activated.`
          : `Marked PayTrust payment NOT CONFIRMED for ${session.email || session.uid || session.checkoutToken} — Premium blocked.`
      );
      setNotesByToken((prev) => {
        const next = { ...prev };
        delete next[session.checkoutToken];
        return next;
      });
      await fetchSessions();
    } finally {
      setBusyToken(null);
    }
  };

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sessions.filter((s) => {
      if (filter !== 'all' && s.status !== filter) return false;
      if (!q) return true;
      return (
        s.checkoutToken.toLowerCase().includes(q) ||
        (s.email || '').toLowerCase().includes(q) ||
        (s.uid || '').toLowerCase().includes(q) ||
        (s.transactionId || '').toLowerCase().includes(q) ||
        (s.submittedTransactionId || '').toLowerCase().includes(q)
      );
    });
  }, [sessions, filter, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-4 space-y-1">
          <div className="flex items-center justify-between text-amber-300">
            <span className="text-[10px] font-black uppercase tracking-widest">Awaiting Confirmation</span>
            <Clock size={15} />
          </div>
          <p className="text-3xl font-black font-mono text-amber-300 tabular-nums">{summary.pending}</p>
          <p className="text-[11px] text-amber-200/80">Premium stays locked until confirmed</p>
        </div>

        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4 space-y-1">
          <div className="flex items-center justify-between text-emerald-300">
            <span className="text-[10px] font-black uppercase tracking-widest">Confirmed & Active</span>
            <CheckCircle2 size={15} />
          </div>
          <p className="text-3xl font-black font-mono text-emerald-300 tabular-nums">{summary.paid}</p>
          <p className="text-[11px] text-emerald-200/80">Verified PayTrust payments</p>
        </div>

        <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-4 space-y-1">
          <div className="flex items-center justify-between text-rose-300">
            <span className="text-[10px] font-black uppercase tracking-widest">Not Confirmed / Denied</span>
            <XCircle size={15} />
          </div>
          <p className="text-3xl font-black font-mono text-rose-300 tabular-nums">{summary.failed}</p>
          <p className="text-[11px] text-rose-200/80">Blocked from activating Premium</p>
        </div>

        <div className="rounded-2xl bg-slate-800/60 border border-white/10 p-4 space-y-1">
          <div className="flex items-center justify-between text-slate-300">
            <span className="text-[10px] font-black uppercase tracking-widest">Cancelled</span>
            <CreditCard size={15} />
          </div>
          <p className="text-3xl font-black font-mono text-slate-200 tabular-nums">{summary.cancelled}</p>
          <p className="text-[11px] text-slate-400">User cancelled before paying</p>
        </div>
      </div>

      {/* PayTrust Automatic Confirmation Endpoints */}
      {gatewayConfig && (
        <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <ShieldCheck size={18} />
              </div>
              <div>
                <h3 className="text-sm font-black text-white">PayTrust Automatic Confirmation Setup</h3>
                <p className="text-xs text-slate-400">
                  Premium activates strictly on verified PayTrust Webhook, PayTrust API verification, or Owner confirmation below.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              <span
                className={`px-2.5 py-1 rounded-lg border ${
                  gatewayConfig.webhookConfigured
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                }`}
              >
                Webhook Auth: {gatewayConfig.webhookConfigured ? 'Active' : 'Needs Secret'}
              </span>
              <span
                className={`px-2.5 py-1 rounded-lg border ${
                  gatewayConfig.verifyApiConfigured
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    : 'bg-slate-700/60 border-white/10 text-slate-300'
                }`}
              >
                Verify API: {gatewayConfig.verifyApiConfigured ? 'Connected' : 'Webhook / Manual Review'}
              </span>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="rounded-xl bg-black/40 border border-white/10 p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">PayTrust Webhook URL (POST)</p>
                <p className="text-xs font-mono text-sky-300 truncate">{gatewayConfig.webhookUrl}</p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('webhook', gatewayConfig.webhookUrl)}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold text-white flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {copiedKey === 'webhook' ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                <span>{copiedKey === 'webhook' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="rounded-xl bg-black/40 border border-white/10 p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">PayTrust Return Callback URL</p>
                <p className="text-xs font-mono text-sky-300 truncate">{gatewayConfig.callbackUrl}</p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('callback', gatewayConfig.callbackUrl)}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold text-white flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {copiedKey === 'callback' ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                <span>{copiedKey === 'callback' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'pending', 'paid', 'failed', 'cancelled'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize transition-colors cursor-pointer ${
                filter === tab
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10 border border-white/10'
              }`}
            >
              {tab === 'failed' ? 'Not Confirmed' : tab === 'paid' ? 'Confirmed' : tab}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-1 sm:flex-initial">
          <div className="relative flex-1 sm:w-64">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search email, token, receipt..."
              className="w-full pl-8 pr-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white placeholder-slate-500 outline-none focus:border-amber-400"
            />
          </div>
          <button
            type="button"
            onClick={fetchSessions}
            disabled={loading}
            className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle size={16} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Sessions List */}
      {loading && sessions.length === 0 ? (
        <div className="p-10 rounded-2xl bg-white/[0.02] border border-white/10 text-center text-xs text-slate-400">
          Loading PayTrust checkout sessions...
        </div>
      ) : filteredSessions.length === 0 ? (
        <div className="p-10 rounded-2xl bg-white/[0.02] border border-white/10 text-center space-y-2">
          <CreditCard size={24} className="mx-auto text-slate-500" />
          <p className="text-sm font-bold text-slate-200">No PayTrust checkouts match this filter</p>
          <p className="text-xs text-slate-400">
            When users start a PayTrust checkout or submit a PayTrust receipt ID, they appear here for automatic or manual confirmation.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredSessions.map((session) => {
            const isBusy = busyToken === session.checkoutToken;
            const isVip = session.planId === 'vip';
            return (
              <div
                key={session.checkoutToken}
                className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider ${
                          isVip
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                            : 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                        }`}
                      >
                        {isVip ? <Crown size={11} /> : <Sparkles size={11} />}
                        {isVip ? 'VIP Pass ($21 / 365d)' : 'Standard ($3 / 30d)'}
                      </span>

                      {session.status === 'paid' && (
                        <span className="px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          Confirmed • Premium Active
                        </span>
                      )}
                      {session.status === 'pending' && (
                        <span className="px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/30">
                          Pending Confirmation • Locked
                        </span>
                      )}
                      {session.status === 'failed' && (
                        <span className="px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-rose-500/20 text-rose-300 border border-rose-500/30">
                          Not Confirmed • Blocked
                        </span>
                      )}
                      {session.status === 'cancelled' && (
                        <span className="px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-slate-700 text-slate-300 border border-white/10">
                          Cancelled
                        </span>
                      )}
                      <span className="text-[10px] uppercase font-mono text-slate-500">{session.platform}</span>
                    </div>

                    <p className="text-sm font-bold text-white truncate">
                      {session.email || session.uid || 'Guest Checkout'}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-400">
                      <span>Token: {session.checkoutToken}</span>
                      {session.uid && <span>UID: {session.uid.slice(0, 14)}…</span>}
                      <span>Updated: {new Date(session.updatedAt).toLocaleString()}</span>
                    </div>
                  </div>
                </div>

                {(session.submittedTransactionId || session.transactionId) && (
                  <div className="rounded-xl bg-black/40 border border-white/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="text-slate-400">PayTrust Receipt / Txn ID: </span>
                      <span className="font-mono font-bold text-amber-300">
                        {session.transactionId || session.submittedTransactionId}
                      </span>
                    </div>
                    {session.verifiedBy && (
                      <span className="text-[10px] font-mono text-emerald-300">Verified via: {session.verifiedBy}</span>
                    )}
                  </div>
                )}

                {session.rejectionReason && session.status !== 'paid' && (
                  <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
                    Reason: {session.rejectionReason}
                  </p>
                )}

                {/* Confirm / Not Confirmed Controls */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-white/10">
                  <input
                    type="text"
                    value={notesByToken[session.checkoutToken] || ''}
                    onChange={(e) =>
                      setNotesByToken((prev) => ({ ...prev, [session.checkoutToken]: e.target.value }))
                    }
                    placeholder={
                      session.status === 'paid'
                        ? 'Optional reason if revoking...'
                        : 'Optional PayTrust receipt ID (to confirm) or reason (if not confirmed)...'
                    }
                    className="flex-1 px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white placeholder-slate-500 outline-none focus:border-amber-400"
                  />

                  <div className="flex items-center gap-2 shrink-0">
                    {session.status !== 'paid' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleReviewDecision(session, 'confirm')}
                        className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 size={14} />
                        <span>{isBusy ? 'Saving...' : 'Confirm & Activate'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleReviewDecision(session, 'reject')}
                      className="px-4 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 font-black text-xs uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <XCircle size={14} />
                      <span>{session.status === 'paid' ? 'Revoke / Not Paid' : 'Not Confirmed'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

import React, { useState, useEffect } from 'react';
import { ShieldAlert, ShieldCheck, Clock, Ban, X, AlertTriangle, CheckCircle2, Flag } from 'lucide-react';
import { BanActionPayload, SanctuaryUser } from './adminTypes.ts';

interface AdminBanModalProps {
  isOpen: boolean;
  user: SanctuaryUser | null;
  defaultReason?: string;
  sourceReportReason?: string;
  isSubmitting?: boolean;
  onClose: () => void;
  onConfirm: (payload: BanActionPayload) => Promise<void> | void;
}

const VIOLATION_TEMPLATES = [
  'Harassment, hate speech, or abusive conduct toward community members',
  'Spreading fabricated or misleading religious quotes / misinformation',
  'Repeated spam, unsolicited promotion, or scam marketplace listings',
  'Severe breach of Sanctuary community decorum and safety standards',
];

const DURATION_PRESETS = [
  { label: '24 Hours', days: 1 },
  { label: '7 Days', days: 7 },
  { label: '30 Days', days: 30 },
];

export default function AdminBanModal({
  isOpen,
  user,
  defaultReason,
  sourceReportReason,
  isSubmitting = false,
  onClose,
  onConfirm,
}: AdminBanModalProps) {
  const [mode, setMode] = useState<'suspend' | 'ban'>('suspend');
  const [durationDays, setDurationDays] = useState<number>(7);
  const [reason, setReason] = useState<string>('');
  const [directMessage, setDirectMessage] = useState<string>('');
  const [autoFlagContent, setAutoFlagContent] = useState<boolean>(true);
  const [errorText, setErrorText] = useState<string | null>(null);

  const isCurrentlyRestricted = Boolean(
    user && (user.isBanned || user.status === 'banned' || user.status === 'suspended')
  );

  useEffect(() => {
    if (!isOpen || !user) return;
    setErrorText(null);
    setMode(user.status === 'banned' || user.isBanned ? 'ban' : 'suspend');
    setDurationDays(7);
    setReason(
      defaultReason ||
        sourceReportReason ||
        user.banReason ||
        ''
    );
    setDirectMessage('');
    setAutoFlagContent(true);
  }, [isOpen, user, defaultReason, sourceReportReason]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen || !user) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setErrorText('Please specify a clear violation reason for the moderation audit log.');
      return;
    }
    setErrorText(null);
    await onConfirm({
      user,
      action: mode,
      reason: reason.trim(),
      durationDays: mode === 'suspend' ? durationDays : undefined,
      directMessage: directMessage.trim() || undefined,
      autoFlagContent,
    });
  };

  const handleReinstate = async () => {
    setErrorText(null);
    await onConfirm({
      user,
      action: 'unban',
      reason: 'Account restriction lifted after administrative review.',
      directMessage: directMessage.trim() || undefined,
      autoFlagContent: false,
    });
  };

  const expiryPreview =
    mode === 'suspend'
      ? new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toLocaleDateString(undefined, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        })
      : null;

  return (
    <div
      className="fixed inset-0 z-[10050] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-ban-modal-title"
      onClick={() => !isSubmitting && onClose()}
    >
      <div
        className="w-full max-w-xl bg-slate-950 border border-white/15 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-white/[0.02]">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                isCurrentlyRestricted
                  ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                  : 'bg-rose-500/15 border-rose-500/30 text-rose-400'
              }`}
            >
              <ShieldAlert size={20} />
            </div>
            <div className="min-w-0">
              <h3 id="admin-ban-modal-title" className="text-base font-bold text-white truncate">
                {isCurrentlyRestricted ? 'Manage Account Restriction' : 'Restrict Account Access'}
              </h3>
              <p className="text-xs text-slate-400 truncate">
                {user.displayName || 'Sanctuary Pilgrim'} · <span className="font-mono">{user.uid.slice(0, 14)}...</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close moderation dialog"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Current Status Banner */}
          {isCurrentlyRestricted && (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-bold text-rose-300 uppercase tracking-wider">
                  Currently {user.status === 'suspended' && !user.isBanned ? 'Temporarily Suspended' : 'Permanently Banned'}
                </p>
                {user.banReason && (
                  <p className="text-xs text-slate-300">Reason: {user.banReason}</p>
                )}
                {user.suspendedUntil && (
                  <p className="text-[11px] font-mono text-amber-300">
                    Suspended Until: {new Date(user.suspendedUntil).toLocaleString()}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={handleReinstate}
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
              >
                <ShieldCheck size={14} />
                <span>Reinstate Account</span>
              </button>
            </div>
          )}

          {sourceReportReason && (
            <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex items-center gap-2">
              <Flag size={14} className="text-amber-400 shrink-0" />
              <span>Linked report reason: <strong className="text-white">{sourceReportReason}</strong></span>
            </div>
          )}

          {errorText && (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200 flex items-center gap-2">
              <AlertTriangle size={14} className="text-rose-400 shrink-0" />
              <span>{errorText}</span>
            </div>
          )}

          {/* Action Type Toggle */}
          <div className="space-y-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Restriction Level
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMode('suspend')}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                  mode === 'suspend'
                    ? 'bg-amber-500/15 border-amber-500/50 text-white'
                    : 'bg-white/[0.02] border-white/10 text-slate-400 hover:bg-white/[0.05]'
                }`}
              >
                <div className="flex items-center gap-2 font-bold text-xs">
                  <Clock size={15} className={mode === 'suspend' ? 'text-amber-400' : 'text-slate-400'} />
                  <span>Temporary Suspension</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Locks write actions and community access until expiry date.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMode('ban')}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                  mode === 'ban'
                    ? 'bg-rose-500/15 border-rose-500/50 text-white'
                    : 'bg-white/[0.02] border-white/10 text-slate-400 hover:bg-white/[0.05]'
                }`}
              >
                <div className="flex items-center gap-2 font-bold text-xs">
                  <Ban size={15} className={mode === 'ban' ? 'text-rose-400' : 'text-slate-400'} />
                  <span>Permanent Ban</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Revokes Sanctuary community access indefinitely until lifted.
                </p>
              </button>
            </div>
          </div>

          {/* Suspension Duration Presets */}
          {mode === 'suspend' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Suspension Duration
                </label>
                {expiryPreview && (
                  <span className="text-[11px] font-mono text-amber-300">
                    Ends {expiryPreview}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {DURATION_PRESETS.map((preset) => (
                  <button
                    key={preset.days}
                    type="button"
                    onClick={() => setDurationDays(preset.days)}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      durationDays === preset.days
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Reason Input & Quick Presets */}
          <div className="space-y-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Policy Violation Reason <span className="text-rose-400">*</span>
            </label>
            <div className="flex flex-wrap gap-1.5">
              {VIOLATION_TEMPLATES.map((tpl, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setReason(tpl)}
                  className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-slate-300 transition-colors cursor-pointer text-left"
                >
                  {tpl.split(',')[0]}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this account is being restricted (shown to the user on the restriction notice)..."
              className="w-full bg-black/50 border border-white/15 rounded-xl py-2.5 px-3.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-amber-400 resize-none"
            />
          </div>

          {/* Direct Message */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Direct Notice to User (Optional)
            </label>
            <input
              type="text"
              value={directMessage}
              onChange={(e) => setDirectMessage(e.target.value)}
              placeholder="Optional guidance or appeal instructions..."
              className="w-full bg-black/50 border border-white/15 rounded-xl py-2.5 px-3.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-amber-400"
            />
          </div>

          {/* Auto-Flag Recent Content */}
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white/[0.03] border border-white/10 cursor-pointer">
            <input
              type="checkbox"
              checked={autoFlagContent}
              onChange={(e) => setAutoFlagContent(e.target.checked)}
              className="mt-0.5 rounded border-white/20 bg-black/60 text-amber-500 focus:ring-amber-400"
            />
            <span className="text-xs text-slate-300 leading-relaxed">
              Automatically flag recent community posts authored by this account for compliance review.
            </span>
          </label>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className={`px-5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 ${
                mode === 'ban'
                  ? 'bg-rose-600 hover:bg-rose-500 text-white'
                  : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
              }`}
            >
              {mode === 'ban' ? <Ban size={14} /> : <CheckCircle2 size={14} />}
              <span>
                {isSubmitting
                  ? 'Applying...'
                  : mode === 'ban'
                  ? 'Confirm Permanent Ban'
                  : `Suspend for ${durationDays}d`}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

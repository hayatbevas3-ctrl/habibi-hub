import React, { useEffect, useState } from 'react';
import { AlertTriangle, Trash2, ShieldAlert, X } from 'lucide-react';

export type ConfirmDialogVariant = 'danger' | 'warning' | 'primary';

export interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ConfirmDialogVariant;
  isLoading?: boolean;
  requireConfirmationText?: string;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export default function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  isLoading = false,
  requireConfirmationText,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const [typedText, setTypedText] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setTypedText('');
      return;
    }
    setTypedText('');
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isLoading, onCancel]);

  if (!isOpen) return null;

  const expectedText = (requireConfirmationText || '').trim();
  const isTextMatched =
    !expectedText || typedText.trim().toUpperCase() === expectedText.toUpperCase();

  const iconBoxStyle =
    variant === 'danger'
      ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
      : variant === 'warning'
      ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
      : 'bg-brand-primary/15 border-brand-primary/30 text-brand-primary';

  const confirmBtnStyle =
    variant === 'danger'
      ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-950/30'
      : variant === 'warning'
      ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-lg shadow-amber-950/20'
      : 'bg-brand-primary hover:opacity-95 text-on-primary shadow-lg shadow-brand-primary/20';

  const Icon =
    variant === 'danger' ? Trash2 : variant === 'warning' ? AlertTriangle : ShieldAlert;

  return (
    <div
      className="fixed inset-0 z-[10050] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={() => !isLoading && onCancel()}
    >
      <div
        className="relative w-full max-w-md rounded-2xl bg-brand-sidebar border border-white/15 p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onCancel}
          disabled={isLoading}
          aria-label="Close dialog"
          className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40"
        >
          <X size={16} />
        </button>

        <div className="flex items-start gap-4 pr-6">
          <div className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${iconBoxStyle}`}>
            <Icon size={20} />
          </div>
          <div className="space-y-1.5 min-w-0">
            <h3 id="confirm-dialog-title" className="text-base font-bold text-app-text leading-snug">
              {title}
            </h3>
            <p className="text-sm text-app-text-muted leading-relaxed whitespace-pre-line">
              {message}
            </p>
          </div>
        </div>

        {expectedText && (
          <div className="space-y-2 pt-1">
            <label className="block text-xs font-semibold text-app-text-muted">
              Type <span className="font-mono font-bold text-rose-400">{expectedText}</span> to confirm:
            </label>
            <input
              type="text"
              value={typedText}
              onChange={(e) => setTypedText(e.target.value)}
              disabled={isLoading}
              placeholder={expectedText}
              autoComplete="off"
              className="w-full rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-sm font-mono tracking-wider text-app-text placeholder-slate-500 focus:outline-none focus:border-rose-500"
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={isLoading}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold border border-white/15 bg-white/5 text-app-text-muted hover:text-app-text hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isLoading || !isTextMatched}
            className={`px-5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${confirmBtnStyle}`}
          >
            {isLoading ? 'Working...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

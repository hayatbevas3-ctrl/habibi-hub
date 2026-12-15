import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Compass,
  Copy,
  Check,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Mic,
  Moon,
  RefreshCw,
  Share2,
  ShieldCheck,
  Smartphone,
  User as UserIcon,
} from 'lucide-react';
import {
  signInWithGoogle,
  signInWithEmail,
  signUpWithEmail,
  resetPasswordWithEmail,
  mapFirebaseAuthError,
  normalizeEmailInput,
  isValidEmailAddress,
} from '../lib/sanctuaryAuth.ts';
import { NativeAudioBridge } from '../services/nativeAudioService.ts';
import { CANONICAL_PUBLIC_WEB_URL, shareService } from '../services/shareService.ts';
import kaabaDuaThemeBg from '../assets/images/kaaba_dua_theme_bg_1786900551467.jpg';

interface AuthViewProps {
  onSuccess: (user?: any) => void;
}

export default function AuthView({ onSuccess }: AuthViewProps) {
  const [authMode, setAuthMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [emailLoading, setEmailLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [signingDiagnostic, setSigningDiagnostic] = useState<{
    sha1: string;
    sha256: string;
    packageName: string;
  } | null>(null);
  const [copiedFingerprint, setCopiedFingerprint] = useState<'sha1' | 'sha256' | null>(null);

  const isAndroidNative = NativeAudioBridge.hasGoogleSignIn();
  const anyLoading = emailLoading || googleLoading;
  const [isShakingAuth, setIsShakingAuth] = useState(false);
  const [activeShowcaseTab, setActiveShowcaseTab] = useState<'memorise' | 'prayer' | 'reflection'>('memorise');
  const [showMobilePreview, setShowMobilePreview] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [resetCooldownSec, setResetCooldownSec] = useState(0);
  const shakeTimerRef = useRef<number | null>(null);

  React.useEffect(() => {
    if (resetCooldownSec <= 0) return;
    const t = window.setTimeout(() => setResetCooldownSec((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resetCooldownSec]);

  const triggerAuthShake = () => {
    NativeAudioBridge.playErrorSound();
    if (shakeTimerRef.current) window.clearTimeout(shakeTimerRef.current);
    setIsShakingAuth(false);
    requestAnimationFrame(() => {
      setIsShakingAuth(true);
      shakeTimerRef.current = window.setTimeout(() => setIsShakingAuth(false), 460);
    });
  };

  const markOnboardingIfNeeded = (uid?: string) => {
    if (uid && localStorage.getItem(`sanctuary_tour_completed_${uid}`) !== 'true') {
      localStorage.setItem(`sanctuary_is_new_user_${uid}`, 'true');
      localStorage.setItem(`sanctuary_tour_pending_${uid}`, 'true');
      window.dispatchEvent(new CustomEvent('sanctuary_tour_ready', { detail: { uid } }));
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (anyLoading) return;

    const cleanEmail = normalizeEmailInput(email);
    if (!cleanEmail || !isValidEmailAddress(cleanEmail)) {
      triggerAuthShake();
      setError('Please enter a valid email address (Gmail, Yahoo, Outlook, iCloud, Proton, or custom domain).');
      return;
    }

    setError(null);
    setNotice(null);
    setSigningDiagnostic(null);

    if (authMode === 'reset') {
      if (resetCooldownSec > 0) return;
      try {
        setEmailLoading(true);
        await resetPasswordWithEmail(cleanEmail);
        setResetCooldownSec(30);
        setNotice(
          `Password reset link sent to ${cleanEmail}. Check your Inbox, Promotions, or Spam folder. Works for any email provider and also lets Google users set a password.`
        );
      } catch (err: any) {
        triggerAuthShake();
        setError(mapFirebaseAuthError(err, 'reset'));
      } finally {
        setEmailLoading(false);
      }
      return;
    }

    if (password.length < 6) {
      triggerAuthShake();
      setError('Password must be at least 6 characters long.');
      return;
    }

    if (authMode === 'signup' && !fullName.trim()) {
      triggerAuthShake();
      setError('Please enter your display name to create your Sanctuary profile.');
      return;
    }

    try {
      setEmailLoading(true);
      if (authMode === 'signup') {
        const { user } = await signUpWithEmail(cleanEmail, password, fullName.trim());
        markOnboardingIfNeeded(user?.uid);
        onSuccess(user);
      } else {
        const { user, isNewUser } = await signInWithEmail(cleanEmail, password);
        if (isNewUser) {
          markOnboardingIfNeeded(user?.uid);
        }
        onSuccess(user);
      }
    } catch (err: any) {
      triggerAuthShake();
      setError(mapFirebaseAuthError(err));
    } finally {
      setEmailLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (anyLoading) return;
    try {
      setGoogleLoading(true);
      setError(null);
      setNotice(null);
      setSigningDiagnostic(null);

      const { user, isNewUser } = await signInWithGoogle();
      if (isNewUser) {
        markOnboardingIfNeeded(user?.uid);
      }
      onSuccess(user);
    } catch (err: any) {
      if (err?.cancelled) {
        setError('Sign-in was cancelled. Tap below to choose your Google account.');
        return;
      }

      if (err?.errorCode === 10) {
        setSigningDiagnostic({
          sha1: err.sha1 || NativeAudioBridge.getAppSigningSha1() || 'Unavailable',
          sha256: err.sha256 || NativeAudioBridge.getAppSigningSha256() || 'Unavailable',
          packageName: err.packageName || 'com.habibisanctuary.app',
        });
      }

      setError(
        err?.code
          ? mapFirebaseAuthError(err)
          : (err?.message || 'Unable to sign in with Google right now. Please try again.')
      );
    } finally {
      setGoogleLoading(false);
    }
  };

  const copyFingerprint = async (kind: 'sha1' | 'sha256', value: string) => {
    if (!value || value === 'Unavailable') return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedFingerprint(kind);
      setTimeout(() => setCopiedFingerprint(null), 2000);
    } catch {}
  };

  const switchMode = (next: 'signin' | 'signup' | 'reset') => {
    setAuthMode(next);
    setError(null);
    setNotice(null);
  };

  const handleShareSanctuary = async () => {
    const payload = {
      title: 'Habibi Sanctuary — Quran, Salah & Memorisation',
      arabic: 'وَرَتِّلِ الْقُرْآنَ تَرْتِيلًا',
      text: 'Join me on Habibi Sanctuary for live word-by-word Quran memorisation, prayer times, Qibla compass, and daily Prophetic wisdom.',
      source: 'Surah Al-Muzzammil 73:4',
      url: CANONICAL_PUBLIC_WEB_URL,
    };
    const shared = await shareService.triggerNativeShare(payload);
    if (!shared) {
      try {
        await navigator.clipboard.writeText(`${payload.title}\n${payload.text}\n${CANONICAL_PUBLIC_WEB_URL}`);
        setCopiedInvite(true);
        setTimeout(() => setCopiedInvite(false), 2400);
      } catch {}
    }
  };

  const featurePreviewBlock = (
    <div className="space-y-2.5">
      <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 overflow-x-auto max-w-full no-scrollbar">
        <button
          type="button"
          onClick={() => setActiveShowcaseTab('memorise')}
          className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            activeShowcaseTab === 'memorise'
              ? 'bg-white dark:bg-brand-primary text-slate-900 dark:text-[var(--color-on-primary)] shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Mic size={13} />
          <span>Aliyah Memorise</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveShowcaseTab('prayer')}
          className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            activeShowcaseTab === 'prayer'
              ? 'bg-white dark:bg-brand-primary text-slate-900 dark:text-[var(--color-on-primary)] shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Compass size={13} />
          <span>Salah &amp; Qibla</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveShowcaseTab('reflection')}
          className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            activeShowcaseTab === 'reflection'
              ? 'bg-white dark:bg-brand-primary text-slate-900 dark:text-[var(--color-on-primary)] shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <BookOpen size={13} />
          <span>Daily Ayah</span>
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/90 dark:bg-white/[0.03] p-4 flex flex-col justify-center">
        {activeShowcaseTab === 'memorise' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>Surah Al-Fatihah · Live Verification</span>
              <span className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                Real-time
              </span>
            </div>
            <p dir="rtl" className="font-arabic text-xl sm:text-2xl leading-relaxed text-right">
              <span className="text-emerald-600 dark:text-emerald-400">بِسْمِ اللَّهِ</span>{' '}
              <span className="text-emerald-600 dark:text-emerald-400">الرَّحْمَـٰنِ</span>{' '}
              <span className="text-rose-600 dark:text-rose-400 underline decoration-rose-400/60 underline-offset-4">الرَّحِيمِ</span>
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Words turn green as you recite accurately; slips highlight gently in red until corrected.
            </p>
          </div>
        )}

        {activeShowcaseTab === 'prayer' && (
          <div className="space-y-1.5">
            <p className="text-xs font-mono text-amber-600 dark:text-amber-300 font-semibold">
              Fajr · Dhuhr · Asr · Maghrib · Isha · Tahajjud
            </p>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              GPS Prayer Timings, Qibla Compass &amp; Daily Adhan Alerts
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Accurate local prayer windows, last-third night alerts, and Morning &amp; Evening Adhkar.
            </p>
          </div>
        )}

        {activeShowcaseTab === 'reflection' && (
          <div className="space-y-1.5">
            <p dir="rtl" className="font-arabic text-xl text-right text-amber-700 dark:text-amber-200 leading-relaxed">
              أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ
            </p>
            <p className="text-xs italic text-slate-700 dark:text-slate-200">
              "Unquestionably, by the remembrance of Allah hearts are assured." — Ar-Ra&apos;d 13:28
            </p>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="relative min-h-[100dvh] w-full flex flex-col items-center justify-center px-3.5 py-4 sm:px-6 sm:py-6 overflow-x-clip">
      <div
        className="fixed inset-0 pointer-events-none bg-cover bg-center bg-no-repeat opacity-20 dark:opacity-30 scale-105 transform-gpu z-0"
        style={{ backgroundImage: `url(${kaabaDuaThemeBg})` }}
      />
      <div className="fixed inset-0 pointer-events-none bg-gradient-to-t from-brand-depth via-brand-depth/90 to-brand-depth/75 z-0" />

      <div className="relative z-10 w-full max-w-md lg:max-w-5xl mx-auto my-auto flex flex-col lg:grid lg:grid-cols-12 gap-3.5 lg:gap-8 items-stretch">
        {/* Compact Mobile Welcome Header (Single row + 1-line tagline, keeps Sign-In immediately visible on phones) */}
        <div className="lg:hidden rounded-2xl bg-white/95 dark:bg-brand-depth/90 border border-slate-200 dark:border-white/10 px-4 py-3 shadow-lg flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-primary/15 border border-brand-primary/30 flex items-center justify-center shrink-0">
              <Moon size={18} className="text-brand-primary fill-brand-primary/20 -rotate-12" />
            </div>
            <div className="min-w-0">
              <h1 className="font-serif text-base font-bold tracking-tight text-slate-900 dark:text-white truncate">
                Habibi Sanctuary
              </h1>
              <p className="text-[11px] font-medium text-brand-primary truncate">
                Quran Memorisation · Salah · Adhkar
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleShareSanctuary}
            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 text-[11px] font-semibold text-slate-700 dark:text-sky-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            {copiedInvite ? <Check size={13} className="text-emerald-500" /> : <Share2 size={13} />}
            <span>{copiedInvite ? 'Copied' : 'Invite'}</span>
          </button>
        </div>

        {/* Desktop Sanctuary Showcase (Left 6 columns on lg+) */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="hidden lg:flex lg:col-span-6 flex-col justify-between rounded-3xl bg-white/92 dark:bg-brand-depth/85 border border-slate-200 dark:border-white/10 p-7 shadow-xl"
        >
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-white/10 pb-3.5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-brand-primary/15 border border-brand-primary/30 flex items-center justify-center shrink-0">
                  <Moon size={20} className="text-brand-primary fill-brand-primary/20 -rotate-12" />
                </div>
                <span className="font-serif text-xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                  Habibi Sanctuary
                </span>
              </div>
              <button
                type="button"
                onClick={handleShareSanctuary}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 text-xs font-semibold text-slate-700 dark:text-sky-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedInvite ? <Check size={14} className="text-emerald-500" /> : <Share2 size={14} />}
                <span>{copiedInvite ? 'Link Copied' : 'Invite Friends'}</span>
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-brand-primary tracking-wide">
                Quran Memorisation · Prayer &amp; Qibla · Daily Adhkar
              </p>
              <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
                A calm digital sanctuary for recitation, Salah, and steady spiritual growth.
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Recite with live word verification, track accurate local prayer times, and stay rooted in daily reminders.
              </p>
            </div>

            {featurePreviewBlock}
          </div>

          <div className="pt-4 mt-4 border-t border-slate-200 dark:border-white/10 flex items-center justify-between gap-3 text-[11px] text-slate-600 dark:text-slate-400">
            <span><strong className="text-slate-900 dark:text-white">01</strong> Guided Hifz</span>
            <span>·</span>
            <span><strong className="text-slate-900 dark:text-white">02</strong> Daily Adhkar</span>
            <span>·</span>
            <span>
              <strong className="text-slate-900 dark:text-white">03</strong>{' '}
              {isAndroidNative ? '3-Day Sanctuary Pass Trial' : 'Android & Web Sync'}
            </span>
          </div>
        </motion.section>

        {/* Sign-In / Sign-Up Panel (Fits cleanly in 1 mobile screen!) */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-6 w-full bg-white/95 dark:bg-brand-depth/92 backdrop-blur-xl border border-slate-200 dark:border-white/10 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-2xl flex flex-col justify-center gap-3.5"
        >
          {/* Compact Title */}
          <div className="text-center space-y-0.5">
            <h2 className="text-lg sm:text-2xl font-bold text-[#0b4f8c] dark:text-sky-300 tracking-tight">
              {authMode === 'signup'
                ? 'Create Sanctuary Account'
                : authMode === 'reset'
                ? 'Reset Account Password'
                : 'Welcome Back'}
            </h2>
            <p className="text-slate-600 dark:text-slate-400 text-[11px] sm:text-xs">
              {authMode === 'signup'
                ? 'Save your streaks, bookmarks, and Hifz progress.'
                : authMode === 'reset'
                ? 'Enter any email address (Gmail, Outlook, Yahoo, iCloud, or custom domain) to receive a reset link.'
                : 'Sign in to continue your Quran and prayer journey.'}
            </p>
          </div>

          {/* Mode Switcher */}
          {authMode !== 'reset' ? (
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10">
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className={`min-h-[40px] rounded-lg text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                  authMode === 'signin'
                    ? 'bg-brand-primary text-[var(--color-on-primary)] shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className={`min-h-[40px] rounded-lg text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                  authMode === 'signup'
                    ? 'bg-brand-primary text-[var(--color-on-primary)] shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Create Account
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className="text-xs font-bold text-brand-primary hover:underline self-start cursor-pointer min-h-[34px]"
            >
              &larr; Back to Sign In
            </button>
          )}

          {/* Alerts */}
          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/25 text-red-700 dark:text-red-200 p-3 rounded-xl text-xs space-y-2"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle size={15} className="text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <p className="leading-snug font-medium">{error}</p>
                </div>

                {signingDiagnostic && (
                  <div data-keep-dark="true" className="bg-slate-900 text-sky-200 border border-white/10 rounded-xl p-2.5 space-y-1.5 text-[10px]">
                    <p className="text-amber-300 font-bold">
                      Firebase Android Setup Required (Error 10)
                    </p>
                    <p className="text-sky-200 leading-relaxed">
                      Add SHA-1 &amp; SHA-256 certificates in Firebase Console (<span className="font-mono text-sky-300">gen-lang-client-0898633710</span>):
                    </p>
                    <div className="space-y-1 font-mono text-[10px] text-sky-200">
                      <div>
                        <span className="text-sky-400">Package:</span>{' '}
                        <span className="break-all">{signingDiagnostic.packageName}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-sky-400">SHA-1:</span>{' '}
                          <span className="break-all text-emerald-300">{signingDiagnostic.sha1}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyFingerprint('sha1', signingDiagnostic.sha1)}
                          className="shrink-0 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-sky-200 flex items-center gap-1 cursor-pointer"
                        >
                          {copiedFingerprint === 'sha1' ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                          <span>{copiedFingerprint === 'sha1' ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-sky-400">SHA-256:</span>{' '}
                          <span className="break-all text-sky-300">{signingDiagnostic.sha256}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyFingerprint('sha256', signingDiagnostic.sha256)}
                          className="shrink-0 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-sky-200 flex items-center gap-1 cursor-pointer"
                        >
                          {copiedFingerprint === 'sha256' ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                          <span>{copiedFingerprint === 'sha256' ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </motion.div>
            )}

            {notice && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 text-emerald-800 dark:text-emerald-200 p-3 rounded-xl text-xs flex items-start gap-2"
              >
                <CheckCircle2 size={15} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <p className="leading-snug font-medium">{notice}</p>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Email & Password Form */}
          <form onSubmit={handleEmailSubmit} className="space-y-3">
            {authMode === 'signup' && (
              <div className={`space-y-1 rounded-xl ${isShakingAuth ? 'animate-shake-3d code-box-error-3d' : ''}`}>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 block">
                  Full Name
                </label>
                <div className="relative">
                  <UserIcon size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    autoComplete="name"
                    placeholder="Amina Al-Mansoor"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    disabled={anyLoading}
                    className="w-full min-h-[44px] bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/15 rounded-xl pl-10 pr-3.5 py-2 text-sm text-slate-900 dark:text-sky-200 placeholder-slate-400 focus:outline-none focus:border-brand-primary transition-colors"
                  />
                </div>
              </div>
            )}

            <div className={`space-y-1 rounded-xl ${isShakingAuth ? 'animate-shake-3d code-box-error-3d' : ''}`}>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 block">
                Email Address
              </label>
              <div className="relative">
                <Mail size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  placeholder="name@domain.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (resetCooldownSec > 0) setResetCooldownSec(0);
                  }}
                  disabled={anyLoading}
                  className="w-full min-h-[44px] bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/15 rounded-xl pl-10 pr-3.5 py-2 text-sm text-slate-900 dark:text-sky-200 placeholder-slate-400 focus:outline-none focus:border-brand-primary transition-colors"
                />
              </div>
            </div>

            {authMode !== 'reset' && (
              <div className={`space-y-1 rounded-xl ${isShakingAuth ? 'animate-shake-3d code-box-error-3d' : ''}`}>
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    Password
                  </label>
                  {authMode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-[11px] font-semibold text-brand-primary hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                    placeholder={authMode === 'signup' ? 'At least 6 characters' : 'Enter your password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={anyLoading}
                    className="w-full min-h-[44px] bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/15 rounded-xl pl-10 pr-11 py-2 text-sm text-slate-900 dark:text-sky-200 placeholder-slate-400 focus:outline-none focus:border-brand-primary transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-sky-300 dark:hover:text-sky-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={anyLoading || (authMode === 'reset' && resetCooldownSec > 0)}
              className="btn-3d btn-3d-aurora sheen-3d w-full min-h-[46px] py-2.5 px-5 bg-brand-primary hover:brightness-110 text-[var(--color-on-primary)] font-black text-xs uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-brand-primary/20 cursor-pointer disabled:opacity-60"
            >
              {emailLoading ? (
                <>
                  <RefreshCw size={15} className="animate-spin" />
                  <span>
                    {authMode === 'signup'
                      ? 'Creating Account...'
                      : authMode === 'reset'
                      ? 'Sending Reset Link...'
                      : 'Signing In...'}
                  </span>
                </>
              ) : (
                <span>
                  {authMode === 'signup'
                    ? 'Create Sanctuary Account'
                    : authMode === 'reset'
                    ? resetCooldownSec > 0
                      ? `Resend Reset Link (${resetCooldownSec}s)`
                      : 'Send Password Reset Email'
                    : 'Sign In with Email'}
                </span>
              )}
            </button>
          </form>

          {/* Divider */}
          <div className="flex items-center gap-3">
            <div className="h-[1px] flex-1 bg-slate-200 dark:bg-white/10" />
            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
              or continue with
            </span>
            <div className="h-[1px] flex-1 bg-slate-200 dark:bg-white/10" />
          </div>

          {/* Google Sign-In CTA */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={anyLoading}
              className="btn-3d w-full min-h-[46px] py-2.5 px-5 bg-white hover:bg-slate-50 border border-slate-200 dark:border-white/15 text-[#0b4f8c] font-black text-xs uppercase tracking-wider rounded-xl flex items-center justify-center gap-3 shadow-md cursor-pointer disabled:opacity-60"
            >
              {googleLoading ? (
                <>
                  <RefreshCw size={16} className="animate-spin text-slate-700" />
                  <span>Connecting Google Account...</span>
                </>
              ) : (
                <>
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  <span>Continue with Google</span>
                </>
              )}
            </button>

            <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
              {isAndroidNative ? (
                <>
                  <Smartphone size={12} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Native Android sync &bull; Firebase secured</span>
                </>
              ) : (
                <>
                  <ShieldCheck size={12} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Secured by Firebase Auth &amp; Cloud Sync</span>
                </>
              )}
            </div>
          </div>
        </motion.div>

        {/* Optional Collapsible Mobile Feature Preview (keeps initial welcome screen short!) */}
        <div className="lg:hidden">
          <button
            type="button"
            onClick={() => setShowMobilePreview((v) => !v)}
            className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-white/80 dark:bg-brand-depth/75 border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-sky-200 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>{showMobilePreview ? 'Hide Sanctuary Preview' : 'Preview Sanctuary Features'}</span>
            <ChevronDown
              size={14}
              className={`transition-transform duration-150 ${showMobilePreview ? 'rotate-180' : ''}`}
            />
          </button>

          {showMobilePreview && (
            <div className="mt-2.5 rounded-2xl bg-white/92 dark:bg-brand-depth/90 border border-slate-200 dark:border-white/10 p-3.5 shadow-xl">
              {featurePreviewBlock}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

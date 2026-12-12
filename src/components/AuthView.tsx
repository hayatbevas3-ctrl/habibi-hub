import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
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
  Sparkles,
  User as UserIcon,
} from 'lucide-react';
import {
  signInWithGoogle,
  signInWithEmail,
  signUpWithEmail,
  resetPasswordWithEmail,
  mapFirebaseAuthError,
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
  const [copiedInvite, setCopiedInvite] = useState(false);
  const shakeTimerRef = useRef<number | null>(null);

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

    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      triggerAuthShake();
      setError('Please enter a valid email address.');
      return;
    }

    setError(null);
    setNotice(null);
    setSigningDiagnostic(null);

    if (authMode === 'reset') {
      try {
        setEmailLoading(true);
        await resetPasswordWithEmail(cleanEmail);
        setNotice(`Password reset link sent to ${cleanEmail}. Check your inbox and spam folder.`);
      } catch (err: any) {
        triggerAuthShake();
        setError(mapFirebaseAuthError(err));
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

  return (
    <div className="relative min-h-screen w-full flex flex-col items-center justify-center px-4 py-6 sm:px-8 sm:py-10 overflow-x-clip">
      <div
        className="fixed inset-0 pointer-events-none bg-cover bg-center bg-no-repeat opacity-20 dark:opacity-30 scale-105 transform-gpu z-0"
        style={{ backgroundImage: `url(${kaabaDuaThemeBg})` }}
      />
      <div className="fixed inset-0 pointer-events-none bg-gradient-to-t from-brand-depth via-brand-depth/90 to-brand-depth/75 z-0" />

      <div className="relative z-10 w-full max-w-6xl mx-auto my-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
        {/* Engaging Sanctuary Showcase (Desktop left, compact top on mobile) */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-7 flex flex-col justify-between rounded-3xl bg-white/90 dark:bg-brand-depth/85 border border-slate-200 dark:border-white/10 p-6 sm:p-9 shadow-xl"
        >
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-white/10 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-brand-primary/15 border border-brand-primary/30 flex items-center justify-center shrink-0">
                  <Moon size={20} className="text-brand-primary fill-brand-primary/20 -rotate-12" />
                </div>
                <span className="font-serif text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                  Habibi Sanctuary
                </span>
              </div>
              <button
                type="button"
                onClick={handleShareSanctuary}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 text-xs font-semibold text-slate-700 dark:text-sky-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedInvite ? <Check size={14} className="text-emerald-500" /> : <Share2 size={14} />}
                <span>{copiedInvite ? 'Link Copied' : 'Invite Friends'}</span>
              </button>
            </div>

            <div className="space-y-3">
              <p className="text-xs font-semibold text-brand-primary tracking-wide">
                Quran Memorisation · Prayer &amp; Qibla · Daily Adhkar
              </p>
              <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
                A calm digital sanctuary for daily recitation, Salah, and steady spiritual growth.
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                Recite aloud with live word-by-word highlighting, follow accurate Makkah &amp; local prayer windows, and connect with a mindful global Ummah.
              </p>
            </div>

            {/* Interactive Sanctuary Feature Preview */}
            <div className="space-y-3 pt-1">
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setActiveShowcaseTab('memorise')}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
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
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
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
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                    activeShowcaseTab === 'reflection'
                      ? 'bg-white dark:bg-brand-primary text-slate-900 dark:text-[var(--color-on-primary)] shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <BookOpen size={13} />
                  <span>Daily Ayah</span>
                </button>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/90 dark:bg-white/[0.03] p-5 min-h-[146px] flex flex-col justify-center">
                {activeShowcaseTab === 'memorise' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>Surah Al-Fatihah · Live Word Verification</span>
                      <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                        Self-correcting feedback
                      </span>
                    </div>
                    <p dir="rtl" className="font-arabic text-2xl sm:text-3xl leading-loose text-right">
                      <span className="text-emerald-600 dark:text-emerald-400">بِسْمِ اللَّهِ</span>{' '}
                      <span className="text-emerald-600 dark:text-emerald-400">الرَّحْمَـٰنِ</span>{' '}
                      <span className="text-rose-600 dark:text-rose-400 underline decoration-rose-400/60 underline-offset-8">الرَّحِيمِ</span>
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      Words turn green as you recite accurately. Any slip stays gently marked in red without interrupting your flow until you re-read and correct it.
                    </p>
                  </div>
                )}

                {activeShowcaseTab === 'prayer' && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>Automated Global Prayer Windows</span>
                      <span className="font-mono tabular-nums text-amber-600 dark:text-amber-300 font-semibold">
                        Fajr · Dhuhr · Asr · Maghrib · Isha
                      </span>
                    </div>
                    <p className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                      GPS Prayer Timings, Qibla Bearing &amp; Adhan Alerts
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      Follow real-time salah progress, prepare for Tahajjud in the last third of the night, and keep consistent with daily Adhkar.
                    </p>
                  </div>
                )}

                {activeShowcaseTab === 'reflection' && (
                  <div className="space-y-2.5">
                    <p dir="rtl" className="font-arabic text-xl sm:text-2xl text-right text-amber-700 dark:text-amber-200 leading-relaxed">
                      أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ
                    </p>
                    <p className="text-xs sm:text-sm italic text-slate-700 dark:text-slate-200">
                      "Unquestionably, by the remembrance of Allah hearts are assured." — Ar-Ra&apos;d 13:28
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="pt-6 mt-6 border-t border-slate-200 dark:border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div className="space-y-1">
              <p className="font-bold text-slate-900 dark:text-white">01. Guided Recitation</p>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                Open Mushaf memorisation with page grading and Juz directory.
              </p>
            </div>
            <div className="space-y-1">
              <p className="font-bold text-slate-900 dark:text-white">02. Daily Consistency</p>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                Earn steady Hasanat milestones for prayers, dhikr, and reading.
              </p>
            </div>
            <div className="space-y-1">
              <p className="font-bold text-slate-900 dark:text-white">03. Android &amp; Web Sync</p>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                {isAndroidNative
                  ? 'Includes a 3-day full Sanctuary Pass trial in the Android app.'
                  : 'Free sanctuary tools online with seamless Android app sync.'}
              </p>
            </div>
          </div>
        </motion.section>

        {/* Sign-In / Sign-Up Panel */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-5 w-full bg-white/95 dark:bg-brand-depth/92 backdrop-blur-xl border border-slate-200 dark:border-white/10 rounded-3xl p-6 sm:p-8 shadow-2xl flex flex-col justify-center gap-5"
        >
          {/* Header Branding */}
          <div className="flex flex-col items-center text-center gap-2">
            <div className="w-12 h-12 rounded-2xl bg-brand-primary/15 border border-brand-primary/30 flex items-center justify-center shadow-lg shadow-brand-primary/15">
              <Sparkles size={22} className="text-brand-primary" />
            </div>
            <div className="space-y-1">
              <h2 className="text-xl sm:text-2xl font-bold text-[#0b4f8c] dark:text-sky-300 tracking-tight">
                {authMode === 'signup'
                  ? 'Join Habibi Sanctuary'
                  : authMode === 'reset'
                  ? 'Reset Account Password'
                  : 'Welcome Back'}
              </h2>
              <p className="text-slate-600 dark:text-slate-400 text-xs">
                {authMode === 'signup'
                  ? 'Create a free account to save streaks, bookmarks, and Hifz progress.'
                  : authMode === 'reset'
                  ? 'We will send a secure reset link to your email.'
                  : 'Sign in to continue your Quran, prayer, and spiritual journey.'}
              </p>
            </div>
          </div>

        {/* Mode Switcher */}
        {authMode !== 'reset' ? (
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10">
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className={`min-h-[42px] rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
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
              className={`min-h-[42px] rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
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
            className="text-xs font-bold text-brand-primary hover:underline self-start cursor-pointer"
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
              className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/25 text-red-700 dark:text-red-200 p-3.5 rounded-2xl text-xs space-y-2.5"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle size={16} className="text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <p className="leading-relaxed font-medium">{error}</p>
              </div>

              {signingDiagnostic && (
                <div data-keep-dark="true" className="bg-slate-900 text-sky-200 border border-white/10 rounded-xl p-3 space-y-2 text-[11px]">
                  <p className="text-amber-300 font-bold">
                    Firebase Android Setup Required (Error 10)
                  </p>
                  <p className="text-sky-200 leading-relaxed">
                    Add your Debug, Release Upload Key, and Google Play App Signing SHA-1 &amp; SHA-256 certificates in Firebase Console &rarr; Project Settings &rarr; Your Apps (<span className="font-mono text-sky-300">gen-lang-client-0898633710</span>):
                  </p>
                  <div className="space-y-1.5 font-mono text-[10px] text-sky-200">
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
                        {copiedFingerprint === 'sha1' ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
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
                        {copiedFingerprint === 'sha256' ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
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
              className="bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 text-emerald-800 dark:text-emerald-200 p-3.5 rounded-2xl text-xs flex items-start gap-2.5"
            >
              <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed font-medium">{notice}</p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Email & Password Form */}
        <form onSubmit={handleEmailSubmit} className="space-y-3.5">
          {authMode === 'signup' && (
            <div className={`space-y-1 rounded-xl transition-all ${isShakingAuth ? 'animate-shake-3d code-box-error-3d' : ''}`}>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 block">
                Full Name
              </label>
              <div className="relative">
                <UserIcon size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  autoComplete="name"
                  placeholder="Amina Al-Mansoor"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  disabled={anyLoading}
                  className="w-full min-h-[44px] bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/15 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-sky-200 placeholder-slate-400 focus:outline-none focus:border-brand-primary transition-colors"
                />
              </div>
            </div>
          )}

          <div className={`space-y-1 rounded-xl transition-all ${isShakingAuth ? 'animate-shake-3d code-box-error-3d' : ''}`}>
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 block">
              Email Address
            </label>
            <div className="relative">
              <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="email"
                autoComplete="email"
                inputMode="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={anyLoading}
                className="w-full min-h-[44px] bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/15 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-sky-200 placeholder-slate-400 focus:outline-none focus:border-brand-primary transition-colors"
              />
            </div>
          </div>

          {authMode !== 'reset' && (
            <div className={`space-y-1 rounded-xl transition-all ${isShakingAuth ? 'animate-shake-3d code-box-error-3d' : ''}`}>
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
                <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                  placeholder={authMode === 'signup' ? 'At least 6 characters' : 'Enter your password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={anyLoading}
                  className="w-full min-h-[44px] bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/15 rounded-xl pl-10 pr-11 py-2.5 text-sm text-slate-900 dark:text-sky-200 placeholder-slate-400 focus:outline-none focus:border-brand-primary transition-colors"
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
            disabled={anyLoading}
            className="btn-3d btn-3d-aurora sheen-3d w-full min-h-[46px] py-3 px-5 bg-brand-primary hover:brightness-110 text-[var(--color-on-primary)] font-black text-xs uppercase tracking-wider rounded-2xl flex items-center justify-center gap-2 shadow-lg shadow-brand-primary/20 transition-all cursor-pointer disabled:opacity-60"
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
                  ? 'Send Password Reset Email'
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
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={anyLoading}
            className="btn-3d w-full min-h-[46px] py-3 px-5 bg-white hover:bg-slate-50 border border-slate-200 dark:border-white/15 text-[#0b4f8c] font-black text-xs uppercase tracking-wider rounded-2xl flex items-center justify-center gap-3 shadow-md transition-all cursor-pointer disabled:opacity-60"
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

          <div className="flex items-center justify-center gap-2 text-[11px] text-slate-600 dark:text-slate-400 pt-1">
            {isAndroidNative ? (
              <>
                <Smartphone size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Native Android account sheet &bull; Syncs with Firebase</span>
              </>
            ) : (
              <>
                <ShieldCheck size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Secured by Firebase Authentication &amp; Cloud Firestore</span>
              </>
            )}
          </div>
        </div>
        </motion.div>
      </div>
    </div>
  );
}

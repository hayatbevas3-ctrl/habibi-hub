import React, { useState, useEffect, useRef } from 'react';
import { ArrowLeft, Play, Pause, RotateCcw, Sparkles, CheckCircle2, Volume2, VolumeX, Wind } from 'lucide-react';
import { notificationService } from '../services/notificationService';

interface ImmersionFocusViewProps {
  onBack: () => void;
  addHasanat?: (amount: number) => void;
  title?: string;
}

const DHIKR_CADENCES = [
  { id: 'subhanallah', arabic: 'سُبْحَانَ اللَّهِ', transliteration: 'SubhanAllah', meaning: 'Glory be to Allah' },
  { id: 'alhamdulillah', arabic: 'الْحَمْدُ لِلَّهِ', transliteration: 'Alhamdulillah', meaning: 'All praise is due to Allah' },
  { id: 'allahuakbar', arabic: 'اللَّهُ أَكْبَرُ', transliteration: 'Allahu Akbar', meaning: 'Allah is the Greatest' },
  { id: 'istighfar', arabic: 'أَسْتَغْفِرُ اللَّهَ', transliteration: 'Astaghfirullah', meaning: 'I seek forgiveness from Allah' },
  { id: 'tawakkul', arabic: 'حَسْبُنَا اللَّهُ وَنِعْمَ الْوَكِيلُ', transliteration: 'Hasbunallahu wa ni‘mal Wakeel', meaning: 'Sufficient for us is Allah' },
];

const DURATION_PRESETS = [
  { label: '1 min', seconds: 60 },
  { label: '3 min', seconds: 180 },
  { label: '5 min', seconds: 300 },
  { label: '10 min', seconds: 600 },
];

export default function ImmersionFocusView({
  onBack,
  addHasanat,
  title = 'Sanctuary Immersion & Breathwork',
}: ImmersionFocusViewProps) {
  const [selectedDhikrId, setSelectedDhikrId] = useState(DHIKR_CADENCES[0].id);
  const [durationSeconds, setDurationSeconds] = useState(180);
  const [remainingSeconds, setRemainingSeconds] = useState(180);
  const [isRunning, setIsRunning] = useState(false);
  const [completedSessions, setCompletedSessions] = useState(0);
  const [dhikrCount, setDhikrCount] = useState(0);
  const [chimeEnabled, setChimeEnabled] = useState(true);
  const [breathPhase, setBreathPhase] = useState<'Inhale' | 'Hold' | 'Exhale'>('Inhale');
  const rewardGrantedRef = useRef(false);

  const selectedDhikr = DHIKR_CADENCES.find((d) => d.id === selectedDhikrId) || DHIKR_CADENCES[0];

  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          setIsRunning(false);
          if (!rewardGrantedRef.current) {
            rewardGrantedRef.current = true;
            setCompletedSessions((c) => c + 1);
            if (addHasanat) addHasanat(10);
            notificationService.notify(
              'Immersion Session Complete',
              'MashaAllah — your focused Dhikr session is complete (+10 Hasanat).',
              'system'
            );
            if (chimeEnabled && typeof window !== 'undefined' && 'AudioContext' in window) {
              try {
                const ctx = new AudioContext();
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(528, ctx.currentTime);
                gain.gain.setValueAtTime(0.08, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.1);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start();
                osc.stop(ctx.currentTime + 1.15);
              } catch {
                // ignore audio context restriction
              }
            }
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRunning, addHasanat, chimeEnabled]);

  useEffect(() => {
    if (!isRunning) {
      setBreathPhase('Inhale');
      return;
    }
    const elapsed = durationSeconds - remainingSeconds;
    const cycle = elapsed % 12;
    if (cycle < 4) setBreathPhase('Inhale');
    else if (cycle < 7) setBreathPhase('Hold');
    else setBreathPhase('Exhale');
  }, [isRunning, remainingSeconds, durationSeconds]);

  const handleSelectDuration = (secs: number) => {
    setIsRunning(false);
    rewardGrantedRef.current = false;
    setDurationSeconds(secs);
    setRemainingSeconds(secs);
  };

  const handleReset = () => {
    setIsRunning(false);
    rewardGrantedRef.current = false;
    setRemainingSeconds(durationSeconds);
  };

  const handleToggleRun = () => {
    if (remainingSeconds === 0) {
      rewardGrantedRef.current = false;
      setRemainingSeconds(durationSeconds);
    }
    setIsRunning((prev) => !prev);
  };

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const progressPct = Math.round(((durationSeconds - remainingSeconds) / Math.max(1, durationSeconds)) * 100);

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-20">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-xs font-bold text-app-text hover:bg-white/10 transition-colors cursor-pointer"
        >
          <ArrowLeft size={15} /> Return to Library
        </button>

        <button
          type="button"
          onClick={() => setChimeEnabled((prev) => !prev)}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 text-xs font-semibold text-app-text-muted hover:text-app-text transition-colors cursor-pointer"
        >
          {chimeEnabled ? <Volume2 size={14} className="text-brand-primary" /> : <VolumeX size={14} />}
          {chimeEnabled ? 'Soft Chime On' : 'Muted'}
        </button>
      </div>

      <section className="rounded-3xl bg-gradient-to-br from-brand-sidebar/95 via-[#091c2b]/90 to-brand-depth/95 border border-white/10 p-6 sm:p-8 shadow-2xl space-y-7">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-brand-primary">
              <Wind size={15} /> Focused Dhikr Sanctuary
            </div>
            <h2 className="text-2xl font-black text-app-text tracking-tight">{title}</h2>
            <p className="text-sm text-app-text-muted">
              Steady your breathing, center your heart on remembrance, and tap the counter cleanly with each recitation.
            </p>
          </div>
          {completedSessions > 0 && (
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold shrink-0">
              <CheckCircle2 size={14} /> {completedSessions} completed
            </div>
          )}
        </div>

        {/* Duration Selector */}
        <div className="flex flex-wrap items-center gap-2">
          {DURATION_PRESETS.map((preset) => (
            <button
              key={preset.seconds}
              type="button"
              onClick={() => handleSelectDuration(preset.seconds)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                durationSeconds === preset.seconds
                  ? 'bg-brand-primary text-on-primary border-brand-primary'
                  : 'bg-white/5 border-white/10 text-app-text-muted hover:text-app-text'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Center Cadence & Timer Ring */}
        <div className="rounded-2xl bg-black/25 border border-white/10 p-6 sm:p-8 flex flex-col items-center text-center space-y-6">
          <p className="font-arabic text-3xl sm:text-4xl text-brand-primary leading-relaxed" dir="rtl">
            {selectedDhikr.arabic}
          </p>
          <div className="space-y-1">
            <p className="text-base font-bold text-app-text">{selectedDhikr.transliteration}</p>
            <p className="text-xs text-app-text-muted">{selectedDhikr.meaning}</p>
          </div>

          <div
            className={`w-44 h-44 rounded-full border-2 flex flex-col items-center justify-center transition-transform duration-1000 ${
              isRunning && breathPhase === 'Inhale'
                ? 'scale-105 border-brand-primary bg-brand-primary/10'
                : isRunning && breathPhase === 'Hold'
                ? 'scale-105 border-emerald-400 bg-emerald-500/10'
                : 'scale-100 border-white/20 bg-white/[0.03]'
            }`}
          >
            <span className="text-[11px] font-bold uppercase tracking-widest text-brand-primary">
              {remainingSeconds === 0 ? 'Complete' : isRunning ? breathPhase : 'Ready'}
            </span>
            <span className="text-3xl font-black text-app-text font-mono tabular-nums mt-1">
              {formatTime(remainingSeconds)}
            </span>
            <span className="text-[11px] text-app-text-muted mt-1 tabular-nums">{progressPct}%</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleToggleRun}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-primary text-on-primary text-xs font-bold uppercase tracking-wider hover:opacity-95 transition-opacity cursor-pointer"
            >
              {isRunning ? <Pause size={15} /> : <Play size={15} />}
              {remainingSeconds === 0 ? 'Restart' : isRunning ? 'Pause' : 'Begin Session'}
            </button>

            <button
              type="button"
              onClick={() => {
                setDhikrCount((c) => c + 1);
                if (addHasanat && (dhikrCount + 1) % 33 === 0) {
                  addHasanat(5);
                }
              }}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/10 border border-white/15 text-app-text text-xs font-bold hover:bg-white/15 transition-colors cursor-pointer tabular-nums"
            >
              <Sparkles size={14} className="text-brand-primary" /> Tap Dhikr ({dhikrCount})
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="p-3 rounded-xl bg-white/5 border border-white/10 text-app-text-muted hover:text-app-text transition-colors cursor-pointer"
              title="Reset timer"
            >
              <RotateCcw size={15} />
            </button>
          </div>
        </div>

        {/* Phrase Selector */}
        <div className="space-y-2.5">
          <p className="text-xs font-bold uppercase tracking-wider text-app-text-muted">Select Remembrance Phrase</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {DHIKR_CADENCES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedDhikrId(item.id)}
                className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  selectedDhikrId === item.id
                    ? 'bg-brand-primary/15 border-brand-primary/50 text-app-text'
                    : 'bg-white/[0.03] border-white/10 text-app-text-muted hover:bg-white/[0.06]'
                }`}
              >
                <p className="font-arabic text-lg text-brand-primary text-right" dir="rtl">
                  {item.arabic}
                </p>
                <p className="text-xs font-bold text-app-text mt-1">{item.transliteration}</p>
                <p className="text-[11px] text-app-text-muted line-clamp-1">{item.meaning}</p>
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

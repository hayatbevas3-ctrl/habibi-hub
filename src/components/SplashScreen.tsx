import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Volume2, VolumeX, ArrowRight, Sparkles, Moon } from 'lucide-react';
import habibiFocusSplashBg from '../assets/images/habibi_focus_splash_1786912886877.jpg';
import FirdawsLogo from './FirdawsLogo';

interface SplashScreenProps {
  onEnter?: () => void;
}

export default function SplashScreen({ onEnter }: SplashScreenProps) {
  const [currentScreen, setCurrentScreen] = useState<'aloha' | 'firdaws' | 'habibi'>('aloha');
  const [soundEnabled, setSoundEnabled] = useState(false);

  // Synthesized harmonic crystal chime (528Hz Solfeggio frequency)
  const playHarmonicChime = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const frequencies = [528, 660, 792, 1056, 1320];

      frequencies.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.08);

        gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + idx * 0.08 + 0.06);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + idx * 0.08 + 2.0);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.08);
        osc.stop(ctx.currentTime + idx * 0.08 + 2.2);
      });
    } catch {}
  };

  const completeSplash = useCallback(() => {
    if (onEnter) onEnter();
  }, [onEnter]);

  // Moderate, readable 3-beat brand sequence: Aloha (1.5s) -> Firdaws (1.5s) -> Habibi (1.7s)
  useEffect(() => {
    if (currentScreen === 'aloha') {
      const timer = setTimeout(() => setCurrentScreen('firdaws'), 1500);
      return () => clearTimeout(timer);
    }
    if (currentScreen === 'firdaws') {
      const timer = setTimeout(() => setCurrentScreen('habibi'), 1500);
      return () => clearTimeout(timer);
    }
    if (currentScreen === 'habibi') {
      const timer = setTimeout(completeSplash, 1700);
      return () => clearTimeout(timer);
    }
  }, [currentScreen, completeSplash]);

  const handleSoundToggle = () => {
    if (!soundEnabled) {
      playHarmonicChime();
    }
    setSoundEnabled((prev) => !prev);
  };

  return (
    <motion.div
      data-keep-dark="true"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      className="fixed inset-0 z-[9999] flex flex-col items-center justify-center overflow-hidden select-none"
    >
      {/* Top subtle floating controls (Sound & Skip) */}
      <div className="absolute top-6 right-6 z-50 flex items-center gap-3">
        <button
          onClick={handleSoundToggle}
          className={`btn-3d w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer shadow-md ${
            currentScreen === 'aloha'
              ? 'bg-[#0A3656]/10 text-[#0A3656] hover:bg-[#0A3656]/20 border border-[#0A3656]/20'
              : currentScreen === 'firdaws'
              ? 'bg-[#031F19]/90 text-[#F5D061] border border-emerald-700/40 hover:bg-[#031F19]'
              : 'bg-[#06121C]/90 text-[#F5D061] border border-white/15 hover:bg-white/10'
          }`}
          title={soundEnabled ? 'Mute Sound' : 'Play Harmonic Chime (528Hz)'}
        >
          {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
        </button>

        <button
          onClick={completeSplash}
          className={`btn-3d sheen-3d flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest transition-colors cursor-pointer shadow-md ${
            currentScreen === 'aloha'
              ? 'bg-[#0A3656] text-[#F5EDE0] hover:bg-[#06243A]'
              : currentScreen === 'firdaws'
              ? 'bg-gradient-to-r from-[#D4AF37] to-[#F5D061] text-[#031F19] hover:brightness-110'
              : 'bg-gradient-to-r from-[#C58F54] to-[#E2B789] text-[#06121C] hover:brightness-110'
          }`}
        >
          <span>Skip</span>
          <ArrowRight size={12} />
        </button>
      </div>

      <AnimatePresence mode="wait">
        {/* 1. ALOHA GROUP OF COMPANIES */}
        {currentScreen === 'aloha' && (
          <motion.div
            key="aloha"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.01 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
            className="absolute inset-0 bg-[#F5EDE0] flex flex-col items-center justify-center p-6 text-center overflow-hidden"
          >
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.7)_0%,rgba(245,237,224,0.9)_60%,rgba(235,224,208,1)_100%)] pointer-events-none" />
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-25">
              <div className="w-[460px] h-[460px] sm:w-[620px] sm:h-[620px] rounded-full border border-[#C58F54]/30 border-dashed" />
              <div className="absolute w-[340px] h-[340px] sm:w-[460px] sm:h-[460px] rounded-full border border-[#0A3656]/15" />
            </div>

            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className="relative z-10 flex flex-col sm:flex-row items-center justify-center gap-6 sm:gap-8 max-w-xl mx-auto"
            >
              <div className="w-32 h-24 sm:w-40 sm:h-30 shrink-0">
                <svg viewBox="0 0 200 160" className="w-full h-full" fill="none">
                  <path
                    d="M 95 32 C 120 16, 150 14, 180 26 C 150 32, 125 42, 100 59 C 80 46, 87 36, 95 32 Z"
                    fill="#C58F54"
                  />
                  <path
                    d="M 70 56 C 100 36, 140 34, 185 54 C 150 64, 110 74, 75 89 C 60 76, 65 62, 70 56 Z"
                    fill="#B8824A"
                  />
                  <path
                    d="M 27 92 C 55 72, 100 72, 145 96 C 170 110, 180 110, 180 110 C 145 122, 100 120, 60 102 C 43 94, 30 92, 27 92 Z"
                    fill="#0A3656"
                  />
                  <path
                    d="M 5 122 C 40 98, 90 100, 135 130 C 165 148, 180 146, 180 146 C 140 162, 85 156, 40 132 C 20 122, 10 122, 5 122 Z"
                    fill="#062A45"
                  />
                </svg>
              </div>

              <div className="text-center sm:text-left flex flex-col justify-center">
                <h1 className="text-5xl sm:text-7xl font-black tracking-[0.06em] text-[#0A3656] font-sans leading-none">
                  ALOHA
                </h1>
                <p className="text-lg sm:text-2xl font-medium text-[#0A3656] tracking-normal mt-2.5">
                  Group of Companies
                </p>
                <p className="text-[10px] font-bold tracking-[0.25em] text-[#C58F54] uppercase mt-2">
                  Precision • Innovation • Excellence
                </p>
              </div>
            </motion.div>
          </motion.div>
        )}

        {/* 2. FIRDAWS CHARITY ORGANIZATION */}
        {currentScreen === 'firdaws' && (
          <motion.div
            key="firdaws"
            data-keep-dark="true"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.01 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
            className="absolute inset-0 bg-[#031F19] flex flex-col items-center justify-center p-6 text-center overflow-hidden"
          >
            <div className="absolute inset-0 bg-gradient-to-t from-[#02130F] via-[#031F19] to-[#042A22]" />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(16,185,129,0.2)_0%,rgba(212,175,55,0.08)_45%,transparent_75%)] pointer-events-none" />

            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className="relative z-10 flex flex-col items-center space-y-5 max-w-md mx-auto"
            >
              <div className="w-28 h-28 sm:w-36 sm:h-36 flex items-center justify-center">
                <FirdawsLogo variant="icon" size="xl" />
              </div>
              <div className="space-y-2">
                <h2 className="text-4xl sm:text-5xl font-black tracking-[0.08em] text-sky-200 font-sans">
                  FIRDAWS
                </h2>
                <p className="text-xs sm:text-sm font-black tracking-[0.25em] text-[#F5D061] uppercase">
                  Charity Organization
                </p>
                <p className="text-sm sm:text-base font-serif italic text-emerald-300/90 pt-1">
                  "Empowering Lives, Shaping Futures"
                </p>
              </div>
            </motion.div>
          </motion.div>
        )}

        {/* 3. HABIBI SANCTUARY */}
        {currentScreen === 'habibi' && (
          <motion.div
            key="habibi"
            data-keep-dark="true"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            className="absolute inset-0 bg-[#06121C] flex flex-col items-center justify-between p-6 sm:p-10 text-center overflow-hidden"
          >
            <div
              className="absolute inset-0 bg-cover bg-center bg-no-repeat opacity-65 md:opacity-75"
              style={{ backgroundImage: `url(${habibiFocusSplashBg})` }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#030910] via-[#06121C]/80 to-[#030910]/95" />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(226,183,137,0.22)_0%,rgba(16,185,129,0.08)_45%,transparent_75%)] pointer-events-none" />

            <div className="relative z-20 w-full flex items-center justify-center pt-2">
              <div className="inline-flex items-center gap-2 px-4 py-1.5 bg-[#C58F54]/15 border border-[#C58F54]/30 rounded-full shadow-lg">
                <Sparkles size={12} className="text-[#F5D061]" />
                <span className="text-[10px] font-mono font-black tracking-[0.28em] text-[#F5D061] uppercase">
                  Aloha × Firdaws Sanctuary
                </span>
              </div>
            </div>

            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className="relative z-20 flex flex-col items-center text-center px-4 my-auto max-w-lg space-y-6"
            >
              <div className="w-28 h-28 md:w-36 md:h-36 rounded-[2.8rem] bg-gradient-to-b from-[#FFE8A3] via-[#C58F54] to-[#0A2A3F] p-[2px] shadow-[0_0_36px_rgba(245,208,97,0.35)] relative overflow-hidden">
                <div className="w-full h-full bg-[#040D15]/95 rounded-[2.7rem] flex flex-col items-center justify-center relative overflow-hidden p-2">
                  <div className="relative flex items-center justify-center">
                    <Moon size={56} className="text-[#F5D061] fill-[#F5D061]/25 transform -rotate-12" />
                    <Sparkles size={24} className="text-sky-200 absolute -top-1 -right-1" />
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <h1 className="text-5xl md:text-7xl font-serif font-black text-transparent bg-clip-text bg-gradient-to-b from-sky-200 via-[#F5D061] to-[#C58F54] tracking-tight">
                  habibi
                </h1>
                <p className="text-xs md:text-sm text-slate-300 max-w-sm mx-auto leading-relaxed font-medium">
                  Your Heart’s Digital Spiritual Haven — Inspiring Peace, Precision Worship & Humanitarian Purpose.
                </p>
              </div>
            </motion.div>

            <footer className="relative z-20 w-full max-w-md mx-auto text-center pb-4">
              <div className="flex flex-col items-center justify-center gap-1.5">
                <span className="text-[#F5D061] font-serif text-lg md:text-xl tracking-wide">
                  بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
                </span>
                <div className="flex items-center justify-center gap-2 text-[8px] font-mono font-bold tracking-[0.25em] uppercase text-slate-400">
                  <span className="text-[#E2B789]">Aloha</span>
                  <span className="text-[#C58F54]">•</span>
                  <span className="text-[#10B981]">Firdaws</span>
                  <span className="text-[#C58F54]">•</span>
                  <span>Habibi Sanctuary</span>
                </div>
              </div>
            </footer>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

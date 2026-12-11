import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  RotateCcw,
  Volume2,
  VolumeX,
  Mic,
  MicOff,
  ChevronRight,
  Vibrate,
  Target,
  Sparkles,
} from 'lucide-react';
import {
  VoiceTasbihService,
  RecognizedSupplication,
  VoiceRecognitionLanguage,
} from '../services/voiceTasbihService.ts';

export type BeadTheme =
  | 'onyx'
  | 'pearl'
  | 'amber'
  | 'sandalwood'
  | 'walnut'
  | 'tigereye'
  | 'ruby';

interface InteractiveTasbihBeadsProps {
  count: number;
  target: number;
  onTargetChange?: (newTarget: number) => void;
  supplication?: Omit<RecognizedSupplication, 'count'> | null;
  onOpenDhikrPicker?: () => void;
  onIncrement: () => void;
  onReset?: () => void;
  isVoiceActive?: boolean;
  interimVoiceText?: string;
  onToggleVoice?: () => void;
  voiceLang?: VoiceRecognitionLanguage;
  onVoiceLangChange?: (lang: VoiceRecognitionLanguage) => void;
  className?: string;
  compact?: boolean;
}

interface BeadConfig {
  id: BeadTheme;
  name: string;
  gradient: string;
  markerGradient: string;
  shadowColor: string;
  sound: BeadTheme;
}

const BEAD_CONFIGS: BeadConfig[] = [
  {
    id: 'onyx',
    name: 'Onyx',
    gradient:
      'radial-gradient(circle at 32% 28%, #64748b 0%, #1e293b 28%, #090d16 68%, #000000 100%)',
    markerGradient:
      'radial-gradient(circle at 32% 28%, #fef08a 0%, #334155 38%, #020617 100%)',
    shadowColor: 'rgba(2, 6, 23, 0.42)',
    sound: 'onyx',
  },
  {
    id: 'pearl',
    name: 'Pearl',
    gradient:
      'radial-gradient(circle at 32% 26%, #ffffff 0%, #f1f5f9 26%, #cbd5e1 62%, #64748b 100%)',
    markerGradient:
      'radial-gradient(circle at 32% 26%, #ffffff 0%, #d1fae5 38%, #059669 100%)',
    shadowColor: 'rgba(15, 23, 42, 0.28)',
    sound: 'pearl',
  },
  {
    id: 'amber',
    name: 'Amber',
    gradient:
      'radial-gradient(circle at 32% 28%, #fef9c3 0%, #facc15 32%, #ca8a04 72%, #713f12 100%)',
    markerGradient:
      'radial-gradient(circle at 32% 28%, #ffffff 0%, #fde047 36%, #92400e 100%)',
    shadowColor: 'rgba(180, 83, 9, 0.35)',
    sound: 'amber',
  },
  {
    id: 'sandalwood',
    name: 'Sandalwood',
    gradient:
      'radial-gradient(circle at 32% 28%, #fef3c7 0%, #deb887 34%, #a67b5b 74%, #5c3d28 100%)',
    markerGradient:
      'radial-gradient(circle at 32% 28%, #fffbeb 0%, #d4a373 42%, #4a2c18 100%)',
    shadowColor: 'rgba(92, 61, 40, 0.35)',
    sound: 'sandalwood',
  },
  {
    id: 'walnut',
    name: 'Walnut',
    gradient:
      'radial-gradient(circle at 32% 28%, #d69e6e 0%, #8b5a2b 36%, #5c3317 74%, #2b1507 100%)',
    markerGradient:
      'radial-gradient(circle at 32% 28%, #fde68a 0%, #92400e 42%, #291306 100%)',
    shadowColor: 'rgba(43, 21, 7, 0.42)',
    sound: 'walnut',
  },
  {
    id: 'tigereye',
    name: "Tiger's Eye",
    gradient:
      'linear-gradient(135deg, #29170b 0%, #b45309 32%, #fbbf24 50%, #78350f 68%, #1c0f06 100%)',
    markerGradient:
      'linear-gradient(135deg, #fef08a 0%, #b45309 45%, #1c0f06 100%)',
    shadowColor: 'rgba(120, 53, 15, 0.4)',
    sound: 'tigereye',
  },
  {
    id: 'ruby',
    name: 'Ruby',
    gradient:
      'radial-gradient(circle at 32% 28%, #fecdd3 0%, #ef4444 30%, #b91c1c 68%, #450a0a 100%)',
    markerGradient:
      'radial-gradient(circle at 32% 28%, #ffe4e6 0%, #f43f5e 40%, #4c0519 100%)',
    shadowColor: 'rgba(127, 29, 29, 0.4)',
    sound: 'ruby',
  },
];

const BEAD_MAP: Record<BeadTheme, BeadConfig> = BEAD_CONFIGS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<BeadTheme, BeadConfig>
);

const LEGACY_THEME_MAP: Record<string, BeadTheme> = {
  emerald: 'pearl',
  wood: 'walnut',
  obsidian: 'onyx',
};

const TARGET_PRESETS = [33, 99, 100, 1000];

// Quadratic Bezier geometry along diagonal curved cord in percentage coordinates (0..100%)
// Rising gracefully from bottom-left to top-right matching the classic Misbaha string arc.
function evalCurvePoint(t: number): { xPct: number; yPct: number } {
  const p0 = { x: -4, y: 84 };
  const p1 = { x: 48, y: 38 };
  const p2 = { x: 104, y: 20 };
  const mt = 1 - t;
  return {
    xPct: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
    yPct: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
  };
}

// Resting bead positions along the cord with an open center gap (t = 0.36..0.64)
const LEFT_SLOTS = [0.06, 0.145, 0.23, 0.315];
const RIGHT_SLOTS = [0.685, 0.77, 0.855, 0.94];
const SLIDE_POINTS = [0.685, 0.59, 0.5, 0.41, 0.315].map(evalCurvePoint);

export default function InteractiveTasbihBeads({
  count,
  target,
  onTargetChange,
  supplication,
  onOpenDhikrPicker,
  onIncrement,
  onReset,
  isVoiceActive = false,
  interimVoiceText = '',
  onToggleVoice,
  voiceLang = 'en-US',
  onVoiceLangChange,
  className = '',
  compact = false,
}: InteractiveTasbihBeadsProps) {
  const [selectedTheme, setSelectedTheme] = useState<BeadTheme>(() => {
    try {
      const saved = localStorage.getItem('tasbih-bead-theme') || 'pearl';
      const normalized = LEGACY_THEME_MAP[saved] || saved;
      if (normalized in BEAD_MAP) return normalized as BeadTheme;
    } catch {}
    return 'pearl';
  });

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('tasbih-sound-enabled') !== 'false';
    } catch {
      return true;
    }
  });

  const [hapticEnabled, setHapticEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('tasbih-haptic-enabled') !== 'false';
    } catch {
      return true;
    }
  });

  const [showTargetMenu, setShowTargetMenu] = useState(false);

  const slidingBeadRef = useRef<HTMLDivElement | null>(null);
  const rightTrackRef = useRef<HTMLDivElement | null>(null);
  const leftTrackRef = useRef<HTMLDivElement | null>(null);
  const activeSlideAnimRef = useRef<Animation | null>(null);
  const activeRightAnimRef = useRef<Animation | null>(null);
  const activeLeftAnimRef = useRef<Animation | null>(null);
  const prevCountRef = useRef<number>(count);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const hapticEnabledRef = useRef<boolean>(hapticEnabled);
  const themeConfig = BEAD_MAP[selectedTheme] || BEAD_MAP.pearl;
  const themeConfigRef = useRef<BeadConfig>(themeConfig);

  soundEnabledRef.current = soundEnabled;
  hapticEnabledRef.current = hapticEnabled;
  themeConfigRef.current = themeConfig;

  const triggerBeadMotion = useCallback(() => {
    const beadEl = slidingBeadRef.current;
    if (beadEl && typeof beadEl.animate === 'function') {
      try {
        activeSlideAnimRef.current?.cancel();
        const start = SLIDE_POINTS[0];
        const keyframes = SLIDE_POINTS.map((pt, i) => {
          const dx = pt.xPct - start.xPct;
          const dy = pt.yPct - start.yPct;
          const scale = i === 2 ? 1.12 : 1;
          return {
            transform: `translate3d(${dx * 3.8}px, ${dy * 1.9}px, 0) scale(${scale})`,
            opacity: i === 4 ? 0.85 : 1,
          };
        });
        activeSlideAnimRef.current = beadEl.animate(keyframes, {
          duration: 105,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'none',
        });
      } catch {}
    }

    const rightEl = rightTrackRef.current;
    if (rightEl && typeof rightEl.animate === 'function') {
      try {
        activeRightAnimRef.current?.cancel();
        activeRightAnimRef.current = rightEl.animate(
          [
            { transform: 'translate3d(24px, -4px, 0)' },
            { transform: 'translate3d(0px, 0px, 0)' },
          ],
          { duration: 95, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      } catch {}
    }

    const leftEl = leftTrackRef.current;
    if (leftEl && typeof leftEl.animate === 'function') {
      try {
        activeLeftAnimRef.current?.cancel();
        activeLeftAnimRef.current = leftEl.animate(
          [
            { transform: 'translate3d(10px, -2px, 0)' },
            { transform: 'translate3d(0px, 0px, 0)' },
          ],
          { duration: 95, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      } catch {}
    }
  }, []);

  // Trigger bead slide even when Voice Counting increments `count` externally
  useEffect(() => {
    if (count > prevCountRef.current) {
      triggerBeadMotion();
    }
    prevCountRef.current = count;
  }, [count, triggerBeadMotion]);

  const handleThemeChange = (theme: BeadTheme) => {
    setSelectedTheme(theme);
    try {
      localStorage.setItem('tasbih-bead-theme', theme);
    } catch {}
    if (soundEnabledRef.current) {
      VoiceTasbihService.playBeadSound(BEAD_MAP[theme].sound);
    }
  };

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('tasbih-sound-enabled', String(next));
      } catch {}
      if (next) {
        VoiceTasbihService.playBeadSound(themeConfigRef.current.sound);
      }
      return next;
    });
  };

  const toggleHaptic = () => {
    setHapticEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('tasbih-haptic-enabled', String(next));
      } catch {}
      if (next && typeof navigator !== 'undefined' && navigator.vibrate) {
        try {
          navigator.vibrate(14);
        } catch {}
      }
      return next;
    });
  };

  const handleStageTap = useCallback(() => {
    setShowTargetMenu(false);
    onIncrement();
    triggerBeadMotion();

    if (soundEnabledRef.current) {
      VoiceTasbihService.playBeadSound(themeConfigRef.current.sound);
    }
    if (hapticEnabledRef.current && typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate(10);
      } catch {}
    }
  }, [onIncrement, triggerBeadMotion]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    handleStageTap();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      handleStageTap();
    }
  };

  const stopStageBubble = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const safeTarget = Math.max(1, target || 33);
  const completedLoops = Math.floor(count / safeTarget);
  const loopNumber = count > 0 && count % safeTarget === 0 ? completedLoops : completedLoops + 1;
  const displayCount = count === 0 ? 0 : count % safeTarget === 0 ? safeTarget : count % safeTarget;
  const progressPercent = Math.min(100, Math.round((displayCount / safeTarget) * 100));

  const beadSize = compact ? 30 : 36;
  const startSlidePt = SLIDE_POINTS[0];

  return (
    <div className={`w-full select-none ${className}`}>
      <div className="relative overflow-hidden rounded-3xl bg-white dark:bg-[#081926] border border-slate-200 dark:border-white/10 shadow-xl flex flex-col">
        {/* Top Phone-Style Header Bar */}
        <div
          onPointerDown={stopStageBubble}
          className="relative z-20 flex items-center justify-between px-4 sm:px-5 pt-4 pb-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-base font-black tracking-tight text-slate-900 dark:text-white">
              Tasbih
            </span>
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
              • Loop {loopNumber}
            </span>
          </div>

          <div className="flex items-center gap-1">
            {/* Voice Counting Quick Status / Toggle */}
            {onToggleVoice && (
              <button
                type="button"
                onClick={onToggleVoice}
                className={`min-h-[40px] min-w-[40px] px-2.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-bold transition-transform active:scale-95 cursor-pointer border ${
                  isVoiceActive
                    ? 'bg-emerald-600 text-white border-emerald-500 shadow-sm'
                    : 'bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/10'
                }`}
                title={isVoiceActive ? 'Pause voice counting' : 'Enable voice counting'}
              >
                {isVoiceActive ? <Mic size={15} /> : <MicOff size={15} />}
                <span className="hidden xs:inline">{isVoiceActive ? 'Voice On' : 'Voice'}</span>
              </button>
            )}

            {/* Sound Toggle */}
            <button
              type="button"
              onClick={toggleSound}
              className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 active:scale-95 cursor-pointer"
              title={soundEnabled ? 'Mute bead sound' : 'Unmute bead sound'}
            >
              {soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} className="text-slate-400" />}
            </button>

            {/* Haptic Toggle */}
            <button
              type="button"
              onClick={toggleHaptic}
              className={`min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-white/10 active:scale-95 cursor-pointer ${
                hapticEnabled
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-400'
              }`}
              title={hapticEnabled ? 'Disable tap vibration' : 'Enable tap vibration'}
            >
              <Vibrate size={18} />
            </button>

            {/* Cycle Target Selector Button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowTargetMenu((v) => !v)}
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 active:scale-95 cursor-pointer"
                title="Change cycle target"
              >
                <Target size={18} />
              </button>

              {showTargetMenu && (
                <div className="absolute right-0 top-11 z-30 w-36 rounded-2xl bg-white dark:bg-[#0d2233] border border-slate-200 dark:border-white/15 shadow-2xl p-1.5 flex flex-col gap-0.5">
                  {TARGET_PRESETS.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        onTargetChange?.(val);
                        setShowTargetMenu(false);
                      }}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between cursor-pointer ${
                        safeTarget === val
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10'
                      }`}
                    >
                      <span>{val} beads</span>
                      {safeTarget === val && <Sparkles size={12} />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Voice Language & Live Feedback Strip (compact, zero-pill bloat) */}
        {(isVoiceActive || onVoiceLangChange) && (
          <div
            onPointerDown={stopStageBubble}
            className="relative z-20 flex items-center justify-between gap-2 px-4 sm:px-5 pb-1 text-[11px]"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {isVoiceActive ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400 truncate">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                  {interimVoiceText ? (
                    <span className="truncate italic">"{interimVoiceText}"</span>
                  ) : (
                    <span>Listening constantly — recite your dhikr</span>
                  )}
                </span>
              ) : (
                <span className="text-slate-500 dark:text-slate-400 font-medium">
                  Tap anywhere or enable Voice Counting
                </span>
              )}
            </div>

            {onVoiceLangChange && (
              <div className="flex items-center rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 p-0.5 shrink-0">
                {(['en-US', 'ar-SA'] as VoiceRecognitionLanguage[]).map((langOption) => (
                  <button
                    key={langOption}
                    type="button"
                    onClick={() => onVoiceLangChange(langOption)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-black tracking-wider cursor-pointer ${
                      voiceLang === langOption
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {langOption === 'en-US' ? 'EN' : 'AR'}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Main Interactive Tap Stage (Zero-Freeze Instant Pointer Handling) */}
        <div
          role="button"
          tabIndex={0}
          aria-label={`Increment Tasbih count. Current count ${displayCount} of ${safeTarget}.`}
          onPointerDown={handlePointerDown}
          onKeyDown={handleKeyDown}
          className="relative flex flex-col items-center justify-between pt-2 pb-4 cursor-pointer touch-manipulation focus:outline-none active:bg-emerald-500/[0.02]"
          style={{ minHeight: compact ? 290 : 340 }}
        >
          {/* Loop & Numeric Counter Block (Matching Muslim Pro Layout) */}
          <div className="flex flex-col items-center text-center z-10 px-4">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tracking-wide mb-0.5">
              Loop {loopNumber}
            </span>

            <div className="text-6xl sm:text-7xl font-black tracking-tight tabular-nums leading-none text-emerald-700 dark:text-emerald-400 my-1">
              {displayCount}
            </div>

            <div
              onPointerDown={stopStageBubble}
              className="flex items-center justify-center gap-2 mt-1"
            >
              <button
                type="button"
                onClick={() => {
                  if (!onTargetChange) return;
                  const idx = TARGET_PRESETS.indexOf(safeTarget);
                  const next = TARGET_PRESETS[(idx + 1) % TARGET_PRESETS.length];
                  onTargetChange(next);
                }}
                className="text-sm font-bold text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 tabular-nums cursor-pointer px-1.5 py-0.5 rounded"
                title="Tap to cycle target (33 / 99 / 100 / 1000)"
              >
                / {safeTarget}
              </button>

              {onReset && (
                <button
                  type="button"
                  onClick={() => onReset()}
                  className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 active:scale-90 cursor-pointer"
                  title="Reset Tasbih count to 0"
                >
                  <RotateCcw size={15} />
                </button>
              )}

              {count > safeTarget && (
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                  • Total {count}
                </span>
              )}
            </div>
          </div>

          {/* Signature Curved Misbaha String & Glossy Sliding Beads */}
          <div className="relative w-full h-36 sm:h-40 my-1 overflow-hidden pointer-events-none">
            {/* Curved String SVG */}
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full"
            >
              <path
                d="M -4 84 Q 48 38 104 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="0.65"
                className="text-slate-400/75 dark:text-slate-500/70"
              />
            </svg>

            {/* Left Resting Bead Stack */}
            <div ref={leftTrackRef} className="absolute inset-0 will-change-transform">
              {LEFT_SLOTS.map((t, idx) => {
                const pt = evalCurvePoint(t);
                const isMarker = (count - (LEFT_SLOTS.length - idx)) % 11 === 0 && count > 0;
                return (
                  <div
                    key={`l-${idx}`}
                    style={{
                      width: beadSize,
                      height: beadSize,
                      left: `${pt.xPct}%`,
                      top: `${pt.yPct}%`,
                      marginLeft: -beadSize / 2,
                      marginTop: -beadSize / 2,
                      background: isMarker ? themeConfig.markerGradient : themeConfig.gradient,
                      boxShadow: `0 6px 12px -3px ${themeConfig.shadowColor}, inset 0 -3px 6px rgba(0,0,0,0.22)`,
                    }}
                    className="absolute rounded-full"
                  >
                    <span className="absolute top-[16%] left-[20%] w-[26%] h-[22%] rounded-full bg-white/75 blur-[0.5px]" />
                  </div>
                );
              })}
            </div>

            {/* Right Waiting Bead Stack */}
            <div ref={rightTrackRef} className="absolute inset-0 will-change-transform">
              {RIGHT_SLOTS.map((t, idx) => {
                const pt = evalCurvePoint(t);
                const isMarker = (count + idx + 1) % 11 === 0;
                return (
                  <div
                    key={`r-${idx}`}
                    style={{
                      width: beadSize,
                      height: beadSize,
                      left: `${pt.xPct}%`,
                      top: `${pt.yPct}%`,
                      marginLeft: -beadSize / 2,
                      marginTop: -beadSize / 2,
                      background: isMarker ? themeConfig.markerGradient : themeConfig.gradient,
                      boxShadow: `0 6px 12px -3px ${themeConfig.shadowColor}, inset 0 -3px 6px rgba(0,0,0,0.22)`,
                    }}
                    className="absolute rounded-full"
                  >
                    <span className="absolute top-[16%] left-[20%] w-[26%] h-[22%] rounded-full bg-white/75 blur-[0.5px]" />
                  </div>
                );
              })}
            </div>

            {/* Active Sliding Bead (GPU Web Animations API — zero freeze at 20+ taps/sec) */}
            <div
              ref={slidingBeadRef}
              style={{
                width: beadSize,
                height: beadSize,
                left: `${startSlidePt.xPct}%`,
                top: `${startSlidePt.yPct}%`,
                marginLeft: -beadSize / 2,
                marginTop: -beadSize / 2,
                background: count % 11 === 0 && count > 0 ? themeConfig.markerGradient : themeConfig.gradient,
                boxShadow: `0 8px 16px -3px ${themeConfig.shadowColor}, inset 0 -3px 6px rgba(0,0,0,0.25)`,
              }}
              className="absolute rounded-full will-change-transform"
            >
              <span className="absolute top-[16%] left-[20%] w-[28%] h-[24%] rounded-full bg-white/80 blur-[0.5px]" />
            </div>
          </div>

          {/* Center Helper Caption & Slim Cycle Progress Bar */}
          <div className="flex flex-col items-center gap-2.5 w-full max-w-xs px-4">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {count === 0 ? 'Tap anywhere to begin' : 'Tap anywhere to continue'}
            </span>
            <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
              <div
                className="h-full bg-emerald-600 dark:bg-emerald-400 transition-[width] duration-100 ease-out rounded-full"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        </div>

        {/* Bottom Dhikr Bar + 7 Glossy Bead Material Swatches (Matching Reference Image) */}
        <div
          onPointerDown={stopStageBubble}
          className="relative z-20 border-t border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-black/25 px-4 sm:px-5 pt-3.5 pb-4 space-y-3.5"
        >
          {/* Active Dhikr Summary + View All */}
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  Dhikr
                </span>
                {supplication && (
                  <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    • {supplication.name}
                  </span>
                )}
              </div>
              {supplication && (
                <p className="text-sm font-arabic text-emerald-700 dark:text-amber-200 font-bold truncate mt-0.5">
                  {supplication.arabic}
                </p>
              )}
            </div>

            {onOpenDhikrPicker && (
              <button
                type="button"
                onClick={onOpenDhikrPicker}
                className="shrink-0 min-h-[36px] px-2.5 rounded-xl flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-white/5 cursor-pointer"
              >
                <span>View All</span>
                <ChevronRight size={14} />
              </button>
            )}
          </div>

          {/* 7 Glossy Spherical Bead Swatches */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            {BEAD_CONFIGS.map((bead) => {
              const isSelected = selectedTheme === bead.id;
              return (
                <button
                  key={bead.id}
                  type="button"
                  onClick={() => handleThemeChange(bead.id)}
                  title={bead.name}
                  aria-label={`Select ${bead.name} beads`}
                  className={`relative w-9 h-9 sm:w-10 sm:h-10 rounded-full transition-transform duration-100 cursor-pointer active:scale-90 flex items-center justify-center ${
                    isSelected
                      ? 'ring-2 ring-emerald-600 dark:ring-emerald-400 ring-offset-2 ring-offset-white dark:ring-offset-[#081926] scale-110'
                      : 'hover:scale-105 opacity-90 hover:opacity-100'
                  }`}
                  style={{
                    background: bead.gradient,
                    boxShadow: `0 4px 10px -2px ${bead.shadowColor}, inset 0 -2px 4px rgba(0,0,0,0.25)`,
                  }}
                >
                  <span className="absolute top-[16%] left-[20%] w-[28%] h-[22%] rounded-full bg-white/75 blur-[0.4px] pointer-events-none" />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

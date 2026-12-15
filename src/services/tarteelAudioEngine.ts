// Web Audio API Synthesizer for instant haptic & melodic recitation feedback
class TarteelAudioSynthesizer {
  private ctx: AudioContext | null = null;
  private lastCorrectAt = 0;

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  warmUp() {
    this.getContext();
  }

  playTone(type: 'correct' | 'mistake' | 'advance' | 'detected' | 'complete') {
    try {
      const ctx = this.getContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      if (type === 'correct') {
        const ms = performance.now();
        if (ms - this.lastCorrectAt < 70) return;
        this.lastCorrectAt = ms;
        // High harmonic gentle harp ping (523Hz -> 659Hz)
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, now); // D5
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.12); // A5
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.18);
      } else if (type === 'mistake') {
        // Soft warm marimba low double-tap (not harsh)
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(260, now);
        osc.frequency.exponentialRampToValueAtTime(220, now + 0.15);
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.2);
      } else if (type === 'advance') {
        // Ascending sacred chime (Ayah complete)
        [523.25, 659.25, 783.99].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + i * 0.08);
          gain.gain.setValueAtTime(0.12, now + i * 0.08);
          gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.3);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + i * 0.08);
          osc.stop(now + i * 0.08 + 0.35);
        });
      } else if (type === 'detected') {
        // Resonant bell for auto-lock
        [440, 554.37, 659.25, 880].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + i * 0.06);
          gain.gain.setValueAtTime(0.14, now + i * 0.06);
          gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.4);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + i * 0.06);
          osc.stop(now + i * 0.06 + 0.45);
        });
      } else if (type === 'complete') {
        // Celebration fan-fare
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + i * 0.09);
          gain.gain.setValueAtTime(0.16, now + i * 0.09);
          gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.5);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + i * 0.09);
          osc.stop(now + i * 0.09 + 0.55);
        });
      }
    } catch {}
  }
}

export const tarteelAudio = new TarteelAudioSynthesizer();

export interface ReciterProfile {
  id: string;
  name: string;
  arabicName: string;
  cdnId: string;
  cdnBitrate: number;
  everyAyahFolder: string;
  style: string;
  premium?: boolean;
}

export const RECITER_PROFILES: ReciterProfile[] = [
  { id: 'alafasy', name: 'Mishary Rashid Alafasy', arabicName: 'مشاري راشد العفاسي', cdnId: 'ar.alafasy', cdnBitrate: 128, everyAyahFolder: 'Alafasy_128kbps', style: 'Murattal' },
  { id: 'husary', name: 'Mahmoud Khalil Al-Husary', arabicName: 'محمود خليل الحصري', cdnId: 'ar.husary', cdnBitrate: 128, everyAyahFolder: 'Husary_128kbps', style: 'Master Tajweed' },
  { id: 'abdulbasit', name: 'Abdul Basit (Murattal)', arabicName: 'عبد الباسط عبد الصمد', cdnId: 'ar.abdulbasitmurattal', cdnBitrate: 192, everyAyahFolder: 'Abdul_Basit_Murattal_192kbps', style: 'Soulful Murattal' },
  { id: 'minshawi', name: 'Mohamed Siddiq Al-Minshawi', arabicName: 'محمد صديق المنشاوي', cdnId: 'ar.minshawi', cdnBitrate: 128, everyAyahFolder: 'Minshawy_Murattal_128kbps', style: 'Majestic & Deep' },
  { id: 'sudais', name: 'Abdur-Rahman As-Sudais', arabicName: 'عبد الرحمن السديس', cdnId: 'ar.abdurrahmaansudais', cdnBitrate: 192, everyAyahFolder: 'Abdurrahmaan_As-Sudais_192kbps', style: 'Haramain Pace', premium: true },
  { id: 'muaiqly', name: 'Maher Al-Muaiqly', arabicName: 'ماهر المعيقلي', cdnId: 'ar.mahermuaiqly', cdnBitrate: 128, everyAyahFolder: 'MaherAlMuaiqly128kbps', style: 'Serene & Clear', premium: true }
];

export function getReciterProfileAudioUrls(
  qariId: string,
  surahNumber: number,
  ayahInSurah: number,
  globalAyahNumber: number
): string[] {
  const profile = RECITER_PROFILES.find(r => r.id === qariId) || RECITER_PROFILES[0];
  const sPad = String(surahNumber).padStart(3, '0');
  const aPad = String(ayahInSurah).padStart(3, '0');
  const urls: string[] = [];

  if (profile.everyAyahFolder) {
    urls.push(`https://everyayah.com/data/${profile.everyAyahFolder}/${sPad}${aPad}.mp3`);
  }
  if (profile.cdnId && globalAyahNumber > 0) {
    urls.push(`https://cdn.islamic.network/quran/audio/${profile.cdnBitrate || 128}/${profile.cdnId}/${globalAyahNumber}.mp3`);
  }
  return Array.from(new Set(urls));
}

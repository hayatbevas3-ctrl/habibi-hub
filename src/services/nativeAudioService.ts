/**
 * Native & Hybrid Audio Bridge for Android APK / AAB (Capacitor WebView) & Mobile Browsers
 * Ensures all non-Quran audio (Adhan, Duas, Hadiths, 99 Names, Baby Names, Notifications, Soundscapes)
 * plays reliably even where Android SystemWebView blocks SpeechSynthesis or cross-origin MediaElementAudioSource.
 */

interface AndroidAudioBridgeInterface {
  isAvailable?: () => boolean;
  isSpeakReady?: () => boolean;
  isSpeaking?: () => boolean;
  hasMicPermission?: () => boolean;
  requestMicPermission?: () => void;
  hasLocationPermission?: () => boolean;
  requestLocationPermission?: () => void;
  isLocationEnabled?: () => boolean;
  openLocationSettings?: () => void;
  getCurrentLocationNative?: (requestId: string) => void;
  startCompass?: () => boolean;
  stopCompass?: () => void;
  openExternalUrl?: (url: string) => boolean;
  consumePendingDeepLink?: () => string | null;
  setNativeWindowBackground?: (hexColor: string) => void;
  hasGoogleSignIn?: () => boolean;
  getAppSigningSha1?: () => string;
  getAppSigningSha256?: () => string;
  signInWithGoogleNative?: (serverClientId: string) => boolean;
  signOutGoogleNative?: (serverClientId: string) => void;
  speak: (text: string, lang: string, rate: number, sessionId: string) => boolean;
  stopSpeak: () => void;
  playUrl: (url: string, volume: number, loop: boolean, sessionId: string) => void;
  setUrlVolume?: (volume: number) => void;
  stopUrl: () => void;
  playNotificationSound: () => void;
  scheduleNativeAlarms?: (alarmsJson: string) => void;
  cancelNativeAlarmsByPrefix?: (prefix: string) => void;
  showImmediateNotification?: (
    title: string,
    body: string,
    channelId: string,
    actionUrl: string,
    notifId: number
  ) => boolean;
  registerBackgroundPushSync?: (backendUrl: string, deviceToken: string, initialSeq: number) => boolean;
  clearBackgroundPushSync?: () => boolean;
  isIgnoringBatteryOptimizations?: () => boolean;
  requestIgnoreBatteryOptimizations?: () => boolean;
}

export interface AndroidLocationResult {
  success: boolean;
  requestId?: string;
  lat?: number;
  lng?: number;
  accuracy?: number;
  provider?: string;
  code?: string;
  message?: string;
}

export interface AndroidGoogleSignInResult {
  success: boolean;
  idToken?: string;
  email?: string;
  displayName?: string;
  photoUrl?: string;
  cancelled?: boolean;
  errorCode?: number;
  message?: string;
  sha1?: string;
  sha256?: string;
  packageName?: string;
}

const ttsEndCallbacks = new Map<string, () => void>();
const ttsWatchdogs = new Map<string, any>();
const audioEndCallbacks = new Map<string, () => void>();
const audioErrorCallbacks = new Map<string, () => void>();
const audioPrepareWatchdogs = new Map<string, any>();
const micPermissionWaiters = new Set<(granted: boolean) => void>();
const locationPermissionWaiters = new Set<(granted: boolean) => void>();
const nativeLocationCallbacks = new Map<string, (res: AndroidLocationResult) => void>();
const compassListeners = new Set<(headingDeg: number) => void>();
const deepLinkListeners = new Set<(url: string) => void>();
const googleSignInWaiters = new Set<(res: AndroidGoogleSignInResult) => void>();
const appResumeListeners = new Set<() => void>();

let sharedAudioCtx: AudioContext | null = null;
let sessionSeq = 0;

function clearTtsWatchdog(sessionId: string) {
  const timer = ttsWatchdogs.get(sessionId);
  if (timer) {
    clearInterval(timer);
    ttsWatchdogs.delete(sessionId);
  }
}

function clearAudioPrepareWatchdog(sessionId: string) {
  const t = audioPrepareWatchdogs.get(sessionId);
  if (t) {
    clearTimeout(t);
    audioPrepareWatchdogs.delete(sessionId);
  }
}

if (typeof window !== 'undefined') {
  (window as any).__onAndroidTtsEnd = (sessionId: string) => {
    clearTtsWatchdog(sessionId);
    const cb = ttsEndCallbacks.get(sessionId);
    if (cb) {
      ttsEndCallbacks.delete(sessionId);
      cb();
    }
  };

  (window as any).__onAndroidAudioPrepared = (sessionId: string) => {
    clearAudioPrepareWatchdog(sessionId);
  };

  (window as any).__onAndroidAudioEnd = (sessionId: string) => {
    clearAudioPrepareWatchdog(sessionId);
    const cb = audioEndCallbacks.get(sessionId);
    audioEndCallbacks.delete(sessionId);
    audioErrorCallbacks.delete(sessionId);
    if (cb) cb();
  };

  (window as any).__onAndroidAudioError = (sessionId: string) => {
    clearAudioPrepareWatchdog(sessionId);
    const cb = audioErrorCallbacks.get(sessionId);
    audioEndCallbacks.delete(sessionId);
    audioErrorCallbacks.delete(sessionId);
    if (cb) cb();
  };

  (window as any).__onAndroidMicPermission = (status: string) => {
    const granted = status === 'granted';
    micPermissionWaiters.forEach((resolve) => {
      try { resolve(granted); } catch {}
    });
    micPermissionWaiters.clear();
  };

  (window as any).__onAndroidLocationPermission = (status: string) => {
    const granted = status === 'granted';
    locationPermissionWaiters.forEach((resolve) => {
      try { resolve(granted); } catch {}
    });
    locationPermissionWaiters.clear();
  };

  (window as any).__onAndroidLocationResult = (payloadJson: string) => {
    let parsed: AndroidLocationResult = { success: false, message: 'Location unavailable' };
    try {
      const obj = typeof payloadJson === 'string' ? JSON.parse(payloadJson) : payloadJson;
      if (obj && typeof obj === 'object') {
        parsed = obj as AndroidLocationResult;
      }
    } catch {}
    if (parsed.requestId && nativeLocationCallbacks.has(parsed.requestId)) {
      const cb = nativeLocationCallbacks.get(parsed.requestId)!;
      nativeLocationCallbacks.delete(parsed.requestId);
      try { cb(parsed); } catch {}
      return;
    }
    nativeLocationCallbacks.forEach((cb, key) => {
      nativeLocationCallbacks.delete(key);
      try { cb(parsed); } catch {}
    });
  };

  (window as any).__onAndroidCompassHeading = (degRaw: string | number) => {
    const deg = typeof degRaw === 'number' ? degRaw : parseFloat(String(degRaw));
    if (!Number.isFinite(deg)) return;
    compassListeners.forEach((fn) => {
      try { fn(((deg % 360) + 360) % 360); } catch {}
    });
  };

  (window as any).__onNativeDeepLink = (url: string) => {
    if (!url) return;
    deepLinkListeners.forEach((fn) => {
      try {
        fn(url);
      } catch (e) {
        console.warn('Deep link listener error:', e);
      }
    });
  };

  (window as any).__onAndroidGoogleSignIn = (payloadJson: string) => {
    let parsed: AndroidGoogleSignInResult = { success: false, message: 'Unknown Google Sign-In response.' };
    try {
      const obj = typeof payloadJson === 'string' ? JSON.parse(payloadJson) : payloadJson;
      if (obj && typeof obj === 'object') {
        parsed = obj as AndroidGoogleSignInResult;
      }
    } catch {}
    googleSignInWaiters.forEach((resolve) => {
      try { resolve(parsed); } catch {}
    });
    googleSignInWaiters.clear();
  };

  (window as any).__onAndroidAppResume = () => {
    appResumeListeners.forEach((fn) => {
      try { fn(); } catch {}
    });
  };
}

export class NativeAudioBridge {
  static getAndroidBridge(): AndroidAudioBridgeInterface | null {
    if (typeof window === 'undefined') return null;
    const bridge = (window as any).AndroidAudioBridge;
    if (bridge && typeof bridge.speak === 'function') {
      return bridge as AndroidAudioBridgeInterface;
    }
    return null;
  }

  static isAndroidNative(): boolean {
    return this.getAndroidBridge() !== null;
  }

  static isCapacitorEnvironment(): boolean {
    if (typeof window === 'undefined') return false;
    return (
      this.isAndroidNative() ||
      window.location.href.startsWith('capacitor://') ||
      Boolean((window as any).Capacitor?.isNativePlatform?.()) ||
      (window.location.hostname === 'localhost' && !window.location.port) ||
      (window.location.hostname === '127.0.0.1' && !window.location.port)
    );
  }

  static openExternalUrl(url: string): boolean {
    if (!url || (!url.startsWith('https://') && !url.startsWith('http://') && !url.startsWith('geo:'))) {
      return false;
    }
    const bridge = this.getAndroidBridge();
    if (bridge?.openExternalUrl) {
      try {
        return Boolean(bridge.openExternalUrl(url));
      } catch {
        return false;
      }
    }
    return false;
  }

  static hasLocationPermission(): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.hasLocationPermission) return true;
    try {
      return Boolean(bridge.hasLocationPermission());
    } catch {
      return true;
    }
  }

  static isLocationServiceEnabled(): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.isLocationEnabled) return true;
    try {
      return Boolean(bridge.isLocationEnabled());
    } catch {
      return true;
    }
  }

  static openLocationSettings(): void {
    const bridge = this.getAndroidBridge();
    try {
      bridge?.openLocationSettings?.();
    } catch {}
  }

  static async requestLocationPermission(): Promise<boolean> {
    const bridge = this.getAndroidBridge();
    if (!bridge?.requestLocationPermission) return true;
    if (bridge.hasLocationPermission && bridge.hasLocationPermission()) return true;
    return new Promise<boolean>((resolve) => {
      const done = (granted: boolean) => {
        clearTimeout(timer);
        locationPermissionWaiters.delete(done);
        resolve(granted);
      };
      const timer = setTimeout(() => done(this.hasLocationPermission()), 20000);
      locationPermissionWaiters.add(done);
      try {
        bridge.requestLocationPermission?.();
      } catch {
        done(false);
      }
    });
  }

  static async getNativeLocation(timeoutMs: number = 9500): Promise<AndroidLocationResult> {
    const bridge = this.getAndroidBridge();
    if (!bridge?.getCurrentLocationNative) {
      return { success: false, code: 'UNAVAILABLE', message: 'Native location bridge unavailable.' };
    }
    const reqId = `loc_${++sessionSeq}_${Date.now()}`;
    return new Promise<AndroidLocationResult>((resolve) => {
      const done = (res: AndroidLocationResult) => {
        clearTimeout(timer);
        nativeLocationCallbacks.delete(reqId);
        resolve(res);
      };
      const timer = setTimeout(
        () => done({ success: false, requestId: reqId, code: 'TIMEOUT', message: 'Native location timed out.' }),
        timeoutMs
      );
      nativeLocationCallbacks.set(reqId, done);
      try {
        bridge.getCurrentLocationNative?.(reqId);
      } catch {
        done({ success: false, requestId: reqId, code: 'ERROR', message: 'Failed to invoke native location.' });
      }
    });
  }

  static startNativeCompass(listener: (headingDeg: number) => void): () => void {
    compassListeners.add(listener);
    const bridge = this.getAndroidBridge();
    if (bridge?.startCompass) {
      try {
        bridge.startCompass();
      } catch {}
    }
    return () => {
      compassListeners.delete(listener);
      if (compassListeners.size === 0 && bridge?.stopCompass) {
        try {
          bridge.stopCompass();
        } catch {}
      }
    };
  }

  static onDeepLink(listener: (url: string) => void): () => void {
    deepLinkListeners.add(listener);
    const bridge = this.getAndroidBridge();
    if (bridge?.consumePendingDeepLink) {
      try {
        const pending = bridge.consumePendingDeepLink();
        if (pending && pending.startsWith('sanctuary://')) {
          setTimeout(() => listener(pending), 0);
        }
      } catch {}
    }
    return () => {
      deepLinkListeners.delete(listener);
    };
  }

  static hasGoogleSignIn(): boolean {
    const bridge = this.getAndroidBridge();
    return Boolean(bridge && typeof bridge.signInWithGoogleNative === 'function');
  }

  static getAppSigningSha1(): string {
    const bridge = this.getAndroidBridge();
    if (bridge?.getAppSigningSha1) {
      try {
        return String(bridge.getAppSigningSha1() || '').trim();
      } catch {}
    }
    return '';
  }

  static getAppSigningSha256(): string {
    const bridge = this.getAndroidBridge();
    if (bridge?.getAppSigningSha256) {
      try {
        return String(bridge.getAppSigningSha256() || '').trim();
      } catch {}
    }
    return '';
  }

  static async signInWithGoogleNative(serverClientId: string): Promise<AndroidGoogleSignInResult> {
    const bridge = this.getAndroidBridge();
    if (!bridge?.signInWithGoogleNative) {
      return { success: false, message: 'Native Android Google Sign-In bridge is unavailable.' };
    }
    return new Promise((resolve) => {
      const done = (res: AndroidGoogleSignInResult) => {
        clearTimeout(timer);
        googleSignInWaiters.delete(done);
        resolve(res);
      };
      const timer = setTimeout(() => done({ success: false, cancelled: true, message: 'Google Sign-In timed out.' }), 120000);
      googleSignInWaiters.add(done);
      try {
        const launched = bridge.signInWithGoogleNative!(serverClientId);
        if (!launched) {
          done({ success: false, message: 'Could not launch Android Google Sign-In.' });
        }
      } catch (e: any) {
        done({ success: false, message: e?.message || 'Could not launch Android Google Sign-In.' });
      }
    });
  }

  static signOutGoogleNative(serverClientId: string): void {
    const bridge = this.getAndroidBridge();
    if (bridge?.signOutGoogleNative && serverClientId) {
      try {
        bridge.signOutGoogleNative(serverClientId);
      } catch {}
    }
  }

  static isSpeakReadyNative(): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge) return false;
    try {
      return bridge.isSpeakReady ? Boolean(bridge.isSpeakReady()) : true;
    } catch {
      return false;
    }
  }

  static isSpeakingNative(): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge) return false;
    try {
      return bridge.isSpeaking ? Boolean(bridge.isSpeaking()) : false;
    } catch {
      return false;
    }
  }

  static hasMicPermission(): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.hasMicPermission) return true;
    try {
      return Boolean(bridge.hasMicPermission());
    } catch {
      return true;
    }
  }

  static async requestMicPermission(): Promise<boolean> {
    const bridge = this.getAndroidBridge();
    if (!bridge?.requestMicPermission) return true;
    if (bridge.hasMicPermission && bridge.hasMicPermission()) return true;
    return new Promise<boolean>((resolve) => {
      const done = (granted: boolean) => {
        clearTimeout(timer);
        micPermissionWaiters.delete(done);
        resolve(granted);
      };
      const timer = setTimeout(() => done(this.hasMicPermission()), 15000);
      micPermissionWaiters.add(done);
      try {
        bridge.requestMicPermission?.();
      } catch {
        done(false);
      }
    });
  }

  static getSharedAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
        sharedAudioCtx = new AudioCtx();
      }
      if (sharedAudioCtx.state === 'suspended') {
        sharedAudioCtx.resume().catch(() => {});
      }
      return sharedAudioCtx;
    } catch {
      return null;
    }
  }

  /**
   * Speaks Arabic or English text using native Android TextToSpeech when running inside an APK/AAB.
   * Returns true if native TTS accepted the utterance.
   */
  static speakNative(
    text: string,
    lang: 'ar' | 'en',
    rate: number = 1.0,
    onDone?: () => void
  ): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge || !text.trim()) return false;

    const sessionId = `tts_${++sessionSeq}_${Date.now()}`;
    if (onDone) {
      ttsEndCallbacks.set(sessionId, onDone);
    }

    try {
      const started = bridge.speak(text, lang, rate, sessionId);
      if (!started) {
        ttsEndCallbacks.delete(sessionId);
        return false;
      }

      // Polling safety watchdog: NEVER interrupt while Android TTS reports active speaking
      const startedAt = Date.now();
      let seenSpeaking = false;
      const timer = setInterval(() => {
        if (!ttsEndCallbacks.has(sessionId)) {
          clearTtsWatchdog(sessionId);
          return;
        }
        const elapsed = Date.now() - startedAt;
        const currentlySpeaking = bridge.isSpeaking ? Boolean(bridge.isSpeaking()) : false;
        if (currentlySpeaking) {
          seenSpeaking = true;
        }
        const finishedQuietly = (seenSpeaking && !currentlySpeaking && elapsed > 1200) || (!currentlySpeaking && elapsed > 4500);
        const hardTimeout = elapsed > 90000;
        if (finishedQuietly || hardTimeout) {
          clearTtsWatchdog(sessionId);
          const pending = ttsEndCallbacks.get(sessionId);
          if (pending) {
            ttsEndCallbacks.delete(sessionId);
            pending();
          }
        }
      }, 650);
      ttsWatchdogs.set(sessionId, timer);

      return true;
    } catch {
      clearTtsWatchdog(sessionId);
      ttsEndCallbacks.delete(sessionId);
      return false;
    }
  }

  static stopNativeSpeak(): void {
    Array.from(ttsWatchdogs.keys()).forEach((id) => clearTtsWatchdog(id));
    ttsEndCallbacks.clear();
    const bridge = this.getAndroidBridge();
    if (bridge) {
      try {
        bridge.stopSpeak();
      } catch {}
    }
  }

  /**
   * Plays an audio URL through Android's native MediaPlayer inside APK/AAB bundles.
   * Bypasses WebView CORS / autoplay restrictions cleanly.
   */
  static playUrlNative(
    url: string,
    options?: {
      volume?: number;
      loop?: boolean;
      onEnd?: () => void;
      onError?: () => void;
    }
  ): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge || !url) return false;

    const sessionId = `aud_${++sessionSeq}_${Date.now()}`;
    if (options?.onEnd) audioEndCallbacks.set(sessionId, options.onEnd);
    if (options?.onError) audioErrorCallbacks.set(sessionId, options.onError);

    try {
      const prepareTimer = setTimeout(() => {
        if (audioErrorCallbacks.has(sessionId)) {
          const onErr = audioErrorCallbacks.get(sessionId);
          audioEndCallbacks.delete(sessionId);
          audioErrorCallbacks.delete(sessionId);
          audioPrepareWatchdogs.delete(sessionId);
          try { bridge.stopUrl(); } catch {}
          onErr?.();
        }
      }, 12000);
      audioPrepareWatchdogs.set(sessionId, prepareTimer);

      bridge.playUrl(
        url,
        Math.max(0, Math.min(1, options?.volume ?? 1.0)),
        Boolean(options?.loop),
        sessionId
      );
      return true;
    } catch {
      clearAudioPrepareWatchdog(sessionId);
      audioEndCallbacks.delete(sessionId);
      audioErrorCallbacks.delete(sessionId);
      return false;
    }
  }

  static setNativeUrlVolume(volume: number): void {
    const bridge = this.getAndroidBridge();
    if (bridge?.setUrlVolume) {
      try {
        bridge.setUrlVolume(Math.max(0, Math.min(1, volume)));
      } catch {}
    }
  }

  static stopUrlNative(): void {
    Array.from(audioPrepareWatchdogs.keys()).forEach((id) => clearAudioPrepareWatchdog(id));
    audioEndCallbacks.clear();
    audioErrorCallbacks.clear();
    const bridge = this.getAndroidBridge();
    if (bridge) {
      try {
        bridge.stopUrl();
      } catch {}
    }
  }

  static scheduleNativeAlarms(
    alarms: Array<{
      key: string;
      requestCode?: number;
      triggerAtMs: number;
      title: string;
      body: string;
      channelId: string;
      actionUrl?: string;
      prayerName?: string;
      prayerTime?: string;
      isExactPrayerAdhan?: boolean;
      adhanUrl?: string;
    }>
  ): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.scheduleNativeAlarms || !Array.isArray(alarms) || alarms.length === 0) {
      return false;
    }
    try {
      bridge.scheduleNativeAlarms(JSON.stringify(alarms));
      return true;
    } catch {
      return false;
    }
  }

  static cancelNativeAlarmsByPrefix(prefix: string): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.cancelNativeAlarmsByPrefix || !prefix) return false;
    try {
      bridge.cancelNativeAlarmsByPrefix(prefix);
      return true;
    } catch {
      return false;
    }
  }

  static showImmediateNotificationNative(
    title: string,
    body: string,
    channelId: string,
    actionUrl: string = '/#/notifications',
    notifId?: number
  ): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.showImmediateNotification) return false;
    try {
      const id = notifId ?? Math.floor(10000 + Math.random() * 900000);
      return Boolean(bridge.showImmediateNotification(title, body, channelId, actionUrl, id));
    } catch {
      return false;
    }
  }

  static registerBackgroundPushSync(backendUrl: string, deviceToken: string, initialSeq: number): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.registerBackgroundPushSync || !backendUrl || !deviceToken) return false;
    try {
      return Boolean(bridge.registerBackgroundPushSync(backendUrl, deviceToken, Math.max(0, Math.floor(initialSeq || 0))));
    } catch {
      return false;
    }
  }

  static clearBackgroundPushSync(): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.clearBackgroundPushSync) return false;
    try {
      return Boolean(bridge.clearBackgroundPushSync());
    } catch {
      return false;
    }
  }

  static isIgnoringBatteryOptimizations(): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.isIgnoringBatteryOptimizations) return false;
    try {
      return Boolean(bridge.isIgnoringBatteryOptimizations());
    } catch {
      return false;
    }
  }

  static requestIgnoreBatteryOptimizations(): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.requestIgnoreBatteryOptimizations) return false;
    try {
      return Boolean(bridge.requestIgnoreBatteryOptimizations());
    } catch {
      return false;
    }
  }

  static setNativeWindowBackground(hexColor: string): void {
    const bridge = this.getAndroidBridge();
    if (!bridge?.setNativeWindowBackground || !hexColor) return;
    try {
      bridge.setNativeWindowBackground(hexColor);
    } catch {}
  }

  static onAppResume(listener: () => void): () => void {
    appResumeListeners.add(listener);
    return () => {
      appResumeListeners.delete(listener);
    };
  }

  /**
   * Crisp Web Audio chime that works 100% offline in browsers and Android WebView.
   */
  static playNotificationChime(volume: number = 0.25): void {
    const bridge = this.getAndroidBridge();
    const ctx = this.getSharedAudioContext();
    if (ctx) {
      try {
        const now = ctx.currentTime;
        const notes = [587.33, 880.0]; // D5 -> A5
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + idx * 0.11);
          gain.gain.setValueAtTime(0.001, now + idx * 0.11);
          gain.gain.linearRampToValueAtTime(volume, now + idx * 0.11 + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.28);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + idx * 0.11);
          osc.stop(now + idx * 0.11 + 0.3);
        });
        return;
      } catch {}
    }
    if (bridge) {
      try {
        bridge.playNotificationSound();
      } catch {}
    }
  }

  /**
   * Dignified Hijaz Maqam offline Adhan harmonic chime fallback when device is offline without cached MP3.
   */
  static playOfflineAdhanChime(volume: number = 0.5): void {
    const ctx = this.getSharedAudioContext();
    if (!ctx) {
      const bridge = this.getAndroidBridge();
      bridge?.playNotificationSound();
      return;
    }
    try {
      const now = ctx.currentTime;
      const hijazNotes = [
        { freq: 293.66, start: 0.0, dur: 0.7 },  // D4
        { freq: 311.13, start: 0.45, dur: 0.7 }, // Eb4
        { freq: 369.99, start: 0.9, dur: 0.8 },  // F#4
        { freq: 392.00, start: 1.4, dur: 0.9 },  // G4
        { freq: 440.00, start: 1.95, dur: 1.1 }, // A4
        { freq: 587.33, start: 2.6, dur: 1.4 }   // D5
      ];
      hijazNotes.forEach(({ freq, start, dur }) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + start);
        gain.gain.setValueAtTime(0.001, now + start);
        gain.gain.linearRampToValueAtTime(Math.min(0.45, volume * 0.35), now + start + 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + start);
        osc.stop(now + start + dur + 0.05);
      });
    } catch {}
  }

  /**
   * Tactile double-pulse error tone for wrong code / invalid passcode feedback (100% offline).
   */
  static playErrorSound(volume: number = 0.18): void {
    const ctx = this.getSharedAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const pulses = [
        { freq: 185, start: 0, dur: 0.075 },
        { freq: 135, start: 0.085, dur: 0.095 },
      ];
      pulses.forEach(({ freq, start, dur }) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + start);
        gain.gain.setValueAtTime(0.001, now + start);
        gain.gain.linearRampToValueAtTime(volume, now + start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + start);
        osc.stop(now + start + dur + 0.02);
      });
    } catch {}
  }
}

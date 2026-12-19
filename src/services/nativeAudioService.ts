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
  hasNativeSpeechRecognizer?: () => boolean;
  startNativeSpeech?: (lang: string) => boolean;
  stopNativeSpeech?: () => void;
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
  scheduleNativeAlarms?: (alarmsJson: string) => number | void;
  scheduleTestAlarm?: (title: string, body: string, channelId: string, delaySeconds: number) => boolean;
  ensureNotificationChannels?: () => void;
  getNotificationDiagnostics?: () => string;
  cancelNativeAlarmsByPrefix?: (prefix: string) => void;
  recordAppActivity?: () => void;
  showImmediateNotification?: (
    title: string,
    body: string,
    channelId: string,
    actionUrl: string,
    notifId: number
  ) => boolean;
  registerBackgroundPushSync?: (backendUrl: string, deviceToken: string, initialSeq: number) => boolean;
  clearBackgroundPushSync?: () => boolean;
  isLivePushServiceActive?: () => boolean;
  restartLivePushService?: () => boolean;
  openAppNotificationSettings?: () => boolean;
  isIgnoringBatteryOptimizations?: () => boolean;
  requestIgnoreBatteryOptimizations?: () => boolean;
  playMediaPlaylist?: (payloadJson: string) => boolean;
  playMediaSingle?: (
    url: string,
    title: string,
    subtitle: string,
    volume: number,
    loop: boolean,
    sessionId: string,
    route: string
  ) => boolean;
  mediaPlay?: () => void;
  mediaPause?: () => void;
  mediaTogglePlay?: () => void;
  mediaNext?: () => void;
  mediaPrev?: () => void;
  mediaSeekTo?: (positionMs: number) => void;
  mediaSetSpeed?: (speed: number) => void;
  mediaSetRepeatMode?: (repeatMode: string) => void;
  mediaSetAutoPlay?: (enabled: boolean) => void;
  mediaSetVolume?: (volume: number) => void;
  mediaStop?: () => void;
  getMediaStateJson?: () => string;
}

export interface NativeMediaState {
  event?: string;
  active: boolean;
  mode?: 'quran' | 'single' | string;
  sessionId?: string;
  isPlaying: boolean;
  isLoading: boolean;
  currentIndex: number;
  currentTimeSec: number;
  durationSec: number;
  playbackRate: number;
  repeatMode?: 'none' | 'ayah' | 'surah' | string;
  autoPlayNext?: boolean;
  trackId?: string;
  number?: number;
  numberInSurah?: number;
  surahNumber?: number;
  title?: string;
  subtitle?: string;
  isFullSurahStream?: boolean;
}

export interface NativeMediaPlaylistTrack {
  id: string;
  number: number;
  numberInSurah: number;
  surahNumber: number;
  title: string;
  subtitle: string;
  route?: string;
  isFullSurahStream?: boolean;
  url: string;
  urls: string[];
}

export interface NativeReciterConfig {
  reciterId?: number;
  reciterName?: string;
  everyAyahFolder?: string;
  cdnSlug?: string;
  cdnBitrate?: number;
  fullSurahServer?: string;
  availableSurahs?: number[];
}

export interface NativeMediaPlaylistPayload {
  mode?: 'quran' | 'single';
  sessionId?: string;
  reciterName?: string;
  reciterConfig?: NativeReciterConfig;
  repeatMode?: 'none' | 'ayah' | 'surah';
  autoPlayNext?: boolean;
  playbackRate?: number;
  volume?: number;
  startIndex?: number;
  autoPlay?: boolean;
  tracks: NativeMediaPlaylistTrack[];
}

export interface BrowserMediaSessionOptions {
  title: string;
  artist?: string;
  album?: string;
  playbackState?: 'playing' | 'paused' | 'none';
  duration?: number;
  position?: number;
  playbackRate?: number;
  onPlay?: () => void;
  onPause?: () => void;
  onStop?: () => void;
  onPreviousTrack?: () => void;
  onNextTrack?: () => void;
  onSeekTo?: (timeSec: number) => void;
  onSeekBackward?: (offsetSec: number) => void;
  onSeekForward?: (offsetSec: number) => void;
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
const mediaStateListeners = new Set<(state: NativeMediaState) => void>();
let nativeSpeechHandlers: {
  onPartial?: (alts: string[]) => void;
  onFinal?: (alts: string[]) => void;
  onState?: (state: string) => void;
  onError?: (code: string) => void;
} | null = null;

function parseSpeechJsonArray(payloadJson: string): string[] {
  try {
    const parsed = typeof payloadJson === 'string' ? JSON.parse(payloadJson) : payloadJson;
    if (Array.isArray(parsed)) {
      return parsed.filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
    }
  } catch {}
  return [];
}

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

  (window as any).__onAndroidMediaState = (payloadJson: string) => {
    try {
      const parsed = typeof payloadJson === 'string' ? JSON.parse(payloadJson) : payloadJson;
      if (!parsed || typeof parsed !== 'object') return;
      const state = parsed as NativeMediaState;
      mediaStateListeners.forEach((fn) => {
        try { fn(state); } catch {}
      });
    } catch {}
  };

  (window as any).__onAndroidSpeechPartial = (payloadJson: string) => {
    const alts = parseSpeechJsonArray(payloadJson);
    if (alts.length > 0) nativeSpeechHandlers?.onPartial?.(alts);
  };

  (window as any).__onAndroidSpeechFinal = (payloadJson: string) => {
    const alts = parseSpeechJsonArray(payloadJson);
    nativeSpeechHandlers?.onFinal?.(alts);
  };

  (window as any).__onAndroidSpeechState = (state: string) => {
    nativeSpeechHandlers?.onState?.(String(state || ''));
  };

  (window as any).__onAndroidSpeechError = (code: string) => {
    nativeSpeechHandlers?.onError?.(String(code || 'error'));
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

  static hasNativeSpeechRecognizer(): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.hasNativeSpeechRecognizer) return false;
    try {
      return Boolean(bridge.hasNativeSpeechRecognizer());
    } catch {
      return false;
    }
  }

  static startNativeSpeech(
    lang: string,
    handlers: {
      onPartial?: (alts: string[]) => void;
      onFinal?: (alts: string[]) => void;
      onState?: (state: string) => void;
      onError?: (code: string) => void;
    }
  ): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.startNativeSpeech) return false;
    nativeSpeechHandlers = handlers;
    try {
      const ok = Boolean(bridge.startNativeSpeech(lang || 'ar-SA'));
      if (!ok) nativeSpeechHandlers = null;
      return ok;
    } catch {
      nativeSpeechHandlers = null;
      return false;
    }
  }

  static stopNativeSpeech(): void {
    nativeSpeechHandlers = null;
    const bridge = this.getAndroidBridge();
    if (bridge?.stopNativeSpeech) {
      try {
        bridge.stopNativeSpeech();
      } catch {}
    }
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

  static ensureNotificationChannels(): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.ensureNotificationChannels) return false;
    try {
      bridge.ensureNotificationChannels();
      return true;
    } catch {
      return false;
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
      skipGap?: boolean;
    }>
  ): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.scheduleNativeAlarms || !Array.isArray(alarms) || alarms.length === 0) {
      return false;
    }
    try {
      const result = bridge.scheduleNativeAlarms(JSON.stringify(alarms));
      // Older APK builds return void/undefined; newer builds return the count scheduled.
      if (typeof result === 'number') {
        return result > 0;
      }
      return true;
    } catch {
      return false;
    }
  }

  static scheduleTestAlarm(
    title: string,
    body: string,
    channelId: string = 'community_v4',
    delaySeconds: number = 5
  ): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.scheduleTestAlarm) return false;
    try {
      return Boolean(bridge.scheduleTestAlarm(title, body, channelId, delaySeconds));
    } catch {
      return false;
    }
  }

  static getNotificationDiagnostics(): {
    sdkInt: number;
    postNotifGranted: boolean;
    areNotificationsEnabled: boolean;
    exactAlarmsGranted: boolean;
    batteryIgnored: boolean;
    livePushRunning: boolean;
    pushConfigured: boolean;
    pushLastStatus?: string;
    pushLastError?: string;
    pushBackendUrl?: string;
    savedAlarmsCount: number;
    channels?: Record<string, { importance: number; hasSound: boolean; soundUri: string }>;
  } | null {
    const bridge = this.getAndroidBridge();
    if (!bridge?.getNotificationDiagnostics) return null;
    try {
      const raw = bridge.getNotificationDiagnostics();
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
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

  static recordAppActivity(): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.recordAppActivity) return false;
    try {
      bridge.recordAppActivity();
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

  static isLivePushServiceActive(): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.isLivePushServiceActive) return false;
    try {
      return Boolean(bridge.isLivePushServiceActive());
    } catch {
      return false;
    }
  }

  static restartLivePushService(): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.restartLivePushService) return false;
    try {
      return Boolean(bridge.restartLivePushService());
    } catch {
      return false;
    }
  }

  static openAppNotificationSettings(): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.openAppNotificationSettings) return false;
    try {
      return Boolean(bridge.openAppNotificationSettings());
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

  static hasBackgroundMediaService(): boolean {
    const bridge = this.getAndroidBridge();
    return Boolean(bridge && typeof bridge.playMediaPlaylist === 'function' && typeof bridge.playMediaSingle === 'function');
  }

  static onAndroidMediaState(listener: (state: NativeMediaState) => void): () => void {
    mediaStateListeners.add(listener);
    return () => {
      mediaStateListeners.delete(listener);
    };
  }

  static getNativeMediaState(): NativeMediaState | null {
    const bridge = this.getAndroidBridge();
    if (!bridge?.getMediaStateJson) return null;
    try {
      const raw = bridge.getMediaStateJson();
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as NativeMediaState) : null;
    } catch {
      return null;
    }
  }

  static playMediaPlaylistNative(payload: NativeMediaPlaylistPayload): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.playMediaPlaylist || !payload?.tracks?.length) return false;
    try {
      return Boolean(bridge.playMediaPlaylist(JSON.stringify(payload)));
    } catch {
      return false;
    }
  }

  static playMediaSingleNative(options: {
    url: string;
    title: string;
    subtitle?: string;
    volume?: number;
    loop?: boolean;
    sessionId?: string;
    route?: string;
  }): boolean {
    const bridge = this.getAndroidBridge();
    if (!bridge?.playMediaSingle || !options.url || options.url.startsWith('blob:')) return false;
    try {
      return Boolean(
        bridge.playMediaSingle(
          options.url,
          options.title || 'Habibi Sanctuary Audio',
          options.subtitle || 'Muslim Habibi',
          Math.max(0, Math.min(1, options.volume ?? 1.0)),
          Boolean(options.loop),
          options.sessionId || 'single',
          options.route || '/#/'
        )
      );
    } catch {
      return false;
    }
  }

  static mediaPlay(): void {
    try { this.getAndroidBridge()?.mediaPlay?.(); } catch {}
  }

  static mediaPause(): void {
    try { this.getAndroidBridge()?.mediaPause?.(); } catch {}
  }

  static mediaTogglePlay(): void {
    try { this.getAndroidBridge()?.mediaTogglePlay?.(); } catch {}
  }

  static mediaNext(): void {
    try { this.getAndroidBridge()?.mediaNext?.(); } catch {}
  }

  static mediaPrev(): void {
    try { this.getAndroidBridge()?.mediaPrev?.(); } catch {}
  }

  static mediaSeekTo(positionMs: number): void {
    try { this.getAndroidBridge()?.mediaSeekTo?.(Math.max(0, Math.round(positionMs))); } catch {}
  }

  static mediaSetSpeed(speed: number): void {
    try { this.getAndroidBridge()?.mediaSetSpeed?.(Math.max(0.5, Math.min(2.0, speed))); } catch {}
  }

  static mediaSetRepeatMode(mode: 'none' | 'ayah' | 'surah'): void {
    try { this.getAndroidBridge()?.mediaSetRepeatMode?.(mode); } catch {}
  }

  static mediaSetAutoPlay(enabled: boolean): void {
    try { this.getAndroidBridge()?.mediaSetAutoPlay?.(Boolean(enabled)); } catch {}
  }

  static mediaSetVolume(volume: number): void {
    try { this.getAndroidBridge()?.mediaSetVolume?.(Math.max(0, Math.min(1, volume))); } catch {}
  }

  static mediaStop(): void {
    try { this.getAndroidBridge()?.mediaStop?.(); } catch {}
  }

  static setBrowserMediaSession(options: BrowserMediaSessionOptions): void {
    if (typeof window === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      const origin = window.location.origin && window.location.origin !== 'null' ? window.location.origin : '';
      const toAbsolute = (p: string) => {
        if (!origin) return p;
        try {
          return new URL(p, origin).href;
        } catch {
          return p;
        }
      };
      ms.metadata = new MediaMetadata({
        title: options.title,
        artist: options.artist || 'Muslim Habibi',
        album: options.album || 'Habibi Sanctuary',
        artwork: [
          { src: toAbsolute('/habibi-logo.png'), sizes: '512x512', type: 'image/png' },
          { src: toAbsolute('/logo.png'), sizes: '192x192', type: 'image/png' },
          { src: toAbsolute('/habibi-logo.svg'), sizes: '512x512', type: 'image/svg+xml' },
        ],
      });
    } catch {}

    try {
      ms.setActionHandler('play', options.onPlay ? () => options.onPlay?.() : null);
      ms.setActionHandler('pause', options.onPause ? () => options.onPause?.() : null);
      ms.setActionHandler('stop', options.onStop ? () => options.onStop?.() : null);
      ms.setActionHandler('previoustrack', options.onPreviousTrack ? () => options.onPreviousTrack?.() : null);
      ms.setActionHandler('nexttrack', options.onNextTrack ? () => options.onNextTrack?.() : null);
      ms.setActionHandler(
        'seekto',
        options.onSeekTo
          ? (details) => {
              if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
                options.onSeekTo?.(details.seekTime);
              }
            }
          : null
      );
      ms.setActionHandler(
        'seekbackward',
        options.onSeekBackward
          ? (details) => options.onSeekBackward?.(details.seekOffset || 5)
          : null
      );
      ms.setActionHandler(
        'seekforward',
        options.onSeekForward
          ? (details) => options.onSeekForward?.(details.seekOffset || 5)
          : null
      );
    } catch {}

    if (options.playbackState) {
      this.updateBrowserMediaPlaybackState(options.playbackState);
    }
    if (typeof options.duration === 'number' && Number.isFinite(options.duration) && options.duration > 0) {
      this.updateBrowserMediaPosition(options.position || 0, options.duration, options.playbackRate || 1);
    }
  }

  static updateBrowserMediaPlaybackState(state: 'playing' | 'paused' | 'none'): void {
    if (typeof window === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = state;
    } catch {}
  }

  static updateBrowserMediaPosition(positionSec: number, durationSec: number, playbackRate: number = 1): void {
    if (typeof window === 'undefined' || !('mediaSession' in navigator)) return;
    if (!('setPositionState' in navigator.mediaSession)) return;
    if (!Number.isFinite(durationSec) || durationSec <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: durationSec,
        playbackRate: Math.max(0.25, playbackRate || 1),
        position: Math.max(0, Math.min(durationSec, positionSec || 0)),
      });
    } catch {}
  }

  static clearBrowserMediaSession(): void {
    if (typeof window === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.playbackState = 'none';
      ms.metadata = null;
      const actions: MediaSessionAction[] = [
        'play',
        'pause',
        'stop',
        'previoustrack',
        'nexttrack',
        'seekto',
        'seekbackward',
        'seekforward',
      ];
      actions.forEach((a) => {
        try { ms.setActionHandler(a, null); } catch {}
      });
    } catch {}
  }

  /**
   * Loud, crisp dual-harmonic notification chime that works 100% offline in browsers and Android WebView.
   */
  static playNotificationChime(volume: number = 0.92): void {
    const bridge = this.getAndroidBridge();
    const clampedVol = Math.max(0.25, Math.min(1.0, volume));
    const ctx = this.getSharedAudioContext();
    if (ctx) {
      try {
        const now = ctx.currentTime;
        const notes = [
          { freq: 659.25, harmonic: 1318.5, start: 0.0, dur: 0.34 }, // E5
          { freq: 987.77, harmonic: 1975.5, start: 0.13, dur: 0.42 }, // B5
        ];
        notes.forEach(({ freq, harmonic, start, dur }) => {
          const oscMain = ctx.createOscillator();
          const oscOver = ctx.createOscillator();
          const gainMain = ctx.createGain();
          const gainOver = ctx.createGain();

          oscMain.type = 'triangle';
          oscMain.frequency.setValueAtTime(freq, now + start);
          gainMain.gain.setValueAtTime(0.001, now + start);
          gainMain.gain.linearRampToValueAtTime(clampedVol * 0.72, now + start + 0.015);
          gainMain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);

          oscOver.type = 'sine';
          oscOver.frequency.setValueAtTime(harmonic, now + start);
          gainOver.gain.setValueAtTime(0.001, now + start);
          gainOver.gain.linearRampToValueAtTime(clampedVol * 0.28, now + start + 0.012);
          gainOver.gain.exponentialRampToValueAtTime(0.001, now + start + dur * 0.75);

          oscMain.connect(gainMain);
          gainMain.connect(ctx.destination);
          oscOver.connect(gainOver);
          gainOver.connect(ctx.destination);

          oscMain.start(now + start);
          oscMain.stop(now + start + dur + 0.03);
          oscOver.start(now + start);
          oscOver.stop(now + start + dur + 0.03);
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

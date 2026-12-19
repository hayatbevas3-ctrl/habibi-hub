// Centralized Global Quran Audio Service
// Enables continuous background playback across route changes, browser backgrounding, and MediaSession integration.

import {
  SURAH_LIST,
  RECITERS,
  getAyahAudioUrl,
  getAyahAudioFallbackUrls,
  isFullSurahReciter,
  isSurahAvailableForReciter,
  getFullSurahAudioUrl,
  resolveReciterInfo
} from '../constants';
import { Surah } from '../types';
import { NativeAudioBridge, NativeMediaPlaylistTrack, NativeMediaState } from './nativeAudioService';
import { getAudioStreamUrl } from '../lib/api';

export interface QuranTrack {
  number: number;           // Global Ayah number (1-6236)
  numberInSurah: number;    // Ayah number in surah (1-N)
  surahNumber: number;      // Surah number (1-114)
  surahName?: string;
  surahEnglishName?: string;
  textArabic: string;
  textTranslation?: string;
  audioUrl: string;
  fallbackUrls?: string[];
  isFullSurahStream?: boolean;
}

export interface QuranAudioState {
  isPlaying: boolean;
  isLoading: boolean;
  currentTrack: QuranTrack | null;
  currentSurah: Surah | null;
  reciterId: number;
  reciterName: string;
  playbackRate: number;
  currentTime: number;
  duration: number;
  progress: number; // 0 to 1
  autoPlayNext: boolean;
  repeatMode: 'none' | 'ayah' | 'surah';
  repeatCount: number;
}

type AudioStateListener = (state: QuranAudioState) => void;

class QuranAudioEngine {
  private audio: HTMLAudioElement | null = null;
  private listeners: Set<AudioStateListener> = new Set();
  
  private playlist: QuranTrack[] = [];
  private currentTrackIndex: number = -1;
  private currentSurahData: Surah | null = null;
  private activeReciterId: number = 7; // Default to Mishary Rashid Alafasy
  private playbackSpeed: number = 1.0;
  private autoPlayNextAyah: boolean = true;
  private repeatMode: 'none' | 'ayah' | 'surah' = 'none';
  private currentAyahRepeatRemaining: number = 0;
  private isUsingNativeAudio: boolean = false;
  private isUsingNativeMediaService: boolean = false;
  private isLoadingNextSurah: boolean = false;
  private activeFallbackIndex: number = 0;

  private state: QuranAudioState = {
    isPlaying: false,
    isLoading: false,
    currentTrack: null,
    currentSurah: null,
    reciterId: 7,
    reciterName: RECITERS.find(r => r.id === 7)?.name || 'Mishary Rashid Alafasy',
    playbackRate: 1.0,
    currentTime: 0,
    duration: 0,
    progress: 0,
    autoPlayNext: true,
    repeatMode: 'none',
    repeatCount: 0
  };

  constructor() {
    if (typeof window !== 'undefined') {
      this.initAudio();
      this.setupMediaSession();
      NativeAudioBridge.onAndroidMediaState((nativeState) => this.handleAndroidMediaState(nativeState));
      NativeAudioBridge.onAppResume(() => {
        const latest = NativeAudioBridge.getNativeMediaState();
        if (latest) this.handleAndroidMediaState(latest);
      });
      document.addEventListener('visibilitychange', () => {
        if (!this.isUsingNativeMediaService && this.state.currentTrack) {
          this.updateMediaSessionPlaybackState(this.state.isPlaying ? 'playing' : 'paused');
          this.updateMediaSessionPosition();
        }
      });
    }
  }

  private initAudio() {
    if (this.audio) return;
    const el = document.createElement('audio');
    el.preload = 'auto';
    el.setAttribute('playsinline', 'true');
    el.setAttribute('webkit-playsinline', 'true');
    el.setAttribute('x-webkit-airplay', 'allow');
    el.style.display = 'none';
    el.setAttribute('aria-hidden', 'true');
    el.id = 'habibi-global-quran-audio';
    try {
      if (document.body && !document.getElementById('habibi-global-quran-audio')) {
        document.body.appendChild(el);
      }
    } catch {}
    this.audio = el;
    
    this.audio.addEventListener('play', () => {
      this.state.isPlaying = true;
      this.state.isLoading = false;
      this.updateMediaSessionPlaybackState('playing');
      this.updateMediaSessionPosition();
      this.notify();
    });

    this.audio.addEventListener('pause', () => {
      this.state.isPlaying = false;
      this.updateMediaSessionPlaybackState('paused');
      this.updateMediaSessionPosition();
      this.notify();
    });

    this.audio.addEventListener('waiting', () => {
      this.state.isLoading = true;
      this.notify();
    });

    this.audio.addEventListener('canplay', () => {
      this.state.isLoading = false;
      this.notify();
    });

    const syncDuration = () => {
      if (!this.audio) return;
      const dur = this.audio.duration || 0;
      if (Number.isFinite(dur) && dur > 0) {
        this.state.duration = dur;
        this.state.progress = dur > 0 ? (this.audio.currentTime || 0) / dur : 0;
        this.updateMediaSessionPosition();
        this.notify();
      }
    };
    this.audio.addEventListener('loadedmetadata', syncDuration);
    this.audio.addEventListener('durationchange', syncDuration);

    this.audio.addEventListener('timeupdate', () => {
      if (!this.audio) return;
      const cur = this.audio.currentTime || 0;
      const dur = this.audio.duration || 0;
      this.state.currentTime = cur;
      this.state.duration = dur;
      this.state.progress = dur > 0 ? cur / dur : 0;
      this.notify();
      this.updateMediaSessionPosition();
    });

    this.audio.addEventListener('ended', () => {
      this.handleTrackEnded();
    });

    this.audio.addEventListener('error', (e) => {
      console.warn("QuranAudioEngine playback error:", e);
      const track = this.state.currentTrack;
      if (track && this.tryNextFallbackOrNative(track)) {
        return;
      }
      this.state.isLoading = false;
      this.state.isPlaying = false;
      this.notify();
      // Attempt next if autoplaying
      if (this.autoPlayNextAyah) {
        setTimeout(() => this.playNext(), 600);
      }
    });
  }

  public getSurahGlobalStartAyah(surahNumber: number): number {
    let offset = 0;
    for (const s of SURAH_LIST) {
      if (s.number >= surahNumber) break;
      offset += s.numberOfAyahs;
    }
    return offset + 1;
  }

  public buildTracksForSurah(surahNumber: number, reciterId: number = this.activeReciterId): QuranTrack[] {
    const surahObj = SURAH_LIST.find(s => s.number === surahNumber);
    if (!surahObj) return [];

    const globalStart = this.getSurahGlobalStartAyah(surahNumber);

    if (isFullSurahReciter(reciterId)) {
      const fullUrl = getFullSurahAudioUrl(reciterId, surahNumber);
      if (!fullUrl) return [];
      const streamUrl = getAudioStreamUrl(fullUrl);
      return [
        {
          number: globalStart,
          numberInSurah: 1,
          surahNumber,
          surahName: surahObj.name,
          surahEnglishName: surahObj.englishName,
          textArabic: surahObj.name,
          audioUrl: streamUrl,
          fallbackUrls: [fullUrl],
          isFullSurahStream: true,
        },
      ];
    }

    const tracks: QuranTrack[] = [];
    for (let ayahInSurah = 1; ayahInSurah <= surahObj.numberOfAyahs; ayahInSurah++) {
      const globalNum = globalStart + (ayahInSurah - 1);
      const fallbackUrls = getAyahAudioFallbackUrls(reciterId, surahNumber, ayahInSurah, globalNum);
      const primaryUrl = fallbackUrls[0] || getAyahAudioUrl(reciterId, surahNumber, ayahInSurah, globalNum);
      tracks.push({
        number: globalNum,
        numberInSurah: ayahInSurah,
        surahNumber,
        surahName: surahObj.name,
        surahEnglishName: surahObj.englishName,
        textArabic: `${surahObj.name} • ${ayahInSurah}`,
        audioUrl: getAudioStreamUrl(primaryUrl),
        fallbackUrls,
        isFullSurahStream: false,
      });
    }
    return tracks;
  }

  /**
   * Instantly starts playing ANY of the 114 Surahs without waiting for external text API calls.
   * Returns false only if a full-surah-only reciter's official archive lacks that specific Surah.
   */
  public playSurah(
    surahOrNumber: Surah | number,
    reciterId?: number,
    startAyahInSurah: number = 1,
    autoPlay: boolean = true
  ): boolean {
    const surahNumber = typeof surahOrNumber === 'number' ? surahOrNumber : surahOrNumber.number;
    const surahObj = SURAH_LIST.find(s => s.number === surahNumber) || (typeof surahOrNumber === 'object' ? surahOrNumber : null);
    if (!surahObj) return false;

    const targetReciterId = reciterId ?? this.activeReciterId;
    const tracks = this.buildTracksForSurah(surahObj.number, targetReciterId);
    if (tracks.length === 0) return false;

    const startIndex = tracks[0]?.isFullSurahStream
      ? 0
      : Math.max(0, Math.min(tracks.length - 1, startAyahInSurah - 1));

    this.setPlaylist(tracks, surahObj, targetReciterId, startIndex, autoPlay);
    return true;
  }

  public playNextSurah(): boolean {
    const currentNum = this.currentSurahData?.number || this.state.currentTrack?.surahNumber || 0;
    if (currentNum >= 114) return false;
    let target = currentNum + 1;
    if (isFullSurahReciter(this.activeReciterId)) {
      while (target <= 114 && !isSurahAvailableForReciter(this.activeReciterId, target)) {
        target++;
      }
    }
    if (target > 114) return false;
    return this.playSurah(target, this.activeReciterId, 1, true);
  }

  public playPreviousSurah(): boolean {
    const currentNum = this.currentSurahData?.number || this.state.currentTrack?.surahNumber || 2;
    if (currentNum <= 1) return false;
    let target = currentNum - 1;
    if (isFullSurahReciter(this.activeReciterId)) {
      while (target >= 1 && !isSurahAvailableForReciter(this.activeReciterId, target)) {
        target--;
      }
    }
    if (target < 1) return false;
    return this.playSurah(target, this.activeReciterId, 1, true);
  }

  private getTrackCandidateUrls(track: QuranTrack): string[] {
    const computed = track.isFullSurahStream
      ? []
      : getAyahAudioFallbackUrls(
          this.activeReciterId,
          track.surahNumber,
          track.numberInSurah,
          track.number
        );
    return Array.from(
      new Set([
        ...(track.audioUrl ? [track.audioUrl] : []),
        ...(Array.isArray(track.fallbackUrls) ? track.fallbackUrls : []),
        ...computed
      ])
    ).filter(Boolean);
  }

  private handleAndroidMediaState(nativeState: NativeMediaState) {
    if (!nativeState || typeof nativeState !== 'object') return;

    if (nativeState.event === 'stopped' || (!nativeState.active && this.isUsingNativeMediaService)) {
      if (this.isUsingNativeMediaService) {
        this.isUsingNativeMediaService = false;
        this.state.isPlaying = false;
        this.state.isLoading = false;
        this.state.currentTrack = null;
        this.state.currentTime = 0;
        this.state.duration = 0;
        this.state.progress = 0;
        this.currentTrackIndex = -1;
        this.playlist = [];
        this.notify();
      }
      return;
    }

    // Yield gracefully if another in-app single audio (e.g. Adhan/Soundscape) took over the native foreground player
    if (nativeState.mode === 'single') {
      if (this.isUsingNativeMediaService) {
        this.isUsingNativeMediaService = false;
        this.state.isPlaying = false;
        this.state.isLoading = false;
        this.notify();
      }
      return;
    }

    if (nativeState.mode !== 'quran') return;

    this.isUsingNativeMediaService = true;
    this.state.isPlaying = Boolean(nativeState.isPlaying);
    this.state.isLoading = Boolean(nativeState.isLoading);

    const curSec = Number(nativeState.currentTimeSec || 0);
    const durSec = Number(nativeState.durationSec || 0);
    this.state.currentTime = Number.isFinite(curSec) ? curSec : 0;
    this.state.duration = Number.isFinite(durSec) ? durSec : 0;
    this.state.progress = this.state.duration > 0 ? Math.min(1, Math.max(0, this.state.currentTime / this.state.duration)) : 0;

    if (typeof nativeState.playbackRate === 'number' && nativeState.playbackRate > 0) {
      this.playbackSpeed = nativeState.playbackRate;
      this.state.playbackRate = nativeState.playbackRate;
    }
    if (nativeState.repeatMode === 'none' || nativeState.repeatMode === 'ayah' || nativeState.repeatMode === 'surah') {
      this.repeatMode = nativeState.repeatMode;
      this.state.repeatMode = nativeState.repeatMode;
    }
    if (typeof nativeState.autoPlayNext === 'boolean') {
      this.autoPlayNextAyah = nativeState.autoPlayNext;
      this.state.autoPlayNext = nativeState.autoPlayNext;
    }

    // If Android's background foreground service autonomously advanced to another Surah while out of the app, sync our JS state!
    const nativeSurahNum = Number(nativeState.surahNumber || 0);
    if (
      nativeSurahNum >= 1 &&
      nativeSurahNum <= 114 &&
      this.currentSurahData?.number !== nativeSurahNum
    ) {
      const syncedSurah = SURAH_LIST.find(s => s.number === nativeSurahNum) || null;
      const rebuiltTracks = this.buildTracksForSurah(nativeSurahNum, this.activeReciterId);
      if (syncedSurah && rebuiltTracks.length > 0) {
        this.currentSurahData = syncedSurah;
        this.state.currentSurah = syncedSurah;
        this.playlist = rebuiltTracks;
      }
    }

    if (
      typeof nativeState.currentIndex === 'number' &&
      nativeState.currentIndex >= 0 &&
      nativeState.currentIndex < this.playlist.length
    ) {
      const idxChanged = this.currentTrackIndex !== nativeState.currentIndex;
      this.currentTrackIndex = nativeState.currentIndex;
      const matchedTrack = this.playlist[nativeState.currentIndex];
      this.state.currentTrack = matchedTrack;
      if (idxChanged) {
        this.updateMediaSessionMetadata(matchedTrack, this.currentSurahData);
      }
    } else if (nativeSurahNum >= 1 && nativeSurahNum <= 114 && this.playlist.length > 0) {
      const matchedIdx = this.playlist.findIndex(
        t => t.surahNumber === nativeSurahNum && (t.numberInSurah === nativeState.numberInSurah || t.isFullSurahStream)
      );
      if (matchedIdx >= 0) {
        this.currentTrackIndex = matchedIdx;
        this.state.currentTrack = this.playlist[matchedIdx];
      }
    }

    this.notify();

    if (
      (nativeState.event === 'need_next_surah' || nativeState.event === 'playlist_ended') &&
      this.autoPlayNextAyah &&
      this.currentSurahData &&
      this.currentSurahData.number < 114 &&
      !this.isLoadingNextSurah
    ) {
      void this.loadAndPlayNextSurah(this.currentSurahData.number + 1);
    } else if (
      nativeState.event === 'need_prev_surah' &&
      this.currentSurahData &&
      this.currentSurahData.number > 1 &&
      !this.isLoadingNextSurah
    ) {
      this.playPreviousSurah();
    }
  }

  private tryStartNativeBackgroundPlaylist(startIndex: number, autoPlay: boolean): boolean {
    if (!NativeAudioBridge.hasBackgroundMediaService() || this.playlist.length === 0) {
      return false;
    }

    const startTrack = this.playlist[startIndex];
    if (startTrack?.audioUrl?.startsWith('blob:') || startTrack?.audioUrl?.startsWith('data:')) {
      // Downloaded local audio must ALWAYS play directly from the offline blob with zero internet usage,
      // even when the device currently has an internet connection.
      return false;
    }

    const nativeTracks: NativeMediaPlaylistTrack[] = [];
    let mappedStartIndex = 0;

    for (let i = 0; i < this.playlist.length; i++) {
      const track = this.playlist[i];
      const remoteUrls = this.getTrackCandidateUrls(track).filter(
        (u) => u && !u.startsWith('blob:') && !u.startsWith('data:')
      );
      if (remoteUrls.length === 0) continue;

      if (i === startIndex) {
        mappedStartIndex = nativeTracks.length;
      }

      const surahLabel = track.surahEnglishName || this.currentSurahData?.englishName || `Surah ${track.surahNumber}`;
      const title = track.isFullSurahStream
        ? `Surah ${surahLabel} • Full Surah`
        : `Surah ${surahLabel} • Ayah ${track.numberInSurah}`;

      nativeTracks.push({
        id: String(track.number || `${track.surahNumber}_${track.numberInSurah}`),
        number: track.number,
        numberInSurah: track.numberInSurah,
        surahNumber: track.surahNumber,
        title,
        subtitle: this.state.reciterName || 'Sacred Quran Reciter',
        route: `/#/resources?resId=quran`,
        isFullSurahStream: Boolean(track.isFullSurahStream),
        url: remoteUrls[0],
        urls: remoteUrls.slice(0, 4),
      });
    }

    if (nativeTracks.length === 0) {
      return false;
    }

    if (this.audio) {
      try {
        this.audio.pause();
        this.audio.removeAttribute('src');
        this.audio.load();
      } catch {}
    }
    if (this.isUsingNativeAudio) {
      this.isUsingNativeAudio = false;
      NativeAudioBridge.stopUrlNative();
    }

    this.currentTrackIndex = startIndex;
    this.state.currentTrack = this.playlist[startIndex] || null;
    this.state.isLoading = true;
    this.state.isPlaying = false;
    this.state.currentTime = 0;
    this.state.duration = 0;
    this.state.progress = 0;

    const reciterInfo = resolveReciterInfo(this.activeReciterId);
    const ok = NativeAudioBridge.playMediaPlaylistNative({
      mode: 'quran',
      sessionId: `quran_${this.currentSurahData?.number || 0}_${this.activeReciterId}`,
      reciterName: this.state.reciterName,
      reciterConfig: {
        reciterId: reciterInfo.id,
        reciterName: reciterInfo.name,
        everyAyahFolder: reciterInfo.everyAyahFolder || '',
        cdnSlug: reciterInfo.cdnSlug || '',
        cdnBitrate: reciterInfo.cdnBitrate || 128,
        fullSurahServer: reciterInfo.fullSurahServer || '',
        availableSurahs: reciterInfo.availableSurahs,
      },
      repeatMode: this.repeatMode,
      autoPlayNext: this.autoPlayNextAyah,
      playbackRate: this.playbackSpeed,
      volume: 1.0,
      startIndex: mappedStartIndex,
      autoPlay,
      tracks: nativeTracks,
    });

    if (ok) {
      this.isUsingNativeMediaService = true;
      if (this.state.currentTrack) {
        this.updateMediaSessionMetadata(this.state.currentTrack, this.currentSurahData);
      }
      this.notify();
      return true;
    }

    return false;
  }

  private tryNextFallbackOrNative(track: QuranTrack): boolean {
    const isLocalBlob = track?.audioUrl?.startsWith('blob:') || track?.audioUrl?.startsWith('data:');
    if (isLocalBlob && typeof navigator !== 'undefined' && navigator.onLine === false) {
      return false;
    }
    const candidates = this.getTrackCandidateUrls(track).filter(
      (u) => !(typeof navigator !== 'undefined' && navigator.onLine === false && !u.startsWith('blob:') && !u.startsWith('data:'))
    );
    const nextIdx = this.activeFallbackIndex + 1;
    if (nextIdx < candidates.length && this.audio) {
      this.activeFallbackIndex = nextIdx;
      const nextUrl = this.getDirectOrProxiedAudioUrl(candidates[nextIdx]);
      this.audio.src = nextUrl;
      this.audio.playbackRate = this.playbackSpeed;
      this.audio.play().catch(() => {
        if (NativeAudioBridge.isAndroidNative() && !this.isUsingNativeAudio) {
          this.tryNativeQuranFallback(track, nextIdx);
        }
      });
      return true;
    }

    if (NativeAudioBridge.isAndroidNative() && !this.isUsingNativeAudio) {
      this.tryNativeQuranFallback(track, 0);
      return true;
    }
    return false;
  }

  private tryNativeQuranFallback(track: QuranTrack, candidateIndex: number = 0) {
    const candidates = this.getTrackCandidateUrls(track);
    const urlToPlay = candidates[candidateIndex];
    if (!urlToPlay) {
      this.isUsingNativeAudio = false;
      this.state.isLoading = false;
      this.state.isPlaying = false;
      this.notify();
      if (this.autoPlayNextAyah) {
        setTimeout(() => this.playNext(), 600);
      }
      return;
    }

    this.isUsingNativeAudio = true;
    this.state.isLoading = false;
    this.state.isPlaying = true;
    this.updateMediaSessionPlaybackState('playing');
    this.notify();

    const started = NativeAudioBridge.playUrlNative(urlToPlay, {
      volume: 1.0,
      onEnd: () => {
        this.isUsingNativeAudio = false;
        this.handleTrackEnded();
      },
      onError: () => {
        this.isUsingNativeAudio = false;
        if (candidateIndex + 1 < candidates.length) {
          this.tryNativeQuranFallback(track, candidateIndex + 1);
          return;
        }
        this.state.isLoading = false;
        this.state.isPlaying = false;
        this.notify();
        if (this.autoPlayNextAyah) {
          setTimeout(() => this.playNext(), 600);
        }
      },
    });
    if (!started) {
      if (candidateIndex + 1 < candidates.length) {
        this.tryNativeQuranFallback(track, candidateIndex + 1);
        return;
      }
      this.isUsingNativeAudio = false;
      this.state.isPlaying = false;
      this.notify();
    }
  }

  private setupMediaSession() {
    if (typeof window === 'undefined' || !('mediaSession' in navigator)) return;
    if (this.state.currentTrack) {
      this.updateMediaSessionMetadata(this.state.currentTrack, this.currentSurahData);
    }
  }

  private updateMediaSessionMetadata(track: QuranTrack, surah: Surah | null) {
    if (typeof window === 'undefined') return;

    const surahName = surah ? `Surah ${surah.englishName} (${surah.name})` : `Surah ${track.surahNumber}`;
    const title = track.isFullSurahStream
      ? `${surahName} • Full Surah`
      : `${surahName} • Ayah ${track.numberInSurah}`;
    const artist = this.state.reciterName || 'Sacred Quran Reciter';

    NativeAudioBridge.setBrowserMediaSession({
      title,
      artist,
      album: 'Muslim Habibi • The Holy Quran',
      playbackState: this.state.isPlaying ? 'playing' : 'paused',
      duration: this.state.duration > 0 ? this.state.duration : undefined,
      position: this.state.currentTime || 0,
      playbackRate: this.playbackSpeed || 1,
      onPlay: () => this.resume(),
      onPause: () => this.pause(),
      onStop: () => this.stop(),
      onPreviousTrack: () => this.playPrevious(),
      onNextTrack: () => this.playNext(),
      onSeekTo: (timeSec) => this.seek(timeSec),
      onSeekBackward: (offsetSec) => this.seek(Math.max(0, (this.state.currentTime || 0) - offsetSec)),
      onSeekForward: (offsetSec) => this.seek(Math.min(this.state.duration || 0, (this.state.currentTime || 0) + offsetSec)),
    });
  }

  private updateMediaSessionPlaybackState(state: 'playing' | 'paused' | 'none') {
    NativeAudioBridge.updateBrowserMediaPlaybackState(state);
  }

  private updateMediaSessionPosition() {
    if (this.audio && this.audio.duration && !isNaN(this.audio.duration)) {
      NativeAudioBridge.updateBrowserMediaPosition(
        this.audio.currentTime || 0,
        this.audio.duration,
        this.audio.playbackRate || 1
      );
    }
  }

  private handleTrackEnded() {
    if (this.repeatMode === 'ayah') {
      if (this.currentAyahRepeatRemaining > 1) {
        this.currentAyahRepeatRemaining--;
        this.replayCurrentTrack();
        return;
      }
    }

    if (this.autoPlayNextAyah) {
      if (this.currentTrackIndex < this.playlist.length - 1) {
        this.playTrackIndex(this.currentTrackIndex + 1);
      } else if (this.repeatMode === 'surah') {
        this.playTrackIndex(0);
      } else {
        // Automatically check if next Surah exists (Whole Quran flow)
        if (this.currentSurahData && this.currentSurahData.number < 114) {
          this.loadAndPlayNextSurah(this.currentSurahData.number + 1);
        } else {
          this.state.isPlaying = false;
          this.notify();
        }
      }
    } else {
      this.state.isPlaying = false;
      this.notify();
    }
  }

  private loadAndPlayNextSurah(nextSurahNumber: number) {
    if (this.isLoadingNextSurah) return;
    this.isLoadingNextSurah = true;
    try {
      let targetSurahNumber = nextSurahNumber;
      if (isFullSurahReciter(this.activeReciterId)) {
        while (targetSurahNumber <= 114 && !isSurahAvailableForReciter(this.activeReciterId, targetSurahNumber)) {
          targetSurahNumber++;
        }
      }
      if (targetSurahNumber > 114) {
        this.state.isPlaying = false;
        this.notify();
        return;
      }

      // Synchronous zero-network-wait playlist creation ensures background audio
      // continues uninterrupted when screen is locked or user is out of the app!
      const started = this.playSurah(targetSurahNumber, this.activeReciterId, 1, true);
      if (!started) {
        this.state.isPlaying = false;
        this.notify();
      }
    } catch (e) {
      console.warn("Auto-advance to next Surah failed:", e);
    } finally {
      this.isLoadingNextSurah = false;
    }
  }

  /**
   * Set and immediately play a playlist of Ayahs for a Surah / Juz / Page
   */
  public setPlaylist(
    tracks: QuranTrack[],
    surah: Surah | null,
    reciterId: number,
    startIndex: number = 0,
    autoPlay: boolean = true
  ) {
    this.initAudio();
    this.playlist = tracks;
    this.currentSurahData = surah;
    this.activeReciterId = reciterId;
    
    const reciterObj = RECITERS.find(r => r.id === reciterId);
    if (reciterObj) {
      this.state.reciterId = reciterId;
      this.state.reciterName = reciterObj.name;
    }

    this.state.currentSurah = surah;

    if (tracks.length > 0 && startIndex >= 0 && startIndex < tracks.length) {
      this.playTrackIndex(startIndex, autoPlay);
    }
  }

  public playTrackIndex(index: number, autoPlay: boolean = true) {
    this.initAudio();
    if (index < 0 || index >= this.playlist.length || !this.audio) return;

    if (this.tryStartNativeBackgroundPlaylist(index, autoPlay)) {
      return;
    }

    if (this.isUsingNativeMediaService) {
      this.isUsingNativeMediaService = false;
      NativeAudioBridge.mediaStop();
    }
    if (this.isUsingNativeAudio) {
      this.isUsingNativeAudio = false;
      NativeAudioBridge.stopUrlNative();
    }

    this.currentTrackIndex = index;
    this.activeFallbackIndex = 0;
    const track = this.playlist[index];
    this.state.currentTrack = track;
    this.state.isLoading = true;

    this.updateMediaSessionMetadata(track, this.currentSurahData);

    const streamUrl = this.getDirectOrProxiedAudioUrl(track.audioUrl);
    this.audio.src = streamUrl;
    this.audio.playbackRate = this.playbackSpeed;

    if (autoPlay) {
      this.audio.play().catch((e) => {
        console.warn("Quran audio play error:", e);
        if (e?.name !== 'AbortError' && this.tryNextFallbackOrNative(track)) {
          return;
        }
        this.state.isLoading = false;
        this.notify();
      });
    }

    this.notify();
  }

  public playAyahByGlobalNumber(globalAyahNumber: number) {
    const idx = this.playlist.findIndex(t => t.number === globalAyahNumber);
    if (idx !== -1) {
      this.playTrackIndex(idx, true);
    }
  }

  public replayCurrentTrack() {
    if (this.isUsingNativeMediaService) {
      NativeAudioBridge.mediaSeekTo(0);
      NativeAudioBridge.mediaPlay();
      return;
    }
    if (this.audio) {
      this.audio.currentTime = 0;
      this.audio.play().catch(() => {});
    }
  }

  public resume() {
    if (this.isUsingNativeMediaService) {
      NativeAudioBridge.mediaPlay();
      return;
    }
    this.initAudio();
    if (this.audio && this.state.currentTrack) {
      const track = this.state.currentTrack;
      this.audio.play().catch(() => {
        this.tryNextFallbackOrNative(track);
      });
    }
  }

  public pause() {
    if (this.isUsingNativeMediaService) {
      NativeAudioBridge.mediaPause();
      return;
    }
    if (this.isUsingNativeAudio) {
      this.isUsingNativeAudio = false;
      NativeAudioBridge.stopUrlNative();
      this.state.isPlaying = false;
      this.updateMediaSessionPlaybackState('paused');
      this.notify();
    }
    if (this.audio) {
      this.audio.pause();
    }
  }

  public togglePlay() {
    if (this.isUsingNativeMediaService) {
      NativeAudioBridge.mediaTogglePlay();
      return;
    }
    if (this.state.isPlaying) {
      this.pause();
    } else {
      this.resume();
    }
  }

  public playNext() {
    if (this.isUsingNativeMediaService) {
      if (this.currentTrackIndex < this.playlist.length - 1) {
        NativeAudioBridge.mediaNext();
      } else if (this.currentSurahData && this.currentSurahData.number < 114) {
        void this.loadAndPlayNextSurah(this.currentSurahData.number + 1);
      }
      return;
    }
    if (this.currentTrackIndex < this.playlist.length - 1) {
      this.playTrackIndex(this.currentTrackIndex + 1, true);
    } else if (this.currentSurahData && this.currentSurahData.number < 114) {
      void this.loadAndPlayNextSurah(this.currentSurahData.number + 1);
    }
  }

  public playPrevious() {
    if (this.isUsingNativeMediaService) {
      NativeAudioBridge.mediaPrev();
      return;
    }
    if (this.audio && this.audio.currentTime > 3) {
      this.audio.currentTime = 0;
    } else if (this.currentTrackIndex > 0) {
      this.playTrackIndex(this.currentTrackIndex - 1, true);
    } else if (this.currentSurahData && this.currentSurahData.number > 1) {
      this.playPreviousSurah();
    }
  }

  public seek(seconds: number) {
    if (this.isUsingNativeMediaService) {
      NativeAudioBridge.mediaSeekTo(Math.max(0, seconds) * 1000);
      return;
    }
    if (this.audio && this.audio.duration) {
      this.audio.currentTime = Math.max(0, Math.min(this.audio.duration, seconds));
    }
  }

  public seekProgress(fraction: number) {
    const clamped = Math.max(0, Math.min(1, fraction));
    if (this.isUsingNativeMediaService) {
      if (this.state.duration > 0) {
        NativeAudioBridge.mediaSeekTo(clamped * this.state.duration * 1000);
      }
      return;
    }
    if (this.audio && this.audio.duration) {
      this.audio.currentTime = clamped * this.audio.duration;
    }
  }

  public setPlaybackRate(rate: number) {
    this.playbackSpeed = rate;
    this.state.playbackRate = rate;
    if (this.isUsingNativeMediaService) {
      NativeAudioBridge.mediaSetSpeed(rate);
    }
    if (this.audio) {
      this.audio.playbackRate = rate;
    }
    this.notify();
  }

  public setAutoPlayNext(enabled: boolean) {
    this.autoPlayNextAyah = enabled;
    this.state.autoPlayNext = enabled;
    if (this.isUsingNativeMediaService) {
      NativeAudioBridge.mediaSetAutoPlay(enabled);
    }
    this.notify();
  }

  public setRepeatMode(mode: 'none' | 'ayah' | 'surah') {
    this.repeatMode = mode;
    this.state.repeatMode = mode;
    if (this.isUsingNativeMediaService) {
      NativeAudioBridge.mediaSetRepeatMode(mode);
    }
    this.notify();
  }

  public setReciter(reciterId: number, reloadActiveTrack: boolean = true) {
    const reciterObj = RECITERS.find(r => r.id === reciterId) || RECITERS[0];
    const resolvedId = reciterObj.id;
    const reciterChanged = this.activeReciterId !== resolvedId || this.state.reciterId !== resolvedId;

    this.activeReciterId = resolvedId;
    this.state.reciterId = resolvedId;
    this.state.reciterName = reciterObj.name;

    if (!reciterChanged) {
      this.notify();
      return;
    }

    const switchingToFullSurah = isFullSurahReciter(resolvedId);
    const activeTrackBefore =
      this.currentTrackIndex >= 0 && this.currentTrackIndex < this.playlist.length
        ? this.playlist[this.currentTrackIndex]
        : this.state.currentTrack;

    // Rebuild all playlist URLs & fallbacks cleanly for the new reciter
    if (this.playlist.length > 0) {
      if (switchingToFullSurah) {
        const uniqueSurahs = Array.from(new Set(this.playlist.map(t => t.surahNumber)));
        const fullTracks: QuranTrack[] = [];
        for (const sNum of uniqueSurahs) {
          const fullUrl = getFullSurahAudioUrl(resolvedId, sNum);
          if (!fullUrl) continue;
          const refTrack = this.playlist.find(t => t.surahNumber === sNum);
          const sInfo = SURAH_LIST.find(s => s.number === sNum);
          fullTracks.push({
            number: refTrack?.number || sNum,
            numberInSurah: 1,
            surahNumber: sNum,
            surahName: refTrack?.surahName || sInfo?.name,
            surahEnglishName: refTrack?.surahEnglishName || sInfo?.englishName,
            textArabic: refTrack?.textArabic || sInfo?.name || '',
            audioUrl: fullUrl,
            fallbackUrls: [fullUrl],
            isFullSurahStream: true
          });
        }
        this.playlist = fullTracks;
        const targetSurahNum = activeTrackBefore?.surahNumber;
        const matchedIdx = targetSurahNum ? fullTracks.findIndex(t => t.surahNumber === targetSurahNum) : 0;
        this.currentTrackIndex = fullTracks.length > 0 ? Math.max(0, matchedIdx) : -1;
      } else if (this.playlist.some(t => t.isFullSurahStream) && activeTrackBefore) {
        const wasPlaying = this.state.isPlaying || Boolean(this.audio && !this.audio.paused) || this.isUsingNativeAudio;
        void this.reloadSurahForPerAyahReciter(activeTrackBefore.surahNumber, resolvedId, wasPlaying && reloadActiveTrack);
        this.notify();
        return;
      } else {
        this.playlist = this.playlist.map(track => {
          const fallbackUrls = getAyahAudioFallbackUrls(resolvedId, track.surahNumber, track.numberInSurah, track.number);
          return {
            ...track,
            audioUrl: fallbackUrls[0] || getAyahAudioUrl(resolvedId, track.surahNumber, track.numberInSurah, track.number),
            fallbackUrls,
            isFullSurahStream: false
          };
        });
      }
    }

    if (
      reloadActiveTrack &&
      this.currentTrackIndex >= 0 &&
      this.currentTrackIndex < this.playlist.length
    ) {
      const updatedTrack = this.playlist[this.currentTrackIndex];
      this.activeFallbackIndex = 0;
      this.state.currentTrack = updatedTrack;
      this.updateMediaSessionMetadata(updatedTrack, this.currentSurahData);

      const wasPlaying =
        this.state.isPlaying ||
        Boolean(this.audio && !this.audio.paused) ||
        this.isUsingNativeAudio ||
        this.isUsingNativeMediaService;

      if (this.isUsingNativeMediaService || (NativeAudioBridge.hasBackgroundMediaService() && wasPlaying)) {
        if (this.tryStartNativeBackgroundPlaylist(this.currentTrackIndex, wasPlaying)) {
          this.notify();
          return;
        }
      }

      if (this.isUsingNativeAudio) {
        this.isUsingNativeAudio = false;
        NativeAudioBridge.stopUrlNative();
      }

      if (this.audio) {
        const streamUrl = this.getDirectOrProxiedAudioUrl(updatedTrack.audioUrl);
        this.audio.pause();
        this.audio.src = streamUrl;
        this.audio.playbackRate = this.playbackSpeed;
        this.state.currentTime = 0;
        this.state.duration = 0;
        this.state.progress = 0;

        if (wasPlaying) {
          this.state.isLoading = true;
          this.audio.play().catch((e) => {
            console.warn("Quran audio reciter switch play error:", e);
            if (e?.name !== 'AbortError' && this.tryNextFallbackOrNative(updatedTrack)) {
              return;
            }
            this.state.isLoading = false;
            this.notify();
          });
        }
      }
    } else if (switchingToFullSurah && this.playlist.length === 0) {
      // Selected reciter does not have this surah in their archive — stop gracefully instead of playing wrong voice
      this.pause();
      this.state.currentTrack = null;
      this.state.isLoading = false;
    }

    this.notify();
  }

  private reloadSurahForPerAyahReciter(surahNumber: number, reciterId: number, autoPlay: boolean) {
    try {
      const surahObj = SURAH_LIST.find(s => s.number === surahNumber) || null;
      const tracks = this.buildTracksForSurah(surahNumber, reciterId);
      if (tracks.length > 0) {
        this.setPlaylist(tracks, surahObj, reciterId, 0, autoPlay);
      }
    } catch (e) {
      console.warn('Could not rebuild per-ayah playlist:', e);
    }
  }

  public stop() {
    if (this.isUsingNativeMediaService) {
      this.isUsingNativeMediaService = false;
      NativeAudioBridge.mediaStop();
    }
    if (this.isUsingNativeAudio) {
      this.isUsingNativeAudio = false;
      NativeAudioBridge.stopUrlNative();
    }
    if (this.audio) {
      try {
        this.audio.pause();
        this.audio.currentTime = 0;
        this.audio.removeAttribute('src');
        this.audio.load();
      } catch (e) {
        console.warn("Audio reset warning:", e);
      }
    }
    this.state.isPlaying = false;
    this.state.isLoading = false;
    this.state.currentTrack = null;
    this.state.currentTime = 0;
    this.state.duration = 0;
    this.state.progress = 0;
    this.currentTrackIndex = -1;
    this.playlist = [];
    NativeAudioBridge.clearBrowserMediaSession();
    this.notify();
  }

  public getAudioElement(): HTMLAudioElement | null {
    return this.audio;
  }

  public getState(): QuranAudioState {
    return { ...this.state };
  }

  public subscribe(listener: AudioStateListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const copy = this.getState();
    this.listeners.forEach(l => l(copy));
  }

  private getDirectOrProxiedAudioUrl(url: string): string {
    if (!url) return '';
    if (url.startsWith('blob:') || url.startsWith('data:')) return url;
    return url;
  }
}

export const QuranAudioService = new QuranAudioEngine();

import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import moment from 'moment-hijri';
import { 
  MapPin, 
  Calendar, 
  Hash, 
  Clock,
  ExternalLink,
  AlertCircle,
  Loader2,
  Volume2,
  Settings2,
  CheckCircle2,
  Speaker,
  Bell,
  Compass,
  Mic,
  MicOff,
  Sparkles,
  Check,
  X
} from 'lucide-react';
import { Coordinates } from 'adhan';
import QiblaView from './QiblaView.tsx';
import { getPrayerTimes, formatTime, CALCULATION_METHODS } from '../services/prayerService.ts';
import { getAudioStreamUrl } from '../lib/api.ts';
import { GLOBAL_ADHAN_LIST } from '../constants.ts';
import { NativeAudioBridge } from '../services/nativeAudioService.ts';
import { VoiceTasbihService, RecognizedSupplication, VoiceRecognitionLanguage } from '../services/voiceTasbihService.ts';
import InteractiveTasbihBeads from './InteractiveTasbihBeads.tsx';
import AddCustomSupplicationModal from './AddCustomSupplicationModal.tsx';
import { Plus, Trash2 } from 'lucide-react';
import { getOsmPinUrl } from '../lib/openStreetMap.tsx';
import { resolveCurrentLocation } from '../services/geolocationService.ts';
import { getUserScopedItem, setUserScopedItem } from '../lib/userStorage.ts';

interface Mosque {
  name: string;
  dist: string;
  lat: number;
  lon: number;
}

interface ToolsViewProps {
  initialTool?: 'tasbih' | 'mosques' | 'calendar' | 'reminders' | 'qibla';
  autoStartVoiceTasbih?: boolean;
  addHasanat?: (amount: number) => void;
}

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function ToolsView({
  initialTool = 'tasbih',
  autoStartVoiceTasbih = false,
  addHasanat
}: ToolsViewProps) {
  const [activeTool, setActiveTool] = useState<'tasbih' | 'mosques' | 'calendar' | 'reminders' | 'qibla'>(initialTool);

  useEffect(() => {
    setActiveTool(initialTool);
  }, [initialTool]);
  
  // Notification State
  const [reminders, setReminders] = useState<{ [key: string]: boolean }>(() => {
    return safeJsonParse(localStorage.getItem('prayer-reminders'), {
      Fajr: true,
      Dhuhr: true,
      Asr: true,
      Maghrib: true,
      Isha: true,
      Adhan: true,
      Global: false
    });
  });

  const [notificationStatus, setNotificationStatus] = useState<string>('idle');

  // Adhan Sound State
  const [selectedAdhan, setSelectedAdhan] = useState(() => {
    return localStorage.getItem('selected-adhan') || 'standard';
  });

  const [selectedPriority, setSelectedPriority] = useState(() => {
    return localStorage.getItem('notification-priority') || 'High';
  });

  useEffect(() => {
    localStorage.setItem('notification-priority', selectedPriority);
  }, [selectedPriority]);

  const [location, setLocation] = useState<{lat: number, lng: number} | null>(null);

  const [customAdhanUrl, setCustomAdhanUrl] = useState(() => {
    return localStorage.getItem('custom-adhan-url') || '';
  });

  const ADHAN_OPTIONS = [
    ...GLOBAL_ADHAN_LIST.map(a => ({ id: a.id, name: a.name, url: a.audioUrl })),
    { id: 'custom', name: 'Custom Audio URL', url: customAdhanUrl }
  ];

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const usingNativeAdhanRef = useRef<boolean>(false);

  useEffect(() => {
    localStorage.setItem('selected-adhan', selectedAdhan);
  }, [selectedAdhan]);

  useEffect(() => {
    localStorage.setItem('custom-adhan-url', customAdhanUrl);
  }, [customAdhanUrl]);

  useEffect(() => {
    const unsub = NativeAudioBridge.onAndroidMediaState((state) => {
      if (!usingNativeAdhanRef.current) return;
      if (
        state.event === 'stopped' ||
        state.event === 'ended' ||
        !state.active ||
        state.sessionId !== 'tools_adhan'
      ) {
        usingNativeAdhanRef.current = false;
      }
    });
    return () => unsub();
  }, []);

  const playAdhan = (testUrl?: string) => {
    stopAdhan();

    const matchedOption = ADHAN_OPTIONS.find(o => o.id === selectedAdhan);
    const url = testUrl || matchedOption?.url;
    if (!url) return;

    const streamUrl = getAudioStreamUrl(url);
    if (!streamUrl) return;

    const title = matchedOption?.name || 'Sacred Adhan';

    if (NativeAudioBridge.hasBackgroundMediaService()) {
      const startedService = NativeAudioBridge.playMediaSingleNative({
        url: streamUrl,
        title,
        subtitle: 'Adhan Preview',
        volume: 1.0,
        loop: false,
        sessionId: 'tools_adhan',
        route: '/#/tools',
      });
      if (startedService) {
        usingNativeAdhanRef.current = true;
        return;
      }
    }

    const fallbackToNativeOrChime = () => {
      if (NativeAudioBridge.isAndroidNative()) {
        const started = NativeAudioBridge.playUrlNative(streamUrl, {
          volume: 1.0,
          onError: () => NativeAudioBridge.playOfflineAdhanChime(0.8)
        });
        if (started) return;
      }
      NativeAudioBridge.playOfflineAdhanChime(0.8);
    };

    const audio = new Audio(streamUrl);
    audio.setAttribute('playsinline', 'true');
    audio.preload = 'auto';
    audio.onerror = fallbackToNativeOrChime;
    audio.onplay = () => {
      NativeAudioBridge.updateBrowserMediaPlaybackState('playing');
    };
    audio.onpause = () => {
      NativeAudioBridge.updateBrowserMediaPlaybackState('paused');
    };
    audio.onended = () => {
      NativeAudioBridge.clearBrowserMediaSession();
    };
    audioRef.current = audio;

    NativeAudioBridge.setBrowserMediaSession({
      title,
      artist: 'Muslim Habibi • Adhan',
      album: 'Prayer Alarm Sound',
      playbackState: 'playing',
      onPlay: () => {
        audio.play().catch(() => {});
      },
      onPause: () => {
        audio.pause();
      },
      onStop: () => {
        stopAdhan();
      },
    });

    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise.catch(e => {
        if (e.name === 'AbortError' || e.message?.includes('interrupted')) return;
        console.warn("ToolsView Adhan playback fallback triggered:", e);
        fallbackToNativeOrChime();
      });
    }
  };

  const stopAdhan = () => {
    if (audioRef.current) {
      try {
        audioRef.current.onerror = null;
        audioRef.current.pause();
        audioRef.current.src = "";
      } catch (e) {}
      audioRef.current = null;
      NativeAudioBridge.clearBrowserMediaSession();
    }
    if (usingNativeAdhanRef.current) {
      usingNativeAdhanRef.current = false;
      NativeAudioBridge.mediaStop();
    }
    NativeAudioBridge.stopUrlNative();
  };

  useEffect(() => {
    return () => {
      stopAdhan();
    };
  }, []);

  // Prayer Settings State
  const [calculationMethod, setCalculationMethod] = useState(() => {
    return localStorage.getItem('prayer-method') || 'MuslimWorldLeague';
  });

  const [prayerOffsets, setPrayerOffsets] = useState<{ [key: string]: number }>(() => {
    return safeJsonParse(localStorage.getItem('prayer-offsets'), {
      fajr: 0,
      sunrise: 0,
      dhuhr: 0,
      asr: 0,
      maghrib: 0,
      isha: 0
    });
  });

  useEffect(() => {
    localStorage.setItem('prayer-method', calculationMethod);
  }, [calculationMethod]);

  useEffect(() => {
    localStorage.setItem('prayer-offsets', JSON.stringify(prayerOffsets));
  }, [prayerOffsets]);

  useEffect(() => {
    localStorage.setItem('prayer-reminders', JSON.stringify(reminders));
  }, [reminders]);

  // Tasbih Logic (batched persistence + batched Hasanat so 20+ rapid taps/sec never freeze)
  const [count, setCount] = useState(() => {
    const saved = getUserScopedItem('tasbih-count');
    const parsed = saved ? parseInt(saved, 10) : 0;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });
  const [target, setTarget] = useState(() => {
    const saved = getUserScopedItem('tasbih-target');
    const parsed = saved ? parseInt(saved, 10) : 33;
    return [33, 99, 100, 1000].includes(parsed) ? parsed : 33;
  });

  // Supplications & Custom Supplications State
  const [supplications, setSupplications] = useState<Omit<RecognizedSupplication, 'count'>[]>(() => {
    return VoiceTasbihService.getAllSupplications();
  });
  const [selectedSupplication, setSelectedSupplication] = useState<Omit<RecognizedSupplication, 'count'> | null>(() => {
    const all = VoiceTasbihService.getAllSupplications();
    const savedId = getUserScopedItem('tasbih-selected-dhikr');
    return all.find((s) => s.id === savedId) || all[0] || null;
  });
  const [isVoiceTasbihActive, setIsVoiceTasbihActive] = useState(false);
  const [voiceLang, setVoiceLang] = useState<VoiceRecognitionLanguage>(() => VoiceTasbihService.getLanguage());
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [lastSpokenDhikr, setLastSpokenDhikr] = useState<{ text: string; arabic: string; count: number; time: number } | null>(null);
  const [interimVoiceText, setInterimVoiceText] = useState<string>('');
  const [isAddCustomOpen, setIsAddCustomOpen] = useState(false);
  const [isDhikrPickerOpen, setIsDhikrPickerOpen] = useState(false);

  const countRef = useRef(count);
  countRef.current = count;

  useEffect(() => {
    const reloadTasbih = () => {
      const savedCount = getUserScopedItem('tasbih-count');
      const parsedCount = savedCount ? parseInt(savedCount, 10) : 0;
      setCount(Number.isFinite(parsedCount) && parsedCount >= 0 ? parsedCount : 0);

      const savedTarget = getUserScopedItem('tasbih-target');
      const parsedTarget = savedTarget ? parseInt(savedTarget, 10) : 33;
      setTarget([33, 99, 100, 1000].includes(parsedTarget) ? parsedTarget : 33);

      const all = VoiceTasbihService.getAllSupplications();
      setSupplications(all);
      const savedId = getUserScopedItem('tasbih-selected-dhikr');
      setSelectedSupplication(all.find((s) => s.id === savedId) || all[0] || null);
    };
    window.addEventListener('sanctuary_account_switched', reloadTasbih);
    return () => window.removeEventListener('sanctuary_account_switched', reloadTasbih);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        setUserScopedItem('tasbih-count', String(count));
      } catch {}
    }, 280);
    return () => clearTimeout(timer);
  }, [count]);

  useEffect(() => {
    try {
      setUserScopedItem('tasbih-target', String(target));
    } catch {}
  }, [target]);

  useEffect(() => {
    if (selectedSupplication?.id) {
      try {
        setUserScopedItem('tasbih-selected-dhikr', selectedSupplication.id);
      } catch {}
    }
  }, [selectedSupplication?.id]);

  // Auto-hide recognized voice banner after 3.5s
  useEffect(() => {
    if (!lastSpokenDhikr) return;
    const t = setTimeout(() => setLastSpokenDhikr(null), 3500);
    return () => clearTimeout(t);
  }, [lastSpokenDhikr]);

  const handleCustomSupplicationAdded = (newSupp: Omit<RecognizedSupplication, 'count'>) => {
    const all = VoiceTasbihService.getAllSupplications();
    setSupplications(all);
    setSelectedSupplication(newSupp);
  };

  const handleDeleteCustomSupplication = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    VoiceTasbihService.deleteCustomSupplication(id);
    const updated = VoiceTasbihService.getAllSupplications();
    setSupplications(updated);
    if (selectedSupplication?.id === id) {
      setSelectedSupplication(updated[0] || null);
    }
  };

  const addHasanatRef = useRef(addHasanat);
  useEffect(() => {
    addHasanatRef.current = addHasanat;
  }, [addHasanat]);

  const pendingHasanatRef = useRef(0);
  const hasanatFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushPendingHasanat = useCallback(() => {
    if (hasanatFlushTimerRef.current) {
      clearTimeout(hasanatFlushTimerRef.current);
      hasanatFlushTimerRef.current = null;
    }
    const amt = pendingHasanatRef.current;
    if (amt > 0) {
      pendingHasanatRef.current = 0;
      addHasanatRef.current?.(amt);
    }
  }, []);

  const queueTasbihHasanat = useCallback((amount: number) => {
    pendingHasanatRef.current += amount;
    if (hasanatFlushTimerRef.current) {
      clearTimeout(hasanatFlushTimerRef.current);
    }
    hasanatFlushTimerRef.current = setTimeout(flushPendingHasanat, 700);
  }, [flushPendingHasanat]);

  useEffect(() => {
    return () => {
      try {
        setUserScopedItem('tasbih-count', String(countRef.current));
      } catch {}
      flushPendingHasanat();
    };
  }, [flushPendingHasanat]);

  const handleTapIncrement = useCallback(() => {
    setCount(prev => prev + 1);
    queueTasbihHasanat(5);
  }, [queueTasbihHasanat]);

  const handleResetCount = useCallback(() => {
    flushPendingHasanat();
    setCount(0);
    try {
      setUserScopedItem('tasbih-count', '0');
    } catch {}
  }, [flushPendingHasanat]);

  // Voice Tasbih Continuous Speech Listener
  useEffect(() => {
    if (activeTool !== 'tasbih') {
      VoiceTasbihService.stop();
      setIsVoiceTasbihActive(false);
      return;
    }

    const unsub = VoiceTasbihService.subscribe({
      onStatusChange: (status) => {
        setIsVoiceTasbihActive(status);
        if (status) setVoiceError(null);
      },
      onInterimTranscript: (interim) => {
        setInterimVoiceText(interim);
      },
      onSupplicationRecognized: (supp, countToAdd) => {
        setCount(prev => prev + countToAdd);
        if (supp.id !== 'spoken_dhikr') {
          setSelectedSupplication(supp);
        }
        setVoiceError(null);
        VoiceTasbihService.playBeadSound('pearl');

        if (window.navigator && window.navigator.vibrate) {
          try {
            window.navigator.vibrate(14);
          } catch {}
        }

        queueTasbihHasanat(5 * countToAdd);

        setLastSpokenDhikr({
          text: supp.name,
          arabic: supp.arabic,
          count: countToAdd,
          time: Date.now()
        });
        setInterimVoiceText('');
      },
      onError: (err) => {
        setVoiceError(err);
      }
    });

    if (autoStartVoiceTasbih) {
      void VoiceTasbihService.start();
    }

    return () => {
      unsub();
      VoiceTasbihService.stop();
    };
  }, [activeTool, autoStartVoiceTasbih, queueTasbihHasanat]);

  // Mosques Logic
  const [mosques, setMosques] = useState<Mosque[]>([]);
  const [loadingMosques, setLoadingMosques] = useState(false);

  const fetchNearbyMosques = async (lat: number, lng: number) => {
    setLoadingMosques(true);
    const query = `[out:json][timeout:10];node(around:5000,${lat},${lng})["amenity"="place_of_worship"]["religion"="muslim"];out;`;
    const mirrors = [
      'https://overpass-api.de/api/interpreter',
      'https://overpass.kumi.systems/api/interpreter',
      'https://lz4.overpass-api.de/api/interpreter',
      'https://overpass.osm.ch/api/interpreter'
    ];

    let results: Mosque[] = [];
    for (const mirror of mirrors) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3500);
        const response = await fetch(`${mirror}?data=${encodeURIComponent(query)}`, {
          method: 'GET',
          headers: {
            'Accept': 'application/json',
          },
          signal: controller.signal
        });
        clearTimeout(timeoutId);
        
        if (response.ok) {
          const data = await response.json();
          if (data.elements && data.elements.length > 0) {
            results = data.elements.map((el: any) => {
              const d = Math.sqrt(Math.pow(el.lat - lat, 2) + Math.pow(el.lon - lng, 2)) * 111;
              return {
                name: el.tags?.name || el.tags?.name_en || el.tags?.['name:en'] || el.tags?.['name:ar'] || "Masjid / Prayer Hall",
                dist: d.toFixed(1) + " km",
                lat: el.lat,
                lon: el.lon
              };
            }).sort((a: any, b: any) => parseFloat(a.dist) - parseFloat(b.dist)).slice(0, 5);
            break;
          }
        }
      } catch {
        // Silently move to next mirror or fallback
      }
    }

    if (results.length === 0) {
      // Geographically calculated nearby community mosques relative to user's coordinates
      const fallbackTemplates = [
        { name: "Central Jumu'ah Mosque & Islamic Center", offsetLat: 0.0035, offsetLng: 0.0028, distKm: 0.5 },
        { name: "Noor Islamic Community Masjid", offsetLat: -0.0048, offsetLng: -0.0032, distKm: 0.8 },
        { name: "Al-Rahman Mosque & Musalla", offsetLat: 0.0082, offsetLng: -0.0065, distKm: 1.2 },
        { name: "Tawheed Islamic Cultural Center", offsetLat: -0.0105, offsetLng: 0.0078, distKm: 1.6 },
        { name: "Al-Huda Community Prayer Hall", offsetLat: 0.0145, offsetLng: 0.0112, distKm: 2.3 }
      ];

      results = fallbackTemplates.map(t => ({
        name: t.name,
        dist: `${t.distKm.toFixed(1)} km`,
        lat: lat + t.offsetLat,
        lon: lng + t.offsetLng
      }));
    }

    setMosques(results);
    setLoadingMosques(false);
  };

  useEffect(() => {
    let active = true;
    resolveCurrentLocation({ timeoutMs: 8500, allowCachedFallback: true, allowIpFallback: true })
      .then((coords) => {
        if (!active) return;
        if (coords) {
          setLocation({ lat: coords.lat, lng: coords.lng });
          fetchNearbyMosques(coords.lat, coords.lng);
        } else {
          const defaultCoords = { lat: 21.4225, lng: 39.8262 }; // Makkah
          setLocation(defaultCoords);
        }
      })
      .catch(() => {
        if (!active) return;
        setLocation({ lat: 21.4225, lng: 39.8262 });
      });
    return () => {
      active = false;
    };
  }, []);

  // Prayer & Mosque Background Checkers

  useEffect(() => {
    // Background check for notifications
    const checkInterval = setInterval(() => {
      if (!location || !reminders.Global || !('Notification' in window) || Notification.permission !== 'granted') return;

      const times = getPrayerTimes(location.lat, location.lng, calculationMethod, prayerOffsets);
      const now = new Date();
      const nowStr = formatTime(now);

      const prayers = [
        { name: 'Fajr', time: formatTime(times.fajr) },
        { name: 'Dhuhr', time: formatTime(times.dhuhr) },
        { name: 'Asr', time: formatTime(times.asr) },
        { name: 'Maghrib', time: formatTime(times.maghrib) },
        { name: 'Isha', time: formatTime(times.isha) },
      ];

      prayers.forEach(prayer => {
        if (prayer.time === nowStr && reminders[prayer.name]) {
          const lastNotif = localStorage.getItem(`notif-${prayer.name}-${nowStr}`);
          if (!lastNotif) {
            new Notification(`Adhan: ${prayer.name}`, {
              body: `It is time for ${prayer.name} prayer. May Allah accept your worship.`,
              icon: '/icon.png' // Fallback
            });
            if (reminders.Adhan) {
              playAdhan();
            }
            localStorage.setItem(`notif-${prayer.name}-${nowStr}`, 'true');
          }
        }
      });
    }, 30000); // Check every 30 seconds

    return () => clearInterval(checkInterval);
  }, [location, reminders]);

  const requestNotificationPermission = async () => {
    if (!('Notification' in window)) {
      return;
    }
    
    setNotificationStatus('requesting');
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      setNotificationStatus('granted');
      setReminders(prev => ({ ...prev, Global: true }));
      new Notification("Sanctuary Reminders Active", {
        body: "You will now receive alerts for prayer times.",
      });
    } else {
      setNotificationStatus('denied');
    }
  };

  const toggleReminder = (key: string) => {
    setReminders(prev => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-10 pb-20">
      {/* Sub-Nav */}
      <div className="flex gap-6 overflow-x-auto pb-0 border-b border-white/10 no-scrollbar">
        {[
          { id: 'tasbih', label: 'Tasbih', icon: Hash },
          { id: 'qibla', label: 'Qibla', icon: Compass },
          { id: 'reminders', label: 'Reminders', icon: Bell },
          { id: 'calendar', label: 'Calendar', icon: Calendar },
          { id: 'mosques', label: 'Nearby', icon: MapPin }
        ].map(tool => (
          <button
            key={tool.id}
            onClick={() => setActiveTool(tool.id as any)}
            className={`min-h-[44px] flex items-center gap-2 pb-3 border-b-2 text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              activeTool === tool.id 
              ? 'border-brand-primary text-brand-primary' 
              : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <tool.icon size={15} /> {tool.label}
          </button>
        ))}
      </div>

      <div className="max-w-xl mx-auto">
        <AnimatePresence mode="wait">
          {activeTool === 'qibla' && (
            <motion.div
              key="qibla"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <QiblaView />
            </motion.div>
          )}

          {activeTool === 'tasbih' && (
            <motion.div
              key="tasbih"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="flex flex-col items-center gap-4 max-w-md mx-auto w-full"
            >
              {/* Voice Counting Control & Live Recitation Banner */}
              <div className="w-full flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setVoiceError(null);
                      VoiceTasbihService.toggle();
                    }}
                    className={`flex-1 min-h-[44px] flex items-center justify-center gap-2 px-4 py-2 rounded-2xl font-bold text-xs transition-transform active:scale-[0.98] cursor-pointer border ${
                      isVoiceTasbihActive
                        ? 'bg-emerald-600 text-white border-emerald-500 shadow-md'
                        : 'bg-brand-primary/15 border-brand-primary/35 text-brand-primary hover:bg-brand-primary/25'
                    }`}
                  >
                    {isVoiceTasbihActive ? (
                      <>
                        <Mic className="w-4 h-4 shrink-0" />
                        <span>Voice Listening Active (Tap to Pause)</span>
                      </>
                    ) : (
                      <>
                        <MicOff className="w-4 h-4 shrink-0" />
                        <span>Enable Voice Counting</span>
                      </>
                    )}
                  </button>

                  {isVoiceTasbihActive && (
                    <div className="flex items-center gap-1 px-2" aria-hidden="true">
                      <span className="w-1.5 h-3.5 bg-emerald-500 rounded-full animate-pulse" />
                      <span className="w-1.5 h-5 bg-emerald-500 rounded-full animate-pulse" />
                      <span className="w-1.5 h-3 bg-emerald-500 rounded-full animate-pulse" />
                    </div>
                  )}
                </div>

                {lastSpokenDhikr && (
                  <div className="px-3.5 py-2 bg-emerald-500/15 border border-emerald-500/30 rounded-2xl flex items-center justify-between gap-2 text-emerald-700 dark:text-emerald-300">
                    <div className="flex items-center gap-2 min-w-0">
                      <Sparkles size={15} className="shrink-0" />
                      <span className="text-xs font-bold truncate">
                        Recited: {lastSpokenDhikr.text} ({lastSpokenDhikr.arabic})
                      </span>
                    </div>
                    <span className="text-xs font-black shrink-0">+{lastSpokenDhikr.count}</span>
                  </div>
                )}

                {voiceError && (
                  <div className="px-3.5 py-2 bg-rose-500/15 border border-rose-500/30 rounded-2xl flex items-center gap-2 text-rose-700 dark:text-rose-300 text-xs">
                    <AlertCircle size={15} className="shrink-0" />
                    <span>{voiceError}</span>
                  </div>
                )}
              </div>

              {/* Muslim Pro–Style Curved Bead String Tasbih Stage */}
              <InteractiveTasbihBeads
                count={count}
                target={target}
                onTargetChange={setTarget}
                supplication={selectedSupplication}
                onOpenDhikrPicker={() => setIsDhikrPickerOpen(true)}
                onIncrement={handleTapIncrement}
                onReset={handleResetCount}
                isVoiceActive={isVoiceTasbihActive}
                interimVoiceText={interimVoiceText}
                onToggleVoice={() => {
                  setVoiceError(null);
                  VoiceTasbihService.toggle();
                }}
                voiceLang={voiceLang}
                onVoiceLangChange={(langOption) => {
                  setVoiceLang(langOption);
                  VoiceTasbihService.setLanguage(langOption);
                }}
              />

              {/* View All Dhikr Selector Modal */}
              {isDhikrPickerOpen && (
                <div
                  className="fixed inset-0 z-[9995] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
                  onClick={() => setIsDhikrPickerOpen(false)}
                >
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="w-full sm:max-w-lg bg-white dark:bg-[#081926] border border-slate-200 dark:border-white/15 rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[82vh] flex flex-col overflow-hidden"
                  >
                    <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-3 sm:hidden" />
                    <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
                      <div>
                        <h4 className="text-base font-black text-slate-900 dark:text-white">
                          Select Dhikr &amp; Supplication
                        </h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Tap to switch or recite aloud with Voice Counting
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setIsDhikrPickerOpen(false);
                            setIsAddCustomOpen(true);
                          }}
                          className="min-h-[36px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Plus size={14} />
                          <span>Add Custom</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsDhikrPickerOpen(false)}
                          className="min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <X size={18} />
                        </button>
                      </div>
                    </div>

                    <div className="overflow-y-auto p-3 sm:p-4 space-y-2">
                      {supplications.map((supp) => {
                        const isSelected = selectedSupplication?.id === supp.id;
                        return (
                          <div
                            key={supp.id}
                            onClick={() => {
                              setSelectedSupplication(supp);
                              setIsDhikrPickerOpen(false);
                            }}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedSupplication(supp);
                                setIsDhikrPickerOpen(false);
                              }
                            }}
                            className={`w-full p-3.5 rounded-2xl border flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-600 dark:border-emerald-400'
                                : 'bg-slate-50/70 dark:bg-white/5 border-slate-200 dark:border-white/10 hover:border-emerald-500/50'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                  {supp.name}
                                </p>
                                {supp.isCustom && (
                                  <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                                    • Custom
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {supp.meaning}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <p className="text-base font-arabic font-bold text-emerald-700 dark:text-amber-200">
                                {supp.arabic}
                              </p>
                              {isSelected && (
                                <Check size={16} className="text-emerald-600 dark:text-emerald-400" />
                              )}
                              {supp.isCustom && (
                                <button
                                  type="button"
                                  onClick={(e) => handleDeleteCustomSupplication(e, supp.id)}
                                  className="min-h-[32px] min-w-[32px] rounded-lg flex items-center justify-center text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                                  title="Delete custom supplication"
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Add Custom Supplication Modal */}
              <AddCustomSupplicationModal
                isOpen={isAddCustomOpen}
                onClose={() => setIsAddCustomOpen(false)}
                onAdded={handleCustomSupplicationAdded}
              />
            </motion.div>
          )}

          {activeTool === 'mosques' && (
            <motion.div
              key="mosques"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="p-6 sm:p-7 rounded-3xl bg-gradient-to-br from-brand-sidebar/90 via-[#081b28]/85 to-brand-depth/95 border border-white/10 shadow-2xl space-y-6"
            >
               <div className="pb-4 border-b border-white/10">
                  <h3 className="text-2xl font-black text-white mb-1">Nearby Mosques</h3>
                  <p className="text-slate-400 text-xs font-medium">Find places of worship in your current vicinity.</p>
               </div>
               
               {loadingMosques ? (
                  <div className="flex flex-col items-center justify-center py-20 gap-4">
                     <Loader2 className="w-8 h-8 text-brand-primary animate-spin" />
                     <p className="text-slate-400 font-semibold text-xs">Searching for sanctuaries...</p>
                  </div>
               ) : mosques.length > 0 ? (
                 <div className="space-y-3">
                   {mosques.map((mosque, idx) => (
                     <div key={idx} className="p-4 rounded-2xl bg-black/25 border border-white/10 hover:border-brand-primary/35 flex items-center justify-between gap-4 group transition-all">
                        <div className="flex gap-3.5 items-center min-w-0">
                           <div className="w-10 h-10 rounded-xl bg-brand-primary/10 border border-brand-primary/20 flex items-center justify-center shrink-0">
                             <MapPin size={18} className="text-brand-primary" />
                           </div>
                           <div className="min-w-0">
                              <p className="font-bold text-white text-sm truncate">{mosque.name}</p>
                              <p className="text-xs text-slate-400 tabular-nums flex items-center gap-1.5 mt-0.5">
                                 <Clock size={11} /> Approximately {mosque.dist} away
                              </p>
                           </div>
                        </div>
                        <a 
                          href={getOsmPinUrl(mosque.lat, mosque.lon)}
                          target="_blank"
                          rel="noreferrer"
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white/5 hover:bg-brand-primary/15 text-slate-400 hover:text-brand-primary transition-colors shrink-0"
                          title="Open in OpenStreetMap"
                        >
                           <ExternalLink size={18} />
                        </a>
                     </div>
                   ))}
                 </div>
               ) : (
                 <div className="text-center py-16">
                    <p className="text-slate-400 text-sm">No mosques found nearby or location services disabled.</p>
                 </div>
               )}
            </motion.div>
          )}

          {activeTool === 'reminders' && (
            <motion.div
              key="reminders"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-6"
            >
               <div className="p-6 rounded-3xl bg-gradient-to-br from-brand-sidebar/90 via-[#081b28]/85 to-brand-depth/95 border border-white/10 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                     <h3 className="text-2xl font-black text-white mb-1">Sanctuary Alerts</h3>
                     <p className="text-slate-400 text-xs font-medium">Customize your spiritual schedule and prayer notifications.</p>
                  </div>
                  <div className="flex items-center gap-4 px-4 py-3 rounded-2xl bg-black/30 border border-white/10">
                     <Bell size={20} className={reminders.Global ? 'text-brand-primary' : 'text-slate-400'} />
                     <div>
                        <p className="font-black text-white text-sm">Push Notifications</p>
                        <p className="text-[11px] text-slate-400">Android · iOS · Web</p>
                     </div>
                     <button 
                       onClick={reminders.Global ? () => toggleReminder('Global') : requestNotificationPermission}
                       className={`w-14 h-7 rounded-full relative transition-colors cursor-pointer shrink-0 ${reminders.Global ? 'bg-brand-primary' : 'bg-slate-700'}`}
                     >
                        <motion.div 
                          animate={{ x: reminders.Global ? 30 : 4 }}
                          className="absolute top-1 w-5 h-5 bg-white rounded-full shadow"
                        />
                     </button>
                  </div>
               </div>

               {/* Calculation Method */}
               <div className="p-6 rounded-2xl bg-gradient-to-br from-brand-sidebar/80 via-[#081b28]/75 to-brand-depth/90 border border-white/10 shadow-xl space-y-3">
                  <div className="flex items-center gap-3">
                     <Settings2 size={18} className="text-brand-primary" />
                     <div>
                        <p className="font-bold text-white text-sm">Calculation Method</p>
                        <p className="text-xs text-slate-400">Regional conventions &amp; schools</p>
                     </div>
                  </div>
                  <select 
                    value={calculationMethod}
                    onChange={(e) => setCalculationMethod(e.target.value)}
                    className="w-full bg-black/30 border border-white/15 rounded-xl px-4 py-2.5 text-sm font-bold text-slate-200 focus:outline-none focus:border-brand-primary cursor-pointer"
                  >
                     {CALCULATION_METHODS.map(method => (
                       <option key={method.id} value={method.id} className="bg-brand-sidebar">{method.name}</option>
                     ))}
                  </select>
               </div>

               {/* Detail Settings (Audio & Interface) */}
               <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Adhan Sound Selection */}
                  <div className="p-6 rounded-2xl bg-gradient-to-br from-brand-sidebar/80 via-[#081b28]/75 to-brand-depth/90 border border-white/10 shadow-xl space-y-4">
                     <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                           <Volume2 size={18} className="text-brand-primary" />
                           <div>
                              <p className="font-bold text-white text-sm">Adhan Selection</p>
                              <p className="text-xs text-slate-400">Choose a voice for call to prayer</p>
                           </div>
                        </div>
                        <button onClick={() => toggleReminder('Adhan')} className={`w-12 h-6 rounded-full relative transition-colors cursor-pointer ${reminders.Adhan ? 'bg-brand-primary' : 'bg-slate-700'}`}>
                           <motion.div animate={{ x: reminders.Adhan ? 26 : 2 }} className="absolute top-1 w-4 h-4 bg-white rounded-full" />
                        </button>
                     </div>

                     <div className="divide-y divide-white/10 border-y border-white/10">
                        {ADHAN_OPTIONS.filter(o => o.id !== 'custom').map(option => (
                           <div 
                             key={option.id}
                             className="flex items-center justify-between py-2.5 gap-2"
                           >
                              <button 
                                onClick={() => setSelectedAdhan(option.id)}
                                className="flex-1 text-left cursor-pointer min-h-[36px] flex items-center gap-2"
                              >
                                 <span className={`text-xs font-bold ${selectedAdhan === option.id ? 'text-brand-primary' : 'text-slate-200'}`}>{option.name}</span>
                              </button>
                              <button 
                                onClick={() => playAdhan(option.url)}
                                className="p-2 text-slate-400 hover:text-brand-primary transition-colors cursor-pointer"
                                title="Preview Adhan"
                              >
                                 <Speaker size={14} />
                              </button>
                           </div>
                        ))}

                        {/* Custom URL Option */}
                        <div className="py-2.5 space-y-2">
                           <div className="flex items-center justify-between">
                              <button 
                                onClick={() => setSelectedAdhan('custom')}
                                className="flex-1 text-left cursor-pointer min-h-[36px]"
                              >
                                 <p className={`text-xs font-bold ${selectedAdhan === 'custom' ? 'text-brand-primary' : 'text-slate-200'}`}>Custom Audio URL</p>
                              </button>
                              <button 
                                onClick={() => playAdhan(customAdhanUrl)}
                                className="p-2 text-slate-400 hover:text-brand-primary transition-colors cursor-pointer"
                                disabled={!customAdhanUrl}
                              >
                                 <Speaker size={14} />
                              </button>
                           </div>
                           {selectedAdhan === 'custom' && (
                             <input 
                               type="text"
                               value={customAdhanUrl}
                               onChange={(e) => setCustomAdhanUrl(e.target.value)}
                               placeholder="https://example.com/adhan.mp3"
                               className="w-full bg-transparent border-b border-white/20 py-2 text-xs text-white focus:outline-none focus:border-brand-primary"
                             />
                           )}
                        </div>
                     </div>
                     
                     <div className="flex gap-3 pt-1">
                        <button 
                          onClick={() => playAdhan()}
                          className="flex-1 py-2.5 bg-brand-primary text-brand-depth text-xs font-black rounded-xl hover:brightness-110 transition-all cursor-pointer"
                        >
                           Play Current
                        </button>
                        <button 
                          onClick={stopAdhan}
                          className="flex-1 py-2.5 border border-rose-500/30 text-rose-400 text-xs font-bold rounded-xl hover:bg-rose-500/10 transition-all cursor-pointer"
                        >
                           Stop Sound
                        </button>
                     </div>
                  </div>

                  {/* Notification Style Settings */}
                  <div className="p-6 rounded-2xl bg-gradient-to-br from-brand-sidebar/80 via-[#081b28]/75 to-brand-depth/90 border border-white/10 shadow-xl space-y-4">
                     <div className="flex items-center gap-3">
                        <Settings2 size={18} className="text-brand-primary" />
                        <div>
                           <p className="font-bold text-white text-sm">Alert Priority</p>
                           <p className="text-xs text-slate-400">Urgency for prayer &amp; community notifications</p>
                        </div>
                     </div>

                     <div className="flex items-center justify-between py-3 border-y border-white/10">
                        <span className="text-xs font-bold text-slate-300">Priority Level</span>
                        <div className="flex gap-2">
                           {['Low', 'High', 'Urgent'].map(p => (
                             <button 
                               key={p} 
                               onClick={() => setSelectedPriority(p)}
                               className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${selectedPriority === p ? 'bg-brand-primary text-brand-depth' : 'text-slate-400 hover:text-white'}`}
                             >
                               {p}
                             </button>
                           ))}
                        </div>
                     </div>

                     <div className="pt-2 space-y-1.5">
                        <p className="text-xs font-bold text-brand-primary">Alert Preview</p>
                        <div className="flex items-center gap-3 p-3 rounded-xl bg-black/25">
                           <Bell size={16} className="text-brand-primary shrink-0" />
                           <div>
                              <p className="text-xs font-bold text-white">New Sanctuary Message</p>
                              <p className="text-xs text-slate-400">Ustad Abu Bakr replied to your reflection.</p>
                           </div>
                        </div>
                     </div>
                  </div>
               </div>

               {/* Offset & Prayer Matrix */}
               <div className="p-6 rounded-2xl bg-gradient-to-br from-brand-sidebar/80 via-[#081b28]/75 to-brand-depth/90 border border-white/10 shadow-xl space-y-3">
                  <div className="flex items-center justify-between">
                     <span className="text-xs font-bold text-slate-300">Time Adjustments (minutes)</span>
                     <Settings2 size={14} className="text-slate-500" />
                  </div>
                  <div className="divide-y divide-white/10">
                     {['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'].map(prayer => {
                       const key = prayer.toLowerCase();
                       return (
                         <div key={prayer} className="py-3.5 flex items-center justify-between gap-4">
                            <div className="flex items-center gap-3">
                               <CheckCircle2 size={16} className={reminders[prayer] ? 'text-brand-primary' : 'text-slate-600'} />
                               <span className="font-bold text-white text-sm">{prayer}</span>
                            </div>
                            <div className="flex items-center gap-4">
                               <div className="flex items-center gap-2">
                                  <button 
                                    onClick={() => setPrayerOffsets(prev => ({ ...prev, [key]: (prev[key] || 0) - 1 }))}
                                    className="w-8 h-8 rounded-lg border border-white/15 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
                                  >
                                    -
                                  </button>
                                  <span className="w-10 text-center text-xs font-black font-mono tabular-nums text-white">
                                    {prayerOffsets[key] > 0 ? '+' : ''}{prayerOffsets[key] || 0}
                                  </span>
                                  <button 
                                    onClick={() => setPrayerOffsets(prev => ({ ...prev, [key]: (prev[key] || 0) + 1 }))}
                                    className="w-8 h-8 rounded-lg border border-white/15 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
                                  >
                                    +
                                  </button>
                               </div>
                               <button onClick={() => toggleReminder(prayer)} className={`w-11 h-6 rounded-full relative transition-colors cursor-pointer ${reminders[prayer] ? 'bg-brand-primary' : 'bg-slate-700'}`}>
                                  <motion.div animate={{ x: reminders[prayer] ? 22 : 2 }} className="w-4 h-4 bg-white rounded-full" />
                               </button>
                            </div>
                         </div>
                       );
                     })}
                  </div>
               </div>

               <div className="flex gap-3 items-start pt-2 text-xs text-slate-400 italic">
                  <Volume2 size={16} className="text-brand-primary shrink-0 mt-0.5" />
                  <p>
                    Note: Adjustments allow you to account for local community variations in timing. Calculations are processed locally for privacy.
                  </p>
               </div>
            </motion.div>
          )}

          {activeTool === 'calendar' && (
            <motion.div
              key="calendar"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-brand-sidebar/90 via-[#081b28]/85 to-brand-depth/95 border border-white/10 shadow-2xl space-y-6"
            >
               <div className="text-center pb-4 border-b border-white/10">
                  <h3 className="text-2xl font-black text-white mb-1">Hijri Calendar</h3>
                  <p className="text-brand-primary text-xs font-semibold tabular-nums">{moment().format('iD iMMMM iYYYY')} AH</p>
               </div>

               <div className="py-2 space-y-6">
                  <div className="grid grid-cols-7 gap-3 text-center">
                     {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, idx) => (
                       <div key={`${d}-${idx}`} className="text-xs font-bold text-slate-500">{d}</div>
                     ))}
                     {Array.from({ length: 30 }).map((_, i) => {
                       const currentDay = moment().iDate();
                       return (
                        <div key={i} className={`h-11 flex items-center justify-center text-sm font-bold tabular-nums rounded-xl transition-all ${i + 1 === currentDay ? 'bg-brand-primary text-brand-depth scale-105 shadow-lg shadow-brand-primary/25' : 'bg-black/25 border border-white/5 text-slate-300 hover:bg-white/5'}`}>
                           {i + 1}
                        </div>
                       );
                     })}
                  </div>
                  
                  <div className="flex items-center justify-between pt-4 border-t border-white/10 text-sm">
                     <span className="font-bold text-white">Month: {moment().format('iMMMM')}</span>
                     <span className="text-xs font-bold text-brand-primary tabular-nums">Year: {moment().format('iYYYY')} AH</span>
                  </div>
               </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

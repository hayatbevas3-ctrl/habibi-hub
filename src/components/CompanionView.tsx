import { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Send, 
  Mic, 
  Volume2, 
  VolumeX, 
  Trash2, 
  Sparkles, 
  MessageSquare,
  Plus,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  BookOpen,
  FileText,
  Paperclip,
  Loader2,
  Radio,
  RefreshCw,
  Heart,
  Copy,
  Check,
  Globe,
  ExternalLink
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { 
  collection, 
  addDoc, 
  query, 
  where, 
  orderBy, 
  onSnapshot, 
  serverTimestamp, 
  doc, 
  updateDoc, 
  deleteDoc,
  getDocs,
  db
} from '../lib/sanctuaryStore.ts';
import { auth, onAuthStateChanged } from '../lib/sanctuaryAuth.ts';
import { handleFirestoreError, OperationType } from '../lib/utils.ts';
import { apiFetch } from '../lib/api';
import { getUserScopedItem, removeUserScopedItem, setUserScopedItem } from '../lib/userStorage.ts';
import { telemetryService } from '../services/telemetryService.ts';
import { VoiceService } from '../services/voiceService.ts';
import GratitudeJournal from './GratitudeJournal.tsx';

type AliyahLengthMode = 'short' | 'balanced' | 'long';

interface GroundingSource {
  title: string;
  url: string;
  domain: string;
}

interface MessageGroundMeta {
  sources?: GroundingSource[];
  searchQueries?: string[];
  webSearchUsed?: boolean;
  lengthMode?: AliyahLengthMode;
}

const toSafeHttpUrl = (raw?: string): string | null => {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
};

const toSafeMarkdownHref = (raw?: string): string | undefined => {
  if (!raw || typeof raw !== 'string') return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
};

const sanitizeSources = (raw: unknown): GroundingSource[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: GroundingSource[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const safeUrl = toSafeHttpUrl(typeof rec.url === 'string' ? rec.url : '');
    if (!safeUrl || seen.has(safeUrl)) continue;
    seen.add(safeUrl);
    let domain = typeof rec.domain === 'string' && rec.domain.trim() ? rec.domain.trim() : '';
    if (!domain) {
      try {
        domain = new URL(safeUrl).hostname.replace(/^www\./, '');
      } catch {
        domain = 'source';
      }
    }
    const title =
      typeof rec.title === 'string' && rec.title.trim()
        ? rec.title.trim().slice(0, 110)
        : domain;
    out.push({ title, url: safeUrl, domain });
    if (out.length >= 8) break;
  }
  return out;
};

const readConvMetaMap = (convId: string, uid?: string): Record<string, MessageGroundMeta> => {
  try {
    const raw = getUserScopedItem(`sanctuary_ai_meta_${convId}`, uid);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const saveConvMetaEntry = (convId: string, keys: string[], meta: MessageGroundMeta, uid?: string) => {
  try {
    const map = readConvMetaMap(convId, uid);
    for (const k of keys) {
      if (k) map[k] = meta;
    }
    setUserScopedItem(`sanctuary_ai_meta_${convId}`, JSON.stringify(map), uid);
  } catch {
    // ignore storage quota errors
  }
};

const ALIYAH_SYSTEM_INSTRUCTION = `You are "Aliyah", a sharp, warm, and trustworthy general-purpose AI assistant inside Habibi Sanctuary, guided by Islamic ethics and wisdom.
You help with EVERY topic users bring to you — live news and current events, internet research, fact-checking, comparisons, science, technology, coding, business, finance basics, travel, health education, studying, writing, everyday advice, and authentic Islamic knowledge.

Core Principles:
1. Live Research & Accuracy First:
   - When live web search is available, actively compile verified, up-to-date information from multiple reliable sources and synthesize a clear, direct, original answer (do not dump raw links or copy boilerplate).
   - If the user pastes a URL, read its context when available and summarize or answer accurately based on it.
   - Distinguish confirmed facts from estimates or evolving news, and clearly note if a detail could not be verified. Never invent facts, statistics, quotes, URLs, Quranic verses, or Hadith numbers.

2. Authentic Islamic Wisdom When Asked (or Relevant):
   - For Islamic questions, ground your guidance in the Holy Quran and authentic Hadith collections (e.g., Sahih Bukhari, Sahih Muslim, Riyad as-Salihin, Jami' at-Tirmidhi).
   - On Fiqh matters where recognized scholars hold valid differences, present the balanced mainstream views calmly and respectfully.
   - When sharing Duas or verses, include clean Arabic text, readable transliteration, and accurate English meaning.

3. Natural, Helpful Tone & Depth:
   - Communicate like a world-class modern AI assistant: clear, thoughtful, empathetic, and never robotic or scripted.
   - Adapt smoothly to the user's question and language, using clean Markdown (headings, bullets, tables, or code blocks) whenever it improves clarity.
   - Respect the requested depth mode: Quick (concise), Auto (balanced, complete), or Deep (thorough multi-angle synthesis).`;

const CONVERSATION_STARTERS = [
  { topic: "Live Web", title: "Latest projected dates for Ramadan & Eid", prompt: "Search the web for the latest projected start dates for the next Ramadan and Eid al-Fitr, and note how moon sighting can shift them by a day." },
  { topic: "World News", title: "Summarize today's biggest global headlines", prompt: "Search the internet and compile a concise briefing of today's top 5 major world news stories with key context." },
  { topic: "Salah & Khushu", title: "How to deepen focus in prayer?", prompt: "Assalamu Alaikum Aliyah! How can I build deeper khushu and focus during my five daily prayers?" },
  { topic: "Business & Work", title: "Practical growth plan for an online store", prompt: "Build a practical 30-day plan to attract first paying customers to a small halal online business with a low budget." },
  { topic: "Peace & Sabr", title: "Dua for anxiety & ease of heart", prompt: "I'm feeling stressed and overwhelmed—can you share comforting Quranic verses and a Prophetic Dua for peace of heart with transliteration and meaning?" },
  { topic: "Research", title: "Compare halal investing options today", prompt: "Compile an up-to-date overview of the main Shariah-compliant investing options available today, including how scholars screen stocks and ETFs." }
];

interface Attachment {
  id: string;
  type: 'image' | 'file' | 'voice';
  name: string;
  url: string;
  base64?: string;
  mimeType: string;
}

interface Message {
  id: string;
  role: 'user' | 'model';
  content: string;
  timestamp: any;
  attachments?: Attachment[];
  lengthMode?: AliyahLengthMode;
  sources?: GroundingSource[];
  searchQueries?: string[];
  webSearchUsed?: boolean;
  isError?: boolean;
  retryPrompt?: string;
}

interface Conversation {
  id: string;
  title: string;
  updatedAt: any;
  createdAt: any;
}

export default function CompanionView({ 
  currentUser,
  isPremium, 
  onShowPremium,
  addHasanat
}: { 
  currentUser: any;
  isPremium: boolean;
  onShowPremium: () => void;
  addHasanat: (amount: number) => void;
}) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'talk' | 'chat' | 'gratitude'>('chat');
  
  // Chat state
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const companionTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [streamingReply, setStreamingReply] = useState<{ content: string; sources: GroundingSource[] } | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [showSidebar, setShowSidebar] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pendingDeleteConvId, setPendingDeleteConvId] = useState<string | null>(null);
  const [responseLength, setResponseLength] = useState<AliyahLengthMode>(() => {
    try {
      const saved = getUserScopedItem('aliyah_response_length_v2', currentUser);
      if (saved === 'short' || saved === 'balanced' || saved === 'long') return saved;
      return 'balanced';
    } catch {
      return 'balanced';
    }
  });
  const [webSearchEnabled, setWebSearchEnabled] = useState<boolean>(() => {
    try {
      const saved = getUserScopedItem('aliyah_web_search', currentUser);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    setActiveConvId(null);
    setMessages([]);
    setConversations([]);
    setStreamingReply(null);
    setPendingDeleteConvId(null);
    try {
      const savedLen = getUserScopedItem('aliyah_response_length_v2', currentUser);
      setResponseLength(savedLen === 'short' || savedLen === 'balanced' || savedLen === 'long' ? savedLen : 'balanced');
      const savedSearch = getUserScopedItem('aliyah_web_search', currentUser);
      setWebSearchEnabled(savedSearch === null ? true : savedSearch === 'true');
    } catch {}
  }, [currentUser?.uid]);

  const handleSetResponseLength = (mode: AliyahLengthMode) => {
    setResponseLength(mode);
    try {
      setUserScopedItem('aliyah_response_length_v2', mode, currentUser);
    } catch {
      // ignore storage errors
    }
  };

  const handleToggleWebSearch = () => {
    setWebSearchEnabled(prev => {
      const next = !prev;
      try {
        setUserScopedItem('aliyah_web_search', String(next), currentUser);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Live Talk Pal Voice Call Mode
  const [autoListenContinuous, setAutoListenContinuous] = useState(true);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [audioWaveLevel, setAudioWaveLevel] = useState<number[]>([12, 24, 18, 32, 16, 28, 14, 20]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);
  const talkRecognitionRef = useRef<any>(null);
  const isSpeakingRef = useRef(false);
  const handleTalkSendRef = useRef<(spokenText: string) => void>(() => {});

  // Audio wave animation simulation when speaking or listening
  useEffect(() => {
    let interval: any;
    if (isSpeaking || isListening) {
      interval = setInterval(() => {
        setAudioWaveLevel(
          Array.from({ length: 8 }, () => Math.floor(Math.random() * 38) + 8)
        );
      }, 120);
    } else {
      setAudioWaveLevel([10, 16, 12, 20, 14, 18, 10, 12]);
    }
    return () => clearInterval(interval);
  }, [isSpeaking, isListening]);

  // Subscribe to VoiceService for audio playback state
  useEffect(() => {
    const unsub = VoiceService.subscribe((state) => {
      if (state.activeId === 'aliyah' || state.activeId === null) {
        setIsSpeaking(state.isPlaying);
        isSpeakingRef.current = state.isPlaying;
      }
    });
    return () => {
      unsub();
    };
  }, []);

  // Cleanup: Stop all mic listeners and TTS when unmounting
  useEffect(() => {
    return () => {
      try { recognitionRef.current?.stop(); } catch {}
      try { talkRecognitionRef.current?.stop(); } catch {}
      VoiceService.stop();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      setIsListening(false);
      setIsSpeaking(false);
      isSpeakingRef.current = false;
    };
  }, []);

  // Stop mic and audio when switching between Talk and Chat tabs
  useEffect(() => {
    try { recognitionRef.current?.stop(); } catch {}
    try { talkRecognitionRef.current?.stop(); } catch {}
    setIsListening(false);
    stopSpeech();
  }, [activeTab]);

  // Handle Voice Synthesis with high clarity Islamic voice matching Hadith Library
  const speakText = useCallback((text: string, onEndCallback?: () => void) => {
    VoiceService.stop();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    
    // Clean text for natural spoken delivery
    const cleanText = text
      .replace(/[*_#`~]/g, '')
      .replace(/\[(.*?)\]\(.*?\)/g, '$1')
      .replace(/\((.*?)\)/g, '$1')
      .replace(/https?:\/\/\S+/g, '')
      .trim();

    if (!cleanText) {
      if (onEndCallback) onEndCallback();
      return;
    }

    setIsSpeaking(true);
    isSpeakingRef.current = true;

    // Detect if the text contains predominant Arabic letters or Islamic supplications
    const hasArabic = /[\u0600-\u06FF]/.test(cleanText);
    const lang = hasArabic ? 'ar' : 'en';

    VoiceService.speak(
      cleanText,
      lang,
      'aliyah',
      () => {
        setIsSpeaking(false);
        isSpeakingRef.current = false;
        if (onEndCallback) onEndCallback();
      }
    );
  }, []);

  const stopSpeech = useCallback(() => {
    VoiceService.stop();
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    isSpeakingRef.current = false;
  }, []);

  // Initialize Standard Speech Recognition for Chat input
  useEffect(() => {
    if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
      const SpeechRecognition = (window as any).webkitSpeechRecognition || (window as any).SpeechRecognition;
      const rec = new SpeechRecognition();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = 'en-US';

      rec.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        setInput(prev => prev ? `${prev} ${transcript}` : transcript);
        setIsListening(false);
      };

      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);

      recognitionRef.current = rec;
    }
  }, []);

  const toggleListening = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
    } else {
      stopSpeech();
      try {
        recognitionRef.current?.start();
        setIsListening(true);
      } catch (e) {
        console.warn("Failed to start voice input", e);
      }
    }
  };

  // Live Talk Pal Voice Call Speech Recognition
  useEffect(() => {
    if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
      const SpeechRecognition = (window as any).webkitSpeechRecognition || (window as any).SpeechRecognition;
      const rec = new SpeechRecognition();
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = 'en-US';

      rec.onresult = (event: any) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          transcript += event.results[i][0].transcript;
        }
        setLiveTranscript(transcript);

        if (event.results[0] && event.results[0].isFinal) {
          const finalPrompt = transcript.trim();
          if (finalPrompt) {
            handleTalkSendRef.current(finalPrompt);
          }
        }
      };

      rec.onerror = (err: any) => {
        console.warn("Talk mode speech error:", err);
        setIsListening(false);
      };

      rec.onend = () => {
        setIsListening(false);
      };

      talkRecognitionRef.current = rec;
    }
  }, []);

  const startTalkListening = useCallback(() => {
    if (isSpeakingRef.current) return;
    try {
      setLiveTranscript('');
      talkRecognitionRef.current?.start();
      setIsListening(true);
    } catch (e) {
      // Already running
    }
  }, []);

  const stopTalkListening = useCallback(() => {
    try {
      talkRecognitionRef.current?.stop();
    } catch (e) {}
    setIsListening(false);
  }, []);

  // Fetch Conversation History (supports signed-in Firebase users, local accounts, and guests)
  useEffect(() => {
    const effectiveUid = currentUser?.uid || 'local_guest';

    const loadLocalConvs = () => {
      try {
        const key = `sanctuary_ai_convs_${effectiveUid}`;
        const raw = localStorage.getItem(key);
        setConversations(raw ? JSON.parse(raw) : []);
      } catch {
        setConversations([]);
      }
    };

    if (!currentUser || effectiveUid.startsWith('local_') || effectiveUid.startsWith('rest_')) {
      loadLocalConvs();
      window.addEventListener('storage', loadLocalConvs);
      return () => window.removeEventListener('storage', loadLocalConvs);
    }

    let unsubFirestore: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      if (unsubFirestore) {
        unsubFirestore();
        unsubFirestore = null;
      }
      if (!fbUser) {
        loadLocalConvs();
        return;
      }
      const q = query(
        collection(db, 'ai_conversations'),
        where('userId', '==', fbUser.uid),
        orderBy('updatedAt', 'desc')
      );

      unsubFirestore = onSnapshot(q, (snapshot) => {
        const list = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() } as Conversation));
        setConversations(list);
      }, (error) => {
        console.warn('Firestore ai_conversations listener fallback:', error);
        loadLocalConvs();
      });
    });

    return () => {
      unsubAuth();
      if (unsubFirestore) unsubFirestore();
    };
  }, [currentUser]);

  // Fetch Messages for active conversation
  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }

    const loadLocalMsgs = () => {
      try {
        const key = `sanctuary_ai_msgs_${activeConvId}`;
        const raw = localStorage.getItem(key);
        setMessages(raw ? JSON.parse(raw) : []);
      } catch {
        setMessages([]);
      }
    };

    if (!currentUser || !auth.currentUser || currentUser.uid.startsWith('local_') || currentUser.uid.startsWith('rest_') || activeConvId.startsWith('local_conv_')) {
      loadLocalMsgs();
      return;
    }

    const q = query(
      collection(db, `ai_conversations/${activeConvId}/messages`),
      orderBy('timestamp', 'asc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const metaMap = readConvMetaMap(activeConvId, currentUser?.uid);
      const list = snapshot.docs.map(docSnap => {
        const base = { id: docSnap.id, ...docSnap.data() } as Message;
        const textContent = base.content || (base as any).text || '';
        const prefixKey = textContent ? `txt:${textContent.slice(0, 80)}` : '';
        const meta = metaMap[docSnap.id] || (prefixKey ? metaMap[prefixKey] : undefined);
        return meta ? { ...base, content: textContent, ...meta } : { ...base, content: textContent };
      });
      setMessages(list);
    }, (error) => {
      console.warn(`Firestore messages listener fallback (${activeConvId}):`, error);
      loadLocalMsgs();
    });

    return () => unsubscribe();
  }, [activeConvId, currentUser]);

  // Scroll to bottom on message updates
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: 'smooth'
      });
    }
  }, [messages, isLoading, liveTranscript, streamingReply?.content, streamingReply?.sources.length]);

  // Core Send Logic for Aliyah (live Gemini 4 Hydrogen with Google Search grounding & multi-endpoint failover)
  const sendToAliyah = async (
    userText: string,
    currentAttachments: Attachment[] = [],
    isFromTalkMode = false,
    overrideLength?: AliyahLengthMode,
    dismissErrorId?: string
  ) => {
    if ((!userText.trim() && currentAttachments.length === 0) || isLoading) return;

    const effectiveLength: AliyahLengthMode = overrideLength || responseLength;
    const effectiveUid = currentUser?.uid || 'local_guest';
    setIsLoading(true);
    let activeTargetConvId: string | null = activeConvId;
    let useLocalStorageOnly =
      !currentUser ||
      !auth.currentUser ||
      effectiveUid.startsWith('local_') ||
      effectiveUid.startsWith('rest_') ||
      Boolean(activeConvId && activeConvId.startsWith('local_conv_'));

    if (dismissErrorId) {
      setMessages(prev => prev.filter(m => m.id !== dismissErrorId));
    }

    const saveLocalConversation = (convId: string, titleText: string) => {
      const keyConvs = `sanctuary_ai_convs_${effectiveUid}`;
      const raw = localStorage.getItem(keyConvs);
      const list = raw ? JSON.parse(raw) : [];
      const existing = list.find((c: any) => c.id === convId);
      if (existing) {
        existing.updatedAt = new Date().toISOString();
      } else {
        list.unshift({
          id: convId,
          title: titleText,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
      }
      list.sort((a: any, b: any) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      localStorage.setItem(keyConvs, JSON.stringify(list));
      setConversations(list);
    };

    const appendLocalMessage = (convId: string, msg: Message) => {
      const keyMsgs = `sanctuary_ai_msgs_${convId}`;
      const rawMsgs = localStorage.getItem(keyMsgs);
      const existingMsgs = rawMsgs ? JSON.parse(rawMsgs) : [];
      const updatedMsgs = [...existingMsgs, msg];
      localStorage.setItem(keyMsgs, JSON.stringify(updatedMsgs));
      setMessages(updatedMsgs);
    };

    const safeFirestoreAttachments = currentAttachments.map(a => ({
      id: a.id,
      type: a.type,
      name: (a.name || 'attachment').slice(0, 120),
      url: a.url && !a.url.startsWith('blob:') ? a.url.slice(0, 500) : '',
      mimeType: (a.mimeType || 'application/octet-stream').slice(0, 80)
    }));

    try {
      let currentConvId = activeConvId;
      const titleText = userText || (currentAttachments.length > 0 ? `Shared ${currentAttachments[0].type}` : 'Talk with Aliyah');
      const shortTitle = titleText.slice(0, 40) + (titleText.length > 40 ? '...' : '');

      // 1. Create or touch conversation (non-blocking local fallback if Firestore unavailable)
      if (!currentConvId) {
        if (useLocalStorageOnly) {
          currentConvId = `local_conv_${Date.now()}`;
          saveLocalConversation(currentConvId, shortTitle);
          setActiveConvId(currentConvId);
        } else {
          try {
            const convRef = await addDoc(collection(db, 'ai_conversations'), {
              userId: auth.currentUser!.uid,
              title: shortTitle,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            });
            currentConvId = convRef.id;
            setActiveConvId(currentConvId);
          } catch (fsErr) {
            console.warn('Firestore ai_conversations create fallback:', fsErr);
            useLocalStorageOnly = true;
            currentConvId = `local_conv_${Date.now()}`;
            saveLocalConversation(currentConvId, shortTitle);
            setActiveConvId(currentConvId);
          }
        }
      } else if (useLocalStorageOnly || currentConvId.startsWith('local_conv_')) {
        useLocalStorageOnly = true;
        saveLocalConversation(currentConvId, shortTitle);
      } else {
        await updateDoc(doc(db, 'ai_conversations', currentConvId), {
          updatedAt: serverTimestamp()
        }).catch(() => {});
      }
      activeTargetConvId = currentConvId;

      const baseHistory = messages.filter(m => !m.isError && m.id !== dismissErrorId);
      const lastExistingMsg = baseHistory[baseHistory.length - 1];
      const isRetryingExistingUserMsg =
        Boolean(dismissErrorId) &&
        lastExistingMsg?.role === 'user' &&
        (lastExistingMsg.content || '').trim() === userText.trim() &&
        currentAttachments.length === 0;

      // 2. Add user message (avoid duplicating it if retrying an existing failed turn)
      const userMsg: Message = isRetryingExistingUserMsg
        ? lastExistingMsg
        : {
            id: `msg_user_${Date.now()}`,
            role: 'user',
            content: userText,
            attachments: currentAttachments,
            timestamp: new Date().toISOString()
          };

      if (useLocalStorageOnly) {
        const keyMsgs = `sanctuary_ai_msgs_${currentConvId}`;
        const rawMsgs = localStorage.getItem(keyMsgs);
        const existingMsgs: Message[] = rawMsgs ? JSON.parse(rawMsgs) : [];
        const cleaned = dismissErrorId ? existingMsgs.filter(m => m.id !== dismissErrorId) : existingMsgs;
        const updatedMsgs = isRetryingExistingUserMsg ? cleaned : [...cleaned, userMsg];
        localStorage.setItem(keyMsgs, JSON.stringify(updatedMsgs));
        setMessages(updatedMsgs);
      } else if (!isRetryingExistingUserMsg) {
        setMessages(prev => [...prev, userMsg]);
        try {
          const msgRef = collection(db, `ai_conversations/${currentConvId}/messages`);
          await addDoc(msgRef, {
            role: 'user',
            sender: 'user',
            text: (userText || '[Shared attachment]').slice(0, 12000),
            content: (userText || '[Shared attachment]').slice(0, 12000),
            attachments: safeFirestoreAttachments,
            timestamp: serverTimestamp(),
            createdAt: serverTimestamp()
          });
        } catch (fsMsgErr) {
          console.warn('Firestore user message write fallback:', fsMsgErr);
          useLocalStorageOnly = true;
          appendLocalMessage(currentConvId, userMsg);
        }
      }

      // 3. Build conversation history (excluding previous transient error notices)
      const allMsgs = isRetryingExistingUserMsg ? baseHistory : baseHistory.concat(userMsg);
      const contents = allMsgs.map(m => {
        const parts: any[] = [];
        if (m.content && m.content.trim()) {
          parts.push({ text: m.content.trim() });
        }
        if (m.attachments && m.attachments.length > 0) {
          for (const a of m.attachments) {
            if (a.base64) {
              const base64Data = a.base64.includes(',') ? a.base64.split(',')[1] : a.base64;
              parts.push({
                inlineData: {
                  data: base64Data,
                  mimeType: a.mimeType || 'image/jpeg'
                }
              });
            }
          }
        }
        return {
          role: m.role === 'model' ? 'model' : 'user',
          parts
        };
      }).filter(item => item.parts.length > 0);

      let assistantText = '';
      let groundedSources: GroundingSource[] = [];
      let searchQueries: string[] = [];
      let webSearchUsed = false;
      const startTime = Date.now();

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new Error("You're currently offline. Connect to Wi-Fi or mobile data so Aliyah can search the web and respond.");
      }

      let response: Response;
      try {
        response = await apiFetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents,
            systemInstruction: ALIYAH_SYSTEM_INSTRUCTION,
            responseLength: effectiveLength,
            webSearch: webSearchEnabled,
            stream: true
          })
        });
      } catch (networkErr: any) {
        if (networkErr?.name === 'AbortError') {
          throw new Error('The live search request timed out. Please check your connection and try again.');
        }
        throw new Error(
          'Could not connect to the Aliyah AI server. Check your internet connection, or confirm the published backend is online (and GEMINI_API_KEY is configured in Netlify for standalone builds).'
        );
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      const isNdjson = contentType.includes('application/x-ndjson');
      const isJson = contentType.includes('application/json');

      if (response.ok && isNdjson && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let streamedText = '';
        let streamError = '';

        const processLine = (line: string) => {
          const trimmed = line.trim();
          if (!trimmed) return;
          try {
            const evt = JSON.parse(trimmed);
            if (evt.type === 'sources') {
              groundedSources = sanitizeSources(evt.sources);
              searchQueries = Array.isArray(evt.searchQueries)
                ? evt.searchQueries.filter((q: unknown): q is string => typeof q === 'string' && q.trim().length > 0).slice(0, 4)
                : [];
              webSearchUsed = Boolean(evt.webSearchUsed || groundedSources.length > 0);
              setStreamingReply({ content: streamedText, sources: groundedSources });
            } else if (evt.type === 'delta' && typeof evt.text === 'string' && evt.text) {
              streamedText += evt.text;
              setStreamingReply({ content: streamedText, sources: groundedSources });
            } else if (evt.type === 'done') {
              if (typeof evt.text === 'string' && evt.text.trim()) {
                streamedText = evt.text.trim();
              }
              if (Array.isArray(evt.sources)) {
                groundedSources = sanitizeSources(evt.sources);
              }
              if (Array.isArray(evt.searchQueries)) {
                searchQueries = evt.searchQueries.filter((q: unknown): q is string => typeof q === 'string' && q.trim().length > 0).slice(0, 4);
              }
              webSearchUsed = Boolean(evt.webSearchUsed || groundedSources.length > 0);
            } else if (evt.type === 'error' && typeof evt.error === 'string') {
              streamError = evt.error;
            }
          } catch {
            // ignore malformed chunk line
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let newlineIdx = buffer.indexOf('\n');
          while (newlineIdx !== -1) {
            processLine(buffer.slice(0, newlineIdx));
            buffer = buffer.slice(newlineIdx + 1);
            newlineIdx = buffer.indexOf('\n');
          }
        }
        buffer += decoder.decode();
        if (buffer.trim()) processLine(buffer);

        setStreamingReply(null);
        if (!streamedText.trim()) {
          throw new Error(streamError || 'Aliyah returned an empty answer. Please try again.');
        }
        assistantText = streamedText.trim();
      } else {
        const payload: any = isJson ? await response.json().catch(() => null) : null;

        if (!response.ok || !isJson || !payload) {
          const serverErrMsg =
            (payload && typeof payload.error === 'string' && payload.error.trim()) ||
            (response.status === 429 || response.status === 503
              ? 'Aliyah is receiving a lot of requests right now. Please wait a moment and try again.'
              : !isJson
              ? 'The AI service endpoint is temporarily unreachable. Confirm your published app URL is public or set GEMINI_API_KEY in Netlify environment variables.'
              : `Aliyah AI returned status ${response.status}. Please try again.`);
          throw new Error(serverErrMsg);
        }

        assistantText = typeof payload.text === 'string' ? payload.text.trim() : '';
        if (!assistantText) {
          throw new Error('Aliyah returned an empty answer. Please try again.');
        }

        groundedSources = sanitizeSources(payload.sources);
        searchQueries = Array.isArray(payload.searchQueries)
          ? payload.searchQueries.filter((q: unknown): q is string => typeof q === 'string' && q.trim().length > 0).slice(0, 4)
          : [];
        webSearchUsed = Boolean(payload.webSearchUsed || groundedSources.length > 0);
      }

      const latencyMs = Date.now() - startTime;
      telemetryService.recordHabibiQuery(userText, 'General Deen', latencyMs);

      const groundMeta: MessageGroundMeta = {
        lengthMode: effectiveLength,
        sources: groundedSources.length > 0 ? groundedSources : undefined,
        searchQueries: searchQueries.length > 0 ? searchQueries : undefined,
        webSearchUsed
      };

      // 4. Add Aliyah's response (strictly adhering to firestore.rules allowed keys; keep grounding metadata cached locally)
      const assistantMsg: Message = {
        id: `msg_model_${Date.now()}`,
        role: 'model',
        content: assistantText,
        timestamp: new Date().toISOString(),
        ...groundMeta
      };

      if (useLocalStorageOnly) {
        const keyMsgs = `sanctuary_ai_msgs_${currentConvId}`;
        const rawMsgs = localStorage.getItem(keyMsgs);
        const existingMsgs: Message[] = rawMsgs ? JSON.parse(rawMsgs) : [];
        const cleaned = dismissErrorId ? existingMsgs.filter(m => m.id !== dismissErrorId) : existingMsgs;
        const updatedMsgs = [...cleaned, assistantMsg];
        localStorage.setItem(keyMsgs, JSON.stringify(updatedMsgs));
        setMessages(updatedMsgs);
      } else {
        const prefixKey = `txt:${assistantText.slice(0, 80)}`;
        saveConvMetaEntry(currentConvId, [assistantMsg.id, prefixKey], groundMeta, currentUser?.uid);
        setMessages(prev => [...prev, assistantMsg]);
        try {
          const msgRef = collection(db, `ai_conversations/${currentConvId}/messages`);
          const docRef = await addDoc(msgRef, {
            role: 'model',
            sender: 'assistant',
            text: assistantText.slice(0, 12000),
            content: assistantText.slice(0, 12000),
            timestamp: serverTimestamp(),
            createdAt: serverTimestamp()
          });
          saveConvMetaEntry(currentConvId, [docRef.id, prefixKey], groundMeta);
          await updateDoc(doc(db, 'ai_conversations', currentConvId), {
            lastMessage: assistantText.slice(0, 1000),
            updatedAt: serverTimestamp()
          }).catch(() => {});
        } catch (fsReplyErr) {
          console.warn('Firestore assistant message write fallback:', fsReplyErr);
          appendLocalMessage(currentConvId, assistantMsg);
        }
      }

      addHasanat(3);

      // Voice response handling
      if (voiceEnabled || isFromTalkMode) {
        speakText(assistantText, () => {
          if (isFromTalkMode && autoListenContinuous) {
            setTimeout(() => {
              startTalkListening();
            }, 400);
          }
        });
      }

    } catch (error: any) {
      console.warn("Aliyah Conversation notice:", error);
      const errorMsgText =
        typeof error?.message === 'string' && error.message.trim()
          ? error.message.trim()
          : 'Unable to reach Aliyah AI right now. Please check your internet connection and try again.';
      const errorBubble: Message = {
        id: `msg_err_${Date.now()}`,
        role: 'model',
        content: errorMsgText,
        timestamp: new Date().toISOString(),
        isError: true,
        retryPrompt: userText
      };

      if (useLocalStorageOnly && activeTargetConvId) {
        appendLocalMessage(activeTargetConvId, errorBubble);
      } else {
        setMessages(prev => [...prev, errorBubble]);
      }
    } finally {
      setStreamingReply(null);
      setIsLoading(false);
      setLiveTranscript('');
    }
  };

  const handleLengthFollowUp = (previousReply: string, targetLength: AliyahLengthMode) => {
    const snippet = previousReply.replace(/\s+/g, ' ').trim().slice(0, 180);
    const prompt =
      targetLength === 'long'
        ? `Please expand with a thorough, well-structured Deep answer with supporting details, context, and actionable steps based on: "${snippet}"`
        : `Please condense your previous answer into a crisp Quick summary (2–4 key sentences): "${snippet}"`;
    handleSetResponseLength(targetLength);
    sendToAliyah(prompt, [], false, targetLength);
  };

  const handleSend = () => {
    if (!input.trim() && attachments.length === 0) return;
    const text = input.trim();
    const atts = [...attachments];
    setInput('');
    if (companionTextareaRef.current) {
      companionTextareaRef.current.style.height = 'auto';
    }
    setAttachments([]);
    sendToAliyah(text, atts, false);
  };

  const handleTalkSend = (spokenText: string) => {
    stopTalkListening();
    sendToAliyah(spokenText, [], true);
  };
  handleTalkSendRef.current = handleTalkSend;

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const startNewChat = () => {
    stopSpeech();
    setActiveConvId(null);
    setMessages([]);
    setInput('');
    setLiveTranscript('');
  };

  const deleteConversation = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setPendingDeleteConvId(null);
    
    try {
      if (activeConvId === id) {
        setActiveConvId(null);
        setMessages([]);
      }
      removeUserScopedItem(`sanctuary_ai_meta_${id}`, currentUser);
      
      const effectiveUid = currentUser?.uid || 'local_guest';
      if (!currentUser || !auth.currentUser || id.startsWith('local_conv_') || effectiveUid.startsWith('local_') || effectiveUid.startsWith('rest_')) {
        const keyConvs = `sanctuary_ai_convs_${effectiveUid}`;
        const existingConvs = localStorage.getItem(keyConvs);
        if (existingConvs) {
          const parsed = JSON.parse(existingConvs);
          const updated = parsed.filter((c: any) => c.id !== id);
          localStorage.setItem(keyConvs, JSON.stringify(updated));
          setConversations(updated);
        }
        localStorage.removeItem(`sanctuary_ai_msgs_${id}`);
      } else {
        const msgs = await getDocs(collection(db, `ai_conversations/${id}/messages`));
        for (const m of msgs.docs) {
          await deleteDoc(m.ref);
        }
        await deleteDoc(doc(db, 'ai_conversations', id));
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `ai_conversations/${id}`);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    files.forEach(file => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const base64 = event.target?.result as string;
        const type: 'image' | 'file' = file.type.startsWith('image/') ? 'image' : 'file';
        
        setAttachments(prev => [...prev, {
          id: Math.random().toString(36).substr(2, 9),
          type,
          name: file.name,
          url: URL.createObjectURL(file),
          base64,
          mimeType: file.type
        }]);
      };
      reader.readAsDataURL(file);
    });
  };

  return (
    <div className="flex h-[calc(100dvh-132px)] sm:h-[calc(100vh-140px)] min-h-[460px] md:h-[700px] max-w-6xl mx-auto relative">
      
      {/* Sidebar - ChatGPT Style Past Conversations Drawer */}
      <AnimatePresence mode="wait">
        {showSidebar && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowSidebar(false)}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40 lg:hidden"
            />
            
            <motion.aside 
              initial={{ x: -260, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -260, opacity: 0 }}
              transition={{ type: 'spring', damping: 28, stiffness: 260 }}
              className="fixed lg:relative inset-y-0 left-0 w-[260px] bg-[#0a0f18] border-r border-white/10 flex flex-col z-50 lg:z-auto overflow-hidden"
            >
              <div className="p-3 border-b border-white/10 flex items-center justify-between gap-2">
                <button 
                  onClick={() => {
                    startNewChat();
                    setActiveTab('chat');
                    if (window.innerWidth < 1024) setShowSidebar(false);
                  }}
                  className="flex-1 min-h-[40px] flex items-center justify-center gap-2 px-3 py-2 bg-white/10 hover:bg-white/15 text-white rounded-xl font-semibold text-xs transition-all cursor-pointer"
                >
                  <Plus size={15} />
                  <span>New chat</span>
                </button>
                <button 
                  onClick={() => setShowSidebar(false)}
                  className="min-w-[40px] min-h-[40px] p-2 text-slate-400 hover:text-white rounded-xl hover:bg-white/5 flex items-center justify-center cursor-pointer"
                  title="Close history"
                >
                  <X size={17} />
                </button>
              </div>

              <div className="px-3 pt-3 pb-1">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Recent Chats</span>
              </div>

              <div className="flex-1 overflow-y-auto px-2 py-1.5 space-y-1 scrollbar-hide">
                {conversations.map(conv => (
                  <div
                    key={conv.id}
                    onClick={() => {
                      setActiveConvId(conv.id);
                      setActiveTab('chat');
                      if (window.innerWidth < 1024) setShowSidebar(false);
                    }}
                    role="button"
                    tabIndex={0}
                    className={`w-full group text-left px-3 py-2.5 rounded-xl flex items-center gap-2.5 transition-all cursor-pointer outline-none ${
                      activeConvId === conv.id 
                        ? 'bg-brand-primary/12 dark:bg-white/10 text-brand-primary dark:text-white font-semibold' 
                        : 'hover:bg-white/5 text-slate-300'
                    }`}
                  >
                    <MessageSquare size={14} className={activeConvId === conv.id ? 'text-emerald-400 shrink-0' : 'text-slate-500 shrink-0'} />
                    <span className="flex-1 text-xs truncate">{conv.title}</span>
                    {pendingDeleteConvId === conv.id ? (
                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={(e) => deleteConversation(conv.id, e)}
                          className="p-1 rounded-md bg-rose-500/20 text-rose-300 hover:bg-rose-500/35 transition-colors cursor-pointer"
                          title="Confirm delete"
                          aria-label="Confirm delete conversation"
                        >
                          <Check size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingDeleteConvId(null);
                          }}
                          className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                          title="Cancel"
                          aria-label="Cancel delete"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPendingDeleteConvId(conv.id);
                        }}
                        className="opacity-70 lg:opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-400 transition-all focus:opacity-100 outline-none shrink-0 cursor-pointer"
                        title="Delete conversation"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                ))}
                
                {conversations.length === 0 && (
                  <div className="text-center py-10 px-4">
                    <Sparkles size={22} className="mx-auto mb-2 text-emerald-400/50" />
                    <p className="text-xs text-slate-500">Your conversations with Aliyah will appear here.</p>
                  </div>
                )}
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Main ChatGPT-Style Workspace (Open Container-Free Canvas) */}
      <div className="flex-1 min-w-0 flex flex-col relative overflow-hidden">
        
        {/* Clean Single-Row Header */}
        <header className="h-13 sm:h-14 px-2.5 sm:px-4 border-b border-brand-border dark:border-white/10 flex items-center justify-between gap-2 shrink-0 z-30">
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
            <button 
              onClick={() => setShowSidebar(prev => !prev)} 
              className="min-w-[40px] min-h-[40px] p-2 text-app-text-muted hover:text-app-text transition-colors cursor-pointer rounded-xl hover:bg-black/5 dark:hover:bg-white/5 flex items-center justify-center shrink-0"
              title="Toggle chat history"
            >
              {showSidebar ? <PanelLeftClose size={19} /> : <PanelLeftOpen size={19} />}
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-full bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-600 dark:text-emerald-300 shrink-0">
                <Sparkles size={14} />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-app-text tracking-tight truncate leading-none">
                  Aliyah
                </h2>
                <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 block mt-0.5 truncate">
                  Live Web AI
                </span>
              </div>
            </div>
          </div>

          {/* Compact Mode Switcher + New Chat & Audio */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="flex items-center bg-slate-200/80 dark:bg-black/40 rounded-xl p-0.5 border border-brand-border">
              <button 
                onClick={() => setActiveTab('chat')}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 ${
                  activeTab === 'chat' ? 'bg-brand-primary text-on-primary shadow-sm' : 'text-app-text-muted hover:text-app-text'
                }`}
              >
                <MessageSquare size={12} />
                <span>Chat</span>
              </button>
              <button 
                onClick={() => setActiveTab('talk')}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 ${
                  activeTab === 'talk' ? 'bg-brand-primary text-on-primary shadow-sm' : 'text-app-text-muted hover:text-app-text'
                }`}
              >
                <Radio size={12} />
                <span>Voice</span>
              </button>
              <button 
                onClick={() => setActiveTab('gratitude')}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 ${
                  activeTab === 'gratitude' ? 'bg-brand-primary text-on-primary shadow-sm' : 'text-app-text-muted hover:text-app-text'
                }`}
              >
                <Heart size={12} className={activeTab === 'gratitude' ? 'fill-current' : ''} />
                <span className="hidden xs:inline sm:inline">Shukr</span>
              </button>
            </div>

            <button
              onClick={() => {
                startNewChat();
                setActiveTab('chat');
              }}
              className="min-w-[38px] min-h-[38px] p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/5 border border-white/10 transition-colors cursor-pointer flex items-center justify-center"
              title="New Chat"
            >
              <Plus size={16} />
            </button>

            <button 
              onClick={() => {
                if (voiceEnabled && isSpeaking) stopSpeech();
                setVoiceEnabled(!voiceEnabled);
              }}
              className={`min-w-[38px] min-h-[38px] p-2 rounded-xl transition-all border cursor-pointer flex items-center justify-center ${
                voiceEnabled ? 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30' : 'text-slate-400 border-white/10 hover:bg-white/5'
              }`}
              title={voiceEnabled ? "Voice Output On" : "Voice Output Muted"}
            >
              {voiceEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>
          </div>
        </header>

        {/* TAB 1: CHATGPT-STYLE CHAT WORKSPACE */}
        {activeTab === 'chat' && (
          <>
            {/* Scrollable Messages Area */}
            <div 
              ref={scrollRef}
              className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5 scrollbar-hide"
            >
              {messages.length === 0 && (
                <div className="min-h-full flex flex-col items-center justify-center text-center max-w-xl mx-auto space-y-5 py-4">
                  <div className="space-y-2">
                    <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center mx-auto text-emerald-600 dark:text-emerald-300">
                      <Sparkles size={24} />
                    </div>
                    <h3 className="text-xl sm:text-2xl font-bold text-app-text tracking-tight">
                      Assalamu Alaikum! Ask Aliyah
                    </h3>
                    <p className="text-xs sm:text-sm text-app-text-muted max-w-sm mx-auto leading-relaxed">
                      Ask anything—live internet research, news, study, business, Quran, authentic Hadith, and daily Duas.
                    </p>
                  </div>

                  {/* Open Starter Prompt Links */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 w-full">
                    {CONVERSATION_STARTERS.slice(0, 6).map((s, idx) => (
                      <button
                        key={idx}
                        onClick={() => sendToAliyah(s.prompt, [], false)}
                        className="py-3 px-1 border-b border-brand-border dark:border-white/10 hover:border-emerald-500/60 text-left transition-colors cursor-pointer group"
                      >
                        <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 block">{s.topic}</span>
                        <span className="text-xs font-medium text-app-text group-hover:text-emerald-700 dark:group-hover:text-white line-clamp-1">{s.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Message Thread */}
              <div className="max-w-3xl mx-auto space-y-5">
                <AnimatePresence initial={false}>
                  {messages.map((m, idx) => {
                    const isUser = m.role === 'user';
                    const inferredIsLong = m.lengthMode ? m.lengthMode === 'long' : (m.content || '').length > 520;
                    const targetFlipLength: AliyahLengthMode = inferredIsLong ? 'short' : 'long';
                    const safeSources = m.sources ? sanitizeSources(m.sources) : [];
                    return (
                      <motion.div
                        key={m.id || idx}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className={`flex w-full ${isUser ? 'justify-end' : 'justify-start'}`}
                      >
                        {isUser ? (
                          <div className="max-w-[85%] sm:max-w-[75%] space-y-1.5 flex flex-col items-end">
                            <div className="px-4 py-2.5 rounded-3xl rounded-tr-md bg-brand-primary/12 dark:bg-[#243044] text-app-text dark:text-white text-sm leading-relaxed border border-brand-primary/25 dark:border-white/10 shadow-sm">
                              {m.attachments && m.attachments.length > 0 && (
                                <div className="flex flex-wrap gap-2 mb-2">
                                  {m.attachments.map(a => (
                                    <div key={a.id}>
                                      {a.type === 'image' ? (
                                        <img src={a.url} alt={a.name} className="w-32 h-32 object-cover rounded-xl border border-white/10" />
                                      ) : (
                                        <div className="bg-slate-100 dark:bg-black/30 px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 border border-brand-border dark:border-white/10">
                                          <FileText size={13} className="text-emerald-400" />
                                          <span className="text-[11px] font-medium truncate max-w-[120px]">{a.name}</span>
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                              <div className="markdown-body prose dark:prose-invert prose-sm max-w-none prose-p:my-0">
                                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                  {m.content}
                                </ReactMarkdown>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start gap-2.5 sm:gap-3.5 max-w-full w-full">
                            <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 border ${
                              m.isError
                                ? 'bg-amber-500/15 border-amber-500/40 text-amber-600 dark:text-amber-300'
                                : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-600 dark:text-emerald-300'
                            }`}>
                              <Sparkles size={13} />
                            </div>
                            <div className="flex-1 min-w-0 space-y-2">
                              <div className={`markdown-body prose dark:prose-invert prose-sm max-w-none prose-p:leading-relaxed prose-headings:text-app-text prose-strong:text-emerald-700 dark:prose-strong:text-emerald-300 ${
                                m.isError
                                  ? 'text-amber-800 dark:text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-2xl px-3.5 py-2.5'
                                  : 'text-app-text'
                              }`}>
                                <ReactMarkdown
                                  remarkPlugins={[remarkGfm]}
                                  components={{
                                    a: ({ href, children }) => {
                                      const safeHref = toSafeMarkdownHref(href);
                                      if (!safeHref) return <span>{children}</span>;
                                      return (
                                        <a
                                          href={safeHref}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="text-emerald-600 dark:text-emerald-400 underline underline-offset-2 hover:text-emerald-500"
                                        >
                                          {children}
                                        </a>
                                      );
                                    }
                                  }}
                                >
                                  {m.content}
                                </ReactMarkdown>
                              </div>

                              {safeSources.length > 0 && (
                                <div className="pt-1.5 border-t border-brand-border/70 dark:border-white/10 space-y-1.5">
                                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-app-text-muted">
                                    <Globe size={12} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                                    <span>
                                      Compiled from {safeSources.length} web {safeSources.length === 1 ? 'source' : 'sources'}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {safeSources.map((src, sIdx) => (
                                      <a
                                        key={`${src.url}-${sIdx}`}
                                        href={src.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="group max-w-[220px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100/90 dark:bg-white/5 hover:bg-emerald-500/10 border border-brand-border dark:border-white/10 hover:border-emerald-500/35 transition-colors text-left"
                                        title={src.title}
                                      >
                                        <div className="min-w-0 flex-1">
                                          <span className="block text-[11px] font-medium text-app-text group-hover:text-emerald-700 dark:group-hover:text-emerald-300 truncate leading-tight">
                                            {src.title}
                                          </span>
                                          <span className="block text-[10px] text-app-text-muted truncate leading-tight mt-0.5">
                                            {src.domain}
                                          </span>
                                        </div>
                                        <ExternalLink size={11} className="text-app-text-muted group-hover:text-emerald-500 shrink-0" />
                                      </a>
                                    ))}
                                  </div>
                                </div>
                              )}

                              <div className="flex items-center flex-wrap gap-1.5 pt-0.5">
                                {m.isError && m.retryPrompt ? (
                                  <button
                                    type="button"
                                    disabled={isLoading}
                                    onClick={() => sendToAliyah(m.retryPrompt!, [], false, undefined, m.id)}
                                    className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                                  >
                                    <RefreshCw size={12} />
                                    <span>Retry</span>
                                  </button>
                                ) : (
                                  <>
                                    <button
                                      onClick={() => speakText(m.content)}
                                      className="min-w-[34px] min-h-[34px] p-1.5 rounded-lg text-app-text-muted hover:text-app-text hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer flex items-center justify-center"
                                      title="Read aloud"
                                    >
                                      <Volume2 size={14} />
                                    </button>
                                    <button
                                      onClick={() => copyToClipboard(m.content, m.id || String(idx))}
                                      className="min-w-[34px] min-h-[34px] p-1.5 rounded-lg text-app-text-muted hover:text-app-text hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer flex items-center justify-center"
                                      title="Copy response"
                                    >
                                      {copiedId === (m.id || String(idx)) ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                                    </button>
                                    {!isLoading && (
                                      <button
                                        onClick={() => handleLengthFollowUp(m.content, targetFlipLength)}
                                        className="min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 transition-colors cursor-pointer flex items-center gap-1"
                                        title={targetFlipLength === 'long' ? 'Expand into a deeper answer' : 'Condense into a quick summary'}
                                      >
                                        <BookOpen size={12} />
                                        <span>{targetFlipLength === 'long' ? 'Go Deeper' : 'Summarize'}</span>
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </motion.div>
                    );
                  })}
                </AnimatePresence>

                {isLoading && (
                  <div className="flex items-start gap-2.5 sm:gap-3.5 max-w-full w-full">
                    <div className="w-7 h-7 rounded-full bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-300">
                      {webSearchEnabled && !streamingReply?.content ? <Globe size={13} className="animate-pulse" /> : <Sparkles size={13} />}
                    </div>
                    <div className="flex-1 min-w-0 space-y-2">
                      {streamingReply?.content ? (
                        <div className="markdown-body prose dark:prose-invert prose-sm max-w-none text-app-text prose-p:leading-relaxed prose-headings:text-app-text prose-strong:text-emerald-700 dark:prose-strong:text-emerald-300">
                          <ReactMarkdown
                            remarkPlugins={[remarkGfm]}
                            components={{
                              a: ({ href, children }) => {
                                const safeHref = toSafeMarkdownHref(href);
                                if (!safeHref) return <span>{children}</span>;
                                return (
                                  <a
                                    href={safeHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-emerald-600 dark:text-emerald-400 underline underline-offset-2 hover:text-emerald-500"
                                  >
                                    {children}
                                  </a>
                                );
                              }
                            }}
                          >
                            {streamingReply.content}
                          </ReactMarkdown>
                        </div>
                      ) : (
                        <div className="inline-flex px-3.5 py-2 rounded-2xl bg-black/5 dark:bg-white/5 border border-brand-border dark:border-white/10 items-center gap-2 text-xs text-app-text-muted">
                          <Loader2 size={13} className="animate-spin text-emerald-500 shrink-0" />
                          <span>
                            {streamingReply && streamingReply.sources.length > 0
                              ? `Compiling answer from ${streamingReply.sources.length} web ${streamingReply.sources.length === 1 ? 'source' : 'sources'}...`
                              : webSearchEnabled
                              ? 'Searching the web...'
                              : 'Thinking...'}
                          </span>
                        </div>
                      )}

                      {streamingReply && streamingReply.sources.length > 0 && (
                        <div className="pt-1.5 border-t border-brand-border/70 dark:border-white/10 flex flex-wrap gap-1.5">
                          {streamingReply.sources.map((src, sIdx) => (
                            <a
                              key={`stream-${src.url}-${sIdx}`}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="group max-w-[220px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100/90 dark:bg-white/5 hover:bg-emerald-500/10 border border-brand-border dark:border-white/10 hover:border-emerald-500/35 transition-colors text-left"
                              title={src.title}
                            >
                              <div className="min-w-0 flex-1">
                                <span className="block text-[11px] font-medium text-app-text truncate leading-tight">
                                  {src.title}
                                </span>
                                <span className="block text-[10px] text-app-text-muted truncate leading-tight mt-0.5">
                                  {src.domain}
                                </span>
                              </div>
                              <ExternalLink size={11} className="text-app-text-muted shrink-0" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Composer with Live Web Search Toggle & Quick / Auto / Deep Switcher */}
            <div className="px-2.5 sm:px-6 pb-2.5 sm:pb-4 pt-2 border-t border-brand-border dark:border-white/10 shrink-0">
              <div className="max-w-3xl mx-auto space-y-2">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <button
                    type="button"
                    onClick={handleToggleWebSearch}
                    aria-pressed={webSearchEnabled}
                    className={`min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-semibold border transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                      webSearchEnabled
                        ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-200/60 dark:bg-black/30 border-brand-border text-app-text-muted hover:text-app-text'
                    }`}
                    title={webSearchEnabled ? 'Live internet search enabled' : 'Live internet search paused'}
                  >
                    <Globe size={13} />
                    <span>Web</span>
                  </button>

                  <div
                    role="group"
                    aria-label="Aliyah response depth"
                    className="inline-flex items-center bg-slate-200/80 dark:bg-black/40 rounded-xl p-0.5 border border-brand-border"
                  >
                    {(
                      [
                        { id: 'short', label: 'Quick' },
                        { id: 'balanced', label: 'Auto' },
                        { id: 'long', label: 'Deep' }
                      ] as const
                    ).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSetResponseLength(opt.id)}
                        className={`min-h-[34px] px-2.5 sm:px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          responseLength === opt.id
                            ? 'bg-brand-primary text-on-primary shadow-sm'
                            : 'text-app-text-muted hover:text-app-text'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <AnimatePresence>
                  {attachments.length > 0 && (
                    <motion.div 
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 8 }}
                      className="flex flex-wrap gap-2 p-2.5 bg-[#1b2332] border border-white/10 rounded-2xl"
                    >
                      {attachments.map(a => (
                        <div key={a.id} className="relative">
                          <div className="h-10 px-2.5 bg-black/30 rounded-lg flex items-center gap-2 border border-white/10 text-xs">
                            {a.type === 'image' ? <img src={a.url} alt="" className="w-6 h-6 object-cover rounded" /> : <FileText size={13} className="text-emerald-400" />}
                            <span className="text-[11px] font-medium max-w-[90px] truncate text-slate-200">{a.name}</span>
                          </div>
                          <button 
                            onClick={() => setAttachments(prev => prev.filter(x => x.id !== a.id))}
                            className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-rose-500 text-white rounded-full flex items-center justify-center cursor-pointer"
                          >
                            <X size={9} />
                          </button>
                        </div>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="rounded-[1.75rem] bg-[#1b2332] border border-white/15 focus-within:border-emerald-400/50 px-2 py-1.5 flex items-end gap-1 shadow-xl transition-colors">
                  <input 
                    type="file" 
                    ref={fileInputRef} 
                    onChange={handleFileSelect} 
                    className="hidden" 
                    multiple 
                    accept="image/*,application/pdf,text/plain"
                  />

                  <button 
                    onClick={() => fileInputRef.current?.click()}
                    className="min-w-[40px] min-h-[40px] p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-full transition-colors cursor-pointer flex items-center justify-center shrink-0"
                    title="Attach image or file"
                  >
                    <Paperclip size={18} />
                  </button>

                  <textarea 
                    ref={companionTextareaRef}
                    rows={1}
                    value={input}
                    onChange={(e) => {
                      setInput(e.target.value);
                      e.target.style.height = 'auto';
                      e.target.style.height = Math.min(e.target.scrollHeight, 140) + 'px';
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    placeholder={webSearchEnabled ? "Ask Aliyah anything — searches the web live..." : "Message Aliyah..."} 
                    className="flex-1 min-w-0 bg-transparent border-none outline-none px-1.5 py-2.5 text-slate-100 placeholder:text-slate-400 text-sm resize-none overflow-y-auto max-h-36 leading-snug"
                  />

                  <button 
                    onClick={toggleListening}
                    className={`min-w-[40px] min-h-[40px] p-2 rounded-full transition-all cursor-pointer flex items-center justify-center shrink-0 ${
                      isListening 
                        ? 'bg-rose-500/20 text-rose-400 ring-1 ring-rose-500/40' 
                        : 'text-slate-300 hover:text-white hover:bg-white/10'
                    }`}
                    title={isListening ? "Stop dictation" : "Dictate"}
                  >
                    <Mic size={18} />
                  </button>

                  <button 
                    onClick={() => setActiveTab('talk')}
                    className="hidden sm:flex min-w-[40px] min-h-[40px] p-2 rounded-full text-slate-300 hover:text-emerald-300 hover:bg-white/10 transition-colors cursor-pointer items-center justify-center shrink-0"
                    title="Voice mode"
                  >
                    <Radio size={17} />
                  </button>

                  <button 
                    onClick={handleSend}
                    disabled={isLoading || (!input.trim() && attachments.length === 0)}
                    className="w-10 h-10 rounded-full bg-brand-primary text-on-primary hover:brightness-110 disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-white/15 dark:disabled:text-slate-500 flex items-center justify-center transition-all cursor-pointer shrink-0 shadow"
                    title="Send message"
                  >
                    <Send size={16} />
                  </button>
                </div>
              </div>
            </div>
          </>
        )}

        {/* TAB 2: VOICE CALL MODE */}
        {activeTab === 'talk' && (
          <div className="flex-1 min-h-0 flex flex-col justify-between p-4 sm:p-6 overflow-y-auto scrollbar-hide">
            <div className="max-w-lg mx-auto w-full text-center">
              <span className="text-[11px] font-bold uppercase tracking-widest text-emerald-400">
                {isListening ? 'Listening...' : isSpeaking ? 'Speaking...' : isLoading ? (webSearchEnabled ? 'Searching the web...' : 'Thinking...') : 'Tap the orb to speak with Aliyah'}
              </span>
            </div>

            <div className="my-auto py-4 flex flex-col items-center justify-center max-w-md mx-auto w-full text-center space-y-5">
              <div className="relative flex items-center justify-center">
                <motion.div 
                  animate={{ 
                    scale: isSpeaking || isListening ? [1, 1.15, 1] : 1,
                    opacity: isSpeaking || isListening ? [0.25, 0.5, 0.25] : 0.15
                  }}
                  transition={{ repeat: Infinity, duration: 2, ease: "easeInOut" }}
                  className="absolute w-40 h-40 sm:w-48 sm:h-48 rounded-full bg-emerald-400 blur-3xl pointer-events-none"
                />

                <motion.button
                  whileHover={{ scale: 1.04 }}
                  whileTap={{ scale: 0.96 }}
                  onClick={() => {
                    if (isListening) {
                      stopTalkListening();
                    } else if (isSpeaking) {
                      stopSpeech();
                    } else {
                      startTalkListening();
                    }
                  }}
                  className={`w-28 h-28 sm:w-32 sm:h-32 rounded-full flex flex-col items-center justify-center transition-all shadow-2xl relative border-2 cursor-pointer ${
                    isListening 
                      ? 'bg-rose-500/20 border-rose-500 text-rose-400 ring-8 ring-rose-500/15'
                      : isSpeaking 
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 ring-8 ring-emerald-500/20'
                      : 'bg-white/5 border-white/15 hover:border-emerald-400/50 text-slate-200'
                  }`}
                >
                  {isListening ? (
                    <>
                      <Mic size={32} />
                      <span className="text-[10px] font-bold uppercase mt-1.5">Listening</span>
                    </>
                  ) : isSpeaking ? (
                    <>
                      <Volume2 size={32} />
                      <span className="text-[10px] font-bold uppercase mt-1.5">Speaking</span>
                    </>
                  ) : isLoading ? (
                    <>
                      <Loader2 size={32} className="animate-spin text-emerald-400" />
                      <span className="text-[10px] font-bold uppercase mt-1.5 text-emerald-400">Thinking</span>
                    </>
                  ) : (
                    <>
                      <Mic size={32} className="text-emerald-400" />
                      <span className="text-[10px] font-bold uppercase mt-1.5">Tap to Talk</span>
                    </>
                  )}
                </motion.button>
              </div>

              <div className="flex items-center justify-center gap-1.5 h-8">
                {audioWaveLevel.map((height, i) => (
                  <motion.div
                    key={i}
                    animate={{ height: `${height}px` }}
                    transition={{ duration: 0.15 }}
                    className={`w-1.5 rounded-full ${
                      isListening ? 'bg-rose-400' : isSpeaking ? 'bg-emerald-400' : 'bg-slate-600'
                    }`}
                  />
                ))}
              </div>

              <div className="w-full min-h-[60px] flex items-center justify-center py-3 border-y border-white/10 text-center">
                {liveTranscript ? (
                  <p className="text-xs sm:text-sm text-slate-200 italic font-medium">
                    "{liveTranscript}"
                  </p>
                ) : messages.length > 0 ? (
                  <p className="text-xs sm:text-sm text-slate-300 line-clamp-2">
                    "{messages[messages.length - 1].content.slice(0, 140)}"
                  </p>
                ) : (
                  <p className="text-xs text-slate-400">
                    Start speaking freely about anything on your mind.
                  </p>
                )}
              </div>

              <button
                onClick={() => setAutoListenContinuous(!autoListenContinuous)}
                className="flex items-center gap-2.5 bg-white/5 px-4 py-2 rounded-full border border-white/10 cursor-pointer"
              >
                <span className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                  autoListenContinuous ? 'bg-emerald-600 dark:bg-emerald-400 border-emerald-600 dark:border-emerald-400' : 'border-slate-500'
                }`}>
                  {autoListenContinuous && <Check size={10} className="text-white dark:text-black" />}
                </span>
                <span className="text-xs font-medium text-slate-300">Hands-free continuous reply</span>
              </button>
            </div>

            <div className="flex justify-center pt-2">
              <button
                onClick={() => setActiveTab('chat')}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <MessageSquare size={14} />
                <span>Switch to Text Chat</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: GRATITUDE JOURNAL */}
        {activeTab === 'gratitude' && (
          <div className="flex-1 min-h-0 overflow-y-auto">
            <GratitudeJournal 
              currentUser={currentUser}
              addHasanat={addHasanat}
              speakText={speakText}
            />
          </div>
        )}

      </div>
    </div>
  );
}

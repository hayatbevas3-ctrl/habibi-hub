import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Send, 
  Mic,
  MessageCircle, 
  Users, 
  Search, 
  MoreHorizontal, 
  Hash, 
  Lock,
  Unlock,
  Ban,
  MessageSquareOff,
  BookOpen,
  ArrowLeft,
  UserPlus,
  UserCheck,
  Check,
  X,
  User as UserIcon,
  Plus,
  Clock,
  Trash2,
  Inbox,
  Globe,
  Paperclip,
  Image as ImageIcon,
  CornerUpLeft,
  CornerUpRight,
  Briefcase,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Download,
  Smile,
  Pin,
  Volume2,
  Play,
  Pause,
  MapPin,
  Sparkles,
  ShieldCheck,
  CheckCheck,
  Phone,
  Bookmark,
  Share2,
  FileText,
  AlertCircle,
  HeartHandshake,
  Shield,
  Info,
  Layers,
  Heart,
  Coins,
  ExternalLink,
  Megaphone
} from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { 
  collection, 
  query, 
  orderBy, 
  onSnapshot, 
  addDoc, 
  serverTimestamp, 
  where, 
  getDocs, 
  doc, 
  setDoc, 
  getDoc, 
  deleteDoc, 
  updateDoc, 
  limit,
  db 
} from '../lib/sanctuaryStore.ts';
import { auth, onAuthStateChanged } from '../lib/sanctuaryAuth.ts';
import { handleFirestoreError, OperationType } from '../lib/utils';
import { apiFetch, getAudioStreamUrl } from '../lib/api';
import { NativeAudioBridge } from '../services/nativeAudioService';
import { notificationService } from '../services/notificationService';
import { AdminConfigService } from '../services/adminConfigService';
import {
  firdausCharityService,
  FirdausCharityConfig,
  FirdausCharityCampaign,
  FirdausSubRole,
  DEFAULT_FIRDAUS_CONFIG,
} from '../services/firdausCharityService';
import FirdawsLogo from './FirdawsLogo';
import FirdausCharityView from './FirdausCharityView';
import { MediaLightboxModal, LightboxMediaItem } from './MediaLightboxModal';
import ProfilePictureLightboxModal, { ProfileViewData } from './ProfilePictureLightboxModal';
import ForwardMessageModal from './ForwardMessageModal';

export interface Message {
  id: string;
  senderId: string;
  senderName: string;
  senderPhoto?: string;
  text: string;
  timestamp: any;
  imageUrl?: string;
  audioUrl?: string;
  audioDuration?: number;
  isBusiness?: boolean;
  pinned?: boolean;
  forwardedFrom?: string;
  reactions?: { [emoji: string]: string[] }; // emoji -> array of user uids
  replyTo?: {
    id: string;
    senderName: string;
    text: string;
  };
}

export interface Room {
  id: string;
  name: string;
  type: 'group' | 'private' | 'business';
  isBusiness?: boolean;
  isPartner?: boolean;
  verified?: boolean;
  description?: string;
  category?: string;
  participants?: string[];
  participantNames?: { [uid: string]: string };
  participantPhotos?: { [uid: string]: string };
  lastMessage?: string;
  lastSenderId?: string;
  updatedAt?: any;
  createdBy?: string;
  pinnedMessage?: Message | null;
}

interface ChatUserInfo {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
}

interface ChatRequest {
  id: string;
  fromId: string;
  fromName: string;
  fromPhoto?: string;
  toId: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: any;
}

// 48 hours in milliseconds (2 days)
const DISAPPEARING_DURATION_MS = 48 * 60 * 60 * 1000;

function formatClockSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs < 10 ? `0${secs}` : secs}`;
}

export default function ChatView({ 
  currentUser, 
  isPremium = false, 
  searchQuery, 
  setSearchQuery, 
  addHasanat 
}: { 
  currentUser?: any; 
  isPremium?: boolean; 
  searchQuery: string; 
  setSearchQuery: (q: string) => void; 
  addHasanat?: (amount: number) => void; 
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [activeTab, setActiveTab] = useState<'messages' | 'ummah' | 'requests'>(() => {
    const tabParam = new URLSearchParams(location.search).get('tab');
    const stateTab = (location.state as { chatTab?: string } | null)?.chatTab;
    const requested = tabParam || stateTab;
    if (requested === 'requests' || requested === 'ummah' || requested === 'messages') {
      return requested;
    }
    return 'messages';
  });
  const [isKeyboardOpen, setIsKeyboardOpen] = useState<boolean>(false);
  const [showRoomMenu, setShowRoomMenu] = useState<boolean>(false);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const roomMenuRef = useRef<HTMLDivElement | null>(null);
  const baselineViewportHeightRef = useRef<number>(
    typeof window !== 'undefined' ? (window.visualViewport?.height || window.innerHeight) : 0
  );
  const keyboardWasShrunkRef = useRef<boolean>(false);
  const composerBlurTimerRef = useRef<number | null>(null);
  const myUser = currentUser || auth.currentUser;
  const isAdmin = AdminConfigService.isAdminUser(myUser || currentUser);

  const emitChatKeyboardState = (open: boolean) => {
    setIsKeyboardOpen(open);
    window.dispatchEvent(new CustomEvent('sanctuary_chat_keyboard', { detail: { open } }));
  };

  const requestedRoomIdRef = useRef<string | null>(
    new URLSearchParams(location.search).get('room') ||
      (location.state as { roomId?: string } | null)?.roomId ||
      null
  );

  useEffect(() => {
    const tabParam = new URLSearchParams(location.search).get('tab');
    const roomParam = new URLSearchParams(location.search).get('room');
    const stateObj = location.state as { chatTab?: string; roomId?: string } | null;
    const requested = tabParam || stateObj?.chatTab;
    const requestedRoomId = roomParam || stateObj?.roomId;

    if (requested === 'requests' || requested === 'ummah' || requested === 'messages') {
      setActiveTab(requested);
      if (requested === 'requests' || requested === 'ummah') {
        setMobileViewState('list');
      }
    }

    if (requestedRoomId) {
      requestedRoomIdRef.current = requestedRoomId;
      setActiveTab('messages');
    }
  }, [location.search, location.state]);

  useEffect(() => {
    const handleDeepLink = (ev: Event) => {
      const detail = (ev as CustomEvent<{ target?: string; chatTab?: string }>).detail;
      if (detail?.target === 'chat') {
        const nextTab = detail.chatTab;
        if (nextTab === 'requests' || nextTab === 'ummah' || nextTab === 'messages') {
          setActiveTab(nextTab);
          if (nextTab === 'requests' || nextTab === 'ummah') {
            setMobileViewState('list');
          }
        }
      }
    };
    window.addEventListener('sanctuary_deep_link', handleDeepLink);
    return () => window.removeEventListener('sanctuary_deep_link', handleDeepLink);
  }, []);

  useEffect(() => {
    const getViewportHeight = () => window.visualViewport?.height || window.innerHeight;
    baselineViewportHeightRef.current = getViewportHeight();

    const handleViewportResize = () => {
      const currentHeight = getViewportHeight();
      if (currentHeight > baselineViewportHeightRef.current) {
        baselineViewportHeightRef.current = currentHeight;
      }
      const baseline = baselineViewportHeightRef.current || currentHeight;
      if (baseline <= 0) return;

      const isShrunk = currentHeight < baseline * 0.8;
      const isRestored = currentHeight >= baseline * 0.88;
      const activeEl = document.activeElement;
      const isInputFocused =
        activeEl instanceof HTMLElement &&
        (activeEl === chatTextareaRef.current || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'INPUT');

      if (isShrunk) {
        keyboardWasShrunkRef.current = true;
        if (isInputFocused) {
          if (composerBlurTimerRef.current) {
            window.clearTimeout(composerBlurTimerRef.current);
            composerBlurTimerRef.current = null;
          }
          emitChatKeyboardState(true);
        }
      } else if (keyboardWasShrunkRef.current && isRestored) {
        keyboardWasShrunkRef.current = false;
        emitChatKeyboardState(false);
        if (activeEl === chatTextareaRef.current && chatTextareaRef.current) {
          chatTextareaRef.current.blur();
        }
      }
    };

    const handleOrientation = () => {
      keyboardWasShrunkRef.current = false;
      window.setTimeout(() => {
        baselineViewportHeightRef.current = getViewportHeight();
      }, 300);
    };

    window.visualViewport?.addEventListener('resize', handleViewportResize);
    window.addEventListener('resize', handleViewportResize);
    window.addEventListener('orientationchange', handleOrientation);
    return () => {
      window.visualViewport?.removeEventListener('resize', handleViewportResize);
      window.removeEventListener('resize', handleViewportResize);
      window.removeEventListener('orientationchange', handleOrientation);
      if (composerBlurTimerRef.current) {
        window.clearTimeout(composerBlurTimerRef.current);
        composerBlurTimerRef.current = null;
      }
      window.dispatchEvent(new CustomEvent('sanctuary_chat_keyboard', { detail: { open: false } }));
    };
  }, []);

  const [firdausConfig, setFirdausConfig] = useState<FirdausCharityConfig>(() =>
    firdausCharityService.getCachedConfig() || DEFAULT_FIRDAUS_CONFIG
  );
  const [firdausCampaigns, setFirdausCampaigns] = useState<FirdausCharityCampaign[]>(() =>
    firdausCharityService.getCachedCampaigns()
  );
  const [showFirdausHubModal, setShowFirdausHubModal] = useState<boolean>(false);
  const [firdausAccess, setFirdausAccess] = useState<{ isGroupAdmin: boolean; subRole: FirdausSubRole | null }>({
    isGroupAdmin: false,
    subRole: null,
  });
  const [myEmailHash, setMyEmailHash] = useState<string>('');
  const [showFirdausRules, setShowFirdausRules] = useState<boolean>(false);
  const [togglingFirdausLock, setTogglingFirdausLock] = useState<boolean>(false);
  const lastFirdausMsgAtRef = useRef<number>(0);

  useEffect(() => {
    const unsubCfg = firdausCharityService.subscribeConfig(setFirdausConfig);
    const unsubCamp = firdausCharityService.subscribeCampaigns(setFirdausCampaigns);
    return () => {
      unsubCfg();
      unsubCamp();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!myUser?.uid) {
      setFirdausAccess({ isGroupAdmin: false, subRole: null });
      setMyEmailHash('');
      return;
    }
    void firdausCharityService.checkManagerAccess().then((status) => {
      if (cancelled) return;
      setFirdausAccess({
        isGroupAdmin: Boolean(status.canAccessDirectly),
        subRole: status.subRole || (status.canAccessDirectly ? 'lead_admin' : null),
      });
    });
    const email = typeof myUser.email === 'string' ? myUser.email.trim().toLowerCase() : '';
    if (email && typeof crypto !== 'undefined' && crypto.subtle) {
      void crypto.subtle
        .digest('SHA-256', new TextEncoder().encode(email))
        .then((buf) => {
          if (cancelled) return;
          const hex = Array.from(new Uint8Array(buf))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('')
            .slice(0, 24);
          setMyEmailHash(hex);
        })
        .catch(() => {});
    } else {
      setMyEmailHash('');
    }
    return () => {
      cancelled = true;
    };
  }, [myUser?.uid, myUser?.email]);

  const isFirdausAdmin = Boolean(isAdmin || firdausAccess.isGroupAdmin);
  const canModerateFirdaus = Boolean(
    isAdmin || firdausAccess.subRole === 'lead_admin' || firdausAccess.subRole === 'moderator'
  );
  const isBannedInFirdaus = Boolean(
    !isFirdausAdmin &&
      ((myUser?.uid && firdausConfig.bannedUids?.includes(myUser.uid)) ||
        (myEmailHash && firdausConfig.bannedEmailHashes?.includes(myEmailHash)))
  );
  const isMutedInFirdaus = Boolean(
    !isFirdausAdmin &&
      !isBannedInFirdaus &&
      ((myUser?.uid && firdausConfig.mutedUids?.includes(myUser.uid)) ||
        (myEmailHash && firdausConfig.mutedEmailHashes?.includes(myEmailHash)))
  );

  const handleQuickToggleFirdausLock = async () => {
    if (!canModerateFirdaus || !auth.currentUser || togglingFirdausLock) return;
    setTogglingFirdausLock(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const nextLocked = !firdausConfig.chatLocked;
      const res = await apiFetch('/api/firdaus/manager/config', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ chatLocked: nextLocked }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showChatNotice(data?.error || 'Could not update chat lock state.', 'error');
        return;
      }
      if (data.config) {
        const merged = { ...DEFAULT_FIRDAUS_CONFIG, ...data.config };
        setFirdausConfig(merged);
        firdausCharityService.applyServerSnapshot(merged, data.campaigns || firdausCampaigns, data.updates);
      }
      showChatNotice(nextLocked ? 'Broadcast-only mode enabled.' : 'Group chat unlocked for members.', 'info');
    } catch {
      showChatNotice('Network error toggling chat lock.', 'error');
    } finally {
      setTogglingFirdausLock(false);
    }
  };

  const handleQuickModerateFirdausMember = (msg: Message, action: 'mute' | 'ban') => {
    if (!canModerateFirdaus || !msg.senderId || msg.senderId === 'partner_firdaus' || msg.senderId === 'system') return;
    const label = msg.senderName || 'this member';
    setPendingConfirm({
      title: action === 'ban' ? `Restrict ${label}?` : `Mute ${label}?`,
      message:
        action === 'ban'
          ? `${label} will no longer be able to post inside the Firdaus Charity Organisation group until restored from the Firdaus portal.`
          : `${label} will be muted inside the Firdaus Charity Organisation group until restored from the Firdaus portal.`,
      confirmLabel: action === 'ban' ? 'Restrict member' : 'Mute member',
      onConfirm: async () => {
        if (!auth.currentUser) return;
        try {
          const idToken = await auth.currentUser.getIdToken();
          const res = await apiFetch('/api/firdaus/manager/moderation', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              action,
              uid: msg.senderId,
              displayName: msg.senderName || '',
              reason: action === 'ban' ? 'Restricted from group chat' : 'Muted from group chat',
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            showChatNotice(data?.error || 'Could not apply moderation action.', 'error');
            return;
          }
          if (data.config) {
            const merged = { ...DEFAULT_FIRDAUS_CONFIG, ...data.config };
            setFirdausConfig(merged);
            firdausCharityService.applyServerSnapshot(merged, data.campaigns || firdausCampaigns, data.updates);
          }
          showChatNotice(action === 'ban' ? `${label} has been restricted.` : `${label} has been muted.`, 'info');
        } catch {
          showChatNotice('Network error updating moderation status.', 'error');
        }
      },
    });
  };

  const [rooms, setRooms] = useState<Room[]>([]);
  const [activeRoom, setActiveRoom] = useState<Room | null>(null);
  const activeRoomRef = useRef<Room | null>(null);
  const shouldScrollToBottomRef = useRef<boolean>(true);
  const [chatNotice, setChatNotice] = useState<{ text: string; tone?: 'info' | 'error' } | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void> | void;
  } | null>(null);

  const showChatNotice = (text: string, tone: 'info' | 'error' = 'info') => {
    setChatNotice({ text, tone });
    setTimeout(() => {
      setChatNotice(prev => (prev?.text === text ? null : prev));
    }, 3500);
  };

  const selectActiveRoom = (room: Room | null) => {
    if (activeRoomRef.current?.id !== room?.id) {
      shouldScrollToBottomRef.current = true;
    }
    activeRoomRef.current = room;
    setActiveRoom(room);
  };

  useEffect(() => {
    const pendingRoomId = requestedRoomIdRef.current;
    if (!pendingRoomId) return;
    const matched = rooms.find((r) => r.id === pendingRoomId);
    if (matched) {
      selectActiveRoom(matched);
      setMobileViewState('chat');
      requestedRoomIdRef.current = null;
    }
  }, [rooms, location.search, location.state]);

  useEffect(() => {
    activeRoomRef.current = activeRoom;
  }, [activeRoom]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [attachment, setAttachment] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchResults, setSearchResults] = useState<ChatUserInfo[]>([]);
  const [pendingRequests, setPendingRequests] = useState<ChatRequest[]>([]);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const [groupCategory, setGroupCategory] = useState<'community' | 'quran' | 'business' | 'charity'>('community');
  const [selectedGroupMembers, setSelectedGroupMembers] = useState<string[]>([]);
  const [memberSelectSearch, setMemberSelectSearch] = useState('');
  const [showRoomInfoModal, setShowRoomInfoModal] = useState(false);
  const [showAddMembersModal, setShowAddMembersModal] = useState(false);
  const [addMembersSelected, setAddMembersSelected] = useState<string[]>([]);
  const [addMembersSearch, setAddMembersSearch] = useState('');
  const [isGroupBusiness, setIsGroupBusiness] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [mobileViewState, setMobileViewState] = useState<'list' | 'chat'>('list');

  useEffect(() => {
    if (mobileViewState !== 'chat' || !activeRoom || activeTab !== 'messages') {
      keyboardWasShrunkRef.current = false;
      emitChatKeyboardState(false);
    }
  }, [mobileViewState, activeRoom?.id, activeTab]);

  // Media Lightbox Expansion State
  const [showLightbox, setShowLightbox] = useState(false);
  const [lightboxActiveIndex, setLightboxActiveIndex] = useState<number>(0);
  const [lightboxFallbackUrl, setLightboxFallbackUrl] = useState<string | null>(null);

  const allChatMediaItems = React.useMemo(() => {
    return messages
      .filter(m => m.imageUrl)
      .map(m => ({
        url: m.imageUrl!,
        author: m.senderName,
        caption: m.text ? m.text : undefined,
        timestamp: m.timestamp?.toMillis 
          ? new Date(m.timestamp.toMillis()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) 
          : (m.timestamp?.toDate ? new Date(m.timestamp.toDate()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : undefined)
      }));
  }, [messages]);

  const openMediaLightbox = (url: string) => {
    const idx = allChatMediaItems.findIndex(item => item.url === url);
    if (idx >= 0) {
      setLightboxActiveIndex(idx);
      setLightboxFallbackUrl(null);
    } else {
      setLightboxFallbackUrl(url);
      setLightboxActiveIndex(0);
    }
    setShowLightbox(true);
  };

  // Profile Picture Lightbox State
  const [showProfileLightbox, setShowProfileLightbox] = useState<boolean>(false);
  const [selectedProfileForLightbox, setSelectedProfileForLightbox] = useState<ProfileViewData | null>(null);

  // Forward Message Modal State
  const [showForwardModal, setShowForwardModal] = useState<boolean>(false);
  const [messageToForward, setMessageToForward] = useState<Message | null>(null);

  // Mobile / Desktop Message Quick Action Popover
  const [activeActionMenuMsgId, setActiveActionMenuMsgId] = useState<string | null>(null);

  // In-Chat Search State
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchTerm, setChatSearchTerm] = useState('');

  // Audio Voice Note Recording & Playback State
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const [audioPlaybackTime, setAudioPlaybackTime] = useState<number>(0);
  const [audioTotalDuration, setAudioTotalDuration] = useState<number>(0);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const playbackTickerRef = useRef<any>(null);
  const mediaRecorderRef = useRef<any>(null);
  const audioChunksRef = useRef<any[]>([]);
  const recordingTimerRef = useRef<any>(null);
  const chatTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Attachment Drawer State
  const [showAttachmentMenu, setShowAttachmentMenu] = useState(false);
  const [showEmojiPickerFor, setShowEmojiPickerFor] = useState<string | null>(null);

  // Typing emulation indicator
  const [isTyping, setIsTyping] = useState(false);

  // Real Sanctuary community members loaded live from Firestore
  const [communityMembers, setCommunityMembers] = useState<any[]>([]);
  const [loadingMembers, setLoadingMembers] = useState<boolean>(true);

  // Explore search filter
  const [exploreFilter, setExploreFilter] = useState('');

  // Friends & Requests state
  const [friends, setFriends] = useState<string[]>(() => {
    try {
      const uid = myUser?.uid || 'guest';
      const saved = localStorage.getItem(`sanctuary_friends_${uid}`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [sentRequests, setSentRequests] = useState<string[]>(() => {
    try {
      const uid = myUser?.uid || 'guest';
      const saved = localStorage.getItem(`sanctuary_sent_reqs_${uid}`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 1. Live stream real users from Firestore
  useEffect(() => {
    if (!myUser?.uid || myUser.uid.startsWith('local_') || myUser.uid.startsWith('rest_') || !auth.currentUser) {
      setLoadingMembers(false);
      return;
    }
    setLoadingMembers(true);
    let unsubUsers: (() => void) | null = null;

    try {
      const usersQuery = query(collection(db, 'users'), orderBy('hasanat', 'desc'), limit(100));
      unsubUsers = onSnapshot(usersQuery, (snapshot) => {
        const members: any[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          if (docSnap.id === myUser?.uid) return;

          const name = data.displayName || data.name || 'Sanctuary Member';
          const initial = (name[0] || 'S').toUpperCase();
          const hasanat = Number(data.hasanat) || 0;
          const rank = data.rank || (hasanat > 500 ? 'Hafiz Candidate' : hasanat > 100 ? 'Devoted Seeker' : 'Sanctuary Seeker');
          const location = data.location || (data.country ? `${data.city ? data.city + ', ' : ''}${data.country}` : 'Sanctuary Global');
          const bio = data.bio || data.aboutMe || 'Dedicated to daily Quran memorization and sunnah.';
          const online = data.isOnline !== undefined ? !!data.isOnline : true;

          const colorIndex = (name.charCodeAt(0) || 0) % 5;
          const bgColors = [
            'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30',
            'bg-amber-500/20 text-amber-400 border border-amber-500/30',
            'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30',
            'bg-purple-500/20 text-purple-400 border border-purple-500/30',
            'bg-teal-500/20 text-teal-400 border border-teal-500/30'
          ];

          members.push({
            id: docSnap.id,
            name,
            email: data.email || '',
            photoURL: data.photoURL || '',
            location,
            rank,
            bio,
            hasanat,
            avatarBg: bgColors[colorIndex],
            initial,
            online
          });
        });

        setCommunityMembers(members);
        setLoadingMembers(false);
      }, (err) => {
        console.warn("Firestore users stream error:", err);
        setLoadingMembers(false);
      });
    } catch (e) {
      console.warn("Could not attach users listener", e);
      setLoadingMembers(false);
    }

    return () => {
      if (unsubUsers) unsubUsers();
    };
  }, [myUser?.uid]);

  // 2. Real-time Firestore friend requests listener (Incoming & Sent)
  useEffect(() => {
    if (!myUser?.uid || myUser.uid.startsWith('local_') || myUser.uid.startsWith('rest_') || !auth.currentUser) {
      const uid = myUser?.uid || 'guest';
      const saved = localStorage.getItem(`sanctuary_received_reqs_${uid}`);
      if (saved) {
        try { setPendingRequests(JSON.parse(saved)); } catch {}
      }
      return;
    }

    // A. Incoming requests
    const qIncoming = query(
      collection(db, 'friend_requests'),
      where('toId', '==', myUser.uid),
      where('status', '==', 'pending')
    );

    const unsubIncoming = onSnapshot(qIncoming, (snap) => {
      const reqs: ChatRequest[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data();
        reqs.push({
          id: docSnap.id,
          fromId: data.fromId,
          fromName: data.fromName || 'Sanctuary Member',
          fromPhoto: data.fromPhoto || '',
          toId: data.toId,
          status: data.status || 'pending',
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : (data.createdAt || new Date().toISOString())
        });
      });
      setPendingRequests(reqs);
    }, (err) => {
      console.warn("Incoming friend requests stream:", err);
    });

    // B. Sent requests
    const qSent = query(
      collection(db, 'friend_requests'),
      where('fromId', '==', myUser.uid),
      where('status', '==', 'pending')
    );

    const unsubSent = onSnapshot(qSent, (snap) => {
      const sentIds: string[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data();
        if (data.toId) sentIds.push(data.toId);
      });
      setSentRequests(sentIds);
    }, (err) => {
      console.warn("Sent friend requests stream:", err);
    });

    return () => {
      unsubIncoming();
      unsubSent();
    };
  }, [myUser?.uid]);

  // Save friends & sent requests
  const saveFriends = (newFriends: string[]) => {
    setFriends(newFriends);
    const uid = myUser?.uid || 'guest';
    localStorage.setItem(`sanctuary_friends_${uid}`, JSON.stringify(newFriends));
  };

  const saveSentRequests = (newSent: string[]) => {
    setSentRequests(newSent);
    const uid = myUser?.uid || 'guest';
    localStorage.setItem(`sanctuary_sent_reqs_${uid}`, JSON.stringify(newSent));
  };

  const saveReceivedRequests = (newReqs: ChatRequest[]) => {
    setPendingRequests(newReqs);
    const uid = myUser?.uid || 'guest';
    localStorage.setItem(`sanctuary_received_reqs_${uid}`, JSON.stringify(newReqs));
  };

  // Send friend request
  const handleSendFriendRequest = async (member: any) => {
    if (!myUser?.uid) return;
    if (friends.includes(member.id) || sentRequests.includes(member.id)) return;

    const nextSent = [...sentRequests, member.id];
    saveSentRequests(nextSent);
    if (addHasanat) addHasanat(1);

    const senderDisplayName =
      myUser.displayName || (myUser.email ? myUser.email.split('@')[0] : 'Sanctuary Member');

    try {
      const reqRef = await addDoc(collection(db, 'friend_requests'), {
        fromId: myUser.uid,
        fromName: senderDisplayName,
        fromPhoto: myUser.photoURL || '',
        toId: member.id,
        toName: member.name,
        status: 'pending',
        createdAt: serverTimestamp()
      });

      void notificationService.dispatchChatRequestNotification({
        recipientId: member.id,
        senderId: myUser.uid,
        senderName: senderDisplayName,
        requestId: reqRef.id,
      });

      showChatNotice(`Chat request sent to ${member.name}.`);
    } catch (e) {
      console.warn("Could not save friend request to Firestore, saved locally", e);
    }
  };

  // Cancel sent request
  const handleCancelSentRequest = async (memberId: string) => {
    const nextSent = sentRequests.filter(id => id !== memberId);
    saveSentRequests(nextSent);

    try {
      if (myUser?.uid) {
        const q = query(
          collection(db, 'friend_requests'),
          where('fromId', '==', myUser.uid),
          where('toId', '==', memberId),
          where('status', '==', 'pending')
        );
        const snap = await getDocs(q);
        snap.forEach(async (d) => {
          await deleteDoc(doc(db, 'friend_requests', d.id));
        });
      }
    } catch (e) {
      console.warn("Could not cancel friend request in Firestore", e);
    }
  };

  // Accept friend request
  const handleAcceptRequest = async (req: ChatRequest) => {
    const nextFriends = Array.from(new Set([...friends, req.fromId]));
    saveFriends(nextFriends);
    
    const nextReqs = pendingRequests.filter(r => r.id !== req.id);
    saveReceivedRequests(nextReqs);

    try {
      if (req.id && !req.id.startsWith('req_')) {
        await updateDoc(doc(db, 'friend_requests', req.id), {
          status: 'accepted',
          acceptedAt: serverTimestamp()
        });
      }
    } catch (e) {
      console.warn("Could not update friend request status", e);
    }

    // Create or open private chat room with this new friend
    const myUid = myUser?.uid || 'user';
    const sorted = [myUid, req.fromId].sort();
    const roomId = `direct_${sorted.join('_')}`;
    let existingRoom = rooms.find(r => r.id === roomId || (r.type === 'private' && (r.id === `private_${req.fromId}` || r.name === req.fromName)));

    if (!existingRoom) {
      existingRoom = {
        id: roomId,
        name: req.fromName,
        type: 'private',
        isBusiness: false,
        participants: [myUid, req.fromId],
        participantNames: {
          [req.fromId]: req.fromName,
          [myUid]: myUser?.displayName || 'Seeker'
        },
        participantPhotos: {
          [req.fromId]: req.fromPhoto || '',
          [myUid]: myUser?.photoURL || ''
        },
        lastMessage: '🤝 Friend request accepted! You are now connected in Habibi Chat.',
        updatedAt: new Date().toISOString()
      };
      const updatedRooms = [existingRoom, ...rooms];
      setRooms(updatedRooms);
      const localKey = `sanctuary_rooms_${myUser?.uid || 'guest'}`;
      localStorage.setItem(localKey, JSON.stringify(updatedRooms));

      // Persist to Firestore if authenticated
      if (myUser?.uid) {
        setDoc(doc(db, 'rooms', roomId), {
          id: roomId,
          name: req.fromName,
          type: 'private',
          isBusiness: false,
          participants: [myUid, req.fromId],
          participantNames: {
            [req.fromId]: req.fromName,
            [myUid]: myUser.displayName || 'Seeker'
          },
          participantPhotos: {
            [req.fromId]: req.fromPhoto || '',
            [myUid]: myUser.photoURL || ''
          },
          lastMessage: '🤝 Friend request accepted! You are now connected in Habibi Chat.',
          updatedAt: serverTimestamp(),
          createdBy: myUid
        }, { merge: true }).catch(err => console.warn("Could not save room to firestore:", err));
      }
    }

    if (myUser?.uid && req.fromId && !req.fromId.startsWith('local_')) {
      void notificationService.dispatchChatRequestAcceptedNotification({
        recipientId: req.fromId,
        accepterId: myUid,
        accepterName: myUser.displayName || (myUser.email ? myUser.email.split('@')[0] : 'Sanctuary Member'),
        roomId,
      });
    }

    setActiveRoom(existingRoom);
    setActiveTab('messages');
    setMobileViewState('chat');
    if (addHasanat) addHasanat(2);
  };

  // Decline request
  const handleDeclineRequest = async (reqId: string) => {
    const nextReqs = pendingRequests.filter(r => r.id !== reqId);
    saveReceivedRequests(nextReqs);

    try {
      if (reqId && !reqId.startsWith('req_')) {
        await deleteDoc(doc(db, 'friend_requests', reqId));
      }
    } catch (e) {
      console.warn("Could not delete declined friend request", e);
    }
  };

  // Start instant 1-on-1 private chat with any sanctuary member
  const handleStartDirectChat = (member: any) => {
    const myUid = myUser?.uid || 'user';
    const sorted = [myUid, member.id].sort();
    const roomId = `direct_${sorted.join('_')}`;
    let existing = rooms.find(r => r.id === roomId || (r.type === 'private' && (r.id === `private_${member.id}` || r.name === member.name)));

    if (!existing) {
      existing = {
        id: roomId,
        name: member.name,
        type: 'private',
        isBusiness: false,
        participants: [myUid, member.id],
        participantNames: {
          [member.id]: member.name,
          [myUid]: myUser?.displayName || 'Seeker'
        },
        participantPhotos: {
          [member.id]: member.photoURL || '',
          [myUid]: myUser?.photoURL || ''
        },
        lastMessage: 'As-salamu alaykum habibi! Let us share barakah and reflections.',
        updatedAt: new Date().toISOString()
      };
      const updatedRooms = [existing, ...rooms];
      setRooms(updatedRooms);
      const localKey = `sanctuary_rooms_${myUser?.uid || 'guest'}`;
      localStorage.setItem(localKey, JSON.stringify(updatedRooms));

      // Persist to Firestore if authenticated
      if (myUser?.uid) {
        setDoc(doc(db, 'rooms', roomId), {
          id: roomId,
          name: member.name,
          type: 'private',
          isBusiness: false,
          participants: [myUid, member.id],
          participantNames: {
            [member.id]: member.name,
            [myUid]: myUser.displayName || 'Seeker'
          },
          participantPhotos: {
            [member.id]: member.photoURL || '',
            [myUid]: myUser.photoURL || ''
          },
          lastMessage: 'As-salamu alaykum habibi! Let us share barakah and reflections.',
          updatedAt: serverTimestamp(),
          createdBy: myUid
        }, { merge: true }).catch(err => console.warn("Could not save direct chat room to firestore:", err));
      }
    }

    setActiveRoom(existing);
    setActiveTab('messages');
    setMobileViewState('chat');
  };

  const recognitionRef = useRef<any>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const getRoomName = (room: Room) => {
    if (room.id === 'group_firdaws_charity') return firdausConfig.groupTitle || room.name;
    if (room.type === 'group') return room.name;
    if (room.participantNames && myUser) {
      const otherId = room.participants?.find(uid => uid !== myUser.uid);
      if (otherId && room.participantNames[otherId]) {
        return room.participantNames[otherId];
      }
    }
    return room.name;
  };

  const getRoomPhoto = (room: Room) => {
    if (room.type === 'group') return null;
    if (room.participantPhotos && myUser) {
      const otherId = room.participants?.find(uid => uid !== myUser.uid);
      if (otherId && room.participantPhotos[otherId]) {
        return room.participantPhotos[otherId];
      }
    }
    return null;
  };

  // Check whether a room is in business mode (preserved permanently)
  const isBusinessRoom = (room: Room | null) => {
    if (!room) return false;
    return room.type === 'business' || !!room.isBusiness || room.id === 'group_firdaws_charity';
  };

  const isStarterSharedGroup = (room: Room | null) => {
    if (!room) return false;
    return ['group_firdaws_charity', 'group_general_circle', 'group_quran_study', 'group_market_trade'].includes(room.id);
  };

  const canManageRoom = (room: Room | null) => {
    if (!room || !myUser) return false;
    if (isAdmin) return true;
    if (room.id === 'group_firdaws_charity' && canModerateFirdaus) return true;
    if (room.isPartner || isStarterSharedGroup(room)) return false;
    if (room.type === 'private') {
      return !room.participants || room.participants.includes(myUser.uid);
    }
    return room.createdBy === myUser.uid;
  };

  const canDeleteRoom = (room: Room | null) => {
    if (!room || !myUser) return false;
    if (room.isPartner || room.id === 'group_firdaws_charity') return false;
    if (isStarterSharedGroup(room)) return isAdmin;
    if (isAdmin) return true;
    if (room.type === 'private') {
      return !room.participants || room.participants.includes(myUser.uid);
    }
    return room.createdBy === myUser.uid;
  };

  const canDeleteMessage = (msg: Message) => {
    if (!myUser) return false;
    if (activeRoom?.id === 'group_firdaws_charity' && canModerateFirdaus && msg.senderId !== 'partner_firdaus') {
      return true;
    }
    return msg.senderId === myUser.uid || isAdmin;
  };

  // Determine if a message has expired under the 48-hour disappearing policy
  const isMessageExpired = (msg: Message, room: Room | null) => {
    if (isBusinessRoom(room) || msg.isBusiness) return false;
    if (!msg.timestamp) return false;

    try {
      const timeMs = typeof msg.timestamp?.toDate === 'function' 
        ? msg.timestamp.toDate().getTime() 
        : (typeof msg.timestamp?.seconds === 'number' 
            ? msg.timestamp.seconds * 1000 
            : new Date(msg.timestamp).getTime());

      if (isNaN(timeMs)) return false;
      const ageMs = Date.now() - timeMs;
      return ageMs > DISAPPEARING_DURATION_MS;
    } catch (e) {
      return false;
    }
  };

  // Get remaining hours until a non-business message disappears
  const getMessageRemainingHours = (msg: Message, room: Room | null) => {
    if (isBusinessRoom(room) || msg.isBusiness) return null;
    if (!msg.timestamp) return '48h';

    try {
      const timeMs = typeof msg.timestamp?.toDate === 'function' 
        ? msg.timestamp.toDate().getTime() 
        : (typeof msg.timestamp?.seconds === 'number' 
            ? msg.timestamp.seconds * 1000 
            : new Date(msg.timestamp).getTime());

      if (isNaN(timeMs)) return '48h';
      const ageMs = Date.now() - timeMs;
      const remainingMs = Math.max(0, DISAPPEARING_DURATION_MS - ageMs);
      const hours = Math.ceil(remainingMs / (1000 * 60 * 60));
      return `${hours}h`;
    } catch (e) {
      return '48h';
    }
  };

  // Voice recognition hookup
  useEffect(() => {
    if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
      const SpeechRecognition = (window as any).webkitSpeechRecognition || (window as any).SpeechRecognition;
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.continuous = false;
      recognitionRef.current.interimResults = false;
      recognitionRef.current.lang = 'en-US';

      recognitionRef.current.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        if (activeRoom) {
          setNewMessage(prev => (prev ? prev + ' ' + transcript : transcript));
        } else if (activeTab === 'ummah' || activeTab === 'messages') {
          setSearchQuery(transcript);
        }
        setIsListening(false);
      };

      recognitionRef.current.onerror = () => setIsListening(false);
      recognitionRef.current.onend = () => setIsListening(false);
    }
  }, [activeRoom, activeTab, setSearchQuery]);

  const toggleListening = () => {
    if (isListening) {
      recognitionRef.current?.stop();
    } else {
      recognitionRef.current?.start();
      setIsListening(true);
    }
  };

  // Default rooms initialization
  useEffect(() => {
    const firdausCharityRoom: Room = { 
      id: 'group_firdaws_charity', 
      name: 'Firdaus Charity Organisation', 
      type: 'group', 
      lastMessage: '🌟 Official Partner: Empowering Lives, Shaping Futures. Join community relief updates.',
      isBusiness: false,
      isPartner: true,
      verified: true,
      description: 'Official Strategic Humanitarian Partner Hub — Empowering Lives, Shaping Futures. Official informational broadcast channel for charity updates, clean water wells, orphan sponsorship, and humanitarian relief.',
      createdBy: 'partner_firdaus',
      participants: myUser?.uid ? [myUser.uid, 'partner_firdaus'] : ['partner_firdaus']
    };

    const defaultStarterRooms: Room[] = [
      firdausCharityRoom,
      { 
        id: 'group_general_circle', 
        name: 'General Sanctuary Circle', 
        type: 'group', 
        lastMessage: 'Reflections and community unity',
        description: 'A global sanctuary circle for Muslims worldwide to exchange daily Islamic reminders, barakah reflections, and du’as.',
        isBusiness: false 
      },
      { 
        id: 'group_quran_study', 
        name: 'Quran Study & Reflections', 
        type: 'group', 
        lastMessage: 'Sharing deep insights and ayah ponderings',
        description: 'Tafsir discussion, memorization accountability, and deep ponderings over the holy verses.',
        isBusiness: false 
      },
      { 
        id: 'group_market_trade', 
        name: 'Suq Al-Mubaraki Trade & Business', 
        type: 'business', 
        lastMessage: 'Permanent escrow and Halal commerce receipts',
        description: 'Halal marketplace coordination and commerce discussions with permanent record keeping.',
        isBusiness: true 
      }
    ];

    const isBogusOrOldFirdawsRoom = (r: Room) => {
      const name = (r.name || '').toLowerCase();
      const id = (r.id || '').toLowerCase();
      if (id === 'group_firdaws_charity') return false; // keep official room
      if (name.includes('dawa') || name.includes('firdaws') || name.includes('firdaus') || id.includes('dawa') || (id.includes('firdaws') && id !== 'group_firdaws_charity')) {
        return true;
      }
      return false;
    };

    if (!myUser?.uid) {
      setRooms(defaultStarterRooms);
      if (!activeRoomRef.current) selectActiveRoom(defaultStarterRooms[0]);
      setLoading(false);
      return;
    }

    let publicRooms: Room[] = [];
    let privateRooms: Room[] = [];
    let publicReady = false;
    let privateReady = false;

    const getTimestampMillis = (ts: any): number => {
      if (!ts) return 0;
      if (typeof ts?.toMillis === 'function') return ts.toMillis();
      if (typeof ts?.toDate === 'function') return ts.toDate().getTime();
      if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
      const parsed = new Date(ts).getTime();
      return isNaN(parsed) ? 0 : parsed;
    };

    const syncMergedRooms = () => {
      const roomMap = new Map<string, Room>();
      [...publicRooms, ...privateRooms].forEach((r) => {
        if (r && r.id) {
          roomMap.set(r.id, r);
        }
      });

      const fetchedRooms = Array.from(roomMap.values());
      const filteredOther = fetchedRooms.filter(r => r.id !== 'group_firdaws_charity' && !isBogusOrOldFirdawsRoom(r));
      defaultStarterRooms.forEach(sr => {
        if (sr.id !== 'group_firdaws_charity' && !filteredOther.some(r => r.id === sr.id)) {
          filteredOther.push(sr);
        }
      });

      filteredOther.sort((a, b) => getTimestampMillis(b.updatedAt) - getTimestampMillis(a.updatedAt));

      const firdausLive = roomMap.get('group_firdaws_charity');
      const pinnedFirdaus = firdausLive ? { ...firdausCharityRoom, ...firdausLive, isPartner: true, verified: true } : firdausCharityRoom;
      const finalRooms = [pinnedFirdaus, ...filteredOther];

      setRooms(finalRooms);

      const requestedRoomId = requestedRoomIdRef.current;
      if (requestedRoomId) {
        const requestedMatch = finalRooms.find(r => r.id === requestedRoomId);
        if (requestedMatch) {
          selectActiveRoom(requestedMatch);
          setMobileViewState('chat');
          requestedRoomIdRef.current = null;
        }
      } else if (!activeRoomRef.current && finalRooms.length > 0) {
        selectActiveRoom(finalRooms[0]);
      } else if (activeRoomRef.current) {
        const currentActiveId = activeRoomRef.current.id;
        const matching = finalRooms.find(r => r.id === currentActiveId);
        if (matching) {
          selectActiveRoom(matching);
        }
      }
      if (publicReady || privateReady) {
        setLoading(false);
      }
    };

    const qPublic = query(
      collection(db, 'rooms'),
      where('type', 'in', ['group', 'business']),
      limit(60)
    );
    const qPrivate = query(
      collection(db, 'rooms'),
      where('participants', 'array-contains', myUser.uid),
      limit(60)
    );

    const unsubPublic = onSnapshot(qPublic, (snapshot) => {
      publicRooms = snapshot.docs.map(docSnap => ({
        id: docSnap.id,
        ...docSnap.data()
      })) as Room[];
      publicReady = true;
      syncMergedRooms();
    }, (err) => {
      console.warn("Firestore public rooms query error:", err);
      publicReady = true;
      syncMergedRooms();
    });

    const unsubPrivate = onSnapshot(qPrivate, (snapshot) => {
      privateRooms = snapshot.docs.map(docSnap => ({
        id: docSnap.id,
        ...docSnap.data()
      })) as Room[];
      privateReady = true;
      syncMergedRooms();
    }, (err) => {
      console.warn("Firestore private rooms query error:", err);
      privateReady = true;
      syncMergedRooms();
    });

    return () => {
      unsubPublic();
      unsubPrivate();
    };
  }, [myUser?.uid]);

  // Load and subscribe to active room messages with 48h filter
  useEffect(() => {
    if (!activeRoom) {
      setMessages([]);
      return;
    }

    const isLocalCompanionRoom = !myUser?.uid || myUser.uid.startsWith('local_') || myUser.uid.startsWith('rest_') || !auth.currentUser || activeRoom.id.startsWith('seeker_');

    // Simulated seeker companion bots & unauthenticated preview sessions remain local
    if (isLocalCompanionRoom) {
      const msgsKey = `sanctuary_msgs_${activeRoom.id}`;
      const stored = localStorage.getItem(msgsKey);
      if (stored) {
        try {
          const parsed: Message[] = JSON.parse(stored);
          // Apply 48-hour disappearing message filter for non-business
          const valid = parsed.filter(m => !isMessageExpired(m, activeRoom));
          setMessages(valid);
          if (valid.length !== parsed.length) {
            localStorage.setItem(msgsKey, JSON.stringify(valid));
          }
        } catch (e) {
          setMessages([]);
        }
      } else {
        // Starter greetings
        let starterText = activeRoom.isBusiness || activeRoom.type === 'business'
          ? '💼 Welcome to this Business & Trade channel. All agreements, receipts, and order negotiations here are permanently preserved.'
          : '⏱️ Welcome to this Sanctuary Circle. To keep memory light and spiritual, standard messages automatically disappear after 48 hours.';
        let starterSender = 'Sanctuary Guide';

        if (activeRoom.id === 'group_firdaws_charity' || activeRoom.isPartner) {
          starterSender = 'Firdaus Charity Organisation';
          starterText = '🌟 Assalamu Alaikum wa Rahmatullahi wa Barakatuh!\n\nWelcome to the official Firdaus Charity Organisation global group hub.\n\n"Empowering Lives, Shaping Futures"\n\nIn partnership with Muslim Habibi and its young student founders Kizza Hamza & Lubowa Sudais, we share verified humanitarian relief updates, clean water borehole projects in Uganda and East Africa, orphan educational sponsorships, and community du’as. All members are welcome to join, post messages, collaborate, and share your support for the Ummah!';
        }

        const starter: Message = {
          id: 'starter_' + Date.now(),
          senderId: activeRoom.id === 'group_firdaws_charity' ? 'partner_firdaus' : 'system',
          senderName: starterSender,
          text: starterText,
          timestamp: new Date().toISOString(),
          isBusiness: activeRoom.isBusiness || activeRoom.type === 'business'
        };
        setMessages([starter]);
        localStorage.setItem(msgsKey, JSON.stringify([starter]));
      }
      setTimeout(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      }, 100);
      return;
    }

    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    const scrollIfAppropriate = () => {
      setTimeout(() => {
        const el = scrollRef.current;
        if (!el) return;
        const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        if (shouldScrollToBottomRef.current || distFromBottom < 140) {
          el.scrollTop = el.scrollHeight;
          shouldScrollToBottomRef.current = false;
        }
      }, 60);
    };

    const ensureParentRoomForStarter = async () => {
      if (!isStarterSharedGroup(activeRoom)) return;
      try {
        const roomRef = doc(db, 'rooms', activeRoom.id);
        const roomSnap = await getDoc(roomRef);
        if (!roomSnap.exists() && auth.currentUser) {
          const safeType = activeRoom.id === 'group_firdaws_charity' ? 'group' : (activeRoom.type || 'group');
          await setDoc(roomRef, {
            id: activeRoom.id,
            name: (activeRoom.name || 'Sanctuary Circle').slice(0, 160),
            type: safeType,
            isBusiness: Boolean(activeRoom.isBusiness || safeType === 'business' || activeRoom.id === 'group_firdaws_charity'),
            ...(activeRoom.id === 'group_firdaws_charity' ? { isPartner: true, verified: true } : {}),
            lastMessage: (activeRoom.lastMessage || 'Welcome to the circle').slice(0, 500),
            updatedAt: serverTimestamp(),
          }, { merge: true });
        }
      } catch (err) {
        console.warn("Could not ensure starter room doc in Firestore:", err);
      }
    };

    const attachMessagesListener = () => {
      if (cancelled) return;
      const msgsQuery = query(
        collection(db, `rooms/${activeRoom.id}/messages`),
        orderBy('timestamp', 'asc'),
        limit(200)
      );

      unsubscribe = onSnapshot(msgsQuery, (snapshot) => {
        if (snapshot.empty && (activeRoom.id === 'group_firdaws_charity' || activeRoom.isPartner)) {
          const welcomeStarter: Message = {
            id: 'starter_firdaus_official',
            senderId: 'partner_firdaus',
            senderName: 'Firdaus Charity Organisation',
            text: '🌟 Assalamu Alaikum wa Rahmatullahi wa Barakatuh!\n\nWelcome to the official Firdaus Charity Organisation global group hub.\n\n"Empowering Lives, Shaping Futures"\n\nIn partnership with Muslim Habibi and student founders Kizza Hamza & Lubowa Sudais, this is our global community space for humanitarian relief updates, water well projects, orphan sponsorship, and community du’as. All members are welcome to share messages and support each other!',
            timestamp: new Date().toISOString(),
            isBusiness: false
          };
          setMessages([welcomeStarter]);
        } else {
          const fetched: Message[] = snapshot.docs.map(d => ({
            id: d.id,
            ...d.data()
          })) as Message[];

          // Filter out messages older than 48 hours for non-business chats
          const filtered = fetched.filter(m => !isMessageExpired(m, activeRoom));
          setMessages(filtered);
        }

        scrollIfAppropriate();
      }, (err) => {
        console.warn("Firestore messages fetch error:", err);
      });
    };

    void ensureParentRoomForStarter().then(() => {
      attachMessagesListener();
    });

    return () => {
      cancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, [activeRoom?.id, activeRoom?.isBusiness, activeRoom?.type, myUser?.uid]);

  // Send text, image, or audio message
  const handleSendMessage = async (e?: React.FormEvent, customPayload?: Partial<Message>) => {
    if (e) e.preventDefault();
    const textToSend = customPayload?.text !== undefined ? customPayload.text : newMessage;
    const imageToSend = customPayload?.imageUrl !== undefined ? customPayload.imageUrl : attachment;
    const audioToSend = customPayload?.audioUrl;
    const isBusinessMsg = customPayload?.isBusiness !== undefined ? customPayload.isBusiness : (isBusinessRoom(activeRoom));

    if ((!textToSend.trim() && !imageToSend && !audioToSend) || !activeRoom || !myUser) return;

    if (activeRoom.id === 'group_firdaws_charity' && !isFirdausAdmin) {
      if (isBannedInFirdaus) {
        showChatNotice('Your posting access to the Firdaus Charity group has been restricted by group admins.', 'error');
        return;
      }
      if (isMutedInFirdaus) {
        showChatNotice('You are currently muted in the Firdaus Charity group.', 'error');
        return;
      }
      if (firdausConfig.chatLocked) {
        showChatNotice('Broadcast-Only Mode is active. Only Firdaus Charity admins can post messages right now.', 'error');
        return;
      }
      if (firdausConfig.allowMediaInChat === false && (imageToSend || audioToSend)) {
        showChatNotice('Photos and voice notes are currently limited to Firdaus Charity admins.', 'error');
        return;
      }
      const slowSec = Number(firdausConfig.slowModeSeconds || 0);
      if (slowSec > 0) {
        const elapsedSec = Math.floor((Date.now() - lastFirdausMsgAtRef.current) / 1000);
        if (elapsedSec < slowSec) {
          showChatNotice(`Slow mode is active. Please wait ${slowSec - elapsedSec}s before sending another message.`, 'error');
          return;
        }
      }
      const blocked = Array.isArray(firdausConfig.blockedWords) ? firdausConfig.blockedWords : [];
      if (blocked.length > 0 && textToSend.trim()) {
        const normalized = textToSend.toLowerCase();
        const hit = blocked.some((word) => {
          const clean = String(word || '').trim().toLowerCase();
          return clean.length > 0 && normalized.includes(clean);
        });
        if (hit) {
          showChatNotice('Your message contains a word restricted by Firdaus Charity group guidelines.', 'error');
          return;
        }
      }
      lastFirdausMsgAtRef.current = Date.now();
    }

    const msgData: Message = {
      id: 'msg_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      senderId: myUser.uid,
      senderName: myUser.displayName || 'Anonymous Seeker',
      senderPhoto: myUser.photoURL || '',
      text: textToSend,
      timestamp: new Date().toISOString(),
      isBusiness: isBusinessMsg
    };

    if (imageToSend) msgData.imageUrl = imageToSend;
    if (audioToSend) {
      msgData.audioUrl = audioToSend;
      msgData.audioDuration = customPayload?.audioDuration || 3;
    }
    if (replyingTo) {
      msgData.replyTo = {
        id: replyingTo.id,
        senderName: replyingTo.senderName,
        text: replyingTo.text
      };
    }

    setNewMessage('');
    if (chatTextareaRef.current) {
      chatTextareaRef.current.style.height = 'auto';
    }
    setAttachment(null);
    setReplyingTo(null);
    setShowAttachmentMenu(false);

    const isGuestOrLocal =
      !myUser?.uid ||
      myUser.uid.startsWith('local_') ||
      myUser.uid.startsWith('rest_') ||
      !auth.currentUser ||
      activeRoom.id.startsWith('seeker_');

    if (isGuestOrLocal) {
      const msgsKey = `sanctuary_msgs_${activeRoom.id}`;
      const existingRaw = localStorage.getItem(msgsKey);
      const existing = existingRaw ? JSON.parse(existingRaw) : [];
      const updated = [...existing, msgData];
      localStorage.setItem(msgsKey, JSON.stringify(updated));
      setMessages(updated);

      const localRoomsKey = `sanctuary_rooms_${myUser?.uid || 'guest'}`;
      const prevRoomsRaw = localStorage.getItem(localRoomsKey);
      const prevRooms = prevRoomsRaw ? JSON.parse(prevRoomsRaw) : [];
      const existingIndex = prevRooms.findIndex((r: any) => r.id === activeRoom.id);

      const previewText = (audioToSend ? '🎙️ Voice Note' : (imageToSend ? '📷 Photo' : textToSend)).slice(0, 500);
      const updatedRoom = {
        ...activeRoom,
        lastMessage: previewText,
        updatedAt: new Date().toISOString()
      };

      if (existingIndex > -1) {
        prevRooms[existingIndex] = updatedRoom;
      } else {
        prevRooms.unshift(updatedRoom);
      }
      localStorage.setItem(localRoomsKey, JSON.stringify(prevRooms));
      setRooms(prev => prev.map(r => r.id === activeRoom.id ? updatedRoom : r));

      if (addHasanat) addHasanat(1);

      if (activeRoom.id === 'group_general_circle' || activeRoom.id === 'group_quran_study') {
        setIsTyping(true);
        setTimeout(() => {
          setIsTyping(false);
          const replies = [
            "MashaAllah, thank you for sharing your reflection, brother/sister!",
            "SubhanAllah, the beauty of the Ummah is in moments like this. JazakAllahu Khairan!",
            "May Allah grant you ease and accept your good deeds today."
          ];
          const autoMsg: Message = {
            id: 'bot_' + Date.now(),
            senderId: 'seeker_companion',
            senderName: 'Sister Yasmin',
            text: replies[Math.floor(Math.random() * replies.length)],
            timestamp: new Date().toISOString(),
            isBusiness: false
          };
          const nextWithBot = [...updated, autoMsg];
          localStorage.setItem(msgsKey, JSON.stringify(nextWithBot));
          setMessages(nextWithBot);
          if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }, 1600);
      }
      return;
    }

    // Real-time Firestore send (with immediate optimistic render & scroll)
    const activeAuthUid = auth.currentUser.uid;
    shouldScrollToBottomRef.current = true;
    setMessages(prev => [...prev, { ...msgData, senderId: activeAuthUid }]);
    setTimeout(() => {
      if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }, 30);

    try {
      const previewText = (audioToSend ? '🎙️ Voice Note' : (imageToSend ? '📷 Photo' : textToSend)).slice(0, 500);
      const safeType = activeRoom.id === 'group_firdaws_charity' ? 'group' : (activeRoom.type || 'group');
      const roomRef = doc(db, 'rooms', activeRoom.id);

      // Ensure parent room document exists in Firestore BEFORE writing to /rooms/{roomId}/messages
      // (Firestore rules require exists(/rooms/{roomId}) on message create)
      const roomSnap = await getDoc(roomRef).catch(() => null);
      if (!roomSnap || !roomSnap.exists()) {
        await setDoc(roomRef, {
          id: activeRoom.id,
          name: (activeRoom.name || 'Sanctuary Room').slice(0, 160),
          type: safeType,
          isBusiness: Boolean(activeRoom.isBusiness || safeType === 'business' || activeRoom.id === 'group_firdaws_charity'),
          ...(activeRoom.id === 'group_firdaws_charity' ? { isPartner: true, verified: true } : {}),
          lastMessage: previewText,
          lastSenderId: activeAuthUid,
          updatedAt: serverTimestamp()
        }, { merge: true });
      }

      const pushTag = `chat-msg-${activeRoom.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const payload: any = {
        senderId: activeAuthUid,
        senderName: String(msgData.senderName || 'Anonymous Seeker').slice(0, 120),
        senderPhoto: String(msgData.senderPhoto || '').slice(0, 290000),
        text: String(msgData.text || '').slice(0, 4000),
        pushTag,
        timestamp: serverTimestamp(),
        isBusiness: Boolean(msgData.isBusiness)
      };
      if (msgData.imageUrl) payload.imageUrl = msgData.imageUrl;
      if (msgData.audioUrl) {
        payload.audioUrl = msgData.audioUrl;
        payload.audioDuration = msgData.audioDuration;
      }
      if (msgData.replyTo) payload.replyTo = msgData.replyTo;

      await addDoc(collection(db, `rooms/${activeRoom.id}/messages`), payload);
      if (addHasanat) addHasanat(1);

      if (roomSnap && roomSnap.exists()) {
        await setDoc(roomRef, {
          name: (activeRoom.name || 'Sanctuary Room').slice(0, 160),
          type: safeType,
          lastMessage: previewText,
          lastSenderId: activeAuthUid,
          updatedAt: serverTimestamp()
        }, { merge: true }).catch(() => {});
      }

      const recipientIds = Array.isArray((activeRoom as any).participants)
        ? (activeRoom as any).participants.filter((pid: any) => typeof pid === 'string' && pid && pid !== activeAuthUid)
        : [];
      if (recipientIds.length > 0 && recipientIds.length <= 100) {
        void notificationService.dispatchChatMessageNotification({
          recipientIds,
          senderId: activeAuthUid,
          senderName: msgData.senderName || myUser.displayName || 'Sanctuary Member',
          text: previewText,
          roomId: activeRoom.id,
          roomName: activeRoom.name,
          isGroup: activeRoom.type !== 'private',
          tag: pushTag,
        });
      }
    } catch (err: any) {
      setMessages(prev => prev.filter(m => m.id !== msgData.id));
      if (customPayload?.text === undefined && textToSend) {
        setNewMessage(textToSend);
      }
      const errMsg = String(err?.message || '').toLowerCase();
      if (errMsg.includes('permission') || err?.code === 'permission-denied') {
        showChatNotice('Could not send message: please make sure you are signed in and have permission to post.', 'error');
      } else {
        showChatNotice('Failed to send message. Please check your connection and try again.', 'error');
      }
      try {
        handleFirestoreError(err, OperationType.CREATE, `rooms/${activeRoom.id}/messages`);
      } catch {
        // Structured FirestoreErrorInfo logged to console for diagnostics
      }
    }
  };

  // Toggle Room Mode (Business / Permanent vs 48h Ephemeral)
  const handleToggleRoomBusinessMode = async () => {
    if (!activeRoom) return;
    if (!canManageRoom(activeRoom)) {
      showChatNotice('Only administrators or group creators can change room mode.', 'error');
      return;
    }
    const nextBusiness = !isBusinessRoom(activeRoom);
    const updatedRoom: Room = {
      ...activeRoom,
      type: nextBusiness ? 'business' : (activeRoom.type === 'group' ? 'group' : 'private'),
      isBusiness: nextBusiness
    };

    setActiveRoom(updatedRoom);
    setRooms(prev => prev.map(r => r.id === activeRoom.id ? updatedRoom : r));

    // Update in LocalStorage
    const localRoomsKey = `sanctuary_rooms_${myUser?.uid || 'guest'}`;
    const prevRoomsRaw = localStorage.getItem(localRoomsKey);
    if (prevRoomsRaw) {
      const prevRooms = JSON.parse(prevRoomsRaw);
      const idx = prevRooms.findIndex((r: any) => r.id === activeRoom.id);
      if (idx > -1) {
        prevRooms[idx] = updatedRoom;
        localStorage.setItem(localRoomsKey, JSON.stringify(prevRooms));
      }
    }

    // Update in Firestore
    if (myUser?.uid && !activeRoom.id.startsWith('seeker_')) {
      try {
        await setDoc(doc(db, 'rooms', activeRoom.id), {
          type: updatedRoom.type,
          isBusiness: nextBusiness
        }, { merge: true });
      } catch (e) {}
    }

    // Post notice in chat
    const noticeText = nextBusiness 
      ? '💼 Mode changed to Business & Trade: All messages in this conversation are now permanently archived.'
      : '⏱️ Mode changed to Ephemeral: Messages in this conversation will automatically disappear after 48 hours.';
    
    handleSendMessage(undefined, { text: noticeText, isBusiness: true });
  };

  // Delete an individual message
  const handleDeleteMessage = (msg: Message, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!activeRoom || !myUser) return;
    if (!canDeleteMessage(msg)) {
      showChatNotice('You can only delete your own messages.', 'error');
      return;
    }

    setPendingConfirm({
      title: 'Delete Message',
      message: 'Permanently delete this message from the conversation?',
      confirmLabel: 'Delete',
      onConfirm: async () => {
        setMessages(prev => {
          const next = prev.filter(m => m.id !== msg.id);
          localStorage.setItem(`sanctuary_msgs_${activeRoom.id}`, JSON.stringify(next));
          return next;
        });

        if (myUser?.uid && !activeRoom.id.startsWith('seeker_') && !msg.id.startsWith('msg_')) {
          try {
            await deleteDoc(doc(db, `rooms/${activeRoom.id}/messages`, msg.id));
          } catch (err) {
            console.warn("Error deleting message from Firestore:", err);
          }
        }
        showChatNotice('Message deleted.');
      }
    });
  };

  // Clear entire conversation history in active room
  const handleClearChatHistory = () => {
    if (!activeRoom || !myUser) return;
    if (!canManageRoom(activeRoom)) {
      showChatNotice('Only administrators or room owners can clear shared group history.', 'error');
      return;
    }

    setPendingConfirm({
      title: 'Clear Chat History',
      message: `Are you sure you want to clear all message history in "${getRoomName(activeRoom)}"?`,
      confirmLabel: 'Clear History',
      onConfirm: async () => {
        setMessages([]);
        localStorage.removeItem(`sanctuary_msgs_${activeRoom.id}`);

        if (myUser?.uid && !activeRoom.id.startsWith('seeker_')) {
          try {
            const msgsSnap = await getDocs(collection(db, `rooms/${activeRoom.id}/messages`));
            const delPromises = msgsSnap.docs.map(d => deleteDoc(doc(db, `rooms/${activeRoom.id}/messages`, d.id)));
            await Promise.all(delPromises);
            await setDoc(doc(db, 'rooms', activeRoom.id), {
              lastMessage: 'Chat cleared'
            }, { merge: true });
          } catch (e) {}
        }
        showChatNotice('Conversation history cleared.');
      }
    });
  };

  // Delete / leave active chat room
  const handleDeleteRoom = (roomToDelete: Room, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!myUser) return;
    if (!canDeleteRoom(roomToDelete)) {
      showChatNotice('Official and shared starter circles can only be removed by an administrator.', 'error');
      return;
    }
    const name = getRoomName(roomToDelete);

    setPendingConfirm({
      title: 'Delete Conversation',
      message: `Delete chat "${name}"? All history in this room will be removed.`,
      confirmLabel: 'Delete Chat',
      onConfirm: async () => {
        setRooms(prev => prev.filter(r => r.id !== roomToDelete.id));
        if (activeRoom?.id === roomToDelete.id) {
          selectActiveRoom(null);
          setMessages([]);
          setMobileViewState('list');
        }

        const localRoomsKey = `sanctuary_rooms_${myUser.uid || 'guest'}`;
        const saved = localStorage.getItem(localRoomsKey);
        if (saved) {
          const parsed = JSON.parse(saved).filter((r: any) => r.id !== roomToDelete.id);
          localStorage.setItem(localRoomsKey, JSON.stringify(parsed));
        }
        localStorage.removeItem(`sanctuary_msgs_${roomToDelete.id}`);

        if (myUser?.uid && !roomToDelete.id.startsWith('seeker_')) {
          try {
            await deleteDoc(doc(db, 'rooms', roomToDelete.id));
          } catch (e) {}
        }
        showChatNotice(`"${name}" removed.`);
      }
    });
  };

  // Toggle emoji reaction on message
  const handleToggleReaction = async (msg: Message, emoji: string) => {
    if (!myUser || !activeRoom) return;
    const currentReactions = msg.reactions || {};
    const usersForEmoji = currentReactions[emoji] || [];
    const hasReacted = usersForEmoji.includes(myUser.uid);

    const nextUsers = hasReacted 
      ? usersForEmoji.filter(u => u !== myUser.uid) 
      : [...usersForEmoji, myUser.uid];

    const nextReactions = { ...currentReactions };
    if (nextUsers.length > 0) {
      nextReactions[emoji] = nextUsers;
    } else {
      delete nextReactions[emoji];
    }

    const updatedMessages = messages.map(m => m.id === msg.id ? { ...m, reactions: nextReactions } : m);
    setMessages(updatedMessages);
    setShowEmojiPickerFor(null);

    const msgsKey = `sanctuary_msgs_${activeRoom.id}`;
    localStorage.setItem(msgsKey, JSON.stringify(updatedMessages));

    if (myUser?.uid && !activeRoom.id.startsWith('seeker_') && !msg.id.startsWith('msg_')) {
      try {
        await updateDoc(doc(db, `rooms/${activeRoom.id}/messages`, msg.id), {
          reactions: nextReactions
        });
      } catch (e) {}
    }
  };

  // Pinned message toggle
  const handleTogglePinMessage = async (msg: Message) => {
    if (!activeRoom) return;
    if (!canManageRoom(activeRoom)) {
      showChatNotice('Only administrators or room owners can pin messages in shared groups.', 'error');
      return;
    }
    const nextPinned = activeRoom.pinnedMessage?.id === msg.id ? null : msg;
    const updatedRoom = { ...activeRoom, pinnedMessage: nextPinned };
    setActiveRoom(updatedRoom);
    setRooms(prev => prev.map(r => r.id === activeRoom.id ? updatedRoom : r));

    if (myUser?.uid && !activeRoom.id.startsWith('seeker_')) {
      try {
        await setDoc(doc(db, 'rooms', activeRoom.id), {
          pinnedMessage: nextPinned
        }, { merge: true });
      } catch (e) {}
    }
  };

  // Forward message to another room
  const handleForwardMessage = async (targetRoomId: string, msgToForward: Message) => {
    if (!myUser) return;
    
    const authUid = auth.currentUser?.uid || myUser.uid;
    const forwardPayload: any = {
      text: String(msgToForward.text || '').slice(0, 4000),
      senderId: authUid,
      senderName: String(myUser.displayName || 'Believer').slice(0, 120),
      senderPhoto: String(myUser.photoURL || '').slice(0, 290000),
      forwardedFrom: String(msgToForward.senderName || 'Believer').slice(0, 120),
      timestamp: serverTimestamp(),
      reactions: {}
    };

    if (msgToForward.imageUrl) forwardPayload.imageUrl = msgToForward.imageUrl;
    if (msgToForward.audioUrl) {
      forwardPayload.audioUrl = msgToForward.audioUrl;
      forwardPayload.audioDuration = msgToForward.audioDuration;
    }

    // Save to Firestore if connected
    if (auth.currentUser && !targetRoomId.startsWith('seeker_')) {
      try {
        const targetRoomRef = doc(db, 'rooms', targetRoomId);
        const targetRoomSnap = await getDoc(targetRoomRef).catch(() => null);
        if (!targetRoomSnap || !targetRoomSnap.exists()) {
          const targetRoomObj = rooms.find(r => r.id === targetRoomId);
          const safeTargetType = targetRoomId === 'group_firdaws_charity' ? 'group' : (targetRoomObj?.type || 'group');
          await setDoc(targetRoomRef, {
            id: targetRoomId,
            name: (targetRoomObj?.name || 'Sanctuary Room').slice(0, 160),
            type: safeTargetType,
            ...(targetRoomId === 'group_firdaws_charity' ? { isPartner: true, verified: true, isBusiness: true } : {}),
            lastMessage: `Forwarded: ${(msgToForward.text || 'Media').slice(0, 30)}`,
            lastSenderId: authUid,
            updatedAt: serverTimestamp(),
          }, { merge: true });
        }
        const targetRoomObj = rooms.find(r => r.id === targetRoomId);
        const fwdPushTag = `chat-msg-${targetRoomId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        await addDoc(collection(db, `rooms/${targetRoomId}/messages`), {
          ...forwardPayload,
          pushTag: fwdPushTag,
        });
        await updateDoc(targetRoomRef, {
          lastMessage: `Forwarded: ${(msgToForward.text || 'Media').slice(0, 30)}`,
          lastSenderId: authUid,
          updatedAt: serverTimestamp()
        }).catch(() => {});
        const fwdRecipients = Array.isArray((targetRoomObj as any)?.participants)
          ? (targetRoomObj as any).participants.filter((pid: any) => typeof pid === 'string' && pid && pid !== authUid)
          : [];
        if (fwdRecipients.length > 0 && fwdRecipients.length <= 100) {
          void notificationService.dispatchChatMessageNotification({
            recipientIds: fwdRecipients,
            senderId: authUid,
            senderName: myUser.displayName || 'Sanctuary Member',
            text: `Forwarded: ${(msgToForward.text || (msgToForward.audioUrl ? '🎤 Voice message' : msgToForward.imageUrl ? '📷 Photo' : 'Media')).slice(0, 120)}`,
            roomId: targetRoomId,
            roomName: targetRoomObj?.name,
            isGroup: targetRoomObj?.type !== 'private',
            tag: fwdPushTag,
          });
        }
      } catch (err) {
        console.warn("Firestore forward fallback:", err);
      }
    }

    // Save to LocalStorage
    try {
      const targetKey = `sanctuary_msgs_${targetRoomId}`;
      const existingStr = localStorage.getItem(targetKey);
      const existingList = existingStr ? JSON.parse(existingStr) : [];
      const localForwardMsg = {
        ...forwardPayload,
        id: 'fwd_' + Date.now(),
        timestamp: new Date().toISOString()
      };
      localStorage.setItem(targetKey, JSON.stringify([...existingList, localForwardMsg]));
    } catch (e) {}

    // If currently in the target room, append to state
    if (activeRoom && activeRoom.id === targetRoomId) {
      setMessages(prev => [...prev, {
        ...forwardPayload,
        id: 'fwd_' + Date.now(),
        timestamp: new Date().toISOString()
      }]);
    }
  };

  // Clean up audio recording and playback resources on unmount
  useEffect(() => {
    return () => {
      try {
        if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
        if (playbackTickerRef.current) clearInterval(playbackTickerRef.current);
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
        if (currentAudioRef.current) {
          currentAudioRef.current.pause();
          currentAudioRef.current = null;
        }
        NativeAudioBridge.stopUrlNative();
      } catch {}
    };
  }, []);

  // Image Upload handler
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 800000) {
      showChatNotice("Image exceeds 800KB. Please select a smaller photo.", "error");
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setAttachment(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  // Start Audio Voice Note Recording
  const handleStartAudioRecording = async () => {
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mediaRecorder = new MediaRecorder(stream);
        mediaRecorderRef.current = mediaRecorder;
        audioChunksRef.current = [];

        mediaRecorder.ondataavailable = (event) => {
          if (event.data.size > 0) audioChunksRef.current.push(event.data);
        };

        mediaRecorder.onstop = () => {
          const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
          const reader = new FileReader();
          reader.onloadend = () => {
            const base64Audio = reader.result as string;
            handleSendMessage(undefined, {
              audioUrl: base64Audio,
              audioDuration: recordingSeconds || 4,
              text: '🎙️ Voice Note'
            });
          };
          reader.readAsDataURL(audioBlob);
          stream.getTracks().forEach(track => track.stop());
        };

        mediaRecorder.start();
        setIsRecordingAudio(true);
        setRecordingSeconds(0);
        recordingTimerRef.current = setInterval(() => {
          setRecordingSeconds(s => s + 1);
        }, 1000);
      } else {
        // Fallback simulation
        setIsRecordingAudio(true);
        setRecordingSeconds(0);
        recordingTimerRef.current = setInterval(() => {
          setRecordingSeconds(s => s + 1);
        }, 1000);
      }
    } catch (err) {
      console.warn("Microphone access denied or simulated:", err);
      // Simulated voice note
      setIsRecordingAudio(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds(s => s + 1);
      }, 1000);
    }
  };

  const handleStopAudioRecording = () => {
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      // Simulated voice note payload
      handleSendMessage(undefined, {
        audioUrl: 'simulated_audio_note',
        audioDuration: recordingSeconds || 5,
        text: '🎙️ Voice Note'
      });
    }
    setIsRecordingAudio(false);
  };

  const handleCancelAudioRecording = () => {
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.onstop = null;
      try {
        mediaRecorderRef.current.stream?.getTracks().forEach((t: MediaStreamTrack) => t.stop());
      } catch {}
      mediaRecorderRef.current.stop();
    }
    setIsRecordingAudio(false);
    setRecordingSeconds(0);
  };

  // Playback of Voice Notes
  const handlePlayVoiceNote = (msgId: string, audioUrl?: string, defaultDuration: number = 4) => {
    if (playingAudioId === msgId) {
      if (currentAudioRef.current) {
        currentAudioRef.current.pause();
        currentAudioRef.current = null;
      }
      NativeAudioBridge.stopUrlNative();
      if (playbackTickerRef.current) {
        clearInterval(playbackTickerRef.current);
        playbackTickerRef.current = null;
      }
      setPlayingAudioId(null);
      return;
    }

    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current = null;
    }
    NativeAudioBridge.stopUrlNative();
    if (playbackTickerRef.current) {
      clearInterval(playbackTickerRef.current);
      playbackTickerRef.current = null;
    }

    setPlayingAudioId(msgId);
    setAudioPlaybackTime(0);
    setAudioTotalDuration(defaultDuration);

    const isPlayableAudio =
      Boolean(audioUrl) &&
      (audioUrl!.startsWith('data:audio') ||
        audioUrl!.startsWith('blob:') ||
        audioUrl!.startsWith('http://') ||
        audioUrl!.startsWith('https://'));

    if (audioUrl && isPlayableAudio) {
      const resolvedUrl = getAudioStreamUrl(audioUrl);
      const tryNativeOrFallback = () => {
        if (NativeAudioBridge.isAndroidNative() && resolvedUrl.startsWith('http')) {
          const started = NativeAudioBridge.playUrlNative(resolvedUrl, {
            volume: 1.0,
            onEnd: () => {
              setPlayingAudioId(null);
              setAudioPlaybackTime(0);
            },
            onError: () => startFallbackPlayback(msgId, defaultDuration),
          });
          if (started) return;
        }
        startFallbackPlayback(msgId, defaultDuration);
      };

      try {
        const audio = new Audio(resolvedUrl);
        audio.setAttribute('playsinline', 'true');
        audio.preload = 'auto';
        currentAudioRef.current = audio;

        audio.onloadedmetadata = () => {
          if (audio.duration && !isNaN(audio.duration)) {
            setAudioTotalDuration(Math.round(audio.duration));
          }
        };

        audio.ontimeupdate = () => {
          setAudioPlaybackTime(Math.floor(audio.currentTime));
        };

        audio.onended = () => {
          setPlayingAudioId(null);
          setAudioPlaybackTime(0);
          currentAudioRef.current = null;
        };

        audio.onerror = () => {
          tryNativeOrFallback();
        };

        audio.play().catch(err => {
          console.warn("HTML5 voice note playback failed, trying native fallback:", err);
          tryNativeOrFallback();
        });
      } catch {
        tryNativeOrFallback();
      }
    } else {
      startFallbackPlayback(msgId, defaultDuration);
    }
  };

  const startFallbackPlayback = (msgId: string, duration: number) => {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        const ctx = new AudioContextClass();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(520, ctx.currentTime);
        gain.gain.setValueAtTime(0.04, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.3);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.3);
      }
    } catch {}

    let elapsed = 0;
    playbackTickerRef.current = setInterval(() => {
      elapsed += 1;
      setAudioPlaybackTime(elapsed);
      if (elapsed >= duration) {
        clearInterval(playbackTickerRef.current);
        playbackTickerRef.current = null;
        setPlayingAudioId(null);
        setAudioPlaybackTime(0);
      }
    }, 1000);
  };

  // Quick Share Dua / Ayah card
  const handleShareDuaCard = (duaText: string, title: string) => {
    handleSendMessage(undefined, {
      text: `✨ [Spiritual Reflection: ${title}]\n\n"${duaText}"\n\n— Shared from Habibi Sanctuary`
    });
  };

  // Quick Share Market Trade Reference
  const handleShareMarketItem = () => {
    handleSendMessage(undefined, {
      text: `🛍️ [Suq Al-Mubaraki Inquiry]\n\nI would like to trade / inquire regarding your listed goods. Let's agree on terms and Noor Coin transfer.`,
      isBusiness: true
    });
  };

  // Create Group with Selected Participants
  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim() || !myUser) return;

    const allParticipantUids = Array.from(new Set([myUser.uid, ...selectedGroupMembers]));
    
    // Map participant names and photos
    const participantNames: { [uid: string]: string } = {
      [myUser.uid]: myUser.displayName || 'You'
    };
    const participantPhotos: { [uid: string]: string } = {
      [myUser.uid]: myUser.photoURL || ''
    };

    allParticipantUids.forEach(uid => {
      const member = communityMembers.find(m => m.id === uid);
      if (member) {
        participantNames[uid] = member.name;
        if (member.photoURL) participantPhotos[uid] = member.photoURL;
      }
    });

    const isBiz = isGroupBusiness || groupCategory === 'business';

    const newRoom: Room = {
      id: 'group_' + Date.now(),
      name: newGroupName.trim(),
      description: groupDescription.trim() || undefined,
      category: groupCategory,
      type: isBiz ? 'business' : 'group',
      isBusiness: isBiz,
      participants: allParticipantUids,
      participantNames,
      participantPhotos,
      updatedAt: new Date().toISOString(),
      createdBy: myUser.uid,
      lastMessage: isBiz 
        ? `💼 Business Channel Opened with ${allParticipantUids.length} member(s)` 
        : `Group created with ${allParticipantUids.length} member(s)`
    };

    setRooms(prev => [newRoom, ...prev]);
    setActiveRoom(newRoom);
    setShowCreateGroup(false);
    setNewGroupName('');
    setGroupDescription('');
    setSelectedGroupMembers([]);
    setIsGroupBusiness(false);
    setGroupCategory('community');

    // Local persistence
    const localKey = `sanctuary_rooms_${myUser?.uid || 'guest'}`;
    try {
      const existingSaved = JSON.parse(localStorage.getItem(localKey) || '[]');
      localStorage.setItem(localKey, JSON.stringify([newRoom, ...existingSaved]));
    } catch {}

    if (myUser?.uid) {
      try {
        const roomDocRef = await addDoc(collection(db, 'rooms'), {
          name: newRoom.name,
          description: newRoom.description || '',
          category: newRoom.category || 'community',
          type: newRoom.type,
          isBusiness: newRoom.isBusiness,
          participants: allParticipantUids,
          participantNames,
          participantPhotos,
          updatedAt: serverTimestamp(),
          createdBy: myUser.uid,
          lastMessage: newRoom.lastMessage
        });

        // Add inaugural message
        const initPushTag = `chat-msg-${roomDocRef.id}-${Date.now()}`;
        const initText = `👋 Assalamu Alaikum! Welcome everyone to "${newRoom.name}". This group has ${allParticipantUids.length} participant(s).`;
        await addDoc(collection(db, `rooms/${roomDocRef.id}/messages`), {
          senderId: myUser.uid,
          senderName: myUser.displayName || 'Group Creator',
          text: initText,
          pushTag: initPushTag,
          timestamp: serverTimestamp(),
          isBusiness: newRoom.isBusiness
        });
        const invited = allParticipantUids.filter((pid) => pid && pid !== myUser.uid);
        if (invited.length > 0) {
          void notificationService.dispatchChatMessageNotification({
            recipientIds: invited,
            senderId: myUser.uid,
            senderName: myUser.displayName || 'Group Creator',
            text: initText,
            roomId: roomDocRef.id,
            roomName: newRoom.name,
            isGroup: true,
            tag: initPushTag,
          });
        }
      } catch (e) {
        console.warn("Could not persist group room to Firestore:", e);
      }
    }
  };

  // Add more members to the currently active group
  const handleAddMembersToActiveRoom = async () => {
    if (
      !activeRoom || 
      addMembersSelected.length === 0 || 
      !myUser || 
      activeRoom.id === 'group_firdaws_charity' || 
      activeRoom.isPartner || 
      activeRoom.name?.toLowerCase().includes('firdauws') || 
      activeRoom.name?.toLowerCase().includes('firdaus')
    ) {
      setShowAddMembersModal(false);
      setAddMembersSelected([]);
      return;
    }
    
    const existingParticipants = activeRoom.participants || [myUser.uid];
    const updatedParticipants = Array.from(new Set([...existingParticipants, ...addMembersSelected]));
    
    const updatedNames = { ...(activeRoom.participantNames || {}) };
    const updatedPhotos = { ...(activeRoom.participantPhotos || {}) };
    
    addMembersSelected.forEach(uid => {
      const member = communityMembers.find(m => m.id === uid);
      if (member) {
        updatedNames[uid] = member.name;
        if (member.photoURL) updatedPhotos[uid] = member.photoURL;
      }
    });

    const updatedRoom: Room = {
      ...activeRoom,
      participants: updatedParticipants,
      participantNames: updatedNames,
      participantPhotos: updatedPhotos,
      lastMessage: `Added ${addMembersSelected.length} new participant(s)`
    };

    setActiveRoom(updatedRoom);
    setRooms(prev => prev.map(r => r.id === activeRoom.id ? updatedRoom : r));
    setShowAddMembersModal(false);
    setAddMembersSelected([]);

    if (auth.currentUser && myUser?.uid && !myUser.uid.startsWith('local_') && !myUser.uid.startsWith('rest_') && !activeRoom.id.startsWith('group_firdaws') && !activeRoom.id.startsWith('group_general')) {
      try {
        await updateDoc(doc(db, 'rooms', activeRoom.id), {
          participants: updatedParticipants,
          participantNames: updatedNames,
          participantPhotos: updatedPhotos,
          updatedAt: serverTimestamp(),
          lastMessage: updatedRoom.lastMessage
        });

        await addDoc(collection(db, `rooms/${activeRoom.id}/messages`), {
          senderId: myUser.uid,
          senderName: 'System',
          type: 'system',
          text: `👥 ${myUser.displayName || 'A participant'} added ${addMembersSelected.length} new member(s) to this group.`,
          timestamp: serverTimestamp(),
          isBusiness: activeRoom.isBusiness
        });
      } catch (err) {
        console.warn("Could not update room participants in Firestore:", err);
      }
    }
  };

  // Filter messages by in-chat search
  const displayedMessages = messages.filter(m => {
    if (!chatSearchTerm.trim()) return true;
    const term = chatSearchTerm.toLowerCase();
    return m.text?.toLowerCase().includes(term) || m.senderName?.toLowerCase().includes(term);
  });

  const availableEmojis = ['❤️', '🤲', '👍', '🔥', '🌙', '🕌', '👏', '⭐'];

  useEffect(() => {
    setShowRoomMenu(false);
    setSelectedMessageId(null);
    setShowEmojiPickerFor(null);
    setShowAttachmentMenu(false);
  }, [activeRoom?.id]);

  useEffect(() => {
    if (!showRoomMenu) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (roomMenuRef.current && !roomMenuRef.current.contains(event.target as Node)) {
        setShowRoomMenu(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setShowRoomMenu(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleEscape, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleEscape, true);
    };
  }, [showRoomMenu]);

  if (!myUser) return null;

  return (
    <div className={`flex relative font-sans w-full max-w-full min-w-0 md:h-[calc(100dvh-104px)] md:min-h-[580px] md:max-h-[860px] md:rounded-2xl md:border md:border-white/10 md:bg-brand-sidebar/45 md:shadow-xl md:overflow-hidden ${isKeyboardOpen && mobileViewState === 'chat' ? 'h-[calc(100dvh-74px)] min-h-0' : 'h-[calc(100dvh-132px)] min-h-[440px]'}`}>
      {chatNotice && (
        <div
          className={`fixed bottom-24 left-1/2 -translate-x-1/2 z-[150] px-4 py-2.5 rounded-xl border shadow-xl text-xs font-semibold backdrop-blur-md ${
            chatNotice.tone === 'error'
              ? 'bg-red-950/95 border-red-500/40 text-red-200'
              : 'bg-brand-depth/95 border-brand-primary/40 text-app-text'
          }`}
        >
          {chatNotice.text}
        </div>
      )}
      
      {/* 1. Left Sidebar Panel */}
      <div className={`w-full md:w-80 lg:w-84 md:border-r border-white/10 flex flex-col shrink-0 min-h-0 ${mobileViewState === 'chat' ? 'hidden md:flex' : 'flex'}`}>
        
        {/* Habibi Chat Sidebar Header */}
        <div className="px-4 py-3.5 flex items-center justify-between gap-3 shrink-0 border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-brand-primary/20 border border-brand-primary/35 flex items-center justify-center text-brand-primary font-bold text-sm overflow-hidden shrink-0">
              {myUser.photoURL ? (
                <img src={myUser.photoURL} alt="" className="w-full h-full object-cover" />
              ) : (
                myUser.displayName?.[0] || 'U'
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-app-text leading-tight truncate">
                Habibi Chat
              </h2>
              <p className="text-xs text-app-text-muted leading-tight mt-0.5 tabular-nums truncate">
                Online · {friends.length} {friends.length === 1 ? 'friend' : 'friends'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowCreateGroup(true)}
            className="w-10 h-10 rounded-xl bg-brand-primary/15 border border-brand-primary/30 text-brand-primary hover:bg-brand-primary hover:text-brand-depth flex items-center justify-center transition-colors cursor-pointer shrink-0"
            title="New group or channel"
            aria-label="New group or channel"
          >
            <Plus size={18} />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-3 py-2.5 border-b border-white/10 shrink-0">
          <div className="p-1 rounded-xl bg-white/[0.04] border border-white/10 grid grid-cols-3 gap-1">
            {[
              { id: 'messages', label: 'Chats', icon: MessageCircle },
              { id: 'ummah', label: 'Explore', icon: Globe },
              { id: 'requests', label: 'Requests', icon: Inbox, count: pendingRequests.length }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-brand-primary text-brand-depth shadow-sm font-bold'
                    : 'text-app-text-muted hover:text-app-text hover:bg-white/[0.04]'
                }`}
              >
                <tab.icon size={14} className="shrink-0" />
                <span className="truncate">{tab.label}</span>
                {tab.count ? (
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none tabular-nums ${
                    activeTab === tab.id ? 'bg-brand-depth/20 text-brand-depth' : 'bg-red-500 text-white'
                  }`}>
                    {tab.count}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </div>

        {/* Sidebar Chat List */}
        <div className="flex-1 overflow-y-auto no-scrollbar">
          {activeTab === 'messages' && (
            <div className="p-2 space-y-0.5">
              {rooms.map(room => {
                const isActive = activeRoom?.id === room.id;
                const isBiz = isBusinessRoom(room);
                const isPartner = room.id === 'group_firdaws_charity' || room.isPartner;
                return (
                  <div key={room.id} className="relative group/room">
                    <button
                      type="button"
                      onClick={() => {
                        selectActiveRoom(room);
                        setMobileViewState('chat');
                      }}
                      className={`w-full text-left rounded-xl px-3 py-3 transition-colors flex items-center gap-3 cursor-pointer border ${
                        canDeleteRoom(room) ? 'pr-11' : 'pr-3'
                      } ${
                        isActive
                          ? 'bg-brand-primary/14 border-brand-primary/30'
                          : 'bg-transparent border-transparent hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className={`relative w-11 h-11 rounded-full border flex items-center justify-center shrink-0 overflow-hidden ${
                        isPartner
                          ? 'bg-emerald-950/80 border-brand-primary/45 text-brand-primary p-1.5'
                          : 'bg-white/[0.05] border-white/10 text-brand-primary'
                      }`}>
                        {isPartner ? (
                          <FirdawsLogo variant="icon" size="sm" dark={true} className="w-full h-full object-contain" />
                        ) : room.type === 'business' || isBiz ? (
                          <Briefcase size={19} className="text-brand-primary" />
                        ) : room.type === 'group' ? (
                          <Users size={19} className="text-brand-primary" />
                        ) : (
                          getRoomPhoto(room) ? (
                            <img src={getRoomPhoto(room)} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <UserIcon size={19} className="text-app-text-dim" />
                          )
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="font-semibold text-sm text-app-text truncate">{getRoomName(room)}</p>
                            {room.verified || isPartner ? (
                              <span className="shrink-0 text-brand-primary" title="Verified Official Partner">
                                <ShieldCheck size={13} className="fill-brand-primary/20 text-brand-primary" />
                              </span>
                            ) : null}
                          </div>
                          <span className="text-[11px] shrink-0 font-medium tabular-nums text-app-text-dim">
                            {isPartner ? (
                              <span className="text-brand-primary">Partner</span>
                            ) : isBiz ? (
                              <span className="text-brand-primary">Business</span>
                            ) : room.type === 'group' && room.participants && room.participants.length > 1 ? (
                              `${room.participants.length} members`
                            ) : (
                              'Now'
                            )}
                          </span>
                        </div>
                        <p className="text-xs text-app-text-muted truncate mt-0.5">
                          {room.lastMessage || 'Tap to send a message...'}
                        </p>
                      </div>
                    </button>

                    {canDeleteRoom(room) && (
                      <button
                        type="button"
                        onClick={(e) => handleDeleteRoom(room, e)}
                        title="Delete conversation"
                        aria-label={`Delete ${getRoomName(room)}`}
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center opacity-70 md:opacity-0 md:group-hover/room:opacity-100 focus-visible:opacity-100 text-app-text-dim hover:text-red-400 hover:bg-white/10 transition-all cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                );
              })}

              {rooms.length === 0 && (
                <div className="py-20 text-center text-app-text-dim">
                  <MessageCircle size={34} className="mx-auto mb-2 opacity-30 text-brand-primary" />
                  <p className="text-sm font-semibold">No chats yet</p>
                  <p className="text-xs opacity-75 mt-0.5">Open Explore to connect with friends</p>
                </div>
              )}
            </div>
          )}

          {/* Explore Sanctuary Community & Connect as Friends */}
          {activeTab === 'ummah' && (
            <div className="p-3 space-y-3">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-app-text-dim" />
                <input
                  type="text"
                  value={exploreFilter}
                  onChange={(e) => setExploreFilter(e.target.value)}
                  placeholder="Search sanctuary members..."
                  className="w-full bg-white/5 text-xs text-app-text pl-8 pr-3 py-2 rounded-xl border border-white/10 focus:outline-none focus:border-brand-primary placeholder:text-app-text-dim"
                />
              </div>

              <div className="flex items-center justify-between px-1">
                <p className="text-[10px] font-bold text-app-text-dim uppercase tracking-wider">
                  Sanctuary Members ({communityMembers.length})
                </p>
                <span className="text-[10px] text-brand-primary font-medium">Connect & Chat</span>
              </div>
              
              <div className="space-y-2.5">
                {loadingMembers ? (
                  <div className="p-8 text-center text-app-text-dim space-y-2">
                    <RotateCw size={22} className="animate-spin mx-auto text-brand-primary" />
                    <p className="text-xs">Loading real Sanctuary members...</p>
                  </div>
                ) : communityMembers.length === 0 ? (
                  <div className="py-6 border-y border-white/10 text-center text-xs text-app-text-muted space-y-2">
                    <Users size={28} className="mx-auto text-brand-primary opacity-60" />
                    <p className="font-bold text-app-text">No other signed-in users yet</p>
                    <p className="text-[11px] text-app-text-muted leading-relaxed">
                      As soon as other worshippers sign into the Sanctuary with their accounts, they will appear here live in real-time.
                    </p>
                  </div>
                ) : (
                  communityMembers
                    .filter(m => 
                      !exploreFilter || 
                      m.name.toLowerCase().includes(exploreFilter.toLowerCase()) ||
                      m.bio.toLowerCase().includes(exploreFilter.toLowerCase()) ||
                      m.location.toLowerCase().includes(exploreFilter.toLowerCase()) ||
                      m.email?.toLowerCase().includes(exploreFilter.toLowerCase())
                    )
                    .map(member => {
                      const isFriend = friends.includes(member.id);
                      const isSent = sentRequests.includes(member.id);

                      return (
                        <div key={member.id} className="py-3.5 border-b border-white/10 text-xs text-app-text-muted space-y-2.5 transition-colors hover:border-brand-primary/40">
                          <div className="flex items-start gap-2.5">
                            <div className="relative">
                              <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${member.avatarBg}`}>
                                {member.initial}
                              </div>
                              {member.online && (
                                <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-brand-primary border-2 border-brand-sidebar" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1">
                                <p className="font-bold text-app-text truncate">{member.name}</p>
                                <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-brand-depth text-brand-primary font-semibold shrink-0">
                                  {member.rank}
                                </span>
                              </div>
                              <p className="text-[10px] text-app-text-dim">{member.location}</p>
                              <p className="text-[11px] text-app-text-muted mt-1 line-clamp-2 leading-relaxed">
                                {member.bio}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 pt-1.5">
                            {isFriend ? (
                              <button
                                type="button"
                                onClick={() => handleStartDirectChat(member)}
                                className="flex-1 min-h-[38px] px-3.5 bg-brand-primary hover:bg-brand-secondary text-brand-depth font-semibold text-xs rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                              >
                                <MessageCircle size={14} />
                                <span>Message</span>
                              </button>
                            ) : isSent ? (
                              <>
                                <span className="flex-1 min-h-[38px] px-3 bg-white/[0.04] text-app-text-dim text-center text-xs font-semibold rounded-xl border border-white/10 flex items-center justify-center">
                                  Request sent
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCancelSentRequest(member.id)}
                                  className="min-h-[38px] px-3.5 bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs rounded-xl font-semibold transition-colors cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleSendFriendRequest(member)}
                                  className="flex-1 min-h-[38px] px-3.5 bg-brand-primary hover:bg-brand-secondary text-brand-depth font-semibold text-xs rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                                >
                                  <UserPlus size={14} />
                                  <span>Add friend</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleStartDirectChat(member)}
                                  className="min-h-[38px] px-3.5 bg-white/[0.05] hover:bg-white/10 text-app-text text-xs font-semibold rounded-xl border border-white/10 transition-colors cursor-pointer"
                                >
                                  Chat
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })
                )}
              </div>
            </div>
          )}

          {/* Requests Tab (Incoming & Outgoing & My Sanctuary Friends) */}
          {activeTab === 'requests' && (
            <div className="p-3 space-y-4">
              {/* Incoming Requests */}
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <p className="text-[10px] font-bold text-app-text-dim uppercase tracking-wider">
                    Incoming Requests ({pendingRequests.length})
                  </p>
                  <span className="text-[9px] text-brand-primary font-semibold">Action Required</span>
                </div>

                {pendingRequests.length > 0 ? (
                  <div className="divide-y divide-white/10">
                    {pendingRequests.map(req => (
                      <div key={req.id} className="py-3.5 space-y-2.5 text-xs text-app-text">
                        <div className="flex items-center gap-2.5">
                          <div className="w-10 h-10 rounded-full bg-brand-primary/20 border border-brand-primary/40 text-brand-primary flex items-center justify-center font-bold text-sm">
                            {req.fromName?.[0] || 'H'}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="font-bold text-app-text truncate">{req.fromName}</p>
                            <p className="text-[10px] text-app-text-dim">Wants to connect with you on Habibi Chat</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleAcceptRequest(req)}
                            className="flex-1 min-h-[38px] px-3.5 bg-brand-primary hover:bg-brand-secondary text-brand-depth font-semibold text-xs rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                          >
                            <Check size={14} />
                            <span>Accept & chat</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeclineRequest(req.id)}
                            className="min-h-[38px] px-3.5 bg-white/[0.05] hover:bg-white/10 border border-white/10 text-app-text-muted hover:text-red-400 font-semibold text-xs rounded-xl transition-colors cursor-pointer"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-4 border-y border-white/10 text-center text-app-text-dim text-xs">
                    <Inbox size={24} className="mx-auto mb-1 opacity-40 text-brand-primary" />
                    <p className="font-medium text-app-text">No pending incoming requests</p>
                    <p className="text-[10px] mt-0.5 opacity-80">Explore community members to connect</p>
                  </div>
                )}
              </div>

              {/* Sent Requests */}
              <div className="space-y-2 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between px-1">
                  <p className="text-[10px] font-bold text-app-text-dim uppercase tracking-wider">
                    Sent Requests ({sentRequests.length})
                  </p>
                  <span className="text-[9px] text-amber-400 font-medium">Pending Response</span>
                </div>

                {sentRequests.length > 0 ? (
                  <div className="space-y-1.5">
                    {sentRequests.map(sentId => {
                      const member = communityMembers.find(m => m.id === sentId) || {
                        id: sentId,
                        name: sentId.replace('member_', '').replace(/_/g, ' '),
                        location: 'Ummah Network',
                        initial: sentId[0]?.toUpperCase() || 'H'
                      };

                      return (
                        <div key={sentId} className="py-2.5 border-b border-white/10 flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-8 h-8 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold text-xs shrink-0">
                              {member.initial || 'H'}
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-xs text-app-text truncate">{member.name}</p>
                              <p className="text-[9px] text-app-text-dim">Request sent • Waiting</p>
                            </div>
                          </div>

                          <button
                            onClick={() => handleCancelSentRequest(sentId)}
                            className="px-2.5 py-1 bg-red-500/10 hover:bg-red-500/20 text-red-400 text-[11px] font-semibold rounded-lg transition-all cursor-pointer shrink-0"
                          >
                            Cancel
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-app-text-dim italic px-1">No outgoing requests sent yet.</p>
                )}
              </div>

              {/* My Sanctuary Friends List */}
              <div className="space-y-2 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between px-1">
                  <p className="text-[10px] font-bold text-app-text-dim uppercase tracking-wider">
                    My Habibi Friends ({friends.length})
                  </p>
                  <span className="text-[9px] text-brand-primary font-semibold">Connected</span>
                </div>

                <div className="divide-y divide-white/10">
                  {friends.map(friendId => {
                    const member = communityMembers.find(m => m.id === friendId) || {
                      id: friendId,
                      name: friendId.replace('member_', '').replace('_', ' '),
                      location: 'Sanctuary Ummah',
                      avatarBg: 'bg-brand-primary/20 text-brand-primary',
                      initial: friendId[0]?.toUpperCase() || 'H'
                    };

                    return (
                      <div key={friendId} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${member.avatarBg || 'bg-brand-primary/20 text-brand-primary'}`}>
                            {member.initial || 'H'}
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-xs text-app-text truncate">{member.name}</p>
                            <p className="text-[9px] text-app-text-dim truncate">{member.location}</p>
                          </div>
                        </div>

                        <button
                          onClick={() => handleStartDirectChat(member)}
                          className="px-2.5 py-1 bg-brand-primary hover:bg-brand-secondary text-brand-depth font-bold text-[11px] rounded-lg transition-all cursor-pointer flex items-center gap-1 shrink-0"
                        >
                          <MessageCircle size={11} />
                          <span>Chat</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 2. Chat Window Area (Container-Free Open Chat Area) */}
      <div className={`flex-1 min-w-0 w-full flex flex-col relative transition-all duration-300 overflow-hidden ${mobileViewState === 'list' ? 'hidden md:flex' : 'flex'}`}>
        {activeRoom ? (
          <>
            {/* Chat Room Top Header Bar */}
            <div className="px-3 sm:px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2.5 shrink-0 sticky top-0 z-20 bg-brand-depth/70 backdrop-blur-md">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => {
                    setActiveRoom(null);
                    setMobileViewState('list');
                  }}
                  className="md:hidden w-9 h-9 rounded-xl bg-white/[0.05] border border-white/10 text-app-text-muted hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                  aria-label="Back to chats"
                >
                  <ArrowLeft size={18} />
                </button>

                {/* Contact Avatar */}
                <button
                  type="button"
                  onClick={() => {
                    const roomPhoto = getRoomPhoto(activeRoom);
                    setSelectedProfileForLightbox({
                      name: getRoomName(activeRoom),
                      photoUrl: roomPhoto || null,
                      role: activeRoom.type === 'group' ? 'Group Circle' : (activeRoom.isPartner ? 'Strategic Partner' : 'Believer'),
                      isPremium: !!activeRoom.verified,
                      bio: activeRoom.description || (activeRoom.type === 'group' ? 'Sacred gathering of hearts in remembrance and barakah.' : 'Connected in spiritual kinship.'),
                      isCurrentUser: false
                    });
                    setShowProfileLightbox(true);
                  }}
                  className="relative group/avatar cursor-pointer text-left focus:outline-none shrink-0"
                  title="Expand profile picture"
                >
                  <div className={`w-10 h-10 rounded-full border flex items-center justify-center shrink-0 overflow-hidden font-bold transition-transform group-hover/avatar:scale-105 ${
                    activeRoom.id === 'group_firdaws_charity' || activeRoom.isPartner
                      ? 'bg-emerald-950/80 border-brand-primary/50 text-brand-primary p-1'
                      : 'bg-white/[0.05] border-white/10 text-brand-primary'
                  }`}>
                    {activeRoom.id === 'group_firdaws_charity' || activeRoom.isPartner ? (
                      <FirdawsLogo variant="icon" size="sm" dark={true} className="w-full h-full object-contain" />
                    ) : isBusinessRoom(activeRoom) ? (
                      <Briefcase size={18} className="text-brand-primary" />
                    ) : getRoomPhoto(activeRoom) ? (
                      <img src={getRoomPhoto(activeRoom)} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <Users size={18} className="text-brand-primary" />
                    )}
                  </div>
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setShowRoomInfoModal(true)}
                      className="text-sm sm:text-base font-bold text-app-text truncate hover:text-brand-primary transition-colors cursor-pointer text-left"
                    >
                      {getRoomName(activeRoom)}
                    </button>
                    {activeRoom.verified || activeRoom.id === 'group_firdaws_charity' || activeRoom.isPartner ? (
                      <span className="text-brand-primary shrink-0" title="Verified Official Partner">
                        <ShieldCheck size={14} className="fill-brand-primary/20 text-brand-primary" />
                      </span>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowRoomInfoModal(true)}
                    className="w-full text-[11px] text-app-text-muted truncate hover:text-app-text text-left cursor-pointer block leading-snug"
                  >
                    {isTyping ? (
                      <span className="text-brand-primary font-medium">Typing...</span>
                    ) : (
                      [
                        activeRoom.participants && activeRoom.participants.length > 1
                          ? `${activeRoom.participants.length} members`
                          : 'Online',
                        activeRoom.id === 'group_firdaws_charity' || activeRoom.isPartner
                          ? 'Global partner'
                          : isBusinessRoom(activeRoom)
                            ? 'Business · Saved'
                            : 'Disappears in 48h'
                      ].join(' · ')
                    )}
                  </button>
                </div>
              </div>

              {/* Clean Uniform Header Action Toolbar */}
              <div className="flex items-center gap-1.5 shrink-0 text-app-text-muted">
                {activeRoom.type === 'group' &&
                 activeRoom.id !== 'group_firdaws_charity' &&
                 !activeRoom.isPartner &&
                 !activeRoom.name?.toLowerCase().includes('firdauws') &&
                 !activeRoom.name?.toLowerCase().includes('firdaus') && (
                  <button
                    type="button"
                    onClick={() => {
                      setAddMembersSelected([]);
                      setAddMembersSearch('');
                      setShowAddMembersModal(true);
                    }}
                    className="w-9 h-9 lg:w-auto lg:px-3 rounded-xl border border-brand-primary/30 bg-brand-primary/12 text-brand-primary hover:bg-brand-primary hover:text-brand-depth transition-colors cursor-pointer flex items-center justify-center gap-1.5 text-xs font-semibold shrink-0"
                    title="Add members"
                    aria-label="Add members to group"
                  >
                    <UserPlus size={16} />
                    <span className="hidden lg:inline">Add</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setChatSearchOpen(!chatSearchOpen)}
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                    chatSearchOpen
                      ? 'border-brand-primary/50 bg-brand-primary/15 text-brand-primary'
                      : 'border-white/10 bg-white/[0.04] hover:bg-white/10 hover:text-app-text'
                  }`}
                  title="Search messages"
                  aria-label="Search messages"
                >
                  <Search size={16} />
                </button>

                <button
                  type="button"
                  onClick={() => setShowRoomInfoModal(true)}
                  className="w-9 h-9 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/10 hover:text-app-text flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  title="Conversation info"
                  aria-label="Conversation info"
                >
                  <Info size={16} />
                </button>

                {canManageRoom(activeRoom) && (
                  <div ref={roomMenuRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setShowRoomMenu((prev) => !prev)}
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                        showRoomMenu
                          ? 'border-brand-primary/50 bg-brand-primary/15 text-brand-primary'
                          : 'border-white/10 bg-white/[0.04] hover:bg-white/10 hover:text-app-text'
                      }`}
                      title="Room options"
                      aria-label="Room options"
                      aria-expanded={showRoomMenu}
                    >
                      <MoreHorizontal size={17} />
                    </button>

                    <AnimatePresence>
                      {showRoomMenu && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.96, y: 6 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.96, y: 6 }}
                          transition={{ duration: 0.14 }}
                          className="absolute right-0 mt-2 w-56 rounded-xl bg-brand-depth/98 border border-white/15 shadow-2xl p-1.5 z-40 backdrop-blur-xl"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setShowRoomMenu(false);
                              handleToggleRoomBusinessMode();
                            }}
                            className="w-full min-h-[40px] px-3 py-2 rounded-lg text-left text-xs font-semibold text-app-text hover:bg-white/10 flex items-center gap-2.5 cursor-pointer transition-colors"
                          >
                            <Briefcase size={15} className="text-brand-primary shrink-0" />
                            <span>
                              {isBusinessRoom(activeRoom)
                                ? 'Switch to 48h disappearing'
                                : 'Enable business mode'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setShowRoomMenu(false);
                              handleClearChatHistory();
                            }}
                            className="w-full min-h-[40px] px-3 py-2 rounded-lg text-left text-xs font-semibold text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 flex items-center gap-2.5 cursor-pointer transition-colors"
                          >
                            <Trash2 size={15} className="shrink-0" />
                            <span>Clear chat messages</span>
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )}
              </div>
            </div>

            {/* In-Chat Search Drawer */}
            <AnimatePresence>
              {chatSearchOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="p-2.5 bg-brand-depth border-b border-white/10 flex items-center gap-2 overflow-hidden shrink-0"
                >
                  <Search size={15} className="text-brand-primary shrink-0 ml-2" />
                  <input
                    type="text"
                    value={chatSearchTerm}
                    onChange={(e) => setChatSearchTerm(e.target.value)}
                    placeholder="Search in conversation..."
                    className="w-full bg-transparent text-xs text-app-text outline-none placeholder:text-app-text-dim"
                    autoFocus
                  />
                  {chatSearchTerm && (
                    <button onClick={() => setChatSearchTerm('')} className="text-app-text-dim hover:text-white p-1">
                      <X size={14} />
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Pinned Announcement Bar */}
            {activeRoom.pinnedMessage && (
              <div className="px-4 py-2 bg-brand-primary/10 border-b border-brand-primary/20 flex items-center justify-between gap-3 text-xs shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Pin size={13} className="text-brand-primary shrink-0" />
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold text-brand-primary uppercase mr-1">Pinned:</span>
                    <span className="text-app-text truncate">{activeRoom.pinnedMessage.text}</span>
                  </div>
                </div>
                {canManageRoom(activeRoom) && (
                  <button
                    onClick={() => handleTogglePinMessage(activeRoom.pinnedMessage!)}
                    className="text-app-text-dim hover:text-white text-[10px] font-semibold shrink-0 cursor-pointer underline"
                  >
                    Unpin
                  </button>
                )}
              </div>
            )}

            {/* Firdaus Charity Organisation Live Campaign & Action Strip */}
            {activeRoom.id === 'group_firdaws_charity' && (
              <div className="bg-gradient-to-r from-emerald-500/15 via-brand-primary/10 to-amber-500/10 border-b border-emerald-500/25 shrink-0">
                <div className="px-3 sm:px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 text-[11px] font-bold text-emerald-300">
                      <Megaphone size={13} className="shrink-0 text-emerald-400" />
                      <span className="truncate">{firdausConfig.bannerAnnouncement || firdausConfig.tagline}</span>
                    </div>
                    <p className="text-[10px] text-app-text-muted tabular-nums">
                      {firdausCampaigns.filter((c) => c.status === 'active').length} active causes · ${Number(firdausConfig.totalRaisedUsd || 0).toLocaleString()} raised · {Number(firdausConfig.totalCoinsDonated || 0).toLocaleString()} Coins contributed
                      {firdausConfig.chatLocked ? ' · Broadcast-Only' : ''}
                      {Number(firdausConfig.slowModeSeconds || 0) > 0 ? ` · Slow mode ${firdausConfig.slowModeSeconds}s` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowFirdausHubModal(true)}
                      className="min-h-[34px] px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-brand-depth font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Coins size={13} />
                      <span>Donate & causes</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/firdaus-charity')}
                      className="min-h-[34px] px-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-app-text font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                      title="Open full Firdaus Charity hub"
                    >
                      <ExternalLink size={13} />
                      <span>Full hub</span>
                    </button>
                    {(firdausConfig.welcomeMessage || firdausConfig.groupRules) && (
                      <button
                        type="button"
                        onClick={() => setShowFirdausRules((v) => !v)}
                        className={`min-h-[34px] px-2.5 rounded-xl border text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                          showFirdausRules
                            ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                            : 'bg-white/5 hover:bg-white/10 border-white/10 text-app-text'
                        }`}
                        title="View group welcome message and rules"
                      >
                        <BookOpen size={13} />
                        <span>Rules</span>
                      </button>
                    )}
                    {canModerateFirdaus && (
                      <button
                        type="button"
                        disabled={togglingFirdausLock}
                        onClick={() => void handleQuickToggleFirdausLock()}
                        className={`min-h-[34px] px-2.5 rounded-xl border text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50 ${
                          firdausConfig.chatLocked
                            ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                            : 'bg-white/5 hover:bg-white/10 border-white/10 text-app-text'
                        }`}
                        title={firdausConfig.chatLocked ? 'Unlock chat for all members' : 'Switch chat to broadcast-only'}
                      >
                        {firdausConfig.chatLocked ? <Unlock size={13} /> : <Lock size={13} />}
                        <span>{firdausConfig.chatLocked ? 'Unlock' : 'Lock'}</span>
                      </button>
                    )}
                    {isFirdausAdmin && (
                      <button
                        type="button"
                        onClick={() => navigate('/firdaus-manage')}
                        className="min-h-[34px] px-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 font-semibold text-xs flex items-center gap-1 cursor-pointer transition-colors"
                        title="Open Firdaus Partner Portal"
                      >
                        <ShieldCheck size={13} />
                        <span>Portal</span>
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => navigate('/admin')}
                        className="min-h-[34px] px-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-slate-200 font-semibold text-xs flex items-center gap-1 cursor-pointer transition-colors"
                        title="Manage in main Admin Dashboard"
                      >
                        <span>Admin</span>
                      </button>
                    )}
                  </div>
                </div>
                {showFirdausRules && (firdausConfig.welcomeMessage || firdausConfig.groupRules) && (
                  <div className="px-3 sm:px-4 py-2.5 border-t border-emerald-500/20 bg-black/25 text-xs space-y-1.5">
                    {firdausConfig.welcomeMessage && (
                      <p className="text-emerald-200 font-medium">{firdausConfig.welcomeMessage}</p>
                    )}
                    {firdausConfig.groupRules && (
                      <p className="text-app-text-muted whitespace-pre-line leading-relaxed">{firdausConfig.groupRules}</p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Open Messages Feed */}
            <div 
              ref={scrollRef} 
              className="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6 space-y-3 no-scrollbar relative"
            >
              {/* WhatsApp Security & Ephemeral Notice Pill */}
              <div className="flex justify-center my-2">
                <div className="bg-white/5 border border-white/10 text-brand-accent px-3.5 py-1.5 rounded-lg text-[10px] max-w-md text-center shadow-md flex items-center gap-1.5 leading-relaxed backdrop-blur-md">
                  <Lock size={11} className="text-brand-accent shrink-0" />
                  <span>
                    Messages are end-to-end protected. {isBusinessRoom(activeRoom) ? 'Business records are preserved permanently.' : 'Standard messages auto-disappear after 48 hours.'}
                  </span>
                </div>
              </div>

              {/* WhatsApp Date Separator */}
              <div className="flex justify-center my-1">
                <span className="bg-white/5 border border-white/10 text-app-text-muted px-2.5 py-0.5 rounded-md text-[10px] font-medium uppercase tracking-wider shadow-sm">
                  Today
                </span>
              </div>

              {/* Messages Mapping */}
              {displayedMessages.map((msg) => {
                const isMe = msg.senderId === myUser.uid;
                const remainingHours = getMessageRemainingHours(msg, activeRoom);
                const hasReactions = msg.reactions && Object.keys(msg.reactions).length > 0;

                return (
                  <motion.div
                    key={msg.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} group relative my-1`}
                  >
                    <div className={`flex items-end gap-2 max-w-[90%] sm:max-w-[80%] md:max-w-[70%] ${isMe ? 'flex-row-reverse' : 'flex-row'}`}>
                      
                      {/* Sender Avatar with Lightbox Click */}
                      {!isMe && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedProfileForLightbox({
                              name: msg.senderName || 'Believer',
                              photoUrl: msg.senderPhoto || null,
                              role: msg.isBusiness ? 'Business Account' : 'Believer in Sanctuary',
                              bio: 'Devoted seeker connected in faith and barakah.',
                              isCurrentUser: false
                            });
                            setShowProfileLightbox(true);
                          }}
                          className="w-8 h-8 rounded-full bg-white/5 border border-white/10 flex items-center justify-center shrink-0 overflow-hidden text-xs font-bold text-brand-primary cursor-pointer hover:border-brand-primary/60 hover:scale-105 transition-all shadow-sm mb-1"
                          title={`View ${msg.senderName}'s Profile`}
                        >
                          {msg.senderPhoto ? (
                            <img src={msg.senderPhoto} alt={msg.senderName} className="w-full h-full object-cover" />
                          ) : (
                            <span>{msg.senderName?.charAt(0)?.toUpperCase() || 'U'}</span>
                          )}
                        </button>
                      )}

                      {/* Message Container with Swipe-to-Reply Gesture */}
                      <div className="space-y-1 relative group/bubble min-w-[140px]">
                        
                        {/* Swipe to Reply Indicator behind the message */}
                        <div className={`absolute top-1/2 -translate-y-1/2 text-brand-primary pointer-events-none transition-opacity flex items-center gap-1 text-[11px] font-bold ${
                          isMe ? '-right-10' : '-left-10'
                        } opacity-0 group-active/bubble:opacity-80`}>
                          <CornerUpLeft size={16} className="text-brand-primary animate-pulse" />
                        </div>

                        {/* Interactive Drag & Swipe Bubble (tap to reveal actions on mobile) */}
                        <motion.div
                          drag="x"
                          dragConstraints={{ left: isMe ? -60 : 0, right: isMe ? 0 : 60 }}
                          dragElastic={0.25}
                          dragSnapToOrigin
                          onClick={(e) => {
                            const target = e.target as HTMLElement | null;
                            if (target?.closest('button, a, input, textarea, img')) return;
                            const selection = window.getSelection?.()?.toString();
                            if (selection) return;
                            setSelectedMessageId((prev) => (prev === msg.id ? null : msg.id));
                          }}
                          onDragEnd={(_, info) => {
                            if ((!isMe && info.offset.x > 35) || (isMe && info.offset.x < -35) || Math.abs(info.offset.x) > 40) {
                              setReplyingTo(msg);
                              if (typeof navigator !== 'undefined' && navigator.vibrate) {
                                navigator.vibrate(30);
                              }
                            }
                          }}
                          className={`px-3.5 py-2.5 text-[13.5px] leading-relaxed shadow-sm relative touch-pan-y cursor-pointer sm:cursor-default ${
                            isMe
                              ? 'bg-brand-primary/24 border border-brand-primary/35 text-app-text rounded-2xl rounded-tr-sm'
                              : 'bg-white/[0.08] border border-white/10 text-app-text rounded-2xl rounded-tl-sm'
                          }`}
                        >
                          {/* Forwarded Tag Badge */}
                          {msg.forwardedFrom && (
                            <div className="flex items-center gap-1 text-[10px] text-brand-primary/90 italic mb-1 bg-brand-primary/10 px-2 py-0.5 rounded-md border border-brand-primary/20 w-fit">
                              <CornerUpRight size={11} className="shrink-0" />
                              <span className="truncate">Forwarded from {msg.forwardedFrom}</span>
                            </div>
                          )}

                          {/* Sender Name in Group/Direct (clickable to open profile lightbox) */}
                          {!isMe && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedProfileForLightbox({
                                  name: msg.senderName || 'Believer',
                                  photoUrl: msg.senderPhoto || null,
                                  role: msg.isBusiness ? 'Business Account' : 'Believer in Sanctuary',
                                  bio: 'Devoted seeker connected in faith and barakah.',
                                  isCurrentUser: false
                                });
                                setShowProfileLightbox(true);
                              }}
                              className="text-[11px] font-bold text-brand-primary mb-1 hover:underline cursor-pointer text-left block"
                            >
                              {msg.senderName}
                            </button>
                          )}

                          {/* WhatsApp Replied Message Box */}
                          {msg.replyTo && (
                            <div className={`mb-2 p-2 rounded-lg border-l-3 text-[11px] ${
                              isMe ? 'bg-brand-primary/20 border-brand-primary text-app-text' : 'bg-black/30 border-brand-accent text-app-text-muted'
                            }`}>
                              <span className="font-bold text-brand-primary">{msg.replyTo.senderName}</span>
                              <p className="truncate text-[10px] mt-0.5">{msg.replyTo.text}</p>
                            </div>
                          )}

                          {/* Image Attachment */}
                          {msg.imageUrl && (
                            <div className="relative group/media mb-1.5 rounded-xl overflow-hidden cursor-pointer" onClick={() => openMediaLightbox(msg.imageUrl!)}>
                              <img src={msg.imageUrl} alt="Media" className="max-w-full rounded-xl max-h-64 object-cover" />
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/media:opacity-100 transition-opacity flex items-center justify-center gap-1.5 text-white text-[11px] font-semibold">
                                <ZoomIn size={16} />
                                <span>Expand Media</span>
                              </div>
                            </div>
                          )}

                          {/* WhatsApp Style Voice Note Player */}
                          {msg.audioUrl && (
                            <div className={`p-2.5 rounded-2xl flex items-center gap-2.5 sm:gap-3 mb-1.5 min-w-[190px] max-w-full sm:min-w-[240px] shadow-sm ${
                              isMe ? 'bg-brand-primary/20 border border-brand-primary/30' : 'bg-black/30 border border-white/10'
                            }`}>
                              <button
                                onClick={() => handlePlayVoiceNote(msg.id, msg.audioUrl, msg.audioDuration || 5)}
                                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-brand-primary hover:bg-brand-secondary text-brand-depth flex items-center justify-center cursor-pointer transition-all shrink-0 shadow-md active:scale-95"
                                title={playingAudioId === msg.id ? "Pause Voice Note" : "Play Voice Note"}
                              >
                                {playingAudioId === msg.id ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
                              </button>
                              
                              <div className="flex-1 min-w-0 space-y-1.5">
                                <div className="flex items-center gap-0.5 sm:gap-1 h-4 cursor-pointer" onClick={() => handlePlayVoiceNote(msg.id, msg.audioUrl, msg.audioDuration || 5)}>
                                  {[25, 60, 90, 45, 75, 100, 50, 85, 40, 95, 65, 30, 80, 55, 90, 35].map((h, idx) => {
                                    const totalBars = 16;
                                    const activeRatio = (playingAudioId === msg.id && audioTotalDuration > 0)
                                      ? (audioPlaybackTime / audioTotalDuration)
                                      : 0;
                                    const barRatio = idx / totalBars;
                                    const isPassed = barRatio <= activeRatio;

                                    return (
                                      <div 
                                        key={idx} 
                                        className={`flex-1 rounded-full transition-all duration-150 ${
                                          isPassed 
                                            ? 'bg-brand-primary' 
                                            : playingAudioId === msg.id 
                                              ? 'bg-brand-primary/40 animate-pulse' 
                                              : 'bg-white/20'
                                        }`} 
                                        style={{ height: `${h}%`, minWidth: '2px' }} 
                                      />
                                    );
                                  })}
                                </div>
                                <div className="flex items-center justify-between text-[10px] text-app-text-muted font-mono select-none">
                                  <span className="tabular-nums">
                                    {playingAudioId === msg.id
                                      ? `${formatClockSeconds(audioPlaybackTime)} / ${formatClockSeconds(audioTotalDuration)}`
                                      : formatClockSeconds(msg.audioDuration || 5)
                                    }
                                  </span>
                                  <div className="flex items-center gap-1">
                                    <Mic size={11} className={playingAudioId === msg.id ? "text-brand-primary animate-bounce" : "text-app-text-dim"} />
                                    <span className="text-[10px] font-sans font-semibold text-brand-primary">Voice</span>
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}

                          {/* Message Text */}
                          {msg.text && (
                            <p className="whitespace-pre-wrap break-words select-text">{msg.text}</p>
                          )}

                          {/* Timestamp & Read Receipt */}
                          <div className="flex items-center justify-end gap-1 mt-1 text-[10px] text-app-text-dim select-none tabular-nums">
                            <span>
                              {(() => {
                                if (!msg.timestamp) return '';
                                if (typeof msg.timestamp?.toDate === 'function') {
                                  return msg.timestamp.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                                }
                                try {
                                  return new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                                } catch (e) {
                                  return '';
                                }
                              })()}
                            </span>
                            {isMe && (
                              <CheckCheck size={13} className="text-brand-accent" />
                            )}
                          </div>
                        </motion.div>

                        {/* Compact Unified Message Actions Bar (tap message on phone, hover on desktop) */}
                        <div className={`pt-0.5 ${isMe ? 'justify-end' : 'justify-start'} ${
                          selectedMessageId === msg.id || showEmojiPickerFor === msg.id
                            ? 'flex opacity-100'
                            : 'hidden sm:flex sm:opacity-0 sm:pointer-events-none sm:group-hover/bubble:opacity-100 sm:group-hover/bubble:pointer-events-auto sm:group-focus-within/bubble:opacity-100 sm:group-focus-within/bubble:pointer-events-auto'
                        } transition-opacity duration-150`}>
                          <div className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-brand-depth/95 border border-white/15 shadow-lg">
                            <button
                              type="button"
                              onClick={() => setShowEmojiPickerFor(showEmojiPickerFor === msg.id ? null : msg.id)}
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-app-text-muted hover:text-brand-accent hover:bg-white/10 cursor-pointer transition-colors"
                              title="React"
                              aria-label="React to message"
                            >
                              <Smile size={14} />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setReplyingTo(msg);
                                setSelectedMessageId(null);
                              }}
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-app-text-muted hover:text-brand-primary hover:bg-white/10 cursor-pointer transition-colors"
                              title="Reply"
                              aria-label="Reply to message"
                            >
                              <CornerUpLeft size={14} />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setMessageToForward(msg);
                                setShowForwardModal(true);
                                setSelectedMessageId(null);
                              }}
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-app-text-muted hover:text-brand-accent hover:bg-white/10 cursor-pointer transition-colors"
                              title="Forward"
                              aria-label="Forward message"
                            >
                              <CornerUpRight size={14} />
                            </button>

                            {canManageRoom(activeRoom) && (
                              <button
                                type="button"
                                onClick={() => {
                                  handleTogglePinMessage(msg);
                                  setSelectedMessageId(null);
                                }}
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-app-text-muted hover:text-amber-400 hover:bg-white/10 cursor-pointer transition-colors"
                                title="Pin"
                                aria-label="Pin message"
                              >
                                <Pin size={14} />
                              </button>
                            )}

                            {activeRoom?.id === 'group_firdaws_charity' &&
                              canModerateFirdaus &&
                              msg.senderId !== myUser?.uid &&
                              msg.senderId !== 'partner_firdaus' &&
                              msg.senderId !== 'system' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedMessageId(null);
                                      handleQuickModerateFirdausMember(msg, 'mute');
                                    }}
                                    className="w-8 h-8 rounded-lg flex items-center justify-center text-app-text-muted hover:text-amber-300 hover:bg-amber-500/15 cursor-pointer transition-colors"
                                    title="Mute member in Firdaus chat"
                                    aria-label="Mute member"
                                  >
                                    <MessageSquareOff size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedMessageId(null);
                                      handleQuickModerateFirdausMember(msg, 'ban');
                                    }}
                                    className="w-8 h-8 rounded-lg flex items-center justify-center text-app-text-muted hover:text-rose-400 hover:bg-rose-500/15 cursor-pointer transition-colors"
                                    title="Restrict member from Firdaus chat"
                                    aria-label="Restrict member"
                                  >
                                    <Ban size={14} />
                                  </button>
                                </>
                              )}

                            {canDeleteMessage(msg) && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  setSelectedMessageId(null);
                                  handleDeleteMessage(msg, e);
                                }}
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-app-text-muted hover:text-rose-400 hover:bg-rose-500/15 cursor-pointer transition-colors"
                                title="Delete"
                                aria-label="Delete message"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Floating Emoji Picker Popover */}
                        <AnimatePresence>
                          {showEmojiPickerFor === msg.id && (
                            <motion.div
                              initial={{ opacity: 0, scale: 0.9, y: -4 }}
                              animate={{ opacity: 1, scale: 1, y: 0 }}
                              exit={{ opacity: 0, scale: 0.9, y: -4 }}
                              className={`flex items-center gap-0.5 p-1 w-fit bg-brand-depth/98 border border-brand-primary/30 rounded-xl shadow-2xl z-30 ${
                                isMe ? 'ml-auto' : 'mr-auto'
                              }`}
                            >
                              {availableEmojis.map(emoji => (
                                <button
                                  key={emoji}
                                  type="button"
                                  onClick={() => {
                                    handleToggleReaction(msg, emoji);
                                    setSelectedMessageId(null);
                                  }}
                                  className="w-8 h-8 hover:scale-115 active:scale-95 transition-transform text-sm flex items-center justify-center cursor-pointer rounded-lg hover:bg-white/10"
                                >
                                  {emoji}
                                </button>
                              ))}
                            </motion.div>
                          )}
                        </AnimatePresence>

                        {/* WhatsApp Reaction Capsules */}
                        {hasReactions && (
                          <div className={`flex flex-wrap gap-1 pt-0.5 ${isMe ? 'justify-end' : 'justify-start'}`}>
                            {Object.entries(msg.reactions!).map(([emoji, uids]) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => handleToggleReaction(msg, emoji)}
                                className={`px-2 py-0.5 rounded-full text-[11px] flex items-center gap-1 border transition-all cursor-pointer shadow-sm active:scale-95 ${
                                  uids.includes(myUser.uid)
                                    ? 'bg-brand-primary/25 border-brand-primary text-brand-primary font-bold'
                                    : 'bg-white/5 border-white/10 text-app-text-muted hover:border-white/20'
                                }`}
                              >
                                <span>{emoji}</span>
                                <span className="font-bold text-[10px] font-mono">{uids.length}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                );
              })}

              {/* Typing Indicator */}
              {isTyping && (
                <div className="flex items-center gap-2 text-brand-primary text-xs italic px-3 py-1">
                  <div className="flex gap-1">
                    <div className="w-1.5 h-1.5 bg-brand-primary rounded-full animate-bounce" />
                    <div className="w-1.5 h-1.5 bg-brand-primary rounded-full animate-bounce [animation-delay:0.2s]" />
                    <div className="w-1.5 h-1.5 bg-brand-primary rounded-full animate-bounce [animation-delay:0.4s]" />
                  </div>
                  <span>Sister Yasmin is typing...</span>
                </div>
              )}
            </div>

            {/* Chat Input Bar */}
            <div className="p-2.5 sm:p-3 border-t border-white/10 space-y-2 shrink-0 backdrop-blur-md">
              {/* Replying Banner */}
              <AnimatePresence>
                {replyingTo && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="p-2 bg-white/5 border border-brand-primary/30 rounded-lg flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-2 truncate text-app-text">
                      <CornerUpLeft size={13} className="text-brand-primary shrink-0" />
                      <span className="truncate">
                        Replying to <strong className="text-brand-primary">{replyingTo.senderName}</strong>: "{replyingTo.text}"
                      </span>
                    </div>
                    <button onClick={() => setReplyingTo(null)} className="text-app-text-dim hover:text-white p-1">
                      <X size={13} />
                    </button>
                  </motion.div>
                )}

                {attachment && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    className="relative w-18 h-18 rounded-xl overflow-hidden border-2 border-brand-primary shadow-lg"
                  >
                    <img src={attachment} alt="" className="w-full h-full object-cover" />
                    <button
                      onClick={() => setAttachment(null)}
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center shadow"
                    >
                      <X size={10} />
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Rich Attachment Popup Drawer */}
              <AnimatePresence>
                {showAttachmentMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    className="p-2.5 bg-brand-depth/98 border border-white/12 rounded-2xl grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs shadow-2xl"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setShowAttachmentMenu(false);
                        handleShareDuaCard('Rabbana atina fid-dunya hasanatan wa fil-akhirati hasanatan wa qina adhaban-nar.', 'Dua for Goodness in Both Worlds');
                      }}
                      className="p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/10 text-app-text border border-white/10 flex flex-col items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <div className="w-9 h-9 rounded-xl bg-brand-primary/15 text-brand-primary flex items-center justify-center">
                        <Sparkles size={17} />
                      </div>
                      <span className="text-xs font-semibold">Share Dua</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowAttachmentMenu(false);
                        handleShareMarketItem();
                      }}
                      className="p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/10 text-app-text border border-white/10 flex flex-col items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <div className="w-9 h-9 rounded-xl bg-brand-primary/15 text-brand-primary flex items-center justify-center">
                        <Briefcase size={17} />
                      </div>
                      <span className="text-xs font-semibold">Trade Card</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowAttachmentMenu(false);
                        handleSendMessage(undefined, { text: '🕌 [Masjid Check-In] Performing Salah at the local congregation. Duas requested for the Ummah!' });
                      }}
                      className="p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/10 text-app-text border border-white/10 flex flex-col items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <div className="w-9 h-9 rounded-xl bg-brand-primary/15 text-brand-primary flex items-center justify-center">
                        <MapPin size={17} />
                      </div>
                      <span className="text-xs font-semibold">Check-In</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowAttachmentMenu(false);
                        toggleListening();
                      }}
                      className={`p-2.5 rounded-xl border flex flex-col items-center gap-1.5 cursor-pointer transition-colors ${
                        isListening
                          ? 'bg-brand-primary/20 border-brand-primary/50 text-brand-primary'
                          : 'bg-white/[0.04] hover:bg-white/10 text-app-text border-white/10'
                      }`}
                    >
                      <div className="w-9 h-9 rounded-xl bg-brand-primary/15 text-brand-primary flex items-center justify-center">
                        <Volume2 size={17} />
                      </div>
                      <span className="text-xs font-semibold">
                        {isListening ? 'Stop dictation' : 'Voice typing'}
                      </span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Composer Row */}
              {activeRoom.id === 'group_firdaws_charity' && !isFirdausAdmin && (isBannedInFirdaus || isMutedInFirdaus || firdausConfig.chatLocked) ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs">
                  <div className="flex items-center gap-2 text-amber-200 min-w-0">
                    {isBannedInFirdaus ? (
                      <Ban size={14} className="text-rose-400 shrink-0" />
                    ) : isMutedInFirdaus ? (
                      <MessageSquareOff size={14} className="text-amber-400 shrink-0" />
                    ) : (
                      <Lock size={14} className="text-amber-400 shrink-0" />
                    )}
                    <span className="truncate font-semibold">
                      {isBannedInFirdaus
                        ? 'Your posting access to this group has been restricted by Firdaus admins.'
                        : isMutedInFirdaus
                          ? 'You are muted in the Firdaus Charity group.'
                          : 'Broadcast-only mode enabled by Firdaus Charity admins.'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowFirdausHubModal(true)}
                    className="min-h-[38px] px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-brand-depth font-semibold text-xs flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                  >
                    <HeartHandshake size={14} />
                    <span>Support causes &amp; donate</span>
                  </button>
                </div>
              ) : isRecordingAudio ? (
                <div className="min-h-[48px] flex items-center justify-between gap-3 px-3.5 py-1.5 bg-red-500/10 border border-red-500/35 rounded-2xl">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-500 shrink-0" />
                    <span className="text-xs sm:text-sm font-semibold text-red-300 font-mono tabular-nums truncate">
                      Recording {formatClockSeconds(recordingSeconds)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleCancelAudioRecording}
                      className="min-h-[36px] px-3 rounded-xl text-xs font-semibold text-app-text-muted hover:text-white hover:bg-white/10 cursor-pointer transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleStopAudioRecording}
                      className="min-h-[36px] px-3.5 rounded-xl bg-brand-primary hover:bg-brand-secondary text-brand-depth text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
                    >
                      <Send size={13} />
                      <span>Send</span>
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSendMessage} className="flex items-end gap-2 w-full min-w-0">
                  <div className="flex-1 min-w-0 flex items-end gap-1 rounded-2xl bg-white/[0.06] border border-white/15 px-1.5 py-1.5 focus-within:border-brand-primary/60 transition-colors">
                    <button
                      type="button"
                      onClick={() => setShowAttachmentMenu(!showAttachmentMenu)}
                      className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                        showAttachmentMenu
                          ? 'bg-brand-primary/20 text-brand-primary'
                          : 'text-app-text-muted hover:text-brand-primary hover:bg-white/10'
                      }`}
                      title="Attach Dua, card, check-in, or voice typing"
                      aria-label="Open attachment menu"
                    >
                      <Paperclip size={18} />
                    </button>

                    <label
                      className="w-9 h-9 rounded-xl flex items-center justify-center text-app-text-muted hover:text-brand-primary hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                      title="Send a photo"
                      aria-label="Send a photo"
                    >
                      <ImageIcon size={18} />
                      <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
                    </label>

                    <textarea
                      ref={chatTextareaRef}
                      rows={1}
                      value={newMessage}
                      onFocus={() => {
                        if (composerBlurTimerRef.current) {
                          window.clearTimeout(composerBlurTimerRef.current);
                          composerBlurTimerRef.current = null;
                        }
                        emitChatKeyboardState(true);
                      }}
                      onBlur={() => {
                        if (composerBlurTimerRef.current) {
                          window.clearTimeout(composerBlurTimerRef.current);
                        }
                        composerBlurTimerRef.current = window.setTimeout(() => {
                          const currentHeight = window.visualViewport?.height || window.innerHeight;
                          const baseline = baselineViewportHeightRef.current || currentHeight;
                          const stillShrunk = baseline > 0 && currentHeight < baseline * 0.8;
                          if (!stillShrunk && document.activeElement !== chatTextareaRef.current) {
                            keyboardWasShrunkRef.current = false;
                            emitChatKeyboardState(false);
                          }
                        }, 120);
                      }}
                      onChange={(e) => {
                        setNewMessage(e.target.value);
                        if (!isKeyboardOpen) {
                          emitChatKeyboardState(true);
                        }
                        e.target.style.height = 'auto';
                        e.target.style.height = Math.min(e.target.scrollHeight, 160) + 'px';
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSendMessage(e);
                        }
                      }}
                      placeholder="Write a message..."
                      className="flex-1 min-w-0 bg-transparent text-sm text-app-text outline-none placeholder:text-app-text-dim resize-none overflow-y-auto max-h-40 leading-relaxed px-1.5 py-1.5"
                    />

                    {isListening && (
                      <button
                        type="button"
                        onClick={toggleListening}
                        className="h-9 px-2.5 rounded-xl bg-brand-primary/20 border border-brand-primary/40 text-brand-primary text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                        title="Stop voice typing"
                      >
                        <X size={13} />
                        <span>Listening</span>
                      </button>
                    )}
                  </div>

                  {newMessage.trim() || attachment ? (
                    <button
                      type="submit"
                      onMouseDown={(e) => e.preventDefault()}
                      className="w-11 h-11 rounded-2xl bg-brand-primary hover:bg-brand-secondary text-brand-depth flex items-center justify-center transition-colors shadow-md cursor-pointer shrink-0 active:scale-95"
                      title="Send message"
                      aria-label="Send message"
                    >
                      <Send size={17} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleStartAudioRecording}
                      className="w-11 h-11 rounded-2xl bg-brand-primary hover:bg-brand-secondary text-brand-depth flex items-center justify-center transition-colors shadow-md cursor-pointer shrink-0 active:scale-95"
                      title="Record voice note"
                      aria-label="Record voice note"
                    >
                      <Mic size={18} />
                    </button>
                  )}
                </form>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-10 space-y-4">
            <div className="w-16 h-16 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-brand-primary">
              <MessageCircle size={32} />
            </div>
            <div>
              <h3 className="text-base font-bold text-app-text">Habibi Ummah Chat</h3>
              <p className="text-xs text-app-text-muted max-w-xs mx-auto mt-1">
                Select a chat from the sidebar to send messages, voice notes, Duas, and trade cards.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 3. Universal High-Craft Media Lightbox Expansion Modal */}
      <MediaLightboxModal
        isOpen={showLightbox}
        onClose={() => setShowLightbox(false)}
        media={allChatMediaItems.length > 0 ? allChatMediaItems : (lightboxFallbackUrl ? [{ url: lightboxFallbackUrl }] : [])}
        initialIndex={lightboxActiveIndex}
      />

      {/* 4. Create Group / Channel Modal with Participant Selection */}
      <AnimatePresence>
        {showCreateGroup && (
          <div className="fixed inset-0 z-[200] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-lg bg-brand-sidebar border border-white/10 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl my-auto max-h-[90vh] flex flex-col"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-3 shrink-0">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-brand-primary/20 border border-brand-primary/40 flex items-center justify-center text-brand-primary">
                    <Users size={16} />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-app-text">New Sanctuary Group</h3>
                    <p className="text-[11px] text-app-text-muted">Create a circle & select members to invite</p>
                  </div>
                </div>
                <button 
                  onClick={() => {
                    setShowCreateGroup(false);
                    setSelectedGroupMembers([]);
                    setMemberSelectSearch('');
                  }} 
                  className="text-app-text-muted hover:text-white p-1 rounded-lg hover:bg-white/5 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleCreateGroup} className="space-y-4 flex-1 overflow-y-auto pr-1 no-scrollbar">
                {/* Group Name & Category */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-app-text-muted uppercase tracking-wider">Group Name *</label>
                    <input
                      required
                      type="text"
                      value={newGroupName}
                      onChange={(e) => setNewGroupName(e.target.value)}
                      placeholder="e.g. Daily Quran Circle, Fiqh Study..."
                      className="w-full bg-white/5 border border-white/10 rounded-xl p-2.5 text-xs text-app-text outline-none focus:border-brand-primary"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-app-text-muted uppercase tracking-wider">Category</label>
                    <select
                      value={groupCategory}
                      onChange={(e) => setGroupCategory(e.target.value as any)}
                      className="w-full bg-brand-depth border border-white/10 rounded-xl p-2.5 text-xs text-app-text outline-none focus:border-brand-primary cursor-pointer"
                    >
                      <option value="community">🌟 General Sanctuary Community</option>
                      <option value="quran">📖 Quran & Hadith Study</option>
                      <option value="charity">🤲 Charity & Sadaqah Relief</option>
                      <option value="business">💼 Suq Trade & Business</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-app-text-muted uppercase tracking-wider">Description / Intent (Optional)</label>
                  <input
                    type="text"
                    value={groupDescription}
                    onChange={(e) => setGroupDescription(e.target.value)}
                    placeholder="Brief objective of this circle..."
                    className="w-full bg-white/5 border border-white/10 rounded-xl p-2.5 text-xs text-app-text outline-none focus:border-brand-primary"
                  />
                </div>

                {/* Participant Selector */}
                <div className="space-y-2 border-t border-white/10 pt-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <label className="text-[11px] font-bold text-app-text flex items-center gap-1.5">
                        <span>Select Participants</span>
                        <span className="px-2 py-0.2 rounded-full bg-brand-primary/20 text-brand-primary text-[10px] font-bold">
                          {selectedGroupMembers.length} selected
                        </span>
                      </label>
                      <p className="text-[10px] text-app-text-muted">Choose only the users you want in this group</p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const allUids = communityMembers.map(m => m.id).filter(id => id !== myUser.uid);
                          setSelectedGroupMembers(allUids);
                        }}
                        className="text-[10px] text-brand-primary hover:underline cursor-pointer font-medium"
                      >
                        Select All
                      </button>
                      <span className="text-white/20">•</span>
                      <button
                        type="button"
                        onClick={() => setSelectedGroupMembers([])}
                        className="text-[10px] text-app-text-muted hover:text-red-400 cursor-pointer font-medium"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  {/* Selected Pills */}
                  {selectedGroupMembers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 p-2 bg-white/5 rounded-xl border border-white/10 max-h-20 overflow-y-auto">
                      {selectedGroupMembers.map(uid => {
                        const member = communityMembers.find(m => m.id === uid);
                        return (
                          <span
                            key={uid}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-brand-primary/20 border border-brand-primary/40 text-brand-primary text-[11px] rounded-full font-medium"
                          >
                            <span className="truncate max-w-[110px]">{member?.name || uid}</span>
                            <button
                              type="button"
                              onClick={() => setSelectedGroupMembers(prev => prev.filter(id => id !== uid))}
                              className="hover:text-red-400 cursor-pointer"
                            >
                              <X size={12} />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* Search inside members */}
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-app-text-muted" />
                    <input
                      type="text"
                      value={memberSelectSearch}
                      onChange={(e) => setMemberSelectSearch(e.target.value)}
                      placeholder="Search community members by name, city, or bio..."
                      className="w-full bg-white/5 border border-white/10 rounded-xl pl-9 pr-3 py-2 text-xs text-app-text outline-none focus:border-brand-primary"
                    />
                  </div>

                  {/* Member checklist */}
                  <div className="space-y-1.5 max-h-48 overflow-y-auto divide-y divide-white/5 border border-white/10 rounded-xl bg-brand-depth/80 p-1.5 no-scrollbar">
                    {communityMembers
                      .filter(m => m.id !== myUser.uid)
                      .filter(m => {
                        if (!memberSelectSearch.trim()) return true;
                        const t = memberSelectSearch.toLowerCase();
                        return (
                          m.name?.toLowerCase().includes(t) ||
                          m.location?.toLowerCase().includes(t) ||
                          m.rank?.toLowerCase().includes(t)
                        );
                      })
                      .map(member => {
                        const isSelected = selectedGroupMembers.includes(member.id);
                        const isFriend = friends.includes(member.id);
                        return (
                          <div
                            key={member.id}
                            onClick={() => {
                              setSelectedGroupMembers(prev =>
                                isSelected ? prev.filter(id => id !== member.id) : [...prev, member.id]
                              );
                            }}
                            className={`p-2 rounded-lg flex items-center justify-between gap-3 cursor-pointer transition-all ${
                              isSelected
                                ? 'bg-brand-primary/20 border border-brand-primary/40'
                                : 'hover:bg-white/5 border border-transparent'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="relative w-8 h-8 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-brand-primary font-bold text-xs shrink-0 overflow-hidden">
                                {member.photoURL ? (
                                  <img src={member.photoURL} alt="" className="w-full h-full object-cover" />
                                ) : (
                                  member.name?.[0] || 'U'
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <p className="text-xs font-semibold text-app-text truncate">{member.name}</p>
                                  {isFriend && (
                                    <span className="text-[9px] px-1 py-0.2 bg-brand-primary/20 text-brand-primary rounded font-bold">
                                      Friend
                                    </span>
                                  )}
                                  {member.verified && (
                                    <ShieldCheck size={12} className="text-brand-accent shrink-0" />
                                  )}
                                </div>
                                <p className="text-[10px] text-app-text-muted truncate">
                                  {member.location || 'Global Ummah'} • {member.rank || 'Sanctuary Seeker'}
                                </p>
                              </div>
                            </div>

                            <div className="shrink-0 flex items-center">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => {}} // handled by parent onClick
                                className="w-4 h-4 rounded accent-brand-primary cursor-pointer"
                              />
                            </div>
                          </div>
                        );
                      })}

                    {communityMembers.filter(m => m.id !== myUser.uid).length === 0 && (
                      <div className="p-4 text-center text-app-text-muted text-xs">
                        No other community members found yet.
                      </div>
                    )}
                  </div>
                </div>

                {/* Business Channel Option */}
                <label className="flex items-center gap-2.5 p-3 rounded-xl bg-white/5 border border-white/10 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!!isGroupBusiness || groupCategory === 'business'}
                    onChange={(e) => setIsGroupBusiness(e.target.checked)}
                    className="rounded accent-brand-primary"
                  />
                  <div className="text-left">
                    <p className="text-xs font-semibold text-app-text">💼 Business & Trade Channel</p>
                    <p className="text-[10px] text-app-text-muted">Preserves all receipts & transactions permanently (exempt from 48h disappearing rule).</p>
                  </div>
                </label>

                {/* Submit Action */}
                <button
                  type="submit"
                  className="w-full py-3 bg-brand-primary hover:bg-brand-secondary text-brand-depth font-bold text-xs rounded-xl transition-all cursor-pointer shadow-lg flex items-center justify-center gap-2"
                >
                  <Users size={16} />
                  <span>Create Group ({selectedGroupMembers.length + 1} members)</span>
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 5. Room Info & Members Modal */}
      <AnimatePresence>
        {showRoomInfoModal && activeRoom && (
          <div className="fixed inset-0 z-[200] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-md bg-brand-sidebar border border-white/10 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl my-auto max-h-[90vh] flex flex-col"
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-white/10 pb-3 shrink-0">
                <h3 className="text-base font-bold text-app-text">Group & Channel Information</h3>
                <button onClick={() => setShowRoomInfoModal(false)} className="text-app-text-muted hover:text-white p-1 rounded-lg hover:bg-white/5 cursor-pointer">
                  <X size={18} />
                </button>
              </div>

              {/* Profile details */}
              <div className="flex flex-col items-center text-center space-y-2.5 py-2">
                <div className={`w-20 h-20 rounded-full border-2 flex items-center justify-center overflow-hidden font-bold ${
                  activeRoom.id === 'group_firdaws_charity' || activeRoom.isPartner
                    ? 'bg-brand-depth border-brand-accent text-brand-accent p-2 shadow-lg shadow-brand-accent/20'
                    : 'bg-white/5 border-brand-primary text-brand-primary'
                }`}>
                  {activeRoom.id === 'group_firdaws_charity' || activeRoom.isPartner ? (
                    <FirdawsLogo variant="badge" size="md" dark={true} className="w-full h-full object-contain" />
                  ) : isBusinessRoom(activeRoom) ? (
                    <Briefcase size={36} className="text-brand-primary" />
                  ) : getRoomPhoto(activeRoom) ? (
                    <img src={getRoomPhoto(activeRoom)} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <Users size={36} className="text-brand-primary" />
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-center gap-1.5">
                    <h4 className="text-base font-bold text-app-text">{getRoomName(activeRoom)}</h4>
                    {(activeRoom.verified || activeRoom.id === 'group_firdaws_charity' || activeRoom.isPartner) && (
                      <ShieldCheck size={16} className="text-brand-accent fill-brand-accent/20" />
                    )}
                  </div>
                  {activeRoom.id === 'group_firdaws_charity' || activeRoom.isPartner ? (
                    <p className="text-xs font-semibold text-brand-accent mt-0.5">🌟 Official Strategic Humanitarian Partner</p>
                  ) : (
                    <p className="text-xs text-app-text-muted mt-0.5">
                      {isBusinessRoom(activeRoom) ? '💼 Business Channel' : 'Sanctuary Group Circle'}
                    </p>
                  )}
                </div>

                {activeRoom.description && (
                  <p className="text-xs text-app-text bg-white/5 p-3 rounded-2xl border border-white/10 text-left leading-relaxed w-full">
                    {activeRoom.description}
                  </p>
                )}
              </div>

              {/* Status pills */}
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
                  <p className="text-app-text-muted text-[10px] uppercase font-bold">Retention Policy</p>
                  <p className="font-semibold text-app-text flex items-center gap-1 mt-0.5">
                    {isBusinessRoom(activeRoom) ? '💼 Permanent Storage' : '⏱️ 48h Disappearing'}
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
                  <p className="text-app-text-muted text-[10px] uppercase font-bold">Total Members</p>
                  <p className="font-semibold text-brand-primary flex items-center gap-1 mt-0.5">
                    👥 {activeRoom.participants?.length || 1} Participants
                  </p>
                </div>
              </div>

              {/* Participant list / Informational Notice */}
              <div className="space-y-2 border-t border-white/10 pt-3 flex-1 overflow-y-auto pr-1 no-scrollbar">
                {(activeRoom.id === 'group_firdaws_charity' || activeRoom.isPartner || activeRoom.name?.toLowerCase().includes('firdaus')) && (
                  <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-start gap-2.5 mb-2">
                    <ShieldCheck size={16} className="text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-bold text-amber-300">Official Informational Channel</p>
                      <p className="text-[10px] text-slate-300 leading-relaxed mt-0.5">
                        This verified partner hub is strictly reserved for official charity news, relief project announcements, and campaign updates. Direct participant invitations are managed exclusively by Firdaus Charity Organisation administrators.
                      </p>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-app-text">Group Participants ({activeRoom.participants?.length || 1})</p>
                  {activeRoom.type === 'group' && 
                   activeRoom.id !== 'group_firdaws_charity' && 
                   !activeRoom.isPartner && 
                   !activeRoom.name?.toLowerCase().includes('firdauws') && 
                   !activeRoom.name?.toLowerCase().includes('firdaus') && (
                    <button
                      onClick={() => {
                        setShowRoomInfoModal(false);
                        setAddMembersSelected([]);
                        setAddMembersSearch('');
                        setShowAddMembersModal(true);
                      }}
                      className="text-xs font-semibold text-brand-primary hover:underline cursor-pointer flex items-center gap-1"
                    >
                      <UserPlus size={13} />
                      <span>+ Add More</span>
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  {(activeRoom.participants || [myUser.uid]).map(uid => {
                    const isMe = uid === myUser.uid;
                    const member = communityMembers.find(m => m.id === uid);
                    const name = isMe ? (myUser.displayName || 'You') : (activeRoom.participantNames?.[uid] || member?.name || uid);
                    const photo = isMe ? myUser.photoURL : (activeRoom.participantPhotos?.[uid] || member?.photoURL);
                    const isCreator = activeRoom.createdBy === uid;

                    return (
                      <div key={uid} className="p-2 bg-white/5 rounded-xl border border-white/10 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-brand-depth border border-white/10 flex items-center justify-center text-brand-primary font-bold text-xs shrink-0 overflow-hidden">
                            {photo ? (
                              <img src={photo} alt="" className="w-full h-full object-cover" />
                            ) : (
                              name?.[0] || 'U'
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-app-text truncate">
                              {name} {isMe && <span className="text-app-text-muted font-normal">(You)</span>}
                            </p>
                            <p className="text-[10px] text-app-text-muted">
                              {member?.location || 'Sanctuary Member'}
                            </p>
                          </div>
                        </div>

                        <div>
                          {isCreator ? (
                            <span className="text-[9px] px-2 py-0.5 rounded-full bg-brand-primary/20 text-brand-primary font-bold border border-brand-primary/30">
                              Group Admin
                            </span>
                          ) : (
                            <span className="text-[9px] px-2 py-0.5 rounded-full bg-white/5 text-app-text-muted font-medium border border-white/10">
                              Member
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 6. Add Members to Existing Group Modal */}
      <AnimatePresence>
        {showAddMembersModal && activeRoom && (
          <div className="fixed inset-0 z-[200] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-md bg-brand-sidebar border border-white/10 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl my-auto max-h-[90vh] flex flex-col"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-3 shrink-0">
                <div>
                  <h3 className="text-base font-bold text-app-text">Add Members</h3>
                  <p className="text-[11px] text-app-text-muted">Select contacts to add to {getRoomName(activeRoom)}</p>
                </div>
                <button 
                  onClick={() => {
                    setShowAddMembersModal(false);
                    setAddMembersSelected([]);
                  }} 
                  className="text-app-text-muted hover:text-white p-1 rounded-lg hover:bg-white/5 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Search */}
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-app-text-muted" />
                <input
                  type="text"
                  value={addMembersSearch}
                  onChange={(e) => setAddMembersSearch(e.target.value)}
                  placeholder="Search community users to add..."
                  className="w-full bg-white/5 border border-white/10 rounded-xl pl-9 pr-3 py-2 text-xs text-app-text outline-none focus:border-brand-primary"
                />
              </div>

              {/* List of candidates not already in group */}
              <div className="space-y-1.5 max-h-56 overflow-y-auto divide-y divide-white/5 border border-white/10 rounded-xl bg-brand-depth/80 p-1.5 no-scrollbar">
                {communityMembers
                  .filter(m => !(activeRoom.participants || []).includes(m.id))
                  .filter(m => {
                    if (!addMembersSearch.trim()) return true;
                    const t = addMembersSearch.toLowerCase();
                    return m.name?.toLowerCase().includes(t) || m.location?.toLowerCase().includes(t);
                  })
                  .map(member => {
                    const isSelected = addMembersSelected.includes(member.id);
                    return (
                      <div
                        key={member.id}
                        onClick={() => {
                          setAddMembersSelected(prev =>
                            isSelected ? prev.filter(id => id !== member.id) : [...prev, member.id]
                          );
                        }}
                        className={`p-2 rounded-lg flex items-center justify-between gap-3 cursor-pointer transition-all ${
                          isSelected
                            ? 'bg-brand-primary/20 border border-brand-primary/40'
                            : 'hover:bg-white/5 border border-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-brand-primary font-bold text-xs shrink-0 overflow-hidden">
                            {member.photoURL ? (
                              <img src={member.photoURL} alt="" className="w-full h-full object-cover" />
                            ) : (
                              member.name?.[0] || 'U'
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-app-text truncate">{member.name}</p>
                            <p className="text-[10px] text-app-text-muted truncate">{member.location || 'Ummah'}</p>
                          </div>
                        </div>

                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => {}}
                          className="w-4 h-4 rounded accent-brand-primary cursor-pointer shrink-0"
                        />
                      </div>
                    );
                  })}

                {communityMembers.filter(m => !(activeRoom.participants || []).includes(m.id)).length === 0 && (
                  <div className="p-4 text-center text-app-text-muted text-xs">
                    All available sanctuary members are already in this group!
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={addMembersSelected.length === 0}
                onClick={handleAddMembersToActiveRoom}
                className="w-full py-3 bg-brand-primary hover:bg-brand-secondary disabled:opacity-50 text-brand-depth font-bold text-xs rounded-xl transition-all cursor-pointer shadow-lg flex items-center justify-center gap-2"
              >
                <UserPlus size={16} />
                <span>Add ({addMembersSelected.length}) Participants</span>
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 7. Forward Message Modal */}
      <ForwardMessageModal
        isOpen={showForwardModal}
        onClose={() => {
          setShowForwardModal(false);
          setMessageToForward(null);
        }}
        message={messageToForward}
        rooms={rooms}
        currentRoomId={activeRoom?.id || ''}
        onForward={handleForwardMessage}
      />

      {/* 8. Profile Picture Lightbox Modal */}
      <ProfilePictureLightboxModal
        isOpen={showProfileLightbox}
        onClose={() => {
          setShowProfileLightbox(false);
          setSelectedProfileForLightbox(null);
        }}
        profile={selectedProfileForLightbox}
      />

      {/* 9. In-App Confirmation Modal */}
      <AnimatePresence>
        {pendingConfirm && (
          <div className="fixed inset-0 z-[160] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-sm rounded-2xl bg-brand-depth border border-white/15 p-5 shadow-2xl space-y-4"
            >
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-app-text">{pendingConfirm.title}</h3>
                <p className="text-xs text-app-text-muted leading-relaxed">{pendingConfirm.message}</p>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingConfirm(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-app-text-muted hover:text-app-text hover:bg-white/5 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const action = pendingConfirm.onConfirm;
                    setPendingConfirm(null);
                    await action();
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-500 text-white cursor-pointer"
                >
                  {pendingConfirm.confirmLabel}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 10. Embedded Firdaus Charity Hub Modal */}
      {showFirdausHubModal && (
        <div className="fixed inset-0 z-[210] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <div className="relative w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-3xl bg-brand-depth border border-emerald-500/30 p-4 sm:p-6 shadow-2xl">
            <button
              type="button"
              onClick={() => setShowFirdausHubModal(false)}
              className="absolute top-4 right-4 z-10 w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
              title="Close Firdaus Charity Hub"
            >
              <X size={18} />
            </button>
            <FirdausCharityView
              embedded
              currentUser={myUser}
              addHasanat={addHasanat}
              onOpenChatRoom={() => setShowFirdausHubModal(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

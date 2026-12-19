import { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import Cropper from 'react-easy-crop';
import { useNavigate } from 'react-router-dom';
import { 
  User as UserIcon, 
  Mail, 
  Sparkles, 
  Calendar, 
  Clock, 
  Shield, 
  Edit2, 
  CheckCircle, 
  XCircle, 
  Camera, 
  ChevronRight,
  TrendingUp,
  MapPin,
  Globe,
  Bell,
  Database,
  Moon,
  Sun,
  LogOut,
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  MessageSquare,
  UserPlus,
  Users,
  Smartphone,
  Zap,
  Volume2,
  Play,
  Crown,
  Leaf,
  Ticket,
  KeyRound
} from 'lucide-react';
import { trialService } from '../services/trialService.ts';
import { gatePassService } from '../services/gatePassService.ts';
import { db, doc, onSnapshot, updateDoc, serverTimestamp, deleteDoc, collection, query, where, getDocs } from '../lib/sanctuaryStore.ts';
import {
  auth,
  onAuthStateChanged,
  updateProfile,
  deleteUser,
  signInWithGoogle,
  signOut,
  getAuthProviderKind,
  resetPasswordWithEmail,
  mapFirebaseAuthError,
} from '../lib/sanctuaryAuth.ts';
import { handleFirestoreError, OperationType } from '../lib/utils.ts';
import { getUserScopedItem } from '../lib/userStorage.ts';
import { LANGUAGES, GLOBAL_ADHAN_LIST } from '../constants.ts';
import { notificationService } from '../services/notificationService';
import { offlineService, SyncProgress } from '../services/offlineService';
import { NativeAudioBridge } from '../services/nativeAudioService.ts';
import { getAudioStreamUrl } from '../lib/api.ts';

import { apiFetch } from '../lib/api';
import ProfilePictureLightboxModal from './ProfilePictureLightboxModal';
import SubscriptionStatusCard from './SubscriptionStatusCard';
import ConfirmDialog from './ConfirmDialog.tsx';
import islamicGeometryBg from '../assets/images/resource_islamic_geometry_1795771957337.jpg';

interface ProfileImageProps {
  src: string | null;
  name: string;
  size?: 'sm' | 'lg';
  isEditing?: boolean;
}

function ProfileImage({ src, name, size = 'lg', isEditing = false }: ProfileImageProps) {
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(() => Boolean(src) && !src.startsWith('data:'));
  const initials = name?.split(' ').map(n => n[0]).join('').toUpperCase().substring(0, 2) || 'U';

  useEffect(() => {
    setError(false);
    setLoading(Boolean(src) && !src.startsWith('data:'));
  }, [src]);

  const sizeClasses = size === 'lg' ? 'w-32 h-32 md:w-40 md:h-40 rounded-full' : 'w-10 h-10 rounded-full';

  return (
    <div className={`relative ${sizeClasses} overflow-hidden border-4 border-brand-primary/20 shadow-2xl shadow-brand-primary/20 bg-brand-sidebar group`}>
      {src && !error ? (
        <>
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center bg-brand-sidebar">
              <div className="w-8 h-8 border-2 border-brand-primary border-t-transparent rounded-full animate-spin" />
            </div>
          )}
          <img 
            src={src} 
            alt={name} 
            className={`w-full h-full object-cover transition-opacity duration-300 ${loading ? 'opacity-0' : 'opacity-100'}`}
            onLoad={() => setLoading(false)}
            onError={() => {
              setError(true);
              setLoading(false);
            }}
          />
        </>
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-brand-sidebar to-brand-depth text-brand-primary font-black text-4xl italic">
          {initials}
        </div>
      )}
      
      {isEditing && (
        <div data-keep-dark="true" className="absolute inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
           <Camera size={24} className="text-white" />
        </div>
      )}
    </div>
  );
}

interface ProfileViewProps {
  theme: string;
  setTheme: (val: string) => void;
  darkMode: boolean;
  setDarkMode: (val: boolean) => void;
  onLogout: () => void;
  onAccountDeleted?: () => void;
  language: string;
  setLanguage: (val: string) => void;
  isHabibiKing?: boolean;
  currentUser: any;
  onShowPremium?: () => void;
}

export default function ProfileView({ 
  theme, 
  setTheme, 
  darkMode, 
  setDarkMode, 
  onLogout,
  onAccountDeleted,
  language, 
  setLanguage, 
  isHabibiKing,
  currentUser,
  onShowPremium
}: ProfileViewProps) {
  const navigate = useNavigate();
  const [userData, setUserData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [showProfileLightbox, setShowProfileLightbox] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhoto, setEditPhoto] = useState('');
  const [editBio, setEditBio] = useState('');
  const [isGeneratingBio, setIsGeneratingBio] = useState(false);
  const [saving, setSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [androidAuthLoading, setAndroidAuthLoading] = useState(false);
  const [profileAuthFeedback, setProfileAuthFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const executeProfileGoogleSwitch = async () => {
    setPendingConfirm(null);
    try {
      setAndroidAuthLoading(true);
      setProfileAuthFeedback(null);
      await signInWithGoogle();
    } catch (err: any) {
      if (!err?.cancelled) {
        const msg = err?.message || 'Could not switch Google account right now.';
        setProfileAuthFeedback({ type: 'error', message: msg });
        notificationService.notify('Google Account Notice', msg, 'system');
      }
    } finally {
      setAndroidAuthLoading(false);
    }
  };

  const handleProfileGoogleSwitch = () => {
    setPendingConfirm({
      title: 'Switch Google Account?',
      message: 'You will pick another Google account to sign into Habibi Sanctuary. If you cancel the picker, you will remain signed in to your current account.',
      confirmLabel: 'Switch Account',
      variant: 'warning',
      onConfirm: executeProfileGoogleSwitch,
    });
  };

  const handleProfilePasswordReset = async () => {
    const email = auth.currentUser?.email || currentUser?.email;
    if (!email) return;
    try {
      setAndroidAuthLoading(true);
      setProfileAuthFeedback(null);
      await resetPasswordWithEmail(email);
      const msg = `Password reset link sent to ${email}. Check your inbox or spam folder.`;
      setProfileAuthFeedback({ type: 'success', message: msg });
      notificationService.notify('Password Reset Sent', msg, 'system');
    } catch (err: any) {
      const msg = mapFirebaseAuthError(err, 'reset');
      setProfileAuthFeedback({ type: 'error', message: msg });
      notificationService.notify('Password Reset Error', msg, 'system');
    } finally {
      setAndroidAuthLoading(false);
    }
  };

  // Cropping states
  const [showCropper, setShowCropper] = useState(false);
  const [tempImage, setTempImage] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<any>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const onCropComplete = useCallback((_setCroppedArea: any, pixels: any) => {
    setCroppedAreaPixels(pixels);
  }, []);

  const createImage = (url: string): Promise<HTMLImageElement> =>
    new Promise((resolve, reject) => {
      const image = new Image();
      image.addEventListener('load', () => resolve(image));
      image.addEventListener('error', (error) => reject(error));
      image.setAttribute('crossOrigin', 'anonymous');
      image.src = url;
    });

  const getCroppedImg = async (imageSrc: string, pixelCrop: any): Promise<string> => {
    const image = await createImage(imageSrc);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    if (!ctx) return '';

    // Limit size to prevent "URL too long" errors
    const MAX_SIZE = 400;
    let width = pixelCrop.width;
    let height = pixelCrop.height;

    if (width > MAX_SIZE || height > MAX_SIZE) {
      const ratio = Math.min(MAX_SIZE / width, MAX_SIZE / height);
      width *= ratio;
      height *= ratio;
    }

    canvas.width = width;
    canvas.height = height;

    ctx.drawImage(
      image,
      pixelCrop.x,
      pixelCrop.y,
      pixelCrop.width,
      pixelCrop.height,
      0,
      0,
      width,
      height
    );

    return canvas.toDataURL('image/jpeg', 0.8); // Add quality reduction as well
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      setCrop({ x: 0, y: 0 });
      setZoom(1);
      setCroppedAreaPixels(null);
      setTempImage(reader.result as string);
      setShowCropper(true);
    });
    reader.readAsDataURL(file);
  };

  const handleCropSave = async () => {
    try {
      if (!tempImage) return;
      let pixels = croppedAreaPixels;
      if (!pixels) {
        const img = await createImage(tempImage);
        const side = Math.min(img.width, img.height);
        pixels = {
          x: Math.max(0, Math.floor((img.width - side) / 2)),
          y: Math.max(0, Math.floor((img.height - side) / 2)),
          width: side,
          height: side,
        };
      }
      const croppedImageBase64 = await getCroppedImg(tempImage, pixels);
      if (croppedImageBase64) {
        setEditPhoto(croppedImageBase64);
        setIsEditing(true);
      }
      setShowCropper(false);
      setTempImage(null);
    } catch (e) {
      console.error('Failed to crop profile image:', e);
    }
  };

  // Settings states
  const [offlineMode, setOfflineMode] = useState(() => localStorage.getItem('offline-mode') === 'true');
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [cacheSize, setCacheSize] = useState<string | null>(null);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(() => localStorage.getItem('last-sync-time'));
  const [isRemindersExpanded, setIsRemindersExpanded] = useState(false);
  const [communityNotifs, setCommunityNotifs] = useState(() => localStorage.getItem('community-notifs') !== 'false');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  const [reminders, setReminders] = useState(() => {
    const saved = localStorage.getItem('prayer-reminders');
    return saved ? JSON.parse(saved) : {
      Fajr: true, Dhuhr: true, Asr: true, Maghrib: true, Isha: true, Adhan: true, Global: true
    };
  });

  const [preferredAdhan, setPreferredAdhan] = useState(() => localStorage.getItem('preferred-adhan-id') || 'makkah');
  const [customAdhanUrl, setCustomAdhanUrl] = useState(() => localStorage.getItem('preferred-adhan-custom-url') || '');

  // VIP Gate Pass Redemption State (MH-VIP Code System)
  const [vipPassInput, setVipPassInput] = useState('');
  const [vipPassStatus, setVipPassStatus] = useState<{
    type: 'idle' | 'loading' | 'success' | 'error';
    message: string;
  }>({ type: 'idle', message: '' });
  const [isShakingVipPass, setIsShakingVipPass] = useState(false);
  const vipPassShakeTimerRef = useRef<number | null>(null);

  const triggerVipPassShake = () => {
    NativeAudioBridge.playErrorSound();
    if (vipPassShakeTimerRef.current) window.clearTimeout(vipPassShakeTimerRef.current);
    setIsShakingVipPass(false);
    requestAnimationFrame(() => {
      setIsShakingVipPass(true);
      vipPassShakeTimerRef.current = window.setTimeout(() => setIsShakingVipPass(false), 460);
    });
  };

  const handleRedeemVipGatePass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vipPassInput.trim()) {
      triggerVipPassShake();
      setVipPassStatus({
        type: 'error',
        message: 'Please enter a valid 15-character Gate Pass starting with MH (e.g. MH-VIP-7K9P3M2X).'
      });
      return;
    }

    setVipPassStatus({ type: 'loading', message: 'Validating Gate Pass...' });

    try {
      const result = await gatePassService.redeemGatePass(vipPassInput, currentUser);
      if (result.success) {
        setVipPassStatus({
          type: 'success',
          message: result.message
        });
        setVipPassInput('');
        if (userData) {
          setUserData({ ...userData, isPremium: true });
        }
      } else {
        triggerVipPassShake();
        setVipPassStatus({
          type: 'error',
          message: result.message
        });
      }
    } catch (err: any) {
      triggerVipPassShake();
      setVipPassStatus({
        type: 'error',
        message: err?.message || 'Failed to redeem pass. Please try again.'
      });
    }
  };

  useEffect(() => {
    if (!currentUser?.uid || currentUser.uid.startsWith('local_') || currentUser.uid.startsWith('rest_')) {
      setLoading(false);
      return;
    }

    let unsubFirestore: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      if (unsubFirestore) {
        unsubFirestore();
        unsubFirestore = null;
      }
      if (!fbUser) {
        setLoading(false);
        return;
      }

      const userRef = doc(db, 'users', fbUser.uid);
      unsubFirestore = onSnapshot(userRef, (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          setUserData(data);
          setEditName(data.displayName || '');
          setEditPhoto(data.photoURL || '');
          setEditBio(data.bio || '');
        }
        setLoading(false);
      }, (error) => {
        console.warn('Profile user sync error:', error);
        setLoading(false);
      });
    });

    return () => {
      unsubAuth();
      if (unsubFirestore) unsubFirestore();
    };
  }, [currentUser?.uid]);

  useEffect(() => {
    localStorage.setItem('prayer-reminders', JSON.stringify(reminders));
  }, [reminders]);

  useEffect(() => {
    localStorage.setItem('preferred-adhan-id', preferredAdhan);
  }, [preferredAdhan]);

  useEffect(() => {
    localStorage.setItem('preferred-adhan-custom-url', customAdhanUrl);
  }, [customAdhanUrl]);

  useEffect(() => {
    if (offlineMode) {
      offlineService.getCacheSize().then(setCacheSize);
    } else {
      setCacheSize(null);
    }
  }, [offlineMode]);

  const handleSave = async () => {
    if (!currentUser) return;

    const trimmedName = editName.trim();
    if (!trimmedName) {
      setNameError('Divine identity requires a name.');
      return;
    }
    if (trimmedName.length > 50) {
      setNameError('Name is too long (max 50 characters).');
      return;
    }
    setNameError(null);

    const nextBio = (editBio || '').trim().slice(0, 500);
    const nextPhoto = (editPhoto || '').trim() || `https://api.dicebear.com/7.x/avataaars/svg?seed=${currentUser.uid}`;

    setSaving(true);
    try {
      await updateProfile(currentUser, {
        displayName: trimmedName,
        photoURL: nextPhoto,
        bio: nextBio
      });

      setUserData((prev: any) => ({
        ...(prev || {}),
        displayName: trimmedName,
        photoURL: nextPhoto,
        bio: nextBio,
        lastSeen: new Date().toISOString()
      }));
      window.dispatchEvent(new CustomEvent('sanctuary_user_updated', {
        detail: { uid: currentUser.uid, displayName: trimmedName, photoURL: nextPhoto, bio: nextBio }
      }));

      notificationService.notify('Profile Synchronized', 'Your photo and bio have been saved to your Sanctuary profile.', 'system');
      setIsEditing(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${currentUser.uid}`);
    } finally {
      setSaving(false);
    }
  };

  const generateBio = async () => {
    if (isGeneratingBio) return;
    setIsGeneratingBio(true);
    try {
      const response = await apiFetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: `Generate a short (max 20 words), poetic, spiritual bio for a person named ${editName}. Focus on peace, growth, and the ummah. Return only the bio text.` }] }],
          systemInstruction: "You are a specialized spiritual bio generator for the Sanctuary app. Output only the bio, no quotes or intro.",
          responseLength: 'short',
          webSearch: false
        })
      });
      if (!response.ok) throw new Error(`Status ${response.status}`);
      const data = await response.json();
      if (data.text) {
        setEditBio(data.text.trim());
      }
    } catch (e) {
      console.error("Bio generation failed", e);
    } finally {
      setIsGeneratingBio(false);
    }
  };

  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    variant: 'danger' | 'warning' | 'primary';
    requireConfirmationText?: string;
    onConfirm: () => Promise<void> | void;
  } | null>(null);

  const toggleGlobalReminders = async () => {
    const newVal = !reminders.Global;
    if (newVal) {
      const granted = await notificationService.requestPermission();
      if (!granted) {
        notificationService.notify('Browser Permission Needed', 'Please enable notifications in your browser settings to receive alerts.', 'system');
        return;
      }
      notificationService.notify('Notifications Active', 'You will now receive alerts for prayers.', 'system');
    }
    setReminders(prev => ({ ...prev, Global: newVal }));
  };

  const toggleIndividualReminder = (key: string) => {
    setReminders(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const adhanOptions = [
    { id: 'makkah', name: 'Makkah (Grand Mosque)', city: 'Saudi Arabia' },
    { id: 'madinah', name: 'Madinah (Prophet\'s Mosque)', city: 'Saudi Arabia' },
    { id: 'mishary', name: 'Mishary Rashid Alafasy', city: 'Kuwait' },
    { id: 'turkey', name: 'Turkish Style', city: 'Istanbul' },
    { id: 'movie_style', name: 'Cinematic Adhan', city: 'Spiritual' },
    { id: 'sharjah', name: 'Sharjah Mosque', city: 'UAE' },
    { id: 'bosnia', name: 'Bosnian Adhan', city: 'Sarajevo' },
    { id: 'africa', name: 'African Adhan', city: 'West Africa' },
    { id: 'custom', name: 'Custom Upload', city: 'Personal' }
  ];

  const handleCustomAudioUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        notificationService.notify('File Too Large', 'Audio file too large. Please select a file smaller than 2MB.', 'system');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        setCustomAdhanUrl(reader.result as string);
        setPreferredAdhan('custom');
      };
      reader.readAsDataURL(file);
    }
  };

  const testAdhan = () => {
    let audioUrl = '';
    if (preferredAdhan === 'custom' && customAdhanUrl) {
      audioUrl = customAdhanUrl;
    } else {
      const found = GLOBAL_ADHAN_LIST.find(a => a.id === preferredAdhan);
      audioUrl = found ? found.audioUrl : (GLOBAL_ADHAN_LIST[0]?.audioUrl || '');
    }

    const streamUrl = getAudioStreamUrl(audioUrl);
    if (!streamUrl) return;

    const audio = new Audio(streamUrl);
    audio.preload = 'auto';
    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise.catch(e => {
        if (e.name === 'AbortError' || e.message?.includes('interrupted')) return;
        console.warn("Test playback failed or interrupted:", e);
      });
    }
  };

  const startSync = async () => {
    await offlineService.syncFullQuran(async (progress) => {
      setSyncProgress(progress);
      if (progress.current % 10 === 0 || progress.status === 'completed') {
        const size = await offlineService.getCacheSize();
        setCacheSize(size);
      }
      if (progress.status === 'completed') {
        const now = new Date().toLocaleString();
        localStorage.setItem('last-sync-time', now);
        setLastSyncTime(now);
        setOfflineMode(true);
        setTimeout(() => setSyncProgress(null), 3000);
      }
    });
  };

  const toggleOfflineMode = () => {
    if (!offlineMode) {
      setPendingConfirm({
        title: 'Enable Offline Sanctuary',
        message: 'Download Quran data (~50MB) for offline access?',
        confirmLabel: 'Enable Offline',
        variant: 'primary',
        onConfirm: async () => {
          setPendingConfirm(null);
          startSync();
        }
      });
    } else {
      setPendingConfirm({
        title: 'Disable Offline Mode',
        message: 'Disable Offline Mode and clear cached Quran data?',
        confirmLabel: 'Disable & Clear',
        variant: 'warning',
        onConfirm: async () => {
          setPendingConfirm(null);
          await offlineService.clearCache();
          setOfflineMode(false);
          setCacheSize(null);
          localStorage.removeItem('last-sync-time');
          setLastSyncTime(null);
        }
      });
    }
  };

  const executeDeleteAccount = async () => {
    if (!currentUser) return;
    setPendingConfirm(null);
    setIsDeletingAccount(true);
    try {
      localStorage.removeItem('offline-mode');
      localStorage.removeItem('last-sync-time');
      localStorage.removeItem('prayer-reminders');
      localStorage.removeItem('community-notifs');
      await offlineService.clearCache();

      await deleteUser(currentUser);

      notificationService.notify('Account Deleted', 'Your account and records have been permanently removed from the sanctuary.', 'system');
      if (onAccountDeleted) {
        await onAccountDeleted();
      } else {
        window.location.reload();
      }
    } catch (error: any) {
      if (error.code === 'auth/requires-recent-login') {
        notificationService.notify('Re-Authentication Needed', 'For security, please sign out and sign back in before deleting your account.', 'system');
      } else {
        handleFirestoreError(error, OperationType.DELETE, `users/${currentUser.uid}`);
      }
    } finally {
      setIsDeletingAccount(false);
    }
  };

  const handleDeleteAccount = () => {
    if (!currentUser) return;
    setPendingConfirm({
      title: 'Delete Account Permanently?',
      message: 'This will permanently delete your account, profile, Hasanat, bookmarks, and settings. This action cannot be undone.',
      confirmLabel: 'Delete Permanently',
      variant: 'danger',
      requireConfirmationText: 'DELETE',
      onConfirm: executeDeleteAccount
    });
  };

  const [incomingRequests, setIncomingRequests] = useState<any[]>([]);

  useEffect(() => {
    const uid = auth.currentUser?.uid || currentUser?.uid;
    if (!uid || !auth.currentUser) return;

    const q = query(
      collection(db, 'friend_requests'),
      where('toId', '==', uid),
      where('status', '==', 'pending')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      setIncomingRequests(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, (error) => {
      console.warn('Profile incoming friend requests error:', error);
    });

    return () => unsubscribe();
  }, [currentUser?.uid]);

  const handleAcceptRequest = async (request: any) => {
    try {
       await updateDoc(doc(db, 'friend_requests', request.id), {
          status: 'accepted',
          acceptedAt: serverTimestamp()
       });
       if (currentUser?.uid && request.fromId) {
         void notificationService.dispatchChatRequestAcceptedNotification({
           recipientId: request.fromId,
           accepterId: currentUser.uid,
           accepterName: currentUser.displayName || 'Sanctuary Member',
         });
       }
       notificationService.notify('Circle Expanded', `You are now connected with ${request.fromName}.`, 'community', '/chat');
    } catch (error) {
       handleFirestoreError(error, OperationType.WRITE, `friend_requests/${request.id}`);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-40 gap-6">
        <div className="w-16 h-16 border-4 border-brand-primary border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-black text-brand-primary uppercase tracking-[0.3em] animate-pulse">Syncing Soul Data</p>
      </div>
    );
  }

  if (!currentUser || !userData) {
    return (
      <div className="flex flex-col items-center justify-center py-40 gap-6 text-center">
        <div className="w-20 h-20 bg-red-400/10 rounded-full flex items-center justify-center text-red-400">
          <XCircle size={40} />
        </div>
        <div>
          <h2 className="text-2xl font-bold text-white mb-2">Sanctuary Disconnected</h2>
          <p className="text-slate-400 max-w-xs">Please sign in to view your spiritual profile.</p>
        </div>
      </div>
    );
  }

  const creationDate = userData?.createdAt 
    ? (userData.createdAt.toDate ? userData.createdAt.toDate().toLocaleDateString() : new Date(userData.createdAt).toLocaleDateString()) 
    : 'N/A';
  const lastSeenDate = userData?.lastSeen 
    ? (userData.lastSeen.toDate ? userData.lastSeen.toDate().toLocaleString() : new Date(userData.lastSeen).toLocaleString()) 
    : 'N/A';

  return (
    <div className="space-y-8 pb-20">
      {/* HEADER / PROFILE HERO */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-sidebar/90 via-[#081b28]/85 to-brand-depth/95 border border-white/10 p-6 sm:p-8 shadow-2xl">
        <img
          src={islamicGeometryBg}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover opacity-15 pointer-events-none"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-brand-depth/90 via-[#081b28]/80 to-brand-depth/95 pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row items-center gap-6 sm:gap-8 md:gap-12">
          <div
            className="relative cursor-pointer group/avatar"
            onClick={() => {
              if (isEditing) {
                fileInputRef.current?.click();
              } else {
                setShowProfileLightbox(true);
              }
            }}
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept="image/*"
              className="hidden"
            />
            <ProfileImage
              src={isEditing ? editPhoto : userData.photoURL}
              name={userData.displayName || 'User'}
              isEditing={isEditing}
            />
            {isEditing ? (
              <div className="absolute -bottom-2 -right-2 w-10 h-10 bg-brand-primary text-brand-depth rounded-full flex items-center justify-center shadow-xl z-20">
                <Camera size={18} />
              </div>
            ) : (
              <>
                <div data-keep-dark="true" className="absolute inset-0 bg-black/45 rounded-full opacity-0 group-hover/avatar:opacity-100 transition-opacity flex flex-col items-center justify-center text-white text-[10px] font-bold gap-1 backdrop-blur-[1px]">
                  <Sparkles size={16} className="text-brand-primary" />
                  <span>View Full Photo</span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditName(userData.displayName || '');
                    setEditPhoto(userData.photoURL || '');
                    setEditBio(userData.bio || '');
                    setIsEditing(true);
                    fileInputRef.current?.click();
                  }}
                  title="Change profile photo"
                  className="absolute -bottom-1 -right-1 w-9 h-9 bg-brand-primary hover:brightness-110 text-brand-depth rounded-full flex items-center justify-center shadow-xl z-20 border-2 border-brand-depth cursor-pointer transition-transform active:scale-95"
                >
                  <Camera size={15} />
                </button>
              </>
            )}
          </div>

          <div className="flex-1 text-center md:text-left space-y-4">
            <div>
              <div className="flex items-center justify-center md:justify-start gap-2.5 mb-1.5 flex-wrap text-[11px] font-black uppercase tracking-[0.22em]">
                {(() => {
                  const liveStatus = trialService.getStatus({ ...currentUser, ...userData });
                  const hasActivePremium = liveStatus.isPremium || (isHabibiKing && !liveStatus.subscriptionExpired);
                  return (
                    <>
                      <span className="text-brand-primary">Spirit Seeker Profile</span>
                      {(currentUser?.email === 'muslimhabibi06@gmail.com' || currentUser?.email === 'ssalilukia9@gmail.com' || userData?.role === 'superadmin' || hasActivePremium) && (
                        <span className="text-amber-300 flex items-center gap-1">
                          · <Crown size={12} className="text-amber-400" /> {currentUser?.email === 'muslimhabibi06@gmail.com' || currentUser?.email === 'ssalilukia9@gmail.com' || userData?.role === 'superadmin' ? 'Google Pro · Super Admin' : 'Active Sanctuary Pass'}
                        </span>
                      )}
                      {liveStatus.isPremium && !(currentUser?.email === 'muslimhabibi06@gmail.com' || currentUser?.email === 'ssalilukia9@gmail.com') && (
                        <span className="text-brand-primary">· Premium Elite</span>
                      )}
                      {isHabibiKing && (
                        <span className="text-yellow-400 flex items-center gap-1">
                          · <Crown size={11} /> Habibi King
                        </span>
                      )}
                    </>
                  );
                })()}
              </div>

              <h1 className="text-3xl md:text-5xl font-black text-white uppercase italic tracking-tighter leading-none mb-2">
                {userData.displayName || 'Unidentified Wanderer'}
              </h1>

              {userData.bio ? (
                <p className="text-sm text-slate-300 font-medium italic mb-2 max-w-lg mx-auto md:mx-0">
                  &quot;{userData.bio}&quot;
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setEditName(userData.displayName || '');
                    setEditPhoto(userData.photoURL || '');
                    setEditBio('');
                    setIsEditing(true);
                  }}
                  className="text-xs text-slate-400 hover:text-brand-primary italic mb-2 cursor-pointer transition-colors"
                >
                  + Add a bio to your Sanctuary profile
                </button>
              )}

              <div className="flex items-center justify-center md:justify-start gap-4 text-slate-400 font-medium">
                <div className="flex items-center gap-1.5 text-xs">
                  <Mail size={14} className="text-brand-primary/70" />
                  {currentUser.email}
                </div>
                <div className="w-[1px] h-3 bg-white/15 hidden sm:block" />
                <div className={`flex items-center gap-1.5 text-xs ${currentUser.emailVerified ? 'text-green-400' : 'text-amber-400'}`}>
                  {currentUser.emailVerified ? <CheckCircle size={14} /> : <XCircle size={14} />}
                  {currentUser.emailVerified ? 'Verified' : 'Unverified'}
                </div>
              </div>
            </div>

            {!isEditing && (
              <div className="flex flex-col sm:flex-row items-center gap-3">
                <button
                  onClick={() => {
                    setEditName(userData.displayName || '');
                    setEditPhoto(userData.photoURL || '');
                    setEditBio(userData.bio || '');
                    setNameError(null);
                    setIsEditing(true);
                  }}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-2.5 border border-brand-primary/35 hover:bg-brand-primary/10 rounded-xl text-[11px] font-black text-brand-primary uppercase tracking-widest transition-all cursor-pointer min-h-[40px]"
                >
                  <Edit2 size={13} /> Edit Profile, Photo &amp; Bio
                </button>

                {currentUser?.uid?.startsWith('local_') && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-2.5 border border-white/15 hover:bg-white/5 rounded-xl text-[11px] font-black text-white uppercase tracking-widest transition-all min-h-[40px]"
                  >
                    Open Standalone Browser
                  </a>
                )}
              </div>
            )}

          </div>
        </div>
      </div>

      {/* EDITING CONTROLS */}
      <AnimatePresence>
        {isEditing && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-brand-sidebar/90 via-[#081b28]/85 to-brand-depth/95 border border-brand-primary/30 shadow-2xl space-y-6"
          >
            <h3 className="text-xs font-black text-brand-primary uppercase tracking-[0.3em]">Modification Chamber</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Display Identity</label>
                <div className="relative">
                  <UserIcon className="absolute left-0 top-1/2 -translate-y-1/2 text-brand-primary" size={16} />
                  <input
                    value={editName || ''}
                    onChange={(e) => {
                      setEditName(e.target.value);
                      if (nameError) setNameError(null);
                    }}
                    className={`w-full bg-transparent border-b ${nameError ? 'border-red-500' : 'border-white/20'} py-3 pl-7 text-sm focus:border-brand-primary outline-none transition-all text-white`}
                    placeholder="Enter full name..."
                  />
                </div>
                {nameError && (
                  <p className="text-[10px] font-bold text-red-400 flex items-center gap-1">
                    <AlertCircle size={10} /> {nameError}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Sacred Image (URL or Upload)</label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Camera className="absolute left-0 top-1/2 -translate-y-1/2 text-brand-primary" size={16} />
                    <input
                      value={editPhoto || ''}
                      onChange={(e) => setEditPhoto(e.target.value)}
                      className="w-full bg-transparent border-b border-white/20 py-3 pl-7 text-sm focus:border-brand-primary outline-none transition-all text-white"
                      placeholder="Enter image URL..."
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 border border-brand-primary/35 rounded-xl text-[10px] font-black text-brand-primary uppercase tracking-widest hover:bg-brand-primary/10 transition-all cursor-pointer min-h-[40px]"
                  >
                    Upload
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditPhoto(`https://api.dicebear.com/7.x/avataaars/svg?seed=${currentUser.uid}`)}
                    className="px-3 border border-white/15 rounded-xl text-[10px] font-bold text-slate-300 uppercase tracking-wider hover:bg-white/5 transition-all cursor-pointer min-h-[40px]"
                    title="Reset to default avatar"
                  >
                    Reset
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                  Divine Bio <span className="text-slate-500 font-mono ml-1">({(editBio || '').length}/500)</span>
                </label>
                <button
                  type="button"
                  onClick={generateBio}
                  disabled={isGeneratingBio}
                  className="flex items-center gap-1.5 text-[10px] font-black text-brand-primary uppercase tracking-widest hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles size={11} className={isGeneratingBio ? 'animate-spin' : ''} />
                  {isGeneratingBio ? 'Generating...' : 'AI Spirit Generate'}
                </button>
              </div>
              <textarea
                value={editBio || ''}
                maxLength={500}
                onChange={(e) => setEditBio(e.target.value)}
                placeholder="Share your spiritual journey in a few words..."
                className="w-full bg-transparent border-b border-white/20 py-3 text-xs focus:border-brand-primary outline-none transition-all text-white resize-none h-20"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="flex-1 py-3.5 bg-brand-primary text-brand-depth rounded-xl text-xs font-black uppercase tracking-widest active:scale-95 disabled:opacity-50 transition-all cursor-pointer min-h-[44px]"
              >
                {saving ? 'Saving to Database...' : 'Save Profile Changes'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsEditing(false);
                  setEditName(userData.displayName || '');
                  setEditPhoto(userData.photoURL || '');
                  setEditBio(userData.bio || '');
                  setNameError(null);
                }}
                className="px-6 py-3.5 border border-white/15 rounded-xl text-xs font-black uppercase tracking-widest text-slate-300 hover:text-red-400 transition-all cursor-pointer min-h-[44px]"
              >
                Discard
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* SUBSCRIPTION & TRIAL STATUS LIFECYCLE CARD */}
      <SubscriptionStatusCard
        currentUser={{ ...currentUser, ...userData }}
        onPayPremium={() => {
          if (onShowPremium) {
            onShowPremium();
          } else {
            navigate('/premium');
          }
        }}
        compact
      />

      {/* VIP GATE PASS REDEMPTION (15-CHAR MH-... = 1 MONTH / 30 DAYS) */}
      {(() => {
        const liveStatus = trialService.getStatus({ ...currentUser, ...userData });
        const hasActiveGate = liveStatus.isPremium || (isHabibiKing && !liveStatus.subscriptionExpired);
        return (
          <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-amber-500/10 via-[#081b28]/90 to-brand-depth/95 border border-amber-500/25 shadow-xl space-y-5">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Ticket size={22} className="text-amber-400 shrink-0" />
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base sm:text-lg font-black text-white uppercase tracking-wider">Sanctuary Gate Pass</h3>
                    <span className="text-[10px] font-black text-amber-400 uppercase tracking-widest">
                      · 1-Month Gate (30 Days)
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">
                    Enter your 15-character code starting with <strong className="text-amber-400 font-mono">MH</strong> (including <strong className="text-amber-400 font-mono">-</strong>) for <strong className="text-white">1 Month (30 Days)</strong> of Premium Access.
                  </p>
                </div>
              </div>

              {hasActiveGate ? (
                <div className="text-emerald-300 text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5 shrink-0">
                  <Crown size={12} className="text-amber-400" /> Active Gate Pass
                </div>
              ) : liveStatus.subscriptionExpired ? (
                <div className="text-rose-300 text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5 shrink-0">
                  <XCircle size={12} className="text-rose-400" /> Plan Expired • Locked
                </div>
              ) : null}
            </div>

            {hasActiveGate && (
              <div className="py-3 border-y border-white/10 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-black text-amber-300 uppercase tracking-wider text-[11px]">
                Membership Time Remaining
              </span>
              <span className="font-mono font-bold text-white text-xs tabular-nums">
                {(() => {
                  const exp = userData?.premiumExpiresAt || getUserScopedItem('sanctuary_premium_expires_at', userData || currentUser);
                  if (!exp) return 'Lifetime Access Active';
                  const diff = new Date(exp).getTime() - Date.now();
                  if (diff <= 0) return 'Expired';
                  const days = Math.ceil(diff / (1000 * 60 * 60 * 24));
                  if (days > 1000) return 'Lifetime Access Active';
                  const cycleDays = days > 35 ? 365 : 30;
                  return `${Math.min(cycleDays, Math.max(1, days))} Days Remaining (out of ${cycleDays})`;
                })()}
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-amber-400 via-emerald-400 to-teal-300 rounded-full transition-all duration-500"
                style={{
                  width: (() => {
                    const exp = userData?.premiumExpiresAt || getUserScopedItem('sanctuary_premium_expires_at', userData || currentUser);
                    if (!exp) return '100%';
                    const diff = new Date(exp).getTime() - Date.now();
                    if (diff <= 0) return '0%';
                    const days = Math.ceil(diff / (1000 * 60 * 60 * 24));
                    if (days > 1000) return '100%';
                    const cycleDays = days > 35 ? 365 : 30;
                    return `${Math.min(100, (days / cycleDays) * 100)}%`;
                  })()
                }}
              />
            </div>
          </div>
        )}

        <form onSubmit={handleRedeemVipGatePass} className="space-y-2">
          <div className={`flex flex-col sm:flex-row gap-3 rounded-xl transition-all ${isShakingVipPass ? 'animate-shake-3d code-box-error-3d' : ''}`}>
            <div className="relative flex-1">
              <KeyRound size={16} className="absolute left-0 top-1/2 -translate-y-1/2 text-amber-400" />
              <input
                type="text"
                value={vipPassInput}
                onChange={(e) => {
                  setVipPassInput(e.target.value.toUpperCase());
                  if (vipPassStatus.type !== 'idle') {
                    setVipPassStatus({ type: 'idle', message: '' });
                  }
                }}
                placeholder="Enter 15-Char Gate Pass (e.g. MH-VIP-7K9P3M2X)"
                className="w-full bg-transparent border-b border-amber-500/40 focus:border-amber-400 py-3 pl-7 pr-4 text-xs text-white uppercase font-mono tracking-wider placeholder:text-slate-500 outline-none transition-all"
              />
            </div>
            <button
              type="submit"
              disabled={vipPassStatus.type === 'loading'}
              className="btn-3d btn-3d-aurora sheen-3d px-6 py-3 bg-gradient-to-r from-amber-400 to-orange-500 hover:brightness-110 text-brand-depth font-black text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2 min-h-[44px]"
            >
              <Ticket size={14} />
              <span>{vipPassStatus.type === 'loading' ? 'Verifying...' : 'Redeem 1-Month Pass'}</span>
            </button>
          </div>

          <AnimatePresence>
            {vipPassStatus.message && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className={`pt-2 text-xs font-bold flex items-center gap-2 ${
                  vipPassStatus.type === 'success' ? 'text-emerald-300' : 'text-red-300'
                }`}
              >
                {vipPassStatus.type === 'success' ? (
                  <CheckCircle size={14} className="shrink-0 text-emerald-400" />
                ) : (
                  <XCircle size={14} className="shrink-0 text-red-400" />
                )}
                <span>{vipPassStatus.message}</span>
              </motion.div>
            )}
          </AnimatePresence>
        </form>
      </div>
        );
      })()}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* SETTINGS SECTION 1: APPEARANCE */}
        <section className="p-6 rounded-3xl bg-gradient-to-br from-brand-sidebar/85 via-[#081b28]/80 to-brand-depth/95 border border-white/10 shadow-xl space-y-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Sparkles size={16} className="text-brand-primary" />
              <h3 className="text-xs font-black text-white uppercase tracking-widest">Aura & Themes</h3>
            </div>
            <button
              type="button"
              onClick={() => setDarkMode(!darkMode)}
              className="px-3 py-1.5 rounded-xl bg-brand-primary/15 border border-brand-primary/30 text-brand-primary text-[11px] font-bold flex items-center gap-1.5 cursor-pointer hover:bg-brand-primary/25 transition-all"
            >
              {darkMode ? <Sun size={13} /> : <Moon size={13} />}
              <span>{darkMode ? 'Light Mode' : 'Dark Mode'}</span>
            </button>
          </div>

          <div className="space-y-6">
            <div className="space-y-3 pb-4 border-b border-white/10">
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Select Your Sanctuary Essence</p>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { id: 'light_cool', label: 'Pearl Breeze', desc: 'Crisp & Cool', icon: Sun, color: 'bg-emerald-500' },
                  { id: 'aloha', label: 'Aloha Gold', desc: 'Royal Serenity', icon: Moon, color: 'bg-amber-600' },
                  { id: 'emerald', label: 'Eden Green', desc: 'Paradise Growth', icon: Leaf, color: 'bg-emerald-600' },
                  { id: 'purple', label: 'Mystic Night', desc: 'Royal Spirit', icon: Zap, color: 'bg-purple-600' }
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setTheme(t.id)}
                    className={`p-3 rounded-xl flex items-center gap-3 transition-all cursor-pointer min-h-[48px] ${
                      theme === t.id
                        ? 'bg-brand-primary/15 text-white ring-1 ring-brand-primary/50'
                        : 'bg-black/25 text-slate-400 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <div className={`w-8 h-8 rounded-full ${t.color} flex items-center justify-center text-white shrink-0`}>
                      <t.icon size={15} />
                    </div>
                    <div className="text-left min-w-0">
                      <p className="text-[11px] font-black text-white uppercase leading-none mb-1 truncate">{t.label}</p>
                      <p className="text-[9px] font-bold text-slate-400 uppercase truncate">{t.desc}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>

             <div className="py-2 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Globe size={18} className="text-brand-primary" />
                  <div>
                    <p className="text-sm font-bold text-slate-200">Language</p>
                    <p className="text-[11px] text-slate-400">Translation context</p>
                  </div>
                </div>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="bg-black/35 rounded-lg border border-white/10 text-[11px] font-black uppercase tracking-widest py-1.5 px-3 outline-none text-brand-primary cursor-pointer"
                >
                  {LANGUAGES.map(lang => (
                    <option key={lang.code} value={lang.code} className="bg-slate-900 text-white">{lang.name}</option>
                  ))}
                </select>
             </div>
          </div>
        </section>

        {/* SETTINGS SECTION 2: NOTIFICATIONS */}
        <section className="p-6 rounded-3xl bg-gradient-to-br from-brand-sidebar/85 via-[#081b28]/80 to-brand-depth/95 border border-white/10 shadow-xl space-y-6">
          <div className="flex items-center gap-2.5">
            <Bell size={16} className="text-brand-primary" />
            <h3 className="text-xs font-black text-white uppercase tracking-widest">Divine Signals</h3>
          </div>

          <div className="divide-y divide-white/10 border-t border-white/10">
            <div className="flex items-center justify-between py-4" onClick={() => setIsRemindersExpanded(!isRemindersExpanded)}>
              <div className="flex items-center gap-3 cursor-pointer">
                <Bell size={18} className="text-brand-primary" />
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-bold text-slate-200">Prayer Alerts</p>
                    <ChevronRight size={13} className={`text-slate-400 transition-transform ${isRemindersExpanded ? 'rotate-90' : ''}`} />
                  </div>
                  <p className="text-[11px] text-slate-400">Adhan & Iqamah</p>
                </div>
              </div>
              <button
                onClick={(e) => { e.stopPropagation(); toggleGlobalReminders(); }}
                className={`w-12 h-7 rounded-full transition-all relative cursor-pointer ${reminders.Global ? 'bg-brand-primary' : 'bg-slate-800'}`}
              >
                <div className={`absolute top-1 w-5 h-5 bg-white rounded-full transition-all ${reminders.Global ? 'left-6' : 'left-1'} shadow-md`} />
              </button>
            </div>

            <AnimatePresence>
              {isRemindersExpanded && (
                <motion.div initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }} className="overflow-hidden">
                  <div className="py-4 grid grid-cols-2 gap-4">
                    {['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'].map((p) => (
                      <div key={p} className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-300">{p}</span>
                        <button
                          onClick={() => toggleIndividualReminder(p)}
                          className={`w-10 h-6 rounded-full relative transition-all cursor-pointer ${reminders[p] ? 'bg-brand-primary/50' : 'bg-white/10'}`}
                        >
                          <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${reminders[p] ? 'left-5' : 'left-1'}`} />
                        </button>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <MessageSquare size={18} className="text-brand-primary" />
                <div>
                  <p className="text-sm font-bold text-slate-200">Community Notifs</p>
                  <p className="text-[11px] text-slate-400">Social activity signals</p>
                </div>
              </div>
              <button
                onClick={() => { setCommunityNotifs(!communityNotifs); localStorage.setItem('community-notifs', (!communityNotifs).toString()); }}
                className={`w-12 h-7 rounded-full transition-all relative cursor-pointer ${communityNotifs ? 'bg-brand-primary' : 'bg-slate-800'}`}
              >
                <div className={`absolute top-1 w-5 h-5 bg-white rounded-full transition-all ${communityNotifs ? 'left-6' : 'left-1'} shadow-md`} />
              </button>
            </div>
          </div>

          {/* ADHAN SELECTION SECTION */}
          <div className="pt-4 space-y-4">
            <div className="flex items-center gap-2.5">
              <Volume2 size={16} className="text-brand-primary" />
              <h3 className="text-xs font-black text-white uppercase tracking-widest">Adhan Symphony</h3>
            </div>

            <div className="divide-y divide-white/[0.06] border-t border-white/10">
              {adhanOptions.map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => setPreferredAdhan(opt.id)}
                  className={`w-full flex items-center justify-between py-3 px-1 transition-colors cursor-pointer ${
                    preferredAdhan === opt.id ? 'text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Sun size={16} className={preferredAdhan === opt.id ? 'text-brand-primary' : 'text-slate-500'} />
                    <div className="text-left">
                      <p className={`text-sm font-bold ${preferredAdhan === opt.id ? 'text-white' : 'text-slate-300'}`}>{opt.name}</p>
                      <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold">{opt.city}</p>
                    </div>
                  </div>
                  {preferredAdhan === opt.id && <CheckCircle2 size={16} className="text-brand-primary shrink-0" />}
                </button>
              ))}
            </div>

            {preferredAdhan === 'custom' && (
              <div className="pt-2 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Custom Audio File</span>
                  <label className="cursor-pointer px-4 py-2 bg-brand-primary text-brand-depth rounded-xl text-[10px] font-black uppercase tracking-widest">
                    Choose File
                    <input type="file" className="hidden" accept="audio/*" onChange={handleCustomAudioUpload} />
                  </label>
                </div>
                {customAdhanUrl && (
                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    <Volume2 size={14} className="text-brand-primary" />
                    <span>Custom Adhan Loaded</span>
                  </div>
                )}
              </div>
            )}

            <button
              onClick={testAdhan}
              className="w-full py-3 border border-white/15 hover:border-brand-primary/40 rounded-xl flex items-center justify-center gap-2.5 text-xs font-black text-brand-primary uppercase tracking-widest transition-all cursor-pointer min-h-[44px]"
            >
              <Play size={15} /> Test Sacred Call
            </button>
          </div>
        </section>
      </div>

      {/* SOCIAL CONNECTIVITY */}
      <section className="p-6 rounded-3xl bg-gradient-to-br from-brand-sidebar/85 via-[#081b28]/80 to-brand-depth/95 border border-white/10 shadow-xl space-y-4">
        <div className="flex items-center gap-2.5">
          <UserPlus size={16} className="text-brand-primary" />
          <h3 className="text-xs font-black text-white uppercase tracking-widest">Ummah Connections</h3>
        </div>

        {incomingRequests.length > 0 ? (
          <div className="space-y-4">
            <p className="text-[10px] font-black text-brand-primary uppercase tracking-widest">
              Pending Friendly Requests ({incomingRequests.length})
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 divide-y md:divide-y-0 divide-white/10">
              {incomingRequests.map((req) => (
                <div key={req.id} className="flex items-center justify-between py-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-full overflow-hidden shrink-0">
                      <img src={req.fromPhoto || `https://api.dicebear.com/7.x/avataaars/svg?seed=${req.fromId}`} alt="" className="w-full h-full object-cover" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-white">{req.fromName}</p>
                      <p className="text-[10px] text-slate-400 uppercase font-black">Wants to Connect</p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleAcceptRequest(req)}
                      className="p-2.5 text-brand-primary hover:bg-brand-primary/10 rounded-full transition-all cursor-pointer"
                    >
                      <CheckCircle2 size={20} />
                    </button>
                    <button
                      onClick={async () => {
                        await updateDoc(doc(db, 'friend_requests', req.id), { status: 'rejected' });
                      }}
                      className="p-2.5 text-red-400 hover:bg-red-400/10 rounded-full transition-all cursor-pointer"
                    >
                      <XCircle size={20} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-4">
            <div className="flex items-center gap-3">
              <Users size={24} className="text-slate-500 shrink-0" />
              <div>
                <p className="text-sm font-bold text-white">No pending requests</p>
                <p className="text-xs text-slate-400">Your spiritual circle is in harmony.</p>
              </div>
            </div>
            <button
              onClick={() => navigate('/ummah')}
              className="text-xs font-black text-brand-primary uppercase tracking-wider hover:underline cursor-pointer w-fit"
            >
              Explore Ummah Hub &rarr;
            </button>
          </div>
        )}
      </section>

      {/* ANDROID & SYSTEM NOTIFICATIONS */}
      <section className="p-6 rounded-3xl bg-gradient-to-br from-brand-sidebar/85 via-[#081b28]/80 to-brand-depth/95 border border-white/10 shadow-xl space-y-4">
        <div className="flex items-center gap-2.5">
          <Smartphone size={16} className="text-amber-500" />
          <h3 className="text-xs font-black text-white uppercase tracking-widest">System Notifications</h3>
        </div>

        <div className="space-y-4">
          <div className="space-y-1">
            <p className="text-lg font-bold text-white">Get Notifications on Android</p>
            <p className="text-xs text-slate-400 leading-relaxed">
              Receive real-time prayer alerts and daily hadiths on your device:
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 py-2">
            <div className="space-y-1">
              <p className="text-[10px] font-black text-brand-primary uppercase tracking-wider">Step 1: Install PWA</p>
              <p className="text-xs text-slate-300">Tap the browser menu and select <strong>&apos;Add to Home Screen&apos;</strong>.</p>
            </div>
            <div className="space-y-1">
              <p className="text-[10px] font-black text-brand-primary uppercase tracking-wider">Step 2: Connect Signals</p>
              <p className="text-xs text-slate-300">Tap below to connect your device with the sanctuary notification tower.</p>
            </div>
          </div>

          <button
            onClick={async () => {
              const granted = await notificationService.requestPermission();
              if (granted) {
                notificationService.notify('Sanctuary Connected', 'System notifications successfully enabled for this device.', 'system');
              } else {
                notificationService.notify('Browser Permission Needed', 'Please enable notifications in your regular browser settings.', 'system');
              }
            }}
            className="w-full sm:w-auto px-6 py-3.5 bg-brand-primary text-brand-depth rounded-xl text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2.5 active:scale-95 transition-all cursor-pointer min-h-[44px]"
          >
            <Zap size={16} />
            Connect System Notifications
          </button>
        </div>
      </section>

      {/* DATA & OFFLINE */}
      <section className="p-6 rounded-3xl bg-gradient-to-br from-brand-sidebar/85 via-[#081b28]/80 to-brand-depth/95 border border-white/10 shadow-xl space-y-4">
        <div className="flex items-center gap-2.5">
          <Database size={16} className="text-brand-primary" />
          <h3 className="text-xs font-black text-white uppercase tracking-widest">Data & Persistence</h3>
        </div>

        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Database size={26} className="text-brand-primary shrink-0" />
              <div className="space-y-0.5">
                <h4 className="text-base font-black text-white uppercase tracking-tight">Offline Sanctuary</h4>
                <p className="text-xs text-slate-400 max-w-sm leading-relaxed">Download sacred revelations for study without connection.</p>
                {cacheSize && (
                  <p className="text-[10px] font-black text-brand-primary uppercase tracking-widest flex items-center gap-1.5 pt-1">
                    <CheckCircle2 size={12} /> {cacheSize} Stored {lastSyncTime ? `· ${lastSyncTime}` : ''}
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-3">
              {offlineMode && !syncProgress && (
                <button
                  onClick={() => {
                    setPendingConfirm({
                      title: 'Clear Offline Cache',
                      message: 'Remove all offline Quran data from this device?',
                      confirmLabel: 'Clear Cache',
                      variant: 'danger',
                      onConfirm: async () => {
                        setPendingConfirm(null);
                        await offlineService.clearCache();
                        setCacheSize(null);
                        setOfflineMode(false);
                      }
                    });
                  }}
                  className="p-2 text-slate-400 hover:text-red-400 transition-colors cursor-pointer"
                  title="Clear cache"
                >
                  <RefreshCw size={18} />
                </button>
              )}
              <button
                onClick={toggleOfflineMode}
                disabled={syncProgress?.status === 'syncing'}
                className={`w-16 h-9 rounded-full transition-all relative cursor-pointer ${offlineMode ? 'bg-brand-primary' : 'bg-slate-800'} ${syncProgress?.status === 'syncing' ? 'opacity-50' : ''}`}
              >
                <div className={`absolute top-1.5 w-6 h-6 bg-white rounded-full transition-all ${offlineMode ? 'left-8' : 'left-1.5'} shadow-lg`} />
              </button>
            </div>
          </div>

          {syncProgress && (
            <div className="space-y-2 pt-3 border-t border-white/10">
              <div className="flex justify-between items-center text-[11px] font-black uppercase tracking-widest text-brand-primary tabular-nums">
                <span>Syncing Verse Data</span>
                <span>{Math.round((syncProgress.current / syncProgress.total) * 100)}%</span>
              </div>
              <div className="w-full bg-white/10 h-1.5 rounded-full overflow-hidden">
                <motion.div animate={{ width: `${(syncProgress.current / syncProgress.total) * 100}%` }} className="h-full bg-brand-primary" />
              </div>
            </div>
          )}
        </div>
      </section>

      {/* CROPPER MODAL */}
      <AnimatePresence>
        {showCropper && tempImage && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-sm p-4 md:p-8"
          >
            <div className="bg-brand-sidebar w-full max-w-2xl rounded-3xl overflow-hidden flex flex-col h-[80vh] border border-white/10">
              <div className="p-6 border-b border-white/5 flex items-center justify-between">
                <div className="flex items-center gap-3">
                   <div className="w-8 h-8 bg-brand-primary/20 rounded-lg flex items-center justify-center text-brand-primary">
                      <Camera size={16} />
                   </div>
                   <h3 className="text-xs font-black text-white uppercase tracking-[0.3em]">Sacred Framing</h3>
                </div>
                <button 
                  onClick={() => { setShowCropper(false); setTempImage(null); }}
                  className="p-2 hover:bg-white/5 rounded-full text-slate-500 transition-all"
                >
                  <XCircle size={24} />
                </button>
              </div>

              <div className="relative flex-1 bg-black">
                <Cropper
                  image={tempImage}
                  crop={crop}
                  zoom={zoom}
                  aspect={1}
                  onCropChange={setCrop}
                  onCropComplete={onCropComplete}
                  onZoomChange={setZoom}
                  cropShape="rect"
                  showGrid={true}
                />
              </div>

              <div className="p-8 space-y-6 bg-brand-sidebar/80">
                <div className="space-y-3">
                  <div className="flex justify-between text-[10px] font-black uppercase tracking-widest text-slate-500">
                    <span>Magnification</span>
                    <span>{Math.round(zoom * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    value={zoom}
                    min={1}
                    max={3}
                    step={0.1}
                    aria-labelledby="Zoom"
                    onChange={(e) => setZoom(Number(e.target.value))}
                    className="w-full accent-brand-primary h-1 bg-white/5 rounded-full cursor-pointer appearance-none"
                  />
                </div>

                <div className="flex gap-4">
                  <button 
                    onClick={handleCropSave}
                    className="flex-1 py-4 bg-brand-primary text-brand-depth rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-brand-primary/20 active:scale-95 transition-all"
                  >
                    Set Sacred Image
                  </button>
                  <button 
                    onClick={() => { setShowCropper(false); setTempImage(null); }}
                    className="px-8 py-4 bg-white/5 border border-white/10 rounded-2xl text-[10px] font-black uppercase tracking-widest hover:text-red-400 transition-all"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* STATS & INFO ROW */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="p-6 rounded-2xl bg-gradient-to-br from-brand-sidebar/85 via-[#081b28]/80 to-brand-depth/95 border border-white/10 shadow-xl flex items-center gap-4">
          <TrendingUp size={24} className="text-brand-primary shrink-0" />
          <div>
            <p className="text-[10px] font-black text-brand-primary uppercase tracking-[0.2em]">Total Hasanat</p>
            <p className="text-3xl font-black text-white tracking-tighter tabular-nums">{userData.hasanat || 0}</p>
          </div>
        </div>

        <div className="p-6 rounded-2xl bg-gradient-to-br from-brand-sidebar/85 via-[#081b28]/80 to-brand-depth/95 border border-white/10 shadow-xl space-y-3">
          <div className="flex items-center gap-3">
            <Calendar size={16} className="text-brand-primary/70" />
            <div>
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Established</p>
              <p className="text-xs font-bold text-white">{creationDate}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Clock size={16} className="text-brand-primary/70" />
            <div>
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Last Presence</p>
              <p className="text-xs font-bold text-white uppercase">{lastSeenDate}</p>
            </div>
          </div>
        </div>

        <div className="p-6 rounded-2xl bg-gradient-to-br from-brand-sidebar/85 via-[#081b28]/80 to-brand-depth/95 border border-white/10 shadow-xl flex flex-col justify-center gap-3">
          {getAuthProviderKind(auth.currentUser) === 'google' && (
            <button
              type="button"
              onClick={handleProfileGoogleSwitch}
              disabled={androidAuthLoading}
              className="w-full flex items-center justify-between py-3 px-1 border-b border-white/10 hover:border-white/30 transition-all group cursor-pointer disabled:opacity-50"
            >
              <div className="flex items-center gap-3">
                <Smartphone size={18} className="text-brand-primary shrink-0" />
                <span className="text-xs font-black text-white uppercase tracking-widest">
                  {androidAuthLoading ? 'Connecting...' : 'Switch Google Account'}
                </span>
              </div>
              <ArrowRight size={15} className="text-slate-400 group-hover:translate-x-1 transition-transform" />
            </button>
          )}
          {(auth.currentUser?.email || currentUser?.email) && (
            <button
              type="button"
              onClick={handleProfilePasswordReset}
              disabled={androidAuthLoading}
              className="w-full flex items-center justify-between py-3 px-1 border-b border-white/10 hover:border-white/30 transition-all group cursor-pointer disabled:opacity-50"
            >
              <div className="flex items-center gap-3">
                <KeyRound size={18} className="text-brand-primary shrink-0" />
                <span className="text-xs font-black text-white uppercase tracking-widest">
                  {androidAuthLoading
                    ? 'Sending...'
                    : getAuthProviderKind(auth.currentUser) === 'google'
                    ? 'Set / Reset Password'
                    : 'Reset Password'}
                </span>
              </div>
              <ArrowRight size={15} className="text-slate-400 group-hover:translate-x-1 transition-transform" />
            </button>
          )}
          {profileAuthFeedback && (
            <div
              className={`text-[11px] font-semibold px-3 py-2 rounded-xl border ${
                profileAuthFeedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}
            >
              {profileAuthFeedback.message}
            </div>
          )}

          <button
            onClick={onLogout}
            className="w-full flex items-center justify-between py-3 px-1 border-b border-white/10 hover:border-white/30 transition-all group cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <LogOut size={18} className="text-slate-400" />
              <span className="text-xs font-black text-white uppercase tracking-widest">Sign Out</span>
            </div>
            <ArrowRight size={15} className="text-slate-400 group-hover:translate-x-1 transition-transform" />
          </button>

          <button
            onClick={handleDeleteAccount}
            disabled={isDeletingAccount}
            className="w-full flex items-center justify-between py-3 px-1 text-red-400 hover:text-red-300 transition-all group cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <XCircle size={18} className="text-red-500" />
              <span className="text-xs font-black uppercase tracking-widest">
                {isDeletingAccount ? 'Erasing...' : 'Delete Account'}
              </span>
            </div>
            <AlertCircle size={15} className="text-red-500 opacity-70 group-hover:opacity-100 transition-opacity" />
          </button>
        </div>
      </div>

      {/* Profile Picture Lightbox Modal */}
      <ProfilePictureLightboxModal
        isOpen={showProfileLightbox}
        onClose={() => setShowProfileLightbox(false)}
        profile={{
          name: userData?.displayName || currentUser?.displayName || 'Believer',
          photoUrl: userData?.photoURL || currentUser?.photoURL || null,
          email: currentUser?.email || undefined,
          role: userData?.role || (userData?.isPremium || isHabibiKing ? 'Premium Elite Believer' : 'Sanctuary Seeker'),
          isPremium: !!(userData?.isPremium || isHabibiKing),
          hasanat: userData?.hasanat || 0,
          joinedDate: creationDate,
          bio: userData?.bio || 'Devoted seeker on the path of peace and barakah.',
          isCurrentUser: true,
          onEditPhoto: () => {
            setShowProfileLightbox(false);
            setIsEditing(true);
            setTimeout(() => fileInputRef.current?.click(), 150);
          }
        }}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ''}
        message={pendingConfirm?.message || ''}
        confirmLabel={pendingConfirm?.confirmLabel || 'Confirm'}
        variant={pendingConfirm?.variant || 'warning'}
        requireConfirmationText={pendingConfirm?.requireConfirmationText}
        onConfirm={() => pendingConfirm?.onConfirm()}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
}

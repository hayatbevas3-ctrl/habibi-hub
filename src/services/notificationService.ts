
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import OneSignal from 'react-onesignal';
import { 
  collection, 
  query, 
  where,
  orderBy, 
  limit, 
  onSnapshot,
  addDoc,
  getDocs,
  doc,
  updateDoc,
  serverTimestamp,
  db
} from '../lib/sanctuaryStore.ts';
import { auth, onAuthStateChanged } from '../lib/sanctuaryAuth.ts';
import {
  calculateTahajjudTimings,
  getUpcomingWhiteDays,
  getUpcomingSpecialIslamicDays,
  getRamadanStatus,
  getRamadanSelfCareGuidance,
  RamadanStatus,
} from './islamicScheduleService.ts';
import { NativeAudioBridge } from './nativeAudioService.ts';
import { apiFetch, getApiBaseUrl } from '../lib/api.ts';
import { GLOBAL_ADHAN_LIST } from '../constants.ts';
import {
  getUserScopedItem,
  resolveStorageUid,
  setUserScopedItem,
} from '../lib/userStorage.ts';

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  type: 'prayer' | 'ramadan' | 'hadith' | 'adhkar' | 'system' | 'community' | 'tahajjud' | 'whitedays' | 'islamicdays' | 'feed' | 'market' | 'khatam' | 'prayers' | 'video' | 'premium';
  timestamp: Date;
  read: boolean;
  actionUrl?: string;
  firestoreDocId?: string;
  postId?: string;
  videoId?: string;
  productId?: string;
  resId?: string;
  prayerName?: string;
  prayerTime?: string;
  imageUrl?: string;
}

function parseHourMinute(timeStr?: string): [number, number] | null {
  if (!timeStr) return null;
  const match = String(timeStr).match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || hours > 23 || minutes > 59) {
    return null;
  }
  return [hours, minutes];
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

class NotificationService {
  private static instance: NotificationService;
  private notifications: AppNotification[] = [];
  private announcementUnsubscribe: (() => void) | null = null;
  private khatamVideosUnsubscribe: (() => void) | null = null;
  private announcementAuthUnsubscribe: (() => void) | null = null;
  private userNotificationUnsubscribe: (() => void) | null = null;
  private currentUserWatcherId: string | null = null;
  private sseSource: EventSource | null = null;
  private sseReconnectTimer: any = null;
  private lastKhatamCatchupMs = 0;
  private pushSubscriptionPromise: Promise<PushSubscription | null> | null = null;
  private lastSyncedPushUserId: string | undefined = undefined;
  private lastResyncMs = 0;
  private activeNotifUid: string = '';
  private static readonly NOTIFICATION_PACE_MS = 2500;
  private static readonly LAST_ALERT_STORAGE_KEY = 'sanctuary_last_system_alert_at';
  private static readonly PACED_QUEUE_STORAGE_KEY = 'sanctuary_paced_notif_queue';
  private static readonly MAX_PACED_QUEUE = 30;
  private pacedDrainTimer: any = null;
  private drainingPacedQueue = false;
  private watchdogTimer: any = null;
  private lastWatchdogDay: string = '';

  private constructor() {
    this.activeNotifUid = resolveStorageUid(auth.currentUser?.uid);
    this.loadFromStorage();
    this.setupCapacitorListeners();
    this.initChannels();
    this.registerNativeActionTypes();
    this.initOneSignal();
    this.initAnnouncementWatcher();
    this.initGlobalBroadcastStream();
    this.setupWakeCatchupListeners();
    if (typeof window !== 'undefined') {
      this.lastWatchdogDay = new Date().toDateString();
      window.addEventListener('sanctuary_account_switched', (ev: any) => {
        const nextUid = typeof ev?.detail?.uid === 'string' ? ev.detail.uid : '';
        this.reloadForUser(nextUid);
      });
      setTimeout(() => {
        void this.drainPacedNotificationQueue();
        void this.checkMissedOrDueNotifications();
        void this.resyncNativeSchedules();
        void this.scheduleInactivityReminders();
      }, 1800);
      // 3-minute daily background watchdog: drains one paced notification every 10 min, catches due alerts & rolls schedules forward at midnight
      this.watchdogTimer = setInterval(() => {
        const todayStr = new Date().toDateString();
        void this.drainPacedNotificationQueue();
        void this.checkMissedOrDueNotifications();
        if (todayStr !== this.lastWatchdogDay) {
          this.lastWatchdogDay = todayStr;
          void this.resyncNativeSchedules();
        }
      }, 3 * 60 * 1000);
    }
  }

  public reloadForUser(uid?: string | null) {
    const nextUid = resolveStorageUid(uid || auth.currentUser?.uid);
    if (nextUid === this.activeNotifUid) return;

    this.activeNotifUid = nextUid;
    this.lastSyncedPushUserId = undefined;
    this.currentUserWatcherId = null;
    this.lastAndroidPushSync = null;
    if (this.userNotificationUnsubscribe) {
      try {
        this.userNotificationUnsubscribe();
      } catch {}
      this.userNotificationUnsubscribe = null;
    }

    this.loadFromStorage();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('notification_updated'));
    }
  }

  private setupWakeCatchupListeners() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const runCatchup = () => {
      if (document.visibilityState === 'visible') {
        void this.checkMissedOrDueNotifications();
        void this.resyncNativeSchedules();
        void this.scheduleInactivityReminders();
      }
    };
    document.addEventListener('visibilitychange', runCatchup);
    window.addEventListener('focus', () => {
      void this.checkMissedOrDueNotifications();
      void this.resyncNativeSchedules();
      void this.scheduleInactivityReminders();
    });
    window.addEventListener('online', () => {
      void this.checkMissedOrDueNotifications();
      this.initGlobalBroadcastStream();
    });
    NativeAudioBridge.onAppResume(() => {
      NativeAudioBridge.ensureNotificationChannels();
      void this.checkMissedOrDueNotifications();
      void this.resyncNativeSchedules();
      void this.scheduleInactivityReminders();
      void this.syncAndroidBackgroundPush(undefined, false);
      this.initGlobalBroadcastStream();
    });
    const prevPermCb = (window as any).__onAndroidNotifPermission;
    (window as any).__onAndroidNotifPermission = (state: string) => {
      if (typeof prevPermCb === 'function') {
        try { prevPermCb(state); } catch {}
      }
      if (state === 'granted') {
        void this.initChannels();
        void this.syncAndroidBackgroundPush(auth.currentUser, true);
        void this.syncPrayerProfileToServer();
        void this.resyncNativeSchedules();
      }
    };
  }

  private async registerNativeActionTypes() {
    if (!Capacitor.isNativePlatform()) return;
    try {
      await LocalNotifications.registerActionTypes({
        types: [
          {
            id: 'SANCTUARY_PRAYER_ACTIONS',
            actions: [
              { id: 'listen_athan', title: 'Listen Adhan' },
              { id: 'open_qibla', title: 'Qibla' },
              { id: 'mark_prayed', title: 'Claim +50' }
            ]
          },
          {
            id: 'SANCTUARY_NEXT_PRAYER_ACTIONS',
            actions: [
              { id: 'open_prayers', title: 'Prayer Times' },
              { id: 'open_qibla', title: 'Qibla' }
            ]
          },
          {
            id: 'SANCTUARY_TAHAJJUD_ACTIONS',
            actions: [
              { id: 'open_tahajjud', title: 'Tahajjud Duas' }
            ]
          },
          {
            id: 'SANCTUARY_ADHKAR_ACTIONS',
            actions: [
              { id: 'listen_adhkar', title: 'Listen Adhkar' },
              { id: 'open_duas', title: 'Open Duas' }
            ]
          },
          {
            id: 'SANCTUARY_KHATAM_ACTIONS',
            actions: [
              { id: 'watch_khatam', title: 'Watch Video' },
              { id: 'open_khatam', title: 'Khatam Hub' }
            ]
          },
          {
            id: 'SANCTUARY_PREMIUM_ACTIONS',
            actions: [
              { id: 'open_premium', title: 'View Plans' }
            ]
          },
          {
            id: 'SANCTUARY_NOORTALK_ACTIONS',
            actions: [
              { id: 'open_noortalk', title: 'Open NoorTalk' },
              { id: 'open_followers', title: 'Followers' }
            ]
          }
        ]
      });
    } catch (e) {
      console.warn('Failed to register native action types:', e);
    }
  }

  async getNativeBackgroundReadiness(): Promise<{
    isNative: boolean;
    notificationGranted: boolean;
    exactAlarmsGranted: boolean;
    batteryOptimizationIgnored: boolean;
    livePushActive: boolean;
    savedAlarmsCount?: number;
    hasSilentChannel?: boolean;
    pushLastStatus?: string;
    pushLastError?: string;
    pushBackendUrl?: string;
  }> {
    if (!Capacitor.isNativePlatform()) {
      const granted = typeof Notification !== 'undefined' && Notification.permission === 'granted';
      return {
        isNative: false,
        notificationGranted: granted,
        exactAlarmsGranted: true,
        batteryOptimizationIgnored: true,
        livePushActive: false,
        savedAlarmsCount: 0,
        hasSilentChannel: false
      };
    }

    let notificationGranted = false;
    let exactAlarmsGranted = true;
    let batteryOptimizationIgnored = true;
    let livePushActive = false;
    let savedAlarmsCount = 0;
    let hasSilentChannel = false;
    let pushLastStatus = this.lastAndroidPushSyncStatus || 'idle';
    let pushLastError = this.lastAndroidPushSyncError || '';
    let pushBackendUrl = '';

    try {
      const perms = await LocalNotifications.checkPermissions();
      notificationGranted = perms.display === 'granted';
    } catch {}

    try {
      const exact = await LocalNotifications.checkExactNotificationSetting();
      exactAlarmsGranted = exact.exact_alarm === 'granted';
    } catch {}

    try {
      const diag = NativeAudioBridge.getNotificationDiagnostics();
      if (diag) {
        notificationGranted = Boolean(diag.postNotifGranted && diag.areNotificationsEnabled);
        exactAlarmsGranted = Boolean(diag.exactAlarmsGranted);
        batteryOptimizationIgnored = Boolean(diag.batteryIgnored);
        livePushActive = Boolean(diag.livePushRunning);
        savedAlarmsCount = Number(diag.savedAlarmsCount) || 0;
        if (diag.pushLastStatus && diag.pushLastStatus !== 'idle') {
          pushLastStatus = diag.pushLastStatus;
        }
        if (diag.pushLastError) {
          pushLastError = diag.pushLastError;
        }
        if (diag.pushBackendUrl) {
          pushBackendUrl = diag.pushBackendUrl;
        }
        if (diag.channels) {
          hasSilentChannel = Object.values(diag.channels).some(
            (ch) => ch && (ch.importance <= 1 || !ch.hasSound)
          );
        }
      } else {
        const bridge = (window as any).AndroidAudioBridge;
        if (bridge && typeof bridge.hasNotificationPermission === 'function') {
          notificationGranted = Boolean(bridge.hasNotificationPermission());
        }
        if (bridge && typeof bridge.canScheduleExactAlarms === 'function') {
          exactAlarmsGranted = Boolean(bridge.canScheduleExactAlarms());
        }
        if (bridge && typeof bridge.isBatteryOptimizationIgnored === 'function') {
          batteryOptimizationIgnored = Boolean(bridge.isBatteryOptimizationIgnored());
        }
        if (bridge && typeof bridge.isLivePushServiceActive === 'function') {
          livePushActive = Boolean(bridge.isLivePushServiceActive());
        }
      }
    } catch {}

    return {
      isNative: true,
      notificationGranted,
      exactAlarmsGranted,
      batteryOptimizationIgnored,
      livePushActive,
      savedAlarmsCount,
      hasSilentChannel,
      pushLastStatus,
      pushLastError,
      pushBackendUrl
    };
  }

  async openExactAlarmSettings(): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) return true;
    try {
      const res = await LocalNotifications.changeExactNotificationSetting();
      return res.exact_alarm === 'granted';
    } catch (e) {
      try {
        const bridge = (window as any).AndroidAudioBridge;
        if (bridge && typeof bridge.openExactAlarmSettings === 'function') {
          bridge.openExactAlarmSettings();
          return false;
        }
      } catch {}
      console.warn('Could not open exact alarm settings:', e);
      return false;
    }
  }

  requestBatteryOptimizationExemption() {
    try {
      const bridge = (window as any).AndroidAudioBridge;
      if (bridge && typeof bridge.requestIgnoreBatteryOptimization === 'function') {
        bridge.requestIgnoreBatteryOptimization();
      }
    } catch {}
  }

  private resolveSelectedAdhan(): { id: string; voice: string; audioUrl: string } {
    const rawId = localStorage.getItem('preferred-adhan-id') || 'makkah';
    const aliasMap: Record<string, string> = {
      alafasy: 'mishary',
      fajr_makkah: 'fajr',
      alaqsa: 'aqsa',
      minshawi: 'egypt'
    };
    const normalizedId = aliasMap[rawId] || rawId;
    if (normalizedId === 'custom') {
      const customUrl = (localStorage.getItem('preferred-adhan-custom-url') || '').trim();
      const customName = (localStorage.getItem('preferred-adhan-custom-name') || 'Custom Adhan').trim();
      if (customUrl) {
        return { id: 'custom', voice: customName, audioUrl: customUrl };
      }
    }
    const found =
      GLOBAL_ADHAN_LIST.find((a) => a.id === normalizedId || a.id === rawId) ||
      GLOBAL_ADHAN_LIST[0];
    return {
      id: found?.id || 'makkah',
      voice: found?.name || found?.title || 'Makkah Al-Mukarramah',
      audioUrl: found?.audioUrl || ''
    };
  }

  private getStoredPrayerTimes(): Record<string, string> {
    try {
      const raw = localStorage.getItem('sanctuary_last_prayer_times');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
    return {};
  }

  private scheduleAndroidAlarmManager(
    prefix: string,
    notifications: Array<{
      id: number;
      title: string;
      body: string;
      channelId?: string;
      schedule?: { at?: Date };
      extra?: Record<string, any>;
    }>
  ): boolean {
    if (!Capacitor.isNativePlatform() || !NativeAudioBridge.isAndroidNative()) {
      return false;
    }
    const isImmediateOrTestPrefix =
      prefix.includes('test') || prefix.includes('snooze');
    NativeAudioBridge.cancelNativeAlarmsByPrefix(prefix);
    const payload = notifications
      .map((n) => {
        const atMs = n.schedule?.at instanceof Date ? n.schedule.at.getTime() : 0;
        if (!atMs || atMs <= Date.now()) return null;
        return {
          key: `${prefix}${n.id}`,
          requestCode: n.id,
          triggerAtMs: atMs,
          title: n.title,
          body: n.body,
          channelId: n.channelId || 'prayer_v4',
          actionUrl: n.extra?.actionUrl || '/#/notifications',
          prayerName: n.extra?.prayerName || '',
          prayerTime: n.extra?.prayerTime || '',
          isExactPrayerAdhan: Boolean(n.extra?.isExactPrayerAdhan),
          adhanUrl: typeof n.extra?.adhanUrl === 'string' ? n.extra.adhanUrl : '',
          skipGap: isImmediateOrTestPrefix || prefix === 'prayer-' || Boolean(n.extra?.isExactPrayerAdhan)
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (payload.length === 0) return true;
    // Only stagger non-exact, non-prayer, non-test scheduled alarms so prayer & 15-min advance alerts fire on time
    if (!isImmediateOrTestPrefix && prefix !== 'prayer-') {
      payload.sort((a, b) => a.triggerAtMs - b.triggerAtMs);
      const placedTimes: number[] = [];
      for (const item of payload) {
        if (!item.isExactPrayerAdhan) {
          let adjusted = item.triggerAtMs;
          let guard = 0;
          while (
            guard < 4 &&
            placedTimes.some((t) => Math.abs(adjusted - t) < 5 * 60 * 1000)
          ) {
            adjusted += 5 * 60 * 1000;
            guard++;
          }
          item.triggerAtMs = adjusted;
        }
        placedTimes.push(item.triggerAtMs);
      }
    }
    return NativeAudioBridge.scheduleNativeAlarms(payload);
  }

  private async registerBackgroundSync() {
    if (Capacitor.isNativePlatform() || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    try {
      const registration: any = await navigator.serviceWorker.ready;
      if (registration?.sync && typeof registration.sync.register === 'function') {
        await registration.sync.register('sanctuary-alarm-sync');
      }
    } catch {}
  }

  getCurrentPrayerPushProfile(): {
    timezoneOffsetMin: number;
    lat?: number;
    lng?: number;
    prayerMethod: string;
    prayersEnabled: boolean;
    disabledPrayers: string[];
  } {
    const timezoneOffsetMin = new Date().getTimezoneOffset();
    let lat: number | undefined;
    let lng: number | undefined;
    let prayerMethod = 'MuslimWorldLeague';
    let prayersEnabled = true;
    const disabledPrayers: string[] = [];

    try {
      const rawLat = localStorage.getItem('prayer-lat');
      const rawLng = localStorage.getItem('prayer-lng');
      if (rawLat && rawLng) {
        const parsedLat = parseFloat(rawLat);
        const parsedLng = parseFloat(rawLng);
        if (
          Number.isFinite(parsedLat) &&
          Number.isFinite(parsedLng) &&
          !(parsedLat === 0 && parsedLng === 0)
        ) {
          lat = parsedLat;
          lng = parsedLng;
        }
      }
      const savedMethod = localStorage.getItem('prayer-method');
      if (savedMethod && savedMethod.trim()) {
        prayerMethod = savedMethod.trim();
      }
      const rawReminders = localStorage.getItem('prayer-reminders');
      if (rawReminders) {
        const parsed = JSON.parse(rawReminders);
        if (parsed && typeof parsed === 'object') {
          if (parsed.Global === false) prayersEnabled = false;
          for (const p of ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']) {
            if (parsed[p] === false) disabledPrayers.push(p);
          }
        }
      }
    } catch {}

    return {
      timezoneOffsetMin,
      ...(lat !== undefined && lng !== undefined ? { lat, lng } : {}),
      prayerMethod,
      prayersEnabled,
      disabledPrayers,
    };
  }

  async syncPrayerProfileToServer(userId?: string): Promise<void> {
    try {
      const profile = this.getCurrentPrayerPushProfile();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const activeUser = auth.currentUser;
      if (activeUser && typeof activeUser.getIdToken === 'function') {
        const idToken = await activeUser.getIdToken().catch(() => null);
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      }

      let endpoint = '';
      if (!Capacitor.isNativePlatform() && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.getRegistration();
          const sub = reg?.pushManager ? await reg.pushManager.getSubscription() : null;
          if (sub?.endpoint) endpoint = sub.endpoint;
        } catch {}
      }

      if (!headers.Authorization && !endpoint) return;

      await apiFetch('/api/push/sync-prayer-profile', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...profile,
          ...(endpoint ? { endpoint } : {}),
          ...(userId || activeUser?.uid ? { userId: userId || activeUser?.uid } : {}),
        }),
      }).catch(() => {});
    } catch {}
  }

  async ensurePushSubscription(userId?: string): Promise<PushSubscription | null> {
    if (Capacitor.isNativePlatform()) return null;
    if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      return null;
    }
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
      return null;
    }
    const effectiveUserId = userId || auth.currentUser?.uid || this.lastSyncedPushUserId;
    if (this.pushSubscriptionPromise) {
      const existing = await this.pushSubscriptionPromise;
      if (existing && effectiveUserId && effectiveUserId !== this.lastSyncedPushUserId) {
        this.lastSyncedPushUserId = effectiveUserId;
        apiFetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subscription: existing,
            userId: effectiveUserId,
            ...this.getCurrentPrayerPushProfile(),
          })
        }).catch(() => {});
      }
      return existing;
    }

    this.pushSubscriptionPromise = (async () => {
      try {
        const registration = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('SW ready timeout')), 3000))
        ]);
        let subscription = await registration.pushManager.getSubscription();

        if (!subscription) {
          const keyRes = await apiFetch('/api/push/vapid-public-key');
          if (!keyRes.ok) return null;
          const { publicKey } = await keyRes.json();
          if (!publicKey) return null;

          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource
          });
        }

        if (subscription) {
          const resolvedUid = userId || auth.currentUser?.uid || this.lastSyncedPushUserId;
          if (resolvedUid) this.lastSyncedPushUserId = resolvedUid;
          await apiFetch('/api/push/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              subscription,
              userId: resolvedUid,
              ...this.getCurrentPrayerPushProfile(),
            })
          });
        }
        return subscription;
      } catch (err) {
        console.warn('[NotificationService] Web Push subscription skipped/unavailable:', err);
        return null;
      } finally {
        this.pushSubscriptionPromise = null;
      }
    })();

    return this.pushSubscriptionPromise;
  }

  private async syncAlertsToPushServer(alerts: any[], replacePrefix: string) {
    if (Capacitor.isNativePlatform()) return;
    try {
      const subscription = await this.ensurePushSubscription();
      if (!subscription?.endpoint) return;
      await apiFetch('/api/push/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: subscription.endpoint,
          replacePrefix,
          alerts: Array.isArray(alerts) ? alerts : []
        })
      });
    } catch {}
  }

  /**
   * Watch direct personal notifications for the signed-in user (e.g. comment replies, likes)
   * in real-time and alert the post author immediately.
   */
  initUserNotificationsWatcher(userId: string) {
    if (!userId || userId.startsWith('local_') || userId.startsWith('rest_') || userId.startsWith('guest_') || !auth.currentUser) return;
    if (this.currentUserWatcherId === userId && this.userNotificationUnsubscribe) {
      return;
    }

    if (this.userNotificationUnsubscribe) {
      this.userNotificationUnsubscribe();
      this.userNotificationUnsubscribe = null;
    }

    this.currentUserWatcherId = userId;

    try {
      const q = query(
        collection(db, 'notifications'),
        where('recipientId', '==', userId),
        orderBy('createdAt', 'desc'),
        limit(40)
      );

      let isFirstSnapshot = true;
      const seenNotifIds = new Set<string>();

      this.userNotificationUnsubscribe = onSnapshot(q, (snapshot) => {
        if (isFirstSnapshot) {
          snapshot.docs.forEach(d => seenNotifIds.add(d.id));
          isFirstSnapshot = false;
          return;
        }

        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const docId = change.doc.id;
            if (seenNotifIds.has(docId)) return;
            seenNotifIds.add(docId);

            const data = change.doc.data();
            const senderName = data.senderName || 'Community Member';
            const notifType = data.type || 'feed';
            
            let defaultTitle = `💬 New reflection update`;
            if (notifType === 'feed_comment') defaultTitle = `💬 New comment on your reflection`;
            else if (notifType === 'feed_reply') defaultTitle = `💬 New reply in your thread`;
            else if (notifType === 'feed_new_post') defaultTitle = `✨ New post from ${senderName}`;
            else if (notifType === 'feed_new_story') defaultTitle = `✨ New NoorTalk story from ${senderName}`;
            else if (notifType === 'feed_follow_back') defaultTitle = `🤝 Mutual Follow on NoorTalk`;
            else if (notifType === 'feed_follow') defaultTitle = `🌟 New Follower on NoorTalk`;
            else if (notifType === 'post_like') defaultTitle = `❤️ New like on your reflection`;
            else if (notifType === 'story_like') defaultTitle = `❤️ ${senderName} liked your Story`;
            else if (notifType === 'story_comment') defaultTitle = `💬 ${senderName} replied to your Story`;
            else if (notifType === 'market_inquiry') defaultTitle = `🛍️ New Halal Suq inquiry from ${senderName}`;
            else if (notifType === 'market_listing') defaultTitle = `🛍️ New Halal Suq listing`;
            else if (notifType === 'chat_request' || notifType === 'friend_request') defaultTitle = `🤝 New Chat Request from ${senderName}`;
            else if (notifType === 'chat_message' || notifType === 'chat') defaultTitle = `💬 New message from ${senderName}`;
            else if (notifType === 'chat_request_accepted') defaultTitle = `🤝 Chat request accepted by ${senderName}`;
            else if (notifType === 'comment_reaction') defaultTitle = `🤲 Reaction on your comment`;
            else if (notifType === 'premium') defaultTitle = `👑 Sanctuary Pass Reminder`;

            const title = data.title || defaultTitle;
            const body = data.body || data.text || 'Shared a spiritual reflection with you';
            const type: AppNotification['type'] =
              notifType === 'premium'
                ? 'premium'
                : notifType.startsWith('market')
                ? 'market'
                : (notifType.startsWith('chat') || notifType === 'friend_request')
                ? 'community'
                : (notifType.startsWith('feed') || notifType.startsWith('post') || notifType.startsWith('story') || notifType.startsWith('comment') || notifType === 'noortalk')
                ? 'feed'
                : (data.type || 'system');
            const isCommentOrReaction = notifType === 'feed_comment' || notifType === 'feed_reply' || notifType === 'comment_reaction' || notifType === 'comment_reply';
            const isFollowNotice = notifType === 'feed_follow' || notifType === 'feed_follow_back';
            const fallbackUrl =
              notifType === 'premium'
                ? '/premium'
                : notifType === 'market_inquiry'
                ? '/chat'
                : notifType.startsWith('market')
                ? '/market'
                : (notifType === 'chat_request' || notifType === 'friend_request')
                ? '/chat?tab=requests'
                : notifType.startsWith('chat')
                ? '/chat'
                : isFollowNotice
                ? '/feed?tab=followers'
                : data.postId
                ? `/feed?post=${encodeURIComponent(data.postId)}${isCommentOrReaction ? '&expand=true' : ''}#post-${data.postId}`
                : '/feed';
            const actionUrl = data.actionUrl || fallbackUrl;

            // Trigger instant device notification, sound, vibration & update in-app bell
            this.notify(title, body, type, actionUrl, {
              firestoreDocId: docId,
              postId: data.postId,
              videoId: data.videoId,
              productId: data.productId,
            });
            this.vibrate();
          }
        });
      }, (err) => {
        console.warn("[NotificationService] User notifications listener error:", err);
      });
    } catch (e) {
      console.warn("[NotificationService] Failed to init user notifications watcher:", e);
    }
  }

  stopUserNotificationsWatcher() {
    if (this.userNotificationUnsubscribe) {
      try {
        this.userNotificationUnsubscribe();
      } catch {}
      this.userNotificationUnsubscribe = null;
    }
    this.currentUserWatcherId = null;
  }

  private claimKhatamVideoNotification(videoId?: string, broadcastKey?: string): boolean {
    if (!videoId) return true;
    try {
      const STORAGE_KEY = 'sanctuary_notified_khatam_videos';
      const scopedUid = this.activeNotifUid || auth.currentUser?.uid;
      const raw = getUserScopedItem(STORAGE_KEY, scopedUid);
      const map: Record<string, number> = raw ? JSON.parse(raw) : {};
      const now = Date.now();
      const lastForVideo = Number(map[`vid:${videoId}`] || 0);
      if (now - lastForVideo < 90 * 1000) {
        return false;
      }
      if (broadcastKey && map[`key:${broadcastKey}`]) {
        return false;
      }
      map[`vid:${videoId}`] = now;
      if (broadcastKey) {
        map[`key:${broadcastKey}`] = now;
      }
      const entries = Object.entries(map)
        .sort((a, b) => Number(b[1]) - Number(a[1]))
        .slice(0, 140);
      setUserScopedItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)), scopedUid);
      return true;
    } catch {
      return true;
    }
  }

  /**
   * Real-time Server-Sent Events stream (/api/db/store/events) so ALL users
   * (including Guest, REST/local, Firebase, and Android APK users) receive live Khatam video lock-screen alerts.
   */
  initGlobalBroadcastStream() {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
    if (this.sseSource && this.sseSource.readyState !== EventSource.CLOSED) {
      return;
    }
    if (this.sseReconnectTimer) {
      clearTimeout(this.sseReconnectTimer);
      this.sseReconnectTimer = null;
    }

    try {
      const base = getApiBaseUrl();
      const streamUrl = `${base}/api/db/store/events`;
      const es = new EventSource(streamUrl);
      this.sseSource = es;

      es.addEventListener('store_change', (ev: MessageEvent) => {
        try {
          const payload = JSON.parse(ev.data || '{}');
          if (payload.topCol === 'khatam_videos') {
            window.dispatchEvent(new CustomEvent('khatam_videos_updated', {
              detail: { video: payload.video || null }
            }));
            if (payload.notifyAllUsers && payload.video?.id) {
              const v = payload.video;
              const broadcastKey = `${v.id}:${payload.isUpdate ? 'upd' : 'new'}:${v.updatedAt || v.createdAt || Math.floor(Date.now() / 60000)}`;
              void this.notifyNewKhatamVideo(
                v.title || 'Sacred Khatam Reflection',
                v.speaker,
                v.id,
                {
                  isUpdate: Boolean(payload.isUpdate),
                  thumbnailUrl: v.thumbnailUrl,
                  broadcastKey
                }
              );
            } else if (payload.notifyAllUsers) {
              void this.checkMissedKhatamVideos(true);
            }
          } else if (payload.topCol === 'announcements' && payload.videoId) {
            const cleanTitle = String(payload.title || 'Sacred Khatam Reflection')
              .replace(/^🎬\s*(Khatam Video Updated:|New Khatam Broadcast:)\s*/i, '')
              .replace(/^📺\s*New Khatam Journey Video:\s*/i, '')
              .trim();
            void this.notifyNewKhatamVideo(
              cleanTitle || 'Sacred Khatam Reflection',
              payload.speaker,
              payload.videoId,
              {
                thumbnailUrl: payload.thumbnailUrl,
                broadcastKey: `${payload.videoId}:${Math.floor(Date.now() / 60000)}`
              }
            );
          }
        } catch {}
      });

      es.onerror = () => {
        try {
          es.close();
        } catch {}
        if (this.sseSource === es) {
          this.sseSource = null;
        }
        if (!this.sseReconnectTimer) {
          this.sseReconnectTimer = setTimeout(() => {
            this.sseReconnectTimer = null;
            if (typeof navigator === 'undefined' || navigator.onLine !== false) {
              this.initGlobalBroadcastStream();
            }
          }, 12000);
        }
      };
    } catch {}
  }

  async checkMissedKhatamVideos(force: boolean = false) {
    if (typeof window === 'undefined') return;
    const now = Date.now();
    if (!force && now - this.lastKhatamCatchupMs < 30000) return;
    this.lastKhatamCatchupMs = now;

    try {
      const res = await apiFetch('/api/db/khatam/videos');
      if (!res.ok) return;
      const list = await res.json();
      if (!Array.isArray(list) || list.length === 0) return;

      const scopedUid = this.activeNotifUid || auth.currentUser?.uid;
      const baselineReady = getUserScopedItem('sanctuary_khatam_baseline_ready', scopedUid) === '1';
      const RECENT_WINDOW_MS = baselineReady ? 72 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
      const customBroadcasts = list
        .filter((v: any) => v && v.id && !String(v.id).startsWith('default_') && v.isBroadcast !== false)
        .sort((a: any, b: any) => {
          const tb = Date.parse(b.updatedAt || b.createdAt || '') || 0;
          const ta = Date.parse(a.updatedAt || a.createdAt || '') || 0;
          return tb - ta;
        });

      let notifiedCount = 0;
      const maxNotify = baselineReady ? 3 : 1;

      for (const v of customBroadcasts) {
        const ts = Date.parse(v.updatedAt || v.createdAt || '') || 0;
        const broadcastKey = `${v.id}:${v.updatedAt || v.createdAt || 'seed'}`;
        const isRecent = ts > 0 && now - ts <= RECENT_WINDOW_MS;

        if (!isRecent || notifiedCount >= maxNotify) {
          // Mark older/excess videos as seen so they don't alert unexpectedly later
          try {
            const raw = getUserScopedItem('sanctuary_notified_khatam_videos', scopedUid);
            const map: Record<string, number> = raw ? JSON.parse(raw) : {};
            if (!map[`key:${broadcastKey}`]) {
              map[`key:${broadcastKey}`] = now;
              map[`vid:${v.id}`] = map[`vid:${v.id}`] || now;
              setUserScopedItem('sanctuary_notified_khatam_videos', JSON.stringify(map), scopedUid);
            }
          } catch {}
          continue;
        }

        const isUpdate = Boolean(v.updatedAt && v.createdAt && v.updatedAt !== v.createdAt);
        const sent = await this.notifyNewKhatamVideo(
          v.title || 'Sacred Khatam Reflection',
          v.speaker,
          v.id,
          {
            isUpdate,
            thumbnailUrl: v.thumbnailUrl,
            broadcastKey
          }
        );
        if (sent) {
          notifiedCount++;
        }
      }

      if (!baselineReady) {
        setUserScopedItem('sanctuary_khatam_baseline_ready', '1', scopedUid);
      }
    } catch {}
  }

  /**
   * Watch the 'announcements' and 'khatam_videos' collections for new document additions
   * and trigger local device notifications with custom payload deep-linking to YouTube / Khatam Journey videos.
   */
  initAnnouncementWatcher() {
    if (this.announcementAuthUnsubscribe) {
      return;
    }

    const startAnnouncementsStream = () => {
      if (!auth.currentUser) return;

      if (!this.announcementUnsubscribe) {
        try {
          const q = query(collection(db, 'announcements'), orderBy('createdAt', 'desc'), limit(20));

          let isFirstSnapshot = true;
          const PROCESSED_KEY = 'sanctuary_notified_announcements';
          const getProcessed = (): Set<string> => {
            try {
              const raw = getUserScopedItem(PROCESSED_KEY, this.activeNotifUid || auth.currentUser?.uid);
              return raw ? new Set(JSON.parse(raw)) : new Set();
            } catch (e) {
              return new Set();
            }
          };
          const markProcessed = (id: string) => {
            try {
              const current = getProcessed();
              current.add(id);
              const arr = Array.from(current).slice(-100);
              setUserScopedItem(PROCESSED_KEY, JSON.stringify(arr), this.activeNotifUid || auth.currentUser?.uid);
            } catch (e) {}
          };

          this.announcementUnsubscribe = onSnapshot(q, (snapshot) => {
            const processed = getProcessed();

            if (isFirstSnapshot) {
              snapshot.docs.forEach((docSnap) => {
                markProcessed(docSnap.id);
              });
              isFirstSnapshot = false;
              return;
            }

            snapshot.docChanges().forEach((change) => {
              if (change.type === 'added') {
                const docSnap = change.doc;
                const docId = docSnap.id;
                if (processed.has(docId)) return;
                markProcessed(docId);

                const data = docSnap.data();
                const title = data.title || '📢 New Sanctuary Announcement';
                const message = data.message || data.body || 'A new spiritual update has been posted to the sanctuary.';
                const type: AppNotification['type'] = (data.type === 'khatam_video' || data.type === 'video') ? 'khatam' : (data.type === 'haramain_live' ? 'system' : (data.type || 'system'));

                let actionUrl = data.targetUrl || '/khatam';
                const videoId = data.videoId || data.youtubeId;
                const mediaUrl = data.mediaUrl || data.url;
                const thumbnailUrl = data.thumbnailUrl || data.image || undefined;

                if (data.type === 'haramain_live') {
                  actionUrl = videoId
                    ? `/premium?tab=streams&video=${encodeURIComponent(videoId)}`
                    : '/premium?tab=streams';
                } else if (data.type === 'khatam_video' || videoId || (mediaUrl && (mediaUrl.includes('youtu.be') || mediaUrl.includes('youtube.com')))) {
                  if (videoId && !this.claimKhatamVideoNotification(String(videoId), docId)) {
                    return;
                  }
                  if (videoId) {
                    actionUrl = `/khatam?video=${encodeURIComponent(videoId)}`;
                  } else if (mediaUrl) {
                    actionUrl = `/khatam?mediaUrl=${encodeURIComponent(mediaUrl)}`;
                  } else {
                    actionUrl = '/khatam';
                  }
                }

                void this.notify(title, message, type, actionUrl, {
                  videoId: videoId || undefined,
                  imageUrl: thumbnailUrl,
                });
                console.log(`[NotificationService] New announcement received & notified: ${docId}`, { title, actionUrl });
              }
            });
          }, (err) => {
            console.warn("[NotificationService] Announcements listener error:", err);
          });
        } catch (e) {
          console.warn("[NotificationService] Failed to initialize announcement watcher:", e);
        }
      }

      if (!this.khatamVideosUnsubscribe) {
        try {
          const kvQuery = query(collection(db, 'khatam_videos'), limit(40));
          let firstKvSnap = true;
          const seenKvIds = new Set<string>();
          const seenKvUpdated = new Map<string, string>();

          const readUpdatedStamp = (val: any): string => {
            if (!val) return '';
            if (typeof val === 'string') return val;
            if (typeof val.toDate === 'function') return val.toDate().toISOString();
            if (typeof val.seconds === 'number') return String(val.seconds);
            return String(val);
          };

          this.khatamVideosUnsubscribe = onSnapshot(kvQuery, (snapshot) => {
            if (firstKvSnap) {
              snapshot.docs.forEach((d) => {
                seenKvIds.add(d.id);
                const stamp = readUpdatedStamp(d.data()?.updatedAt);
                if (stamp) seenKvUpdated.set(d.id, stamp);
              });
              firstKvSnap = false;
              return;
            }
            snapshot.docChanges().forEach((change) => {
              const d = change.doc;
              const data = d.data();
              if (change.type === 'added') {
                if (seenKvIds.has(d.id) || String(d.id).startsWith('default_')) return;
                seenKvIds.add(d.id);
                const stamp = readUpdatedStamp(data.updatedAt);
                if (stamp) seenKvUpdated.set(d.id, stamp);
                const broadcastKey = `${d.id}:fs_add:${typeof data.createdAt === 'string' ? data.createdAt : d.id}`;
                void this.notifyNewKhatamVideo(
                  data.title || 'Sacred Khatam Reflection',
                  data.speaker,
                  d.id,
                  {
                    thumbnailUrl: data.thumbnailUrl,
                    broadcastKey
                  }
                );
              } else if (change.type === 'modified') {
                const stamp = readUpdatedStamp(data.updatedAt);
                const prev = seenKvUpdated.get(d.id) || '';
                if (stamp && stamp !== prev) {
                  seenKvUpdated.set(d.id, stamp);
                  window.dispatchEvent(new CustomEvent('khatam_videos_updated', {
                    detail: { video: { id: d.id, ...data } }
                  }));
                  if (data.updatedBy) {
                    const broadcastKey = `${d.id}:fs_mod:${stamp}`;
                    void this.notifyNewKhatamVideo(
                      data.title || 'Sacred Khatam Reflection',
                      data.speaker,
                      d.id,
                      {
                        isUpdate: true,
                        thumbnailUrl: data.thumbnailUrl,
                        broadcastKey
                      }
                    );
                  }
                }
              }
            });
          }, (err) => {
            console.warn("[NotificationService] Khatam videos watcher warning:", err);
          });
        } catch {}
      }
    };

    this.announcementAuthUnsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser) {
        startAnnouncementsStream();
      } else {
        if (this.announcementUnsubscribe) {
          this.announcementUnsubscribe();
          this.announcementUnsubscribe = null;
        }
        if (this.khatamVideosUnsubscribe) {
          this.khatamVideosUnsubscribe();
          this.khatamVideosUnsubscribe = null;
        }
      }
    });
  }

  async initOneSignal() {
    const appId = import.meta.env.VITE_ONESIGNAL_APP_ID;
    if (!appId) {
      console.warn("OneSignal VITE_ONESIGNAL_APP_ID is not configured in environment variables. Web Push is inactive.");
      return;
    }

    try {
      console.log("Initializing OneSignal Web Push with App ID:", appId);
      await OneSignal.init({
        appId: appId,
        allowLocalhostAsSecureOrigin: true,
        notifyButton: {
          enable: false, // Custom UI will handle prompting
        } as any,
      });
      console.log("OneSignal initialized successfully!");
    } catch (err) {
      console.error("OneSignal initialization failed gracefully:", err);
    }
  }

  async setOneSignalUser(userId: string, email?: string) {
    const appId = import.meta.env.VITE_ONESIGNAL_APP_ID;
    if (!appId) return;

    try {
      // Modern Web SDK V16 syntax support
      if (OneSignal.login) {
        await OneSignal.login(userId);
      }
      if (email && OneSignal.User?.addTag) {
        await OneSignal.User.addTag("email", email);
      }
    } catch (e) {
      console.warn("Setting OneSignal user info failed gracefully:", e);
    }
  }

  async clearOneSignalUser() {
    const appId = import.meta.env.VITE_ONESIGNAL_APP_ID;
    if (!appId) return;

    try {
      if (OneSignal.logout) {
        await OneSignal.logout();
      }
    } catch (e) {
      console.warn("Clearing OneSignal user failed gracefully:", e);
    }
  }

  async initChannels() {
    if (Capacitor.isNativePlatform()) {
      // On Android native, SanctuaryAlarmReceiver owns all 13 notification channels
      // (with USAGE_ALARM, bundled R.raw.adhan_sanctuary, bypassDnd, and lock-screen visibility).
      // Calling LocalNotifications.createChannel() without a sound permanently locks channels silent/non-alarm!
      if (Capacitor.getPlatform() === 'android' || NativeAudioBridge.isAndroidNative()) {
        NativeAudioBridge.ensureNotificationChannels();
        return;
      }
      try {
        const loudChannels = [
          {
            id: 'prayer_v4',
            name: 'Prayer & Adhan Alarms',
            description: 'Loud exact prayer time Adhan and 15-minute advance alerts',
            lightColor: '#10B981'
          },
          {
            id: 'adhkar_v4',
            name: 'Daily Adhkar & Duas',
            description: 'Loud morning, evening, and bedtime Athkar and prophetic Duas',
            lightColor: '#10B981'
          },
          {
            id: 'tahajjud_v4',
            name: 'Tahajjud & Night Vigil',
            description: 'Loud last third of the night prayer wake-up alarms',
            lightColor: '#9333EA'
          },
          {
            id: 'whitedays_v4',
            name: 'White Days (Ayyam al-Beed) Alarms',
            description: 'Loud alarm reminders for Sunnah fasting on the 13th, 14th, and 15th of the lunar month',
            lightColor: '#F59E0B'
          },
          {
            id: 'islamicdays_v4',
            name: 'Special Islamic Days & New Months',
            description: 'Loud lock-screen reminders for sacred months and blessed Islamic days',
            lightColor: '#F59E0B'
          },
          {
            id: 'community_v4',
            name: 'Habibi Chat & Messages',
            description: 'Loud instant WhatsApp-style alerts for direct messages, group chats, and friend requests',
            lightColor: '#10B981'
          },
          {
            id: 'market_v4',
            name: 'Halal Suq Marketplace',
            description: 'Loud alerts for new Halal Suq products and buyer/seller inquiries',
            lightColor: '#0D9488'
          },
          {
            id: 'ramadan_v4',
            name: 'Ramadan Suhoor & Iftar',
            description: 'Loud Suhoor, Imsak, Golden Iftar Dua, and Taraweeh background alerts',
            lightColor: '#F59E0B'
          },
          {
            id: 'khatam_v4',
            name: 'Khatam Journey & Videos',
            description: 'Loud alerts for Khatam Journey reminders, Tafsir, and Quran recitation videos',
            lightColor: '#F59E0B'
          },
          {
            id: 'premium_v4',
            name: 'Premium & Sanctuary Pass',
            description: 'Loud alerts for Sanctuary Pass activations, renewals, and perks',
            lightColor: '#F59E0B'
          },
          {
            id: 'noortalk_v4',
            name: 'NoorTalk Posts, Stories & Replies',
            description: 'Loud instant alerts for NoorTalk posts, stories, comments, likes, and followers',
            lightColor: '#059669'
          },
          {
            id: 'system_v4',
            name: 'Sanctuary Announcements & Rewards',
            description: 'Loud alerts for sanctuary announcements, Hasanat rewards, and important updates',
            lightColor: '#10B981'
          }
        ];

        for (const ch of loudChannels) {
          await LocalNotifications.createChannel({
            id: ch.id,
            name: ch.name,
            description: ch.description,
            importance: 5,
            visibility: 1,
            vibration: true,
            lights: true,
            lightColor: ch.lightColor
          });
        }

        console.log("Native loud v4 notification channels initialized successfully for Android build.");
      } catch (e) {
        console.warn("Failed to create native notification channels:", e);
      }
    }
  }

  async resyncNativeSchedules() {
    const now = Date.now();
    if (now - this.lastResyncMs < 1500) return;
    this.lastResyncMs = now;
    try {
      const stored = this.getStoredPrayerTimes();
      const hasPrayerTimes = stored && Object.keys(stored).length > 0;
      const effectivePrayerTimes = hasPrayerTimes
        ? stored
        : {
            Fajr: '05:15',
            Dhuhr: '12:30',
            Asr: '15:45',
            Maghrib: '18:30',
            Isha: '19:45',
          };
      const ramadanActive = getRamadanStatus().isRamadanActive;

      await Promise.allSettled([
        this.schedulePrayerNotifications(effectivePrayerTimes, !hasPrayerTimes),
        this.scheduleRamadanNotifications(effectivePrayerTimes, ramadanActive),
        this.scheduleTahajjudNotifications(effectivePrayerTimes),
        this.scheduleDailyAdhkarAndDuaReminders(),
        this.scheduleWhiteDaysNotifications(),
        this.scheduleSpecialIslamicDaysNotifications(),
        this.scheduleDailyKhatamNotifications(),
        this.schedulePremiumPaymentNotifications(),
        this.scheduleDailyNoorTalkNotifications(),
        this.scheduleInactivityReminders(),
      ]);
    } catch (e) {
      console.warn("[NotificationService] Schedule resync warning:", e);
    }
  }

  private lastInactivityScheduleMs = 0;
  private prayerScheduleQueue: Promise<void> = Promise.resolve();

  async scheduleInactivityReminders() {
    const nowMs = Date.now();
    // Avoid hammering AlarmManager repeatedly within a single minute of rapid focus/resume events
    if (nowMs - this.lastInactivityScheduleMs < 60 * 1000) return;
    this.lastInactivityScheduleMs = nowMs;

    try {
      localStorage.setItem('sanctuary_last_active_at', String(nowMs));
    } catch {}

    // On Android native APK/AAB, SanctuaryAlarmReceiver owns the full 2/4/7/14/21/30-day AlarmManager chain
    if (NativeAudioBridge.isAndroidNative()) {
      const resetOk = NativeAudioBridge.recordAppActivity();
      if (resetOk) return;
    }

    const adjustToDaytime = (rawMs: number): Date => {
      const d = new Date(rawMs);
      const h = d.getHours();
      if (h < 10) {
        d.setHours(10, 30, 0, 0);
      } else if (h >= 20) {
        d.setDate(d.getDate() + 1);
        d.setHours(10, 30, 0, 0);
      }
      return d;
    };

    const dayMs = 24 * 60 * 60 * 1000;
    const tiers = [
      {
        id: 88002,
        days: 2,
        title: 'We Miss You in Habibi Sanctuary 💚',
        body: 'Assalamu Alaikum! It has been a couple of days — come take a peaceful 2-minute pause for Quran, Adhkar, and daily reminders.',
        channelId: 'system_v4',
        type: 'system',
        actionUrl: '/#/home',
      },
      {
        id: 88004,
        days: 4,
        title: 'Come Join the Ummah Today 🤝',
        body: 'Your brothers and sisters are sharing reflections, du\'as, and inspiration on NoorTalk right now. Drop by and say Salam!',
        channelId: 'community_v4',
        type: 'community',
        actionUrl: '/#/feed',
      },
      {
        id: 88007,
        days: 7,
        title: 'Your Sanctuary Is Missing You 🌙',
        body: 'It has been a week! Even one verse of Quran or a quick Istighfar brings light to the heart. Come home to the Ummah.',
        channelId: 'community_v4',
        type: 'community',
        actionUrl: '/#/quran',
      },
      {
        id: 88014,
        days: 14,
        title: 'Assalamu Alaikum — We Still Miss You 🕊️',
        body: 'Our doors are always open. Rejoin your Ummah circle for daily prayers, Khatam videos, and uplifting reminders.',
        channelId: 'system_v4',
        type: 'system',
        actionUrl: '/#/home',
      },
      {
        id: 88021,
        days: 21,
        title: 'A Gentle Salam From Your Ummah ✨',
        body: 'Whenever you are ready for peace, prayer reminders, and inspiring reflections, Habibi Sanctuary is right here for you.',
        channelId: 'community_v4',
        type: 'community',
        actionUrl: '/#/feed',
      },
      {
        id: 88030,
        days: 30,
        title: 'We Saved Your Seat in the Sanctuary 💚',
        body: 'It has been a month — reconnect with the Quran, daily Adhkar, and the global Muslim community today.',
        channelId: 'community_v4',
        type: 'community',
        actionUrl: '/#/home',
      },
    ];

    const nativeNotifications = tiers
      .map((t) => {
        const at = adjustToDaytime(nowMs + t.days * dayMs);
        if (at.getTime() <= nowMs + 60 * 1000) return null;
        return {
          id: t.id,
          title: t.title,
          body: t.body,
          channelId: t.channelId,
          smallIcon: 'ic_stat_sanctuary',
          iconColor: '#10b981',
          autoCancel: true,
          schedule: { at, allowWhileIdle: true },
          extra: {
            actionUrl: t.actionUrl,
            type: t.type,
            isInactivityReminder: true,
          },
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    try {
      localStorage.setItem(
        'sanctuary_scheduled_inactivity',
        JSON.stringify(
          nativeNotifications.map((n) => ({
            id: `inactivity-d${n.id}`,
            title: n.title,
            body: n.body,
            type: n.extra.type,
            actionUrl: n.extra.actionUrl,
            time: n.schedule.at.toISOString(),
          }))
        )
      );
    } catch {}

    if (Capacitor.isNativePlatform()) {
      try {
        const handledByAlarmManager = this.scheduleAndroidAlarmManager('inactivity-d', nativeNotifications);
        if (!handledByAlarmManager) {
          await LocalNotifications.cancel({
            notifications: tiers.map((t) => ({ id: t.id })),
          }).catch(() => {});
          if (nativeNotifications.length > 0) {
            await LocalNotifications.schedule({ notifications: nativeNotifications });
          }
        }
      } catch (e) {
        console.warn('[NotificationService] Inactivity reminder scheduling failed:', e);
      }
    }
  }

  async scheduleTahajjudNotifications(prayerTimes: Record<string, string>) {
    const saved = localStorage.getItem('tahajjud-reminder-settings');
    const settings = saved ? JSON.parse(saved) : { enabled: true, offset: 'last_third' };

    if (!settings.enabled) {
      localStorage.setItem('sanctuary_scheduled_tahajjud', '[]');
      if ('serviceWorker' in navigator) {
        try {
          const registration = await navigator.serviceWorker.ready;
          registration?.active?.postMessage({ type: 'SCHEDULE_TAHAJJUD_NOTIFICATIONS', schedule: [] });
        } catch {}
      }
      void this.syncAlertsToPushServer([], 'tahajjud-');
      if (Capacitor.isNativePlatform()) {
        NativeAudioBridge.cancelNativeAlarmsByPrefix('tahajjud-');
        try {
          const pending = await LocalNotifications.getPending();
          const existing = pending.notifications
            .filter(n => n.id >= 4000 && n.id <= 4050)
            .map(n => ({ id: n.id }));
          if (existing.length > 0) {
            await LocalNotifications.cancel({ notifications: existing });
          }
        } catch {}
      }
      return;
    }

    const stored = this.getStoredPrayerTimes();
    const maghrib = prayerTimes?.['Maghrib'] || stored['Maghrib'] || '18:40';
    const fajr = prayerTimes?.['Fajr'] || stored['Fajr'] || '05:15';
    const maghribParsed = parseHourMinute(maghrib) || [18, 40];
    const fajrParsed = parseHourMinute(fajr) || [5, 15];
    const [mH, mM] = maghribParsed;
    const [fH, fM] = fajrParsed;

    const selectedAdhan = this.resolveSelectedAdhan();
    const tahajjudAudioUrl =
      (settings.sound === 'custom' && settings.customSoundUrl)
        ? String(settings.customSoundUrl)
        : selectedAdhan.audioUrl;

    const nativeTahajjudList: any[] = [];
    const webTahajjudList: any[] = [];
    const todayBase = new Date();
    todayBase.setHours(0, 0, 0, 0);

    for (let dayOffset = 0; dayOffset <= 7; dayOffset++) {
      // Target Fajr morning for dayOffset (0 = today pre-Fajr or tomorrow if already past)
      const fajrDate = new Date(todayBase.getTime() + dayOffset * 24 * 60 * 60 * 1000);
      fajrDate.setHours(fH, fM, 0, 0);

      // Corresponding Maghrib is evening before Fajr when Fajr is earlier in clock than Maghrib
      const maghribDate = new Date(fajrDate);
      if (fH < mH || (fH === mH && fM <= mM)) {
        maghribDate.setDate(maghribDate.getDate() - 1);
      }
      maghribDate.setHours(mH, mM, 0, 0);

      const nightDurationMs = Math.max(60 * 60 * 1000, fajrDate.getTime() - maghribDate.getTime());
      let alarmDate = new Date(fajrDate.getTime() - nightDurationMs / 3);

      if (settings.offset === '60_min_before_fajr') {
        alarmDate = new Date(fajrDate.getTime() - 60 * 60 * 1000);
      } else if (settings.offset === '45_min_before_fajr') {
        alarmDate = new Date(fajrDate.getTime() - 45 * 60 * 1000);
      } else if (settings.offset === '30_min_before_fajr') {
        alarmDate = new Date(fajrDate.getTime() - 30 * 60 * 1000);
      }

      if (alarmDate.getTime() > Date.now() && nativeTahajjudList.length < 7) {
        const timeFormatted = alarmDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
        const tahajjudActionUrl = `/?tahajjud=ringing&time=${encodeURIComponent(timeFormatted)}#/resources?resId=adhkar&category=sleep`;

        webTahajjudList.push({
          id: `tahajjud-${alarmDate.getTime()}`,
          time: alarmDate.toISOString(),
          displayTime: timeFormatted,
          type: 'tahajjud',
          title: '🌌 Tahajjud & Last Third of the Night',
          body: 'The gates of divine mercy are open. "Is there anyone asking that I may give?" Answer the call to Qiyam.',
          actionUrl: tahajjudActionUrl,
          adhanUrl: tahajjudAudioUrl
        });

        nativeTahajjudList.push({
          id: 4001 + dayOffset,
          title: `🌌 Time for Tahajjud (${timeFormatted})`,
          body: 'The Lord descends in the last third of the night. Stand in Qiyam and seek forgiveness.',
          channelId: 'tahajjud_v4',
          smallIcon: 'ic_stat_sanctuary',
          iconColor: '#10b981',
          autoCancel: true,
          actionTypeId: 'SANCTUARY_TAHAJJUD_ACTIONS',
          schedule: { at: alarmDate, allowWhileIdle: true },
          extra: {
            actionUrl: tahajjudActionUrl,
            type: 'tahajjud',
            prayerName: 'Tahajjud',
            prayerTime: timeFormatted,
            adhanUrl: tahajjudAudioUrl
          }
        });
      }
    }

    localStorage.setItem('sanctuary_scheduled_tahajjud', JSON.stringify(webTahajjudList));

    // Sync to SW & Server Push
    if (!Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.ready;
        if (registration && registration.active) {
          registration.active.postMessage({
            type: 'SCHEDULE_TAHAJJUD_NOTIFICATIONS',
            schedule: webTahajjudList
          });
        }
      } catch (e) {
        console.warn("SW Tahajjud sync failed:", e);
      }
    }
    void this.syncAlertsToPushServer(webTahajjudList, 'tahajjud-');

    // Native Android AlarmManager + Capacitor fallback
    if (Capacitor.isNativePlatform()) {
      const handledByAlarmManager = this.scheduleAndroidAlarmManager('tahajjud-', nativeTahajjudList);
      try {
        const pending = await LocalNotifications.getPending();
        const existing = pending.notifications
          .filter(n => n.id >= 4000 && n.id <= 4048)
          .map(n => ({ id: n.id }));

        if (existing.length > 0) {
          await LocalNotifications.cancel({ notifications: existing });
        }

        if (!handledByAlarmManager && nativeTahajjudList.length > 0) {
          await LocalNotifications.schedule({ notifications: nativeTahajjudList });
        }
      } catch (err) {
        console.warn("Failed to sync native Tahajjud alarms:", err);
      }
    }
  }

  async scheduleTahajjudSnooze(minutes: number = 10) {
    const safeMinutes = Math.max(1, Math.min(60, Math.round(minutes)));
    const triggerAt = new Date(Date.now() + safeMinutes * 60 * 1000);
    const timeFormatted = triggerAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
    let savedSettings: Record<string, any> = {};
    try {
      const raw = localStorage.getItem('tahajjud-reminder-settings');
      if (raw) savedSettings = JSON.parse(raw);
    } catch {}
    const selectedAdhan = this.resolveSelectedAdhan();
    const tahajjudAudioUrl =
      savedSettings.sound === 'custom' && savedSettings.customSoundUrl
        ? String(savedSettings.customSoundUrl)
        : selectedAdhan.audioUrl;
    const actionUrl = `/?tahajjud=ringing&time=${encodeURIComponent(timeFormatted)}#/resources?resId=adhkar&category=sleep`;
    const title = `🌌 Tahajjud Snooze Reminder (${timeFormatted})`;
    const body = `Your ${safeMinutes}-minute Tahajjud snooze is complete. Rise for Qiyam Al-Layl and make Du'a.`;

    if (Capacitor.isNativePlatform()) {
      const handled = this.scheduleAndroidAlarmManager('tahajjud-snooze-', [{
        id: 4049,
        title,
        body,
        channelId: 'tahajjud_v4',
        schedule: { at: triggerAt },
        extra: {
          actionUrl,
          type: 'tahajjud',
          prayerName: 'Tahajjud',
          prayerTime: timeFormatted,
          adhanUrl: tahajjudAudioUrl
        }
      }]);
      if (!handled) {
        try {
          await LocalNotifications.cancel({ notifications: [{ id: 4049 }] });
          await LocalNotifications.schedule({
            notifications: [{
              id: 4049,
              title,
              body,
              channelId: 'tahajjud_v4',
              smallIcon: 'ic_stat_sanctuary',
              iconColor: '#10b981',
              actionTypeId: 'SANCTUARY_TAHAJJUD_ACTIONS',
              schedule: { at: triggerAt, allowWhileIdle: true },
              extra: { actionUrl, type: 'tahajjud', prayerName: 'Tahajjud', prayerTime: timeFormatted }
            }]
          });
        } catch (err) {
          console.warn('Failed to schedule native Tahajjud snooze:', err);
        }
      }
    } else if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.ready;
        registration?.active?.postMessage({
          type: 'TEST_CUSTOM_ALARM',
          delayMs: safeMinutes * 60 * 1000,
          title,
          body,
          tag: 'tahajjud-snooze',
          actionUrl
        });
      } catch {}
    }
  }

  async scheduleWhiteDaysNotifications() {
    const saved = localStorage.getItem('whitedays-reminder-settings');
    const settings = saved
      ? { enabled: true, advanceAlerts: true, threeDaysEarly: true, eveningBefore: true, suhoorMorning: true, ...JSON.parse(saved) }
      : { enabled: true, advanceAlerts: true, threeDaysEarly: true, eveningBefore: true, suhoorMorning: true };

    if (settings.enabled === false) {
      localStorage.setItem('sanctuary_scheduled_whitedays', '[]');
      if ('serviceWorker' in navigator) {
        try {
          const registration = await navigator.serviceWorker.ready;
          registration?.active?.postMessage({ type: 'SCHEDULE_WHITEDAYS_NOTIFICATIONS', schedule: [] });
        } catch {}
      }
      void this.syncAlertsToPushServer([], 'whitedays-');
      if (Capacitor.isNativePlatform()) {
        NativeAudioBridge.cancelNativeAlarmsByPrefix('whitedays-');
        try {
          const pending = await LocalNotifications.getPending();
          const existing = pending.notifications
            .filter(n => n.id >= 5000 && n.id <= 5090)
            .map(n => ({ id: n.id }));
          if (existing.length > 0) {
            await LocalNotifications.cancel({ notifications: existing });
          }
        } catch {}
      }
      return;
    }

    const advanceEnabled = settings.advanceAlerts !== false && settings.threeDaysEarly !== false;
    const eveningBeforeEnabled = settings.eveningBefore !== false;
    const suhoorMorningEnabled = settings.suhoorMorning !== false;

    const storedTimes = this.getStoredPrayerTimes();
    const fajrParsed = parseHourMinute(storedTimes['Fajr'] || '05:15') || [5, 15];

    const { currentMonthDays, nextMonthDays, followingMonthDays } = getUpcomingWhiteDays();
    const allMonths = [
      { name: currentMonthDays[0]?.hijriMonthName || 'Islamic Month', days: currentMonthDays },
      { name: nextMonthDays[0]?.hijriMonthName || 'Next Month', days: nextMonthDays },
      { name: followingMonthDays[0]?.hijriMonthName || 'Following Month', days: followingMonthDays }
    ];

    const nativeWhiteDaysList: any[] = [];
    const webWhiteDaysList: any[] = [];
    let idCounter = 5001;

    allMonths.forEach(({ name: monthName, days }) => {
      const day13 = days.find(d => d.hijriDay === 13);
      if (!day13) return;

      const isDhuAlHijjah = day13.hijriMonthIdx === 11;
      const isRamadanMonth = day13.hijriMonthIdx === 8;
      const day13Date = new Date(day13.gregorianDate);

      // 1. 3 Days Before (Day 10 at 20:00 / 8 PM)
      if (advanceEnabled) {
        const alert3DaysEarly = new Date(day13Date);
        alert3DaysEarly.setDate(alert3DaysEarly.getDate() - 3);
        alert3DaysEarly.setHours(20, 0, 0, 0);

        if (alert3DaysEarly.getTime() > Date.now()) {
          const title = isRamadanMonth
            ? `🌙 Bright Full-Moon Nights of Ramadan in 3 Days`
            : isDhuAlHijjah
            ? `🌙 White Days of Dhu al-Hijjah Approaching (14th–15th)`
            : `🌙 White Days in 3 Days (13th ${monthName})`;
          const body = isRamadanMonth
            ? `The middle full-moon nights of Ramadan (13th–15th) arrive in 3 days. Keep your Ramadan fasts strong and heartfelt.`
            : isDhuAlHijjah
            ? `Note: Fasting is prohibited on 13th Dhu al-Hijjah (Day of Tashreeq). Prepare for White Days fasting on the 14th & 15th.`
            : `Prepare your soul and schedule: The 3 blessed Sunnah White Days fasts begin in 3 days.`;
          webWhiteDaysList.push({
            id: `whitedays-${alert3DaysEarly.getTime()}`,
            time: alert3DaysEarly.toISOString(),
            type: 'whitedays',
            title,
            body,
            actionUrl: '/#/resources?resId=calendar'
          });
          nativeWhiteDaysList.push({
            id: idCounter++,
            title,
            body,
            channelId: 'whitedays_v4',
            smallIcon: 'ic_stat_sanctuary',
            iconColor: '#10b981',
            autoCancel: true,
            schedule: { at: alert3DaysEarly, allowWhileIdle: true },
            extra: { actionUrl: '/#/resources?resId=calendar', type: 'whitedays' }
          });
        }

        // 2. 2 Days Before (Day 11 at 20:00 / 8 PM)
        const alert2DaysEarly = new Date(day13Date);
        alert2DaysEarly.setDate(alert2DaysEarly.getDate() - 2);
        alert2DaysEarly.setHours(20, 0, 0, 0);

        if (alert2DaysEarly.getTime() > Date.now()) {
          const title = isRamadanMonth
            ? `🌙 Ramadan White Nights in 2 Days (13th–15th)`
            : isDhuAlHijjah
            ? `🌙 Dhu al-Hijjah White Days Reminder (14th–15th)`
            : `🌙 White Days in 2 Days (13th ${monthName})`;
          const body = isRamadanMonth
            ? `The 13th, 14th, and 15th of Ramadan are two days away—stay steady in worship, Quran, and du’a.`
            : isDhuAlHijjah
            ? `Remember: 13th Dhu al-Hijjah is the final Day of Tashreeq (no fasting). Sunnah White Days fasts run on 14th & 15th.`
            : `Fasting 3 days of each month equals fasting the entire lifetime. Set your intention for Sunnah fasting.`;
          webWhiteDaysList.push({
            id: `whitedays-${alert2DaysEarly.getTime()}`,
            time: alert2DaysEarly.toISOString(),
            type: 'whitedays',
            title,
            body,
            actionUrl: '/#/resources?resId=calendar'
          });
          nativeWhiteDaysList.push({
            id: idCounter++,
            title,
            body,
            channelId: 'whitedays_v4',
            smallIcon: 'ic_stat_sanctuary',
            iconColor: '#10b981',
            autoCancel: true,
            schedule: { at: alert2DaysEarly, allowWhileIdle: true },
            extra: { actionUrl: '/#/resources?resId=calendar', type: 'whitedays' }
          });
        }
      }

      // 3. 1 Day Before / Eve of 13th (Day 12 at 20:00 / 8 PM)
      if (eveningBeforeEnabled) {
        const alert1DayEarly = new Date(day13Date);
        alert1DayEarly.setDate(alert1DayEarly.getDate() - 1);
        alert1DayEarly.setHours(20, 0, 0, 0);

        if (alert1DayEarly.getTime() > Date.now()) {
          const title = isRamadanMonth
            ? `🌙 Bright Middle Days of Ramadan Begin Tomorrow`
            : isDhuAlHijjah
            ? `🌙 13th Dhu al-Hijjah Tomorrow (No Fasting · Tashreeq)`
            : `🌙 White Days Fasting Begins Tomorrow! (13th ${monthName})`;
          const body = isRamadanMonth
            ? `Tomorrow is the 13th of Ramadan. Enjoy the peaceful full-moon nights as you continue your Ramadan fast.`
            : isDhuAlHijjah
            ? `Tomorrow is the 3rd Day of Tashreeq so fasting is prohibited. Your White Days Sunnah fast alarm will sound on the 14th & 15th.`
            : `Tomorrow is the 13th of ${monthName}. Make your Niyyah (intention) and your Suhoor alarm is active.`;
          webWhiteDaysList.push({
            id: `whitedays-${alert1DayEarly.getTime()}`,
            time: alert1DayEarly.toISOString(),
            type: 'whitedays',
            title,
            body,
            actionUrl: '/#/resources?resId=calendar'
          });
          nativeWhiteDaysList.push({
            id: idCounter++,
            title,
            body,
            channelId: 'whitedays_v4',
            smallIcon: 'ic_stat_sanctuary',
            iconColor: '#10b981',
            autoCancel: true,
            schedule: { at: alert1DayEarly, allowWhileIdle: true },
            extra: { actionUrl: '/#/resources?resId=calendar', type: 'whitedays' }
          });
        }
      }

      // 4. Individual White Days (13th, 14th, 15th) - Suhoor Morning Alarm (~45m before Fajr, fallback 04:30 AM)
      if (suhoorMorningEnabled) {
        days.forEach((wd) => {
          const isTashreeq13 = wd.hijriMonthIdx === 11 && wd.hijriDay === 13;
          const triggerDate = new Date(wd.gregorianDate);
          if (isTashreeq13) {
            triggerDate.setHours(7, 30, 0, 0);
          } else {
            triggerDate.setHours(fajrParsed[0], fajrParsed[1], 0, 0);
            triggerDate.setTime(triggerDate.getTime() - 45 * 60 * 1000);
          }

          if (triggerDate.getTime() > Date.now()) {
            const ordinal = wd.hijriDay === 13 ? '1st' : wd.hijriDay === 14 ? '2nd' : '3rd';
            const title = isTashreeq13
              ? `🌙 13th Dhu al-Hijjah · Tashreeq (No Fasting Today)`
              : isRamadanMonth
              ? `✨ ${wd.hijriDay}th Ramadan · Full-Moon Fasting Day`
              : `✨ ${ordinal} White Day Fast Today (${wd.hijriDay}th ${wd.hijriMonthName})`;
            const body = isTashreeq13
              ? `Today is the 3rd Day of Tashreeq—fasting is prohibited in Islam. White Days Sunnah fasting begins tomorrow (14th Dhu al-Hijjah).`
              : isRamadanMonth
              ? `Suhoor Mubarak! Today is the ${wd.hijriDay}th of Ramadan, one of the luminous full-moon days of the blessed month.`
              : `Suhoor Mubarak! Fasting on the ${wd.hijriDay}th of ${wd.hijriMonthName} brings multiplied blessings.`;

            webWhiteDaysList.push({
              id: `whitedays-${triggerDate.getTime()}`,
              time: triggerDate.toISOString(),
              type: 'whitedays',
              title,
              body,
              actionUrl: '/#/resources?resId=calendar'
            });

            nativeWhiteDaysList.push({
              id: idCounter++,
              title,
              body,
              channelId: 'whitedays_v4',
              smallIcon: 'ic_stat_sanctuary',
              iconColor: '#10b981',
              autoCancel: true,
              schedule: { at: triggerDate, allowWhileIdle: true },
              extra: { actionUrl: '/#/resources?resId=calendar', type: 'whitedays' }
            });
          }
        });
      }
    });

    localStorage.setItem('sanctuary_scheduled_whitedays', JSON.stringify(webWhiteDaysList));

    // Sync to SW & Server Push
    if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.ready;
        if (registration && registration.active) {
          registration.active.postMessage({
            type: 'SCHEDULE_WHITEDAYS_NOTIFICATIONS',
            schedule: webWhiteDaysList
          });
        }
      } catch (e) {
        console.warn("SW White Days sync failed:", e);
      }
    }
    void this.syncAlertsToPushServer(webWhiteDaysList, 'whitedays-');

    // Native Android AlarmManager + Capacitor fallback
    if (Capacitor.isNativePlatform()) {
      const handledByAlarmManager = this.scheduleAndroidAlarmManager('whitedays-', nativeWhiteDaysList);
      if (!handledByAlarmManager) {
        try {
          const pending = await LocalNotifications.getPending();
          const existing = pending.notifications
            .filter(n => n.id >= 5000 && n.id <= 5090)
            .map(n => ({ id: n.id }));

          if (existing.length > 0) {
            await LocalNotifications.cancel({ notifications: existing });
          }

          if (nativeWhiteDaysList.length > 0) {
            await LocalNotifications.schedule({ notifications: nativeWhiteDaysList });
          }
        } catch (err) {
          console.warn("Failed to schedule native White Days alarms:", err);
        }
      }
    }
  }

  async scheduleSpecialIslamicDaysNotifications() {
    let settings = { enabled: true, eveBefore: true, morningOf: true, suhoorFasting: true };
    try {
      const saved = localStorage.getItem('islamic-days-reminder-settings');
      if (saved) {
        settings = { ...settings, ...JSON.parse(saved) };
      }
    } catch {}

    if (settings.enabled === false) {
      localStorage.setItem('sanctuary_scheduled_islamic_days', '[]');
      if ('serviceWorker' in navigator) {
        try {
          const registration = await navigator.serviceWorker.ready;
          registration?.active?.postMessage({ type: 'SCHEDULE_ISLAMIC_DAYS_NOTIFICATIONS', schedule: [] });
        } catch {}
      }
      void this.syncAlertsToPushServer([], 'islamicdays-');
      if (Capacitor.isNativePlatform()) {
        NativeAudioBridge.cancelNativeAlarmsByPrefix('islamicdays-');
        try {
          const pending = await LocalNotifications.getPending();
          const existing = pending.notifications
            .filter(n => n.id >= 5200 && n.id <= 5399)
            .map(n => ({ id: n.id }));
          if (existing.length > 0) {
            await LocalNotifications.cancel({ notifications: existing });
          }
        } catch {}
      }
      return;
    }

    const storedTimes = this.getStoredPrayerTimes();
    const fajrParsed = parseHourMinute(storedTimes['Fajr'] || '05:15') || [5, 15];
    const upcoming = getUpcomingSpecialIslamicDays(4);
    const nowMs = Date.now();

    const nativeList: any[] = [];
    const webList: any[] = [];
    let idCounter = 5201;

    const pushAlert = (key: string, at: Date, title: string, body: string) => {
      if (at.getTime() <= nowMs || idCounter > 5399) return;
      webList.push({
        id: `islamicdays-${key}-${at.getTime()}`,
        time: at.toISOString(),
        type: 'islamicdays',
        title,
        body,
        actionUrl: '/#/resources?resId=calendar',
      });
      nativeList.push({
        id: idCounter++,
        title,
        body,
        channelId: 'islamicdays_v4',
        smallIcon: 'ic_stat_sanctuary',
        iconColor: '#10b981',
        autoCancel: true,
        schedule: { at, allowWhileIdle: true },
        extra: { actionUrl: '/#/resources?resId=calendar', type: 'islamicdays' },
      });
    };

    for (const day of upcoming) {
      const baseDate = new Date(day.gregorianDate);

      if (settings.eveBefore !== false) {
        const eveDate = new Date(baseDate);
        eveDate.setDate(eveDate.getDate() - 1);
        eveDate.setHours(20, 0, 0, 0);
        pushAlert(`${day.id}-${day.hijriYear}-eve`, eveDate, `🌙 ${day.eveTitle}`, day.eveBody);
      }

      if (day.isFastingRecommended && settings.suhoorFasting !== false) {
        const suhoorDate = new Date(baseDate);
        suhoorDate.setHours(fajrParsed[0], fajrParsed[1], 0, 0);
        suhoorDate.setTime(suhoorDate.getTime() - 45 * 60 * 1000);
        pushAlert(
          `${day.id}-${day.hijriYear}-suhoor`,
          suhoorDate,
          `✨ Suhoor Reminder · ${day.title}`,
          day.suhoorBody || day.morningBody
        );
      }

      if (settings.morningOf !== false) {
        const morningDate = new Date(baseDate);
        morningDate.setHours(7, 30, 0, 0);
        pushAlert(`${day.id}-${day.hijriYear}-morning`, morningDate, `☪️ ${day.title}`, day.morningBody);
      }
    }

    localStorage.setItem('sanctuary_scheduled_islamic_days', JSON.stringify(webList));

    if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.ready;
        if (registration && registration.active) {
          registration.active.postMessage({
            type: 'SCHEDULE_ISLAMIC_DAYS_NOTIFICATIONS',
            schedule: webList,
          });
        }
      } catch (e) {
        console.warn('SW Special Islamic Days sync failed:', e);
      }
    }
    void this.syncAlertsToPushServer(webList, 'islamicdays-');

    if (Capacitor.isNativePlatform()) {
      const handledByAlarmManager = this.scheduleAndroidAlarmManager('islamicdays-', nativeList);
      if (!handledByAlarmManager) {
        try {
          const pending = await LocalNotifications.getPending();
          const existing = pending.notifications
            .filter(n => n.id >= 5200 && n.id <= 5399)
            .map(n => ({ id: n.id }));
          if (existing.length > 0) {
            await LocalNotifications.cancel({ notifications: existing });
          }
          if (nativeList.length > 0) {
            await LocalNotifications.schedule({ notifications: nativeList });
          }
        } catch (err) {
          console.warn('Failed to schedule native Special Islamic Days reminders:', err);
        }
      }
    }
  }

  async scheduleRamadanNotifications(prayerTimes: Record<string, string>, isRamadanActive: boolean) {
    const alarmsEnabled = localStorage.getItem('ramadan_alarms_enabled') !== 'false';
    const suhoorEnabled = localStorage.getItem('ramadan_suhoor_alert') !== 'false';
    const iftarDuaEnabled = localStorage.getItem('ramadan_iftar_dua_alert') !== 'false';
    const taraweehEnabled = localStorage.getItem('ramadan_taraweeh_alert') !== 'false';
    const selfCareEnabled = localStorage.getItem('ramadan_selfcare_alert') !== 'false';

    // Cancel prior Ramadan alarms first if disabled or inactive
    if (!isRamadanActive || !alarmsEnabled) {
      localStorage.setItem('sanctuary_scheduled_ramadan', JSON.stringify([]));
      if ('serviceWorker' in navigator) {
        try {
          const registration = await navigator.serviceWorker.ready;
          registration?.active?.postMessage({
            type: 'SCHEDULE_RAMADAN_NOTIFICATIONS',
            schedule: []
          });
        } catch {}
      }
      if (Capacitor.isNativePlatform()) {
        NativeAudioBridge.cancelNativeAlarmsByPrefix('ramadan-');
        try {
          const pending = await LocalNotifications.getPending();
          const existing = pending.notifications
            .filter((n) => n.id >= 6000 && n.id <= 6099)
            .map((n) => ({ id: n.id }));
          if (existing.length > 0) {
            await LocalNotifications.cancel({ notifications: existing });
          }
        } catch {}
      }
      return;
    }

    const fajrParsed = parseHourMinute(prayerTimes['Fajr'] || '05:15') || [5, 15];
    const maghribParsed = parseHourMinute(prayerTimes['Maghrib'] || '18:30') || [18, 30];
    const ishaParsed = parseHourMinute(prayerTimes['Isha'] || '19:50') || [19, 50];
    const baseRamadanDay = getRamadanStatus().ramadanDay || 1;

    const webRamadanList: any[] = [];
    const nativeRamadanList: any[] = [];
    let idCounter = 6001;

    for (let dayOffset = 0; dayOffset <= 6; dayOffset++) {
      const base = new Date();
      base.setDate(base.getDate() + dayOffset);

      const fajrAt = new Date(base);
      fajrAt.setHours(fajrParsed[0], fajrParsed[1], 0, 0);

      const maghribAt = new Date(base);
      maghribAt.setHours(maghribParsed[0], maghribParsed[1], 0, 0);

      const ishaAt = new Date(base);
      ishaAt.setHours(ishaParsed[0], ishaParsed[1], 0, 0);

      const dayIdx = ((baseRamadanDay - 1 + dayOffset) % 30) + 1;
      const care = getRamadanSelfCareGuidance(dayIdx, 'fasting');

      const addAlert = (at: Date, slug: string, title: string, body: string) => {
        if (at.getTime() <= Date.now()) return;
        const iso = at.toISOString();
        webRamadanList.push({
          id: `ramadan-${slug}-${at.getTime()}`,
          time: iso,
          type: 'ramadan',
          title,
          body,
          actionUrl: '/#/ramadan'
        });
        nativeRamadanList.push({
          id: idCounter++,
          title,
          body,
          channelId: 'ramadan_v4',
          smallIcon: 'ic_stat_sanctuary',
          iconColor: '#F59E0B',
          autoCancel: true,
          schedule: { at, allowWhileIdle: true },
          extra: { actionUrl: '/#/ramadan', type: 'ramadan' }
        });
      };

      if (suhoorEnabled) {
        const suhoorAt = new Date(fajrAt.getTime() - 45 * 60 * 1000);
        const imsakAt = new Date(fajrAt.getTime() - 10 * 60 * 1000);
        addAlert(
          suhoorAt,
          'suhoor',
          '🌙 Blessed Suhoor Window Open',
          'Wake gently, drink steady sips of water, nourish yourself calmly, and make your fasting Niyyah.'
        );
        addAlert(
          imsakAt,
          'imsak',
          '⏳ 10 Minutes Until Fajr (Imsak)',
          'Complete your final sips of water unhurriedly, renew kindness in your heart, and prepare for Fajr.'
        );
      }

      if (selfCareEnabled) {
        const morningCareAt = new Date(base);
        morningCareAt.setHours(9, 30, 0, 0);
        addAlert(
          morningCareAt,
          'morning-care',
          `🌿 Ramadan Day ${dayIdx} · ${care.headline}`,
          `${care.heartAndAdab} Be gentle with your pace today.`
        );

        const middayRestAt = new Date(base);
        middayRestAt.setHours(13, 45, 0, 0);
        addAlert(
          middayRestAt,
          'midday-rest',
          '🤍 Midday Ramadan Self-Care Pause',
          `${care.bodyCare} Pause, breathe calmly, and carry no guilt when you need quiet rest.`
        );
      }

      if (iftarDuaEnabled) {
        const goldenAt = new Date(maghribAt.getTime() - 15 * 60 * 1000);
        addAlert(
          goldenAt,
          'golden-iftar',
          '✨ Golden Iftar Du\'a Window (15 Min Left)',
          'Soften your heart, let go of any stress from today, and ask Allah gently—the fasting servant\'s Du\'a is answered.'
        );
        addAlert(
          maghribAt,
          'iftar',
          '🌅 Iftar Mubarak — Break Fast Gently',
          'Begin slowly with water and dates: "Dhahaba adh-dhama\'u wabtallatil-\'urooqu wa thabatal-ajru in sha\' Allah." Nourish kindly without rushing.'
        );
      }

      if (taraweehEnabled) {
        const taraweehAt = new Date(ishaAt.getTime() + 20 * 60 * 1000);
        addAlert(
          taraweehAt,
          'taraweeh',
          '🕌 Taraweeh Calm & Night Restoration',
          'Stand in Taraweeh with serenity, hydrate steadily afterwards, and protect early rest for a gentle Suhoor.'
        );
      }
    }

    localStorage.setItem('sanctuary_scheduled_ramadan', JSON.stringify(webRamadanList));

    if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.ready;
        if (registration && registration.active) {
          registration.active.postMessage({
            type: 'SCHEDULE_RAMADAN_NOTIFICATIONS',
            schedule: webRamadanList
          });
        }
      } catch (e) {
        console.warn('SW Ramadan sync failed:', e);
      }
    }
    void this.syncAlertsToPushServer(webRamadanList, 'ramadan-');

    if (Capacitor.isNativePlatform()) {
      const handledByAlarmManager = this.scheduleAndroidAlarmManager('ramadan-', nativeRamadanList);
      if (!handledByAlarmManager) {
        try {
          const pending = await LocalNotifications.getPending();
          const existing = pending.notifications
            .filter((n) => n.id >= 6000 && n.id <= 6099)
            .map((n) => ({ id: n.id }));
          if (existing.length > 0) {
            await LocalNotifications.cancel({ notifications: existing });
          }
          if (nativeRamadanList.length > 0) {
            await LocalNotifications.schedule({ notifications: nativeRamadanList });
          }
        } catch (err) {
          console.warn('Failed to schedule native Ramadan alarms:', err);
        }
      }
    }
  }

  private async clearCategorySchedule(
    storageKey: string,
    swMessageType: string,
    prefix: string,
    minId: number,
    maxId: number
  ) {
    try {
      localStorage.setItem(storageKey, '[]');
    } catch {}
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.ready;
        registration?.active?.postMessage({ type: swMessageType, schedule: [] });
      } catch {}
    }
    void this.syncAlertsToPushServer([], prefix);
    if (Capacitor.isNativePlatform()) {
      NativeAudioBridge.cancelNativeAlarmsByPrefix(prefix);
      try {
        const pending = await LocalNotifications.getPending();
        const existing = pending.notifications
          .filter((n) => n.id >= minId && n.id <= maxId)
          .map((n) => ({ id: n.id }));
        if (existing.length > 0) {
          await LocalNotifications.cancel({ notifications: existing });
        }
      } catch {}
    }
  }

  private isCategoryReminderEnabled(settingsKey: string): boolean {
    try {
      const raw = localStorage.getItem(settingsKey);
      if (!raw) return true;
      const parsed = JSON.parse(raw);
      return parsed?.enabled !== false;
    } catch {
      return true;
    }
  }

  getCategoryReminderSettings(): { khatam: boolean; premium: boolean; noortalk: boolean } {
    return {
      khatam: this.isCategoryReminderEnabled('khatam-reminder-settings'),
      premium: this.isCategoryReminderEnabled('premium-reminder-settings'),
      noortalk: this.isCategoryReminderEnabled('noortalk-reminder-settings'),
    };
  }

  async setCategoryReminderEnabled(category: 'khatam' | 'premium' | 'noortalk', enabled: boolean) {
    const keyMap = {
      khatam: 'khatam-reminder-settings',
      premium: 'premium-reminder-settings',
      noortalk: 'noortalk-reminder-settings',
    } as const;
    try {
      const key = keyMap[category];
      const existing = JSON.parse(localStorage.getItem(key) || '{}');
      localStorage.setItem(key, JSON.stringify({ ...existing, enabled }));
    } catch {}
    if (category === 'khatam') {
      await this.scheduleDailyKhatamNotifications();
    } else if (category === 'premium') {
      await this.schedulePremiumPaymentNotifications();
    } else {
      await this.scheduleDailyNoorTalkNotifications();
    }
  }

  async updatePremiumReminderStatus(status: {
    isPremium: boolean;
    trialExpired?: boolean;
    trialDaysLeft?: number;
    expiresAt?: string | number | null;
    isLifetime?: boolean;
  }) {
    try {
      setUserScopedItem(
        'sanctuary_premium_status',
        JSON.stringify(status),
        this.activeNotifUid || auth.currentUser?.uid
      );
    } catch {}
    await this.schedulePremiumPaymentNotifications(status);
  }

  async scheduleDailyKhatamNotifications() {
    const storageKey = 'sanctuary_scheduled_khatam';
    const swType = 'SCHEDULE_KHATAM_NOTIFICATIONS';
    const prefix = 'khatam-daily-';
    if (!this.isCategoryReminderEnabled('khatam-reminder-settings')) {
      await this.clearCategorySchedule(storageKey, swType, prefix, 7001, 7099);
      return;
    }

    const prompts = [
      {
        title: '📖 Daily Khatam Journey Check-In',
        body: 'Set aside 5 peaceful minutes for your Quran portion and watch the latest Khatam reflection.'
      },
      {
        title: '🎬 Khatam Journey Videos & Tafsir',
        body: 'Continue your Quran completion streak—open Khatam Journey for recitation and teachings.'
      },
      {
        title: '✨ Keep Your Khatam Streak Glowing',
        body: 'The most beloved deeds to Allah are those done consistently, even if small. Read or listen now.'
      },
      {
        title: '🕌 Evening Quran Reflection',
        body: 'Revisit today’s Khatam Journey lesson and earn lasting Hasanat alongside the Ummah.'
      },
      {
        title: '📚 Next Step in Your Khatam',
        body: 'A few verses each evening complete the entire Quran. Tap to resume your Khatam Journey.'
      },
      {
        title: '🌙 Calm Your Heart With the Quran',
        body: 'Watch recent Khatam broadcasts and mark today’s Juz progress before the night settles.'
      },
      {
        title: '🤲 Reflect & Complete Your Portion',
        body: 'Your Khatam Journey awaits—open now for new recitation videos and guided reflections.'
      }
    ];

    const now = Date.now();
    const webList: any[] = [];
    const nativeList: any[] = [];
    let nextId = 7001;

    for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
      const target = new Date();
      target.setDate(target.getDate() + dayOffset);
      target.setHours(18, 30, 0, 0);
      if (target.getTime() <= now) continue;
      const msg = prompts[target.getDay() % prompts.length];
      const idStr = `${prefix}${target.getFullYear()}-${target.getMonth() + 1}-${target.getDate()}`;
      webList.push({
        id: idStr,
        title: msg.title,
        body: msg.body,
        time: target.toISOString(),
        type: 'khatam',
        actionUrl: '/#/khatam'
      });
      nativeList.push({
        id: nextId++,
        title: msg.title,
        body: msg.body,
        channelId: 'khatam_v4',
        schedule: { at: target, allowWhileIdle: true },
        actionTypeId: 'SANCTUARY_KHATAM_ACTIONS',
        smallIcon: 'ic_stat_sanctuary',
        iconColor: '#f59e0b',
        autoCancel: true,
        extra: { type: 'khatam', actionUrl: '/#/khatam' }
      });
    }

    try {
      localStorage.setItem(storageKey, JSON.stringify(webList));
    } catch {}
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.ready;
        reg?.active?.postMessage({ type: swType, schedule: webList });
      } catch {}
    }
    void this.syncAlertsToPushServer(webList, prefix);

    if (Capacitor.isNativePlatform()) {
      const handled = this.scheduleAndroidAlarmManager(prefix, nativeList);
      if (!handled) {
        try {
          const pending = await LocalNotifications.getPending();
          const existing = pending.notifications
            .filter((n) => n.id >= 7001 && n.id <= 7099)
            .map((n) => ({ id: n.id }));
          if (existing.length > 0) await LocalNotifications.cancel({ notifications: existing });
          if (nativeList.length > 0) await LocalNotifications.schedule({ notifications: nativeList });
        } catch {}
      }
    }
  }

  async schedulePremiumPaymentNotifications(overrideStatus?: {
    isPremium?: boolean;
    trialExpired?: boolean;
    trialDaysLeft?: number;
    expiresAt?: string | number | null;
    isLifetime?: boolean;
  }) {
    const storageKey = 'sanctuary_scheduled_premium';
    const swType = 'SCHEDULE_PREMIUM_NOTIFICATIONS';
    const prefix = 'premium-';
    if (!this.isCategoryReminderEnabled('premium-reminder-settings')) {
      await this.clearCategorySchedule(storageKey, swType, prefix, 7101, 7199);
      return;
    }

    let status = overrideStatus;
    if (!status) {
      try {
        const raw = getUserScopedItem(
          'sanctuary_premium_status',
          this.activeNotifUid || auth.currentUser?.uid
        );
        status = raw ? JSON.parse(raw) : {};
      } catch {
        status = {};
      }
    }

    if (status?.isLifetime) {
      await this.clearCategorySchedule(storageKey, swType, prefix, 7101, 7199);
      return;
    }

    let daysUntilExpiry: number | null = null;
    if (status?.expiresAt) {
      const expMs = typeof status.expiresAt === 'number' ? status.expiresAt : new Date(status.expiresAt).getTime();
      if (Number.isFinite(expMs)) {
        daysUntilExpiry = Math.ceil((expMs - Date.now()) / (24 * 60 * 60 * 1000));
      }
    }

    // Active paid subscriber with more than 7 days remaining does not need daily payment reminders
    if (status?.isPremium && (daysUntilExpiry === null || daysUntilExpiry > 7)) {
      await this.clearCategorySchedule(storageKey, swType, prefix, 7101, 7199);
      return;
    }

    const isExpiringPaid = Boolean(status?.isPremium && daysUntilExpiry !== null && daysUntilExpiry <= 7);
    const isExpired = Boolean(status?.trialExpired && !status?.isPremium);
    const isUrgent =
      isExpired ||
      (daysUntilExpiry !== null && daysUntilExpiry <= 2) ||
      (typeof status?.trialDaysLeft === 'number' && status.trialDaysLeft <= 2);

    const buildMessage = (dayOffset: number, isEvening: boolean) => {
      if (isExpiringPaid) {
        const left = Math.max(0, (daysUntilExpiry ?? 1) - dayOffset);
        return {
          title: left <= 1 ? '👑 Sanctuary Pass Expires Soon — Renew Today' : `👑 ${left} Days Left on Your Sanctuary Pass`,
          body: 'Renew now to keep uninterrupted VIP access: $3 (30 days) or $21 (365 days VIP).'
        };
      }
      if (isExpired) {
        return isEvening
          ? {
              title: '👑 Complete Your Sanctuary Pass Payment',
              body: 'Unlock Aliyah Islamic AI, Haramain live streams, and full Sanctuary tools — $3 / 30 days or $21 / year.'
            }
          : {
              title: '👑 Renew Your Habibi Sanctuary Pass',
              body: 'Your trial or pass has ended. Activate a 30-Day Pass ($3) or 365-Day VIP ($21) to continue.'
            };
      }
      const trialLeft = typeof status?.trialDaysLeft === 'number' ? Math.max(0, status.trialDaysLeft - dayOffset) : null;
      const rotation = [
        {
          title: trialLeft !== null && trialLeft <= 3 ? `👑 ${trialLeft} Day${trialLeft === 1 ? '' : 's'} Left in Your Trial` : '👑 Upgrade to Habibi Sanctuary Pass',
          body: 'Support the sanctuary and keep full access with $3 (30-Day Pass) or $21 (365-Day VIP).'
        },
        {
          title: '✨ Secure Uninterrupted Sanctuary Access',
          body: 'Activate your Sanctuary Pass anytime for $3/month or save with the $21 annual VIP plan.'
        },
        {
          title: '👑 Friendly Payment Reminder — Sanctuary Pass',
          body: 'Complete your upgrade to enjoy Haramain live views, full Quran tools, and VIP features.'
        }
      ];
      return rotation[dayOffset % rotation.length];
    };

    const now = Date.now();
    const webList: any[] = [];
    const nativeList: any[] = [];
    let nextId = 7101;

    const pushItem = (target: Date, slot: string, title: string, body: string) => {
      if (target.getTime() <= now) return;
      const idStr = `${prefix}${slot}-${target.getFullYear()}-${target.getMonth() + 1}-${target.getDate()}`;
      webList.push({
        id: idStr,
        title,
        body,
        time: target.toISOString(),
        type: 'premium',
        actionUrl: '/#/premium'
      });
      nativeList.push({
        id: nextId++,
        title,
        body,
        channelId: 'premium_v4',
        schedule: { at: target, allowWhileIdle: true },
        actionTypeId: 'SANCTUARY_PREMIUM_ACTIONS',
        smallIcon: 'ic_stat_sanctuary',
        iconColor: '#f59e0b',
        autoCancel: true,
        extra: { type: 'premium', actionUrl: '/#/premium' }
      });
    };

    for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
      const morning = new Date();
      morning.setDate(morning.getDate() + dayOffset);
      morning.setHours(11, 0, 0, 0);
      const mMsg = buildMessage(dayOffset, false);
      pushItem(morning, 'day', mMsg.title, mMsg.body);

      if (isUrgent) {
        const evening = new Date();
        evening.setDate(evening.getDate() + dayOffset);
        evening.setHours(19, 30, 0, 0);
        const eMsg = buildMessage(dayOffset, true);
        pushItem(evening, 'eve', eMsg.title, eMsg.body);
      }
    }

    try {
      localStorage.setItem(storageKey, JSON.stringify(webList));
    } catch {}
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.ready;
        reg?.active?.postMessage({ type: swType, schedule: webList });
      } catch {}
    }
    void this.syncAlertsToPushServer(webList, prefix);

    if (Capacitor.isNativePlatform()) {
      const handled = this.scheduleAndroidAlarmManager(prefix, nativeList);
      if (!handled) {
        try {
          const pending = await LocalNotifications.getPending();
          const existing = pending.notifications
            .filter((n) => n.id >= 7101 && n.id <= 7199)
            .map((n) => ({ id: n.id }));
          if (existing.length > 0) await LocalNotifications.cancel({ notifications: existing });
          if (nativeList.length > 0) await LocalNotifications.schedule({ notifications: nativeList });
        } catch {}
      }
    }
  }

  async scheduleDailyNoorTalkNotifications() {
    const storageKey = 'sanctuary_scheduled_noortalk';
    const swType = 'SCHEDULE_NOORTALK_NOTIFICATIONS';
    const prefix = 'noortalk-daily-';
    if (!this.isCategoryReminderEnabled('noortalk-reminder-settings')) {
      await this.clearCategorySchedule(storageKey, swType, prefix, 7201, 7299);
      return;
    }

    let followersCount = 0;
    let followingCount = 0;
    try {
      const raw = getUserScopedItem(
        'sanctuary_follow_summary',
        this.activeNotifUid || auth.currentUser?.uid
      );
      if (raw) {
        const parsed = JSON.parse(raw);
        followersCount = Number(parsed?.followersCount || 0);
        followingCount = Number(parsed?.followingCount || 0);
      }
    } catch {}

    const now = Date.now();
    const webList: any[] = [];
    const nativeList: any[] = [];
    let nextId = 7201;

    for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
      const target = new Date();
      target.setDate(target.getDate() + dayOffset);
      target.setHours(16, 30, 0, 0);
      if (target.getTime() <= now) continue;

      const isFollowersDay = dayOffset % 3 === 1 && followersCount > 0;
      let title = '✨ Daily NoorTalk Reflections';
      let body =
        followingCount > 0
          ? `Catch up on new reflections from the ${followingCount} creator${followingCount === 1 ? '' : 's'} you follow and share a reminder today.`
          : 'Explore uplifting reflections from the Ummah, follow fellow believers, and share something beneficial today.';
      let actionUrl = '/#/feed';

      if (isFollowersDay) {
        title = '👥 Connect With Your NoorTalk Followers';
        body = `You have ${followersCount} follower${followersCount === 1 ? '' : 's'} on NoorTalk. Tap to view your circle, follow back, and stay updated daily.`;
        actionUrl = '/#/feed?tab=followers';
      } else if (dayOffset % 2 === 0 && dayOffset > 0) {
        title = '🤲 Share a Beneficial Reminder on NoorTalk';
        body = 'A single Ayah, Hadith, or kind dua can brighten your followers’ day. Tap to open NoorTalk.';
      }

      const idStr = `${prefix}${target.getFullYear()}-${target.getMonth() + 1}-${target.getDate()}`;
      webList.push({
        id: idStr,
        title,
        body,
        time: target.toISOString(),
        type: 'feed',
        actionUrl
      });
      nativeList.push({
        id: nextId++,
        title,
        body,
        channelId: 'noortalk_v4',
        schedule: { at: target, allowWhileIdle: true },
        actionTypeId: 'SANCTUARY_NOORTALK_ACTIONS',
        smallIcon: 'ic_stat_sanctuary',
        iconColor: '#a855f7',
        autoCancel: true,
        extra: { type: 'feed', actionUrl }
      });
    }

    try {
      localStorage.setItem(storageKey, JSON.stringify(webList));
    } catch {}
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.ready;
        reg?.active?.postMessage({ type: swType, schedule: webList });
      } catch {}
    }
    void this.syncAlertsToPushServer(webList, prefix);

    if (Capacitor.isNativePlatform()) {
      const handled = this.scheduleAndroidAlarmManager(prefix, nativeList);
      if (!handled) {
        try {
          const pending = await LocalNotifications.getPending();
          const existing = pending.notifications
            .filter((n) => n.id >= 7201 && n.id <= 7299)
            .map((n) => ({ id: n.id }));
          if (existing.length > 0) await LocalNotifications.cancel({ notifications: existing });
          if (nativeList.length > 0) await LocalNotifications.schedule({ notifications: nativeList });
        } catch {}
      }
    }
  }

  async triggerRamadanWelcomeIfDue(status: RamadanStatus, immediatePreviewNotice = false) {
    try {
      const scopedUid = this.activeNotifUid || auth.currentUser?.uid;
      if (status.isActualRamadan) {
        const key = `sanctuary_ramadan_welcome_${status.currentHijriYear}`;
        if (!getUserScopedItem(key, scopedUid)) {
          setUserScopedItem(key, 'shown', scopedUid);
          await this.notify(
            `🌙 Ramadan Mubarak ${status.currentHijriYear} AH`,
            `Day ${status.ramadanDay} of 30 · Whole-app Ramadan Mode is active from your Sanctuary Clock to Suhoor, Iftar, Self-Care, and Night reminders.`,
            'prayer',
            '/#/ramadan'
          );
        }
      } else if (status.isRamadanActive && immediatePreviewNotice) {
        await this.notify(
          `🌙 Ramadan Mode Active · Day ${status.ramadanDay} of 30`,
          'Your Sanctuary Clock, self-care guidance, Suhoor/Iftar windows, and whole-day reminders are now tuned to Ramadan.',
          'prayer',
          '/#/ramadan'
        );
      } else if (status.isEidAlFitr) {
        const key = `sanctuary_eid_fitr_welcome_${status.currentHijriYear}`;
        if (!getUserScopedItem(key, scopedUid)) {
          setUserScopedItem(key, 'shown', scopedUid);
          await this.notify(
            '✨ Eid al-Fitr Mubarak · Taqabbal Allahu Minna Wa Minkum',
            'May Allah accept your fasting, prayers, and charity. Don\'t forget Zakat al-Fitr before Eid prayer and the 6 Sunnah fasts of Shawwal.',
            'system',
            '/#/home'
          );
        }
      }
    } catch {}
  }

  async triggerTestRamadanAlarm(delaySeconds: number = 3) {
    const isGranted = await this.requestPermission();
    if (!isGranted) return false;

    const title = '🌙 Ramadan Suhoor & Iftar Alert Active';
    const body = 'Your background Suhoor, Imsak, Golden Iftar Du\'a, and Taraweeh alarms are armed for locked-screen & APK delivery.';

    if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.ready;
        registration?.active?.postMessage({
          type: 'TEST_CUSTOM_ALARM',
          delayMs: delaySeconds * 1000,
          title,
          body,
          tag: 'ramadan-test'
        });
      } catch {}
    }

    if (Capacitor.isNativePlatform()) {
      const triggerAt = new Date(Date.now() + delaySeconds * 1000);
      const handled = this.scheduleAndroidAlarmManager('ramadan-test-', [{
        id: 9996,
        title,
        body,
        channelId: 'ramadan_v4',
        schedule: { at: triggerAt },
        extra: { actionUrl: '/#/ramadan', type: 'ramadan' }
      }]);
      if (!handled) {
        try {
          await LocalNotifications.schedule({
            notifications: [{
              id: 9996,
              title,
              body,
              channelId: 'ramadan_v4',
              smallIcon: 'ic_stat_sanctuary',
              iconColor: '#F59E0B',
              schedule: { at: triggerAt, allowWhileIdle: true },
              extra: { actionUrl: '/#/ramadan', type: 'ramadan' }
            }]
          });
        } catch {}
      }
    }

    setTimeout(() => {
      this.notify(title, body, 'prayer', '/#/ramadan');
    }, delaySeconds * 1000);

    return true;
  }

  async triggerTestTahajjudAlarm(delaySeconds: number = 3) {
    const isGranted = await this.requestPermission();
    if (!isGranted) return false;

    const title = "🌌 Tahajjud & Last Third of Night Alarm";
    const body = "The Lord descends to the lowest heaven. Stand in devotion and make Du'a in this blessed hour.";
    const nowLabel = new Date(Date.now() + delaySeconds * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
    const actionUrl = `/?tahajjud=ringing&time=${encodeURIComponent(nowLabel)}#/resources?resId=adhkar&category=sleep`;
    let savedSettings: Record<string, any> = {};
    try {
      const raw = localStorage.getItem('tahajjud-reminder-settings');
      if (raw) savedSettings = JSON.parse(raw);
    } catch {}
    const selectedAdhan = this.resolveSelectedAdhan();
    const tahajjudAudioUrl =
      savedSettings.sound === 'custom' && savedSettings.customSoundUrl
        ? String(savedSettings.customSoundUrl)
        : selectedAdhan.audioUrl;

    let handledByNativeAlarm = false;
    if (Capacitor.isNativePlatform()) {
      const triggerAt = new Date(Date.now() + delaySeconds * 1000);
      handledByNativeAlarm = this.scheduleAndroidAlarmManager('tahajjud-test-', [{
        id: 9998,
        title,
        body,
        channelId: 'tahajjud_v4',
        schedule: { at: triggerAt },
        extra: {
          actionUrl,
          type: 'tahajjud',
          prayerName: 'Tahajjud',
          prayerTime: nowLabel,
          adhanUrl: tahajjudAudioUrl
        }
      }]);
      if (!handledByNativeAlarm) {
        try {
          await LocalNotifications.schedule({
            notifications: [{
              id: 9998,
              title,
              body,
              channelId: 'tahajjud_v4',
              smallIcon: 'ic_stat_sanctuary',
              iconColor: '#10b981',
              actionTypeId: 'SANCTUARY_TAHAJJUD_ACTIONS',
              schedule: { at: triggerAt, allowWhileIdle: true },
              extra: { actionUrl, type: 'tahajjud', prayerName: 'Tahajjud', prayerTime: nowLabel }
            }]
          });
          handledByNativeAlarm = true;
        } catch (e) {}
      }
    } else if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.ready;
        if (registration && registration.active) {
          registration.active.postMessage({
            type: 'TEST_CUSTOM_ALARM',
            delayMs: delaySeconds * 1000,
            title,
            body,
            tag: 'tahajjud-test',
            actionUrl
          });
        }
      } catch (e) {}
    }

    if (!handledByNativeAlarm) {
      setTimeout(() => {
        this.notify(title, body, 'tahajjud', actionUrl);
        window.dispatchEvent(new CustomEvent('trigger_tahajjud_alarm', {
          detail: { timeStr: nowLabel, label: 'Test Tahajjud Alarm', message: body }
        }));
      }, delaySeconds * 1000);
    }

    return true;
  }

  async triggerTestWhiteDaysAlarm(delaySeconds: number = 3) {
    const isGranted = await this.requestPermission();
    if (!isGranted) return false;

    const title = "🌙 White Days Sunnah Fast Alarm (13th, 14th, 15th)";
    const body = "Reminder for Ayyam al-Beed Sunnah Fasting. Prepare Suhoor and purify your soul.";

    if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.ready;
        if (registration && registration.active) {
          registration.active.postMessage({
            type: 'TEST_CUSTOM_ALARM',
            delayMs: delaySeconds * 1000,
            title,
            body,
            tag: 'whitedays-test',
            actionUrl: '/#/resources?resId=calendar'
          });
        }
      } catch (e) {}
    }

    if (Capacitor.isNativePlatform()) {
      const triggerAt = new Date(Date.now() + delaySeconds * 1000);
      const handled = this.scheduleAndroidAlarmManager('whitedays-test-', [{
        id: 9997,
        title,
        body,
        channelId: 'whitedays_v4',
        schedule: { at: triggerAt },
        extra: { actionUrl: '/#/resources?resId=calendar', type: 'whitedays' }
      }]);
      if (!handled) {
        try {
          await LocalNotifications.schedule({
            notifications: [{
              id: 9997,
              title,
              body,
              channelId: 'whitedays_v4',
              smallIcon: 'ic_stat_sanctuary',
              iconColor: '#10b981',
              schedule: { at: triggerAt, allowWhileIdle: true },
              extra: { actionUrl: '/#/resources?resId=calendar', type: 'whitedays' }
            }]
          });
        } catch (e) {}
      }
    }

    setTimeout(() => {
      this.notify(title, body, 'whitedays', '/resources?resId=calendar');
    }, delaySeconds * 1000);

    return true;
  }

  async scheduleDailyAdhkarAndDuaReminders() {
    const saved = localStorage.getItem('adhkar-reminder-settings');
    const settings = saved
      ? JSON.parse(saved)
      : { enabled: true, morning: true, evening: true, bedtime: true, sound: true };

    if (!settings.enabled) {
      localStorage.setItem('sanctuary_scheduled_adhkar', '[]');
      if ('serviceWorker' in navigator) {
        try {
          const registration = await navigator.serviceWorker.ready;
          registration?.active?.postMessage({ type: 'SCHEDULE_ADHKAR_NOTIFICATIONS', schedule: [] });
        } catch {}
      }
      if (Capacitor.isNativePlatform()) {
        NativeAudioBridge.cancelNativeAlarmsByPrefix('adhkar-');
        try {
          const pending = await LocalNotifications.getPending();
          const existing = pending.notifications.filter(n => n.id >= 3000 && n.id <= 3100).map(n => ({ id: n.id }));
          if (existing.length > 0) await LocalNotifications.cancel({ notifications: existing });
        } catch {}
      }
      return;
    }

    const morningPool = [
      { title: '🌅 Morning Adhkar & Protection Duas', body: 'Begin your morning with the remembrance of Allah. Recite Ayat al-Kursi & the 3 Quls for full protection.' },
      { title: '☀️ Morning Armor: Bismillahilladhi La Yadurru', body: 'Recite 3x: In the Name of Allah with whose Name nothing on earth or heaven can harm, and step forward in peace.' },
      { title: '🤲 Sayyidul Istighfar Before Work', body: 'Greet your morning with the Master Supplication of Forgiveness and entrust today’s provision to Allah.' },
      { title: '✨ Light on the Tongue: SubhanAllahi wa Bihamdihi', body: 'Take 60 peaceful seconds for 33 Tasbih & morning gratitude — “If you are grateful, I will surely increase you.”' },
      { title: '📖 Morning Quran & Ayah al-Kursi', body: 'Keep your connection to the Book of Allah alive early today; even five verses illuminate the entire day.' },
      { title: '🌿 Salawat & Blessings Upon the Prophet ﷺ', body: 'Send abundant peace and blessings upon Prophet Muhammad ﷺ and open your morning with mercy and calm.' },
      { title: '💛 Gratitude & Intention Check', body: 'Renew your intention for Allah alone in every task, smile kindly, and speak only goodness today.' }
    ];

    const duhaPool = [
      { title: '🌤️ Sunnah Reminder: Two Rak’ahs of Duha', body: 'Two quiet Rak’ahs of Salat ad-Duha fulfill the charity due upon every joint of your body this morning.' },
      { title: '💧 100x Istighfar Refreshment', body: 'Pause mid-morning for Astaghfirullah al-Azim — seeking forgiveness opens unforeseen doors of relief and barakah.' },
      { title: '🕌 Friday Light: Surah Al-Kahf & Salawat', body: 'Illuminate your week from Friday to Friday with Surah Al-Kahf and abundant Salawat upon the Prophet ﷺ.' },
      { title: '📞 Check On Your Parents & Loved Ones', body: 'A brief warm message, call, or heartfelt Dua for your mother and father is one of the closest gates to Paradise.' },
      { title: '🤝 Effortless Daily Sadaqah', body: 'Give a quiet kindness today — a warm smile, patience in traffic, or secret charity that never diminishes wealth.' },
      { title: '💎 Guarding the Tongue & Heart', body: 'Recall the Prophetic counsel: speak goodness or choose serene silence so your scale grows heavy with peace.' },
      { title: '🤍 Secret Dua for a Fellow Believer', body: 'Make a sincere Dua for someone in secret today — an appointed angel replies: “Ameen, and for you the same.”' }
    ];

    const afternoonPool = [
      { title: '🕰️ Afternoon Dhikr & Asr Preparation', body: '“Whoever guards Fajr and Asr enters Paradise.” Slow down gently and recite SubhanAllahi wa bihamdihi.' },
      { title: '📖 Evening Khatam & Dhikr Warm-Up', body: 'Check your daily Quran reading goal and remember Allah quietly amidst the afternoon rush.' },
      { title: '🤲 Dua of Prophet Yunus in Hardship', body: 'La ilaha illa Anta subhanaka inni kuntu minaz-zalimin — Allah answers the sincere heart that turns to Him.' },
      { title: '🌿 Shield Against Anxiety & Burden', body: 'Seek refuge in Allah from worry, grief, and weakness, and ask Him for ease and steady strength.' },
      { title: '🕊️ Pre-Maghrib Friday Hour of Response', body: 'Use the calm final hour before sunset to pour your heartfelt Duas before your Lord without haste.' },
      { title: '✨ Ayah al-Kursi After Obligatory Prayer', body: 'Never rush off after Fard Salah without Ayah al-Kursi — nothing stands between you and Paradise except death.' },
      { title: '📿 Mid-Afternoon Tasbih Check-In', body: 'Two minutes of La hawla wa la quwwata illa billah restores clarity, energy, and reliance upon Allah.' }
    ];

    const eveningPool = [
      { title: '🌇 Evening Adhkar & Prophetic Duas', body: 'The sun is setting. Safeguard your soul and family with the evening remembrance and forgiveness prayers.' },
      { title: '🏠 Enter Home With Bismillah & Salam', body: 'Greet your household with As-Salamu Alaykum and mention Allah at your threshold so serenity fills the home.' },
      { title: '🛡️ Evening Armor: 3 Quls & Protection', body: 'Recite Surah Al-Ikhlas, Al-Falaq, and An-Nas three times as evening settles for complete spiritual refuge.' },
      { title: '✨ Forgive Before Sunset Settles', body: 'Let go of the day’s small frustrations, pardon others for Allah’s sake, and rest your heart with peace.' },
      { title: '🤲 Supplication for Continual Well-Being', body: 'Ask Allah for safety in faith, health, family, and provision through the approaching night.' },
      { title: '🌙 Evening Gratitude & Reflection', body: 'Count three quiet mercies Allah gifted you today and thank Him with Alhamdulillah from the heart.' },
      { title: '📿 Sunset Remembrance & Peace', body: 'Amsayna wa amsal-mulku lillah — the evening belongs to Allah, Lord of all creation.' }
    ];

    const bedtimePool = [
      { title: '🌌 Bedtime Adhkar & Surah Al-Mulk', body: 'Prepare for peaceful rest with Surah Al-Mulk and bedtime remembrance. Sleep in purity and Wudu.' },
      { title: '📿 Gift of Tasbih Fatimah Before Sleep', body: 'Say 33 SubhanAllah, 33 Alhamdulillah, and 34 Allahu Akbar tonight for strength when you wake tomorrow.' },
      { title: '🕊️ Sleep With a Clean & Forgiving Heart', body: 'Forgive anyone who wronged you today, recite Ayah al-Kursi, and place your trust in Allah.' },
      { title: '🌟 Night Shield: Last Two Verses of Al-Baqarah', body: 'Recite Amanar-Rasulu (2:285-286) tonight — the Prophet ﷺ promised they will suffice you through the night.' },
      { title: '💧 Bedtime Wudu & Night Prayer Intention', body: 'Perform Wudu before bed and intend to wake for Fajr or a quiet moment of Tahajjud in the last third.' },
      { title: '📖 30 Verses That Intercede', body: 'Keep Surah Al-Mulk as your nightly companion so its light protects and intercedes for you.' },
      { title: '🌙 Bismika Allahumma Amutu wa Ahya', body: 'Entrust your soul to Allah as you rest, and ask Him for peaceful dreams and a blessed dawn.' }
    ];

    const allSlots = [
      { key: 'morning', id: 3001, hour: 7, minute: 0, category: 'morning', pool: morningPool },
      { key: 'duha', id: 3004, hour: 10, minute: 15, category: 'daily', pool: duhaPool },
      { key: 'afternoon', id: 3005, hour: 15, minute: 15, category: 'daily', pool: afternoonPool },
      { key: 'evening', id: 3002, hour: 17, minute: 30, category: 'evening', pool: eveningPool },
      { key: 'bedtime', id: 3003, hour: 22, minute: 0, category: 'sleep', pool: bedtimePool }
    ];
    const reminders = allSlots.filter(s => settings[s.key] !== false);

    const nativeAdhkarList: any[] = [];
    const webAdhkarList: any[] = [];
    const now = new Date();

    for (let dayOffset = 0; dayOffset <= 6; dayOffset++) {
      for (const rem of reminders) {
        const schedDate = new Date();
        schedDate.setDate(now.getDate() + dayOffset);
        schedDate.setHours(rem.hour, rem.minute, 0, 0);

        if (schedDate.getTime() > Date.now()) {
          const dayIdx = schedDate.getDay();
          let prompt = rem.pool[dayIdx % rem.pool.length];
          if (dayIdx === 5 && rem.key === 'duha') {
            prompt = {
              title: '🕌 Jumu’ah Mubarak: Surah Al-Kahf & Salawat',
              body: 'Illuminated Friday reminder: recite Surah Al-Kahf, send abundant Salawat upon the Prophet ﷺ, and cherish the hour of answered Dua.'
            };
          }
          const actionUrl = `/#/resources?resId=adhkar&category=${encodeURIComponent(rem.category)}&autoplay=true`;
          webAdhkarList.push({
            id: `adhkar-${rem.id}-${dayOffset}-${schedDate.getTime()}`,
            time: schedDate.toISOString(),
            title: prompt.title,
            body: prompt.body,
            type: 'adhkar',
            category: rem.category,
            actionUrl
          });
          nativeAdhkarList.push({
            id: rem.id + (dayOffset * 10),
            title: prompt.title,
            body: prompt.body,
            channelId: 'adhkar_v4',
            smallIcon: 'ic_stat_sanctuary',
            iconColor: '#10b981',
            autoCancel: true,
            actionTypeId: 'SANCTUARY_ADHKAR_ACTIONS',
            schedule: { at: schedDate, allowWhileIdle: true },
            extra: { actionUrl, type: 'adhkar', category: rem.category, autoplay: true }
          });
        }
      }
    }

    localStorage.setItem('sanctuary_scheduled_adhkar', JSON.stringify(webAdhkarList));

    if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.ready;
        if (registration && registration.active) {
          registration.active.postMessage({
            type: 'SCHEDULE_ADHKAR_NOTIFICATIONS',
            schedule: webAdhkarList
          });
        }
      } catch (e) {
        console.warn("SW Adhkar sync failed:", e);
      }
    }
    void this.syncAlertsToPushServer(webAdhkarList, 'adhkar-');

    if (Capacitor.isNativePlatform()) {
      const handledByAlarmManager = this.scheduleAndroidAlarmManager('adhkar-', nativeAdhkarList);
      if (!handledByAlarmManager) {
        try {
          const pending = await LocalNotifications.getPending();
          const existingAdhkar = pending.notifications
            .filter(n => n.id >= 3000 && n.id <= 3100)
            .map(n => ({ id: n.id }));
          
          if (existingAdhkar.length > 0) {
            await LocalNotifications.cancel({ notifications: existingAdhkar });
          }

          if (nativeAdhkarList.length > 0) {
            await LocalNotifications.schedule({ notifications: nativeAdhkarList });
          }
        } catch (err) {
          console.warn("Failed to schedule native daily Adhkar alarms:", err);
        }
      }
    }
  }

  async triggerTestAdhkarAlarm(delaySeconds: number = 2, category: string = 'morning') {
    const isGranted = await this.requestPermission();
    if (!isGranted) return false;

    const title = '📿 Daily Adhkar & Dua Reminder Active';
    const body = 'Morning, evening, and bedtime Adhkar notifications with audible alerts and audio playback are active.';
    const actionUrl = `/#/resources?resId=adhkar&category=${encodeURIComponent(category)}&autoplay=true`;

    if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.ready;
        registration?.active?.postMessage({
          type: 'TEST_CUSTOM_ALARM',
          delayMs: delaySeconds * 1000,
          title,
          body,
          tag: 'adhkar-test',
          actionUrl
        });
      } catch {}
    }

    if (Capacitor.isNativePlatform()) {
      const triggerAtMs = Date.now() + delaySeconds * 1000;
      const handled = this.scheduleAndroidAlarmManager('adhkar-test-', [{
        id: 9995,
        title,
        body,
        channelId: 'adhkar_v4',
        schedule: { at: new Date(triggerAtMs) },
        extra: { actionUrl, type: 'adhkar', category, autoplay: true }
      }]);
      if (!handled) {
        try {
          await LocalNotifications.schedule({
            notifications: [{
              id: 9995,
              title,
              body,
              channelId: 'adhkar_v4',
              smallIcon: 'ic_stat_sanctuary',
              iconColor: '#10b981',
              schedule: { at: new Date(triggerAtMs), allowWhileIdle: true },
              extra: { actionUrl, type: 'adhkar', category, autoplay: true }
            }]
          });
        } catch {}
      }
    }

    setTimeout(() => {
      void this.notify(title, body, 'adhkar', actionUrl, { resId: 'adhkar' });
    }, delaySeconds * 1000);

    return true;
  }

  async schedulePrayerNotifications(prayerTimes: Record<string, string>, isFallbackTimes = false) {
    const run = this.prayerScheduleQueue.then(() =>
      this.schedulePrayerNotificationsInternal(prayerTimes, isFallbackTimes)
    );
    this.prayerScheduleQueue = run.catch(() => {});
    return run;
  }

  private async schedulePrayerNotificationsInternal(prayerTimes: Record<string, string>, isFallbackTimes = false) {
    try {
      if (!isFallbackTimes && prayerTimes && Object.keys(prayerTimes).length > 0) {
        localStorage.setItem('sanctuary_last_prayer_times', JSON.stringify(prayerTimes));
      }
    } catch {}

    // 1. Read user reminder preferences safely (malformed JSON must never abort prayer scheduling)
    const defaultSettings = {
      Global: true, Fajr: true, Dhuhr: true, Asr: true, Maghrib: true, Isha: true, Adhan: true
    };
    let settings: Record<string, any> = { ...defaultSettings };
    try {
      const savedReminders = localStorage.getItem('prayer-reminders');
      if (savedReminders) {
        const parsed = JSON.parse(savedReminders);
        if (parsed && typeof parsed === 'object') {
          settings = { ...defaultSettings, ...parsed };
        }
      }
    } catch {
      settings = { ...defaultSettings };
    }

    if (settings.Global === false) {
      localStorage.setItem('sanctuary_scheduled_prayers', JSON.stringify({ updatedAt: Date.now(), schedule: [], nextSchedule: [] }));
      if ('serviceWorker' in navigator) {
        try {
          const registration = await navigator.serviceWorker.ready;
          registration?.active?.postMessage({ type: 'SCHEDULE_PRAYER_NOTIFICATIONS', schedule: [] });
          registration?.active?.postMessage({ type: 'SCHEDULE_NEXT_PRAYER_NOTIFICATIONS', schedule: [] });
        } catch {}
      }
      void this.syncAlertsToPushServer([], 'prayer-');
      void this.syncAlertsToPushServer([], 'nextprayer-');
      if (Capacitor.isNativePlatform()) {
        NativeAudioBridge.cancelNativeAlarmsByPrefix('prayer-');
        try {
          const pending = await LocalNotifications.getPending();
          const prayerPendingIds = pending.notifications
            .filter(n => n.id >= 2000 && n.id <= 2900)
            .map(n => ({ id: n.id }));
          if (prayerPendingIds.length > 0) {
            await LocalNotifications.cancel({ notifications: prayerPendingIds });
          }
        } catch {}
      }
      return;
    }

    const selectedAdhan = this.resolveSelectedAdhan();
    const adhanVoice = selectedAdhan.voice;
    const adhanAudioEnabled = settings.Adhan !== false;
    const adhanUrl = adhanAudioEnabled ? selectedAdhan.audioUrl : '';

    const prayersToCheck = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
    const webScheduleItems: any[] = [];
    const nextPrayerItems: any[] = [];
    const nativeNotifications: any[] = [];
    let idCounter = 2000;
    let nextIdCounter = 2500;

    for (let dayOffset = 0; dayOffset <= 13; dayOffset++) {
      const targetDate = new Date();
      targetDate.setDate(targetDate.getDate() + dayOffset);

      for (const prayer of prayersToCheck) {
        if (settings[prayer] === false) continue;
        const timeStr = prayerTimes[prayer];
        const parsed = parseHourMinute(timeStr);
        if (!parsed) continue;

        const [hours, minutes] = parsed;
        const cleanDisplayTime = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
        const scheduleTime = new Date(targetDate);
        scheduleTime.setHours(hours, minutes, 0, 0);

        const nowMs = Date.now();
        const isRecentTodayPrayer = dayOffset === 0 && scheduleTime.getTime() <= nowMs && nowMs - scheduleTime.getTime() <= 10 * 60 * 1000;
        if (scheduleTime.getTime() > nowMs || isRecentTodayPrayer) {
          // Exact Prayer Adhan Alarm (include recently entered today prayer in local catch-up list)
          webScheduleItems.push({
            prayer,
            time: scheduleTime.toISOString(),
            displayTime: cleanDisplayTime,
            id: `prayer-${prayer}-${scheduleTime.getTime()}`,
            adhanUrl,
            adhanId: selectedAdhan.id
          });
        }

        if (scheduleTime.getTime() > nowMs) {

          nativeNotifications.push({
            id: idCounter++,
            title: `🕌 Time for ${prayer} (${cleanDisplayTime})`,
            body: `The sacred call to prayer has begun (${adhanVoice}). Come to success.`,
            channelId: 'prayer_v4',
            smallIcon: 'ic_stat_sanctuary',
            iconColor: '#10b981',
            autoCancel: true,
            actionTypeId: 'SANCTUARY_PRAYER_ACTIONS',
            schedule: { at: scheduleTime, allowWhileIdle: true },
            extra: {
              actionUrl: `/?athan=${encodeURIComponent(prayer)}&time=${encodeURIComponent(cleanDisplayTime)}&autoplay=true#/adhan`,
              prayerName: prayer,
              prayerTime: cleanDisplayTime,
              isExactPrayerAdhan: adhanAudioEnabled,
              adhanUrl,
              type: 'prayer'
            }
          });

          // Next-Prayer 15-minute Advance Alert (7-day horizon = 35 prayer + 35 next-prayer = 70 alarms)
          const advanceTime = new Date(scheduleTime.getTime() - 15 * 60 * 1000);
          if (advanceTime.getTime() > Date.now()) {
            const nextTitle = `⏳ Next Prayer: ${prayer} in 15 min (${cleanDisplayTime})`;
            const nextBody = `Prepare Wudu & serenity. ${prayer} enters in 15 minutes.`;

            nextPrayerItems.push({
              id: `nextprayer-${prayer}-${advanceTime.getTime()}`,
              prayerName: prayer,
              prayerTime: cleanDisplayTime,
              time: advanceTime.toISOString(),
              title: nextTitle,
              body: nextBody,
              type: 'next_prayer',
              actionUrl: '/#/prayers'
            });

            nativeNotifications.push({
              id: nextIdCounter++,
              title: nextTitle,
              body: nextBody,
              channelId: 'prayer_v4',
              smallIcon: 'ic_stat_sanctuary',
              iconColor: '#10b981',
              autoCancel: true,
              actionTypeId: 'SANCTUARY_NEXT_PRAYER_ACTIONS',
              schedule: { at: advanceTime, allowWhileIdle: true },
              extra: {
                actionUrl: '/#/prayers',
                prayerName: prayer,
                prayerTime: cleanDisplayTime,
                isExactPrayerAdhan: false,
                type: 'prayers'
              }
            });
          }
        }
      }
    }

    // A. Dispatch to Service Worker for background / lock-screen triggers & IndexedDB alarms
    if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.ready;
        if (registration && registration.active) {
          registration.active.postMessage({
            type: 'SCHEDULE_PRAYER_NOTIFICATIONS',
            schedule: webScheduleItems,
            adhanVoice,
            adhanUrl,
            adhanId: selectedAdhan.id
          });
          registration.active.postMessage({
            type: 'SCHEDULE_NEXT_PRAYER_NOTIFICATIONS',
            schedule: nextPrayerItems
          });
        }
      } catch (err) {
        console.warn("ServiceWorker schedule sync failed:", err);
      }
      void this.registerBackgroundSync();
    }

    // B. Dispatch to Server Web Push & Perpetual Server Prayer Engine for true closed-app / forever wakeup
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      void this.ensurePushSubscription();
    }
    void this.syncPrayerProfileToServer();
    void this.syncAlertsToPushServer(
      webScheduleItems.map((item) => ({
        id: item.id,
        title: `🕌 Time for ${item.prayer} (${item.displayTime})`,
        body: `The sacred call to prayer has begun (${adhanVoice}). Come to prayer, come to success.`,
        type: 'athan',
        prayerName: item.prayer,
        prayerTime: item.displayTime,
        adhanUrl: item.adhanUrl || adhanUrl,
        adhanId: item.adhanId || selectedAdhan.id,
        time: item.time,
        actionUrl: `/?athan=${encodeURIComponent(item.prayer)}&time=${encodeURIComponent(item.displayTime)}&autoplay=true#/adhan`
      })),
      'prayer-'
    );
    void this.syncAlertsToPushServer(nextPrayerItems, 'nextprayer-');

    // C. Save schedule to LocalStorage for offline and wake-up catch-up checks
    localStorage.setItem('sanctuary_scheduled_prayers', JSON.stringify({
      updatedAt: Date.now(),
      schedule: webScheduleItems,
      nextSchedule: nextPrayerItems
    }));

    // D. Schedule Native Android AlarmManager + Capacitor Notifications (iOS / Android APK)
    if (Capacitor.isNativePlatform()) {
      const handledByAlarmManager = this.scheduleAndroidAlarmManager('prayer-', nativeNotifications);
      if (!handledByAlarmManager) {
        try {
          const pending = await LocalNotifications.getPending();
          const prayerPendingIds = pending.notifications
            .filter(n => n.id >= 2000 && n.id <= 2900)
            .map(n => ({ id: n.id }));
          
          if (prayerPendingIds.length > 0) {
            await LocalNotifications.cancel({ notifications: prayerPendingIds });
          }

          if (nativeNotifications.length > 0) {
            await LocalNotifications.schedule({
              notifications: nativeNotifications
            });
          }
        } catch (e) {
          console.warn("Native prayer scheduling failed:", e);
        }
      }
    }
  }

  async checkMissedOrDueNotifications() {
    try {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.ready
          .then((reg) => reg.active?.postMessage({ type: 'CHECK_DUE_ALARMS' }))
          .catch(() => {});
      }

      const now = Date.now();
      const catchupWindowMs = 20 * 60 * 1000;
      const firedRaw = localStorage.getItem('sanctuary_fired_alarm_ids') || '[]';
      const firedIds = new Set<string>(JSON.parse(firedRaw));
      let changed = false;

      const allItems: Array<any> = [];
      try {
        const raw = localStorage.getItem('sanctuary_scheduled_prayers');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed.schedule)) {
            parsed.schedule.forEach((i: any) => allItems.push({ ...i, kind: 'athan' }));
          }
          if (Array.isArray(parsed.nextSchedule)) {
            parsed.nextSchedule.forEach((i: any) => allItems.push({ ...i, kind: 'next' }));
          }
        }
      } catch {}

      const loadList = (storageKey: string, kind: string) => {
        try {
          const raw = localStorage.getItem(storageKey);
          if (!raw) return;
          const list = JSON.parse(raw);
          if (Array.isArray(list)) {
            list.forEach((i: any) => allItems.push({ ...i, kind }));
          }
        } catch {}
      };

      loadList('sanctuary_scheduled_adhkar', 'adhkar');
      loadList('sanctuary_scheduled_tahajjud', 'tahajjud');
      loadList('sanctuary_scheduled_whitedays', 'whitedays');
      loadList('sanctuary_scheduled_islamic_days', 'islamicdays');
      loadList('sanctuary_scheduled_ramadan', 'ramadan');
      loadList('sanctuary_scheduled_khatam', 'khatam');
      loadList('sanctuary_scheduled_premium', 'premium');
      loadList('sanctuary_scheduled_noortalk', 'feed');

      // Prioritize exact Prayer Adhan first, then Tahajjud, then chronological order so notifications trickle 1 at a time (10 min apart)
      allItems.sort((a, b) => {
        const rank = (k: string) => (k === 'athan' ? 0 : k === 'tahajjud' ? 1 : 2);
        const rDiff = rank(a.kind) - rank(b.kind);
        if (rDiff !== 0) return rDiff;
        return new Date(a.time).getTime() - new Date(b.time).getTime();
      });

      for (const item of allItems) {
        const id = item.id || `${item.kind}-${item.time}`;
        const t = new Date(item.time).getTime();
        if (!Number.isFinite(t) || firedIds.has(id)) continue;
        if (t <= now && now - t < catchupWindowMs) {
          firedIds.add(id);
          changed = true;
          if (item.kind === 'athan') {
            await this.notify(
              `🕌 Time for ${item.prayer} (${item.displayTime})`,
              `The sacred call to prayer for ${item.prayer} has entered.`,
              'prayer',
              `/?athan=${encodeURIComponent(item.prayer)}&time=${encodeURIComponent(item.displayTime)}&autoplay=true#/adhan`,
              { prayerName: item.prayer, prayerTime: item.displayTime }
            );
            try {
              const savedReminders = localStorage.getItem('prayer-reminders');
              const reminderSettings = savedReminders ? JSON.parse(savedReminders) : {};
              const athanDayKey = `${item.prayer}-${new Date().toDateString()}`;
              const scopedUid = this.activeNotifUid || auth.currentUser?.uid;
              if (
                reminderSettings.Global !== false &&
                reminderSettings.Adhan !== false &&
                typeof window !== 'undefined' &&
                !getUserScopedItem(`sanctuary_athan_fired_${athanDayKey}`, scopedUid)
              ) {
                setUserScopedItem(`sanctuary_athan_fired_${athanDayKey}`, '1', scopedUid);
                const selectedAdhan = this.resolveSelectedAdhan();
                window.dispatchEvent(new CustomEvent('trigger_test_adhan', {
                  detail: {
                    prayerName: item.prayer,
                    prayerTime: item.displayTime,
                    adhanId: item.adhanId || selectedAdhan.id
                  }
                }));
              }
            } catch {}
          } else if (item.kind === 'next') {
            await this.notify(
              item.title || `⏳ Next Prayer: ${item.prayerName}`,
              item.body || `Prepare Wudu for ${item.prayerName}.`,
              'prayers',
              '/#/prayers'
            );
          } else if (item.kind === 'adhkar') {
            await this.notify(
              item.title || '📿 Daily Adhkar Reminder',
              item.body || 'Take a peaceful moment for your daily Adhkar.',
              'adhkar',
              item.actionUrl || '/#/resources?resId=adhkar&autoplay=true',
              { resId: 'adhkar' }
            );
          } else if (item.kind === 'tahajjud') {
            const tUrl = item.actionUrl || `/?tahajjud=ringing&time=${encodeURIComponent(item.displayTime || '')}#/resources?resId=adhkar&category=sleep`;
            await this.notify(
              item.title || '🌌 Tahajjud & Last Third of the Night',
              item.body || 'The gates of divine mercy are open. Answer the call to Qiyam.',
              'tahajjud',
              tUrl
            );
            if (now - t < 15 * 60 * 1000 && typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('trigger_tahajjud_alarm', {
                detail: {
                  timeStr: item.displayTime || new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                  label: 'Last 1/3 of the Night Vigil',
                  message: item.body || 'The gates of divine mercy are open. Answer the call to Qiyam.'
                }
              }));
            }
          } else {
            await this.notify(
              item.title || '🔔 Habibi Sanctuary Reminder',
              item.body || 'Your scheduled reminder is ready.',
              (item.type || item.kind || 'system') as AppNotification['type'],
              item.actionUrl || '/#/notifications'
            );
          }
        }
      }

      if (changed) {
        localStorage.setItem('sanctuary_fired_alarm_ids', JSON.stringify(Array.from(firedIds).slice(-120)));
      }
      void this.drainPacedNotificationQueue();
      void this.checkMissedKhatamVideos();
    } catch {}
  }

  async triggerTestLockScreenNotification() {
    const granted = await this.requestPermission();
    if (!granted) {
      await this.notify(
        'Enable Alert Permissions',
        'Allow notification permission in your device settings to receive loud lock-screen and closed-app alerts.',
        'system',
        '/#/notifications',
        undefined,
        { immediate: true }
      );
      return false;
    }

    // Immediate loud verification banner + sound (user-initiated test bypasses 10-min pacing)
    await this.notify(
      '🔔 Loud Alert Active — Habibi Sanctuary',
      'Alhamdulillah! Loud WhatsApp-style notifications are active across Chat, NoorTalk, Prayers, Halal Suq, and Khatam.',
      'community',
      '/#/notifications',
      undefined,
      { immediate: true }
    );

    // Also test the live server push pipeline (Android closed-app SSE stream + Web Push)
    try {
      const sub = await this.ensurePushSubscription();
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
      if (sub?.endpoint || idToken) {
        await apiFetch('/api/push/test', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          },
          body: JSON.stringify({
            ...(sub?.endpoint ? { endpoint: sub.endpoint } : {}),
            title: '💬 Habibi Sanctuary — Instant Push Ready',
            body: 'Live background push is linked! New messages and alerts will ring even when the app is closed.',
            type: 'community',
            actionUrl: '/#/notifications',
          }),
        }).catch(() => {});
      }
    } catch {}

    return true;
  }

  async triggerTestClosedAppLoudNotification(delaySeconds: number = 5) {
    const granted = await this.requestPermission();
    if (!granted) {
      return false;
    }

    const clampedSec = Math.max(3, Math.min(30, Math.round(delaySeconds)));
    const triggerAtMs = Date.now() + clampedSec * 1000;
    const title = '💬 Closed-App Loud Alert Verified';
    const body = 'Alhamdulillah! Even with Habibi Sanctuary closed or locked, loud WhatsApp-style alerts ring right on time.';

    // 1. Schedule exact Android AlarmManager alarm so it rings right on time even if user immediately swipes the app away
    let scheduledNatively = false;
    if (NativeAudioBridge.isAndroidNative()) {
      NativeAudioBridge.ensureNotificationChannels();
      NativeAudioBridge.restartLivePushService();
      scheduledNatively = NativeAudioBridge.scheduleTestAlarm(
        title,
        body,
        'community_v4',
        clampedSec
      );
      if (!scheduledNatively) {
        scheduledNatively = NativeAudioBridge.scheduleNativeAlarms([
          {
            key: `test-closed-app-${triggerAtMs}`,
            triggerAtMs,
            title,
            body,
            channelId: 'community_v4',
            actionUrl: '/#/notifications',
            skipGap: true,
          },
        ]);
      }
    }
    if (!scheduledNatively && Capacitor.isNativePlatform()) {
      try {
        await LocalNotifications.schedule({
          notifications: [{
            id: Math.floor(50000 + Math.random() * 40000),
            title,
            body,
            channelId: 'community_v4',
            smallIcon: 'ic_stat_sanctuary',
            iconColor: '#10b981',
            schedule: { at: new Date(triggerAtMs), allowWhileIdle: true },
            extra: { actionUrl: '/#/notifications', type: 'community' }
          }]
        });
        scheduledNatively = true;
      } catch (e) {
        console.warn('Capacitor closed-app test notification failed:', e);
      }
    }

    // 2. Also schedule delayed server push over the live closed-app SSE stream
    try {
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
      if (idToken) {
        void apiFetch('/api/push/test', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            title: '✨ Instant Background Stream Verified',
            body: 'Your closed-app instant notification link delivered this alert live from the server.',
            type: 'noortalk',
            actionUrl: '/#/notifications',
            delayMs: clampedSec * 1000,
          }),
        }).catch(() => {});
      }
    } catch {}

    // 3. Service Worker delayed alert fallback for Web / PWA
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.ready;
        reg?.active?.postMessage({
          type: 'TEST_CUSTOM_ALARM',
          delayMs: clampedSec * 1000,
          title,
          body,
          actionUrl: '/#/notifications',
          tag: `closed-app-test-${triggerAtMs}`,
        });
      } catch {}
    }

    return true;
  }

  async triggerTestClosedAppAthan(delaySeconds: number = 4, prayerName: string = 'Asr') {
    const selectedAdhan = this.resolveSelectedAdhan();
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    // Request permission if not already granted
    const isGranted = await this.requestPermission();
    if (!isGranted) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('sanctuary_notification_notice', {
          detail: { message: 'Please allow notification permissions in device settings to receive Athan calls when closed.' }
        }));
      }
      return false;
    }

    // Dispatch test to Service Worker
    if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.ready;
        if (registration && registration.active) {
          registration.active.postMessage({
            type: 'TEST_PRAYER_ALARM',
            delayMs: delaySeconds * 1000,
            prayerName,
            prayerTime: timeStr,
            adhanVoice: selectedAdhan.voice,
            adhanUrl: selectedAdhan.audioUrl,
            adhanId: selectedAdhan.id
          });
        }
      } catch (err) {
        console.warn("SW test trigger error:", err);
      }
    }

    // Web/tab-background fallback so Adhan audio still plays even if OS notification sound is silent
    if (!Capacitor.isNativePlatform() && typeof window !== 'undefined') {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('trigger_test_adhan', {
          detail: {
            prayerName,
            prayerTime: timeStr,
            adhanId: selectedAdhan.id
          }
        }));
      }, delaySeconds * 1000);
    }

    // If native Capacitor (use AlarmManager foreground Adhan service + v2 notification channel)
    if (Capacitor.isNativePlatform()) {
      const scheduleTime = new Date(Date.now() + delaySeconds * 1000);
      const actionUrl = `/?athan=${encodeURIComponent(prayerName)}&time=${encodeURIComponent(timeStr)}&autoplay=true#/adhan`;
      const handled = this.scheduleAndroidAlarmManager('prayer-test-', [{
        id: 9999,
        title: `🕌 Time for ${prayerName} (${timeStr})`,
        body: `The sacred call to prayer has begun (${selectedAdhan.voice}). Come to prayer, come to success.`,
        channelId: 'prayer_v4',
        schedule: { at: scheduleTime },
        extra: {
          actionUrl,
          prayerName,
          prayerTime: timeStr,
          isExactPrayerAdhan: true,
          adhanUrl: selectedAdhan.audioUrl
        }
      }]);
      if (!handled) {
        try {
          await LocalNotifications.schedule({
            notifications: [{
              id: 9999,
              title: `🕌 Time for ${prayerName} (${timeStr})`,
              body: `The sacred call to prayer has begun (${selectedAdhan.voice}). Come to prayer, come to success.`,
              channelId: 'prayer_v4',
              smallIcon: 'ic_stat_sanctuary',
              iconColor: '#10b981',
              schedule: { at: scheduleTime, allowWhileIdle: true },
              extra: {
                actionUrl,
                prayerName,
                prayerTime: timeStr,
                isExactPrayerAdhan: true,
                adhanUrl: selectedAdhan.audioUrl
              }
            }]
          });
        } catch (e) {
          console.warn("Native test schedule failed:", e);
        }
      }
    }
  }

  static getInstance() {
    if (!NotificationService.instance) {
      NotificationService.instance = new NotificationService();
    }
    return NotificationService.instance;
  }

  private loadFromStorage() {
    const scopedUid = this.activeNotifUid || auth.currentUser?.uid;
    const saved = getUserScopedItem('app_notifications', scopedUid);
    if (saved !== null) {
      try {
        this.notifications = JSON.parse(saved).map((n: any) => ({
          ...n,
          timestamp: new Date(n.timestamp)
        }));
        return;
      } catch (e) {
        console.warn('Failed to parse saved notifications, resetting.', e);
      }
    }

    const now = Date.now();
    this.notifications = [
      {
        id: 'seed_sys_premium_1',
        title: 'Sanctuary Pass Reminder',
        body: 'Stay unlocked for uninterrupted Quran recitations, Aliyah AI, and Khatam lessons. View 30-Day ($3) or 365-Day VIP ($21) plans.',
        type: 'system',
        timestamp: new Date(now - 12 * 60 * 1000),
        read: false,
        actionUrl: '/premium'
      },
      {
        id: 'seed_comm_1',
        title: 'New Reflection on NoorTalk',
        body: 'Amina K. shared a reflection on Surah Al-Kahf and Friday Sunnah reminders. Tap to join the discussion.',
        type: 'community',
        timestamp: new Date(now - 48 * 60 * 1000),
        read: false,
        actionUrl: '/feed'
      },
      {
        id: 'seed_prayer_1',
        title: 'Daily Prayer Schedule Active',
        body: 'Your local prayer windows and Adhan alerts are calibrated for today.',
        type: 'prayer',
        timestamp: new Date(now - 3 * 60 * 60 * 1000),
        read: false,
        actionUrl: '/prayers'
      },
      {
        id: 'seed_comm_2',
        title: 'Ummah Circle · Khatam Study Group',
        body: 'Weekly Juz completion check-in starts tonight after Maghrib. Share your progress with the community.',
        type: 'khatam',
        timestamp: new Date(now - 19 * 60 * 60 * 1000),
        read: true,
        actionUrl: '/khatam'
      },
      {
        id: 'seed_sys_2',
        title: 'Hajj & Umrah Pilgrim Navigator Updated',
        body: 'Explore nearby restaurants, hotels, parks, pharmacies, and sacred landmarks directly on the interactive map.',
        type: 'system',
        timestamp: new Date(now - 28 * 60 * 60 * 1000),
        read: true,
        actionUrl: '/resources?resId=hajj_umrah'
      },
      {
        id: 'seed_hadith_1',
        title: 'Daily Hadith Reflection',
        body: '"Whoever relieves a believer\'s distress of the distressful aspects of this world, Allah will rescue him from a difficulty of the difficulties of the Hereafter."',
        type: 'hadith',
        timestamp: new Date(now - 46 * 60 * 60 * 1000),
        read: true,
        actionUrl: '/resources?resId=hadith'
      }
    ];
    this.saveToStorage();
  }

  private saveToStorage() {
    setUserScopedItem(
      'app_notifications',
      JSON.stringify(this.notifications),
      this.activeNotifUid || auth.currentUser?.uid
    );
  }

  private setupCapacitorListeners() {
    if (Capacitor.isNativePlatform()) {
      try {
        LocalNotifications.addListener('localNotificationReceived', (notification) => {
          const extra = notification.extra || {};
          const title = notification.title || '🕌 Habibi Sanctuary';
          const body = notification.body || '';
          const type: AppNotification['type'] = extra.type || 'prayer';
          const actionUrl = extra.actionUrl || '/#/notifications';

          // Record native triggered notification in local inbox without re-scheduling
          const entry: AppNotification = {
            id: `nat-${notification.id}-${Date.now()}`,
            title,
            body,
            type,
            timestamp: new Date(),
            read: false,
            actionUrl
          };
          this.notifications.unshift(entry);
          this.notifications = this.notifications.slice(0, 50);
          this.saveToStorage();
          window.dispatchEvent(new CustomEvent('notification_received', { detail: entry }));

          if (extra.isExactPrayerAdhan && extra.prayerName) {
            window.dispatchEvent(new CustomEvent('trigger_test_adhan', {
              detail: {
                prayerName: extra.prayerName,
                prayerTime: extra.prayerTime || '',
                adhanId: localStorage.getItem('preferred-adhan-id') || 'makkah'
              }
            }));
          } else if (extra.type === 'tahajjud') {
            window.dispatchEvent(new CustomEvent('trigger_tahajjud_alarm', {
              detail: {
                timeStr: extra.prayerTime || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                label: 'Last 1/3 of the Night Vigil',
                message: body || 'The gates of divine mercy are open. Answer the call to Qiyam.'
              }
            }));
          }
        });

        LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
          const actionId = event.actionId;
          const extra = event.notification.extra || {};
          const actionUrl = extra.actionUrl;
          const prayerName = extra.prayerName || 'Prayer';

          if (actionId === 'open_qibla') {
            window.dispatchEvent(new CustomEvent('sanctuary_notification_click', { detail: { actionUrl: '/qibla', type: 'prayer' } }));
            return;
          }
          if (actionId === 'open_prayers') {
            window.dispatchEvent(new CustomEvent('sanctuary_notification_click', { detail: { actionUrl: '/prayers', type: 'prayers', prayerName } }));
            return;
          }
          if (actionId === 'open_tahajjud') {
            window.dispatchEvent(new CustomEvent('sanctuary_notification_click', { detail: { actionUrl: '/resources?resId=adhkar&category=sleep', type: 'tahajjud' } }));
            return;
          }
          if (actionId === 'listen_adhkar') {
            const baseUrl = actionUrl || '/#/resources?resId=adhkar&category=morning';
            const withAuto = baseUrl.includes('autoplay=') ? baseUrl : `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}autoplay=true`;
            window.dispatchEvent(new CustomEvent('sanctuary_notification_click', { detail: { actionUrl: withAuto, type: 'adhkar', autoplay: true } }));
            return;
          }
          if (actionId === 'open_duas') {
            window.dispatchEvent(new CustomEvent('sanctuary_notification_click', { detail: { actionUrl: '/resources?resId=adhkar', type: 'adhkar' } }));
            return;
          }
          if (actionId === 'watch_khatam') {
            const khatamUrl = extra.videoId ? `/khatam?video=${encodeURIComponent(extra.videoId)}` : (actionUrl || '/khatam');
            window.dispatchEvent(new CustomEvent('sanctuary_notification_click', { detail: { actionUrl: khatamUrl, type: 'khatam', videoId: extra.videoId } }));
            return;
          }
          if (actionId === 'open_khatam') {
            window.dispatchEvent(new CustomEvent('sanctuary_notification_click', { detail: { actionUrl: '/khatam', type: 'khatam' } }));
            return;
          }
          if (actionId === 'open_premium') {
            window.dispatchEvent(new CustomEvent('sanctuary_notification_click', { detail: { actionUrl: '/premium', type: 'premium' } }));
            return;
          }
          if (actionId === 'open_noortalk') {
            const feedUrl = extra.postId ? `/feed?post=${encodeURIComponent(extra.postId)}` : (actionUrl || '/feed');
            window.dispatchEvent(new CustomEvent('sanctuary_notification_click', { detail: { actionUrl: feedUrl, type: 'feed', postId: extra.postId } }));
            return;
          }
          if (actionId === 'open_followers') {
            window.dispatchEvent(new CustomEvent('sanctuary_notification_click', { detail: { actionUrl: '/feed?tab=followers', type: 'feed' } }));
            return;
          }
          if (actionId === 'mark_prayed') {
            window.dispatchEvent(new CustomEvent('sanctuary_notification_click', { detail: { actionUrl: `/?claimed_prayer=${encodeURIComponent(prayerName)}&hasanat=50#/prayers`, prayerName } }));
            return;
          }
          if (actionId === 'listen_athan') {
            window.dispatchEvent(new CustomEvent('trigger_test_adhan', {
              detail: {
                prayerName,
                prayerTime: extra.prayerTime || '',
                adhanId: localStorage.getItem('preferred-adhan-id') || 'makkah'
              }
            }));
            return;
          }

          window.dispatchEvent(new CustomEvent('sanctuary_notification_click', {
            detail: {
              actionUrl,
              type: extra.type,
              title: event.notification.title,
              body: event.notification.body,
              prayerName: extra.prayerName,
              prayerTime: extra.prayerTime,
              postId: extra.postId,
              videoId: extra.videoId,
              productId: extra.productId,
            }
          }));
        });
      } catch (e) {
        console.warn("Failed to register Capacitor LocalNotifications listeners", e);
      }
    }
  }

  async requestPermission(): Promise<boolean> {
    if (Capacitor.isNativePlatform()) {
      try {
        const permResult = await LocalNotifications.requestPermissions();
        if (permResult.display === 'granted') {
          await this.initChannels();
          void this.syncAndroidBackgroundPush(auth.currentUser, true);
          void this.syncPrayerProfileToServer();
          void this.resyncNativeSchedules();
          return true;
        }
        return false;
      } catch (e) {
        console.warn("Capacitor requestPermissions failed, falling back...", e);
      }
    }

    if (!('Notification' in window)) return false;
    
    // Some mobile browsers benefit from serviceWorker registration before permission (non-blocking timeout)
    if ('serviceWorker' in navigator) {
      try {
        await Promise.race([
          navigator.serviceWorker.ready,
          new Promise((resolve) => setTimeout(resolve, 1500))
        ]);
      } catch {}
    }

    let permission: NotificationPermission = 'default';
    try {
      permission = await Notification.requestPermission();
    } catch (e) {
      console.warn('Browser Notification.requestPermission unavailable in this context:', e);
      return false;
    }
    
    if (permission === 'granted') {
      try {
        await this.ensurePushSubscription(auth.currentUser?.uid);
      } catch {}
      void this.syncPrayerProfileToServer(auth.currentUser?.uid);
      void this.registerBackgroundSync();
      void this.resyncNativeSchedules();
    }

    // OneSignal subscription request if appId is configured
    const appId = import.meta.env.VITE_ONESIGNAL_APP_ID;
    if (appId && permission === 'granted') {
      try {
        if (OneSignal.Notifications?.requestPermission) {
          await OneSignal.Notifications.requestPermission();
          console.log("OneSignal push permission request processed.");
        } else if ((OneSignal as any).registerForPushNotifications) {
          await (OneSignal as any).registerForPushNotifications();
        }
      } catch (e) {
        console.warn("OneSignal permission request failed gracefully:", e);
      }
    }
    
    return permission === 'granted';
  }

  private getLastSystemAlertAt(): number {
    try {
      const raw = localStorage.getItem(NotificationService.LAST_ALERT_STORAGE_KEY);
      const parsed = raw ? Number(raw) : 0;
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      return 0;
    }
  }

  private setLastSystemAlertAt(ts: number): void {
    try {
      localStorage.setItem(NotificationService.LAST_ALERT_STORAGE_KEY, String(ts));
    } catch {}
  }

  private loadPacedQueue(): Array<{
    title: string;
    body: string;
    type: AppNotification['type'];
    actionUrl?: string;
    meta?: Partial<Pick<AppNotification, 'firestoreDocId' | 'postId' | 'videoId' | 'productId' | 'resId' | 'prayerName' | 'prayerTime' | 'imageUrl'>>;
    queuedAt: number;
  }> {
    try {
      const raw = localStorage.getItem(NotificationService.PACED_QUEUE_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private savePacedQueue(queue: Array<any>): void {
    try {
      localStorage.setItem(
        NotificationService.PACED_QUEUE_STORAGE_KEY,
        JSON.stringify(queue.slice(0, NotificationService.MAX_PACED_QUEUE))
      );
    } catch {}
  }

  private schedulePacedDrain(delayMs: number): void {
    if (typeof window === 'undefined') return;
    if (this.pacedDrainTimer) {
      clearTimeout(this.pacedDrainTimer);
      this.pacedDrainTimer = null;
    }
    const safeDelay = Math.max(1000, delayMs);
    this.pacedDrainTimer = setTimeout(() => {
      this.pacedDrainTimer = null;
      void this.drainPacedNotificationQueue();
    }, safeDelay);
  }

  private async drainPacedNotificationQueue(): Promise<void> {
    if (this.drainingPacedQueue || typeof window === 'undefined') return;
    const queue = this.loadPacedQueue();
    if (queue.length === 0) return;

    const now = Date.now();
    const lastAt = this.getLastSystemAlertAt();
    const elapsed = now - lastAt;
    if (lastAt > 0 && elapsed < NotificationService.NOTIFICATION_PACE_MS) {
      this.schedulePacedDrain(NotificationService.NOTIFICATION_PACE_MS - elapsed + 250);
      return;
    }

    this.drainingPacedQueue = true;
    try {
      const next = queue.shift();
      this.savePacedQueue(queue);
      if (next) {
        await this.deliverNotificationNow(next.title, next.body, next.type, next.actionUrl, next.meta);
      }
      if (queue.length > 0) {
        this.schedulePacedDrain(NotificationService.NOTIFICATION_PACE_MS + 250);
      }
    } finally {
      this.drainingPacedQueue = false;
    }
  }

  async notify(
    title: string,
    body: string,
    type: AppNotification['type'],
    actionUrl?: string,
    meta?: Partial<Pick<AppNotification, 'firestoreDocId' | 'postId' | 'videoId' | 'productId' | 'resId' | 'prayerName' | 'prayerTime' | 'imageUrl'>>,
    options?: { immediate?: boolean }
  ) {
    const now = Date.now();
    const lastAt = this.getLastSystemAlertAt();
    const isImmediateType =
      type === 'prayer' ||
      type === 'prayers' ||
      type === 'community' ||
      type === 'feed' ||
      type === 'market' ||
      type === 'khatam' ||
      type === 'video' ||
      type === 'premium' ||
      type === 'tahajjud' ||
      type === 'ramadan' ||
      type === 'adhkar' ||
      type === 'islamicdays' ||
      type === 'whitedays';
    const shouldBypassPace = Boolean(options?.immediate) || isImmediateType;

    if (!shouldBypassPace && lastAt > 0 && now - lastAt < NotificationService.NOTIFICATION_PACE_MS) {
      // Short burst guard only so notifications arrive immediately like a normal app
      const queue = this.loadPacedQueue();
      const dedupKey = `${type}|${title}|${actionUrl || ''}|${meta?.firestoreDocId || meta?.videoId || meta?.postId || ''}`;
      const alreadyQueued = queue.some(
        (q) =>
          `${q.type}|${q.title}|${q.actionUrl || ''}|${q.meta?.firestoreDocId || q.meta?.videoId || q.meta?.postId || ''}` ===
          dedupKey
      );
      if (!alreadyQueued) {
        queue.push({ title, body, type, actionUrl, meta, queuedAt: now });
        this.savePacedQueue(queue);
      }
      const remainingMs = NotificationService.NOTIFICATION_PACE_MS - (now - lastAt) + 250;
      this.schedulePacedDrain(remainingMs);
      return;
    }

    await this.deliverNotificationNow(title, body, type, actionUrl, meta);
  }

  private async deliverNotificationNow(
    title: string,
    body: string,
    type: AppNotification['type'],
    actionUrl?: string,
    meta?: Partial<Pick<AppNotification, 'firestoreDocId' | 'postId' | 'videoId' | 'productId' | 'resId' | 'prayerName' | 'prayerTime' | 'imageUrl'>>
  ): Promise<boolean> {
    const id = Math.random().toString(36).substring(7);
    const notification: AppNotification = {
      id,
      title,
      body,
      type,
      timestamp: new Date(),
      read: false,
      actionUrl,
      ...meta
    };

    // Add to in-app list
    this.notifications.unshift(notification);
    this.notifications = this.notifications.slice(0, 50); // Keep last 50
    this.saveToStorage();

    // Play Sound if enabled
    const savedReminders = localStorage.getItem('prayer-reminders');
    const reminders = savedReminders ? JSON.parse(savedReminders) : { Adhan: true };
    let adhkarSoundEnabled = true;
    try {
      const savedAdhkar = localStorage.getItem('adhkar-reminder-settings');
      if (savedAdhkar) {
        const parsed = JSON.parse(savedAdhkar);
        if (parsed.sound === false) adhkarSoundEnabled = false;
      }
    } catch {}

    const shouldPlaySound =
      type === 'adhkar'
        ? adhkarSoundEnabled
        : (reminders.Adhan !== false ||
          type === 'community' ||
          type === 'feed' ||
          type === 'premium' ||
          type === 'ramadan' ||
          type === 'tahajjud' ||
          type === 'system' ||
          type === 'khatam' ||
          type === 'video');

    const notifNumericId = Math.floor(10000 + Math.random() * 900000);
    const resolvedChannelId =
      type === 'khatam' || type === 'video'
        ? 'khatam_v4'
        : type === 'premium'
        ? 'premium_v4'
        : type === 'feed'
        ? 'noortalk_v4'
        : type === 'market'
        ? 'market_v4'
        : type === 'ramadan'
        ? 'ramadan_v4'
        : type === 'tahajjud'
        ? 'tahajjud_v4'
        : type === 'whitedays'
        ? 'whitedays_v4'
        : type === 'islamicdays'
        ? 'islamicdays_v4'
        : type === 'community'
        ? 'community_v4'
        : type === 'hadith' || type === 'adhkar'
        ? 'adhkar_v4'
        : type === 'system'
        ? 'system_v4'
        : 'prayer_v4';

    // Native Capacitor & Android APK delivery
    let deliveredViaNative = false;
    let deliveredViaWeb = false;
    if (Capacitor.isNativePlatform()) {
      // On Android native, dispatch through SanctuaryAlarmReceiver first so every
      // notification includes VISIBILITY_PUBLIC, explicit publicVersion, and brief screen wake.
      if (NativeAudioBridge.isAndroidNative()) {
        deliveredViaNative = NativeAudioBridge.showImmediateNotificationNative(
          title,
          body,
          resolvedChannelId,
          actionUrl || '/#/notifications',
          notifNumericId
        );
      }

      if (!deliveredViaNative) {
        try {
          const perms = await LocalNotifications.checkPermissions();
          if (perms.display === 'granted') {
            await LocalNotifications.schedule({
              notifications: [
                {
                  title,
                  body,
                  id: notifNumericId,
                  channelId: resolvedChannelId,
                  smallIcon: 'ic_stat_sanctuary',
                  iconColor: '#10b981',
                  autoCancel: true,
                  ...(type === 'khatam' || type === 'video'
                    ? { actionTypeId: 'SANCTUARY_KHATAM_ACTIONS' }
                    : type === 'premium'
                    ? { actionTypeId: 'SANCTUARY_PREMIUM_ACTIONS' }
                    : type === 'feed'
                    ? { actionTypeId: 'SANCTUARY_NOORTALK_ACTIONS' }
                    : {}),
                  extra: {
                    actionUrl: actionUrl || '/#/notifications',
                    type,
                    postId: meta?.postId,
                    videoId: meta?.videoId,
                    productId: meta?.productId,
                    prayerName: meta?.prayerName,
                    prayerTime: meta?.prayerTime,
                  }
                }
              ]
            });
            deliveredViaNative = true;
          }
        } catch (e) {
          console.warn("Capacitor local notification schedule failed:", e);
        }
      }
    }

    if (shouldPlaySound) {
      // Avoid double audio blast when Android OS notification channel sound already plays
      if (!deliveredViaNative) {
        this.playNotificationSound();
      }
      this.vibrate();
    }

    // Trigger System Lock-Screen / Heads-Up Notification on Web / PWA
    if (!deliveredViaNative && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      const iconUrl = '/habibi-logo.png';
      const notificationOptions: any = {
        body,
        icon: iconUrl,
        badge: iconUrl,
        ...(meta?.imageUrl ? { image: meta.imageUrl } : {}),
        tag: `${type}-${meta?.videoId || id}`,
        vibrate: [500, 110, 500, 110, 450, 110, 200, 110],
        requireInteraction: true,
        renotify: true,
        silent: false,
        data: {
          actionUrl: actionUrl || '/#/notifications',
          type,
          title,
          body,
          postId: meta?.postId,
          videoId: meta?.videoId,
          productId: meta?.productId,
          notificationId: id
        },
        dir: 'auto'
      };

      const dispatchClickNavigation = () => {
        this.markAsRead(id);
        window.dispatchEvent(new CustomEvent('sanctuary_notification_click', { detail: notification }));
      };

      const showWindowFallbackNotification = () => {
        try {
          const n = new Notification(title, notificationOptions);
          n.onclick = (e) => {
            e.preventDefault();
            window.focus();
            n.close();
            dispatchClickNavigation();
          };
        } catch {}
      };

      try {
        if ('serviceWorker' in navigator) {
          Promise.race([
            navigator.serviceWorker.ready,
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('SW ready timeout')), 1200))
          ])
            .then((registration) => registration.showNotification(title, notificationOptions))
            .catch(() => {
              showWindowFallbackNotification();
            });
        } else {
          showWindowFallbackNotification();
        }
        deliveredViaWeb = true;
      } catch (e) {
        console.error("Notification trigger failed", e);
        showWindowFallbackNotification();
      }
    }

    if (deliveredViaNative || deliveredViaWeb) {
      this.setLastSystemAlertAt(Date.now());
    }

    // Custom Event for UI update
    window.dispatchEvent(new CustomEvent('notification_received', { detail: notification }));
    return deliveredViaNative || deliveredViaWeb;
  }

  private playNotificationSound() {
    // Offline-safe & APK-safe loud chime (avoid double-ringing native + WebAudio together)
    try {
      const bridge = NativeAudioBridge.getAndroidBridge();
      if (bridge && typeof bridge.playNotificationSound === 'function') {
        bridge.playNotificationSound();
        return;
      }
      NativeAudioBridge.playNotificationChime(0.95);
    } catch {}
  }

  async sendDirectPushNotification(userId: string, title: string, body: string, actionUrl?: string) {
    // Send standard in-app heads-up and persistent notification
    await this.notify(title, body, 'system', actionUrl);
    console.log(`[NotificationService] Direct push alert sent to user ${userId}:`, title);
  }

  private vibrate() {
    if ('vibrate' in navigator) {
      navigator.vibrate([240, 100, 240]); // Crisp WhatsApp-style double pulse
    }
  }

  private async sendServerUserPush(
    recipientIds: string[],
    payload: {
      title: string;
      body: string;
      type: string;
      actionUrl: string;
      postId?: string;
      videoId?: string;
      tag?: string;
    }
  ) {
    try {
      const fbUser = auth.currentUser;
      if (!fbUser || !Array.isArray(recipientIds) || recipientIds.length === 0) return;
      const uniqueIds = Array.from(new Set(recipientIds.filter((id) => id && id !== fbUser.uid)));
      if (uniqueIds.length === 0) return;

      const token = await fbUser.getIdToken();
      if (!token) return;

      const normalizedUrl = payload.actionUrl.startsWith('/#/')
        ? payload.actionUrl
        : payload.actionUrl.startsWith('/')
        ? `/#${payload.actionUrl}`
        : '/#/feed';

      for (let i = 0; i < uniqueIds.length; i += 100) {
        const chunk = uniqueIds.slice(i, i + 100);
        await apiFetch('/api/push/notify-users', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            recipientIds: chunk,
            title: payload.title,
            body: payload.body,
            type: payload.type,
            actionUrl: normalizedUrl,
            ...(payload.postId ? { postId: payload.postId } : {}),
            ...(payload.videoId ? { videoId: payload.videoId } : {}),
            ...(payload.tag ? { tag: payload.tag } : {}),
          }),
        }).catch(() => {});
      }
    } catch {}
  }

  async dispatchFollowNotification(params: {
    recipientId: string;
    followerId: string;
    followerName: string;
    isMutual?: boolean;
  }) {
    const { recipientId, followerId, followerName, isMutual } = params;
    if (!recipientId || !followerId || recipientId === followerId) return;

    const cleanName = (followerName || 'A community member').trim();
    const notifType = isMutual ? 'feed_follow_back' : 'feed_follow';
    const title = isMutual ? '🤝 Mutual Follow on NoorTalk' : '🌟 New Follower on NoorTalk';
    const body = isMutual
      ? `${cleanName} followed you back! You now follow each other and receive updates on new reflections.`
      : `${cleanName} started following your reflections on NoorTalk. Tap to follow back!`;
    const actionUrl = '/feed?tab=followers';
    const pushTag = `${notifType}-${followerId}-${recipientId}`;

    try {
      await addDoc(collection(db, 'notifications'), {
        type: notifType,
        recipientId,
        senderId: followerId,
        senderName: cleanName,
        title,
        body,
        pushTag,
        createdAt: serverTimestamp(),
        read: false,
        actionUrl,
      }).catch(() => {});

      void this.sendServerUserPush([recipientId], {
        title,
        body,
        type: notifType,
        actionUrl: '/#/feed?tab=followers',
        tag: pushTag,
      });
    } catch (e) {
      console.warn('[NotificationService] Failed to dispatch follow notification:', e);
    }
  }

  async dispatchChatRequestNotification(params: {
    recipientId: string;
    senderId: string;
    senderName: string;
    requestId?: string;
  }) {
    const { recipientId, senderId, senderName, requestId } = params;
    if (!recipientId || !senderId || recipientId === senderId) return;

    const cleanName = (senderName || 'A Sanctuary member').trim();
    const title = 'New Chat Request';
    const body = `${cleanName} sent you a new chat request. Tap to accept or decline.`;
    const actionUrl = '/chat?tab=requests';
    const pushTag = requestId ? `chat-req-${requestId}` : `chat-req-${senderId}-${recipientId}`;

    try {
      await addDoc(collection(db, 'notifications'), {
        type: 'chat_request',
        recipientId,
        senderId,
        senderName: cleanName,
        title,
        body,
        pushTag,
        createdAt: serverTimestamp(),
        read: false,
        actionUrl,
      }).catch(() => {});

      void this.sendServerUserPush([recipientId], {
        title,
        body,
        type: 'chat_request',
        actionUrl: '/#/chat?tab=requests',
        tag: pushTag,
      });
    } catch (e) {
      console.warn('[NotificationService] Failed to dispatch chat request notification:', e);
    }
  }

  async dispatchChatRequestAcceptedNotification(params: {
    recipientId: string;
    accepterId: string;
    accepterName: string;
    roomId?: string;
  }) {
    const { recipientId, accepterId, accepterName, roomId } = params;
    if (!recipientId || !accepterId || recipientId === accepterId) return;

    const cleanName = (accepterName || 'A Sanctuary member').trim();
    const title = 'Chat Request Accepted';
    const body = `${cleanName} accepted your chat request. Start messaging now in Habibi Chat.`;
    const actionUrl = '/chat';
    const pushTag = roomId ? `chat-acc-${roomId}` : `chat-acc-${accepterId}-${recipientId}`;

    try {
      await addDoc(collection(db, 'notifications'), {
        type: 'chat_request_accepted',
        recipientId,
        senderId: accepterId,
        senderName: cleanName,
        title,
        body,
        pushTag,
        createdAt: serverTimestamp(),
        read: false,
        actionUrl,
      }).catch(() => {});

      void this.sendServerUserPush([recipientId], {
        title,
        body,
        type: 'chat_request_accepted',
        actionUrl: '/#/chat',
        tag: pushTag,
      });
    } catch (e) {
      console.warn('[NotificationService] Failed to dispatch chat request accepted notification:', e);
    }
  }

  private lastAndroidPushSync: { uid: string; at: number } | null = null;
  private lastAndroidPushSyncStatus: string = 'idle';
  private lastAndroidPushSyncError: string = '';

  private getOrCreateAndroidDeviceId(): string {
    const key = 'sanctuary_android_device_id';
    try {
      const existing = localStorage.getItem(key);
      if (existing && existing.length >= 8) return existing;
      const bytes = new Uint8Array(12);
      if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        crypto.getRandomValues(bytes);
      } else {
        for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
      }
      const id = `and_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
      localStorage.setItem(key, id);
      return id;
    } catch {
      return `and_${Date.now()}`;
    }
  }

  async syncAndroidBackgroundPush(fbUser?: any, force = false): Promise<boolean> {
    if (!NativeAudioBridge.isAndroidNative()) return false;
    const user = fbUser || auth.currentUser;
    if (!user?.uid || typeof user.getIdToken !== 'function') {
      this.lastAndroidPushSyncStatus = 'signed_out';
      this.lastAndroidPushSyncError = 'Sign in to enable live background push notifications.';
      return false;
    }

    const now = Date.now();
    if (
      !force &&
      this.lastAndroidPushSync &&
      this.lastAndroidPushSync.uid === user.uid &&
      now - this.lastAndroidPushSync.at < 20 * 60 * 1000
    ) {
      return true;
    }

    try {
      const idToken = await user.getIdToken();
      if (!idToken) return false;
      const deviceId = this.getOrCreateAndroidDeviceId();
      const res = await apiFetch('/api/push/register-android-device', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          deviceId,
          ...this.getCurrentPrayerPushProfile(),
        }),
      });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (res.redirected || contentType.includes('text/html')) {
        this.lastAndroidPushSyncStatus = 'redirect_blocked';
        this.lastAndroidPushSyncError =
          'Remote push server URL redirected to a login wall (AI Studio preview URLs block external APKs). Local prayer, Adhkar, and inactivity alarms still work on-device.';
        console.warn('[NotificationService] Android push registration blocked by auth redirect:', res.url);
        return false;
      }
      if (!res.ok) {
        this.lastAndroidPushSyncStatus = res.status === 401 ? 'unauthorized' : 'http_error';
        this.lastAndroidPushSyncError = `Push registration failed (HTTP ${res.status}).`;
        return false;
      }
      const data = await res.json();
      if (!data?.deviceToken) {
        this.lastAndroidPushSyncStatus = 'invalid_response';
        this.lastAndroidPushSyncError = 'Push registration returned no device token.';
        return false;
      }

      const resolvedBase = (getApiBaseUrl() || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/+$/, '');
      if (!resolvedBase.startsWith('https://') && !resolvedBase.startsWith('http://10.0.2.2') && !resolvedBase.startsWith('http://127.0.0.1') && !resolvedBase.startsWith('http://localhost')) {
        this.lastAndroidPushSyncStatus = 'invalid_backend';
        this.lastAndroidPushSyncError = 'Push backend must use HTTPS.';
        return false;
      }
      const ok = NativeAudioBridge.registerBackgroundPushSync(
        resolvedBase,
        String(data.deviceToken),
        Number(data.latestSeq) || 0
      );
      if (ok) {
        this.lastAndroidPushSync = { uid: user.uid, at: now };
        this.lastAndroidPushSyncStatus = 'ok';
        this.lastAndroidPushSyncError = '';
      }
      return ok;
    } catch (err: any) {
      this.lastAndroidPushSyncStatus = 'network_error';
      this.lastAndroidPushSyncError = err?.message || 'Could not reach remote push server.';
      return false;
    }
  }

  async unregisterAndroidBackgroundPush(): Promise<void> {
    this.lastAndroidPushSync = null;
    NativeAudioBridge.clearBackgroundPushSync();
    try {
      const user = auth.currentUser;
      if (!user || typeof user.getIdToken !== 'function') return;
      const idToken = await user.getIdToken();
      if (!idToken) return;
      const deviceId = localStorage.getItem('sanctuary_android_device_id') || '';
      await apiFetch('/api/push/unregister-android-device', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ deviceId }),
      }).catch(() => {});
    } catch {}
  }

  async dispatchChatMessageNotification(params: {
    recipientIds: string[];
    senderId: string;
    senderName: string;
    text: string;
    roomId: string;
    roomName?: string;
    isGroup?: boolean;
    tag?: string;
    actionUrl?: string;
  }) {
    try {
      const { recipientIds, senderId, senderName, text, roomId, roomName, isGroup, tag, actionUrl } = params;
      if (!Array.isArray(recipientIds) || recipientIds.length === 0) return;
      const targets = Array.from(new Set(recipientIds.filter((id) => id && id !== senderId)));
      if (targets.length === 0) return;
      const safeSender = (senderName || 'A Sanctuary member').trim().slice(0, 60);
      const snippet = (text || 'Sent you a message').trim().replace(/\s+/g, ' ').slice(0, 140);
      const title = isGroup && roomName ? `💬 ${roomName.slice(0, 60)}` : `💬 ${safeSender}`;
      const body = isGroup ? `${safeSender}: ${snippet}` : snippet;
      void this.sendServerUserPush(targets, {
        title,
        body,
        type: 'chat_message',
        actionUrl: actionUrl || `/#/chat?room=${encodeURIComponent(roomId)}`,
        tag: tag || `chat-msg-${roomId}-${Date.now()}`,
      });
    } catch {}
  }

  async dispatchPostLikeNotification(params: {
    postCreatorId: string;
    likerId: string;
    likerName: string;
    postId: string;
    snippet?: string;
  }) {
    const { postCreatorId, likerId, likerName, postId, snippet } = params;
    if (!postCreatorId || !likerId || postCreatorId === likerId || !postId) return;

    const cleanName = (likerName || 'A community member').trim();
    const preview = (snippet || 'reflection').slice(0, 50);
    const title = '❤️ New like on your reflection';
    const body = `${cleanName} liked your reflection "${preview}..."`;
    const actionUrl = `/feed?post=${encodeURIComponent(postId)}#post-${postId}`;
    const pushTag = `post-like-${postId}-${likerId}`;

    try {
      await addDoc(collection(db, 'notifications'), {
        type: 'post_like',
        recipientId: postCreatorId,
        senderId: likerId,
        senderName: cleanName,
        title,
        body,
        postId,
        pushTag,
        text: `liked your reflection "${preview}..."`,
        createdAt: serverTimestamp(),
        read: false,
        actionUrl,
      }).catch(() => {});

      void this.sendServerUserPush([postCreatorId], {
        title,
        body,
        type: 'post_like',
        actionUrl: `/#/feed?post=${encodeURIComponent(postId)}`,
        postId,
        tag: pushTag,
      });
    } catch (e) {
      console.warn('[NotificationService] Failed to dispatch post like notification:', e);
    }
  }

  /**
   * Send notification exclusively to the post creator when someone leaves a comment or reply.
   * Ensures the original poster is alerted rather than the commenter.
   */
  async sendCommentNotificationToPostCreator(params: {
    postCreatorId: string;
    commenterId: string;
    commenterName: string;
    commentText: string;
    postId: string;
    parentCommentId?: string | null;
  }) {
    const { postCreatorId, commenterId, commenterName, commentText, postId, parentCommentId } = params;
    // Strictly verify post creator exists and is not the commenter themselves
    if (!postCreatorId || postCreatorId === commenterId) return;

    const cleanSnippet = commentText.length > 85 ? `${commentText.substring(0, 85)}...` : commentText;
    const notifType = parentCommentId ? 'feed_reply' : 'feed_comment';
    const title = parentCommentId
      ? `💬 New reply in your reflection thread`
      : `💬 New comment on your reflection`;
    const body = `${commenterName || 'A community member'} commented: "${cleanSnippet}"`;
    const actionUrl = `/feed?post=${encodeURIComponent(postId)}&expand=true#post-${postId}`;
    const pushTag = `${notifType}-${postId}-${commenterId}-${Date.now()}`;

    try {
      await addDoc(collection(db, 'notifications'), {
        type: notifType,
        recipientId: postCreatorId,
        senderId: commenterId,
        senderName: commenterName || 'Community Member',
        title,
        body,
        postId,
        pushTag,
        parentCommentId: parentCommentId || null,
        text: commentText,
        createdAt: serverTimestamp(),
        read: false,
        actionUrl
      });
      void this.sendServerUserPush([postCreatorId], {
        title,
        body,
        type: notifType,
        actionUrl: `/#/feed?post=${encodeURIComponent(postId)}&expand=true`,
        postId,
        tag: pushTag,
      });
      console.log(`[NotificationService] Exclusive comment notification sent to post creator ${postCreatorId}`);
    } catch (e) {
      console.warn("[NotificationService] Failed to send comment notification to post creator:", e);
    }
  }

  /**
   * Broadcast notifications of a new post to all followers of the creator across both user_follows and follows.
   * Sends both Firestore real-time inbox notifications and locked-screen server Web Push alerts.
   */
  async notifyFollowersOfNewPost(params: {
    authorId: string;
    authorName: string;
    postId: string;
    content: string;
    category?: string;
  }) {
    const { authorId, authorName, postId, content, category } = params;
    if (!authorId || !postId) return;

    const cleanSnippet = content.length > 90 ? `${content.substring(0, 90)}...` : content;
    const title = `✨ New NoorTalk reflection from ${authorName || 'Community Member'}`;
    const body = cleanSnippet || 'A new spiritual reflection has been shared.';
    const actionUrl = `/feed?post=${encodeURIComponent(postId)}#post-${postId}`;

    try {
      const [userFollowsSnap, followsSnap] = await Promise.allSettled([
        getDocs(query(collection(db, 'user_follows'), where('followingId', '==', authorId), limit(250))),
        getDocs(query(collection(db, 'follows'), where('followingId', '==', authorId), limit(250))),
      ]);

      const followerIdSet = new Set<string>();
      const collect = (res: PromiseSettledResult<any>) => {
        if (res.status !== 'fulfilled' || !res.value?.docs) return;
        res.value.docs.forEach((docSnap: any) => {
          const fid = docSnap.data()?.followerId;
          if (typeof fid === 'string' && fid.trim() && fid !== authorId) {
            followerIdSet.add(fid.trim());
          }
        });
      };
      collect(userFollowsSnap);
      collect(followsSnap);

      const followerIds = Array.from(followerIdSet);
      if (followerIds.length === 0) return;

      const pushTag = `feed-post-${postId}`;
      const notifyPromises = followerIds.map((followerId) =>
        addDoc(collection(db, 'notifications'), {
          type: 'feed_new_post',
          recipientId: followerId,
          senderId: authorId,
          senderName: authorName || 'Community Member',
          title,
          body,
          postId,
          pushTag,
          category: category || 'General',
          createdAt: serverTimestamp(),
          read: false,
          actionUrl
        })
      );

      await Promise.allSettled(notifyPromises);
      void this.sendServerUserPush(followerIds, {
        title,
        body,
        type: 'feed_new_post',
        actionUrl: `/#/feed?post=${encodeURIComponent(postId)}`,
        postId,
        tag: pushTag,
      });
      console.log(`[NotificationService] Notified ${followerIds.length} followers of new post ${postId}`);
    } catch (e) {
      console.warn("[NotificationService] Failed to notify followers of new post:", e);
    }
  }

  async notifyNewFeedPost(author: string, content: string, postId?: string) {
    const cleanSnippet = content.length > 80 ? `${content.substring(0, 80)}...` : content;
    await this.notify(
      `💬 New NoorTalk Story by ${author || 'Community Member'}`,
      cleanSnippet || 'A new reflection has been shared on the NoorTalk community feed.',
      'feed',
      postId ? `/feed?post=${encodeURIComponent(postId)}#post-${postId}` : '/feed',
      postId ? { postId } : undefined
    );
  }

  async notifyCommentReply(replierName: string, replyText: string, postId: string, parentCommentAuthor?: string, isPostOwner?: boolean) {
    const cleanSnippet = replyText.length > 90 ? `${replyText.substring(0, 90)}...` : replyText;
    const title = parentCommentAuthor 
      ? `💬 ${replierName} replied to ${parentCommentAuthor}'s thread`
      : (isPostOwner ? `💬 ${replierName} replied on your reflection` : `💬 New reply in discussion by ${replierName}`);
    
    const body = `"${cleanSnippet}" — Tap to view thread discussion`;
    const actionUrl = `/feed?post=${encodeURIComponent(postId)}&expand=true#post-${postId}`;

    await this.notify(title, body, 'feed', actionUrl, { postId });
    console.log(`[NotificationService] Comment thread reply notification triggered:`, { title, postId });
  }

  async notifyFollowersOfNewStory(params: {
    authorId: string;
    authorName: string;
    storyId: string;
    caption?: string;
  }) {
    const { authorId, authorName, storyId, caption } = params;
    if (!authorId || !storyId) return;

    try {
      const followerIdSet = new Set<string>();
      const [followsSnap, userFollowsSnap] = await Promise.all([
        getDocs(query(collection(db, 'follows'), where('followingId', '==', authorId))).catch(() => null),
        getDocs(query(collection(db, 'user_follows'), where('followingId', '==', authorId))).catch(() => null),
      ]);
      for (const snap of [followsSnap, userFollowsSnap]) {
        if (!snap) continue;
        snap.docs.forEach((d) => {
          const fid = d.data()?.followerId;
          if (typeof fid === 'string' && fid && fid !== authorId) {
            followerIdSet.add(fid);
          }
        });
      }

      const followerIds = Array.from(followerIdSet).slice(0, 80);
      if (followerIds.length === 0) return;

      const cleanAuthor = (authorName || 'A Sanctuary creator').trim();
      const rawSnippet = (caption || '').replace(/\s+/g, ' ').trim();
      const snippet = rawSnippet.length > 90 ? `${rawSnippet.slice(0, 90)}...` : rawSnippet;
      const title = `✨ ${cleanAuthor} shared a new NoorTalk Story`;
      const body = snippet
        ? `"${snippet}" — Tap to watch before it expires.`
        : `${cleanAuthor} just posted a new 24h spiritual story on NoorTalk.`;
      const actionUrl = '/feed';

      const pushTag = `feed-story-${storyId}`;
      await Promise.allSettled(
        followerIds.map((recipientId) =>
          addDoc(collection(db, 'notifications'), {
            type: 'feed_new_story',
            recipientId,
            senderId: authorId,
            senderName: cleanAuthor,
            title,
            body,
            pushTag,
            createdAt: serverTimestamp(),
            read: false,
            actionUrl,
          })
        )
      );

      void this.sendServerUserPush(followerIds, {
        title,
        body,
        type: 'feed_new_story',
        actionUrl: '/#/feed',
        tag: pushTag,
      });
    } catch (e) {
      console.warn('[NotificationService] Failed to notify followers of new story:', e);
    }
  }

  async dispatchStoryLikeNotification(params: {
    recipientId: string;
    likerId: string;
    likerName: string;
    storyId: string;
    storyCaption?: string;
  }) {
    const { recipientId, likerId, likerName, storyId, storyCaption } = params;
    if (!recipientId || !likerId || recipientId === likerId || !storyId) return;

    const cleanName = (likerName || 'A community member').trim();
    const snippet = (storyCaption || '').replace(/\s+/g, ' ').trim();
    const shortSnippet = snippet.length > 65 ? `${snippet.slice(0, 65)}...` : snippet;
    const title = `❤️ ${cleanName} liked your NoorTalk Story`;
    const body = shortSnippet
      ? `${cleanName} appreciated your story: "${shortSnippet}"`
      : `${cleanName} liked your spiritual story on NoorTalk.`;
    const actionUrl = '/feed';
    const pushTag = `story-like-${storyId}-${likerId}`;

    try {
      await addDoc(collection(db, 'notifications'), {
        type: 'story_like',
        recipientId,
        senderId: likerId,
        senderName: cleanName,
        title,
        body,
        pushTag,
        createdAt: serverTimestamp(),
        read: false,
        actionUrl,
      }).catch(() => {});

      void this.sendServerUserPush([recipientId], {
        title,
        body,
        type: 'story_like',
        actionUrl: '/#/feed',
        tag: pushTag,
      });
    } catch (e) {
      console.warn('[NotificationService] Failed to dispatch story like notification:', e);
    }
  }

  async dispatchStoryCommentNotification(params: {
    recipientId: string;
    commenterId: string;
    commenterName: string;
    storyId: string;
    commentText: string;
  }) {
    const { recipientId, commenterId, commenterName, storyId, commentText } = params;
    if (!recipientId || !commenterId || recipientId === commenterId || !storyId) return;

    const cleanName = (commenterName || 'A community member').trim();
    const cleanText = (commentText || '').replace(/\s+/g, ' ').trim();
    const snippet = cleanText.length > 90 ? `${cleanText.slice(0, 90)}...` : cleanText;
    const title = `💬 ${cleanName} replied to your Story`;
    const body = snippet ? `"${snippet}"` : `${cleanName} left a reply on your NoorTalk story.`;
    const actionUrl = '/feed';
    const pushTag = `story-comment-${storyId}-${Date.now()}`;

    try {
      await addDoc(collection(db, 'notifications'), {
        type: 'story_comment',
        recipientId,
        senderId: commenterId,
        senderName: cleanName,
        title,
        body,
        pushTag,
        createdAt: serverTimestamp(),
        read: false,
        actionUrl,
      }).catch(() => {});

      void this.sendServerUserPush([recipientId], {
        title,
        body,
        type: 'story_comment',
        actionUrl: '/#/feed',
        tag: pushTag,
      });
    } catch (e) {
      console.warn('[NotificationService] Failed to dispatch story comment notification:', e);
    }
  }

  async dispatchMarketInquiryNotification(params: {
    sellerId: string;
    buyerId: string;
    buyerName: string;
    listingTitle: string;
    listingId?: string;
  }) {
    const { sellerId, buyerId, buyerName, listingTitle, listingId } = params;
    if (!sellerId || !buyerId || sellerId === buyerId) return;

    const cleanBuyer = (buyerName || 'A buyer').trim();
    const cleanTitle = (listingTitle || 'your listing').trim();
    const title = `🛍️ New Halal Suq Inquiry from ${cleanBuyer}`;
    const body = `${cleanBuyer} started a chat about "${cleanTitle}". Tap to reply now.`;
    const actionUrl = '/chat';
    const pushTag = `market-inquiry-${listingId || 'item'}-${buyerId}`;

    try {
      await addDoc(collection(db, 'notifications'), {
        type: 'market_inquiry',
        recipientId: sellerId,
        senderId: buyerId,
        senderName: cleanBuyer,
        title,
        body,
        pushTag,
        createdAt: serverTimestamp(),
        read: false,
        actionUrl,
      }).catch(() => {});

      void this.sendServerUserPush([sellerId], {
        title,
        body,
        type: 'market_inquiry',
        actionUrl: '/#/chat',
        tag: pushTag,
      });
    } catch (e) {
      console.warn('[NotificationService] Failed to dispatch market inquiry notification:', e);
    }
  }

  async notifyNewMarketProduct(title: string, price: string, seller: string, productId?: string) {
    await this.notify(
      `🛍️ New Halal Product: ${title}`,
      `Listed by ${seller || 'Verified Seller'} for ${price || 'Halal Trade'}. Tap to explore in Suq Al-Mubaraki.`,
      'market',
      productId ? `/market/${encodeURIComponent(productId)}` : '/market',
      productId ? { productId } : undefined
    );
  }

  async notifyNewKhatamVideo(
    title: string,
    speaker?: string,
    videoId?: string,
    options?: { isUpdate?: boolean; thumbnailUrl?: string; broadcastKey?: string }
  ): Promise<boolean> {
    if (videoId && !this.claimKhatamVideoNotification(videoId, options?.broadcastKey)) {
      return false;
    }
    const speakerText = speaker ? ` featuring ${speaker}` : '';
    const cleanTitle = options?.isUpdate
      ? `🎬 Khatam Video Updated: ${title}`
      : `📺 New Khatam Journey Video: ${title}`;
    const bodyText = options?.isUpdate
      ? `"${title}"${speakerText} was updated in Khatam Journey. Tap to watch now!`
      : `New spiritual lecture & reflection${speakerText} is now available in the Khatam Hub.`;

    await this.notify(
      cleanTitle,
      bodyText,
      'khatam',
      videoId ? `/khatam?video=${encodeURIComponent(videoId)}` : '/khatam',
      {
        ...(videoId ? { videoId } : {}),
        ...(options?.thumbnailUrl ? { imageUrl: options.thumbnailUrl } : {}),
      }
    );
    return true;
  }

  async notifyPrayerReminder(prayerName: string, timeStr: string) {
    await this.notify(
      `🕌 Time for ${prayerName} (${timeStr})`,
      `The sacred window for ${prayerName} prayer has arrived. Turn to Allah and find tranquility.`,
      'prayers',
      `/prayers?prayer=${encodeURIComponent(prayerName)}`,
      { prayerName, prayerTime: timeStr }
    );
  }

  getNotifications() {
    return this.notifications;
  }

  markAsRead(id: string) {
    const n = this.notifications.find(notif => notif.id === id);
    if (n && !n.read) {
      n.read = true;
      this.saveToStorage();
      window.dispatchEvent(new CustomEvent('notification_updated'));
      if (n.firestoreDocId && auth.currentUser) {
        updateDoc(doc(db, 'notifications', n.firestoreDocId), { read: true }).catch(() => {});
      }
    }
  }

  markAsUnread(id: string) {
    const n = this.notifications.find(notif => notif.id === id);
    if (n && n.read) {
      n.read = false;
      this.saveToStorage();
      window.dispatchEvent(new CustomEvent('notification_updated'));
    }
  }

  toggleRead(id: string) {
    const n = this.notifications.find(notif => notif.id === id);
    if (n) {
      n.read = !n.read;
      this.saveToStorage();
      window.dispatchEvent(new CustomEvent('notification_updated'));
    }
  }

  markAllAsRead() {
    let changed = false;
    this.notifications.forEach(n => {
      if (!n.read) {
        n.read = true;
        changed = true;
      }
    });
    if (changed) {
      this.saveToStorage();
      window.dispatchEvent(new CustomEvent('notification_updated'));
    }
  }

  deleteNotification(id: string) {
    const before = this.notifications.length;
    this.notifications = this.notifications.filter(n => n.id !== id);
    if (this.notifications.length !== before) {
      this.saveToStorage();
      window.dispatchEvent(new CustomEvent('notification_updated'));
    }
  }

  clearAll() {
    this.notifications = [];
    this.saveToStorage();
    window.dispatchEvent(new CustomEvent('notification_updated'));
  }
}

export const notificationService = NotificationService.getInstance();

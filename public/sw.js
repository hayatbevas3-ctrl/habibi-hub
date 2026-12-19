// Cache Name for offline audio and prayer assets
const CACHE_NAME = 'sanctuary-athan-v9';
const APP_ICON = '/habibi-logo.png';
const APP_BADGE = '/habibi-logo.png';
const ADHAN_ASSETS = [
  '/',
  '/index.html',
  '/habibi-logo.png'
];

let scheduledTimers = [];
let swPaceTimer = null;
const SW_NOTIFICATION_PACE_MS = 10 * 60 * 1000;
const SW_PACE_META_ID = '__sanctuary_pace_meta__';

// Open IndexedDB for offline alarm persistence in background
function openAlarmDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('sanctuary_sw_alarms_db', 1);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('scheduled_alarms')) {
        db.createObjectStore('scheduled_alarms', { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function replaceAlarmsByType(alarmType, alarms) {
  try {
    const db = await openAlarmDB();
    const tx = db.transaction('scheduled_alarms', 'readwrite');
    const store = tx.objectStore('scheduled_alarms');
    const getAllReq = store.getAll();
    getAllReq.onsuccess = () => {
      const existing = getAllReq.result || [];
      existing.forEach((entry) => {
        if (entry.id === SW_PACE_META_ID) return;
        if (entry.type === alarmType && !entry.triggered) {
          store.delete(entry.id);
        }
      });
      alarms.forEach((alarm) => store.put(alarm));
    };
    return new Promise((res) => {
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    });
  } catch (e) {
    console.warn('Error replacing alarms in SW DB:', e);
    return false;
  }
}

function getActionsForType(type) {
  if (type === 'athan' || type === 'next_prayer') {
    return [
      { action: 'listen_athan', title: '🔊 Listen Adhan & Du\'a' },
      { action: 'open_qibla', title: '🧭 Qibla Compass' },
      { action: 'mark_prayed', title: '🤲 Claim +5 Hasanat' }
    ];
  }
  if (type === 'adhkar') {
    return [
      { action: 'listen_adhkar', title: '🔊 Listen Adhkar' },
      { action: 'open_duas', title: '🤲 Open Duas' }
    ];
  }
  if (type === 'ramadan') {
    return [
      { action: 'open_ramadan', title: '🌙 Open Ramadan Companion' },
      { action: 'listen_adhkar', title: '🔊 Listen Duas' }
    ];
  }
  if (type === 'tahajjud') {
    return [
      { action: 'open_tahajjud', title: '🤲 Read Tahajjud Duas' },
      { action: 'open_quran', title: '📖 Quran Recitation' }
    ];
  }
  if (type === 'whitedays') {
    return [
      { action: 'open_fasting', title: '🌙 Set Fasting Intention' },
      { action: 'open_calendar', title: '📅 Islamic Calendar' }
    ];
  }
  if (type === 'khatam' || type === 'khatam_video' || type === 'video') {
    return [
      { action: 'watch_khatam', title: '▶️ Watch Video' },
      { action: 'open_khatam', title: '📚 Khatam Hub' }
    ];
  }
  if (type === 'premium') {
    return [
      { action: 'open_premium', title: '👑 Renew / Upgrade' }
    ];
  }
  if (type === 'chat_request' || type === 'friend_request') {
    return [
      { action: 'open_chat_requests', title: '🤝 View Requests' },
      { action: 'open_chat', title: '💬 Open Chat' }
    ];
  }
  if (type === 'chat' || type === 'chat_message' || type === 'chat_request_accepted') {
    return [
      { action: 'open_chat', title: '💬 Open Chat' }
    ];
  }
  if (type === 'market' || type === 'market_listing' || type === 'market_inquiry') {
    return [
      { action: 'open_market', title: '🛍️ Open Halal Suq' },
      { action: 'open_chat', title: '💬 Open Chat' }
    ];
  }
  if (
    type === 'noortalk' ||
    type === 'feed' ||
    type === 'feed_new_post' ||
    type === 'feed_new_story' ||
    type === 'feed_follow' ||
    type === 'feed_follow_back' ||
    type === 'feed_comment' ||
    type === 'feed_reply' ||
    type === 'post_like' ||
    type === 'story_like' ||
    type === 'story_comment' ||
    type === 'community'
  ) {
    return [
      { action: 'open_noortalk', title: '✨ Open NoorTalk' },
      { action: 'open_followers', title: '👥 Followers' }
    ];
  }
  return [];
}

function buildNotificationOptions(item, overrideBody, overrideTitle) {
  const type = item.type || 'system';
  const isPrayerType = type === 'athan' || type === 'prayer' || type === 'next_prayer';
  const prayerName = item.prayerName || item.prayer || (isPrayerType ? 'Prayer' : '');
  const prayerTime = item.prayerTime || item.displayTime || '';
  const imageUrl = item.thumbnailUrl || item.image || '';
  const options = {
    body: overrideBody || item.body || 'Reminder from Habibi Islamic Sanctuary',
    icon: APP_ICON,
    badge: APP_BADGE,
    tag: item.tag || `${type}-${item.videoId || item.id || Date.now()}`,
    vibrate: [500, 150, 500, 150, 450, 150],
    requireInteraction:
      type === 'athan' ||
      type === 'prayer' ||
      type === 'prayers' ||
      type === 'tahajjud' ||
      type === 'next_prayer' ||
      type === 'whitedays' ||
      type === 'islamicdays' ||
      type === 'adhkar' ||
      type === 'ramadan' ||
      type === 'khatam' ||
      type === 'khatam_video' ||
      type === 'video' ||
      type === 'premium' ||
      type === 'noortalk' ||
      type === 'feed' ||
      type === 'feed_new_post' ||
      type === 'feed_follow' ||
      type === 'feed_follow_back' ||
      type === 'feed_comment' ||
      type === 'feed_reply' ||
      type === 'post_like' ||
      type === 'community' ||
      type === 'chat' ||
      type === 'chat_message' ||
      type === 'chat_request' ||
      type === 'chat_request_accepted' ||
      type === 'friend_request',
    renotify: true,
    silent: false,
    data: {
      actionUrl: item.actionUrl || '/#/prayers',
      prayerName,
      prayerTime,
      videoId: item.videoId || '',
      type
    },
    actions: getActionsForType(type)
  };
  if (imageUrl) {
    options.image = imageUrl;
  }
  return {
    title: overrideTitle || item.title || '🕌 Habibi Sanctuary',
    options
  };
}

function showAdhanNotification(prayerName, prayerTime, adhanVoice, tagOverride) {
  const prayerIcons = {
    Fajr: '🌅',
    Sunrise: '🌄',
    Dhuhr: '☀️',
    Asr: '🌤️',
    Maghrib: '🌇',
    Isha: '🌌',
    Jummah: '🕌'
  };

  const iconEmoji = prayerIcons[prayerName] || '🕌';
  const title = `${iconEmoji} Time for ${prayerName} Prayer (${prayerTime})`;
  const body = `The sacred call to prayer has begun (${adhanVoice}). Answer the call: "Hayya 'ala as-Salah, Hayya 'ala al-Falah."`;

  const options = {
    body,
    icon: APP_ICON,
    badge: APP_BADGE,
    tag: tagOverride || `athan-${prayerName}-${prayerTime}`,
    vibrate: [500, 150, 500, 150, 450, 150, 200, 100, 170, 50, 450, 150, 200, 100, 170, 50],
    requireInteraction: true,
    renotify: true,
    silent: false,
    data: {
      actionUrl: `/?athan=${encodeURIComponent(prayerName)}&time=${encodeURIComponent(prayerTime)}#/adhan`,
      prayerName,
      prayerTime,
      type: 'athan'
    },
    actions: getActionsForType('athan')
  };

  return self.registration.showNotification(title, options);
}

async function notifyClientsAdhanAutoPlay(payload) {
  try {
    const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (let i = 0; i < windowClients.length; i++) {
      windowClients[i].postMessage({
        type: 'ATHAN_AUTO_PLAY',
        prayerName: payload.prayerName || 'Prayer',
        prayerTime: payload.prayerTime || '',
        adhanUrl: payload.adhanUrl || '',
        adhanId: payload.adhanId || ''
      });
    }
  } catch {}
}

// Schedule OS-level notification trigger if browser supports Notification Triggers API (TimestampTrigger)
async function scheduleNativeWebTrigger(item) {
  try {
    if (
      typeof self !== 'undefined' &&
      'Notification' in self &&
      'showTrigger' in Notification.prototype &&
      typeof self.TimestampTrigger === 'function'
    ) {
      const ts = new Date(item.time).getTime();
      if (!Number.isFinite(ts) || ts <= Date.now()) return false;

      let built;
      if (item.type === 'athan') {
        built = buildNotificationOptions(
          item,
          `The sacred call to prayer has begun (${item.adhanVoice || 'Makkah Al-Mukarramah'}).`,
          `🕌 Time for ${item.prayer} Prayer (${item.displayTime || ''})`
        );
      } else {
        built = buildNotificationOptions(item);
      }

      built.options.showTrigger = new self.TimestampTrigger(ts);
      await self.registration.showNotification(built.title, built.options);
      return true;
    }
  } catch (e) {
    console.warn('TimestampTrigger scheduling unavailable:', e);
  }
  return false;
}

async function recordSwNotificationShown(ts) {
  try {
    const db = await openAlarmDB();
    const tx = db.transaction('scheduled_alarms', 'readwrite');
    const store = tx.objectStore('scheduled_alarms');
    store.put({ id: SW_PACE_META_ID, type: '__meta__', lastShownAt: ts || Date.now() });
    await new Promise((res) => {
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    });
  } catch {}
}

function scheduleNextSwPaceCheck(delayMs) {
  try {
    if (swPaceTimer) {
      clearTimeout(swPaceTimer);
      swPaceTimer = null;
    }
    const safeDelay = Math.max(1500, Math.min(delayMs, 12 * 60 * 60 * 1000));
    swPaceTimer = setTimeout(() => {
      swPaceTimer = null;
      void checkAndTriggerDueAlarms();
    }, safeDelay);
  } catch {}
}

async function checkAndTriggerDueAlarms() {
  try {
    const db = await openAlarmDB();
    const tx = db.transaction('scheduled_alarms', 'readwrite');
    const store = tx.objectStore('scheduled_alarms');
    const request = store.getAll();
    request.onsuccess = () => {
      const alarms = request.result || [];
      const now = Date.now();
      let lastShownAt = 0;
      const dueAlarms = [];

      alarms.forEach((item) => {
        if (!item) return;
        if (item.id === SW_PACE_META_ID) {
          lastShownAt = Number(item.lastShownAt) || 0;
          return;
        }
        const itemTime = new Date(item.time).getTime();
        if (!Number.isFinite(itemTime)) return;

        // Prune very old alarms (> 24 hours past)
        if (now - itemTime > 24 * 60 * 60 * 1000) {
          store.delete(item.id);
          return;
        }

        // Collect due alarms within last 60 minutes that haven't been triggered
        if (itemTime <= now && now - itemTime < 60 * 60 * 1000 && !item.triggered) {
          dueAlarms.push({ item, itemTime });
        }
      });

      if (dueAlarms.length === 0) return;

      // Exact prayer Adhan first, then earliest scheduled time
      dueAlarms.sort((a, b) => {
        const ra = a.item.type === 'athan' ? 0 : 1;
        const rb = b.item.type === 'athan' ? 0 : 1;
        if (ra !== rb) return ra - rb;
        return a.itemTime - b.itemTime;
      });

      const nextEntry = dueAlarms[0];
      const nextItem = nextEntry.item;
      const isExactPrayer = nextItem.type === 'athan';
      const elapsed = now - lastShownAt;

      if (!isExactPrayer && lastShownAt > 0 && elapsed < SW_NOTIFICATION_PACE_MS) {
        // Wait until the 10-minute spacing window elapses before firing the next queued alert
        scheduleNextSwPaceCheck(SW_NOTIFICATION_PACE_MS - elapsed + 250);
        return;
      }

      // Fire ONLY ONE alarm right now, then wait 10 minutes for any remaining due alarms
      nextItem.triggered = true;
      store.put(nextItem);
      store.put({ id: SW_PACE_META_ID, type: '__meta__', lastShownAt: now });

      if (nextItem.type === 'athan') {
        showAdhanNotification(
          nextItem.prayer,
          nextItem.displayTime,
          nextItem.adhanVoice || 'Makkah Al-Mukarramah',
          nextItem.id
        );
        void notifyClientsAdhanAutoPlay({
          prayerName: nextItem.prayer,
          prayerTime: nextItem.displayTime,
          adhanUrl: nextItem.adhanUrl,
          adhanId: nextItem.adhanId
        });
      } else {
        const built = buildNotificationOptions(nextItem);
        self.registration.showNotification(built.title, built.options);
      }

      if (dueAlarms.length > 1) {
        scheduleNextSwPaceCheck(SW_NOTIFICATION_PACE_MS + 250);
      }
    };
  } catch (e) {
    console.warn('Check due alarms failed:', e);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ADHAN_ASSETS).catch((err) => {
        console.warn('Pre-caching some assets failed non-fatally:', err);
      });
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) => {
        return Promise.all(
          keys.map((key) => {
            if (key !== CACHE_NAME) {
              return caches.delete(key);
            }
          })
        );
      }),
      self.clients.claim(),
      checkAndTriggerDueAlarms()
    ])
  );
});

function scheduleInMemoryFallbackTimers(dbItems) {
  dbItems.forEach((item) => {
    const delayMs = new Date(item.time).getTime() - Date.now();
    // Schedule OS TimestampTrigger when supported, and short-horizon setTimeout when within 12h
    scheduleNativeWebTrigger(item);
    if (delayMs > 0 && delayMs < 12 * 60 * 60 * 1000) {
      const timerId = setTimeout(() => {
        checkAndTriggerDueAlarms();
      }, delayMs + 250);
      scheduledTimers.push(timerId);
    }
  });
}

// Listen for messages from web application
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data) return;

  if (data.type === 'CHECK_DUE_ALARMS') {
    event.waitUntil ? event.waitUntil(checkAndTriggerDueAlarms()) : checkAndTriggerDueAlarms();
    return;
  }

  if (data.type === 'SCHEDULE_PRAYER_NOTIFICATIONS') {
    scheduledTimers.forEach((t) => clearTimeout(t));
    scheduledTimers = [];

    const schedule = data.schedule || [];
    const adhanVoice = data.adhanVoice || 'Makkah Al-Mukarramah';
    const defaultAdhanUrl = data.adhanUrl || '';
    const defaultAdhanId = data.adhanId || '';

    const dbItems = schedule.map((item) => ({
      id: item.id || `prayer-${item.prayer}-${new Date(item.time).getTime()}`,
      prayer: item.prayer,
      prayerName: item.prayer,
      prayerTime: item.displayTime,
      time: item.time,
      displayTime: item.displayTime,
      adhanVoice,
      adhanUrl: item.adhanUrl || defaultAdhanUrl,
      adhanId: item.adhanId || defaultAdhanId,
      type: 'athan',
      actionUrl: `/?athan=${encodeURIComponent(item.prayer)}&time=${encodeURIComponent(item.displayTime)}&autoplay=true#/adhan`,
      triggered: false
    }));

    replaceAlarmsByType('athan', dbItems).then(() => {
      scheduleInMemoryFallbackTimers(dbItems);
    });
    return;
  }

  if (data.type === 'SCHEDULE_NEXT_PRAYER_NOTIFICATIONS') {
    const schedule = data.schedule || [];
    const dbItems = schedule.map((item) => ({
      id: item.id || `next-prayer-${item.prayerName}-${new Date(item.time).getTime()}`,
      prayer: item.prayerName,
      prayerName: item.prayerName,
      prayerTime: item.prayerTime,
      time: item.time,
      title: item.title || `⏳ Next Prayer: ${item.prayerName} in 15 min (${item.prayerTime})`,
      body: item.body || `Prepare Wudu: ${item.prayerName} enters at ${item.prayerTime}.`,
      type: 'next_prayer',
      actionUrl: item.actionUrl || '/#/prayers',
      triggered: false
    }));

    replaceAlarmsByType('next_prayer', dbItems).then(() => {
      scheduleInMemoryFallbackTimers(dbItems);
    });
    return;
  }

  if (data.type === 'SCHEDULE_TAHAJJUD_NOTIFICATIONS') {
    const schedule = data.schedule || [];
    const dbItems = schedule.map((item) => ({
      id: `tahajjud-${new Date(item.time).getTime()}`,
      title: item.title || '🌌 Tahajjud & Qiyam Al-Layl',
      body: item.body || 'The Lord descends to the lowest heaven in the last third of the night. Stand in Qiyam.',
      time: item.time,
      type: 'tahajjud',
      actionUrl: item.actionUrl || '/#/resources',
      triggered: false
    }));
    replaceAlarmsByType('tahajjud', dbItems).then(() => {
      scheduleInMemoryFallbackTimers(dbItems);
    });
    return;
  }

  if (data.type === 'SCHEDULE_WHITEDAYS_NOTIFICATIONS') {
    const schedule = data.schedule || [];
    const dbItems = schedule.map((item) => ({
      id: `whitedays-${new Date(item.time).getTime()}`,
      title: item.title || '🌙 White Days Sunnah Fast',
      body: item.body || 'Reminder for Ayyam al-Beed Sunnah Fasting (13th, 14th, 15th of the lunar month).',
      time: item.time,
      type: 'whitedays',
      actionUrl: item.actionUrl || '/#/resources',
      triggered: false
    }));
    replaceAlarmsByType('whitedays', dbItems).then(() => {
      scheduleInMemoryFallbackTimers(dbItems);
    });
    return;
  }

  if (data.type === 'SCHEDULE_ISLAMIC_DAYS_NOTIFICATIONS') {
    const schedule = data.schedule || [];
    const dbItems = schedule.map((item) => ({
      id: item.id || `islamicdays-${new Date(item.time).getTime()}`,
      title: item.title || '☪️ Special Islamic Day Reminder',
      body: item.body || 'Reminder for a blessed occasion in the Islamic calendar.',
      time: item.time,
      type: 'islamicdays',
      actionUrl: item.actionUrl || '/#/resources?resId=calendar',
      triggered: false
    }));
    replaceAlarmsByType('islamicdays', dbItems).then(() => {
      scheduleInMemoryFallbackTimers(dbItems);
    });
    return;
  }

  if (data.type === 'SCHEDULE_ADHKAR_NOTIFICATIONS') {
    const schedule = data.schedule || [];
    const dbItems = schedule.map((item) => ({
      id: `adhkar-${new Date(item.time).getTime()}`,
      title: item.title || '📿 Daily Adhkar & Remembrance',
      body: item.body || 'Begin your remembrance of Allah.',
      time: item.time,
      type: 'adhkar',
      actionUrl: item.actionUrl || '/#/resources',
      triggered: false
    }));
    replaceAlarmsByType('adhkar', dbItems).then(() => {
      scheduleInMemoryFallbackTimers(dbItems);
    });
    return;
  }

  if (data.type === 'SCHEDULE_RAMADAN_NOTIFICATIONS') {
    const schedule = data.schedule || [];
    const dbItems = schedule.map((item) => ({
      id: item.id || `ramadan-${new Date(item.time).getTime()}`,
      title: item.title || '🌙 Ramadan Sanctuary Reminder',
      body: item.body || 'Stay mindful of Suhoor, Iftar, and night prayers.',
      time: item.time,
      type: 'ramadan',
      actionUrl: item.actionUrl || '/#/ramadan',
      triggered: false
    }));
    replaceAlarmsByType('ramadan', dbItems).then(() => {
      scheduleInMemoryFallbackTimers(dbItems);
    });
    return;
  }

  if (data.type === 'SCHEDULE_KHATAM_NOTIFICATIONS') {
    const schedule = data.schedule || [];
    const dbItems = schedule.map((item) => ({
      id: item.id || `khatam-daily-${new Date(item.time).getTime()}`,
      title: item.title || '📖 Daily Khatam Journey',
      body: item.body || 'Continue your Quran recitation and watch today’s Khatam Journey reflection.',
      time: item.time,
      type: 'khatam',
      actionUrl: item.actionUrl || '/#/khatam',
      triggered: false
    }));
    replaceAlarmsByType('khatam', dbItems).then(() => {
      scheduleInMemoryFallbackTimers(dbItems);
    });
    return;
  }

  if (data.type === 'SCHEDULE_PREMIUM_NOTIFICATIONS') {
    const schedule = data.schedule || [];
    const dbItems = schedule.map((item) => ({
      id: item.id || `premium-${new Date(item.time).getTime()}`,
      title: item.title || '👑 Sanctuary Pass Reminder',
      body: item.body || 'Activate or renew your Sanctuary Pass to unlock full Habibi Sanctuary features.',
      time: item.time,
      type: 'premium',
      actionUrl: item.actionUrl || '/#/premium',
      triggered: false
    }));
    replaceAlarmsByType('premium', dbItems).then(() => {
      scheduleInMemoryFallbackTimers(dbItems);
    });
    return;
  }

  if (data.type === 'SCHEDULE_NOORTALK_NOTIFICATIONS') {
    const schedule = data.schedule || [];
    const dbItems = schedule.map((item) => ({
      id: item.id || `noortalk-daily-${new Date(item.time).getTime()}`,
      title: item.title || '✨ NoorTalk Daily Updates',
      body: item.body || 'Check new reflections from the people you follow and connect with your followers.',
      time: item.time,
      type: 'feed',
      actionUrl: item.actionUrl || '/#/feed',
      triggered: false
    }));
    replaceAlarmsByType('feed', dbItems).then(() => {
      scheduleInMemoryFallbackTimers(dbItems);
    });
    return;
  }

  if (data.type === 'TEST_PRAYER_ALARM') {
    const delayMs = data.delayMs || 3000;
    const prayerName = data.prayerName || 'Asr';
    const prayerTime = data.prayerTime || '16:30';
    const adhanVoice = data.adhanVoice || 'Makkah Al-Mukarramah';

    setTimeout(() => {
      showAdhanNotification(prayerName, prayerTime, adhanVoice, `athan-test-${Date.now()}`);
      void notifyClientsAdhanAutoPlay({
        prayerName,
        prayerTime,
        adhanUrl: data.adhanUrl,
        adhanId: data.adhanId
      });
    }, delayMs);
    return;
  }

  if (data.type === 'TEST_CUSTOM_ALARM') {
    const delayMs = data.delayMs || 3000;
    const title = data.title || '🔔 Islamic Reminder Alarm';
    const body = data.body || 'Habibi Islamic Sanctuary reminder.';
    const tag = data.tag || `custom-${Date.now()}`;

    setTimeout(() => {
      self.registration.showNotification(title, {
        body,
        icon: APP_ICON,
        badge: APP_BADGE,
        vibrate: [500, 150, 500, 150, 400, 100],
        requireInteraction: true,
        renotify: true,
        tag,
        data: { actionUrl: data.actionUrl || '/#/notifications' }
      });
    }, delayMs);
  }
});

// Push notification event for true locked-screen / closed-app cloud-triggered delivery
self.addEventListener('push', (event) => {
  let data = {
    title: '🕌 Habibi Sanctuary',
    body: 'New update from Habibi Islamic Sanctuary.',
    type: 'system',
    prayerName: '',
    prayerTime: '',
    videoId: '',
    thumbnailUrl: '',
    image: '',
    tag: '',
    actionUrl: '/#/notifications'
  };
  try {
    if (event.data) {
      data = { ...data, ...event.data.json() };
    }
  } catch (e) {
    if (event.data) {
      data.body = event.data.text();
    }
  }

  const notifType = data.type || 'system';
  const isPrayerType = notifType === 'athan' || notifType === 'prayer' || notifType === 'next_prayer';
  const isKhatamType = notifType === 'khatam' || notifType === 'khatam_video' || notifType === 'video';
  const prayerName = data.prayerName || (isPrayerType ? 'Prayer' : '');
  const prayerTime = data.prayerTime || '';
  const videoId = data.videoId || '';
  const postId = data.postId || '';
  const imageUrl = data.thumbnailUrl || data.image || '';

  const isPremiumType = notifType === 'premium';
  const isMarketType = notifType === 'market' || notifType === 'market_listing' || notifType === 'market_inquiry';
  const isFollowType = notifType === 'feed_follow' || notifType === 'feed_follow_back';
  const isChatRequestType = notifType === 'chat_request' || notifType === 'friend_request';
  const isChatType = notifType === 'chat' || notifType === 'chat_message' || notifType === 'chat_request_accepted';
  const isNoorTalkType =
    isFollowType ||
    notifType === 'noortalk' ||
    notifType === 'feed' ||
    notifType === 'feed_new_post' ||
    notifType === 'feed_new_story' ||
    notifType === 'feed_comment' ||
    notifType === 'feed_reply' ||
    notifType === 'post_like' ||
    notifType === 'story_like' ||
    notifType === 'story_comment';
  const fallbackActionUrl = isKhatamType
    ? (videoId ? `/#/khatam?video=${encodeURIComponent(videoId)}` : '/#/khatam')
    : isPremiumType
    ? '/#/premium'
    : isMarketType
    ? (notifType === 'market_inquiry' ? '/#/chat' : '/#/market')
    : isChatRequestType
    ? '/#/chat?tab=requests'
    : isChatType
    ? '/#/chat'
    : isFollowType
    ? '/#/feed?tab=followers'
    : isNoorTalkType
    ? (data.postId ? `/#/feed?post=${encodeURIComponent(data.postId)}` : '/#/feed')
    : (prayerName ? `/?athan=${encodeURIComponent(prayerName)}#/adhan` : '/#/notifications');
  const actionUrl = data.actionUrl || fallbackActionUrl;

  const options = {
    body: data.body,
    icon: APP_ICON,
    badge: APP_BADGE,
    vibrate: [500, 150, 500, 150, 450, 150, 200, 100, 170, 50, 450, 150, 200, 100, 170, 50],
    tag: data.tag || `${notifType}-${videoId || postId || prayerName || Date.now()}`,
    requireInteraction: true,
    renotify: true,
    silent: false,
    data: {
      actionUrl,
      prayerName,
      prayerTime,
      videoId,
      postId,
      type: notifType
    },
    actions: getActionsForType(notifType === 'prayer' ? 'athan' : notifType)
  };

  if (imageUrl) {
    options.image = imageUrl;
  }

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title, options),
      recordSwNotificationShown(Date.now()),
      (notifType === 'athan' || notifType === 'prayer')
        ? notifyClientsAdhanAutoPlay({
            prayerName: prayerName || 'Prayer',
            prayerTime,
            adhanUrl: data.adhanUrl,
            adhanId: data.adhanId
          })
        : Promise.resolve()
    ])
  );
});

// Periodic & one-off background sync events
self.addEventListener('periodicsync', (event) => {
  event.waitUntil(checkAndTriggerDueAlarms());
});

self.addEventListener('sync', (event) => {
  event.waitUntil(checkAndTriggerDueAlarms());
});

// Rich notification click and action engagement handling for HashRouter
self.addEventListener('notificationclick', (event) => {
  const notification = event.notification;
  const action = event.action;
  const data = notification.data || {};

  notification.close();

  const rawActionUrl = data.actionUrl || '/#/notifications';
  let targetPath = rawActionUrl;
  if (rawActionUrl.startsWith('/') && !rawActionUrl.startsWith('/#/') && !rawActionUrl.startsWith('/?')) {
    targetPath = `/#${rawActionUrl}`;
  } else if (rawActionUrl.startsWith('#/')) {
    targetPath = `/${rawActionUrl}`;
  }

  const prayerName = data.prayerName || 'Prayer';

  if (action === 'listen_athan') {
    targetPath = `/?athan=${encodeURIComponent(prayerName)}&autoplay=true#/adhan`;
  } else if (action === 'listen_adhkar') {
    if (rawActionUrl.includes('resId=adhkar')) {
      targetPath = rawActionUrl.includes('autoplay=')
        ? targetPath
        : `${targetPath}${targetPath.includes('?') ? '&' : '?'}autoplay=true`;
    } else {
      targetPath = '/#/resources?resId=adhkar&category=morning&autoplay=true';
    }
  } else if (action === 'open_duas') {
    targetPath = '/#/resources?resId=adhkar';
  } else if (action === 'open_ramadan') {
    targetPath = '/#/ramadan';
  } else if (action === 'open_qibla') {
    targetPath = '/#/qibla';
  } else if (action === 'mark_prayed') {
    targetPath = `/?claimed_prayer=${encodeURIComponent(prayerName)}&hasanat=5#/prayers`;
  } else if (action === 'open_tahajjud') {
    targetPath = '/#/resources?resId=adhkar&category=sleep';
  } else if (action === 'open_calendar' || action === 'open_fasting') {
    targetPath = '/#/resources?resId=calendar';
  } else if (action === 'open_quran') {
    targetPath = '/#/resources?resId=quran';
  } else if (action === 'watch_khatam') {
    targetPath = data.videoId ? `/#/khatam?video=${encodeURIComponent(data.videoId)}` : (rawActionUrl || '/#/khatam');
  } else if (action === 'open_khatam') {
    targetPath = '/#/khatam';
  } else if (action === 'open_premium') {
    targetPath = '/#/premium';
  } else if (action === 'open_noortalk') {
    targetPath = data.postId ? `/#/feed?post=${encodeURIComponent(data.postId)}` : (rawActionUrl && rawActionUrl.includes('/feed') ? targetPath : '/#/feed');
  } else if (action === 'open_followers') {
    targetPath = '/#/feed?tab=followers';
  } else if (action === 'open_chat_requests') {
    targetPath = '/#/chat?tab=requests';
  } else if (action === 'open_chat') {
    targetPath = '/#/chat';
  } else if (action === 'open_market') {
    targetPath = '/#/market';
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if ('focus' in client) {
          client.postMessage({
            type: 'ATHAN_NOTIFICATION_CLICKED',
            action,
            prayerName,
            targetPath,
            data: {
              ...data,
              title: notification.title,
              body: notification.body,
              actionUrl: targetPath
            }
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetPath);
      }
    })
  );
});

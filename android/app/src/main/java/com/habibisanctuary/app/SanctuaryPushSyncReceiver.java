package com.habibisanctuary.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.util.Log;

import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Periodically polls the Habibi Sanctuary backend via AlarmManager allow-while-idle
 * so remote alerts (chat messages, chat requests, Khatam videos, NoorTalk activity,
 * admin broadcasts, and scheduled reminders) are delivered even after the app is
 * closed or swiped away from recents.
 */
public class SanctuaryPushSyncReceiver extends BroadcastReceiver {

    private static final String TAG = "SanctuaryPushSync";
    private static final String PREFS_NAME = "sanctuary_native_push_sync";
    private static final String KEY_BACKEND_URL = "backend_url";
    private static final String KEY_DEVICE_TOKEN = "device_token";
    private static final String KEY_LAST_SEQ = "last_seq";
    private static final String KEY_SEEN_TAGS = "seen_tags";
    private static final String KEY_LAST_ALERT_MS = "last_alert_ms";
    private static final String KEY_PENDING_QUEUE = "pending_paced_queue";
    private static final String KEY_LAST_SYNC_STATUS = "last_sync_status";
    private static final String KEY_LAST_SYNC_ERROR = "last_sync_error";

    private static final String ACTION_SYNC_PUSH = "com.habibisanctuary.app.ACTION_SYNC_PUSH";
    private static final int SYNC_REQUEST_CODE = 94821;
    private static final long INTERVAL_NORMAL_MS = 25_000L;
    private static final long INTERVAL_POWER_SAVE_MS = 90_000L;
    private static final long MIN_ALERT_GAP_MS = 2_500L; // 2.5s burst guard so alerts arrive immediately like a normal app
    private static final int MAX_PENDING_QUEUE = 30;
    private static final int MAX_SEEN_TAGS = 160;
    private static final Object DELIVERY_LOCK = new Object();

    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "SanctuaryPushSync");
        t.setDaemon(true);
        return t;
    });

    private static boolean isAllowedBackendUrl(String rawUrl) {
        if (rawUrl == null) return false;
        String trimmed = rawUrl.trim();
        if (trimmed.isEmpty()) return false;
        if (trimmed.startsWith("https://")) return true;
        return trimmed.startsWith("http://10.0.2.2")
            || trimmed.startsWith("http://127.0.0.1")
            || trimmed.startsWith("http://localhost");
    }

    public static String getBackendUrl(Context context) {
        if (context == null) return "";
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String url = prefs.getString(KEY_BACKEND_URL, "");
        return isAllowedBackendUrl(url) ? url.trim() : "";
    }

    public static String getDeviceToken(Context context) {
        if (context == null) return "";
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String token = prefs.getString(KEY_DEVICE_TOKEN, "");
        return token != null ? token.trim() : "";
    }

    public static long getLastSeq(Context context) {
        if (context == null) return 0L;
        synchronized (DELIVERY_LOCK) {
            SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            return prefs.getLong(KEY_LAST_SEQ, 0L);
        }
    }

    public static void updateLastSeqIfHigher(Context context, long candidateSeq) {
        if (context == null || candidateSeq <= 0L) return;
        synchronized (DELIVERY_LOCK) {
            SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            long current = prefs.getLong(KEY_LAST_SEQ, 0L);
            if (candidateSeq > current) {
                prefs.edit().putLong(KEY_LAST_SEQ, candidateSeq).apply();
            }
        }
    }

    public static void recordSyncStatus(Context context, String status, String error) {
        if (context == null) return;
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_LAST_SYNC_STATUS, status != null ? status : "unknown")
            .putString(KEY_LAST_SYNC_ERROR, error != null ? error : "")
            .apply();
    }

    public static String getLastSyncStatus(Context context) {
        if (context == null) return "idle";
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getString(KEY_LAST_SYNC_STATUS, "idle");
    }

    public static String getLastSyncError(Context context) {
        if (context == null) return "";
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getString(KEY_LAST_SYNC_ERROR, "");
    }

    public static void saveConfigAndStart(Context context, String backendUrl, String deviceToken, long initialSeq) {
        if (context == null || !isAllowedBackendUrl(backendUrl) || deviceToken == null || deviceToken.trim().isEmpty()) {
            return;
        }
        Context appCtx = context.getApplicationContext();
        String normalizedBase = backendUrl.trim().replaceAll("/+$", "");
        synchronized (DELIVERY_LOCK) {
            SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            long existingSeq = prefs.getLong(KEY_LAST_SEQ, 0L);
            String prevToken = prefs.getString(KEY_DEVICE_TOKEN, "");
            long nextSeq = deviceToken.trim().equals(prevToken) ? Math.max(existingSeq, initialSeq) : Math.max(0L, initialSeq);

            prefs.edit()
                .putString(KEY_BACKEND_URL, normalizedBase)
                .putString(KEY_DEVICE_TOKEN, deviceToken.trim())
                .putLong(KEY_LAST_SEQ, nextSeq)
                .apply();
        }

        SanctuaryLivePushService.startIfConfigured(appCtx);
        scheduleNext(appCtx, 10_000L);
    }

    public static void clearConfigAndCancel(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        synchronized (DELIVERY_LOCK) {
            SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().clear().apply();
        }

        SanctuaryLivePushService.stopService(appCtx);

        try {
            AlarmManager am = (AlarmManager) appCtx.getSystemService(Context.ALARM_SERVICE);
            if (am != null) {
                am.cancel(buildPendingIntent(appCtx));
            }
        } catch (Exception ignored) {
        }
    }

    public static boolean isConfigured(Context context) {
        if (context == null) return false;
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String url = prefs.getString(KEY_BACKEND_URL, "");
        String token = prefs.getString(KEY_DEVICE_TOKEN, "");
        return isAllowedBackendUrl(url) && token != null && !token.trim().isEmpty();
    }

    public static void ensureScheduled(Context context, boolean triggerSoon) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        if (!isConfigured(appCtx)) return;
        SanctuaryLivePushService.startIfConfigured(appCtx);
        scheduleNext(appCtx, triggerSoon ? 6_000L : getRecommendedIntervalMs(appCtx));
    }

    public static void scheduleNext(Context context, long delayMs) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        if (!isConfigured(appCtx)) return;

        long safeDelay = Math.max(5_000L, delayMs);
        long triggerAt = System.currentTimeMillis() + safeDelay;
        try {
            AlarmManager am = (AlarmManager) appCtx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            PendingIntent pi = buildPendingIntent(appCtx);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                if (am.canScheduleExactAlarms()) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                } else {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            } else {
                am.setExact(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            }
        } catch (SecurityException se) {
            try {
                AlarmManager am = (AlarmManager) appCtx.getSystemService(Context.ALARM_SERVICE);
                if (am != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, buildPendingIntent(appCtx));
                    } else {
                        am.set(AlarmManager.RTC_WAKEUP, triggerAt, buildPendingIntent(appCtx));
                    }
                }
            } catch (Exception ignored) {
            }
        } catch (Exception ignored) {
        }
    }

    private static long getRecommendedIntervalMs(Context context) {
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && pm.isPowerSaveMode()) {
                return INTERVAL_POWER_SAVE_MS;
            }
        } catch (Exception ignored) {
        }
        return INTERVAL_NORMAL_MS;
    }

    private static PendingIntent buildPendingIntent(Context context) {
        Intent intent = new Intent(context, SanctuaryPushSyncReceiver.class);
        intent.setAction(ACTION_SYNC_PUSH);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getBroadcast(context, SYNC_REQUEST_CODE, intent, flags);
    }

    public static void recordAlertShownNow(Context context) {
        if (context == null) return;
        synchronized (DELIVERY_LOCK) {
            SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putLong(KEY_LAST_ALERT_MS, System.currentTimeMillis()).apply();
        }
    }

    private static boolean isImmediateBypass(JSONObject item) {
        if (item == null) return false;
        String type = item.optString("type", "").trim().toLowerCase();
        String tag = item.optString("tag", "").trim().toLowerCase();
        if ("athan".equals(type)
            || "prayer".equals(type)
            || "tahajjud".equals(type)
            || "ramadan".equals(type)
            || "community".equals(type)
            || "chat".equals(type)
            || "chat_message".equals(type)
            || "chat_request".equals(type)
            || "chat_request_accepted".equals(type)
            || "friend_request".equals(type)
            || "feed".equals(type)
            || "feed_comment".equals(type)
            || "feed_reply".equals(type)
            || "feed_new_post".equals(type)
            || "feed_new_story".equals(type)
            || "feed_follow".equals(type)
            || "feed_follow_back".equals(type)
            || "post_like".equals(type)
            || "story_like".equals(type)
            || "story_comment".equals(type)
            || "market".equals(type)
            || "market_inquiry".equals(type)
            || "market_listing".equals(type)
            || "khatam".equals(type)
            || "khatam_video".equals(type)
            || "video".equals(type)
            || "premium".equals(type)
            || "system".equals(type)
            || "adhkar".equals(type)
            || "hadith".equals(type)
            || "islamicdays".equals(type)
            || "whitedays".equals(type)
            || tag.startsWith("prayer-exact-")
            || tag.startsWith("engage-")
            || tag.startsWith("test_")) {
            return true;
        }
        return false;
    }

    private static boolean displayPushItemNow(Context appCtx, JSONObject item) {
        if (!SanctuaryAlarmReceiver.canPostNotifications(appCtx)) {
            Log.w(TAG, "Deferring push notification display: notifications disabled or POST_NOTIFICATIONS missing");
            return false;
        }
        long seq = item.optLong("seq", 0L);
        String tag = item.optString("tag", "").trim();
        String type = item.optString("type", "").trim().toLowerCase();
        String title = item.optString("title", "Habibi Sanctuary").trim();
        String body = item.optString("body", "You have a new update.").trim();
        String channelId = item.optString("channelId", item.optString("type", "community"));
        String actionUrl = item.optString("actionUrl", "/#/notifications");
        String prayerName = item.optString("prayerName", "").trim();
        String prayerTime = item.optString("prayerTime", "").trim();
        String adhanUrl = item.optString("adhanUrl", "").trim();
        int notifId = seq > 0L
            ? (int) (300_000L + (seq % 600_000L))
            : (tag.isEmpty() ? (int) (System.currentTimeMillis() & 0x7fffffff) : (tag.hashCode() & 0x7fffffff));

        boolean isExactPrayerAthan = "athan".equals(type) || tag.toLowerCase().startsWith("prayer-exact-");
        if (isExactPrayerAthan) {
            if (!prayerName.isEmpty() && SanctuaryAlarmReceiver.markAndCheckPrayerAdhanRecentlyFired(appCtx, prayerName, prayerTime)) {
                return true;
            }
            try {
                Intent serviceIntent = new Intent(appCtx, SanctuaryAdhanService.class);
                serviceIntent.setAction(SanctuaryAdhanService.ACTION_PLAY_ADHAN);
                serviceIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_TITLE, title.isEmpty() ? "Habibi Sanctuary Adhan" : title);
                serviceIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_BODY, body.isEmpty() ? "Hayya 'ala as-Salah — Come to prayer." : body);
                serviceIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_CHANNEL_ID, "prayer_adhan_v5");
                serviceIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_ACTION_URL, actionUrl);
                serviceIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_PRAYER_NAME, prayerName);
                serviceIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_PRAYER_TIME, prayerTime);
                serviceIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_IS_EXACT_ADHAN, true);
                serviceIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_ADHAN_URL, adhanUrl);
                ContextCompat.startForegroundService(appCtx, serviceIntent);
                return true;
            } catch (Exception e) {
                Log.w(TAG, "Adhan FGS unavailable during push sync; falling back to notification", e);
                channelId = "prayer_adhan_v5";
            }
        }

        return SanctuaryAlarmReceiver.showHighPriorityNotification(
            appCtx,
            title.isEmpty() ? "Habibi Sanctuary" : title,
            body.isEmpty() ? "You have a new update." : body,
            channelId,
            actionUrl,
            notifId
        );
    }

    /**
     * Drains at most ONE queued alert if at least 10 minutes have elapsed since the previous alert.
     */
    public static boolean drainOneQueuedIfReady(Context context) {
        if (context == null) return false;
        Context appCtx = context.getApplicationContext();
        if (!SanctuaryAlarmReceiver.canPostNotifications(appCtx)) return false;
        long rescheduleMs = 0L;
        boolean delivered = false;

        synchronized (DELIVERY_LOCK) {
            SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            JSONArray queue = loadPendingQueue(prefs);
            if (queue.length() == 0) return false;

            long now = System.currentTimeMillis();
            long lastAlertMs = prefs.getLong(KEY_LAST_ALERT_MS, 0L);
            if (lastAlertMs > 0L && (now - lastAlertMs) < MIN_ALERT_GAP_MS) {
                rescheduleMs = (lastAlertMs + MIN_ALERT_GAP_MS) - now;
            } else {
                JSONObject nextItem = queue.optJSONObject(0);
                JSONArray remaining = new JSONArray();
                for (int i = 1; i < queue.length(); i++) {
                    JSONObject rem = queue.optJSONObject(i);
                    if (rem != null) remaining.put(rem);
                }

                if (nextItem != null && displayPushItemNow(appCtx, nextItem)) {
                    SharedPreferences.Editor editor = prefs.edit();
                    editor.putString(KEY_PENDING_QUEUE, remaining.toString());
                    editor.putLong(KEY_LAST_ALERT_MS, now);
                    editor.apply();
                    delivered = true;
                    if (remaining.length() > 0) {
                        rescheduleMs = MIN_ALERT_GAP_MS;
                    }
                } else if (nextItem == null) {
                    prefs.edit().putString(KEY_PENDING_QUEUE, remaining.toString()).apply();
                }
            }
        }

        if (rescheduleMs > 0L) {
            scheduleNext(appCtx, rescheduleMs);
        }
        return delivered;
    }

    /**
     * Thread-safe deduplicated alert delivery shared by both SanctuaryLivePushService (instant SSE)
     * and SanctuaryPushSyncReceiver (AlarmManager fallback), enforcing a 10-minute spacing between
     * alerts so notifications arrive one at a time instead of all at once.
     */
    public static boolean deliverItemIfNew(Context context, JSONObject item) {
        if (context == null || item == null) return false;
        Context appCtx = context.getApplicationContext();
        long wakeLaterMs = 0L;
        boolean deliveredNow = false;

        synchronized (DELIVERY_LOCK) {
            SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            long lastSeq = prefs.getLong(KEY_LAST_SEQ, 0L);
            long seq = item.optLong("seq", 0L);
            if (seq > 0L && seq <= lastSeq) {
                return false;
            }

            LinkedHashSet<String> seenTags = loadSeenTags(prefs);
            String tag = item.optString("tag", "").trim();
            if (!tag.isEmpty() && seenTags.contains(tag)) {
                if (seq > lastSeq) {
                    prefs.edit().putLong(KEY_LAST_SEQ, seq).apply();
                }
                return false;
            }

            long now = System.currentTimeMillis();
            long lastAlertMs = prefs.getLong(KEY_LAST_ALERT_MS, 0L);
            boolean bypass = isImmediateBypass(item);

            if (bypass || lastAlertMs <= 0L || (now - lastAlertMs) >= MIN_ALERT_GAP_MS) {
                if (!displayPushItemNow(appCtx, item)) {
                    // Do NOT advance seq/seenTags/lastAlertMs if OS blocked display; retry once permission is granted
                    return false;
                }
                SharedPreferences.Editor editor = prefs.edit();
                if (!tag.isEmpty()) {
                    rememberTag(seenTags, tag);
                    saveSeenTags(editor, seenTags);
                }
                if (seq > lastSeq) {
                    editor.putLong(KEY_LAST_SEQ, seq);
                }
                editor.putLong(KEY_LAST_ALERT_MS, now);
                editor.apply();
                deliveredNow = true;
            } else {
                SharedPreferences.Editor editor = prefs.edit();
                if (!tag.isEmpty()) {
                    rememberTag(seenTags, tag);
                    saveSeenTags(editor, seenTags);
                }
                if (seq > lastSeq) {
                    editor.putLong(KEY_LAST_SEQ, seq);
                }
                JSONArray queue = loadPendingQueue(prefs);
                if (queue.length() < MAX_PENDING_QUEUE) {
                    queue.put(item);
                    editor.putString(KEY_PENDING_QUEUE, queue.toString());
                }
                editor.apply();
                wakeLaterMs = Math.max(5_000L, (lastAlertMs + MIN_ALERT_GAP_MS) - now);
            }
        }

        if (wakeLaterMs > 0L) {
            scheduleNext(appCtx, wakeLaterMs);
        }
        return deliveredNow;
    }

    private static JSONArray loadPendingQueue(SharedPreferences prefs) {
        String raw = prefs.getString(KEY_PENDING_QUEUE, "[]");
        try {
            return new JSONArray(raw);
        } catch (Exception ignored) {
            return new JSONArray();
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        final Context appCtx = context.getApplicationContext();
        if (!isConfigured(appCtx)) {
            return;
        }

        final PendingResult pendingResult = goAsync();
        EXECUTOR.execute(() -> {
            PowerManager.WakeLock wakeLock = null;
            boolean shouldReschedule = true;
            try {
                PowerManager pm = (PowerManager) appCtx.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "HabibiSanctuary:PushSyncWake");
                    wakeLock.setReferenceCounted(false);
                    wakeLock.acquire(20_000L);
                }
                if (!SanctuaryLivePushService.isRunning()) {
                    try {
                        SanctuaryLivePushService.startIfConfigured(appCtx);
                    } catch (Exception ignored) {
                    }
                }
                drainOneQueuedIfReady(appCtx);
                shouldReschedule = fetchAndDeliverPending(appCtx);
            } catch (Exception ignored) {
            } finally {
                if (shouldReschedule && isConfigured(appCtx)) {
                    // When the live SSE service is already connected, check slightly less often as a safety net
                    long nextDelay = SanctuaryLivePushService.isRunning()
                        ? Math.max(60_000L, getRecommendedIntervalMs(appCtx))
                        : getRecommendedIntervalMs(appCtx);
                    scheduleNext(appCtx, nextDelay);
                }
                if (wakeLock != null && wakeLock.isHeld()) {
                    try {
                        wakeLock.release();
                    } catch (Exception ignored) {
                    }
                }
                pendingResult.finish();
            }
        });
    }

    private boolean fetchAndDeliverPending(Context context) {
        String backendUrl = getBackendUrl(context);
        String deviceToken = getDeviceToken(context);
        long lastSeq = getLastSeq(context);

        if (backendUrl.isEmpty() || deviceToken.isEmpty()) {
            return false;
        }

        HttpURLConnection conn = null;
        try {
            String endpoint = backendUrl + "/api/push/android-pending?since=" + Uri.encode(String.valueOf(lastSeq));
            conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setRequestMethod("GET");
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(8_000);
            conn.setReadTimeout(10_000);
            conn.setUseCaches(false);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Authorization", "Bearer " + deviceToken);

            int status = conn.getResponseCode();
            if (status == HttpURLConnection.HTTP_UNAUTHORIZED) {
                Log.w(TAG, "Push sync unauthorized (401); clearing saved token");
                recordSyncStatus(context, "unauthorized", "Device push token expired (HTTP 401). Re-open app while signed in.");
                clearConfigAndCancel(context);
                return false;
            }
            if (status >= 300 && status < 400) {
                Log.w(TAG, "Push sync redirected (HTTP " + status + ") from " + backendUrl + " — check backend URL/auth wall");
                recordSyncStatus(context, "redirect_blocked", "Backend URL redirected (HTTP " + status + ") to a login wall.");
                return true;
            }
            if (status < 200 || status >= 300) {
                Log.w(TAG, "Push sync returned HTTP " + status);
                recordSyncStatus(context, "http_error", "Backend returned HTTP " + status);
                return true;
            }

            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            )) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
            }

            JSONObject response = new JSONObject(sb.toString());
            recordSyncStatus(context, "ok", "");
            JSONArray items = response.optJSONArray("items");
            long latestSeq = response.optLong("latestSeq", lastSeq);
            boolean hadFailure = false;
            long highestDeliveredSeq = lastSeq;

            if (items != null) {
                for (int i = 0; i < items.length(); i++) {
                    JSONObject item = items.optJSONObject(i);
                    if (item == null) continue;
                    long itemSeq = item.optLong("seq", 0L);
                    boolean handled = deliverItemIfNew(context, item);
                    if (!handled && !SanctuaryAlarmReceiver.canPostNotifications(context)) {
                        hadFailure = true;
                        break;
                    }
                    if (itemSeq > highestDeliveredSeq) {
                        highestDeliveredSeq = itemSeq;
                    }
                }
            }

            if (!hadFailure && (items == null || items.length() == 0)) {
                if (latestSeq > lastSeq) {
                    updateLastSeqIfHigher(context, latestSeq);
                }
            } else if (highestDeliveredSeq > lastSeq) {
                updateLastSeqIfHigher(context, highestDeliveredSeq);
            }
            return true;
        } catch (Exception e) {
            recordSyncStatus(context, "network_error", e.getMessage() != null ? e.getMessage() : "Network error");
            return true;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private static LinkedHashSet<String> loadSeenTags(SharedPreferences prefs) {
        LinkedHashSet<String> set = new LinkedHashSet<>();
        String raw = prefs.getString(KEY_SEEN_TAGS, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                String v = arr.optString(i, "");
                if (!v.isEmpty()) set.add(v);
            }
        } catch (Exception ignored) {
        }
        return set;
    }

    private static void rememberTag(Set<String> seenTags, String tag) {
        seenTags.remove(tag);
        seenTags.add(tag);
        while (seenTags.size() > MAX_SEEN_TAGS) {
            String oldest = seenTags.iterator().next();
            seenTags.remove(oldest);
        }
    }

    private static void saveSeenTags(SharedPreferences.Editor editor, Set<String> seenTags) {
        JSONArray arr = new JSONArray();
        for (String tag : seenTags) {
            arr.put(tag);
        }
        editor.putString(KEY_SEEN_TAGS, arr.toString());
    }
}

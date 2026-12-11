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

    private static final String PREFS_NAME = "sanctuary_native_push_sync";
    private static final String KEY_BACKEND_URL = "backend_url";
    private static final String KEY_DEVICE_TOKEN = "device_token";
    private static final String KEY_LAST_SEQ = "last_seq";
    private static final String KEY_SEEN_TAGS = "seen_tags";

    private static final String ACTION_SYNC_PUSH = "com.habibisanctuary.app.ACTION_SYNC_PUSH";
    private static final int SYNC_REQUEST_CODE = 94821;
    private static final long INTERVAL_NORMAL_MS = 60_000L;
    private static final long INTERVAL_POWER_SAVE_MS = 180_000L;
    private static final int MAX_SEEN_TAGS = 120;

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

    public static void saveConfigAndStart(Context context, String backendUrl, String deviceToken, long initialSeq) {
        if (context == null || !isAllowedBackendUrl(backendUrl) || deviceToken == null || deviceToken.trim().isEmpty()) {
            return;
        }
        String normalizedBase = backendUrl.trim().replaceAll("/+$", "");
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        long existingSeq = prefs.getLong(KEY_LAST_SEQ, 0L);
        String prevToken = prefs.getString(KEY_DEVICE_TOKEN, "");
        long nextSeq = deviceToken.trim().equals(prevToken) ? Math.max(existingSeq, initialSeq) : Math.max(0L, initialSeq);

        prefs.edit()
            .putString(KEY_BACKEND_URL, normalizedBase)
            .putString(KEY_DEVICE_TOKEN, deviceToken.trim())
            .putLong(KEY_LAST_SEQ, nextSeq)
            .apply();

        scheduleNext(context.getApplicationContext(), 12_000L);
    }

    public static void clearConfigAndCancel(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().clear().apply();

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
        scheduleNext(appCtx, triggerSoon ? 8_000L : getRecommendedIntervalMs(appCtx));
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
                shouldReschedule = fetchAndDeliverPending(appCtx);
            } catch (Exception ignored) {
            } finally {
                if (shouldReschedule && isConfigured(appCtx)) {
                    scheduleNext(appCtx, getRecommendedIntervalMs(appCtx));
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
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String backendUrl = prefs.getString(KEY_BACKEND_URL, "");
        String deviceToken = prefs.getString(KEY_DEVICE_TOKEN, "");
        long lastSeq = prefs.getLong(KEY_LAST_SEQ, 0L);

        if (!isAllowedBackendUrl(backendUrl) || deviceToken == null || deviceToken.trim().isEmpty()) {
            return false;
        }

        HttpURLConnection conn = null;
        try {
            String endpoint = backendUrl + "/api/push/android-pending?since=" + Uri.encode(String.valueOf(lastSeq));
            conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8_000);
            conn.setReadTimeout(10_000);
            conn.setUseCaches(false);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Authorization", "Bearer " + deviceToken.trim());

            int status = conn.getResponseCode();
            if (status == HttpURLConnection.HTTP_UNAUTHORIZED) {
                clearConfigAndCancel(context);
                return false;
            }
            if (status < 200 || status >= 300) {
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
            JSONArray items = response.optJSONArray("items");
            long latestSeq = response.optLong("latestSeq", lastSeq);
            long highestDeliveredSeq = lastSeq;

            LinkedHashSet<String> seenTags = loadSeenTags(prefs);

            if (items != null) {
                for (int i = 0; i < items.length(); i++) {
                    JSONObject item = items.optJSONObject(i);
                    if (item == null) continue;
                    long seq = item.optLong("seq", 0L);
                    if (seq > 0 && seq <= lastSeq) continue;

                    String tag = item.optString("tag", "").trim();
                    if (!tag.isEmpty() && seenTags.contains(tag)) {
                        if (seq > highestDeliveredSeq) highestDeliveredSeq = seq;
                        continue;
                    }

                    String title = item.optString("title", "Habibi Sanctuary").trim();
                    String body = item.optString("body", "You have a new update.").trim();
                    String channelId = item.optString("channelId", item.optString("type", "community"));
                    String actionUrl = item.optString("actionUrl", "/#/notifications");
                    int notifId = seq > 0
                        ? (int) (300_000L + (seq % 600_000L))
                        : (tag.isEmpty() ? (int) (System.currentTimeMillis() & 0x7fffffff) : (tag.hashCode() & 0x7fffffff));

                    SanctuaryAlarmReceiver.showHighPriorityNotification(
                        context,
                        title.isEmpty() ? "Habibi Sanctuary" : title,
                        body.isEmpty() ? "You have a new update." : body,
                        channelId,
                        actionUrl,
                        notifId
                    );

                    if (!tag.isEmpty()) {
                        rememberTag(seenTags, tag);
                    }
                    if (seq > highestDeliveredSeq) {
                        highestDeliveredSeq = seq;
                    }
                }
            }

            long finalSeq = Math.max(highestDeliveredSeq, latestSeq);
            SharedPreferences.Editor editor = prefs.edit();
            if (finalSeq != lastSeq) {
                editor.putLong(KEY_LAST_SEQ, finalSeq);
            }
            saveSeenTags(editor, seenTags);
            editor.apply();
            return true;
        } catch (Exception ignored) {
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

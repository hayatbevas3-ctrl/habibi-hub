package com.habibisanctuary.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;

import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.Iterator;
import java.util.List;

public class SanctuaryAlarmReceiver extends BroadcastReceiver {

    private static final String TAG = "SanctuaryAlarm";
    private static final String PREFS_NAME = "sanctuary_native_alarms";
    private static final String KEY_MAP = "alarms_map";

    public static final String EXTRA_KEY = "sanctuary_alarm_key";
    public static final String EXTRA_REQUEST_CODE = "sanctuary_request_code";
    public static final String EXTRA_TITLE = "sanctuary_alarm_title";
    public static final String EXTRA_BODY = "sanctuary_alarm_body";
    public static final String EXTRA_CHANNEL_ID = "sanctuary_alarm_channel";
    public static final String EXTRA_ACTION_URL = "sanctuary_action_url";
    public static final String EXTRA_PRAYER_NAME = "sanctuary_prayer_name";
    public static final String EXTRA_PRAYER_TIME = "sanctuary_prayer_time";
    public static final String EXTRA_IS_EXACT_ADHAN = "sanctuary_is_exact_adhan";
    public static final String EXTRA_ADHAN_URL = "sanctuary_adhan_url";

    private static final String[] LEGACY_CHANNELS = new String[]{
        "prayer_v2", "adhkar_v2", "tahajjud_v2", "whitedays_v2", "whitedays_v3",
        "islamicdays_v2", "ramadan_v2", "khatam_v2", "premium_v2", "noortalk_v2",
        "community_v2", "system_v2"
    };

    private static volatile boolean legacyChannelsCleaned = false;

    public static String normalizeChannelId(String rawChannelId) {
        if (rawChannelId == null || rawChannelId.trim().isEmpty()) {
            return "prayer_v4";
        }
        if ("prayer_adhan_v5".equalsIgnoreCase(rawChannelId.trim()) || "athan".equalsIgnoreCase(rawChannelId.trim())) {
            return "prayer_adhan_v5";
        }
        String c = rawChannelId.trim().toLowerCase().replaceAll("_v[2345]$", "");
        switch (c) {
            case "prayer_adhan":
                return "prayer_adhan_v5";
            case "whitedays":
            case "white_days":
                return "whitedays_v4";
            case "islamicdays":
            case "islamic_days":
            case "special_days":
                return "islamicdays_v4";
            case "ramadan":
                return "ramadan_v4";
            case "tahajjud":
                return "tahajjud_v4";
            case "khatam":
            case "khatam_video":
            case "video":
                return "khatam_v4";
            case "premium":
            case "billing":
            case "subscription":
                return "premium_v4";
            case "noortalk":
            case "feed":
            case "feed_new_post":
            case "feed_new_story":
            case "feed_follow":
            case "feed_follow_back":
            case "feed_comment":
            case "feed_reply":
            case "post_like":
            case "story_like":
            case "story_comment":
            case "follow":
            case "followers":
            case "following":
                return "noortalk_v4";
            case "market":
            case "market_listing":
            case "market_inquiry":
            case "halal_suq":
                return "market_v4";
            case "adhkar":
            case "hadith":
                return "adhkar_v4";
            case "community":
            case "chat":
            case "chat_message":
            case "chat_request":
            case "chat_request_accepted":
            case "friend_request":
                return "community_v4";
            case "system":
            case "updates":
            case "rewards":
            case "announcement":
                return "system_v4";
            case "prayer":
            case "prayers":
            case "next_prayer":
            default:
                return "prayer_v4";
        }
    }

    public static boolean isAlarmStreamChannel(String normalizedChannelId) {
        return "prayer_adhan_v5".equals(normalizedChannelId)
            || "prayer_v4".equals(normalizedChannelId)
            || "ramadan_v4".equals(normalizedChannelId)
            || "tahajjud_v4".equals(normalizedChannelId)
            || "whitedays_v4".equals(normalizedChannelId)
            || "adhkar_v4".equals(normalizedChannelId);
    }

    public static boolean isInstantMessageChannel(String normalizedChannelId) {
        return "community_v4".equals(normalizedChannelId)
            || "noortalk_v4".equals(normalizedChannelId);
    }

    private static long[] resolveVibrationPattern(String channelId) {
        if (isAlarmStreamChannel(channelId)) {
            return new long[]{0L, 480L, 180L, 480L, 180L, 480L};
        }
        if (isInstantMessageChannel(channelId)) {
            // Crisp WhatsApp-style double-pulse vibration
            return new long[]{0L, 320L, 140L, 320L};
        }
        return new long[]{0L, 360L, 160L, 360L};
    }

    private static int resolveAccentColor(String channelId) {
        if ("tahajjud_v4".equals(channelId)) return 0xFF9333EA;
        if ("whitedays_v4".equals(channelId) || "islamicdays_v4".equals(channelId) || "premium_v4".equals(channelId)) {
            return 0xFFF59E0B;
        }
        if ("market_v4".equals(channelId)) return 0xFF0D9488;
        if ("noortalk_v4".equals(channelId)) return 0xFF059669;
        return 0xFF10B981;
    }

    private static String resolveSubText(String channelId) {
        switch (channelId) {
            case "community_v4":
                return "Habibi Chat";
            case "noortalk_v4":
                return "NoorTalk";
            case "market_v4":
                return "Halal Suq";
            case "khatam_v4":
                return "Khatam Journey";
            case "tahajjud_v4":
                return "Tahajjud Alarm";
            case "ramadan_v4":
                return "Ramadan Alerts";
            case "whitedays_v4":
                return "White Days";
            case "islamicdays_v4":
                return "Islamic Calendar";
            case "adhkar_v4":
                return "Daily Adhkar";
            case "premium_v4":
                return "Sanctuary Pass";
            case "system_v4":
                return "Sanctuary Alert";
            default:
                return "Prayer & Adhan";
        }
    }

    private static Bitmap loadAppLargeIcon(Context context) {
        try {
            return BitmapFactory.decodeResource(context.getResources(), R.mipmap.ic_launcher);
        } catch (Exception ignored) {
            return null;
        }
    }

    /**
     * Briefly pulses the locked display awake so lock-screen alerts visibly light up
     * even when the phone is locked and sleeping in Doze mode.
     */
    @SuppressWarnings("deprecation")
    public static void wakeScreenBriefly(Context context) {
        if (context == null) return;
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm == null) return;
            boolean screenOn = Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT_WATCH
                ? pm.isInteractive()
                : pm.isScreenOn();
            if (screenOn) return;
            PowerManager.WakeLock screenLock = pm.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK
                    | PowerManager.ACQUIRE_CAUSES_WAKEUP
                    | PowerManager.ON_AFTER_RELEASE,
                "HabibiSanctuary::LockScreenWake"
            );
            screenLock.setReferenceCounted(false);
            screenLock.acquire(5000L);
        } catch (Exception ignored) {}
    }

    /**
     * Builds an explicit public-facing Notification clone attached via setPublicVersion(...)
     * so full title and text remain readable on the Android lock screen even when the device
     * masks sensitive notification content while locked.
     */
    public static Notification buildPublicVersion(
        Context context,
        String channelId,
        int accentColor,
        String title,
        String body,
        String category
    ) {
        return new NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_stat_sanctuary)
            .setColor(accentColor)
            .setSubText(resolveSubText(channelId))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(category)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .build();
    }

    public static Uri resolveSoundUri(String normalizedChannelId) {
        return resolveSoundUri(null, normalizedChannelId);
    }

    public static Uri resolveSoundUri(Context context, String normalizedChannelId) {
        if (context != null && "prayer_adhan_v5".equals(normalizedChannelId)) {
            return Uri.parse("android.resource://" + context.getPackageName() + "/" + R.raw.adhan_sanctuary);
        }
        Uri soundUri = RingtoneManager.getDefaultUri(
            isAlarmStreamChannel(normalizedChannelId)
                ? RingtoneManager.TYPE_ALARM
                : RingtoneManager.TYPE_NOTIFICATION
        );
        if (soundUri == null) {
            soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        }
        if (soundUri == null) {
            soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        }
        return soundUri;
    }

    public static synchronized boolean markAndCheckPrayerAdhanRecentlyFired(Context context, String prayerName) {
        return markAndCheckPrayerAdhanRecentlyFired(context, prayerName, null);
    }

    public static synchronized boolean markAndCheckPrayerAdhanRecentlyFired(Context context, String prayerName, String prayerTime) {
        if (context == null || prayerName == null || prayerName.trim().isEmpty()) return false;
        try {
            SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String cleanName = prayerName.trim().toLowerCase().replaceAll("[^a-z0-9]", "");
            String cleanTime = (prayerTime != null && !prayerTime.trim().isEmpty())
                ? "_" + prayerTime.trim().toLowerCase().replaceAll("[^a-z0-9]", "")
                : "";
            String key = "adhan_fired_" + cleanName + cleanTime;
            long now = System.currentTimeMillis();
            long last = prefs.getLong(key, 0L);
            if (last > 0L && (now - last) < 20L * 60L * 1000L) {
                return true;
            }
            prefs.edit().putLong(key, now).apply();
        } catch (Exception ignored) {}
        return false;
    }

    private static boolean isExactPrayerAlarmSlot(String alarmKey, int requestCode) {
        if (alarmKey == null || alarmKey.isEmpty() || isTestOrImmediateKey(alarmKey)) {
            return false;
        }
        if (alarmKey.startsWith("prayer-auto-")) {
            return true;
        }
        return alarmKey.startsWith("prayer-") && requestCode >= 2000 && requestCode < 2500;
    }

    private static void rollForwardPrayerAlarmIfLow(
        Context context,
        String firedKey,
        int requestCode,
        String title,
        String body,
        String channelId,
        String actionUrl,
        String prayerName,
        String prayerTime,
        boolean isExactAdhan,
        String adhanUrl
    ) {
        if (context == null || !isExactPrayerAlarmSlot(firedKey, requestCode)) return;
        try {
            Context appCtx = context.getApplicationContext();
            SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            JSONObject map = loadMap(prefs);
            long now = System.currentTimeMillis();
            int futureExactCount = 0;
            Iterator<String> keys = map.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                if (k.equals(firedKey)) continue;
                JSONObject existing = map.optJSONObject(k);
                if (existing == null) continue;
                long t = existing.optLong("triggerAtMs", 0L);
                int rc = existing.optInt("requestCode", 0);
                if (t > now + 60_000L && isExactPrayerAlarmSlot(k, rc)) {
                    futureExactCount++;
                }
            }
            if (futureExactCount >= 10) {
                return;
            }

            long nextTriggerMs = now + (24L * 60L * 60L * 1000L);
            if (prayerTime != null && prayerTime.matches(".*\\d{1,2}:\\d{2}.*")) {
                try {
                    String digits = prayerTime.replaceAll("[^0-9:]", "");
                    String[] parts = digits.split(":");
                    if (parts.length >= 2) {
                        int h = Integer.parseInt(parts[0]);
                        int m = Integer.parseInt(parts[1]);
                        if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
                            Calendar cal = Calendar.getInstance();
                            cal.setTimeInMillis(now);
                            cal.add(Calendar.DAY_OF_YEAR, 1);
                            cal.set(Calendar.HOUR_OF_DAY, h);
                            cal.set(Calendar.MINUTE, m);
                            cal.set(Calendar.SECOND, 0);
                            cal.set(Calendar.MILLISECOND, 0);
                            if (cal.getTimeInMillis() > now + 60_000L) {
                                nextTriggerMs = cal.getTimeInMillis();
                            }
                        }
                    }
                } catch (Exception ignored) {}
            }

            String safeName = (prayerName != null && !prayerName.trim().isEmpty())
                ? prayerName.trim().toLowerCase().replaceAll("[^a-z0-9]", "")
                : String.valueOf(requestCode);
            long dayBucket = nextTriggerMs / (24L * 60L * 60L * 1000L);
            String autoKey = "prayer-auto-" + safeName + "-" + dayBucket;
            if (map.has(autoKey)) {
                return;
            }
            int autoReqCode = 70000 + Math.abs(autoKey.hashCode() % 9000);

            JSONObject clone = new JSONObject();
            clone.put("key", autoKey);
            clone.put("requestCode", autoReqCode);
            clone.put("triggerAtMs", nextTriggerMs);
            clone.put("title", title);
            clone.put("body", body);
            clone.put("channelId", channelId);
            clone.put("actionUrl", actionUrl != null ? actionUrl : "/#/prayers");
            clone.put("prayerName", prayerName != null ? prayerName : "");
            clone.put("prayerTime", prayerTime != null ? prayerTime : "");
            clone.put("isExactPrayerAdhan", isExactAdhan);
            clone.put("adhanUrl", adhanUrl != null ? adhanUrl : "");
            clone.put("skipGap", true);

            JSONArray arr = new JSONArray();
            arr.put(clone);
            scheduleAlarmList(appCtx, arr);
            Log.i(TAG, "Auto-rolled exact prayer alarm key=" + autoKey + " prayer=" + prayerName + " remaining=" + futureExactCount);
        } catch (Exception e) {
            Log.w(TAG, "Failed rolling forward prayer alarm key=" + firedKey, e);
        }
    }

    public static void ensureAllChannels(Context context) {
        if (context == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !legacyChannelsCleaned) {
            legacyChannelsCleaned = true;
            try {
                NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    for (String oldId : LEGACY_CHANNELS) {
                        if (nm.getNotificationChannel(oldId) != null) {
                            nm.deleteNotificationChannel(oldId);
                        }
                    }
                }
            } catch (Exception ignored) {}
        }
        ensureChannel(context, "prayer_adhan_v5");
        ensureChannel(context, "prayer_v4");
        ensureChannel(context, "adhkar_v4");
        ensureChannel(context, "tahajjud_v4");
        ensureChannel(context, "whitedays_v4");
        ensureChannel(context, "islamicdays_v4");
        ensureChannel(context, "ramadan_v4");
        ensureChannel(context, "khatam_v4");
        ensureChannel(context, "premium_v4");
        ensureChannel(context, "noortalk_v4");
        ensureChannel(context, "community_v4");
        ensureChannel(context, "market_v4");
        ensureChannel(context, "system_v4");
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;

        PowerManager.WakeLock wakeLock = null;
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "HabibiSanctuary::AlarmWakeLock");
                wakeLock.acquire(15000L);
            }
        } catch (Exception ignored) {}

        try {
            String alarmKey = intent.getStringExtra(EXTRA_KEY);
            int requestCode = intent.getIntExtra(EXTRA_REQUEST_CODE, (int) (System.currentTimeMillis() & 0x7FFFFFFF));
            String title = intent.getStringExtra(EXTRA_TITLE);
            String body = intent.getStringExtra(EXTRA_BODY);
            String channelId = normalizeChannelId(intent.getStringExtra(EXTRA_CHANNEL_ID));
            String actionUrl = intent.getStringExtra(EXTRA_ACTION_URL);
            String prayerName = intent.getStringExtra(EXTRA_PRAYER_NAME);
            String prayerTime = intent.getStringExtra(EXTRA_PRAYER_TIME);
            boolean isExactAdhan = intent.getBooleanExtra(EXTRA_IS_EXACT_ADHAN, false);
            String adhanUrl = intent.getStringExtra(EXTRA_ADHAN_URL);

            if (title == null || title.trim().isEmpty()) {
                title = "Habibi Sanctuary Reminder";
            }
            if (body == null) {
                body = "";
            }

            if (!canPostNotifications(context)) {
                Log.w(TAG, "Cannot display alarm '" + alarmKey + "' because POST_NOTIFICATIONS or OS notifications are disabled.");
                if (alarmKey != null && !alarmKey.isEmpty()) {
                    removeAlarmFromPrefs(context, alarmKey);
                }
                return;
            }

            ensureChannel(context, channelId);

            boolean isTestAlarm = isTestOrImmediateKey(alarmKey);
            if (isExactAdhan || "tahajjud_v4".equals(channelId)) {
                if (isExactAdhan && !isTestAlarm && prayerName != null && !prayerName.trim().isEmpty()) {
                    if (markAndCheckPrayerAdhanRecentlyFired(context, prayerName, prayerTime)) {
                        Log.i(TAG, "Skipping duplicate Adhan within 20m for prayer=" + prayerName + " time=" + prayerTime);
                        if (alarmKey != null && !alarmKey.isEmpty()) {
                            removeAlarmFromPrefs(context, alarmKey);
                        }
                        rollForwardPrayerAlarmIfLow(
                            context, alarmKey, requestCode, title, body, channelId, actionUrl, prayerName, prayerTime, isExactAdhan, adhanUrl
                        );
                        return;
                    }
                }
                try {
                    Intent serviceIntent = new Intent(context, SanctuaryAdhanService.class);
                    serviceIntent.setAction(SanctuaryAdhanService.ACTION_PLAY_ADHAN);
                    serviceIntent.putExtra(EXTRA_TITLE, title);
                    serviceIntent.putExtra(EXTRA_BODY, body);
                    serviceIntent.putExtra(EXTRA_CHANNEL_ID, isExactAdhan ? "prayer_adhan_v5" : channelId);
                    serviceIntent.putExtra(EXTRA_ACTION_URL, actionUrl);
                    serviceIntent.putExtra(EXTRA_PRAYER_NAME, prayerName);
                    serviceIntent.putExtra(EXTRA_PRAYER_TIME, prayerTime);
                    serviceIntent.putExtra(EXTRA_IS_EXACT_ADHAN, isExactAdhan);
                    serviceIntent.putExtra(EXTRA_ADHAN_URL, adhanUrl);
                    ContextCompat.startForegroundService(context, serviceIntent);
                    Log.i(TAG, "Started SanctuaryAdhanService key=" + alarmKey + " prayer=" + prayerName);
                    SanctuaryPushSyncReceiver.recordAlertShownNow(context);
                    if (alarmKey != null && !alarmKey.isEmpty()) {
                        removeAlarmFromPrefs(context, alarmKey);
                    }
                    rollForwardPrayerAlarmIfLow(
                        context, alarmKey, requestCode, title, body, channelId, actionUrl, prayerName, prayerTime, isExactAdhan, adhanUrl
                    );
                    return;
                } catch (Exception fgErr) {
                    Log.w(TAG, "Foreground Adhan service unavailable in background; falling back to bundled Adhan notification.", fgErr);
                    if (isExactAdhan) {
                        channelId = "prayer_adhan_v5";
                        ensureChannel(context, channelId);
                    }
                }
            }

            boolean isTahajjud = "tahajjud_v4".equals(channelId);
            String resolvedActionUrl = actionUrl;
            if (isTahajjud && (resolvedActionUrl == null || !resolvedActionUrl.contains("tahajjud="))) {
                resolvedActionUrl = "/?tahajjud=ringing&time=" + Uri.encode(prayerTime != null ? prayerTime : "") + "#/resources?resId=adhkar&category=sleep";
            }

            Intent launchIntent = new Intent(context, MainActivity.class);
            launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            if (resolvedActionUrl != null && !resolvedActionUrl.trim().isEmpty()) {
                launchIntent.putExtra(EXTRA_ACTION_URL, resolvedActionUrl);
            }
            launchIntent.putExtra(EXTRA_CHANNEL_ID, channelId);
            if (prayerName != null) {
                launchIntent.putExtra(EXTRA_PRAYER_NAME, prayerName);
            }
            if (prayerTime != null) {
                launchIntent.putExtra(EXTRA_PRAYER_TIME, prayerTime);
            }
            launchIntent.putExtra(EXTRA_IS_EXACT_ADHAN, isExactAdhan);

            PendingIntent contentPendingIntent = PendingIntent.getActivity(
                context,
                requestCode,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            Uri soundUri = resolveSoundUri(context, channelId);

            boolean isWhiteDay = "whitedays_v4".equals(channelId);
            boolean isIslamicDay = "islamicdays_v4".equals(channelId);
            int accentColor = resolveAccentColor(channelId);
            String category = isAlarmStreamChannel(channelId)
                ? NotificationCompat.CATEGORY_ALARM
                : (isInstantMessageChannel(channelId) ? NotificationCompat.CATEGORY_MESSAGE : NotificationCompat.CATEGORY_REMINDER);

            Notification publicNotif = buildPublicVersion(
                context,
                channelId,
                accentColor,
                title,
                body,
                category
            );

            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelId)
                .setSmallIcon(R.drawable.ic_stat_sanctuary)
                .setColor(accentColor)
                .setSubText(resolveSubText(channelId))
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(category)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPublicVersion(publicNotif)
                .setShowWhen(true)
                .setWhen(System.currentTimeMillis())
                .setAutoCancel(true)
                .setVibrate(resolveVibrationPattern(channelId))
                .setDefaults(NotificationCompat.DEFAULT_LIGHTS)
                .setContentIntent(contentPendingIntent);

            Bitmap largeIcon = loadAppLargeIcon(context);
            if (largeIcon != null) {
                builder.setLargeIcon(largeIcon);
            }

            boolean isWhiteDaySuhoorAlarm = isWhiteDay && title.toLowerCase().contains("white day fast");
            boolean isPriorityMorningEvening = "adhkar_v4".equals(channelId);
            boolean isExactPrayerSlot = isExactPrayerAlarmSlot(alarmKey, requestCode);
            if (isExactAdhan || isExactPrayerSlot || isTahajjud || isWhiteDaySuhoorAlarm || isPriorityMorningEvening) {
                builder.setFullScreenIntent(contentPendingIntent, true);
            }

            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O && soundUri != null) {
                builder.setSound(soundUri);
            }

            if (isTahajjud) {
                Intent snoozeIntent = new Intent(context, SanctuaryAdhanService.class);
                snoozeIntent.setAction(SanctuaryAdhanService.ACTION_SNOOZE_TAHAJJUD);
                snoozeIntent.putExtra(EXTRA_REQUEST_CODE, requestCode);
                if (adhanUrl != null) {
                    snoozeIntent.putExtra(EXTRA_ADHAN_URL, adhanUrl);
                }
                PendingIntent snoozePi = PendingIntent.getService(
                    context,
                    requestCode + 100006,
                    snoozeIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                builder.addAction(0, "Snooze 10m", snoozePi);
                builder.addAction(0, "Tahajjud Duas", contentPendingIntent);
            } else if ("adhkar_v4".equals(channelId)) {
                String listenUrl = (resolvedActionUrl != null && !resolvedActionUrl.trim().isEmpty())
                    ? (resolvedActionUrl.contains("autoplay=") ? resolvedActionUrl : (resolvedActionUrl.contains("?") ? resolvedActionUrl + "&autoplay=true" : resolvedActionUrl + "?autoplay=true"))
                    : "/#/resources?resId=adhkar&category=morning&autoplay=true";
                Intent listenIntent = new Intent(context, MainActivity.class);
                listenIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                listenIntent.putExtra(EXTRA_ACTION_URL, listenUrl);
                PendingIntent listenPi = PendingIntent.getActivity(
                    context,
                    requestCode + 100001,
                    listenIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                builder.addAction(0, "Listen Adhkar", listenPi);
            } else if ("prayer_v4".equals(channelId) && isExactAdhan) {
                String adhanActionUrl = (prayerName != null && !prayerName.trim().isEmpty())
                    ? "/?athan=" + Uri.encode(prayerName) + "&time=" + Uri.encode(prayerTime != null ? prayerTime : "") + "&autoplay=true#/adhan"
                    : "/#/adhan";
                Intent adhanIntent = new Intent(context, MainActivity.class);
                adhanIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                adhanIntent.putExtra(EXTRA_ACTION_URL, adhanActionUrl);
                PendingIntent adhanPi = PendingIntent.getActivity(
                    context,
                    requestCode + 100002,
                    adhanIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                builder.addAction(0, "Listen Adhan", adhanPi);
            } else if ("khatam_v4".equals(channelId)) {
                String khatamUrl = (actionUrl != null && !actionUrl.trim().isEmpty()) ? actionUrl : "/#/khatam";
                Intent khatamIntent = new Intent(context, MainActivity.class);
                khatamIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                khatamIntent.putExtra(EXTRA_ACTION_URL, khatamUrl);
                PendingIntent khatamPi = PendingIntent.getActivity(
                    context,
                    requestCode + 100003,
                    khatamIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                builder.addAction(0, "Watch Video", khatamPi);
            } else if ("premium_v4".equals(channelId)) {
                Intent premiumIntent = new Intent(context, MainActivity.class);
                premiumIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                premiumIntent.putExtra(EXTRA_ACTION_URL, "/#/premium");
                PendingIntent premiumPi = PendingIntent.getActivity(
                    context,
                    requestCode + 100004,
                    premiumIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                builder.addAction(0, "View Plans", premiumPi);
            } else if ("noortalk_v4".equals(channelId)) {
                String feedUrl = (actionUrl != null && !actionUrl.trim().isEmpty()) ? actionUrl : "/#/feed";
                Intent feedIntent = new Intent(context, MainActivity.class);
                feedIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                feedIntent.putExtra(EXTRA_ACTION_URL, feedUrl);
                PendingIntent feedPi = PendingIntent.getActivity(
                    context,
                    requestCode + 100005,
                    feedIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                builder.addAction(0, "Open NoorTalk", feedPi);
            } else if ("market_v4".equals(channelId)) {
                builder.addAction(0, "Open Halal Suq", contentPendingIntent);
            } else if ("community_v4".equals(channelId)) {
                builder.addAction(0, "Open Chat", contentPendingIntent);
            } else if (isWhiteDay || isIslamicDay) {
                builder.addAction(0, "Hijri Calendar", contentPendingIntent);
            }

            wakeScreenBriefly(context);
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(requestCode, builder.build());
                Log.i(TAG, "Displayed alarm notification key=" + alarmKey + " channel=" + channelId + " req=" + requestCode);
                SanctuaryPushSyncReceiver.recordAlertShownNow(context);
            } else {
                Log.e(TAG, "NotificationManager was null for alarm key=" + alarmKey);
            }

            if (alarmKey != null && !alarmKey.isEmpty()) {
                removeAlarmFromPrefs(context, alarmKey);
            }
            rollForwardPrayerAlarmIfLow(
                context, alarmKey, requestCode, title, body, channelId, actionUrl, prayerName, prayerTime, isExactAdhan, adhanUrl
            );
        } catch (Exception e) {
            Log.e(TAG, "Failed handling alarm broadcast", e);
        } finally {
            try {
                if (wakeLock != null && wakeLock.isHeld()) {
                    wakeLock.release();
                }
            } catch (Exception ignored) {}
        }
    }

    private static final long MIN_ALARM_GAP_MS = 5L * 60L * 1000L; // 5 minutes between non-exact reminders

    public static boolean canPostNotifications(Context context) {
        if (context == null) return false;
        Context appCtx = context.getApplicationContext();
        if (Build.VERSION.SDK_INT >= 33) {
            if (ContextCompat.checkSelfPermission(appCtx, "android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                return false;
            }
        }
        try {
            return NotificationManagerCompat.from(appCtx).areNotificationsEnabled();
        } catch (Exception e) {
            Log.w(TAG, "areNotificationsEnabled check failed", e);
            return true;
        }
    }

    public static int getSavedAlarmsCount(Context context) {
        if (context == null) return 0;
        try {
            SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            JSONObject map = loadMap(prefs);
            long now = System.currentTimeMillis();
            int count = 0;
            Iterator<String> keys = map.keys();
            while (keys.hasNext()) {
                JSONObject item = map.optJSONObject(keys.next());
                if (item != null && item.optLong("triggerAtMs", 0L) > now) {
                    count++;
                }
            }
            return count;
        } catch (Exception e) {
            return 0;
        }
    }

    public static JSONObject getChannelDiagnostics(Context context) {
        JSONObject out = new JSONObject();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context == null) {
            return out;
        }
        try {
            NotificationManager nm = (NotificationManager) context.getApplicationContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return out;
            String[] ids = new String[]{
                "prayer_adhan_v5", "prayer_v4", "tahajjud_v4", "adhkar_v4",
                "whitedays_v4", "islamicdays_v4", "ramadan_v4", "khatam_v4",
                "premium_v4", "noortalk_v4", "community_v4", "market_v4", "system_v4"
            };
            for (String id : ids) {
                NotificationChannel ch = nm.getNotificationChannel(id);
                if (ch != null) {
                    JSONObject info = new JSONObject();
                    info.put("importance", ch.getImportance());
                    info.put("hasSound", ch.getSound() != null);
                    info.put("soundUri", ch.getSound() != null ? ch.getSound().toString() : "");
                    out.put(id, info);
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "getChannelDiagnostics failed", e);
        }
        return out;
    }

    public static boolean isTestOrImmediateKey(String key) {
        if (key == null) return false;
        String lower = key.toLowerCase();
        return lower.startsWith("test-")
            || lower.contains("-test-")
            || lower.startsWith("tahajjud-snooze-")
            || lower.startsWith("prayer-test-")
            || lower.startsWith("adhkar-test-")
            || lower.startsWith("ramadan-test-")
            || lower.startsWith("whitedays-test-")
            || lower.startsWith("inactivity-");
    }

    public static int scheduleAlarmList(Context context, JSONArray alarmsArray) {
        if (context == null || alarmsArray == null) return 0;
        ensureAllChannels(context);
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        JSONObject map = loadMap(prefs);
        long now = System.currentTimeMillis();
        pruneExpired(map, now);

        List<Long> occupiedTimes = new ArrayList<>();
        Iterator<String> existingKeys = map.keys();
        while (existingKeys.hasNext()) {
            String ek = existingKeys.next();
            JSONObject existing = map.optJSONObject(ek);
            if (existing != null) {
                long t = existing.optLong("triggerAtMs", 0L);
                if (t > now) occupiedTimes.add(t);
            }
        }

        int scheduledCount = 0;
        for (int i = 0; i < alarmsArray.length(); i++) {
            JSONObject item = alarmsArray.optJSONObject(i);
            if (item == null) continue;
            String key = item.optString("key", "").trim();
            long triggerAtMs = item.optLong("triggerAtMs", 0L);
            if (key.isEmpty() || triggerAtMs <= now) continue;

            try {
                boolean isExactAdhan = item.optBoolean("isExactPrayerAdhan", false);
                boolean skipGap = isExactAdhan
                    || key.startsWith("prayer-")
                    || item.optBoolean("skipGap", false)
                    || isTestOrImmediateKey(key);
                if (!skipGap) {
                    int guard = 0;
                    while (guard < 4) {
                        boolean collision = false;
                        for (Long occ : occupiedTimes) {
                            if (Math.abs(triggerAtMs - occ) < MIN_ALARM_GAP_MS) {
                                collision = true;
                                break;
                            }
                        }
                        if (!collision) break;
                        triggerAtMs += MIN_ALARM_GAP_MS;
                        guard++;
                    }
                    item.put("triggerAtMs", triggerAtMs);
                }
                occupiedTimes.add(triggerAtMs);

                int requestCode = item.optInt("requestCode", stableRequestCode(key));
                item.put("requestCode", requestCode);
                item.put("channelId", normalizeChannelId(item.optString("channelId", "prayer_v4")));
                map.put(key, item);
                if (schedulePlatformAlarm(context, item)) {
                    scheduledCount++;
                }
            } catch (Exception e) {
                Log.e(TAG, "Failed scheduling alarm item key=" + key, e);
            }
        }

        prefs.edit().putString(KEY_MAP, map.toString()).apply();
        Log.i(TAG, "Scheduled " + scheduledCount + "/" + alarmsArray.length() + " native alarms (total saved=" + map.length() + ")");
        return scheduledCount;
    }

    public static void cancelByPrefix(Context context, String prefix) {
        if (context == null || prefix == null || prefix.isEmpty()) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        JSONObject map = loadMap(prefs);
        List<String> keysToRemove = new ArrayList<>();

        Iterator<String> keys = map.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            if (key.startsWith(prefix)) {
                JSONObject item = map.optJSONObject(key);
                int reqCode = item != null ? item.optInt("requestCode", stableRequestCode(key)) : stableRequestCode(key);
                cancelPlatformAlarm(context, key, reqCode);
                keysToRemove.add(key);
            }
        }

        for (String k : keysToRemove) {
            map.remove(k);
        }
        prefs.edit().putString(KEY_MAP, map.toString()).apply();
    }

    public static void rescheduleSavedAlarms(Context context) {
        if (context == null) return;
        try {
            ensureAllChannels(context);
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            JSONObject map = loadMap(prefs);
            long now = System.currentTimeMillis();

            Iterator<String> keys = map.keys();
            List<String> expired = new ArrayList<>();
            while (keys.hasNext()) {
                String key = keys.next();
                JSONObject item = map.optJSONObject(key);
                if (item == null || item.optLong("triggerAtMs", 0L) <= now) {
                    expired.add(key);
                    continue;
                }
                schedulePlatformAlarm(context, item);
            }

            for (String k : expired) {
                map.remove(k);
            }
            prefs.edit().putString(KEY_MAP, map.toString()).apply();
            ensureInactivityChainIfMissing(context);
        } catch (Exception ignored) {}
    }

    private static final String KEY_LAST_ACTIVE_MS = "last_app_active_ms";
    private static final String INACTIVITY_PREFIX = "inactivity-d";

    private static long adjustToDaytimeHour(long rawTriggerMs) {
        Calendar cal = Calendar.getInstance();
        cal.setTimeInMillis(rawTriggerMs);
        int hour = cal.get(Calendar.HOUR_OF_DAY);
        if (hour < 10) {
            cal.set(Calendar.HOUR_OF_DAY, 10);
            cal.set(Calendar.MINUTE, 30);
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
        } else if (hour >= 20) {
            cal.add(Calendar.DAY_OF_YEAR, 1);
            cal.set(Calendar.HOUR_OF_DAY, 10);
            cal.set(Calendar.MINUTE, 30);
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
        }
        return cal.getTimeInMillis();
    }

    public static void recordAppActivityAndResetInactivityAlarms(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        try {
            long now = System.currentTimeMillis();
            SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putLong(KEY_LAST_ACTIVE_MS, now).apply();
            scheduleInactivityChainFrom(appCtx, now);
        } catch (Exception e) {
            Log.w(TAG, "Failed resetting inactivity alarms", e);
        }
    }

    public static void ensureInactivityChainIfMissing(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        try {
            SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            JSONObject map = loadMap(prefs);
            long now = System.currentTimeMillis();
            boolean hasFutureInactivity = false;
            Iterator<String> keys = map.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                if (k.startsWith(INACTIVITY_PREFIX)) {
                    JSONObject item = map.optJSONObject(k);
                    if (item != null && item.optLong("triggerAtMs", 0L) > now) {
                        hasFutureInactivity = true;
                        break;
                    }
                }
            }
            if (!hasFutureInactivity) {
                long anchorMs = prefs.getLong(KEY_LAST_ACTIVE_MS, now);
                if (anchorMs <= 0L || anchorMs > now) anchorMs = now;
                scheduleInactivityChainFrom(appCtx, anchorMs);
            }
        } catch (Exception e) {
            Log.w(TAG, "Failed ensuring inactivity chain", e);
        }
    }

    private static void scheduleInactivityChainFrom(Context appCtx, long baseActiveMs) {
        cancelByPrefix(appCtx, INACTIVITY_PREFIX);
        long now = System.currentTimeMillis();
        long dayMs = 24L * 60L * 60L * 1000L;

        Object[][] tiers = new Object[][]{
            { 2, 88002, "We Miss You in Habibi Sanctuary 💚",
              "Assalamu Alaikum! It's been a couple of days — come take a peaceful 2-minute pause for Quran, Adhkar, and daily reminders.",
              "system_v4", "/#/home" },
            { 4, 88004, "Come Join the Ummah Today 🤝",
              "Your brothers and sisters are sharing reflections, du'as, and inspiration on NoorTalk right now. Drop by and say Salam!",
              "community_v4", "/#/feed" },
            { 7, 88007, "Your Sanctuary Is Missing You 🌙",
              "It's been a week! Even one verse of Quran or a quick Istighfar brings light to the heart. Come home to the Ummah.",
              "community_v4", "/#/quran" },
            { 14, 88014, "Assalamu Alaikum — We Still Miss You 🕊️",
              "Our doors are always open. Rejoin your Ummah circle for daily prayers, Khatam videos, and uplifting reminders.",
              "system_v4", "/#/home" },
            { 21, 88021, "A Gentle Salam From Your Ummah ✨",
              "Whenever you're ready for peace, prayer reminders, and inspiring reflections, Habibi Sanctuary is right here for you.",
              "community_v4", "/#/feed" },
            { 30, 88030, "We Saved Your Seat in the Sanctuary 💚",
              "It's been a month — reconnect with the Quran, daily Adhkar, and the global Muslim community today.",
              "community_v4", "/#/home" }
        };

        JSONArray arr = new JSONArray();
        for (Object[] tier : tiers) {
            int days = (Integer) tier[0];
            int reqCode = (Integer) tier[1];
            long targetMs = adjustToDaytimeHour(baseActiveMs + (days * dayMs));
            if (targetMs <= now + (60L * 1000L)) {
                continue;
            }
            try {
                JSONObject item = new JSONObject();
                item.put("key", INACTIVITY_PREFIX + days);
                item.put("requestCode", reqCode);
                item.put("triggerAtMs", targetMs);
                item.put("title", (String) tier[2]);
                item.put("body", (String) tier[3]);
                item.put("channelId", (String) tier[4]);
                item.put("actionUrl", (String) tier[5]);
                item.put("isExactPrayerAdhan", false);
                item.put("skipGap", true);
                arr.put(item);
            } catch (Exception ignored) {}
        }
        if (arr.length() > 0) {
            scheduleAlarmList(appCtx, arr);
        }
    }

    private static boolean schedulePlatformAlarm(Context context, JSONObject item) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) {
            Log.e(TAG, "AlarmManager unavailable");
            return false;
        }

        String key = item.optString("key", "");
        long triggerAtMs = item.optLong("triggerAtMs", 0L);
        int requestCode = item.optInt("requestCode", stableRequestCode(key));
        String channelId = normalizeChannelId(item.optString("channelId", "prayer_v4"));
        String actionUrl = item.optString("actionUrl", "/#/notifications");
        boolean isExactAdhan = item.optBoolean("isExactPrayerAdhan", false);
        boolean isTest = isTestOrImmediateKey(key);

        Intent intent = new Intent(context, SanctuaryAlarmReceiver.class);
        intent.setAction("com.habibisanctuary.app.ACTION_ALARM_" + key);
        intent.putExtra(EXTRA_KEY, key);
        intent.putExtra(EXTRA_REQUEST_CODE, requestCode);
        intent.putExtra(EXTRA_TITLE, item.optString("title", "Habibi Sanctuary"));
        intent.putExtra(EXTRA_BODY, item.optString("body", ""));
        intent.putExtra(EXTRA_CHANNEL_ID, channelId);
        intent.putExtra(EXTRA_ACTION_URL, actionUrl);
        intent.putExtra(EXTRA_PRAYER_NAME, item.optString("prayerName", ""));
        intent.putExtra(EXTRA_PRAYER_TIME, item.optString("prayerTime", ""));
        intent.putExtra(EXTRA_IS_EXACT_ADHAN, isExactAdhan);
        intent.putExtra(EXTRA_ADHAN_URL, item.optString("adhanUrl", ""));

        PendingIntent pi = PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        boolean isInactivity = key.startsWith(INACTIVITY_PREFIX);
        boolean isExactPrayerSlot = isExactPrayerAlarmSlot(key, requestCode);
        boolean useAlarmClock = isExactAdhan
            || isExactPrayerSlot
            || (isTest && !isInactivity)
            || "prayer_adhan_v5".equals(channelId)
            || "tahajjud_v4".equals(channelId)
            || "ramadan_v4".equals(channelId);
        Intent showIntent = new Intent(context, MainActivity.class);
        showIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        showIntent.putExtra(EXTRA_ACTION_URL, actionUrl);
        PendingIntent showPi = PendingIntent.getActivity(
            context,
            requestCode + 500000,
            showIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        try {
            boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarmManager.canScheduleExactAlarms();
            if (useAlarmClock && canExact && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                alarmManager.setAlarmClock(new AlarmManager.AlarmClockInfo(triggerAtMs, showPi), pi);
                if (isTest) {
                    Log.i(TAG, "Test alarm scheduled via setAlarmClock key=" + key + " in " + ((triggerAtMs - System.currentTimeMillis()) / 1000) + "s");
                }
                return true;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                if (canExact) {
                    alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                } else {
                    alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                    Log.w(TAG, "Exact alarm permission not granted; scheduled inexact idle alarm key=" + key);
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            } else {
                alarmManager.setExact(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            }
            return true;
        } catch (SecurityException se) {
            Log.w(TAG, "SecurityException scheduling exact alarm key=" + key + "; falling back to setAndAllowWhileIdle", se);
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                } else {
                    alarmManager.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                }
                return true;
            } catch (Exception fallbackErr) {
                Log.e(TAG, "Fallback alarm schedule failed key=" + key, fallbackErr);
                return false;
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed scheduling alarm key=" + key, e);
            return false;
        }
    }

    private static void cancelPlatformAlarm(Context context, String key, int requestCode) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) return;
        Intent intent = new Intent(context, SanctuaryAlarmReceiver.class);
        intent.setAction("com.habibisanctuary.app.ACTION_ALARM_" + key);
        PendingIntent pi = PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
        );
        if (pi != null) {
            alarmManager.cancel(pi);
            pi.cancel();
        }
    }

    public static void ensureChannel(Context context, String rawChannelId) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context == null) return;
        String channelId = normalizeChannelId(rawChannelId);
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (nm.getNotificationChannel(channelId) != null) return;

        String name;
        String desc;
        switch (channelId) {
            case "prayer_adhan_v5":
                name = "Exact Prayer Adhan Call";
                desc = "Full loud Call to Prayer (Adhan) alarm when each prayer enters";
                break;
            case "ramadan_v4":
                name = "Ramadan Suhoor & Iftar";
                desc = "Loud Suhoor, Imsak, Golden Iftar Dua, and Taraweeh background alerts";
                break;
            case "tahajjud_v4":
                name = "Tahajjud & Night Vigil";
                desc = "Loud last third of the night prayer wake-up alarms";
                break;
            case "whitedays_v4":
                name = "White Days (Ayyam al-Beed) Alarms";
                desc = "Loud alarm-priority reminders for the 13th, 14th, and 15th of each Hijri month";
                break;
            case "islamicdays_v4":
                name = "Special Islamic Days & New Months";
                desc = "Loud alerts for Ashura, Rajab, Sha'ban, Ramadan, Arafah, and Eids";
                break;
            case "adhkar_v4":
                name = "Daily Adhkar & Duas";
                desc = "Loud morning, evening, and bedtime remembrance alerts";
                break;
            case "community_v4":
                name = "Habibi Chat & Messages";
                desc = "Loud instant WhatsApp-style alerts for direct messages, group chats, and friend requests";
                break;
            case "market_v4":
                name = "Halal Suq Marketplace";
                desc = "Loud alerts for new Halal Suq products and buyer/seller inquiries";
                break;
            case "khatam_v4":
                name = "Khatam Journey & Videos";
                desc = "Loud alerts for Khatam Journey reminders, Tafsir, and Quran recitation videos";
                break;
            case "premium_v4":
                name = "Premium & Sanctuary Pass";
                desc = "Loud alerts for Sanctuary Pass activations, renewals, and perks";
                break;
            case "noortalk_v4":
                name = "NoorTalk Posts, Stories & Replies";
                desc = "Loud instant alerts for NoorTalk posts, stories, comments, likes, and followers";
                break;
            case "system_v4":
                name = "Sanctuary Announcements & Rewards";
                desc = "Loud alerts for sanctuary announcements, Hasanat rewards, and important updates";
                break;
            default:
                name = "Prayer & Adhan Alarms";
                desc = "Loud exact prayer time Adhan and 15-minute advance alerts";
                break;
        }

        NotificationChannel channel = new NotificationChannel(channelId, name, NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription(desc);
        channel.enableLights(true);
        channel.setLightColor(resolveAccentColor(channelId));
        channel.enableVibration(true);
        channel.setVibrationPattern(resolveVibrationPattern(channelId));
        channel.setShowBadge(true);
        channel.setBypassDnd(isAlarmStreamChannel(channelId));
        channel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);

        Uri soundUri = resolveSoundUri(context, channelId);
        if (soundUri != null) {
            int usage;
            if (isAlarmStreamChannel(channelId)) {
                usage = AudioAttributes.USAGE_ALARM;
            } else if (isInstantMessageChannel(channelId)) {
                usage = AudioAttributes.USAGE_NOTIFICATION_COMMUNICATION_INSTANT;
            } else {
                usage = AudioAttributes.USAGE_NOTIFICATION_EVENT;
            }
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(usage)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
            channel.setSound(soundUri, attrs);
        }
        nm.createNotificationChannel(channel);
    }

    private static JSONObject loadMap(SharedPreferences prefs) {
        try {
            String raw = prefs.getString(KEY_MAP, "{}");
            return new JSONObject(raw != null ? raw : "{}");
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    private static void removeAlarmFromPrefs(Context context, String key) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        JSONObject map = loadMap(prefs);
        if (map.has(key)) {
            map.remove(key);
            prefs.edit().putString(KEY_MAP, map.toString()).apply();
        }
    }

    private static void pruneExpired(JSONObject map, long now) {
        List<String> expired = new ArrayList<>();
        Iterator<String> keys = map.keys();
        while (keys.hasNext()) {
            String k = keys.next();
            JSONObject item = map.optJSONObject(k);
            if (item == null || item.optLong("triggerAtMs", 0L) <= now) {
                expired.add(k);
            }
        }
        for (String k : expired) {
            map.remove(k);
        }
    }

    private static int stableRequestCode(String key) {
        return 10000 + Math.abs(key.hashCode() % 800000);
    }

    public static boolean showHighPriorityNotification(
        Context context,
        String title,
        String body,
        String rawChannelId,
        String actionUrl,
        int notifId
    ) {
        if (context == null) return false;
        Context appCtx = context.getApplicationContext();
        try {
            if (!canPostNotifications(appCtx)) {
                Log.w(TAG, "showHighPriorityNotification blocked: notifications disabled or POST_NOTIFICATIONS missing");
                return false;
            }
            String channelId = normalizeChannelId(rawChannelId);
            ensureChannel(appCtx, channelId);

            int requestCode = notifId > 0 ? notifId : (int) (System.currentTimeMillis() & 0x7FFFFFFF);
            String safeActionUrl = (actionUrl != null && !actionUrl.trim().isEmpty())
                ? actionUrl.trim()
                : "/#/notifications";

            Intent launchIntent = new Intent(appCtx, MainActivity.class);
            launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            launchIntent.putExtra(EXTRA_ACTION_URL, safeActionUrl);
            launchIntent.putExtra(EXTRA_CHANNEL_ID, channelId);

            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                piFlags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent pi = PendingIntent.getActivity(appCtx, requestCode, launchIntent, piFlags);

            boolean isAlarmChannel = isAlarmStreamChannel(channelId);
            boolean isCommunity = "community_v4".equals(channelId);
            boolean isNoorTalk = "noortalk_v4".equals(channelId);
            String category = isAlarmChannel
                ? NotificationCompat.CATEGORY_ALARM
                : ((isCommunity || isNoorTalk) ? NotificationCompat.CATEGORY_MESSAGE : NotificationCompat.CATEGORY_REMINDER);
            Uri soundUri = resolveSoundUri(appCtx, channelId);

            String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "Habibi Sanctuary";
            String safeBody = body != null ? body : "";
            int accentColor = resolveAccentColor(channelId);

            Notification publicNotif = buildPublicVersion(
                appCtx,
                channelId,
                accentColor,
                safeTitle,
                safeBody,
                category
            );

            NotificationCompat.Builder builder = new NotificationCompat.Builder(appCtx, channelId)
                .setSmallIcon(R.drawable.ic_stat_sanctuary)
                .setColor(accentColor)
                .setSubText(resolveSubText(channelId))
                .setContentTitle(safeTitle)
                .setContentText(safeBody)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(safeBody))
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(category)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPublicVersion(publicNotif)
                .setShowWhen(true)
                .setWhen(System.currentTimeMillis())
                .setAutoCancel(true)
                .setVibrate(resolveVibrationPattern(channelId))
                .setDefaults(NotificationCompat.DEFAULT_LIGHTS)
                .setContentIntent(pi);

            if ("prayer_adhan_v5".equals(channelId)) {
                builder.setFullScreenIntent(pi, true);
            }

            Bitmap largeIcon = loadAppLargeIcon(appCtx);
            if (largeIcon != null) {
                builder.setLargeIcon(largeIcon);
            }

            if ("tahajjud_v4".equals(channelId)) {
                builder.addAction(0, "Tahajjud Duas", pi);
            } else if ("prayer_v4".equals(channelId) || "prayer_adhan_v5".equals(channelId)) {
                builder.addAction(0, "Open Prayers", pi);
            } else if ("whitedays_v4".equals(channelId) || "islamicdays_v4".equals(channelId)) {
                builder.addAction(0, "Hijri Calendar", pi);
            } else if ("khatam_v4".equals(channelId)) {
                builder.addAction(0, "Watch Video", pi);
            } else if ("premium_v4".equals(channelId)) {
                builder.addAction(0, "View Plans", pi);
            } else if (isNoorTalk) {
                builder.addAction(0, "Open NoorTalk", pi);
            } else if ("market_v4".equals(channelId)) {
                builder.addAction(0, "Open Halal Suq", pi);
            } else if (isCommunity) {
                builder.addAction(0, safeActionUrl.contains("tab=requests") ? "View Requests" : "Open Chat", pi);
            } else {
                builder.addAction(0, "Open Sanctuary", pi);
            }

            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O && soundUri != null) {
                builder.setSound(soundUri);
            }

            wakeScreenBriefly(appCtx);
            NotificationManager nm = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return false;
            nm.notify(requestCode, builder.build());
            Log.i(TAG, "showHighPriorityNotification sent channel=" + channelId + " id=" + requestCode);
            return true;
        } catch (Exception e) {
            Log.e(TAG, "showHighPriorityNotification failed", e);
            return false;
        }
    }
}

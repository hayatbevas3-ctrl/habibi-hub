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
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;

public class SanctuaryAlarmReceiver extends BroadcastReceiver {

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

    public static String normalizeChannelId(String rawChannelId) {
        if (rawChannelId == null || rawChannelId.trim().isEmpty()) {
            return "prayer_v2";
        }
        String c = rawChannelId.trim().toLowerCase();
        if (c.equals("whitedays") || c.equals("whitedays_v2") || c.equals("whitedays_v3")) {
            return "whitedays_v3";
        }
        if (c.equals("islamicdays") || c.equals("islamic_days") || c.equals("special_days") || c.equals("islamicdays_v2")) {
            return "islamicdays_v2";
        }
        if (c.endsWith("_v2") || c.endsWith("_v3")) {
            return c;
        }
        switch (c) {
            case "ramadan":
                return "ramadan_v2";
            case "tahajjud":
                return "tahajjud_v2";
            case "khatam":
            case "khatam_video":
            case "video":
                return "khatam_v2";
            case "premium":
            case "billing":
            case "subscription":
                return "premium_v2";
            case "noortalk":
            case "feed":
            case "feed_new_post":
            case "feed_follow":
            case "feed_follow_back":
            case "feed_comment":
            case "feed_reply":
            case "post_like":
            case "follow":
            case "followers":
            case "following":
                return "noortalk_v2";
            case "adhkar":
            case "hadith":
                return "adhkar_v2";
            case "community":
            case "market":
            case "chat":
            case "chat_message":
            case "chat_request":
            case "chat_request_accepted":
            case "friend_request":
                return "community_v2";
            case "system":
            case "updates":
            case "rewards":
                return "system_v2";
            case "prayer":
            default:
                return "prayer_v2";
        }
    }

    public static boolean isAlarmStreamChannel(String normalizedChannelId) {
        return "prayer_v2".equals(normalizedChannelId)
            || "ramadan_v2".equals(normalizedChannelId)
            || "tahajjud_v2".equals(normalizedChannelId)
            || "whitedays_v3".equals(normalizedChannelId)
            || "adhkar_v2".equals(normalizedChannelId);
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
            screenLock.acquire(4500L);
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
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(category)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .build();
    }

    public static Uri resolveSoundUri(String normalizedChannelId) {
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

    public static void ensureAllChannels(Context context) {
        if (context == null) return;
        ensureChannel(context, "prayer_v2");
        ensureChannel(context, "adhkar_v2");
        ensureChannel(context, "tahajjud_v2");
        ensureChannel(context, "whitedays_v3");
        ensureChannel(context, "islamicdays_v2");
        ensureChannel(context, "ramadan_v2");
        ensureChannel(context, "khatam_v2");
        ensureChannel(context, "premium_v2");
        ensureChannel(context, "noortalk_v2");
        ensureChannel(context, "community_v2");
        ensureChannel(context, "system_v2");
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

            ensureChannel(context, channelId);

            if (isExactAdhan || "tahajjud_v2".equals(channelId)) {
                try {
                    Intent serviceIntent = new Intent(context, SanctuaryAdhanService.class);
                    serviceIntent.setAction(SanctuaryAdhanService.ACTION_PLAY_ADHAN);
                    serviceIntent.putExtra(EXTRA_TITLE, title);
                    serviceIntent.putExtra(EXTRA_BODY, body);
                    serviceIntent.putExtra(EXTRA_CHANNEL_ID, channelId);
                    serviceIntent.putExtra(EXTRA_ACTION_URL, actionUrl);
                    serviceIntent.putExtra(EXTRA_PRAYER_NAME, prayerName);
                    serviceIntent.putExtra(EXTRA_PRAYER_TIME, prayerTime);
                    serviceIntent.putExtra(EXTRA_IS_EXACT_ADHAN, isExactAdhan);
                    serviceIntent.putExtra(EXTRA_ADHAN_URL, adhanUrl);
                    ContextCompat.startForegroundService(context, serviceIntent);
                    if (alarmKey != null && !alarmKey.isEmpty()) {
                        removeAlarmFromPrefs(context, alarmKey);
                    }
                    return;
                } catch (Exception fgErr) {
                    android.util.Log.w("SanctuaryAlarmReceiver", "Foreground Adhan service unavailable in background; falling back to high-priority notification.", fgErr);
                }
            }

            boolean isTahajjud = "tahajjud_v2".equals(channelId);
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

            Uri soundUri = resolveSoundUri(channelId);

            boolean isWhiteDay = "whitedays_v3".equals(channelId);
            boolean isIslamicDay = "islamicdays_v2".equals(channelId);
            int accentColor = isTahajjud
                ? 0xFF9333EA
                : ((isWhiteDay || isIslamicDay) ? 0xFFF59E0B : 0xFF10B981);
            String category = isAlarmStreamChannel(channelId)
                ? NotificationCompat.CATEGORY_ALARM
                : NotificationCompat.CATEGORY_REMINDER;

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
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(category)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPublicVersion(publicNotif)
                .setAutoCancel(true)
                .setVibrate(new long[]{0L, 420L, 180L, 420L})
                .setDefaults(NotificationCompat.DEFAULT_LIGHTS)
                .setContentIntent(contentPendingIntent);

            boolean isWhiteDaySuhoorAlarm = isWhiteDay && title.toLowerCase().contains("white day fast");
            boolean isPriorityMorningEvening = "adhkar_v2".equals(channelId);
            if (isExactAdhan || isTahajjud || isWhiteDaySuhoorAlarm || isPriorityMorningEvening) {
                builder.setFullScreenIntent(contentPendingIntent, true);
            }

            if (soundUri != null) {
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
            } else if ("adhkar_v2".equals(channelId)) {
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
            } else if ("prayer_v2".equals(channelId) && isExactAdhan) {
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
            } else if ("khatam_v2".equals(channelId)) {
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
            } else if ("premium_v2".equals(channelId)) {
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
            } else if ("noortalk_v2".equals(channelId)) {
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
            } else if (isWhiteDay || isIslamicDay) {
                builder.addAction(0, "Hijri Calendar", contentPendingIntent);
            }

            wakeScreenBriefly(context);
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(requestCode, builder.build());
            }

            if (alarmKey != null && !alarmKey.isEmpty()) {
                removeAlarmFromPrefs(context, alarmKey);
            }
        } catch (Exception ignored) {
        } finally {
            try {
                if (wakeLock != null && wakeLock.isHeld()) {
                    wakeLock.release();
                }
            } catch (Exception ignored) {}
        }
    }

    public static void scheduleAlarmList(Context context, JSONArray alarmsArray) {
        if (context == null || alarmsArray == null) return;
        ensureAllChannels(context);
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        JSONObject map = loadMap(prefs);
        long now = System.currentTimeMillis();

        for (int i = 0; i < alarmsArray.length(); i++) {
            JSONObject item = alarmsArray.optJSONObject(i);
            if (item == null) continue;
            String key = item.optString("key", "").trim();
            long triggerAtMs = item.optLong("triggerAtMs", 0L);
            if (key.isEmpty() || triggerAtMs <= now) continue;

            try {
                int requestCode = item.optInt("requestCode", stableRequestCode(key));
                item.put("requestCode", requestCode);
                item.put("channelId", normalizeChannelId(item.optString("channelId", "prayer_v2")));
                map.put(key, item);
                schedulePlatformAlarm(context, item);
            } catch (Exception ignored) {}
        }

        pruneExpired(map, now);
        prefs.edit().putString(KEY_MAP, map.toString()).apply();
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
        } catch (Exception ignored) {}
    }

    private static void schedulePlatformAlarm(Context context, JSONObject item) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) return;

        String key = item.optString("key", "");
        long triggerAtMs = item.optLong("triggerAtMs", 0L);
        int requestCode = item.optInt("requestCode", stableRequestCode(key));
        String channelId = normalizeChannelId(item.optString("channelId", "prayer_v2"));
        String actionUrl = item.optString("actionUrl", "/#/notifications");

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
        intent.putExtra(EXTRA_IS_EXACT_ADHAN, item.optBoolean("isExactPrayerAdhan", false));
        intent.putExtra(EXTRA_ADHAN_URL, item.optString("adhanUrl", ""));

        PendingIntent pi = PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        boolean useAlarmClock = isAlarmStreamChannel(channelId)
            || "adhkar_v2".equals(channelId)
            || "islamicdays_v2".equals(channelId)
            || "khatam_v2".equals(channelId)
            || "noortalk_v2".equals(channelId);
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
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                if (canExact) {
                    alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                } else {
                    alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            } else {
                alarmManager.setExact(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            }
        } catch (SecurityException se) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                } else {
                    alarmManager.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                }
            } catch (Exception ignored) {}
        } catch (Exception ignored) {}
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

        if ("whitedays_v3".equals(channelId)) {
            try {
                if (nm.getNotificationChannel("whitedays_v2") != null) {
                    nm.deleteNotificationChannel("whitedays_v2");
                }
            } catch (Exception ignored) {}
        }

        if (nm.getNotificationChannel(channelId) != null) return;

        String name;
        String desc;
        switch (channelId) {
            case "ramadan_v2":
                name = "Ramadan Suhoor & Iftar";
                desc = "Suhoor, Imsak, Golden Iftar Dua, and Taraweeh background alerts";
                break;
            case "tahajjud_v2":
                name = "Tahajjud & Night Vigil";
                desc = "Last third of the night prayer wake-up alarms";
                break;
            case "whitedays_v3":
                name = "White Days (Ayyam al-Beed) Alarms";
                desc = "Active alarm-priority advance and Suhoor reminders for the 13th, 14th, and 15th of each Hijri month";
                break;
            case "islamicdays_v2":
                name = "Special Islamic Days & New Months";
                desc = "Blessed days of every Hijri month including Ashura, Rajab, Sha'ban, Ramadan, Arafah, and Eids";
                break;
            case "adhkar_v2":
                name = "Daily Adhkar & Duas";
                desc = "Morning, evening, and bedtime remembrance alerts with sound";
                break;
            case "community_v2":
                name = "Sanctuary Community";
                desc = "Announcements, NoorTalk replies, and community updates";
                break;
            case "khatam_v2":
                name = "Khatam Journey & Videos";
                desc = "Daily Khatam Journey reminders, teachings, Tafsir, and Quran recitation video broadcasts";
                break;
            case "premium_v2":
                name = "Premium & Sanctuary Pass";
                desc = "Payment, trial, and renewal reminders for your Habibi Sanctuary Pass";
                break;
            case "noortalk_v2":
                name = "NoorTalk & Followers";
                desc = "Daily follower updates, follow-backs, comments, likes, and new NoorTalk reflections";
                break;
            case "system_v2":
                name = "Sanctuary Updates & Rewards";
                desc = "Daily Hasanat rewards, subscription reminders, and system alerts";
                break;
            default:
                name = "Prayer & Adhan Alarms";
                desc = "Exact prayer time Adhan and 15-minute advance alerts";
                break;
        }

        NotificationChannel channel = new NotificationChannel(channelId, name, NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription(desc);
        channel.enableLights(true);
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[]{0L, 420L, 180L, 420L});
        channel.setShowBadge(true);
        channel.setBypassDnd(isAlarmStreamChannel(channelId));
        channel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);

        Uri soundUri = resolveSoundUri(channelId);
        if (soundUri != null) {
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(isAlarmStreamChannel(channelId)
                    ? AudioAttributes.USAGE_ALARM
                    : AudioAttributes.USAGE_NOTIFICATION)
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
            if (Build.VERSION.SDK_INT >= 33) {
                if (ContextCompat.checkSelfPermission(appCtx, "android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    return false;
                }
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
            boolean isCommunity = "community_v2".equals(channelId);
            boolean isMaxPriority = isAlarmChannel
                || isCommunity
                || "khatam_v2".equals(channelId)
                || "premium_v2".equals(channelId)
                || "noortalk_v2".equals(channelId);
            String category = isAlarmChannel
                ? NotificationCompat.CATEGORY_ALARM
                : (isCommunity ? NotificationCompat.CATEGORY_MESSAGE : NotificationCompat.CATEGORY_REMINDER);
            Uri soundUri = resolveSoundUri(channelId);

            String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "Habibi Sanctuary";
            String safeBody = body != null ? body : "";

            int accentColor = "tahajjud_v2".equals(channelId)
                ? 0xFF9333EA
                : (("whitedays_v3".equals(channelId) || "islamicdays_v2".equals(channelId)) ? 0xFFF59E0B : 0xFF10B981);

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
                .setContentTitle(safeTitle)
                .setContentText(safeBody)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(safeBody))
                .setPriority(isMaxPriority ? NotificationCompat.PRIORITY_MAX : NotificationCompat.PRIORITY_HIGH)
                .setCategory(category)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPublicVersion(publicNotif)
                .setAutoCancel(true)
                .setDefaults(NotificationCompat.DEFAULT_VIBRATE | NotificationCompat.DEFAULT_LIGHTS)
                .setContentIntent(pi);

            if ("tahajjud_v2".equals(channelId)) {
                builder.addAction(0, "Tahajjud Duas", pi);
            } else if ("prayer_v2".equals(channelId)) {
                builder.addAction(0, "Open Prayers", pi);
            } else if ("whitedays_v3".equals(channelId) || "islamicdays_v2".equals(channelId)) {
                builder.addAction(0, "Hijri Calendar", pi);
            } else if ("khatam_v2".equals(channelId)) {
                builder.addAction(0, "Watch Video", pi);
            } else if ("premium_v2".equals(channelId)) {
                builder.addAction(0, "View Plans", pi);
            } else if ("noortalk_v2".equals(channelId)) {
                builder.addAction(0, "Open NoorTalk", pi);
            } else if (isCommunity) {
                builder.addAction(0, safeActionUrl.contains("tab=requests") ? "View Requests" : "Open Chat", pi);
            }

            if (soundUri != null) {
                builder.setSound(soundUri);
            }

            wakeScreenBriefly(appCtx);
            NotificationManager nm = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return false;
            nm.notify(requestCode, builder.build());
            return true;
        } catch (Exception e) {
            return false;
        }
    }
}

package com.habibisanctuary.app;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.util.Log;

import androidx.core.app.NotificationCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashMap;
import java.util.Locale;

public class SanctuaryAdhanService extends Service {

    public static final String ACTION_PLAY_ADHAN = "com.habibisanctuary.app.ACTION_PLAY_ADHAN";
    public static final String ACTION_STOP_ADHAN = "com.habibisanctuary.app.ACTION_STOP_ADHAN";
    public static final String ACTION_SNOOZE_TAHAJJUD = "com.habibisanctuary.app.ACTION_SNOOZE_TAHAJJUD";

    private static final int FOREGROUND_NOTIF_ID = 91042;
    private static final int TAHAJJUD_SNOOZE_REQUEST_CODE = 4049;
    private static final long TAHAJJUD_SNOOZE_MS = 10 * 60 * 1000L;
    private static final long MAX_PLAYBACK_MS = 5 * 60 * 1000L;
    private static final String CHROME_UA =
        "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";

    private final Object lock = new Object();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private MediaPlayer mediaPlayer;
    private PowerManager.WakeLock wakeLock;
    private AudioFocusRequest audioFocusRequest;
    private volatile int sessionSeq = 0;

    private volatile String activeTitle = "Habibi Sanctuary Adhan";
    private volatile String activeBody = "Hayya 'ala as-Salah — Come to prayer.";
    private volatile String activeChannelId = "prayer_adhan_v5";
    private volatile String activeActionUrl = "/#/prayers";
    private volatile String activePrayerName = "";
    private volatile String activePrayerTime = "";
    private volatile boolean activeIsExactAdhan = true;
    private volatile String activeAdhanUrl = "";

    private final Runnable stopTimeoutRunnable = this::stopPlaybackAndSelf;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopPlaybackAndSelf();
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_STOP_ADHAN.equals(action)) {
            stopPlaybackAndSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_SNOOZE_TAHAJJUD.equals(action)) {
            String savedAdhanUrl = intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_ADHAN_URL);
            scheduleNativeTahajjudSnooze(savedAdhanUrl);
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    nm.cancel(FOREGROUND_NOTIF_ID);
                    int origReq = intent.getIntExtra(SanctuaryAlarmReceiver.EXTRA_REQUEST_CODE, -1);
                    if (origReq > 0) nm.cancel(origReq);
                }
            } catch (Exception ignored) {}
            stopPlaybackAndSelf();
            return START_NOT_STICKY;
        }

        String title = intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_TITLE);
        String body = intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_BODY);
        String channelId = SanctuaryAlarmReceiver.normalizeChannelId(
            intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_CHANNEL_ID)
        );
        boolean isTahajjud = "tahajjud_v4".equals(channelId);
        String actionUrl = intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_ACTION_URL);
        String prayerName = intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_PRAYER_NAME);
        String prayerTime = intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_PRAYER_TIME);
        String adhanUrl = intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_ADHAN_URL);
        boolean isExactAdhan = intent.getBooleanExtra(SanctuaryAlarmReceiver.EXTRA_IS_EXACT_ADHAN, !isTahajjud);
        if (!isTahajjud && isExactAdhan) {
            channelId = "prayer_adhan_v5";
        }

        if (title == null || title.trim().isEmpty()) {
            if (isTahajjud) {
                title = "Time for Tahajjud";
            } else {
                title = (prayerName != null && !prayerName.trim().isEmpty())
                    ? "Time for " + prayerName + " Prayer"
                    : "Habibi Sanctuary Adhan";
            }
        }
        if (body == null || body.trim().isEmpty()) {
            body = isTahajjud
                ? "The gates of divine mercy are open. Stand in Qiyam Al-Layl or tap Stop Alarm."
                : "Hayya 'ala as-Salah — Tap Stop Adhan to silence.";
        }
        if (isTahajjud && (actionUrl == null || !actionUrl.contains("tahajjud="))) {
            actionUrl = "/?tahajjud=ringing&time=" + Uri.encode(prayerTime != null ? prayerTime : "") + "#/resources?resId=adhkar&category=sleep";
        }

        SanctuaryAlarmReceiver.ensureChannel(getApplicationContext(), channelId);

        activeTitle = title;
        activeBody = body;
        activeChannelId = channelId;
        activeActionUrl = actionUrl;
        activePrayerName = prayerName;
        activePrayerTime = prayerTime;
        activeIsExactAdhan = isExactAdhan;
        activeAdhanUrl = adhanUrl;

        Notification notif = buildNotification(
            title, body, channelId, actionUrl, prayerName, prayerTime, isExactAdhan, adhanUrl, true
        );
        boolean promotedToForeground = false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(FOREGROUND_NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(FOREGROUND_NOTIF_ID, notif);
            }
            promotedToForeground = true;
        } catch (Exception e) {
            Log.w("SanctuaryAdhanService", "Foreground Adhan promotion failed; posting audible fallback notification", e);
            postAudibleFallbackNotification();
            triggerSingleFallbackVibration();
        }

        acquireWakeLock();
        requestAlarmAudioFocus();
        if (promotedToForeground) {
            startAlarmVibration();
        }
        startAdhanAudio(adhanUrl);

        mainHandler.removeCallbacks(stopTimeoutRunnable);
        mainHandler.postDelayed(stopTimeoutRunnable, MAX_PLAYBACK_MS);

        return START_NOT_STICKY;
    }

    private void postAudibleFallbackNotification() {
        try {
            if (!SanctuaryAlarmReceiver.canPostNotifications(getApplicationContext())) return;
            String fallbackChannel = activeIsExactAdhan ? "prayer_adhan_v5" : activeChannelId;
            SanctuaryAlarmReceiver.ensureChannel(getApplicationContext(), fallbackChannel);
            Notification audibleFallback = buildNotification(
                activeTitle,
                activeBody,
                fallbackChannel,
                activeActionUrl,
                activePrayerName,
                activePrayerTime,
                activeIsExactAdhan,
                activeAdhanUrl,
                false
            );
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(FOREGROUND_NOTIF_ID + 1, audibleFallback);
            }
        } catch (Exception fallbackErr) {
            Log.e("SanctuaryAdhanService", "Audible fallback notification failed", fallbackErr);
        }
    }

    private boolean isAlarmVolumeMuted() {
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            return am != null && am.getStreamVolume(AudioManager.STREAM_ALARM) == 0;
        } catch (Exception ignored) {
            return false;
        }
    }

    private void scheduleNativeTahajjudSnooze(String adhanUrl) {
        try {
            long triggerAtMs = System.currentTimeMillis() + TAHAJJUD_SNOOZE_MS;
            String timeLabel = new SimpleDateFormat("h:mm a", Locale.getDefault()).format(new Date(triggerAtMs));
            String actionUrl = "/?tahajjud=ringing&time=" + Uri.encode(timeLabel) + "#/resources?resId=adhkar&category=sleep";

            JSONObject item = new JSONObject();
            item.put("key", "tahajjud-snooze-" + TAHAJJUD_SNOOZE_REQUEST_CODE);
            item.put("requestCode", TAHAJJUD_SNOOZE_REQUEST_CODE);
            item.put("triggerAtMs", triggerAtMs);
            item.put("title", "Tahajjud Snooze Reminder (" + timeLabel + ")");
            item.put("body", "Your 10-minute Tahajjud snooze is complete. Rise for Qiyam Al-Layl and make Du'a.");
            item.put("channelId", "tahajjud_v4");
            item.put("actionUrl", actionUrl);
            item.put("prayerName", "Tahajjud");
            item.put("prayerTime", timeLabel);
            item.put("isExactPrayerAdhan", false);
            item.put("adhanUrl", adhanUrl != null ? adhanUrl : "");

            JSONArray list = new JSONArray();
            list.put(item);
            SanctuaryAlarmReceiver.cancelByPrefix(getApplicationContext(), "tahajjud-snooze-");
            SanctuaryAlarmReceiver.scheduleAlarmList(getApplicationContext(), list);
        } catch (Exception ignored) {}
    }

    private Notification buildNotification(
        String title,
        String body,
        String channelId,
        String actionUrl,
        String prayerName,
        String prayerTime,
        boolean isExactAdhan,
        String adhanUrl,
        boolean silentForMediaPlayer
    ) {
        boolean isTahajjud = "tahajjud_v4".equals(channelId);

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (actionUrl != null && !actionUrl.trim().isEmpty()) {
            openIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_ACTION_URL, actionUrl);
        } else if (isTahajjud) {
            openIntent.putExtra(
                SanctuaryAlarmReceiver.EXTRA_ACTION_URL,
                "/?tahajjud=ringing&time=" + Uri.encode(prayerTime != null ? prayerTime : "") + "#/resources?resId=adhkar&category=sleep"
            );
        } else if (prayerName != null && !prayerName.trim().isEmpty()) {
            openIntent.putExtra(
                SanctuaryAlarmReceiver.EXTRA_ACTION_URL,
                "/?athan=" + Uri.encode(prayerName) + "&time=" + Uri.encode(prayerTime != null ? prayerTime : "") + "#/adhan"
            );
        }
        openIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_CHANNEL_ID, channelId);
        if (prayerName != null) openIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_PRAYER_NAME, prayerName);
        if (prayerTime != null) openIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_PRAYER_TIME, prayerTime);
        openIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_IS_EXACT_ADHAN, isExactAdhan);

        PendingIntent contentPi = PendingIntent.getActivity(
            this,
            91043,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        int accentColor = isTahajjud ? 0xFF9333EA : 0xFF10B981;
        Notification publicNotif = SanctuaryAlarmReceiver.buildPublicVersion(
            this,
            channelId,
            accentColor,
            title,
            body,
            NotificationCompat.CATEGORY_ALARM
        );
        SanctuaryAlarmReceiver.wakeScreenBriefly(this);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.drawable.ic_stat_sanctuary)
            .setColor(accentColor)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPublicVersion(publicNotif)
            .setOngoing(silentForMediaPlayer)
            .setAutoCancel(!silentForMediaPlayer)
            .setContentIntent(contentPi)
            .setFullScreenIntent(contentPi, true);

        if (silentForMediaPlayer) {
            // Audio played directly by MediaPlayer on USAGE_ALARM stream and vibrated explicitly
            builder.setSilent(true);
        } else {
            builder.setSilent(false);
            builder.setDefaults(NotificationCompat.DEFAULT_VIBRATE | NotificationCompat.DEFAULT_LIGHTS);
            Uri soundUri = SanctuaryAlarmReceiver.resolveSoundUri(this, channelId);
            if (soundUri != null) {
                builder.setSound(soundUri);
            }
        }

        if (isTahajjud) {
            if (silentForMediaPlayer) {
                Intent stopIntent = new Intent(this, SanctuaryAdhanService.class);
                stopIntent.setAction(ACTION_STOP_ADHAN);
                PendingIntent stopPi = PendingIntent.getService(
                    this,
                    91044,
                    stopIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                builder.addAction(0, "Stop Alarm", stopPi);
            }
            Intent snoozeIntent = new Intent(this, SanctuaryAdhanService.class);
            snoozeIntent.setAction(ACTION_SNOOZE_TAHAJJUD);
            if (adhanUrl != null) {
                snoozeIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_ADHAN_URL, adhanUrl);
            }
            PendingIntent snoozePi = PendingIntent.getService(
                this,
                91045,
                snoozeIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            builder.addAction(0, "Snooze 10m", snoozePi);
            builder.addAction(0, "Tahajjud Duas", contentPi);
        } else {
            if (silentForMediaPlayer) {
                Intent stopIntent = new Intent(this, SanctuaryAdhanService.class);
                stopIntent.setAction(ACTION_STOP_ADHAN);
                PendingIntent stopPi = PendingIntent.getService(
                    this,
                    91044,
                    stopIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                builder.addAction(0, "Stop Adhan", stopPi);
            }
            builder.addAction(0, "Open App", contentPi);
        }

        return builder.build();
    }

    private boolean hasActiveNetwork() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network network = cm.getActiveNetwork();
                if (network == null) return false;
                NetworkCapabilities caps = cm.getNetworkCapabilities(network);
                return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
            } else {
                NetworkInfo info = cm.getActiveNetworkInfo();
                return info != null && info.isConnected();
            }
        } catch (Exception ignored) {
            return false;
        }
    }

    private Vibrator getVibrator() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                return vm != null ? vm.getDefaultVibrator() : null;
            }
            return (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        } catch (Exception ignored) {
            return null;
        }
    }

    private void startAlarmVibration() {
        try {
            Vibrator vibrator = getVibrator();
            if (vibrator == null || !vibrator.hasVibrator()) return;
            long[] pattern = new long[]{0L, 450L, 650L, 450L, 2400L};
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0), attrs);
            } else {
                vibrator.vibrate(pattern, 0);
            }
        } catch (Exception ignored) {}
    }

    private void triggerSingleFallbackVibration() {
        try {
            Vibrator vibrator = getVibrator();
            if (vibrator == null || !vibrator.hasVibrator()) return;
            long[] pattern = new long[]{0L, 500L, 300L, 500L};
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1));
            } else {
                vibrator.vibrate(pattern, -1);
            }
        } catch (Exception ignored) {}
    }

    private void stopAlarmVibration() {
        try {
            Vibrator vibrator = getVibrator();
            if (vibrator != null) {
                vibrator.cancel();
            }
        } catch (Exception ignored) {}
    }

    private void startAdhanAudio(final String adhanUrl) {
        final int mySeq;
        synchronized (lock) {
            mySeq = ++sessionSeq;
            releasePlayerLocked();
        }

        new Thread(() -> {
            if (
                hasActiveNetwork() &&
                adhanUrl != null &&
                (adhanUrl.startsWith("https://") || adhanUrl.startsWith("http://"))
            ) {
                boolean remoteStarted = tryPlayRemoteUrl(adhanUrl, mySeq);
                if (remoteStarted) {
                    return;
                }
            }
            if (sessionSeq == mySeq) {
                playBundledAdhanFallback(mySeq);
            }
        }).start();
    }

    private boolean tryPlayRemoteUrl(String url, int mySeq) {
        final Object prepareLock = new Object();
        final boolean[] outcome = new boolean[]{false, false}; // [done, success]

        try {
            MediaPlayer mp = new MediaPlayer();
            mp.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build()
            );
            HashMap<String, String> headers = new HashMap<>();
            headers.put("User-Agent", CHROME_UA);
            headers.put("Accept", "audio/mpeg, audio/*;q=0.9, */*;q=0.8");
            mp.setDataSource(getApplicationContext(), Uri.parse(url), headers);
            mp.setVolume(1.0f, 1.0f);
            mp.setOnPreparedListener(player -> {
                synchronized (prepareLock) {
                    if (sessionSeq != mySeq || outcome[0]) {
                        try { player.stop(); player.release(); } catch (Exception ignored) {}
                        return;
                    }
                    outcome[0] = true;
                    outcome[1] = true;
                    prepareLock.notifyAll();
                }
                synchronized (lock) {
                    if (sessionSeq != mySeq) {
                        try { player.stop(); player.release(); } catch (Exception ignored) {}
                        return;
                    }
                    mediaPlayer = player;
                }
                try {
                    player.start();
                } catch (Exception e) {
                    playBundledAdhanFallback(mySeq);
                }
            });
            mp.setOnCompletionListener(player -> {
                if (sessionSeq == mySeq) {
                    stopPlaybackAndSelf();
                }
            });
            mp.setOnErrorListener((player, what, extra) -> {
                boolean shouldFallback;
                synchronized (prepareLock) {
                    shouldFallback = !outcome[0];
                    outcome[0] = true;
                    outcome[1] = false;
                    prepareLock.notifyAll();
                }
                try { player.release(); } catch (Exception ignored) {}
                if (shouldFallback && sessionSeq == mySeq) {
                    playBundledAdhanFallback(mySeq);
                }
                return true;
            });

            mp.prepareAsync();

            synchronized (prepareLock) {
                long deadline = System.currentTimeMillis() + 3000L;
                while (!outcome[0] && System.currentTimeMillis() < deadline && sessionSeq == mySeq) {
                    try {
                        prepareLock.wait(400L);
                    } catch (InterruptedException ignored) {
                        break;
                    }
                }
                if (!outcome[0]) {
                    outcome[0] = true;
                    try { mp.reset(); mp.release(); } catch (Exception ignored) {}
                    return false;
                }
                return outcome[1];
            }
        } catch (Exception e) {
            return false;
        }
    }

    private void playBundledAdhanFallback(int mySeq) {
        synchronized (lock) {
            if (sessionSeq != mySeq) return;
            releasePlayerLocked();
            try {
                MediaPlayer mp = new MediaPlayer();
                mp.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                );
                AssetFileDescriptor afd = getResources().openRawResourceFd(R.raw.adhan_sanctuary);
                if (afd != null) {
                    mp.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
                    afd.close();
                    mp.setVolume(1.0f, 1.0f);
                    mp.setOnCompletionListener(p -> {
                        if (sessionSeq == mySeq) stopPlaybackAndSelf();
                    });
                    mp.setOnErrorListener((p, what, extra) -> {
                        try { p.release(); } catch (Exception ignored) {}
                        if (sessionSeq == mySeq) playSystemAlarmFallback(mySeq);
                        return true;
                    });
                    mp.prepare();
                    mediaPlayer = mp;
                    mp.start();
                    if (isAlarmVolumeMuted()) {
                        triggerSingleFallbackVibration();
                    }
                    return;
                }
                mp.release();
            } catch (Exception ignored) {}
        }
        playSystemAlarmFallback(mySeq);
    }

    private void playSystemAlarmFallback(int mySeq) {
        synchronized (lock) {
            if (sessionSeq != mySeq) return;
            releasePlayerLocked();
            try {
                Uri alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
                if (alarmUri == null) alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                if (alarmUri == null) {
                    postAudibleFallbackNotification();
                    triggerSingleFallbackVibration();
                    stopPlaybackAndSelf();
                    return;
                }
                MediaPlayer mp = new MediaPlayer();
                mp.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                );
                mp.setDataSource(getApplicationContext(), alarmUri);
                mp.setLooping(true);
                mp.prepare();
                mediaPlayer = mp;
                mp.start();
                if (isAlarmVolumeMuted()) {
                    triggerSingleFallbackVibration();
                }
                mainHandler.postDelayed(() -> {
                    if (sessionSeq == mySeq) stopPlaybackAndSelf();
                }, 30000L);
            } catch (Exception ignored) {
                postAudibleFallbackNotification();
                triggerSingleFallbackVibration();
                stopPlaybackAndSelf();
            }
        }
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) return;
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "HabibiSanctuary::AdhanServiceWakeLock");
                wakeLock.acquire(MAX_PLAYBACK_MS);
            }
        } catch (Exception ignored) {}
    }

    private void requestAlarmAudioFocus() {
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build();
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(attrs)
                    .build();
                am.requestAudioFocus(audioFocusRequest);
            } else {
                am.requestAudioFocus(null, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT);
            }
        } catch (Exception ignored) {}
    }

    private void releasePlayerLocked() {
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) mediaPlayer.stop();
            } catch (Exception ignored) {}
            try {
                mediaPlayer.reset();
                mediaPlayer.release();
            } catch (Exception ignored) {}
            mediaPlayer = null;
        }
    }

    private void stopPlaybackAndSelf() {
        mainHandler.removeCallbacks(stopTimeoutRunnable);
        stopAlarmVibration();
        synchronized (lock) {
            sessionSeq++;
            releasePlayerLocked();
        }
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                am.abandonAudioFocusRequest(audioFocusRequest);
            }
        } catch (Exception ignored) {}
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {}
        try {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } catch (Exception ignored) {}
        stopSelf();
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacks(stopTimeoutRunnable);
        stopAlarmVibration();
        synchronized (lock) {
            sessionSeq++;
            releasePlayerLocked();
        }
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {}
        super.onDestroy();
    }
}

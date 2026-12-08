package com.base6972dcae305936a313eddb67.app;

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
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;

import java.util.HashMap;

public class SanctuaryAdhanService extends Service {

    public static final String ACTION_PLAY_ADHAN = "com.base6972dcae305936a313eddb67.app.ACTION_PLAY_ADHAN";
    public static final String ACTION_STOP_ADHAN = "com.base6972dcae305936a313eddb67.app.ACTION_STOP_ADHAN";

    private static final int FOREGROUND_NOTIF_ID = 91042;
    private static final long MAX_PLAYBACK_MS = 5 * 60 * 1000L;
    private static final String CHROME_UA =
        "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";

    private final Object lock = new Object();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private MediaPlayer mediaPlayer;
    private PowerManager.WakeLock wakeLock;
    private AudioFocusRequest audioFocusRequest;
    private volatile int sessionSeq = 0;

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

        String title = intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_TITLE);
        String body = intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_BODY);
        String channelId = SanctuaryAlarmReceiver.normalizeChannelId(
            intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_CHANNEL_ID)
        );
        String actionUrl = intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_ACTION_URL);
        String prayerName = intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_PRAYER_NAME);
        String prayerTime = intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_PRAYER_TIME);
        String adhanUrl = intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_ADHAN_URL);
        boolean isExactAdhan = intent.getBooleanExtra(SanctuaryAlarmReceiver.EXTRA_IS_EXACT_ADHAN, true);

        if (title == null || title.trim().isEmpty()) {
            title = (prayerName != null && !prayerName.trim().isEmpty())
                ? "Time for " + prayerName + " Prayer"
                : "Habibi Sanctuary Adhan";
        }
        if (body == null || body.trim().isEmpty()) {
            body = "Hayya 'ala as-Salah — Tap Stop Adhan to silence.";
        }

        SanctuaryAlarmReceiver.ensureChannel(getApplicationContext(), channelId);

        Notification notif = buildForegroundNotification(title, body, channelId, actionUrl, prayerName, prayerTime, isExactAdhan);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(FOREGROUND_NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(FOREGROUND_NOTIF_ID, notif);
            }
        } catch (Exception e) {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(FOREGROUND_NOTIF_ID, notif);
            } catch (Exception ignored) {}
        }

        acquireWakeLock();
        requestAlarmAudioFocus();
        startAdhanAudio(adhanUrl);

        mainHandler.removeCallbacks(stopTimeoutRunnable);
        mainHandler.postDelayed(stopTimeoutRunnable, MAX_PLAYBACK_MS);

        return START_NOT_STICKY;
    }

    private Notification buildForegroundNotification(
        String title,
        String body,
        String channelId,
        String actionUrl,
        String prayerName,
        String prayerTime,
        boolean isExactAdhan
    ) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (actionUrl != null && !actionUrl.trim().isEmpty()) {
            openIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_ACTION_URL, actionUrl);
        } else if (prayerName != null && !prayerName.trim().isEmpty()) {
            openIntent.putExtra(
                SanctuaryAlarmReceiver.EXTRA_ACTION_URL,
                "/?athan=" + Uri.encode(prayerName) + "&time=" + Uri.encode(prayerTime != null ? prayerTime : "") + "#/adhan"
            );
        }
        if (prayerName != null) openIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_PRAYER_NAME, prayerName);
        if (prayerTime != null) openIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_PRAYER_TIME, prayerTime);
        openIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_IS_EXACT_ADHAN, isExactAdhan);

        PendingIntent contentPi = PendingIntent.getActivity(
            this,
            91043,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent stopIntent = new Intent(this, SanctuaryAdhanService.class);
        stopIntent.setAction(ACTION_STOP_ADHAN);
        PendingIntent stopPi = PendingIntent.getService(
            this,
            91044,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        return new NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.drawable.ic_stat_sanctuary)
            .setColor(0xFF10B981)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setSilent(true) // Audio played directly by MediaPlayer on USAGE_ALARM stream
            .setContentIntent(contentPi)
            .setFullScreenIntent(contentPi, true)
            .addAction(0, "Stop Adhan", stopPi)
            .addAction(0, "Open App", contentPi)
            .build();
    }

    private void startAdhanAudio(final String adhanUrl) {
        final int mySeq;
        synchronized (lock) {
            mySeq = ++sessionSeq;
            releasePlayerLocked();
        }

        new Thread(() -> {
            if (adhanUrl != null && (adhanUrl.startsWith("https://") || adhanUrl.startsWith("http://"))) {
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
                long deadline = System.currentTimeMillis() + 8000L;
                while (!outcome[0] && System.currentTimeMillis() < deadline && sessionSeq == mySeq) {
                    try {
                        prepareLock.wait(500L);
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
                        if (sessionSeq == mySeq) playSystemAlarmFallback(mySeq);
                        return true;
                    });
                    mp.prepare();
                    mediaPlayer = mp;
                    mp.start();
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
                if (alarmUri == null) return;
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
                mainHandler.postDelayed(() -> {
                    if (sessionSeq == mySeq) stopPlaybackAndSelf();
                }, 30000L);
            } catch (Exception ignored) {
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
            stopForeground(true);
        } catch (Exception ignored) {}
        stopSelf();
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacks(stopTimeoutRunnable);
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

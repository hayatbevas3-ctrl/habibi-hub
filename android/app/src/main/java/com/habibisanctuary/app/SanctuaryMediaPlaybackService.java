package com.habibisanctuary.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;

public class SanctuaryMediaPlaybackService extends Service {

    public static final String ACTION_PLAY_SINGLE = "com.habibisanctuary.app.media.PLAY_SINGLE";
    public static final String ACTION_SET_PLAYLIST = "com.habibisanctuary.app.media.SET_PLAYLIST";
    public static final String ACTION_PLAY = "com.habibisanctuary.app.media.PLAY";
    public static final String ACTION_PAUSE = "com.habibisanctuary.app.media.PAUSE";
    public static final String ACTION_TOGGLE = "com.habibisanctuary.app.media.TOGGLE";
    public static final String ACTION_NEXT = "com.habibisanctuary.app.media.NEXT";
    public static final String ACTION_PREV = "com.habibisanctuary.app.media.PREV";
    public static final String ACTION_SEEK_TO = "com.habibisanctuary.app.media.SEEK_TO";
    public static final String ACTION_SET_SPEED = "com.habibisanctuary.app.media.SET_SPEED";
    public static final String ACTION_SET_REPEAT = "com.habibisanctuary.app.media.SET_REPEAT";
    public static final String ACTION_SET_AUTOPLAY = "com.habibisanctuary.app.media.SET_AUTOPLAY";
    public static final String ACTION_SET_VOLUME = "com.habibisanctuary.app.media.SET_VOLUME";
    public static final String ACTION_STOP = "com.habibisanctuary.app.media.STOP";

    public static final String BROADCAST_STATE = "com.habibisanctuary.app.MEDIA_STATE_UPDATE";
    public static final String EXTRA_STATE_JSON = "stateJson";
    public static final String EXTRA_PAYLOAD_JSON = "payloadJson";
    public static final String EXTRA_URL = "url";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_SUBTITLE = "subtitle";
    public static final String EXTRA_SESSION_ID = "sessionId";
    public static final String EXTRA_VOLUME = "volume";
    public static final String EXTRA_LOOP = "loop";
    public static final String EXTRA_SEEK_MS = "seekMs";
    public static final String EXTRA_SPEED = "speed";
    public static final String EXTRA_REPEAT_MODE = "repeatMode";
    public static final String EXTRA_AUTOPLAY = "autoPlay";
    public static final String EXTRA_ROUTE = "route";

    private static final String CHANNEL_ID = "media_playback_v1";
    private static final int NOTIFICATION_ID = 92088;
    private static final String CHROME_UA =
        "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";

    private static volatile String latestStateJson = "{\"isPlaying\":false,\"isLoading\":false,\"active\":false}";

    public static String getLatestStateJson() {
        return latestStateJson;
    }

    private static class MediaTrack {
        String id = "";
        int number = 0;
        int numberInSurah = 0;
        int surahNumber = 0;
        String title = "Habibi Sanctuary Audio";
        String subtitle = "Sacred Audio";
        String route = "/#/resources";
        List<String> urls = new ArrayList<>();
        boolean isFullSurahStream = false;
    }

    private final Object lock = new Object();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final List<MediaTrack> playlist = new ArrayList<>();
    private int currentIndex = -1;
    private int currentCandidateIndex = 0;
    private String currentMode = "single"; // "quran" or "single"
    private String currentSessionId = "";
    private String repeatMode = "none"; // "none" | "ayah" | "surah"
    private boolean autoPlayNext = true;
    private boolean singleLoop = false;
    private float volume = 1.0f;
    private float playbackSpeed = 1.0f;

    private MediaPlayer mediaPlayer;
    private MediaSession mediaSession;
    private PowerManager.WakeLock wakeLock;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private boolean hasAudioFocus = false;
    private boolean resumeOnFocusGain = false;
    private boolean isPrepared = false;
    private boolean isLoading = false;
    private boolean isPlaying = false;
    private int sessionSeq = 0;
    private Bitmap artworkBitmap;

    private final BroadcastReceiver noisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent != null ? intent.getAction() : null)) {
                pausePlayback();
            }
        }
    };
    private boolean noisyRegistered = false;

    private final Runnable progressTicker = new Runnable() {
        @Override
        public void run() {
            if (isPlaying && mediaPlayer != null && isPrepared) {
                updateMediaSessionState();
                broadcastState("tick");
                mainHandler.postDelayed(this, 600L);
            }
        }
    };

    private final AudioManager.OnAudioFocusChangeListener focusChangeListener = focusChange -> {
        if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
            resumeOnFocusGain = false;
            hasAudioFocus = false;
            pausePlayback();
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            resumeOnFocusGain = isPlaying;
            pausePlayback();
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            synchronized (lock) {
                if (mediaPlayer != null && isPrepared) {
                    try {
                        float ducked = Math.max(0.15f, volume * 0.25f);
                        mediaPlayer.setVolume(ducked, ducked);
                    } catch (Exception ignored) {}
                }
            }
        } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
            hasAudioFocus = true;
            synchronized (lock) {
                if (mediaPlayer != null && isPrepared) {
                    try {
                        mediaPlayer.setVolume(volume, volume);
                    } catch (Exception ignored) {}
                }
            }
            if (resumeOnFocusGain) {
                resumeOnFocusGain = false;
                resumePlayback();
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannel();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        try {
            artworkBitmap = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);
        } catch (Exception ignored) {}
        initMediaSession();
        try {
            IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
            if (Build.VERSION.SDK_INT >= 33) {
                registerReceiver(noisyReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(noisyReceiver, filter);
            }
            noisyRegistered = true;
        } catch (Exception ignored) {}
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
            if (existing == null) {
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "Background Audio & Quran Player",
                    NotificationManager.IMPORTANCE_LOW
                );
                ch.setDescription("Persistent playback controls for Quran, Adhan, and Sanctuary audio outside the app");
                ch.setShowBadge(false);
                ch.setSound(null, null);
                ch.enableVibration(false);
                ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                nm.createNotificationChannel(ch);
            }
        }
    }

    private void initMediaSession() {
        mediaSession = new MediaSession(this, "HabibiSanctuaryMedia");
        mediaSession.setFlags(
            MediaSession.FLAG_HANDLES_MEDIA_BUTTONS |
            MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                resumePlayback();
            }

            @Override
            public void onPause() {
                pausePlayback();
            }

            @Override
            public void onSkipToNext() {
                playNextTrack(true);
            }

            @Override
            public void onSkipToPrevious() {
                playPreviousTrack();
            }

            @Override
            public void onSeekTo(long pos) {
                seekToPosition(pos);
            }

            @Override
            public void onFastForward() {
                synchronized (lock) {
                    if (mediaPlayer != null && isPrepared) {
                        long target = Math.min(mediaPlayer.getDuration(), mediaPlayer.getCurrentPosition() + 10000L);
                        seekToPosition(target);
                    }
                }
            }

            @Override
            public void onRewind() {
                synchronized (lock) {
                    if (mediaPlayer != null && isPrepared) {
                        long target = Math.max(0L, mediaPlayer.getCurrentPosition() - 10000L);
                        seekToPosition(target);
                    }
                }
            }

            @Override
            public void onStop() {
                stopAndShutdown("stopped");
            }
        });
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopAndShutdown("stopped");
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_STOP.equals(action)) {
            stopAndShutdown("stopped");
            return START_NOT_STICKY;
        } else if (ACTION_PLAY.equals(action)) {
            resumePlayback();
            return START_STICKY;
        } else if (ACTION_PAUSE.equals(action)) {
            pausePlayback();
            return START_STICKY;
        } else if (ACTION_TOGGLE.equals(action)) {
            if (isPlaying) pausePlayback();
            else resumePlayback();
            return START_STICKY;
        } else if (ACTION_NEXT.equals(action)) {
            playNextTrack(true);
            return START_STICKY;
        } else if (ACTION_PREV.equals(action)) {
            playPreviousTrack();
            return START_STICKY;
        } else if (ACTION_SEEK_TO.equals(action)) {
            long pos = intent.getLongExtra(EXTRA_SEEK_MS, 0L);
            seekToPosition(pos);
            return START_STICKY;
        } else if (ACTION_SET_SPEED.equals(action)) {
            float spd = intent.getFloatExtra(EXTRA_SPEED, 1.0f);
            setPlaybackSpeed(spd);
            return START_STICKY;
        } else if (ACTION_SET_REPEAT.equals(action)) {
            String rm = intent.getStringExtra(EXTRA_REPEAT_MODE);
            if (rm != null) repeatMode = rm;
            broadcastState("repeat_changed");
            return START_STICKY;
        } else if (ACTION_SET_AUTOPLAY.equals(action)) {
            autoPlayNext = intent.getBooleanExtra(EXTRA_AUTOPLAY, true);
            broadcastState("autoplay_changed");
            return START_STICKY;
        } else if (ACTION_SET_VOLUME.equals(action)) {
            float v = intent.getFloatExtra(EXTRA_VOLUME, 1.0f);
            setVolume(v);
            return START_STICKY;
        } else if (ACTION_SET_PLAYLIST.equals(action)) {
            String payload = intent.getStringExtra(EXTRA_PAYLOAD_JSON);
            handleSetPlaylist(payload);
            return START_STICKY;
        } else if (ACTION_PLAY_SINGLE.equals(action)) {
            handlePlaySingle(intent);
            return START_STICKY;
        }

        return START_NOT_STICKY;
    }

    private void promoteToForeground(MediaTrack track) {
        Notification notif = buildMediaNotification(track);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notif);
            }
        } catch (Exception e) {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(NOTIFICATION_ID, notif);
            } catch (Exception ignored) {}
        }
    }

    private void handleSetPlaylist(String payloadJson) {
        if (payloadJson == null || payloadJson.trim().isEmpty()) {
            stopAndShutdown("error");
            return;
        }
        try {
            JSONObject root = new JSONObject(payloadJson);
            JSONArray arr = root.optJSONArray("tracks");
            if (arr == null || arr.length() == 0) {
                stopAndShutdown("error");
                return;
            }

            List<MediaTrack> nextList = new ArrayList<>();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject tObj = arr.optJSONObject(i);
                if (tObj == null) continue;
                MediaTrack mt = new MediaTrack();
                mt.id = tObj.optString("id", String.valueOf(tObj.optInt("number", i)));
                mt.number = tObj.optInt("number", 0);
                mt.numberInSurah = tObj.optInt("numberInSurah", 0);
                mt.surahNumber = tObj.optInt("surahNumber", 0);
                mt.title = tObj.optString("title", "The Holy Quran");
                mt.subtitle = tObj.optString("subtitle", root.optString("reciterName", "Sacred Quran Reciter"));
                mt.route = tObj.optString("route", "/#/resources?resId=quran");
                mt.isFullSurahStream = tObj.optBoolean("isFullSurahStream", false);

                JSONArray urlsArr = tObj.optJSONArray("urls");
                if (urlsArr != null) {
                    for (int u = 0; u < urlsArr.length(); u++) {
                        String urlStr = urlsArr.optString(u, "");
                        if (urlStr != null && !urlStr.trim().isEmpty() && !urlStr.startsWith("blob:")) {
                            mt.urls.add(urlStr.trim());
                        }
                    }
                }
                String primary = tObj.optString("url", "");
                if (primary != null && !primary.trim().isEmpty() && !primary.startsWith("blob:") && !mt.urls.contains(primary.trim())) {
                    mt.urls.add(0, primary.trim());
                }
                if (!mt.urls.isEmpty()) {
                    nextList.add(mt);
                }
            }

            if (nextList.isEmpty()) {
                stopAndShutdown("error");
                return;
            }

            synchronized (lock) {
                playlist.clear();
                playlist.addAll(nextList);
                currentMode = root.optString("mode", "quran");
                currentSessionId = root.optString("sessionId", "");
                singleLoop = false;
                repeatMode = root.optString("repeatMode", repeatMode);
                autoPlayNext = root.optBoolean("autoPlayNext", autoPlayNext);
                playbackSpeed = Math.max(0.5f, Math.min(2.0f, (float) root.optDouble("playbackRate", playbackSpeed)));
                volume = Math.max(0.0f, Math.min(1.0f, (float) root.optDouble("volume", 1.0)));
                int startIndex = Math.max(0, Math.min(playlist.size() - 1, root.optInt("startIndex", 0)));
                boolean autoPlay = root.optBoolean("autoPlay", true);
                playTrackAtIndex(startIndex, autoPlay);
            }
        } catch (Exception e) {
            stopAndShutdown("error");
        }
    }

    private void handlePlaySingle(Intent intent) {
        String url = intent.getStringExtra(EXTRA_URL);
        if (url == null || url.trim().isEmpty() || url.startsWith("blob:")) {
            stopAndShutdown("error");
            return;
        }
        MediaTrack mt = new MediaTrack();
        mt.id = intent.getStringExtra(EXTRA_SESSION_ID);
        if (mt.id == null) mt.id = "single";
        String title = intent.getStringExtra(EXTRA_TITLE);
        String subtitle = intent.getStringExtra(EXTRA_SUBTITLE);
        String route = intent.getStringExtra(EXTRA_ROUTE);
        mt.title = (title != null && !title.trim().isEmpty()) ? title.trim() : "Habibi Sanctuary Audio";
        mt.subtitle = (subtitle != null && !subtitle.trim().isEmpty()) ? subtitle.trim() : "Muslim Habibi";
        mt.route = (route != null && !route.trim().isEmpty()) ? route.trim() : "/#/";
        mt.urls.add(url.trim());

        synchronized (lock) {
            playlist.clear();
            playlist.add(mt);
            currentMode = "single";
            currentSessionId = mt.id;
            singleLoop = intent.getBooleanExtra(EXTRA_LOOP, false);
            autoPlayNext = false;
            repeatMode = "none";
            playbackSpeed = 1.0f;
            volume = Math.max(0.0f, Math.min(1.0f, intent.getFloatExtra(EXTRA_VOLUME, 1.0f)));
            playTrackAtIndex(0, true);
        }
    }

    private void playTrackAtIndex(int index, boolean startPlaying) {
        if (index < 0 || index >= playlist.size()) return;
        currentIndex = index;
        currentCandidateIndex = 0;
        MediaTrack track = playlist.get(currentIndex);
        isLoading = true;
        isPrepared = false;
        isPlaying = false;
        promoteToForeground(track);
        updateMediaSessionMetadata(track, 0L);
        updateMediaSessionState();
        broadcastState("track_change");
        prepareCurrentCandidate(startPlaying);
    }

    private void prepareCurrentCandidate(boolean startPlaying) {
        final int mySeq;
        final MediaTrack track;
        final String targetUrl;

        synchronized (lock) {
            if (currentIndex < 0 || currentIndex >= playlist.size()) return;
            track = playlist.get(currentIndex);
            if (currentCandidateIndex < 0 || currentCandidateIndex >= track.urls.size()) {
                handleTrackPlaybackFailure();
                return;
            }
            targetUrl = track.urls.get(currentCandidateIndex);
            mySeq = ++sessionSeq;
            releasePlayerLocked();
            isPrepared = false;
            isLoading = true;
        }

        acquireWakeLock();
        if (startPlaying) {
            requestMediaAudioFocus();
        }

        new Thread(() -> {
            try {
                MediaPlayer mp = new MediaPlayer();
                mp.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                );
                HashMap<String, String> headers = new HashMap<>();
                headers.put("User-Agent", CHROME_UA);
                headers.put("Accept", "audio/mpeg, audio/*;q=0.9, */*;q=0.8");
                if (targetUrl.contains("translate.google")) {
                    headers.put("Referer", "https://translate.google.com/");
                }
                mp.setDataSource(getApplicationContext(), Uri.parse(targetUrl), headers);
                mp.setVolume(volume, volume);
                mp.setLooping("single".equals(currentMode) && singleLoop);

                mp.setOnPreparedListener(player -> {
                    synchronized (lock) {
                        if (sessionSeq != mySeq) {
                            try { player.stop(); player.release(); } catch (Exception ignored) {}
                            return;
                        }
                        mediaPlayer = player;
                        isPrepared = true;
                        isLoading = false;
                        applySpeedLocked(player, playbackSpeed);
                        long dur = Math.max(0L, player.getDuration());
                        updateMediaSessionMetadata(track, dur);

                        if (startPlaying) {
                            try {
                                player.start();
                                isPlaying = true;
                            } catch (Exception e) {
                                isPlaying = false;
                            }
                        } else {
                            isPlaying = false;
                        }
                    }
                    updateNotificationAndSession(track);
                    broadcastState("prepared");
                    startProgressTicker();
                });

                mp.setOnCompletionListener(player -> {
                    if (sessionSeq == mySeq) {
                        if ("single".equals(currentMode) && singleLoop) return;
                        handleTrackCompleted();
                    }
                });

                mp.setOnErrorListener((player, what, extra) -> {
                    if (sessionSeq == mySeq) {
                        try { player.release(); } catch (Exception ignored) {}
                        synchronized (lock) {
                            if (mediaPlayer == player) mediaPlayer = null;
                            isPrepared = false;
                            currentCandidateIndex++;
                        }
                        prepareCurrentCandidate(startPlaying);
                    }
                    return true;
                });

                synchronized (lock) {
                    if (sessionSeq != mySeq) {
                        try { mp.release(); } catch (Exception ignored) {}
                        return;
                    }
                    mediaPlayer = mp;
                }
                mp.prepareAsync();
            } catch (Exception e) {
                if (sessionSeq == mySeq) {
                    synchronized (lock) {
                        currentCandidateIndex++;
                    }
                    prepareCurrentCandidate(startPlaying);
                }
            }
        }).start();
    }

    private void handleTrackPlaybackFailure() {
        isLoading = false;
        isPlaying = false;
        if ("quran".equals(currentMode) && autoPlayNext && currentIndex + 1 < playlist.size()) {
            playTrackAtIndex(currentIndex + 1, true);
        } else {
            MediaTrack track = getCurrentTrack();
            updateNotificationAndSession(track);
            broadcastState("error");
        }
    }

    private void handleTrackCompleted() {
        mainHandler.removeCallbacks(progressTicker);
        isPlaying = false;

        if ("quran".equals(currentMode)) {
            if ("ayah".equals(repeatMode)) {
                synchronized (lock) {
                    if (mediaPlayer != null && isPrepared) {
                        try {
                            mediaPlayer.seekTo(0);
                            mediaPlayer.start();
                            isPlaying = true;
                            updateNotificationAndSession(getCurrentTrack());
                            broadcastState("track_repeat");
                            startProgressTicker();
                            return;
                        } catch (Exception ignored) {}
                    }
                }
            }
            if (autoPlayNext) {
                if (currentIndex + 1 < playlist.size()) {
                    playTrackAtIndex(currentIndex + 1, true);
                    return;
                } else if ("surah".equals(repeatMode) && !playlist.isEmpty()) {
                    playTrackAtIndex(0, true);
                    return;
                } else {
                    // End of Surah/Playlist — tell JS so it can auto-load next Surah if online
                    MediaTrack track = getCurrentTrack();
                    updateNotificationAndSession(track);
                    broadcastState("playlist_ended");
                    return;
                }
            }
        }

        // Single track finished
        MediaTrack track = getCurrentTrack();
        updateNotificationAndSession(track);
        broadcastState("ended");
        if ("single".equals(currentMode)) {
            stopAndShutdown("ended");
        }
    }

    private void resumePlayback() {
        MediaTrack track = getCurrentTrack();
        if (track == null) return;
        requestMediaAudioFocus();
        acquireWakeLock();
        synchronized (lock) {
            if (mediaPlayer != null && isPrepared) {
                try {
                    mediaPlayer.setVolume(volume, volume);
                    applySpeedLocked(mediaPlayer, playbackSpeed);
                    mediaPlayer.start();
                    isPlaying = true;
                } catch (Exception ignored) {}
            } else if (!isLoading) {
                playTrackAtIndex(Math.max(0, currentIndex), true);
                return;
            }
        }
        updateNotificationAndSession(track);
        broadcastState("playing");
        startProgressTicker();
    }

    private void pausePlayback() {
        mainHandler.removeCallbacks(progressTicker);
        synchronized (lock) {
            if (mediaPlayer != null && isPrepared) {
                try {
                    if (mediaPlayer.isPlaying()) mediaPlayer.pause();
                } catch (Exception ignored) {}
            }
            isPlaying = false;
        }
        updateNotificationAndSession(getCurrentTrack());
        broadcastState("paused");
    }

    private void playNextTrack(boolean forcePlay) {
        synchronized (lock) {
            if (currentIndex + 1 < playlist.size()) {
                playTrackAtIndex(currentIndex + 1, forcePlay || isPlaying);
                return;
            }
        }
        if ("quran".equals(currentMode)) {
            broadcastState("need_next_surah");
        }
    }

    private void playPreviousTrack() {
        synchronized (lock) {
            if (mediaPlayer != null && isPrepared && mediaPlayer.getCurrentPosition() > 3000) {
                try {
                    mediaPlayer.seekTo(0);
                    updateMediaSessionState();
                    broadcastState("seek");
                    return;
                } catch (Exception ignored) {}
            }
            if (currentIndex > 0) {
                playTrackAtIndex(currentIndex - 1, true);
            }
        }
    }

    private void seekToPosition(long posMs) {
        synchronized (lock) {
            if (mediaPlayer != null && isPrepared) {
                try {
                    int dur = Math.max(0, mediaPlayer.getDuration());
                    int clamped = (int) Math.max(0L, Math.min(dur > 0 ? dur : posMs, posMs));
                    mediaPlayer.seekTo(clamped);
                } catch (Exception ignored) {}
            }
        }
        updateMediaSessionState();
        broadcastState("seek");
    }

    private void setPlaybackSpeed(float speed) {
        playbackSpeed = Math.max(0.5f, Math.min(2.0f, speed));
        synchronized (lock) {
            if (mediaPlayer != null && isPrepared) {
                applySpeedLocked(mediaPlayer, playbackSpeed);
            }
        }
        updateMediaSessionState();
        broadcastState("speed_changed");
    }

    private void applySpeedLocked(MediaPlayer player, float speed) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && player != null) {
            try {
                boolean wasPlaying = player.isPlaying();
                PlaybackParams params = player.getPlaybackParams();
                params.setSpeed(speed);
                player.setPlaybackParams(params);
                if (!wasPlaying && player.isPlaying()) {
                    player.pause();
                }
            } catch (Exception ignored) {}
        }
    }

    private void setVolume(float vol) {
        volume = Math.max(0.0f, Math.min(1.0f, vol));
        synchronized (lock) {
            if (mediaPlayer != null) {
                try {
                    mediaPlayer.setVolume(volume, volume);
                } catch (Exception ignored) {}
            }
        }
    }

    private MediaTrack getCurrentTrack() {
        synchronized (lock) {
            if (currentIndex >= 0 && currentIndex < playlist.size()) {
                return playlist.get(currentIndex);
            }
            return null;
        }
    }

    private void startProgressTicker() {
        mainHandler.removeCallbacks(progressTicker);
        if (isPlaying) {
            mainHandler.postDelayed(progressTicker, 500L);
        }
    }

    private void updateNotificationAndSession(MediaTrack track) {
        updateMediaSessionState();
        Notification notif = buildMediaNotification(track);
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, notif);
            }
        } catch (Exception ignored) {}
    }

    private void updateMediaSessionMetadata(MediaTrack track, long durationMs) {
        if (mediaSession == null || track == null) return;
        try {
            MediaMetadata.Builder mb = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, track.title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, track.subtitle)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, "Muslim Habibi Sanctuary")
                .putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs > 0 ? durationMs : -1L);
            if (artworkBitmap != null) {
                mb.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, artworkBitmap);
            }
            mediaSession.setMetadata(mb.build());
        } catch (Exception ignored) {}
    }

    private void updateMediaSessionState() {
        if (mediaSession == null) return;
        long pos = 0L;
        synchronized (lock) {
            if (mediaPlayer != null && isPrepared) {
                try {
                    pos = Math.max(0L, mediaPlayer.getCurrentPosition());
                } catch (Exception ignored) {}
            }
        }
        int stateCode = isLoading
            ? PlaybackState.STATE_BUFFERING
            : (isPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED);
        long actions = PlaybackState.ACTION_PLAY
            | PlaybackState.ACTION_PAUSE
            | PlaybackState.ACTION_PLAY_PAUSE
            | PlaybackState.ACTION_STOP
            | PlaybackState.ACTION_SEEK_TO
            | PlaybackState.ACTION_FAST_FORWARD
            | PlaybackState.ACTION_REWIND
            | PlaybackState.ACTION_SKIP_TO_PREVIOUS
            | PlaybackState.ACTION_SKIP_TO_NEXT;

        try {
            PlaybackState ps = new PlaybackState.Builder()
                .setActions(actions)
                .setState(stateCode, pos, isPlaying ? playbackSpeed : 0.0f)
                .build();
            mediaSession.setPlaybackState(ps);
        } catch (Exception ignored) {}
    }

    private Notification buildMediaNotification(MediaTrack track) {
        String title = track != null ? track.title : "Muslim Habibi Audio";
        String subtitle = track != null ? track.subtitle : "Background Playback";
        String route = track != null ? track.route : "/#/";

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        openIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_ACTION_URL, route);
        PendingIntent contentPi = PendingIntent.getActivity(
            this,
            92089,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        PendingIntent prevPi = serviceActionPi(ACTION_PREV, 92090);
        PendingIntent togglePi = serviceActionPi(ACTION_TOGGLE, 92091);
        PendingIntent nextPi = serviceActionPi(ACTION_NEXT, 92092);
        PendingIntent stopPi = serviceActionPi(ACTION_STOP, 92093);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        builder.setSmallIcon(R.drawable.ic_stat_sanctuary)
            .setContentTitle(title)
            .setContentText(subtitle)
            .setSubText("Muslim Habibi")
            .setContentIntent(contentPi)
            .setOngoing(isPlaying)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC);

        if (artworkBitmap != null) {
            builder.setLargeIcon(artworkBitmap);
        }

        boolean hasPlaylistControls = playlist.size() > 1 || "quran".equals(currentMode);
        if (hasPlaylistControls) {
            builder.addAction(new Notification.Action.Builder(android.R.drawable.ic_media_previous, "Prev", prevPi).build());
        }
        builder.addAction(
            new Notification.Action.Builder(
                isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                isPlaying ? "Pause" : "Play",
                togglePi
            ).build()
        );
        if (hasPlaylistControls) {
            builder.addAction(new Notification.Action.Builder(android.R.drawable.ic_media_next, "Next", nextPi).build());
        }
        builder.addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel, "Stop", stopPi).build());

        Notification.MediaStyle style = new Notification.MediaStyle();
        if (mediaSession != null) {
            style.setMediaSession(mediaSession.getSessionToken());
        }
        if (hasPlaylistControls) {
            style.setShowActionsInCompactView(0, 1, 2);
        } else {
            style.setShowActionsInCompactView(0, 1);
        }
        builder.setStyle(style);

        return builder.build();
    }

    private PendingIntent serviceActionPi(String action, int reqCode) {
        Intent i = new Intent(this, SanctuaryMediaPlaybackService.class);
        i.setAction(action);
        return PendingIntent.getService(
            this,
            reqCode,
            i,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void broadcastState(String eventType) {
        try {
            long pos = 0L;
            long dur = 0L;
            synchronized (lock) {
                if (mediaPlayer != null && isPrepared) {
                    try {
                        pos = Math.max(0L, mediaPlayer.getCurrentPosition());
                        dur = Math.max(0L, mediaPlayer.getDuration());
                    } catch (Exception ignored) {}
                }
            }
            MediaTrack track = getCurrentTrack();
            JSONObject obj = new JSONObject();
            obj.put("event", eventType);
            obj.put("active", track != null);
            obj.put("mode", currentMode);
            obj.put("sessionId", currentSessionId);
            obj.put("isPlaying", isPlaying);
            obj.put("isLoading", isLoading);
            obj.put("currentIndex", currentIndex);
            obj.put("currentTimeSec", pos / 1000.0);
            obj.put("durationSec", dur / 1000.0);
            obj.put("playbackRate", playbackSpeed);
            obj.put("repeatMode", repeatMode);
            obj.put("autoPlayNext", autoPlayNext);
            if (track != null) {
                obj.put("trackId", track.id);
                obj.put("number", track.number);
                obj.put("numberInSurah", track.numberInSurah);
                obj.put("surahNumber", track.surahNumber);
                obj.put("title", track.title);
                obj.put("subtitle", track.subtitle);
                obj.put("isFullSurahStream", track.isFullSurahStream);
            }

            String json = obj.toString();
            latestStateJson = json;

            Intent bcast = new Intent(BROADCAST_STATE);
            bcast.setPackage(getPackageName());
            bcast.putExtra(EXTRA_STATE_JSON, json);
            sendBroadcast(bcast);
        } catch (Exception ignored) {}
    }

    private void requestMediaAudioFocus() {
        try {
            if (audioManager == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (audioFocusRequest == null) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build();
                    audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(attrs)
                        .setOnAudioFocusChangeListener(focusChangeListener, mainHandler)
                        .build();
                }
                int res = audioManager.requestAudioFocus(audioFocusRequest);
                hasAudioFocus = (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
            } else {
                int res = audioManager.requestAudioFocus(focusChangeListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
                hasAudioFocus = (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
            }
        } catch (Exception ignored) {}
    }

    private void abandonMediaAudioFocus() {
        try {
            if (audioManager == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
            } else {
                audioManager.abandonAudioFocus(focusChangeListener);
            }
            hasAudioFocus = false;
        } catch (Exception ignored) {}
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) return;
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "HabibiSanctuary::MediaPlaybackWakeLock");
                wakeLock.acquire(4 * 60 * 60 * 1000L);
            }
        } catch (Exception ignored) {}
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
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

    private void stopAndShutdown(String eventType) {
        mainHandler.removeCallbacks(progressTicker);
        synchronized (lock) {
            sessionSeq++;
            releasePlayerLocked();
            playlist.clear();
            currentIndex = -1;
            isPrepared = false;
            isLoading = false;
            isPlaying = false;
        }
        abandonMediaAudioFocus();
        releaseWakeLock();
        if (mediaSession != null) {
            try {
                mediaSession.setPlaybackState(
                    new PlaybackState.Builder()
                        .setState(PlaybackState.STATE_STOPPED, 0L, 0.0f)
                        .build()
                );
            } catch (Exception ignored) {}
        }
        broadcastState(eventType);
        try {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } catch (Exception ignored) {}
        stopSelf();
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacks(progressTicker);
        if (noisyRegistered) {
            try {
                unregisterReceiver(noisyReceiver);
            } catch (Exception ignored) {}
            noisyRegistered = false;
        }
        synchronized (lock) {
            sessionSeq++;
            releasePlayerLocked();
        }
        abandonMediaAudioFocus();
        releaseWakeLock();
        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
                mediaSession.release();
            } catch (Exception ignored) {}
            mediaSession = null;
        }
        super.onDestroy();
    }
}

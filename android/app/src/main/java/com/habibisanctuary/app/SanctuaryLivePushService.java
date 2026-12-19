package com.habibisanctuary.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Persistent WhatsApp-style real-time push listener for Android.
 * Uses foregroundServiceType="remoteMessaging" with a silent, minimal status indicator
 * so chat messages, NoorTalk activity, Halal Suq updates, Khatam videos, and announcements
 * ring loud and clear within ~1 second even when the app is completely closed or swiped away.
 */
public class SanctuaryLivePushService extends Service {

    public static final String ACTION_START = "com.habibisanctuary.app.ACTION_LIVE_PUSH_START";
    public static final String ACTION_STOP = "com.habibisanctuary.app.ACTION_LIVE_PUSH_STOP";

    private static final String TAG = "SanctuaryLivePush";
    private static final String SILENT_CHANNEL_ID = "sanctuary_live_sync_silent";
    private static final int FOREGROUND_NOTIF_ID = 94829;

    private static final AtomicBoolean SERVICE_RUNNING = new AtomicBoolean(false);

    private final AtomicBoolean active = new AtomicBoolean(false);
    private final Object sleepLock = new Object();
    private volatile HttpURLConnection currentConn = null;
    private Thread workerThread = null;
    private ConnectivityManager.NetworkCallback networkCallback = null;

    public static boolean isRunning() {
        return SERVICE_RUNNING.get();
    }

    public static void startIfConfigured(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        if (!SanctuaryPushSyncReceiver.isConfigured(appCtx)) {
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 && !SanctuaryAlarmReceiver.canPostNotifications(appCtx)) {
            Log.i(TAG, "Skipping live push FGS start until POST_NOTIFICATIONS is granted");
            return;
        }
        try {
            Intent intent = new Intent(appCtx, SanctuaryLivePushService.class);
            intent.setAction(ACTION_START);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(appCtx, intent);
            } else {
                appCtx.startService(intent);
            }
        } catch (Exception e) {
            Log.w(TAG, "Live push FGS start restricted in current state; AlarmManager fallback remains active", e);
        }
    }

    public static void stopService(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        try {
            Intent intent = new Intent(appCtx, SanctuaryLivePushService.class);
            intent.setAction(ACTION_STOP);
            appCtx.stopService(intent);
        } catch (Exception ignored) {
        }
        SERVICE_RUNNING.set(false);
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureSilentChannel(getApplicationContext());
        registerNetworkCallback();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START;
        Context appCtx = getApplicationContext();

        if (ACTION_STOP.equals(action) || !SanctuaryPushSyncReceiver.isConfigured(appCtx)) {
            shutdownStream();
            stopSelf();
            return START_NOT_STICKY;
        }

        try {
            Notification fgNotif = buildSilentForegroundNotification(appCtx);
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(FOREGROUND_NOTIF_ID, fgNotif, ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING);
            } else {
                startForeground(FOREGROUND_NOTIF_ID, fgNotif);
            }
        } catch (Exception e) {
            Log.w(TAG, "startForeground failed in SanctuaryLivePushService; stopping cleanly", e);
            stopSelf();
            return START_NOT_STICKY;
        }

        SERVICE_RUNNING.set(true);
        SanctuaryAlarmReceiver.ensureAllChannels(appCtx);
        startStreamWorkerIfNeeded();
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        Context appCtx = getApplicationContext();
        try {
            SanctuaryAlarmReceiver.rescheduleSavedAlarms(appCtx);
        } catch (Exception ignored) {}
        try {
            SanctuaryPushSyncReceiver.scheduleNext(appCtx, 5_000L);
        } catch (Exception ignored) {}
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        unregisterNetworkCallback();
        shutdownStream();
        SERVICE_RUNNING.set(false);
        Context appCtx = getApplicationContext();
        if (SanctuaryPushSyncReceiver.isConfigured(appCtx)) {
            try {
                SanctuaryPushSyncReceiver.scheduleNext(appCtx, 10_000L);
            } catch (Exception ignored) {}
        }
        super.onDestroy();
    }

    private void startStreamWorkerIfNeeded() {
        if (active.compareAndSet(false, true)) {
            workerThread = new Thread(this::runStreamLoop, "SanctuaryLivePushStream");
            workerThread.setDaemon(true);
            workerThread.start();
        } else {
            wakeRetryWait();
        }
    }

    private void shutdownStream() {
        active.set(false);
        HttpURLConnection conn = currentConn;
        currentConn = null;
        if (conn != null) {
            try {
                conn.disconnect();
            } catch (Exception ignored) {}
        }
        wakeRetryWait();
        Thread t = workerThread;
        workerThread = null;
        if (t != null) {
            try {
                t.interrupt();
            } catch (Exception ignored) {}
        }
    }

    private void wakeRetryWait() {
        synchronized (sleepLock) {
            sleepLock.notifyAll();
        }
    }

    private void runStreamLoop() {
        Context appCtx = getApplicationContext();
        long backoffMs = 3_000L;

        while (active.get()) {
            String backendUrl = SanctuaryPushSyncReceiver.getBackendUrl(appCtx);
            String deviceToken = SanctuaryPushSyncReceiver.getDeviceToken(appCtx);
            if (backendUrl.isEmpty() || deviceToken.isEmpty()) {
                active.set(false);
                stopSelf();
                return;
            }

            long sinceSeq = SanctuaryPushSyncReceiver.getLastSeq(appCtx);
            HttpURLConnection conn = null;
            boolean unauthorized = false;
            boolean connectedCleanly = false;

            try {
                String streamUrl = backendUrl + "/api/push/android-stream?since=" + Uri.encode(String.valueOf(sinceSeq));
                conn = (HttpURLConnection) new URL(streamUrl).openConnection();
                currentConn = conn;
                conn.setRequestMethod("GET");
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(15_000);
                conn.setReadTimeout(45_000);
                conn.setUseCaches(false);
                conn.setDoInput(true);
                conn.setRequestProperty("Accept", "text/event-stream");
                conn.setRequestProperty("Cache-Control", "no-cache");
                conn.setRequestProperty("Connection", "keep-alive");
                conn.setRequestProperty("Authorization", "Bearer " + deviceToken);

                int status = conn.getResponseCode();
                if (status == HttpURLConnection.HTTP_UNAUTHORIZED) {
                    Log.w(TAG, "SSE stream unauthorized (401); clearing push token");
                    SanctuaryPushSyncReceiver.recordSyncStatus(appCtx, "unauthorized", "Push token expired (HTTP 401).");
                    unauthorized = true;
                } else if (status >= 300 && status < 400) {
                    Log.w(TAG, "SSE stream redirected (HTTP " + status + ") from " + backendUrl + " — backing off");
                    SanctuaryPushSyncReceiver.recordSyncStatus(appCtx, "redirect_blocked", "Backend URL redirected (HTTP " + status + ") to a login wall.");
                    backoffMs = 30_000L;
                } else if (status >= 200 && status < 300) {
                    connectedCleanly = true;
                    backoffMs = 3_000L;
                    SanctuaryPushSyncReceiver.recordSyncStatus(appCtx, "ok", "");

                    try (BufferedReader reader = new BufferedReader(
                        new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
                    )) {
                        String currentEvent = "message";
                        StringBuilder dataBuf = new StringBuilder();
                        String line;
                        while (active.get() && (line = reader.readLine()) != null) {
                            if (line.isEmpty()) {
                                if (dataBuf.length() > 0) {
                                    handleSseEvent(appCtx, currentEvent, dataBuf.toString());
                                    dataBuf.setLength(0);
                                }
                                currentEvent = "message";
                                continue;
                            }
                            if (line.startsWith(":")) {
                                // Keepalive comment from server
                                continue;
                            }
                            if (line.startsWith("event:")) {
                                currentEvent = line.substring(6).trim();
                            } else if (line.startsWith("data:")) {
                                if (dataBuf.length() > 0) dataBuf.append('\n');
                                dataBuf.append(line.substring(5).trim());
                            }
                        }
                    }
                } else {
                    SanctuaryPushSyncReceiver.recordSyncStatus(appCtx, "http_error", "Live push stream returned HTTP " + status);
                }
            } catch (Exception e) {
                SanctuaryPushSyncReceiver.recordSyncStatus(appCtx, "network_error", e.getMessage() != null ? e.getMessage() : "Network error");
            } finally {
                if (currentConn == conn) {
                    currentConn = null;
                }
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Exception ignored) {}
                }
            }

            if (unauthorized) {
                SanctuaryPushSyncReceiver.clearConfigAndCancel(appCtx);
                active.set(false);
                stopSelf();
                return;
            }

            if (!active.get()) {
                return;
            }

            long waitMs = connectedCleanly ? 2_500L : backoffMs;
            backoffMs = Math.min(30_000L, backoffMs * 2L);
            synchronized (sleepLock) {
                try {
                    sleepLock.wait(waitMs);
                } catch (InterruptedException ie) {
                    if (!active.get()) return;
                }
            }
        }
    }

    private void handleSseEvent(Context appCtx, String eventName, String dataJson) {
        if (dataJson == null || dataJson.trim().isEmpty()) return;
        try {
            JSONObject obj = new JSONObject(dataJson);
            if ("connected".equals(eventName)) {
                int backlogCount = obj.optInt("backlogCount", -1);
                long serverLatest = obj.optLong("latestSeq", 0L);
                // Only fast-forward cursor when the server explicitly confirms there is NO pending backlog.
                // Otherwise let each arriving "push" event advance lastSeq after it is delivered.
                if (backlogCount == 0 && serverLatest > 0) {
                    SanctuaryPushSyncReceiver.updateLastSeqIfHigher(appCtx, serverLatest);
                }
                return;
            }
            if ("push".equals(eventName) || "message".equals(eventName)) {
                SanctuaryPushSyncReceiver.deliverItemIfNew(appCtx, obj);
            }
        } catch (Exception ignored) {
        }
    }

    private void registerNetworkCallback() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) return;
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            NetworkRequest req = new NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build();
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    wakeRetryWait();
                }
            };
            cm.registerNetworkCallback(req, networkCallback);
        } catch (Exception ignored) {}
    }

    private void unregisterNetworkCallback() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) return;
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null && networkCallback != null) {
                cm.unregisterNetworkCallback(networkCallback);
            }
        } catch (Exception ignored) {}
        networkCallback = null;
    }

    private static void ensureSilentChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context == null) return;
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (nm.getNotificationChannel(SILENT_CHANNEL_ID) != null) return;

        NotificationChannel channel = new NotificationChannel(
            SILENT_CHANNEL_ID,
            "Instant Alerts Background Link",
            NotificationManager.IMPORTANCE_MIN
        );
        channel.setDescription("Keeps loud real-time chat, NoorTalk, and prayer notifications active even when the app is closed.");
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.enableLights(false);
        channel.setShowBadge(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
        nm.createNotificationChannel(channel);
    }

    private static Notification buildSilentForegroundNotification(Context context) {
        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        launchIntent.putExtra(SanctuaryAlarmReceiver.EXTRA_ACTION_URL, "/#/notifications");

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(context, FOREGROUND_NOTIF_ID, launchIntent, flags);

        return new NotificationCompat.Builder(context, SILENT_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_sanctuary)
            .setColor(0xFF10B981)
            .setContentTitle("Habibi Sanctuary Alerts Active")
            .setContentText("Listening for instant chat, NoorTalk & prayer alerts")
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setOngoing(true)
            .setSilent(true)
            .setShowWhen(false)
            .setContentIntent(pi)
            .build();
    }
}

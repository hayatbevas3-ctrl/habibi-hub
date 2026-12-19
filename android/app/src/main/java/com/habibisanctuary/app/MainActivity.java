package com.habibisanctuary.app;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Log;
import android.view.Surface;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;
import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.tasks.Task;

import org.json.JSONArray;
import org.json.JSONObject;

import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

public class MainActivity extends BridgeActivity {

    private static final int REQ_NOTIF_PERMISSION = 4001;
    private static final int REQ_AUDIO_PERMISSION = 4002;
    private static final int REQ_GOOGLE_SIGNIN = 4003;
    private static final int REQ_LOCATION_PERMISSION = 4004;
    private static final String CHROME_UA =
        "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";

    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private final Object ttsLock = new Object();
    private MediaPlayer nativePlayer;
    private final Object playerLock = new Object();
    private final AtomicInteger audioSessionSeq = new AtomicInteger(0);
    private volatile String pendingDeepLinkUrl = null;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private SensorManager compassSensorManager;
    private Sensor rotationVectorSensor;
    private Sensor accelSensor;
    private Sensor magnetSensor;
    private final float[] lastAccel = new float[3];
    private final float[] lastMagnet = new float[3];
    private boolean hasAccel = false;
    private boolean hasMagnet = false;
    private float smoothedAzimuth = Float.NaN;
    private long lastCompassEmitMs = 0L;
    private volatile boolean compassActive = false;
    private SensorEventListener compassListener;
    private SpeechRecognizer nativeSpeechRecognizer;
    private volatile boolean nativeSpeechActive = false;
    private volatile String nativeSpeechLang = "ar-SA";
    private int nativeSpeechErrorStreak = 0;
    private final Runnable nativeSpeechRestartRunnable = new Runnable() {
        @Override
        public void run() {
            if (nativeSpeechActive) {
                startNativeSpeechInternal(false);
            }
        }
    };
    private final BroadcastReceiver mediaStateReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null) return;
            String stateJson = intent.getStringExtra(SanctuaryMediaPlaybackService.EXTRA_STATE_JSON);
            if (stateJson != null && !stateJson.isEmpty()) {
                notifyJsCallback("__onAndroidMediaState", stateJson);
            }
        }
    };
    private boolean mediaStateReceiverRegistered = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Pre-create all loud v4 notification channels with sound & max importance on startup
        SanctuaryAlarmReceiver.ensureAllChannels(getApplicationContext());
        // Reset multi-day inactivity ("we miss you, come join the Ummah") alarms from now
        SanctuaryAlarmReceiver.recordAppActivityAndResetInactivityAlarms(getApplicationContext());

        // Keep native closed-app live push service & fallback sync armed and attach task-swipe watchdog
        try {
            SanctuaryPushSyncReceiver.ensureScheduled(getApplicationContext(), true);
        } catch (Exception e) {
            Log.w("MainActivity", "Push sync ensureScheduled failed onCreate", e);
        }
        try {
            if (SanctuaryAlarmReceiver.canPostNotifications(getApplicationContext())) {
                SanctuaryLivePushService.startIfConfigured(getApplicationContext());
            }
        } catch (Exception e) {
            Log.w("MainActivity", "Live push start failed onCreate", e);
        }
        try {
            startService(new Intent(this, SanctuaryTaskWatchdogService.class));
        } catch (Exception e) {
            Log.w("MainActivity", "Task watchdog service start failed onCreate", e);
        }

        try {
            IntentFilter mediaFilter = new IntentFilter(SanctuaryMediaPlaybackService.BROADCAST_STATE);
            if (Build.VERSION.SDK_INT >= 33) {
                registerReceiver(mediaStateReceiver, mediaFilter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(mediaStateReceiver, mediaFilter);
            }
            mediaStateReceiverRegistered = true;
        } catch (Exception ignored) {}

        // Request runtime notification permission on Android 13+ (API 33+)
        if (Build.VERSION.SDK_INT >= 33) {
            if (ContextCompat.checkSelfPermission(this, "android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(this, new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_NOTIF_PERMISSION);
            }
        }

        WebView webView = (this.bridge != null) ? this.bridge.getWebView() : null;
        if (webView != null) {
            WebSettings settings = webView.getSettings();
            // Unlock programmatic <audio>, Web Audio, Adhan & alarms inside Android APK/AAB WebView
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setJavaScriptEnabled(true);
            settings.setGeolocationEnabled(true);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            settings.setCacheMode(WebSettings.LOAD_DEFAULT);
            webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);

            CookieManager cookieManager = CookieManager.getInstance();
            cookieManager.setAcceptCookie(true);
            cookieManager.setAcceptThirdPartyCookies(webView, true);

            // Preserve Capacitor's BridgeWebChromeClient (handles file picker, geolocation, camera & mic permissions)
            webView.addJavascriptInterface(new AndroidAudioBridge(webView), "AndroidAudioBridge");
        }

        handleIncomingIntent(getIntent());

        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                tts.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                );
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override
                    public void onStart(String utteranceId) {}

                    @Override
                    public void onDone(String utteranceId) {
                        if (utteranceId != null && !utteranceId.contains("__part_")) {
                            notifyJsCallback("__onAndroidTtsEnd", utteranceId);
                        }
                    }

                    @Override
                    public void onError(String utteranceId) {
                        if (utteranceId != null && !utteranceId.contains("__part_")) {
                            notifyJsCallback("__onAndroidTtsEnd", utteranceId);
                        }
                    }
                });
                synchronized (ttsLock) {
                    ttsReady = true;
                    ttsLock.notifyAll();
                }
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_AUDIO_PERMISSION) {
            boolean granted = grantResults != null && grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            notifyJsCallback("__onAndroidMicPermission", granted ? "granted" : "denied");
        } else if (requestCode == REQ_LOCATION_PERMISSION) {
            boolean granted = hasAnyLocationPermission();
            if (!granted && grantResults != null) {
                for (int res : grantResults) {
                    if (res == PackageManager.PERMISSION_GRANTED) {
                        granted = true;
                        break;
                    }
                }
            }
            notifyJsCallback("__onAndroidLocationPermission", granted ? "granted" : "denied");
        } else if (requestCode == REQ_NOTIF_PERMISSION) {
            boolean granted = grantResults != null && grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (granted) {
                Context appCtx = getApplicationContext();
                SanctuaryAlarmReceiver.ensureAllChannels(appCtx);
                SanctuaryAlarmReceiver.rescheduleSavedAlarms(appCtx);
                SanctuaryAlarmReceiver.recordAppActivityAndResetInactivityAlarms(appCtx);
                try {
                    SanctuaryPushSyncReceiver.ensureScheduled(appCtx, true);
                    SanctuaryLivePushService.startIfConfigured(appCtx);
                } catch (Exception e) {
                    Log.w("MainActivity", "Failed starting push sync after notification permission granted", e);
                }
            }
            notifyJsCallback("__onAndroidNotifPermission", granted ? "granted" : "denied");
        }
    }

    private boolean hasAnyLocationPermission() {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_GOOGLE_SIGNIN) {
            JSONObject payload = new JSONObject();
            try {
                Task<GoogleSignInAccount> task = GoogleSignIn.getSignedInAccountFromIntent(data);
                GoogleSignInAccount account = task.getResult(ApiException.class);
                if (account != null && account.getIdToken() != null && !account.getIdToken().isEmpty()) {
                    payload.put("success", true);
                    payload.put("idToken", account.getIdToken());
                    payload.put("email", account.getEmail() != null ? account.getEmail() : "");
                    payload.put("displayName", account.getDisplayName() != null ? account.getDisplayName() : "");
                    payload.put("photoUrl", account.getPhotoUrl() != null ? account.getPhotoUrl().toString() : "");
                    notifyJsCallback("__onAndroidGoogleSignIn", payload.toString());
                    return;
                }
                payload.put("success", false);
                payload.put("errorCode", -1);
                payload.put("message", "Google Sign-In did not return an ID token.");
                payload.put("sha1", computeAppSigningSha1());
                payload.put("sha256", computeAppSigningSha256());
                payload.put("packageName", getPackageName());
            } catch (ApiException e) {
                try {
                    payload.put("success", false);
                    payload.put("errorCode", e.getStatusCode());
                    payload.put("cancelled", e.getStatusCode() == 12501);
                    payload.put("message", e.getMessage() != null ? e.getMessage() : ("Google Sign-In error " + e.getStatusCode()));
                    payload.put("sha1", computeAppSigningSha1());
                    payload.put("sha256", computeAppSigningSha256());
                    payload.put("packageName", getPackageName());
                } catch (Exception ignored) {}
            } catch (Exception e) {
                try {
                    payload.put("success", false);
                    payload.put("errorCode", -2);
                    payload.put("message", e.getMessage() != null ? e.getMessage() : "Google Sign-In failed");
                    payload.put("sha1", computeAppSigningSha1());
                    payload.put("sha256", computeAppSigningSha256());
                    payload.put("packageName", getPackageName());
                } catch (Exception ignored) {}
            }
            notifyJsCallback("__onAndroidGoogleSignIn", payload.toString());
        }
    }

    private String computeAppSigningSha1() {
        return computeAppSigningDigest("SHA-1");
    }

    private String computeAppSigningSha256() {
        return computeAppSigningDigest("SHA-256");
    }

    private String computeAppSigningDigest(String algorithm) {
        try {
            PackageManager pm = getPackageManager();
            Signature[] signatures = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageInfo info = pm.getPackageInfo(getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
                if (info.signingInfo != null) {
                    signatures = info.signingInfo.hasMultipleSigners()
                        ? info.signingInfo.getApkContentsSigners()
                        : info.signingInfo.getSigningCertificateHistory();
                }
            } else {
                @SuppressWarnings("deprecation")
                PackageInfo info = pm.getPackageInfo(getPackageName(), PackageManager.GET_SIGNATURES);
                signatures = info.signatures;
            }
            if (signatures == null || signatures.length == 0) return "";
            MessageDigest md = MessageDigest.getInstance(algorithm);
            byte[] digest = md.digest(signatures[0].toByteArray());
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < digest.length; i++) {
                if (i > 0) sb.append(":");
                sb.append(String.format(Locale.US, "%02X", digest[i] & 0xFF));
            }
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        SanctuaryAlarmReceiver.ensureAllChannels(getApplicationContext());
        SanctuaryAlarmReceiver.recordAppActivityAndResetInactivityAlarms(getApplicationContext());
        try {
            if (SanctuaryAlarmReceiver.canPostNotifications(getApplicationContext())) {
                SanctuaryPushSyncReceiver.ensureScheduled(getApplicationContext(), false);
                SanctuaryLivePushService.startIfConfigured(getApplicationContext());
            }
        } catch (Exception e) {
            Log.w("MainActivity", "Live push resume check failed", e);
        }
        if (compassActive) {
            registerCompassSensors();
        }
        String latestMedia = SanctuaryMediaPlaybackService.getLatestStateJson();
        if (latestMedia != null && !latestMedia.isEmpty()) {
            notifyJsCallback("__onAndroidMediaState", latestMedia);
        }
        notifyJsCallback("__onAndroidAppResume", String.valueOf(System.currentTimeMillis()));
    }

    @Override
    public void onPause() {
        unregisterCompassSensors();
        if (nativeSpeechActive) {
            stopNativeSpeechInternal(true);
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                CookieManager.getInstance().flush();
            }
        } catch (Exception ignored) {}
        super.onPause();
    }

    @Override
    public void onStop() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                CookieManager.getInstance().flush();
            }
        } catch (Exception ignored) {}
        super.onStop();
    }

    private void applyAlarmLockScreenFlags(final boolean enable) {
        runOnUiThread(() -> {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                    setShowWhenLocked(enable);
                    setTurnScreenOn(enable);
                } else if (enable) {
                    getWindow().addFlags(
                        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
                        WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                    );
                } else {
                    getWindow().clearFlags(
                        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
                        WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                    );
                }
                if (enable) {
                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            } catch (Exception ignored) {}
        });
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        String actionUrl = intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_ACTION_URL);
        String channelId = intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_CHANNEL_ID);
        boolean isExactAdhan = intent.getBooleanExtra(SanctuaryAlarmReceiver.EXTRA_IS_EXACT_ADHAN, false);
        boolean isAlarmWake = isExactAdhan
            || "tahajjud_v4".equals(channelId)
            || "whitedays_v4".equals(channelId)
            || "tahajjud_v2".equals(channelId)
            || "whitedays_v3".equals(channelId)
            || (actionUrl != null && (actionUrl.contains("tahajjud=ringing") || actionUrl.contains("athan=")));
        if (isAlarmWake) {
            applyAlarmLockScreenFlags(true);
        }
        if (actionUrl != null && !actionUrl.trim().isEmpty()) {
            String normalized = actionUrl.startsWith("sanctuary://")
                ? actionUrl
                : "sanctuary://route" + (actionUrl.startsWith("/") ? actionUrl : "/" + actionUrl);
            pendingDeepLinkUrl = normalized;
            notifyJsCallback("__onNativeDeepLink", normalized);
        }
        Uri data = intent.getData();
        if (data == null) return;
        String url = data.toString();
        if (url.startsWith("sanctuary://")) {
            pendingDeepLinkUrl = url;
            notifyJsCallback("__onNativeDeepLink", url);
        }
    }

    private void notifyJsCallback(final String fnName, final String arg) {
        final WebView webView = (this.bridge != null) ? this.bridge.getWebView() : null;
        if (webView == null) return;
        final String safeArg = JSONObject.quote(arg != null ? arg : "");
        runOnUiThread(() -> webView.evaluateJavascript(
            "if (window." + fnName + ") { window." + fnName + "(" + safeArg + "); }",
            null
        ));
    }

    private void releaseNativePlayer() {
        synchronized (playerLock) {
            if (nativePlayer != null) {
                try {
                    if (nativePlayer.isPlaying()) {
                        nativePlayer.stop();
                    }
                } catch (Exception ignored) {}
                try {
                    nativePlayer.reset();
                    nativePlayer.release();
                } catch (Exception ignored) {}
                nativePlayer = null;
            }
        }
    }

    private List<String> splitTtsText(String text, int maxLen) {
        List<String> parts = new ArrayList<>();
        String clean = text.trim();
        if (clean.length() <= maxLen) {
            parts.add(clean);
            return parts;
        }
        int start = 0;
        while (start < clean.length()) {
            int end = Math.min(start + maxLen, clean.length());
            if (end < clean.length()) {
                int splitAt = clean.lastIndexOf(' ', end);
                if (splitAt > start + (maxLen / 2)) {
                    end = splitAt;
                }
            }
            String chunk = clean.substring(start, end).trim();
            if (!chunk.isEmpty()) {
                parts.add(chunk);
            }
            start = end + (end < clean.length() && clean.charAt(end) == ' ' ? 1 : 0);
        }
        return parts;
    }

    private boolean registerCompassSensors() {
        try {
            if (compassSensorManager == null) {
                compassSensorManager = (SensorManager) getSystemService(SENSOR_SERVICE);
            }
            if (compassSensorManager == null) return false;

            if (compassListener == null) {
                compassListener = new SensorEventListener() {
                    private final float[] rotationMatrix = new float[9];
                    private final float[] remappedMatrix = new float[9];
                    private final float[] orientation = new float[3];

                    @Override
                    public void onSensorChanged(SensorEvent event) {
                        if (!compassActive || event == null) return;
                        float azimuthDeg = Float.NaN;
                        if (event.sensor.getType() == Sensor.TYPE_ROTATION_VECTOR) {
                            SensorManager.getRotationMatrixFromVector(rotationMatrix, event.values);
                            azimuthDeg = computeRemappedAzimuth(rotationMatrix, remappedMatrix, orientation);
                        } else if (event.sensor.getType() == Sensor.TYPE_ACCELEROMETER) {
                            System.arraycopy(event.values, 0, lastAccel, 0, Math.min(3, event.values.length));
                            hasAccel = true;
                        } else if (event.sensor.getType() == Sensor.TYPE_MAGNETIC_FIELD) {
                            System.arraycopy(event.values, 0, lastMagnet, 0, Math.min(3, event.values.length));
                            hasMagnet = true;
                        }

                        if (Float.isNaN(azimuthDeg) && hasAccel && hasMagnet) {
                            if (SensorManager.getRotationMatrix(rotationMatrix, null, lastAccel, lastMagnet)) {
                                azimuthDeg = computeRemappedAzimuth(rotationMatrix, remappedMatrix, orientation);
                            }
                        }

                        if (!Float.isNaN(azimuthDeg)) {
                            if (Float.isNaN(smoothedAzimuth)) {
                                smoothedAzimuth = azimuthDeg;
                            } else {
                                float diff = ((azimuthDeg - smoothedAzimuth + 540f) % 360f) - 180f;
                                smoothedAzimuth = ((smoothedAzimuth + diff * 0.22f) + 360f) % 360f;
                            }
                            long now = System.currentTimeMillis();
                            if (now - lastCompassEmitMs >= 45L) {
                                lastCompassEmitMs = now;
                                notifyJsCallback("__onAndroidCompassHeading", String.format(Locale.US, "%.2f", smoothedAzimuth));
                            }
                        }
                    }

                    @Override
                    public void onAccuracyChanged(Sensor sensor, int accuracy) {}
                };
            }

            unregisterCompassSensors();
            rotationVectorSensor = compassSensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
            if (rotationVectorSensor != null) {
                return compassSensorManager.registerListener(compassListener, rotationVectorSensor, SensorManager.SENSOR_DELAY_UI);
            }
            accelSensor = compassSensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            magnetSensor = compassSensorManager.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD);
            if (accelSensor != null && magnetSensor != null) {
                boolean ok1 = compassSensorManager.registerListener(compassListener, accelSensor, SensorManager.SENSOR_DELAY_UI);
                boolean ok2 = compassSensorManager.registerListener(compassListener, magnetSensor, SensorManager.SENSOR_DELAY_UI);
                return ok1 && ok2;
            }
        } catch (Exception ignored) {}
        return false;
    }

    private float computeRemappedAzimuth(float[] rotationMatrix, float[] remappedMatrix, float[] orientation) {
        int rotation = Surface.ROTATION_0;
        try {
            if (getWindowManager() != null && getWindowManager().getDefaultDisplay() != null) {
                rotation = getWindowManager().getDefaultDisplay().getRotation();
            }
        } catch (Exception ignored) {}

        int axisX = SensorManager.AXIS_X;
        int axisY = SensorManager.AXIS_Y;
        if (rotation == Surface.ROTATION_90) {
            axisX = SensorManager.AXIS_Y;
            axisY = SensorManager.AXIS_MINUS_X;
        } else if (rotation == Surface.ROTATION_180) {
            axisX = SensorManager.AXIS_MINUS_X;
            axisY = SensorManager.AXIS_MINUS_Y;
        } else if (rotation == Surface.ROTATION_270) {
            axisX = SensorManager.AXIS_MINUS_Y;
            axisY = SensorManager.AXIS_X;
        }
        SensorManager.remapCoordinateSystem(rotationMatrix, axisX, axisY, remappedMatrix);
        SensorManager.getOrientation(remappedMatrix, orientation);
        float deg = (float) Math.toDegrees(orientation[0]);
        return (deg + 360f) % 360f;
    }

    private void unregisterCompassSensors() {
        try {
            if (compassSensorManager != null && compassListener != null) {
                compassSensorManager.unregisterListener(compassListener);
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onDestroy() {
        compassActive = false;
        unregisterCompassSensors();
        if (mediaStateReceiverRegistered) {
            try {
                unregisterReceiver(mediaStateReceiver);
            } catch (Exception ignored) {}
            mediaStateReceiverRegistered = false;
        }
        mainHandler.removeCallbacksAndMessages(null);
        stopNativeSpeechInternal(false);
        audioSessionSeq.incrementAndGet();
        releaseNativePlayer();
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {}
            tts = null;
        }
        super.onDestroy();
    }

    private void destroyNativeSpeechRecognizer() {
        if (nativeSpeechRecognizer != null) {
            try {
                nativeSpeechRecognizer.cancel();
            } catch (Exception ignored) {}
            try {
                nativeSpeechRecognizer.destroy();
            } catch (Exception ignored) {}
            nativeSpeechRecognizer = null;
        }
    }

    private void stopNativeSpeechInternal(boolean notifyJs) {
        nativeSpeechActive = false;
        mainHandler.removeCallbacks(nativeSpeechRestartRunnable);
        runOnUiThread(() -> {
            destroyNativeSpeechRecognizer();
            if (notifyJs) {
                notifyJsCallback("__onAndroidSpeechState", "stopped");
            }
        });
    }

    private String bundleResultsToJson(Bundle bundle) {
        JSONArray arr = new JSONArray();
        if (bundle != null) {
            ArrayList<String> matches = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (matches != null) {
                for (String item : matches) {
                    if (item != null && !item.trim().isEmpty()) {
                        arr.put(item.trim());
                    }
                }
            }
        }
        return arr.toString();
    }

    private void startNativeSpeechInternal(final boolean forceRecreate) {
        runOnUiThread(() -> {
            if (!nativeSpeechActive) return;
            if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                nativeSpeechActive = false;
                notifyJsCallback("__onAndroidSpeechError", "not-allowed");
                return;
            }
            if (!SpeechRecognizer.isRecognitionAvailable(MainActivity.this)) {
                nativeSpeechActive = false;
                notifyJsCallback("__onAndroidSpeechError", "unavailable");
                return;
            }

            try {
                if (forceRecreate) {
                    destroyNativeSpeechRecognizer();
                }
                if (nativeSpeechRecognizer == null) {
                    nativeSpeechRecognizer = SpeechRecognizer.createSpeechRecognizer(MainActivity.this);
                    nativeSpeechRecognizer.setRecognitionListener(new RecognitionListener() {
                        @Override
                        public void onReadyForSpeech(Bundle params) {
                            nativeSpeechErrorStreak = 0;
                            notifyJsCallback("__onAndroidSpeechState", "listening");
                        }

                        @Override
                        public void onBeginningOfSpeech() {}

                        @Override
                        public void onRmsChanged(float rmsdB) {}

                        @Override
                        public void onBufferReceived(byte[] buffer) {}

                        @Override
                        public void onEndOfSpeech() {}

                        @Override
                        public void onError(int error) {
                            if (!nativeSpeechActive) return;
                            if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                                nativeSpeechActive = false;
                                notifyJsCallback("__onAndroidSpeechError", "not-allowed");
                                return;
                            }
                            if (error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED || error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE) {
                                nativeSpeechActive = false;
                                notifyJsCallback("__onAndroidSpeechError", "language-unavailable");
                                return;
                            }
                            if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                                nativeSpeechErrorStreak = 0;
                                mainHandler.removeCallbacks(nativeSpeechRestartRunnable);
                                mainHandler.postDelayed(nativeSpeechRestartRunnable, 20);
                                return;
                            }
                            nativeSpeechErrorStreak++;
                            if (nativeSpeechErrorStreak > 8) {
                                nativeSpeechActive = false;
                                notifyJsCallback("__onAndroidSpeechError", "error_" + error);
                                return;
                            }
                            mainHandler.removeCallbacks(nativeSpeechRestartRunnable);
                            mainHandler.postDelayed(() -> {
                                if (nativeSpeechActive) startNativeSpeechInternal(true);
                            }, 160);
                        }

                        @Override
                        public void onResults(Bundle results) {
                            nativeSpeechErrorStreak = 0;
                            String json = bundleResultsToJson(results);
                            notifyJsCallback("__onAndroidSpeechFinal", json);
                            if (nativeSpeechActive) {
                                mainHandler.removeCallbacks(nativeSpeechRestartRunnable);
                                mainHandler.postDelayed(nativeSpeechRestartRunnable, 15);
                            }
                        }

                        @Override
                        public void onPartialResults(Bundle partialResults) {
                            nativeSpeechErrorStreak = 0;
                            String json = bundleResultsToJson(partialResults);
                            if (!"[]".equals(json)) {
                                notifyJsCallback("__onAndroidSpeechPartial", json);
                            }
                        }

                        @Override
                        public void onEvent(int eventType, Bundle params) {}
                    });
                }

                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, nativeSpeechLang);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, nativeSpeechLang);
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 2);
                intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 15000L);
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 550L);
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 850L);
                nativeSpeechRecognizer.startListening(intent);
            } catch (Exception e) {
                nativeSpeechErrorStreak++;
                if (nativeSpeechErrorStreak > 5) {
                    nativeSpeechActive = false;
                    notifyJsCallback("__onAndroidSpeechError", "start_failed");
                } else {
                    mainHandler.postDelayed(() -> {
                        if (nativeSpeechActive) startNativeSpeechInternal(true);
                    }, 180);
                }
            }
        });
    }

    public class AndroidAudioBridge {
        private final WebView webView;

        AndroidAudioBridge(WebView webView) {
            this.webView = webView;
        }

        @JavascriptInterface
        public boolean isAvailable() {
            return true;
        }

        @JavascriptInterface
        public boolean isSpeakReady() {
            return tts != null && ttsReady;
        }

        @JavascriptInterface
        public boolean isSpeaking() {
            try {
                return tts != null && ttsReady && tts.isSpeaking();
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean hasMicPermission() {
            return ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public void requestMicPermission() {
            runOnUiThread(() -> {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    notifyJsCallback("__onAndroidMicPermission", "granted");
                } else {
                    ActivityCompat.requestPermissions(
                        MainActivity.this,
                        new String[]{Manifest.permission.RECORD_AUDIO},
                        REQ_AUDIO_PERMISSION
                    );
                }
            });
        }

        @JavascriptInterface
        public boolean hasNativeSpeechRecognizer() {
            try {
                return SpeechRecognizer.isRecognitionAvailable(MainActivity.this);
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean startNativeSpeech(final String lang) {
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(MainActivity.this)) {
                    return false;
                }
                nativeSpeechLang = (lang != null && !lang.trim().isEmpty()) ? lang.trim() : "ar-SA";
                nativeSpeechErrorStreak = 0;
                nativeSpeechActive = true;
                mainHandler.removeCallbacks(nativeSpeechRestartRunnable);
                startNativeSpeechInternal(false);
                return true;
            } catch (Exception e) {
                nativeSpeechActive = false;
                return false;
            }
        }

        @JavascriptInterface
        public void stopNativeSpeech() {
            stopNativeSpeechInternal(false);
        }

        @JavascriptInterface
        public boolean hasLocationPermission() {
            return hasAnyLocationPermission();
        }

        @JavascriptInterface
        public void requestLocationPermission() {
            runOnUiThread(() -> {
                if (hasAnyLocationPermission()) {
                    notifyJsCallback("__onAndroidLocationPermission", "granted");
                } else {
                    ActivityCompat.requestPermissions(
                        MainActivity.this,
                        new String[]{
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                        },
                        REQ_LOCATION_PERMISSION
                    );
                }
            });
        }

        @JavascriptInterface
        public boolean isLocationEnabled() {
            try {
                LocationManager lm = (LocationManager) getSystemService(LOCATION_SERVICE);
                if (lm == null) return false;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    return lm.isLocationEnabled();
                }
                return lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
                    || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
            } catch (Exception e) {
                return true;
            }
        }

        @JavascriptInterface
        public void openLocationSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void getCurrentLocationNative(final String requestId) {
            final String safeReqId = (requestId != null && !requestId.isEmpty()) ? requestId : ("loc_" + System.currentTimeMillis());
            if (!hasAnyLocationPermission()) {
                emitNativeLocationError(safeReqId, "PERMISSION_DENIED", "Location permission has not been granted.");
                return;
            }
            mainHandler.post(() -> {
                try {
                    final LocationManager lm = (LocationManager) getSystemService(LOCATION_SERVICE);
                    if (lm == null) {
                        emitNativeLocationError(safeReqId, "UNAVAILABLE", "Android LocationManager is unavailable.");
                        return;
                    }

                    Location bestCached = null;
                    String[] candidateProviders = new String[]{
                        LocationManager.GPS_PROVIDER,
                        LocationManager.NETWORK_PROVIDER,
                        LocationManager.PASSIVE_PROVIDER
                    };
                    for (String p : candidateProviders) {
                        try {
                            Location loc = lm.getLastKnownLocation(p);
                            if (loc != null && isBetterLocation(loc, bestCached)) {
                                bestCached = loc;
                            }
                        } catch (SecurityException | IllegalArgumentException ignored) {}
                    }

                    long now = System.currentTimeMillis();
                    if (bestCached != null && (now - bestCached.getTime()) <= 120_000L && bestCached.getAccuracy() <= 150f) {
                        emitNativeLocationSuccess(safeReqId, bestCached);
                        return;
                    }

                    final Location fallbackCached = bestCached;
                    final AtomicBoolean completed = new AtomicBoolean(false);
                    final List<LocationListener> activeListeners = new ArrayList<>();
                    final Runnable cleanupAll = () -> {
                        for (LocationListener l : activeListeners) {
                            try {
                                lm.removeUpdates(l);
                            } catch (Exception ignored) {}
                        }
                        activeListeners.clear();
                    };

                    List<String> activeProviders = new ArrayList<>();
                    if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                        activeProviders.add(LocationManager.NETWORK_PROVIDER);
                    }
                    if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                        activeProviders.add(LocationManager.GPS_PROVIDER);
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        try {
                            if (lm.hasProvider(LocationManager.FUSED_PROVIDER) && lm.isProviderEnabled(LocationManager.FUSED_PROVIDER)) {
                                activeProviders.add(LocationManager.FUSED_PROVIDER);
                            }
                        } catch (Exception ignored) {}
                    }

                    if (activeProviders.isEmpty()) {
                        if (fallbackCached != null) {
                            emitNativeLocationSuccess(safeReqId, fallbackCached);
                        } else {
                            emitNativeLocationError(safeReqId, "LOCATION_DISABLED", "Device Location (GPS) is switched off.");
                        }
                        return;
                    }

                    final Runnable timeoutRunnable = () -> {
                        if (completed.compareAndSet(false, true)) {
                            cleanupAll.run();
                            if (fallbackCached != null) {
                                emitNativeLocationSuccess(safeReqId, fallbackCached);
                            } else {
                                emitNativeLocationError(safeReqId, "TIMEOUT", "Timed out waiting for a GPS fix.");
                            }
                        }
                    };
                    mainHandler.postDelayed(timeoutRunnable, 8000L);

                    for (String provider : activeProviders) {
                        LocationListener listener = new LocationListener() {
                            @Override
                            public void onLocationChanged(Location location) {
                                if (location != null && completed.compareAndSet(false, true)) {
                                    mainHandler.removeCallbacks(timeoutRunnable);
                                    cleanupAll.run();
                                    emitNativeLocationSuccess(safeReqId, location);
                                }
                            }

                            @Override
                            public void onStatusChanged(String p, int status, Bundle extras) {}

                            @Override
                            public void onProviderEnabled(String p) {}

                            @Override
                            public void onProviderDisabled(String p) {}
                        };
                        activeListeners.add(listener);
                        try {
                            lm.requestLocationUpdates(provider, 0L, 0f, listener, Looper.getMainLooper());
                        } catch (Exception ignored) {}
                    }
                } catch (Exception e) {
                    emitNativeLocationError(safeReqId, "ERROR", e.getMessage() != null ? e.getMessage() : "Location failed.");
                }
            });
        }

        private boolean isBetterLocation(Location candidate, Location currentBest) {
            if (currentBest == null) return true;
            long timeDelta = candidate.getTime() - currentBest.getTime();
            if (timeDelta > 120_000L) return true;
            if (timeDelta < -120_000L) return false;
            return candidate.getAccuracy() < currentBest.getAccuracy();
        }

        private void emitNativeLocationSuccess(String requestId, Location loc) {
            try {
                JSONObject obj = new JSONObject();
                obj.put("success", true);
                obj.put("requestId", requestId);
                obj.put("lat", loc.getLatitude());
                obj.put("lng", loc.getLongitude());
                obj.put("accuracy", loc.hasAccuracy() ? loc.getAccuracy() : 0);
                obj.put("provider", loc.getProvider() != null ? loc.getProvider() : "android");
                notifyJsCallback("__onAndroidLocationResult", obj.toString());
            } catch (Exception ignored) {}
        }

        private void emitNativeLocationError(String requestId, String code, String message) {
            try {
                JSONObject obj = new JSONObject();
                obj.put("success", false);
                obj.put("requestId", requestId);
                obj.put("code", code);
                obj.put("message", message);
                notifyJsCallback("__onAndroidLocationResult", obj.toString());
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public boolean startCompass() {
            compassActive = true;
            runOnUiThread(MainActivity.this::registerCompassSensors);
            return true;
        }

        @JavascriptInterface
        public void stopCompass() {
            compassActive = false;
            runOnUiThread(MainActivity.this::unregisterCompassSensors);
        }

        @JavascriptInterface
        public boolean openExternalUrl(final String url) {
            if (url == null) return false;
            final String trimmed = url.trim();
            if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://") && !trimmed.startsWith("geo:")) {
                return false;
            }
            try {
                Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(trimmed));
                viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(viewIntent);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String consumePendingDeepLink() {
            String url = pendingDeepLinkUrl;
            pendingDeepLinkUrl = null;
            return url;
        }

        @JavascriptInterface
        public void setNativeWindowBackground(final String hexColor) {
            if (hexColor == null || hexColor.trim().isEmpty()) return;
            runOnUiThread(() -> {
                try {
                    int parsed = android.graphics.Color.parseColor(hexColor.trim());
                    if (getWindow() != null && getWindow().getDecorView() != null) {
                        getWindow().getDecorView().setBackgroundColor(parsed);
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public boolean hasGoogleSignIn() {
            return true;
        }

        @JavascriptInterface
        public String getAppSigningSha1() {
            return computeAppSigningSha1();
        }

        @JavascriptInterface
        public String getAppSigningSha256() {
            return computeAppSigningSha256();
        }

        @JavascriptInterface
        public boolean signInWithGoogleNative(final String serverClientId) {
            if (serverClientId == null || serverClientId.trim().isEmpty()) {
                try {
                    JSONObject err = new JSONObject();
                    err.put("success", false);
                    err.put("errorCode", -3);
                    err.put("message", "Missing Firebase OAuth client ID.");
                    notifyJsCallback("__onAndroidGoogleSignIn", err.toString());
                } catch (Exception ignored) {}
                return false;
            }
            runOnUiThread(() -> {
                try {
                    GoogleSignInOptions gso = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                        .requestIdToken(serverClientId.trim())
                        .requestEmail()
                        .requestProfile()
                        .build();
                    GoogleSignInClient client = GoogleSignIn.getClient(MainActivity.this, gso);
                    client.signOut().addOnCompleteListener(MainActivity.this, task -> {
                        try {
                            Intent signInIntent = client.getSignInIntent();
                            startActivityForResult(signInIntent, REQ_GOOGLE_SIGNIN);
                        } catch (Exception launchErr) {
                            try {
                                JSONObject err = new JSONObject();
                                err.put("success", false);
                                err.put("errorCode", -4);
                                err.put("message", launchErr.getMessage() != null ? launchErr.getMessage() : "Unable to launch Google Sign-In.");
                                err.put("sha1", computeAppSigningSha1());
                                err.put("sha256", computeAppSigningSha256());
                                err.put("packageName", getPackageName());
                                notifyJsCallback("__onAndroidGoogleSignIn", err.toString());
                            } catch (Exception ignored) {}
                        }
                    });
                } catch (Exception e) {
                    try {
                        JSONObject err = new JSONObject();
                        err.put("success", false);
                        err.put("errorCode", -5);
                        err.put("message", e.getMessage() != null ? e.getMessage() : "Google Play Services unavailable.");
                        err.put("sha1", computeAppSigningSha1());
                        err.put("sha256", computeAppSigningSha256());
                        err.put("packageName", getPackageName());
                        notifyJsCallback("__onAndroidGoogleSignIn", err.toString());
                    } catch (Exception ignored) {}
                }
            });
            return true;
        }

        @JavascriptInterface
        public void signOutGoogleNative(final String serverClientId) {
            if (serverClientId == null || serverClientId.trim().isEmpty()) return;
            runOnUiThread(() -> {
                try {
                    GoogleSignInOptions gso = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                        .requestIdToken(serverClientId.trim())
                        .requestEmail()
                        .build();
                    GoogleSignIn.getClient(MainActivity.this, gso).signOut();
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public boolean speak(final String text, final String lang, final float rate, final String sessionId) {
            if (tts == null || text == null || text.trim().isEmpty()) {
                return false;
            }
            if (!ttsReady) {
                synchronized (ttsLock) {
                    long deadline = System.currentTimeMillis() + 600L;
                    while (!ttsReady && System.currentTimeMillis() < deadline) {
                        try {
                            ttsLock.wait(200L);
                        } catch (InterruptedException ignored) {
                            break;
                        }
                    }
                }
            }
            if (!ttsReady) {
                return false;
            }
            try {
                if ("ar".equalsIgnoreCase(lang)) {
                    int langResult = tts.setLanguage(Locale.forLanguageTag("ar-SA"));
                    if (langResult == TextToSpeech.LANG_MISSING_DATA || langResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                        int genericAr = tts.setLanguage(new Locale("ar"));
                        if (genericAr == TextToSpeech.LANG_MISSING_DATA || genericAr == TextToSpeech.LANG_NOT_SUPPORTED) {
                            return false;
                        }
                    }
                } else {
                    int langResult = tts.setLanguage(Locale.US);
                    if (langResult == TextToSpeech.LANG_MISSING_DATA || langResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                        int defResult = tts.setLanguage(Locale.getDefault());
                        if (defResult == TextToSpeech.LANG_MISSING_DATA || defResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                            return false;
                        }
                    }
                }
                tts.setSpeechRate(Math.max(0.5f, Math.min(2.0f, rate)));

                final String finalSessionId = sessionId != null ? sessionId : "tts";
                List<String> parts = splitTtsText(text, 3500);
                for (int i = 0; i < parts.size(); i++) {
                    boolean isLast = (i == parts.size() - 1);
                    String uttId = isLast ? finalSessionId : (finalSessionId + "__part_" + i);
                    Bundle params = new Bundle();
                    params.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, uttId);
                    tts.speak(
                        parts.get(i),
                        i == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD,
                        params,
                        uttId
                    );
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void stopSpeak() {
            if (tts != null) {
                try {
                    tts.stop();
                } catch (Exception ignored) {}
            }
        }

        @JavascriptInterface
        public void playUrl(final String url, final float volume, final boolean loop, final String sessionId) {
            if (url == null || url.trim().isEmpty()) {
                notifyJsCallback("__onAndroidAudioError", sessionId);
                return;
            }
            final int mySeq = audioSessionSeq.incrementAndGet();
            new Thread(() -> {
                synchronized (playerLock) {
                    if (audioSessionSeq.get() != mySeq) {
                        return;
                    }
                    releaseNativePlayer();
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
                        if (url.contains("translate.google")) {
                            headers.put("Referer", "https://translate.google.com/");
                        }
                        mp.setDataSource(MainActivity.this, Uri.parse(url), headers);
                        float clampedVol = Math.max(0.0f, Math.min(1.0f, volume));
                        mp.setVolume(clampedVol, clampedVol);
                        mp.setLooping(loop);
                        mp.setOnPreparedListener(player -> {
                            if (audioSessionSeq.get() != mySeq) {
                                try { player.stop(); player.release(); } catch (Exception ignored) {}
                                return;
                            }
                            try {
                                notifyJsCallback("__onAndroidAudioPrepared", sessionId);
                                player.start();
                            } catch (Exception e) {
                                notifyJsCallback("__onAndroidAudioError", sessionId);
                            }
                        });
                        mp.setOnCompletionListener(player -> {
                            if (audioSessionSeq.get() == mySeq && !loop) {
                                notifyJsCallback("__onAndroidAudioEnd", sessionId);
                            }
                        });
                        mp.setOnErrorListener((player, what, extra) -> {
                            if (audioSessionSeq.get() == mySeq) {
                                notifyJsCallback("__onAndroidAudioError", sessionId);
                            }
                            return true;
                        });
                        nativePlayer = mp;
                        mp.prepareAsync();
                    } catch (Exception e) {
                        if (audioSessionSeq.get() == mySeq) {
                            notifyJsCallback("__onAndroidAudioError", sessionId);
                        }
                    }
                }
            }).start();
        }

        @JavascriptInterface
        public void setUrlVolume(final float volume) {
            synchronized (playerLock) {
                if (nativePlayer != null) {
                    try {
                        float v = Math.max(0.0f, Math.min(1.0f, volume));
                        nativePlayer.setVolume(v, v);
                    } catch (Exception ignored) {}
                }
            }
        }

        @JavascriptInterface
        public void stopUrl() {
            audioSessionSeq.incrementAndGet();
            releaseNativePlayer();
            try {
                Intent stopAdhan = new Intent(MainActivity.this, SanctuaryAdhanService.class);
                stopAdhan.setAction(SanctuaryAdhanService.ACTION_STOP_ADHAN);
                startService(stopAdhan);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void playNotificationSound() {
            try {
                Uri notification = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                if (notification == null) {
                    notification = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                }
                if (notification != null) {
                    Ringtone r = RingtoneManager.getRingtone(getApplicationContext(), notification);
                    if (r != null) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                            r.setAudioAttributes(
                                new AudioAttributes.Builder()
                                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_COMMUNICATION_INSTANT)
                                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                    .build()
                            );
                        }
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                            r.setVolume(1.0f);
                        }
                        r.play();
                    }
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public boolean hasNotificationPermission() {
            return SanctuaryAlarmReceiver.canPostNotifications(getApplicationContext());
        }

        @JavascriptInterface
        public void ensureNotificationChannels() {
            try {
                SanctuaryAlarmReceiver.ensureAllChannels(getApplicationContext());
            } catch (Exception e) {
                Log.w("MainActivity", "ensureNotificationChannels failed", e);
            }
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(MainActivity.this, "android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(() -> {
                    try {
                        ActivityCompat.requestPermissions(MainActivity.this, new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_NOTIF_PERMISSION);
                    } catch (Exception e) {
                        Log.w("MainActivity", "requestNotificationPermission failed", e);
                    }
                });
            } else if (!SanctuaryAlarmReceiver.canPostNotifications(getApplicationContext())) {
                openAppNotificationSettings();
            }
        }

        @JavascriptInterface
        public boolean canScheduleExactAlarms() {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    AlarmManager am = (AlarmManager) getSystemService(ALARM_SERVICE);
                    return am != null && am.canScheduleExactAlarms();
                }
            } catch (Exception ignored) {}
            return true;
        }

        @JavascriptInterface
        public void openExactAlarmSettings() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                        intent.setData(Uri.parse("package:" + getPackageName()));
                        startActivity(intent);
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public boolean isBatteryOptimizationIgnored() {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                    return pm != null && pm.isIgnoringBatteryOptimizations(getPackageName());
                }
            } catch (Exception ignored) {}
            return true;
        }

        @JavascriptInterface
        public void requestIgnoreBatteryOptimization() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                        if (pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName())) {
                            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                            intent.setData(Uri.parse("package:" + getPackageName()));
                            startActivity(intent);
                            return;
                        }
                    }
                } catch (Exception e) {
                    try {
                        Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                        startActivity(fallback);
                    } catch (Exception ignored) {}
                }
            });
        }

        @JavascriptInterface
        public int scheduleNativeAlarms(final String alarmsJson) {
            if (alarmsJson == null || alarmsJson.trim().isEmpty()) return 0;
            try {
                JSONArray array = new JSONArray(alarmsJson);
                return SanctuaryAlarmReceiver.scheduleAlarmList(getApplicationContext(), array);
            } catch (Exception e) {
                Log.e("MainActivity", "scheduleNativeAlarms failed", e);
                return 0;
            }
        }

        @JavascriptInterface
        public boolean scheduleTestAlarm(final String title, final String body, final String channelId, final int delaySeconds) {
            try {
                int clampedSec = Math.max(2, Math.min(60, delaySeconds));
                long triggerAtMs = System.currentTimeMillis() + (clampedSec * 1000L);
                JSONObject item = new JSONObject();
                item.put("key", "test-closed-app-" + triggerAtMs);
                item.put("triggerAtMs", triggerAtMs);
                item.put("title", (title != null && !title.trim().isEmpty()) ? title : "Habibi Sanctuary Alert Test");
                item.put("body", body != null ? body : "Notifications are working on your device.");
                item.put("channelId", (channelId != null && !channelId.trim().isEmpty()) ? channelId : "community_v4");
                item.put("actionUrl", "/#/notifications");
                item.put("skipGap", true);
                JSONArray arr = new JSONArray();
                arr.put(item);
                return SanctuaryAlarmReceiver.scheduleAlarmList(getApplicationContext(), arr) > 0;
            } catch (Exception e) {
                Log.e("MainActivity", "scheduleTestAlarm failed", e);
                return false;
            }
        }

        @JavascriptInterface
        public String getNotificationDiagnostics() {
            JSONObject diag = new JSONObject();
            try {
                Context appCtx = getApplicationContext();
                boolean postGranted = Build.VERSION.SDK_INT < 33
                    || ContextCompat.checkSelfPermission(appCtx, "android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
                diag.put("sdkInt", Build.VERSION.SDK_INT);
                diag.put("postNotifGranted", postGranted);
                diag.put("areNotificationsEnabled", SanctuaryAlarmReceiver.canPostNotifications(appCtx));
                diag.put("exactAlarmsGranted", canScheduleExactAlarms());
                diag.put("batteryIgnored", isBatteryOptimizationIgnored());
                diag.put("livePushRunning", SanctuaryLivePushService.isRunning());
                diag.put("pushConfigured", SanctuaryPushSyncReceiver.isConfigured(appCtx));
                diag.put("pushLastStatus", SanctuaryPushSyncReceiver.getLastSyncStatus(appCtx));
                diag.put("pushLastError", SanctuaryPushSyncReceiver.getLastSyncError(appCtx));
                diag.put("pushBackendUrl", SanctuaryPushSyncReceiver.getBackendUrl(appCtx));
                diag.put("savedAlarmsCount", SanctuaryAlarmReceiver.getSavedAlarmsCount(appCtx));
                diag.put("channels", SanctuaryAlarmReceiver.getChannelDiagnostics(appCtx));
            } catch (Exception e) {
                Log.w("MainActivity", "getNotificationDiagnostics failed", e);
            }
            return diag.toString();
        }

        @JavascriptInterface
        public void cancelNativeAlarmsByPrefix(final String prefix) {
            if (prefix == null || prefix.trim().isEmpty()) return;
            try {
                SanctuaryAlarmReceiver.cancelByPrefix(getApplicationContext(), prefix);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void recordAppActivity() {
            try {
                SanctuaryAlarmReceiver.recordAppActivityAndResetInactivityAlarms(getApplicationContext());
            } catch (Exception e) {
                Log.w("MainActivity", "recordAppActivity failed", e);
            }
        }

        @JavascriptInterface
        public boolean showImmediateNotification(
            final String title,
            final String body,
            final String rawChannelId,
            final String actionUrl,
            final int notifId
        ) {
            return SanctuaryAlarmReceiver.showHighPriorityNotification(
                getApplicationContext(),
                title,
                body,
                rawChannelId,
                actionUrl,
                notifId
            );
        }

        @JavascriptInterface
        public boolean registerBackgroundPushSync(
            final String backendUrl,
            final String deviceToken,
            final long initialSeq
        ) {
            try {
                SanctuaryPushSyncReceiver.saveConfigAndStart(
                    getApplicationContext(),
                    backendUrl,
                    deviceToken,
                    initialSeq
                );
                return SanctuaryPushSyncReceiver.isConfigured(getApplicationContext());
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean clearBackgroundPushSync() {
            try {
                SanctuaryPushSyncReceiver.clearConfigAndCancel(getApplicationContext());
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean isLivePushServiceActive() {
            return SanctuaryLivePushService.isRunning();
        }

        @JavascriptInterface
        public boolean restartLivePushService() {
            try {
                Context appCtx = getApplicationContext();
                SanctuaryAlarmReceiver.ensureAllChannels(appCtx);
                SanctuaryPushSyncReceiver.ensureScheduled(appCtx, true);
                SanctuaryLivePushService.startIfConfigured(appCtx);
                return SanctuaryPushSyncReceiver.isConfigured(appCtx);
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean openAppNotificationSettings() {
            try {
                Intent intent;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                    intent.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                } else {
                    intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    intent.setData(Uri.parse("package:" + getPackageName()));
                }
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean isIgnoringBatteryOptimizations() {
            try {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
                    return true;
                }
                PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                return pm != null && pm.isIgnoringBatteryOptimizations(getPackageName());
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean requestIgnoreBatteryOptimizations() {
            try {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
                    return true;
                }
                PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                if (pm != null && pm.isIgnoringBatteryOptimizations(getPackageName())) {
                    return true;
                }
                Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
                return true;
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(fallback);
                    return true;
                } catch (Exception ignored) {
                    return false;
                }
            }
        }

        @JavascriptInterface
        public boolean playMediaPlaylist(final String payloadJson) {
            if (payloadJson == null || payloadJson.trim().isEmpty()) return false;
            try {
                Intent svc = new Intent(MainActivity.this, SanctuaryMediaPlaybackService.class);
                svc.setAction(SanctuaryMediaPlaybackService.ACTION_SET_PLAYLIST);
                svc.putExtra(SanctuaryMediaPlaybackService.EXTRA_PAYLOAD_JSON, payloadJson);
                ContextCompat.startForegroundService(MainActivity.this, svc);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean playMediaSingle(
            final String url,
            final String title,
            final String subtitle,
            final float volume,
            final boolean loop,
            final String sessionId,
            final String route
        ) {
            if (url == null || url.trim().isEmpty()) return false;
            try {
                Intent svc = new Intent(MainActivity.this, SanctuaryMediaPlaybackService.class);
                svc.setAction(SanctuaryMediaPlaybackService.ACTION_PLAY_SINGLE);
                svc.putExtra(SanctuaryMediaPlaybackService.EXTRA_URL, url);
                svc.putExtra(SanctuaryMediaPlaybackService.EXTRA_TITLE, title != null ? title : "Habibi Sanctuary Audio");
                svc.putExtra(SanctuaryMediaPlaybackService.EXTRA_SUBTITLE, subtitle != null ? subtitle : "Muslim Habibi");
                svc.putExtra(SanctuaryMediaPlaybackService.EXTRA_VOLUME, volume);
                svc.putExtra(SanctuaryMediaPlaybackService.EXTRA_LOOP, loop);
                svc.putExtra(SanctuaryMediaPlaybackService.EXTRA_SESSION_ID, sessionId != null ? sessionId : "single");
                svc.putExtra(SanctuaryMediaPlaybackService.EXTRA_ROUTE, route != null ? route : "/#/");
                ContextCompat.startForegroundService(MainActivity.this, svc);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void mediaPlay() {
            sendMediaServiceAction(SanctuaryMediaPlaybackService.ACTION_PLAY);
        }

        @JavascriptInterface
        public void mediaPause() {
            sendMediaServiceAction(SanctuaryMediaPlaybackService.ACTION_PAUSE);
        }

        @JavascriptInterface
        public void mediaTogglePlay() {
            sendMediaServiceAction(SanctuaryMediaPlaybackService.ACTION_TOGGLE);
        }

        @JavascriptInterface
        public void mediaNext() {
            sendMediaServiceAction(SanctuaryMediaPlaybackService.ACTION_NEXT);
        }

        @JavascriptInterface
        public void mediaPrev() {
            sendMediaServiceAction(SanctuaryMediaPlaybackService.ACTION_PREV);
        }

        @JavascriptInterface
        public void mediaSeekTo(final long positionMs) {
            try {
                Intent svc = new Intent(MainActivity.this, SanctuaryMediaPlaybackService.class);
                svc.setAction(SanctuaryMediaPlaybackService.ACTION_SEEK_TO);
                svc.putExtra(SanctuaryMediaPlaybackService.EXTRA_SEEK_MS, Math.max(0L, positionMs));
                startService(svc);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void mediaSetSpeed(final float speed) {
            try {
                Intent svc = new Intent(MainActivity.this, SanctuaryMediaPlaybackService.class);
                svc.setAction(SanctuaryMediaPlaybackService.ACTION_SET_SPEED);
                svc.putExtra(SanctuaryMediaPlaybackService.EXTRA_SPEED, speed);
                startService(svc);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void mediaSetRepeatMode(final String repeatMode) {
            try {
                Intent svc = new Intent(MainActivity.this, SanctuaryMediaPlaybackService.class);
                svc.setAction(SanctuaryMediaPlaybackService.ACTION_SET_REPEAT);
                svc.putExtra(SanctuaryMediaPlaybackService.EXTRA_REPEAT_MODE, repeatMode != null ? repeatMode : "none");
                startService(svc);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void mediaSetAutoPlay(final boolean enabled) {
            try {
                Intent svc = new Intent(MainActivity.this, SanctuaryMediaPlaybackService.class);
                svc.setAction(SanctuaryMediaPlaybackService.ACTION_SET_AUTOPLAY);
                svc.putExtra(SanctuaryMediaPlaybackService.EXTRA_AUTOPLAY, enabled);
                startService(svc);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void mediaSetVolume(final float volume) {
            try {
                Intent svc = new Intent(MainActivity.this, SanctuaryMediaPlaybackService.class);
                svc.setAction(SanctuaryMediaPlaybackService.ACTION_SET_VOLUME);
                svc.putExtra(SanctuaryMediaPlaybackService.EXTRA_VOLUME, volume);
                startService(svc);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void mediaStop() {
            sendMediaServiceAction(SanctuaryMediaPlaybackService.ACTION_STOP);
        }

        @JavascriptInterface
        public String getMediaStateJson() {
            return SanctuaryMediaPlaybackService.getLatestStateJson();
        }

        private void sendMediaServiceAction(final String action) {
            try {
                Intent svc = new Intent(MainActivity.this, SanctuaryMediaPlaybackService.class);
                svc.setAction(action);
                startService(svc);
            } catch (Exception ignored) {}
        }
    }
}

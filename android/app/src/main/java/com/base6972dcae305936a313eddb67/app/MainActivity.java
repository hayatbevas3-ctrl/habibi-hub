package com.base6972dcae305936a313eddb67.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicInteger;

public class MainActivity extends BridgeActivity {

    private static final int REQ_NOTIF_PERMISSION = 4001;
    private static final int REQ_AUDIO_PERMISSION = 4002;
    private static final String CHROME_UA =
        "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";

    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private final Object ttsLock = new Object();
    private MediaPlayer nativePlayer;
    private final Object playerLock = new Object();
    private final AtomicInteger audioSessionSeq = new AtomicInteger(0);
    private volatile String pendingDeepLinkUrl = null;
    private volatile PermissionRequest pendingWebAudioPermission = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Pre-create all v2 notification channels with sound & high importance on startup
        SanctuaryAlarmReceiver.ensureAllChannels(getApplicationContext());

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
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

            CookieManager cookieManager = CookieManager.getInstance();
            cookieManager.setAcceptCookie(true);
            cookieManager.setAcceptThirdPartyCookies(webView, true);

            webView.setWebChromeClient(new WebChromeClient() {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    if (request == null) return;
                    runOnUiThread(() -> {
                        String[] resources = request.getResources();
                        boolean wantsAudio = false;
                        if (resources != null) {
                            for (String res : resources) {
                                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                                    wantsAudio = true;
                                    break;
                                }
                            }
                        }
                        if (!wantsAudio) {
                            try {
                                request.grant(resources);
                            } catch (Exception ignored) {}
                            return;
                        }
                        if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                            try {
                                request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                            } catch (Exception ignored) {}
                        } else {
                            pendingWebAudioPermission = request;
                            ActivityCompat.requestPermissions(
                                MainActivity.this,
                                new String[]{Manifest.permission.RECORD_AUDIO},
                                REQ_AUDIO_PERMISSION
                            );
                        }
                    });
                }
            });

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
            PermissionRequest req = pendingWebAudioPermission;
            pendingWebAudioPermission = null;
            if (req != null) {
                runOnUiThread(() -> {
                    try {
                        if (granted) {
                            req.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                        } else {
                            req.deny();
                        }
                    } catch (Exception ignored) {}
                });
            }
            notifyJsCallback("__onAndroidMicPermission", granted ? "granted" : "denied");
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        String actionUrl = intent.getStringExtra(SanctuaryAlarmReceiver.EXTRA_ACTION_URL);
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

    @Override
    public void onDestroy() {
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
        public boolean openExternalUrl(final String url) {
            if (url == null || (!url.startsWith("https://") && !url.startsWith("http://"))) {
                return false;
            }
            try {
                Intent browserIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(browserIntent);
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
        }

        @JavascriptInterface
        public void playNotificationSound() {
            try {
                Uri notification = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                if (notification != null) {
                    Ringtone r = RingtoneManager.getRingtone(getApplicationContext(), notification);
                    if (r != null) {
                        r.play();
                    }
                }
            } catch (Exception ignored) {}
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
        public void scheduleNativeAlarms(final String alarmsJson) {
            if (alarmsJson == null || alarmsJson.trim().isEmpty()) return;
            try {
                JSONArray array = new JSONArray(alarmsJson);
                SanctuaryAlarmReceiver.scheduleAlarmList(getApplicationContext(), array);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void cancelNativeAlarmsByPrefix(final String prefix) {
            if (prefix == null || prefix.trim().isEmpty()) return;
            try {
                SanctuaryAlarmReceiver.cancelByPrefix(getApplicationContext(), prefix);
            } catch (Exception ignored) {}
        }
    }
}

package com.habibisanctuary.app;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.IBinder;

import androidx.annotation.Nullable;

/**
 * Lightweight watchdog service with stopWithTask="false" that immediately re-arms
 * saved scheduled prayer/alarm alerts and the native background push sync cycle
 * whenever the user swipes Habibi Sanctuary away from the recent apps list.
 */
public class SanctuaryTaskWatchdogService extends Service {

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        Context appCtx = getApplicationContext();
        try {
            SanctuaryAlarmReceiver.rescheduleSavedAlarms(appCtx);
        } catch (Exception ignored) {
        }
        try {
            SanctuaryPushSyncReceiver.scheduleNext(appCtx, 5_000L);
        } catch (Exception ignored) {
        }
        try {
            SanctuaryLivePushService.startIfConfigured(appCtx);
        } catch (Exception ignored) {
        }
        super.onTaskRemoved(rootIntent);
    }
}

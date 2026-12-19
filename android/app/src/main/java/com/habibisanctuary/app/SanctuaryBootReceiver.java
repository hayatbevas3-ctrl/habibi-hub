package com.habibisanctuary.app;

import android.app.AlarmManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.UserManager;
import android.util.Log;

public class SanctuaryBootReceiver extends BroadcastReceiver {
    private static final String TAG = "SanctuaryBoot";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        boolean isExactAlarmStateChanged =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action);

        if (
            Intent.ACTION_BOOT_COMPLETED.equals(action) ||
            Intent.ACTION_LOCKED_BOOT_COMPLETED.equals(action) ||
            Intent.ACTION_MY_PACKAGE_REPLACED.equals(action) ||
            Intent.ACTION_TIME_CHANGED.equals(action) ||
            Intent.ACTION_TIMEZONE_CHANGED.equals(action) ||
            "android.intent.action.QUICKBOOT_POWERON".equals(action) ||
            "com.htc.intent.action.QUICKBOOT_POWERON".equals(action) ||
            isExactAlarmStateChanged
        ) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                UserManager um = (UserManager) context.getSystemService(Context.USER_SERVICE);
                if (um != null && !um.isUserUnlocked()) {
                    Log.i(TAG, "Device still locked during " + action + "; waiting for BOOT_COMPLETED after unlock");
                    return;
                }
            }
            Log.i(TAG, "Rescheduling native alarms & push sync after " + action);
            try {
                SanctuaryAlarmReceiver.ensureAllChannels(context);
                SanctuaryAlarmReceiver.rescheduleSavedAlarms(context);
                SanctuaryAlarmReceiver.ensureInactivityChainIfMissing(context);
            } catch (Exception e) {
                Log.w(TAG, "Failed rescheduling saved alarms on " + action, e);
            }
            try {
                SanctuaryPushSyncReceiver.scheduleNext(context, 8_000L);
            } catch (Exception e) {
                Log.w(TAG, "Failed scheduling push sync on " + action, e);
            }
            try {
                SanctuaryLivePushService.startIfConfigured(context);
            } catch (Exception e) {
                Log.w(TAG, "Failed starting live push service on " + action, e);
            }
        }
    }
}

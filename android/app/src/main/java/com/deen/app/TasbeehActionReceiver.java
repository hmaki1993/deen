package com.deen.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Non-exported internal receiver for Tasbeeh notification action buttons
 * (avoids PendingIntent.getService background start restrictions on Android 12+).
 */
public class TasbeehActionReceiver extends BroadcastReceiver {
    public static final String ACTION_NOTIF_STOP = "com.deen.app.INTERNAL_TASBEEH_STOP";
    public static final String ACTION_NOTIF_NEXT_DHIKR = "com.deen.app.INTERNAL_TASBEEH_NEXT";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (ACTION_NOTIF_STOP.equals(action)) {
            TasbeehController.stopMode(context);
        } else if (ACTION_NOTIF_NEXT_DHIKR.equals(action)) {
            TasbeehStore.cycleSelectedDhikr(context, 1);
            if (TasbeehStore.isActive(context)) {
                TasbeehOverlayManager.getInstance().showOrUpdate(context);
            }
            TasbeehWidgetProvider.updateAllWidgets(context);
        } else {
            TasbeehWidgetProvider.handleInternalAction(context, intent);
        }
    }
}

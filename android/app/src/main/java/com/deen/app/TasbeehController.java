package com.deen.app;

import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.widget.Toast;
import androidx.core.content.ContextCompat;

/**
 * Central coordinator for starting/stopping Open Tasbeeh mode,
 * deduplicating hardware volume presses across screen-on/screen-off sources,
 * triggering 100x milestone feedback, and coalescing Home Screen Widget refreshes.
 */
public final class TasbeehController {
    public static final int SOURCE_ACCESSIBILITY = 1;
    public static final int SOURCE_VOLUME_DELTA = 2;
    public static final int SOURCE_ACTIVITY = 3;
    public static final int SOURCE_MANUAL = 4;

    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static volatile long lastPressElapsedMs = 0L;
    private static volatile int lastPressSource = 0;
    private static Runnable pendingWidgetRefresh = null;

    private TasbeehController() {}

    public static synchronized void startMode(Context context, boolean showSetupHintToast) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        TasbeehStore.setActive(appCtx, true);

        try {
            Intent svcIntent = new Intent(appCtx, TasbeehService.class);
            svcIntent.setAction(TasbeehService.ACTION_START);
            ContextCompat.startForegroundService(appCtx, svcIntent);
        } catch (Exception e) {
            // Avoid leaving is_active stuck true if FGS start is blocked by OS
            TasbeehStore.setActive(appCtx, false);
            TasbeehWidgetProvider.updateAllWidgets(appCtx);
            return;
        }

        flushWidgetUpdateNow(appCtx);

        if (showSetupHintToast && !TasbeehStore.canDrawOverlays(appCtx)) {
            try {
                Toast.makeText(
                    appCtx,
                    "بدأ وضع التسبيح — فعّل (الظهور فوق التطبيقات) من داخل دين لإظهار المربع الجانبي",
                    Toast.LENGTH_LONG
                ).show();
            } catch (Exception ignored) {
            }
        }
    }

    public static synchronized void stopMode(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        TasbeehStore.setActive(appCtx, false);

        try {
            Intent svcIntent = new Intent(appCtx, TasbeehService.class);
            svcIntent.setAction(TasbeehService.ACTION_STOP);
            appCtx.stopService(svcIntent);
        } catch (Exception ignored) {
        }

        TasbeehService.restoreOrphanedVolumeIfNeeded(appCtx);
        TasbeehOverlayManager.getInstance().hide();
        flushWidgetUpdateNow(appCtx);
    }

    public static synchronized boolean toggleMode(Context context, boolean showSetupHintToast) {
        if (context == null) return false;
        boolean next = !TasbeehStore.isActive(context);
        if (next) {
            startMode(context, showSetupHintToast);
        } else {
            stopMode(context);
        }
        return next;
    }

    public static synchronized TasbeehStore.IncrementResult handleHardwareCount(Context context, int source) {
        return handleHardwareCount(context, source, 1);
    }

    public static synchronized TasbeehStore.IncrementResult handleHardwareCount(Context context, int source, int steps) {
        if (context == null) return null;
        Context appCtx = context.getApplicationContext();

        if (source != SOURCE_MANUAL && !TasbeehStore.isActive(appCtx)) {
            return null;
        }

        long now = SystemClock.elapsedRealtime();
        // Prevent double-counting if two capture paths fire for the exact same physical press
        if (source != SOURCE_MANUAL && lastPressSource != 0 && lastPressSource != source && (now - lastPressElapsedMs) < 160L) {
            return null;
        }
        // Guard hardware switch bounce (< 45ms)
        if (source != SOURCE_MANUAL && (now - lastPressElapsedMs) < 45L) {
            return null;
        }

        lastPressElapsedMs = now;
        lastPressSource = source;

        TasbeehStore.IncrementResult result = TasbeehStore.incrementCurrentDhikrBy(appCtx, steps);

        // Trigger 100x milestone whenever a 100 boundary is reached or crossed (e.g. 99 -> 100 or 99 -> 101)
        int prevBucket = result.prevCount / 100;
        int newBucket = result.newCount / 100;
        if (result.newCount > 0 && newBucket > prevBucket) {
            TasbeehFeedbackHelper.triggerMilestone100(appCtx, result.dhikr, newBucket * 100, result.todayTotal);
        }

        scheduleCoalescedWidgetUpdate(appCtx);
        return result;
    }

    public static void scheduleCoalescedWidgetUpdate(final Context context) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        MAIN_HANDLER.post(() -> {
            if (pendingWidgetRefresh != null) {
                MAIN_HANDLER.removeCallbacks(pendingWidgetRefresh);
            }
            pendingWidgetRefresh = () -> {
                pendingWidgetRefresh = null;
                TasbeehWidgetProvider.updateAllWidgets(appCtx);
            };
            MAIN_HANDLER.postDelayed(pendingWidgetRefresh, 180L);
        });
    }

    public static void flushWidgetUpdateNow(final Context context) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        MAIN_HANDLER.post(() -> {
            if (pendingWidgetRefresh != null) {
                MAIN_HANDLER.removeCallbacks(pendingWidgetRefresh);
                pendingWidgetRefresh = null;
            }
            TasbeehWidgetProvider.updateAllWidgets(appCtx);
        });
    }
}

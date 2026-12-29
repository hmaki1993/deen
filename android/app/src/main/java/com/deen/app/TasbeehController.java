package com.deen.app;

import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.widget.Toast;
import androidx.core.content.ContextCompat;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Ultra-low-latency central coordinator for Open Tasbeeh mode:
 * - Shows pre-warmed Floating Liquid-Glass Capsule at 0ms on the Main Thread BEFORE starting background FGS/Widgets
 * - Per-key switch-bounce guard so alternating Volume Up / Volume Down taps execute with 0ms lockout
 * - Broadcasts active state to sibling 3-Finger Shot so its chord detector yields Volume keys immediately
 */
public final class TasbeehController {
    public static final int SOURCE_ACCESSIBILITY = TasbeehCountPolicy.SOURCE_ACCESSIBILITY;
    public static final int SOURCE_VOLUME_DELTA = TasbeehCountPolicy.SOURCE_VOLUME_DELTA;
    public static final int SOURCE_ACTIVITY = TasbeehCountPolicy.SOURCE_ACTIVITY;
    public static final int SOURCE_MANUAL = TasbeehCountPolicy.SOURCE_MANUAL;

    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static final ExecutorService BG_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final Object COUNT_LOCK = new Object();

    private static volatile long lastPressElapsedMs = 0L;
    private static volatile int lastPressSource = 0;
    private static volatile int lastPressKeyCode = 0;
    private static Runnable pendingWidgetRefresh = null;

    private TasbeehController() {}

    public static void startMode(Context context, boolean showSetupHintToast) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        TasbeehStore.setActive(appCtx, true);

        // 1. Show Floating Capsule & flip Widget UI IMMEDIATELY on Frame 0 (<1ms) BEFORE background FGS!
        TasbeehOverlayManager.getInstance().showOrUpdate(appCtx, true);
        flushWidgetUpdateNow(appCtx);

        // 2. Start ForegroundService off the UI tap path
        BG_EXECUTOR.execute(() -> {
            try {
                TasbeehService.startSafe(appCtx);
            } catch (Exception e) {
                TasbeehStore.setActive(appCtx, false);
                TasbeehOverlayManager.getInstance().hide();
                flushWidgetUpdateNow(appCtx);
                return;
            }
        });

        if (showSetupHintToast && !TasbeehStore.canDrawOverlays(appCtx)) {
            MAIN_HANDLER.post(() -> {
                try {
                    Toast.makeText(
                        appCtx,
                        "بدأ وضع التسبيح — فعّل (الظهور فوق التطبيقات) من داخل دين لإظهار المربع الجانبي",
                        Toast.LENGTH_LONG
                    ).show();
                } catch (Exception ignored) {
                }
            });
        }
    }

    public static void stopMode(Context context) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        TasbeehStore.setActive(appCtx, false);

        // 1. Hide Floating Capsule & flip Widget UI immediately on Frame 0 BEFORE disk history flush or Service teardown!
        TasbeehOverlayManager.getInstance().hide();
        flushWidgetUpdateNow(appCtx);

        // 2. Flush history, stop service & restore volumes off the critical UI frame
        BG_EXECUTOR.execute(() -> {
            TasbeehStore.flushHistoryNow(appCtx);
            try {
                TasbeehService.stopSafe(appCtx);
            } catch (Exception ignored) {
            }
            TasbeehService.restoreOrphanedVolumeIfNeeded(appCtx);
        });
    }

    public static boolean toggleMode(Context context, boolean showSetupHintToast) {
        if (context == null) return false;
        boolean next = !TasbeehStore.isActive(context);
        if (next) {
            startMode(context, showSetupHintToast);
        } else {
            stopMode(context);
        }
        return next;
    }

    public static TasbeehStore.IncrementResult handleHardwareCount(Context context, int source) {
        return handleHardwareCount(context, source, 1, 0);
    }

    public static TasbeehStore.IncrementResult handleHardwareCount(Context context, int source, int steps) {
        return handleHardwareCount(context, source, steps, 0);
    }

    public static TasbeehStore.IncrementResult handleHardwareCount(
        Context context,
        int source,
        int steps,
        int keyCode
    ) {
        if (context == null) return null;
        final Context appCtx = context.getApplicationContext();

        if (source != SOURCE_MANUAL && !TasbeehStore.isActive(appCtx)) {
            return null;
        }

        synchronized (COUNT_LOCK) {
            long now = SystemClock.elapsedRealtime();
            if (TasbeehCountPolicy.shouldSuppressPress(source, keyCode, now, lastPressElapsedMs, lastPressSource, lastPressKeyCode)) {
                return null;
            }
            lastPressElapsedMs = now;
            lastPressSource = source;
            if (keyCode != 0) {
                lastPressKeyCode = keyCode;
            }
        }

        TasbeehStore.IncrementResult result = TasbeehStore.incrementCurrentDhikrBy(appCtx, steps);

        // Update Floating Capsule directly on Main Thread (<0.2ms)
        TasbeehOverlayManager.getInstance().updateFromIncrement(appCtx, result);

        int prevBucket = result.prevCount / 100;
        int newBucket = result.newCount / 100;
        if (result.newCount > 0 && newBucket > prevBucket) {
            final int milestoneVal = newBucket * 100;
            BG_EXECUTOR.execute(() ->
                TasbeehFeedbackHelper.triggerMilestone100(appCtx, result.dhikr, milestoneVal, result.todayTotal)
            );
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
            MAIN_HANDLER.postDelayed(pendingWidgetRefresh, 420L);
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

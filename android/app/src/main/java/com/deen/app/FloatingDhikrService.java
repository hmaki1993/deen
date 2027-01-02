package com.deen.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import org.json.JSONObject;

/**
 * One-shot alarm-driven Foreground Service for Floating Side-Edge Dhikr.
 * Triggered directly by AlarmManager (PendingIntent.getForegroundService) so
 * OEM background broadcast restrictions (e.g. Transsion Usf_Hiber BroadcastQueue
 * drops) cannot swallow periodic dhikr or cloud-sync alarms.
 */
public class FloatingDhikrService extends Service {
    public static final String ACTION_FIRE_DHIKR_ALARM = "com.deen.app.SERVICE_FIRE_FLOATING_DHIKR";
    public static final String ACTION_DHIKR_CLOUD_CHECK = "com.deen.app.SERVICE_DHIKR_CLOUD_CHECK";

    private static final String TAG = PrayerAlarmReceiver.TAG_DHIKR;
    private static final String CHANNEL_ID = "deen_floating_dhikr_live_v1";
    private static final int NOTIF_ID = 78741;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private Runnable pendingStop = null;
    private volatile int latestStartId = 0;

    public static void stop(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        try {
            appCtx.stopService(new Intent(appCtx, FloatingDhikrService.class));
        } catch (Exception ignored) {
        }
    }

    private void ensureForeground() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && nm.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "الذكر الجانبي المباشر",
                    NotificationManager.IMPORTANCE_MIN
                );
                ch.setShowBadge(false);
                ch.setSound(null, null);
                ch.enableVibration(false);
                nm.createNotificationChannel(ch);
            }

            Intent launch = new Intent(this, MainActivity.class);
            launch.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(this, 7874, launch, piFlags);

            Notification notif = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("دين — ذكر الله")
                .setContentText("تحديث وعرض الذكر")
                .setPriority(NotificationCompat.PRIORITY_MIN)
                .setSilent(true)
                .setShowWhen(false)
                .setContentIntent(pi)
                .build();

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(NOTIF_ID, notif);
            }
        } catch (Throwable t) {
            Log.w(TAG, "fgs_start_error", t);
        }
    }

    private void scheduleStop(final int startId, long delayMs) {
        mainHandler.post(() -> {
            if (pendingStop != null) {
                mainHandler.removeCallbacks(pendingStop);
            }
            pendingStop = () -> {
                if (startId != latestStartId) return;
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        stopForeground(STOP_FOREGROUND_REMOVE);
                    } else {
                        stopForeground(true);
                    }
                } catch (Exception ignored) {
                }
                Log.w(TAG, "service_stopped startId=" + startId);
                stopSelfResult(startId);
            };
            mainHandler.postDelayed(pendingStop, Math.max(0L, delayMs));
        });
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureForeground();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        latestStartId = startId;
        if (pendingStop != null) {
            mainHandler.removeCallbacks(pendingStop);
            pendingStop = null;
        }
        ensureForeground();
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_DHIKR_CLOUD_CHECK.equals(action)) {
            handleCloudCheck(startId);
        } else {
            handleFireDhikrAlarm(startId);
        }
        return START_NOT_STICKY;
    }

    private void handleFireDhikrAlarm(final int startId) {
        final Context appCtx = getApplicationContext();
        final SharedPreferences fp = appCtx.getSharedPreferences(PrayerAlarmReceiver.PREFS_NAME, Context.MODE_PRIVATE);
        final int fdInterval = fp.getInt(
            PrayerAlarmReceiver.KEY_FLOATING_DHIKR_INTERVAL_MIN,
            PrayerAlarmReceiver.DEFAULT_DHIKR_INTERVAL_MIN
        );
        if (fdInterval <= 0) {
            PrayerAlarmReceiver.scheduleNextFloatingDhikr(appCtx, 0);
            scheduleStop(startId, 0L);
            return;
        }

        // Synchronously schedule the next alarm BEFORE any network I/O so the chain can never break
        PrayerAlarmReceiver.scheduleNextFloatingDhikr(appCtx, fdInterval);
        final boolean unlocked = PrayerPreReminderOverlay.isScreenUnlocked(appCtx);
        final boolean canOverlay = PrayerPreReminderOverlay.canShow(appCtx);
        Log.w(TAG, "service_alarm_fired intervalMin=" + fdInterval + " unlocked=" + unlocked + " canOverlay=" + canOverlay);

        final PowerManager.WakeLock wl = PrayerAlarmReceiver.acquireShortWakeLock(appCtx, "deen:DhikrServiceWakeLock");
        new Thread(() -> {
            try {
                JSONObject latestCloud = PrayerAlarmReceiver.refreshFloatingDhikrFromCloudSync(appCtx);
                int latestInterval = fp.getInt(
                    PrayerAlarmReceiver.KEY_FLOATING_DHIKR_INTERVAL_MIN,
                    PrayerAlarmReceiver.DEFAULT_DHIKR_INTERVAL_MIN
                );
                if (latestInterval != fdInterval) {
                    PrayerAlarmReceiver.scheduleNextFloatingDhikr(appCtx, latestInterval);
                }
                if (latestInterval <= 2) {
                    PrayerAlarmReceiver.cancelDhikrCloudCheck(appCtx);
                } else {
                    PrayerAlarmReceiver.ensureDhikrCloudCheckScheduled(appCtx);
                }
                if (latestInterval <= 0) {
                    scheduleStop(startId, 0L);
                    return;
                }

                String latestStamp = "";
                String latestText = "";
                if (latestCloud != null) {
                    String textAr = latestCloud.optString("text_ar", "");
                    String textEn = latestCloud.optString("text_en", "");
                    latestStamp = latestCloud.optString("id", "") + ":" + latestCloud.optString("updated_at", "") + ":" + textAr;
                    boolean isAr = "ar".equals(TasbeehStore.getWidgetLang(appCtx));
                    latestText = isAr
                        ? (!textAr.isEmpty() ? textAr : textEn)
                        : (!textEn.isEmpty() ? textEn : textAr);
                }
                String prevStamp = fp.getString(PrayerAlarmReceiver.KEY_LAST_SEEN_CLOUD_DHIKR, "");
                boolean isNewBroadcast = !latestStamp.isEmpty() && !prevStamp.isEmpty() && !prevStamp.equals(latestStamp);

                boolean nowUnlocked = PrayerPreReminderOverlay.isScreenUnlocked(appCtx);
                if (!nowUnlocked) {
                    if (isNewBroadcast && !latestText.isEmpty()) {
                        PrayerAlarmReceiver.showDhikrNotification(appCtx, latestText);
                        fp.edit().putString(PrayerAlarmReceiver.KEY_LAST_SEEN_CLOUD_DHIKR, latestStamp).apply();
                        Log.w(TAG, "alarm_shown_locked_notif=true");
                    } else if (prevStamp.isEmpty() && !latestStamp.isEmpty()) {
                        fp.edit().putString(PrayerAlarmReceiver.KEY_LAST_SEEN_CLOUD_DHIKR, latestStamp).apply();
                    }
                    scheduleStop(startId, 200L);
                } else {
                    final String display = (isNewBroadcast && !latestText.isEmpty())
                        ? latestText
                        : PrayerAlarmReceiver.pickNextFloatingDhikrText(appCtx);
                    long durationMs = PrayerAlarmReceiver.getFloatingDhikrDurationMs(appCtx);
                    boolean shownOverlay = PrayerPreReminderOverlay.showFloatingDhikr(
                        appCtx, display, durationMs, () -> PrayerAlarmReceiver.showDhikrNotification(appCtx, display)
                    );
                    if (!shownOverlay) {
                        PrayerAlarmReceiver.showDhikrNotification(appCtx, display);
                    }
                    if (!latestStamp.isEmpty()) {
                        fp.edit().putString(PrayerAlarmReceiver.KEY_LAST_SEEN_CLOUD_DHIKR, latestStamp).apply();
                    }
                    Log.w(TAG, "alarm_shown overlay=" + shownOverlay + " isNew=" + isNewBroadcast + " durMs=" + durationMs);
                    scheduleStop(startId, shownOverlay ? (durationMs + 1200L) : 300L);
                }
            } catch (Throwable t) {
                Log.w(TAG, "service_alarm_error", t);
                scheduleStop(startId, 200L);
            } finally {
                PrayerAlarmReceiver.releaseWakeLockQuietly(wl);
            }
        }, "deen-dhikr-svc-alarm").start();
    }

    private void handleCloudCheck(final int startId) {
        final Context appCtx = getApplicationContext();
        final SharedPreferences fp = appCtx.getSharedPreferences(PrayerAlarmReceiver.PREFS_NAME, Context.MODE_PRIVATE);
        final int fdInterval = fp.getInt(
            PrayerAlarmReceiver.KEY_FLOATING_DHIKR_INTERVAL_MIN,
            PrayerAlarmReceiver.DEFAULT_DHIKR_INTERVAL_MIN
        );
        if (fdInterval <= 2) {
            PrayerAlarmReceiver.cancelDhikrCloudCheck(appCtx);
            scheduleStop(startId, 0L);
            return;
        }

        final boolean unlocked = PrayerPreReminderOverlay.isScreenUnlocked(appCtx);
        PrayerAlarmReceiver.scheduleNextDhikrCloudCheck(appCtx, unlocked ? 120_000L : 600_000L);

        final PowerManager.WakeLock wl = PrayerAlarmReceiver.acquireShortWakeLock(appCtx, "deen:DhikrCloudCheckWakeLock");
        new Thread(() -> {
            try {
                JSONObject latestCloud = PrayerAlarmReceiver.refreshFloatingDhikrFromCloudSync(appCtx);
                int latestInterval = fp.getInt(
                    PrayerAlarmReceiver.KEY_FLOATING_DHIKR_INTERVAL_MIN,
                    PrayerAlarmReceiver.DEFAULT_DHIKR_INTERVAL_MIN
                );
                if (latestInterval != fdInterval) {
                    PrayerAlarmReceiver.scheduleNextFloatingDhikr(appCtx, latestInterval);
                }
                if (latestInterval <= 2) {
                    PrayerAlarmReceiver.cancelDhikrCloudCheck(appCtx);
                }

                if (latestCloud != null) {
                    String textAr = latestCloud.optString("text_ar", "");
                    String textEn = latestCloud.optString("text_en", "");
                    String stamp = latestCloud.optString("id", "") + ":" + latestCloud.optString("updated_at", "") + ":" + textAr;
                    String prev = fp.getString(PrayerAlarmReceiver.KEY_LAST_SEEN_CLOUD_DHIKR, "");
                    if (prev.isEmpty()) {
                        if (!stamp.isEmpty()) {
                            fp.edit().putString(PrayerAlarmReceiver.KEY_LAST_SEEN_CLOUD_DHIKR, stamp).apply();
                        }
                        scheduleStop(startId, 200L);
                    } else if (!stamp.isEmpty() && !prev.equals(stamp)) {
                        boolean isAr = "ar".equals(TasbeehStore.getWidgetLang(appCtx));
                        String display = isAr
                            ? (!textAr.isEmpty() ? textAr : textEn)
                            : (!textEn.isEmpty() ? textEn : textAr);
                        if (!display.isEmpty()) {
                            long durationMs = PrayerAlarmReceiver.getFloatingDhikrDurationMs(appCtx);
                            boolean shown = PrayerPreReminderOverlay.showFloatingDhikr(
                                appCtx, display, durationMs, () -> PrayerAlarmReceiver.showDhikrNotification(appCtx, display)
                            );
                            if (!shown) {
                                PrayerAlarmReceiver.showDhikrNotification(appCtx, display);
                            }
                            fp.edit().putString(PrayerAlarmReceiver.KEY_LAST_SEEN_CLOUD_DHIKR, stamp).apply();
                            Log.w(TAG, "cloud_check_shown overlay=" + shown);
                            scheduleStop(startId, shown ? (durationMs + 1200L) : 200L);
                        } else {
                            scheduleStop(startId, 200L);
                        }
                    } else {
                        scheduleStop(startId, 200L);
                    }
                } else {
                    scheduleStop(startId, 200L);
                }
            } catch (Throwable t) {
                Log.w(TAG, "service_cloud_error", t);
                scheduleStop(startId, 200L);
            } finally {
                PrayerAlarmReceiver.releaseWakeLockQuietly(wl);
            }
        }, "deen-dhikr-svc-cloud").start();
    }

    @Override
    public void onDestroy() {
        if (pendingStop != null) {
            mainHandler.removeCallbacks(pendingStop);
            pendingStop = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}

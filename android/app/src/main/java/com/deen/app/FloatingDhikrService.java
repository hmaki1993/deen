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
import android.os.IBinder;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Ultra-lightweight silent Foreground Service that keeps Floating Side-Edge Dhikr
 * live-synced and working outside the app even on OEMs (Infinix XOS / Tecno HiOS)
 * that freeze background AlarmManager wakeups.
 * Uses an unkillable ScheduledExecutorService (4s fixed delay):
 * - When screen is off/locked (canShow == false), returns in microseconds with 0 network/wakelocks.
 * - The instant screen is unlocked, resumes polling within <= 4s automatically.
 */
public class FloatingDhikrService extends Service {
    private static final String TAG = "DeenDhikr";
    private static final String CHANNEL_ID = "deen_floating_dhikr_live_v1";
    private static final int NOTIF_ID = 78741;
    private static final long POLL_INTERVAL_SEC = 4L;

    private static volatile FloatingDhikrService activeInstance = null;

    private ScheduledExecutorService scheduler;
    private volatile long lastPeriodicShowMs = 0L;
    private volatile boolean destroyed = false;

    public static void startOrUpdate(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        FloatingDhikrService inst = activeInstance;
        if (inst != null && !inst.destroyed) {
            inst.onConfigUpdated();
            return;
        }
        try {
            Intent svc = new Intent(appCtx, FloatingDhikrService.class);
            ContextCompat.startForegroundService(appCtx, svc);
        } catch (Exception e) {
            Log.w(TAG, "startForegroundService failed", e);
        }
    }

    public static void ensureRunningIfEnabled(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        SharedPreferences prefs = appCtx.getSharedPreferences(PrayerAlarmReceiver.PREFS_NAME, Context.MODE_PRIVATE);
        int interval = prefs.getInt(PrayerAlarmReceiver.KEY_FLOATING_DHIKR_INTERVAL_MIN, 30);
        if (interval > 0) {
            startOrUpdate(appCtx);
        }
    }

    public static void stop(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        try {
            appCtx.stopService(new Intent(appCtx, FloatingDhikrService.class));
        } catch (Exception ignored) {
        }
    }

    private void pollOnceSafe() {
        if (destroyed) return;
        try {
            Context appCtx = getApplicationContext();
            SharedPreferences prefs = appCtx.getSharedPreferences(PrayerAlarmReceiver.PREFS_NAME, Context.MODE_PRIVATE);
            int intervalMin = prefs.getInt(PrayerAlarmReceiver.KEY_FLOATING_DHIKR_INTERVAL_MIN, 30);
            if (intervalMin <= 0) {
                stopSelf();
                return;
            }

            if (!PrayerPreReminderOverlay.canShow(appCtx)) {
                return;
            }

            checkCloudLatest(appCtx, prefs);

            long now = System.currentTimeMillis();
            if (lastPeriodicShowMs == 0L) {
                lastPeriodicShowMs = now;
            } else if (now - lastPeriodicShowMs >= intervalMin * 60_000L) {
                lastPeriodicShowMs = now;
                PrayerAlarmReceiver.refreshFloatingDhikrFromCloudSync(appCtx);
                String nextText = PrayerAlarmReceiver.pickNextFloatingDhikrText(appCtx);
                if (nextText != null && !nextText.isEmpty() && PrayerPreReminderOverlay.canShow(appCtx)) {
                    boolean shown = PrayerPreReminderOverlay.showFloatingDhikr(appCtx, nextText);
                    Log.w(TAG, "shown_periodic=" + shown);
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "poll error", t);
        }
    }

    private void checkCloudLatest(Context appCtx, SharedPreferences prefs) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(PrayerAlarmReceiver.SUPABASE_DHIKR_LATEST_URL);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setUseCaches(false);
            conn.setConnectTimeout(3500);
            conn.setReadTimeout(3500);
            conn.setRequestProperty("Cache-Control", "no-cache");
            conn.setRequestProperty("apikey", PrayerAlarmReceiver.SUPABASE_PUBLISHABLE_KEY);
            conn.setRequestProperty("Authorization", "Bearer " + PrayerAlarmReceiver.SUPABASE_PUBLISHABLE_KEY);
            conn.setRequestProperty("Accept", "application/json");
            int code = conn.getResponseCode();
            if (code >= 200 && code < 300) {
                try (BufferedReader br = new BufferedReader(
                        new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                    StringBuilder sb = new StringBuilder();
                    char[] buf = new char[1024];
                    int n;
                    while ((n = br.read(buf)) != -1 && sb.length() < 16384) {
                        sb.append(buf, 0, n);
                    }
                    String body = sb.toString().trim();
                    if (body.startsWith("[")) {
                        JSONArray arr = new JSONArray(body);
                        if (arr.length() > 0) {
                            JSONObject top = arr.optJSONObject(0);
                            if (top != null) {
                                String textAr = top.optString("text_ar", "");
                                String textEn = top.optString("text_en", "");
                                String stamp = top.optString("id", "") + ":" + top.optString("updated_at", "") + ":" + textAr;
                                String prev = prefs.getString(PrayerAlarmReceiver.KEY_LAST_SEEN_CLOUD_DHIKR, "");
                                if (!stamp.isEmpty()) {
                                    prefs.edit().putString(PrayerAlarmReceiver.KEY_LAST_SEEN_CLOUD_DHIKR, stamp).apply();
                                }
                                if (!prev.isEmpty() && !stamp.isEmpty() && !prev.equals(stamp)) {
                                    boolean isAr = "ar".equals(TasbeehStore.getWidgetLang(appCtx));
                                    String display = isAr
                                        ? (!textAr.isEmpty() ? textAr : textEn)
                                        : (!textEn.isEmpty() ? textEn : textAr);
                                    if (!display.isEmpty() && PrayerPreReminderOverlay.canShow(appCtx)) {
                                        lastPeriodicShowMs = System.currentTimeMillis();
                                        boolean shown = PrayerPreReminderOverlay.showFloatingDhikr(appCtx, display);
                                        Log.w(TAG, "shown_cloud=" + shown);
                                    }
                                }
                            }
                        }
                    }
                }
            } else {
                Log.w(TAG, "poll HTTP " + code);
            }
        } catch (Exception e) {
            Log.w(TAG, "poll exception", e);
        } finally {
            if (conn != null) {
                try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }
    }

    private void onConfigUpdated() {
        if (destroyed) return;
        SharedPreferences prefs = getSharedPreferences(PrayerAlarmReceiver.PREFS_NAME, Context.MODE_PRIVATE);
        int intervalMin = prefs.getInt(PrayerAlarmReceiver.KEY_FLOATING_DHIKR_INTERVAL_MIN, 30);
        if (intervalMin <= 0) {
            stopSelf();
        }
    }

    private void ensureForeground() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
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
            .setContentTitle("دين — الذكر الجانبي مفعّل")
            .setContentText("يظهر الذكر تلقائياً على الشاشة")
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setSilent(true)
            .setOngoing(true)
            .setShowWhen(false)
            .setContentIntent(pi)
            .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIF_ID, notif);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        destroyed = false;
        activeInstance = this;
        ensureForeground();
        lastPeriodicShowMs = System.currentTimeMillis();

        SharedPreferences prefs = getSharedPreferences(PrayerAlarmReceiver.PREFS_NAME, Context.MODE_PRIVATE);
        int interval = prefs.getInt(PrayerAlarmReceiver.KEY_FLOATING_DHIKR_INTERVAL_MIN, 30);
        Log.w(TAG, "service_started intervalMin=" + interval);

        scheduler = Executors.newSingleThreadScheduledExecutor((r) -> {
            Thread t = new Thread(r, "deen-dhikr-live");
            t.setDaemon(true);
            return t;
        });
        scheduler.scheduleWithFixedDelay(this::pollOnceSafe, 2L, POLL_INTERVAL_SEC, TimeUnit.SECONDS);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        ensureForeground();
        onConfigUpdated();
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        destroyed = true;
        if (activeInstance == this) {
            activeInstance = null;
        }
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}

package com.deen.app;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.AlarmManagerCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Fires local Prayer Time (with full offline Adhan audio) & Morning/Evening Azkar
 * notifications at exact scheduled times even when the app is closed, and restores
 * saved alarms on device reboot or app update.
 */
public class PrayerAlarmReceiver extends BroadcastReceiver {
    public static final String ACTION_FIRE_ALARM = "com.deen.app.FIRE_PRAYER_ALARM";
    public static final String PREFS_NAME = "deen_prayer_alarms_prefs";
    public static final String KEY_ALARMS_JSON = "scheduled_alarms_json";
    public static final String KEY_ADHAN_ID = "selected_adhan_id";
    private static final String KEY_MAIN_ENABLED = "prayer_main_enabled";
    private static final String KEY_MUTED_PRAYERS_JSON = "muted_prayers_json";
    private static final String KEY_LAST_PRAYER_FIRE_MS = "last_prayer_fire_ms";

    public static void saveSchedulePreferences(Context context, Boolean mainEnabled, JSONObject mutedPrayers) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor ed = prefs.edit();
        if (mainEnabled != null) {
            ed.putBoolean(KEY_MAIN_ENABLED, mainEnabled);
        }
        if (mutedPrayers != null) {
            ed.putString(KEY_MUTED_PRAYERS_JSON, mutedPrayers.toString());
        }
        ed.apply();
    }
    private static final String CHANNEL_ID = "deen_prayer_alerts_unified_v1";
    private static final String LEGACY_CHANNEL_ID = "deen_prayer_reminders";
    private static final String LEGACY_CHANNEL_ID_V2 = "deen_prayer_reminders_silent_v2";

    public static String getSavedAdhanId(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getString(KEY_ADHAN_ID, "adhan_nafees");
    }

    public static void setSavedAdhanId(Context context, String adhanId) {
        if (adhanId == null || adhanId.isEmpty()) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_ADHAN_ID, adhanId).apply();
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();

        if (AdhanPlaybackService.ACTION_STOP_ADHAN.equals(action)) {
            try {
                context.stopService(new Intent(context, AdhanPlaybackService.class));
            } catch (Exception ignored) {}
            return;
        }

        if (Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                || "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED".equals(action)) {
            rescheduleFromCurrentLocation(context);
            TasbeehWidgetProvider.updateAllWidgets(context);
            return;
        }

        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            rescheduleFromCurrentLocation(context);
            // Reset Open Tasbeeh active flag cleanly after reboot or app update so state never desyncs
            TasbeehStore.setActive(context, false);
            TasbeehService.restoreOrphanedVolumeIfNeeded(context);
            TasbeehWidgetProvider.updateAllWidgets(context);
            return;
        }

        if (ACTION_FIRE_ALARM.equals(action)) {
            android.os.PowerManager.WakeLock wl = null;
            try {
                android.os.PowerManager pm = (android.os.PowerManager) context.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wl = pm.newWakeLock(
                        android.os.PowerManager.PARTIAL_WAKE_LOCK,
                        "deen:AlarmFireWakeLock"
                    );
                    wl.setReferenceCounted(false);
                    wl.acquire(10_000L);
                }
                final Context appCtx = context.getApplicationContext();
                int id = intent.getIntExtra("id", 7860);
                String title = intent.getStringExtra("title");
                String body = intent.getStringExtra("body");
                boolean isIqamah = intent.getBooleanExtra("isIqamah", id >= 4000 && id < 5000);
                boolean isPreReminder = intent.getBooleanExtra("isPreReminder", id >= 3000 && id < 4000);
                boolean isPrayer = intent.getBooleanExtra("isPrayer", id >= 1000 && id < 2000);
                if (title == null || title.isEmpty()) title = "دين";
                if (body == null) body = "";
                final String finalTitle = title;
                final String finalBody = body;

                if (isIqamah) {
                    String pAr = intent.getStringExtra("prayerNameAr");
                    String pEn = intent.getStringExtra("prayerNameEn");
                    if (pAr == null || pAr.isEmpty()) pAr = title;
                    if (pEn == null || pEn.isEmpty()) pEn = title;
                    if (!PrayerPreReminderOverlay.showIqamah(context, pAr, pEn, () -> showNotification(appCtx, id, finalTitle, finalBody))) {
                        showNotification(context, id, title, body);
                    }
                    return;
                }

                if (isPreReminder) {
                    String pAr = intent.getStringExtra("prayerNameAr");
                    String pEn = intent.getStringExtra("prayerNameEn");
                    int pIdx = id % 10;
                    boolean isSunrise = intent.getBooleanExtra("isSunrise", pIdx == 1);
                    if (pAr == null || pAr.isEmpty()) pAr = title;
                    if (pEn == null || pEn.isEmpty()) pEn = title;
                    boolean shown = PrayerPreReminderOverlay.show(context, pAr, pEn, isSunrise, pIdx, () -> showNotification(appCtx, id, finalTitle, finalBody));
                    if (!shown) {
                        showNotification(context, id, title, body);
                    }
                    return;
                }

                if (isPrayer) {
                    // Prevent duplicate prayer triggers/notifications within 60 seconds
                    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                    long nowMs = System.currentTimeMillis();
                    long lastFireMs = prefs.getLong(KEY_LAST_PRAYER_FIRE_MS, 0L);
                    if (nowMs - lastFireMs >= 0L && nowMs - lastFireMs < 60_000L) {
                        return;
                    }
                    prefs.edit().putLong(KEY_LAST_PRAYER_FIRE_MS, nowMs).apply();
                    TasbeehWidgetProvider.updateAllWidgets(context);

                    // Slide out the sleek side-edge banner at exact Adhan / Sunrise time (NO top heads-up!)
                    String pAr = intent.getStringExtra("prayerNameAr");
                    String pEn = intent.getStringExtra("prayerNameEn");
                    int pIdx = id % 10;
                    boolean isSunrise = intent.getBooleanExtra("isSunrise", pIdx == 1);
                    if (pAr == null || pAr.isEmpty()) pAr = title.replace("دين — ", "").replace("Deen — ", "");
                    if (pEn == null || pEn.isEmpty()) pEn = title.replace("دين — ", "").replace("Deen — ", "");
                    boolean overlayShown = PrayerPreReminderOverlay.showPrayerTime(
                        context, pAr, pEn, isSunrise, () -> showNotification(appCtx, 7861, finalTitle, finalBody)
                    );

                    // Rolling 7-day auto-renewal on Fajr (0) or Isha (5) so alarms NEVER expire after 7 days!
                    if (pIdx == 0 || pIdx == 5) {
                        final PendingResult pendingResult = goAsync();
                        new Thread(() -> {
                            try {
                                rescheduleFromCurrentLocation(appCtx);
                            } finally {
                                if (pendingResult != null) {
                                    try { pendingResult.finish(); } catch (Exception ignored) {}
                                }
                            }
                        }, "deen-alarm-renew").start();
                    }

                    String adhanId = getSavedAdhanId(context);
                    if (!"default".equals(adhanId) && !isSunrise) {
                        try {
                            Intent svcIntent = new Intent(context, AdhanPlaybackService.class);
                            svcIntent.setAction(AdhanPlaybackService.ACTION_PLAY_ADHAN);
                            svcIntent.putExtra(AdhanPlaybackService.EXTRA_ADHAN_ID, adhanId);
                            svcIntent.putExtra(AdhanPlaybackService.EXTRA_TITLE, title);
                            svcIntent.putExtra(AdhanPlaybackService.EXTRA_BODY, body);
                            ContextCompat.startForegroundService(context, svcIntent);
                            return;
                        } catch (Exception ignored) {
                            // Always deliver fallback notification when FGS start is blocked (never silently drop Adhan!)
                            showNotification(context, 7861, title, body);
                            return;
                        }
                    }
                    if (!overlayShown) {
                        showNotification(context, 7861, title, body);
                    }
                    return;
                }

                // Morning / Evening Azkar & Sunnah / Nafl / Khatmah reminders: side-edge banner ONLY (no top shade popup!)
                String openRoute = intent.getStringExtra("openRoute");
                if (!PrayerPreReminderOverlay.showAzkarReminder(context, title, body, openRoute, () -> showNotification(appCtx, id, finalTitle, finalBody))) {
                    showNotification(context, id, title, body);
                }
            } finally {
                if (wl != null && wl.isHeld()) {
                    try { wl.release(); } catch (Exception ignored) {}
                }
            }
        }
    }

    private void showNotification(Context context, int id, String title, String body) {
        NotificationManager nm =
            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                if (nm.getNotificationChannel(LEGACY_CHANNEL_ID) != null) {
                    nm.deleteNotificationChannel(LEGACY_CHANNEL_ID);
                }
                if (nm.getNotificationChannel(LEGACY_CHANNEL_ID_V2) != null) {
                    nm.deleteNotificationChannel(LEGACY_CHANNEL_ID_V2);
                }
            } catch (Exception ignored) {
            }
            if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "الأذان وتنبيهات الصلاة",
                    NotificationManager.IMPORTANCE_DEFAULT
                );
                channel.setDescription("تنبيهات مواقيت الصلوات الخمس وأذكار الصباح والمساء");
                // Silent channel: our custom Hijaz Islamic chime or Adhan audio handles all sound!
                channel.setSound(null, null);
                channel.enableVibration(false);
                nm.createNotificationChannel(channel);
            }
        }

        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent contentIntent = PendingIntent.getActivity(context, id, launchIntent, piFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setColor(0xFFC9A84C)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setSilent(true)
            .setSound(null)
            .setAutoCancel(true)
            .setContentIntent(contentIntent);

        try {
            nm.notify(id, builder.build());
        } catch (SecurityException ignored) {
            // POST_NOTIFICATIONS revoked by user
        }
    }

    public static void rescheduleFromCurrentLocation(Context context) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String existingRaw = prefs.getString(KEY_ALARMS_JSON, null);
        // Only reschedule if the user has prayer notifications enabled
        if (existingRaw == null || existingRaw.trim().isEmpty() || "[]".equals(existingRaw.trim())) {
            return;
        }
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        // Preserve any scheduled Azkar (2000..2999) & Sunnah/Nafl/Khatmah (5000..5999) reminders!
        java.util.List<JSONObject> preservedAzkar = new java.util.ArrayList<>();
        try {
            JSONArray prevArr = new JSONArray(existingRaw);
            for (int i = 0; i < prevArr.length(); i++) {
                JSONObject item = prevArr.optJSONObject(i);
                if (item == null) continue;
                int oldId = item.optInt("id", 0);
                if ((oldId >= 2000 && oldId < 3000) || (oldId >= 5000 && oldId < 6000)) {
                    preservedAzkar.add(item);
                }
            }
        } catch (Exception ignored) {}

        cancelAllSavedAlarms(context);

        double[] coords = PrayerTimesHelper.getSavedLatLng(context);
        int methodId = PrayerTimesHelper.getSavedMethodId(context);
        boolean mainEnabled = prefs.getBoolean(KEY_MAIN_ENABLED, true);
        JSONObject mutedPrayers = new JSONObject();
        try {
            mutedPrayers = new JSONObject(prefs.getString(KEY_MUTED_PRAYERS_JSON, "{}"));
        } catch (Exception ignored) {
        }
        String[] prayerKeys = { "Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib", "Isha" };
        long nowMs = System.currentTimeMillis();
        String[] labelsAr = { "الفجر", "الشروق", "الظهر", "العصر", "المغرب", "العشاء" };
        String[] labelsEn = { "Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib", "Isha" };
        JSONArray nextAlarms = new JSONArray();

        try {
            if (mainEnabled) {
            for (int dayOffset = 0; dayOffset < 7; dayOffset++) {
                java.util.Calendar cal = java.util.Calendar.getInstance();
                cal.add(java.util.Calendar.DAY_OF_MONTH, dayOffset);
                // Set noon before astronomical calculation so DST transitions never shift all 6 prayers by 1 hour
                cal.set(java.util.Calendar.HOUR_OF_DAY, 12);
                cal.set(java.util.Calendar.MINUTE, 0);
                cal.set(java.util.Calendar.SECOND, 0);
                cal.set(java.util.Calendar.MILLISECOND, 0);
                String[] times24 = PrayerTimesHelper.computeTimingsForDate(coords[0], coords[1], cal, methodId);
                boolean isFriday = PrayerTimesHelper.isFriday(cal);
                int maghribHour = 18;
                try {
                    String magStr = PrayerTimesHelper.shiftHHMM(times24[4], PrayerTimesHelper.getEffectiveOffsetMinutes(context, 4));
                    if (magStr != null && magStr.contains(":")) {
                        maghribHour = Integer.parseInt(magStr.split(":")[0]);
                    }
                } catch (Exception ignored) {}
                for (int pIdx = 0; pIdx < 6; pIdx++) {
                    if (mutedPrayers.optBoolean(prayerKeys[pIdx], false)) continue;
                    int effOffset = PrayerTimesHelper.getEffectiveOffsetMinutes(context, pIdx);
                    String rawTime = PrayerTimesHelper.shiftHHMM(times24[pIdx], effOffset);
                    if (rawTime == null || !rawTime.contains(":")) continue;
                    String[] hm = rawTime.split(":");
                    int h = Integer.parseInt(hm[0]);
                    int m = Integer.parseInt(hm[1]);
                    java.util.Calendar fire = (java.util.Calendar) cal.clone();
                    fire.set(java.util.Calendar.HOUR_OF_DAY, h);
                    fire.set(java.util.Calendar.MINUTE, m);
                    fire.set(java.util.Calendar.SECOND, 0);
                    fire.set(java.util.Calendar.MILLISECOND, 0);
                    if (pIdx == 5 && maghribHour >= 12 && h < maghribHour && h < 12) {
                        fire.add(java.util.Calendar.DAY_OF_MONTH, 1);
                    }
                    long triggerAt = fire.getTimeInMillis();

                    // 10-minute pre-reminder side-edge slide overlay for ALL 6 times (including Sunrise!)
                    boolean isSunrise = (pIdx == 1);
                    boolean isJummah = (pIdx == 2 && isFriday);
                    String baseLabelAr = isJummah ? "الجمعة" : labelsAr[pIdx];
                    String pNameAr = isSunrise ? "الشروق" : ("صلاة " + baseLabelAr);
                    String pNameEn = isJummah ? "Jumu'ah" : labelsEn[pIdx];
                    long preAt = triggerAt - 10L * 60L * 1000L;
                    if (preAt > nowMs + 15_000L) {
                        int preId = 3000 + dayOffset * 10 + pIdx;
                        String preTitle = "دين — " + baseLabelAr;
                        String preBody = "متبقي ١٠ دقائق على " + pNameAr;
                        schedulePreReminderAlarm(
                            context, am, preId, preAt, preTitle, preBody,
                            pNameAr, pNameEn, isSunrise
                        );
                        JSONObject preObj = new JSONObject();
                        preObj.put("id", preId);
                        preObj.put("triggerAt", preAt);
                        preObj.put("title", preTitle);
                        preObj.put("body", preBody);
                        preObj.put("isPrayer", false);
                        preObj.put("isPreReminder", true);
                        preObj.put("isSunrise", isSunrise);
                        preObj.put("prayerNameAr", pNameAr);
                        preObj.put("prayerNameEn", pNameEn);
                        nextAlarms.put(preObj);
                    }

                    if (triggerAt <= nowMs + 15_000L) continue;

                    int id = 1000 + dayOffset * 10 + pIdx;
                    String title = "دين — " + baseLabelAr;
                    String body = "حان الآن موعد " + pNameAr;
                    scheduleSingleAlarm(context, am, id, triggerAt, title, body, true, pNameAr, pNameEn, isSunrise);

                    JSONObject obj = new JSONObject();
                    obj.put("id", id);
                    obj.put("triggerAt", triggerAt);
                    obj.put("title", title);
                    obj.put("body", body);
                    obj.put("isPrayer", true);
                    obj.put("isSunrise", isSunrise);
                    obj.put("prayerNameAr", pNameAr);
                    obj.put("prayerNameEn", pNameEn);
                    nextAlarms.put(obj);

                    // Iqamah side-edge banner for the 5 obligatory prayers
                    if (!isSunrise) {
                        int iqamahMins = PrayerTimesHelper.getIqamahMinutesForPrayer(context, pIdx);
                        long iqAt = triggerAt + iqamahMins * 60L * 1000L;
                        if (iqAt > nowMs + 15_000L) {
                            int iqId = 4000 + dayOffset * 10 + pIdx;
                            String iqTitle = "إقامة " + pNameAr;
                            String iqBody = "حان الآن وقت إقامة " + pNameAr;
                            scheduleIqamahAlarm(context, am, iqId, iqAt, iqTitle, iqBody, pNameAr, pNameEn);
                            JSONObject iqObj = new JSONObject();
                            iqObj.put("id", iqId);
                            iqObj.put("triggerAt", iqAt);
                            iqObj.put("title", iqTitle);
                            iqObj.put("body", iqBody);
                            iqObj.put("isPrayer", false);
                            iqObj.put("isIqamah", true);
                            iqObj.put("prayerNameAr", pNameAr);
                            iqObj.put("prayerNameEn", pNameEn);
                            nextAlarms.put(iqObj);
                        }
                    }
                }
            }
            }
            // Re-schedule preserved Azkar & Sunnah/Nafl/Khatmah alarms cleanly across next 7 days
            if (!preservedAzkar.isEmpty()) {
                for (JSONObject az : preservedAzkar) {
                    long tAt = az.optLong("triggerAt", 0L);
                    if (tAt <= 0L) continue;
                    if (tAt <= nowMs + 15_000L) {
                        java.util.Calendar roll = java.util.Calendar.getInstance();
                        roll.setTimeInMillis(tAt);
                        int guard = 0;
                        while (roll.getTimeInMillis() <= nowMs + 15_000L && guard < 12) {
                            roll.add(java.util.Calendar.DAY_OF_MONTH, 7);
                            guard++;
                        }
                        tAt = roll.getTimeInMillis();
                        az.put("triggerAt", tAt);
                    }
                    if (tAt <= nowMs + 15_000L) continue;
                    int azId = az.optInt("id", 2000);
                    String azTitle = az.optString("title", "دين");
                    String azBody = az.optString("body", "");
                    String azRoute = az.optString("openRoute", "");
                    scheduleSingleAlarm(context, am, azId, tAt, azTitle, azBody, false, "", "", false, azRoute);
                    nextAlarms.put(az);
                }
            }
            prefs.edit().putString(KEY_ALARMS_JSON, nextAlarms.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    public static void rescheduleSavedAlarms(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_ALARMS_JSON, null);
        if (raw == null || raw.isEmpty()) return;

        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        long now = System.currentTimeMillis();
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item == null) continue;
                long triggerAt = item.optLong("triggerAt", 0L);
                if (triggerAt <= now + 5000L) continue;

                int id = item.optInt("id", 1000 + i);
                String title = item.optString("title", "دين");
                String body = item.optString("body", "");
                boolean isIqamah = item.optBoolean("isIqamah", id >= 4000 && id < 5000);
                boolean isPreReminder = item.optBoolean("isPreReminder", id >= 3000 && id < 4000);
                boolean isPrayer = item.optBoolean("isPrayer", id >= 1000 && id < 2000);
                if (isIqamah) {
                    scheduleIqamahAlarm(
                        context, am, id, triggerAt, title, body,
                        item.optString("prayerNameAr", title),
                        item.optString("prayerNameEn", title)
                    );
                } else if (isPreReminder) {
                    schedulePreReminderAlarm(
                        context, am, id, triggerAt, title, body,
                        item.optString("prayerNameAr", title),
                        item.optString("prayerNameEn", title),
                        item.optBoolean("isSunrise", (id % 10) == 1)
                    );
                } else {
                    scheduleSingleAlarm(
                        context, am, id, triggerAt, title, body, isPrayer,
                        item.optString("prayerNameAr", ""),
                        item.optString("prayerNameEn", ""),
                        item.optBoolean("isSunrise", (id % 10) == 1),
                        item.optString("openRoute", "")
                    );
                }
            }
        } catch (Exception ignored) {
        }
    }

    public static void scheduleIqamahAlarm(
        Context context,
        AlarmManager am,
        int id,
        long triggerAt,
        String title,
        String body,
        String prayerNameAr,
        String prayerNameEn
    ) {
        Intent alarmIntent = new Intent(context, PrayerAlarmReceiver.class);
        alarmIntent.setAction(ACTION_FIRE_ALARM);
        alarmIntent.putExtra("id", id);
        alarmIntent.putExtra("title", title);
        alarmIntent.putExtra("body", body);
        alarmIntent.putExtra("isPrayer", false);
        alarmIntent.putExtra("isIqamah", true);
        alarmIntent.putExtra("prayerNameAr", prayerNameAr);
        alarmIntent.putExtra("prayerNameEn", prayerNameEn);

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getBroadcast(context, id, alarmIntent, piFlags);
        try {
            AlarmManagerCompat.setExactAndAllowWhileIdle(am, AlarmManager.RTC_WAKEUP, triggerAt, pi);
        } catch (SecurityException ignored) {
            AlarmManagerCompat.setAndAllowWhileIdle(am, AlarmManager.RTC_WAKEUP, triggerAt, pi);
        }
    }

    public static void schedulePreReminderAlarm(
        Context context,
        AlarmManager am,
        int id,
        long triggerAt,
        String title,
        String body,
        String prayerNameAr,
        String prayerNameEn,
        boolean isSunrise
    ) {
        Intent alarmIntent = new Intent(context, PrayerAlarmReceiver.class);
        alarmIntent.setAction(ACTION_FIRE_ALARM);
        alarmIntent.putExtra("id", id);
        alarmIntent.putExtra("title", title);
        alarmIntent.putExtra("body", body);
        alarmIntent.putExtra("isPrayer", false);
        alarmIntent.putExtra("isPreReminder", true);
        alarmIntent.putExtra("isSunrise", isSunrise);
        alarmIntent.putExtra("prayerNameAr", prayerNameAr);
        alarmIntent.putExtra("prayerNameEn", prayerNameEn);

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getBroadcast(context, id, alarmIntent, piFlags);
        try {
            AlarmManagerCompat.setExactAndAllowWhileIdle(am, AlarmManager.RTC_WAKEUP, triggerAt, pi);
        } catch (SecurityException ignored) {
            AlarmManagerCompat.setAndAllowWhileIdle(am, AlarmManager.RTC_WAKEUP, triggerAt, pi);
        }
    }

    public static void scheduleSingleAlarm(
        Context context,
        AlarmManager am,
        int id,
        long triggerAt,
        String title,
        String body,
        boolean isPrayer
    ) {
        scheduleSingleAlarm(context, am, id, triggerAt, title, body, isPrayer, "", "", false);
    }

    public static void scheduleSingleAlarm(
        Context context,
        AlarmManager am,
        int id,
        long triggerAt,
        String title,
        String body,
        boolean isPrayer,
        String prayerNameAr,
        String prayerNameEn,
        boolean isSunrise
    ) {
        scheduleSingleAlarm(context, am, id, triggerAt, title, body, isPrayer, prayerNameAr, prayerNameEn, isSunrise, "");
    }

    public static void scheduleSingleAlarm(
        Context context,
        AlarmManager am,
        int id,
        long triggerAt,
        String title,
        String body,
        boolean isPrayer,
        String prayerNameAr,
        String prayerNameEn,
        boolean isSunrise,
        String openRoute
    ) {
        Intent alarmIntent = new Intent(context, PrayerAlarmReceiver.class);
        alarmIntent.setAction(ACTION_FIRE_ALARM);
        alarmIntent.putExtra("id", id);
        alarmIntent.putExtra("title", title);
        alarmIntent.putExtra("body", body);
        alarmIntent.putExtra("isPrayer", isPrayer);
        alarmIntent.putExtra("isSunrise", isSunrise);
        if (prayerNameAr != null && !prayerNameAr.isEmpty()) {
            alarmIntent.putExtra("prayerNameAr", prayerNameAr);
        }
        if (prayerNameEn != null && !prayerNameEn.isEmpty()) {
            alarmIntent.putExtra("prayerNameEn", prayerNameEn);
        }
        if (openRoute != null && !openRoute.isEmpty()) {
            alarmIntent.putExtra("openRoute", openRoute);
        }

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getBroadcast(context, id, alarmIntent, piFlags);

        // For obligatory Prayer Adhan alarms (never Sunrise!), use setAlarmClock() so Android fires at the EXACT minute
        // even in deep Doze mode and allows starting AdhanPlaybackService while the app is closed!
        if (isPrayer && !isSunrise && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            try {
                Intent showIntent = new Intent(context, MainActivity.class);
                showIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                PendingIntent showPi = PendingIntent.getActivity(context, id + 5000, showIntent, piFlags);
                AlarmManager.AlarmClockInfo info = new AlarmManager.AlarmClockInfo(triggerAt, showPi);
                am.setAlarmClock(info, pi);
                return;
            } catch (SecurityException ignored) {
                // Fall through to setExactAndAllowWhileIdle / setAndAllowWhileIdle
            }
        }

        try {
            AlarmManagerCompat.setExactAndAllowWhileIdle(am, AlarmManager.RTC_WAKEUP, triggerAt, pi);
        } catch (SecurityException ignored) {
            AlarmManagerCompat.setAndAllowWhileIdle(am, AlarmManager.RTC_WAKEUP, triggerAt, pi);
        }
    }

    public static void cancelAllSavedAlarms(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_ALARMS_JSON, null);
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);

        if (am != null) {
            int piFlags = PendingIntent.FLAG_NO_CREATE
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            if (raw != null) {
                try {
                    JSONArray arr = new JSONArray(raw);
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject item = arr.optJSONObject(i);
                        if (item == null) continue;
                        cancelAlarmById(context, am, item.optInt("id", 1000 + i), piFlags);
                    }
                } catch (Exception ignored) {
                }
            }
            // Sweep all known prayer (1000..1075), azkar (2000..2075), pre-reminder (3000..3075), & iqamah (4000..4075)
            for (int day = 0; day < 8; day++) {
                for (int p = 0; p < 6; p++) {
                    cancelAlarmById(context, am, 1000 + day * 10 + p, piFlags);
                    cancelAlarmById(context, am, 3000 + day * 10 + p, piFlags);
                    cancelAlarmById(context, am, 4000 + day * 10 + p, piFlags);
                }
                cancelAlarmById(context, am, 2000 + day * 10 + 1, piFlags);
                cancelAlarmById(context, am, 2000 + day * 10 + 2, piFlags);
                for (int s = 1; s <= 5; s++) {
                    cancelAlarmById(context, am, 5000 + day * 10 + s, piFlags);
                }
            }
        }
        prefs.edit().remove(KEY_ALARMS_JSON).apply();
    }

    private static void cancelAlarmById(Context context, AlarmManager am, int id, int piFlags) {
        try {
            Intent alarmIntent = new Intent(context, PrayerAlarmReceiver.class);
            alarmIntent.setAction(ACTION_FIRE_ALARM);
            PendingIntent pi = PendingIntent.getBroadcast(context, id, alarmIntent, piFlags);
            if (pi != null) {
                am.cancel(pi);
                pi.cancel();
            }
        } catch (Exception ignored) {
        }
    }
}

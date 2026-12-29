package com.deen.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import java.util.Calendar;
import java.util.Iterator;
import java.util.Locale;
import org.json.JSONObject;

/**
 * Persistent SharedPreferences store for the Daily 5-Prayer Tracker.
 * Powers 1-tap prayer check-off directly on the Home Screen Widget and
 * conflict-free two-way sync with the Capacitor WebView app.
 */
public final class PrayerTrackerStore {
    private static final String PREFS_NAME = "deen_prayer_tracker_prefs";
    private static final String KEY_LOG_JSON = "log_json";
    private static final String KEY_UPDATED_AT = "updated_at";

    public static final String[] OBLIGATORY_PRAYERS = new String[] {
        "Fajr", "Dhuhr", "Asr", "Maghrib", "Isha"
    };

    private PrayerTrackerStore() {}

    /** Maps widget prayer cell index (0..5) to obligatory prayer key, or null for Sunrise (1). */
    public static String getPrayerKeyForWidgetIndex(int idx) {
        switch (idx) {
            case 0: return "Fajr";
            case 2: return "Dhuhr";
            case 3: return "Asr";
            case 4: return "Maghrib";
            case 5: return "Isha";
            default: return null;
        }
    }

    public static String getTodayKey() {
        Calendar c = Calendar.getInstance();
        return String.format(
            Locale.US,
            "%04d-%02d-%02d",
            c.get(Calendar.YEAR),
            c.get(Calendar.MONTH) + 1,
            c.get(Calendar.DAY_OF_MONTH)
        );
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static String getLogJson(Context context) {
        if (context == null) return "{}";
        String raw = prefs(context).getString(KEY_LOG_JSON, "{}");
        return (raw == null || raw.isEmpty()) ? "{}" : raw;
    }

    public static long getUpdatedAt(Context context) {
        if (context == null) return 0L;
        return prefs(context).getLong(KEY_UPDATED_AT, 0L);
    }

    public static void saveFromApp(Context context, String logJson, long updatedAt) {
        if (context == null) return;
        String safeJson = (logJson == null || logJson.trim().isEmpty()) ? "{}" : logJson.trim();
        try {
            // Validate JSON before saving
            new JSONObject(safeJson);
        } catch (Exception ignored) {
            return;
        }
        long ts = updatedAt > 0L ? updatedAt : System.currentTimeMillis();
        prefs(context)
            .edit()
            .putString(KEY_LOG_JSON, safeJson)
            .putLong(KEY_UPDATED_AT, ts)
            .apply();
    }

    public static JSONObject getTodayLog(Context context) {
        try {
            JSONObject all = new JSONObject(getLogJson(context));
            JSONObject day = all.optJSONObject(getTodayKey());
            return day != null ? day : new JSONObject();
        } catch (Exception ignored) {
            return new JSONObject();
        }
    }

    public static boolean isPrayedToday(Context context, String prayerName) {
        if (context == null || prayerName == null) return false;
        return getTodayLog(context).optBoolean(prayerName, false);
    }

    public static int getTodayCount(Context context) {
        if (context == null) return 0;
        JSONObject day = getTodayLog(context);
        int count = 0;
        for (String p : OBLIGATORY_PRAYERS) {
            if (day.optBoolean(p, false)) count++;
        }
        return count;
    }

    public static boolean togglePrayerToday(Context context, String prayerName) {
        if (context == null || prayerName == null) return false;
        boolean valid = false;
        for (String p : OBLIGATORY_PRAYERS) {
            if (p.equals(prayerName)) {
                valid = true;
                break;
            }
        }
        if (!valid) return false;

        try {
            JSONObject all = new JSONObject(getLogJson(context));
            String today = getTodayKey();
            JSONObject day = all.optJSONObject(today);
            if (day == null) day = new JSONObject();
            boolean next = !day.optBoolean(prayerName, false);
            if (next) {
                day.put(prayerName, true);
            } else {
                day.remove(prayerName);
            }
            all.put(today, day);

            // Keep store lean (prune if > 120 keys)
            if (all.length() > 120) {
                Iterator<String> it = all.keys();
                String oldest = null;
                while (it.hasNext()) {
                    String k = it.next();
                    if (oldest == null || k.compareTo(oldest) < 0) oldest = k;
                }
                if (oldest != null && !oldest.equals(today)) {
                    all.remove(oldest);
                }
            }

            prefs(context)
                .edit()
                .putString(KEY_LOG_JSON, all.toString())
                .putLong(KEY_UPDATED_AT, System.currentTimeMillis())
                .apply();

            vibrateSubtle(context);
            return next;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static void vibrateSubtle(Context context) {
        try {
            Vibrator v = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
            if (v == null || !v.hasVibrator()) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                v.vibrate(VibrationEffect.createOneShot(16L, 90));
            } else {
                v.vibrate(16L);
            }
        } catch (Exception ignored) {
        }
    }
}

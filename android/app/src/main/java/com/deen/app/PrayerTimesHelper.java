package com.deen.app;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Calendar;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

/**
 * Offline Astronomical Prayer Times calculator & cache for the Home Screen Widget.
 * Mirrors src/utils/prayer-calc.js (Egyptian General Authority of Survey — Method 5:
 * Fajr -19.5 deg, Isha -17.5 deg, Shafi'i Asr) and prefers today's synced API timings
 * whenever available so the widget matches the app to the exact minute.
 */
public final class PrayerTimesHelper {
    public static final String PREFS_NAME = "deen_widget_prayer_prefs";
    private static final String KEY_LAT = "lat";
    private static final String KEY_LNG = "lng";
    private static final String KEY_IS_MANUAL_CITY = "is_manual_city";

    public static void saveManualCityFlag(Context context, boolean isManual) {
        if (context == null) return;
        context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_IS_MANUAL_CITY, isManual)
            .apply();
    }

    public static boolean isManualCity(Context context) {
        if (context == null) return false;
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_IS_MANUAL_CITY, false);
    }

    public static double[] getSavedLatLng(Context context) {
        double lat = DEFAULT_LAT;
        double lng = DEFAULT_LNG;
        if (context != null) {
            try {
                SharedPreferences p = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                String latStr = p.getString(KEY_LAT, null);
                String lngStr = p.getString(KEY_LNG, null);
                if (latStr != null && lngStr != null) {
                    double parsedLat = Double.parseDouble(latStr);
                    double parsedLng = Double.parseDouble(lngStr);
                    if (!Double.isNaN(parsedLat) && !Double.isNaN(parsedLng)) {
                        lat = parsedLat;
                        lng = parsedLng;
                    }
                }
            } catch (Exception ignored) {
                lat = DEFAULT_LAT;
                lng = DEFAULT_LNG;
            }
        }
        return new double[] { lat, lng };
    }

    public static double getSavedQiblaBearing(Context context) {
        double[] coords = getSavedLatLng(context);
        double lat = coords[0];
        double lng = coords[1];
        double kaabaLat = Math.toRadians(21.4225);
        double kaabaLng = Math.toRadians(39.8262);
        double userLat = Math.toRadians(lat);
        double userLng = Math.toRadians(lng);
        double dLng = kaabaLng - userLng;
        double y = Math.sin(dLng);
        double x = Math.cos(userLat) * Math.tan(kaabaLat) - Math.sin(userLat) * Math.cos(dLng);
        double deg = Math.toDegrees(Math.atan2(y, x));
        return ((deg % 360.0) + 360.0) % 360.0;
    }
    private static final String KEY_TIMINGS_DATE = "timings_date";
    private static final String KEY_FAJR = "fajr";
    private static final String KEY_SUNRISE = "sunrise";
    private static final String KEY_DHUHR = "dhuhr";
    private static final String KEY_ASR = "asr";
    private static final String KEY_MAGHRIB = "maghrib";
    private static final String KEY_ISHA = "isha";

    private static final double DEFAULT_LAT = 30.0444;
    private static final double DEFAULT_LNG = 31.2357;
    private static final float AUTO_REFRESH_DISTANCE_METERS = 8000f; // 8 km (e.g. Alex -> Cairo)
    private static final ExecutorService BG_FETCH_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean BG_FETCH_INFLIGHT = new AtomicBoolean(false);

    /**
     * Zero-battery passive background location check:
     * Reads Android's already-cached system location (network/fused/passive — NO GPS wakeup!).
     * If the user traveled > 8 km (e.g. Alexandria -> Cairo or another country), automatically
     * updates saved coordinates, refreshes official country prayer timings from AlAdhan,
     * reschedules 7-day Adhan alarms, and refreshes the Home Screen Widget!
     */
    public static boolean refreshLocationFromSystemIfMoved(Context context, Runnable onUpdated) {
        if (context == null) return false;
        Context appCtx = context.getApplicationContext();
        if (isManualCity(appCtx)) return false;
        boolean hasFine = ContextCompat.checkSelfPermission(appCtx, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
        boolean hasCoarse = ContextCompat.checkSelfPermission(appCtx, Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
        if (!hasFine && !hasCoarse) return false;

        try {
            LocationManager lm = (LocationManager) appCtx.getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) return false;

            Location best = null;
            String[] providers = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                ? new String[] { LocationManager.FUSED_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER, LocationManager.GPS_PROVIDER }
                : new String[] { LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER, LocationManager.GPS_PROVIDER };

            for (String p : providers) {
                try {
                    Location loc = lm.getLastKnownLocation(p);
                    if (loc == null) continue;
                    if (best == null || loc.getTime() > best.getTime()) {
                        best = loc;
                    }
                } catch (SecurityException | IllegalArgumentException ignored) {
                }
            }

            if (best == null) return false;
            double newLat = best.getLatitude();
            double newLng = best.getLongitude();
            if (Double.isNaN(newLat) || Double.isNaN(newLng) || (newLat == 0.0 && newLng == 0.0)) {
                return false;
            }

            double[] saved = getSavedLatLng(appCtx);
            float[] dist = new float[1];
            Location.distanceBetween(saved[0], saved[1], newLat, newLng, dist);
            if (dist[0] < AUTO_REFRESH_DISTANCE_METERS) {
                return false;
            }

            // User moved > 8 km! Immediately persist new coordinates & invalidate stale city timings
            SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                .putString(KEY_LAT, String.valueOf(newLat))
                .putString(KEY_LNG, String.valueOf(newLng))
                .remove(KEY_TIMINGS_DATE)
                .apply();

            // Reschedule 7-day Adhan alarms immediately for the new city/country
            PrayerAlarmReceiver.rescheduleFromCurrentLocation(appCtx);

            // Fetch official country timings in background (AlAdhan auto-selects country method)
            fetchOfficialTimingsAsync(appCtx, newLat, newLng, onUpdated);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static void fetchOfficialTimingsAsync(Context appCtx, double lat, double lng, Runnable onUpdated) {
        if (!BG_FETCH_INFLIGHT.compareAndSet(false, true)) return;
        BG_FETCH_EXECUTOR.execute(() -> {
            HttpURLConnection conn = null;
            try {
                Calendar now = Calendar.getInstance();
                String apiDate = String.format(
                    Locale.US,
                    "%02d-%02d-%04d",
                    now.get(Calendar.DAY_OF_MONTH),
                    now.get(Calendar.MONTH) + 1,
                    now.get(Calendar.YEAR)
                );
                String isoDate = String.format(
                    Locale.US,
                    "%04d-%02d-%02d",
                    now.get(Calendar.YEAR),
                    now.get(Calendar.MONTH) + 1,
                    now.get(Calendar.DAY_OF_MONTH)
                );
                double rLat = Math.round(lat * 1000.0) / 1000.0;
                double rLng = Math.round(lng * 1000.0) / 1000.0;
                URL url = new URL(
                    "https://api.aladhan.com/v1/timings/" + apiDate
                        + "?latitude=" + rLat + "&longitude=" + rLng
                );
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(6000);
                conn.setReadTimeout(7000);
                conn.setRequestMethod("GET");
                if (conn.getResponseCode() == 200) {
                    StringBuilder sb = new StringBuilder();
                    try (BufferedReader br = new BufferedReader(
                        new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
                    )) {
                        String line;
                        while ((line = br.readLine()) != null) sb.append(line);
                    }
                    JSONObject root = new JSONObject(sb.toString());
                    JSONObject data = root.optJSONObject("data");
                    JSONObject timings = data != null ? data.optJSONObject("timings") : null;
                    JSONObject meta = data != null ? data.optJSONObject("meta") : null;
                    JSONObject methodObj = meta != null ? meta.optJSONObject("method") : null;
                    if (methodObj != null && methodObj.has("id")) {
                        int detectedId = methodObj.optInt("id", -1);
                        if (detectedId >= 0) saveMethodId(appCtx, detectedId);
                    }
                    if (timings != null) {
                        saveLocationAndTimings(
                            appCtx,
                            lat,
                            lng,
                            isoDate,
                            shiftHHMM(timings.optString("Fajr", null), getEffectiveOffsetMinutes(appCtx, 0)),
                            shiftHHMM(timings.optString("Sunrise", null), getEffectiveOffsetMinutes(appCtx, 1)),
                            shiftHHMM(timings.optString("Dhuhr", null), getEffectiveOffsetMinutes(appCtx, 2)),
                            shiftHHMM(timings.optString("Asr", null), getEffectiveOffsetMinutes(appCtx, 3)),
                            shiftHHMM(timings.optString("Maghrib", null), getEffectiveOffsetMinutes(appCtx, 4)),
                            shiftHHMM(timings.optString("Isha", null), getEffectiveOffsetMinutes(appCtx, 5))
                        );
                        PrayerAlarmReceiver.rescheduleFromCurrentLocation(appCtx);
                        if (onUpdated != null) onUpdated.run();
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
                BG_FETCH_INFLIGHT.set(false);
            }
        });
    }

    private static final double DEG2RAD = Math.PI / 180.0;
    private static final double RAD2DEG = 180.0 / Math.PI;

    public static final String[] PRAYER_NAMES_EN = new String[] {
        "FAJR", "SUNRISE", "DHUHR", "ASR", "MAGHRIB", "ISHA"
    };

    public static final String[] PRAYER_NAMES_AR = new String[] {
        "الفجر", "الشروق", "الظهر", "العصر", "المغرب", "العشاء"
    };

    public static boolean isFriday(Calendar cal) {
        return cal != null && cal.get(Calendar.DAY_OF_WEEK) == Calendar.FRIDAY;
    }

    public static String getPrayerNameEn(int idx, boolean isFriday) {
        if (idx == 2 && isFriday) return "JUMU'AH";
        if (idx >= 0 && idx < PRAYER_NAMES_EN.length) return PRAYER_NAMES_EN[idx];
        return "";
    }

    public static String getPrayerNameAr(int idx, boolean isFriday) {
        if (idx == 2 && isFriday) return "الجمعة";
        if (idx >= 0 && idx < PRAYER_NAMES_AR.length) return PRAYER_NAMES_AR[idx];
        return "";
    }

    public static final long POST_ADHAN_WINDOW_MS = 20L * 60L * 1000L;

    public static final class WidgetPrayerSnapshot {
        public final String[] times24;          // length 6: HH:mm
        public final String[] times12;          // length 6: h:mm a
        public final int nextIndex;             // 0..5 (active/highlighted prayer)
        public final String nextNameEn;         // e.g. "MAGHRIB" or "JUMU'AH"
        public final String nextNameAr;         // e.g. "المغرب" or "الجمعة"
        public final String nextTime12;         // e.g. "5:01 PM"
        public final long nextEpochMillis;      // adhan epoch ms (target if upcoming, passed if post-adhan)
        public final boolean nextIsTomorrow;
        public final boolean isTodayFriday;
        public final boolean isPostAdhan;       // true for 20 min after adhan (+ elapsed)
        public final long nextRefreshEpochMillis; // when widget should next refresh

        WidgetPrayerSnapshot(
            String[] times24,
            String[] times12,
            int nextIndex,
            String nextNameEn,
            String nextNameAr,
            String nextTime12,
            long nextEpochMillis,
            boolean nextIsTomorrow,
            boolean isTodayFriday,
            boolean isPostAdhan,
            long nextRefreshEpochMillis
        ) {
            this.times24 = times24;
            this.times12 = times12;
            this.nextIndex = nextIndex;
            this.nextNameEn = nextNameEn;
            this.nextNameAr = nextNameAr;
            this.nextTime12 = nextTime12;
            this.nextEpochMillis = nextEpochMillis;
            this.nextIsTomorrow = nextIsTomorrow;
            this.isTodayFriday = isTodayFriday;
            this.isPostAdhan = isPostAdhan;
            this.nextRefreshEpochMillis = nextRefreshEpochMillis;
        }
    }

    private PrayerTimesHelper() {}

    public static void saveLocationAndTimings(
        Context context,
        Double lat,
        Double lng,
        String dateKey,
        String fajr,
        String sunrise,
        String dhuhr,
        String asr,
        String maghrib,
        String isha
    ) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor ed = prefs.edit();
        if (lat != null && lng != null && !Double.isNaN(lat) && !Double.isNaN(lng)) {
            ed.putString(KEY_LAT, String.valueOf(lat));
            ed.putString(KEY_LNG, String.valueOf(lng));
        }
        if (dateKey != null && !dateKey.isEmpty()
                && isValidHHMM(fajr) && isValidHHMM(dhuhr) && isValidHHMM(asr)
                && isValidHHMM(maghrib) && isValidHHMM(isha)) {
            ed.putString(KEY_TIMINGS_DATE, dateKey);
            ed.putString(KEY_FAJR, cleanHHMM(fajr));
            if (isValidHHMM(sunrise)) {
                ed.putString(KEY_SUNRISE, cleanHHMM(sunrise));
            }
            ed.putString(KEY_DHUHR, cleanHHMM(dhuhr));
            ed.putString(KEY_ASR, cleanHHMM(asr));
            ed.putString(KEY_MAGHRIB, cleanHHMM(maghrib));
            ed.putString(KEY_ISHA, cleanHHMM(isha));
        }
        ed.apply();
    }

    public static WidgetPrayerSnapshot getCurrentSnapshot(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        double lat = parseDoubleOrDefault(prefs.getString(KEY_LAT, null), DEFAULT_LAT);
        double lng = parseDoubleOrDefault(prefs.getString(KEY_LNG, null), DEFAULT_LNG);

        Calendar now = Calendar.getInstance();
        String todayKey = formatDateKey(now);
        int methodId = getSavedMethodId(context);

        String[] computed24 = computeTimingsForDate(lat, lng, now, methodId);
        for (int i = 0; i < computed24.length; i++) {
            int effOffset = getEffectiveOffsetMinutes(context, i);
            if (effOffset != 0) {
                computed24[i] = shiftHHMM(computed24[i], effOffset);
            }
        }
        String[] today24;
        String savedDate = prefs.getString(KEY_TIMINGS_DATE, "");
        if (todayKey.equals(savedDate)
                && isValidHHMM(prefs.getString(KEY_FAJR, null))
                && isValidHHMM(prefs.getString(KEY_DHUHR, null))
                && isValidHHMM(prefs.getString(KEY_ASR, null))
                && isValidHHMM(prefs.getString(KEY_MAGHRIB, null))
                && isValidHHMM(prefs.getString(KEY_ISHA, null))) {
            String savedSunrise = prefs.getString(KEY_SUNRISE, null);
            today24 = new String[] {
                prefs.getString(KEY_FAJR, computed24[0]),
                isValidHHMM(savedSunrise) ? savedSunrise : computed24[1],
                prefs.getString(KEY_DHUHR, computed24[2]),
                prefs.getString(KEY_ASR, computed24[3]),
                prefs.getString(KEY_MAGHRIB, computed24[4]),
                prefs.getString(KEY_ISHA, computed24[5])
            };
        } else {
            today24 = computed24;
        }

        int count = PRAYER_NAMES_EN.length;
        String[] today12 = new String[count];
        for (int i = 0; i < count; i++) {
            today12[i] = formatTo12Hour(today24[i]);
        }

        long nowMs = now.getTimeInMillis();
        boolean todayFriday = isFriday(now);

        // Check if we are within 20 minutes after any of today's prayers (including Sunrise)
        for (int i = 0; i < count; i++) {
            long prayerEpoch = toEpochMillis(now, today24[i]);
            if (prayerEpoch <= nowMs && (nowMs - prayerEpoch) < POST_ADHAN_WINDOW_MS) {
                return new WidgetPrayerSnapshot(
                    today24,
                    today12,
                    i,
                    getPrayerNameEn(i, todayFriday),
                    getPrayerNameAr(i, todayFriday),
                    today12[i],
                    prayerEpoch,
                    false,
                    todayFriday,
                    true,
                    prayerEpoch + POST_ADHAN_WINDOW_MS
                );
            }
        }

        int nextIdx = -1;
        long nextEpoch = 0L;
        boolean nextTomorrow = false;
        boolean nextIsFriday = todayFriday;
        long refreshEpoch = 0L;

        for (int i = 0; i < count; i++) {
            long prayerEpoch = toEpochMillis(now, today24[i]);
            if (prayerEpoch > nowMs) {
                nextIdx = i;
                nextEpoch = prayerEpoch;
                refreshEpoch = nextEpoch;
                break;
            }
        }

        String nextTime12;
        if (nextIdx == -1) {
            nextIdx = 0;
            nextTomorrow = true;
            Calendar tomorrow = (Calendar) now.clone();
            tomorrow.add(Calendar.DAY_OF_MONTH, 1);
            nextIsFriday = isFriday(tomorrow);
            String[] tomorrow24 = computeTimingsForDate(lat, lng, tomorrow, methodId);
            int fajrOffset = getEffectiveOffsetMinutes(context, 0);
            if (fajrOffset != 0) {
                tomorrow24[0] = shiftHHMM(tomorrow24[0], fajrOffset);
            }
            nextEpoch = toEpochMillis(tomorrow, tomorrow24[0]);
            nextTime12 = formatTo12Hour(tomorrow24[0]);
            // Also refresh right after midnight so Friday Jumu'ah & calendar today-border flip at 12:00 AM
            Calendar midnight = (Calendar) tomorrow.clone();
            midnight.set(Calendar.HOUR_OF_DAY, 0);
            midnight.set(Calendar.MINUTE, 0);
            midnight.set(Calendar.SECOND, 5);
            midnight.set(Calendar.MILLISECOND, 0);
            refreshEpoch = Math.min(nextEpoch, midnight.getTimeInMillis());
        } else {
            nextTime12 = today12[nextIdx];
        }

        return new WidgetPrayerSnapshot(
            today24,
            today12,
            nextIdx,
            getPrayerNameEn(nextIdx, nextIsFriday),
            getPrayerNameAr(nextIdx, nextIsFriday),
            nextTime12,
            nextEpoch,
            nextTomorrow,
            todayFriday,
            false,
            refreshEpoch
        );
    }

    private static final String KEY_METHOD_ID = "prayer_method_id";
    private static final String KEY_OFFSET_MIN = "prayer_offset_min";
    private static final String KEY_IQAMAH_MODE = "iqamah_mode";
    private static final String KEY_PER_OFFSET_PREFIX = "prayer_offset_";
    private static final String KEY_PER_IQAMAH_PREFIX = "prayer_iqamah_";

    public static void savePrayerOffsetMinutes(Context context, int offsetMinutes) {
        if (context == null) return;
        int clamped = Math.max(-15, Math.min(15, offsetMinutes));
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putInt(KEY_OFFSET_MIN, clamped)
            .apply();
    }

    public static int getPrayerOffsetMinutes(Context context) {
        if (context == null) return 0;
        int val = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getInt(KEY_OFFSET_MIN, 0);
        return Math.max(-15, Math.min(15, val));
    }

    public static void savePerPrayerOffsets(Context context, int[] offsets) {
        if (context == null || offsets == null) return;
        SharedPreferences.Editor ed = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit();
        for (int i = 0; i < Math.min(6, offsets.length); i++) {
            int clamped = Math.max(-60, Math.min(60, offsets[i]));
            ed.putInt(KEY_PER_OFFSET_PREFIX + i, clamped);
        }
        ed.apply();
    }

    public static int getPerPrayerOffset(Context context, int prayerIdx) {
        if (context == null || prayerIdx < 0 || prayerIdx >= 6) return 0;
        int val = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getInt(KEY_PER_OFFSET_PREFIX + prayerIdx, 0);
        return Math.max(-60, Math.min(60, val));
    }

    public static int getEffectiveOffsetMinutes(Context context, int prayerIdx) {
        return Math.max(-60, Math.min(60, getPrayerOffsetMinutes(context) + getPerPrayerOffset(context, prayerIdx)));
    }

    public static void savePerPrayerIqamah(Context context, int[] minutes) {
        if (context == null || minutes == null) return;
        SharedPreferences.Editor ed = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit();
        for (int i = 0; i < Math.min(6, minutes.length); i++) {
            int val = minutes[i] > 0 ? Math.max(1, Math.min(60, minutes[i])) : 0;
            ed.putInt(KEY_PER_IQAMAH_PREFIX + i, val);
        }
        ed.apply();
    }

    public static int getPerPrayerIqamah(Context context, int prayerIdx) {
        if (context == null || prayerIdx < 0 || prayerIdx >= 6) return 0;
        int val = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getInt(KEY_PER_IQAMAH_PREFIX + prayerIdx, 0);
        return val > 0 ? Math.max(1, Math.min(60, val)) : 0;
    }

    public static void saveIqamahMode(Context context, String mode) {
        if (context == null || mode == null) return;
        String safe = ("fast".equals(mode) || "long".equals(mode)) ? mode : "standard";
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_IQAMAH_MODE, safe)
            .apply();
    }

    public static String getIqamahMode(Context context) {
        if (context == null) return "standard";
        String m = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_IQAMAH_MODE, "standard");
        return ("fast".equals(m) || "long".equals(m)) ? m : "standard";
    }

    public static int getIqamahMinutesForPrayer(Context context, int prayerIdx) {
        int custom = getPerPrayerIqamah(context, prayerIdx);
        if (custom > 0) return custom;
        String mode = getIqamahMode(context);
        if ("fast".equals(mode)) {
            if (prayerIdx == 0) return 15;
            if (prayerIdx == 4) return 5;
            return 10;
        }
        if ("long".equals(mode)) {
            if (prayerIdx == 0) return 25;
            if (prayerIdx == 4) return 10;
            return 20;
        }
        if (prayerIdx == 0) return 20;
        if (prayerIdx == 4) return 10;
        return 15;
    }

    public static String shiftHHMM(String hhmm, int deltaMinutes) {
        if (hhmm == null || hhmm.isEmpty() || deltaMinutes == 0) return hhmm;
        int[] hm = parseHHMM(hhmm);
        int total = (hm[0] * 60 + hm[1] + deltaMinutes) % 1440;
        if (total < 0) total += 1440;
        return String.format(Locale.US, "%02d:%02d", total / 60, total % 60);
    }

    public static void saveMethodId(Context context, int methodId) {
        if (context == null || methodId < 0) return;
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putInt(KEY_METHOD_ID, methodId)
            .apply();
    }

    public static int getSavedMethodId(Context context) {
        if (context == null) return 5;
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getInt(KEY_METHOD_ID, 5);
    }

    private static double[] getMethodAngles(int methodId) {
        // [fajrAngle, ishaAngle, ishaFixedMinutesAfterMaghrib (>0 means fixed mins instead of angle)]
        switch (methodId) {
            case 1: return new double[] { 18.0, 18.0, 0.0 };  // Karachi
            case 2: return new double[] { 15.0, 15.0, 0.0 };  // ISNA
            case 3: return new double[] { 18.0, 17.0, 0.0 };  // MWL
            case 4: return new double[] { 18.5, 0.0, 90.0 };  // Umm Al-Qura
            case 7: return new double[] { 17.7, 14.0, 0.0 };  // Tehran
            case 8: return new double[] { 19.5, 0.0, 90.0 };  // Gulf
            case 9: return new double[] { 18.0, 17.5, 0.0 };  // Kuwait
            case 10: return new double[] { 18.0, 0.0, 90.0 }; // Qatar
            case 11: return new double[] { 20.0, 18.0, 0.0 }; // Singapore
            case 12: return new double[] { 12.0, 12.0, 0.0 }; // France UOIF
            case 13: return new double[] { 18.0, 17.0, 0.0 }; // Turkey Diyanet
            case 14: return new double[] { 16.0, 15.0, 0.0 }; // Russia
            case 15: return new double[] { 18.0, 18.0, 0.0 }; // Moonsighting
            case 16: return new double[] { 18.2, 18.2, 0.0 }; // Dubai
            case 17: return new double[] { 20.0, 18.0, 0.0 }; // Malaysia JAKIM
            case 20: return new double[] { 20.0, 18.0, 0.0 }; // Indonesia Kemenag
            case 5:
            default: return new double[] { 19.5, 17.5, 0.0 }; // Egyptian General Authority
        }
    }

    public static String[] computeTimingsForDate(double latitude, double longitude, Calendar date) {
        return computeTimingsForDate(latitude, longitude, date, 5);
    }

    public static String[] computeTimingsForDate(double latitude, double longitude, Calendar date, int methodId) {
        int year = date.get(Calendar.YEAR);
        int month = date.get(Calendar.MONTH) + 1;
        int day = date.get(Calendar.DAY_OF_MONTH);

        // Evaluate timezone offset at local noon so DST transition nights don't shift all 6 prayers by 1h
        Calendar noon = (Calendar) date.clone();
        noon.set(Calendar.HOUR_OF_DAY, 12);
        noon.set(Calendar.MINUTE, 0);
        noon.set(Calendar.SECOND, 0);
        noon.set(Calendar.MILLISECOND, 0);
        TimeZone tz = noon.getTimeZone();
        double tzHours = tz.getOffset(noon.getTimeInMillis()) / 3600000.0;

        double jd = julianDate(year, month, day) + 0.5 - longitude / 360.0;
        double[] sun = sunPosition(jd);
        double decl = sun[0];
        double eqt = sun[1];

        double midDay = fixHour(12.0 + tzHours - longitude / 15.0 - eqt);

        double[] mAngles = getMethodAngles(methodId);
        double fajrAngle = mAngles[0];
        double ishaAngle = mAngles[1];
        double ishaFixedMin = mAngles[2];

        double sunriseDiff = hourAngleForAltitude(-0.8333, latitude, decl);
        double sunriseH = midDay - sunriseDiff;
        double maghribH = midDay + sunriseDiff;
        double nightDuration = fixHour(sunriseH - maghribH);

        double fajrDiffRaw = hourAngleForAltitudeRaw(-fajrAngle, latitude, decl);
        double fajrH = Double.isNaN(fajrDiffRaw)
            ? (sunriseH - (fajrAngle / 60.0) * nightDuration)
            : (midDay - fajrDiffRaw);

        double ishaH;
        if (ishaFixedMin > 0.0) {
            ishaH = maghribH + (ishaFixedMin / 60.0);
        } else {
            double ishaDiffRaw = hourAngleForAltitudeRaw(-ishaAngle, latitude, decl);
            ishaH = Double.isNaN(ishaDiffRaw)
                ? (maghribH + (ishaAngle / 60.0) * nightDuration)
                : (midDay + ishaDiffRaw);
        }

        double asrAlt = darccot(1.0 + dtan(Math.abs(latitude - decl)));
        double asrDiff = hourAngleForAltitude(asrAlt, latitude, decl);

        return new String[] {
            formatHoursToHHMM(fajrH),
            formatHoursToHHMM(sunriseH),
            formatHoursToHHMM(midDay),
            formatHoursToHHMM(midDay + asrDiff),
            formatHoursToHHMM(maghribH),
            formatHoursToHHMM(ishaH)
        };
    }

    private static double dsin(double d) { return Math.sin(d * DEG2RAD); }
    private static double dcos(double d) { return Math.cos(d * DEG2RAD); }
    private static double dtan(double d) { return Math.tan(d * DEG2RAD); }
    private static double darcsin(double x) {
        return Math.asin(Math.max(-1.0, Math.min(1.0, x))) * RAD2DEG;
    }
    private static double darccos(double x) {
        return Math.acos(Math.max(-1.0, Math.min(1.0, x))) * RAD2DEG;
    }
    private static double darctan2(double y, double x) { return Math.atan2(y, x) * RAD2DEG; }
    private static double darccot(double x) { return Math.atan(1.0 / x) * RAD2DEG; }

    private static double fixAngle(double a) {
        double r = a % 360.0;
        return r < 0 ? r + 360.0 : r;
    }

    private static double fixHour(double h) {
        double r = h % 24.0;
        return r < 0 ? r + 24.0 : r;
    }

    private static double julianDate(int year, int month, int day) {
        int y = year;
        int m = month;
        if (m <= 2) {
            y -= 1;
            m += 12;
        }
        int A = y / 100;
        int B = 2 - A + (A / 4);
        return Math.floor(365.25 * (y + 4716))
            + Math.floor(30.6001 * (m + 1))
            + day + B - 1524.5;
    }

    private static double[] sunPosition(double jd) {
        double D = jd - 2451545.0;
        double g = fixAngle(357.529 + 0.98560028 * D);
        double q = fixAngle(280.459 + 0.98564736 * D);
        double L = fixAngle(q + 1.915 * dsin(g) + 0.020 * dsin(2.0 * g));
        double e = 23.439 - 0.00000036 * D;

        double decl = darcsin(dsin(e) * dsin(L));
        double ra = darctan2(dcos(e) * dsin(L), dcos(L)) / 15.0;
        double eqt = q / 15.0 - fixHour(ra);
        if (eqt > 12.0) eqt -= 24.0;
        if (eqt < -12.0) eqt += 24.0;
        return new double[] { decl, eqt };
    }

    private static double hourAngleForAltitudeRaw(double altDeg, double latitude, double decl) {
        double num = dsin(altDeg) - dsin(latitude) * dsin(decl);
        double den = dcos(latitude) * dcos(decl);
        if (Math.abs(den) < 1e-6) return Double.NaN;
        double ratio = num / den;
        if (ratio < -1.0 || ratio > 1.0) return Double.NaN;
        return darccos(ratio) / 15.0;
    }

    private static double hourAngleForAltitude(double altDeg, double latitude, double decl) {
        double num = dsin(altDeg) - dsin(latitude) * dsin(decl);
        double den = dcos(latitude) * dcos(decl);
        if (Math.abs(den) < 1e-6) den = 1e-6;
        double ratio = Math.max(-1.0, Math.min(1.0, num / den));
        return darccos(ratio) / 15.0;
    }

    private static String formatHoursToHHMM(double hoursFloat) {
        if (Double.isNaN(hoursFloat) || Double.isInfinite(hoursFloat)) return "05:00";
        int totalMinutes = (int) Math.round(fixHour(hoursFloat) * 60.0) % (24 * 60);
        int hh = totalMinutes / 60;
        int mm = totalMinutes % 60;
        return String.format(Locale.US, "%02d:%02d", hh, mm);
    }

    private static long toEpochMillis(Calendar baseDate, String hhmm) {
        int[] hm = parseHHMM(hhmm);
        Calendar c = (Calendar) baseDate.clone();
        c.set(Calendar.HOUR_OF_DAY, hm[0]);
        c.set(Calendar.MINUTE, hm[1]);
        c.set(Calendar.SECOND, 0);
        c.set(Calendar.MILLISECOND, 0);
        return c.getTimeInMillis();
    }

    private static String formatTo12Hour(String hhmm) {
        int[] hm = parseHHMM(hhmm);
        int h = hm[0];
        int m = hm[1];
        String suffix = h >= 12 ? "PM" : "AM";
        int h12 = h % 12;
        if (h12 == 0) h12 = 12;
        return String.format(Locale.US, "%d:%02d %s", h12, m, suffix);
    }

    public static String formatCompactCountdown(long remainingMillis) {
        long totalSec = Math.max(0L, remainingMillis / 1000L);
        long h = totalSec / 3600L;
        long m = (totalSec % 3600L) / 60L;
        if (h > 0) {
            return String.format(Locale.US, "IN %dh %02dm", h, m);
        }
        return String.format(Locale.US, "IN %dm", Math.max(1L, m));
    }

    private static String formatDateKey(Calendar cal) {
        return String.format(
            Locale.US,
            "%04d-%02d-%02d",
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH)
        );
    }

    private static boolean isValidHHMM(String raw) {
        if (raw == null || raw.isEmpty()) return false;
        String clean = cleanHHMM(raw);
        return clean.matches("^\\d{1,2}:\\d{2}$");
    }

    private static String cleanHHMM(String raw) {
        if (raw == null) return "";
        int paren = raw.indexOf('(');
        String trimmed = (paren >= 0 ? raw.substring(0, paren) : raw).trim();
        int space = trimmed.indexOf(' ');
        if (space >= 0) trimmed = trimmed.substring(0, space).trim();
        return trimmed;
    }

    private static int[] parseHHMM(String hhmm) {
        try {
            String clean = cleanHHMM(hhmm);
            String[] parts = clean.split(":");
            int h = Integer.parseInt(parts[0]);
            int m = Integer.parseInt(parts[1]);
            return new int[] { Math.max(0, Math.min(23, h)), Math.max(0, Math.min(59, m)) };
        } catch (Exception e) {
            return new int[] { 5, 0 };
        }
    }

    private static double parseDoubleOrDefault(String raw, double fallback) {
        if (raw == null || raw.isEmpty()) return fallback;
        try {
            double v = Double.parseDouble(raw);
            return Double.isNaN(v) || Double.isInfinite(v) ? fallback : v;
        } catch (Exception e) {
            return fallback;
        }
    }
}

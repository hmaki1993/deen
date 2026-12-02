package com.deen.app;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.accessibility.AccessibilityManager;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CopyOnWriteArrayList;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Thread-safe native persistence store for Open Tasbeeh:
 * - Active mode flag
 * - Selected Dhikr + built-in & deduplicated custom Dhikr list
 * - Per-day, per-dhikr count history (YYYY-MM-DD -> { dhikrId: count })
 * - Single-parse history snapshot helpers for fast Widget rendering
 * - Midnight auto-follow for Widget calendar selection
 * - Floating side-box position & volume snapshot preferences
 */
public final class TasbeehStore {
    public static final String PREFS_NAME = "deen_tasbeeh_prefs";

    private static final String KEY_ACTIVE = "is_active";
    private static final String KEY_SELECTED_DHIKR = "selected_dhikr_id";
    private static final String KEY_DAILY_HISTORY = "daily_history_json";
    private static final String KEY_CUSTOM_DHIKRS = "custom_dhikrs_json";
    private static final String KEY_LABELS_ARCHIVE = "dhikr_labels_archive_json";
    private static final String KEY_OVERLAY_Y_RATIO = "overlay_y_ratio";
    private static final String KEY_OVERLAY_LEFT_EDGE = "overlay_left_edge";
    private static final String KEY_WIDGET_CAL_YEAR = "widget_cal_year";
    private static final String KEY_WIDGET_CAL_MONTH = "widget_cal_month";
    private static final String KEY_WIDGET_SELECTED_DATE = "widget_selected_date";
    private static final String KEY_WIDGET_LAST_TODAY = "widget_last_today";
    private static final String KEY_SAVED_ORIG_MUSIC_VOL = "saved_orig_music_vol";
    private static final String KEY_SAVED_ORIG_RING_VOL = "saved_orig_ring_vol";

    public static final String DEFAULT_DHIKR_ID = "istighfar";

    public static final class DhikrItem {
        public final String id;
        public final String labelAr;
        public final String labelEn;
        public final String shortAr;
        public final String shortEn;
        public final boolean isCustom;

        public DhikrItem(String id, String labelAr, String labelEn, String shortAr, String shortEn, boolean isCustom) {
            this.id = id;
            this.labelAr = labelAr;
            this.labelEn = labelEn;
            this.shortAr = shortAr;
            this.shortEn = shortEn;
            this.isCustom = isCustom;
        }
    }

    public static final class IncrementResult {
        public final String dateKey;
        public final DhikrItem dhikr;
        public final int prevCount;
        public final int newCount;
        public final int todayTotal;

        public IncrementResult(String dateKey, DhikrItem dhikr, int prevCount, int newCount, int todayTotal) {
            this.dateKey = dateKey;
            this.dhikr = dhikr;
            this.prevCount = prevCount;
            this.newCount = newCount;
            this.todayTotal = todayTotal;
        }
    }

    private static final class BreakdownEntry {
        final String label;
        final int count;

        BreakdownEntry(String label, int count) {
            this.label = label;
            this.count = count;
        }
    }

    public interface Listener {
        void onTasbeehStateChanged();
    }

    private static final CopyOnWriteArrayList<Listener> LISTENERS = new CopyOnWriteArrayList<>();
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());

    private TasbeehStore() {}

    public static void addListener(Listener listener) {
        if (listener != null && !LISTENERS.contains(listener)) {
            LISTENERS.add(listener);
        }
    }

    public static void removeListener(Listener listener) {
        if (listener != null) {
            LISTENERS.remove(listener);
        }
    }

    public static void notifyStateChanged() {
        MAIN_HANDLER.post(() -> {
            for (Listener l : LISTENERS) {
                try {
                    l.onTasbeehStateChanged();
                } catch (Exception ignored) {
                }
            }
        });
    }

    public static String getTodayKey() {
        Calendar cal = Calendar.getInstance();
        int year = cal.get(Calendar.YEAR);
        int month = cal.get(Calendar.MONTH) + 1;
        int day = cal.get(Calendar.DAY_OF_MONTH);
        return String.format(Locale.US, "%04d-%02d-%02d", year, month, day);
    }

    private static List<DhikrItem> getBuiltInDhikrs() {
        List<DhikrItem> list = new ArrayList<>();
        list.add(new DhikrItem("istighfar", "أستغفر الله", "Astaghfirullah", "أستغفر الله", "Istighfar", false));
        list.add(new DhikrItem("tasbeeh", "سبحان الله", "SubhanAllah", "سبحان الله", "SubhanAllah", false));
        list.add(new DhikrItem("tahmid", "الحمد لله", "Alhamdulillah", "الحمد لله", "Alhamdulillah", false));
        list.add(new DhikrItem("takbir", "الله أكبر", "Allahu Akbar", "الله أكبر", "Allahu Akbar", false));
        list.add(new DhikrItem("tahlil", "لا إله إلا الله", "La ilaha illa Allah", "لا إله إلا الله", "Tahlil", false));
        list.add(new DhikrItem("subhan_wabihamdih", "سبحان الله وبحمده", "SubhanAllahi wa bihamdih", "سبحان الله وبحمده", "SubhanAllah+", false));
        list.add(new DhikrItem("salawat", "اللهم صلِّ على محمد", "Salawat", "الصلاة على النبي", "Salawat", false));
        list.add(new DhikrItem("hawqala", "لا حول ولا قوة إلا بالله", "Hawqala", "الحوقلة", "Hawqala", false));
        return list;
    }

    public static synchronized List<DhikrItem> getAllDhikrs(Context context) {
        List<DhikrItem> all = getBuiltInDhikrs();
        if (context == null) return all;

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_CUSTOM_DHIKRS, null);
        if (raw != null && !raw.isEmpty()) {
            try {
                JSONArray arr = new JSONArray(raw);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject obj = arr.optJSONObject(i);
                    if (obj == null) continue;
                    String id = obj.optString("id", "").trim();
                    String labelAr = obj.optString("labelAr", "").trim();
                    String labelEn = obj.optString("labelEn", labelAr).trim();
                    if (!id.isEmpty() && !labelAr.isEmpty()) {
                        String safeEn = labelEn.isEmpty() ? labelAr : labelEn;
                        String shortAr = labelAr.length() > 16 ? labelAr.substring(0, 15) + "…" : labelAr;
                        String shortEn = safeEn.length() > 13 ? safeEn.substring(0, 12) + "…" : safeEn;
                        all.add(new DhikrItem(id, labelAr, safeEn, shortAr, shortEn, true));
                    }
                }
            } catch (Exception ignored) {
            }
        }
        return all;
    }

    public static synchronized DhikrItem getSelectedDhikr(Context context) {
        List<DhikrItem> all = getAllDhikrs(context);
        if (context == null) return all.get(0);

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String selectedId = prefs.getString(KEY_SELECTED_DHIKR, DEFAULT_DHIKR_ID);
        for (DhikrItem item : all) {
            if (item.id.equals(selectedId)) {
                return item;
            }
        }
        return all.get(0);
    }

    public static synchronized DhikrItem setSelectedDhikrId(Context context, String dhikrId) {
        if (context == null) return getBuiltInDhikrs().get(0);
        List<DhikrItem> all = getAllDhikrs(context);
        DhikrItem chosen = all.get(0);
        for (DhikrItem item : all) {
            if (item.id.equals(dhikrId)) {
                chosen = item;
                break;
            }
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_SELECTED_DHIKR, chosen.id).apply();
        notifyStateChanged();
        return chosen;
    }

    public static synchronized DhikrItem cycleSelectedDhikr(Context context, int delta) {
        List<DhikrItem> all = getAllDhikrs(context);
        if (all.isEmpty()) return new DhikrItem(DEFAULT_DHIKR_ID, "أستغفر الله", "Astaghfirullah", "أستغفر الله", "Istighfar", false);
        DhikrItem current = getSelectedDhikr(context);
        int idx = 0;
        for (int i = 0; i < all.size(); i++) {
            if (all.get(i).id.equals(current.id)) {
                idx = i;
                break;
            }
        }
        int nextIdx = (idx + delta) % all.size();
        if (nextIdx < 0) nextIdx += all.size();
        DhikrItem next = all.get(nextIdx);
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_SELECTED_DHIKR, next.id).apply();
        notifyStateChanged();
        return next;
    }

    private static String normalizeLabel(String text) {
        if (text == null) return "";
        return text.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    public static synchronized DhikrItem addCustomDhikr(Context context, String labelText) {
        if (context == null || labelText == null) return getSelectedDhikr(context);
        String clean = labelText.trim().replaceAll("\\s+", " ");
        if (clean.isEmpty()) return getSelectedDhikr(context);
        if (clean.length() > 80) clean = clean.substring(0, 80);

        // Deduplicate against all existing built-in and custom dhikrs
        String normNew = normalizeLabel(clean);
        for (DhikrItem existing : getAllDhikrs(context)) {
            if (normalizeLabel(existing.labelAr).equals(normNew) || normalizeLabel(existing.labelEn).equals(normNew)) {
                return setSelectedDhikrId(context, existing.id);
            }
        }

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        JSONArray arr;
        try {
            String raw = prefs.getString(KEY_CUSTOM_DHIKRS, "[]");
            arr = new JSONArray(raw);
        } catch (Exception e) {
            arr = new JSONArray();
        }

        String id = "custom_" + System.currentTimeMillis();
        try {
            JSONObject item = new JSONObject();
            item.put("id", id);
            item.put("labelAr", clean);
            item.put("labelEn", clean);
            arr.put(item);

            JSONObject archive = loadJsonObject(prefs, KEY_LABELS_ARCHIVE);
            JSONObject archiveEntry = new JSONObject();
            archiveEntry.put("labelAr", clean);
            archiveEntry.put("labelEn", clean);
            archive.put(id, archiveEntry);

            prefs.edit()
                .putString(KEY_CUSTOM_DHIKRS, arr.toString())
                .putString(KEY_LABELS_ARCHIVE, archive.toString())
                .putString(KEY_SELECTED_DHIKR, id)
                .apply();
        } catch (Exception ignored) {
        }

        notifyStateChanged();
        return getSelectedDhikr(context);
    }

    public static synchronized void removeCustomDhikr(Context context, String dhikrId) {
        if (context == null || dhikrId == null || !dhikrId.startsWith("custom_")) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        try {
            JSONArray arr = new JSONArray(prefs.getString(KEY_CUSTOM_DHIKRS, "[]"));
            JSONArray updated = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item != null && !dhikrId.equals(item.optString("id"))) {
                    updated.put(item);
                }
            }
            SharedPreferences.Editor editor = prefs.edit().putString(KEY_CUSTOM_DHIKRS, updated.toString());
            if (dhikrId.equals(prefs.getString(KEY_SELECTED_DHIKR, DEFAULT_DHIKR_ID))) {
                editor.putString(KEY_SELECTED_DHIKR, DEFAULT_DHIKR_ID);
            }
            editor.apply();
        } catch (Exception ignored) {
        }
        notifyStateChanged();
    }

    public static synchronized boolean isActive(Context context) {
        if (context == null) return false;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(KEY_ACTIVE, false);
    }

    public static synchronized void setActive(Context context, boolean active) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(KEY_ACTIVE, active).apply();
        notifyStateChanged();
    }

    public static synchronized IncrementResult incrementCurrentDhikr(Context context) {
        return incrementCurrentDhikrBy(context, 1);
    }

    public static synchronized IncrementResult incrementCurrentDhikrBy(Context context, int steps) {
        int safeSteps = Math.max(1, Math.min(10, steps));
        DhikrItem selected = getSelectedDhikr(context);
        String today = getTodayKey();
        if (context == null) {
            return new IncrementResult(today, selected, 0, safeSteps, safeSteps);
        }

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        JSONObject history = loadJsonObject(prefs, KEY_DAILY_HISTORY);
        JSONObject dayObj = history.optJSONObject(today);
        if (dayObj == null) {
            dayObj = new JSONObject();
        }

        int prevCount = Math.max(0, dayObj.optInt(selected.id, 0));
        int nextCount = prevCount + safeSteps;
        int dayTotal = 0;
        try {
            dayObj.put(selected.id, nextCount);
            history.put(today, dayObj);

            Iterator<String> keys = dayObj.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                dayTotal += Math.max(0, dayObj.optInt(k, 0));
            }

            prefs.edit().putString(KEY_DAILY_HISTORY, history.toString()).apply();
        } catch (Exception ignored) {
            dayTotal = nextCount;
        }

        syncWidgetDateIfDayRolledOver(context);
        notifyStateChanged();
        return new IncrementResult(today, selected, prevCount, nextCount, dayTotal);
    }

    public static synchronized void resetTodayDhikr(Context context, String dhikrId) {
        if (context == null || dhikrId == null) return;
        String today = getTodayKey();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        JSONObject history = loadJsonObject(prefs, KEY_DAILY_HISTORY);
        JSONObject dayObj = history.optJSONObject(today);
        if (dayObj != null && dayObj.has(dhikrId)) {
            dayObj.remove(dhikrId);
            try {
                if (dayObj.length() == 0) {
                    history.remove(today);
                } else {
                    history.put(today, dayObj);
                }
                prefs.edit().putString(KEY_DAILY_HISTORY, history.toString()).apply();
            } catch (Exception ignored) {
            }
            notifyStateChanged();
        }
    }

    public static synchronized JSONObject getHistorySnapshot(Context context) {
        if (context == null) return new JSONObject();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return loadJsonObject(prefs, KEY_DAILY_HISTORY);
    }

    public static int getDayTotalFromHistory(JSONObject history, String dateKey) {
        if (history == null || dateKey == null) return 0;
        JSONObject dayObj = history.optJSONObject(dateKey);
        if (dayObj == null) return 0;
        int total = 0;
        Iterator<String> keys = dayObj.keys();
        while (keys.hasNext()) {
            total += Math.max(0, dayObj.optInt(keys.next(), 0));
        }
        return total;
    }

    public static int getDhikrCountFromHistory(JSONObject history, String dateKey, String dhikrId) {
        if (history == null || dateKey == null || dhikrId == null) return 0;
        JSONObject dayObj = history.optJSONObject(dateKey);
        if (dayObj == null) return 0;
        return Math.max(0, dayObj.optInt(dhikrId, 0));
    }

    public static synchronized int getTodayCount(Context context, String dhikrId) {
        return getDhikrCountFromHistory(getHistorySnapshot(context), getTodayKey(), dhikrId);
    }

    public static synchronized int getTodayTotal(Context context) {
        return getDayTotalFromHistory(getHistorySnapshot(context), getTodayKey());
    }

    public static synchronized float getOverlayYRatio(Context context) {
        if (context == null) return 0.30f;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        float val = prefs.getFloat(KEY_OVERLAY_Y_RATIO, 0.30f);
        return Math.max(0.08f, Math.min(0.82f, val));
    }

    public static synchronized boolean isOverlayLeftEdge(Context context) {
        if (context == null) return false;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(KEY_OVERLAY_LEFT_EDGE, false);
    }

    public static synchronized void saveOverlayPosition(Context context, float yRatio, boolean leftEdge) {
        if (context == null) return;
        float clamped = Math.max(0.08f, Math.min(0.82f, yRatio));
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putFloat(KEY_OVERLAY_Y_RATIO, clamped)
            .putBoolean(KEY_OVERLAY_LEFT_EDGE, leftEdge)
            .apply();
    }

    /**
     * Automatically moves the Widget calendar and selected date forward to the new day
     * whenever midnight passes so the widget never gets stuck on yesterday.
     */
    public static synchronized void syncWidgetDateIfDayRolledOver(Context context) {
        if (context == null) return;
        String today = getTodayKey();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String lastToday = prefs.getString(KEY_WIDGET_LAST_TODAY, null);
        if (!today.equals(lastToday)) {
            Calendar now = Calendar.getInstance();
            prefs.edit()
                .putString(KEY_WIDGET_LAST_TODAY, today)
                .putInt(KEY_WIDGET_CAL_YEAR, now.get(Calendar.YEAR))
                .putInt(KEY_WIDGET_CAL_MONTH, now.get(Calendar.MONTH))
                .putString(KEY_WIDGET_SELECTED_DATE, today)
                .apply();
        }
    }

    public static synchronized int getWidgetCalYear(Context context) {
        syncWidgetDateIfDayRolledOver(context);
        Calendar now = Calendar.getInstance();
        if (context == null) return now.get(Calendar.YEAR);
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getInt(KEY_WIDGET_CAL_YEAR, now.get(Calendar.YEAR));
    }

    public static synchronized int getWidgetCalMonth(Context context) {
        syncWidgetDateIfDayRolledOver(context);
        Calendar now = Calendar.getInstance();
        if (context == null) return now.get(Calendar.MONTH);
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        int m = prefs.getInt(KEY_WIDGET_CAL_MONTH, now.get(Calendar.MONTH));
        return Math.max(0, Math.min(11, m));
    }

    public static synchronized void setWidgetCalMonth(Context context, int year, int monthZeroIndexed) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_WIDGET_LAST_TODAY, getTodayKey())
            .putInt(KEY_WIDGET_CAL_YEAR, year)
            .putInt(KEY_WIDGET_CAL_MONTH, Math.max(0, Math.min(11, monthZeroIndexed)))
            .apply();
    }

    public static synchronized void shiftWidgetCalMonth(Context context, int delta) {
        if (context == null) return;
        int year = getWidgetCalYear(context);
        int month = getWidgetCalMonth(context) + delta;
        while (month < 0) {
            month += 12;
            year--;
        }
        while (month > 11) {
            month -= 12;
            year++;
        }
        setWidgetCalMonth(context, year, month);
        String todayKey = getTodayKey();
        String monthPrefix = String.format(Locale.US, "%04d-%02d-", year, month + 1);
        setWidgetSelectedDate(context, todayKey.startsWith(monthPrefix) ? todayKey : (monthPrefix + "01"));
    }

    public static synchronized String getWidgetSelectedDate(Context context) {
        syncWidgetDateIfDayRolledOver(context);
        if (context == null) return getTodayKey();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String saved = prefs.getString(KEY_WIDGET_SELECTED_DATE, null);
        return (saved != null && !saved.isEmpty()) ? saved : getTodayKey();
    }

    public static synchronized void setWidgetSelectedDate(Context context, String dateKey) {
        if (context == null || dateKey == null || dateKey.isEmpty()) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_WIDGET_LAST_TODAY, getTodayKey())
            .putString(KEY_WIDGET_SELECTED_DATE, dateKey)
            .apply();
    }

    public static synchronized void resetWidgetCalendarToToday(Context context) {
        if (context == null) return;
        Calendar now = Calendar.getInstance();
        String today = getTodayKey();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_WIDGET_LAST_TODAY, today)
            .putInt(KEY_WIDGET_CAL_YEAR, now.get(Calendar.YEAR))
            .putInt(KEY_WIDGET_CAL_MONTH, now.get(Calendar.MONTH))
            .putString(KEY_WIDGET_SELECTED_DATE, today)
            .apply();
    }

    public static synchronized String getDayBreakdownSummaryFromHistory(
        Context context,
        JSONObject history,
        String dateKey
    ) {
        if (context == null || history == null || dateKey == null) return "";
        JSONObject dayObj = history.optJSONObject(dateKey);
        if (dayObj == null || dayObj.length() == 0) return "";

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        List<DhikrItem> all = getAllDhikrs(context);
        JSONObject archive = loadJsonObject(prefs, KEY_LABELS_ARCHIVE);

        List<BreakdownEntry> entries = new ArrayList<>();
        Iterator<String> keys = dayObj.keys();
        while (keys.hasNext()) {
            String id = keys.next();
            int count = Math.max(0, dayObj.optInt(id, 0));
            if (count <= 0) continue;

            String label = null;
            for (DhikrItem item : all) {
                if (item.id.equals(id)) {
                    label = item.shortAr;
                    break;
                }
            }
            if (label == null) {
                JSONObject archEntry = archive.optJSONObject(id);
                if (archEntry != null) {
                    label = archEntry.optString("labelAr", id);
                }
            }
            if (label == null || label.isEmpty()) label = id;
            entries.add(new BreakdownEntry(label, count));
        }

        // Sort descending by count (highest first, matching in-app calendar)
        Collections.sort(entries, (a, b) -> Integer.compare(b.count, a.count));

        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < entries.size(); i++) {
            if (i > 0) sb.append(" • ");
            sb.append(entries.get(i).label).append(": ").append(entries.get(i).count);
        }
        return sb.toString();
    }

    public static synchronized String getDayBreakdownSummaryEnFromHistory(
        Context context,
        JSONObject history,
        String dateKey
    ) {
        if (context == null || history == null || dateKey == null) return "";
        JSONObject dayObj = history.optJSONObject(dateKey);
        if (dayObj == null || dayObj.length() == 0) return "";

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        List<DhikrItem> all = getAllDhikrs(context);
        JSONObject archive = loadJsonObject(prefs, KEY_LABELS_ARCHIVE);

        List<BreakdownEntry> entries = new ArrayList<>();
        Iterator<String> keys = dayObj.keys();
        while (keys.hasNext()) {
            String id = keys.next();
            int count = Math.max(0, dayObj.optInt(id, 0));
            if (count <= 0) continue;

            String label = null;
            for (DhikrItem item : all) {
                if (item.id.equals(id)) {
                    label = item.shortEn;
                    break;
                }
            }
            if (label == null) {
                JSONObject archEntry = archive.optJSONObject(id);
                if (archEntry != null) {
                    label = archEntry.optString("labelEn", archEntry.optString("labelAr", id));
                }
            }
            if (label == null || label.isEmpty()) label = id;
            entries.add(new BreakdownEntry(label, count));
        }

        Collections.sort(entries, (a, b) -> Integer.compare(b.count, a.count));

        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < entries.size(); i++) {
            if (i > 0) sb.append("  ·  ");
            sb.append(entries.get(i).label)
                .append(": ")
                .append(String.format(Locale.US, "%,d", entries.get(i).count));
        }
        return sb.toString();
    }

    public static synchronized int getSavedOriginalMusicVol(Context context) {
        if (context == null) return -1;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getInt(KEY_SAVED_ORIG_MUSIC_VOL, -1);
    }

    public static synchronized void saveOriginalMusicVol(Context context, int vol) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putInt(KEY_SAVED_ORIG_MUSIC_VOL, vol).apply();
    }

    public static synchronized void clearSavedOriginalMusicVol(Context context) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().remove(KEY_SAVED_ORIG_MUSIC_VOL).apply();
    }

    public static synchronized int getSavedOriginalRingVol(Context context) {
        if (context == null) return -1;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getInt(KEY_SAVED_ORIG_RING_VOL, -1);
    }

    public static synchronized void saveOriginalRingVol(Context context, int vol) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putInt(KEY_SAVED_ORIG_RING_VOL, vol).apply();
    }

    public static synchronized void clearSavedOriginalRingVol(Context context) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().remove(KEY_SAVED_ORIG_RING_VOL).apply();
    }

    public static boolean canDrawOverlays(Context context) {
        if (context == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return Settings.canDrawOverlays(context);
        }
        return true;
    }

    public static boolean isAccessibilityServiceEnabled(Context context) {
        if (context == null) return false;
        if (TasbeehAccessibilityService.isRunningInstance()) {
            return true;
        }
        try {
            AccessibilityManager am =
                (AccessibilityManager) context.getSystemService(Context.ACCESSIBILITY_SERVICE);
            if (am != null) {
                List<AccessibilityServiceInfo> enabled =
                    am.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK);
                String pkg = context.getPackageName();
                for (AccessibilityServiceInfo info : enabled) {
                    if (info != null && info.getId() != null && info.getId().startsWith(pkg + "/")) {
                        return true;
                    }
                }
            }
        } catch (Exception ignored) {
        }
        try {
            String settingVal = Settings.Secure.getString(
                context.getContentResolver(),
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            );
            if (settingVal != null) {
                String expected = context.getPackageName() + "/" + TasbeehAccessibilityService.class.getName();
                String expectedShort = context.getPackageName() + "/.TasbeehAccessibilityService";
                return settingVal.contains(expected) || settingVal.contains(expectedShort);
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    public static boolean hasNotificationPermission(Context context) {
        if (context == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(context, android.Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    public static synchronized JSObject buildStatePayload(Context context) {
        JSObject ret = new JSObject();
        String todayKey = getTodayKey();
        DhikrItem selected = getSelectedDhikr(context);
        List<DhikrItem> all = getAllDhikrs(context);

        SharedPreferences prefs = context != null
            ? context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            : null;
        JSONObject history = prefs != null ? loadJsonObject(prefs, KEY_DAILY_HISTORY) : new JSONObject();
        JSONObject labelsArchive = prefs != null ? loadJsonObject(prefs, KEY_LABELS_ARCHIVE) : new JSONObject();
        JSONObject todayObj = history.optJSONObject(todayKey);
        if (todayObj == null) todayObj = new JSONObject();

        int todaySelectedCount = Math.max(0, todayObj.optInt(selected.id, 0));
        int todayTotal = getDayTotalFromHistory(history, todayKey);

        JSArray dhikrsArr = new JSArray();
        for (DhikrItem item : all) {
            JSObject d = new JSObject();
            d.put("id", item.id);
            d.put("labelAr", item.labelAr);
            d.put("labelEn", item.labelEn);
            d.put("shortAr", item.shortAr);
            d.put("isCustom", item.isCustom);
            d.put("todayCount", Math.max(0, todayObj.optInt(item.id, 0)));
            dhikrsArr.put(d);
        }

        ret.put("active", isActive(context));
        ret.put("todayKey", todayKey);
        ret.put("selectedDhikrId", selected.id);
        ret.put("selectedLabelAr", selected.labelAr);
        ret.put("selectedLabelEn", selected.labelEn);
        ret.put("todayCount", todaySelectedCount);
        ret.put("todayTotal", todayTotal);
        ret.put("dhikrs", dhikrsArr);
        try {
            ret.put("history", JSObject.fromJSONObject(history));
        } catch (Exception e) {
            ret.put("history", new JSObject());
        }
        try {
            ret.put("labelsArchive", JSObject.fromJSONObject(labelsArchive));
        } catch (Exception e) {
            ret.put("labelsArchive", new JSObject());
        }
        ret.put("overlayGranted", canDrawOverlays(context));
        ret.put("accessibilityGranted", isAccessibilityServiceEnabled(context));
        ret.put("notificationsGranted", hasNotificationPermission(context));
        return ret;
    }

    private static JSONObject loadJsonObject(SharedPreferences prefs, String key) {
        if (prefs == null) return new JSONObject();
        String raw = prefs.getString(key, null);
        if (raw == null || raw.isEmpty()) return new JSONObject();
        try {
            return new JSONObject(raw);
        } catch (Exception e) {
            return new JSONObject();
        }
    }
}

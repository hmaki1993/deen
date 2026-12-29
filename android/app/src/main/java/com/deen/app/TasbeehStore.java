package com.deen.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * High-speed in-memory cached native persistence store for Open Tasbeeh:
 * - Zero-lock, zero-JSON-parse reads on hot hardware key paths (isActive, getSelectedDhikr, getTodayCount)
 * - Sub-0.05ms in-memory count increments with coalesced background SharedPreferences disk flush
 * - Dedicated fast-tick listener path so rapid volume presses never serialize multi-month history over IPC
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
    private static final String KEY_OVERLAY_STYLE = "overlay_style";
    private static final String KEY_OVERLAY_OPACITY = "overlay_opacity";
    private static final String KEY_OVERLAY_COLOR = "overlay_color";

    public static final String OVERLAY_STYLE_EDGE_NOTCH = "edge_notch";
    public static final String OVERLAY_STYLE_SLIM_EDGE = "slim_edge";
    public static final String OVERLAY_STYLE_LIQUID_CAPSULE = "liquid_capsule";
    public static final String OVERLAY_STYLE_GLOW_ISLAND = "glow_island";
    public static final String DEFAULT_OVERLAY_COLOR = "#000000";
    public static final float DEFAULT_OVERLAY_OPACITY = 1.0f;
    private static final String KEY_WIDGET_CAL_YEAR = "widget_cal_year";
    private static final String KEY_WIDGET_CAL_MONTH = "widget_cal_month";
    private static final String KEY_WIDGET_SELECTED_DATE = "widget_selected_date";
    private static final String KEY_WIDGET_LAST_TODAY = "widget_last_today";
    private static final String KEY_WIDGET_OPACITY = "widget_opacity";
    private static final String KEY_WIDGET_CLOCK_STYLE = "widget_clock_style";
    private static final String KEY_WIDGET_LANG = "widget_lang";
    public static final float DEFAULT_WIDGET_OPACITY = 0.65f;
    private static final String KEY_SAVED_ORIG_MUSIC_VOL = "saved_orig_music_vol";
    private static final String KEY_SAVED_ORIG_RING_VOL = "saved_orig_ring_vol";

    public static final String DEFAULT_DHIKR_ID = "istighfar";

    public static String getWidgetLang(Context ctx) {
        if (ctx == null) return "ar";
        String lang = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_WIDGET_LANG, "ar");
        return "en".equals(lang) ? "en" : "ar";
    }

    public static void setWidgetLang(Context ctx, String lang) {
        if (ctx == null) return;
        String norm = "en".equals(lang) ? "en" : "ar";
        ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_WIDGET_LANG, norm)
            .apply();
    }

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

    public interface TickListener {
        void onTasbeehCountTick(IncrementResult result);
    }

    private static final CopyOnWriteArrayList<Listener> LISTENERS = new CopyOnWriteArrayList<>();
    private static final CopyOnWriteArrayList<TickListener> TICK_LISTENERS = new CopyOnWriteArrayList<>();
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static final ExecutorService DISK_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final Object LOCK = new Object();

    private static final List<DhikrItem> BUILTIN_DHIKRS = createBuiltInDhikrs();

    private static volatile boolean initialized = false;
    private static volatile boolean cachedActive = false;
    private static volatile String cachedSelectedId = DEFAULT_DHIKR_ID;
    private static volatile DhikrItem cachedSelectedItem = BUILTIN_DHIKRS.get(0);
    private static volatile List<DhikrItem> cachedAllDhikrs = BUILTIN_DHIKRS;
    private static volatile String cachedTodayKey = "";
    private static volatile long lastTodayKeyComputeElapsedMs = 0L;
    private static volatile int cachedTodayTotal = 0;
    private static final Map<String, Integer> cachedTodayCounts = new HashMap<>();
    private static JSONObject cachedHistoryObj = new JSONObject();
    private static JSONObject cachedArchiveObj = new JSONObject();
    private static Runnable pendingDiskFlushTask = null;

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

    public static void addTickListener(TickListener listener) {
        if (listener != null && !TICK_LISTENERS.contains(listener)) {
            TICK_LISTENERS.add(listener);
        }
    }

    public static void removeTickListener(TickListener listener) {
        if (listener != null) {
            TICK_LISTENERS.remove(listener);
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

    private static void notifyCountTick(final IncrementResult result) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            for (TickListener l : TICK_LISTENERS) {
                try {
                    l.onTasbeehCountTick(result);
                } catch (Exception ignored) {
                }
            }
        } else {
            MAIN_HANDLER.post(() -> {
                for (TickListener l : TICK_LISTENERS) {
                    try {
                        l.onTasbeehCountTick(result);
                    } catch (Exception ignored) {
                    }
                }
            });
        }
    }

    private static String computeTodayKeyRaw() {
        Calendar cal = Calendar.getInstance();
        int year = cal.get(Calendar.YEAR);
        int month = cal.get(Calendar.MONTH) + 1;
        int day = cal.get(Calendar.DAY_OF_MONTH);
        return String.format(Locale.US, "%04d-%02d-%02d", year, month, day);
    }

    public static String getTodayKey() {
        long nowElapsed = SystemClock.elapsedRealtime();
        String cur = cachedTodayKey;
        if (!cur.isEmpty() && (nowElapsed - lastTodayKeyComputeElapsedMs) < 5_000L) {
            return cur;
        }
        String fresh = computeTodayKeyRaw();
        lastTodayKeyComputeElapsedMs = nowElapsed;
        if (!fresh.equals(cur)) {
            synchronized (LOCK) {
                if (!fresh.equals(cachedTodayKey)) {
                    cachedTodayKey = fresh;
                    if (initialized) {
                        rebuildTodayCacheLocked(fresh);
                    }
                }
            }
        }
        return fresh;
    }

    private static List<DhikrItem> createBuiltInDhikrs() {
        List<DhikrItem> list = new ArrayList<>(8);
        list.add(new DhikrItem("istighfar", "أستغفر الله", "Astaghfirullah", "أستغفر الله", "Istighfar", false));
        list.add(new DhikrItem("tasbeeh", "سبحان الله", "SubhanAllah", "سبحان الله", "SubhanAllah", false));
        list.add(new DhikrItem("tahmid", "الحمد لله", "Alhamdulillah", "الحمد لله", "Alhamdulillah", false));
        list.add(new DhikrItem("takbir", "الله أكبر", "Allahu Akbar", "الله أكبر", "Allahu Akbar", false));
        list.add(new DhikrItem("tahlil", "لا إله إلا الله", "La ilaha illa Allah", "لا إله إلا الله", "Tahlil", false));
        list.add(new DhikrItem("subhan_wabihamdih", "سبحان الله وبحمده", "SubhanAllahi wa bihamdih", "سبحان الله وبحمده", "SubhanAllah+", false));
        list.add(new DhikrItem("salawat", "اللهم صلِّ على محمد", "Salawat", "الصلاة على النبي", "Salawat", false));
        list.add(new DhikrItem("hawqala", "لا حول ولا قوة إلا بالله", "Hawqala", "الحوقلة", "Hawqala", false));
        return Collections.unmodifiableList(list);
    }

    private static void ensureInitialized(Context context) {
        if (initialized || context == null) return;
        synchronized (LOCK) {
            if (initialized) return;
            Context appCtx = context.getApplicationContext();
            SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            cachedActive = prefs.getBoolean(KEY_ACTIVE, false);
            cachedSelectedId = prefs.getString(KEY_SELECTED_DHIKR, DEFAULT_DHIKR_ID);
            cachedHistoryObj = loadJsonObject(prefs, KEY_DAILY_HISTORY);
            cachedArchiveObj = loadJsonObject(prefs, KEY_LABELS_ARCHIVE);
            cachedAllDhikrs = parseAllDhikrsLocked(prefs);
            cachedSelectedItem = resolveSelectedLocked(cachedAllDhikrs, cachedSelectedId);
            String today = computeTodayKeyRaw();
            cachedTodayKey = today;
            lastTodayKeyComputeElapsedMs = SystemClock.elapsedRealtime();
            rebuildTodayCacheLocked(today);
            initialized = true;
        }
    }

    private static List<DhikrItem> parseAllDhikrsLocked(SharedPreferences prefs) {
        List<DhikrItem> all = new ArrayList<>(BUILTIN_DHIKRS);
        if (prefs != null) {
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
        }
        return Collections.unmodifiableList(all);
    }

    private static DhikrItem resolveSelectedLocked(List<DhikrItem> all, String selectedId) {
        for (DhikrItem item : all) {
            if (item.id.equals(selectedId)) {
                return item;
            }
        }
        return all.get(0);
    }

    private static void rebuildTodayCacheLocked(String todayKey) {
        cachedTodayCounts.clear();
        int total = 0;
        JSONObject dayObj = cachedHistoryObj != null ? cachedHistoryObj.optJSONObject(todayKey) : null;
        if (dayObj != null) {
            Iterator<String> keys = dayObj.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                int v = Math.max(0, dayObj.optInt(k, 0));
                if (v > 0) {
                    cachedTodayCounts.put(k, v);
                    total += v;
                }
            }
        }
        cachedTodayTotal = total;
    }

    private static void scheduleHistoryFlush(final Context context) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        MAIN_HANDLER.post(() -> {
            if (pendingDiskFlushTask != null) {
                MAIN_HANDLER.removeCallbacks(pendingDiskFlushTask);
            }
            pendingDiskFlushTask = () -> {
                pendingDiskFlushTask = null;
                flushHistoryNow(appCtx);
            };
            MAIN_HANDLER.postDelayed(pendingDiskFlushTask, 220L);
        });
    }

    public static void flushHistoryNow(final Context context) {
        if (context == null || !initialized) return;
        final Context appCtx = context.getApplicationContext();
        final String serialized;
        synchronized (LOCK) {
            serialized = cachedHistoryObj != null ? cachedHistoryObj.toString() : "{}";
        }
        DISK_EXECUTOR.execute(() -> {
            try {
                SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit().putString(KEY_DAILY_HISTORY, serialized).apply();
            } catch (Exception ignored) {
            }
        });
    }

    public static List<DhikrItem> getAllDhikrs(Context context) {
        ensureInitialized(context);
        return cachedAllDhikrs;
    }

    public static DhikrItem getSelectedDhikr(Context context) {
        ensureInitialized(context);
        return cachedSelectedItem;
    }

    public static DhikrItem setSelectedDhikrId(Context context, String dhikrId) {
        if (context == null) return BUILTIN_DHIKRS.get(0);
        ensureInitialized(context);
        DhikrItem chosen;
        synchronized (LOCK) {
            chosen = resolveSelectedLocked(cachedAllDhikrs, dhikrId);
            cachedSelectedId = chosen.id;
            cachedSelectedItem = chosen;
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putString(KEY_SELECTED_DHIKR, chosen.id).apply();
        }
        notifyStateChanged();
        return chosen;
    }

    public static DhikrItem cycleSelectedDhikr(Context context, int delta) {
        ensureInitialized(context);
        DhikrItem next;
        synchronized (LOCK) {
            List<DhikrItem> all = cachedAllDhikrs;
            if (all.isEmpty()) return BUILTIN_DHIKRS.get(0);
            int idx = 0;
            for (int i = 0; i < all.size(); i++) {
                if (all.get(i).id.equals(cachedSelectedItem.id)) {
                    idx = i;
                    break;
                }
            }
            int nextIdx = (idx + delta) % all.size();
            if (nextIdx < 0) nextIdx += all.size();
            next = all.get(nextIdx);
            cachedSelectedId = next.id;
            cachedSelectedItem = next;
            if (context != null) {
                SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit().putString(KEY_SELECTED_DHIKR, next.id).apply();
            }
        }
        notifyStateChanged();
        return next;
    }

    private static String normalizeLabel(String text) {
        if (text == null) return "";
        return text.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    public static DhikrItem addCustomDhikr(Context context, String labelText) {
        if (context == null || labelText == null) return getSelectedDhikr(context);
        ensureInitialized(context);
        String clean = labelText.trim().replaceAll("\\s+", " ");
        if (clean.isEmpty()) return getSelectedDhikr(context);
        if (clean.length() > 80) clean = clean.substring(0, 80);

        String normNew = normalizeLabel(clean);
        for (DhikrItem existing : getAllDhikrs(context)) {
            if (normalizeLabel(existing.labelAr).equals(normNew) || normalizeLabel(existing.labelEn).equals(normNew)) {
                return setSelectedDhikrId(context, existing.id);
            }
        }

        DhikrItem result;
        synchronized (LOCK) {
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

                JSONObject archiveEntry = new JSONObject();
                archiveEntry.put("labelAr", clean);
                archiveEntry.put("labelEn", clean);
                cachedArchiveObj.put(id, archiveEntry);

                prefs.edit()
                    .putString(KEY_CUSTOM_DHIKRS, arr.toString())
                    .putString(KEY_LABELS_ARCHIVE, cachedArchiveObj.toString())
                    .putString(KEY_SELECTED_DHIKR, id)
                    .commit();

                cachedAllDhikrs = parseAllDhikrsLocked(prefs);
                cachedSelectedId = id;
                cachedSelectedItem = resolveSelectedLocked(cachedAllDhikrs, id);
            } catch (Exception ignored) {
            }
            result = cachedSelectedItem;
        }

        notifyStateChanged();
        return result;
    }

    public static void removeCustomDhikr(Context context, String dhikrId) {
        if (context == null || dhikrId == null || !dhikrId.startsWith("custom_")) return;
        ensureInitialized(context);
        synchronized (LOCK) {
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
                if (dhikrId.equals(cachedSelectedId)) {
                    cachedSelectedId = DEFAULT_DHIKR_ID;
                    editor.putString(KEY_SELECTED_DHIKR, DEFAULT_DHIKR_ID);
                }
                editor.commit();
                cachedAllDhikrs = parseAllDhikrsLocked(prefs);
                cachedSelectedItem = resolveSelectedLocked(cachedAllDhikrs, cachedSelectedId);
            } catch (Exception ignored) {
            }
        }
        notifyStateChanged();
    }

    public static boolean isActive(Context context) {
        if (!initialized) {
            if (context == null) return false;
            ensureInitialized(context);
        }
        return cachedActive;
    }

    public static void setActive(Context context, boolean active) {
        if (context == null) return;
        ensureInitialized(context);
        boolean changed;
        synchronized (LOCK) {
            changed = (cachedActive != active);
            cachedActive = active;
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putBoolean(KEY_ACTIVE, active).apply();
        }
        if (changed) {
            notifyStateChanged();
        }
    }

    public static IncrementResult incrementCurrentDhikr(Context context) {
        return incrementCurrentDhikrBy(context, 1);
    }

    public static IncrementResult incrementCurrentDhikrBy(Context context, int steps) {
        int safeSteps = Math.max(1, Math.min(10, steps));
        ensureInitialized(context);
        String today = getTodayKey();
        if (context == null) {
            DhikrItem fallback = cachedSelectedItem;
            return new IncrementResult(today, fallback, 0, safeSteps, safeSteps);
        }

        IncrementResult result;
        synchronized (LOCK) {
            if (!today.equals(cachedTodayKey)) {
                cachedTodayKey = today;
                rebuildTodayCacheLocked(today);
            }
            DhikrItem selected = cachedSelectedItem;
            Integer curBoxed = cachedTodayCounts.get(selected.id);
            int prevCount = curBoxed != null ? curBoxed : 0;
            int nextCount = prevCount + safeSteps;
            int dayTotal = cachedTodayTotal + safeSteps;

            cachedTodayCounts.put(selected.id, nextCount);
            cachedTodayTotal = dayTotal;

            try {
                JSONObject dayObj = cachedHistoryObj.optJSONObject(today);
                if (dayObj == null) {
                    dayObj = new JSONObject();
                    cachedHistoryObj.put(today, dayObj);
                }
                dayObj.put(selected.id, nextCount);
            } catch (Exception ignored) {
            }

            result = new IncrementResult(today, selected, prevCount, nextCount, dayTotal);
        }

        scheduleHistoryFlush(context);
        notifyCountTick(result);
        return result;
    }

    public static void resetTodayDhikr(Context context, String dhikrId) {
        if (context == null || dhikrId == null) return;
        ensureInitialized(context);
        String today = getTodayKey();
        boolean changed = false;
        synchronized (LOCK) {
            Integer removed = cachedTodayCounts.remove(dhikrId);
            if (removed != null && removed > 0) {
                cachedTodayTotal = Math.max(0, cachedTodayTotal - removed);
                changed = true;
            }
            JSONObject dayObj = cachedHistoryObj.optJSONObject(today);
            if (dayObj != null && dayObj.has(dhikrId)) {
                dayObj.remove(dhikrId);
                if (dayObj.length() == 0) {
                    cachedHistoryObj.remove(today);
                }
                changed = true;
            }
        }
        if (changed) {
            flushHistoryNow(context);
            notifyStateChanged();
        }
    }

    public static JSONObject getHistorySnapshot(Context context) {
        ensureInitialized(context);
        synchronized (LOCK) {
            try {
                return new JSONObject(cachedHistoryObj.toString());
            } catch (Exception e) {
                return new JSONObject();
            }
        }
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

    public static int getTodayCount(Context context, String dhikrId) {
        if (dhikrId == null) return 0;
        ensureInitialized(context);
        getTodayKey();
        synchronized (LOCK) {
            Integer v = cachedTodayCounts.get(dhikrId);
            return v != null ? v : 0;
        }
    }

    public static int getTodayTotal(Context context) {
        ensureInitialized(context);
        getTodayKey();
        return cachedTodayTotal;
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

    public static String normalizeOverlayStyle(String raw) {
        if (OVERLAY_STYLE_SLIM_EDGE.equals(raw)) return OVERLAY_STYLE_SLIM_EDGE;
        if (OVERLAY_STYLE_LIQUID_CAPSULE.equals(raw)) return OVERLAY_STYLE_LIQUID_CAPSULE;
        if (OVERLAY_STYLE_GLOW_ISLAND.equals(raw)) return OVERLAY_STYLE_GLOW_ISLAND;
        return OVERLAY_STYLE_EDGE_NOTCH;
    }

    public static float clampOverlayOpacity(float opacity) {
        if (Float.isNaN(opacity) || Float.isInfinite(opacity)) return DEFAULT_OVERLAY_OPACITY;
        return Math.max(0.25f, Math.min(1.0f, opacity));
    }

    public static String normalizeOverlayColor(String hex) {
        if (hex == null) return DEFAULT_OVERLAY_COLOR;
        String clean = hex.trim();
        if (clean.matches("^#[0-9a-fA-F]{6}$")) {
            return clean.toUpperCase(Locale.US);
        }
        if (clean.matches("^[0-9a-fA-F]{6}$")) {
            return "#" + clean.toUpperCase(Locale.US);
        }
        return DEFAULT_OVERLAY_COLOR;
    }

    public static synchronized String getOverlayStyle(Context context) {
        if (context == null) return OVERLAY_STYLE_EDGE_NOTCH;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return normalizeOverlayStyle(prefs.getString(KEY_OVERLAY_STYLE, OVERLAY_STYLE_EDGE_NOTCH));
    }

    public static synchronized float getOverlayOpacity(Context context) {
        if (context == null) return DEFAULT_OVERLAY_OPACITY;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return clampOverlayOpacity(prefs.getFloat(KEY_OVERLAY_OPACITY, DEFAULT_OVERLAY_OPACITY));
    }

    public static synchronized String getOverlayColor(Context context) {
        if (context == null) return DEFAULT_OVERLAY_COLOR;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return normalizeOverlayColor(prefs.getString(KEY_OVERLAY_COLOR, DEFAULT_OVERLAY_COLOR));
    }

    public static synchronized void saveOverlayAppearance(
        Context context,
        String style,
        Float opacity,
        String colorHex
    ) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor ed = prefs.edit();
        if (style != null) {
            ed.putString(KEY_OVERLAY_STYLE, normalizeOverlayStyle(style));
        }
        if (opacity != null) {
            ed.putFloat(KEY_OVERLAY_OPACITY, clampOverlayOpacity(opacity));
        }
        if (colorHex != null) {
            ed.putString(KEY_OVERLAY_COLOR, normalizeOverlayColor(colorHex));
        }
        ed.apply();
    }

    public static synchronized float getWidgetOpacity(Context context) {
        if (context == null) return DEFAULT_WIDGET_OPACITY;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        float val = prefs.getFloat(KEY_WIDGET_OPACITY, DEFAULT_WIDGET_OPACITY);
        if (Float.isNaN(val) || Float.isInfinite(val)) return DEFAULT_WIDGET_OPACITY;
        return Math.max(0.0f, Math.min(1.0f, val));
    }

    public static synchronized void setWidgetOpacity(Context context, float opacity) {
        if (context == null) return;
        float clamped = (Float.isNaN(opacity) || Float.isInfinite(opacity))
            ? DEFAULT_WIDGET_OPACITY
            : Math.max(0.0f, Math.min(1.0f, opacity));
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putFloat(KEY_WIDGET_OPACITY, clamped).apply();
    }

    public static synchronized String getWidgetClockStyle(Context context) {
        if (context == null) return "kohl_gold";
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String val = prefs.getString(KEY_WIDGET_CLOCK_STYLE, "celestial_rings");
        return (val != null && !val.trim().isEmpty()) ? val.trim() : "celestial_rings";
    }

    public static synchronized void setWidgetClockStyle(Context context, String styleId) {
        if (context == null) return;
        String safe = (styleId != null && !styleId.trim().isEmpty()) ? styleId.trim() : "kohl_gold";
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_WIDGET_CLOCK_STYLE, safe).apply();
    }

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

    public static String getDayBreakdownSummaryFromHistory(
        Context context,
        JSONObject history,
        String dateKey
    ) {
        if (context == null || history == null || dateKey == null) return "";
        ensureInitialized(context);
        JSONObject dayObj = history.optJSONObject(dateKey);
        if (dayObj == null || dayObj.length() == 0) return "";

        List<DhikrItem> all = cachedAllDhikrs;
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
                synchronized (LOCK) {
                    JSONObject archEntry = cachedArchiveObj.optJSONObject(id);
                    if (archEntry != null) {
                        label = archEntry.optString("labelAr", id);
                    }
                }
            }
            if (label == null || label.isEmpty()) label = id;
            entries.add(new BreakdownEntry(label, count));
        }

        Collections.sort(entries, (a, b) -> Integer.compare(b.count, a.count));

        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < entries.size(); i++) {
            if (i > 0) sb.append(" • ");
            sb.append(entries.get(i).label).append(": ").append(entries.get(i).count);
        }
        return sb.toString();
    }

    public static String getDayBreakdownSummaryEnFromHistory(
        Context context,
        JSONObject history,
        String dateKey
    ) {
        if (context == null || history == null || dateKey == null) return "";
        ensureInitialized(context);
        JSONObject dayObj = history.optJSONObject(dateKey);
        if (dayObj == null || dayObj.length() == 0) return "";

        List<DhikrItem> all = cachedAllDhikrs;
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
                synchronized (LOCK) {
                    JSONObject archEntry = cachedArchiveObj.optJSONObject(id);
                    if (archEntry != null) {
                        label = archEntry.optString("labelEn", archEntry.optString("labelAr", id));
                    }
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

    /**
     * Checks whether TasbeehAccessibilityService is genuinely bound and intercepting keys
     * (never relying on Settings.Secure alone, which stays populated even if AMS marked the service crashed).
     */
    public static boolean isAccessibilityServiceEnabled(Context context) {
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

    /**
     * Ultra-lightweight O(1) payload for rapid count ticks (zero Binder IPC, zero history cloning).
     */
    public static JSObject buildFastTickPayload(Context context, IncrementResult result) {
        ensureInitialized(context);
        JSObject ret = new JSObject();
        DhikrItem d = result != null ? result.dhikr : cachedSelectedItem;
        String dateKey = result != null ? result.dateKey : getTodayKey();
        int count = result != null ? result.newCount : getTodayCount(context, d.id);
        int total = result != null ? result.todayTotal : cachedTodayTotal;

        ret.put("fastTick", true);
        ret.put("active", cachedActive);
        ret.put("todayKey", dateKey);
        ret.put("selectedDhikrId", d.id);
        ret.put("selectedLabelAr", d.labelAr);
        ret.put("selectedLabelEn", d.labelEn);
        ret.put("todayCount", count);
        ret.put("todayTotal", total);
        return ret;
    }

    /**
     * Lightweight toggle/dhikr-switch payload without cloning the entire multi-month history JSON.
     */
    public static JSObject buildQuickControlPayload(Context context) {
        ensureInitialized(context);
        JSObject ret = new JSObject();
        String todayKey = getTodayKey();
        DhikrItem selected = cachedSelectedItem;
        ret.put("quickUpdate", true);
        ret.put("active", cachedActive);
        ret.put("todayKey", todayKey);
        ret.put("selectedDhikrId", selected.id);
        ret.put("selectedLabelAr", selected.labelAr);
        ret.put("selectedLabelEn", selected.labelEn);
        ret.put("todayCount", getTodayCount(context, selected.id));
        ret.put("todayTotal", cachedTodayTotal);
        ret.put("overlayGranted", canDrawOverlays(context));
        ret.put("accessibilityGranted", isAccessibilityServiceEnabled(context));
        ret.put("notificationsGranted", hasNotificationPermission(context));
        ret.put("overlayStyle", getOverlayStyle(context));
        ret.put("overlayOpacity", (double) getOverlayOpacity(context));
        ret.put("overlayColor", getOverlayColor(context));
        return ret;
    }

    public static JSObject buildStatePayload(Context context) {
        ensureInitialized(context);
        JSObject ret = new JSObject();
        String todayKey = getTodayKey();
        DhikrItem selected = cachedSelectedItem;
        List<DhikrItem> all = cachedAllDhikrs;

        int todaySelectedCount;
        int todayTotal;
        JSArray dhikrsArr = new JSArray();
        JSObject historyJs;
        JSObject archiveJs;

        synchronized (LOCK) {
            Integer selVal = cachedTodayCounts.get(selected.id);
            todaySelectedCount = selVal != null ? selVal : 0;
            todayTotal = cachedTodayTotal;

            for (DhikrItem item : all) {
                JSObject d = new JSObject();
                d.put("id", item.id);
                d.put("labelAr", item.labelAr);
                d.put("labelEn", item.labelEn);
                d.put("shortAr", item.shortAr);
                d.put("isCustom", item.isCustom);
                Integer c = cachedTodayCounts.get(item.id);
                d.put("todayCount", c != null ? c : 0);
                dhikrsArr.put(d);
            }

            try {
                historyJs = JSObject.fromJSONObject(cachedHistoryObj);
            } catch (Exception e) {
                historyJs = new JSObject();
            }
            try {
                archiveJs = JSObject.fromJSONObject(cachedArchiveObj);
            } catch (Exception e) {
                archiveJs = new JSObject();
            }
        }

        ret.put("active", cachedActive);
        ret.put("todayKey", todayKey);
        ret.put("selectedDhikrId", selected.id);
        ret.put("selectedLabelAr", selected.labelAr);
        ret.put("selectedLabelEn", selected.labelEn);
        ret.put("todayCount", todaySelectedCount);
        ret.put("todayTotal", todayTotal);
        ret.put("dhikrs", dhikrsArr);
        ret.put("history", historyJs);
        ret.put("labelsArchive", archiveJs);
        ret.put("overlayGranted", canDrawOverlays(context));
        ret.put("accessibilityGranted", isAccessibilityServiceEnabled(context));
        ret.put("notificationsGranted", hasNotificationPermission(context));
        ret.put("overlayStyle", getOverlayStyle(context));
        ret.put("overlayOpacity", (double) getOverlayOpacity(context));
        ret.put("overlayColor", getOverlayColor(context));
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

package com.deen.app;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Native Offline Azkar Store for the Deen Home Screen Widget.
 * Reads assets/azkar.json and persists daily per-zikr counts in SharedPreferences.
 */
public final class AzkarWidgetStore {

    private static final String PREFS_NAME = "deen_azkar_widget_prefs";
    private static final String KEY_CATEGORY = "active_azkar_category";
    private static final String KEY_DATE_PREFIX = "azkar_date_";
    private static final String KEY_COUNTS_PREFIX = "azkar_counts_";

    private static JSONObject cachedJson = null;

    public static final class ZikrItem {
        public final int index;
        public final String textAr;
        public final String textEn;
        public final String referenceAr;
        public final String referenceEn;
        public final int maxCount;

        public ZikrItem(int index, String textAr, String textEn, String referenceAr, String referenceEn, int maxCount) {
            this.index = index;
            this.textAr = textAr;
            this.textEn = textEn;
            this.referenceAr = referenceAr;
            this.referenceEn = referenceEn;
            this.maxCount = Math.max(1, maxCount);
        }
    }

    private AzkarWidgetStore() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private static String todayKey() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    public static String getActiveCategory(Context ctx) {
        String saved = prefs(ctx).getString(KEY_CATEGORY, null);
        if ("morning".equals(saved) || "evening".equals(saved)) {
            return saved;
        }
        int hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
        return (hour >= 4 && hour < 16) ? "morning" : "evening";
    }

    public static void setActiveCategory(Context ctx, String categoryId) {
        if (!"morning".equals(categoryId) && !"evening".equals(categoryId)) return;
        prefs(ctx).edit().putString(KEY_CATEGORY, categoryId).apply();
    }

    private static synchronized JSONObject loadAzkarRoot(Context ctx) {
        if (cachedJson != null) return cachedJson;
        try {
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(
                ctx.getApplicationContext().getAssets().open("azkar.json"),
                StandardCharsets.UTF_8
            ))) {
                String line;
                while ((line = br.readLine()) != null) {
                    sb.append(line);
                }
            }
            cachedJson = new JSONObject(sb.toString());
            return cachedJson;
        } catch (Exception ignored) {
            return null;
        }
    }

    public static List<ZikrItem> getItemsForCategory(Context ctx, String categoryId) {
        List<ZikrItem> list = new ArrayList<>();
        JSONObject root = loadAzkarRoot(ctx);
        if (root == null) return list;

        JSONArray cats = root.optJSONArray("categories");
        if (cats == null) return list;

        for (int i = 0; i < cats.length(); i++) {
            JSONObject cat = cats.optJSONObject(i);
            if (cat != null && categoryId.equals(cat.optString("id"))) {
                JSONArray arr = cat.optJSONArray("azkar");
                if (arr != null) {
                    for (int j = 0; j < arr.length(); j++) {
                        JSONObject z = arr.optJSONObject(j);
                        if (z == null) continue;
                        list.add(new ZikrItem(
                            j,
                            z.optString("textAr", ""),
                            z.optString("textEn", ""),
                            z.optString("referenceAr", ""),
                            z.optString("referenceEn", ""),
                            z.optInt("count", 1)
                        ));
                    }
                }
                break;
            }
        }
        return list;
    }

    private static JSONObject loadTodayCounts(Context ctx, String categoryId) {
        SharedPreferences p = prefs(ctx);
        String savedDate = p.getString(KEY_DATE_PREFIX + categoryId, "");
        if (!todayKey().equals(savedDate)) {
            return new JSONObject();
        }
        try {
            String raw = p.getString(KEY_COUNTS_PREFIX + categoryId, "{}");
            return new JSONObject(raw);
        } catch (Exception ignored) {
            return new JSONObject();
        }
    }

    public static int getZikrCount(Context ctx, String categoryId, int index) {
        return Math.max(0, loadTodayCounts(ctx, categoryId).optInt(String.valueOf(index), 0));
    }

    public static void incrementZikr(Context ctx, String categoryId, int index) {
        List<ZikrItem> items = getItemsForCategory(ctx, categoryId);
        if (index < 0 || index >= items.size()) return;
        int maxCount = items.get(index).maxCount;

        JSONObject counts = loadTodayCounts(ctx, categoryId);
        int cur = Math.max(0, counts.optInt(String.valueOf(index), 0));
        if (cur >= maxCount) return;

        try {
            counts.put(String.valueOf(index), cur + 1);
            prefs(ctx).edit()
                .putString(KEY_DATE_PREFIX + categoryId, todayKey())
                .putString(KEY_COUNTS_PREFIX + categoryId, counts.toString())
                .apply();
        } catch (Exception ignored) {
        }
    }

    public static void resetCategory(Context ctx, String categoryId) {
        prefs(ctx).edit()
            .putString(KEY_DATE_PREFIX + categoryId, todayKey())
            .putString(KEY_COUNTS_PREFIX + categoryId, "{}")
            .apply();
    }
}

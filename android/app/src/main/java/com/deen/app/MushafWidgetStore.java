package com.deen.app;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Offline-first Mushaf Page Store for the Deen Home Screen Widget.
 * - Syncs directly from the web app's Last Read page via DeenSystemPlugin
 * - Caches page JSON files in internal storage for instant offline Home Screen reading
 * - Automatically fetches uncached pages from AlQuran Cloud API when flipping pages on the widget
 */
public final class MushafWidgetStore {

    public static final int TAB_HOME = 0;
    public static final int TAB_MUSHAF = 1;
    public static final int TAB_AZKAR = 2;
    public static final int TAB_QIBLA = 3;

    private static final String PREFS_NAME = "deen_mushaf_widget_prefs";
    private static final String KEY_ACTIVE_TAB = "widget_active_tab";
    private static final String KEY_MUSHAF_MODE = "widget_mushaf_mode";
    private static final String KEY_PAGE_NUM = "widget_mushaf_page";
    private static final String KEY_SURAH_NUM = "widget_mushaf_surah";
    private static final String KEY_SURAH_NAME = "widget_mushaf_surah_name";
    private static final String KEY_AYAH_NUM = "widget_mushaf_ayah";
    private static final String KEY_JUZ_NUM = "widget_mushaf_juz";
    private static final String KEY_SHOW_BOOKMARKS = "widget_mushaf_show_bm";
    private static final String KEY_BOOKMARKS_JSON = "widget_mushaf_bookmarks";
    private static final String KEY_LAST_READ_PAGE = "widget_mushaf_last_read_page";
    private static final String KEY_LAST_READ_SURAH_NAME = "widget_mushaf_last_read_surah_name";
    private static final String KEY_LAST_READ_AYAH = "widget_mushaf_last_read_ayah";

    public static final class BookmarkEntry {
        public final int surahNum;
        public final String surahName;
        public final int ayahNum;
        public final int pageNum;
        public final boolean isLastRead;

        public BookmarkEntry(int surahNum, String surahName, int ayahNum, int pageNum, boolean isLastRead) {
            this.surahNum = surahNum;
            this.surahName = surahName;
            this.ayahNum = ayahNum;
            this.pageNum = Math.max(1, Math.min(604, pageNum));
            this.isLastRead = isLastRead;
        }
    }

    private static final String CACHE_DIR = "mushaf_widget_pages";
    private static final ExecutorService FETCH_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final java.util.Set<Integer> INFLIGHT_PAGES = java.util.concurrent.ConcurrentHashMap.newKeySet();
    private static volatile int cachedActiveTab = -1;

    private static final String[] ARABIC_DIGITS = { "٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩" };

    public static final class MushafBlock {
        public static final int TYPE_SURAH_BANNER = 1;
        public static final int TYPE_BISMILLAH = 2;
        public static final int TYPE_AYAHS = 3;

        public final int type;
        public final String text;
        public final List<int[]> highlightRanges;

        public MushafBlock(int type, String text) {
            this(type, text, null);
        }

        public MushafBlock(int type, String text, List<int[]> highlightRanges) {
            this.type = type;
            this.text = text;
            this.highlightRanges = highlightRanges;
        }
    }

    public static final class PageState {
        public final boolean mushafMode;
        public final int pageNum;
        public final int surahNum;
        public final String surahName;
        public final int ayahNum;
        public final int juzNum;

        public PageState(boolean mushafMode, int pageNum, int surahNum, String surahName, int ayahNum, int juzNum) {
            this.mushafMode = mushafMode;
            this.pageNum = pageNum;
            this.surahNum = surahNum;
            this.surahName = surahName;
            this.ayahNum = ayahNum;
            this.juzNum = juzNum;
        }
    }

    private MushafWidgetStore() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static int getActiveTab(Context ctx) {
        int cached = cachedActiveTab;
        if (cached >= TAB_HOME && cached <= TAB_QIBLA) return cached;
        SharedPreferences p = prefs(ctx);
        int tab = p.getInt(KEY_ACTIVE_TAB, -1);
        int resolved = (tab >= TAB_HOME && tab <= TAB_QIBLA)
            ? tab
            : (p.getBoolean(KEY_MUSHAF_MODE, false) ? TAB_MUSHAF : TAB_HOME);
        cachedActiveTab = resolved;
        return resolved;
    }

    public static void setActiveTab(Context ctx, int tab) {
        int clamped = Math.max(TAB_HOME, Math.min(TAB_QIBLA, tab));
        cachedActiveTab = clamped;
        prefs(ctx).edit()
            .putInt(KEY_ACTIVE_TAB, clamped)
            .putBoolean(KEY_MUSHAF_MODE, clamped == TAB_MUSHAF)
            .apply();
    }

    public static boolean isMushafMode(Context ctx) {
        return getActiveTab(ctx) == TAB_MUSHAF;
    }

    public static boolean toggleMushafMode(Context ctx) {
        boolean next = !isMushafMode(ctx);
        setActiveTab(ctx, next ? TAB_MUSHAF : TAB_HOME);
        return next;
    }

    public static void setMushafMode(Context ctx, boolean enabled) {
        setActiveTab(ctx, enabled ? TAB_MUSHAF : TAB_HOME);
    }

    public static PageState getPageState(Context ctx) {
        SharedPreferences p = prefs(ctx);
        boolean mode = p.getBoolean(KEY_MUSHAF_MODE, false);
        int page = Math.max(1, Math.min(604, p.getInt(KEY_PAGE_NUM, 1)));
        int surah = Math.max(1, Math.min(114, p.getInt(KEY_SURAH_NUM, 1)));
        String surahName = p.getString(KEY_SURAH_NAME, "سُورَةُ ٱلْفَاتِحَةِ");
        int ayah = Math.max(1, p.getInt(KEY_AYAH_NUM, 1));
        int juz = Math.max(1, Math.min(30, p.getInt(KEY_JUZ_NUM, 1)));
        return new PageState(mode, page, surah, surahName, ayah, juz);
    }

    public static boolean isShowingBookmarks(Context ctx) {
        return prefs(ctx).getBoolean(KEY_SHOW_BOOKMARKS, false);
    }

    public static boolean toggleShowBookmarks(Context ctx) {
        boolean next = !isShowingBookmarks(ctx);
        prefs(ctx).edit().putBoolean(KEY_SHOW_BOOKMARKS, next).apply();
        return next;
    }

    public static void setShowBookmarks(Context ctx, boolean show) {
        prefs(ctx).edit().putBoolean(KEY_SHOW_BOOKMARKS, show).apply();
    }

    public static int jumpToPage(Context ctx, int pageNum) {
        int clamped = Math.max(1, Math.min(604, pageNum));
        SharedPreferences.Editor ed = prefs(ctx).edit()
            .putInt(KEY_PAGE_NUM, clamped)
            .putInt(KEY_AYAH_NUM, 1)
            .putBoolean(KEY_SHOW_BOOKMARKS, false);
        JSONObject cached = readCachedPageJson(ctx, clamped);
        if (cached != null) {
            applyMetaFromJson(ed, cached);
        }
        ed.apply();
        return clamped;
    }

    public static void saveBookmarksFromApp(Context ctx, JSONArray bookmarks) {
        String raw = bookmarks != null ? bookmarks.toString() : "[]";
        prefs(ctx).edit().putString(KEY_BOOKMARKS_JSON, raw).apply();
    }

    public static List<BookmarkEntry> getBookmarkEntries(Context ctx) {
        List<BookmarkEntry> list = new ArrayList<>();
        SharedPreferences p = prefs(ctx);
        int lrPage = Math.max(1, Math.min(604, p.getInt(KEY_LAST_READ_PAGE, p.getInt(KEY_PAGE_NUM, 1))));
        String lrSurah = p.getString(KEY_LAST_READ_SURAH_NAME, p.getString(KEY_SURAH_NAME, "سُورَةُ ٱلْفَاتِحَةِ"));
        int lrAyah = Math.max(1, p.getInt(KEY_LAST_READ_AYAH, 1));
        list.add(new BookmarkEntry(1, lrSurah, lrAyah, lrPage, true));

        try {
            String raw = p.getString(KEY_BOOKMARKS_JSON, "[]");
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                int page = o.optInt("pageNumber", 0);
                if (page < 1 || page > 604) continue;
                list.add(new BookmarkEntry(
                    o.optInt("surahNumber", 1),
                    o.optString("surahName", ""),
                    o.optInt("ayahNumber", 1),
                    page,
                    false
                ));
            }
        } catch (Exception ignored) {
        }
        return list;
    }

    public static int shiftPage(Context ctx, int delta) {
        PageState cur = getPageState(ctx);
        int next = Math.max(1, Math.min(604, cur.pageNum + delta));
        if (next == cur.pageNum) return cur.pageNum;

        SharedPreferences.Editor ed = prefs(ctx).edit().putInt(KEY_PAGE_NUM, next).putInt(KEY_AYAH_NUM, 1);
        JSONObject cached = readCachedPageJson(ctx, next);
        if (cached != null) {
            applyMetaFromJson(ed, cached);
        }
        ed.apply();
        return next;
    }

    public static void saveFromAppSync(
        Context ctx,
        int pageNum,
        int surahNum,
        String surahName,
        int ayahNum,
        int juzNum,
        JSONArray ayahs
    ) {
        int clampedPage = Math.max(1, Math.min(604, pageNum));
        int clampedSurah = Math.max(1, Math.min(114, surahNum));
        int clampedAyah = Math.max(1, ayahNum);
        int clampedJuz = Math.max(1, Math.min(30, juzNum));

        SharedPreferences.Editor ed = prefs(ctx).edit()
            .putInt(KEY_PAGE_NUM, clampedPage)
            .putInt(KEY_SURAH_NUM, clampedSurah)
            .putInt(KEY_AYAH_NUM, clampedAyah)
            .putInt(KEY_JUZ_NUM, clampedJuz)
            .putInt(KEY_LAST_READ_PAGE, clampedPage)
            .putInt(KEY_LAST_READ_AYAH, clampedAyah);
        if (surahName != null && !surahName.trim().isEmpty()) {
            ed.putString(KEY_SURAH_NAME, surahName.trim());
            ed.putString(KEY_LAST_READ_SURAH_NAME, surahName.trim());
        }
        ed.apply();

        if (ayahs != null && ayahs.length() > 0) {
            try {
                JSONObject payload = new JSONObject();
                payload.put("page", clampedPage);
                payload.put("ayahs", ayahs);
                writeCachedPageJson(ctx, clampedPage, payload.toString());
            } catch (Exception ignored) {
            }
        }
    }

    private static File getPageFile(Context ctx, int pageNum) {
        File dir = new File(ctx.getApplicationContext().getFilesDir(), CACHE_DIR);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return new File(dir, "page_" + pageNum + ".json");
    }

    private static void writeCachedPageJson(Context ctx, int pageNum, String jsonStr) {
        try {
            File file = getPageFile(ctx, pageNum);
            File tmp = new File(file.getParentFile(), file.getName() + ".tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(jsonStr.getBytes(StandardCharsets.UTF_8));
                fos.flush();
            }
            if (!tmp.renameTo(file)) {
                // Fallback overwrite if rename fails on OEM FS
                try (FileOutputStream fos = new FileOutputStream(file)) {
                    fos.write(jsonStr.getBytes(StandardCharsets.UTF_8));
                }
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
            }
        } catch (Exception ignored) {
        }
    }

    public static JSONObject readCachedPageJson(Context ctx, int pageNum) {
        try {
            File file = getPageFile(ctx, pageNum);
            if (!file.exists()) return null;
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) {
                    sb.append(line);
                }
            }
            return new JSONObject(sb.toString());
        } catch (Exception ignored) {
            return null;
        }
    }

    private static void applyMetaFromJson(SharedPreferences.Editor ed, JSONObject pageJson) {
        try {
            JSONArray ayahs = pageJson.optJSONArray("ayahs");
            if (ayahs == null || ayahs.length() == 0) return;
            JSONObject first = ayahs.getJSONObject(0);
            JSONObject last = ayahs.getJSONObject(ayahs.length() - 1);
            int sNum = first.optInt("surahNumber", 1);
            String sName = first.optString("surahName", "");
            int aNum = first.optInt("numberInSurah", 1);
            int juz = last.optInt("juz", first.optInt("juz", 1));
            if (sNum >= 1 && sNum <= 114) ed.putInt(KEY_SURAH_NUM, sNum);
            if (!sName.isEmpty()) ed.putString(KEY_SURAH_NAME, sName);
            if (aNum >= 1) ed.putInt(KEY_AYAH_NUM, aNum);
            if (juz >= 1 && juz <= 30) ed.putInt(KEY_JUZ_NUM, juz);
        } catch (Exception ignored) {
        }
    }

    public static void ensurePageFetchedAsync(Context ctx, int pageNum, Runnable onLoaded) {
        if (!INFLIGHT_PAGES.add(pageNum)) return;
        final Context appCtx = ctx.getApplicationContext();
        FETCH_EXECUTOR.execute(() -> {
            if (readCachedPageJson(appCtx, pageNum) != null) {
                INFLIGHT_PAGES.remove(pageNum);
                return;
            }
            HttpURLConnection conn = null;
            try {
                URL url = new URL("https://api.alquran.cloud/v1/page/" + pageNum + "/quran-uthmani");
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(7000);
                conn.setReadTimeout(9000);
                conn.setRequestMethod("GET");
                if (conn.getResponseCode() == 200) {
                    StringBuilder sb = new StringBuilder();
                    try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                        String line;
                        while ((line = br.readLine()) != null) {
                            sb.append(line);
                        }
                    }
                    JSONObject root = new JSONObject(sb.toString());
                    JSONObject data = root.optJSONObject("data");
                    JSONArray rawAyahs = data != null ? data.optJSONArray("ayahs") : null;
                    if (rawAyahs != null && rawAyahs.length() > 0) {
                        JSONArray compact = new JSONArray();
                        for (int i = 0; i < rawAyahs.length(); i++) {
                            JSONObject a = rawAyahs.getJSONObject(i);
                            JSONObject surahObj = a.optJSONObject("surah");
                            JSONObject item = new JSONObject();
                            item.put("text", a.optString("text", ""));
                            item.put("numberInSurah", a.optInt("numberInSurah", 1));
                            item.put("juz", a.optInt("juz", 1));
                            item.put("surahNumber", surahObj != null ? surahObj.optInt("number", 1) : 1);
                            item.put("surahName", surahObj != null ? surahObj.optString("name", "") : "");
                            compact.put(item);
                        }
                        JSONObject payload = new JSONObject();
                        payload.put("page", pageNum);
                        payload.put("ayahs", compact);
                        writeCachedPageJson(appCtx, pageNum, payload.toString());

                        if (getPageState(appCtx).pageNum == pageNum) {
                            SharedPreferences.Editor ed = prefs(appCtx).edit();
                            applyMetaFromJson(ed, payload);
                            ed.apply();
                        }
                        if (onLoaded != null) onLoaded.run();
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
                INFLIGHT_PAGES.remove(pageNum);
            }
        });
    }

    public static List<MushafBlock> loadBlocksForPage(Context ctx, int pageNum) {
        List<MushafBlock> blocks = new ArrayList<>();
        JSONObject pageJson = readCachedPageJson(ctx, pageNum);
        if (pageJson == null) return blocks;

        JSONArray ayahs = pageJson.optJSONArray("ayahs");
        if (ayahs == null || ayahs.length() == 0) return blocks;

        Set<String> bookmarkedKeys = new HashSet<>();
        try {
            String rawBm = prefs(ctx).getString(KEY_BOOKMARKS_JSON, "[]");
            JSONArray bmArr = new JSONArray(rawBm);
            for (int i = 0; i < bmArr.length(); i++) {
                JSONObject o = bmArr.optJSONObject(i);
                if (o == null) continue;
                int bs = o.optInt("surahNumber", 0);
                int ba = o.optInt("ayahNumber", 0);
                if (bs > 0 && ba > 0) {
                    bookmarkedKeys.add(bs + ":" + ba);
                }
            }
        } catch (Exception ignored) {
        }

        StringBuilder chunk = new StringBuilder();
        List<int[]> chunkHighlights = new ArrayList<>();
        int chunkAyahs = 0;
        int lastSurah = -1;

        for (int i = 0; i < ayahs.length(); i++) {
            JSONObject a = ayahs.optJSONObject(i);
            if (a == null) continue;
            int sNum = a.optInt("surahNumber", 1);
            String sName = a.optString("surahName", "");
            int aNum = a.optInt("numberInSurah", 1);
            String text = a.optString("text", "").trim();

            if (aNum == 1) {
                if (chunk.length() > 0) {
                    blocks.add(new MushafBlock(MushafBlock.TYPE_AYAHS, chunk.toString(), chunkHighlights));
                    chunk.setLength(0);
                    chunkHighlights = new ArrayList<>();
                    chunkAyahs = 0;
                }
                if (!sName.isEmpty()) {
                    blocks.add(new MushafBlock(MushafBlock.TYPE_SURAH_BANNER, "❖  " + sName + "  ❖"));
                }
                if (sNum != 1 && sNum != 9) {
                    blocks.add(new MushafBlock(MushafBlock.TYPE_BISMILLAH, "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ"));
                    text = stripBismillahPrefix(text);
                }
            } else if (lastSurah != -1 && lastSurah != sNum && chunk.length() > 0) {
                blocks.add(new MushafBlock(MushafBlock.TYPE_AYAHS, chunk.toString(), chunkHighlights));
                chunk.setLength(0);
                chunkHighlights = new ArrayList<>();
                chunkAyahs = 0;
            }
            lastSurah = sNum;

            if (chunk.length() > 0) chunk.append(" ");
            int ayahStart = chunk.length();
            chunk.append(text).append(" ﴿").append(toArabicDigits(aNum)).append("﴾");
            int ayahEnd = chunk.length();
            if (bookmarkedKeys.contains(sNum + ":" + aNum)) {
                chunkHighlights.add(new int[] { ayahStart, ayahEnd });
            }
            chunkAyahs++;

            // Split into comfortable ~3-ayah / ~280-char chunks so Home Screen ListView scrolls smoothly
            if (chunkAyahs >= 3 || chunk.length() >= 280) {
                blocks.add(new MushafBlock(MushafBlock.TYPE_AYAHS, chunk.toString(), chunkHighlights));
                chunk.setLength(0);
                chunkHighlights = new ArrayList<>();
                chunkAyahs = 0;
            }
        }

        if (chunk.length() > 0) {
            blocks.add(new MushafBlock(MushafBlock.TYPE_AYAHS, chunk.toString(), chunkHighlights));
        }

        return blocks;
    }

    private static String stripBismillahPrefix(String text) {
        if (text == null) return "";
        String[] prefixes = {
            "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ ",
            "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ",
            "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ ",
            "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ"
        };
        for (String p : prefixes) {
            if (text.startsWith(p)) {
                return text.substring(p.length()).trim();
            }
        }
        return text;
    }

    public static String toArabicDigits(int number) {
        String s = String.valueOf(number);
        StringBuilder out = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= '0' && c <= '9') {
                out.append(ARABIC_DIGITS[c - '0']);
            } else {
                out.append(c);
            }
        }
        return out.toString();
    }
}

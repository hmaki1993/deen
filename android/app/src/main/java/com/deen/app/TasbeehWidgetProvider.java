package com.deen.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.RelativeSizeSpan;
import android.text.style.StyleSpan;
import android.view.View;
import android.widget.RemoteViews;
import androidx.core.app.AlarmManagerCompat;
import java.util.Calendar;
import java.util.Locale;
import org.json.JSONObject;

/**
 * Minimalist English Outline-Only Home Screen Widget for Open Tasbeeh + Monthly Calendar:
 * - Zero heavy background fills: clean hairline borders & crisp typography only
 * - Select Dhikr directly on the Home Screen (prev / next / tap name)
 * - Start / Stop volume-key Tasbeeh mode with 1 tap
 * - Browse any month & tap any date to see sorted English dhikr counts without opening the app
 */
public class TasbeehWidgetProvider extends AppWidgetProvider {
    public static final String ACTION_WIDGET_TOGGLE = "com.deen.app.WIDGET_TASBEEH_TOGGLE";
    public static final String ACTION_WIDGET_PREV_DHIKR = "com.deen.app.WIDGET_TASBEEH_PREV";
    public static final String ACTION_WIDGET_NEXT_DHIKR = "com.deen.app.WIDGET_TASBEEH_NEXT";
    public static final String ACTION_WIDGET_PREV_MONTH = "com.deen.app.WIDGET_TASBEEH_PREV_MONTH";
    public static final String ACTION_WIDGET_NEXT_MONTH = "com.deen.app.WIDGET_TASBEEH_NEXT_MONTH";
    public static final String ACTION_WIDGET_TODAY = "com.deen.app.WIDGET_TASBEEH_TODAY";
    public static final String ACTION_WIDGET_SELECT_DAY = "com.deen.app.WIDGET_TASBEEH_SELECT_DAY";
    public static final String ACTION_WIDGET_PRAYER_TICK = "com.deen.app.WIDGET_PRAYER_TICK";
    public static final String ACTION_WIDGET_TOGGLE_PRAYER = "com.deen.app.WIDGET_TOGGLE_PRAYER";
    public static final String EXTRA_PRAYER_NAME = "prayer_name";
    public static final String ACTION_WIDGET_SET_TAB = "com.deen.app.WIDGET_SET_TAB";
    public static final String ACTION_WIDGET_MUSHAF_PREV = "com.deen.app.WIDGET_MUSHAF_PREV";
    public static final String ACTION_WIDGET_MUSHAF_NEXT = "com.deen.app.WIDGET_MUSHAF_NEXT";
    public static final String ACTION_WIDGET_MUSHAF_TOGGLE_BM = "com.deen.app.WIDGET_MUSHAF_TOGGLE_BM";
    public static final String ACTION_WIDGET_MUSHAF_ITEM_CLICK = "com.deen.app.WIDGET_MUSHAF_ITEM_CLICK";
    public static final String ACTION_WIDGET_AZKAR_CAT = "com.deen.app.WIDGET_AZKAR_CAT";
    public static final String ACTION_WIDGET_AZKAR_TAP = "com.deen.app.WIDGET_AZKAR_TAP";
    public static final String ACTION_WIDGET_AZKAR_RESET = "com.deen.app.WIDGET_AZKAR_RESET";
    public static final String ACTION_WIDGET_QIBLA_LIVE = "com.deen.app.WIDGET_QIBLA_LIVE";
    public static final String ACTION_WIDGET_AUTO_HOME = "com.deen.app.WIDGET_AUTO_HOME";
    private static final int REQ_AUTO_HOME = 78855;
    private static final long AUTO_HOME_DELAY_MS = 120_000L; // 2 minutes inactivity fallback
    public static final String EXTRA_TAB_INDEX = "tab_index";
    public static final String EXTRA_JUMP_PAGE = "jump_page";
    public static final String EXTRA_AZKAR_CAT = "azkar_cat";
    public static final String EXTRA_AZKAR_INDEX = "azkar_index";
    private static final String EXTRA_DATE_KEY = "date_key";
    private static final int REQ_PRAYER_TICK = 78850;

    private static final int[] PRAYER_CELL_IDS = new int[] {
        R.id.widget_prayer_0, R.id.widget_prayer_1, R.id.widget_prayer_2,
        R.id.widget_prayer_3, R.id.widget_prayer_4, R.id.widget_prayer_5
    };

    private static final int[] CELL_IDS = new int[] {
        R.id.cal_cell_0, R.id.cal_cell_1, R.id.cal_cell_2, R.id.cal_cell_3, R.id.cal_cell_4, R.id.cal_cell_5, R.id.cal_cell_6,
        R.id.cal_cell_7, R.id.cal_cell_8, R.id.cal_cell_9, R.id.cal_cell_10, R.id.cal_cell_11, R.id.cal_cell_12, R.id.cal_cell_13,
        R.id.cal_cell_14, R.id.cal_cell_15, R.id.cal_cell_16, R.id.cal_cell_17, R.id.cal_cell_18, R.id.cal_cell_19, R.id.cal_cell_20,
        R.id.cal_cell_21, R.id.cal_cell_22, R.id.cal_cell_23, R.id.cal_cell_24, R.id.cal_cell_25, R.id.cal_cell_26, R.id.cal_cell_27,
        R.id.cal_cell_28, R.id.cal_cell_29, R.id.cal_cell_30, R.id.cal_cell_31, R.id.cal_cell_32, R.id.cal_cell_33, R.id.cal_cell_34,
        R.id.cal_cell_35, R.id.cal_cell_36, R.id.cal_cell_37, R.id.cal_cell_38, R.id.cal_cell_39, R.id.cal_cell_40, R.id.cal_cell_41
    };

    private static final int[] DOW_IDS = new int[] {
        R.id.widget_cal_dow_0, R.id.widget_cal_dow_1, R.id.widget_cal_dow_2, R.id.widget_cal_dow_3,
        R.id.widget_cal_dow_4, R.id.widget_cal_dow_5, R.id.widget_cal_dow_6
    };

    private static final String[] EN_DOW = new String[] { "SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT" };
    private static final String[] AR_DOW = new String[] { "أحد", "إثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت" };

    private static final String[] PRAYER_NAMES_AR = new String[] {
        "الفجر", "الشروق", "الظهر", "العصر", "المغرب", "العشاء"
    };

    private static final String[] EN_MONTHS = new String[] {
        "JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE",
        "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"
    };

    private static final String[] AR_MONTHS = new String[] {
        "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
        "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"
    };

    private static final String[] EN_MONTHS_SHORT = new String[] {
        "JAN", "FEB", "MAR", "APR", "MAY", "JUN",
        "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"
    };

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (context == null || appWidgetManager == null || appWidgetIds == null) return;
        PrayerTimesHelper.refreshLocationFromSystemIfMoved(context, () -> updateAllWidgets(context));
        JSONObject history = TasbeehStore.getHistorySnapshot(context);
        for (int widgetId : appWidgetIds) {
            updateSingleWidget(context, appWidgetManager, widgetId, history);
        }
    }

    @Override
    public void onAppWidgetOptionsChanged(
        Context context,
        AppWidgetManager appWidgetManager,
        int appWidgetId,
        Bundle newOptions
    ) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions);
        if (context != null && appWidgetManager != null) {
            updateSingleWidget(context, appWidgetManager, appWidgetId, TasbeehStore.getHistorySnapshot(context));
        }
    }

    @Override
    public void onDisabled(Context context) {
        super.onDisabled(context);
        cancelPrayerWidgetRefresh(context);
        WidgetQiblaSensorController.getInstance().stop();
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (context == null || intent == null) return;
        String action = intent.getAction();
        // Only process system time/date broadcasts on the exported AppWidgetProvider;
        // all custom ACTION_WIDGET_* intents are routed via non-exported TasbeehActionReceiver.
        if (Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                || Intent.ACTION_DATE_CHANGED.equals(action)) {
            PrayerTimesHelper.refreshLocationFromSystemIfMoved(context, () -> updateAllWidgets(context));
            updateAllWidgets(context);
        }
    }

    static void handleInternalAction(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();

        if (ACTION_WIDGET_TOGGLE.equals(action)) {
            TasbeehController.toggleMode(context, true);
        } else if (ACTION_WIDGET_PREV_DHIKR.equals(action)) {
            TasbeehStore.cycleSelectedDhikr(context, -1);
            if (TasbeehStore.isActive(context)) {
                TasbeehOverlayManager.getInstance().showOrUpdate(context);
            }
            updateAllWidgets(context);
        } else if (ACTION_WIDGET_NEXT_DHIKR.equals(action)) {
            TasbeehStore.cycleSelectedDhikr(context, 1);
            if (TasbeehStore.isActive(context)) {
                TasbeehOverlayManager.getInstance().showOrUpdate(context);
            }
            updateAllWidgets(context);
        } else if (ACTION_WIDGET_PREV_MONTH.equals(action)) {
            TasbeehStore.shiftWidgetCalMonth(context, -1);
            updateAllWidgets(context);
        } else if (ACTION_WIDGET_NEXT_MONTH.equals(action)) {
            TasbeehStore.shiftWidgetCalMonth(context, 1);
            updateAllWidgets(context);
        } else if (ACTION_WIDGET_TODAY.equals(action)) {
            TasbeehStore.resetWidgetCalendarToToday(context);
            updateAllWidgets(context);
        } else if (ACTION_WIDGET_SELECT_DAY.equals(action)) {
            String dateKey = intent.getStringExtra(EXTRA_DATE_KEY);
            if (dateKey != null && !dateKey.isEmpty()) {
                TasbeehStore.setWidgetSelectedDate(context, dateKey);
                updateAllWidgets(context);
            }
        } else if (ACTION_WIDGET_SET_TAB.equals(action)) {
            int tab = intent.getIntExtra(EXTRA_TAB_INDEX, MushafWidgetStore.TAB_HOME);
            if (tab == MushafWidgetStore.TAB_MUSHAF && MushafWidgetStore.isShowingBookmarks(context)) {
                MushafWidgetStore.setShowBookmarks(context, false);
            }
            MushafWidgetStore.setActiveTab(context, tab);
            if (tab == MushafWidgetStore.TAB_QIBLA) {
                WidgetQiblaSensorController.getInstance().startOrExtend(context);
            } else {
                WidgetQiblaSensorController.getInstance().stop();
            }
            if (tab == MushafWidgetStore.TAB_HOME) {
                cancelAutoReturnHome(context);
            } else {
                scheduleAutoReturnHome(context);
            }
            if (tab == MushafWidgetStore.TAB_MUSHAF) {
                MushafWidgetStore.PageState st = MushafWidgetStore.getPageState(context);
                MushafWidgetStore.ensurePageFetchedAsync(context, st.pageNum, () -> updateAllWidgets(context));
            }
            updateAllWidgets(context);
        } else if (ACTION_WIDGET_AUTO_HOME.equals(action)) {
            if (MushafWidgetStore.getActiveTab(context) != MushafWidgetStore.TAB_HOME) {
                MushafWidgetStore.setShowBookmarks(context, false);
                MushafWidgetStore.setActiveTab(context, MushafWidgetStore.TAB_HOME);
                WidgetQiblaSensorController.getInstance().stop();
                updateAllWidgets(context);
            }
        } else if (ACTION_WIDGET_QIBLA_LIVE.equals(action)) {
            WidgetQiblaSensorController.getInstance().startOrExtend(context);
            updateAllWidgets(context);
        } else if (ACTION_WIDGET_MUSHAF_PREV.equals(action)) {
            int nextPage = MushafWidgetStore.shiftPage(context, -1);
            scheduleAutoReturnHome(context);
            MushafWidgetStore.ensurePageFetchedAsync(context, nextPage, () -> updateAllWidgets(context));
            updateAllWidgets(context);
        } else if (ACTION_WIDGET_MUSHAF_NEXT.equals(action)) {
            int nextPage = MushafWidgetStore.shiftPage(context, 1);
            scheduleAutoReturnHome(context);
            MushafWidgetStore.ensurePageFetchedAsync(context, nextPage, () -> updateAllWidgets(context));
            updateAllWidgets(context);
        } else if (ACTION_WIDGET_MUSHAF_TOGGLE_BM.equals(action)) {
            MushafWidgetStore.toggleShowBookmarks(context);
            scheduleAutoReturnHome(context);
            updateAllWidgets(context);
        } else if (ACTION_WIDGET_MUSHAF_ITEM_CLICK.equals(action)) {
            int jumpPage = intent.getIntExtra(EXTRA_JUMP_PAGE, -1);
            if (jumpPage >= 1 && jumpPage <= 604) {
                int target = MushafWidgetStore.jumpToPage(context, jumpPage);
                scheduleAutoReturnHome(context);
                MushafWidgetStore.ensurePageFetchedAsync(context, target, () -> updateAllWidgets(context));
                updateAllWidgets(context);
            }
        } else if (ACTION_WIDGET_AZKAR_CAT.equals(action)) {
            String cat = intent.getStringExtra(EXTRA_AZKAR_CAT);
            if (cat != null) {
                AzkarWidgetStore.setActiveCategory(context, cat);
                scheduleAutoReturnHome(context);
                updateAllWidgets(context);
            }
        } else if (ACTION_WIDGET_AZKAR_TAP.equals(action)) {
            int idx = intent.getIntExtra(EXTRA_AZKAR_INDEX, -1);
            if (idx >= 0) {
                String cat = AzkarWidgetStore.getActiveCategory(context);
                AzkarWidgetStore.incrementZikr(context, cat, idx);
                scheduleAutoReturnHome(context);
                updateAllWidgets(context);
            }
        } else if (ACTION_WIDGET_AZKAR_RESET.equals(action)) {
            String cat = AzkarWidgetStore.getActiveCategory(context);
            AzkarWidgetStore.resetCategory(context, cat);
            scheduleAutoReturnHome(context);
            updateAllWidgets(context);
        } else if (ACTION_WIDGET_TOGGLE_PRAYER.equals(action)) {
            String prayerName = intent.getStringExtra(EXTRA_PRAYER_NAME);
            if (prayerName != null && !prayerName.isEmpty()) {
                PrayerTrackerStore.togglePrayerToday(context, prayerName);
                updateAllWidgets(context);
            }
        } else if (ACTION_WIDGET_PRAYER_TICK.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                || Intent.ACTION_DATE_CHANGED.equals(action)) {
            PrayerTimesHelper.refreshLocationFromSystemIfMoved(context, () -> updateAllWidgets(context));
            updateAllWidgets(context);
        }
    }

    public static void updateAllWidgets(Context context) {
        if (context == null) return;
        try {
            Context appCtx = context.getApplicationContext();
            AppWidgetManager manager = AppWidgetManager.getInstance(appCtx);
            if (manager == null) return;
            ComponentName comp = new ComponentName(appCtx, TasbeehWidgetProvider.class);
            int[] ids = manager.getAppWidgetIds(comp);
            if (ids != null && ids.length > 0) {
                JSONObject history = TasbeehStore.getHistorySnapshot(appCtx);
                for (int id : ids) {
                    updateSingleWidget(appCtx, manager, id, history);
                }
            }
        } catch (Exception e) {
            Log.e("TasbeehWidget", "updateAllWidgets failed", e);
        }
    }

    private static void updateSingleWidget(
        Context context,
        AppWidgetManager manager,
        int appWidgetId,
        JSONObject history
    ) {
        boolean active = TasbeehStore.isActive(context);
        TasbeehStore.DhikrItem selected = TasbeehStore.getSelectedDhikr(context);
        String todayKey = TasbeehStore.getTodayKey();
        int count = TasbeehStore.getDhikrCountFromHistory(history, todayKey, selected.id);
        int total = TasbeehStore.getDayTotalFromHistory(history, todayKey);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_tasbeeh);

        boolean showClock = true;
        boolean showPrayer = true;
        boolean showCalendar = true;
        try {
            Bundle opts = manager.getAppWidgetOptions(appWidgetId);
            if (opts != null) {
                int minH = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 420);
                int maxH = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 420);
                int effectiveH = Math.max(minH, maxH);
                if (effectiveH > 0 && effectiveH < 96) {
                    showClock = false;
                    showPrayer = false;
                    showCalendar = false;
                } else if (effectiveH > 0 && effectiveH < 190) {
                    showClock = false;
                    showCalendar = false;
                } else if (effectiveH > 0 && effectiveH < 210) {
                    showClock = false;
                }
            }
        } catch (Exception e) {
            Log.e("TasbeehWidget", "updateAllWidgets failed", e);
        }
        views.setViewVisibility(R.id.widget_clock_section, showClock ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_prayer_section, showPrayer ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_calendar_section, showCalendar ? View.VISIBLE : View.GONE);

        String clockStyle = TasbeehStore.getWidgetClockStyle(context);
        TasbeehWidgetClockRenderer.ThemePalette palette = TasbeehWidgetClockRenderer.getPalette(clockStyle);

        int bgAlpha = Math.max(0, Math.min(255, Math.round(TasbeehStore.getWidgetOpacity(context) * 255f)));
        views.setInt(R.id.widget_bg_image, "setImageAlpha", bgAlpha);
        views.setInt(R.id.widget_bg_image, "setColorFilter", palette.bgTint);

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);

        // Bind Full-Width Protruding Attached Icon Tabs (Home • Mushaf • Azkar)
        int activeTab = MushafWidgetStore.getActiveTab(context);
        if (activeTab == MushafWidgetStore.TAB_QIBLA) {
            activeTab = MushafWidgetStore.TAB_HOME;
        }
        bindProtrudingTabBar(context, views, activeTab, bgAlpha, palette, piFlags);

        views.setViewVisibility(R.id.widget_main_mode_container, activeTab == MushafWidgetStore.TAB_HOME ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_mushaf_mode_container, activeTab == MushafWidgetStore.TAB_MUSHAF ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_azkar_mode_container, activeTab == MushafWidgetStore.TAB_AZKAR ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_qibla_mode_container, View.GONE);

        if (activeTab == MushafWidgetStore.TAB_MUSHAF) {
            try {
                MushafWidgetStore.PageState mushafState = MushafWidgetStore.getPageState(context);
                bindMushafModeViews(context, views, appWidgetId, mushafState, palette, piFlags);
            } catch (Exception e) {
                Log.e("TasbeehWidget", "bindMushafModeViews failed", e);
            }
            manager.updateAppWidget(appWidgetId, views);
            manager.notifyAppWidgetViewDataChanged(appWidgetId, R.id.widget_mushaf_listview);
            return;
        }

        if (activeTab == MushafWidgetStore.TAB_AZKAR) {
            try {
                bindAzkarModeViews(context, views, appWidgetId, palette, piFlags);
            } catch (Exception e) {
                Log.e("TasbeehWidget", "bindAzkarModeViews failed", e);
            }
            manager.updateAppWidget(appWidgetId, views);
            manager.notifyAppWidgetViewDataChanged(appWidgetId, R.id.widget_azkar_listview);
            return;
        }

        if (activeTab == MushafWidgetStore.TAB_QIBLA) {
            try {
                bindQiblaModeViews(context, views, palette, piFlags);
            } catch (Exception e) {
                Log.e("TasbeehWidget", "bindQiblaModeViews failed", e);
            }
            manager.updateAppWidget(appWidgetId, views);
            return;
        }

        views.setInt(
            R.id.widget_toggle_btn,
            "setBackgroundResource",
            R.drawable.tasbeeh_widget_pill_ripple
        );
        views.setTextViewText(R.id.widget_toggle_btn, active ? "■" : "▶");
        views.setTextColor(
            R.id.widget_toggle_btn,
            active ? Color.parseColor("#FF2D20") : palette.accent
        );

        boolean isAr = "ar".equals(TasbeehStore.getWidgetLang(context));
        views.setTextViewText(R.id.widget_dhikr_name, isAr ? selected.labelAr : selected.labelEn);
        views.setTextColor(R.id.widget_dhikr_name, palette.inkPrimary);
        views.setTextColor(R.id.widget_prev_btn, palette.accent);
        views.setTextColor(R.id.widget_next_btn, palette.accent);
        views.setTextColor(R.id.widget_calendar_btn, palette.accent);

        String selectedDateKey = TasbeehStore.getWidgetSelectedDate(context);
        views.setTextViewText(R.id.widget_status_count, formatLocalizedDate(selectedDateKey, isAr));
        views.setTextColor(R.id.widget_status_count, palette.inkSecondary);
        views.setInt(
            R.id.widget_divider,
            "setBackgroundColor",
            palette.isLight ? Color.argb(40, 48, 32, 18) : Color.argb(36, 255, 255, 255)
        );

        Intent toggleIntent = new Intent(context, TasbeehActionReceiver.class);
        toggleIntent.setPackage(context.getPackageName());
        toggleIntent.setAction(ACTION_WIDGET_TOGGLE);
        views.setOnClickPendingIntent(
            R.id.widget_toggle_btn,
            PendingIntent.getBroadcast(context, 78801, toggleIntent, piFlags)
        );

        Intent prevIntent = new Intent(context, TasbeehActionReceiver.class);
        prevIntent.setPackage(context.getPackageName());
        prevIntent.setAction(ACTION_WIDGET_PREV_DHIKR);
        views.setOnClickPendingIntent(
            R.id.widget_prev_btn,
            PendingIntent.getBroadcast(context, 78802, prevIntent, piFlags)
        );

        Intent nextIntent = new Intent(context, TasbeehActionReceiver.class);
        nextIntent.setPackage(context.getPackageName());
        nextIntent.setAction(ACTION_WIDGET_NEXT_DHIKR);
        PendingIntent nextPi = PendingIntent.getBroadcast(context, 78803, nextIntent, piFlags);
        views.setOnClickPendingIntent(R.id.widget_next_btn, nextPi);
        views.setOnClickPendingIntent(R.id.widget_dhikr_name, nextPi);

        Intent settingsIntent = new Intent(context, TasbeehWidgetSettingsActivity.class);
        settingsIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NO_ANIMATION
        );
        views.setOnClickPendingIntent(
            R.id.widget_calendar_btn,
            PendingIntent.getActivity(context, 78804, settingsIntent, piFlags)
        );

        if (showClock) {
            bindClockViews(context, views, palette, piFlags);
        }

        if (showPrayer) {
            bindPrayerViews(context, views, palette, piFlags);
        }

        if (showCalendar) {
            bindCalendarViews(context, views, history, todayKey, palette, piFlags);
        }

        manager.updateAppWidget(appWidgetId, views);
        if (!active) {
            TasbeehOverlayManager.getInstance().prewarm(context);
        }
    }

    private static void bindMushafModeViews(
        Context context,
        RemoteViews views,
        int appWidgetId,
        MushafWidgetStore.PageState st,
        TasbeehWidgetClockRenderer.ThemePalette palette,
        int piFlags
    ) {
        boolean showingBm = MushafWidgetStore.isShowingBookmarks(context);
        String lang = TasbeehStore.getWidgetLang(context);
        boolean isAr = "ar".equals(lang);
        views.setTextViewText(
            R.id.widget_mushaf_title,
            showingBm ? (isAr ? "العلامات وآخر قراءة" : "Bookmarks & Last Read") : st.surahName
        );
        views.setTextColor(R.id.widget_mushaf_title, palette.accent);
        String sub = showingBm
            ? (isAr ? "اختر صفحة للقراءة مباشرة" : "Tap any page to read")
            : (isAr
                ? ("ص " + MushafWidgetStore.toArabicDigits(st.pageNum)
                    + " / ٦٠٤ • الجزء " + MushafWidgetStore.toArabicDigits(st.juzNum))
                : ("Page " + st.pageNum + " / 604 • Juz " + st.juzNum));
        views.setTextViewText(R.id.widget_mushaf_sub, sub);
        views.setTextColor(R.id.widget_mushaf_sub, palette.inkSecondary);
        views.setTextColor(R.id.widget_mushaf_prev_page, palette.accent);
        views.setTextColor(R.id.widget_mushaf_next_page, palette.accent);
        views.setTextViewText(R.id.widget_mushaf_bookmarks_btn, "★");
        views.setTextColor(R.id.widget_mushaf_bookmarks_btn, palette.accent);
        views.setViewVisibility(R.id.widget_mushaf_bookmarks_btn, showingBm ? View.GONE : View.VISIBLE);
        views.setViewVisibility(R.id.widget_mushaf_prev_page, showingBm ? View.GONE : View.VISIBLE);
        views.setViewVisibility(R.id.widget_mushaf_next_page, showingBm ? View.GONE : View.VISIBLE);
        views.setTextViewText(R.id.widget_mushaf_empty, isAr ? "جاري تحميل الصفحة..." : "Loading page...");
        views.setTextColor(R.id.widget_mushaf_empty, palette.inkSecondary);
        views.setInt(
            R.id.widget_mushaf_divider,
            "setBackgroundColor",
            palette.isLight ? Color.argb(45, 48, 32, 18) : Color.argb(40, 226, 201, 146)
        );

        Intent prevPageIntent = new Intent(context, TasbeehActionReceiver.class);
        prevPageIntent.setPackage(context.getPackageName());
        prevPageIntent.setAction(ACTION_WIDGET_MUSHAF_PREV);
        views.setOnClickPendingIntent(
            R.id.widget_mushaf_prev_page,
            PendingIntent.getBroadcast(context, 78833, prevPageIntent, piFlags)
        );

        Intent nextPageIntent = new Intent(context, TasbeehActionReceiver.class);
        nextPageIntent.setPackage(context.getPackageName());
        nextPageIntent.setAction(ACTION_WIDGET_MUSHAF_NEXT);
        views.setOnClickPendingIntent(
            R.id.widget_mushaf_next_page,
            PendingIntent.getBroadcast(context, 78834, nextPageIntent, piFlags)
        );

        Intent bmToggleIntent = new Intent(context, TasbeehActionReceiver.class);
        bmToggleIntent.setPackage(context.getPackageName());
        bmToggleIntent.setAction(ACTION_WIDGET_MUSHAF_TOGGLE_BM);
        views.setOnClickPendingIntent(
            R.id.widget_mushaf_bookmarks_btn,
            PendingIntent.getBroadcast(context, 78836, bmToggleIntent, piFlags)
        );

        Intent openMushafIntent = new Intent(context, MainActivity.class);
        openMushafIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        openMushafIntent.putExtra("open_route", "#/quran/" + st.surahNum + "/" + st.ayahNum);
        PendingIntent openMushafPi = PendingIntent.getActivity(context, 78835, openMushafIntent, piFlags);
        views.setOnClickPendingIntent(R.id.widget_mushaf_open_app, openMushafPi);

        Intent svcIntent = new Intent(context, MushafWidgetService.class);
        svcIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        // Stable data URI per widget prevents spawning leaked RemoteViewsFactory instances on every page flip!
        svcIntent.setData(android.net.Uri.parse("deen-mushaf://widget/" + appWidgetId));
        views.setRemoteAdapter(R.id.widget_mushaf_listview, svcIntent);
        views.setEmptyView(R.id.widget_mushaf_listview, R.id.widget_mushaf_empty);
        // Always start every newly opened or flipped Mushaf page cleanly from the very top!
        views.setScrollPosition(R.id.widget_mushaf_listview, 0);

        Intent itemClickTemplate = new Intent(context, TasbeehActionReceiver.class);
        itemClickTemplate.setPackage(context.getPackageName());
        itemClickTemplate.setAction(ACTION_WIDGET_MUSHAF_ITEM_CLICK);
        int mutFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
        views.setPendingIntentTemplate(
            R.id.widget_mushaf_listview,
            PendingIntent.getBroadcast(context, 78837, itemClickTemplate, mutFlags)
        );

        if (!showingBm) {
            MushafWidgetStore.ensurePageFetchedAsync(context, st.pageNum, () -> updateAllWidgets(context));
        }
    }

    private static void bindProtrudingTabBar(
        Context context,
        RemoteViews views,
        int activeTab,
        int bgAlpha,
        TasbeehWidgetClockRenderer.ThemePalette palette,
        int piFlags
    ) {
        int[] tabIds = { R.id.widget_tab_home, R.id.widget_tab_mushaf, R.id.widget_tab_azkar };
        int[] bgIds = { R.id.widget_tab_home_bg, R.id.widget_tab_mushaf_bg, R.id.widget_tab_azkar_bg };
        int[] iconIds = { R.id.widget_tab_home_icon, R.id.widget_tab_mushaf_icon, R.id.widget_tab_azkar_icon };

        views.setInt(
            R.id.widget_top_dock_divider,
            "setBackgroundColor",
            palette.isLight ? Color.argb(34, 48, 32, 18) : Color.argb(28, 255, 255, 255)
        );

        int activePillAlpha = palette.isLight ? 44 : 40;
        int inactiveIconColor = palette.isLight ? palette.inkPrimary : palette.inkSecondary;
        int inactiveIconAlpha = palette.isLight ? 165 : 175;
        for (int i = 0; i < 3; i++) {
            boolean isActive = (i == activeTab);
            views.setImageViewResource(bgIds[i], isActive ? R.drawable.tasbeeh_widget_tab_active : R.drawable.tasbeeh_widget_tab_inactive);
            views.setInt(bgIds[i], "setColorFilter", palette.accent);
            views.setInt(bgIds[i], "setImageAlpha", isActive ? activePillAlpha : 0);
            views.setInt(iconIds[i], "setColorFilter", isActive ? palette.accent : inactiveIconColor);
            views.setInt(iconIds[i], "setImageAlpha", isActive ? 255 : inactiveIconAlpha);

            Intent tabIntent = new Intent(context, TasbeehActionReceiver.class);
            tabIntent.setPackage(context.getPackageName());
            tabIntent.setAction(ACTION_WIDGET_SET_TAB);
            tabIntent.setData(android.net.Uri.parse("deen-tab://slot/" + i));
            tabIntent.putExtra(EXTRA_TAB_INDEX, i);
            views.setOnClickPendingIntent(
                tabIds[i],
                PendingIntent.getBroadcast(context, 78840 + i, tabIntent, piFlags)
            );
        }
    }

    private static void bindAzkarModeViews(
        Context context,
        RemoteViews views,
        int appWidgetId,
        TasbeehWidgetClockRenderer.ThemePalette palette,
        int piFlags
    ) {
        String cat = AzkarWidgetStore.getActiveCategory(context);
        boolean isMorning = "morning".equals(cat);
        String lang = TasbeehStore.getWidgetLang(context);
        boolean isAr = "ar".equals(lang);

        views.setTextViewText(R.id.widget_azkar_btn_morning, isAr ? "أذكار الصباح" : "Morning Azkar");
        views.setTextViewText(R.id.widget_azkar_btn_evening, isAr ? "أذكار المساء" : "Evening Azkar");
        views.setInt(R.id.widget_azkar_btn_morning, "setBackgroundResource", isMorning ? R.drawable.tasbeeh_widget_pill_bg : R.drawable.tasbeeh_widget_ripple_borderless);
        views.setTextColor(R.id.widget_azkar_btn_morning, isMorning ? palette.accent : palette.inkSecondary);
        views.setInt(R.id.widget_azkar_btn_evening, "setBackgroundResource", !isMorning ? R.drawable.tasbeeh_widget_pill_bg : R.drawable.tasbeeh_widget_ripple_borderless);
        views.setTextColor(R.id.widget_azkar_btn_evening, !isMorning ? palette.accent : palette.inkSecondary);
        views.setTextColor(R.id.widget_azkar_reset, palette.accent);

        Intent morningIntent = new Intent(context, TasbeehActionReceiver.class);
        morningIntent.setPackage(context.getPackageName());
        morningIntent.setAction(ACTION_WIDGET_AZKAR_CAT);
        morningIntent.setData(android.net.Uri.parse("deen-azkar-cat://morning"));
        morningIntent.putExtra(EXTRA_AZKAR_CAT, "morning");
        views.setOnClickPendingIntent(R.id.widget_azkar_btn_morning, PendingIntent.getBroadcast(context, 78860, morningIntent, piFlags));

        Intent eveningIntent = new Intent(context, TasbeehActionReceiver.class);
        eveningIntent.setPackage(context.getPackageName());
        eveningIntent.setAction(ACTION_WIDGET_AZKAR_CAT);
        eveningIntent.setData(android.net.Uri.parse("deen-azkar-cat://evening"));
        eveningIntent.putExtra(EXTRA_AZKAR_CAT, "evening");
        views.setOnClickPendingIntent(R.id.widget_azkar_btn_evening, PendingIntent.getBroadcast(context, 78861, eveningIntent, piFlags));

        Intent resetIntent = new Intent(context, TasbeehActionReceiver.class);
        resetIntent.setPackage(context.getPackageName());
        resetIntent.setAction(ACTION_WIDGET_AZKAR_RESET);
        views.setOnClickPendingIntent(R.id.widget_azkar_reset, PendingIntent.getBroadcast(context, 78862, resetIntent, piFlags));

        Intent svcIntent = new Intent(context, AzkarWidgetService.class);
        svcIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        svcIntent.setData(android.net.Uri.parse("deen-azkar://widget/" + appWidgetId));
        views.setRemoteAdapter(R.id.widget_azkar_listview, svcIntent);

        // Mutable PendingIntent template so tapping ANY zikr card increments its counter right on the Home Screen!
        Intent tapTemplate = new Intent(context, TasbeehActionReceiver.class);
        tapTemplate.setPackage(context.getPackageName());
        tapTemplate.setAction(ACTION_WIDGET_AZKAR_TAP);
        int mutFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
        views.setPendingIntentTemplate(
            R.id.widget_azkar_listview,
            PendingIntent.getBroadcast(context, 78863, tapTemplate, mutFlags)
        );
    }

    private static void bindQiblaModeViews(
        Context context,
        RemoteViews views,
        TasbeehWidgetClockRenderer.ThemePalette palette,
        int piFlags
    ) {
        double bearing = PrayerTimesHelper.getSavedQiblaBearing(context);
        float heading = WidgetQiblaSensorController.getInstance().getLastHeading();
        views.setTextColor(R.id.widget_qibla_title, palette.accent);
        views.setTextViewText(
            R.id.widget_qibla_hint,
            "اتجاه القبلة " + Math.round(bearing) + "° • اضغط على البوصلة للتشغيل المباشر"
        );
        views.setTextColor(R.id.widget_qibla_hint, palette.inkSecondary);
        views.setImageViewBitmap(
            R.id.widget_qibla_compass_bitmap,
            DeenWidgetRenderer.renderQiblaCompassBitmap(context, bearing, heading, palette)
        );

        // Tapping the compass opens the instant 60/120 FPS floating translucent Qibla popup
        Intent popupIntent = new Intent(context, WidgetQiblaPopupActivity.class);
        popupIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NO_ANIMATION
        );
        views.setOnClickPendingIntent(
            R.id.widget_qibla_compass_bitmap,
            PendingIntent.getActivity(context, 78870, popupIntent, piFlags)
        );

        // Tapping the title opens the full-screen live Qibla inside the app if needed
        Intent openQiblaIntent = new Intent(context, MainActivity.class);
        openQiblaIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        openQiblaIntent.putExtra("open_route", "#/qibla");
        views.setOnClickPendingIntent(
            R.id.widget_qibla_title,
            PendingIntent.getActivity(context, 78871, openQiblaIntent, piFlags)
        );
    }

    private static void bindClockViews(
        Context context,
        RemoteViews views,
        TasbeehWidgetClockRenderer.ThemePalette palette,
        int piFlags
    ) {
        if (palette.isDigital) {
            views.setViewVisibility(R.id.widget_clock_analog, View.GONE);
            views.setViewVisibility(R.id.widget_clock_bitmap, View.VISIBLE);
            views.setViewVisibility(R.id.widget_clock_digital_wrap, View.VISIBLE);
            views.setImageViewBitmap(
                R.id.widget_clock_bitmap,
                TasbeehWidgetClockRenderer.renderDigitalRingBitmap(palette)
            );
            views.setTextColor(R.id.widget_clock_digital_time, palette.inkPrimary);
            views.setTextColor(R.id.widget_clock_digital_ampm, palette.accent);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            views.setViewVisibility(R.id.widget_clock_digital_wrap, View.GONE);
            views.setViewVisibility(R.id.widget_clock_bitmap, View.GONE);
            views.setViewVisibility(R.id.widget_clock_analog, View.VISIBLE);
            views.setIcon(
                R.id.widget_clock_analog,
                "setDial",
                Icon.createWithBitmap(TasbeehWidgetClockRenderer.renderDialBitmap(palette))
            );
            views.setIcon(
                R.id.widget_clock_analog,
                "setHourHand",
                Icon.createWithBitmap(TasbeehWidgetClockRenderer.renderHourHandBitmap(palette))
            );
            views.setIcon(
                R.id.widget_clock_analog,
                "setMinuteHand",
                Icon.createWithBitmap(TasbeehWidgetClockRenderer.renderMinuteHandBitmap(palette))
            );
            views.setIcon(
                R.id.widget_clock_analog,
                "setSecondHand",
                Icon.createWithBitmap(TasbeehWidgetClockRenderer.renderSecondHandBitmap(palette))
            );
        } else {
            views.setViewVisibility(R.id.widget_clock_digital_wrap, View.GONE);
            views.setViewVisibility(R.id.widget_clock_analog, View.GONE);
            views.setViewVisibility(R.id.widget_clock_bitmap, View.VISIBLE);
            views.setImageViewBitmap(
                R.id.widget_clock_bitmap,
                TasbeehWidgetClockRenderer.renderCombinedStaticClockBitmap(palette)
            );
        }

        Intent openHomeIntent = new Intent(context, MainActivity.class);
        openHomeIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        openHomeIntent.putExtra("open_route", "#/");
        views.setOnClickPendingIntent(
            R.id.widget_clock_section,
            PendingIntent.getActivity(context, 78806, openHomeIntent, piFlags)
        );
    }

    private static void bindPrayerViews(
        Context context,
        RemoteViews views,
        TasbeehWidgetClockRenderer.ThemePalette palette,
        int piFlags
    ) {
        PrayerTimesHelper.WidgetPrayerSnapshot snap = PrayerTimesHelper.getCurrentSnapshot(context);
        boolean isAr = "ar".equals(TasbeehStore.getWidgetLang(context));
        int prayedCount = PrayerTrackerStore.getTodayCount(context);

        String nextName = isAr ? snap.nextNameAr : snap.nextNameEn;
        String scoreSuffix = isAr
            ? ("  •  " + MushafWidgetStore.toArabicDigits(prayedCount) + "/٥")
            : ("  •  " + prayedCount + "/5");
        SpannableString nextHeader = new SpannableString(nextName + scoreSuffix);
        nextHeader.setSpan(new ForegroundColorSpan(palette.accent), 0, nextName.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        nextHeader.setSpan(new RelativeSizeSpan(0.62f), nextName.length(), nextHeader.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        nextHeader.setSpan(
            new ForegroundColorSpan(prayedCount >= 5 ? palette.accent : palette.inkSecondary),
            nextName.length(),
            nextHeader.length(),
            Spanned.SPAN_EXCLUSIVE_EXCLUSIVE
        );
        views.setTextViewText(R.id.widget_prayer_next_label, nextHeader);
        views.setTextColor(R.id.widget_prayer_countdown, palette.inkPrimary);
        views.setTextColor(R.id.widget_prayer_countdown_fallback, palette.inkPrimary);

        long nowMs = System.currentTimeMillis();
        if (snap.isPostAdhan) {
            long elapsedMs = Math.max(0L, nowMs - snap.nextEpochMillis);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                views.setViewVisibility(R.id.widget_prayer_countdown, View.VISIBLE);
                views.setViewVisibility(R.id.widget_prayer_countdown_fallback, View.GONE);
                views.setChronometerCountDown(R.id.widget_prayer_countdown, false);
                views.setChronometer(
                    R.id.widget_prayer_countdown,
                    SystemClock.elapsedRealtime() - elapsedMs,
                    "+%s",
                    true
                );
            } else {
                views.setViewVisibility(R.id.widget_prayer_countdown, View.GONE);
                views.setViewVisibility(R.id.widget_prayer_countdown_fallback, View.VISIBLE);
                views.setTextViewText(
                    R.id.widget_prayer_countdown_fallback,
                    "+" + PrayerTimesHelper.formatCompactCountdown(elapsedMs).replace("IN ", "")
                );
            }
        } else {
            long remainingMs = Math.max(0L, snap.nextEpochMillis - nowMs);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                views.setViewVisibility(R.id.widget_prayer_countdown, View.VISIBLE);
                views.setViewVisibility(R.id.widget_prayer_countdown_fallback, View.GONE);
                views.setChronometerCountDown(R.id.widget_prayer_countdown, true);
                views.setChronometer(
                    R.id.widget_prayer_countdown,
                    SystemClock.elapsedRealtime() + remainingMs,
                    "-%s",
                    true
                );
            } else {
                views.setViewVisibility(R.id.widget_prayer_countdown, View.GONE);
                views.setViewVisibility(R.id.widget_prayer_countdown_fallback, View.VISIBLE);
                views.setTextViewText(
                    R.id.widget_prayer_countdown_fallback,
                    "-" + PrayerTimesHelper.formatCompactCountdown(remainingMs).replace("IN ", "")
                );
            }
        }

        Intent openPrayerIntent = new Intent(context, MainActivity.class);
        openPrayerIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        openPrayerIntent.putExtra("open_route", "#/prayer");
        PendingIntent openPrayerPi = PendingIntent.getActivity(context, 78805, openPrayerIntent, piFlags);
        views.setOnClickPendingIntent(R.id.widget_prayer_section, openPrayerPi);

        int todayDrawable = palette.isLight ? R.drawable.tasbeeh_cal_cell_today_light : R.drawable.tasbeeh_cal_cell_today;
        for (int i = 0; i < PRAYER_CELL_IDS.length; i++) {
            int cellId = PRAYER_CELL_IDS[i];
            boolean isNext = (i == snap.nextIndex);
            String prayerKey = PrayerTrackerStore.getPrayerKeyForWidgetIndex(i);
            boolean trackable = (prayerKey != null);
            boolean isDone = trackable && PrayerTrackerStore.isPrayedToday(context, prayerKey);

            views.setInt(
                cellId,
                "setBackgroundResource",
                isNext ? todayDrawable : R.drawable.tasbeeh_cal_cell_normal
            );
            String pName = isAr
                ? PrayerTimesHelper.getPrayerNameAr(i, snap.isTodayFriday)
                : PrayerTimesHelper.getPrayerNameEn(i, snap.isTodayFriday);
            String pTime = isAr
                ? snap.times12[i].replace(" AM", "\u202Fص").replace(" PM", "\u202Fم")
                : snap.times12[i].replace(" AM", "\u202FAM").replace(" PM", "\u202FPM");
            views.setTextViewText(
                cellId,
                buildPrayerCellLabel(pName, pTime, isNext, trackable, isDone, isAr, palette)
            );

            if (trackable) {
                Intent togglePrayerIntent = new Intent(context, TasbeehActionReceiver.class);
                togglePrayerIntent.setPackage(context.getPackageName());
                togglePrayerIntent.setAction(ACTION_WIDGET_TOGGLE_PRAYER);
                togglePrayerIntent.setData(android.net.Uri.parse("deen-prayer-toggle://slot/" + i));
                togglePrayerIntent.putExtra(EXTRA_PRAYER_NAME, prayerKey);
                views.setOnClickPendingIntent(
                    cellId,
                    PendingIntent.getBroadcast(context, 78870 + i, togglePrayerIntent, piFlags)
                );
            } else {
                views.setOnClickPendingIntent(cellId, openPrayerPi);
            }
        }

        scheduleNextPrayerWidgetRefresh(context, snap.nextRefreshEpochMillis + 1500L);
    }

    private static CharSequence buildPrayerCellLabel(
        String name,
        String time12,
        boolean isNext,
        boolean trackable,
        boolean isDone,
        boolean isAr,
        TasbeehWidgetClockRenderer.ThemePalette palette
    ) {
        String indicator = !trackable ? " " : (isDone ? "✓" : "○");
        String combined = name + "\n" + time12 + "\n" + indicator;
        SpannableString ss = new SpannableString(combined);
        int split1 = name.length();
        int split2 = split1 + 1 + time12.length();
        int topColor = isNext
            ? (palette.isLight ? palette.inkPrimary : Color.WHITE)
            : (isDone ? palette.accent : palette.inkSecondary);
        int timeColor = isNext
            ? (palette.isLight ? palette.accent : Color.WHITE)
            : palette.inkPrimary;
        int indColor = isDone
            ? palette.accent
            : (palette.isLight ? Color.argb(120, 90, 75, 55) : Color.argb(115, 226, 201, 146));

        float nameSize = isAr ? 0.96f : (name.length() >= 7 ? 0.80f : 0.86f);
        float timeSize = isAr ? 1.02f : 0.94f;
        float indSize = isDone ? 1.04f : 0.92f;

        ss.setSpan(new RelativeSizeSpan(nameSize), 0, split1, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        ss.setSpan(new StyleSpan(Typeface.BOLD), 0, split1, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        ss.setSpan(new ForegroundColorSpan(topColor), 0, split1, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);

        ss.setSpan(new RelativeSizeSpan(timeSize), split1 + 1, split2, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        ss.setSpan(new StyleSpan(Typeface.BOLD), split1 + 1, split2, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        ss.setSpan(new ForegroundColorSpan(timeColor), split1 + 1, split2, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);

        ss.setSpan(new RelativeSizeSpan(indSize), split2 + 1, combined.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        ss.setSpan(new StyleSpan(Typeface.BOLD), split2 + 1, combined.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        ss.setSpan(new ForegroundColorSpan(indColor), split2 + 1, combined.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return ss;
    }

    private static void scheduleNextPrayerWidgetRefresh(Context context, long triggerAtMillis) {
        if (context == null || triggerAtMillis <= System.currentTimeMillis() + 1000L) return;
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent tickIntent = new Intent(context, TasbeehActionReceiver.class);
            tickIntent.setPackage(context.getPackageName());
            tickIntent.setAction(ACTION_WIDGET_PRAYER_TICK);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getBroadcast(context, REQ_PRAYER_TICK, tickIntent, piFlags);
            try {
                AlarmManagerCompat.setExactAndAllowWhileIdle(am, AlarmManager.RTC, triggerAtMillis, pi);
            } catch (SecurityException ignored) {
                AlarmManagerCompat.setAndAllowWhileIdle(am, AlarmManager.RTC, triggerAtMillis, pi);
            }
        } catch (Exception e) {
            Log.e("TasbeehWidget", "updateAllWidgets failed", e);
        }
    }

    public static void scheduleAutoReturnHome(Context context) {
        if (context == null) return;
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent intent = new Intent(context, TasbeehActionReceiver.class);
            intent.setPackage(context.getPackageName());
            intent.setAction(ACTION_WIDGET_AUTO_HOME);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getBroadcast(context, REQ_AUTO_HOME, intent, piFlags);
            long triggerAt = System.currentTimeMillis() + AUTO_HOME_DELAY_MS;
            AlarmManagerCompat.setAndAllowWhileIdle(am, AlarmManager.RTC, triggerAt, pi);
        } catch (Exception ignored) {
        }
    }

    public static void cancelAutoReturnHome(Context context) {
        if (context == null) return;
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent intent = new Intent(context, TasbeehActionReceiver.class);
            intent.setPackage(context.getPackageName());
            intent.setAction(ACTION_WIDGET_AUTO_HOME);
            int piFlags = PendingIntent.FLAG_NO_CREATE
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getBroadcast(context, REQ_AUTO_HOME, intent, piFlags);
            if (pi != null) {
                am.cancel(pi);
                pi.cancel();
            }
        } catch (Exception ignored) {
        }
    }

    private static void cancelPrayerWidgetRefresh(Context context) {
        if (context == null) return;
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent tickIntent = new Intent(context, TasbeehActionReceiver.class);
            tickIntent.setPackage(context.getPackageName());
            tickIntent.setAction(ACTION_WIDGET_PRAYER_TICK);
            int piFlags = PendingIntent.FLAG_NO_CREATE
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getBroadcast(context, REQ_PRAYER_TICK, tickIntent, piFlags);
            if (pi != null) {
                am.cancel(pi);
                pi.cancel();
            }
        } catch (Exception e) {
            Log.e("TasbeehWidget", "updateAllWidgets failed", e);
        }
    }

    private static void bindCalendarViews(
        Context context,
        RemoteViews views,
        JSONObject history,
        String todayKey,
        TasbeehWidgetClockRenderer.ThemePalette palette,
        int piFlags
    ) {
        views.setTextColor(R.id.widget_cal_prev_month, palette.accent);
        views.setTextColor(R.id.widget_cal_next_month, palette.accent);
        views.setTextColor(R.id.widget_cal_month_title, palette.inkPrimary);
        int year = TasbeehStore.getWidgetCalYear(context);
        int month = TasbeehStore.getWidgetCalMonth(context);
        String selectedDateKey = TasbeehStore.getWidgetSelectedDate(context);

        Intent prevMonthIntent = new Intent(context, TasbeehActionReceiver.class);
        prevMonthIntent.setPackage(context.getPackageName());
        prevMonthIntent.setAction(ACTION_WIDGET_PREV_MONTH);
        views.setOnClickPendingIntent(
            R.id.widget_cal_prev_month,
            PendingIntent.getBroadcast(context, 78810, prevMonthIntent, piFlags)
        );

        Intent nextMonthIntent = new Intent(context, TasbeehActionReceiver.class);
        nextMonthIntent.setPackage(context.getPackageName());
        nextMonthIntent.setAction(ACTION_WIDGET_NEXT_MONTH);
        views.setOnClickPendingIntent(
            R.id.widget_cal_next_month,
            PendingIntent.getBroadcast(context, 78811, nextMonthIntent, piFlags)
        );

        Intent todayIntent = new Intent(context, TasbeehActionReceiver.class);
        todayIntent.setPackage(context.getPackageName());
        todayIntent.setAction(ACTION_WIDGET_TODAY);
        PendingIntent todayPi = PendingIntent.getBroadcast(context, 78812, todayIntent, piFlags);
        views.setOnClickPendingIntent(R.id.widget_cal_month_title, todayPi);

        Calendar cal = Calendar.getInstance();
        cal.set(year, month, 1);
        // Standard English Sunday-first column index: Sun(1)-1=0 .. Sat(7)-1=6
        int firstCol = cal.get(Calendar.DAY_OF_WEEK) - 1;
        int daysInMonth = cal.getActualMaximum(Calendar.DAY_OF_MONTH);
        boolean needsSixthRow = (firstCol + daysInMonth) > 35;
        views.setViewVisibility(R.id.widget_cal_row_5, needsSixthRow ? View.VISIBLE : View.GONE);

        int monthTotal = 0;

        for (int i = 0; i < CELL_IDS.length; i++) {
            int cellId = CELL_IDS[i];
            int dayNum = i - firstCol + 1;
            if (dayNum < 1 || dayNum > daysInMonth) {
                views.setViewVisibility(cellId, View.INVISIBLE);
                views.setTextViewText(cellId, "");
                continue;
            }
            views.setViewVisibility(cellId, View.VISIBLE);

            String dateKey = String.format(Locale.US, "%04d-%02d-%02d", year, month + 1, dayNum);
            int dayTotal = TasbeehStore.getDayTotalFromHistory(history, dateKey);
            monthTotal += dayTotal;
            boolean isToday = dateKey.equals(todayKey);
            boolean isSelected = dateKey.equals(selectedDateKey);

            if (isToday) {
                views.setInt(cellId, "setBackgroundResource", palette.isLight ? R.drawable.tasbeeh_cal_cell_today_light : R.drawable.tasbeeh_cal_cell_today);
                views.setTextColor(cellId, palette.isLight ? palette.inkPrimary : Color.parseColor("#FFFFFF"));
            } else if (isSelected) {
                views.setInt(cellId, "setBackgroundResource", R.drawable.tasbeeh_cal_cell_selected);
                views.setTextColor(cellId, palette.accent);
            } else if (dayTotal > 0) {
                views.setInt(cellId, "setBackgroundResource", R.drawable.tasbeeh_cal_cell_data);
                views.setTextColor(cellId, palette.inkPrimary);
            } else {
                views.setInt(cellId, "setBackgroundResource", R.drawable.tasbeeh_cal_cell_normal);
                views.setTextColor(cellId, palette.inkSecondary);
            }

            CharSequence cellLabel = buildCellLabel(dayNum, dayTotal, isSelected || isToday, palette);
            views.setTextViewText(cellId, cellLabel);

            Intent dayIntent = new Intent(context, TasbeehActionReceiver.class);
            dayIntent.setPackage(context.getPackageName());
            dayIntent.setAction(ACTION_WIDGET_SELECT_DAY);
            dayIntent.setData(android.net.Uri.parse("deen-cal-day://" + dateKey));
            dayIntent.putExtra(EXTRA_DATE_KEY, dateKey);
            PendingIntent dayPi = PendingIntent.getBroadcast(context, 79000 + i, dayIntent, piFlags);
            views.setOnClickPendingIntent(cellId, dayPi);
        }

        boolean isAr = "ar".equals(TasbeehStore.getWidgetLang(context));
        for (int d = 0; d < DOW_IDS.length; d++) {
            views.setTextViewText(DOW_IDS[d], isAr ? AR_DOW[d] : EN_DOW[d]);
        }
        String monthHeader = (isAr ? AR_MONTHS[month] : EN_MONTHS[month]) + " " + year;
        views.setTextViewText(R.id.widget_cal_month_title, monthHeader);
    }

    private static CharSequence buildCellLabel(
        int dayNum,
        int dayTotal,
        boolean isSelected,
        TasbeehWidgetClockRenderer.ThemePalette palette
    ) {
        String dayStr = String.valueOf(dayNum);
        if (dayTotal <= 0) {
            SpannableString ss = new SpannableString(dayStr);
            if (isSelected) {
                ss.setSpan(new StyleSpan(Typeface.BOLD), 0, dayStr.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
            return ss;
        }
        String countStr = formatCompact(dayTotal);
        String combined = dayStr + "\n" + countStr;
        SpannableString ss = new SpannableString(combined);
        int split = dayStr.length();
        boolean isLight = palette != null && palette.isLight;
        int countColor = isLight ? Color.parseColor("#8C5D00") : Color.parseColor("#E2C992");
        ss.setSpan(new StyleSpan(Typeface.BOLD), 0, split, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        ss.setSpan(new RelativeSizeSpan(0.76f), split + 1, combined.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        ss.setSpan(new StyleSpan(Typeface.BOLD), split + 1, combined.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        ss.setSpan(
            new ForegroundColorSpan(countColor),
            split + 1,
            combined.length(),
            Spanned.SPAN_EXCLUSIVE_EXCLUSIVE
        );
        return ss;
    }

    private static String formatCompact(int n) {
        if (n >= 1000) {
            return String.format(Locale.US, "%.1fk", n / 1000f);
        }
        return String.valueOf(n);
    }

    private static String formatMonthDay(String dateKey) {
        if (dateKey == null || !dateKey.contains("-")) return "";
        try {
            String[] parts = dateKey.split("-");
            int m = Integer.parseInt(parts[1]) - 1;
            int d = Integer.parseInt(parts[2]);
            String monthName = (m >= 0 && m < EN_MONTHS_SHORT.length) ? EN_MONTHS_SHORT[m] : String.valueOf(m + 1);
            return monthName + " " + d;
        } catch (Exception e) {
            return "";
        }
    }

    private static String formatLocalizedDate(String dateKey, boolean isAr) {
        if (dateKey == null || !dateKey.contains("-")) return "";
        try {
            String[] parts = dateKey.split("-");
            int y = Integer.parseInt(parts[0]);
            int m = Integer.parseInt(parts[1]) - 1;
            int d = Integer.parseInt(parts[2]);
            if (isAr) {
                String monthName = (m >= 0 && m < AR_MONTHS.length) ? AR_MONTHS[m] : String.valueOf(m + 1);
                return d + " " + monthName + " " + y;
            }
            String monthName = (m >= 0 && m < EN_MONTHS_SHORT.length) ? EN_MONTHS_SHORT[m] : String.valueOf(m + 1);
            return monthName + " " + d + ", " + y;
        } catch (Exception e) {
            return dateKey;
        }
    }
}

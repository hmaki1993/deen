package com.deen.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.RelativeSizeSpan;
import android.text.style.StyleSpan;
import android.view.View;
import android.widget.RemoteViews;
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
    private static final String EXTRA_DATE_KEY = "date_key";

    private static final int[] CELL_IDS = new int[] {
        R.id.cal_cell_0, R.id.cal_cell_1, R.id.cal_cell_2, R.id.cal_cell_3, R.id.cal_cell_4, R.id.cal_cell_5, R.id.cal_cell_6,
        R.id.cal_cell_7, R.id.cal_cell_8, R.id.cal_cell_9, R.id.cal_cell_10, R.id.cal_cell_11, R.id.cal_cell_12, R.id.cal_cell_13,
        R.id.cal_cell_14, R.id.cal_cell_15, R.id.cal_cell_16, R.id.cal_cell_17, R.id.cal_cell_18, R.id.cal_cell_19, R.id.cal_cell_20,
        R.id.cal_cell_21, R.id.cal_cell_22, R.id.cal_cell_23, R.id.cal_cell_24, R.id.cal_cell_25, R.id.cal_cell_26, R.id.cal_cell_27,
        R.id.cal_cell_28, R.id.cal_cell_29, R.id.cal_cell_30, R.id.cal_cell_31, R.id.cal_cell_32, R.id.cal_cell_33, R.id.cal_cell_34,
        R.id.cal_cell_35, R.id.cal_cell_36, R.id.cal_cell_37, R.id.cal_cell_38, R.id.cal_cell_39, R.id.cal_cell_40, R.id.cal_cell_41
    };

    private static final String[] EN_MONTHS = new String[] {
        "JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE",
        "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"
    };

    private static final String[] EN_MONTHS_SHORT = new String[] {
        "JAN", "FEB", "MAR", "APR", "MAY", "JUN",
        "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"
    };

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (context == null || appWidgetManager == null || appWidgetIds == null) return;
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
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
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
        } catch (Exception ignored) {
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

        boolean showCalendar = true;
        try {
            Bundle opts = manager.getAppWidgetOptions(appWidgetId);
            if (opts != null) {
                int minH = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 240);
                int maxH = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 240);
                int effectiveH = Math.max(minH, maxH);
                if (effectiveH > 0 && effectiveH < 135) {
                    showCalendar = false;
                }
            }
        } catch (Exception ignored) {
        }
        views.setViewVisibility(R.id.widget_calendar_section, showCalendar ? View.VISIBLE : View.GONE);

        views.setInt(
            R.id.widget_root,
            "setBackgroundResource",
            active ? R.drawable.tasbeeh_widget_bg_active : R.drawable.tasbeeh_widget_bg_idle
        );

        views.setInt(
            R.id.widget_toggle_btn,
            "setBackgroundResource",
            active ? R.drawable.tasbeeh_widget_btn_stop : R.drawable.tasbeeh_widget_btn_start
        );
        views.setTextViewText(R.id.widget_toggle_btn, active ? "■ STOP" : "▶ START");
        views.setTextColor(
            R.id.widget_toggle_btn,
            active ? Color.parseColor("#FF7A73") : Color.parseColor("#F2D272")
        );

        views.setTextViewText(R.id.widget_dhikr_name, selected.labelEn);

        String countFmt = String.format(Locale.US, "%,d", count);
        String totalFmt = String.format(Locale.US, "%,d", total);
        String statusText = active
            ? ("● ACTIVE  ·  " + countFmt + "  ·  TOTAL " + totalFmt)
            : ("TODAY " + countFmt + "  ·  TOTAL " + totalFmt);
        views.setTextViewText(R.id.widget_status_count, statusText);
        views.setTextColor(
            R.id.widget_status_count,
            active ? Color.parseColor("#F2D272") : Color.parseColor("#D0D0E0")
        );

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);

        Intent toggleIntent = new Intent(context, TasbeehWidgetProvider.class);
        toggleIntent.setAction(ACTION_WIDGET_TOGGLE);
        views.setOnClickPendingIntent(
            R.id.widget_toggle_btn,
            PendingIntent.getBroadcast(context, 78801, toggleIntent, piFlags)
        );

        Intent prevIntent = new Intent(context, TasbeehWidgetProvider.class);
        prevIntent.setAction(ACTION_WIDGET_PREV_DHIKR);
        views.setOnClickPendingIntent(
            R.id.widget_prev_btn,
            PendingIntent.getBroadcast(context, 78802, prevIntent, piFlags)
        );

        Intent nextIntent = new Intent(context, TasbeehWidgetProvider.class);
        nextIntent.setAction(ACTION_WIDGET_NEXT_DHIKR);
        PendingIntent nextPi = PendingIntent.getBroadcast(context, 78803, nextIntent, piFlags);
        views.setOnClickPendingIntent(R.id.widget_next_btn, nextPi);
        views.setOnClickPendingIntent(R.id.widget_dhikr_name, nextPi);

        Intent openAppIntent = new Intent(context, MainActivity.class);
        openAppIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        openAppIntent.putExtra("open_route", "#/tasbeeh");
        views.setOnClickPendingIntent(
            R.id.widget_calendar_btn,
            PendingIntent.getActivity(context, 78804, openAppIntent, piFlags)
        );

        if (showCalendar) {
            bindCalendarViews(context, views, history, todayKey, piFlags);
        }

        manager.updateAppWidget(appWidgetId, views);
    }

    private static void bindCalendarViews(
        Context context,
        RemoteViews views,
        JSONObject history,
        String todayKey,
        int piFlags
    ) {
        int year = TasbeehStore.getWidgetCalYear(context);
        int month = TasbeehStore.getWidgetCalMonth(context);
        String selectedDateKey = TasbeehStore.getWidgetSelectedDate(context);

        Intent prevMonthIntent = new Intent(context, TasbeehWidgetProvider.class);
        prevMonthIntent.setAction(ACTION_WIDGET_PREV_MONTH);
        views.setOnClickPendingIntent(
            R.id.widget_cal_prev_month,
            PendingIntent.getBroadcast(context, 78810, prevMonthIntent, piFlags)
        );

        Intent nextMonthIntent = new Intent(context, TasbeehWidgetProvider.class);
        nextMonthIntent.setAction(ACTION_WIDGET_NEXT_MONTH);
        views.setOnClickPendingIntent(
            R.id.widget_cal_next_month,
            PendingIntent.getBroadcast(context, 78811, nextMonthIntent, piFlags)
        );

        Intent todayIntent = new Intent(context, TasbeehWidgetProvider.class);
        todayIntent.setAction(ACTION_WIDGET_TODAY);
        PendingIntent todayPi = PendingIntent.getBroadcast(context, 78812, todayIntent, piFlags);
        views.setOnClickPendingIntent(R.id.widget_cal_today_btn, todayPi);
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

            if (isSelected) {
                views.setInt(cellId, "setBackgroundResource", R.drawable.tasbeeh_cal_cell_selected);
                views.setTextColor(cellId, Color.parseColor("#FFE082"));
            } else if (isToday) {
                views.setInt(cellId, "setBackgroundResource", R.drawable.tasbeeh_cal_cell_today);
                views.setTextColor(cellId, Color.parseColor("#FFFFFF"));
            } else if (dayTotal > 0) {
                views.setInt(cellId, "setBackgroundResource", R.drawable.tasbeeh_cal_cell_data);
                views.setTextColor(cellId, Color.parseColor("#FFFFFF"));
            } else {
                views.setInt(cellId, "setBackgroundResource", R.drawable.tasbeeh_cal_cell_normal);
                views.setTextColor(cellId, Color.parseColor("#D8D8E6"));
            }

            CharSequence cellLabel = buildCellLabel(dayNum, dayTotal, isSelected);
            views.setTextViewText(cellId, cellLabel);

            Intent dayIntent = new Intent(context, TasbeehWidgetProvider.class);
            dayIntent.setAction(ACTION_WIDGET_SELECT_DAY);
            dayIntent.putExtra(EXTRA_DATE_KEY, dateKey);
            PendingIntent dayPi = PendingIntent.getBroadcast(context, 79000 + i, dayIntent, piFlags);
            views.setOnClickPendingIntent(cellId, dayPi);
        }

        String monthHeader = EN_MONTHS[month] + " " + year
            + (monthTotal > 0 ? ("  ·  " + formatCompact(monthTotal)) : "");
        views.setTextViewText(R.id.widget_cal_month_title, monthHeader);

        int selectedDayTotal = TasbeehStore.getDayTotalFromHistory(history, selectedDateKey);
        views.setTextViewText(R.id.widget_cal_detail_date, formatShortEnglishDate(selectedDateKey));
        views.setTextViewText(
            R.id.widget_cal_detail_total,
            "TOTAL: " + String.format(Locale.US, "%,d", selectedDayTotal)
        );

        String breakdown = TasbeehStore.getDayBreakdownSummaryEnFromHistory(context, history, selectedDateKey);
        views.setTextViewText(
            R.id.widget_cal_detail_body,
            breakdown.isEmpty() ? "No dhikr logged on this day" : breakdown
        );
    }

    private static CharSequence buildCellLabel(int dayNum, int dayTotal, boolean isSelected) {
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
        ss.setSpan(new StyleSpan(Typeface.BOLD), 0, split, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        ss.setSpan(new RelativeSizeSpan(0.74f), split + 1, combined.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        ss.setSpan(
            new ForegroundColorSpan(Color.parseColor("#F2D272")),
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

    private static String formatShortEnglishDate(String dateKey) {
        if (dateKey == null || !dateKey.contains("-")) return "";
        try {
            String[] parts = dateKey.split("-");
            int y = Integer.parseInt(parts[0]);
            int m = Integer.parseInt(parts[1]) - 1;
            int d = Integer.parseInt(parts[2]);
            String monthName = (m >= 0 && m < EN_MONTHS_SHORT.length) ? EN_MONTHS_SHORT[m] : String.valueOf(m + 1);
            return monthName + " " + d + ", " + y;
        } catch (Exception e) {
            return dateKey;
        }
    }
}

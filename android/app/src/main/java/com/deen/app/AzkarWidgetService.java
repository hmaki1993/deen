package com.deen.app;

import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import java.util.ArrayList;
import java.util.List;

/**
 * Scrollable Home Screen ListView service for in-widget Azkar reading & 1-tap counting.
 * Uses native vector TextView + @font/amiri_bold for razor-sharp, eye-friendly Arabic rendering.
 */
public class AzkarWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new AzkarRemoteViewsFactory(getApplicationContext());
    }

    private static final class AzkarRemoteViewsFactory implements RemoteViewsFactory {
        private final Context context;
        private List<AzkarWidgetStore.ZikrItem> items = new ArrayList<>();
        private String categoryId = "morning";
        private TasbeehWidgetClockRenderer.ThemePalette palette;

        AzkarRemoteViewsFactory(Context context) {
            this.context = context;
        }

        @Override
        public void onCreate() {
            reload();
        }

        @Override
        public void onDataSetChanged() {
            reload();
        }

        private void reload() {
            String clockStyle = TasbeehStore.getWidgetClockStyle(context);
            palette = TasbeehWidgetClockRenderer.getPalette(clockStyle);
            categoryId = AzkarWidgetStore.getActiveCategory(context);
            items = AzkarWidgetStore.getItemsForCategory(context, categoryId);
        }

        @Override
        public void onDestroy() {
            items.clear();
        }

        @Override
        public int getCount() {
            return items.size();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= items.size()) return null;
            AzkarWidgetStore.ZikrItem item = items.get(position);
            int curCount = AzkarWidgetStore.getZikrCount(context, categoryId, item.index);
            boolean completed = curCount >= item.maxCount;

            int inkPrimary = palette != null ? palette.inkPrimary : 0xFFF3F2EE;
            int inkSecondary = palette != null ? palette.inkSecondary : 0xFFB8B8C4;
            int accent = palette != null ? palette.accent : 0xFFE2C992;

            boolean isLight = palette != null && palette.isLight;
            int cardRes = isLight
                ? (completed ? R.drawable.tasbeeh_widget_azkar_card_done_light : R.drawable.tasbeeh_widget_azkar_card_light)
                : (completed ? R.drawable.tasbeeh_widget_azkar_card_done : R.drawable.tasbeeh_widget_azkar_card);
            RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_azkar_item);
            rv.setInt(R.id.widget_azkar_card_box, "setBackgroundResource", cardRes);

            boolean isAr = "ar".equals(TasbeehStore.getWidgetLang(context));
            String bodyText = (!isAr && item.textEn != null && !item.textEn.isEmpty())
                ? (item.textAr + "\n\n" + item.textEn)
                : item.textAr;
            rv.setTextViewText(R.id.widget_azkar_item_text, bodyText);
            rv.setTextColor(R.id.widget_azkar_item_text, completed ? inkSecondary : inkPrimary);

            String refText = isAr ? item.referenceAr : (item.referenceEn != null && !item.referenceEn.isEmpty() ? item.referenceEn : item.referenceAr);
            if (refText != null && !refText.isEmpty()) {
                rv.setViewVisibility(R.id.widget_azkar_item_ref, View.VISIBLE);
                rv.setTextViewText(R.id.widget_azkar_item_ref, refText);
                rv.setTextColor(R.id.widget_azkar_item_ref, inkSecondary);
            } else {
                rv.setViewVisibility(R.id.widget_azkar_item_ref, View.GONE);
            }

            String label = completed
                ? (isAr ? "✓  تم" : "✓  Done")
                : (isAr
                    ? (MushafWidgetStore.toArabicDigits(curCount) + " / " + MushafWidgetStore.toArabicDigits(item.maxCount))
                    : (curCount + " / " + item.maxCount));
            rv.setTextViewText(R.id.widget_azkar_item_pill, label);
            rv.setTextColor(R.id.widget_azkar_item_pill, completed ? inkSecondary : accent);

            Intent fillIn = new Intent();
            fillIn.putExtra(TasbeehWidgetProvider.EXTRA_AZKAR_INDEX, item.index);
            rv.setOnClickFillInIntent(R.id.widget_azkar_item_root, fillIn);
            return rv;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            return (categoryId != null ? categoryId.hashCode() * 100L : 0L) + position;
        }

        @Override
        public boolean hasStableIds() {
            return true;
        }
    }
}

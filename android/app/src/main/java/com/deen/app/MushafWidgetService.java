package com.deen.app;

import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import java.util.ArrayList;
import java.util.List;

/**
 * Scrollable Home Screen ListView service for in-widget Mushaf Page reading
 * (840px crisp AmiriQuran calligraphy + exact 8-pointed golden rosette medallions,
 * sliced cleanly every 2 visual lines for ZERO blur and ZERO clipping)
 * AND Bookmarks / Last Read selector.
 */
public class MushafWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new MushafRemoteViewsFactory(getApplicationContext());
    }

    private static final class MushafRemoteViewsFactory implements RemoteViewsFactory {
        private final Context context;
        private List<Bitmap> mushafSlices = new ArrayList<>();
        private List<MushafWidgetStore.BookmarkEntry> bookmarks = new ArrayList<>();
        private boolean showingBookmarks = false;
        private TasbeehWidgetClockRenderer.ThemePalette palette;

        MushafRemoteViewsFactory(Context context) {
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

        private void recycleSlices(List<Bitmap> oldSlices) {
            if (oldSlices == null) return;
            for (Bitmap b : oldSlices) {
                if (b != null && !b.isRecycled()) {
                    try { b.recycle(); } catch (Exception ignored) {}
                }
            }
            oldSlices.clear();
        }

        private void reload() {
            String clockStyle = TasbeehStore.getWidgetClockStyle(context);
            palette = TasbeehWidgetClockRenderer.getPalette(clockStyle);
            showingBookmarks = MushafWidgetStore.isShowingBookmarks(context);
            List<Bitmap> oldSlices = mushafSlices;
            mushafSlices = new ArrayList<>();
            if (showingBookmarks) {
                bookmarks = MushafWidgetStore.getBookmarkEntries(context);
            } else {
                bookmarks = new ArrayList<>();
                MushafWidgetStore.PageState st = MushafWidgetStore.getPageState(context);
                List<MushafWidgetStore.MushafBlock> blocks = MushafWidgetStore.loadBlocksForPage(context, st.pageNum);
                if (blocks.isEmpty()) {
                    MushafWidgetStore.ensurePageFetchedAsync(context, st.pageNum, () ->
                        TasbeehWidgetProvider.updateAllWidgets(context)
                    );
                } else {
                    for (MushafWidgetStore.MushafBlock block : blocks) {
                        mushafSlices.addAll(DeenWidgetRenderer.renderMushafBlockSlices(context, block, palette));
                    }
                }
            }
            recycleSlices(oldSlices);
        }

        @Override
        public void onDestroy() {
            recycleSlices(mushafSlices);
            bookmarks.clear();
        }

        @Override
        public int getCount() {
            return showingBookmarks ? bookmarks.size() : mushafSlices.size();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            int inkPrimary = palette != null ? palette.inkPrimary : 0xFFF3F2EE;
            int inkSecondary = palette != null ? palette.inkSecondary : 0xFFB8B8C4;
            int accent = palette != null ? palette.accent : 0xFFE2C992;

            RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_mushaf_item);
            rv.setViewVisibility(R.id.widget_mushaf_slice_img, View.GONE);
            rv.setViewVisibility(R.id.widget_mushaf_bookmark_box, View.GONE);

            if (showingBookmarks) {
                if (position < 0 || position >= bookmarks.size()) return null;
                MushafWidgetStore.BookmarkEntry bm = bookmarks.get(position);
                rv.setViewVisibility(R.id.widget_mushaf_bookmark_box, View.VISIBLE);
                boolean isLight = palette != null && palette.isLight;
                rv.setInt(
                    R.id.widget_mushaf_bookmark_box,
                    "setBackgroundResource",
                    isLight ? R.drawable.tasbeeh_widget_azkar_card_light : R.drawable.tasbeeh_widget_azkar_card
                );
                boolean isAr = "ar".equals(TasbeehStore.getWidgetLang(context));
                String prefix = bm.isLastRead
                    ? (isAr ? "آخر قراءة  •  " : "Last Read  •  ")
                    : "★  ";
                rv.setTextViewText(R.id.widget_mushaf_bm_title, prefix + bm.surahName);
                rv.setTextColor(R.id.widget_mushaf_bm_title, bm.isLastRead ? accent : inkPrimary);

                String sub = isAr
                    ? ("آية " + MushafWidgetStore.toArabicDigits(bm.ayahNum)
                        + "  •  صفحة " + MushafWidgetStore.toArabicDigits(bm.pageNum))
                    : ("Ayah " + bm.ayahNum + "  •  Page " + bm.pageNum);
                rv.setTextViewText(R.id.widget_mushaf_bm_sub, sub);
                rv.setTextColor(R.id.widget_mushaf_bm_sub, inkSecondary);

                rv.setTextViewText(
                    R.id.widget_mushaf_bm_page,
                    isAr ? ("ص " + MushafWidgetStore.toArabicDigits(bm.pageNum)) : ("P. " + bm.pageNum)
                );
                rv.setTextColor(R.id.widget_mushaf_bm_page, accent);

                Intent fillIn = new Intent();
                fillIn.putExtra(TasbeehWidgetProvider.EXTRA_JUMP_PAGE, bm.pageNum);
                rv.setOnClickFillInIntent(R.id.widget_bitmap_item_root, fillIn);
                return rv;
            }

            if (position < 0 || position >= mushafSlices.size()) return null;
            rv.setViewVisibility(R.id.widget_mushaf_slice_img, View.VISIBLE);
            rv.setImageViewBitmap(R.id.widget_mushaf_slice_img, mushafSlices.get(position));

            Intent fillIn = new Intent();
            fillIn.putExtra(TasbeehWidgetProvider.EXTRA_JUMP_PAGE, -1);
            rv.setOnClickFillInIntent(R.id.widget_bitmap_item_root, fillIn);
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
            return (showingBookmarks ? 10000L : 0L) + position;
        }

        @Override
        public boolean hasStableIds() {
            return true;
        }
    }
}

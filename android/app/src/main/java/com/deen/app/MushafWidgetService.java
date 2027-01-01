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
        private static final class Snapshot {
            final List<Bitmap> mushafSlices;
            final List<MushafWidgetStore.BookmarkEntry> bookmarks;
            final boolean showingBookmarks;
            final TasbeehWidgetClockRenderer.ThemePalette palette;

            Snapshot(
                List<Bitmap> mushafSlices,
                List<MushafWidgetStore.BookmarkEntry> bookmarks,
                boolean showingBookmarks,
                TasbeehWidgetClockRenderer.ThemePalette palette
            ) {
                this.mushafSlices = mushafSlices;
                this.bookmarks = bookmarks;
                this.showingBookmarks = showingBookmarks;
                this.palette = palette;
            }
        }

        private final Context context;
        private volatile Snapshot snap = new Snapshot(new ArrayList<>(), new ArrayList<>(), false, null);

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

        private void recycleSlices(List<Bitmap> slices) {
            if (slices == null) return;
            for (Bitmap b : slices) {
                if (b != null && !b.isRecycled()) {
                    try { b.recycle(); } catch (Exception ignored) {}
                }
            }
        }

        private void reload() {
            String clockStyle = TasbeehStore.getWidgetClockStyle(context);
            TasbeehWidgetClockRenderer.ThemePalette palette = TasbeehWidgetClockRenderer.getPalette(clockStyle);
            boolean showingBookmarks = MushafWidgetStore.isShowingBookmarks(context);
            List<Bitmap> nextSlices = new ArrayList<>();
            List<MushafWidgetStore.BookmarkEntry> nextBookmarks;
            if (showingBookmarks) {
                nextBookmarks = MushafWidgetStore.getBookmarkEntries(context);
            } else {
                nextBookmarks = new ArrayList<>();
                MushafWidgetStore.PageState st = MushafWidgetStore.getPageState(context);
                List<MushafWidgetStore.MushafBlock> blocks = MushafWidgetStore.loadBlocksForPage(context, st.pageNum);
                if (blocks.isEmpty()) {
                    MushafWidgetStore.ensurePageFetchedAsync(context, st.pageNum, () ->
                        TasbeehWidgetProvider.updateAllWidgets(context)
                    );
                } else {
                    for (MushafWidgetStore.MushafBlock block : blocks) {
                        nextSlices.addAll(DeenWidgetRenderer.renderMushafBlockSlices(context, block, palette));
                    }
                }
            }
            snap = new Snapshot(nextSlices, nextBookmarks, showingBookmarks, palette);
        }

        @Override
        public void onDestroy() {
            Snapshot cur = snap;
            snap = new Snapshot(new ArrayList<>(), new ArrayList<>(), false, null);
            recycleSlices(cur.mushafSlices);
        }

        @Override
        public int getCount() {
            Snapshot cur = snap;
            return cur.showingBookmarks ? cur.bookmarks.size() : cur.mushafSlices.size();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            Snapshot cur = snap;
            int inkPrimary = cur.palette != null ? cur.palette.inkPrimary : 0xFFF3F2EE;
            int inkSecondary = cur.palette != null ? cur.palette.inkSecondary : 0xFFB8B8C4;
            int accent = cur.palette != null ? cur.palette.accent : 0xFFE2C992;

            RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_mushaf_item);
            rv.setViewVisibility(R.id.widget_mushaf_slice_img, View.GONE);
            rv.setViewVisibility(R.id.widget_mushaf_bookmark_box, View.GONE);

            if (cur.showingBookmarks) {
                if (position < 0 || position >= cur.bookmarks.size()) return null;
                MushafWidgetStore.BookmarkEntry bm = cur.bookmarks.get(position);
                rv.setViewVisibility(R.id.widget_mushaf_bookmark_box, View.VISIBLE);
                boolean isLight = cur.palette != null && cur.palette.isLight;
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

            if (position < 0 || position >= cur.mushafSlices.size()) return null;
            Bitmap bmp = cur.mushafSlices.get(position);
            if (bmp == null || bmp.isRecycled()) return null;
            rv.setViewVisibility(R.id.widget_mushaf_slice_img, View.VISIBLE);
            rv.setImageViewBitmap(R.id.widget_mushaf_slice_img, bmp);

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
            return (snap.showingBookmarks ? 10000L : 0L) + position;
        }

        @Override
        public boolean hasStableIds() {
            return true;
        }
    }
}

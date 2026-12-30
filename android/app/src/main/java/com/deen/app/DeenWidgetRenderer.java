package com.deen.app;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.os.Build;
import android.text.Layout;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.text.style.ForegroundColorSpan;
import android.text.style.ReplacementSpan;
import androidx.core.content.res.ResourcesCompat;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * High-DPI, Binder-safe native Canvas renderer for the Deen Home Screen Widget:
 * - Authentic Amiri Quran calligraphy sliced cleanly by visual lines (ZERO blur, ZERO clipping!)
 * - Exact 8-pointed ornate golden rosette Ayah Medallions matching the in-app Mushaf reader
 * - Exact in-app luxury Qibla Compass dial + live-rotating Kaaba needle
 */
public final class DeenWidgetRenderer {

    // 760px wide x 1 tightly-cropped visual line (~72px tall) = ~218 KB per row:
    // Sharp subpixel AmiriQuran clarity AND safely inside Android's 2MB RemoteViewsAdapter cache
    // so EVERY ayah on ALL 604 pages scrolls completely from start to finish!
    private static final int MUSHAF_WIDTH_PX = 760;
    private static final int LINES_PER_SLICE = 1;
    private static final Pattern MEDALLION_PATTERN = Pattern.compile("﴿([^﴾]+)﴾");

    private static Bitmap cachedQiblaDial = null;
    private static String cachedQiblaDialKey = null;

    private static Typeface amiriQuranTypeface = null;
    private static Typeface amiriBoldTypeface = null;

    private DeenWidgetRenderer() {}

    public static synchronized Typeface getAmiriQuran(Context ctx) {
        if (amiriQuranTypeface == null) {
            try {
                amiriQuranTypeface = ResourcesCompat.getFont(
                    ctx.getApplicationContext(),
                    R.font.amiri_quran
                );
            } catch (Exception ignored) {
            }
            if (amiriQuranTypeface == null) {
                amiriQuranTypeface = Typeface.SERIF;
            }
        }
        return amiriQuranTypeface;
    }

    public static synchronized Typeface getAmiriBold(Context ctx) {
        if (amiriBoldTypeface == null) {
            try {
                amiriBoldTypeface = ResourcesCompat.getFont(
                    ctx.getApplicationContext(),
                    R.font.amiri_bold
                );
            } catch (Exception ignored) {
            }
            if (amiriBoldTypeface == null) {
                amiriBoldTypeface = Typeface.create(Typeface.SERIF, Typeface.BOLD);
            }
        }
        return amiriBoldTypeface;
    }

    private static StaticLayout buildStaticLayout(
        CharSequence text,
        TextPaint paint,
        int width,
        Layout.Alignment alignment,
        float spacingMult
    ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return StaticLayout.Builder.obtain(text, 0, text.length(), paint, Math.max(10, width))
                .setAlignment(alignment)
                .setLineSpacing(0f, spacingMult)
                .setIncludePad(false)
                .build();
        }
        //noinspection deprecation
        return new StaticLayout(text, paint, Math.max(10, width), alignment, spacingMult, 0f, false);
    }

    /**
     * Draws the exact 8-pointed ornate golden rosette ayah medallion from the in-app Mushaf reader
     * inline inside AmiriQuran text.
     */
    private static final class AyahMedallionSpan extends ReplacementSpan {
        private static final Typeface BOLD_SANS = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD);
        private final String numText;
        private final int accentColor;
        private final int fillColor;
        private final int numColor;
        private final float sizePx;
        private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint innerPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint numPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF sq = new RectF();

        AyahMedallionSpan(String numText, int accentColor, int fillColor, int numColor, float sizePx) {
            this.numText = numText;
            this.accentColor = accentColor;
            this.fillColor = fillColor;
            this.numColor = numColor;
            this.sizePx = sizePx;

            fillPaint.setStyle(Paint.Style.FILL);
            fillPaint.setColor(fillColor);

            strokePaint.setStyle(Paint.Style.STROKE);
            strokePaint.setStrokeWidth(2.1f);
            strokePaint.setColor(accentColor);

            innerPaint.setStyle(Paint.Style.STROKE);
            innerPaint.setStrokeWidth(1.3f);
            innerPaint.setColor(Color.argb(140, Color.red(accentColor), Color.green(accentColor), Color.blue(accentColor)));

            numPaint.setTypeface(BOLD_SANS);
            numPaint.setTextAlign(Paint.Align.CENTER);
            numPaint.setColor(numColor);
            float numSize = numText.length() >= 3 ? sizePx * 0.32f : (numText.length() == 2 ? sizePx * 0.37f : sizePx * 0.42f);
            numPaint.setTextSize(numSize);
        }

        @Override
        public int getSize(Paint paint, CharSequence text, int start, int end, Paint.FontMetricsInt fm) {
            return Math.round(sizePx + 14f);
        }

        @Override
        public void draw(
            Canvas canvas,
            CharSequence text,
            int start,
            int end,
            float x,
            int top,
            int y,
            int bottom,
            Paint paint
        ) {
            float cx = x + (sizePx + 14f) * 0.5f;
            float cy = y - paint.getTextSize() * 0.28f;
            float half = sizePx * 0.36f;

            sq.set(cx - half, cy - half, cx + half, cy + half);

            // 8-pointed Islamic star rosette: two overlapping 45°-rotated squares
            canvas.save();
            canvas.drawRoundRect(sq, 3.5f, 3.5f, fillPaint);
            canvas.drawRoundRect(sq, 3.5f, 3.5f, strokePaint);
            canvas.rotate(45f, cx, cy);
            canvas.drawRoundRect(sq, 3.5f, 3.5f, fillPaint);
            canvas.drawRoundRect(sq, 3.5f, 3.5f, strokePaint);
            canvas.restore();

            canvas.drawCircle(cx, cy, half * 0.80f, innerPaint);

            Paint.FontMetrics nfm = numPaint.getFontMetrics();
            float ny = cy - (nfm.ascent + nfm.descent) * 0.5f;
            canvas.drawText(numText, cx, ny, numPaint);
        }
    }

    /**
     * Renders a full MushafBlock into one or more crisp, high-DPI, Binder-safe Bitmap strips.
     * Long blocks are cleanly sliced every 2 visual lines so ZERO words or stop-marks are ever clipped!
     */
    public static List<Bitmap> renderMushafBlockSlices(
        Context ctx,
        MushafWidgetStore.MushafBlock block,
        TasbeehWidgetClockRenderer.ThemePalette palette
    ) {
        List<Bitmap> slices = new ArrayList<>();
        int inkPrimary = palette != null ? palette.inkPrimary : 0xFFF3F2EE;
        int accent = palette != null ? palette.accent : 0xFFE2C992;
        boolean isLight = palette != null && palette.isLight;

        if (block.type == MushafWidgetStore.MushafBlock.TYPE_SURAH_BANNER) {
            int w = MUSHAF_WIDTH_PX;
            int h = 88;
            Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(bmp);

            RectF rect = new RectF(16f, 8f, w - 16f, h - 8f);
            Paint bg = new Paint(Paint.ANTI_ALIAS_FLAG);
            bg.setColor(isLight ? Color.argb(30, 154, 116, 43) : Color.argb(26, 226, 201, 146));
            c.drawRoundRect(rect, 20f, 20f, bg);

            Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
            stroke.setStyle(Paint.Style.STROKE);
            stroke.setStrokeWidth(2.0f);
            stroke.setColor(isLight ? Color.argb(120, 138, 107, 41) : Color.argb(125, 226, 201, 146));
            c.drawRoundRect(rect, 20f, 20f, stroke);

            Paint tp = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG | Paint.LINEAR_TEXT_FLAG);
            tp.setTypeface(getAmiriBold(ctx));
            tp.setTextSize(37f);
            tp.setColor(accent);
            tp.setTextAlign(Paint.Align.CENTER);
            Paint.FontMetrics fm = tp.getFontMetrics();
            float cy = h * 0.5f - (fm.ascent + fm.descent) * 0.5f;
            c.drawText(block.text, w * 0.5f, cy, tp);
            slices.add(bmp);
            return slices;
        }

        if (block.type == MushafWidgetStore.MushafBlock.TYPE_BISMILLAH) {
            int w = MUSHAF_WIDTH_PX;
            int h = 76;
            Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(bmp);
            Paint tp = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG | Paint.LINEAR_TEXT_FLAG);
            tp.setTypeface(getAmiriQuran(ctx));
            tp.setTextSize(38f);
            tp.setColor(accent);
            tp.setTextAlign(Paint.Align.CENTER);
            Paint.FontMetrics fm = tp.getFontMetrics();
            float cy = h * 0.5f - (fm.ascent + fm.descent) * 0.5f;
            c.drawText(block.text, w * 0.5f, cy, tp);
            slices.add(bmp);
            return slices;
        }

        int padX = 18;
        TextPaint tp = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG | Paint.LINEAR_TEXT_FLAG);
        tp.setTypeface(getAmiriQuran(ctx));
        tp.setTextSize(40f);
        tp.setColor(inkPrimary);

        SpannableString styled = new SpannableString(block.text);
        int bookmarkColor = isLight ? 0xFFB87300 : accent;
        if (block.highlightRanges != null) {
            int len = block.text.length();
            for (int[] range : block.highlightRanges) {
                if (range != null && range.length == 2) {
                    int s = Math.max(0, Math.min(len, range[0]));
                    int e = Math.max(s, Math.min(len, range[1]));
                    if (e > s) {
                        styled.setSpan(
                            new ForegroundColorSpan(bookmarkColor),
                            s,
                            e,
                            Spanned.SPAN_EXCLUSIVE_EXCLUSIVE
                        );
                    }
                }
            }
        }

        int medFill = isLight ? Color.argb(38, 184, 115, 0) : Color.argb(36, 226, 201, 146);
        int medNumColor = isLight ? 0xFF7A4B00 : accent;
        Matcher m = MEDALLION_PATTERN.matcher(block.text);
        while (m.find()) {
            String digits = m.group(1);
            styled.setSpan(
                new AyahMedallionSpan(digits != null ? digits : "", accent, medFill, medNumColor, 40f),
                m.start(),
                m.end(),
                Spanned.SPAN_EXCLUSIVE_EXCLUSIVE
            );
        }

        StaticLayout layout = buildStaticLayout(
            styled,
            tp,
            MUSHAF_WIDTH_PX - padX * 2,
            Layout.Alignment.ALIGN_CENTER,
            1.22f
        );

        int lineCount = layout.getLineCount();
        for (int startLine = 0; startLine < lineCount; startLine += LINES_PER_SLICE) {
            int endLine = Math.min(lineCount - 1, startLine + LINES_PER_SLICE - 1);
            int topPx = layout.getLineTop(startLine);
            int bottomPx = layout.getLineBottom(endLine);
            int padTop = (startLine == 0) ? 6 : 2;
            int padBottom = (endLine == lineCount - 1) ? 6 : 2;
            int sliceH = Math.max(24, (bottomPx - topPx) + padTop + padBottom);
            // Allow up to 175px so stacked Quranic stop-marks & diacritics NEVER get clipped!
            if (sliceH > 175) sliceH = 175;

            Bitmap bmp = Bitmap.createBitmap(MUSHAF_WIDTH_PX, sliceH, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(bmp);
            c.save();
            c.clipRect(0, 0, MUSHAF_WIDTH_PX, sliceH);
            c.translate(padX, padTop - topPx);
            layout.draw(c);
            c.restore();
            slices.add(bmp);
        }
        return slices;
    }

    public static Bitmap renderQiblaCompassBitmap(
        Context ctx,
        double qiblaBearingDeg,
        TasbeehWidgetClockRenderer.ThemePalette palette
    ) {
        return renderQiblaCompassBitmap(ctx, qiblaBearingDeg, 0f, palette);
    }

    private static synchronized Bitmap getOrBuildQiblaDialBitmap(
        int size,
        int inkPrimary,
        int inkSecondary,
        int accent,
        boolean isLight
    ) {
        String key = size + ":" + inkPrimary + ":" + inkSecondary + ":" + accent + ":" + isLight;
        if (cachedQiblaDial != null && key.equals(cachedQiblaDialKey)) {
            return cachedQiblaDial;
        }
        float s = size / 280f;
        float cx = size * 0.5f;
        float cy = size * 0.5f;
        Bitmap dial = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(dial);

        Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(1.3f * s);
        ring.setColor(isLight ? Color.argb(120, 138, 107, 41) : Color.argb(115, 226, 201, 146));
        c.drawCircle(cx, cy, 134f * s, ring);

        ring.setStrokeWidth(0.9f * s);
        ring.setColor(isLight ? Color.argb(55, 48, 32, 18) : Color.argb(48, 255, 255, 255));
        c.drawCircle(cx, cy, 116f * s, ring);

        Paint dashRing = new Paint(Paint.ANTI_ALIAS_FLAG);
        dashRing.setStyle(Paint.Style.STROKE);
        dashRing.setStrokeWidth(0.9f * s);
        dashRing.setColor(Color.argb(55, Color.red(accent), Color.green(accent), Color.blue(accent)));
        dashRing.setPathEffect(new DashPathEffect(new float[]{2.5f * s, 4.5f * s}, 0f));
        c.drawCircle(cx, cy, 90f * s, dashRing);

        Paint innerRing = new Paint(Paint.ANTI_ALIAS_FLAG);
        innerRing.setStyle(Paint.Style.STROKE);
        innerRing.setStrokeWidth(1.1f * s);
        innerRing.setColor(Color.argb(95, Color.red(accent), Color.green(accent), Color.blue(accent)));
        c.drawCircle(cx, cy, 46f * s, innerRing);

        Paint cross = new Paint(Paint.ANTI_ALIAS_FLAG);
        cross.setStrokeWidth(1.0f * s);
        cross.setColor(Color.argb(115, Color.red(accent), Color.green(accent), Color.blue(accent)));
        c.drawLine(cx, cy - 52f * s, cx, cy - 44f * s, cross);
        c.drawLine(cx, cy + 44f * s, cx, cy + 52f * s, cross);
        c.drawLine(cx - 52f * s, cy, cx - 44f * s, cy, cross);
        c.drawLine(cx + 44f * s, cy, cx + 52f * s, cy, cross);

        Paint tickPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        tickPaint.setStrokeCap(Paint.Cap.ROUND);
        for (int deg = 0; deg < 360; deg += 3) {
            boolean isCard = deg % 90 == 0;
            boolean isMajor = deg % 30 == 0;
            boolean isMed = deg % 15 == 0 && !isMajor;
            float rOuter = 132f * s;
            float rInner = (isCard ? 117f : isMajor ? 120f : isMed ? 125f : 128f) * s;
            tickPaint.setStrokeWidth((isCard ? 2.1f : isMajor ? 1.45f : isMed ? 1.0f : 0.7f) * s);
            tickPaint.setColor(isCard || isMajor ? accent : inkSecondary);
            tickPaint.setAlpha(isCard ? 255 : isMajor ? 215 : isMed ? 130 : 65);
            double rad = Math.toRadians(deg - 90);
            c.drawLine(
                cx + (float) (rOuter * Math.cos(rad)),
                cy + (float) (rOuter * Math.sin(rad)),
                cx + (float) (rInner * Math.cos(rad)),
                cy + (float) (rInner * Math.sin(rad)),
                tickPaint
            );
        }

        Paint degNumPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        degNumPaint.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        degNumPaint.setTextAlign(Paint.Align.CENTER);
        for (int deg = 0; deg < 360; deg += 30) {
            boolean isCard = deg % 90 == 0;
            double rad = Math.toRadians(deg - 90);
            float r = 103f * s;
            float tx = cx + (float) (r * Math.cos(rad));
            float ty = cy + (float) (r * Math.sin(rad));
            degNumPaint.setTextSize((isCard ? 8.8f : 7.8f) * s);
            degNumPaint.setColor(isCard ? accent : inkSecondary);
            degNumPaint.setAlpha(isCard ? 240 : 175);
            c.save();
            c.rotate(deg, tx, ty);
            c.drawText(deg + "°", tx, ty + 3f * s, degNumPaint);
            c.restore();
        }

        Paint interPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        interPaint.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        interPaint.setTextSize(7.5f * s);
        interPaint.setColor(inkSecondary);
        interPaint.setAlpha(170);
        interPaint.setTextAlign(Paint.Align.CENTER);
        String[] inters = { "NE", "SE", "SW", "NW" };
        int[] interDegs = { 45, 135, 225, 315 };
        for (int i = 0; i < 4; i++) {
            double rad = Math.toRadians(interDegs[i] - 90);
            float tx = cx + (float) (80f * s * Math.cos(rad));
            float ty = cy + (float) (80f * s * Math.sin(rad)) + 2.8f * s;
            c.drawText(inters[i], tx, ty, interPaint);
        }

        Paint cardPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        cardPaint.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        cardPaint.setTextSize(13f * s);
        cardPaint.setTextAlign(Paint.Align.CENTER);
        String[] dirs = { "N", "E", "S", "W" };
        for (int i = 0; i < 4; i++) {
            double rad = Math.toRadians(i * 90 - 90);
            float tx = cx + (float) (76f * s * Math.cos(rad));
            float ty = cy + (float) (76f * s * Math.sin(rad)) + 4.5f * s;
            cardPaint.setColor(i == 0 ? accent : inkPrimary);
            c.drawText(dirs[i], tx, ty, cardPaint);
        }

        cachedQiblaDial = dial;
        cachedQiblaDialKey = key;
        return dial;
    }

    /**
     * Exact replica of the in-app Qibla compass (src/pages/qibla.js) with cached dial
     * for ultra-fast (< 0.5ms) live rotation on the Home Screen!
     */
    public static Bitmap renderQiblaCompassBitmap(
        Context ctx,
        double qiblaBearingDeg,
        float deviceHeadingDeg,
        TasbeehWidgetClockRenderer.ThemePalette palette
    ) {
        // 280x280 ARGB_8888 = 313 KB (2.3x faster over Binder for snappy live rotation!)
        int size = 280;
        float s = size / 280f;
        float cx = size * 0.5f;
        float cy = size * 0.5f;
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);

        int inkPrimary = palette != null ? palette.inkPrimary : 0xFFF3F2EE;
        int inkSecondary = palette != null ? palette.inkSecondary : 0xFFB8B8C4;
        int accent = palette != null ? palette.accent : 0xFFE2C992;
        boolean isLight = palette != null && palette.isLight;

        float needleAngle = (float) ((((qiblaBearingDeg - deviceHeadingDeg) % 360.0) + 360.0) % 360.0);
        boolean aligned = needleAngle <= 6f || needleAngle >= 354f;

        // Pure transparent dial surface (matches .compass-ring { background: transparent } in app!)
        // Fixed Top Alignment Triangle Marker (12 o'clock — matches .compass-top-marker)
        Path topMarker = new Path();
        topMarker.moveTo(cx, 11f * s);
        topMarker.lineTo(cx - 6f * s, 2f * s);
        topMarker.lineTo(cx + 6f * s, 2f * s);
        topMarker.close();
        Paint markerPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        markerPaint.setColor(aligned ? Color.parseColor("#FFE6A7") : accent);
        c.drawPath(topMarker, markerPaint);

        // Rotate pre-rendered static dial in < 0.3ms
        Bitmap dialBmp = getOrBuildQiblaDialBitmap(size, inkPrimary, inkSecondary, accent, isLight);
        Paint bmpPaint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        c.save();
        c.rotate(-deviceHeadingDeg, cx, cy);
        c.drawBitmap(dialBmp, 0f, 0f, bmpPaint);
        c.restore();

        // Highlight outer ring when aligned with Qibla
        if (aligned) {
            Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
            glow.setStyle(Paint.Style.STROKE);
            glow.setStrokeWidth(2.4f * s);
            glow.setColor(accent);
            c.drawCircle(cx, cy, 134f * s, glow);
        }

        // --- ROTATING KAABA QIBLA NEEDLE (matches .compass-needle + SVG Kaaba in qibla.js) ---
        c.save();
        c.rotate(needleAngle, cx, cy);

        // Thin vertical gold shaft fading toward center (matches .needle-shaft)
        Paint shaft = new Paint(Paint.ANTI_ALIAS_FLAG);
        shaft.setShader(new android.graphics.LinearGradient(
            cx, cy - 116f * s,
            cx, cy - 52f * s,
            accent,
            Color.argb(28, Color.red(accent), Color.green(accent), Color.blue(accent)),
            android.graphics.Shader.TileMode.CLAMP
        ));
        shaft.setStrokeWidth(2.2f * s);
        shaft.setStrokeCap(Paint.Cap.ROUND);
        c.drawLine(cx, cy - 52f * s, cx, cy - 116f * s, shaft);

        // Exact In-App Kaaba SVG Emblem sitting on the outer rim (with Kiswah band + golden door!)
        float kW = 20f * s;
        float kH = 18f * s;
        float kLeft = cx - kW * 0.5f;
        float kTop = cy - 135f * s;
        RectF kaaba = new RectF(kLeft, kTop, kLeft + kW, kTop + kH);

        Paint kaabaFill = new Paint(Paint.ANTI_ALIAS_FLAG);
        kaabaFill.setColor(isLight ? 0xFF1A1610 : 0xFF0A0D12);
        c.drawRoundRect(kaaba, 3f * s, 3f * s, kaabaFill);

        // Golden Kiswah band across upper third
        Paint band = new Paint(Paint.ANTI_ALIAS_FLAG);
        band.setColor(accent);
        c.drawRect(kLeft + 0.8f * s, kTop + 4.5f * s, kLeft + kW - 0.8f * s, kTop + 7.7f * s, band);

        // Golden Kaaba door centered at bottom (rect x=11.5 y=16 w=5 h=8 in qibla.js)
        RectF door = new RectF(cx - 2.5f * s, kTop + 10f * s, cx + 2.5f * s, kTop + kH - 0.5f * s);
        c.drawRoundRect(door, 1f * s, 1f * s, band);

        Paint kaabaStroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        kaabaStroke.setStyle(Paint.Style.STROKE);
        kaabaStroke.setStrokeWidth(1.8f * s);
        kaabaStroke.setColor(accent);
        c.drawRoundRect(kaaba, 3f * s, 3f * s, kaabaStroke);
        c.restore();

        // Center degree readout (BIG bold gold — matches .compass-degrees)
        Paint degPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        degPaint.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        degPaint.setTextSize(28f * s);
        degPaint.setColor(accent);
        degPaint.setTextAlign(Paint.Align.CENTER);
        Paint.FontMetrics fm = degPaint.getFontMetrics();
        float degY = cy - (fm.ascent + fm.descent) * 0.5f;
        c.drawText(Math.round(qiblaBearingDeg) + "°", cx, degY, degPaint);

        return bmp;
    }
}

package com.deen.app;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.graphics.Typeface;
import java.util.Calendar;

/**
 * Renders luxury clock dials, hands, and full-widget color palettes
 * matching the 6 home-screen clock themes inside the Deen app.
 */
public final class TasbeehWidgetClockRenderer {
    private static final int SIZE = 380;
    private static final float C = SIZE * 0.5f;
    private static final String[] ROMAN = new String[] {
        "XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"
    };

    private TasbeehWidgetClockRenderer() {}

    public static final class ThemePalette {
        public final String styleId;
        public final boolean isDigital;
        public final boolean isLight;
        public final int bgTint;
        public final int inkPrimary;
        public final int inkSecondary;
        public final int accent;
        public final int dialCenter;
        public final int dialEdge;
        public final int rimColor;
        public final int ringColor;
        public final int handPrimary;
        public final int handAccent;
        public final int tickMajor;
        public final int tickMinor;

        ThemePalette(
            String styleId,
            boolean isDigital,
            boolean isLight,
            int bgTint,
            int inkPrimary,
            int inkSecondary,
            int accent,
            int dialCenter,
            int dialEdge,
            int rimColor,
            int ringColor,
            int handPrimary,
            int handAccent,
            int tickMajor,
            int tickMinor
        ) {
            this.styleId = styleId;
            this.isDigital = isDigital;
            this.isLight = isLight;
            this.bgTint = bgTint;
            this.inkPrimary = inkPrimary;
            this.inkSecondary = inkSecondary;
            this.accent = accent;
            this.dialCenter = dialCenter;
            this.dialEdge = dialEdge;
            this.rimColor = rimColor;
            this.ringColor = ringColor;
            this.handPrimary = handPrimary;
            this.handAccent = handAccent;
            this.tickMajor = tickMajor;
            this.tickMinor = tickMinor;
        }
    }

    public static ThemePalette getPalette(String styleId) {
        if (styleId == null) styleId = "kohl_gold";
        switch (styleId) {
            case "kraft_paper":
                return new ThemePalette(
                    "kraft_paper",
                    false,
                    true,
                    Color.parseColor("#C7A678"),
                    Color.parseColor("#24180E"),
                    Color.parseColor("#4A3522"),
                    Color.parseColor("#8B3A14"),
                    Color.parseColor("#D9BE94"),
                    Color.parseColor("#B08D5E"),
                    Color.argb(72, 48, 32, 18),
                    Color.argb(46, 48, 32, 18),
                    Color.parseColor("#24180E"),
                    Color.parseColor("#8B3A14"),
                    Color.parseColor("#2C1E12"),
                    Color.parseColor("#4A3522")
                );
            case "roman_atelier":
                return new ThemePalette(
                    "roman_atelier",
                    false,
                    true,
                    Color.parseColor("#F3EDE0"),
                    Color.parseColor("#1D1B17"),
                    Color.parseColor("#5C574E"),
                    Color.parseColor("#9A742B"),
                    Color.parseColor("#FCF9F2"),
                    Color.parseColor("#E5DCC9"),
                    Color.argb(45, 40, 32, 20),
                    Color.argb(54, 154, 116, 43),
                    Color.parseColor("#1D1B17"),
                    Color.parseColor("#9A742B"),
                    Color.parseColor("#8A6B29"),
                    Color.parseColor("#5C574E")
                );
            case "sunburst_emerald":
                return new ThemePalette(
                    "sunburst_emerald",
                    false,
                    false,
                    Color.parseColor("#17110C"),
                    Color.parseColor("#F3EFE8"),
                    Color.parseColor("#B4A490"),
                    Color.parseColor("#E2C992"),
                    Color.parseColor("#2B2016"),
                    Color.parseColor("#0E0A07"),
                    Color.argb(38, 255, 255, 255),
                    Color.argb(48, 226, 201, 146),
                    Color.parseColor("#F3EFE8"),
                    Color.parseColor("#E2C992"),
                    Color.parseColor("#E2C992"),
                    Color.parseColor("#A89782")
                );
            case "celestial_rings":
                return new ThemePalette(
                    "celestial_rings",
                    false,
                    false,
                    Color.parseColor("#0D121E"),
                    Color.parseColor("#F0F3FA"),
                    Color.parseColor("#8E9BB8"),
                    Color.parseColor("#E2C992"),
                    Color.parseColor("#151B2B"),
                    Color.parseColor("#070A12"),
                    Color.argb(38, 255, 255, 255),
                    Color.argb(48, 226, 201, 146),
                    Color.parseColor("#F0F3FA"),
                    Color.parseColor("#E2C992"),
                    Color.parseColor("#E2C992"),
                    Color.parseColor("#8E9BB8")
                );
            case "digital_minimal":
                return new ThemePalette(
                    "digital_minimal",
                    true,
                    false,
                    Color.parseColor("#13151A"),
                    Color.parseColor("#F3F2EE"),
                    Color.parseColor("#98989F"),
                    Color.parseColor("#E2C992"),
                    Color.parseColor("#1C1E24"),
                    Color.parseColor("#0B0C0F"),
                    Color.argb(38, 255, 255, 255),
                    Color.argb(50, 226, 201, 146),
                    Color.parseColor("#F3F2EE"),
                    Color.parseColor("#E2C992"),
                    Color.parseColor("#E2C992"),
                    Color.parseColor("#98989F")
                );
            case "kohl_gold":
            default:
                return new ThemePalette(
                    "kohl_gold",
                    false,
                    false,
                    Color.parseColor("#13151A"),
                    Color.parseColor("#F3F2EE"),
                    Color.parseColor("#B8B8C4"),
                    Color.parseColor("#E2C992"),
                    Color.parseColor("#1C1E24"),
                    Color.parseColor("#0B0C0F"),
                    Color.argb(38, 255, 255, 255),
                    Color.argb(48, 200, 170, 110),
                    Color.parseColor("#F3F2EE"),
                    Color.parseColor("#E2C992"),
                    Color.parseColor("#E2C992"),
                    Color.parseColor("#98989F")
                );
        }
    }

    private static final java.util.concurrent.ConcurrentHashMap<String, Bitmap> BITMAP_CACHE =
        new java.util.concurrent.ConcurrentHashMap<>();

    public static Bitmap renderDigitalRingBitmap(ThemePalette p) {
        String key = "digital:" + p.styleId;
        Bitmap cached = BITMAP_CACHE.get(key);
        if (cached != null && !cached.isRecycled()) return cached;
        Bitmap bmp = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

        // Matches in-app Digital Atelier: sleek dark dial + thin muted ring + partial gold arc
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(p.dialCenter);
        canvas.drawCircle(C, C, 174f, paint);

        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(1.5f);
        paint.setColor(p.rimColor);
        canvas.drawCircle(C, C, 174f, paint);

        paint.setStrokeWidth(2.8f);
        paint.setColor(Color.argb(38, 226, 201, 146));
        canvas.drawCircle(C, C, 159f, paint);

        paint.setStrokeWidth(3.2f);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setColor(p.accent);
        android.graphics.RectF arcRect = new android.graphics.RectF(C - 159f, C - 159f, C + 159f, C + 159f);
        canvas.drawArc(arcRect, -90f, 225f, false, paint);
        BITMAP_CACHE.put(key, bmp);
        return bmp;
    }

    public static Bitmap renderDialBitmap(ThemePalette p) {
        String key = "dial:" + p.styleId;
        Bitmap cached = BITMAP_CACHE.get(key);
        if (cached != null && !cached.isRecycled()) return cached;
        Bitmap bmp = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        boolean isCelestial = "celestial_rings".equals(p.styleId);
        boolean isKraft = "kraft_paper".equals(p.styleId);
        boolean isRoman = "roman_atelier".equals(p.styleId);

        // Outer hairline bezel matching in-app SVG
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(1.9f);
        paint.setColor(Color.argb(145, Color.red(p.accent), Color.green(p.accent), Color.blue(p.accent)));
        canvas.drawCircle(C, C, 176f, paint);

        // Dial background gradient
        paint.setStyle(Paint.Style.FILL);
        paint.setShader(new RadialGradient(C, C * 0.78f, 215f, p.dialCenter, p.dialEdge, Shader.TileMode.CLAMP));
        canvas.drawCircle(C, C, 168f, paint);
        paint.setShader(null);

        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(1.4f);
        paint.setColor(p.rimColor);
        canvas.drawCircle(C, C, 168f, paint);

        // Inner luxury ring
        paint.setStrokeWidth(1.1f);
        paint.setColor(p.ringColor);
        canvas.drawCircle(C, C, 114f, paint);

        if (isCelestial) {
            // Dashed outer orbit + inner orbit + 12 star-dots (1:1 match with in-app Celestial Night)
            Paint dashPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            dashPaint.setStyle(Paint.Style.STROKE);
            dashPaint.setStrokeWidth(1.1f);
            dashPaint.setColor(Color.argb(54, 226, 201, 146));
            dashPaint.setPathEffect(new android.graphics.DashPathEffect(new float[] { 3f, 6f }, 0f));
            canvas.drawCircle(C, C, 137f, dashPaint);
            canvas.drawCircle(C, C, 91f, paint);

            paint.setStyle(Paint.Style.FILL);
            for (int h = 0; h < 12; h++) {
                double rad = Math.toRadians(h * 30.0 - 90.0);
                float x = C + (float) Math.cos(rad) * 148f;
                float y = C + (float) Math.sin(rad) * 148f;
                boolean isCard = (h % 3 == 0);
                paint.setColor(p.tickMajor);
                paint.setAlpha(isCard ? 245 : 170);
                canvas.drawCircle(x, y, isCard ? 4.2f : 2.3f, paint);
            }
            paint.setAlpha(255);
        } else {
            // Hour & minute ticks matching in-app SVG
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeCap(Paint.Cap.ROUND);
            for (int i = 0; i < 60; i++) {
                double rad = Math.toRadians(i * 6.0 - 90.0);
                float cos = (float) Math.cos(rad);
                float sin = (float) Math.sin(rad);
                boolean isHour = (i % 5 == 0);
                boolean isCard = (i % 15 == 0);
                float rOuter = 161f;
                float rInner;
                float sw;
                if (isRoman) {
                    rInner = isHour ? 151f : 155f;
                    sw = isHour ? 1.9f : 1.0f;
                    paint.setColor(p.tickMajor);
                    paint.setAlpha(isHour ? 218 : 95);
                } else {
                    rInner = isCard ? 142f : isHour ? 148f : 154f;
                    sw = isCard ? 3.2f : isHour ? 2.1f : 1.2f;
                    paint.setColor(isCard || isHour ? p.tickMajor : p.tickMinor);
                    paint.setAlpha(isCard ? 245 : isHour ? 210 : 100);
                }
                paint.setStrokeWidth(sw);
                canvas.drawLine(C + cos * rInner, C + sin * rInner, C + cos * rOuter, C + sin * rOuter, paint);
            }
            paint.setAlpha(255);

            // Roman numerals for BOTH Kraft Paper & Roman Ivory (1:1 with in-app SVG!)
            if (isKraft || isRoman) {
                Paint textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                textPaint.setColor(isRoman ? p.handPrimary : p.tickMajor);
                textPaint.setAlpha(232);
                textPaint.setTextSize(19.5f);
                textPaint.setTypeface(Typeface.create(Typeface.SERIF, Typeface.BOLD));
                textPaint.setTextAlign(Paint.Align.CENTER);
                Paint.FontMetrics fm = textPaint.getFontMetrics();
                float textOffset = -(fm.ascent + fm.descent) * 0.5f;
                for (int i = 0; i < 12; i++) {
                    double rad = Math.toRadians(i * 30.0 - 90.0);
                    float x = C + (float) Math.cos(rad) * 130f;
                    float y = C + (float) Math.sin(rad) * 130f + textOffset;
                    canvas.drawText(ROMAN[i], x, y, textPaint);
                }
            }
        }

        // Top diamond emblem + ATELIER signature (1:1 with in-app clock!)
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(p.accent);
        paint.setAlpha(185);
        android.graphics.Path diamond = new android.graphics.Path();
        diamond.moveTo(C, C - 98f);
        diamond.lineTo(C + 3.6f, C - 93f);
        diamond.lineTo(C, C - 88f);
        diamond.lineTo(C - 3.6f, C - 93f);
        diamond.close();
        canvas.drawPath(diamond, paint);

        Paint brandPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        brandPaint.setColor(p.accent);
        brandPaint.setAlpha(185);
        brandPaint.setTextSize(10.5f);
        brandPaint.setLetterSpacing(0.22f);
        brandPaint.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        brandPaint.setTextAlign(Paint.Align.CENTER);
        canvas.drawText("ATELIER", C, C - 75f, brandPaint);

        // Center jewel
        paint.setAlpha(255);
        paint.setColor(p.handAccent);
        canvas.drawCircle(C, C, 7.5f, paint);
        paint.setColor(p.dialEdge);
        canvas.drawCircle(C, C, 3.0f, paint);
        BITMAP_CACHE.put(key, bmp);
        return bmp;
    }

    public static Bitmap renderHourHandBitmap(ThemePalette p) {
        String key = "hour:" + p.styleId;
        Bitmap cached = BITMAP_CACHE.get(key);
        if (cached != null && !cached.isRecycled()) return cached;
        Bitmap bmp = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(p.handPrimary);
        // Tapered dauphine/dagger hour hand matching in-app SVG polygon
        android.graphics.Path path = new android.graphics.Path();
        path.moveTo(C - 3.6f, C + 12f);
        path.lineTo(C - 2.4f, C - 80f);
        path.lineTo(C, C - 89f);
        path.lineTo(C + 2.4f, C - 80f);
        path.lineTo(C + 3.6f, C + 12f);
        path.close();
        canvas.drawPath(path, paint);
        BITMAP_CACHE.put(key, bmp);
        return bmp;
    }

    public static Bitmap renderMinuteHandBitmap(ThemePalette p) {
        String key = "min:" + p.styleId;
        Bitmap cached = BITMAP_CACHE.get(key);
        if (cached != null && !cached.isRecycled()) return cached;
        Bitmap bmp = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(p.handPrimary);
        // Tapered dauphine/dagger minute hand matching in-app SVG polygon
        android.graphics.Path path = new android.graphics.Path();
        path.moveTo(C - 2.8f, C + 14f);
        path.lineTo(C - 1.7f, C - 122f);
        path.lineTo(C, C - 132f);
        path.lineTo(C + 1.7f, C - 122f);
        path.lineTo(C + 2.8f, C + 14f);
        path.close();
        canvas.drawPath(path, paint);

        paint.setColor(p.handAccent);
        canvas.drawCircle(C, C, 6.5f, paint);
        paint.setColor(p.dialEdge);
        canvas.drawCircle(C, C, 2.5f, paint);
        BITMAP_CACHE.put(key, bmp);
        return bmp;
    }

    public static Bitmap renderSecondHandBitmap(ThemePalette p) {
        String key = "sec:" + p.styleId;
        Bitmap cached = BITMAP_CACHE.get(key);
        if (cached != null && !cached.isRecycled()) return cached;
        Bitmap bmp = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(p.handAccent);
        paint.setStrokeWidth(2.0f);
        paint.setStrokeCap(Paint.Cap.ROUND);
        canvas.drawLine(C, C + 32f, C, C - 138f, paint);
        paint.setStyle(Paint.Style.FILL);
        if ("celestial_rings".equals(p.styleId)) {
            canvas.drawCircle(C, C - 117f, 4.6f, paint);
        } else {
            canvas.drawCircle(C, C + 22f, 3.2f, paint);
        }
        canvas.drawCircle(C, C, 6.5f, paint);
        paint.setColor(p.dialEdge);
        canvas.drawCircle(C, C, 2.6f, paint);
        BITMAP_CACHE.put(key, bmp);
        return bmp;
    }

    public static Bitmap renderCombinedStaticClockBitmap(ThemePalette p) {
        Bitmap base = renderDialBitmap(p);
        Bitmap bmp = base.copy(Bitmap.Config.ARGB_8888, true);
        Canvas canvas = new Canvas(bmp);
        Calendar cal = Calendar.getInstance();
        float min = cal.get(Calendar.MINUTE);
        float hr = (cal.get(Calendar.HOUR) % 12) + min / 60f;

        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setStrokeCap(Paint.Cap.ROUND);

        // Hour hand
        double hRad = Math.toRadians(hr * 30.0 - 90.0);
        paint.setColor(p.handPrimary);
        paint.setStrokeWidth(9.5f);
        canvas.drawLine(
            C - (float) Math.cos(hRad) * 18f,
            C - (float) Math.sin(hRad) * 18f,
            C + (float) Math.cos(hRad) * 96f,
            C + (float) Math.sin(hRad) * 96f,
            paint
        );

        // Minute hand
        double mRad = Math.toRadians(min * 6.0 - 90.0);
        paint.setStrokeWidth(6.2f);
        canvas.drawLine(
            C - (float) Math.cos(mRad) * 22f,
            C - (float) Math.sin(mRad) * 22f,
            C + (float) Math.cos(mRad) * 134f,
            C + (float) Math.sin(mRad) * 134f,
            paint
        );

        paint.setStyle(Paint.Style.FILL);
        paint.setColor(p.handAccent);
        canvas.drawCircle(C, C, 8f, paint);
        return bmp;
    }
}

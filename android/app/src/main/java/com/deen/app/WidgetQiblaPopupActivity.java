package com.deen.app;

import android.app.Activity;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.hardware.GeomagneticField;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Instant 60/120 FPS Floating Translucent Qibla Compass Popup right over the Home Screen.
 * Matches the exact luxury in-app Qibla compass design (src/pages/qibla.js) with zero app-launch delay,
 * hardware-accelerated Canvas rotation, gentle alignment haptic feedback, and 1-tap outside dismissal.
 */
public class WidgetQiblaPopupActivity extends Activity implements SensorEventListener {

    private SensorManager sensorManager;
    private QiblaCompassView compassView;
    private TextView statusView;
    private TasbeehWidgetClockRenderer.ThemePalette palette;

    private final float[] rotMatrix = new float[9];
    private final float[] gravity = new float[3];
    private final float[] geomagnetic = new float[3];
    private boolean hasAccel = false;
    private boolean hasMag = false;
    private boolean wasAligned = false;
    private boolean needsCalibration = false;

    private double qiblaBearing = 136.0;
    private float magneticDeclination = 0f;
    private boolean isAr = true;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        lp.dimAmount = 0.48f;
        getWindow().setAttributes(lp);

        double[] latLng = PrayerTimesHelper.getSavedLatLng(this);
        qiblaBearing = PrayerTimesHelper.getSavedQiblaBearing(this);
        try {
            GeomagneticField geo = new GeomagneticField(
                (float) latLng[0],
                (float) latLng[1],
                0f,
                System.currentTimeMillis()
            );
            magneticDeclination = geo.getDeclination();
        } catch (Exception ignored) {
            magneticDeclination = 0f;
        }
        String clockStyle = TasbeehStore.getWidgetClockStyle(this);
        palette = TasbeehWidgetClockRenderer.getPalette(clockStyle);
        isAr = "ar".equals(TasbeehStore.getWidgetLang(this));

        // Root scrim: tap anywhere outside card to dismiss immediately
        FrameLayout root = new FrameLayout(this);
        root.setLayoutParams(new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        root.setOnClickListener(v -> finishWithNoAnim());

        // Floating Luxury Card
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setLayoutDirection(isAr ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        int padH = dp(22);
        int padV = dp(20);
        card.setPadding(padH, padV, padH, padV);
        card.setClickable(true); // prevent clicks inside card from dismissing

        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setCornerRadius(dp(26));
        int bgColor = palette.isLight ? Color.argb(246, 249, 244, 232) : Color.argb(246, 13, 15, 20);
        cardBg.setColor(bgColor);
        cardBg.setStroke(dp(1), Color.argb(95, Color.red(palette.accent), Color.green(palette.accent), Color.blue(palette.accent)));
        card.setBackground(cardBg);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            card.setElevation(dp(18));
        }

        // Centered Title (no X button — tapping anywhere outside card dismisses cleanly!)
        TextView title = new TextView(this);
        title.setText(isAr ? "اتجاه القبلة" : "Qibla Direction");
        title.setTextColor(palette.accent);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        title.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        card.addView(title);

        android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
        int screenW = dm.widthPixels;
        int screenH = dm.heightPixels;
        int cardW = Math.min(dp(340), screenW - dp(28));
        int compassSize = Math.max(dp(180), Math.min(dp(276), Math.min(cardW - dp(44), screenH - dp(190))));

        // 60/120 FPS Hardware-Accelerated Compass View
        compassView = new QiblaCompassView(this, qiblaBearing, palette);
        LinearLayout.LayoutParams compassLp = new LinearLayout.LayoutParams(compassSize, compassSize);
        compassLp.topMargin = dp(12);
        compassLp.bottomMargin = dp(12);
        compassView.setLayoutParams(compassLp);
        card.addView(compassView);

        // Live Status Text
        statusView = new TextView(this);
        statusView.setText(isAr
            ? "وجّه الهاتف حتى تتطابق الكعبة مع السهم العلوي"
            : "Rotate phone until Kaaba aligns with top marker");
        statusView.setTextColor(palette.inkSecondary);
        statusView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        statusView.setGravity(Gravity.CENTER);
        statusView.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        card.addView(statusView);

        FrameLayout.LayoutParams cardLp = new FrameLayout.LayoutParams(
            cardW,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.CENTER
        );
        root.addView(card, cardLp);
        setContentView(root);

        sensorManager = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
    }

    @Override
    protected void onResume() {
        super.onResume();
        hasAccel = false;
        hasMag = false;
        needsCalibration = false;
        if (sensorManager != null) {
            // Prefer hardware-fused TYPE_ROTATION_VECTOR (gyro + accel + mag = rock-solid, zero jitter),
            // with fallback to GEOMAGNETIC_ROTATION_VECTOR or ACCEL + MAG.
            Sensor rot = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
            if (rot != null) {
                sensorManager.registerListener(this, rot, SensorManager.SENSOR_DELAY_GAME);
            } else {
                Sensor geoRot = sensorManager.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR);
                if (geoRot != null) {
                    sensorManager.registerListener(this, geoRot, SensorManager.SENSOR_DELAY_GAME);
                } else {
                    Sensor accel = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
                    Sensor mag = sensorManager.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD);
                    if (accel != null && mag != null) {
                        sensorManager.registerListener(this, accel, SensorManager.SENSOR_DELAY_GAME);
                        sensorManager.registerListener(this, mag, SensorManager.SENSOR_DELAY_GAME);
                    }
                }
            }
        }
        if (compassView != null) {
            compassView.startAnimating();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (sensorManager != null) {
            try {
                sensorManager.unregisterListener(this);
            } catch (Exception ignored) {
            }
        }
        if (compassView != null) {
            compassView.stopAnimating();
        }
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (event == null || compassView == null) return;
        final float alpha = 0.18f;
        boolean matrixReady = false;

        if (event.sensor.getType() == Sensor.TYPE_ACCELEROMETER) {
            if (!hasAccel) {
                System.arraycopy(event.values, 0, gravity, 0, 3);
                hasAccel = true;
            } else {
                gravity[0] += alpha * (event.values[0] - gravity[0]);
                gravity[1] += alpha * (event.values[1] - gravity[1]);
                gravity[2] += alpha * (event.values[2] - gravity[2]);
            }
            if (hasMag) {
                matrixReady = SensorManager.getRotationMatrix(rotMatrix, null, gravity, geomagnetic);
            }
        } else if (event.sensor.getType() == Sensor.TYPE_MAGNETIC_FIELD) {
            if (!hasMag) {
                System.arraycopy(event.values, 0, geomagnetic, 0, 3);
                hasMag = true;
            } else {
                geomagnetic[0] += alpha * (event.values[0] - geomagnetic[0]);
                geomagnetic[1] += alpha * (event.values[1] - geomagnetic[1]);
                geomagnetic[2] += alpha * (event.values[2] - geomagnetic[2]);
            }
            if (hasAccel) {
                matrixReady = SensorManager.getRotationMatrix(rotMatrix, null, gravity, geomagnetic);
            }
        } else if (event.sensor.getType() == Sensor.TYPE_ROTATION_VECTOR
                || event.sensor.getType() == Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR) {
            SensorManager.getRotationMatrixFromVector(rotMatrix, event.values);
            matrixReady = true;
        }

        if (!matrixReady) return;

        // Continuous 3D tilt-compensated azimuth (ZERO jump/flip between flat 0° and vertical 90°!):
        // rotMatrix maps device (x,y,z) -> Earth (East, North, Up):
        //   +Y_device (top of phone)  = (R[1], R[4], R[7])
        //   -Z_device (back of phone) = (-R[2], -R[5], -R[8])
        float wFlat = Math.max(0f, rotMatrix[8]);
        float wUpright = Math.max(0f, rotMatrix[7]);
        float east = rotMatrix[1] * wFlat + (-rotMatrix[2]) * wUpright;
        float north = rotMatrix[4] * wFlat + (-rotMatrix[5]) * wUpright;
        if (east * east + north * north < 1e-4f) {
            east = rotMatrix[1];
            north = rotMatrix[4];
        }

        // Convert Magnetic North -> True North using GeomagneticField declination
        float heading = (float) Math.toDegrees(Math.atan2(east, north)) + magneticDeclination;
        heading = ((heading % 360f) + 360f) % 360f;
        compassView.setTargetHeading(heading);

        float needleAngle = (float) ((((qiblaBearing - heading) % 360.0) + 360.0) % 360.0);
        boolean aligned = needleAngle <= 5f || needleAngle >= 355f;
        if (aligned != wasAligned) {
            wasAligned = aligned;
            if (aligned) {
                statusView.setText(isAr ? "✦ أنت الآن باتجاه القبلة تماماً ✦" : "✦ Aligned with Qibla ✦");
                statusView.setTextColor(palette.accent);
                triggerLightHaptic();
            } else {
                statusView.setText(needsCalibration
                    ? (isAr ? "حرّك الهاتف على شكل ∞ لمعايرة البوصلة" : "Move phone in a figure-8 to calibrate compass")
                    : (isAr ? "وجّه الهاتف حتى تتطابق الكعبة مع السهم العلوي" : "Rotate phone until Kaaba aligns with top marker"));
                statusView.setTextColor(palette.inkSecondary);
            }
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {
        needsCalibration = (accuracy == SensorManager.SENSOR_STATUS_UNRELIABLE
            || accuracy == SensorManager.SENSOR_STATUS_ACCURACY_LOW);
        if (needsCalibration && statusView != null && !wasAligned) {
            statusView.setText(isAr
                ? "حرّك الهاتف على شكل ∞ لمعايرة البوصلة"
                : "Move phone in a figure-8 to calibrate compass");
        }
    }

    private void triggerLightHaptic() {
        try {
            Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (v == null || !v.hasVibrator()) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                v.vibrate(VibrationEffect.createOneShot(22, VibrationEffect.DEFAULT_AMPLITUDE));
            } else {
                //noinspection deprecation
                v.vibrate(22);
            }
        } catch (Exception ignored) {
        }
    }

    private void finishWithNoAnim() {
        finish();
        overridePendingTransition(0, 0);
    }

    private int dp(int val) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            val,
            getResources().getDisplayMetrics()
        ));
    }

    /**
     * 60/120 FPS Hardware-Accelerated Canvas View replicating src/pages/qibla.js pixel-for-pixel.
     */
    private static final class QiblaCompassView extends View {
        private final double qiblaBearing;
        private final TasbeehWidgetClockRenderer.ThemePalette palette;

        private float targetHeading = 0f;
        private float smoothHeading = 0f;
        private boolean hasFirstSample = false;
        private boolean animating = false;

        private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint dashPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint crossPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint tickPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint degNumPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint interPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint cardPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint markerPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint shaftPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint kaabaFillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint kaabaBandPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint kaabaStrokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint centerDegPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint glowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path topMarkerPath = new Path();
        private final RectF kaabaRect = new RectF();
        private final RectF doorRect = new RectF();

        private static final String[] INTERS = { "NE", "SE", "SW", "NW" };
        private static final int[] INTER_DEGS = { 45, 135, 225, 315 };
        private static final String[] DIRS = { "N", "E", "S", "W" };

        QiblaCompassView(Context ctx, double qiblaBearing, TasbeehWidgetClockRenderer.ThemePalette palette) {
            super(ctx);
            this.qiblaBearing = qiblaBearing;
            this.palette = palette;
            setLayerType(LAYER_TYPE_HARDWARE, null);

            ringPaint.setStyle(Paint.Style.STROKE);
            dashPaint.setStyle(Paint.Style.STROKE);
            tickPaint.setStrokeCap(Paint.Cap.ROUND);
            shaftPaint.setStrokeCap(Paint.Cap.ROUND);
            kaabaStrokePaint.setStyle(Paint.Style.STROKE);
            glowPaint.setStyle(Paint.Style.STROKE);

            Typeface boldSans = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD);
            degNumPaint.setTypeface(boldSans);
            degNumPaint.setTextAlign(Paint.Align.CENTER);
            interPaint.setTypeface(boldSans);
            interPaint.setTextAlign(Paint.Align.CENTER);
            cardPaint.setTypeface(boldSans);
            cardPaint.setTextAlign(Paint.Align.CENTER);
            centerDegPaint.setTypeface(boldSans);
            centerDegPaint.setTextAlign(Paint.Align.CENTER);
        }

        private float cachedSize = -1f;
        private DashPathEffect cachedDashEffect = null;
        private LinearGradient cachedShaftShader = null;

        void setTargetHeading(float headingDeg) {
            float prev = targetHeading;
            targetHeading = headingDeg;
            if (!hasFirstSample) {
                smoothHeading = headingDeg;
                hasFirstSample = true;
                if (animating) postInvalidateOnAnimation();
            } else if (animating && Math.abs(headingDeg - prev) > 0.05f) {
                postInvalidateOnAnimation();
            }
        }

        void startAnimating() {
            animating = true;
            postInvalidateOnAnimation();
        }

        void stopAnimating() {
            animating = false;
        }

        @Override
        protected void onDraw(Canvas c) {
            super.onDraw(c);
            int w = getWidth();
            int h = getHeight();
            if (w <= 0 || h <= 0) return;

            // Smooth unwrapped 60/120fps low-pass filter (no 359->0 spin-back!)
            float delta = ((((targetHeading - smoothHeading) % 360f) + 540f) % 360f) - 180f;
            if (Math.abs(delta) > 0.05f) {
                smoothHeading = ((smoothHeading + delta * 0.22f) % 360f + 360f) % 360f;
            }

            float size = Math.min(w, h);
            float s = size / 280f;
            float cx = w * 0.5f;
            float cy = h * 0.5f;

            if (Math.abs(size - cachedSize) > 0.5f) {
                cachedSize = size;
                cachedDashEffect = new DashPathEffect(new float[]{2.5f * s, 4.5f * s}, 0f);
                cachedShaftShader = new LinearGradient(
                    cx, cy - 116f * s,
                    cx, cy - 52f * s,
                    palette.accent,
                    Color.argb(28, Color.red(palette.accent), Color.green(palette.accent), Color.blue(palette.accent)),
                    Shader.TileMode.CLAMP
                );
            }

            int inkPrimary = palette.inkPrimary;
            int inkSecondary = palette.inkSecondary;
            int accent = palette.accent;
            boolean isLight = palette.isLight;

            float needleAngle = (float) ((((qiblaBearing - smoothHeading) % 360.0) + 360.0) % 360.0);
            boolean aligned = needleAngle <= 5f || needleAngle >= 355f;

            // 1. Fixed Top Alignment Triangle Marker
            topMarkerPath.reset();
            topMarkerPath.moveTo(cx, 11f * s);
            topMarkerPath.lineTo(cx - 6f * s, 2f * s);
            topMarkerPath.lineTo(cx + 6f * s, 2f * s);
            topMarkerPath.close();
            markerPaint.setColor(aligned ? Color.parseColor("#FFE6A7") : accent);
            c.drawPath(topMarkerPath, markerPaint);

            // 2. Rotating Compass Dial (-smoothHeading)
            c.save();
            c.rotate(-smoothHeading, cx, cy);

            ringPaint.setStrokeWidth(1.2f * s);
            ringPaint.setColor(isLight ? Color.argb(120, 138, 107, 41) : Color.argb(115, 226, 201, 146));
            c.drawCircle(cx, cy, 134f * s, ringPaint);

            ringPaint.setStrokeWidth(0.85f * s);
            ringPaint.setColor(isLight ? Color.argb(55, 48, 32, 18) : Color.argb(48, 255, 255, 255));
            c.drawCircle(cx, cy, 116f * s, ringPaint);

            dashPaint.setStrokeWidth(0.85f * s);
            dashPaint.setColor(Color.argb(55, Color.red(accent), Color.green(accent), Color.blue(accent)));
            dashPaint.setPathEffect(cachedDashEffect);
            c.drawCircle(cx, cy, 90f * s, dashPaint);

            ringPaint.setStrokeWidth(1.05f * s);
            ringPaint.setColor(Color.argb(95, Color.red(accent), Color.green(accent), Color.blue(accent)));
            c.drawCircle(cx, cy, 46f * s, ringPaint);

            // Center crosshairs
            crossPaint.setStrokeWidth(0.95f * s);
            crossPaint.setColor(Color.argb(115, Color.red(accent), Color.green(accent), Color.blue(accent)));
            c.drawLine(cx, cy - 52f * s, cx, cy - 44f * s, crossPaint);
            c.drawLine(cx, cy + 44f * s, cx, cy + 52f * s, crossPaint);
            c.drawLine(cx - 52f * s, cy, cx - 44f * s, cy, crossPaint);
            c.drawLine(cx + 44f * s, cy, cx + 52f * s, cy, crossPaint);

            // 120 precision ticks every 3°
            for (int deg = 0; deg < 360; deg += 3) {
                boolean isCard = deg % 90 == 0;
                boolean isMajor = deg % 30 == 0;
                boolean isMed = deg % 15 == 0 && !isMajor;
                float rOuter = 132f * s;
                float rInner = (isCard ? 117f : isMajor ? 120f : isMed ? 125f : 128f) * s;
                tickPaint.setStrokeWidth((isCard ? 2.0f : isMajor ? 1.4f : isMed ? 0.95f : 0.65f) * s);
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

            // Degree labels every 30°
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

            // Intercardinals NE, SE, SW, NW
            interPaint.setTextSize(7.5f * s);
            interPaint.setColor(inkSecondary);
            interPaint.setAlpha(170);
            for (int i = 0; i < 4; i++) {
                double rad = Math.toRadians(INTER_DEGS[i] - 90);
                float tx = cx + (float) (80f * s * Math.cos(rad));
                float ty = cy + (float) (80f * s * Math.sin(rad)) + 2.8f * s;
                c.drawText(INTERS[i], tx, ty, interPaint);
            }

            // Cardinals N, E, S, W
            cardPaint.setTextSize(12.5f * s);
            for (int i = 0; i < 4; i++) {
                double rad = Math.toRadians(i * 90 - 90);
                float tx = cx + (float) (76f * s * Math.cos(rad));
                float ty = cy + (float) (76f * s * Math.sin(rad)) + 4.2f * s;
                cardPaint.setColor(i == 0 ? accent : inkPrimary);
                c.drawText(DIRS[i], tx, ty, cardPaint);
            }
            c.restore();

            // Alignment halo glow
            if (aligned) {
                glowPaint.setStrokeWidth(2.6f * s);
                glowPaint.setColor(accent);
                c.drawCircle(cx, cy, 134f * s, glowPaint);
            }

            // 3. Rotating Kaaba Needle (needleAngle)
            c.save();
            c.rotate(needleAngle, cx, cy);

            shaftPaint.setShader(cachedShaftShader);
            shaftPaint.setStrokeWidth(2.2f * s);
            c.drawLine(cx, cy - 52f * s, cx, cy - 116f * s, shaftPaint);

            float kW = 20f * s;
            float kH = 18f * s;
            float kLeft = cx - kW * 0.5f;
            float kTop = cy - 135f * s;
            kaabaRect.set(kLeft, kTop, kLeft + kW, kTop + kH);

            kaabaFillPaint.setColor(isLight ? 0xFF1A1610 : 0xFF0A0D12);
            c.drawRoundRect(kaabaRect, 3f * s, 3f * s, kaabaFillPaint);

            kaabaBandPaint.setColor(accent);
            c.drawRect(kLeft + 0.8f * s, kTop + 4.5f * s, kLeft + kW - 0.8f * s, kTop + 7.7f * s, kaabaBandPaint);

            doorRect.set(cx - 2.5f * s, kTop + 10f * s, cx + 2.5f * s, kTop + kH - 0.5f * s);
            c.drawRoundRect(doorRect, 1f * s, 1f * s, kaabaBandPaint);

            kaabaStrokePaint.setStrokeWidth(1.8f * s);
            kaabaStrokePaint.setColor(accent);
            c.drawRoundRect(kaabaRect, 3f * s, 3f * s, kaabaStrokePaint);
            c.restore();

            // 4. Center Big Gold Degree
            centerDegPaint.setTextSize(28f * s);
            centerDegPaint.setColor(accent);
            Paint.FontMetrics fm = centerDegPaint.getFontMetrics();
            float degY = cy - (fm.ascent + fm.descent) * 0.5f;
            c.drawText(Math.round(qiblaBearing) + "°", cx, degY, centerDegPaint);

            // Only keep scheduling frames while actively converging (stops 120fps idle battery drain!)
            if (animating && Math.abs(delta) > 0.05f) {
                postInvalidateOnAnimation();
            }
        }
    }
}

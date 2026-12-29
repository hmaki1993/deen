package com.deen.app;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.graphics.Bitmap;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.widget.RemoteViews;

/**
 * Lightweight, battery-safe live compass controller for the Home Screen Qibla widget tab.
 * Activates for 20 seconds when the user opens or taps the Qibla tab, smoothly rotating the
 * compass dial & Kaaba needle via partiallyUpdateAppWidget (~5 fps when moving), then auto-stops.
 */
public final class WidgetQiblaSensorController implements SensorEventListener {

    private static final long ACTIVE_WINDOW_MS = 25_000L;
    private static final long MIN_UPDATE_INTERVAL_MS = 180L; // ~5.5 FPS — smooth yet Binder-friendly!
    private static final float MIN_DELTA_DEG = 1.8f;

    private static volatile WidgetQiblaSensorController instance;
    private final java.util.concurrent.ExecutorService renderExec =
        java.util.concurrent.Executors.newSingleThreadExecutor();
    private final java.util.concurrent.atomic.AtomicBoolean renderBusy =
        new java.util.concurrent.atomic.AtomicBoolean(false);

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private Context appContext;
    private SensorManager sensorManager;
    private boolean running = false;

    private final float[] rotMatrix = new float[9];
    private final float[] orientation = new float[3];
    private final float[] lastAccel = new float[3];
    private final float[] lastMag = new float[3];
    private boolean hasAccel = false;
    private boolean hasMag = false;

    private float smoothHeading = 0f;
    private boolean hasHeading = false;
    private float lastRenderedHeading = -999f;
    private long lastUpdateMs = 0L;

    private final Runnable stopRunnable = this::stop;

    private WidgetQiblaSensorController() {}

    public static WidgetQiblaSensorController getInstance() {
        if (instance == null) {
            synchronized (WidgetQiblaSensorController.class) {
                if (instance == null) {
                    instance = new WidgetQiblaSensorController();
                }
            }
        }
        return instance;
    }

    public synchronized void startOrExtend(Context context) {
        if (context == null) return;
        appContext = context.getApplicationContext();
        mainHandler.removeCallbacks(stopRunnable);
        mainHandler.postDelayed(stopRunnable, ACTIVE_WINDOW_MS);

        if (running) return;
        sensorManager = (SensorManager) appContext.getSystemService(Context.SENSOR_SERVICE);
        if (sensorManager == null) return;

        Sensor rotSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (rotSensor != null) {
            running = sensorManager.registerListener(this, rotSensor, SensorManager.SENSOR_DELAY_GAME);
        } else {
            Sensor accel = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            Sensor mag = sensorManager.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD);
            if (accel != null && mag != null) {
                boolean r1 = sensorManager.registerListener(this, accel, SensorManager.SENSOR_DELAY_UI);
                boolean r2 = sensorManager.registerListener(this, mag, SensorManager.SENSOR_DELAY_UI);
                running = r1 && r2;
                if (!running && (r1 || r2)) {
                    // Prevent partial sensor leak if only one of the two registered
                    try { sensorManager.unregisterListener(this); } catch (Exception ignored) {}
                }
            }
        }
        lastRenderedHeading = -999f;
    }

    public synchronized void stop() {
        mainHandler.removeCallbacks(stopRunnable);
        if (running && sensorManager != null) {
            try {
                sensorManager.unregisterListener(this);
            } catch (Exception ignored) {
            }
        }
        running = false;
    }

    public float getLastHeading() {
        return hasHeading ? smoothHeading : 0f;
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (!running || appContext == null || event == null) return;
        if (MushafWidgetStore.getActiveTab(appContext) != MushafWidgetStore.TAB_QIBLA) {
            stop();
            return;
        }

        float rawHeading;
        if (event.sensor.getType() == Sensor.TYPE_ROTATION_VECTOR) {
            SensorManager.getRotationMatrixFromVector(rotMatrix, event.values);
            SensorManager.getOrientation(rotMatrix, orientation);
            rawHeading = (float) Math.toDegrees(orientation[0]);
        } else {
            if (event.sensor.getType() == Sensor.TYPE_ACCELEROMETER) {
                System.arraycopy(event.values, 0, lastAccel, 0, 3);
                hasAccel = true;
            } else if (event.sensor.getType() == Sensor.TYPE_MAGNETIC_FIELD) {
                System.arraycopy(event.values, 0, lastMag, 0, 3);
                hasMag = true;
            }
            if (!hasAccel || !hasMag) return;
            if (!SensorManager.getRotationMatrix(rotMatrix, null, lastAccel, lastMag)) return;
            SensorManager.getOrientation(rotMatrix, orientation);
            rawHeading = (float) Math.toDegrees(orientation[0]);
        }

        rawHeading = ((rawHeading % 360f) + 360f) % 360f;
        if (!hasHeading) {
            smoothHeading = rawHeading;
            hasHeading = true;
        } else {
            float delta = ((((rawHeading - smoothHeading) % 360f) + 540f) % 360f) - 180f;
            smoothHeading = ((smoothHeading + delta * 0.72f) % 360f + 360f) % 360f;
        }

        long now = SystemClock.uptimeMillis();
        if (now - lastUpdateMs < MIN_UPDATE_INTERVAL_MS) return;

        float diff = Math.abs(((((smoothHeading - lastRenderedHeading) % 360f) + 540f) % 360f) - 180f);
        if (lastRenderedHeading >= 0f && diff < MIN_DELTA_DEG) return;

        lastUpdateMs = now;
        lastRenderedHeading = smoothHeading;
        final float headingToDraw = smoothHeading;
        final Context ctx = appContext;
        if (renderBusy.compareAndSet(false, true)) {
            renderExec.execute(() -> {
                try {
                    pushCompassUpdate(ctx, headingToDraw);
                } finally {
                    renderBusy.set(false);
                }
            });
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {
        // No-op
    }

    private static void pushCompassUpdate(Context ctx, float deviceHeadingDeg) {
        try {
            AppWidgetManager manager = AppWidgetManager.getInstance(ctx);
            if (manager == null) return;
            ComponentName comp = new ComponentName(ctx, TasbeehWidgetProvider.class);
            int[] ids = manager.getAppWidgetIds(comp);
            if (ids == null || ids.length == 0) return;

            double qiblaBearing = PrayerTimesHelper.getSavedQiblaBearing(ctx);
            String clockStyle = TasbeehStore.getWidgetClockStyle(ctx);
            TasbeehWidgetClockRenderer.ThemePalette palette = TasbeehWidgetClockRenderer.getPalette(clockStyle);

            Bitmap bmp = DeenWidgetRenderer.renderQiblaCompassBitmap(ctx, qiblaBearing, deviceHeadingDeg, palette);
            float needleAngle = (float) ((((qiblaBearing - deviceHeadingDeg) % 360.0) + 360.0) % 360.0);
            boolean aligned = needleAngle <= 6f || needleAngle >= 354f;

            RemoteViews partial = new RemoteViews(ctx.getPackageName(), R.layout.widget_tasbeeh);
            partial.setImageViewBitmap(R.id.widget_qibla_compass_bitmap, bmp);
            partial.setTextViewText(
                R.id.widget_qibla_hint,
                aligned
                    ? "✦ أنت الآن باتجاه القبلة تماماً ✦"
                    : ("اتجاه القبلة " + Math.round(qiblaBearing) + "° • اضغط لإعادة تنشيط البوصلة")
            );
            partial.setTextColor(R.id.widget_qibla_hint, aligned ? palette.accent : palette.inkSecondary);

            for (int id : ids) {
                manager.partiallyUpdateAppWidget(id, partial);
            }
        } catch (Exception ignored) {
        }
    }
}

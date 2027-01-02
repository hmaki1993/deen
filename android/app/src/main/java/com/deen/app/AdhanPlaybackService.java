package com.deen.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.core.app.NotificationCompat;

/**
 * Foreground MediaPlayback Service that plays full offline Adhan audio when a prayer
 * alarm fires — works reliably at exact prayer time even when the app is completely closed
 * and the phone screen is off, with a one-tap Stop Adhan button on the notification.
 */
public class AdhanPlaybackService extends Service implements SensorEventListener {
    public static final String ACTION_PLAY_ADHAN = "com.deen.app.ACTION_PLAY_ADHAN";
    public static final String ACTION_PREVIEW_ADHAN = "com.deen.app.ACTION_PREVIEW_ADHAN";
    public static final String ACTION_STOP_ADHAN = "com.deen.app.ACTION_STOP_ADHAN";

    public static final String EXTRA_ADHAN_ID = "adhanId";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_BODY = "body";

    // Unified silent DEFAULT-importance channel for Adhan & Prayer reminders (audio played directly on STREAM_ALARM)
    private static final String CHANNEL_ID = "deen_prayer_alerts_unified_v1";
    private static final String LEGACY_CHANNEL_ID = "deen_adhan_playback_v1";
    private static final String LEGACY_CHANNEL_ID_V2 = "deen_adhan_playback_silent_v2";
    private static final String LEGACY_CHANNEL_ID_V3 = "deen_adhan_playback_silent_v3";
    private static final String LEGACY_REMINDER_V1 = "deen_prayer_reminders";
    private static final String LEGACY_REMINDER_V2 = "deen_prayer_reminders_silent_v2";
    private static final int NOTIFICATION_ID = 7861;

    private MediaPlayer mediaPlayer;
    private PowerManager.WakeLock wakeLock;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private final AudioManager.OnAudioFocusChangeListener focusChangeListener = focusChange -> {
        if (focusChange == AudioManager.AUDIOFOCUS_LOSS
                || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            stopEverythingAndFinish();
        }
    };
    private boolean isForeground = false;

    // Flip-phone-face-down to silence Adhan
    private SensorManager sensorManager;
    private boolean flipSensorRegistered = false;
    private boolean sawNotFaceDown = false;
    private long faceDownSinceElapsedMs = 0L;

    public static int resolveAdhanRawRes(String adhanId) {
        return R.raw.adhan_islam_sobhi;
    }

    public static java.io.File getAdhanFile(Context ctx, String adhanId) {
        if (ctx == null || adhanId == null || adhanId.isEmpty()
                || "adhan_islam_sobhi".equals(adhanId) || "default".equals(adhanId)) {
            return null;
        }
        String safe = adhanId.replaceAll("[^a-zA-Z0-9_-]", "");
        if (safe.isEmpty()) return null;
        return new java.io.File(new java.io.File(ctx.getFilesDir(), "adhan_audio"), safe + ".mp3");
    }

    public static String getMuezzinNameAr(String adhanId) {
        if (adhanId == null) return "الشيخ إسلام صبحي";
        switch (adhanId) {
            case "adhan_islam_sobhi":
                return "الشيخ إسلام صبحي";
            case "adhan_dosari":
                return "الشيخ ياسر الدوسري";
            case "adhan_alafasy":
                return "الشيخ مشاري العفاسي (دبي)";
            case "adhan_alafasy_classic":
                return "الشيخ مشاري العفاسي (الكويت)";
            case "adhan_zahrani":
                return "الشيخ منصور الزهراني";
            case "adhan_makkah":
                return "أذان المسجد الحرام (مكة)";
            case "adhan_madinah":
                return "أذان المسجد النبوي (المدينة)";
            case "adhan_turkey":
                return "الحافظ مصطفى أوزجان";
            case "adhan_nafees":
                return "الشيخ أحمد النفيس";
            case "adhan_abdulbasit":
                return "الشيخ عبد الباسط عبد الصمد";
            case "adhan_refaat":
                return "الشيخ محمد رفعت";
            case "adhan_husary":
                return "الشيخ محمود خليل الحصري";
            case "adhan_minshawi":
                return "الشيخ محمد صديق المنشاوي";
            case "adhan_banna":
                return "الشيخ محمود علي البنا";
            case "adhan_naina":
                return "الشيخ أحمد نعينع";
            case "adhan_tobar":
                return "الشيخ نصر الدين طوبار";
            case "adhan_aqsa":
                return "أذان المسجد الأقصى (القدس)";
            case "adhan_qatami":
                return "الشيخ ناصر القطامي";
            case "adhan_haram_raml":
                return "الشيخ محمد رمل (المسجد الحرام)";
            case "adhan_emadi":
                return "الشيخ أحمد العمادي";
            case "adhan_hamathani":
                return "الشيخ ماجد الهمذاني";
            default:
                return "الشيخ إسلام صبحي";
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP_ADHAN.equals(intent.getAction())) {
            if (!isForeground) {
                try {
                    ensureChannel();
                    Notification notif = buildNotification("دين", "");
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        startForeground(NOTIFICATION_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                    } else {
                        startForeground(NOTIFICATION_ID, notif);
                    }
                    isForeground = true;
                } catch (Exception ignored) {}
            }
            stopEverythingAndFinish();
            return START_NOT_STICKY;
        }

        String action = intent.getAction();

        String adhanId = intent.getStringExtra(EXTRA_ADHAN_ID);
        if (adhanId == null || adhanId.isEmpty()) {
            adhanId = PrayerAlarmReceiver.getSavedAdhanId(this);
        }

        boolean isPreview = ACTION_PREVIEW_ADHAN.equals(action);
        String title = intent.getStringExtra(EXTRA_TITLE);
        String body = intent.getStringExtra(EXTRA_BODY);

        if (title == null || title.isEmpty()) {
            title = isPreview ? "تجربة صوت الأذان" : "دين — حان موعد الصلاة";
        }
        // Keep the Adhan notification clean & concise (single line: muezzin name only)
        String cleanBody = getMuezzinNameAr(adhanId);

        if (!isPreview) {
            // Respect active phone / VoIP calls: post silent notification instead of blasting Adhan over a call
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            int mode = am != null ? am.getMode() : AudioManager.MODE_NORMAL;
            boolean inCall = (mode == AudioManager.MODE_IN_CALL
                || mode == AudioManager.MODE_IN_COMMUNICATION
                || mode == AudioManager.MODE_RINGTONE);

            ensureChannel();
            Notification notification = buildNotification(title, cleanBody);
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                    );
                } else {
                    startForeground(NOTIFICATION_ID, notification);
                }
                isForeground = true;
            } catch (Exception e) {
                // Must not continue without startForeground() on Android 12–16 or OS throws ForegroundServiceDidNotStartInTimeException
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (nm != null) nm.notify(NOTIFICATION_ID, notification);
                } catch (Exception ignored) {}
                stopEverythingAndFinish();
                return START_NOT_STICKY;
            }
            if (inCall) {
                stopForegroundSafely();
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (nm != null) nm.notify(NOTIFICATION_ID + 1, notification);
                } catch (Exception ignored) {}
                stopEverythingAndFinish();
                return START_NOT_STICKY;
            }
            registerFlipToSilenceSensor();
        } else {
            unregisterFlipToSilenceSensor();
            if (isForeground) {
                stopForegroundSafely();
            }
        }

        playRawAdhan(adhanId, isPreview);
        return START_NOT_STICKY;
    }

    private void playRawAdhan(String adhanId, boolean isPreview) {
        releasePlayerOnly();
        acquireWakeLock();
        requestAudioFocus(isPreview);

        java.io.File customFile = getAdhanFile(this, adhanId);
        int resId = resolveAdhanRawRes(adhanId);
        MediaPlayer mp = null;
        try {
            mp = new MediaPlayer();
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build();
            mp.setAudioAttributes(attrs);

            if (customFile != null && customFile.exists() && customFile.length() > 4096L) {
                mp.setDataSource(customFile.getAbsolutePath());
            } else {
                try (android.content.res.AssetFileDescriptor afd = getResources().openRawResourceFd(resId)) {
                    if (afd == null) {
                        mp.release();
                        stopEverythingAndFinish();
                        return;
                    }
                    mp.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
                }
            }

            final MediaPlayer preparedTarget = mp;
            mp.setOnPreparedListener(player -> {
                if (mediaPlayer != preparedTarget) {
                    try { player.release(); } catch (Exception ignored) {}
                    return;
                }
                try {
                    player.start();
                } catch (Exception e) {
                    stopEverythingAndFinish();
                }
            });
            mp.setOnCompletionListener(player -> stopEverythingAndFinish());
            mp.setOnErrorListener((player, what, extra) -> {
                stopEverythingAndFinish();
                return true;
            });

            mediaPlayer = mp;
            mp.prepareAsync();
        } catch (Exception e) {
            if (mp != null && mp != mediaPlayer) {
                try { mp.release(); } catch (Exception ignored) {}
            }
            stopEverythingAndFinish();
        }
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        try { nm.deleteNotificationChannel(LEGACY_CHANNEL_ID); } catch (Exception ignored) {}
        try { nm.deleteNotificationChannel(LEGACY_CHANNEL_ID_V2); } catch (Exception ignored) {}
        try { nm.deleteNotificationChannel(LEGACY_CHANNEL_ID_V3); } catch (Exception ignored) {}
        try { nm.deleteNotificationChannel(LEGACY_REMINDER_V1); } catch (Exception ignored) {}
        try { nm.deleteNotificationChannel(LEGACY_REMINDER_V2); } catch (Exception ignored) {}
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "الأذان وتنبيهات الصلاة",
                NotificationManager.IMPORTANCE_DEFAULT
            );
            channel.setDescription("تشغيل صوت الأذان مع إظهار زر الإيقاف على شاشة القفل");
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(channel);
        }
    }

    private Notification buildNotification(String title, String body) {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);

        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 7862, launchIntent, piFlags);

        // Use BroadcastReceiver (never getService) so tapping/swiping stop NEVER throws background startService crash!
        Intent stopIntent = new Intent(this, PrayerAlarmReceiver.class);
        stopIntent.setAction(ACTION_STOP_ADHAN);
        PendingIntent stopPi = PendingIntent.getBroadcast(this, 7863, stopIntent, piFlags);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setColor(0xFFC9A84C)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setOngoing(false)
            .setAutoCancel(true)
            .setContentIntent(contentIntent)
            .setDeleteIntent(stopPi)
            .addAction(android.R.drawable.ic_media_pause, "إيقاف الأذان", stopPi)
            .build();
    }

    private void acquireWakeLock() {
        releaseWakeLock();
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "deen:AdhanWakeLock");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire(5 * 60 * 1000L);
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseWakeLock() {
        if (wakeLock != null) {
            try {
                if (wakeLock.isHeld()) wakeLock.release();
            } catch (Exception ignored) {
            }
            wakeLock = null;
        }
    }

    private void requestAudioFocus(boolean isPreview) {
        abandonAudioFocus();
        try {
            if (audioManager == null) {
                audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            }
            if (audioManager == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build();
                focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(attrs)
                    .setOnAudioFocusChangeListener(focusChangeListener)
                    .build();
                audioManager.requestAudioFocus(focusRequest);
            } else {
                //noinspection deprecation
                audioManager.requestAudioFocus(
                    focusChangeListener,
                    AudioManager.STREAM_ALARM,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
                );
            }
        } catch (Exception ignored) {
        }
    }

    private void abandonAudioFocus() {
        try {
            if (audioManager != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
                    audioManager.abandonAudioFocusRequest(focusRequest);
                    focusRequest = null;
                } else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                    //noinspection deprecation
                    audioManager.abandonAudioFocus(focusChangeListener);
                }
            }
        } catch (Exception ignored) {
        }
    }

    private void releasePlayerOnly() {
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) mediaPlayer.stop();
            } catch (Exception ignored) {
            }
            try {
                mediaPlayer.release();
            } catch (Exception ignored) {
            }
            mediaPlayer = null;
        }
    }

    private void stopForegroundSafely() {
        if (!isForeground) return;
        isForeground = false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Exception ignored) {
        }
    }

    private void registerFlipToSilenceSensor() {
        unregisterFlipToSilenceSensor();
        try {
            sensorManager = (SensorManager) getApplicationContext().getSystemService(Context.SENSOR_SERVICE);
            if (sensorManager == null) return;
            Sensor accel = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            if (accel == null) return;
            sawNotFaceDown = false;
            faceDownSinceElapsedMs = 0L;
            flipSensorRegistered = sensorManager.registerListener(
                this,
                accel,
                SensorManager.SENSOR_DELAY_GAME
            );
        } catch (Exception ignored) {
        }
    }

    private void unregisterFlipToSilenceSensor() {
        if (flipSensorRegistered && sensorManager != null) {
            try {
                sensorManager.unregisterListener(this);
            } catch (Exception ignored) {
            }
        }
        flipSensorRegistered = false;
        sawNotFaceDown = false;
        faceDownSinceElapsedMs = 0L;
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (event == null || event.sensor == null
                || event.sensor.getType() != Sensor.TYPE_ACCELEROMETER
                || event.values == null || event.values.length < 3) {
            return;
        }
        float x = event.values[0];
        float y = event.values[1];
        float z = event.values[2];

        // First require seeing the phone NOT face-down (upright / face-up / in hand)
        // so an Adhan starting while the phone is already lying face-down doesn't instantly self-cancel!
        if (z > -3.0f) {
            sawNotFaceDown = true;
            faceDownSinceElapsedMs = 0L;
            return;
        }

        boolean isFaceDown = (z < -6.0f);
        if (sawNotFaceDown && isFaceDown) {
            long now = SystemClock.elapsedRealtime();
            if (faceDownSinceElapsedMs == 0L) {
                faceDownSinceElapsedMs = now;
            } else if (now - faceDownSinceElapsedMs >= 150L) {
                stopEverythingAndFinish();
            }
        } else {
            faceDownSinceElapsedMs = 0L;
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {
    }

    private void stopEverythingAndFinish() {
        unregisterFlipToSilenceSensor();
        releasePlayerOnly();
        abandonAudioFocus();
        releaseWakeLock();
        stopForegroundSafely();
        stopSelf();
    }

    @Override
    public void onDestroy() {
        unregisterFlipToSilenceSensor();
        releasePlayerOnly();
        abandonAudioFocus();
        releaseWakeLock();
        isForeground = false;
        super.onDestroy();
    }
}

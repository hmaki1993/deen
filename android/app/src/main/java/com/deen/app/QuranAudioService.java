package com.deen.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.Icon;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * Foreground MediaPlayback Service with native Android MediaSession & MediaStyle
 * controls (Prev / Play-Pause / Next / Seek / Close) for Quran & Prophets' Stories.
 */
public class QuranAudioService extends Service {
    public static final String ACTION_START_OR_UPDATE = "com.deen.app.AUDIO_START";
    public static final String ACTION_STOP = "com.deen.app.AUDIO_STOP";
    public static final String ACTION_PLAY_PAUSE = "com.deen.app.AUDIO_PLAY_PAUSE";
    public static final String ACTION_NEXT = "com.deen.app.AUDIO_NEXT";
    public static final String ACTION_PREV = "com.deen.app.AUDIO_PREV";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_SUBTITLE = "subtitle";
    public static final String EXTRA_IS_PLAYING = "isPlaying";
    public static final String EXTRA_DURATION_MS = "durationMs";
    public static final String EXTRA_POSITION_MS = "positionMs";
    public static final String EXTRA_RATE = "rate";
    public static final String EXTRA_FROM_NOTIFICATION = "fromNotification";

    private static final String CHANNEL_ID = "deen_audio_playback_v3";
    private static final String LEGACY_CHANNEL_V1 = "deen_audio_playback";
    private static final String LEGACY_CHANNEL_V2 = "deen_audio_playback_v2";
    private static final int NOTIF_ID = 78601;

    public interface MediaControlListener {
        void onMediaAction(String action, long positionMs);
    }

    private static volatile boolean audioPlaybackActive = false;
    private static volatile boolean sessionActive = false;
    private static volatile boolean serviceRunning = false;
    private static volatile MediaControlListener mediaControlListener = null;

    public static boolean isPlaybackActive() {
        return audioPlaybackActive;
    }

    public static void markPlaybackActive(boolean active) {
        audioPlaybackActive = active;
    }

    public static boolean isSessionActive() {
        return sessionActive || audioPlaybackActive;
    }

    public static void markSessionActive(boolean active) {
        sessionActive = active;
    }

    public static boolean isServiceRunning() {
        return serviceRunning;
    }

    public static void setMediaControlListener(MediaControlListener listener) {
        mediaControlListener = listener;
    }

    static void dispatchControlFromReceiver(String action, long posMs) {
        dispatchControl(action, posMs);
    }

    private static void dispatchControl(String action, long posMs) {
        MediaControlListener listener = mediaControlListener;
        if (listener != null) {
            try {
                listener.onMediaAction(action, posMs);
            } catch (Exception ignored) {
            }
        }
    }

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private MediaSession mediaSession;
    private Bitmap albumArt;
    private boolean lastIsPlaying = false;
    private long lastDurationMs = 0L;
    private float lastRate = 1.0f;

    @Override
    public void onCreate() {
        super.onCreate();
        serviceRunning = true;
        ensureChannel();
        albumArt = loadAppArtwork();
        initMediaSession();
    }

    private Bitmap loadAppArtwork() {
        int size = 512;
        try {
            Bitmap fg = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher_foreground);
            if (fg != null) {
                Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(out);
                canvas.drawColor(ContextCompat.getColor(this, R.color.ic_launcher_background));
                int pad = -(int) (size * 0.08f);
                Rect dst = new Rect(pad, pad, size - pad, size - pad);
                Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
                canvas.drawBitmap(fg, null, dst, paint);
                fg.recycle();
                return out;
            }
        } catch (Exception ignored) {
        }
        try {
            Drawable d = getApplicationInfo().loadIcon(getPackageManager());
            if (d != null) {
                Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(out);
                d.setBounds(0, 0, size, size);
                d.draw(canvas);
                return out;
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private void initMediaSession() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) return;
        try {
            mediaSession = new MediaSession(this, "DeenMediaSession");
            mediaSession.setCallback(new MediaSession.Callback() {
                @Override
                public void onPlay() {
                    dispatchControl("play", 0L);
                }

                @Override
                public void onPause() {
                    dispatchControl("pause", 0L);
                }

                @Override
                public void onSkipToNext() {
                    dispatchControl("next", 0L);
                }

                @Override
                public void onSkipToPrevious() {
                    dispatchControl("prev", 0L);
                }

                @Override
                public void onStop() {
                    dispatchControl("stop", 0L);
                    audioPlaybackActive = false;
                    sessionActive = false;
                    releaseLocks();
                    stopForegroundSafely();
                    stopSelf();
                }

                @Override
                public void onSeekTo(long pos) {
                    long clamped = Math.max(0L, pos);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && mediaSession != null) {
                        try {
                            long actions = PlaybackState.ACTION_PLAY
                                | PlaybackState.ACTION_PAUSE
                                | PlaybackState.ACTION_PLAY_PAUSE
                                | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                                | PlaybackState.ACTION_SKIP_TO_NEXT
                                | PlaybackState.ACTION_STOP;
                            if (lastDurationMs > 0L) {
                                actions |= PlaybackState.ACTION_SEEK_TO;
                            }
                            int state = lastIsPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
                            float speed = lastIsPlaying ? Math.max(0.5f, Math.min(2.0f, lastRate)) : 0f;
                            mediaSession.setPlaybackState(
                                new PlaybackState.Builder()
                                    .setActions(actions)
                                    .setState(state, clamped, speed, SystemClock.elapsedRealtime())
                                    .build()
                            );
                        } catch (Exception ignored) {
                        }
                    }
                    dispatchControl("seek", clamped);
                }
            });
            mediaSession.setActive(true);
        } catch (Exception ignored) {
            mediaSession = null;
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_STOP.equals(action)) {
            boolean fromNotif = intent.getBooleanExtra(EXTRA_FROM_NOTIFICATION, false);
            if (fromNotif) {
                dispatchControl("stop", 0L);
            }
            audioPlaybackActive = false;
            sessionActive = false;
            releaseLocks();
            stopForegroundSafely();
            stopSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_PLAY_PAUSE.equals(action)) {
            dispatchControl("toggle", 0L);
            return START_NOT_STICKY;
        }

        if (ACTION_NEXT.equals(action)) {
            dispatchControl("next", 0L);
            return START_NOT_STICKY;
        }

        if (ACTION_PREV.equals(action)) {
            dispatchControl("prev", 0L);
            return START_NOT_STICKY;
        }

        sessionActive = true;

        String title = intent != null ? intent.getStringExtra(EXTRA_TITLE) : null;
        String subtitle = intent != null ? intent.getStringExtra(EXTRA_SUBTITLE) : null;
        boolean isPlaying = intent == null || intent.getBooleanExtra(EXTRA_IS_PLAYING, true);
        long durationMs = intent != null ? intent.getLongExtra(EXTRA_DURATION_MS, 0L) : 0L;
        long positionMs = intent != null ? intent.getLongExtra(EXTRA_POSITION_MS, 0L) : 0L;
        float rate = intent != null ? intent.getFloatExtra(EXTRA_RATE, 1.0f) : 1.0f;

        if (title == null || title.isEmpty()) title = "دين — القرآن الكريم";
        if (subtitle == null) subtitle = "";

        if (isPlaying) {
            acquireLocks();
            audioPlaybackActive = true;
        } else {
            releaseLocks();
            audioPlaybackActive = false;
        }

        updateMediaSessionState(title, subtitle, isPlaying, durationMs, positionMs, rate);
        Notification notification = buildNotification(title, subtitle, isPlaying);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIF_ID, notification);
            }
            if (!isPlaying) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_DETACH);
                } else {
                    stopForeground(false);
                }
            }
        } catch (Exception ignored) {
            audioPlaybackActive = false;
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private void updateMediaSessionState(
        String title,
        String subtitle,
        boolean isPlaying,
        long durationMs,
        long positionMs,
        float rate
    ) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP || mediaSession == null) return;
        lastIsPlaying = isPlaying;
        lastDurationMs = durationMs;
        lastRate = rate;
        try {
            MediaMetadata.Builder meta = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, subtitle)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, "دين");
            if (albumArt != null) {
                meta.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, albumArt);
                meta.putBitmap(MediaMetadata.METADATA_KEY_ART, albumArt);
                meta.putBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON, albumArt);
            }
            if (durationMs > 0L) {
                meta.putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs);
            }
            mediaSession.setMetadata(meta.build());

            long actions = PlaybackState.ACTION_PLAY
                | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_STOP;
            if (durationMs > 0L) {
                actions |= PlaybackState.ACTION_SEEK_TO;
            }
            int state = isPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
            float speed = isPlaying ? Math.max(0.5f, Math.min(2.0f, rate)) : 0f;
            PlaybackState.Builder ps = new PlaybackState.Builder()
                .setActions(actions)
                .setState(state, Math.max(0L, positionMs), speed, SystemClock.elapsedRealtime());
            mediaSession.setPlaybackState(ps.build());
        } catch (Exception ignored) {
        }
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                try { nm.deleteNotificationChannel(LEGACY_CHANNEL_V1); } catch (Exception ignored) {}
                try { nm.deleteNotificationChannel(LEGACY_CHANNEL_V2); } catch (Exception ignored) {}
                if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                    NotificationChannel channel = new NotificationChannel(
                        CHANNEL_ID,
                        "تلاوة القرآن والصوتيات",
                        NotificationManager.IMPORTANCE_LOW
                    );
                    channel.setDescription("أدوات التحكم في الصوت على شاشة القفل وستارة الإشعارات");
                    channel.setSound(null, null);
                    channel.enableVibration(false);
                    channel.setShowBadge(false);
                    channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                    nm.createNotificationChannel(channel);
                }
            }
        }
    }

    private PendingIntent makeActionPi(String action, int reqCode, boolean fromNotif) {
        Intent i = new Intent(this, QuranAudioActionReceiver.class);
        i.setPackage(getPackageName());
        i.setAction(action);
        if (fromNotif) i.putExtra(EXTRA_FROM_NOTIFICATION, true);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getBroadcast(this, reqCode, i, piFlags);
    }

    private Notification buildNotification(String title, String subtitle, boolean isPlaying) {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, launchIntent, piFlags);

        PendingIntent prevPi = makeActionPi(ACTION_PREV, 78610, false);
        PendingIntent playPausePi = makeActionPi(ACTION_PLAY_PAUSE, 78611, false);
        PendingIntent nextPi = makeActionPi(ACTION_NEXT, 78612, false);
        PendingIntent stopPi = makeActionPi(ACTION_STOP, 78613, true);

        int toggleIcon = isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play;
        String toggleLabel = isPlaying ? "إيقاف مؤقت" : "تشغيل";

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && mediaSession != null) {
            Notification.Action prevAction = new Notification.Action.Builder(
                Icon.createWithResource(this, android.R.drawable.ic_media_previous),
                "السابق",
                prevPi
            ).build();
            Notification.Action toggleAction = new Notification.Action.Builder(
                Icon.createWithResource(this, toggleIcon),
                toggleLabel,
                playPausePi
            ).build();
            Notification.Action nextAction = new Notification.Action.Builder(
                Icon.createWithResource(this, android.R.drawable.ic_media_next),
                "التالي",
                nextPi
            ).build();
            Notification.Action stopAction = new Notification.Action.Builder(
                Icon.createWithResource(this, android.R.drawable.ic_menu_close_clear_cancel),
                "إغلاق",
                stopPi
            ).build();

            Notification.MediaStyle style = new Notification.MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2);

            Notification.Builder b = new Notification.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_widget_quran)
                .setContentTitle(title)
                .setContentText(subtitle)
                .setColor(0xFFC9A84C)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setOngoing(isPlaying)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(contentIntent)
                .setDeleteIntent(stopPi)
                .setStyle(style)
                .addAction(prevAction)
                .addAction(toggleAction)
                .addAction(nextAction)
                .addAction(stopAction);

            if (albumArt != null) {
                b.setLargeIcon(albumArt);
            }
            return b.build();
        }

        NotificationCompat.Builder compat = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_widget_quran)
            .setContentTitle(title)
            .setContentText(subtitle)
            .setOngoing(isPlaying)
            .setSilent(true)
            .setColor(0xFFC9A84C)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(contentIntent)
            .setDeleteIntent(stopPi)
            .addAction(android.R.drawable.ic_media_previous, "السابق", prevPi)
            .addAction(toggleIcon, toggleLabel, playPausePi)
            .addAction(android.R.drawable.ic_media_next, "التالي", nextPi)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "إغلاق", stopPi);
        if (albumArt != null) {
            compat.setLargeIcon(albumArt);
        }
        return compat.build();
    }

    private void acquireLocks() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                if (wakeLock == null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "deen:QuranPlaybackLock");
                    wakeLock.setReferenceCounted(false);
                }
                wakeLock.acquire(3 * 60 * 60 * 1000L);
            }
        } catch (Exception ignored) {
        }

        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null && wifiLock == null) {
                int wifiMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                    : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                wifiLock = wm.createWifiLock(wifiMode, "deen:QuranWifiLock");
                wifiLock.setReferenceCounted(false);
                wifiLock.acquire();
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
        } finally {
            wakeLock = null;
        }

        try {
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
            }
        } catch (Exception ignored) {
        } finally {
            wifiLock = null;
        }
    }

    private void stopForegroundSafely() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopForegroundSafely();
        releaseLocks();
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        serviceRunning = false;
        sessionActive = false;
        audioPlaybackActive = false;
        albumArt = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && mediaSession != null) {
            try {
                mediaSession.setActive(false);
                mediaSession.release();
            } catch (Exception ignored) {
            }
            mediaSession = null;
        }
        stopForegroundSafely();
        releaseLocks();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}

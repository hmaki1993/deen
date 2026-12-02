package com.deen.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.database.ContentObserver;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Foreground service running ONLY while Open Tasbeeh mode is active:
 * 1. Keeps CPU awake with PARTIAL_WAKE_LOCK so counting works when screen is OFF.
 * 2. Shows/updates the side-edge floating counter box when screen is ON.
 * 3. Guarantees device volume stays locked while mode is active AND keeps
 *    screen-off hardware volume buttons alive on Android 14-16 / MediaTek:
 *    - Screen ON + Accessibility running: Accessibility consumes hardware keys directly
 *      (0 volume movement, 0 slider popup).
 *    - Screen OFF (or Accessibility not enabled): runs a low-CPU MODE_STREAM AudioTrack
 *      feeding sub-audible -90dBFS (±1 LSB) PCM so AudioFlinger/HAL NEVER puts the track
 *      into zero-frame standby when the screen turns off, paired with a local MediaSession
 *      (STATE_PLAYING). Any hardware volume delta is caught via VOLUME_CHANGED_ACTION +
 *      ContentObserver, counted (+1), and immediately snapped back to the locked anchor
 *      silently (flag = 0) without dropping rapid taps.
 *    - On Stop/Destroy/Reboot, restores the user's exact original volume levels.
 */
public class TasbeehService extends Service {
    public static final String ACTION_START = "com.deen.app.TASBEEH_START";
    public static final String ACTION_STOP = "com.deen.app.TASBEEH_STOP";
    public static final String ACTION_REFRESH_TOPOLOGY = "com.deen.app.TASBEEH_REFRESH_TOPOLOGY";
    private static final String ACTION_VOLUME_CHANGED = "android.media.VOLUME_CHANGED_ACTION";
    private static final String EXTRA_VOLUME_STREAM_TYPE = "android.media.EXTRA_VOLUME_STREAM_TYPE";

    private static final String CHANNEL_ID = "deen_tasbeeh_active_mode";
    private static final int NOTIF_ID = 78701;

    private final ExecutorService audioExecutor = Executors.newSingleThreadExecutor();
    private PowerManager.WakeLock wakeLock;
    private MediaSession mediaSession;
    private AudioTrack keepAliveTrack;
    private Thread keepAliveThread;
    private final AtomicBoolean keepAliveRunning = new AtomicBoolean(false);
    private AudioFocusRequest focusRequestOreo;
    private final AudioManager.OnAudioFocusChangeListener legacyFocusListener = focusChange -> {};
    private AudioManager audioManager;

    private volatile boolean screenInteractiveState = true;
    private volatile boolean mediaCaptureActive = false;
    private boolean screenReceiverRegistered = false;
    private boolean volumeWatchersRegistered = false;

    private int anchorMusicVol = -1;
    private int anchorRingVol = -1;
    private volatile long lastDeltaCountMs = 0L;

    private final TasbeehStore.Listener storeListener = () -> {
        if (!TasbeehStore.isActive(TasbeehService.this)) {
            shutdownAndStop();
            return;
        }
        renewWakeLock();
        // Always update the floating box text immediately (even while screen is off, skipping animation)
        // so the exact latest count is ALREADY rendered on Frame 0 the instant the user wakes the screen!
        TasbeehOverlayManager.getInstance().showOrUpdate(TasbeehService.this, screenInteractiveState);
        updateOngoingNotification();
    };

    private final BroadcastReceiver screenStateReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || !TasbeehStore.isActive(TasbeehService.this)) return;
            String action = intent.getAction();
            if (Intent.ACTION_SCREEN_OFF.equals(action)) {
                screenInteractiveState = false;
                audioExecutor.execute(() -> syncVolumeCaptureMode());
            } else if (Intent.ACTION_SCREEN_ON.equals(action) || Intent.ACTION_USER_PRESENT.equals(action)) {
                screenInteractiveState = true;
                // Update floating box & Home Screen widget FIRST with zero Main-Thread audio teardown stall
                TasbeehOverlayManager.getInstance().showOrUpdate(TasbeehService.this, false);
                TasbeehController.flushWidgetUpdateNow(TasbeehService.this);
                audioExecutor.execute(() -> syncVolumeCaptureMode());
            }
        }
    };

    private final BroadcastReceiver volumeChangedReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || !TasbeehStore.isActive(TasbeehService.this)) return;
            int streamType = intent.getIntExtra(EXTRA_VOLUME_STREAM_TYPE, AudioManager.STREAM_MUSIC);
            if (streamType == AudioManager.STREAM_MUSIC) {
                handleMusicVolumeCheck(true);
            } else if (streamType == AudioManager.STREAM_RING) {
                handleRingVolumeGuard();
            }
        }
    };

    private final ContentObserver volumeSettingsObserver = new ContentObserver(new Handler(Looper.getMainLooper())) {
        @Override
        public void onChange(boolean selfChange, Uri uri) {
            super.onChange(selfChange, uri);
            if (!TasbeehStore.isActive(TasbeehService.this)) return;
            if (uri != null) {
                String path = uri.toString();
                if (path.contains("volume_music")) {
                    handleMusicVolumeCheck(true);
                } else if (path.contains("volume_ring")) {
                    handleRingVolumeGuard();
                }
            }
        }
    };

    public static void notifyCaptureTopologyChanged(Context context) {
        if (context == null || !TasbeehStore.isActive(context)) return;
        try {
            Intent intent = new Intent(context, TasbeehService.class);
            intent.setAction(ACTION_REFRESH_TOPOLOGY);
            ContextCompat.startForegroundService(context, intent);
        } catch (Exception ignored) {
        }
    }

    public static void restoreOrphanedVolumeIfNeeded(Context context) {
        if (context == null || TasbeehStore.isActive(context)) return;
        AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        int savedMusic = TasbeehStore.getSavedOriginalMusicVol(context);
        if (savedMusic >= 0) {
            if (am != null) {
                try {
                    int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                    am.setStreamVolume(AudioManager.STREAM_MUSIC, Math.max(0, Math.min(savedMusic, max)), 0);
                } catch (Exception ignored) {
                }
            }
            TasbeehStore.clearSavedOriginalMusicVol(context);
        }
        int savedRing = TasbeehStore.getSavedOriginalRingVol(context);
        if (savedRing >= 0) {
            if (am != null) {
                try {
                    int max = am.getStreamMaxVolume(AudioManager.STREAM_RING);
                    am.setStreamVolume(AudioManager.STREAM_RING, Math.max(0, Math.min(savedRing, max)), 0);
                } catch (Exception ignored) {
                }
            }
            TasbeehStore.clearSavedOriginalRingVol(context);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        screenInteractiveState = queryScreenInteractive();
        ensureChannel();
        acquireOrRenewWakeLock();
        registerScreenReceiver();
        registerVolumeWatchers();
        TasbeehStore.addListener(storeListener);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;

        if (ACTION_STOP.equals(action) || !TasbeehStore.isActive(this)) {
            TasbeehStore.setActive(this, false);
            TasbeehController.flushWidgetUpdateNow(this);
            shutdownAndStop();
            return START_NOT_STICKY;
        }

        Notification notif = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIF_ID, notif);
            }
        } catch (Exception e) {
            // Never leave is_active stuck true if startForeground fails
            TasbeehStore.setActive(this, false);
            TasbeehController.flushWidgetUpdateNow(this);
            shutdownAndStop();
            return START_NOT_STICKY;
        }

        screenInteractiveState = queryScreenInteractive();
        ensureVolumeAnchorSnapshot();
        acquireOrRenewWakeLock();
        TasbeehOverlayManager.getInstance().showOrUpdate(this, false);
        TasbeehController.flushWidgetUpdateNow(this);
        audioExecutor.execute(this::syncVolumeCaptureMode);

        return START_STICKY;
    }

    private synchronized void ensureVolumeAnchorSnapshot() {
        if (audioManager == null) return;
        int savedMusic = TasbeehStore.getSavedOriginalMusicVol(this);
        if (savedMusic < 0) {
            try {
                int current = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
                TasbeehStore.saveOriginalMusicVol(this, current);
                savedMusic = current;
            } catch (Exception ignored) {
                savedMusic = 5;
            }
        }
        int maxMusic = 15;
        try {
            maxMusic = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        } catch (Exception ignored) {
        }
        if (maxMusic >= 4) {
            anchorMusicVol = Math.max(2, Math.min(maxMusic - 2, savedMusic));
        } else {
            anchorMusicVol = Math.max(0, Math.min(maxMusic, savedMusic));
        }

        int savedRing = TasbeehStore.getSavedOriginalRingVol(this);
        if (savedRing < 0) {
            try {
                int currentRing = audioManager.getStreamVolume(AudioManager.STREAM_RING);
                TasbeehStore.saveOriginalRingVol(this, currentRing);
                savedRing = currentRing;
            } catch (Exception ignored) {
                savedRing = -1;
            }
        }
        anchorRingVol = savedRing;
    }

    private synchronized void restoreOriginalVolumes() {
        if (audioManager != null) {
            int savedMusic = TasbeehStore.getSavedOriginalMusicVol(this);
            if (savedMusic >= 0) {
                try {
                    int max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                    audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, Math.max(0, Math.min(savedMusic, max)), 0);
                } catch (Exception ignored) {
                }
            }
            int savedRing = TasbeehStore.getSavedOriginalRingVol(this);
            if (savedRing >= 0) {
                try {
                    int max = audioManager.getStreamMaxVolume(AudioManager.STREAM_RING);
                    int cur = audioManager.getStreamVolume(AudioManager.STREAM_RING);
                    if (cur != savedRing) {
                        audioManager.setStreamVolume(AudioManager.STREAM_RING, Math.max(0, Math.min(savedRing, max)), 0);
                    }
                } catch (Exception ignored) {
                    // Safely ignore SecurityException if device is in DND mode
                }
            }
        }
        TasbeehStore.clearSavedOriginalMusicVol(this);
        TasbeehStore.clearSavedOriginalRingVol(this);
        anchorMusicVol = -1;
        anchorRingVol = -1;
    }

    private synchronized void handleMusicVolumeCheck(boolean allowCount) {
        if (!TasbeehStore.isActive(this) || audioManager == null) return;
        if (anchorMusicVol < 0) ensureVolumeAnchorSnapshot();
        if (anchorMusicVol < 0) return;

        int current;
        try {
            current = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
        } catch (Exception e) {
            return;
        }

        // Our own setStreamVolume(anchorMusicVol) triggers a broadcast with current == anchorMusicVol -> ignored cleanly!
        if (current == anchorMusicVol) {
            return;
        }

        int steps = Math.max(1, Math.min(5, Math.abs(current - anchorMusicVol)));

        // Immediately snap STREAM_MUSIC back to anchorMusicVol silently (flag 0 = no volume UI)
        try {
            audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, anchorMusicVol, 0);
        } catch (Exception ignored) {
        }

        // Only count via volume delta when mediaCaptureActive is responsible for presses
        // (screen OFF or AccessibilityService not enabled) to prevent any delayed double-counting on screen ON.
        long now = SystemClock.elapsedRealtime();
        if (allowCount && mediaCaptureActive && (now - lastDeltaCountMs) >= 65L) {
            lastDeltaCountMs = now;
            TasbeehController.handleHardwareCount(this, TasbeehController.SOURCE_VOLUME_DELTA, steps);
        }
    }

    private synchronized void handleRingVolumeGuard() {
        if (!TasbeehStore.isActive(this) || audioManager == null || anchorRingVol < 0) return;
        try {
            if (audioManager.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) return;
            int current = audioManager.getStreamVolume(AudioManager.STREAM_RING);
            if (current == anchorRingVol) return;

            audioManager.setStreamVolume(AudioManager.STREAM_RING, anchorRingVol, 0);

            long now = SystemClock.elapsedRealtime();
            if (mediaCaptureActive && (now - lastDeltaCountMs) >= 65L) {
                lastDeltaCountMs = now;
                TasbeehController.handleHardwareCount(this, TasbeehController.SOURCE_VOLUME_DELTA);
            }
        } catch (Exception ignored) {
            // Respect DND SecurityException on Android 7+
        }
    }

    private void syncVolumeCaptureMode() {
        if (!TasbeehStore.isActive(this)) {
            deactivateMediaSessionCapture();
            return;
        }
        boolean a11yRunning = TasbeehAccessibilityService.isRunningInstance();

        // Screen ON + Accessibility running -> AccessibilityService consumes hardware keys with 0 slider popup.
        // Screen OFF OR Accessibility not running -> engage continuous -90dBFS PCM AudioTrack + local MediaSession.
        boolean shouldUseMediaCapture = !screenInteractiveState || !a11yRunning;
        if (shouldUseMediaCapture) {
            activateMediaSessionCapture();
        } else {
            deactivateMediaSessionCapture();
        }
    }

    private synchronized void activateMediaSessionCapture() {
        if (mediaCaptureActive) return;
        ensureVolumeAnchorSnapshot();

        if (audioManager != null && anchorMusicVol >= 0) {
            try {
                if (audioManager.getStreamVolume(AudioManager.STREAM_MUSIC) != anchorMusicVol) {
                    audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, anchorMusicVol, 0);
                }
            } catch (Exception ignored) {
            }
        }

        try {
            if (audioManager != null && !audioManager.isMusicActive()) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    AudioAttributes focusAttrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build();
                    focusRequestOreo = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                        .setAudioAttributes(focusAttrs)
                        .setWillPauseWhenDucked(false)
                        .setOnAudioFocusChangeListener(legacyFocusListener)
                        .build();
                    audioManager.requestAudioFocus(focusRequestOreo);
                } else {
                    audioManager.requestAudioFocus(
                        legacyFocusListener,
                        AudioManager.STREAM_MUSIC,
                        AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
                    );
                }
            }
        } catch (Exception ignored) {
        }

        startStreamingKeepAliveAudio();

        try {
            mediaSession = new MediaSession(this, "DeenTasbeehVolumeSession");
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                mediaSession.setFlags(
                    MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
                );
            }
            AudioAttributes mediaAttrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build();
            mediaSession.setPlaybackToLocal(mediaAttrs);

            PlaybackState state = new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE)
                .setState(PlaybackState.STATE_PLAYING, 0L, 1.0f)
                .build();
            mediaSession.setPlaybackState(state);
            mediaSession.setActive(true);
            mediaCaptureActive = true;
        } catch (Exception ignored) {
        }
    }

    private synchronized void deactivateMediaSessionCapture() {
        mediaCaptureActive = false;

        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
                mediaSession.release();
            } catch (Exception ignored) {
            }
            mediaSession = null;
        }

        stopStreamingKeepAliveAudio();

        try {
            if (audioManager != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequestOreo != null) {
                    audioManager.abandonAudioFocusRequest(focusRequestOreo);
                } else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                    audioManager.abandonAudioFocus(legacyFocusListener);
                }
            }
        } catch (Exception ignored) {
        } finally {
            focusRequestOreo = null;
        }
    }

    /**
     * Streams sub-audible -90dBFS (±1 LSB) 16-bit PCM in MODE_STREAM so Android 14-16 / MediaTek
     * Audio HAL never places the track into zero-frame standby while the screen is off.
     */
    private void startStreamingKeepAliveAudio() {
        if (keepAliveRunning.getAndSet(true)) return;

        keepAliveThread = new Thread(() -> {
            final int sampleRate = 8000;
            final int minBuf = AudioTrack.getMinBufferSize(
                sampleRate,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            );
            // ~500ms chunk -> wakes CPU only twice per second -> negligible battery impact
            final int bufBytes = Math.max(minBuf, sampleRate);
            final short[] subAudibleChunk = new short[bufBytes / 2];
            for (int i = 0; i < subAudibleChunk.length; i++) {
                // ±1 LSB = -90.3 dBFS (below hardware DAC noise floor, 100% inaudible, non-zero for HAL)
                subAudibleChunk[i] = (i % 2 == 0) ? (short) 1 : (short) -1;
            }

            AudioTrack track = null;
            try {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build();
                AudioFormat format = new AudioFormat.Builder()
                    .setSampleRate(sampleRate)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build();
                track = new AudioTrack(
                    attrs,
                    format,
                    bufBytes,
                    AudioTrack.MODE_STREAM,
                    AudioManager.AUDIO_SESSION_ID_GENERATE
                );
                synchronized (TasbeehService.this) {
                    if (!keepAliveRunning.get()) {
                        track.release();
                        return;
                    }
                    keepAliveTrack = track;
                }
                track.play();

                while (keepAliveRunning.get()) {
                    int written = track.write(subAudibleChunk, 0, subAudibleChunk.length);
                    if (written < 0) {
                        break;
                    }
                }
            } catch (Exception ignored) {
            } finally {
                synchronized (TasbeehService.this) {
                    if (keepAliveTrack == track) {
                        keepAliveTrack = null;
                    }
                }
                if (track != null) {
                    try { track.stop(); } catch (Exception ignored) {}
                    try { track.release(); } catch (Exception ignored) {}
                }
            }
        }, "DeenTasbeehAudioKeepAlive");
        keepAliveThread.setPriority(Thread.MIN_PRIORITY);
        keepAliveThread.setDaemon(true);
        keepAliveThread.start();
    }

    private void stopStreamingKeepAliveAudio() {
        keepAliveRunning.set(false);
        AudioTrack trackToStop;
        synchronized (this) {
            trackToStop = keepAliveTrack;
            keepAliveTrack = null;
        }
        if (trackToStop != null) {
            try { trackToStop.pause(); } catch (Exception ignored) {}
            try { trackToStop.flush(); } catch (Exception ignored) {}
            try { trackToStop.stop(); } catch (Exception ignored) {}
        }
        if (keepAliveThread != null) {
            try {
                keepAliveThread.interrupt();
            } catch (Exception ignored) {
            }
            keepAliveThread = null;
        }
    }

    private boolean queryScreenInteractive() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            return pm == null || pm.isInteractive();
        } catch (Exception e) {
            return true;
        }
    }

    private void registerScreenReceiver() {
        if (screenReceiverRegistered) return;
        try {
            IntentFilter filter = new IntentFilter();
            filter.addAction(Intent.ACTION_SCREEN_OFF);
            filter.addAction(Intent.ACTION_SCREEN_ON);
            filter.addAction(Intent.ACTION_USER_PRESENT);
            ContextCompat.registerReceiver(this, screenStateReceiver, filter, ContextCompat.RECEIVER_EXPORTED);
            screenReceiverRegistered = true;
        } catch (Exception ignored) {
        }
    }

    private void unregisterScreenReceiver() {
        if (!screenReceiverRegistered) return;
        try {
            unregisterReceiver(screenStateReceiver);
        } catch (Exception ignored) {
        }
        screenReceiverRegistered = false;
    }

    private void registerVolumeWatchers() {
        if (volumeWatchersRegistered) return;
        try {
            IntentFilter volFilter = new IntentFilter(ACTION_VOLUME_CHANGED);
            ContextCompat.registerReceiver(this, volumeChangedReceiver, volFilter, ContextCompat.RECEIVER_EXPORTED);
            getContentResolver().registerContentObserver(
                Settings.System.CONTENT_URI,
                true,
                volumeSettingsObserver
            );
            volumeWatchersRegistered = true;
        } catch (Exception ignored) {
        }
    }

    private void unregisterVolumeWatchers() {
        if (!volumeWatchersRegistered) return;
        try {
            unregisterReceiver(volumeChangedReceiver);
        } catch (Exception ignored) {
        }
        try {
            getContentResolver().unregisterContentObserver(volumeSettingsObserver);
        } catch (Exception ignored) {
        }
        volumeWatchersRegistered = false;
    }

    private void acquireOrRenewWakeLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null && wakeLock == null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "deen:TasbeehModeWakeLock");
                wakeLock.setReferenceCounted(false);
            }
            renewWakeLock();
        } catch (Exception ignored) {
        }
    }

    private void renewWakeLock() {
        try {
            if (wakeLock != null) {
                wakeLock.acquire(6 * 60 * 60 * 1000L);
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
        } finally {
            wakeLock = null;
        }
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && nm.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "وضع التسبيح المفتوح",
                    NotificationManager.IMPORTANCE_LOW
                );
                ch.setDescription("تشغيل عداد التسبيح بأزرار الصوت في الخلفية وعند قفل الشاشة");
                ch.setSound(null, null);
                ch.enableVibration(false);
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
        }
    }

    private Notification buildNotification() {
        TasbeehStore.DhikrItem selected = TasbeehStore.getSelectedDhikr(this);
        int count = TasbeehStore.getTodayCount(this, selected.id);
        int total = TasbeehStore.getTodayTotal(this);

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        openIntent.putExtra("open_route", "#/tasbeeh");
        PendingIntent contentPi = PendingIntent.getActivity(this, 78710, openIntent, piFlags);

        Intent nextIntent = new Intent(this, TasbeehActionReceiver.class);
        nextIntent.setAction(TasbeehActionReceiver.ACTION_NOTIF_NEXT_DHIKR);
        PendingIntent nextPi = PendingIntent.getBroadcast(this, 78711, nextIntent, piFlags);

        Intent stopIntent = new Intent(this, TasbeehActionReceiver.class);
        stopIntent.setAction(TasbeehActionReceiver.ACTION_NOTIF_STOP);
        PendingIntent stopPi = PendingIntent.getBroadcast(this, 78712, stopIntent, piFlags);

        String title = selected.labelAr + " • " + count;
        String subtitle = "التسبيح بأزرار الصوت شغال • إجمالي اليوم: " + total;

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(subtitle)
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setColor(0xFFC9A84C)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(contentPi)
            .addAction(0, "الذكر التالي", nextPi)
            .addAction(0, "إيقاف", stopPi)
            .build();
    }

    private void updateOngoingNotification() {
        if (!TasbeehStore.hasNotificationPermission(this)) return;
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIF_ID, buildNotification());
            }
        } catch (Exception ignored) {
        }
    }

    private void shutdownAndStop() {
        TasbeehOverlayManager.getInstance().hide();
        deactivateMediaSessionCapture();
        restoreOriginalVolumes();
        unregisterVolumeWatchers();
        unregisterScreenReceiver();
        releaseWakeLock();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Exception ignored) {
        }
        stopSelf();
    }

    @Override
    public void onDestroy() {
        TasbeehStore.removeListener(storeListener);
        TasbeehOverlayManager.getInstance().hide();
        deactivateMediaSessionCapture();
        restoreOriginalVolumes();
        unregisterVolumeWatchers();
        unregisterScreenReceiver();
        releaseWakeLock();
        try {
            audioExecutor.shutdownNow();
        } catch (Exception ignored) {
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}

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
import android.hardware.display.DisplayManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.VolumeProvider;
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
import android.view.Display;
import android.view.KeyEvent;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Crash-proof, ultra-low-latency Foreground Service for Open Tasbeeh mode:
 * - Always calls startForeground() BEFORE any stopSelf() branch (eliminates ForegroundServiceDidNotStartInTimeException
 *   so Android 14-16 NEVER marks TasbeehAccessibilityService as crashed!).
 * - Deactivates MediaSession whenever TasbeehAccessibilityService OR MainActivity has key capture,
 *   guaranteeing 0% system volume bar popup on screen-on!
 * - Uses VolumeProvider(VOLUME_CONTROL_RELATIVE) + -90dBFS PCM AudioTrack on screen-off for <1ms lossless
 *   pocket counting without mutating STREAM_MUSIC, with passive volume-delta fallback.
 * - Coalesces ongoing notification updates to once per 1.5s so NotificationManager never rate-limits rapid taps.
 */
public class TasbeehService extends Service {
    public static final String ACTION_START = "com.deen.app.TASBEEH_START";
    public static final String ACTION_STOP = "com.deen.app.TASBEEH_STOP";
    public static final String ACTION_REFRESH_TOPOLOGY = "com.deen.app.TASBEEH_REFRESH_TOPOLOGY";
    private static final long[] SCREEN_OFF_PROMOTE_DELAYS_MS = { 180L, 650L, 1400L, 2800L };
    private static final String ACTION_VOLUME_CHANGED = "android.media.VOLUME_CHANGED_ACTION";
    private static final String EXTRA_VOLUME_STREAM_TYPE = "android.media.EXTRA_VOLUME_STREAM_TYPE";
    private static final String EXTRA_VOLUME_STREAM_VALUE = "android.media.EXTRA_VOLUME_STREAM_VALUE";
    private static final String EXTRA_PREV_VOLUME_STREAM_VALUE = "android.media.EXTRA_PREV_VOLUME_STREAM_VALUE";

    private static final String CHANNEL_ID = "deen_tasbeeh_active_mode";
    private static final int NOTIF_ID = 78701;
    private static final long MIN_FGS_SETTLE_MS = 450L;

    private static volatile TasbeehService activeInstance = null;
    private static volatile long foregroundEstablishedElapsedMs = 0L;
    private static volatile long pendingStartDispatchedElapsedMs = 0L;
    private static volatile boolean stopRequestedFlag = false;

    public static void startSafe(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        stopRequestedFlag = false;
        TasbeehService inst = activeInstance;
        if (inst != null && foregroundEstablishedElapsedMs > 0L) {
            inst.cancelPendingStop();
            Intent svcIntent = new Intent(appCtx, TasbeehService.class);
            svcIntent.setAction(ACTION_START);
            try {
                appCtx.startService(svcIntent);
            } catch (Exception ignored) {
            }
            return;
        }
        long now = SystemClock.elapsedRealtime();
        if (pendingStartDispatchedElapsedMs > 0L && (now - pendingStartDispatchedElapsedMs) < 1500L) {
            return;
        }
        Intent svcIntent = new Intent(appCtx, TasbeehService.class);
        svcIntent.setAction(ACTION_START);
        pendingStartDispatchedElapsedMs = now;
        try {
            ContextCompat.startForegroundService(appCtx, svcIntent);
        } catch (Exception e) {
            pendingStartDispatchedElapsedMs = 0L;
            throw e;
        }
    }

    public static void stopSafe(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        stopRequestedFlag = true;
        TasbeehService inst = activeInstance;
        if (inst != null) {
            inst.scheduleSafeStop();
            return;
        }
        // NEVER call stopService() while a startForegroundService() is in-flight (< 8s):
        // onCreate/onStartCommand will satisfy startForeground() first and then stop cleanly!
        long now = SystemClock.elapsedRealtime();
        if (pendingStartDispatchedElapsedMs > 0L && (now - pendingStartDispatchedElapsedMs) < 8_000L) {
            return;
        }
        try {
            Intent svcIntent = new Intent(appCtx, TasbeehService.class);
            svcIntent.setAction(ACTION_STOP);
            appCtx.stopService(svcIntent);
        } catch (Exception ignored) {
        }
    }

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService audioExecutor = Executors.newSingleThreadExecutor();
    private PowerManager.WakeLock wakeLock;
    private MediaSession mediaSession;
    private AudioTrack keepAliveTrack;
    private Thread keepAliveThread;
    private final AtomicBoolean keepAliveRunning = new AtomicBoolean(false);
    private AudioFocusRequest focusRequestOreo;
    private final AudioManager.OnAudioFocusChangeListener legacyFocusListener = focusChange -> {};
    private AudioManager audioManager;
    private DisplayManager displayManager;

    private PendingIntent cachedContentPi;
    private PendingIntent cachedNextPi;
    private PendingIntent cachedStopPi;

    private volatile boolean screenInteractiveState = true;
    private volatile boolean mediaCaptureActive = false;
    private volatile long lastWakeLockRenewMs = 0L;
    private boolean screenReceiverRegistered = false;
    private boolean displayListenerRegistered = false;
    private boolean volumeWatchersRegistered = false;
    private Runnable pendingNotifUpdate = null;
    private final java.util.List<Runnable> pendingPromoteRunnables = new java.util.ArrayList<>();

    private int anchorMusicVol = -1;
    private int anchorRingVol = -1;
    private volatile long lastDeltaCountMs = 0L;
    private volatile int lastDeltaKeyCode = 0;
    private volatile boolean pendingProgrammaticMusicSnap = false;
    private volatile long lastProgrammaticMusicSnapMs = 0L;
    private volatile long lastMusicBroadcastHandledMs = 0L;
    private volatile long lastRemoteVolumeProviderHitMs = 0L;

    private final Runnable deferredStopRunnable = () -> {
        if (stopRequestedFlag || !TasbeehStore.isActive(TasbeehService.this)) {
            shutdownAndStop();
        }
    };

    private void cancelPendingStop() {
        mainHandler.removeCallbacks(deferredStopRunnable);
    }

    private void scheduleSafeStop() {
        mainHandler.removeCallbacks(deferredStopRunnable);
        long established = foregroundEstablishedElapsedMs;
        long elapsed = established > 0L ? Math.max(0L, SystemClock.elapsedRealtime() - established) : 0L;
        long delayMs = Math.max(0L, MIN_FGS_SETTLE_MS - elapsed);
        if (delayMs == 0L && established > 0L) {
            shutdownAndStop();
        } else {
            mainHandler.postDelayed(deferredStopRunnable, Math.max(MIN_FGS_SETTLE_MS, delayMs));
        }
    }

    private boolean ensureForegroundStarted() {
        Notification notif = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIF_ID, notif);
            }
            if (foregroundEstablishedElapsedMs == 0L) {
                foregroundEstablishedElapsedMs = SystemClock.elapsedRealtime();
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private final TasbeehStore.Listener storeListener = () -> {
        if (!TasbeehStore.isActive(TasbeehService.this)) {
            scheduleSafeStop();
            return;
        }
        TasbeehOverlayManager.getInstance().showOrUpdate(TasbeehService.this, false);
        updateOngoingNotificationNow();
    };

    private final TasbeehStore.TickListener tickListener = result -> {
        if (!TasbeehStore.isActive(TasbeehService.this)) return;
        long now = SystemClock.elapsedRealtime();
        if ((now - lastWakeLockRenewMs) > 60_000L) {
            renewWakeLock();
        }
        scheduleCoalescedNotificationUpdate();
    };

    private final DisplayManager.DisplayListener displayListener = new DisplayManager.DisplayListener() {
        @Override
        public void onDisplayAdded(int displayId) {}

        @Override
        public void onDisplayRemoved(int displayId) {}

        @Override
        public void onDisplayChanged(int displayId) {
            if (displayId != Display.DEFAULT_DISPLAY || !TasbeehStore.isActive(TasbeehService.this)) return;
            boolean nowInteractive = queryScreenInteractive();
            if (nowInteractive != screenInteractiveState) {
                screenInteractiveState = nowInteractive;
                if (!nowInteractive) {
                    renewWakeLock();
                    audioExecutor.execute(TasbeehService.this::syncVolumeCaptureMode);
                    scheduleScreenOffSessionPromotions();
                } else {
                    cancelScreenOffPromotions();
                    TasbeehOverlayManager.getInstance().showOrUpdate(TasbeehService.this, false);
                    audioExecutor.execute(TasbeehService.this::syncVolumeCaptureMode);
                }
            }
        }
    };

    private final BroadcastReceiver screenStateReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || !TasbeehStore.isActive(TasbeehService.this)) return;
            String action = intent.getAction();
            if (Intent.ACTION_SCREEN_OFF.equals(action)) {
                screenInteractiveState = false;
                renewWakeLock();
                audioExecutor.execute(TasbeehService.this::syncVolumeCaptureMode);
                scheduleScreenOffSessionPromotions();
            } else if (Intent.ACTION_SCREEN_ON.equals(action) || Intent.ACTION_USER_PRESENT.equals(action)) {
                screenInteractiveState = true;
                cancelScreenOffPromotions();
                TasbeehOverlayManager.getInstance().showOrUpdate(TasbeehService.this, false);
                TasbeehController.flushWidgetUpdateNow(TasbeehService.this);
                audioExecutor.execute(TasbeehService.this::syncVolumeCaptureMode);
            }
        }
    };

    private final BroadcastReceiver volumeChangedReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || !TasbeehStore.isActive(TasbeehService.this)) return;
            int streamType = intent.getIntExtra(EXTRA_VOLUME_STREAM_TYPE, AudioManager.STREAM_MUSIC);
            if (streamType == AudioManager.STREAM_MUSIC) {
                int newVol = intent.getIntExtra(EXTRA_VOLUME_STREAM_VALUE, -1);
                int prevVol = intent.getIntExtra(EXTRA_PREV_VOLUME_STREAM_VALUE, -1);
                handleMusicVolumeBroadcast(newVol, prevVol);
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
                    // Only fall back to polling Settings if VOLUME_CHANGED_ACTION broadcast didn't just handle it
                    long now = SystemClock.elapsedRealtime();
                    if ((now - lastMusicBroadcastHandledMs) > 250L && !pendingProgrammaticMusicSnap) {
                        handleMusicVolumeCheck(true);
                    }
                } else if (path.contains("volume_ring")) {
                    handleRingVolumeGuard();
                }
            }
        }
    };

    /**
     * Crash-proof in-memory topology refresh: NEVER calls Context.startForegroundService()
     * (prevents ForegroundServiceDidNotStartInTimeException when Accessibility connects/disconnects).
     */
    public static void notifyCaptureTopologyChanged(Context context) {
        TasbeehService inst = activeInstance;
        if (inst != null) {
            inst.refreshTopologyFromSignal();
        }
    }

    private void refreshTopologyFromSignal() {
        if (!TasbeehStore.isActive(this)) return;
        screenInteractiveState = queryScreenInteractive();
        try {
            audioExecutor.execute(this::syncVolumeCaptureMode);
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
        activeInstance = this;
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        displayManager = (DisplayManager) getSystemService(Context.DISPLAY_SERVICE);
        screenInteractiveState = queryScreenInteractive();
        ensureChannel();
        initPendingIntentsOnce();
        // Satisfy Android 12-16 startForegroundService() contract immediately onCreate
        ensureForegroundStarted();
        acquireOrRenewWakeLock();
        registerScreenReceiver();
        registerVolumeWatchers();
        TasbeehStore.addListener(storeListener);
        TasbeehStore.addTickListener(tickListener);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // ALWAYS satisfy Android 12-16 startForegroundService() contract FIRST before any stopSelf() branch!
        boolean fgOk = ensureForegroundStarted();
        pendingStartDispatchedElapsedMs = 0L;
        if (!fgOk) {
            TasbeehStore.setActive(this, false);
            TasbeehController.flushWidgetUpdateNow(this);
            scheduleSafeStop();
            return START_NOT_STICKY;
        }

        String action = intent != null ? intent.getAction() : null;
        if (stopRequestedFlag || ACTION_STOP.equals(action) || !TasbeehStore.isActive(this)) {
            TasbeehStore.setActive(this, false);
            TasbeehController.flushWidgetUpdateNow(this);
            scheduleSafeStop();
            return START_NOT_STICKY;
        }
        cancelPendingStop();

        screenInteractiveState = queryScreenInteractive();
        acquireOrRenewWakeLock();
        TasbeehOverlayManager.getInstance().showOrUpdate(this, false);
        audioExecutor.execute(() -> {
            ensureVolumeAnchorSnapshot();
            syncVolumeCaptureMode();
        });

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
        anchorMusicVol = Math.max(0, Math.min(maxMusic, savedMusic));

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
                    int cur = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
                    int target = Math.max(0, Math.min(savedMusic, max));
                    if (cur != target) {
                        audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0);
                    }
                } catch (Exception ignored) {
                }
            }
            int savedRing = TasbeehStore.getSavedOriginalRingVol(this);
            if (savedRing >= 0) {
                try {
                    int max = audioManager.getStreamMaxVolume(AudioManager.STREAM_RING);
                    int cur = audioManager.getStreamVolume(AudioManager.STREAM_RING);
                    int target = Math.max(0, Math.min(savedRing, max));
                    if (cur != target) {
                        audioManager.setStreamVolume(AudioManager.STREAM_RING, target, 0);
                    }
                } catch (Exception ignored) {
                }
            }
        }
        TasbeehStore.clearSavedOriginalMusicVol(this);
        TasbeehStore.clearSavedOriginalRingVol(this);
        anchorMusicVol = -1;
        anchorRingVol = -1;
    }

    private void setMusicVolumeProgrammatically(int targetVol) {
        if (audioManager == null) return;
        pendingProgrammaticMusicSnap = true;
        lastProgrammaticMusicSnapMs = SystemClock.elapsedRealtime();
        try {
            audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, targetVol, 0);
        } catch (Exception ignored) {
            pendingProgrammaticMusicSnap = false;
        }
    }

    private synchronized void handleMusicVolumeBroadcast(int newVol, int prevVol) {
        if (!TasbeehStore.isActive(this) || !mediaCaptureActive || audioManager == null) return;
        if ((SystemClock.elapsedRealtime() - lastRemoteVolumeProviderHitMs) < 300L) return;

        if (anchorMusicVol < 0) ensureVolumeAnchorSnapshot();
        if (anchorMusicVol < 0) return;

        if (newVol < 0 || prevVol < 0) {
            handleMusicVolumeCheck(true);
            return;
        }

        long now = SystemClock.elapsedRealtime();
        int maxMusic = 15;
        try {
            int reportedMax = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            if (reportedMax > 0) {
                maxMusic = reportedMax;
            }
        } catch (Exception ignored) {
        }

        if (pendingProgrammaticMusicSnap && (now - lastProgrammaticMusicSnapMs) > 400L) {
            pendingProgrammaticMusicSnap = false;
        }

        TasbeehCountPolicy.VolumeDeltaDecision decision = TasbeehCountPolicy.classifyVolumeBroadcast(
            newVol,
            prevVol,
            anchorMusicVol,
            maxMusic,
            pendingProgrammaticMusicSnap,
            lastProgrammaticMusicSnapMs,
            now,
            lastDeltaKeyCode,
            lastDeltaCountMs
        );

        if (decision.ignoreAsOwnSnap) {
            pendingProgrammaticMusicSnap = false;
            lastMusicBroadcastHandledMs = now;
            return;
        }

        lastMusicBroadcastHandledMs = now;
        if (!decision.shouldCount) {
            return;
        }

        // Only snap back if the live stream volume is still away from anchorMusicVol.
        // If rapid Up->Down already returned it to anchorMusicVol, skip setStreamVolume so
        // pendingProgrammaticMusicSnap does NOT swallow the queued Down broadcast!
        try {
            int liveCur = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
            if (liveCur != anchorMusicVol) {
                setMusicVolumeProgrammatically(anchorMusicVol);
            }
        } catch (Exception ignored) {
        }

        lastDeltaCountMs = now;
        lastDeltaKeyCode = decision.keyCode;
        TasbeehController.handleHardwareCount(
            this,
            TasbeehController.SOURCE_VOLUME_DELTA,
            decision.steps,
            decision.keyCode
        );
    }

    private synchronized void handleMusicVolumeCheck(boolean allowCount) {
        if (!TasbeehStore.isActive(this) || !mediaCaptureActive || audioManager == null) return;
        if ((SystemClock.elapsedRealtime() - lastRemoteVolumeProviderHitMs) < 300L) return;

        if (anchorMusicVol < 0) ensureVolumeAnchorSnapshot();
        if (anchorMusicVol < 0) return;

        int current;
        try {
            current = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
        } catch (Exception e) {
            return;
        }

        if (current == anchorMusicVol) {
            return;
        }

        int keyCode = current > anchorMusicVol ? KeyEvent.KEYCODE_VOLUME_UP : KeyEvent.KEYCODE_VOLUME_DOWN;
        int steps = Math.max(1, Math.min(5, Math.abs(current - anchorMusicVol)));

        setMusicVolumeProgrammatically(anchorMusicVol);

        long now = SystemClock.elapsedRealtime();
        boolean sameKey = (lastDeltaKeyCode == 0 || lastDeltaKeyCode == keyCode);
        if (allowCount && (!sameKey || (now - lastDeltaCountMs) >= 25L)) {
            lastDeltaCountMs = now;
            lastDeltaKeyCode = keyCode;
            TasbeehController.handleHardwareCount(this, TasbeehController.SOURCE_VOLUME_DELTA, steps, keyCode);
        }
    }

    private synchronized void handleRingVolumeGuard() {
        if (!TasbeehStore.isActive(this) || !mediaCaptureActive || audioManager == null || anchorRingVol < 0) return;
        try {
            if (audioManager.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) return;
            int current = audioManager.getStreamVolume(AudioManager.STREAM_RING);
            if (current == anchorRingVol) return;

            int keyCode = current > anchorRingVol ? KeyEvent.KEYCODE_VOLUME_UP : KeyEvent.KEYCODE_VOLUME_DOWN;
            audioManager.setStreamVolume(AudioManager.STREAM_RING, anchorRingVol, 0);

            long now = SystemClock.elapsedRealtime();
            if ((now - lastDeltaCountMs) >= 35L) {
                lastDeltaCountMs = now;
                TasbeehController.handleHardwareCount(this, TasbeehController.SOURCE_VOLUME_DELTA, 1, keyCode);
            }
        } catch (Exception ignored) {
        }
    }

    private void cancelScreenOffPromotions() {
        synchronized (pendingPromoteRunnables) {
            for (Runnable r : pendingPromoteRunnables) {
                mainHandler.removeCallbacks(r);
            }
            pendingPromoteRunnables.clear();
        }
    }

    private void scheduleScreenOffSessionPromotions() {
        cancelScreenOffPromotions();
        if (!audioExecutor.isShutdown()) {
            try {
                audioExecutor.execute(this::promoteMediaSessionToTop);
            } catch (Exception ignored) {
            }
        }
        synchronized (pendingPromoteRunnables) {
            for (long delayMs : SCREEN_OFF_PROMOTE_DELAYS_MS) {
                Runnable task = () -> {
                    if (!TasbeehStore.isActive(this) || screenInteractiveState) return;
                    if (!audioExecutor.isShutdown()) {
                        try {
                            audioExecutor.execute(this::promoteMediaSessionToTop);
                        } catch (Exception ignored) {
                        }
                    }
                };
                pendingPromoteRunnables.add(task);
                mainHandler.postDelayed(task, delayMs);
            }
        }
    }

    private synchronized void promoteMediaSessionToTop() {
        if (!TasbeehStore.isActive(this)) return;
        if (screenInteractiveState && MainActivity.isForegroundCaptureReady()) return;
        if (!mediaCaptureActive || mediaSession == null) {
            activateMediaSessionCapture();
            return;
        }
        ensureSilentDeepBufferKeepAlivePlaying();
        renewWakeLock();
        try {
            long now = SystemClock.elapsedRealtime();
            long actions = PlaybackState.ACTION_PLAY
                | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE;
            mediaSession.setPlaybackState(
                new PlaybackState.Builder()
                    .setActions(actions)
                    .setState(PlaybackState.STATE_PAUSED, 0L, 0.0f, now)
                    .build()
            );
            mediaSession.setPlaybackState(
                new PlaybackState.Builder()
                    .setActions(actions)
                    .setState(PlaybackState.STATE_PLAYING, 0L, 1.0f, now + 1L)
                    .build()
            );
            mediaSession.setActive(true);
            android.util.Log.w("DeenTasbeeh", "Promoted DeenTasbeehVolumeSession to top of MediaSessionStack");
        } catch (Exception e) {
            android.util.Log.w("DeenTasbeeh", "promoteMediaSessionToTop failed: " + e.getMessage());
        }
    }

    private void syncVolumeCaptureMode() {
        if (!TasbeehStore.isActive(this)) {
            deactivateMediaSessionCapture();
            return;
        }
        boolean directKeyInterceptReady = screenInteractiveState
            && MainActivity.isForegroundCaptureReady();

        // When Screen is ON and MainActivity is active, hardware keys are
        // intercepted directly at Window level (0ms latency, 0% system volume bar!).
        // When Screen is OFF (or outside app), activate VolumeProvider + sub-audible AudioTrack.
        if (!directKeyInterceptReady) {
            if (!mediaCaptureActive) {
                activateMediaSessionCapture();
            } else if (!screenInteractiveState) {
                promoteMediaSessionToTop();
            } else {
                ensureSilentDeepBufferKeepAlivePlaying();
            }
        } else {
            deactivateMediaSessionCapture();
        }
    }

    @SuppressWarnings("deprecation")
    private synchronized void activateMediaSessionCapture() {
        if (mediaCaptureActive) return;
        ensureVolumeAnchorSnapshot();

        // 1. Start zero-gain 48kHz MODE_STATIC deep-buffer keep-alive track (USAGE_MEDIA + CONTENT_TYPE_SONIFICATION)
        //    WITHOUT calling requestAudioFocus(), so PhoneWindowManager keeps hardware volume buttons active in
        //    deep Doze while MediaSessionService routes volume presses directly to our Remote VolumeProvider
        //    via Binder IPC (0ms latency, ZERO volume bar, ZERO 15-step ceiling clipping).
        startSilentDeepBufferKeepAlive();

        try {
            mediaSession = new MediaSession(this, "DeenTasbeehVolumeSession");
            mediaSession.setFlags(
                MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
            );
            mediaSession.setCallback(new MediaSession.Callback() {
                @Override
                public boolean onMediaButtonEvent(Intent mediaButtonIntent) {
                    if (mediaButtonIntent != null) {
                        KeyEvent ke = mediaButtonIntent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
                        if (ke != null && ke.getAction() == KeyEvent.ACTION_DOWN && ke.getRepeatCount() == 0) {
                            int kc = ke.getKeyCode();
                            if (kc == KeyEvent.KEYCODE_VOLUME_UP || kc == KeyEvent.KEYCODE_VOLUME_DOWN) {
                                lastRemoteVolumeProviderHitMs = SystemClock.elapsedRealtime();
                                TasbeehController.handleHardwareCount(
                                    TasbeehService.this,
                                    TasbeehController.SOURCE_VOLUME_DELTA,
                                    1,
                                    kc
                                );
                                return true;
                            }
                        }
                    }
                    return super.onMediaButtonEvent(mediaButtonIntent);
                }
            }, mainHandler);

            PlaybackState state = new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE)
                .setState(PlaybackState.STATE_PLAYING, 0L, 1.0f, SystemClock.elapsedRealtime())
                .build();
            mediaSession.setPlaybackState(state);

            VolumeProvider vp = new VolumeProvider(VolumeProvider.VOLUME_CONTROL_RELATIVE, 100, 50) {
                @Override
                public void onAdjustVolume(int direction) {
                    if (direction == 0 || !TasbeehStore.isActive(TasbeehService.this)) return;
                    setCurrentVolume(50);
                    lastRemoteVolumeProviderHitMs = SystemClock.elapsedRealtime();
                    int kc = direction > 0 ? KeyEvent.KEYCODE_VOLUME_UP : KeyEvent.KEYCODE_VOLUME_DOWN;
                    TasbeehController.handleHardwareCount(
                        TasbeehService.this,
                        TasbeehController.SOURCE_VOLUME_DELTA,
                        1,
                        kc
                    );
                }
            };
            mediaSession.setPlaybackToRemote(vp);
            mediaSession.setActive(true);
            mediaCaptureActive = true;
            android.util.Log.w("DeenTasbeeh", "Activated Remote VolumeProvider + 0-gain deep_buffer AudioTrack");
        } catch (Exception e) {
            android.util.Log.w("DeenTasbeeh", "Remote VolumeProvider failed: " + e.getMessage());
        }
    }

    private synchronized void deactivateMediaSessionCapture() {
        cancelScreenOffPromotions();
        mediaCaptureActive = false;
        pendingProgrammaticMusicSnap = false;

        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
                mediaSession.release();
            } catch (Exception ignored) {
            }
            mediaSession = null;
        }

        stopSilentDeepBufferKeepAlive();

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

    private synchronized void ensureSilentDeepBufferKeepAlivePlaying() {
        if (keepAliveTrack != null
            && keepAliveTrack.getState() == AudioTrack.STATE_INITIALIZED
            && keepAliveTrack.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) {
            return;
        }
        stopSilentDeepBufferKeepAlive();
        startSilentDeepBufferKeepAlive();
    }

    private void startSilentDeepBufferKeepAlive() {
        if (keepAliveTrack != null) return;
        try {
            final int sampleRate = 48000;
            final int numFrames = sampleRate / 2; // 0.5s zeroed stereo PCM16 static buffer -> 0% CPU deep_buffer
            final int byteCount = numFrames * 4;
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build();
            AudioFormat format = new AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(sampleRate)
                .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
                .build();
            AudioTrack.Builder builder = new AudioTrack.Builder()
                .setAudioAttributes(attrs)
                .setAudioFormat(format)
                .setBufferSizeInBytes(byteCount)
                .setTransferMode(AudioTrack.MODE_STATIC);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                builder.setPerformanceMode(AudioTrack.PERFORMANCE_MODE_POWER_SAVING);
            }
            AudioTrack track = builder.build();
            byte[] silence = new byte[byteCount];
            track.write(silence, 0, silence.length);
            track.setLoopPoints(0, numFrames, -1);
            track.setVolume(0.01f);
            track.play();
            keepAliveTrack = track;
            keepAliveRunning.set(true);
            android.util.Log.w("DeenTasbeeh", "Started silent deep_buffer AudioTrack keep-alive");
        } catch (Exception e) {
            android.util.Log.w("DeenTasbeeh", "Failed to start silent AudioTrack keep-alive: " + e.getMessage());
            stopSilentDeepBufferKeepAlive();
        }
    }

    private void stopSilentDeepBufferKeepAlive() {
        keepAliveRunning.set(false);
        AudioTrack trackToStop = keepAliveTrack;
        keepAliveTrack = null;
        if (trackToStop != null) {
            try { trackToStop.pause(); } catch (Exception ignored) {}
            try { trackToStop.stop(); } catch (Exception ignored) {}
            try { trackToStop.release(); } catch (Exception ignored) {}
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
            if (displayManager != null) {
                Display d = displayManager.getDisplay(Display.DEFAULT_DISPLAY);
                if (d != null && d.getState() != Display.STATE_ON) {
                    return false;
                }
            }
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            return pm == null || pm.isInteractive();
        } catch (Exception e) {
            return true;
        }
    }

    private void registerScreenReceiver() {
        if (!screenReceiverRegistered) {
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
        if (!displayListenerRegistered && displayManager != null) {
            try {
                displayManager.registerDisplayListener(displayListener, mainHandler);
                displayListenerRegistered = true;
            } catch (Exception ignored) {
            }
        }
    }

    private void unregisterScreenReceiver() {
        if (screenReceiverRegistered) {
            try {
                unregisterReceiver(screenStateReceiver);
            } catch (Exception ignored) {
            }
            screenReceiverRegistered = false;
        }
        if (displayListenerRegistered && displayManager != null) {
            try {
                displayManager.unregisterDisplayListener(displayListener);
            } catch (Exception ignored) {
            }
            displayListenerRegistered = false;
        }
    }

    private void registerVolumeWatchers() {
        if (volumeWatchersRegistered) return;
        try {
            IntentFilter volFilter = new IntentFilter(ACTION_VOLUME_CHANGED);
            ContextCompat.registerReceiver(this, volumeChangedReceiver, volFilter, ContextCompat.RECEIVER_EXPORTED);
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
                // Bounded 45-minute WakeLock (renewed automatically on every count) prevents accidental 6-hour battery drain
                wakeLock.acquire(45 * 60 * 1000L);
                lastWakeLockRenewMs = SystemClock.elapsedRealtime();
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

    private void initPendingIntentsOnce() {
        if (cachedContentPi != null) return;
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        openIntent.putExtra("open_route", "#/tasbeeh");
        cachedContentPi = PendingIntent.getActivity(this, 78710, openIntent, piFlags);

        Intent nextIntent = new Intent(this, TasbeehActionReceiver.class);
        nextIntent.setAction(TasbeehActionReceiver.ACTION_NOTIF_NEXT_DHIKR);
        cachedNextPi = PendingIntent.getBroadcast(this, 78711, nextIntent, piFlags);

        Intent stopIntent = new Intent(this, TasbeehActionReceiver.class);
        stopIntent.setAction(TasbeehActionReceiver.ACTION_NOTIF_STOP);
        cachedStopPi = PendingIntent.getBroadcast(this, 78712, stopIntent, piFlags);
    }

    private Notification buildNotification() {
        initPendingIntentsOnce();
        TasbeehStore.DhikrItem selected = TasbeehStore.getSelectedDhikr(this);
        int count = TasbeehStore.getTodayCount(this, selected.id);
        int total = TasbeehStore.getTodayTotal(this);

        String title = selected.labelAr + " • " + count;
        String subtitle = "التسبيح بأزرار الصوت شغال • إجمالي اليوم: " + total;

        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(subtitle)
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setColor(0xFFC9A84C)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(cachedContentPi)
            .addAction(0, "الذكر التالي", cachedNextPi)
            .addAction(0, "إيقاف", cachedStopPi);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            b.setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE);
        }
        return b.build();
    }

    private void scheduleCoalescedNotificationUpdate() {
        if (!TasbeehStore.hasNotificationPermission(this)) return;
        if (pendingNotifUpdate != null) return;
        pendingNotifUpdate = () -> {
            pendingNotifUpdate = null;
            updateOngoingNotificationNow();
        };
        mainHandler.postDelayed(pendingNotifUpdate, 1500L);
    }

    private void updateOngoingNotificationNow() {
        if (pendingNotifUpdate != null) {
            mainHandler.removeCallbacks(pendingNotifUpdate);
            pendingNotifUpdate = null;
        }
        if (!TasbeehStore.isActive(this) || !TasbeehStore.hasNotificationPermission(this)) return;
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIF_ID, buildNotification());
            }
        } catch (Exception ignored) {
        }
    }

    private void shutdownAndStop() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        cancelScreenOffPromotions();
        if (pendingNotifUpdate != null) {
            mainHandler.removeCallbacks(pendingNotifUpdate);
            pendingNotifUpdate = null;
        }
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
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        cancelPendingStop();
        cancelScreenOffPromotions();
        if (activeInstance == this) {
            activeInstance = null;
        }
        foregroundEstablishedElapsedMs = 0L;
        pendingStartDispatchedElapsedMs = 0L;
        if (pendingNotifUpdate != null) {
            mainHandler.removeCallbacks(pendingNotifUpdate);
            pendingNotifUpdate = null;
        }
        TasbeehStore.removeListener(storeListener);
        TasbeehStore.removeTickListener(tickListener);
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

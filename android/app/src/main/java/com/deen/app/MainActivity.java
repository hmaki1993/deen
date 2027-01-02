package com.deen.app;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends BridgeActivity {

    private static class PendingWebPermission {
        final PermissionRequest request;
        final AtomicBoolean resolved = new AtomicBoolean(false);

        PendingWebPermission(PermissionRequest request) {
            this.request = request;
        }

        void grantSafely() {
            if (resolved.compareAndSet(false, true)) {
                try {
                    request.grant(request.getResources());
                } catch (IllegalStateException ignored) {
                    // Request was already cancelled or settled by WebView
                }
            }
        }

        void denySafely() {
            if (resolved.compareAndSet(false, true)) {
                try {
                    request.deny();
                } catch (IllegalStateException ignored) {
                    // Request was already cancelled or settled by WebView
                }
            }
        }
    }

    private PendingWebPermission activeWebPermission = null;
    private ActivityResultLauncher<String[]> safePermissionLauncher;
    private static volatile boolean foregroundWindowFocused = false;
    private boolean webViewPausedInBackground = false;
    private long lastResumeEventMs = 0L;
    private Boolean lastAppliedLightSystemBars = null;
    private int lastInsetTop = -1;
    private int lastInsetBottom = -1;
    private int lastInsetLeft = -1;
    private int lastInsetRight = -1;
    private Runnable pendingInsetDispatch = null;
    private static volatile String pendingRouteHash = null;
    private static java.lang.ref.WeakReference<MainActivity> activeInstance = new java.lang.ref.WeakReference<>(null);

    public static String consumePendingRoute() {
        String r = pendingRouteHash;
        pendingRouteHash = null;
        return r != null ? r : "";
    }

    public static void resumeWebViewForMedia() {
        MainActivity ma = activeInstance.get();
        if (ma != null && !ma.isFinishing() && !ma.isDestroyed()) {
            ma.runOnUiThread(ma::resumeWebViewIfPaused);
        }
    }

    public static boolean isForegroundCaptureReady() {
        return foregroundWindowFocused;
    }

    public static boolean isTabletDevice(android.content.Context ctx) {
        if (ctx == null) return false;
        return ctx.getResources().getConfiguration().smallestScreenWidthDp >= 600;
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        androidx.core.splashscreen.SplashScreen.installSplashScreen(this);
        activeInstance = new java.lang.ref.WeakReference<>(this);
        registerPlugin(VolumeControl.class);
        registerPlugin(DeenSystemPlugin.class);
        registerPlugin(TasbeehPlugin.class);

        safePermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestMultiplePermissions(),
            (Map<String, Boolean> results) -> {
                PendingWebPermission pending = activeWebPermission;
                activeWebPermission = null;
                if (pending == null) return;

                boolean allGranted = !results.isEmpty();
                for (Boolean granted : results.values()) {
                    if (!Boolean.TRUE.equals(granted)) {
                        allGranted = false;
                        break;
                    }
                }
                if (allGranted) {
                    pending.grantSafely();
                } else {
                    pending.denySafely();
                }
            }
        );

        super.onCreate(savedInstanceState);
        // Allow free rotation on tablets; keep phones cleanly in Portrait except Mushaf landscape mode
        setRequestedOrientation(
            isTabletDevice(this)
                ? ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        );

        configureSystemBars();
        installSafeWebChromeClient();
        installBackNavigationHandler();
        handleOpenRouteIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleOpenRouteIntent(intent);
    }

    private void handleOpenRouteIntent(Intent intent) {
        if (intent == null) return;
        final String routeHash = intent.getStringExtra("open_route");
        intent.removeExtra("open_route");
        // Strictly allowlist internal hash routes (prevents arbitrary JS injection from external Intents)
        if (routeHash == null || !routeHash.matches("^#/(|tasbeeh|prayer|qibla|azkar|azkar/(morning|evening|my-duas)|stories|stories/[a-zA-Z0-9_-]+|quran|quran/\\d+(/\\d+)?)$")) return;
        pendingRouteHash = routeHash;

        Bridge bridge = getBridge();
        WebView webView = bridge != null ? bridge.getWebView() : null;
        if (webView != null) {
            final String js =
                "window.__deenPendingRoute = '" + routeHash + "';"
                + "if (window.__deenAppReady && window.location.hash !== '" + routeHash + "') { window.location.hash = '" + routeHash + "'; }";
            webView.post(() -> {
                try { webView.evaluateJavascript(js, null); } catch (Exception ignored) {}
            });
        }
    }

    private void replayInsetsToWebView() {
        if (lastInsetTop < 0) return;
        Bridge bridge = getBridge();
        WebView wv = bridge != null ? bridge.getWebView() : null;
        if (wv == null) return;
        final String js =
            "var r=document.documentElement.style;"
            + "r.setProperty('--sat','" + lastInsetTop + "px');"
            + "r.setProperty('--sab','" + lastInsetBottom + "px');"
            + "r.setProperty('--sal','" + lastInsetLeft + "px');"
            + "r.setProperty('--sar','" + lastInsetRight + "px');";
        wv.post(() -> {
            try { wv.evaluateJavascript(js, null); } catch (Exception ignored) {}
        });
    }

    @Override
    public void onStart() {
        super.onStart();
        resumeWebViewIfPaused();
    }

    private void notifyAppResumedToWebView() {
        long now = android.os.SystemClock.uptimeMillis();
        if (now - lastResumeEventMs < 1500L) return;
        lastResumeEventMs = now;
        Bridge bridge = getBridge();
        WebView wv = bridge != null ? bridge.getWebView() : null;
        if (wv == null) return;
        wv.post(() -> {
            try {
                wv.evaluateJavascript("window.dispatchEvent(new Event('deen-app-resumed'));", null);
            } catch (Exception ignored) {}
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        resumeWebViewIfPaused();
        replayInsetsToWebView();
        notifyAppResumedToWebView();
        foregroundWindowFocused = hasWindowFocus();
        FloatingDhikrService.stop(getApplicationContext());
        PrayerAlarmReceiver.ensureFloatingDhikrScheduled(getApplicationContext());
        if (TasbeehStore.isActive(this)) {
            TasbeehService.notifyCaptureTopologyChanged(this);
        }
    }

    @Override
    public void onPause() {
        foregroundWindowFocused = false;
        final android.content.Context appCtx = getApplicationContext();
        new Thread(() -> TasbeehStore.flushHistoryNow(appCtx), "deen-flush-pause").start();
        if (TasbeehStore.isActive(this)) {
            TasbeehService.notifyCaptureTopologyChanged(this);
        }
        super.onPause();
    }

    @Override
    public void onStop() {
        super.onStop();
        if (!isChangingConfigurations()) {
            PrayerAlarmReceiver.ensureFloatingDhikrScheduled(getApplicationContext());
            PrayerAlarmReceiver.ensureDhikrCloudCheckScheduled(getApplicationContext());
            // Release Chromium/WebView timer overhead in background unless Quran audio session is active
            // (Do NOT clearCache(false) on every onStop — keeps resume instant!)
            if (!QuranAudioService.isSessionActive()) {
                Bridge bridge = getBridge();
                WebView webView = bridge != null ? bridge.getWebView() : null;
                if (webView != null) {
                    try {
                        webView.onPause();
                        webViewPausedInBackground = true;
                    } catch (Exception ignored) {}
                }
            }
        }
    }

    @Override
    public void onDestroy() {
        if (activeInstance.get() == this) {
            activeInstance.clear();
        }
        Bridge bridge = getBridge();
        WebView wv = bridge != null ? bridge.getWebView() : null;
        if (wv != null && pendingInsetDispatch != null) {
            wv.removeCallbacks(pendingInsetDispatch);
            pendingInsetDispatch = null;
        }
        super.onDestroy();
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= TRIM_MEMORY_RUNNING_CRITICAL && !QuranAudioService.isSessionActive()) {
            Bridge bridge = getBridge();
            WebView webView = bridge != null ? bridge.getWebView() : null;
            if (webView != null) {
                try { webView.clearCache(false); } catch (Exception ignored) {}
            }
        }
    }

    private void resumeWebViewIfPaused() {
        if (!webViewPausedInBackground) return;
        webViewPausedInBackground = false;
        Bridge bridge = getBridge();
        WebView webView = bridge != null ? bridge.getWebView() : null;
        if (webView != null) {
            try { webView.onResume(); } catch (Exception ignored) {}
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        foregroundWindowFocused = hasFocus;
        if (hasFocus) {
            notifyAppResumedToWebView();
        }
        if (TasbeehStore.isActive(this)) {
            TasbeehService.notifyCaptureTopologyChanged(this);
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event != null && TasbeehStore.isActive(this)) {
            int code = event.getKeyCode();
            if (code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_VOLUME_DOWN) {
                if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                    TasbeehController.handleHardwareCount(this, TasbeehController.SOURCE_ACTIVITY, 1, code);
                }
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (TasbeehStore.isActive(this) && (keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN)) {
            if (event != null && event.getRepeatCount() == 0) {
                TasbeehController.handleHardwareCount(this, TasbeehController.SOURCE_ACTIVITY, 1, keyCode);
            }
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public boolean onKeyUp(int keyCode, KeyEvent event) {
        if (TasbeehStore.isActive(this) && (keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN)) {
            return true;
        }
        return super.onKeyUp(keyCode, event);
    }

    private void configureSystemBars() {
        // True full-screen edge-to-edge (eliminates any white/solid bar above or below the app)
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        try {
            getWindow().setStatusBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarColor(Color.TRANSPARENT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                getWindow().setStatusBarContrastEnforced(false);
                getWindow().setNavigationBarContrastEnforced(false);
            }
        } catch (Exception ignored) {}

        lastAppliedLightSystemBars = null;
        applySystemTheme(this, false);

        try {
            int darkBg = Color.parseColor("#0A0A0F");
            getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(darkBg));
            getWindow().getDecorView().setBackgroundColor(darkBg);
            android.view.View content = findViewById(android.R.id.content);
            if (content != null) content.setBackgroundColor(darkBg);
            Bridge bridge = getBridge();
            if (bridge != null && bridge.getWebView() != null) {
                WebView wv = bridge.getWebView();
                wv.setBackgroundColor(darkBg);
                try {
                    android.webkit.WebSettings ws = wv.getSettings();
                    ws.setSupportZoom(false);
                    ws.setBuiltInZoomControls(false);
                    ws.setDisplayZoomControls(false);
                    ws.setCacheMode(android.webkit.WebSettings.LOAD_DEFAULT);
                    wv.setOverScrollMode(android.view.View.OVER_SCROLL_NEVER);
                    wv.setLayerType(android.view.View.LAYER_TYPE_HARDWARE, null);
                } catch (Exception ignored) {}
                android.view.ViewParent parent = wv.getParent();
                while (parent instanceof android.view.View) {
                    ((android.view.View) parent).setBackgroundColor(darkBg);
                    parent = parent.getParent();
                }

                // Forward real Android system-bar + notch insets to CSS vars ONLY when changed
                ViewCompat.setOnApplyWindowInsetsListener(getWindow().getDecorView(), (v, windowInsets) -> {
                    try {
                        Insets sys = windowInsets.getInsets(
                            WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                        );
                        float d = getResources().getDisplayMetrics().density;
                        if (d <= 0f) d = 1f;
                        int topDp = Math.round(sys.top / d);
                        int bottomDp = Math.round(sys.bottom / d);
                        int leftDp = Math.round(sys.left / d);
                        int rightDp = Math.round(sys.right / d);
                        if (topDp != lastInsetTop || bottomDp != lastInsetBottom
                                || leftDp != lastInsetLeft || rightDp != lastInsetRight) {
                            lastInsetTop = topDp;
                            lastInsetBottom = bottomDp;
                            lastInsetLeft = leftDp;
                            lastInsetRight = rightDp;
                            final String js =
                                "var r=document.documentElement.style;"
                                + "r.setProperty('--sat','" + topDp + "px');"
                                + "r.setProperty('--sab','" + bottomDp + "px');"
                                + "r.setProperty('--sal','" + leftDp + "px');"
                                + "r.setProperty('--sar','" + rightDp + "px');";
                            if (pendingInsetDispatch != null) {
                                wv.removeCallbacks(pendingInsetDispatch);
                            }
                            pendingInsetDispatch = () -> {
                                pendingInsetDispatch = null;
                                try { wv.evaluateJavascript(js, null); } catch (Exception ignored) {}
                            };
                            wv.postDelayed(pendingInsetDispatch, 60L);
                            // Also re-inject after cold WebView boot settles so first-frame safe-area is guaranteed
                            wv.postDelayed(() -> {
                                try { wv.evaluateJavascript(js, null); } catch (Exception ignored) {}
                            }, 900L);
                        }
                    } catch (Exception ignored) {}
                    return windowInsets;
                });
                ViewCompat.requestApplyInsets(getWindow().getDecorView());
            }
        } catch (Exception ignored) {
        }
        try {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                // ALWAYS extends edge-to-edge into camera cutout in BOTH portrait & landscape on Android 11-16
                lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            }
            // Unlock native 90Hz/120Hz display refresh rate for buttery smooth rotation & scrolling
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                android.view.Display display = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                    ? getDisplay()
                    : getWindowManager().getDefaultDisplay();
                if (display != null) {
                    android.view.Display.Mode current = display.getMode();
                    android.view.Display.Mode best = current;
                    for (android.view.Display.Mode m : display.getSupportedModes()) {
                        if (m.getPhysicalWidth() == current.getPhysicalWidth()
                                && m.getPhysicalHeight() == current.getPhysicalHeight()
                                && m.getRefreshRate() > best.getRefreshRate()) {
                            best = m;
                        }
                    }
                    if (best != null && best.getModeId() != current.getModeId()) {
                        lp.preferredDisplayModeId = best.getModeId();
                    }
                }
            }
            // Zero-flash smooth crossfade rotation on Android 16 WebView
            lp.rotationAnimation = WindowManager.LayoutParams.ROTATION_ANIMATION_CROSSFADE;
            getWindow().setAttributes(lp);
        } catch (Exception ignored) {
        }
    }

    public static void applySystemTheme(Activity activity, boolean isLight) {
        if (activity == null) return;
        if (activity instanceof MainActivity) {
            MainActivity ma = (MainActivity) activity;
            if (ma.lastAppliedLightSystemBars != null && ma.lastAppliedLightSystemBars == isLight) return;
            ma.lastAppliedLightSystemBars = isLight;
        }
        try {
            activity.getWindow().setStatusBarColor(Color.TRANSPARENT);
            activity.getWindow().setNavigationBarColor(Color.TRANSPARENT);
            WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(activity.getWindow(), activity.getWindow().getDecorView());
            if (controller != null) {
                controller.setAppearanceLightStatusBars(isLight);
                controller.setAppearanceLightNavigationBars(isLight);
            }
        } catch (Exception ignored) {
        }
    }

    /**
     * Replaces Capacitor's default BridgeWebChromeClient permission callback
     * to prevent fatal IllegalStateException ("Either grant() or deny() has been
     * already called") when SpeechRecognition / getUserMedia fires rapid requests.
     */
    private void installSafeWebChromeClient() {
        Bridge bridge = getBridge();
        if (bridge == null || bridge.getWebView() == null) return;

        bridge.getWebView().setWebChromeClient(new BridgeWebChromeClient(bridge) {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) {
                        try { request.deny(); } catch (IllegalStateException ignored) {}
                        return;
                    }

                    // Only grant hardware mic permissions to our own local Capacitor origin
                    android.net.Uri origin = request.getOrigin();
                    String host = origin != null ? origin.getHost() : null;
                    if (host == null || (!"localhost".equalsIgnoreCase(host) && !"127.0.0.1".equals(host))) {
                        try { request.deny(); } catch (IllegalStateException ignored) {}
                        return;
                    }

                    List<String> resources = Arrays.asList(request.getResources());
                    List<String> missingPermissions = new ArrayList<>();

                    if (resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                        if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                                != PackageManager.PERMISSION_GRANTED) {
                            missingPermissions.add(Manifest.permission.RECORD_AUDIO);
                        }
                    }

                    // Fast path: permissions already granted — grant immediately without ActivityResult race
                    if (missingPermissions.isEmpty() || Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
                        try {
                            request.grant(request.getResources());
                        } catch (IllegalStateException ignored) {
                        }
                        return;
                    }

                    // Cancel any stale pending request cleanly before launching a new dialog
                    if (activeWebPermission != null) {
                        activeWebPermission.denySafely();
                        activeWebPermission = null;
                    }

                    activeWebPermission = new PendingWebPermission(request);
                    safePermissionLauncher.launch(missingPermissions.toArray(new String[0]));
                });
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                runOnUiThread(() -> {
                    if (activeWebPermission != null && activeWebPermission.request == request) {
                        activeWebPermission.resolved.set(true);
                        activeWebPermission = null;
                    }
                });
                super.onPermissionRequestCanceled(request);
            }
        });
    }

    private void installBackNavigationHandler() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                Bridge bridge = getBridge();
                WebView webView = bridge != null ? bridge.getWebView() : null;
                if (webView == null) {
                    finish();
                    return;
                }
                webView.evaluateJavascript(
                    "(function(){ try { return typeof window.__deenHandleBack === 'function' ? !!window.__deenHandleBack() : false; } catch(e) { return false; } })()",
                    value -> {
                        if (!"true".equals(value)) {
                            moveTaskToBack(true);
                        }
                    }
                );
            }
        });
    }
}

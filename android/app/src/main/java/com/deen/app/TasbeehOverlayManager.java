package com.deen.app;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.content.ComponentCallbacks;
import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.Interpolator;
import android.view.animation.PathInterpolator;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.List;

/**
 * Multi-Style Customizable Tasbeeh Overlay Manager:
 * Supports 4 distinct visual styles selectable in-app, plus live custom color & opacity:
 *   1. edge_notch     — Melted side-edge Bezier notch with 3 glowing rings + detached Stop orb
 *   2. slim_edge      — Ultra-compact melted side-edge notch with single ring + mini Stop orb
 *   3. liquid_capsule — Detached floating full-pill capsule with concentric 62dp progress dial
 *   4. glow_island    — Detached floating rounded island with luminous border & progress bar
 *
 * Preserves <0.2ms zero-store-read updateFromIncrement() hot path on hardware volume keys.
 */
public final class TasbeehOverlayManager {
    private static final TasbeehOverlayManager INSTANCE = new TasbeehOverlayManager();

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private Context registeredAppCtx;
    private WindowManager windowManager;
    private FrameLayout windowRoot;
    private WindowManager.LayoutParams layoutParams;

    // Shared dynamic references across styles (nullable depending on active style)
    private MeltedEdgeNotchView notchBodyContainer;
    private LinearLayout ringsColumn;
    private View countTapTarget;
    private View dhikrTapTarget;
    private View todayTapTarget;
    private NotchRingView countRingView;
    private NotchRingView dhikrRingView;
    private NotchRingView todayRingView;
    private HorizontalProgressBarView islandBarView;
    private TextView countValueView;
    private TextView subModView;
    private TextView dhikrNameView;
    private TextView todayTotalView;
    private View stopOrbView;
    private GradientDrawable cardBgDrawable;
    private int cardBgAlpha = 0xFF;

    private int lastDisplayedCount = -1;
    private int lastTodayTotal = -1;
    private float lastCountSp = -1f;
    private float lastTodaySp = -1f;
    private boolean currentLeftEdge = false;
    private int windowWidthPx = 0;
    private int bodyWidthPx = 0;
    private int edgeGapPx = 0;
    private boolean isHiding = false;
    private boolean isPrewarmedViewReady = false;

    private String currentStyle = TasbeehStore.OVERLAY_STYLE_EDGE_NOTCH;
    private float currentOpacity = TasbeehStore.DEFAULT_OVERLAY_OPACITY;
    private String currentColorHex = TasbeehStore.DEFAULT_OVERLAY_COLOR;
    private int currentBaseColor = Color.BLACK;
    private boolean currentIsLight = false;

    private ValueAnimator snapAnimator;
    private static final Interpolator ENTER_INTERPOLATOR = new PathInterpolator(0.18f, 1.0f, 0.22f, 1.0f);
    private static final Interpolator EXIT_INTERPOLATOR = new PathInterpolator(0.4f, 0.0f, 0.85f, 1.0f);

    private final ComponentCallbacks configCallbacks = new ComponentCallbacks() {
        @Override
        public void onConfigurationChanged(Configuration newConfig) {
            mainHandler.post(() -> repositionForCurrentScreen());
        }

        @Override
        public void onLowMemory() {}
    };

    private TasbeehOverlayManager() {}

    public static TasbeehOverlayManager getInstance() {
        return INSTANCE;
    }

    public void prewarm(final Context context) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        Runnable task = () -> {
            if (isPrewarmedViewReady || windowRoot != null || !TasbeehStore.canDrawOverlays(appCtx)) {
                return;
            }
            if (windowManager == null) {
                windowManager = (WindowManager) appCtx.getSystemService(Context.WINDOW_SERVICE);
            }
            if (windowManager == null) return;
            buildOverlayView(appCtx);
            isPrewarmedViewReady = (windowRoot != null);
        };
        if (Looper.myLooper() == Looper.getMainLooper()) {
            task.run();
        } else {
            mainHandler.post(task);
        }
    }

    public void showOrUpdate(final Context context) {
        showOrUpdate(context, true);
    }

    public void showOrUpdate(final Context context, final boolean animate) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        if (Looper.myLooper() == Looper.getMainLooper()) {
            showOrUpdateInternal(appCtx, animate);
        } else {
            mainHandler.post(() -> showOrUpdateInternal(appCtx, animate));
        }
    }

    /**
     * Live-applies style, color, and opacity changes immediately from in-app controls.
     * Opacity-only changes update alpha in-place with zero flicker.
     */
    public void applyAppearanceChange(final Context context) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        Runnable task = () -> {
            String newStyle = TasbeehStore.getOverlayStyle(appCtx);
            float newOpacity = TasbeehStore.getOverlayOpacity(appCtx);
            String newColorHex = TasbeehStore.getOverlayColor(appCtx);

            boolean styleChanged = !newStyle.equals(currentStyle);
            boolean colorChanged = !newColorHex.equalsIgnoreCase(currentColorHex);
            int newBaseColor = parseHexColor(newColorHex);
            boolean newIsLight = NotchMetrics.isLightColor(newBaseColor);
            boolean contrastFlipped = (newIsLight != currentIsLight);
            currentOpacity = newOpacity;

            if (windowRoot == null) {
                currentStyle = newStyle;
                currentColorHex = newColorHex;
                currentBaseColor = newBaseColor;
                currentIsLight = newIsLight;
                return;
            }

            if (isPrewarmedViewReady) {
                if (styleChanged || colorChanged) {
                    clearViewReferences();
                    isPrewarmedViewReady = false;
                    prewarm(appCtx);
                } else {
                    windowRoot.setAlpha(currentOpacity);
                }
                return;
            }

            // Currently visible on screen: update opacity and same-contrast color in-place (0 flicker!)
            if (isHiding || windowRoot == null) return;
            if (!styleChanged && !contrastFlipped) {
                // Clear listener BEFORE cancel() so onAnimationCancel never nulls windowRoot synchronously!
                windowRoot.animate().setListener(null).cancel();
                if (windowRoot == null) return;
                windowRoot.setAlpha(currentOpacity);
                if (colorChanged) {
                    currentColorHex = newColorHex;
                    currentBaseColor = newBaseColor;
                    if (notchBodyContainer != null) {
                        notchBodyContainer.setFillColor(newBaseColor);
                    }
                    if (stopOrbView instanceof StopOrbView) {
                        ((StopOrbView) stopOrbView).setFillColor(newBaseColor);
                    }
                    if (cardBgDrawable != null) {
                        cardBgDrawable.setColor(applyAlphaToColor(newBaseColor, cardBgAlpha));
                    }
                }
                return;
            }

            if (TasbeehStore.isActive(appCtx) && TasbeehStore.canDrawOverlays(appCtx)) {
                hideImmediateInternal();
                showOrUpdateInternal(appCtx, false);
            }
        };
        if (Looper.myLooper() == Looper.getMainLooper()) {
            task.run();
        } else {
            mainHandler.post(task);
        }
    }

    /**
     * Fast path for hardware key presses: updates the overlay from the already-computed
     * increment result (no store reads, no JSON, no Binder).
     */
    public void updateFromIncrement(final Context context, final TasbeehStore.IncrementResult result) {
        if (context == null || result == null) return;
        final Context appCtx = context.getApplicationContext();
        Runnable r = () -> {
            if (windowRoot == null || isPrewarmedViewReady || countValueView == null || isHiding) {
                showOrUpdateInternal(appCtx, false);
                return;
            }
            int count = result.newCount;
            int todayTotal = result.todayTotal;

            applyCountText(countValueView, count, true);
            if (todayTotalView != null) {
                applyCountText(todayTotalView, todayTotal, false);
            }
            if (dhikrNameView != null && result.dhikr != null) {
                dhikrNameView.setText(result.dhikr.shortEn);
            }

            int mod100 = NotchMetrics.computeCycleProgress100(count);
            if (subModView != null) {
                subModView.setText(mod100 + "/100");
            }
            float todayPct = NotchMetrics.computeDailyRingProgress(todayTotal);
            boolean hitMilestone = count > 0 && (count / 100) > (result.prevCount / 100);

            if (countRingView != null) {
                countRingView.setProgress(mod100, true);
                if (hitMilestone) countRingView.triggerMilestoneGlow();
            }
            if (todayRingView != null) {
                todayRingView.setProgress(todayPct, true);
            }
            if (islandBarView != null) {
                islandBarView.setProgress(mod100, true);
            }
            if (countTapTarget != null) {
                pulseView(countTapTarget, hitMilestone ? 1.11f : 1.06f);
            }

            lastDisplayedCount = count;
            lastTodayTotal = todayTotal;
        };
        if (Looper.myLooper() == Looper.getMainLooper()) {
            r.run();
        } else {
            mainHandler.post(r);
        }
    }

    private final Runnable pendingHideRunnable = this::hideAnimatedOrImmediate;

    public void hide() {
        mainHandler.removeCallbacks(pendingHideRunnable);
        mainHandler.post(pendingHideRunnable);
    }

    private void showOrUpdateInternal(Context appCtx, boolean animate) {
        mainHandler.removeCallbacks(pendingHideRunnable);
        if (!TasbeehStore.isActive(appCtx) || !TasbeehStore.canDrawOverlays(appCtx)) {
            hideImmediateInternal();
            return;
        }

        if (windowManager == null) {
            windowManager = (WindowManager) appCtx.getSystemService(Context.WINDOW_SERVICE);
        }
        if (windowManager == null) return;

        // If appearance changed while prewarmed, rebuild fresh before attaching
        String desiredStyle = TasbeehStore.getOverlayStyle(appCtx);
        String desiredColor = TasbeehStore.getOverlayColor(appCtx);
        currentOpacity = TasbeehStore.getOverlayOpacity(appCtx);
        if (isPrewarmedViewReady && (!desiredStyle.equals(currentStyle) || !desiredColor.equalsIgnoreCase(currentColorHex))) {
            clearViewReferences();
            isPrewarmedViewReady = false;
        }

        boolean wasHiding = isHiding;
        isHiding = false;
        boolean newlyAdded = false;

        if (windowRoot == null || isPrewarmedViewReady) {
            if (windowRoot == null) {
                buildOverlayView(appCtx);
            } else {
                repositionForCurrentScreenInternal(appCtx);
            }
            isPrewarmedViewReady = false;
            // Pre-position hidden start state BEFORE WindowManager.addView() so Frame 0 NEVER flashes!
            if (animate && windowRoot != null) {
                float slideDistance = Math.max(windowWidthPx, dp(appCtx, 48)) * 0.78f;
                float startTx = currentLeftEdge ? -slideDistance : slideDistance;
                windowRoot.setPivotX(currentLeftEdge ? 0f : windowWidthPx);
                windowRoot.setTranslationX(startTx);
                windowRoot.setScaleX(0.84f);
                windowRoot.setScaleY(0.84f);
                windowRoot.setAlpha(0f);
            }
            try {
                windowManager.addView(windowRoot, layoutParams);
                registeredAppCtx = appCtx;
                appCtx.registerComponentCallbacks(configCallbacks);
                newlyAdded = true;
            } catch (Exception e) {
                clearViewReferences();
                return;
            }
        }

        refreshValues(appCtx, animate && !newlyAdded);

        if ((newlyAdded || wasHiding) && animate && windowRoot != null) {
            final FrameLayout root = windowRoot;
            root.animate().setListener(null).cancel();
            if (root.getHeight() > 0) {
                root.setPivotY(root.getHeight() * 0.5f);
            }
            root.setPivotX(currentLeftEdge ? 0f : windowWidthPx);
            root.animate()
                .translationX(0f)
                .scaleX(1f)
                .scaleY(1f)
                .alpha(currentOpacity)
                .setDuration(195L)
                .setInterpolator(ENTER_INTERPOLATOR)
                .withLayer()
                .start();
        } else if (windowRoot != null) {
            windowRoot.animate().setListener(null).cancel();
            windowRoot.setTranslationX(0f);
            windowRoot.setScaleX(1f);
            windowRoot.setScaleY(1f);
            windowRoot.setAlpha(currentOpacity);
        }
    }

    private void hideAnimatedOrImmediate() {
        if (windowRoot == null || windowManager == null || isPrewarmedViewReady) {
            hideImmediateInternal();
            return;
        }
        if (isHiding) return;
        isHiding = true;
        cancelSnapAnimator();
        float slideDistance = Math.max(windowWidthPx, (registeredAppCtx != null ? dp(registeredAppCtx, 48) : 96)) * 0.85f;
        float exitTx = currentLeftEdge ? -slideDistance : slideDistance;
        try {
            final FrameLayout root = windowRoot;
            root.animate().setListener(null).cancel();
            root.setPivotX(currentLeftEdge ? 0f : windowWidthPx);
            if (root.getHeight() > 0) {
                root.setPivotY(root.getHeight() * 0.5f);
            }
            root.animate()
                .translationX(exitTx)
                .scaleX(0.82f)
                .scaleY(0.82f)
                .alpha(0f)
                .setDuration(150L)
                .setInterpolator(EXIT_INTERPOLATOR)
                .withLayer()
                .setListener(new AnimatorListenerAdapter() {
                    @Override
                    public void onAnimationEnd(Animator animation) {
                        if (isHiding) hideImmediateInternal();
                    }

                    @Override
                    public void onAnimationCancel(Animator animation) {
                        if (isHiding) hideImmediateInternal();
                    }
                })
                .start();
        } catch (Exception e) {
            hideImmediateInternal();
        }
    }

    private void hideImmediateInternal() {
        final Context ctxForPrewarm = registeredAppCtx;
        isHiding = false;
        isPrewarmedViewReady = false;
        cancelSnapAnimator();
        if (countRingView != null) countRingView.cancelAnimations();
        if (dhikrRingView != null) dhikrRingView.cancelAnimations();
        if (todayRingView != null) todayRingView.cancelAnimations();
        if (islandBarView != null) islandBarView.cancelAnimations();
        if (registeredAppCtx != null) {
            try {
                registeredAppCtx.unregisterComponentCallbacks(configCallbacks);
            } catch (Exception ignored) {
            }
            registeredAppCtx = null;
        }
        if (windowRoot != null && windowManager != null) {
            try { windowRoot.animate().setListener(null).cancel(); } catch (Exception ignored) {}
            try {
                windowManager.removeViewImmediate(windowRoot);
            } catch (Exception ignored) {
                try { windowManager.removeView(windowRoot); } catch (Exception ignored2) {}
            }
        }
        clearViewReferences();
        // Silently prewarm the next overlay instance after exit so subsequent Start taps open in 0ms!
        if (ctxForPrewarm != null && !TasbeehStore.isActive(ctxForPrewarm)) {
            mainHandler.postDelayed(() -> {
                if (!TasbeehStore.isActive(ctxForPrewarm) && windowRoot == null && !isPrewarmedViewReady) {
                    prewarm(ctxForPrewarm);
                }
            }, 350L);
        }
    }

    private void clearViewReferences() {
        windowRoot = null;
        notchBodyContainer = null;
        ringsColumn = null;
        countTapTarget = null;
        dhikrTapTarget = null;
        todayTapTarget = null;
        countRingView = null;
        dhikrRingView = null;
        todayRingView = null;
        islandBarView = null;
        countValueView = null;
        subModView = null;
        dhikrNameView = null;
        todayTotalView = null;
        stopOrbView = null;
        cardBgDrawable = null;
        layoutParams = null;
        lastDisplayedCount = -1;
        lastTodayTotal = -1;
        lastCountSp = -1f;
        lastTodaySp = -1f;
    }

    private void cancelSnapAnimator() {
        if (snapAnimator != null) {
            try { snapAnimator.cancel(); } catch (Exception ignored) {}
            snapAnimator = null;
        }
    }

    private int[] getScreenDimensions(Context appCtx) {
        if (windowManager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                Rect bounds = windowManager.getCurrentWindowMetrics().getBounds();
                return new int[] { bounds.width(), bounds.height() };
            } catch (Exception ignored) {
            }
        }
        DisplayMetrics dm = appCtx.getResources().getDisplayMetrics();
        return new int[] { dm.widthPixels, dm.heightPixels };
    }

    static final class NotchMetrics {
        private NotchMetrics() {}

        static int computeSnapX(int screenW, int windowWidthPx, boolean leftEdge) {
            return computeSnapX(screenW, windowWidthPx, 0, leftEdge);
        }

        static int computeSnapX(int screenW, int windowWidthPx, int edgeGapPx, boolean leftEdge) {
            int safeGap = Math.max(0, edgeGapPx);
            if (leftEdge) {
                return safeGap;
            }
            return Math.max(safeGap, screenW - windowWidthPx - safeGap);
        }

        static int computeCycleProgress100(int count) {
            if (count <= 0) return 0;
            int rem = count % 100;
            return rem == 0 ? 100 : rem;
        }

        static float computeDailyRingProgress(int todayTotal) {
            if (todayTotal <= 0) return 0f;
            int rem = todayTotal % 1000;
            if (rem == 0) return 100f;
            return Math.max(4f, (rem / 1000f) * 100f);
        }

        static float computeDhikrSlotProgress(int selectedIndex, int totalCount) {
            if (totalCount <= 0) return 25f;
            int safeIdx = Math.max(0, Math.min(totalCount - 1, selectedIndex));
            return Math.max(18f, ((safeIdx + 1) * 100f) / totalCount);
        }

        static boolean isLightColor(int color) {
            int r = (color >> 16) & 0xFF;
            int g = (color >> 8) & 0xFF;
            int b = color & 0xFF;
            double luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0;
            return luminance > 0.62;
        }
    }

    private static int parseHexColor(String hex) {
        try {
            return Color.parseColor(TasbeehStore.normalizeOverlayColor(hex));
        } catch (Exception e) {
            return Color.BLACK;
        }
    }

    private int getSnapX(int screenW, boolean leftEdge) {
        return NotchMetrics.computeSnapX(screenW, windowWidthPx, edgeGapPx, leftEdge);
    }

    private void repositionForCurrentScreen() {
        if (windowRoot == null || layoutParams == null || windowManager == null || registeredAppCtx == null) return;
        repositionForCurrentScreenInternal(registeredAppCtx);
        try {
            windowManager.updateViewLayout(windowRoot, layoutParams);
        } catch (Exception ignored) {
        }
    }

    private void repositionForCurrentScreenInternal(Context ctx) {
        if (layoutParams == null || ctx == null) return;
        int[] dims = getScreenDimensions(ctx);
        int screenW = dims[0];
        int screenH = dims[1];
        currentLeftEdge = TasbeehStore.isOverlayLeftEdge(ctx);
        float yRatio = TasbeehStore.getOverlayYRatio(ctx);
        applyEdgeSideAlignment(currentLeftEdge);
        layoutParams.x = getSnapX(screenW, currentLeftEdge);
        layoutParams.y = clampOverlayY(ctx, screenH, Math.round(screenH * yRatio));
    }

    private int clampOverlayY(Context ctx, int screenH, int desiredY) {
        int minY = dp(ctx, 36);
        int maxY = Math.max(minY, screenH - dp(ctx, 290));
        return Math.max(minY, Math.min(maxY, desiredY));
    }

    private void applyEdgeSideAlignment(boolean leftEdge) {
        if (notchBodyContainer != null) {
            notchBodyContainer.setLeftEdge(leftEdge);
        }
        if (ringsColumn != null && ringsColumn.getLayoutParams() instanceof FrameLayout.LayoutParams) {
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) ringsColumn.getLayoutParams();
            lp.gravity = leftEdge ? Gravity.LEFT : Gravity.RIGHT;
            ringsColumn.setLayoutParams(lp);
        }
        if (stopOrbView != null && stopOrbView.getLayoutParams() instanceof LinearLayout.LayoutParams
            && (TasbeehStore.OVERLAY_STYLE_EDGE_NOTCH.equals(currentStyle)
                || TasbeehStore.OVERLAY_STYLE_SLIM_EDGE.equals(currentStyle))) {
            LinearLayout.LayoutParams lp = (LinearLayout.LayoutParams) stopOrbView.getLayoutParams();
            int orbSize = lp.width;
            int offsetFromEdge = Math.max(0, (bodyWidthPx - orbSize) / 2);
            if (leftEdge) {
                lp.gravity = Gravity.LEFT;
                lp.leftMargin = offsetFromEdge;
                lp.rightMargin = 0;
            } else {
                lp.gravity = Gravity.RIGHT;
                lp.leftMargin = 0;
                lp.rightMargin = offsetFromEdge;
            }
            stopOrbView.setLayoutParams(lp);
        }
    }

    private void buildOverlayView(final Context appCtx) {
        int[] dims = getScreenDimensions(appCtx);
        final int screenW = dims[0];
        final int screenH = dims[1];

        currentStyle = TasbeehStore.getOverlayStyle(appCtx);
        currentOpacity = TasbeehStore.getOverlayOpacity(appCtx);
        currentColorHex = TasbeehStore.getOverlayColor(appCtx);
        currentBaseColor = parseHexColor(currentColorHex);
        currentIsLight = NotchMetrics.isLightColor(currentBaseColor);
        currentLeftEdge = TasbeehStore.isOverlayLeftEdge(appCtx);
        float yRatio = TasbeehStore.getOverlayYRatio(appCtx);

        windowRoot = new FrameLayout(appCtx);
        windowRoot.setClipChildren(false);
        windowRoot.setClipToPadding(false);
        windowRoot.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        windowRoot.setAlpha(currentOpacity);

        View dragRoot;
        if (TasbeehStore.OVERLAY_STYLE_SLIM_EDGE.equals(currentStyle)) {
            dragRoot = buildSlimEdgeStyle(appCtx);
        } else if (TasbeehStore.OVERLAY_STYLE_LIQUID_CAPSULE.equals(currentStyle)) {
            dragRoot = buildLiquidCapsuleStyle(appCtx);
        } else if (TasbeehStore.OVERLAY_STYLE_GLOW_ISLAND.equals(currentStyle)) {
            dragRoot = buildGlowIslandStyle(appCtx);
        } else {
            dragRoot = buildEdgeNotchStyle(appCtx);
        }

        applyEdgeSideAlignment(currentLeftEdge);

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        layoutParams = new WindowManager.LayoutParams(
            windowWidthPx,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        );
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            layoutParams.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        layoutParams.gravity = Gravity.TOP | Gravity.LEFT;
        layoutParams.x = getSnapX(screenW, currentLeftEdge);
        layoutParams.y = clampOverlayY(appCtx, screenH, Math.round(screenH * yRatio));

        installDragAndTapHandler(appCtx, dragRoot);
    }

    /**
     * Style 1 (Default): FlowFactory Melted Side-Edge Notch with 3 glowing rings + detached Stop orb.
     */
    private View buildEdgeNotchStyle(Context appCtx) {
        bodyWidthPx = dp(appCtx, 54);
        int innerPadPx = dp(appCtx, 4);
        windowWidthPx = bodyWidthPx + innerPadPx;
        edgeGapPx = 0;

        int primaryTextColor = currentIsLight ? Color.parseColor("#111827") : Color.parseColor("#F8FAFC");
        int secondaryTextColor = currentIsLight ? Color.parseColor("#374151") : Color.parseColor("#CBD5E1");
        int iconColor = currentIsLight ? Color.parseColor("#111827") : Color.parseColor("#F4F6F8");
        int trackColor = currentIsLight ? Color.parseColor("#2A000000") : Color.parseColor("#2A2D34");

        LinearLayout outerStack = new LinearLayout(appCtx);
        outerStack.setOrientation(LinearLayout.VERTICAL);
        outerStack.setClipChildren(false);
        outerStack.setClipToPadding(false);
        outerStack.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);

        int topFlarePx = dp(appCtx, 24);
        int bottomFlarePx = dp(appCtx, 22);
        notchBodyContainer = new MeltedEdgeNotchView(appCtx, bodyWidthPx, topFlarePx, bottomFlarePx, currentBaseColor);
        notchBodyContainer.setClipChildren(false);
        notchBodyContainer.setClipToPadding(false);
        notchBodyContainer.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);

        ringsColumn = new LinearLayout(appCtx);
        ringsColumn.setOrientation(LinearLayout.VERTICAL);
        ringsColumn.setGravity(Gravity.CENTER_HORIZONTAL);
        ringsColumn.setClipChildren(false);
        ringsColumn.setClipToPadding(false);
        ringsColumn.setPadding(dp(appCtx, 3), topFlarePx + dp(appCtx, 12), dp(appCtx, 3), bottomFlarePx + dp(appCtx, 10));

        countRingView = new NotchRingView(
            appCtx, Color.parseColor("#FF5A2C"), Color.parseColor("#FF8A4C"),
            Color.parseColor("#55FF5A2C"), trackColor, iconColor, NotchRingView.ICON_TASBEEH_SUN
        );
        countValueView = createRingLabel(appCtx, 10.2f, primaryTextColor, true);
        LinearLayout countSlot = createRingSlot(appCtx, countRingView, countValueView, dp(appCtx, 36), dp(appCtx, 10));
        countTapTarget = countSlot;
        ringsColumn.addView(countSlot);

        dhikrRingView = new NotchRingView(
            appCtx, Color.parseColor("#C8AA6E"), Color.parseColor("#E2C992"),
            Color.parseColor("#50E2C992"), trackColor, iconColor, NotchRingView.ICON_DHIKR_STAR
        );
        dhikrNameView = createRingLabel(appCtx, 7.6f, secondaryTextColor, false);
        LinearLayout dhikrSlot = createRingSlot(appCtx, dhikrRingView, dhikrNameView, dp(appCtx, 36), dp(appCtx, 10));
        dhikrTapTarget = dhikrSlot;
        ringsColumn.addView(dhikrSlot);

        todayRingView = new NotchRingView(
            appCtx, Color.parseColor("#D4AF37"), Color.parseColor("#F5D78E"),
            Color.parseColor("#4CD4AF37"), trackColor, iconColor, NotchRingView.ICON_TODAY_CRESCENT
        );
        todayTotalView = createRingLabel(appCtx, 9.6f, primaryTextColor, true);
        LinearLayout todaySlot = createRingSlot(appCtx, todayRingView, todayTotalView, dp(appCtx, 36), 0);
        todayTapTarget = todaySlot;
        ringsColumn.addView(todaySlot);

        FrameLayout.LayoutParams ringsLp = new FrameLayout.LayoutParams(bodyWidthPx, ViewGroup.LayoutParams.WRAP_CONTENT);
        ringsLp.gravity = currentLeftEdge ? Gravity.LEFT : Gravity.RIGHT;
        notchBodyContainer.addView(ringsColumn, ringsLp);

        outerStack.addView(notchBodyContainer, new LinearLayout.LayoutParams(windowWidthPx, ViewGroup.LayoutParams.WRAP_CONTENT));

        int orbSizePx = dp(appCtx, 36);
        StopOrbView orb = new StopOrbView(appCtx, currentBaseColor, iconColor);
        orb.setOnClickListener(v -> TasbeehController.stopMode(appCtx));
        stopOrbView = orb;
        LinearLayout.LayoutParams orbLp = new LinearLayout.LayoutParams(orbSizePx, orbSizePx);
        orbLp.topMargin = -dp(appCtx, 8);
        orbLp.bottomMargin = dp(appCtx, 4);
        outerStack.addView(orb, orbLp);

        windowRoot.addView(outerStack, new FrameLayout.LayoutParams(windowWidthPx, ViewGroup.LayoutParams.WRAP_CONTENT));
        return notchBodyContainer;
    }

    /**
     * Style 2: Ultra-Slim Melted Side-Edge Notch (compact single ring + dhikr tap + mini Stop orb).
     */
    private View buildSlimEdgeStyle(Context appCtx) {
        bodyWidthPx = dp(appCtx, 44);
        int innerPadPx = dp(appCtx, 3);
        windowWidthPx = bodyWidthPx + innerPadPx;
        edgeGapPx = 0;

        int primaryTextColor = currentIsLight ? Color.parseColor("#111827") : Color.parseColor("#F8FAFC");
        int secondaryTextColor = currentIsLight ? Color.parseColor("#374151") : Color.parseColor("#CBD5E1");
        int iconColor = currentIsLight ? Color.parseColor("#111827") : Color.parseColor("#F4F6F8");
        int trackColor = currentIsLight ? Color.parseColor("#2A000000") : Color.parseColor("#2A2D34");

        LinearLayout outerStack = new LinearLayout(appCtx);
        outerStack.setOrientation(LinearLayout.VERTICAL);
        outerStack.setClipChildren(false);
        outerStack.setClipToPadding(false);

        int topFlarePx = dp(appCtx, 18);
        int bottomFlarePx = dp(appCtx, 18);
        notchBodyContainer = new MeltedEdgeNotchView(appCtx, bodyWidthPx, topFlarePx, bottomFlarePx, currentBaseColor);
        notchBodyContainer.setClipChildren(false);
        notchBodyContainer.setClipToPadding(false);

        ringsColumn = new LinearLayout(appCtx);
        ringsColumn.setOrientation(LinearLayout.VERTICAL);
        ringsColumn.setGravity(Gravity.CENTER_HORIZONTAL);
        ringsColumn.setPadding(dp(appCtx, 2), topFlarePx + dp(appCtx, 10), dp(appCtx, 2), bottomFlarePx + dp(appCtx, 8));

        countRingView = new NotchRingView(
            appCtx, Color.parseColor("#C8AA6E"), Color.parseColor("#E2C992"),
            Color.parseColor("#50E2C992"), trackColor, iconColor, NotchRingView.ICON_TASBEEH_SUN
        );
        countValueView = createRingLabel(appCtx, 10f, primaryTextColor, true);
        LinearLayout countSlot = createRingSlot(appCtx, countRingView, countValueView, dp(appCtx, 32), dp(appCtx, 7));
        countTapTarget = countSlot;
        ringsColumn.addView(countSlot);

        // Compact Dhikr pill
        LinearLayout dhikrChip = new LinearLayout(appCtx);
        dhikrChip.setOrientation(LinearLayout.VERTICAL);
        dhikrChip.setGravity(Gravity.CENTER);
        dhikrChip.setPadding(dp(appCtx, 2), dp(appCtx, 3), dp(appCtx, 2), dp(appCtx, 3));
        GradientDrawable chipBg = new GradientDrawable();
        chipBg.setColor(currentIsLight ? Color.parseColor("#18000000") : Color.parseColor("#20FFFFFF"));
        chipBg.setCornerRadius(dpF(appCtx, 9f));
        dhikrChip.setBackground(chipBg);

        dhikrNameView = createRingLabel(appCtx, 7.2f, secondaryTextColor, false);
        dhikrChip.addView(dhikrNameView);
        dhikrTapTarget = dhikrChip;
        ringsColumn.addView(
            dhikrChip,
            new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        );

        FrameLayout.LayoutParams ringsLp = new FrameLayout.LayoutParams(bodyWidthPx, ViewGroup.LayoutParams.WRAP_CONTENT);
        ringsLp.gravity = currentLeftEdge ? Gravity.LEFT : Gravity.RIGHT;
        notchBodyContainer.addView(ringsColumn, ringsLp);

        outerStack.addView(notchBodyContainer, new LinearLayout.LayoutParams(windowWidthPx, ViewGroup.LayoutParams.WRAP_CONTENT));

        int orbSizePx = dp(appCtx, 30);
        StopOrbView orb = new StopOrbView(appCtx, currentBaseColor, iconColor);
        orb.setOnClickListener(v -> TasbeehController.stopMode(appCtx));
        stopOrbView = orb;
        LinearLayout.LayoutParams orbLp = new LinearLayout.LayoutParams(orbSizePx, orbSizePx);
        orbLp.topMargin = -dp(appCtx, 6);
        orbLp.bottomMargin = dp(appCtx, 4);
        outerStack.addView(orb, orbLp);

        windowRoot.addView(outerStack, new FrameLayout.LayoutParams(windowWidthPx, ViewGroup.LayoutParams.WRAP_CONTENT));
        return notchBodyContainer;
    }

    /**
     * Style 3: Floating Vertical Glass Capsule (detached full-pill with large concentric dial).
     */
    private View buildLiquidCapsuleStyle(Context appCtx) {
        int capsuleW = dp(appCtx, 74);
        int pad = dp(appCtx, 6);
        bodyWidthPx = capsuleW;
        windowWidthPx = capsuleW + pad * 2;
        edgeGapPx = dp(appCtx, 4);

        int primaryTextColor = currentIsLight ? Color.parseColor("#111827") : Color.parseColor("#FFFFFF");
        int accentTextColor = currentIsLight ? Color.parseColor("#B45309") : Color.parseColor("#F2D272");
        int trackColor = currentIsLight ? Color.parseColor("#2A000000") : Color.parseColor("#38FFFFFF");

        windowRoot.setPadding(pad, pad, pad, pad);

        LinearLayout capsule = new LinearLayout(appCtx);
        capsule.setOrientation(LinearLayout.VERTICAL);
        capsule.setGravity(Gravity.CENTER_HORIZONTAL);
        capsule.setPadding(dp(appCtx, 6), dp(appCtx, 7), dp(appCtx, 6), dp(appCtx, 12));

        GradientDrawable bg = new GradientDrawable();
        cardBgAlpha = 0xDF;
        bg.setColor(applyAlphaToColor(currentBaseColor, cardBgAlpha));
        bg.setCornerRadius(dpF(appCtx, 37f));
        bg.setStroke(dp(appCtx, 1f), currentIsLight ? Color.parseColor("#26000000") : Color.parseColor("#2EFFFFFF"));
        cardBgDrawable = bg;
        capsule.setBackground(bg);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            capsule.setElevation(dp(appCtx, 10));
        }

        // Large concentric 60dp progress ring with centered count + mod/100
        int dialSize = dp(appCtx, 60);
        FrameLayout dialBox = new FrameLayout(appCtx);
        countRingView = new NotchRingView(
            appCtx, Color.parseColor("#E5C158"), Color.parseColor("#FFF0B8"),
            Color.parseColor("#44E5C158"), trackColor, Color.TRANSPARENT, NotchRingView.ICON_NONE
        );
        dialBox.addView(countRingView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        LinearLayout centerStack = new LinearLayout(appCtx);
        centerStack.setOrientation(LinearLayout.VERTICAL);
        centerStack.setGravity(Gravity.CENTER);
        countValueView = createRingLabel(appCtx, 15.5f, primaryTextColor, true);
        subModView = createRingLabel(appCtx, 7.2f, accentTextColor, true);
        centerStack.addView(countValueView);
        centerStack.addView(subModView);
        dialBox.addView(centerStack, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        countTapTarget = dialBox;
        LinearLayout.LayoutParams dialLp = new LinearLayout.LayoutParams(dialSize, dialSize);
        dialLp.bottomMargin = dp(appCtx, 7);
        capsule.addView(dialBox, dialLp);

        // Dhikr pill
        LinearLayout dhikrPill = new LinearLayout(appCtx);
        dhikrPill.setOrientation(LinearLayout.VERTICAL);
        dhikrPill.setGravity(Gravity.CENTER);
        dhikrPill.setPadding(dp(appCtx, 4), dp(appCtx, 5), dp(appCtx, 4), dp(appCtx, 5));
        GradientDrawable pillBg = new GradientDrawable();
        pillBg.setColor(Color.TRANSPARENT);
        pillBg.setCornerRadius(dpF(appCtx, 12f));
        pillBg.setStroke(dp(appCtx, 0.9f), currentIsLight ? Color.parseColor("#66B45309") : Color.parseColor("#88E5C158"));
        dhikrPill.setBackground(pillBg);
        dhikrNameView = createRingLabel(appCtx, 8.2f, accentTextColor, false);
        dhikrPill.addView(dhikrNameView);
        dhikrTapTarget = dhikrPill;

        LinearLayout.LayoutParams pillLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        pillLp.bottomMargin = dp(appCtx, 9);
        capsule.addView(dhikrPill, pillLp);

        // Circular outline STOP button
        int stopSize = dp(appCtx, 42);
        StopOrbView stopBtn = new StopOrbView(appCtx, Color.TRANSPARENT, Color.parseColor("#FF6B63"), true);
        stopBtn.setOnClickListener(v -> TasbeehController.stopMode(appCtx));
        stopOrbView = stopBtn;
        capsule.addView(stopBtn, new LinearLayout.LayoutParams(stopSize, stopSize));

        windowRoot.addView(capsule, new FrameLayout.LayoutParams(capsuleW, ViewGroup.LayoutParams.WRAP_CONTENT));
        return capsule;
    }

    /**
     * Style 4: Floating Glow Island (sleek rounded-rectangle HUD with luminous border & progress bar).
     */
    private View buildGlowIslandStyle(Context appCtx) {
        int islandW = dp(appCtx, 66);
        int pad = dp(appCtx, 5);
        bodyWidthPx = islandW;
        windowWidthPx = islandW + pad * 2;
        edgeGapPx = dp(appCtx, 5);

        int primaryTextColor = currentIsLight ? Color.parseColor("#111827") : Color.parseColor("#F8FAFC");
        int secondaryTextColor = currentIsLight ? Color.parseColor("#374151") : Color.parseColor("#94A3B8");
        int accentColor = Color.parseColor("#38BDF8");

        windowRoot.setPadding(pad, pad, pad, pad);

        LinearLayout island = new LinearLayout(appCtx);
        island.setOrientation(LinearLayout.VERTICAL);
        island.setGravity(Gravity.CENTER_HORIZONTAL);
        island.setPadding(dp(appCtx, 7), dp(appCtx, 10), dp(appCtx, 7), dp(appCtx, 8));

        GradientDrawable bg = new GradientDrawable();
        cardBgAlpha = 0xEA;
        bg.setColor(applyAlphaToColor(currentBaseColor, cardBgAlpha));
        bg.setCornerRadius(dpF(appCtx, 20f));
        bg.setStroke(dp(appCtx, 1.25f), Color.parseColor("#AA38BDF8"));
        cardBgDrawable = bg;
        island.setBackground(bg);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            island.setElevation(dp(appCtx, 10));
        }

        // Top Count + Bar block (+1 tap target)
        LinearLayout countBox = new LinearLayout(appCtx);
        countBox.setOrientation(LinearLayout.VERTICAL);
        countBox.setGravity(Gravity.CENTER_HORIZONTAL);
        countValueView = createRingLabel(appCtx, 17f, primaryTextColor, true);
        subModView = createRingLabel(appCtx, 7.4f, accentColor, true);
        countBox.addView(countValueView);

        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        subLp.topMargin = dp(appCtx, 1);
        subLp.bottomMargin = dp(appCtx, 5);
        countBox.addView(subModView, subLp);

        islandBarView = new HorizontalProgressBarView(
            appCtx,
            currentIsLight ? Color.parseColor("#24000000") : Color.parseColor("#26FFFFFF"),
            accentColor
        );
        LinearLayout.LayoutParams barLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(appCtx, 5));
        barLp.bottomMargin = dp(appCtx, 7);
        countBox.addView(islandBarView, barLp);

        countTapTarget = countBox;
        island.addView(countBox, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        // Dhikr switcher chip
        LinearLayout dhikrChip = new LinearLayout(appCtx);
        dhikrChip.setOrientation(LinearLayout.VERTICAL);
        dhikrChip.setGravity(Gravity.CENTER);
        dhikrChip.setPadding(dp(appCtx, 4), dp(appCtx, 4), dp(appCtx, 4), dp(appCtx, 4));
        GradientDrawable chipBg = new GradientDrawable();
        chipBg.setColor(currentIsLight ? Color.parseColor("#14000000") : Color.parseColor("#1AFFFFFF"));
        chipBg.setCornerRadius(dpF(appCtx, 10f));
        dhikrChip.setBackground(chipBg);
        dhikrNameView = createRingLabel(appCtx, 7.6f, secondaryTextColor, false);
        dhikrChip.addView(dhikrNameView);
        dhikrTapTarget = dhikrChip;

        LinearLayout.LayoutParams chipLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        chipLp.bottomMargin = dp(appCtx, 7);
        island.addView(dhikrChip, chipLp);

        // Today total micro-row
        todayTotalView = createRingLabel(appCtx, 8.2f, secondaryTextColor, true);
        LinearLayout.LayoutParams totLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        totLp.bottomMargin = dp(appCtx, 7);
        island.addView(todayTotalView, totLp);

        // Compact STOP pill button
        TextView stopPill = new TextView(appCtx);
        stopPill.setText("STOP");
        stopPill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 8.2f);
        stopPill.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        stopPill.setTextColor(Color.parseColor("#FF7A73"));
        stopPill.setGravity(Gravity.CENTER);
        stopPill.setPadding(dp(appCtx, 4), dp(appCtx, 5), dp(appCtx, 4), dp(appCtx, 5));
        GradientDrawable stopBg = new GradientDrawable();
        stopBg.setColor(Color.parseColor("#26FF5A52"));
        stopBg.setCornerRadius(dpF(appCtx, 10f));
        stopBg.setStroke(dp(appCtx, 0.8f), Color.parseColor("#88FF6B63"));
        stopPill.setBackground(stopBg);
        stopPill.setOnClickListener(v -> TasbeehController.stopMode(appCtx));
        stopOrbView = stopPill;
        island.addView(stopPill, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        windowRoot.addView(island, new FrameLayout.LayoutParams(islandW, ViewGroup.LayoutParams.WRAP_CONTENT));
        return island;
    }

    private static int applyAlphaToColor(int color, int alpha) {
        return Color.argb(alpha, Color.red(color), Color.green(color), Color.blue(color));
    }

    private LinearLayout createRingSlot(Context appCtx, NotchRingView ringView, TextView labelView, int ringSizePx, int bottomMarginPx) {
        LinearLayout slot = new LinearLayout(appCtx);
        slot.setOrientation(LinearLayout.VERTICAL);
        slot.setGravity(Gravity.CENTER_HORIZONTAL);
        slot.setClipChildren(false);
        slot.setClipToPadding(false);

        LinearLayout.LayoutParams ringLp = new LinearLayout.LayoutParams(ringSizePx, ringSizePx);
        ringLp.gravity = Gravity.CENTER_HORIZONTAL;
        slot.addView(ringView, ringLp);

        LinearLayout.LayoutParams labelLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        labelLp.topMargin = dp(appCtx, 2.5f);
        labelLp.gravity = Gravity.CENTER_HORIZONTAL;
        slot.addView(labelView, labelLp);

        LinearLayout.LayoutParams slotLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        slotLp.bottomMargin = bottomMarginPx;
        slot.setLayoutParams(slotLp);
        return slot;
    }

    private TextView createRingLabel(Context appCtx, float sp, int color, boolean tabular) {
        TextView tv = new TextView(appCtx);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        tv.setTextColor(color);
        tv.setTypeface(Typeface.create("sans-serif-medium", tabular ? Typeface.BOLD : Typeface.NORMAL));
        if (tabular && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            tv.setFontFeatureSettings("tnum");
        }
        tv.setGravity(Gravity.CENTER);
        tv.setSingleLine(true);
        tv.setEllipsize(TextUtils.TruncateAt.END);
        tv.setIncludeFontPadding(false);
        return tv;
    }

    private void installDragAndTapHandler(final Context appCtx, final View dragRoot) {
        final int touchSlop = dp(appCtx, 8);
        View.OnTouchListener dragListener = new View.OnTouchListener() {
            private float downRawX;
            private float downRawY;
            private int startX;
            private int startY;
            private boolean dragging;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                if (layoutParams == null || windowManager == null || windowRoot == null) return false;
                int[] dims = getScreenDimensions(appCtx);
                int screenW = dims[0];
                int screenH = dims[1];

                switch (event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        cancelSnapAnimator();
                        downRawX = event.getRawX();
                        downRawY = event.getRawY();
                        startX = layoutParams.x;
                        startY = layoutParams.y;
                        dragging = false;
                        return true;

                    case MotionEvent.ACTION_MOVE:
                        float dx = event.getRawX() - downRawX;
                        float dy = event.getRawY() - downRawY;
                        if (!dragging && (Math.abs(dx) > touchSlop || Math.abs(dy) > touchSlop)) {
                            dragging = true;
                        }
                        if (dragging) {
                            int minX = edgeGapPx;
                            int maxX = Math.max(minX, screenW - windowWidthPx - edgeGapPx);
                            layoutParams.x = Math.max(minX, Math.min(maxX, Math.round(startX + dx)));
                            layoutParams.y = clampOverlayY(appCtx, screenH, Math.round(startY + dy));
                            try {
                                windowManager.updateViewLayout(windowRoot, layoutParams);
                            } catch (Exception ignored) {
                            }
                        }
                        return true;

                    case MotionEvent.ACTION_UP:
                    case MotionEvent.ACTION_CANCEL:
                        if (dragging) {
                            final boolean snapLeft = (layoutParams.x + (windowWidthPx / 2)) < (screenW / 2);
                            final int fromX = layoutParams.x;
                            final int toX = getSnapX(screenW, snapLeft);
                            if (currentLeftEdge != snapLeft) {
                                currentLeftEdge = snapLeft;
                                applyEdgeSideAlignment(snapLeft);
                            }

                            snapAnimator = ValueAnimator.ofInt(fromX, toX);
                            snapAnimator.setDuration(220L);
                            snapAnimator.setInterpolator(new DecelerateInterpolator(1.6f));
                            snapAnimator.addUpdateListener(anim -> {
                                if (layoutParams == null || windowManager == null || windowRoot == null) return;
                                layoutParams.x = (Integer) anim.getAnimatedValue();
                                try {
                                    windowManager.updateViewLayout(windowRoot, layoutParams);
                                } catch (Exception ignored) {
                                }
                            });
                            snapAnimator.start();

                            float ratio = screenH > 0 ? ((float) layoutParams.y / (float) screenH) : 0.30f;
                            TasbeehStore.saveOverlayPosition(appCtx, ratio, snapLeft);
                        } else if (event.getActionMasked() == MotionEvent.ACTION_UP) {
                            if (v == dhikrTapTarget) {
                                pulseView(dhikrTapTarget, 1.08f);
                                TasbeehStore.cycleSelectedDhikr(appCtx, 1);
                                TasbeehController.flushWidgetUpdateNow(appCtx);
                            } else if (v == countTapTarget || v == todayTapTarget) {
                                TasbeehController.handleHardwareCount(appCtx, TasbeehController.SOURCE_MANUAL);
                            }
                        }
                        return true;
                }
                return false;
            }
        };

        if (dragRoot != null) dragRoot.setOnTouchListener(dragListener);
        if (countTapTarget != null) countTapTarget.setOnTouchListener(dragListener);
        if (dhikrTapTarget != null) dhikrTapTarget.setOnTouchListener(dragListener);
        if (todayTapTarget != null) todayTapTarget.setOnTouchListener(dragListener);
    }

    private void refreshValues(Context appCtx, boolean animate) {
        if (windowRoot == null || countValueView == null) return;
        TasbeehStore.DhikrItem selected = TasbeehStore.getSelectedDhikr(appCtx);
        int count = TasbeehStore.getTodayCount(appCtx, selected.id);
        int todayTotal = TasbeehStore.getTodayTotal(appCtx);

        List<TasbeehStore.DhikrItem> allDhikrs = TasbeehStore.getAllDhikrs(appCtx);
        int selectedIdx = 0;
        for (int i = 0; i < allDhikrs.size(); i++) {
            if (selected.id.equals(allDhikrs.get(i).id)) {
                selectedIdx = i;
                break;
            }
        }

        if (dhikrNameView != null) dhikrNameView.setText(selected.shortEn);
        applyCountText(countValueView, count, true);
        if (todayTotalView != null) applyCountText(todayTotalView, todayTotal, false);

        int mod100 = NotchMetrics.computeCycleProgress100(count);
        if (subModView != null) subModView.setText(mod100 + "/100");
        float dhikrPct = NotchMetrics.computeDhikrSlotProgress(selectedIdx, allDhikrs.size());
        float todayPct = NotchMetrics.computeDailyRingProgress(todayTotal);

        boolean countChanged = (lastDisplayedCount != -1 && lastDisplayedCount != count);
        boolean totalChanged = (lastTodayTotal != -1 && lastTodayTotal != todayTotal);
        boolean hitMilestone = countChanged && count > 0
            && (count % 100 == 0 || (count / 100) > (lastDisplayedCount / 100));

        if (countRingView != null) {
            countRingView.setProgress(mod100, animate && countChanged);
            if (animate && hitMilestone) countRingView.triggerMilestoneGlow();
        }
        if (dhikrRingView != null) {
            dhikrRingView.setProgress(dhikrPct, animate);
        }
        if (todayRingView != null) {
            todayRingView.setProgress(todayPct, animate && totalChanged);
        }
        if (islandBarView != null) {
            islandBarView.setProgress(mod100, animate && countChanged);
        }

        if (animate && countChanged && countTapTarget != null) {
            pulseView(countTapTarget, hitMilestone ? 1.11f : 1.06f);
        }
        lastDisplayedCount = count;
        lastTodayTotal = todayTotal;
    }

    private void applyCountText(TextView tv, int value, boolean isPrimary) {
        if (tv == null) return;
        tv.setText(String.valueOf(value));
        boolean largeStyle = TasbeehStore.OVERLAY_STYLE_LIQUID_CAPSULE.equals(currentStyle)
            || TasbeehStore.OVERLAY_STYLE_GLOW_ISLAND.equals(currentStyle);
        float sp;
        if (isPrimary) {
            if (largeStyle) {
                sp = value >= 10000 ? 11.5f : (value >= 1000 ? 13.5f : 15.5f);
            } else {
                sp = value >= 10000 ? 8.2f : (value >= 1000 ? 9.0f : 10.2f);
            }
            if (sp != lastCountSp) {
                lastCountSp = sp;
                tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
            }
        } else {
            sp = value >= 10000 ? 8.0f : (value >= 1000 ? 8.6f : 9.4f);
            if (sp != lastTodaySp) {
                lastTodaySp = sp;
                tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
            }
        }
    }

    private static void pulseView(View target, float peakScale) {
        if (target == null) return;
        target.animate().cancel();
        target.animate()
            .scaleX(peakScale)
            .scaleY(peakScale)
            .setDuration(70L)
            .withEndAction(() -> target.animate()
                .scaleX(1f)
                .scaleY(1f)
                .setDuration(115L)
                .setInterpolator(new DecelerateInterpolator())
                .start())
            .start();
    }

    /**
     * Organic side-edge notch container with smooth concave cubic-Bezier bezel flares
     * at top and bottom, automatically mirroring when snapped to the left edge.
     */
    private static final class MeltedEdgeNotchView extends FrameLayout {
        private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path notchPath = new Path();
        private final RectF cornerArc = new RectF();
        private final float bodyWidthPx;
        private final float topFlarePx;
        private final float bottomFlarePx;
        private final float shoulderRadiusPx;
        private boolean leftEdge = false;

        MeltedEdgeNotchView(Context context, int bodyWidthPx, int topFlarePx, int bottomFlarePx, int fillColor) {
            super(context);
            this.bodyWidthPx = bodyWidthPx;
            this.topFlarePx = topFlarePx;
            this.bottomFlarePx = bottomFlarePx;
            this.shoulderRadiusPx = dpF(context, 18f);
            setWillNotDraw(false);
            fillPaint.setStyle(Paint.Style.FILL);
            fillPaint.setColor(fillColor);
        }

        void setLeftEdge(boolean leftEdge) {
            if (this.leftEdge != leftEdge) {
                this.leftEdge = leftEdge;
                invalidate();
            }
        }

        void setFillColor(int fillColor) {
            if (fillPaint.getColor() != fillColor) {
                fillPaint.setColor(fillColor);
                invalidate();
            }
        }

        @Override
        protected void onDraw(Canvas canvas) {
            int w = getWidth();
            int h = getHeight();
            if (w <= 0 || h <= topFlarePx + bottomFlarePx + 4f) {
                super.onDraw(canvas);
                return;
            }

            float bezelX = w;
            float outerX = Math.max(0f, bezelX - bodyWidthPx);
            float bodyTop = topFlarePx;
            float bodyBottom = h - bottomFlarePx;
            float r = Math.min(shoulderRadiusPx, Math.min(bodyWidthPx * 0.46f, (bodyBottom - bodyTop) * 0.45f));

            notchPath.reset();
            notchPath.moveTo(bezelX, 0f);
            notchPath.cubicTo(
                bezelX, topFlarePx * 0.64f,
                bezelX - bodyWidthPx * 0.24f, bodyTop,
                outerX + r, bodyTop
            );
            cornerArc.set(outerX, bodyTop, outerX + 2f * r, bodyTop + 2f * r);
            notchPath.arcTo(cornerArc, -90f, -90f, false);
            notchPath.lineTo(outerX, bodyBottom - r);
            cornerArc.set(outerX, bodyBottom - 2f * r, outerX + 2f * r, bodyBottom);
            notchPath.arcTo(cornerArc, 180f, -90f, false);
            notchPath.cubicTo(
                bezelX - bodyWidthPx * 0.24f, bodyBottom,
                bezelX, h - bottomFlarePx * 0.64f,
                bezelX, h
            );
            notchPath.close();

            if (leftEdge) {
                canvas.save();
                canvas.scale(-1f, 1f, w / 2f, h / 2f);
                canvas.drawPath(notchPath, fillPaint);
                canvas.restore();
            } else {
                canvas.drawPath(notchPath, fillPaint);
            }

            super.onDraw(canvas);
        }
    }

    /**
     * Glowing circular progress ring with crisp centered vector iconography.
     */
    private static final class NotchRingView extends View {
        static final int ICON_NONE = -1;
        static final int ICON_TASBEEH_SUN = 0;
        static final int ICON_DHIKR_STAR = 1;
        static final int ICON_TODAY_CRESCENT = 2;

        private final Paint trackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint glowArcPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint arcPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint tipPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint flashPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint iconPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint iconFillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF arcBounds = new RectF();
        private final Path iconPath = new Path();

        private final int iconType;
        private final float strokeWidthPx;
        private float displayedProgress = 0f;
        private float milestoneFlash = 0f;
        private ValueAnimator progressAnimator;
        private ValueAnimator flashAnimator;

        NotchRingView(Context context, int accentColor, int tipColor, int glowColor, int trackColor, int iconColor, int iconType) {
            super(context);
            this.iconType = iconType;
            this.strokeWidthPx = dpF(context, 2.9f);

            trackPaint.setStyle(Paint.Style.STROKE);
            trackPaint.setStrokeWidth(dpF(context, 2.4f));
            trackPaint.setColor(trackColor);

            glowArcPaint.setStyle(Paint.Style.STROKE);
            glowArcPaint.setStrokeWidth(dpF(context, 5.2f));
            glowArcPaint.setStrokeCap(Paint.Cap.ROUND);
            glowArcPaint.setColor(glowColor);

            arcPaint.setStyle(Paint.Style.STROKE);
            arcPaint.setStrokeWidth(strokeWidthPx);
            arcPaint.setStrokeCap(Paint.Cap.ROUND);
            arcPaint.setColor(accentColor);

            tipPaint.setStyle(Paint.Style.FILL);
            tipPaint.setColor(tipColor);

            flashPaint.setStyle(Paint.Style.STROKE);
            flashPaint.setStrokeWidth(dpF(context, 1.5f));
            flashPaint.setColor(tipColor);

            iconPaint.setStyle(Paint.Style.STROKE);
            iconPaint.setStrokeWidth(dpF(context, 1.25f));
            iconPaint.setStrokeCap(Paint.Cap.ROUND);
            iconPaint.setStrokeJoin(Paint.Join.ROUND);
            iconPaint.setColor(iconColor);

            iconFillPaint.setStyle(Paint.Style.FILL);
            iconFillPaint.setColor(iconColor);
        }

        void setProgress(float target, boolean animate) {
            float clamped = Math.max(0f, Math.min(100f, target));
            if (progressAnimator != null) {
                progressAnimator.cancel();
                progressAnimator = null;
            }
            if (!animate || Math.abs(clamped - displayedProgress) > 95f) {
                displayedProgress = clamped;
                invalidate();
                return;
            }
            progressAnimator = ValueAnimator.ofFloat(displayedProgress, clamped);
            progressAnimator.setDuration(90L);
            progressAnimator.setInterpolator(new DecelerateInterpolator(1.5f));
            progressAnimator.addUpdateListener(anim -> {
                displayedProgress = (Float) anim.getAnimatedValue();
                invalidate();
            });
            progressAnimator.start();
        }

        void triggerMilestoneGlow() {
            if (flashAnimator != null) flashAnimator.cancel();
            flashAnimator = ValueAnimator.ofFloat(1f, 0f);
            flashAnimator.setDuration(560L);
            flashAnimator.setInterpolator(new DecelerateInterpolator());
            flashAnimator.addUpdateListener(anim -> {
                milestoneFlash = (Float) anim.getAnimatedValue();
                invalidate();
            });
            flashAnimator.start();
        }

        void cancelAnimations() {
            if (progressAnimator != null) {
                progressAnimator.cancel();
                progressAnimator = null;
            }
            if (flashAnimator != null) {
                flashAnimator.cancel();
                flashAnimator = null;
            }
        }

        @Override
        protected void onSizeChanged(int w, int h, int oldw, int oldh) {
            super.onSizeChanged(w, h, oldw, oldh);
            float pad = strokeWidthPx / 2f + dpF(getContext(), 2.4f);
            arcBounds.set(pad, pad, w - pad, h - pad);
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float cx = getWidth() / 2f;
            float cy = getHeight() / 2f;
            float radius = Math.min(arcBounds.width(), arcBounds.height()) / 2f;
            if (radius <= 0f) return;

            canvas.drawCircle(cx, cy, radius, trackPaint);

            if (milestoneFlash > 0.01f) {
                flashPaint.setAlpha(Math.round(milestoneFlash * 220f));
                float haloR = radius + (1f - milestoneFlash) * dpF(getContext(), 3.2f);
                canvas.drawCircle(cx, cy, haloR, flashPaint);
            }

            if (displayedProgress > 0.2f) {
                float sweepAngle = (displayedProgress / 100f) * 360f;
                canvas.save();
                canvas.rotate(-90f, cx, cy);
                canvas.drawArc(arcBounds, 0f, sweepAngle, false, glowArcPaint);
                canvas.drawArc(arcBounds, 0f, sweepAngle, false, arcPaint);

                double rad = Math.toRadians(sweepAngle);
                float tipX = cx + (float) (radius * Math.cos(rad));
                float tipY = cy + (float) (radius * Math.sin(rad));
                canvas.drawCircle(tipX, tipY, strokeWidthPx * 0.42f, tipPaint);
                canvas.restore();
            }

            if (iconType != ICON_NONE) {
                drawCenterIcon(canvas, cx, cy);
            }
        }

        private void drawCenterIcon(Canvas canvas, float cx, float cy) {
            if (iconType == ICON_TASBEEH_SUN) {
                float innerR = dpF(getContext(), 2.8f);
                float outerR = dpF(getContext(), 5.6f);
                canvas.drawCircle(cx, cy, dpF(getContext(), 1.8f), iconFillPaint);
                for (int i = 0; i < 8; i++) {
                    double angle = Math.toRadians(i * 45.0);
                    float sx = cx + (float) (innerR * Math.cos(angle));
                    float sy = cy + (float) (innerR * Math.sin(angle));
                    float ex = cx + (float) (outerR * Math.cos(angle));
                    float ey = cy + (float) (outerR * Math.sin(angle));
                    canvas.drawLine(sx, sy, ex, ey, iconPaint);
                }
            } else if (iconType == ICON_DHIKR_STAR) {
                float half = dpF(getContext(), 4.1f);
                canvas.drawRect(cx - half, cy - half, cx + half, cy + half, iconPaint);
                canvas.save();
                canvas.rotate(45f, cx, cy);
                canvas.drawRect(cx - half, cy - half, cx + half, cy + half, iconPaint);
                canvas.restore();
                canvas.drawCircle(cx, cy, dpF(getContext(), 1.2f), iconFillPaint);
            } else if (iconType == ICON_TODAY_CRESCENT) {
                float r = dpF(getContext(), 4.7f);
                iconPath.reset();
                RectF outer = new RectF(cx - r, cy - r, cx + r, cy + r);
                iconPath.arcTo(outer, 40f, 255f, true);
                float innerOffset = dpF(getContext(), 2.1f);
                RectF inner = new RectF(
                    cx - r + innerOffset,
                    cy - r - dpF(getContext(), 0.7f),
                    cx + r + innerOffset,
                    cy + r - dpF(getContext(), 0.7f)
                );
                iconPath.arcTo(inner, 275f, -205f, false);
                iconPath.close();
                canvas.drawPath(iconPath, iconPaint);
                canvas.drawCircle(cx + dpF(getContext(), 3.2f), cy - dpF(getContext(), 2.4f), dpF(getContext(), 1.1f), iconFillPaint);
            }
        }
    }

    /**
     * Smooth horizontal capsule progress bar for the Glow Island style.
     */
    private static final class HorizontalProgressBarView extends View {
        private final Paint trackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF rect = new RectF();
        private float displayedProgress = 0f;
        private ValueAnimator anim;

        HorizontalProgressBarView(Context context, int trackColor, int fillColor) {
            super(context);
            trackPaint.setStyle(Paint.Style.FILL);
            trackPaint.setColor(trackColor);
            fillPaint.setStyle(Paint.Style.FILL);
            fillPaint.setColor(fillColor);
        }

        void setProgress(float target, boolean animate) {
            float clamped = Math.max(0f, Math.min(100f, target));
            if (anim != null) {
                anim.cancel();
                anim = null;
            }
            if (!animate || Math.abs(clamped - displayedProgress) > 95f) {
                displayedProgress = clamped;
                invalidate();
                return;
            }
            anim = ValueAnimator.ofFloat(displayedProgress, clamped);
            anim.setDuration(90L);
            anim.setInterpolator(new DecelerateInterpolator());
            anim.addUpdateListener(a -> {
                displayedProgress = (Float) a.getAnimatedValue();
                invalidate();
            });
            anim.start();
        }

        void cancelAnimations() {
            if (anim != null) {
                anim.cancel();
                anim = null;
            }
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float w = getWidth();
            float h = getHeight();
            if (w <= 0f || h <= 0f) return;
            float r = h / 2f;
            rect.set(0f, 0f, w, h);
            canvas.drawRoundRect(rect, r, r, trackPaint);
            float fillW = (displayedProgress / 100f) * w;
            if (fillW > 0.5f) {
                rect.set(0f, 0f, Math.max(h, fillW), h);
                canvas.drawRoundRect(rect, r, r, fillPaint);
            }
        }
    }

    /**
     * Circular action orb (solid or outline) for stopping Tasbeeh Mode.
     */
    private static final class StopOrbView extends View {
        private final Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint borderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint iconStrokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF powerArc = new RectF();
        private final int normalIconColor;
        private final boolean outlineOnly;
        private final float powerRadiusPx;
        private final float stemTopPx;
        private final float stemBottomPx;

        StopOrbView(Context context, int fillColor, int iconColor) {
            this(context, fillColor, iconColor, false);
        }

        StopOrbView(Context context, int fillColor, int iconColor, boolean outlineOnly) {
            super(context);
            this.normalIconColor = iconColor;
            this.outlineOnly = outlineOnly;
            setClickable(true);

            bgPaint.setStyle(Paint.Style.FILL);
            bgPaint.setColor(fillColor);

            borderPaint.setStyle(Paint.Style.STROKE);
            borderPaint.setStrokeWidth(dpF(context, 1.25f));
            borderPaint.setColor(iconColor);

            iconStrokePaint.setStyle(Paint.Style.STROKE);
            iconStrokePaint.setStrokeWidth(dpF(context, 1.75f));
            iconStrokePaint.setStrokeCap(Paint.Cap.ROUND);
            iconStrokePaint.setColor(iconColor);

            powerRadiusPx = dpF(context, 5.8f);
            stemTopPx = dpF(context, 7.2f);
            stemBottomPx = dpF(context, 1.2f);
        }

        void setFillColor(int fillColor) {
            if (!outlineOnly && bgPaint.getColor() != fillColor) {
                bgPaint.setColor(fillColor);
                invalidate();
            }
        }

        @Override
        public boolean onTouchEvent(MotionEvent event) {
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    animate().scaleX(0.90f).scaleY(0.90f).setDuration(60L).start();
                    iconStrokePaint.setColor(Color.parseColor("#FF6B63"));
                    invalidate();
                    break;
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    animate().scaleX(1f).scaleY(1f).setDuration(100L).start();
                    iconStrokePaint.setColor(normalIconColor);
                    invalidate();
                    break;
            }
            return super.onTouchEvent(event);
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float cx = getWidth() / 2f;
            float cy = getHeight() / 2f;
            float radius = Math.min(cx, cy) - dpF(getContext(), 1.0f);
            if (radius <= 0f) return;

            if (outlineOnly) {
                canvas.drawCircle(cx, cy, radius, borderPaint);
            } else {
                canvas.drawCircle(cx, cy, radius, bgPaint);
            }

            powerArc.set(cx - powerRadiusPx, cy - powerRadiusPx, cx + powerRadiusPx, cy + powerRadiusPx);
            canvas.drawArc(powerArc, -55f, 290f, false, iconStrokePaint);
            canvas.drawLine(cx, cy - stemTopPx, cx, cy - stemBottomPx, iconStrokePaint);
        }
    }

    private static int dp(Context context, float value) {
        return Math.round(dpF(context, value));
    }

    private static float dpF(Context context, float value) {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            context.getResources().getDisplayMetrics()
        );
    }
}

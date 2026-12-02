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
import android.graphics.SweepGradient;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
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
import android.view.animation.OvershootInterpolator;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Symmetrical Floating Liquid-Glass Capsule Tasbeeh Card:
 * - True full-pill floating vertical glass capsule detached cleanly from the screen edge
 * - Darker edgeless curved liquid glass (zero hard outer strokes, silky radial 3D dome sheen)
 * - 100% mathematically centered concentric layout:
 *     1. Top semicircular dome concentrically frames the 66dp golden wireframe progress dial
 *     2. Center symmetric outline-only Dhikr selector with centered micro-chevron below
 *     3. Bottom semicircular dome frames a 46dp Canvas-centered circular outline STOP button
 * - Smooth spring edge-entry/exit, animated edge-snap dragging, and 0ms wake updates
 */
public final class TasbeehOverlayManager {
    private static final TasbeehOverlayManager INSTANCE = new TasbeehOverlayManager();

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private Context registeredAppCtx;
    private WindowManager windowManager;
    private FrameLayout windowRoot;
    private LinearLayout capsuleCard;
    private WindowManager.LayoutParams layoutParams;
    private LinearLayout dhikrPill;
    private TextView dhikrNameView;
    private FrameLayout dialContainer;
    private WireframeDialView dialView;
    private TextView countValueView;
    private TextView subModView;

    private int lastDisplayedCount = -1;
    private boolean currentLeftEdge = false;
    private int windowWidthPx = 0;
    private int windowEdgeMarginPx = 0;
    private boolean isHiding = false;

    private ValueAnimator snapAnimator;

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

    public void hide() {
        mainHandler.post(this::hideAnimatedOrImmediate);
    }

    private void showOrUpdateInternal(Context appCtx, boolean animate) {
        if (!TasbeehStore.isActive(appCtx) || !TasbeehStore.canDrawOverlays(appCtx)) {
            hideImmediateInternal();
            return;
        }

        if (windowManager == null) {
            windowManager = (WindowManager) appCtx.getSystemService(Context.WINDOW_SERVICE);
        }
        if (windowManager == null) return;

        isHiding = false;
        boolean newlyAdded = false;

        if (windowRoot == null) {
            buildOverlayView(appCtx);
            try {
                windowManager.addView(windowRoot, layoutParams);
                registeredAppCtx = appCtx;
                appCtx.registerComponentCallbacks(configCallbacks);
                newlyAdded = true;
            } catch (Exception e) {
                windowRoot = null;
                capsuleCard = null;
                return;
            }
        }

        refreshValues(appCtx, animate && !newlyAdded);

        if (newlyAdded && animate && windowRoot != null) {
            float slideDistance = windowWidthPx + dp(appCtx, 14);
            float startTx = currentLeftEdge ? -slideDistance : slideDistance;
            windowRoot.setTranslationX(startTx);
            windowRoot.setAlpha(0f);
            windowRoot.animate()
                .translationX(0f)
                .alpha(1f)
                .setDuration(260L)
                .setInterpolator(new OvershootInterpolator(0.75f))
                .start();
        } else if (windowRoot != null) {
            windowRoot.setTranslationX(0f);
            windowRoot.setAlpha(1f);
        }
    }

    private void hideAnimatedOrImmediate() {
        if (windowRoot == null || windowManager == null) {
            hideImmediateInternal();
            return;
        }
        if (isHiding) return;
        isHiding = true;
        cancelSnapAnimator();
        float slideDistance = windowWidthPx + (registeredAppCtx != null ? dp(registeredAppCtx, 14) : 40);
        float exitTx = currentLeftEdge ? -slideDistance : slideDistance;
        try {
            windowRoot.animate().cancel();
            windowRoot.animate()
                .translationX(exitTx)
                .alpha(0f)
                .setDuration(170L)
                .setInterpolator(new DecelerateInterpolator())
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
        isHiding = false;
        cancelSnapAnimator();
        if (dialView != null) dialView.cancelAnimations();
        if (registeredAppCtx != null) {
            try {
                registeredAppCtx.unregisterComponentCallbacks(configCallbacks);
            } catch (Exception ignored) {
            }
            registeredAppCtx = null;
        }
        if (windowRoot != null && windowManager != null) {
            try { windowRoot.animate().cancel(); } catch (Exception ignored) {}
            try {
                windowManager.removeViewImmediate(windowRoot);
            } catch (Exception ignored) {
                try { windowManager.removeView(windowRoot); } catch (Exception ignored2) {}
            }
        }
        windowRoot = null;
        capsuleCard = null;
        layoutParams = null;
        dhikrPill = null;
        dhikrNameView = null;
        dialContainer = null;
        dialView = null;
        countValueView = null;
        subModView = null;
        lastDisplayedCount = -1;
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

    private int getSnapX(int screenW, boolean leftEdge) {
        if (leftEdge) {
            return windowEdgeMarginPx;
        }
        return Math.max(windowEdgeMarginPx, screenW - windowWidthPx - windowEdgeMarginPx);
    }

    private void repositionForCurrentScreen() {
        if (windowRoot == null || layoutParams == null || windowManager == null || registeredAppCtx == null) return;
        int[] dims = getScreenDimensions(registeredAppCtx);
        int screenW = dims[0];
        int screenH = dims[1];
        float yRatio = TasbeehStore.getOverlayYRatio(registeredAppCtx);
        layoutParams.x = getSnapX(screenW, currentLeftEdge);
        layoutParams.y = Math.max(dp(registeredAppCtx, 42), Math.min(screenH - dp(registeredAppCtx, 215), Math.round(screenH * yRatio)));
        try {
            windowManager.updateViewLayout(windowRoot, layoutParams);
        } catch (Exception ignored) {
        }
    }

    private void buildOverlayView(final Context appCtx) {
        int[] dims = getScreenDimensions(appCtx);
        final int screenW = dims[0];
        final int screenH = dims[1];

        final int capsuleWidthPx = dp(appCtx, 80);
        final int shadowPadPx = dp(appCtx, 8);
        windowWidthPx = capsuleWidthPx + shadowPadPx * 2;
        windowEdgeMarginPx = dp(appCtx, 2); // 2dp + 8dp shadow padding = clean 10dp floating gap from bezel

        currentLeftEdge = TasbeehStore.isOverlayLeftEdge(appCtx);
        float yRatio = TasbeehStore.getOverlayYRatio(appCtx);

        // Outer transparent wrapper so floating drop shadow renders cleanly without window-edge clipping
        windowRoot = new FrameLayout(appCtx);
        windowRoot.setClipChildren(false);
        windowRoot.setClipToPadding(false);
        windowRoot.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        windowRoot.setPadding(shadowPadPx, shadowPadPx, shadowPadPx, shadowPadPx);

        // Symmetrical full-pill Floating Liquid-Glass Capsule (80dp wide, 40dp semicircular top & bottom caps)
        capsuleCard = new LinearLayout(appCtx);
        capsuleCard.setOrientation(LinearLayout.VERTICAL);
        capsuleCard.setGravity(Gravity.CENTER_HORIZONTAL);
        capsuleCard.setClipChildren(false);
        capsuleCard.setClipToPadding(false);
        capsuleCard.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        int padSide = dp(appCtx, 7);
        int padTop = dp(appCtx, 7);     // 7dp + 33dp dial radius = 40dp -> exact concentricity with top cap
        int padBottom = dp(appCtx, 16); // 16dp + 24dp stop radius = 40dp -> exact concentricity with bottom cap
        capsuleCard.setPadding(padSide, padTop, padSide, padBottom);
        applyCapsuleGlassBackground(appCtx);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            capsuleCard.setElevation(dp(appCtx, 14));
        }

        // 1. Concentric Wireframe Gold Circular Dial (66dp diameter nestled inside 40dp top dome)
        int dialSizePx = dp(appCtx, 66);
        dialContainer = new FrameLayout(appCtx);
        dialContainer.setClipChildren(false);
        LinearLayout.LayoutParams dialContLp = new LinearLayout.LayoutParams(dialSizePx, dialSizePx);
        dialContLp.gravity = Gravity.CENTER_HORIZONTAL;
        dialContLp.bottomMargin = dp(appCtx, 6);

        dialView = new WireframeDialView(appCtx);
        dialContainer.addView(
            dialView,
            new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        );

        LinearLayout centerTextStack = new LinearLayout(appCtx);
        centerTextStack.setOrientation(LinearLayout.VERTICAL);
        centerTextStack.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams stackLp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        );
        stackLp.gravity = Gravity.CENTER;

        countValueView = new TextView(appCtx);
        countValueView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17.5f);
        countValueView.setTextColor(Color.parseColor("#FFFFFF"));
        countValueView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            countValueView.setFontFeatureSettings("tnum");
        }
        countValueView.setGravity(Gravity.CENTER);
        countValueView.setSingleLine(true);
        countValueView.setIncludeFontPadding(false);
        countValueView.setShadowLayer(5.5f, 0f, 1.5f, Color.parseColor("#F0000000"));
        centerTextStack.addView(countValueView);

        subModView = new TextView(appCtx);
        subModView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 7.5f);
        subModView.setTextColor(Color.parseColor("#F2D272"));
        subModView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            subModView.setFontFeatureSettings("tnum");
        }
        subModView.setGravity(Gravity.CENTER);
        subModView.setSingleLine(true);
        subModView.setIncludeFontPadding(false);
        subModView.setShadowLayer(4f, 0f, 1f, Color.parseColor("#E6000000"));
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        subLp.topMargin = dp(appCtx, 1.5f);
        centerTextStack.addView(subModView, subLp);

        dialContainer.addView(centerTextStack, stackLp);
        capsuleCard.addView(dialContainer, dialContLp);

        // 2. Symmetrical Centered Outline-Only English Dhikr Pill (zero trailing skew, centered chevron below)
        dhikrPill = new LinearLayout(appCtx);
        dhikrPill.setOrientation(LinearLayout.VERTICAL);
        dhikrPill.setGravity(Gravity.CENTER);
        dhikrPill.setPadding(dp(appCtx, 4), dp(appCtx, 5), dp(appCtx, 4), dp(appCtx, 4));
        GradientDrawable dhikrOutline = new GradientDrawable();
        dhikrOutline.setColor(Color.TRANSPARENT);
        dhikrOutline.setCornerRadius(dp(appCtx, 14));
        dhikrOutline.setStroke(dp(appCtx, 0.85f), Color.parseColor("#80E5C158"));
        dhikrPill.setBackground(dhikrOutline);

        dhikrNameView = new TextView(appCtx);
        dhikrNameView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 8.8f);
        dhikrNameView.setTextColor(Color.parseColor("#F5DF98"));
        dhikrNameView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        dhikrNameView.setGravity(Gravity.CENTER);
        dhikrNameView.setSingleLine(true);
        dhikrNameView.setEllipsize(TextUtils.TruncateAt.END);
        dhikrNameView.setIncludeFontPadding(false);
        dhikrNameView.setShadowLayer(4.5f, 0f, 1.2f, Color.parseColor("#E6000000"));
        dhikrPill.addView(
            dhikrNameView,
            new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        );

        ChevronView chevron = new ChevronView(appCtx);
        LinearLayout.LayoutParams chevLp = new LinearLayout.LayoutParams(dp(appCtx, 9), dp(appCtx, 4.5f));
        chevLp.gravity = Gravity.CENTER_HORIZONTAL;
        chevLp.topMargin = dp(appCtx, 2.5f);
        dhikrPill.addView(chevron, chevLp);

        LinearLayout.LayoutParams pillLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        pillLp.gravity = Gravity.CENTER_HORIZONTAL;
        pillLp.bottomMargin = dp(appCtx, 10);
        capsuleCard.addView(dhikrPill, pillLp);

        // 3. Concentric Circular Outline-Only STOP Button (48dp circle -> 16dp uniform halo inside 40dp bottom cap)
        int stopSizePx = dp(appCtx, 48);
        OutlineStopButtonView stopBtn = new OutlineStopButtonView(appCtx);
        stopBtn.setOnClickListener(v -> TasbeehController.stopMode(appCtx));
        LinearLayout.LayoutParams stopLp = new LinearLayout.LayoutParams(stopSizePx, stopSizePx);
        stopLp.gravity = Gravity.CENTER_HORIZONTAL;
        capsuleCard.addView(stopBtn, stopLp);

        FrameLayout.LayoutParams capsuleLp = new FrameLayout.LayoutParams(
            capsuleWidthPx,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        capsuleLp.gravity = Gravity.CENTER_HORIZONTAL;
        windowRoot.addView(capsuleCard, capsuleLp);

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
        layoutParams.gravity = Gravity.TOP | Gravity.LEFT;
        layoutParams.x = getSnapX(screenW, currentLeftEdge);
        layoutParams.y = Math.max(dp(appCtx, 42), Math.min(screenH - dp(appCtx, 215), Math.round(screenH * yRatio)));

        installDragAndTapHandler(appCtx);
    }

    private void installDragAndTapHandler(final Context appCtx) {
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
                            int minX = windowEdgeMarginPx;
                            int maxX = Math.max(minX, screenW - windowWidthPx - windowEdgeMarginPx);
                            layoutParams.x = Math.max(minX, Math.min(maxX, Math.round(startX + dx)));
                            layoutParams.y = Math.max(dp(appCtx, 42), Math.min(screenH - dp(appCtx, 215), Math.round(startY + dy)));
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
                            currentLeftEdge = snapLeft;

                            snapAnimator = ValueAnimator.ofInt(fromX, toX);
                            snapAnimator.setDuration(230L);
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
                            if (v == dhikrPill || v == dhikrNameView) {
                                TasbeehStore.cycleSelectedDhikr(appCtx, 1);
                                TasbeehController.flushWidgetUpdateNow(appCtx);
                            } else if (v == dialContainer) {
                                TasbeehController.handleHardwareCount(appCtx, TasbeehController.SOURCE_MANUAL);
                            }
                        }
                        return true;
                }
                return false;
            }
        };

        capsuleCard.setOnTouchListener(dragListener);
        dhikrPill.setOnTouchListener(dragListener);
        dialContainer.setOnTouchListener(dragListener);
    }

    private void applyCapsuleGlassBackground(Context appCtx) {
        if (capsuleCard == null) return;
        float r = dpF(appCtx, 40f); // Exact semicircle cap for 80dp wide floating glass capsule

        // 1. Darker translucent smoked curved-glass body (zero hard outer border/stroke)
        GradientDrawable glassBody = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            new int[] {
                Color.parseColor("#96181C2E"),
                Color.parseColor("#7E0C0F1A"),
                Color.parseColor("#9807080F")
            }
        );
        glassBody.setCornerRadius(r);

        // 2. Silky convex 3D radial dome sheen across the upper curved cap
        GradientDrawable topDomeSheen = new GradientDrawable();
        topDomeSheen.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        topDomeSheen.setGradientCenter(0.5f, 0.04f);
        topDomeSheen.setGradientRadius(dpF(appCtx, 105f));
        topDomeSheen.setColors(new int[] {
            Color.parseColor("#2EFFF0C2"),
            Color.parseColor("#0DFFFFFF"),
            Color.parseColor("#00FFFFFF")
        });
        topDomeSheen.setCornerRadius(r);

        // 3. Soft warm gold curved refraction glow along the bottom cap
        GradientDrawable bottomGlow = new GradientDrawable();
        bottomGlow.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        bottomGlow.setGradientCenter(0.5f, 0.96f);
        bottomGlow.setGradientRadius(dpF(appCtx, 85f));
        bottomGlow.setColors(new int[] {
            Color.parseColor("#22E5C158"),
            Color.parseColor("#08E5C158"),
            Color.parseColor("#00FFFFFF")
        });
        bottomGlow.setCornerRadius(r);

        LayerDrawable layered = new LayerDrawable(new Drawable[] { glassBody, topDomeSheen, bottomGlow });
        capsuleCard.setBackground(layered);
    }

    private void refreshValues(Context appCtx, boolean animate) {
        if (windowRoot == null || dhikrNameView == null || countValueView == null) return;
        TasbeehStore.DhikrItem selected = TasbeehStore.getSelectedDhikr(appCtx);
        int count = TasbeehStore.getTodayCount(appCtx, selected.id);

        dhikrNameView.setText(selected.shortEn);
        countValueView.setText(String.valueOf(count));

        float countSp = count >= 10000 ? 12.5f : (count >= 1000 ? 14.5f : (count >= 100 ? 16.5f : 18f));
        countValueView.setTextSize(TypedValue.COMPLEX_UNIT_SP, countSp);

        int mod = count == 0 ? 0 : (count % 100 == 0 ? 100 : count % 100);
        if (subModView != null) {
            subModView.setText(mod + "/100");
        }

        boolean countChanged = (lastDisplayedCount != -1 && lastDisplayedCount != count);
        boolean hitMilestone = countChanged && count > 0 && (count % 100 == 0 || (count / 100) > (lastDisplayedCount / 100));

        if (dialView != null) {
            dialView.setProgress(mod, animate && countChanged);
            if (animate && hitMilestone) {
                dialView.triggerMilestoneGlow();
            }
        }

        if (animate && countChanged && dialContainer != null) {
            float peakScale = hitMilestone ? 1.12f : 1.07f;
            dialContainer.animate().cancel();
            dialContainer.animate()
                .scaleX(peakScale)
                .scaleY(peakScale)
                .setDuration(75L)
                .withEndAction(() -> {
                    if (dialContainer != null) {
                        dialContainer.animate()
                            .scaleX(1f)
                            .scaleY(1f)
                            .setDuration(125L)
                            .setInterpolator(new DecelerateInterpolator())
                            .start();
                    }
                })
                .start();
        }
        lastDisplayedCount = count;
    }

    /**
     * Mathematically centered delicate downward chevron indicator for Dhikr switching.
     */
    private static final class ChevronView extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();

        ChevronView(Context context) {
            super(context);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(dpF(context, 1.15f));
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setStrokeJoin(Paint.Join.ROUND);
            paint.setColor(Color.parseColor("#BBE5C158"));
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float w = getWidth();
            float h = getHeight();
            float padX = dpF(getContext(), 1.2f);
            float padY = dpF(getContext(), 0.8f);
            path.reset();
            path.moveTo(padX, padY);
            path.lineTo(w / 2f, h - padY);
            path.lineTo(w - padX, padY);
            canvas.drawPath(path, paint);
        }
    }

    /**
     * 100% Canvas-centered circular outline-only STOP button (transparent interior, zero skew).
     */
    private static final class OutlineStopButtonView extends View {
        private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint iconPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF iconRect = new RectF();
        private final float strokePx;
        private final float iconHalfPx;
        private final float iconCornerPx;
        private final float iconOffsetYPx;
        private final float textOffsetYPx;

        OutlineStopButtonView(Context context) {
            super(context);
            setClickable(true);
            strokePx = dpF(context, 1.15f);
            iconHalfPx = dpF(context, 4.2f);
            iconCornerPx = dpF(context, 2.0f);
            iconOffsetYPx = dpF(context, -5.5f);
            textOffsetYPx = dpF(context, 9.2f);

            ringPaint.setStyle(Paint.Style.STROKE);
            ringPaint.setStrokeWidth(strokePx);
            ringPaint.setColor(Color.parseColor("#D9FF6B63"));

            iconPaint.setStyle(Paint.Style.FILL);
            iconPaint.setColor(Color.parseColor("#FF7A73"));

            textPaint.setColor(Color.parseColor("#FF8A84"));
            textPaint.setTextSize(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_SP, 7.2f, context.getResources().getDisplayMetrics()
            ));
            textPaint.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
            textPaint.setTextAlign(Paint.Align.CENTER);
        }

        @Override
        public boolean onTouchEvent(MotionEvent event) {
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    animate().scaleX(0.92f).scaleY(0.92f).setDuration(60L).start();
                    break;
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    animate().scaleX(1f).scaleY(1f).setDuration(100L).start();
                    break;
            }
            return super.onTouchEvent(event);
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float cx = getWidth() / 2f;
            float cy = getHeight() / 2f;
            float radius = Math.min(cx, cy) - strokePx;
            if (radius <= 0f) return;

            // 1. Crisp circular outline ring (transparent interior)
            canvas.drawCircle(cx, cy, radius, ringPaint);

            // 2. Mathematically centered rounded stop square
            float iconCy = cy + iconOffsetYPx;
            iconRect.set(cx - iconHalfPx, iconCy - iconHalfPx, cx + iconHalfPx, iconCy + iconHalfPx);
            canvas.drawRoundRect(iconRect, iconCornerPx, iconCornerPx, iconPaint);

            // 3. Mathematically centered STOP label
            canvas.drawText("STOP", cx, cy + textOffsetYPx, textPaint);
        }
    }

    /**
     * Pure transparent wireframe golden progress ring (no solid disc fill).
     */
    private static final class WireframeDialView extends View {
        private final Paint trackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint arcPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint flashRingPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint orbGlowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint orbCorePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF arcBounds = new RectF();

        private float displayedProgress = 0f;
        private float milestoneFlash = 0f;
        private ValueAnimator progressAnimator;
        private ValueAnimator flashAnimator;
        private final float strokeWidthPx;
        private final float orbRadiusPx;

        WireframeDialView(Context context) {
            super(context);
            strokeWidthPx = dpF(context, 3.2f);
            orbRadiusPx = dpF(context, 2.7f);

            trackPaint.setStyle(Paint.Style.STROKE);
            trackPaint.setStrokeWidth(dpF(context, 1.3f));
            trackPaint.setColor(Color.parseColor("#55FFFFFF"));

            arcPaint.setStyle(Paint.Style.STROKE);
            arcPaint.setStrokeWidth(strokeWidthPx);
            arcPaint.setStrokeCap(Paint.Cap.ROUND);

            flashRingPaint.setStyle(Paint.Style.STROKE);
            flashRingPaint.setStrokeWidth(dpF(context, 1.8f));
            flashRingPaint.setColor(Color.parseColor("#FFE599"));

            orbGlowPaint.setStyle(Paint.Style.FILL);
            orbGlowPaint.setColor(Color.parseColor("#88FFE599"));

            orbCorePaint.setStyle(Paint.Style.FILL);
            orbCorePaint.setColor(Color.parseColor("#FFF9DF"));
        }

        void setProgress(int target, boolean animate) {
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
            progressAnimator.setDuration(190L);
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
            flashAnimator.setDuration(640L);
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
            float cx = w / 2f;
            float cy = h / 2f;
            float pad = strokeWidthPx / 2f + dpF(getContext(), 2.8f);
            arcBounds.set(pad, pad, w - pad, h - pad);

            SweepGradient sweep = new SweepGradient(
                cx,
                cy,
                new int[] {
                    Color.parseColor("#B8912E"),
                    Color.parseColor("#E5C158"),
                    Color.parseColor("#FFF0B8"),
                    Color.parseColor("#FFE48F"),
                    Color.parseColor("#B8912E")
                },
                new float[] { 0f, 0.35f, 0.72f, 0.95f, 1f }
            );
            arcPaint.setShader(sweep);
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float cx = getWidth() / 2f;
            float cy = getHeight() / 2f;
            float radius = Math.min(arcBounds.width(), arcBounds.height()) / 2f;
            if (radius <= 0f) return;

            // Delicate wireframe track ring
            canvas.drawCircle(cx, cy, radius, trackPaint);

            // Milestone expanding gold halo ring
            if (milestoneFlash > 0.01f) {
                flashRingPaint.setAlpha(Math.round(milestoneFlash * 220f));
                float haloRadius = radius + (1f - milestoneFlash) * dpF(getContext(), 4f);
                canvas.drawCircle(cx, cy, haloRadius, flashRingPaint);
            }

            // Golden progress arc + luminous leading orb
            if (displayedProgress > 0.2f) {
                float sweepAngle = (displayedProgress / 100f) * 360f;
                canvas.save();
                canvas.rotate(-90f, cx, cy);
                canvas.drawArc(arcBounds, 0f, sweepAngle, false, arcPaint);

                double rad = Math.toRadians(sweepAngle);
                float tipX = cx + (float) (radius * Math.cos(rad));
                float tipY = cy + (float) (radius * Math.sin(rad));
                canvas.drawCircle(tipX, tipY, orbRadiusPx * 1.6f, orbGlowPaint);
                canvas.drawCircle(tipX, tipY, orbRadiusPx * 0.85f, orbCorePaint);
                canvas.restore();
            }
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

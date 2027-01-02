package com.deen.app;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.Settings;
import android.text.TextUtils;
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
 * Sleek Luxury Side-Edge Sliding Prayer Pre-Reminder Overlay (10 minutes before prayer).
 * Slides horizontally out from the right edge of the phone screen with an Overshoot ease,
 * glowing gold accent bar, countdown progress sweep, 1-tap/swipe dismiss, and auto-retract after 8s.
 */
public final class PrayerPreReminderOverlay {

    private static final long AUTO_DISMISS_MS = 8000L;
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());

    private static WindowManager activeWm = null;
    private static View activeRoot = null;
    private static View activeCard = null;
    private static Runnable pendingDismiss = null;
    private static MediaPlayer activeVoicePlayer = null;
    private static android.os.PowerManager.WakeLock chimeWakeLock = null;

    private PrayerPreReminderOverlay() {}

    public static boolean isScreenUnlocked(Context context) {
        if (context == null) return false;
        Context appCtx = context.getApplicationContext();
        try {
            android.app.KeyguardManager km = (android.app.KeyguardManager) appCtx.getSystemService(Context.KEYGUARD_SERVICE);
            if (km != null && km.isKeyguardLocked()) {
                return false;
            }
            android.os.PowerManager pm = (android.os.PowerManager) appCtx.getSystemService(Context.POWER_SERVICE);
            if (pm != null && !pm.isInteractive()) {
                return false;
            }
        } catch (Exception ignored) {
        }
        return true;
    }

    public static boolean canShow(Context context) {
        if (context == null) return false;
        Context appCtx = context.getApplicationContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(appCtx)) {
            return false;
        }
        return isScreenUnlocked(appCtx);
    }

    public static boolean show(Context context, String prayerNameAr, String prayerNameEn) {
        return show(context, prayerNameAr, prayerNameEn, false);
    }

    public static boolean show(Context context, String prayerNameAr, String prayerNameEn, boolean isSunrise) {
        return show(context, prayerNameAr, prayerNameEn, isSunrise, isSunrise ? 1 : 3);
    }

    public static boolean show(
        Context context,
        String prayerNameAr,
        String prayerNameEn,
        boolean isSunrise,
        int prayerIndex
    ) {
        return show(context, prayerNameAr, prayerNameEn, isSunrise, prayerIndex, null);
    }

    public static boolean show(
        Context context,
        String prayerNameAr,
        String prayerNameEn,
        boolean isSunrise,
        int prayerIndex,
        Runnable onOverlayFailed
    ) {
        if (context == null) return false;
        final Context appCtx = context.getApplicationContext();
        // Play the peaceful Hijaz Islamic chime
        playIslamicChime(appCtx);
        if (!canShow(appCtx)) return false;
        MAIN_HANDLER.post(() -> {
            boolean isAr = "ar".equals(TasbeehStore.getWidgetLang(appCtx));
            String titleStr = isAr
                ? ("متبقي ١٠ دقائق على " + prayerNameAr)
                : ("10 min until " + prayerNameEn);
            String subStr = isAr
                ? (isSunrise ? "بادر بصلاة الفجر • اضغط للإخفاء" : "استعد للصلاة • اضغط للإخفاء")
                : (isSunrise ? "Pray Fajr before sunrise • Tap to dismiss" : "Prepare for prayer • Tap to dismiss");
            showOnMainThread(appCtx, titleStr, subStr, isSunrise ? "☀" : "☾", AUTO_DISMISS_MS, false, true, null, true, onOverlayFailed);
        });
        return true;
    }

    private static void playIslamicChime(Context ctx) {
        MAIN_HANDLER.post(() -> {
            stopVoicePlayer();
            MediaPlayer mp = null;
            try {
                android.media.AudioManager am = (android.media.AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
                int mode = am != null ? am.getMode() : android.media.AudioManager.MODE_NORMAL;
                if (mode == android.media.AudioManager.MODE_IN_CALL
                        || mode == android.media.AudioManager.MODE_IN_COMMUNICATION
                        || mode == android.media.AudioManager.MODE_RINGTONE) {
                    return;
                }
                android.os.PowerManager pm = (android.os.PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    chimeWakeLock = pm.newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "deen:ChimeWakeLock");
                    chimeWakeLock.setReferenceCounted(false);
                    chimeWakeLock.acquire(10_000L);
                }
                mp = new MediaPlayer();
                mp.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build());
                mp.setVolume(0.92f, 0.92f);
                try (AssetFileDescriptor afd = ctx.getResources().openRawResourceFd(R.raw.pre_prayer_chime)) {
                    if (afd == null) {
                        mp.release();
                        stopVoicePlayer();
                        return;
                    }
                    mp.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
                }
                final MediaPlayer target = mp;
                mp.setOnPreparedListener(player -> {
                    if (activeVoicePlayer != target) {
                        try { player.release(); } catch (Exception ignored) {}
                        return;
                    }
                    try { player.start(); } catch (Exception e) { stopVoicePlayer(); }
                });
                mp.setOnCompletionListener(player -> stopVoicePlayer());
                mp.setOnErrorListener((player, what, extra) -> {
                    stopVoicePlayer();
                    return true;
                });
                activeVoicePlayer = mp;
                mp.prepareAsync();
            } catch (Exception ignored) {
                if (mp != null && mp != activeVoicePlayer) {
                    try { mp.release(); } catch (Exception ignored2) {}
                }
                stopVoicePlayer();
            }
        });
    }

    private static void stopVoicePlayer() {
        if (activeVoicePlayer != null) {
            try {
                if (activeVoicePlayer.isPlaying()) activeVoicePlayer.stop();
            } catch (Exception ignored) {
            }
            try {
                activeVoicePlayer.release();
            } catch (Exception ignored) {
            }
            activeVoicePlayer = null;
        }
        if (chimeWakeLock != null) {
            try {
                if (chimeWakeLock.isHeld()) chimeWakeLock.release();
            } catch (Exception ignored) {}
            chimeWakeLock = null;
        }
    }

    public static boolean showPrayerTime(Context context, String prayerNameAr, String prayerNameEn, boolean isSunrise) {
        return showPrayerTime(context, prayerNameAr, prayerNameEn, isSunrise, null);
    }

    public static boolean showPrayerTime(Context context, String prayerNameAr, String prayerNameEn, boolean isSunrise, Runnable onOverlayFailed) {
        if (context == null) return false;
        final Context appCtx = context.getApplicationContext();
        if (isSunrise) {
            playIslamicChime(appCtx);
        }
        if (!canShow(appCtx)) return false;
        MAIN_HANDLER.post(() -> {
            boolean isAr = "ar".equals(TasbeehStore.getWidgetLang(appCtx));
            String titleStr = isAr
                ? ("حان الآن موعد " + prayerNameAr)
                : ("Time for " + prayerNameEn);
            String subStr = isAr
                ? (isSunrise ? "أشرقت الشمس • اضغط للإخفاء" : "حي على الصلاة • اضغط لإيقاف الأذان")
                : (isSunrise ? "Sun has risen • Tap to dismiss" : "Hayya 'alas-Salah • Tap to stop Adhan");
            showOnMainThread(appCtx, titleStr, subStr, isSunrise ? "☀" : "☾", 10_000L, !isSunrise, true, null, true, onOverlayFailed);
        });
        return true;
    }

    public static boolean showIqamah(Context context, String prayerNameAr, String prayerNameEn) {
        return showIqamah(context, prayerNameAr, prayerNameEn, null);
    }

    public static boolean showIqamah(Context context, String prayerNameAr, String prayerNameEn, Runnable onOverlayFailed) {
        if (context == null) return false;
        final Context appCtx = context.getApplicationContext();
        playIslamicChime(appCtx);
        if (!canShow(appCtx)) return false;
        MAIN_HANDLER.post(() -> {
            boolean isAr = "ar".equals(TasbeehStore.getWidgetLang(appCtx));
            String titleStr = isAr
                ? ("إقامة " + prayerNameAr)
                : ("Iqamah • " + prayerNameEn);
            String subStr = isAr
                ? "قد قامت الصلاة • اضغط للإخفاء"
                : "Prayer is starting • Tap to dismiss";
            showOnMainThread(appCtx, titleStr, subStr, "✦", AUTO_DISMISS_MS, false, true, null, true, onOverlayFailed);
        });
        return true;
    }

    public static boolean showAzkarReminder(Context context, String title, String body) {
        return showAzkarReminder(context, title, body, null);
    }

    public static boolean showAzkarReminder(Context context, String title, String body, String openRoute) {
        return showAzkarReminder(context, title, body, openRoute, null);
    }

    public static boolean showAzkarReminder(Context context, String title, String body, String openRoute, Runnable onOverlayFailed) {
        if (context == null) return false;
        final Context appCtx = context.getApplicationContext();
        playIslamicChime(appCtx);
        if (!canShow(appCtx)) return false;
        MAIN_HANDLER.post(() -> {
            boolean isAr = "ar".equals(TasbeehStore.getWidgetLang(appCtx));
            String t = (title != null && !title.isEmpty())
                ? title.replace("دين — ", "").replace("Deen — ", "")
                : (isAr ? "تذكير الأذكار" : "Azkar Reminder");
            String b = (body != null && !body.isEmpty())
                ? body
                : (isAr ? "اضغط للإخفاء" : "Tap to dismiss");
            showOnMainThread(appCtx, t, b, "✦", AUTO_DISMISS_MS, false, true, openRoute, false, onOverlayFailed);
        });
        return true;
    }

    public static boolean showFloatingDhikr(Context context, String dhikrText) {
        return showFloatingDhikr(context, dhikrText, 3000L, null);
    }

    public static boolean showFloatingDhikr(Context context, String dhikrText, Runnable onOverlayFailed) {
        return showFloatingDhikr(context, dhikrText, 3000L, onOverlayFailed);
    }

    public static boolean showFloatingDhikr(Context context, String dhikrText, long durationMs, Runnable onOverlayFailed) {
        if (context == null || dhikrText == null || dhikrText.trim().isEmpty()) return false;
        final Context appCtx = context.getApplicationContext();
        if (!canShow(appCtx)) return false;
        final String safeText = dhikrText.trim();
        final long safeDurationMs = Math.max(1500L, Math.min(30_000L, durationMs));
        MAIN_HANDLER.post(() -> {
            boolean isAr = "ar".equals(TasbeehStore.getWidgetLang(appCtx));
            String sub = isAr ? "ذكر الله • اضغط للإخفاء" : "Remembrance • Tap to dismiss";
            showOnMainThread(appCtx, safeText, sub, "✦", safeDurationMs, false, false, null, true, onOverlayFailed);
        });
        return true;
    }

    public static boolean showTasbeehMilestone(
        Context context,
        String dhikrLabelAr,
        String dhikrLabelEn,
        int count,
        int todayTotal
    ) {
        if (context == null) return false;
        final Context appCtx = context.getApplicationContext();
        if (!canShow(appCtx)) return false;
        MAIN_HANDLER.post(() -> {
            boolean isAr = "ar".equals(TasbeehStore.getWidgetLang(appCtx));
            String safeAr = (dhikrLabelAr != null && !dhikrLabelAr.isEmpty()) ? dhikrLabelAr : "التسبيح";
            String safeEn = (dhikrLabelEn != null && !dhikrLabelEn.isEmpty()) ? dhikrLabelEn : "Tasbeeh";
            String titleStr = isAr
                ? ("ما شاء الله • أتممت " + MushafWidgetStore.toArabicDigits(count) + " مرة")
                : ("Masha'Allah • " + count + " Completed");
            String subStr = isAr
                ? (safeAr + " • إجمالي اليوم " + MushafWidgetStore.toArabicDigits(todayTotal))
                : (safeEn + " • Today's total: " + todayTotal);
            showOnMainThread(appCtx, titleStr, subStr, "✦", AUTO_DISMISS_MS, false, false, null, false);
        });
        return true;
    }

    private static void showOnMainThread(
        Context ctx,
        String titleStr,
        String subStr,
        String iconGlyph,
        long dismissMs
    ) {
        showOnMainThread(ctx, titleStr, subStr, iconGlyph, dismissMs, false, true);
    }

    private static void showOnMainThread(
        Context ctx,
        String titleStr,
        String subStr,
        String iconGlyph,
        long dismissMs,
        boolean stopAdhanOnTap
    ) {
        showOnMainThread(ctx, titleStr, subStr, iconGlyph, dismissMs, stopAdhanOnTap, true);
    }

    private static void showOnMainThread(
        Context ctx,
        String titleStr,
        String subStr,
        String iconGlyph,
        long dismissMs,
        boolean stopAdhanOnTap,
        boolean playHaptic
    ) {
        showOnMainThread(ctx, titleStr, subStr, iconGlyph, dismissMs, stopAdhanOnTap, playHaptic, null);
    }

    private static void showOnMainThread(
        Context ctx,
        String titleStr,
        String subStr,
        String iconGlyph,
        long dismissMs,
        boolean stopAdhanOnTap,
        boolean playHaptic,
        String openRouteOnTap
    ) {
        showOnMainThread(ctx, titleStr, subStr, iconGlyph, dismissMs, stopAdhanOnTap, playHaptic, openRouteOnTap, false);
    }

    private static void showOnMainThread(
        Context ctx,
        String titleStr,
        String subStr,
        String iconGlyph,
        long dismissMs,
        boolean stopAdhanOnTap,
        boolean playHaptic,
        String openRouteOnTap,
        boolean singleLine
    ) {
        showOnMainThread(ctx, titleStr, subStr, iconGlyph, dismissMs, stopAdhanOnTap, playHaptic, openRouteOnTap, singleLine, null);
    }

    private static void showOnMainThread(
        Context ctx,
        String titleStr,
        String subStr,
        String iconGlyph,
        long dismissMs,
        boolean stopAdhanOnTap,
        boolean playHaptic,
        String openRouteOnTap,
        boolean singleLine,
        Runnable onOverlayFailed
    ) {
        dismissImmediate();

        try {
            WindowManager wm = (WindowManager) ctx.getSystemService(Context.WINDOW_SERVICE);
            if (wm == null) return;

            boolean isAr = "ar".equals(TasbeehStore.getWidgetLang(ctx));
            String clockStyle = TasbeehStore.getWidgetClockStyle(ctx);
            TasbeehWidgetClockRenderer.ThemePalette palette = TasbeehWidgetClockRenderer.getPalette(clockStyle);

            int accent = palette.accent;
            int inkPrimary = palette.inkPrimary;
            int inkSecondary = palette.inkSecondary;
            int bgColor = palette.isLight ? Color.argb(246, 250, 245, 234) : Color.argb(244, 13, 15, 20);

            // Outer container (for clean slide animation clipping)
            FrameLayout root = new FrameLayout(ctx);
            root.setClipChildren(false);
            root.setClipToPadding(false);

            // Horizontal Side-Edge Card (rounded on the inner/left side, flush with the right edge!)
            LinearLayout card = new LinearLayout(ctx);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setLayoutDirection(isAr ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);

            float r = dp(ctx, 22);
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(bgColor);
            bg.setCornerRadii(new float[] { r, r, 0f, 0f, 0f, 0f, r, r });
            card.setBackground(bg);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                card.setElevation(dp(ctx, 14));
            }

            int screenW = ctx.getResources().getDisplayMetrics().widthPixels;
            int maxCardW = Math.min(dp(ctx, 412), screenW - dp(ctx, 10));
            int maxTextW = Math.max(dp(ctx, 230), maxCardW - dp(ctx, 68));

            // Content Row: Gold Badge + Title & Subtitle (clean, NO moving progress bar!)
            LinearLayout row = new LinearLayout(ctx);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(dp(ctx, 16), dp(ctx, 12), dp(ctx, 14), dp(ctx, 12));

            // Glowing Gold Crescent / Sun Badge
            TextView iconBadge = new TextView(ctx);
            iconBadge.setText(iconGlyph);
            iconBadge.setTextColor(accent);
            iconBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
            iconBadge.setGravity(Gravity.CENTER);
            GradientDrawable badgeBg = new GradientDrawable();
            badgeBg.setShape(GradientDrawable.OVAL);
            badgeBg.setColor(Color.argb(36, Color.red(accent), Color.green(accent), Color.blue(accent)));
            iconBadge.setBackground(badgeBg);
            LinearLayout.LayoutParams iconLp = new LinearLayout.LayoutParams(dp(ctx, 32), dp(ctx, 32));
            if (isAr) {
                iconLp.leftMargin = dp(ctx, 10);
            } else {
                iconLp.rightMargin = dp(ctx, 10);
            }
            iconBadge.setLayoutParams(iconLp);

            // Text Column
            LinearLayout textCol = new LinearLayout(ctx);
            textCol.setOrientation(LinearLayout.VERTICAL);
            textCol.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ));

            TextView title = new TextView(ctx);
            title.setText(titleStr);
            title.setTextColor(inkPrimary);
            title.setTypeface(Typeface.DEFAULT_BOLD);
            title.setGravity(isAr ? Gravity.RIGHT : Gravity.LEFT);

            TextView sub = new TextView(ctx);
            sub.setText(subStr);
            sub.setTextColor(inkSecondary);
            sub.setGravity(isAr ? Gravity.RIGHT : Gravity.LEFT);

            if (singleLine) {
                int titleNeededW = fitSingleLineText(title, titleStr, 14.0f, 9.5f, maxTextW);
                int subNeededW = fitSingleLineText(sub, subStr, 11.5f, 9.0f, maxTextW);
                int exactColW = Math.min(maxTextW, Math.max(titleNeededW, subNeededW));
                textCol.setLayoutParams(new LinearLayout.LayoutParams(
                    exactColW,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ));
                title.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ));
                LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                );
                subLp.topMargin = dp(ctx, 2);
                sub.setLayoutParams(subLp);
            } else {
                title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
                title.setSingleLine(false);
                title.setMaxLines(2);
                title.setEllipsize(TextUtils.TruncateAt.END);
                title.setMaxWidth(maxTextW);

                sub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
                sub.setSingleLine(false);
                sub.setMaxLines(2);
                sub.setEllipsize(TextUtils.TruncateAt.END);
                sub.setMaxWidth(maxTextW);
                LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                );
                subLp.topMargin = dp(ctx, 2);
                sub.setLayoutParams(subLp);
            }

            textCol.addView(title);
            textCol.addView(sub);

            row.addView(iconBadge);
            row.addView(textCol);
            card.addView(row);

            FrameLayout.LayoutParams cardLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            );
            root.addView(card, cardLp);

            // Tap or Swipe Right to Dismiss immediately
            final float[] downX = new float[1];
            card.setOnTouchListener((v, ev) -> {
                switch (ev.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        downX[0] = ev.getRawX();
                        return true;
                    case MotionEvent.ACTION_MOVE: {
                        float dx = ev.getRawX() - downX[0];
                        if (dx > 0) {
                            card.setTranslationX(dx);
                        }
                        return true;
                    }
                    case MotionEvent.ACTION_UP:
                    case MotionEvent.ACTION_CANCEL: {
                        float dx = ev.getRawX() - downX[0];
                        if (Math.abs(dx) < dp(ctx, 14) || dx > dp(ctx, 48)) {
                            stopVoicePlayer();
                            if (stopAdhanOnTap) {
                                try {
                                    ctx.stopService(new android.content.Intent(ctx, AdhanPlaybackService.class));
                                } catch (Exception ignored) {
                                }
                            } else if (Math.abs(dx) < dp(ctx, 14) && openRouteOnTap != null && !openRouteOnTap.isEmpty()) {
                                try {
                                    android.content.Intent openIntent = new android.content.Intent(ctx, MainActivity.class);
                                    openIntent.setFlags(
                                        android.content.Intent.FLAG_ACTIVITY_NEW_TASK
                                            | android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP
                                            | android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP
                                    );
                                    openIntent.putExtra("open_route", openRouteOnTap);
                                    ctx.startActivity(openIntent);
                                } catch (Exception ignored) {
                                }
                            }
                            slideOutAndDismiss(card, root);
                        } else {
                            card.animate().translationX(0f).setDuration(180).start();
                        }
                        return true;
                    }
                }
                return false;
            });

            int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

            WindowManager.LayoutParams wmParams = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                overlayType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
            );
            // Always anchor to physical RIGHT edge so right-rounded card, right-swipe, and +320dp slide stay consistent in RTL Arabic & LTR English!
            wmParams.gravity = Gravity.RIGHT | Gravity.TOP;
            wmParams.y = dp(ctx, 118);
            wmParams.x = 0;

            wm.addView(root, wmParams);
            activeWm = wm;
            activeRoot = root;
            activeCard = card;

            // Gentle double-pulse haptic (skip if caller already vibrated for milestone)
            if (playHaptic) {
                triggerGentleHaptic(ctx);
            }

            // Start off-screen to the right and slide in cleanly without overshooting the right edge
            float startOffset = dp(ctx, 320);
            card.setTranslationX(startOffset);
            card.setAlpha(0f);
            card.animate()
                .translationX(0f)
                .alpha(1f)
                .setDuration(320L)
                .setInterpolator(new DecelerateInterpolator(2.2f))
                .start();

            pendingDismiss = () -> slideOutAndDismiss(card, root);
            MAIN_HANDLER.postDelayed(pendingDismiss, dismissMs);
        } catch (Exception e) {
            android.util.Log.w("DeenOverlay", "Overlay addView failed", e);
            dismissImmediate();
            if (onOverlayFailed != null) {
                try { onOverlayFailed.run(); } catch (Exception ignored2) {}
            }
        }
    }

    private static void slideOutAndDismiss(View card, View root) {
        if (pendingDismiss != null) {
            MAIN_HANDLER.removeCallbacks(pendingDismiss);
            pendingDismiss = null;
        }
        if (activeRoot != root || root == null) return;
        float exitX = dp(root.getContext(), 340);
        card.animate()
            .translationX(exitX)
            .alpha(0f)
            .setDuration(280L)
            .setInterpolator(new DecelerateInterpolator(1.5f))
            .setListener(new AnimatorListenerAdapter() {
                @Override
                public void onAnimationEnd(Animator animation) {
                    if (activeRoot == root) {
                        dismissImmediate();
                    }
                }
            })
            .start();
    }

    private static void dismissImmediate() {
        if (pendingDismiss != null) {
            MAIN_HANDLER.removeCallbacks(pendingDismiss);
            pendingDismiss = null;
        }
        if (activeCard != null) {
            try {
                activeCard.animate().setListener(null).cancel();
            } catch (Exception ignored) {}
            activeCard = null;
        }
        if (activeWm != null && activeRoot != null) {
            try {
                activeWm.removeViewImmediate(activeRoot);
            } catch (Exception ignored) {
            }
        }
        activeWm = null;
        activeRoot = null;
    }

    private static void triggerGentleHaptic(Context ctx) {
        try {
            Vibrator v = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) v = vm.getDefaultVibrator();
            } else {
                v = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (v == null || !v.hasVibrator()) return;
            long[] pattern = new long[] { 0L, 35L, 70L, 30L };
            int[] amps = new int[] { 0, 220, 0, 220 };
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                VibrationAttributes vibAttrs = new VibrationAttributes.Builder()
                    .setUsage(VibrationAttributes.USAGE_ALARM)
                    .build();
                v.vibrate(VibrationEffect.createWaveform(pattern, amps, -1), vibAttrs);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                v.vibrate(VibrationEffect.createWaveform(pattern, amps, -1), attrs);
            } else {
                //noinspection deprecation
                v.vibrate(pattern, -1);
            }
        } catch (Exception ignored) {
        }
    }

    private static int fitSingleLineText(TextView tv, String text, float startSp, float minSp, int maxWidthPx) {
        float size = startSp;
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, size);
        String safe = text != null ? text : "";
        int measured = (int) Math.ceil(android.text.Layout.getDesiredWidth(safe, tv.getPaint()));
        int padBuffer = dp(tv.getContext(), 10);
        while (size > minSp && measured > maxWidthPx - padBuffer) {
            size -= 0.5f;
            tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, size);
            measured = (int) Math.ceil(android.text.Layout.getDesiredWidth(safe, tv.getPaint()));
        }
        tv.setSingleLine(false);
        tv.setMaxLines(1);
        tv.setEllipsize(null);
        tv.setHorizontallyScrolling(false);
        return Math.min(maxWidthPx, measured + dp(tv.getContext(), 14));
    }

    private static int dp(Context ctx, int val) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            val,
            ctx.getResources().getDisplayMetrics()
        ));
    }
}

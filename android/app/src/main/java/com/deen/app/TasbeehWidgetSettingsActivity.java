package com.deen.app;

import android.app.Activity;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;

/**
 * Lightweight translucent floating settings sheet launched directly from the Widget gear icon.
 * Lets the user adjust widget background opacity in real time over the Home Screen without
 * opening the main WebView app.
 */
public class TasbeehWidgetSettingsActivity extends Activity {
    private static final long LIVE_UPDATE_THROTTLE_MS = 45L;

    private TextView percentLabel;
    private SeekBar opacitySeekBar;
    private long lastLivePushMs = 0L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        overridePendingTransition(0, 0);

        Window win = getWindow();
        if (win != null) {
            win.addFlags(WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
            win.setStatusBarColor(Color.TRANSPARENT);
            win.setNavigationBarColor(Color.TRANSPARENT);
        }

        FrameLayout backdrop = new FrameLayout(this);
        backdrop.setBackgroundColor(Color.parseColor("#38000000"));
        backdrop.setOnClickListener(v -> finishCleanly());

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(18), dp(16), dp(18), dp(16));
        card.setClickable(true);

        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setShape(GradientDrawable.RECTANGLE);
        cardBg.setCornerRadius(dp(24));
        cardBg.setColor(Color.parseColor("#EE12141A"));
        cardBg.setStroke(dp(1), Color.parseColor("#4DE2C992"));
        card.setBackground(cardBg);

        // Header Row
        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);

        TextView title = new TextView(this);
        title.setText("Widget Opacity");
        title.setTextColor(Color.parseColor("#F3F2EE"));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f
        );
        header.addView(title, titleLp);

        int initialPct = Math.round(TasbeehStore.getWidgetOpacity(this) * 100f);

        percentLabel = new TextView(this);
        percentLabel.setText(initialPct + "%");
        percentLabel.setTextColor(Color.parseColor("#E2C992"));
        percentLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        percentLabel.setTypeface(Typeface.DEFAULT_BOLD);
        header.addView(percentLabel);

        card.addView(header);

        // SeekBar
        opacitySeekBar = new SeekBar(this);
        opacitySeekBar.setMax(100);
        opacitySeekBar.setProgress(initialPct);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            opacitySeekBar.setThumbTintList(ColorStateList.valueOf(Color.parseColor("#E2C992")));
            opacitySeekBar.setProgressTintList(ColorStateList.valueOf(Color.parseColor("#E2C992")));
            opacitySeekBar.setProgressBackgroundTintList(ColorStateList.valueOf(Color.parseColor("#3DFFFFFF")));
        }
        LinearLayout.LayoutParams seekLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        );
        seekLp.topMargin = dp(12);
        seekLp.bottomMargin = dp(10);
        card.addView(opacitySeekBar, seekLp);

        opacitySeekBar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                percentLabel.setText(progress + "%");
                if (fromUser) {
                    applyOpacityLive(progress, false);
                }
            }

            @Override
            public void onStartTrackingTouch(SeekBar seekBar) {}

            @Override
            public void onStopTrackingTouch(SeekBar seekBar) {
                applyOpacityLive(seekBar.getProgress(), true);
            }
        });

        // Quick Preset Pills Row
        LinearLayout presetsRow = new LinearLayout(this);
        presetsRow.setOrientation(LinearLayout.HORIZONTAL);
        presetsRow.setGravity(Gravity.CENTER);
        int[] presets = new int[] { 0, 35, 65, 100 };
        for (int i = 0; i < presets.length; i++) {
            final int pct = presets[i];
            TextView pill = buildOutlineButton(pct + "%", "#D8D8E6", "#44FFFFFF", 12, 32);
            pill.setOnClickListener(v -> {
                opacitySeekBar.setProgress(pct);
                applyOpacityLive(pct, true);
            });
            LinearLayout.LayoutParams pLp = new LinearLayout.LayoutParams(
                0, dp(32), 1f
            );
            if (i > 0) pLp.leftMargin = dp(8);
            presetsRow.addView(pill, pLp);
        }
        LinearLayout.LayoutParams presetsLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        );
        presetsLp.bottomMargin = dp(14);
        card.addView(presetsRow, presetsLp);

        // Action Row: Open App + Done
        LinearLayout actionsRow = new LinearLayout(this);
        actionsRow.setOrientation(LinearLayout.HORIZONTAL);

        TextView openAppBtn = buildOutlineButton("Open Deen ↗", "#D8D8E6", "#55FFFFFF", 13, 38);
        openAppBtn.setOnClickListener(v -> {
            Intent openApp = new Intent(this, MainActivity.class);
            openApp.setFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            openApp.putExtra("open_route", "#/tasbeeh");
            startActivity(openApp);
            finishCleanly();
        });
        LinearLayout.LayoutParams openLp = new LinearLayout.LayoutParams(0, dp(38), 1f);
        openLp.rightMargin = dp(8);
        actionsRow.addView(openAppBtn, openLp);

        TextView doneBtn = buildOutlineButton("Done", "#E2C992", "#99E2C992", 13, 38);
        doneBtn.setOnClickListener(v -> finishCleanly());
        LinearLayout.LayoutParams doneLp = new LinearLayout.LayoutParams(0, dp(38), 1f);
        actionsRow.addView(doneBtn, doneLp);

        card.addView(actionsRow);

        int screenW = getResources().getDisplayMetrics().widthPixels;
        int cardW = Math.min(dp(380), screenW - dp(32));
        FrameLayout.LayoutParams cardLp = new FrameLayout.LayoutParams(
            cardW,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM
        );
        cardLp.leftMargin = dp(16);
        cardLp.rightMargin = dp(16);
        cardLp.bottomMargin = dp(38);
        backdrop.addView(card, cardLp);

        setContentView(backdrop);
    }

    private void applyOpacityLive(int pct, boolean force) {
        long now = SystemClock.elapsedRealtime();
        if (!force && (now - lastLivePushMs) < LIVE_UPDATE_THROTTLE_MS) {
            return;
        }
        lastLivePushMs = now;
        float opacity = pct / 100f;
        TasbeehStore.setWidgetOpacity(this, opacity);
        if (!force) {
            // Fast 0-bitmap partial update while dragging slider (eliminates 50 MB/s bitmap rebuild storm!)
            try {
                android.appwidget.AppWidgetManager mgr = android.appwidget.AppWidgetManager.getInstance(this);
                if (mgr != null) {
                    int[] ids = mgr.getAppWidgetIds(new android.content.ComponentName(this, TasbeehWidgetProvider.class));
                    if (ids != null && ids.length > 0) {
                        int alpha = Math.max(0, Math.min(255, Math.round(opacity * 255f)));
                        android.widget.RemoteViews partial = new android.widget.RemoteViews(getPackageName(), R.layout.widget_tasbeeh);
                        partial.setInt(R.id.widget_bg_image, "setImageAlpha", alpha);
                        for (int id : ids) mgr.partiallyUpdateAppWidget(id, partial);
                        return;
                    }
                }
            } catch (Exception ignored) {}
        }
        TasbeehWidgetProvider.updateAllWidgets(this);
    }

    private TextView buildOutlineButton(
        String label,
        String textHex,
        String strokeHex,
        int textSp,
        int heightDp
    ) {
        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextColor(Color.parseColor(textHex));
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, textSp);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setGravity(Gravity.CENTER);
        tv.setMinHeight(dp(heightDp));

        GradientDrawable shape = new GradientDrawable();
        shape.setShape(GradientDrawable.RECTANGLE);
        shape.setCornerRadius(dp(14));
        shape.setColor(Color.TRANSPARENT);
        shape.setStroke(dp(1), Color.parseColor(strokeHex));

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            GradientDrawable mask = new GradientDrawable();
            mask.setShape(GradientDrawable.RECTANGLE);
            mask.setCornerRadius(dp(14));
            mask.setColor(Color.WHITE);
            tv.setBackground(new RippleDrawable(
                ColorStateList.valueOf(Color.parseColor("#40E2C992")),
                shape,
                mask
            ));
        } else {
            tv.setBackground(shape);
        }
        return tv;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private void finishCleanly() {
        finish();
        overridePendingTransition(0, 0);
    }

    @Override
    public void onBackPressed() {
        finishCleanly();
    }
}

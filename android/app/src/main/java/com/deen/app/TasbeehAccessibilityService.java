package com.deen.app;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.content.Intent;
import android.view.KeyEvent;
import android.view.accessibility.AccessibilityEvent;

/**
 * Intercepts hardware Volume Up / Volume Down presses globally when Open Tasbeeh
 * mode is active so pressing volume buttons increments the counter without changing
 * device volume or popping up the system volume bar.
 *
 * When Open Tasbeeh mode is stopped, onKeyEvent returns false immediately so
 * volume buttons behave 100% normally.
 */
public class TasbeehAccessibilityService extends AccessibilityService {
    private static volatile boolean runningInstance = false;

    public static boolean isRunningInstance() {
        return runningInstance;
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        runningInstance = true;
        try {
            AccessibilityServiceInfo info = getServiceInfo();
            if (info != null) {
                info.flags |= AccessibilityServiceInfo.FLAG_REQUEST_FILTER_KEY_EVENTS;
                setServiceInfo(info);
            }
        } catch (Exception ignored) {
        }
        TasbeehStore.notifyStateChanged();
        if (TasbeehStore.isActive(this)) {
            TasbeehService.notifyCaptureTopologyChanged(this);
        }
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // No UI tree inspection needed; used strictly for hardware key filtering.
    }

    @Override
    public void onInterrupt() {
    }

    @Override
    protected boolean onKeyEvent(KeyEvent event) {
        if (event == null || !TasbeehStore.isActive(this)) {
            return false;
        }

        int keyCode = event.getKeyCode();
        if (keyCode != KeyEvent.KEYCODE_VOLUME_UP && keyCode != KeyEvent.KEYCODE_VOLUME_DOWN) {
            return false;
        }

        int action = event.getAction();
        if (action == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
            TasbeehController.handleHardwareCount(this, TasbeehController.SOURCE_ACCESSIBILITY);
        }

        // Consume both ACTION_DOWN (including repeats) and ACTION_UP while active
        return true;
    }

    @Override
    public boolean onUnbind(Intent intent) {
        runningInstance = false;
        TasbeehStore.notifyStateChanged();
        if (TasbeehStore.isActive(this)) {
            TasbeehService.notifyCaptureTopologyChanged(this);
        }
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        runningInstance = false;
        TasbeehStore.notifyStateChanged();
        super.onDestroy();
    }
}

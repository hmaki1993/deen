package com.deen.app;

/**
 * Pure-Java hardware-key debounce and screen-off volume-delta classification policies.
 * Kept free of Android Looper/Handler static initializers so all edge cases can be verified
 * deterministically on the host JVM as well as in-process on device.
 */
final class TasbeehCountPolicy {
    static final int KEYCODE_VOLUME_UP = 24;
    static final int KEYCODE_VOLUME_DOWN = 25;

    static final int SOURCE_ACCESSIBILITY = 1;
    static final int SOURCE_VOLUME_DELTA = 2;
    static final int SOURCE_ACTIVITY = 3;
    static final int SOURCE_MANUAL = 4;

    static final class VolumeDeltaDecision {
        final boolean ignoreAsOwnSnap;
        final boolean shouldCount;
        final int steps;
        final int keyCode;

        VolumeDeltaDecision(boolean ignoreAsOwnSnap, boolean shouldCount, int steps, int keyCode) {
            this.ignoreAsOwnSnap = ignoreAsOwnSnap;
            this.shouldCount = shouldCount;
            this.steps = steps;
            this.keyCode = keyCode;
        }
    }

    private TasbeehCountPolicy() {}

    static boolean shouldSuppressPress(
        int source,
        int keyCode,
        long nowMs,
        long prevElapsedMs,
        int prevSource,
        int prevKeyCode
    ) {
        if (source == SOURCE_MANUAL) {
            return false;
        }
        // Deduplicate if two capture layers (e.g. Accessibility + VolumeDelta) report the same physical tap
        if (prevSource != 0 && prevSource != source && (nowMs - prevElapsedMs) < 110L) {
            return true;
        }
        // Only filter physical micro-switch contact bounce (<25ms) on the SAME button;
        // alternating Volume Up <-> Volume Down has 0ms artificial delay.
        boolean samePhysicalKey = (keyCode == 0 || prevKeyCode == 0 || keyCode == prevKeyCode);
        return samePhysicalKey && (nowMs - prevElapsedMs) < 25L;
    }

    /**
     * Evaluates an android.media.VOLUME_CHANGED_ACTION broadcast payload using its explicit
     * prev/new volume extras so rapid alternating Up->Down taps cannot cancel out before
     * AudioManager.getStreamVolume() is polled.
     */
    static VolumeDeltaDecision classifyVolumeBroadcast(
        int newVol,
        int prevVol,
        int anchorVol,
        int maxVol,
        boolean pendingProgrammaticSnap,
        long lastProgrammaticSnapMs,
        long nowMs,
        int lastDeltaKeyCode,
        long lastDeltaCountMs
    ) {
        boolean snapPendingValid = pendingProgrammaticSnap && (nowMs - lastProgrammaticSnapMs) <= 400L;
        if (snapPendingValid && newVol == anchorVol) {
            return new VolumeDeltaDecision(true, false, 0, 0);
        }

        if (newVol == prevVol) {
            if (maxVol > 0 && (newVol == maxVol || newVol == 0) && (nowMs - lastDeltaCountMs) >= 80L) {
                int boundaryKey = (newVol == maxVol) ? KEYCODE_VOLUME_UP : KEYCODE_VOLUME_DOWN;
                return new VolumeDeltaDecision(false, true, 1, boundaryKey);
            }
            return new VolumeDeltaDecision(false, false, 0, 0);
        }

        int delta = newVol - prevVol;
        int keyCode = delta > 0 ? KEYCODE_VOLUME_UP : KEYCODE_VOLUME_DOWN;
        int steps = Math.max(1, Math.min(5, Math.abs(delta)));
        boolean sameKey = (lastDeltaKeyCode == 0 || lastDeltaKeyCode == keyCode);
        boolean allow = !sameKey || (nowMs - lastDeltaCountMs) >= 25L;
        return new VolumeDeltaDecision(false, allow, steps, keyCode);
    }
}

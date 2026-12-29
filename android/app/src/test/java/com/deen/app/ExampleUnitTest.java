package com.deen.app;

import static org.junit.Assert.*;

import org.junit.Test;

public class ExampleUnitTest {

    @Test
    public void alternatingVolumeKeysHaveZeroLockout() {
        assertFalse(
            TasbeehCountPolicy.shouldSuppressPress(
                TasbeehCountPolicy.SOURCE_ACCESSIBILITY,
                TasbeehCountPolicy.KEYCODE_VOLUME_DOWN,
                1001L,
                1000L,
                TasbeehCountPolicy.SOURCE_ACCESSIBILITY,
                TasbeehCountPolicy.KEYCODE_VOLUME_UP
            )
        );
    }

    @Test
    public void sameKeySwitchBounceWithin25msIsSuppressed() {
        assertTrue(
            TasbeehCountPolicy.shouldSuppressPress(
                TasbeehCountPolicy.SOURCE_ACCESSIBILITY,
                TasbeehCountPolicy.KEYCODE_VOLUME_UP,
                1020L,
                1000L,
                TasbeehCountPolicy.SOURCE_ACCESSIBILITY,
                TasbeehCountPolicy.KEYCODE_VOLUME_UP
            )
        );
        assertFalse(
            TasbeehCountPolicy.shouldSuppressPress(
                TasbeehCountPolicy.SOURCE_ACCESSIBILITY,
                TasbeehCountPolicy.KEYCODE_VOLUME_UP,
                1025L,
                1000L,
                TasbeehCountPolicy.SOURCE_ACCESSIBILITY,
                TasbeehCountPolicy.KEYCODE_VOLUME_UP
            )
        );
    }

    @Test
    public void crossSourceDuplicateWithin110msIsSuppressed() {
        assertTrue(
            TasbeehCountPolicy.shouldSuppressPress(
                TasbeehCountPolicy.SOURCE_VOLUME_DELTA,
                TasbeehCountPolicy.KEYCODE_VOLUME_UP,
                1080L,
                1000L,
                TasbeehCountPolicy.SOURCE_ACCESSIBILITY,
                TasbeehCountPolicy.KEYCODE_VOLUME_UP
            )
        );
    }

    @Test
    public void manualTapIsNeverSuppressed() {
        assertFalse(
            TasbeehCountPolicy.shouldSuppressPress(
                TasbeehCountPolicy.SOURCE_MANUAL,
                0,
                1001L,
                1000L,
                TasbeehCountPolicy.SOURCE_ACCESSIBILITY,
                TasbeehCountPolicy.KEYCODE_VOLUME_UP
            )
        );
    }

    @Test
    public void screenOffRapidUpThenDownCountsBothPressesWhenNotOurSnap() {
        TasbeehCountPolicy.VolumeDeltaDecision upDecision = TasbeehCountPolicy.classifyVolumeBroadcast(
            14,
            13,
            13,
            15,
            false,
            0L,
            5000L,
            0,
            0L
        );
        assertFalse(upDecision.ignoreAsOwnSnap);
        assertTrue(upDecision.shouldCount);
        assertEquals(TasbeehCountPolicy.KEYCODE_VOLUME_UP, upDecision.keyCode);

        TasbeehCountPolicy.VolumeDeltaDecision downDecision = TasbeehCountPolicy.classifyVolumeBroadcast(
            13,
            14,
            13,
            15,
            false,
            0L,
            5010L,
            TasbeehCountPolicy.KEYCODE_VOLUME_UP,
            5000L
        );
        assertFalse(downDecision.ignoreAsOwnSnap);
        assertTrue(downDecision.shouldCount);
        assertEquals(TasbeehCountPolicy.KEYCODE_VOLUME_DOWN, downDecision.keyCode);
    }

    @Test
    public void screenOffProgrammaticSnapBackIsIgnoredAndNotDoubleCounted() {
        TasbeehCountPolicy.VolumeDeltaDecision snapDecision = TasbeehCountPolicy.classifyVolumeBroadcast(
            13,
            14,
            13,
            15,
            true,
            5005L,
            5025L,
            TasbeehCountPolicy.KEYCODE_VOLUME_UP,
            5000L
        );
        assertTrue(snapDecision.ignoreAsOwnSnap);
        assertFalse(snapDecision.shouldCount);
    }

    @Test
    public void bankGuardUpdatesOnlyDeenServiceWithoutClobberingSiblings() {
        String full = "com.deen.app/com.deen.app.TasbeehAccessibilityService";
        String shortComp = "com.deen.app/.TasbeehAccessibilityService";
        String initial =
            "com.fasha.threefingershot/com.fasha.threefingershot.ThreeFingerAccessibilityService:" +
            "com.falcon.notch/com.falcon.notch.services.IslandAccessibilityService:" +
            shortComp;

        String stripped = TasbeehBankGuard.computeUpdatedAccessibilityServicesList(initial, full, shortComp, false);
        assertEquals(
            "com.fasha.threefingershot/com.fasha.threefingershot.ThreeFingerAccessibilityService:" +
            "com.falcon.notch/com.falcon.notch.services.IslandAccessibilityService",
            stripped
        );

        String restored = TasbeehBankGuard.computeUpdatedAccessibilityServicesList(stripped, full, shortComp, true);
        assertEquals(
            "com.fasha.threefingershot/com.fasha.threefingershot.ThreeFingerAccessibilityService:" +
            "com.falcon.notch/com.falcon.notch.services.IslandAccessibilityService:" +
            full,
            restored
        );

        assertTrue(TasbeehBankGuard.isInstaPayPackage("com.egyptianbanks.instapay"));
        assertFalse(TasbeehBankGuard.isInstaPayPackage("com.whatsapp"));
    }

    @Test
    public void bankGuardRespectsPreLaunchGraceWindowBeforeRestoring() {
        // Sibling pre-launch alert before InstaPay SplashActivity finishes cold-start -> MUST stay paused for 5.5s
        assertTrue(TasbeehBankGuard.shouldWaitPreLaunchGrace(false, false, false, 1_500L));
        assertTrue(TasbeehBankGuard.shouldWaitPreLaunchGrace(false, false, false, 5_400L));
        // After 5.5s with InstaPay never appearing -> safe to restore
        assertFalse(TasbeehBankGuard.shouldWaitPreLaunchGrace(false, false, false, 5_500L));
        // Once InstaPay WAS seen active and is no longer foreground -> restore immediately
        assertFalse(TasbeehBankGuard.shouldWaitPreLaunchGrace(false, true, false, 1_800L));
        // Explicit sibling EXIT broadcast after InstaPay closed -> restore immediately
        assertFalse(TasbeehBankGuard.shouldWaitPreLaunchGrace(true, false, false, 1_000L));
        // While InstaPay is still foreground -> ALWAYS wait, even on sibling exit broadcast
        assertTrue(TasbeehBankGuard.shouldWaitPreLaunchGrace(true, true, true, 10_000L));
    }

    @Test
    public void bankBridgeProviderAllowsOnlyTrustedSiblings() {
        assertTrue(TasbeehBankBridgeProvider.isAllowedCaller("com.falcon.notch", 10355, 10292));
        assertTrue(TasbeehBankBridgeProvider.isAllowedCaller("com.fasha.threefingershot", 10351, 10292));
        assertTrue(TasbeehBankBridgeProvider.isAllowedCaller("com.deen.app", 10292, 10292));
        assertTrue(TasbeehBankBridgeProvider.isAllowedCaller("com.android.shell", 2000, 10292));
        assertFalse(TasbeehBankBridgeProvider.isAllowedCaller("com.evil.thirdparty", 10999, 10292));
        assertFalse(TasbeehBankBridgeProvider.isAllowedCaller(null, 10999, 10292));
    }
}

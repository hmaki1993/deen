package com.deen.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class TasbeehOverlayManagerTest {

    @Test
    public void snapX_isFlushWithLeftAndRightBezel() {
        assertEquals(0, TasbeehOverlayManager.NotchMetrics.computeSnapX(1080, 174, true));
        assertEquals(906, TasbeehOverlayManager.NotchMetrics.computeSnapX(1080, 174, false));
        assertEquals(0, TasbeehOverlayManager.NotchMetrics.computeSnapX(100, 174, false));
        assertEquals(12, TasbeehOverlayManager.NotchMetrics.computeSnapX(1080, 200, 12, true));
        assertEquals(868, TasbeehOverlayManager.NotchMetrics.computeSnapX(1080, 200, 12, false));
    }

    @Test
    public void cycleProgress100_handlesZeroMilestonesAndRemainder() {
        assertEquals(0, TasbeehOverlayManager.NotchMetrics.computeCycleProgress100(0));
        assertEquals(33, TasbeehOverlayManager.NotchMetrics.computeCycleProgress100(33));
        assertEquals(100, TasbeehOverlayManager.NotchMetrics.computeCycleProgress100(100));
        assertEquals(1, TasbeehOverlayManager.NotchMetrics.computeCycleProgress100(101));
        assertEquals(100, TasbeehOverlayManager.NotchMetrics.computeCycleProgress100(300));
    }

    @Test
    public void dailyRingProgress_scalesWithin1000AndWrapsAtMilestones() {
        assertEquals(0f, TasbeehOverlayManager.NotchMetrics.computeDailyRingProgress(0), 0.001f);
        assertEquals(4f, TasbeehOverlayManager.NotchMetrics.computeDailyRingProgress(5), 0.001f);
        assertEquals(50f, TasbeehOverlayManager.NotchMetrics.computeDailyRingProgress(500), 0.001f);
        assertEquals(100f, TasbeehOverlayManager.NotchMetrics.computeDailyRingProgress(1000), 0.001f);
        assertEquals(25f, TasbeehOverlayManager.NotchMetrics.computeDailyRingProgress(1250), 0.001f);
    }

    @Test
    public void dhikrSlotProgress_stepsAcrossDhikrList() {
        assertEquals(25f, TasbeehOverlayManager.NotchMetrics.computeDhikrSlotProgress(0, 4), 0.001f);
        assertEquals(50f, TasbeehOverlayManager.NotchMetrics.computeDhikrSlotProgress(1, 4), 0.001f);
        assertEquals(100f, TasbeehOverlayManager.NotchMetrics.computeDhikrSlotProgress(3, 4), 0.001f);
    }

    @Test
    public void isLightColor_detectsDarkAndLightBackgrounds() {
        assertFalse(TasbeehOverlayManager.NotchMetrics.isLightColor(0xFF000000));
        assertFalse(TasbeehOverlayManager.NotchMetrics.isLightColor(0xFF0B132B));
        assertTrue(TasbeehOverlayManager.NotchMetrics.isLightColor(0xFFFFFFFF));
        assertTrue(TasbeehOverlayManager.NotchMetrics.isLightColor(0xFFF5F5DC));
    }

    @Test
    public void milestonePolicy_vibratesEvery100AndNotifiesOnlyEvery1000() {
        assertFalse(TasbeehFeedbackHelper.MilestonePolicy.shouldVibrate(0));
        assertFalse(TasbeehFeedbackHelper.MilestonePolicy.shouldVibrate(99));
        assertTrue(TasbeehFeedbackHelper.MilestonePolicy.shouldVibrate(100));
        assertTrue(TasbeehFeedbackHelper.MilestonePolicy.shouldVibrate(500));
        assertTrue(TasbeehFeedbackHelper.MilestonePolicy.shouldVibrate(1000));

        assertFalse(TasbeehFeedbackHelper.MilestonePolicy.shouldNotify(0));
        assertFalse(TasbeehFeedbackHelper.MilestonePolicy.shouldNotify(100));
        assertFalse(TasbeehFeedbackHelper.MilestonePolicy.shouldNotify(500));
        assertFalse(TasbeehFeedbackHelper.MilestonePolicy.shouldNotify(900));
        assertTrue(TasbeehFeedbackHelper.MilestonePolicy.shouldNotify(1000));
        assertTrue(TasbeehFeedbackHelper.MilestonePolicy.shouldNotify(2000));
    }
}

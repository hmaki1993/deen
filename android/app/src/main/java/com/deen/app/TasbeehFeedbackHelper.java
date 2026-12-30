package com.deen.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.media.ToneGenerator;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import androidx.core.app.NotificationCompat;

/**
 * Fires gentle vibration on every multiple of 100 (100, 200, 300...),
 * and shows the sleek side-edge banner + gentle chime on multiples of 1000 (1000, 2000, ...).
 */
public final class TasbeehFeedbackHelper {
    private static final String LEGACY_MILESTONE_CHANNEL_ID = "deen_tasbeeh_milestone_v2";
    private static final String MILESTONE_CHANNEL_ID = "deen_tasbeeh_milestone_v3";
    private static final int MILESTONE_NOTIF_ID = 78705;
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static Ringtone activeRingtone = null;
    private static Runnable stopRingtoneTask = null;

    private TasbeehFeedbackHelper() {}

    static final class MilestonePolicy {
        private MilestonePolicy() {}

        static boolean shouldVibrate(int count) {
            return count > 0 && count % 100 == 0;
        }

        static boolean shouldNotify(int count) {
            return count > 0 && count % 1000 == 0;
        }
    }

    public static void triggerMilestone100(Context context, TasbeehStore.DhikrItem dhikr, int newCount, int todayTotal) {
        if (context == null || !MilestonePolicy.shouldVibrate(newCount)) return;

        vibrateMilestone(context);
        if (MilestonePolicy.shouldNotify(newCount)) {
            playGentleChime(context);
            String labelAr = dhikr != null ? dhikr.labelAr : "التسبيح";
            String labelEn = dhikr != null ? dhikr.labelEn : "Tasbeeh";
            // Show sleek side-edge sliding banner (NO top curtain heads-up popup!)
            if (!PrayerPreReminderOverlay.showTasbeehMilestone(context, labelAr, labelEn, newCount, todayTotal)) {
                postGentleMilestoneNotification(context, dhikr, newCount, todayTotal);
            }
        }
    }

    private static void vibrateMilestone(Context context) {
        try {
            Vibrator vibrator = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) vibrator = vm.getDefaultVibrator();
            } else {
                vibrator = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vibrator == null || !vibrator.hasVibrator()) return;

            long[] pattern = new long[] { 0L, 160L, 90L, 240L };
            int[] amps = new int[] { 0, 255, 0, 255 };
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                VibrationAttributes vibAttrs = new VibrationAttributes.Builder()
                    .setUsage(VibrationAttributes.USAGE_ALARM)
                    .build();
                vibrator.vibrate(VibrationEffect.createWaveform(pattern, amps, -1), vibAttrs);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                vibrator.vibrate(VibrationEffect.createWaveform(pattern, amps, -1), attrs);
            } else {
                vibrator.vibrate(pattern, -1);
            }
        } catch (Exception ignored) {
        }
    }

    private static void playGentleChime(Context context) {
        try {
            AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            if (am != null && am.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) {
                // Respect Silent / Vibrate phone profile
                return;
            }

            boolean notifStreamAudible = am == null || am.getStreamVolume(AudioManager.STREAM_NOTIFICATION) > 0;
            if (notifStreamAudible) {
                Uri notifUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                if (notifUri != null) {
                    final Ringtone ringtone = RingtoneManager.getRingtone(context.getApplicationContext(), notifUri);
                    if (ringtone != null) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                            ringtone.setAudioAttributes(
                                new AudioAttributes.Builder()
                                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                    .build()
                            );
                        }
                        MAIN_HANDLER.post(() -> {
                            stopPreviousRingtone();
                            activeRingtone = ringtone;
                            try {
                                ringtone.play();
                            } catch (Exception ignored) {
                            }
                            stopRingtoneTask = TasbeehFeedbackHelper::stopPreviousRingtone;
                            MAIN_HANDLER.postDelayed(stopRingtoneTask, 2800L);
                        });
                        return;
                    }
                }
            }

            // Fallback soft beep if notification volume is 0 or no default URI exists
            int fallbackStream = notifStreamAudible ? AudioManager.STREAM_NOTIFICATION : AudioManager.STREAM_MUSIC;
            if (am != null && am.getStreamVolume(fallbackStream) <= 0) {
                return;
            }
            final ToneGenerator toneGen = new ToneGenerator(fallbackStream, 55);
            toneGen.startTone(ToneGenerator.TONE_PROP_BEEP2, 200);
            MAIN_HANDLER.postDelayed(() -> {
                try {
                    toneGen.release();
                } catch (Exception ignored) {
                }
            }, 380L);
        } catch (Exception ignored) {
        }
    }

    private static void stopPreviousRingtone() {
        if (stopRingtoneTask != null) {
            MAIN_HANDLER.removeCallbacks(stopRingtoneTask);
            stopRingtoneTask = null;
        }
        if (activeRingtone != null) {
            try {
                if (activeRingtone.isPlaying()) activeRingtone.stop();
            } catch (Exception ignored) {
            }
            activeRingtone = null;
        }
    }

    private static void postGentleMilestoneNotification(
        Context context,
        TasbeehStore.DhikrItem dhikr,
        int newCount,
        int todayTotal
    ) {
        if (!TasbeehStore.hasNotificationPermission(context)) return;

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                if (nm.getNotificationChannel(LEGACY_MILESTONE_CHANNEL_ID) != null) {
                    nm.deleteNotificationChannel(LEGACY_MILESTONE_CHANNEL_ID);
                }
            } catch (Exception ignored) {}
            if (nm.getNotificationChannel(MILESTONE_CHANNEL_ID) == null) {
                NotificationChannel ch = new NotificationChannel(
                    MILESTONE_CHANNEL_ID,
                    "إشعار ألفية التسبيح",
                    NotificationManager.IMPORTANCE_DEFAULT
                );
                ch.setDescription("إشعار لطيف يظهر عند إتمام كل ١٠٠٠ تسبيحة");
                // Channel stays soundless/vibrationless so our direct chime+vibration never doubles
                ch.setSound(null, null);
                ch.enableVibration(false);
                nm.createNotificationChannel(ch);
            }
        }

        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launchIntent.putExtra("open_route", "#/tasbeeh");
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent contentIntent = PendingIntent.getActivity(context, MILESTONE_NOTIF_ID, launchIntent, piFlags);

        String label = dhikr != null ? dhikr.labelAr : "التسبيح";
        String title = "ما شاء الله • أتممت " + newCount + " مرة";
        String body = label + " — إجمالي أذكار اليوم: " + todayTotal;

        // Fallback only when overlay permission is disabled: quiet DEFAULT priority (no top heads-up!)
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, MILESTONE_CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setColor(0xFFC9A84C)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setSilent(true)
            .setSound(null)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setAutoCancel(true)
            .setTimeoutAfter(8000L)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(contentIntent);

        try {
            nm.notify(MILESTONE_NOTIF_ID, builder.build());
        } catch (SecurityException ignored) {
        }
    }
}

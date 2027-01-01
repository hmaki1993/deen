package com.deen.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Non-exported internal receiver for Quran / Story audio notification buttons.
 * Uses BroadcastReceiver instead of PendingIntent.getService() to comply with
 * Android 12+ background foreground-service start restrictions.
 */
public class QuranAudioActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (action == null) return;

        if (QuranAudioService.ACTION_STOP.equals(action)) {
            boolean fromNotif = intent.getBooleanExtra(QuranAudioService.EXTRA_FROM_NOTIFICATION, false);
            if (fromNotif) {
                MainActivity.resumeWebViewForMedia();
                QuranAudioService.dispatchControlFromReceiver("stop", 0L);
            }
            QuranAudioService.markSessionActive(false);
            QuranAudioService.markPlaybackActive(false);
            try {
                context.stopService(new Intent(context, QuranAudioService.class));
            } catch (Exception ignored) {
            }
            return;
        }

        if (QuranAudioService.ACTION_PLAY_PAUSE.equals(action)) {
            MainActivity.resumeWebViewForMedia();
            QuranAudioService.dispatchControlFromReceiver("toggle", 0L);
        } else if (QuranAudioService.ACTION_NEXT.equals(action)) {
            MainActivity.resumeWebViewForMedia();
            QuranAudioService.dispatchControlFromReceiver("next", 0L);
        } else if (QuranAudioService.ACTION_PREV.equals(action)) {
            MainActivity.resumeWebViewForMedia();
            QuranAudioService.dispatchControlFromReceiver("prev", 0L);
        }
    }
}

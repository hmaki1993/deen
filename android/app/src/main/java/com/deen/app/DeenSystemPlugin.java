package com.deen.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Native Capacitor bridge for:
 * 1. Dynamic Android system status/navigation bar Light & Dark theme synchronization
 * 2. Foreground audio keep-alive service during Quran recitation
 * 3. Local Prayer & Morning/Evening Azkar AlarmManager scheduling
 */
@CapacitorPlugin(
    name = "DeenSystem",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class DeenSystemPlugin extends Plugin {

    @PluginMethod
    public void setSystemTheme(PluginCall call) {
        String theme = call.getString("theme", "dark");
        boolean isLight = "light".equalsIgnoreCase(theme);
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> MainActivity.applySystemTheme(activity, isLight));
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void setWindowBackground(PluginCall call) {
        String colorHex = call.getString("color", "#0A0A0F");
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                try {
                    int bg = android.graphics.Color.parseColor(colorHex);
                    activity.getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(bg));
                    activity.getWindow().getDecorView().setBackgroundColor(bg);
                    android.view.View content = activity.findViewById(android.R.id.content);
                    if (content != null) content.setBackgroundColor(bg);
                    com.getcapacitor.Bridge bridge = getBridge();
                    if (bridge != null && bridge.getWebView() != null) {
                        android.webkit.WebView wv = bridge.getWebView();
                        wv.setBackgroundColor(bg);
                        android.view.ViewParent p = wv.getParent();
                        while (p instanceof android.view.View) {
                            ((android.view.View) p).setBackgroundColor(bg);
                            p = p.getParent();
                        }
                    }
                } catch (Exception ignored) {
                }
            });
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void hapticTick(PluginCall call) {
        String style = call.getString("style", "step");
        Context ctx = getContext();
        if (ctx != null) {
            try {
                Vibrator v = null;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    VibratorManager vm = (VibratorManager) ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                    if (vm != null) v = vm.getDefaultVibrator();
                } else {
                    v = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
                }
                if (v != null && v.hasVibrator()) {
                    boolean isBound = "bound".equals(style);
                    VibrationEffect effect = null;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        effect = VibrationEffect.createPredefined(
                            isBound ? VibrationEffect.EFFECT_HEAVY_CLICK : VibrationEffect.EFFECT_CLICK
                        );
                    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        effect = VibrationEffect.createOneShot(isBound ? 18L : 12L, isBound ? 220 : 170);
                    }
                    if (effect != null) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            VibrationAttributes attrs = new VibrationAttributes.Builder()
                                .setUsage(VibrationAttributes.USAGE_TOUCH)
                                .build();
                            v.vibrate(effect, attrs);
                        } else {
                            v.vibrate(effect);
                        }
                    } else {
                        //noinspection deprecation
                        v.vibrate(isBound ? 18L : 12L);
                    }
                }
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void setOrientation(PluginCall call) {
        String mode = call.getString("mode", "portrait");
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                try {
                    WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
                        activity.getWindow(),
                        activity.getWindow().getDecorView()
                    );
                    if ("landscape".equalsIgnoreCase(mode)) {
                        activity.setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                        if (controller != null) {
                            controller.setSystemBarsBehavior(
                                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                            );
                            controller.hide(WindowInsetsCompat.Type.systemBars());
                        }
                    } else if ("auto".equalsIgnoreCase(mode)) {
                        activity.setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                        if (controller != null) {
                            controller.show(WindowInsetsCompat.Type.systemBars());
                        }
                    } else {
                        activity.setRequestedOrientation(
                            MainActivity.isTabletDevice(activity)
                                ? android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                                : android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                        );
                        if (controller != null) {
                            controller.show(WindowInsetsCompat.Type.systemBars());
                        }
                    }
                } catch (Exception ignored) {
                }
            });
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @Override
    public void load() {
        super.load();
        QuranAudioService.setMediaControlListener((action, positionMs) -> {
            JSObject ev = new JSObject();
            ev.put("action", action);
            ev.put("positionMs", positionMs);
            notifyListeners("mediaControlAction", ev);
        });
    }

    private static long readLongParam(PluginCall call, String key) {
        try {
            Object val = call.getData().opt(key);
            if (val instanceof Number) {
                return Math.max(0L, Math.round(((Number) val).doubleValue()));
            }
        } catch (Exception ignored) {
        }
        return 0L;
    }

    private static float readFloatParam(PluginCall call, String key, float fallback) {
        try {
            Object val = call.getData().opt(key);
            if (val instanceof Number) {
                return ((Number) val).floatValue();
            }
        } catch (Exception ignored) {
        }
        return fallback;
    }

    @PluginMethod
    public void setBackgroundAudio(PluginCall call) {
        boolean active = Boolean.TRUE.equals(call.getBoolean("active", false));
        boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", active));
        String title = call.getString("title", "دين — القرآن الكريم");
        String subtitle = call.getString("subtitle", "");
        long durationMs = readLongParam(call, "durationMs");
        long positionMs = readLongParam(call, "positionMs");
        float rate = readFloatParam(call, "rate", 1.0f);
        boolean ok = true;

        Context context = getContext();
        if (context != null) {
            try {
                Intent svcIntent = new Intent(context, QuranAudioService.class);
                if (active) {
                    // Mark active synchronously BEFORE startForegroundService so rapid screen-off won't pause WebView!
                    QuranAudioService.markSessionActive(true);
                    QuranAudioService.markPlaybackActive(isPlaying);
                    if (!isPlaying && !QuranAudioService.isServiceRunning()) {
                        // Avoid calling startForegroundService from background when only pausing an unstarted service
                    } else {
                        svcIntent.setAction(QuranAudioService.ACTION_START_OR_UPDATE);
                        svcIntent.putExtra(QuranAudioService.EXTRA_TITLE, title);
                        svcIntent.putExtra(QuranAudioService.EXTRA_SUBTITLE, subtitle);
                        svcIntent.putExtra(QuranAudioService.EXTRA_IS_PLAYING, isPlaying);
                        svcIntent.putExtra(QuranAudioService.EXTRA_DURATION_MS, durationMs);
                        svcIntent.putExtra(QuranAudioService.EXTRA_POSITION_MS, positionMs);
                        svcIntent.putExtra(QuranAudioService.EXTRA_RATE, rate);
                        ContextCompat.startForegroundService(context, svcIntent);
                    }
                } else {
                    QuranAudioService.markSessionActive(false);
                    QuranAudioService.markPlaybackActive(false);
                    context.stopService(svcIntent);
                }
            } catch (Exception ignored) {
                QuranAudioService.markPlaybackActive(false);
                ok = false;
            }
        }

        JSObject ret = new JSObject();
        ret.put("success", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void scheduleNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (getPermissionState("notifications") != PermissionState.GRANTED) {
                requestPermissionForAlias("notifications", call, "notificationsPermCallback");
                return;
            }
        }
        applyScheduledAlarms(call);
    }

    @PermissionCallback
    private void notificationsPermCallback(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && getPermissionState("notifications") != PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", false);
            call.resolve(ret);
            return;
        }
        applyScheduledAlarms(call);
    }

    private void applyScheduledAlarms(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            JSObject ret = new JSObject();
            ret.put("granted", false);
            call.resolve(ret);
            return;
        }

        PrayerAlarmReceiver.cancelAllSavedAlarms(context);

        Boolean mainEnabled = call.getBoolean("mainEnabled");
        JSObject mutedPrayers = call.getObject("mutedPrayers");
        PrayerAlarmReceiver.saveSchedulePreferences(context, mainEnabled, mutedPrayers);

        JSArray alarms = call.getArray("alarms");
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        JSONArray persisted = new JSONArray();
        long now = System.currentTimeMillis();

        if (alarms != null && am != null) {
            int limit = Math.min(alarms.length(), 240);
            for (int i = 0; i < limit; i++) {
                try {
                    JSONObject item = alarms.getJSONObject(i);
                    long triggerAt = item.optLong("triggerAt", 0L);
                    if (triggerAt <= now + 5000L) continue;

                    int id = item.optInt("id", 1000 + i);
                    String title = item.optString("title", "دين");
                    String body = item.optString("body", "");
                    boolean isIqamah = item.optBoolean("isIqamah", id >= 4000 && id < 5000);
                    boolean isPreReminder = item.optBoolean("isPreReminder", id >= 3000 && id < 4000);
                    boolean isPrayer = item.optBoolean("isPrayer", id >= 1000 && id < 2000);

                    boolean isSunrise = item.optBoolean("isSunrise", (id % 10) == 1);
                    String openRoute = item.optString("openRoute", "");
                    if (isIqamah) {
                        PrayerAlarmReceiver.scheduleIqamahAlarm(
                            context, am, id, triggerAt, title, body,
                            item.optString("prayerNameAr", title),
                            item.optString("prayerNameEn", title)
                        );
                    } else if (isPreReminder) {
                        PrayerAlarmReceiver.schedulePreReminderAlarm(
                            context, am, id, triggerAt, title, body,
                            item.optString("prayerNameAr", title),
                            item.optString("prayerNameEn", title),
                            isSunrise
                        );
                    } else {
                        PrayerAlarmReceiver.scheduleSingleAlarm(
                            context, am, id, triggerAt, title, body, isPrayer,
                            item.optString("prayerNameAr", ""),
                            item.optString("prayerNameEn", ""),
                            isSunrise,
                            openRoute
                        );
                    }
                    persisted.put(item);
                } catch (Exception ignored) {
                }
            }
        }

        SharedPreferences prefs =
            context.getSharedPreferences(PrayerAlarmReceiver.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(PrayerAlarmReceiver.KEY_ALARMS_JSON, persisted.toString()).apply();

        JSObject ret = new JSObject();
        ret.put("granted", true);
        ret.put("scheduled", persisted.length());
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelNotifications(PluginCall call) {
        Context context = getContext();
        if (context != null) {
            PrayerAlarmReceiver.cancelAllSavedAlarms(context);
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void setAdhanVoice(PluginCall call) {
        String adhanId = call.getString("adhanId", "adhan_nafees");
        Context context = getContext();
        if (context != null) {
            PrayerAlarmReceiver.setSavedAdhanId(context, adhanId);
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("adhanId", adhanId);
        call.resolve(ret);
    }

    @PluginMethod
    public void getAdhanVoice(PluginCall call) {
        Context context = getContext();
        String adhanId = context != null ? PrayerAlarmReceiver.getSavedAdhanId(context) : "adhan_nafees";
        JSObject ret = new JSObject();
        ret.put("adhanId", adhanId);
        call.resolve(ret);
    }

    @PluginMethod
    public void previewAdhan(PluginCall call) {
        String adhanId = call.getString("adhanId", "adhan_nafees");
        Context context = getContext();
        if (context != null && !"default".equals(adhanId)) {
            try {
                Intent svcIntent = new Intent(context, AdhanPlaybackService.class);
                svcIntent.setAction(AdhanPlaybackService.ACTION_PREVIEW_ADHAN);
                svcIntent.putExtra(AdhanPlaybackService.EXTRA_ADHAN_ID, adhanId);
                context.startService(svcIntent);
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopAdhan(PluginCall call) {
        Context context = getContext();
        if (context != null) {
            try {
                context.stopService(new Intent(context, AdhanPlaybackService.class));
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void testAdhanNotification(PluginCall call) {
        String adhanId = call.getString("adhanId", "adhan_nafees");
        String title = call.getString("title", "دين — تجربة الأذان");
        String body = call.getString("body", "هكذا سيصلك الأذان في وقت الصلاة");
        String pAr = call.getString("prayerNameAr", "صلاة العصر");
        String pEn = call.getString("prayerNameEn", "Asr");
        boolean ok = false;
        Context context = getContext();
        if (context != null) {
            PrayerAlarmReceiver.setSavedAdhanId(context, adhanId);
            PrayerPreReminderOverlay.showPrayerTime(context, pAr, pEn, false);
            try {
                Intent svcIntent = new Intent(context, AdhanPlaybackService.class);
                svcIntent.setAction(AdhanPlaybackService.ACTION_PLAY_ADHAN);
                svcIntent.putExtra(AdhanPlaybackService.EXTRA_ADHAN_ID, adhanId);
                svcIntent.putExtra(AdhanPlaybackService.EXTRA_TITLE, title);
                svcIntent.putExtra(AdhanPlaybackService.EXTRA_BODY, body);
                ContextCompat.startForegroundService(context, svcIntent);
                ok = true;
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("success", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void testPreReminderVoice(PluginCall call) {
        Context context = getContext();
        if (context != null) {
            PrayerPreReminderOverlay.show(context, "صلاة العصر", "Asr", false, 3);
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void testIqamahBanner(PluginCall call) {
        Context context = getContext();
        if (context != null) {
            PrayerPreReminderOverlay.showIqamah(context, "صلاة الظهر", "Dhuhr");
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void checkAlarmReliability(PluginCall call) {
        Context context = getContext();
        boolean batteryIgnored = true;
        boolean canScheduleExact = true;
        boolean canDrawOverlays = false;
        boolean notifications = true;
        boolean location = false;
        boolean locationEnabled = false;
        if (context != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                android.os.PowerManager pm = (android.os.PowerManager) context.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    batteryIgnored = pm.isIgnoringBatteryOptimizations(context.getPackageName());
                }
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
                if (am != null) {
                    canScheduleExact = am.canScheduleExactAlarms();
                }
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                notifications = getPermissionState("notifications") == PermissionState.GRANTED;
            }
            location = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED
                || ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
            android.location.LocationManager lm =
                (android.location.LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
            if (lm != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    locationEnabled = lm.isLocationEnabled();
                } else {
                    locationEnabled =
                        lm.isProviderEnabled(android.location.LocationManager.GPS_PROVIDER)
                            || lm.isProviderEnabled(android.location.LocationManager.NETWORK_PROVIDER);
                }
            }
            canDrawOverlays = PrayerPreReminderOverlay.canShow(context);
        }
        JSObject ret = new JSObject();
        ret.put("batteryIgnored", batteryIgnored);
        ret.put("canScheduleExact", canScheduleExact);
        ret.put("canDrawOverlays", canDrawOverlays);
        ret.put("notifications", notifications);
        ret.put("location", location);
        ret.put("locationEnabled", locationEnabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotificationsPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "onlyNotifPermCallback");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("granted", true);
        call.resolve(ret);
    }

    @PermissionCallback
    private void onlyNotifPermCallback(PluginCall call) {
        boolean granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
            || getPermissionState("notifications") == PermissionState.GRANTED;
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestOverlayPermission(PluginCall call) {
        Context context = getContext();
        Activity activity = getActivity();
        boolean requested = false;
        if (context != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Intent intent = new Intent(
                    android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    android.net.Uri.parse("package:" + context.getPackageName())
                );
                if (activity != null) {
                    activity.startActivity(intent);
                } else {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(intent);
                }
                requested = true;
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION);
                    if (activity != null) {
                        activity.startActivity(fallback);
                    } else {
                        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        context.startActivity(fallback);
                    }
                    requested = true;
                } catch (Exception ignored) {
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("requested", requested);
        call.resolve(ret);
    }

    @PluginMethod
    public void openLocationSettings(PluginCall call) {
        Context context = getContext();
        Activity activity = getActivity();
        boolean opened = false;
        if (context != null) {
            try {
                Intent intent = new Intent(android.provider.Settings.ACTION_LOCATION_SOURCE_SETTINGS);
                if (activity != null) {
                    activity.startActivity(intent);
                } else {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(intent);
                }
                opened = true;
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Context context = getContext();
        Activity activity = getActivity();
        boolean opened = false;
        if (context != null) {
            try {
                Intent intent = new Intent(
                    android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + context.getPackageName())
                );
                if (activity != null) {
                    activity.startActivity(intent);
                } else {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(intent);
                }
                opened = true;
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Context context = getContext();
        Activity activity = getActivity();
        boolean opened = false;
        if (context != null) {
            try {
                Intent intent;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    intent = new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, context.getPackageName());
                } else {
                    intent = new Intent(
                        android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + context.getPackageName())
                    );
                }
                if (activity != null) {
                    activity.startActivity(intent);
                } else {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(intent);
                }
                opened = true;
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void getDeviceInfo(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("platform", "android");
        ret.put("manufacturer", Build.MANUFACTURER != null ? Build.MANUFACTURER : "");
        ret.put("model", Build.MODEL != null ? Build.MODEL : "");
        ret.put("osVersion", Build.VERSION.RELEASE != null ? Build.VERSION.RELEASE : "");
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        call.resolve(ret);
    }

    @PluginMethod
    public void configureFloatingDhikr(PluginCall call) {
        Context ctx = getContext();
        int interval = call.getInt("intervalMinutes", 5);
        int durationSec = call.getInt("durationSeconds", 3);
        JSArray items = call.getArray("items");
        String latestStamp = call.getString("latestStamp", null);
        if (ctx != null) {
            PrayerAlarmReceiver.configureFloatingDhikr(ctx, interval, durationSec, items, latestStamp);
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void testFloatingDhikr(PluginCall call) {
        Context ctx = getContext();
        String text = call.getString("text", "سُبْحَانَ اللَّهِ وَبِحَمْدِهِ");
        int durationSec = call.getInt("durationSeconds", 3);
        long durationMs = Math.max(2, Math.min(30, durationSec)) * 1000L;
        boolean shown = ctx != null && PrayerPreReminderOverlay.showFloatingDhikr(ctx, text, durationMs, null);
        JSObject ret = new JSObject();
        ret.put("shown", shown);
        call.resolve(ret);
    }

    @PluginMethod
    public void getNativeLastLocation(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            JSObject ret = new JSObject();
            ret.put("found", false);
            call.resolve(ret);
            return;
        }
        boolean hasFine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
        boolean hasCoarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
        if (!hasFine && !hasCoarse) {
            JSObject ret = new JSObject();
            ret.put("found", false);
            call.resolve(ret);
            return;
        }
        android.location.LocationManager lm =
            (android.location.LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
        if (lm == null) {
            JSObject ret = new JSObject();
            ret.put("found", false);
            call.resolve(ret);
            return;
        }

        android.location.Location best = null;
        String[] providers = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            ? new String[] {
                android.location.LocationManager.FUSED_PROVIDER,
                android.location.LocationManager.NETWORK_PROVIDER,
                android.location.LocationManager.GPS_PROVIDER,
                android.location.LocationManager.PASSIVE_PROVIDER
            }
            : new String[] {
                android.location.LocationManager.NETWORK_PROVIDER,
                android.location.LocationManager.GPS_PROVIDER,
                android.location.LocationManager.PASSIVE_PROVIDER
            };
        for (String p : providers) {
            try {
                android.location.Location loc = lm.getLastKnownLocation(p);
                if (loc == null) continue;
                if (loc.getLatitude() == 0.0 && loc.getLongitude() == 0.0) continue;
                if (best == null || loc.getTime() > best.getTime()) {
                    best = loc;
                }
            } catch (SecurityException | IllegalArgumentException ignored) {
            }
        }

        if (best == null) {
            JSObject ret = new JSObject();
            ret.put("found", false);
            call.resolve(ret);
            return;
        }

        final android.location.Location chosen = best;
        final Context appCtx = context.getApplicationContext();
        geocodeExecutor.execute(() -> {
            String cityAr = "";
            String cityEn = "";
            try {
                if (android.location.Geocoder.isPresent()) {
                    android.location.Geocoder geoAr = new android.location.Geocoder(appCtx, new Locale("ar"));
                    java.util.List<android.location.Address> listAr = geoAr.getFromLocation(chosen.getLatitude(), chosen.getLongitude(), 1);
                    if (listAr != null && !listAr.isEmpty()) {
                        android.location.Address a = listAr.get(0);
                        String c = a.getLocality();
                        if (c == null || c.isEmpty()) c = a.getSubAdminArea();
                        if (c == null || c.isEmpty()) c = a.getAdminArea();
                        if (c != null) cityAr = c;
                    }
                    android.location.Geocoder geoEn = new android.location.Geocoder(appCtx, Locale.ENGLISH);
                    java.util.List<android.location.Address> listEn = geoEn.getFromLocation(chosen.getLatitude(), chosen.getLongitude(), 1);
                    if (listEn != null && !listEn.isEmpty()) {
                        android.location.Address a = listEn.get(0);
                        String c = a.getLocality();
                        if (c == null || c.isEmpty()) c = a.getSubAdminArea();
                        if (c == null || c.isEmpty()) c = a.getAdminArea();
                        if (c != null) cityEn = c;
                    }
                }
            } catch (Exception ignored) {
            }
            if (getBridge() == null) return;
            JSObject ret = new JSObject();
            ret.put("found", true);
            ret.put("lat", chosen.getLatitude());
            ret.put("lng", chosen.getLongitude());
            ret.put("accuracy", chosen.getAccuracy());
            ret.put("ageMs", Math.max(0L, System.currentTimeMillis() - chosen.getTime()));
            ret.put("cityAr", cityAr);
            ret.put("cityEn", cityEn);
            try {
                call.resolve(ret);
            } catch (Exception ignored) {
            }
        });
    }

    @PluginMethod
    public void requestExactAlarmPermission(PluginCall call) {
        Context context = getContext();
        Activity activity = getActivity();
        boolean requested = false;
        if (context != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                Intent intent = new Intent(
                    android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                    android.net.Uri.parse("package:" + context.getPackageName())
                );
                if (activity != null) {
                    activity.startActivity(intent);
                } else {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(intent);
                }
                requested = true;
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("requested", requested);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestIgnoreBatteryOptimization(PluginCall call) {
        Context context = getContext();
        Activity activity = getActivity();
        boolean requested = false;
        boolean alreadyIgnored = false;
        if (context != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            android.os.PowerManager pm = (android.os.PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName())) {
                JSObject ret = new JSObject();
                ret.put("requested", true);
                ret.put("alreadyIgnored", true);
                call.resolve(ret);
                return;
            }
            try {
                Intent intent = new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(android.net.Uri.parse("package:" + context.getPackageName()));
                if (activity != null) {
                    activity.startActivity(intent);
                } else {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(intent);
                }
                requested = true;
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                    if (activity != null) {
                        activity.startActivity(fallback);
                    } else {
                        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        context.startActivity(fallback);
                    }
                    requested = true;
                } catch (Exception ignored) {
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("requested", requested);
        ret.put("alreadyIgnored", alreadyIgnored);
        call.resolve(ret);
    }

    @PluginMethod
    public void syncWidgetPrayerData(PluginCall call) {
        Context context = getContext();
        if (context != null) {
            Double lat = call.getDouble("lat");
            Double lng = call.getDouble("lng");
            Integer methodId = call.getInt("methodId");
            if (methodId != null && methodId >= 0) {
                PrayerTimesHelper.saveMethodId(context, methodId);
            }
            Integer offsetMinutes = call.getInt("offsetMinutes");
            if (offsetMinutes != null) {
                PrayerTimesHelper.savePrayerOffsetMinutes(context, offsetMinutes);
            }
            String iqamahMode = call.getString("iqamahMode");
            if (iqamahMode != null && !iqamahMode.isEmpty()) {
                PrayerTimesHelper.saveIqamahMode(context, iqamahMode);
            }
            String[] pKeys = new String[] { "Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib", "Isha" };
            JSObject perOffsetsObj = call.getObject("perPrayerOffsets");
            if (perOffsetsObj != null) {
                int[] arr = new int[6];
                for (int i = 0; i < 6; i++) {
                    arr[i] = perOffsetsObj.optInt(pKeys[i], 0);
                }
                PrayerTimesHelper.savePerPrayerOffsets(context, arr);
            }
            JSObject perIqamahObj = call.getObject("perPrayerIqamah");
            if (perIqamahObj != null) {
                int[] arr = new int[6];
                for (int i = 0; i < 6; i++) {
                    arr[i] = perIqamahObj.optInt(pKeys[i], 0);
                }
                PrayerTimesHelper.savePerPrayerIqamah(context, arr);
            }
            Boolean isManualCity = call.getBoolean("isManualCity");
            if (isManualCity != null) {
                PrayerTimesHelper.saveManualCityFlag(context, isManualCity);
            }
            String dateKey = call.getString("dateKey", "");
            JSObject timings = call.getObject("timings");
            String fajr = timings != null ? timings.getString("Fajr", "") : "";
            String sunrise = timings != null ? timings.getString("Sunrise", "") : "";
            String dhuhr = timings != null ? timings.getString("Dhuhr", "") : "";
            String asr = timings != null ? timings.getString("Asr", "") : "";
            String maghrib = timings != null ? timings.getString("Maghrib", "") : "";
            String isha = timings != null ? timings.getString("Isha", "") : "";

            PrayerTimesHelper.saveLocationAndTimings(
                context, lat, lng, dateKey, fajr, sunrise, dhuhr, asr, maghrib, isha
            );
            TasbeehWidgetProvider.updateAllWidgets(context);
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void syncWidgetMushafPage(PluginCall call) {
        Context context = getContext();
        if (context != null) {
            int pageNum = call.getInt("pageNum", 1);
            int surahNum = call.getInt("surahNum", 1);
            String surahName = call.getString("surahName", "");
            int ayahNum = call.getInt("ayahNum", 1);
            int juzNum = call.getInt("juzNum", 1);
            JSArray ayahs = call.getArray("ayahs");
            MushafWidgetStore.saveFromAppSync(
                context,
                pageNum,
                surahNum,
                surahName,
                ayahNum,
                juzNum,
                ayahs
            );
            TasbeehWidgetProvider.updateAllWidgets(context);
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void syncWidgetBookmarks(PluginCall call) {
        Context context = getContext();
        if (context != null) {
            JSArray bookmarks = call.getArray("bookmarks");
            MushafWidgetStore.saveBookmarksFromApp(context, bookmarks);
            TasbeehWidgetProvider.updateAllWidgets(context);
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void setWidgetLanguage(PluginCall call) {
        Context context = getContext();
        if (context != null) {
            String lang = call.getString("lang", "ar");
            TasbeehStore.setWidgetLang(context, lang);
            TasbeehWidgetProvider.updateAllWidgets(context);
            try {
                android.appwidget.AppWidgetManager mgr = android.appwidget.AppWidgetManager.getInstance(context);
                int[] ids = mgr.getAppWidgetIds(new android.content.ComponentName(context, TasbeehWidgetProvider.class));
                if (ids != null && ids.length > 0) {
                    mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_mushaf_listview);
                    mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_azkar_listview);
                }
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void shareImage(PluginCall call) {
        String base64 = call.getString("base64", "");
        String filename = call.getString("filename", "deen_ayah_card.png");
        String text = call.getString("text", "");
        Context context = getContext();
        Activity activity = getActivity();
        if (context == null || base64 == null || base64.isEmpty()) {
            call.reject("Missing image data");
            return;
        }
        try {
            String safeName = filename.replaceAll("[^a-zA-Z0-9._-]", "_");
            if (!safeName.endsWith(".png")) safeName = safeName + ".png";
            byte[] bytes = android.util.Base64.decode(base64, android.util.Base64.DEFAULT);
            File shareDir = new File(context.getCacheDir(), "share");
            if (!shareDir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                shareDir.mkdirs();
            }
            java.io.File outFile = new java.io.File(shareDir, safeName);
            try (java.io.FileOutputStream fos = new java.io.FileOutputStream(outFile)) {
                fos.write(bytes);
                fos.flush();
            }
            android.net.Uri uri = androidx.core.content.FileProvider.getUriForFile(
                context,
                context.getPackageName() + ".fileprovider",
                outFile
            );
            Intent shareIntent = new Intent(Intent.ACTION_SEND);
            shareIntent.setType("image/png");
            shareIntent.putExtra(Intent.EXTRA_STREAM, uri);
            shareIntent.setClipData(ClipData.newRawUri(null, uri));
            if (text != null && !text.isEmpty()) {
                shareIntent.putExtra(Intent.EXTRA_TEXT, text);
            }
            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(shareIntent, "مشاركة الآية");
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (activity != null) {
                activity.runOnUiThread(() -> {
                    try {
                        activity.startActivity(chooser);
                    } catch (Exception ignored) {}
                });
            } else {
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(chooser);
            }
            JSObject ret = new JSObject();
            ret.put("success", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to share image: " + e.getMessage());
        }
    }

    @PluginMethod
    public void syncPrayerLog(PluginCall call) {
        Context context = getContext();
        String logJson = call.getString("logJson", "{}");
        Long updatedAt = call.getLong("updatedAt", System.currentTimeMillis());
        if (context != null) {
            PrayerTrackerStore.saveFromApp(context, logJson, updatedAt != null ? updatedAt : System.currentTimeMillis());
            TasbeehWidgetProvider.updateAllWidgets(context);
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getPrayerLog(PluginCall call) {
        Context context = getContext();
        JSObject ret = new JSObject();
        ret.put("logJson", context != null ? PrayerTrackerStore.getLogJson(context) : "{}");
        ret.put("updatedAt", context != null ? PrayerTrackerStore.getUpdatedAt(context) : 0L);
        call.resolve(ret);
    }

    // ─── Offline Story Sheikh Audio Downloader (Direct HTTP, No CORS) ───
    private final ExecutorService geocodeExecutor = Executors.newSingleThreadExecutor();
    private final ExecutorService storyDownloadExecutor = Executors.newFixedThreadPool(2);
    private final ConcurrentHashMap<Integer, AtomicBoolean> activeStoryDownloads = new ConcurrentHashMap<>();
    private final ExecutorService updateDownloadExecutor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean updateDownloadCancelled = new AtomicBoolean(false);
    private volatile boolean updateDownloadRunning = false;

    private static boolean isAllowedUpdateUrl(String rawUrl) {
        if (rawUrl == null) return false;
        try {
            Uri uri = Uri.parse(rawUrl.trim());
            if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
            String host = uri.getHost();
            if (host == null) return false;
            String h = host.toLowerCase(Locale.US);
            return "github.com".equals(h)
                || "objects.githubusercontent.com".equals(h)
                || "release-assets.githubusercontent.com".equals(h);
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean isAllowedStoryAudioUrl(String rawUrl) {
        if (rawUrl == null) return false;
        try {
            Uri uri = Uri.parse(rawUrl.trim());
            if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
            String host = uri.getHost();
            if (host == null) return false;
            String h = host.toLowerCase(Locale.US);
            return "archive.org".equals(h)
                || h.endsWith(".archive.org")
                || "suwaidan.com".equals(h)
                || "www.suwaidan.com".equals(h);
        } catch (Exception e) {
            return false;
        }
    }

    private static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b & 0xff));
        }
        return sb.toString();
    }

    private static Set<String> extractSigningCertDigests(PackageInfo info) {
        Set<String> digests = new HashSet<>();
        if (info == null) return digests;
        try {
            Signature[] sigs = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                SigningInfo si = info.signingInfo;
                if (si != null) {
                    sigs = si.hasMultipleSigners() ? si.getApkContentsSigners() : si.getSigningCertificateHistory();
                }
            } else {
                //noinspection deprecation
                sigs = info.signatures;
            }
            if (sigs != null) {
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                for (Signature s : sigs) {
                    if (s == null) continue;
                    digests.add(bytesToHex(md.digest(s.toByteArray())));
                }
            }
        } catch (Exception ignored) {
        }
        return digests;
    }

    private static boolean verifyUpdateApk(Context ctx, File apkFile, String expectedSha256) {
        if (ctx == null || apkFile == null || !apkFile.exists()) return false;
        try {
            if (expectedSha256 != null && !expectedSha256.trim().isEmpty()) {
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                try (InputStream fis = new BufferedInputStream(new FileInputStream(apkFile))) {
                    byte[] buf = new byte[16384];
                    int r;
                    while ((r = fis.read(buf)) != -1) {
                        md.update(buf, 0, r);
                    }
                }
                String actualHash = bytesToHex(md.digest());
                if (!actualHash.equalsIgnoreCase(expectedSha256.trim())) {
                    return false;
                }
            }
            PackageManager pm = ctx.getPackageManager();
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;
            PackageInfo archiveInfo = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), flags);
            if (archiveInfo == null || !ctx.getPackageName().equals(archiveInfo.packageName)) {
                return false;
            }
            PackageInfo installedInfo = pm.getPackageInfo(ctx.getPackageName(), flags);
            Set<String> installedCerts = extractSigningCertDigests(installedInfo);
            Set<String> archiveCerts = extractSigningCertDigests(archiveInfo);
            if (installedCerts.isEmpty() || archiveCerts.isEmpty()) {
                return false;
            }
            for (String cert : archiveCerts) {
                if (installedCerts.contains(cert)) {
                    return true;
                }
            }
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    @PluginMethod
    public void consumePendingRoute(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("route", MainActivity.consumePendingRoute());
        call.resolve(ret);
    }

    private File getStoryAudioDir() {
        Context ctx = getContext();
        if (ctx == null) return null;
        File dir = new File(ctx.getFilesDir(), "stories_audio");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private void emitStoryAudioProgress(JSObject ev) {
        notifyListeners("storyAudioDownloadProgress", ev);
    }

    @PluginMethod
    public void listDownloadedStoryAudio(PluginCall call) {
        JSArray arr = new JSArray();
        File dir = getStoryAudioDir();
        if (dir != null && dir.isDirectory()) {
            File[] files = dir.listFiles();
            if (files != null) {
                for (File f : files) {
                    String name = f.getName();
                    if (name.startsWith("ep_") && name.endsWith(".mp3") && f.length() > 1024) {
                        String idStr = name.substring(3, name.length() - 4);
                        try {
                            int id = Integer.parseInt(idStr);
                            JSObject item = new JSObject();
                            item.put("id", id);
                            item.put("path", f.getAbsolutePath());
                            item.put("sizeBytes", f.length());
                            arr.put(item);
                        } catch (NumberFormatException ignored) {
                        }
                    }
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("files", arr);
        call.resolve(ret);
    }

    @PluginMethod
    public void downloadStoryAudio(PluginCall call) {
        int id = call.getInt("id", -1);
        String urlStr = call.getString("url", "");
        if (id <= 0 || !isAllowedStoryAudioUrl(urlStr)) {
            call.reject("Invalid episode id or untrusted url");
            return;
        }
        File dir = getStoryAudioDir();
        if (dir == null) {
            call.reject("Storage unavailable");
            return;
        }
        File target = new File(dir, "ep_" + id + ".mp3");
        if (target.exists() && target.length() > 1024) {
            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("alreadyDownloaded", true);
            ret.put("id", id);
            ret.put("path", target.getAbsolutePath());
            ret.put("sizeBytes", target.length());
            call.resolve(ret);
            return;
        }
        if (activeStoryDownloads.containsKey(id)) {
            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("alreadyDownloading", true);
            ret.put("id", id);
            call.resolve(ret);
            return;
        }

        final AtomicBoolean cancelled = new AtomicBoolean(false);
        activeStoryDownloads.put(id, cancelled);

        JSObject startRet = new JSObject();
        startRet.put("success", true);
        startRet.put("started", true);
        startRet.put("id", id);
        call.resolve(startRet);

        final String initialUrl = urlStr.trim();
        storyDownloadExecutor.execute(() -> {
            File tmp = new File(dir, "ep_" + id + ".mp3.tmp");
            HttpURLConnection conn = null;
            try {
                String currentUrl = initialUrl;
                int redirects = 0;
                while (redirects <= 5) {
                    if (!isAllowedStoryAudioUrl(currentUrl)) {
                        throw new Exception("Blocked untrusted story audio URL");
                    }
                    if (cancelled.get()) {
                        if (tmp.exists()) //noinspection ResultOfMethodCallIgnored
                            tmp.delete();
                        JSObject ev = new JSObject();
                        ev.put("id", id);
                        ev.put("status", "cancelled");
                        emitStoryAudioProgress(ev);
                        return;
                    }
                    URL u = new URL(currentUrl);
                    conn = (HttpURLConnection) u.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Android) DeenApp/1.0");
                    int code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_PERM
                            || code == HttpURLConnection.HTTP_MOVED_TEMP
                            || code == HttpURLConnection.HTTP_SEE_OTHER
                            || code == 307 || code == 308) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (loc == null || loc.isEmpty()) {
                            throw new Exception("Redirect without Location header");
                        }
                        currentUrl = new URL(u, loc).toString();
                        redirects++;
                        continue;
                    }
                    if (code < 200 || code >= 300) {
                        throw new Exception("HTTP " + code);
                    }
                    break;
                }
                if (conn == null) {
                    throw new Exception("Too many redirects");
                }

                long totalBytes = conn.getContentLengthLong();
                long downloaded = 0;
                int lastPct = -1;
                long lastEmitMs = 0;

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(tmp)) {
                    byte[] buf = new byte[16384];
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        if (cancelled.get()) {
                            out.flush();
                            out.close();
                            if (tmp.exists()) //noinspection ResultOfMethodCallIgnored
                                tmp.delete();
                            JSObject ev = new JSObject();
                            ev.put("id", id);
                            ev.put("status", "cancelled");
                            emitStoryAudioProgress(ev);
                            return;
                        }
                        out.write(buf, 0, read);
                        downloaded += read;

                        long now = System.currentTimeMillis();
                        int pct = totalBytes > 0
                            ? (int) Math.min(99, Math.max(0, (downloaded * 100L) / totalBytes))
                            : 0;
                        if (now - lastEmitMs >= 250 || (pct - lastPct >= 2)) {
                            lastEmitMs = now;
                            lastPct = pct;
                            JSObject ev = new JSObject();
                            ev.put("id", id);
                            ev.put("status", "downloading");
                            ev.put("progress", pct);
                            ev.put("bytesDownloaded", downloaded);
                            ev.put("totalBytes", totalBytes);
                            emitStoryAudioProgress(ev);
                        }
                    }
                    out.flush();
                }

                if (downloaded <= 1024) {
                    if (tmp.exists()) //noinspection ResultOfMethodCallIgnored
                        tmp.delete();
                    throw new Exception("Empty audio response");
                }
                if (target.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    target.delete();
                }
                if (!tmp.renameTo(target)) {
                    throw new Exception("Failed to save audio file");
                }

                JSObject doneEv = new JSObject();
                doneEv.put("id", id);
                doneEv.put("status", "done");
                doneEv.put("progress", 100);
                doneEv.put("path", target.getAbsolutePath());
                doneEv.put("sizeBytes", target.length());
                emitStoryAudioProgress(doneEv);
            } catch (Exception e) {
                if (tmp.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tmp.delete();
                }
                JSObject errEv = new JSObject();
                errEv.put("id", id);
                errEv.put("status", "error");
                errEv.put("message", e.getMessage() != null ? e.getMessage() : "Download failed");
                emitStoryAudioProgress(errEv);
            } finally {
                if (conn != null) conn.disconnect();
                activeStoryDownloads.remove(id);
            }
        });
    }

    @PluginMethod
    public void cancelStoryAudioDownload(PluginCall call) {
        int id = call.getInt("id", -1);
        AtomicBoolean flag = activeStoryDownloads.get(id);
        if (flag != null) {
            flag.set(true);
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void deleteStoryAudio(PluginCall call) {
        int id = call.getInt("id", -1);
        AtomicBoolean flag = activeStoryDownloads.get(id);
        if (flag != null) {
            flag.set(true);
        }
        File dir = getStoryAudioDir();
        if (dir != null && id > 0) {
            File target = new File(dir, "ep_" + id + ".mp3");
            File tmp = new File(dir, "ep_" + id + ".mp3.tmp");
            if (target.exists()) //noinspection ResultOfMethodCallIgnored
                target.delete();
            if (tmp.exists()) //noinspection ResultOfMethodCallIgnored
                tmp.delete();
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getAppVersion(PluginCall call) {
        JSObject ret = new JSObject();
        long versionCode = 1L;
        String versionName = "1.0";
        try {
            Context ctx = getContext();
            if (ctx != null) {
                PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
                if (info != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        versionCode = info.getLongVersionCode();
                    } else {
                        //noinspection deprecation
                        versionCode = info.versionCode;
                    }
                    if (info.versionName != null && !info.versionName.isEmpty()) {
                        versionName = info.versionName;
                    }
                }
            }
        } catch (Exception ignored) {
        }
        ret.put("versionCode", versionCode);
        ret.put("versionName", versionName);
        call.resolve(ret);
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String url = call.getString("url", "");
        JSObject ret = new JSObject();
        if (url == null || (!url.startsWith("https://") && !url.startsWith("http://"))) {
            ret.put("success", false);
            call.resolve(ret);
            return;
        }
        try {
            Context ctx = getContext();
            if (ctx != null) {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                ret.put("success", true);
                call.resolve(ret);
                return;
            }
        } catch (Exception ignored) {
        }
        ret.put("success", false);
        call.resolve(ret);
    }

    private File getUpdateApkFile(Context ctx) {
        if (ctx == null) return null;
        File dir = new File(ctx.getCacheDir(), "updates");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return new File(dir, "deen-update.apk");
    }

    private boolean canInstallPackages(Context ctx) {
        if (ctx == null) return false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
        try {
            return ctx.getPackageManager().canRequestPackageInstalls();
        } catch (Exception ignored) {
            return false;
        }
    }

    private void emitUpdateProgress(
        String status,
        int progress,
        long downloadedBytes,
        long totalBytes,
        String errorMsg
    ) {
        JSObject ev = new JSObject();
        ev.put("status", status);
        ev.put("progress", progress);
        ev.put("downloadedBytes", downloadedBytes);
        ev.put("totalBytes", totalBytes);
        if (errorMsg != null && !errorMsg.isEmpty()) {
            ev.put("error", errorMsg);
        }
        notifyListeners("appUpdateProgress", ev);
    }

    private boolean launchApkInstaller(Context ctx, File apkFile) {
        if (ctx == null || apkFile == null || !apkFile.exists()) return false;
        try {
            android.net.Uri uri = androidx.core.content.FileProvider.getUriForFile(
                ctx,
                ctx.getPackageName() + ".fileprovider",
                apkFile
            );
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            Activity act = getActivity();
            if (act != null) {
                act.runOnUiThread(() -> {
                    try {
                        act.startActivity(intent);
                    } catch (Exception ignored) {
                    }
                });
            } else {
                ctx.startActivity(intent);
            }
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    @PluginMethod
    public void downloadAndInstallUpdate(PluginCall call) {
        String url = call.getString("url", "");
        String expectedSha256 = call.getString("sha256", "");
        JSObject ret = new JSObject();
        if (!isAllowedUpdateUrl(url) || updateDownloadRunning) {
            ret.put("started", false);
            call.resolve(ret);
            return;
        }

        Context ctx = getContext();
        File target = getUpdateApkFile(ctx);
        if (ctx == null || target == null) {
            ret.put("started", false);
            call.resolve(ret);
            return;
        }

        updateDownloadCancelled.set(false);
        updateDownloadRunning = true;
        ret.put("started", true);
        call.resolve(ret);

        File tmpFile = new File(target.getParentFile(), "deen-update.apk.tmp");
        updateDownloadExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                if (target.exists()) //noinspection ResultOfMethodCallIgnored
                    target.delete();
                if (tmpFile.exists()) //noinspection ResultOfMethodCallIgnored
                    tmpFile.delete();

                String currentUrl = url;
                for (int redirects = 0; redirects < 6; redirects++) {
                    if (!isAllowedUpdateUrl(currentUrl)) {
                        throw new Exception("Blocked untrusted update URL");
                    }
                    URL u = new URL(currentUrl);
                    conn = (HttpURLConnection) u.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "DeenApp/1.1");
                    int code = conn.getResponseCode();
                    if (
                        code == HttpURLConnection.HTTP_MOVED_TEMP
                            || code == HttpURLConnection.HTTP_MOVED_PERM
                            || code == HttpURLConnection.HTTP_SEE_OTHER
                            || code == 307
                            || code == 308
                    ) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (loc == null || loc.isEmpty()) {
                            throw new Exception("Invalid redirect location");
                        }
                        currentUrl = new URL(u, loc).toString();
                        continue;
                    }
                    if (code < 200 || code >= 300) {
                        throw new Exception("HTTP " + code);
                    }
                    break;
                }

                if (conn == null) {
                    throw new Exception("Too many redirects");
                }

                long totalBytes = conn.getContentLengthLong();
                long downloaded = 0L;
                int lastPct = -1;
                long lastEmitMs = 0L;

                emitUpdateProgress("downloading", 0, 0L, totalBytes, null);

                try (
                    InputStream is = new BufferedInputStream(conn.getInputStream());
                    FileOutputStream fos = new FileOutputStream(tmpFile)
                ) {
                    byte[] buf = new byte[16384];
                    int read;
                    while ((read = is.read(buf)) != -1) {
                        if (updateDownloadCancelled.get()) {
                            //noinspection ResultOfMethodCallIgnored
                            tmpFile.delete();
                            emitUpdateProgress("cancelled", 0, downloaded, totalBytes, null);
                            return;
                        }
                        fos.write(buf, 0, read);
                        downloaded += read;

                        int pct = totalBytes > 0
                            ? (int) Math.min(99L, (downloaded * 100L) / totalBytes)
                            : 0;
                        long now = System.currentTimeMillis();
                        if (pct != lastPct || now - lastEmitMs >= 180L) {
                            lastPct = pct;
                            lastEmitMs = now;
                            emitUpdateProgress("downloading", pct, downloaded, totalBytes, null);
                        }
                    }
                    fos.flush();
                }

                if (downloaded < 1_000_000L || (totalBytes > 0 && downloaded < totalBytes)) {
                    throw new Exception("Incomplete APK download");
                }

                if (!tmpFile.renameTo(target)) {
                    throw new Exception("Failed to finalize APK file");
                }

                if (!verifyUpdateApk(ctx, target, expectedSha256)) {
                    //noinspection ResultOfMethodCallIgnored
                    target.delete();
                    throw new Exception("APK integrity or signature verification failed");
                }

                if (!canInstallPackages(ctx)) {
                    emitUpdateProgress("needs_install_permission", 100, downloaded, totalBytes, null);
                } else {
                    launchApkInstaller(ctx, target);
                    emitUpdateProgress("ready_to_install", 100, downloaded, totalBytes, null);
                }
            } catch (Exception e) {
                if (tmpFile.exists()) //noinspection ResultOfMethodCallIgnored
                    tmpFile.delete();
                emitUpdateProgress("error", 0, 0L, 0L, e.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
                updateDownloadRunning = false;
            }
        });
    }

    @PluginMethod
    public void cancelUpdateDownload(PluginCall call) {
        updateDownloadCancelled.set(true);
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            Context ctx = getContext();
            if (ctx != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent intent = new Intent(
                    android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + ctx.getPackageName())
                );
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                Activity act = getActivity();
                if (act != null) {
                    act.runOnUiThread(() -> {
                        try {
                            act.startActivity(intent);
                        } catch (Exception ignored) {
                        }
                    });
                } else {
                    ctx.startActivity(intent);
                }
                ret.put("success", true);
                call.resolve(ret);
                return;
            }
        } catch (Exception ignored) {
        }
        ret.put("success", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void installDownloadedUpdate(PluginCall call) {
        Context ctx = getContext();
        File apkFile = getUpdateApkFile(ctx);
        JSObject ret = new JSObject();
        if (ctx == null || apkFile == null || !apkFile.exists() || apkFile.length() < 1_000_000L) {
            ret.put("launched", false);
            ret.put("needsPermission", false);
            call.resolve(ret);
            return;
        }
        if (!verifyUpdateApk(ctx, apkFile, null)) {
            //noinspection ResultOfMethodCallIgnored
            apkFile.delete();
            ret.put("launched", false);
            ret.put("needsPermission", false);
            call.resolve(ret);
            return;
        }
        if (!canInstallPackages(ctx)) {
            ret.put("launched", false);
            ret.put("needsPermission", true);
            call.resolve(ret);
            return;
        }
        boolean ok = launchApkInstaller(ctx, apkFile);
        ret.put("launched", ok);
        ret.put("needsPermission", false);
        call.resolve(ret);
    }

    // ─── On-Demand Adhan & Quran Audio Downloaders ───
    private final ConcurrentHashMap<String, AtomicBoolean> activeAdhanDownloads = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, AtomicBoolean> activeQuranDownloads = new ConcurrentHashMap<>();

    private File getAdhanAudioDir() {
        Context ctx = getContext();
        if (ctx == null) return null;
        File dir = new File(ctx.getFilesDir(), "adhan_audio");
        if (!dir.exists()) //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        return dir;
    }

    private File getQuranAudioDir() {
        Context ctx = getContext();
        if (ctx == null) return null;
        File dir = new File(ctx.getFilesDir(), "quran_audio");
        if (!dir.exists()) //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        return dir;
    }

    private static boolean isAllowedAdhanUrl(String rawUrl) {
        if (rawUrl == null) return false;
        try {
            Uri uri = Uri.parse(rawUrl.trim());
            if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
            String host = uri.getHost();
            if (host == null) return false;
            String h = host.toLowerCase(Locale.US);
            return "raw.githubusercontent.com".equals(h)
                || "cdn.jsdelivr.net".equals(h)
                || "archive.org".equals(h)
                || h.endsWith(".archive.org");
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean isAllowedQuranAudioUrl(String rawUrl) {
        if (rawUrl == null) return false;
        try {
            Uri uri = Uri.parse(rawUrl.trim());
            if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
            String host = uri.getHost();
            if (host == null) return false;
            String h = host.toLowerCase(Locale.US);
            return "download.quranicaudio.com".equals(h)
                || "cdn.mp3quran.net".equals(h)
                || "everyayah.com".equals(h)
                || h.endsWith(".mp3quran.net")
                || "archive.org".equals(h)
                || h.endsWith(".archive.org");
        } catch (Exception e) {
            return false;
        }
    }

    @PluginMethod
    public void listDownloadedAdhans(PluginCall call) {
        JSArray arr = new JSArray();
        arr.put("adhan_islam_sobhi");
        File dir = getAdhanAudioDir();
        if (dir != null && dir.isDirectory()) {
            File[] files = dir.listFiles();
            if (files != null) {
                for (File f : files) {
                    String n = f.getName();
                    if (n.endsWith(".mp3") && f.length() > 4096L) {
                        arr.put(n.substring(0, n.length() - 4));
                    }
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("ids", arr);
        call.resolve(ret);
    }

    @PluginMethod
    public void downloadAdhanAudio(PluginCall call) {
        String id = call.getString("id", "").replaceAll("[^a-zA-Z0-9_-]", "");
        String urlStr = call.getString("url", "");
        if (id.isEmpty() || !isAllowedAdhanUrl(urlStr)) {
            call.reject("Invalid adhan id or url");
            return;
        }
        File dir = getAdhanAudioDir();
        if (dir == null) {
            call.reject("Storage unavailable");
            return;
        }
        File target = new File(dir, id + ".mp3");
        if (target.exists() && target.length() > 4096L) {
            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("alreadyDownloaded", true);
            ret.put("id", id);
            call.resolve(ret);
            return;
        }
        if (activeAdhanDownloads.containsKey(id)) {
            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("alreadyDownloading", true);
            call.resolve(ret);
            return;
        }
        final AtomicBoolean cancelled = new AtomicBoolean(false);
        activeAdhanDownloads.put(id, cancelled);
        JSObject startRet = new JSObject();
        startRet.put("success", true);
        startRet.put("started", true);
        call.resolve(startRet);

        final String initialUrl = urlStr.trim();
        storyDownloadExecutor.execute(() -> {
            File tmp = new File(dir, id + ".mp3.tmp");
            HttpURLConnection conn = null;
            try {
                String currentUrl = initialUrl;
                for (int redirects = 0; redirects <= 5; redirects++) {
                    if (!isAllowedAdhanUrl(currentUrl)) throw new Exception("Blocked URL");
                    if (cancelled.get()) {
                        JSObject ev = new JSObject(); ev.put("id", id); ev.put("status", "cancelled");
                        notifyListeners("adhanDownloadProgress", ev);
                        return;
                    }
                    URL u = new URL(currentUrl);
                    conn = (HttpURLConnection) u.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "DeenApp/1.6");
                    int code = conn.getResponseCode();
                    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect(); conn = null;
                        if (loc == null || loc.isEmpty()) throw new Exception("Invalid redirect");
                        currentUrl = new URL(u, loc).toString();
                        continue;
                    }
                    if (code < 200 || code >= 300) throw new Exception("HTTP " + code);
                    break;
                }
                if (conn == null) throw new Exception("Too many redirects");
                long totalBytes = conn.getContentLengthLong();
                long downloaded = 0L;
                int lastPct = -1;
                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(tmp)) {
                    byte[] buf = new byte[16384];
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        if (cancelled.get()) {
                            JSObject ev = new JSObject(); ev.put("id", id); ev.put("status", "cancelled");
                            notifyListeners("adhanDownloadProgress", ev);
                            return;
                        }
                        out.write(buf, 0, read);
                        downloaded += read;
                        int pct = totalBytes > 0 ? (int) Math.min(99, (downloaded * 100L) / totalBytes) : 0;
                        if (pct - lastPct >= 3 || pct == 0) {
                            lastPct = pct;
                            JSObject ev = new JSObject(); ev.put("id", id); ev.put("status", "downloading"); ev.put("progress", pct);
                            notifyListeners("adhanDownloadProgress", ev);
                        }
                    }
                    out.flush();
                }
                if (downloaded < 4096L) throw new Exception("Empty adhan audio");
                if (target.exists()) //noinspection ResultOfMethodCallIgnored
                    target.delete();
                if (!tmp.renameTo(target)) throw new Exception("Rename failed");
                JSObject doneEv = new JSObject(); doneEv.put("id", id); doneEv.put("status", "done"); doneEv.put("progress", 100);
                notifyListeners("adhanDownloadProgress", doneEv);
            } catch (Exception e) {
                if (tmp.exists()) //noinspection ResultOfMethodCallIgnored
                    tmp.delete();
                JSObject errEv = new JSObject(); errEv.put("id", id); errEv.put("status", "error"); errEv.put("message", e.getMessage());
                notifyListeners("adhanDownloadProgress", errEv);
            } finally {
                if (conn != null) conn.disconnect();
                activeAdhanDownloads.remove(id);
            }
        });
    }

    @PluginMethod
    public void cancelAdhanDownload(PluginCall call) {
        String id = call.getString("id", "").replaceAll("[^a-zA-Z0-9_-]", "");
        AtomicBoolean f = activeAdhanDownloads.get(id);
        if (f != null) f.set(true);
        JSObject ret = new JSObject(); ret.put("success", true); call.resolve(ret);
    }

    @PluginMethod
    public void deleteAdhanAudio(PluginCall call) {
        String id = call.getString("id", "").replaceAll("[^a-zA-Z0-9_-]", "");
        File dir = getAdhanAudioDir();
        if (dir != null && !id.isEmpty()) {
            File f = new File(dir, id + ".mp3");
            if (f.exists()) //noinspection ResultOfMethodCallIgnored
                f.delete();
        }
        JSObject ret = new JSObject(); ret.put("success", true); call.resolve(ret);
    }

    @PluginMethod
    public void listDownloadedQuranSurahs(PluginCall call) {
        String reciterId = call.getString("reciterId", "").replaceAll("[^a-zA-Z0-9._-]", "_");
        JSArray arr = new JSArray();
        File root = getQuranAudioDir();
        if (root != null && !reciterId.isEmpty()) {
            File rDir = new File(root, reciterId);
            if (rDir.isDirectory()) {
                File[] files = rDir.listFiles();
                if (files != null) {
                    for (File f : files) {
                        String n = f.getName();
                        if (n.endsWith(".mp3") && f.length() > 4096L) {
                            try {
                                int s = Integer.parseInt(n.substring(0, n.length() - 4));
                                JSObject o = new JSObject();
                                o.put("surah", s);
                                o.put("path", f.getAbsolutePath());
                                arr.put(o);
                            } catch (NumberFormatException ignored) {}
                        }
                    }
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("files", arr);
        call.resolve(ret);
    }

    @PluginMethod
    public void downloadQuranSurah(PluginCall call) {
        String reciterId = call.getString("reciterId", "");
        String safeReciter = reciterId.replaceAll("[^a-zA-Z0-9._-]", "_");
        int surah = call.getInt("surah", -1);
        String urlStr = call.getString("url", "");
        if (safeReciter.isEmpty() || surah < 1 || surah > 114 || !isAllowedQuranAudioUrl(urlStr)) {
            call.reject("Invalid reciter, surah or url");
            return;
        }
        File root = getQuranAudioDir();
        if (root == null) { call.reject("Storage unavailable"); return; }
        File rDir = new File(root, safeReciter);
        if (!rDir.exists()) //noinspection ResultOfMethodCallIgnored
            rDir.mkdirs();
        File target = new File(rDir, surah + ".mp3");
        if (target.exists() && target.length() > 4096L) {
            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("alreadyDownloaded", true);
            ret.put("path", target.getAbsolutePath());
            call.resolve(ret);
            return;
        }
        String key = safeReciter + ":" + surah;
        if (activeQuranDownloads.containsKey(key)) {
            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("alreadyDownloading", true);
            call.resolve(ret);
            return;
        }
        final AtomicBoolean cancelled = new AtomicBoolean(false);
        activeQuranDownloads.put(key, cancelled);
        JSObject startRet = new JSObject();
        startRet.put("success", true);
        startRet.put("started", true);
        call.resolve(startRet);

        final String initialUrl = urlStr.trim();
        storyDownloadExecutor.execute(() -> {
            File tmp = new File(rDir, surah + ".mp3.tmp");
            HttpURLConnection conn = null;
            try {
                String currentUrl = initialUrl;
                for (int redirects = 0; redirects <= 5; redirects++) {
                    if (!isAllowedQuranAudioUrl(currentUrl)) throw new Exception("Blocked URL");
                    if (cancelled.get()) {
                        JSObject ev = new JSObject(); ev.put("reciterId", reciterId); ev.put("surah", surah); ev.put("status", "cancelled");
                        notifyListeners("quranAudioDownloadProgress", ev);
                        return;
                    }
                    URL u = new URL(currentUrl);
                    conn = (HttpURLConnection) u.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "DeenApp/1.6");
                    int code = conn.getResponseCode();
                    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect(); conn = null;
                        if (loc == null || loc.isEmpty()) throw new Exception("Invalid redirect");
                        currentUrl = new URL(u, loc).toString();
                        continue;
                    }
                    if (code < 200 || code >= 300) throw new Exception("HTTP " + code);
                    break;
                }
                if (conn == null) throw new Exception("Too many redirects");
                long totalBytes = conn.getContentLengthLong();
                long downloaded = 0L;
                int lastPct = -1;
                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(tmp)) {
                    byte[] buf = new byte[16384];
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        if (cancelled.get()) {
                            JSObject ev = new JSObject(); ev.put("reciterId", reciterId); ev.put("surah", surah); ev.put("status", "cancelled");
                            notifyListeners("quranAudioDownloadProgress", ev);
                            return;
                        }
                        out.write(buf, 0, read);
                        downloaded += read;
                        int pct = totalBytes > 0 ? (int) Math.min(99, (downloaded * 100L) / totalBytes) : 0;
                        if (pct - lastPct >= 2 || pct == 0) {
                            lastPct = pct;
                            JSObject ev = new JSObject(); ev.put("reciterId", reciterId); ev.put("surah", surah); ev.put("status", "downloading"); ev.put("progress", pct);
                            notifyListeners("quranAudioDownloadProgress", ev);
                        }
                    }
                    out.flush();
                }
                if (downloaded < 4096L) throw new Exception("Empty quran audio");
                if (target.exists()) //noinspection ResultOfMethodCallIgnored
                    target.delete();
                if (!tmp.renameTo(target)) throw new Exception("Rename failed");
                JSObject doneEv = new JSObject(); doneEv.put("reciterId", reciterId); doneEv.put("surah", surah); doneEv.put("status", "done"); doneEv.put("progress", 100); doneEv.put("path", target.getAbsolutePath());
                notifyListeners("quranAudioDownloadProgress", doneEv);
            } catch (Exception e) {
                if (tmp.exists()) //noinspection ResultOfMethodCallIgnored
                    tmp.delete();
                JSObject errEv = new JSObject(); errEv.put("reciterId", reciterId); errEv.put("surah", surah); errEv.put("status", "error"); errEv.put("message", e.getMessage());
                notifyListeners("quranAudioDownloadProgress", errEv);
            } finally {
                if (conn != null) conn.disconnect();
                activeQuranDownloads.remove(key);
            }
        });
    }

    @PluginMethod
    public void cancelQuranSurahDownload(PluginCall call) {
        String safeReciter = call.getString("reciterId", "").replaceAll("[^a-zA-Z0-9._-]", "_");
        int surah = call.getInt("surah", -1);
        AtomicBoolean f = activeQuranDownloads.get(safeReciter + ":" + surah);
        if (f != null) f.set(true);
        JSObject ret = new JSObject(); ret.put("success", true); call.resolve(ret);
    }

    @Override
    protected void handleOnDestroy() {
        QuranAudioService.setMediaControlListener(null);
        geocodeExecutor.shutdownNow();
        updateDownloadCancelled.set(true);
        updateDownloadExecutor.shutdownNow();
        for (AtomicBoolean flag : activeAdhanDownloads.values()) {
            flag.set(true);
        }
        activeAdhanDownloads.clear();
        for (AtomicBoolean flag : activeQuranDownloads.values()) {
            flag.set(true);
        }
        activeQuranDownloads.clear();
        for (AtomicBoolean flag : activeStoryDownloads.values()) {
            flag.set(true);
        }
        activeStoryDownloads.clear();
        storyDownloadExecutor.shutdownNow();
        super.handleOnDestroy();
    }
}

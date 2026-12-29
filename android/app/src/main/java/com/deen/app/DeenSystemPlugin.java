package com.deen.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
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
import java.util.Locale;
import java.util.Set;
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
                        activity.setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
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

    @PluginMethod
    public void setBackgroundAudio(PluginCall call) {
        boolean active = Boolean.TRUE.equals(call.getBoolean("active", false));
        String title = call.getString("title", "دين — القرآن الكريم");
        String subtitle = call.getString("subtitle", "");
        boolean ok = true;

        Context context = getContext();
        if (context != null) {
            try {
                Intent svcIntent = new Intent(context, QuranAudioService.class);
                if (active) {
                    // Mark active synchronously BEFORE startForegroundService so rapid screen-off won't pause WebView!
                    QuranAudioService.markPlaybackActive(true);
                    svcIntent.setAction(QuranAudioService.ACTION_START_OR_UPDATE);
                    svcIntent.putExtra(QuranAudioService.EXTRA_TITLE, title);
                    svcIntent.putExtra(QuranAudioService.EXTRA_SUBTITLE, subtitle);
                    ContextCompat.startForegroundService(context, svcIntent);
                } else {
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
            canDrawOverlays = PrayerPreReminderOverlay.canShow(context);
        }
        JSObject ret = new JSObject();
        ret.put("batteryIgnored", batteryIgnored);
        ret.put("canScheduleExact", canScheduleExact);
        ret.put("canDrawOverlays", canDrawOverlays);
        ret.put("notifications", notifications);
        ret.put("location", location);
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
        new Thread(() -> {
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
            JSObject ret = new JSObject();
            ret.put("found", true);
            ret.put("lat", chosen.getLatitude());
            ret.put("lng", chosen.getLongitude());
            ret.put("accuracy", chosen.getAccuracy());
            ret.put("ageMs", Math.max(0L, System.currentTimeMillis() - chosen.getTime()));
            ret.put("cityAr", cityAr);
            ret.put("cityEn", cityEn);
            call.resolve(ret);
        }, "deen-native-geocode").start();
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
            java.io.File outFile = new java.io.File(context.getCacheDir(), safeName);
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
            if (text != null && !text.isEmpty()) {
                shareIntent.putExtra(Intent.EXTRA_TEXT, text);
            }
            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(shareIntent, "مشاركة الآية");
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

    // ─── Native Arabic Text-to-Speech (Prophets' Stories Narration) ───
    private TextToSpeech ttsEngine;
    private boolean ttsReady = false;
    private boolean ttsInitializing = false;
    private Runnable pendingTtsTask = null;

    private void emitTtsState(String state, String utteranceId) {
        JSObject obj = new JSObject();
        obj.put("state", state);
        obj.put("utteranceId", utteranceId != null ? utteranceId : "");
        notifyListeners("ttsState", obj);
    }

    private void configureArabicVoice(TextToSpeech engine) {
        try {
            Locale[] candidates = new Locale[] {
                new Locale("ar", "EG"),
                new Locale("ar", "SA"),
                new Locale("ar")
            };
            for (Locale loc : candidates) {
                int res = engine.isLanguageAvailable(loc);
                if (res >= TextToSpeech.LANG_AVAILABLE) {
                    engine.setLanguage(loc);
                    break;
                }
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                Set<Voice> voices = engine.getVoices();
                if (voices != null) {
                    Voice best = null;
                    int bestScore = -1;
                    for (Voice v : voices) {
                        Locale vLoc = v.getLocale();
                        if (vLoc == null || !"ar".equalsIgnoreCase(vLoc.getLanguage())) continue;
                        int score = 0;
                        if (!v.isNetworkConnectionRequired()) score += 4;
                        if (v.getQuality() >= Voice.QUALITY_HIGH) score += 3;
                        if ("EG".equalsIgnoreCase(vLoc.getCountry())) score += 2;
                        else if ("SA".equalsIgnoreCase(vLoc.getCountry())) score += 1;
                        if (score > bestScore) {
                            bestScore = score;
                            best = v;
                        }
                    }
                    if (best != null) {
                        engine.setVoice(best);
                    }
                }
            }
        } catch (Exception ignored) {
        }
    }

    private void ensureTtsReady(Runnable onReady) {
        if (ttsReady && ttsEngine != null) {
            onReady.run();
            return;
        }
        pendingTtsTask = onReady;
        if (ttsInitializing) return;
        Context ctx = getContext();
        if (ctx == null) return;
        ttsInitializing = true;
        ttsEngine = new TextToSpeech(ctx.getApplicationContext(), status -> {
            ttsInitializing = false;
            if (status == TextToSpeech.SUCCESS && ttsEngine != null) {
                ttsReady = true;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    ttsEngine.setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build());
                }
                configureArabicVoice(ttsEngine);
                ttsEngine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override
                    public void onStart(String utteranceId) {
                        emitTtsState("start", utteranceId);
                    }

                    @Override
                    public void onDone(String utteranceId) {
                        emitTtsState("done", utteranceId);
                    }

                    @Override
                    public void onError(String utteranceId) {
                        emitTtsState("error", utteranceId);
                    }
                });
                Runnable task = pendingTtsTask;
                pendingTtsTask = null;
                if (task != null) task.run();
            } else {
                ttsReady = false;
                pendingTtsTask = null;
                emitTtsState("error", "init");
            }
        });
    }

    @PluginMethod
    public void ttsSpeak(PluginCall call) {
        String text = call.getString("text", "");
        float rawRate = call.getFloat("rate", 0.95f);
        String utteranceId = call.getString("utteranceId", "story");
        if (text == null || text.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("success", false);
            call.resolve(ret);
            return;
        }
        final float rate = Math.max(0.6f, Math.min(1.6f, rawRate));
        ensureTtsReady(() -> {
            if (ttsEngine == null) return;
            try {
                ttsEngine.setSpeechRate(rate);
                ttsEngine.setPitch(1.0f);
                Bundle params = new Bundle();
                params.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, utteranceId);
                ttsEngine.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId);
            } catch (Exception ignored) {
                emitTtsState("error", utteranceId);
            }
        });
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void ttsStop(PluginCall call) {
        pendingTtsTask = null;
        if (ttsEngine != null) {
            try {
                ttsEngine.stop();
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @Override
    protected void handleOnDestroy() {
        pendingTtsTask = null;
        if (ttsEngine != null) {
            try {
                ttsEngine.stop();
                ttsEngine.shutdown();
            } catch (Exception ignored) {
            }
            ttsEngine = null;
            ttsReady = false;
        }
        super.handleOnDestroy();
    }
}

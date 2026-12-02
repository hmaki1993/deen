package com.deen.app;

import android.Manifest;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Capacitor plugin bridging Native Open Tasbeeh (Background Volume Keys,
 * Screen-Off MediaSession, Side Floating Box, Home Widget, and Daily Calendar Store)
 * to the Deen WebView UI.
 */
@CapacitorPlugin(
    name = "Tasbeeh",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class TasbeehPlugin extends Plugin {

    private final TasbeehStore.Listener stateListener = () -> {
        Context ctx = getContext();
        if (ctx != null) {
            notifyListeners("tasbeehStateChanged", TasbeehStore.buildStatePayload(ctx));
        }
    };

    @Override
    public void load() {
        super.load();
        TasbeehStore.addListener(stateListener);
        Context ctx = getContext();
        if (ctx != null) {
            TasbeehWidgetProvider.updateAllWidgets(ctx);
            if (TasbeehStore.isActive(ctx)) {
                TasbeehController.startMode(ctx, false);
            } else {
                TasbeehService.restoreOrphanedVolumeIfNeeded(ctx);
            }
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        Context ctx = getContext();
        if (ctx != null) {
            if (TasbeehStore.isActive(ctx)) {
                TasbeehOverlayManager.getInstance().showOrUpdate(ctx);
                TasbeehService.notifyCaptureTopologyChanged(ctx);
            }
            notifyListeners("tasbeehStateChanged", TasbeehStore.buildStatePayload(ctx));
        }
    }

    @Override
    protected void handleOnDestroy() {
        TasbeehStore.removeListener(stateListener);
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getState(PluginCall call) {
        call.resolve(TasbeehStore.buildStatePayload(getContext()));
    }

    @PluginMethod
    public void startMode(PluginCall call) {
        Context ctx = getContext();
        if (ctx != null) {
            TasbeehController.startMode(ctx, false);
        }
        call.resolve(TasbeehStore.buildStatePayload(ctx));
    }

    @PluginMethod
    public void stopMode(PluginCall call) {
        Context ctx = getContext();
        if (ctx != null) {
            TasbeehController.stopMode(ctx);
        }
        call.resolve(TasbeehStore.buildStatePayload(ctx));
    }

    @PluginMethod
    public void toggleMode(PluginCall call) {
        Context ctx = getContext();
        if (ctx != null) {
            TasbeehController.toggleMode(ctx, false);
        }
        call.resolve(TasbeehStore.buildStatePayload(ctx));
    }

    @PluginMethod
    public void selectDhikr(PluginCall call) {
        Context ctx = getContext();
        String id = call.getString("dhikrId", TasbeehStore.DEFAULT_DHIKR_ID);
        if (ctx != null) {
            TasbeehStore.setSelectedDhikrId(ctx, id);
            if (TasbeehStore.isActive(ctx)) {
                TasbeehOverlayManager.getInstance().showOrUpdate(ctx);
            }
            TasbeehWidgetProvider.updateAllWidgets(ctx);
        }
        call.resolve(TasbeehStore.buildStatePayload(ctx));
    }

    @PluginMethod
    public void addCustomDhikr(PluginCall call) {
        Context ctx = getContext();
        String label = call.getString("label", "");
        if (ctx != null && label != null && !label.trim().isEmpty()) {
            TasbeehStore.addCustomDhikr(ctx, label);
            if (TasbeehStore.isActive(ctx)) {
                TasbeehOverlayManager.getInstance().showOrUpdate(ctx);
            }
            TasbeehWidgetProvider.updateAllWidgets(ctx);
        }
        call.resolve(TasbeehStore.buildStatePayload(ctx));
    }

    @PluginMethod
    public void removeCustomDhikr(PluginCall call) {
        Context ctx = getContext();
        String id = call.getString("dhikrId", "");
        if (ctx != null && id != null && !id.isEmpty()) {
            TasbeehStore.removeCustomDhikr(ctx, id);
            if (TasbeehStore.isActive(ctx)) {
                TasbeehOverlayManager.getInstance().showOrUpdate(ctx);
            }
            TasbeehWidgetProvider.updateAllWidgets(ctx);
        }
        call.resolve(TasbeehStore.buildStatePayload(ctx));
    }

    @PluginMethod
    public void incrementManual(PluginCall call) {
        Context ctx = getContext();
        if (ctx != null) {
            TasbeehController.handleHardwareCount(ctx, TasbeehController.SOURCE_MANUAL);
        }
        call.resolve(TasbeehStore.buildStatePayload(ctx));
    }

    @PluginMethod
    public void resetTodayDhikr(PluginCall call) {
        Context ctx = getContext();
        String id = call.getString("dhikrId", "");
        if (ctx != null && id != null && !id.isEmpty()) {
            TasbeehStore.resetTodayDhikr(ctx, id);
            if (TasbeehStore.isActive(ctx)) {
                TasbeehOverlayManager.getInstance().showOrUpdate(ctx);
            }
            TasbeehWidgetProvider.updateAllWidgets(ctx);
        }
        call.resolve(TasbeehStore.buildStatePayload(ctx));
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        Context ctx = getContext();
        if (ctx != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + ctx.getPackageName())
                );
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION);
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(fallback);
                } catch (Exception ignored) {
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        Context ctx = getContext();
        if (ctx != null) {
            try {
                Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestPinWidget(PluginCall call) {
        Context ctx = getContext();
        boolean requested = false;
        if (ctx != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                AppWidgetManager manager = AppWidgetManager.getInstance(ctx);
                if (manager != null && manager.isRequestPinAppWidgetSupported()) {
                    ComponentName provider = new ComponentName(ctx, TasbeehWidgetProvider.class);
                    requested = manager.requestPinAppWidget(provider, null, null);
                }
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("supported", requested);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (getPermissionState("notifications") != PermissionState.GRANTED) {
                requestPermissionForAlias("notifications", call, "notifPermCallback");
                return;
            }
        }
        call.resolve(TasbeehStore.buildStatePayload(getContext()));
    }

    @PermissionCallback
    private void notifPermCallback(PluginCall call) {
        call.resolve(TasbeehStore.buildStatePayload(getContext()));
    }
}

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
            // Lightweight payload: avoids cloning multi-month history on every state change
            notifyListeners("tasbeehStateChanged", TasbeehStore.buildQuickControlPayload(ctx));
        }
    };

    private final TasbeehStore.TickListener tickListener = result -> {
        Context ctx = getContext();
        if (ctx != null && hasListeners("tasbeehStateChanged")) {
            notifyListeners("tasbeehStateChanged", TasbeehStore.buildFastTickPayload(ctx, result));
        }
    };

    @Override
    public void load() {
        super.load();
        TasbeehStore.addListener(stateListener);
        TasbeehStore.addTickListener(tickListener);
        Context ctx = getContext();
        if (ctx != null) {
            TasbeehController.scheduleCoalescedWidgetUpdate(ctx);
            if (TasbeehStore.isActive(ctx)) {
                TasbeehController.startMode(ctx, false);
            } else {
                TasbeehOverlayManager.getInstance().prewarm(ctx);
                TasbeehService.restoreOrphanedVolumeIfNeeded(ctx);
            }
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        Context ctx = getContext();
        if (ctx != null) {
            boolean active = TasbeehStore.isActive(ctx);
            if (active) {
                TasbeehOverlayManager.getInstance().showOrUpdate(ctx, false);
                TasbeehService.notifyCaptureTopologyChanged(ctx);
            } else {
                TasbeehOverlayManager.getInstance().prewarm(ctx);
            }
            if (hasListeners("tasbeehStateChanged")) {
                notifyListeners("tasbeehStateChanged", TasbeehStore.buildStatePayload(ctx));
            }
        }
    }

    @Override
    protected void handleOnDestroy() {
        TasbeehStore.removeListener(stateListener);
        TasbeehStore.removeTickListener(tickListener);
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
        call.resolve(TasbeehStore.buildQuickControlPayload(ctx));
    }

    @PluginMethod
    public void stopMode(PluginCall call) {
        Context ctx = getContext();
        if (ctx != null) {
            TasbeehController.stopMode(ctx);
        }
        call.resolve(TasbeehStore.buildQuickControlPayload(ctx));
    }

    @PluginMethod
    public void toggleMode(PluginCall call) {
        Context ctx = getContext();
        if (ctx != null) {
            TasbeehController.toggleMode(ctx, false);
        }
        call.resolve(TasbeehStore.buildQuickControlPayload(ctx));
    }

    @PluginMethod
    public void selectDhikr(PluginCall call) {
        Context ctx = getContext();
        String id = call.getString("dhikrId", TasbeehStore.DEFAULT_DHIKR_ID);
        if (ctx != null) {
            TasbeehStore.setSelectedDhikrId(ctx, id);
            if (TasbeehStore.isActive(ctx)) {
                TasbeehOverlayManager.getInstance().showOrUpdate(ctx, false);
            }
            TasbeehController.scheduleCoalescedWidgetUpdate(ctx);
        }
        call.resolve(TasbeehStore.buildQuickControlPayload(ctx));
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
        TasbeehStore.IncrementResult res = null;
        if (ctx != null) {
            res = TasbeehController.handleHardwareCount(ctx, TasbeehController.SOURCE_MANUAL);
        }
        call.resolve(TasbeehStore.buildFastTickPayload(ctx, res));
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
    public void setOverlayAppearance(PluginCall call) {
        Context ctx = getContext();
        if (ctx != null) {
            String style = call.getString("style", null);
            Float opacity = call.getFloat("opacity", null);
            String color = call.getString("color", null);
            TasbeehStore.saveOverlayAppearance(ctx, style, opacity, color);
            TasbeehOverlayManager.getInstance().applyAppearanceChange(ctx);
        }
        call.resolve(TasbeehStore.buildQuickControlPayload(ctx));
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
    public void setWidgetClockStyle(PluginCall call) {
        Context ctx = getContext();
        String styleId = call.getString("styleId", "kohl_gold");
        if (ctx != null) {
            TasbeehStore.setWidgetClockStyle(ctx, styleId);
            TasbeehWidgetProvider.updateAllWidgets(ctx);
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

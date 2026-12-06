package com.ghostprojects.browser;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.VpnService;
import android.os.Build;
import android.util.Log;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * GhostShieldPlugin — Capacitor Bridge for GhostStack Shield VPN.
 * Allows the React UI to request VPN permission and toggle the system-wide service.
 */
@CapacitorPlugin(name = "GhostShield")
public class GhostShieldPlugin extends Plugin {
    private static final String TAG = "GhostShieldPlugin";

    @PluginMethod
    public void startShield(PluginCall call) {
        try {
            Activity activity = getActivity();
            Context context = activity != null ? activity : getContext();
            Intent prepareIntent = VpnService.prepare(context);
            if (prepareIntent != null) {
                // User needs to accept system VPN dialog
                startActivityForResult(call, prepareIntent, "vpnPermissionCallback");
            } else {
                // Permission already granted, start immediately
                startVpnService();
                JSObject ret = new JSObject();
                ret.put("active", true);
                call.resolve(ret);
            }
        } catch (Throwable t) {
            Log.e(TAG, "startShield exception", t);
            call.reject("Failed to start shield: " + t.getMessage());
        }
    }

    @ActivityCallback
    public void vpnPermissionCallback(PluginCall call, ActivityResult result) {
        try {
            if (result != null && result.getResultCode() == Activity.RESULT_OK) {
                startVpnService();
                if (call != null) {
                    JSObject ret = new JSObject();
                    ret.put("active", true);
                    call.resolve(ret);
                }
            } else {
                if (call != null) {
                    JSObject ret = new JSObject();
                    ret.put("active", false);
                    ret.put("error", "PERMISSION_DENIED");
                    call.resolve(ret);
                }
            }
        } catch (Throwable t) {
            Log.e(TAG, "vpnPermissionCallback exception", t);
            if (call != null) {
                call.reject("Permission callback error: " + t.getMessage());
            }
        }
    }

    @PluginMethod
    public void stopShield(PluginCall call) {
        try {
            Intent intent = new Intent(getContext(), GhostVpnService.class);
            intent.setAction("STOP");
            getContext().startService(intent);

            JSObject ret = new JSObject();
            ret.put("active", false);
            call.resolve(ret);
        } catch (Throwable t) {
            Log.e(TAG, "stopShield exception", t);
            call.reject("Failed to stop shield: " + t.getMessage());
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        try {
            JSObject ret = new JSObject();
            ret.put("active", GhostVpnService.isRunning());
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("Failed to get status: " + t.getMessage());
        }
    }

    private void startVpnService() {
        try {
            Context ctx = getContext();
            Intent intent = new Intent(ctx, GhostVpnService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(intent);
            } else {
                ctx.startService(intent);
            }
        } catch (Throwable t) {
            Log.e(TAG, "startForegroundService failed, falling back to startService", t);
            try {
                getContext().startService(new Intent(getContext(), GhostVpnService.class));
            } catch (Throwable t2) {
                Log.e(TAG, "startService fallback also failed", t2);
            }
        }
    }
}

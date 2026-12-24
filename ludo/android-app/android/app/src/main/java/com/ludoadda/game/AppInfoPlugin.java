package com.ludoadda.game;

import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.view.WindowManager;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * v45: tells the web game how this app was built, so ads follow AdMob's rules:
 * a debug build, or a build that still has Google's test AdMob app id, always shows test ads.
 * JS: Capacitor.registerPlugin('AppInfo').get() resolves { debug, version, build, admobAppId, push }.
 * v49: push is true when the build has Firebase (google-services.json), so notifications can work.
 */
@CapacitorPlugin(name = "AppInfo")
public class AppInfoPlugin extends Plugin {

    @PluginMethod
    public void get(PluginCall call) {
        JSObject r = new JSObject();
        PackageManager pm = getContext().getPackageManager();
        String pkg = getContext().getPackageName();
        ApplicationInfo self = getContext().getApplicationInfo();
        r.put("debug", (self.flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        try {
            PackageInfo pi = pm.getPackageInfo(pkg, 0);
            r.put("version", pi.versionName);
            r.put("build", PackageInfoCompat.getLongVersionCode(pi));
        } catch (Exception e) {
            r.put("version", "");
            r.put("build", 0);
        }
        String appId = "";
        try {
            ApplicationInfo ai = pm.getApplicationInfo(pkg, PackageManager.GET_META_DATA);
            Bundle meta = ai.metaData;
            if (meta != null) {
                String v = meta.getString("com.google.android.gms.ads.APPLICATION_ID");
                if (v != null) appId = v;
            }
        } catch (Exception ignored) {
            // no meta-data: the web game treats it as a test build
        }
        r.put("admobAppId", appId);
        // "play" when this is the Play Store build: updates then come only from Play
        int st = getContext().getResources().getIdentifier("ludo_store", "string", pkg);
        r.put("store", st != 0 ? getContext().getString(st) : "");
        r.put("push", getContext().getResources().getIdentifier("google_app_id", "string", pkg) != 0);
        call.resolve(r);
    }

    /** v56: keep the screen on while a game is open, so a phone that dims mid-game doesn't drop the room. */
    @PluginMethod
    public void keepAwake(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
        call.resolve();
    }
}

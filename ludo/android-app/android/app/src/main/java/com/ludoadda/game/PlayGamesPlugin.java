package com.ludoadda.game;

import android.content.Context;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.games.GamesSignInClient;
import com.google.android.gms.games.PlayGames;
import com.google.android.gms.games.gamessignin.AuthResponse;
import com.google.android.gms.games.gamessignin.AuthScope;

import java.util.Arrays;

/**
 * v77: Google Play Games as a way into the game's own account.
 * JS: Capacitor.registerPlugin('PlayGames')
 *   .status()                 -> { configured, authenticated }
 *   .serverCode({ clientId }) -> { code }   signs the player in to Play Games first if needed, then asks
 *                                            Play Games for a one-time code for the game's server (with the
 *                                            player's Google id, so the code gives the server an ID token).
 * The server (Supabase function playgames-login) turns the code into a Google ID token, and the game signs
 * in to the same account as "Google" sign-in, so coins and level stay with the player.
 * Play Games works only once its project id is built in (GitHub variable LUDO_PGS_ID, see build.gradle).
 */
@CapacitorPlugin(name = "PlayGames")
public class PlayGamesPlugin extends Plugin {

    static boolean configured(Context c) {
        String id = c.getString(R.string.game_services_project_id);
        return id != null && id.matches("[0-9]{6,20}") && !id.matches("0+");
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject res = new JSObject();
        boolean on = configured(getContext());
        res.put("configured", on);
        if (!on) { res.put("authenticated", false); call.resolve(res); return; }
        PlayGames.getGamesSignInClient(getActivity()).isAuthenticated().addOnCompleteListener(t -> {
            res.put("authenticated", t.isSuccessful() && t.getResult() != null && t.getResult().isAuthenticated());
            call.resolve(res);
        });
    }

    @PluginMethod
    public void serverCode(PluginCall call) {
        String clientId = call.getString("clientId", "");
        if (!configured(getContext())) { call.reject("not_configured"); return; }
        if (clientId == null || !clientId.endsWith(".apps.googleusercontent.com")) { call.reject("no_client_id"); return; }
        GamesSignInClient client = PlayGames.getGamesSignInClient(getActivity());
        client.isAuthenticated().addOnCompleteListener(t -> {
            boolean in = t.isSuccessful() && t.getResult() != null && t.getResult().isAuthenticated();
            if (in) { askCode(call, client, clientId); return; }
            client.signIn().addOnCompleteListener(s -> {
                boolean ok = s.isSuccessful() && s.getResult() != null && s.getResult().isAuthenticated();
                if (!ok) { call.reject("cancelled"); return; }
                askCode(call, client, clientId);
            });
        });
    }

    private void askCode(PluginCall call, GamesSignInClient client, String clientId) {
        client.requestServerSideAccess(clientId, false, Arrays.asList(AuthScope.OPEN_ID, AuthScope.EMAIL, AuthScope.PROFILE))
            .addOnCompleteListener(t -> {
                AuthResponse a = t.isSuccessful() ? t.getResult() : null;
                if (a == null || a.getAuthCode() == null) { call.reject("no_code"); return; }
                JSObject res = new JSObject();
                res.put("code", a.getAuthCode());
                call.resolve(res);
            });
    }
}

package com.ludoadda.game;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.games.GamesSignInClient;
import com.google.android.gms.games.PlayGames;
import com.google.android.gms.games.Player;

/**
 * Google Play Games sign-in for the web game.
 * JS: Capacitor.registerPlugin('PlayGames').isAuthenticated() / .signIn()
 * Both resolve { authenticated, playerId, displayName }.
 */
@CapacitorPlugin(name = "PlayGames")
public class PlayGamesPlugin extends Plugin {

    @PluginMethod
    public void isAuthenticated(PluginCall call) {
        GamesSignInClient client = PlayGames.getGamesSignInClient(getActivity());
        client.isAuthenticated().addOnCompleteListener(task -> {
            boolean ok = task.isSuccessful() && task.getResult().isAuthenticated();
            finish(call, ok);
        });
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        GamesSignInClient client = PlayGames.getGamesSignInClient(getActivity());
        client.signIn().addOnCompleteListener(task -> {
            boolean ok = task.isSuccessful() && task.getResult().isAuthenticated();
            finish(call, ok);
        });
    }

    private void finish(PluginCall call, boolean authenticated) {
        JSObject res = new JSObject();
        res.put("authenticated", authenticated);
        if (!authenticated) { call.resolve(res); return; }
        PlayGames.getPlayersClient(getActivity()).getCurrentPlayer().addOnCompleteListener(t -> {
            if (t.isSuccessful() && t.getResult() != null) {
                Player p = t.getResult();
                res.put("playerId", p.getPlayerId());
                res.put("displayName", p.getDisplayName());
            }
            call.resolve(res);
        });
    }
}

package com.ludoadda.game;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // our own plugin must be registered before the bridge starts
        registerPlugin(PlayGamesPlugin.class);   // v77: Play Games as a way into the game's account
        registerPlugin(PlayBillingPlugin.class);
        registerPlugin(AppInfoPlugin.class);   // v45: build type and AdMob app id for the ads
        registerPlugin(GoogleSignInPlugin.class);   // v53: Google's own account picker, no browser
        super.onCreate(savedInstanceState);
    }
}

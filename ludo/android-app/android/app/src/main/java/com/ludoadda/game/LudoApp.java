package com.ludoadda.game;

import android.app.Application;
import com.google.android.gms.games.PlayGamesSdk;

public class LudoApp extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        // Play Games Services v2: initialise once; the player is signed in automatically when possible
        PlayGamesSdk.initialize(this);
    }
}

package com.ludoadda.game;

import android.app.Application;

public class LudoApp extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        // v76: Google Play Games was taken out (it was never set up in Play Console, so its sign-in could not
        // work); the game's own Google sign-in is in the account sheet
    }
}

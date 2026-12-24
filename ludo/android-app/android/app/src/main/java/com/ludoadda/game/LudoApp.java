package com.ludoadda.game;

import android.app.Application;
import com.google.android.gms.games.PlayGamesSdk;

public class LudoApp extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        // v77: Play Games starts only when its project id is built in (GitHub variable LUDO_PGS_ID)
        if (PlayGamesPlugin.configured(this)) PlayGamesSdk.initialize(this);
    }
}

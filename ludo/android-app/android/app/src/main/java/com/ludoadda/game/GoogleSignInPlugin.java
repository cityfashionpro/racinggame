package com.ludoadda.game;

import android.os.CancellationSignal;

import androidx.core.content.ContextCompat;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/**
 * v53: "Sign in with Google" from Android's own account picker (Credential Manager), no browser.
 * JS: Capacitor.registerPlugin('GoogleSignIn').signIn({ clientId, nonce, auto })
 *   clientId: the Web client ID that Supabase knows (the token is made for it)
 *   nonce:    sha256 of a fresh random string; the raw string goes to Supabase
 *   auto:     true = only accounts that signed in here before, picked by themselves when there
 *             is one (returning players are signed in with no tap); false = the full account sheet
 * resolves { idToken, email, name, photo }; rejects with code 'canceled', 'none' or 'error'.
 * The token goes straight to Supabase; the app never sees a password.
 */
@CapacitorPlugin(name = "GoogleSignIn")
public class GoogleSignInPlugin extends Plugin {

    @PluginMethod
    public void signIn(PluginCall call) {
        String clientId = call.getString("clientId", "");
        String nonce = call.getString("nonce", null);
        boolean auto = Boolean.TRUE.equals(call.getBoolean("auto", false));
        if (clientId == null || !clientId.endsWith(".apps.googleusercontent.com")) { call.reject("no client id", "error"); return; }

        GetCredentialRequest.Builder req = new GetCredentialRequest.Builder();
        if (auto) {
            GetGoogleIdOption.Builder o = new GetGoogleIdOption.Builder()
                .setServerClientId(clientId)
                .setFilterByAuthorizedAccounts(true)
                .setAutoSelectEnabled(true);
            if (nonce != null) o.setNonce(nonce);
            req.addCredentialOption(o.build());
        } else {
            GetSignInWithGoogleOption.Builder o = new GetSignInWithGoogleOption.Builder(clientId);
            if (nonce != null) o.setNonce(nonce);
            req.addCredentialOption(o.build());
        }

        CredentialManager cm = CredentialManager.create(getContext());
        cm.getCredentialAsync(getActivity(), req.build(), new CancellationSignal(), ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse r) {
                    Credential c = r.getCredential();
                    if (c instanceof CustomCredential && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(c.getType())) {
                        try {
                            GoogleIdTokenCredential g = GoogleIdTokenCredential.createFrom(((CustomCredential) c).getData());
                            JSObject res = new JSObject();
                            res.put("idToken", g.getIdToken());
                            res.put("email", g.getId());
                            res.put("name", g.getDisplayName());
                            res.put("photo", g.getProfilePictureUri() != null ? g.getProfilePictureUri().toString() : "");
                            call.resolve(res);
                        } catch (Exception e) { call.reject("bad token", "error"); }
                    } else {
                        call.reject("not a Google account", "error");
                    }
                }

                @Override
                public void onError(GetCredentialException e) {
                    String msg = String.valueOf(e.getMessage());
                    // v82: "[16] Account reauth failed" comes back as a cancel, but it is Google refusing this app
                    // (the app's SHA-1 is not on an Android OAuth client): report it as an error so the game can say so
                    if (e instanceof GetCredentialCancellationException && !msg.contains("16") && !msg.toLowerCase().contains("reauth")) call.reject("canceled", "canceled");
                    else if (e instanceof NoCredentialException) call.reject("no account", "none");
                    else call.reject(msg, "error");
                }
            });
    }

    // after a log-out the phone stops picking this account by itself
    @PluginMethod
    public void signOut(PluginCall call) {
        CredentialManager cm = CredentialManager.create(getContext());
        cm.clearCredentialStateAsync(new ClearCredentialStateRequest(), new CancellationSignal(), ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<Void, ClearCredentialException>() {
                @Override public void onResult(Void v) { call.resolve(); }
                @Override public void onError(ClearCredentialException e) { call.resolve(); }
            });
    }
}

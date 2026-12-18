package com.ludoadda.game;

import androidx.annotation.NonNull;
import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONException;

/**
 * Google Play Billing for coin packs (one-time, consumable products).
 *
 * JS: Capacitor.Plugins.PlayBilling
 *   getProducts({ ids: ['coins_1000'] })  -> { products: [{ id, title, price }] }
 *   buy({ id, account })                  -> { purchases: [{ token, orderId, productId, state }] } or { cancelled: true }
 *   pending()                             -> { purchases: [...] }   paid but not yet credited
 *   consume({ token })                    -> {}                     after the server has credited the coins
 *
 * Coins are never added here. The app sends each purchase token to the
 * server (the verify-purchase function), which checks it with Google and
 * adds the coins once. state: 1 = paid, 2 = payment still pending.
 */
@CapacitorPlugin(name = "PlayBilling")
public class PlayBillingPlugin extends Plugin implements PurchasesUpdatedListener {

    private BillingClient client;
    private final Map<String, ProductDetails> details = new HashMap<>();
    private PluginCall buyCall;

    @Override
    public void load() {
        client = BillingClient.newBuilder(getContext())
            .setListener(this)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .enableAutoServiceReconnection()
            .build();
    }

    @Override
    protected void handleOnDestroy() {
        if (client != null) client.endConnection();
    }

    /** Runs the action once the client is connected. */
    private void ready(PluginCall call, Runnable action) {
        if (client.isReady()) { action.run(); return; }
        client.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(@NonNull BillingResult r) {
                if (r.getResponseCode() == BillingClient.BillingResponseCode.OK) action.run();
                else call.reject("billing unavailable: " + r.getDebugMessage(), String.valueOf(r.getResponseCode()));
            }

            @Override
            public void onBillingServiceDisconnected() { /* auto reconnection is on */ }
        });
    }

    @PluginMethod
    public void getProducts(PluginCall call) {
        JSArray ids = call.getArray("ids");
        List<QueryProductDetailsParams.Product> list = new ArrayList<>();
        try {
            for (Object id : ids.toList()) {
                list.add(QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(String.valueOf(id))
                    .setProductType(BillingClient.ProductType.INAPP)
                    .build());
            }
        } catch (JSONException | NullPointerException e) {
            call.reject("ids missing");
            return;
        }
        if (list.isEmpty()) { call.resolve(withArray("products", new JSArray())); return; }
        ready(call, () -> client.queryProductDetailsAsync(
            QueryProductDetailsParams.newBuilder().setProductList(list).build(),
            (r, result) -> {
                JSArray out = new JSArray();
                if (r.getResponseCode() == BillingClient.BillingResponseCode.OK) {
                    for (ProductDetails d : result.getProductDetailsList()) {
                        details.put(d.getProductId(), d);
                        ProductDetails.OneTimePurchaseOfferDetails offer = d.getOneTimePurchaseOfferDetails();
                        JSObject p = new JSObject();
                        p.put("id", d.getProductId());
                        p.put("title", d.getName());
                        p.put("price", offer != null ? offer.getFormattedPrice() : "");
                        out.put(p);
                    }
                }
                call.resolve(withArray("products", out));
            }));
    }

    @PluginMethod
    public void buy(PluginCall call) {
        String id = call.getString("id");
        String account = call.getString("account", "");
        ProductDetails d = details.get(id);
        if (d == null) { call.reject("unknown product, load products first"); return; }
        if (buyCall != null) { call.reject("another purchase is open"); return; }
        buyCall = call;
        ready(call, () -> getActivity().runOnUiThread(() -> {
            List<BillingFlowParams.ProductDetailsParams> items = new ArrayList<>();
            items.add(BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(d).build());
            BillingFlowParams.Builder b = BillingFlowParams.newBuilder().setProductDetailsParamsList(items);
            // ties the purchase to the player's server account; the server checks it
            if (account != null && !account.isEmpty()) b.setObfuscatedAccountId(account);
            BillingResult r = client.launchBillingFlow(getActivity(), b.build());
            if (r.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                PluginCall c = buyCall;
                buyCall = null;
                if (c != null) c.reject("could not open purchase: " + r.getDebugMessage(), String.valueOf(r.getResponseCode()));
            }
        }));
    }

    @Override
    public void onPurchasesUpdated(@NonNull BillingResult r, List<Purchase> purchases) {
        PluginCall c = buyCall;
        buyCall = null;
        int code = r.getResponseCode();
        if (c == null) return;   // the app asks for pending() at start, so nothing is lost
        if (code == BillingClient.BillingResponseCode.USER_CANCELED) {
            JSObject o = new JSObject();
            o.put("cancelled", true);
            c.resolve(o);
        } else if (code == BillingClient.BillingResponseCode.OK || code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
            if (purchases != null && !purchases.isEmpty()) c.resolve(withArray("purchases", toJs(purchases)));
            else queryOwned(c);   // already owned: hand back the unfinished purchase
        } else {
            c.reject("purchase failed: " + r.getDebugMessage(), String.valueOf(code));
        }
    }

    @PluginMethod
    public void pending(PluginCall call) {
        ready(call, () -> queryOwned(call));
    }

    private void queryOwned(PluginCall call) {
        client.queryPurchasesAsync(
            QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(),
            (r, list) -> call.resolve(withArray("purchases", r.getResponseCode() == BillingClient.BillingResponseCode.OK ? toJs(list) : new JSArray())));
    }

    @PluginMethod
    public void consume(PluginCall call) {
        String token = call.getString("token");
        if (token == null || token.isEmpty()) { call.reject("token missing"); return; }
        ready(call, () -> client.consumeAsync(
            ConsumeParams.newBuilder().setPurchaseToken(token).build(),
            (r, t) -> call.resolve()));
    }

    @PluginMethod
    public void acknowledge(PluginCall call) {
        String token = call.getString("token");
        if (token == null || token.isEmpty()) { call.reject("token missing"); return; }
        ready(call, () -> client.acknowledgePurchase(
            AcknowledgePurchaseParams.newBuilder().setPurchaseToken(token).build(),
            r -> call.resolve()));
    }

    private static JSArray toJs(List<Purchase> list) {
        JSArray out = new JSArray();
        if (list == null) return out;
        for (Purchase p : list) {
            for (String product : p.getProducts()) {
                JSObject o = new JSObject();
                o.put("token", p.getPurchaseToken());
                o.put("orderId", p.getOrderId() == null ? "" : p.getOrderId());
                o.put("productId", product);
                o.put("state", p.getPurchaseState());
                o.put("acknowledged", p.isAcknowledged());
                out.put(o);
            }
        }
        return out;
    }

    private static JSObject withArray(String key, JSArray arr) {
        JSObject o = new JSObject();
        o.put(key, arr);
        return o;
    }
}

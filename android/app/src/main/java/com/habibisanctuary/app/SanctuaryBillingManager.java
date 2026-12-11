package com.habibisanctuary.app;

import android.app.Activity;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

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

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Native Google Play Billing Library v7 bridge for Habibi Sanctuary.
 * Exposes window.AndroidBillingBridge to the Capacitor WebView so subscriptions
 * and consumable Noor Coin packs use Google Play Billing inside Android APK/AAB
 * builds (supporting global currencies, cards, wallets, and carrier billing via Google Play).
 *
 * Entitlements are NEVER granted purely on the client; every Purchase object returned
 * to JavaScript is verified on the backend against Google Play Developer API before
 * acknowledgment/consumption finishes.
 */
public class SanctuaryBillingManager implements PurchasesUpdatedListener {

    public interface JsEmitter {
        void emit(String fnName, String jsonPayload);
    }

    private static final int MAX_RECONNECT_ATTEMPTS = 3;

    private static final class PendingConnectRequest {
        @Nullable final Runnable onReady;
        @Nullable final java.util.function.Consumer<String> onError;

        PendingConnectRequest(@Nullable Runnable onReady, @Nullable java.util.function.Consumer<String> onError) {
            this.onReady = onReady;
            this.onError = onError;
        }
    }

    private final Activity activity;
    private final Context appContext;
    private final JsEmitter jsEmitter;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final BillingClient billingClient;
    private final Map<String, ProductDetails> productCache = new ConcurrentHashMap<>();
    private final List<PendingConnectRequest> pendingReadyQueue = Collections.synchronizedList(new ArrayList<>());
    private final AtomicBoolean isConnecting = new AtomicBoolean(false);
    private final AtomicBoolean initialSyncDispatched = new AtomicBoolean(false);
    private final AtomicInteger reconnectAttempt = new AtomicInteger(0);
    private volatile boolean isDestroyed = false;

    public SanctuaryBillingManager(@NonNull Activity activity, @NonNull JsEmitter jsEmitter) {
        this.activity = activity;
        this.appContext = activity.getApplicationContext();
        this.jsEmitter = jsEmitter;
        PendingPurchasesParams pendingParams = PendingPurchasesParams.newBuilder()
            .enableOneTimeProducts()
            .enablePrepaidPlans()
            .build();
        this.billingClient = BillingClient.newBuilder(appContext)
            .setListener(this)
            .enablePendingPurchases(pendingParams)
            .build();
        ensureConnected(null, null);
    }

    public void onResume() {
        if (isDestroyed) return;
        reconnectAttempt.set(0);
        ensureConnected(() -> queryAllOwnedPurchasesInternal(null, true), null);
    }

    public void destroy() {
        isDestroyed = true;
        mainHandler.removeCallbacksAndMessages(null);
        failPendingQueue("Billing manager closed.");
        try {
            if (billingClient.isReady()) {
                billingClient.endConnection();
            }
        } catch (Exception ignored) {}
    }

    private void failPendingQueue(String message) {
        List<PendingConnectRequest> callbacks;
        synchronized (pendingReadyQueue) {
            callbacks = new ArrayList<>(pendingReadyQueue);
            pendingReadyQueue.clear();
        }
        for (PendingConnectRequest req : callbacks) {
            if (req.onError != null) {
                try {
                    req.onError.accept(message);
                } catch (Exception ignored) {}
            }
        }
    }

    private void scheduleReconnect() {
        if (isDestroyed) return;
        int attempt = reconnectAttempt.getAndIncrement();
        if (attempt >= MAX_RECONNECT_ATTEMPTS) return;
        long delayMs = 1000L << attempt;
        mainHandler.postDelayed(() -> {
            if (!isDestroyed && !billingClient.isReady()) {
                ensureConnected(null, null);
            }
        }, delayMs);
    }

    private void ensureConnected(@Nullable Runnable onReady, @Nullable java.util.function.Consumer<String> onError) {
        if (isDestroyed) {
            if (onError != null) onError.accept("Billing manager closed.");
            return;
        }
        if (billingClient.isReady()) {
            if (onReady != null) onReady.run();
            return;
        }
        if (onReady != null || onError != null) {
            pendingReadyQueue.add(new PendingConnectRequest(onReady, onError));
        }
        if (!isConnecting.compareAndSet(false, true)) {
            return;
        }
        try {
            billingClient.startConnection(new BillingClientStateListener() {
                @Override
                public void onBillingSetupFinished(@NonNull BillingResult billingResult) {
                    isConnecting.set(false);
                    if (billingResult.getResponseCode() == BillingClient.BillingResponseCode.OK) {
                        reconnectAttempt.set(0);
                        List<PendingConnectRequest> callbacks;
                        synchronized (pendingReadyQueue) {
                            callbacks = new ArrayList<>(pendingReadyQueue);
                            pendingReadyQueue.clear();
                        }
                        for (PendingConnectRequest req : callbacks) {
                            if (req.onReady != null) {
                                try {
                                    req.onReady.run();
                                } catch (Exception ignored) {}
                            }
                        }
                        if (initialSyncDispatched.compareAndSet(false, true)) {
                            queryAllOwnedPurchasesInternal(null, true);
                        }
                    } else {
                        String msg = billingResult.getDebugMessage();
                        if (msg == null || msg.trim().isEmpty()) {
                            msg = "Google Play Billing unavailable (code " + billingResult.getResponseCode() + ").";
                        }
                        failPendingQueue(msg);
                    }
                }

                @Override
                public void onBillingServiceDisconnected() {
                    isConnecting.set(false);
                    scheduleReconnect();
                }
            });
        } catch (Exception e) {
            isConnecting.set(false);
            failPendingQueue(e.getMessage() != null ? e.getMessage() : "Could not connect to Google Play.");
        }
    }

    @JavascriptInterface
    public boolean isAvailable() {
        return !isDestroyed;
    }

    @JavascriptInterface
    public boolean isReady() {
        return !isDestroyed && billingClient.isReady();
    }

    @JavascriptInterface
    public String getPackageName() {
        return appContext.getPackageName();
    }

    /**
     * Queries localized Google Play ProductDetails for comma-separated subscription & in-app IDs.
     */
    @JavascriptInterface
    public void queryProducts(final String requestId, final String subsCsv, final String inappCsv) {
        final String safeReqId = (requestId != null && !requestId.isEmpty()) ? requestId : ("prod_" + System.currentTimeMillis());
        ensureConnected(
            () -> {
                final List<String> subIds = parseCsv(subsCsv);
                final List<String> inappIds = parseCsv(inappCsv);
                final JSONArray combined = new JSONArray();
                final int totalCalls = (subIds.isEmpty() ? 0 : 1) + (inappIds.isEmpty() ? 0 : 1);
                if (totalCalls == 0) {
                    emitProductsResponse(safeReqId, true, combined, null);
                    return;
                }
                final AtomicInteger remaining = new AtomicInteger(totalCalls);
                final Object lock = new Object();

                if (!subIds.isEmpty()) {
                    queryTypeProducts(subIds, BillingClient.ProductType.SUBS, (list) -> {
                        synchronized (lock) {
                            for (ProductDetails pd : list) {
                                productCache.put(cacheKey(pd.getProductType(), pd.getProductId()), pd);
                                combined.put(serializeProduct(pd));
                            }
                        }
                        if (remaining.decrementAndGet() == 0) {
                            emitProductsResponse(safeReqId, true, combined, null);
                        }
                    });
                }
                if (!inappIds.isEmpty()) {
                    queryTypeProducts(inappIds, BillingClient.ProductType.INAPP, (list) -> {
                        synchronized (lock) {
                            for (ProductDetails pd : list) {
                                productCache.put(cacheKey(pd.getProductType(), pd.getProductId()), pd);
                                combined.put(serializeProduct(pd));
                            }
                        }
                        if (remaining.decrementAndGet() == 0) {
                            emitProductsResponse(safeReqId, true, combined, null);
                        }
                    });
                }
            },
            (err) -> emitProductsResponse(safeReqId, false, new JSONArray(), err)
        );
    }

    /**
     * Launches the native Google Play Billing purchase sheet.
     * For "subs", if no subscription exists under that ID in Play Console, automatically checks "inapp"
     * so prepaid/non-recurring Play Console products also work smoothly.
     */
    @JavascriptInterface
    public void launchPurchase(final String productId, final String productType, final String accountUid) {
        final String cleanId = productId != null ? productId.trim() : "";
        final String primaryType = "inapp".equalsIgnoreCase(productType)
            ? BillingClient.ProductType.INAPP
            : BillingClient.ProductType.SUBS;
        if (cleanId.isEmpty() || !cleanId.matches("[a-zA-Z0-9._-]{2,100}")) {
            emitPurchaseEvent("error", -1, "Invalid Google Play product ID.", null);
            return;
        }
        ensureConnected(
            () -> {
                ProductDetails cached = productCache.get(cacheKey(primaryType, cleanId));
                if (cached != null) {
                    startBillingFlow(cached, accountUid);
                    return;
                }
                queryTypeProducts(Collections.singletonList(cleanId), primaryType, (list) -> {
                    if (!list.isEmpty()) {
                        ProductDetails pd = list.get(0);
                        productCache.put(cacheKey(pd.getProductType(), pd.getProductId()), pd);
                        startBillingFlow(pd, accountUid);
                        return;
                    }
                    if (BillingClient.ProductType.SUBS.equals(primaryType)) {
                        queryTypeProducts(Collections.singletonList(cleanId), BillingClient.ProductType.INAPP, (fallbackList) -> {
                            if (!fallbackList.isEmpty()) {
                                ProductDetails pd = fallbackList.get(0);
                                productCache.put(cacheKey(pd.getProductType(), pd.getProductId()), pd);
                                startBillingFlow(pd, accountUid);
                            } else {
                                emitPurchaseEvent(
                                    "unavailable",
                                    BillingClient.BillingResponseCode.ITEM_UNAVAILABLE,
                                    "Product '" + cleanId + "' is not yet active in Google Play Console. Make sure it is created, priced, and installed from a Google Play testing or production track.",
                                    null
                                );
                            }
                        });
                    } else {
                        emitPurchaseEvent(
                            "unavailable",
                            BillingClient.BillingResponseCode.ITEM_UNAVAILABLE,
                            "Product '" + cleanId + "' is not yet active in Google Play Console.",
                            null
                        );
                    }
                });
            },
            (err) -> emitPurchaseEvent("error", BillingClient.BillingResponseCode.SERVICE_UNAVAILABLE, err, null)
        );
    }

    @JavascriptInterface
    public void queryPurchases(final String requestId) {
        final String safeReqId = (requestId != null && !requestId.isEmpty()) ? requestId : ("rest_" + System.currentTimeMillis());
        ensureConnected(
            () -> queryAllOwnedPurchasesInternal(safeReqId, false),
            (err) -> emitRestoreResponse(safeReqId, false, new JSONArray(), err)
        );
    }

    @JavascriptInterface
    public void acknowledgePurchase(final String requestId, final String purchaseToken) {
        final String safeReqId = (requestId != null && !requestId.isEmpty()) ? requestId : ("ack_" + System.currentTimeMillis());
        final String token = purchaseToken != null ? purchaseToken.trim() : "";
        if (token.isEmpty()) {
            emitAckResponse(safeReqId, false, "Missing purchase token.");
            return;
        }
        ensureConnected(
            () -> {
                AcknowledgePurchaseParams params = AcknowledgePurchaseParams.newBuilder()
                    .setPurchaseToken(token)
                    .build();
                billingClient.acknowledgePurchase(params, (result) -> {
                    boolean ok = result.getResponseCode() == BillingClient.BillingResponseCode.OK;
                    emitAckResponse(safeReqId, ok, ok ? null : result.getDebugMessage());
                });
            },
            (err) -> emitAckResponse(safeReqId, false, err)
        );
    }

    @JavascriptInterface
    public void consumePurchase(final String requestId, final String purchaseToken) {
        final String safeReqId = (requestId != null && !requestId.isEmpty()) ? requestId : ("con_" + System.currentTimeMillis());
        final String token = purchaseToken != null ? purchaseToken.trim() : "";
        if (token.isEmpty()) {
            emitAckResponse(safeReqId, false, "Missing purchase token.");
            return;
        }
        ensureConnected(
            () -> {
                ConsumeParams params = ConsumeParams.newBuilder()
                    .setPurchaseToken(token)
                    .build();
                billingClient.consumeAsync(params, (result, outToken) -> {
                    boolean ok = result.getResponseCode() == BillingClient.BillingResponseCode.OK;
                    emitAckResponse(safeReqId, ok, ok ? null : result.getDebugMessage());
                });
            },
            (err) -> emitAckResponse(safeReqId, false, err)
        );
    }

    private void startBillingFlow(@NonNull ProductDetails productDetails, @Nullable String accountUid) {
        mainHandler.post(() -> {
            if (isDestroyed || activity.isFinishing()) {
                emitPurchaseEvent("error", -2, "App screen is not active.", null);
                return;
            }
            try {
                BillingFlowParams.ProductDetailsParams.Builder prodBuilder =
                    BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(productDetails);

                if (BillingClient.ProductType.SUBS.equals(productDetails.getProductType())) {
                    List<ProductDetails.SubscriptionOfferDetails> offers = productDetails.getSubscriptionOfferDetails();
                    if (offers == null || offers.isEmpty()) {
                        emitPurchaseEvent("unavailable", BillingClient.BillingResponseCode.ITEM_UNAVAILABLE, "No active base plan or offer found for this subscription in Google Play Console.", null);
                        return;
                    }
                    // Prefer the lowest-priced initial phase (e.g. free trial or intro offer), else base plan offer.
                    ProductDetails.SubscriptionOfferDetails chosen = chooseBestOffer(offers);
                    prodBuilder.setOfferToken(chosen.getOfferToken());
                }

                BillingFlowParams.Builder flowBuilder = BillingFlowParams.newBuilder()
                    .setProductDetailsParamsList(Collections.singletonList(prodBuilder.build()));

                String hashedAccount = sha256Hex(accountUid);
                if (hashedAccount != null) {
                    flowBuilder.setObfuscatedAccountId(hashedAccount.substring(0, 64));
                }

                BillingResult launchResult = billingClient.launchBillingFlow(activity, flowBuilder.build());
                int launchCode = launchResult.getResponseCode();
                if (launchCode != BillingClient.BillingResponseCode.OK) {
                    if (launchCode == BillingClient.BillingResponseCode.USER_CANCELED) {
                        emitPurchaseEvent("cancelled", launchCode, "Purchase cancelled.", null);
                    } else if (launchCode == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
                        emitPurchaseEvent("already_owned", launchCode, "You already own this plan. Restoring your access now.", null);
                    } else {
                        emitPurchaseEvent(
                            "error",
                            launchCode,
                            launchResult.getDebugMessage() != null && !launchResult.getDebugMessage().isEmpty()
                                ? launchResult.getDebugMessage()
                                : "Could not open Google Play checkout (code " + launchCode + ").",
                            null
                        );
                    }
                }
            } catch (Exception e) {
                emitPurchaseEvent("error", -3, e.getMessage() != null ? e.getMessage() : "Unable to launch Google Play checkout.", null);
            }
        });
    }

    @Override
    public void onPurchasesUpdated(@NonNull BillingResult billingResult, @Nullable List<Purchase> purchases) {
        int code = billingResult.getResponseCode();
        if (code == BillingClient.BillingResponseCode.OK && purchases != null && !purchases.isEmpty()) {
            JSONArray arr = new JSONArray();
            for (Purchase p : purchases) {
                String type = inferCachedType(p);
                arr.put(serializePurchase(p, type));
            }
            emitPurchaseEvent("purchased", code, null, arr);
        } else if (code == BillingClient.BillingResponseCode.USER_CANCELED) {
            emitPurchaseEvent("cancelled", code, "Purchase cancelled.", null);
        } else if (code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
            emitPurchaseEvent("already_owned", code, "You already own this plan. Restoring your access now.", null);
        } else {
            String msg = billingResult.getDebugMessage();
            if (msg == null || msg.trim().isEmpty()) {
                msg = "Google Play purchase failed (code " + code + ").";
            }
            emitPurchaseEvent("error", code, msg, null);
        }
    }

    private void queryAllOwnedPurchasesInternal(@Nullable final String requestId, final boolean silentPendingBroadcast) {
        final JSONArray combined = new JSONArray();
        final AtomicInteger remaining = new AtomicInteger(2);
        final Object lock = new Object();

        QueryPurchasesParams subsParams = QueryPurchasesParams.newBuilder()
            .setProductType(BillingClient.ProductType.SUBS)
            .build();
        QueryPurchasesParams inappParams = QueryPurchasesParams.newBuilder()
            .setProductType(BillingClient.ProductType.INAPP)
            .build();

        billingClient.queryPurchasesAsync(subsParams, (res, list) -> {
            if (res.getResponseCode() == BillingClient.BillingResponseCode.OK && list != null) {
                synchronized (lock) {
                    for (Purchase p : list) {
                        if (!silentPendingBroadcast || (p.getPurchaseState() == Purchase.PurchaseState.PURCHASED && !p.isAcknowledged())) {
                            combined.put(serializePurchase(p, BillingClient.ProductType.SUBS));
                        }
                    }
                }
            }
            if (remaining.decrementAndGet() == 0) {
                finishOwnedQuery(requestId, silentPendingBroadcast, combined);
            }
        });

        billingClient.queryPurchasesAsync(inappParams, (res, list) -> {
            if (res.getResponseCode() == BillingClient.BillingResponseCode.OK && list != null) {
                synchronized (lock) {
                    for (Purchase p : list) {
                        if (!silentPendingBroadcast || (p.getPurchaseState() == Purchase.PurchaseState.PURCHASED && !p.isAcknowledged())) {
                            combined.put(serializePurchase(p, BillingClient.ProductType.INAPP));
                        }
                    }
                }
            }
            if (remaining.decrementAndGet() == 0) {
                finishOwnedQuery(requestId, silentPendingBroadcast, combined);
            }
        });
    }

    private void finishOwnedQuery(@Nullable String requestId, boolean silentPendingBroadcast, JSONArray combined) {
        if (silentPendingBroadcast) {
            if (combined.length() > 0) {
                emitPurchaseEvent("pending_sync", BillingClient.BillingResponseCode.OK, null, combined);
            }
        } else if (requestId != null) {
            emitRestoreResponse(requestId, true, combined, null);
        }
    }

    private void queryTypeProducts(
        List<String> ids,
        String productType,
        java.util.function.Consumer<List<ProductDetails>> callback
    ) {
        List<QueryProductDetailsParams.Product> products = new ArrayList<>();
        for (String id : ids) {
            products.add(
                QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(id)
                    .setProductType(productType)
                    .build()
            );
        }
        QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder()
            .setProductList(products)
            .build();
        billingClient.queryProductDetailsAsync(params, (result, list) -> {
            if (result.getResponseCode() == BillingClient.BillingResponseCode.OK && list != null) {
                callback.accept(list);
            } else {
                callback.accept(Collections.emptyList());
            }
        });
    }

    private JSONObject serializeProduct(ProductDetails pd) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("productId", pd.getProductId());
            obj.put("productType", pd.getProductType());
            obj.put("title", pd.getName());
            obj.put("description", pd.getDescription());
            if (BillingClient.ProductType.SUBS.equals(pd.getProductType())) {
                List<ProductDetails.SubscriptionOfferDetails> offers = pd.getSubscriptionOfferDetails();
                if (offers != null && !offers.isEmpty()) {
                    ProductDetails.SubscriptionOfferDetails offer = offers.get(0);
                    List<ProductDetails.PricingPhase> phases = offer.getPricingPhases().getPricingPhaseList();
                    if (!phases.isEmpty()) {
                        // Pick the last recurring phase so users see the true recurring localized price (e.g. UGX / KES / USD)
                        ProductDetails.PricingPhase mainPhase = phases.get(phases.size() - 1);
                        obj.put("formattedPrice", mainPhase.getFormattedPrice());
                        obj.put("priceCurrencyCode", mainPhase.getPriceCurrencyCode());
                        obj.put("priceAmountMicros", mainPhase.getPriceAmountMicros());
                        obj.put("billingPeriod", mainPhase.getBillingPeriod());
                    }
                    obj.put("offerToken", offer.getOfferToken());
                }
            } else {
                ProductDetails.OneTimePurchaseOfferDetails oneTime = pd.getOneTimePurchaseOfferDetails();
                if (oneTime != null) {
                    obj.put("formattedPrice", oneTime.getFormattedPrice());
                    obj.put("priceCurrencyCode", oneTime.getPriceCurrencyCode());
                    obj.put("priceAmountMicros", oneTime.getPriceAmountMicros());
                }
            }
        } catch (Exception ignored) {}
        return obj;
    }

    private JSONObject serializePurchase(Purchase p, String productType) {
        JSONObject obj = new JSONObject();
        try {
            List<String> products = p.getProducts();
            JSONArray prodArr = new JSONArray();
            for (String id : products) prodArr.put(id);
            obj.put("productId", products.isEmpty() ? "" : products.get(0));
            obj.put("products", prodArr);
            obj.put("productType", productType);
            obj.put("purchaseToken", p.getPurchaseToken());
            obj.put("orderId", p.getOrderId() != null ? p.getOrderId() : "");
            obj.put("packageName", p.getPackageName());
            obj.put("purchaseTime", p.getPurchaseTime());
            obj.put("purchaseState", p.getPurchaseState());
            obj.put("acknowledged", p.isAcknowledged());
            obj.put("autoRenewing", p.isAutoRenewing());
        } catch (Exception ignored) {}
        return obj;
    }

    private static ProductDetails.SubscriptionOfferDetails chooseBestOffer(
        @NonNull List<ProductDetails.SubscriptionOfferDetails> offers
    ) {
        ProductDetails.SubscriptionOfferDetails best = offers.get(0);
        long bestFirstPrice = firstPhasePriceMicros(best);
        boolean bestHasOfferId = best.getOfferId() != null && !best.getOfferId().isEmpty();
        for (int i = 1; i < offers.size(); i++) {
            ProductDetails.SubscriptionOfferDetails candidate = offers.get(i);
            long candidatePrice = firstPhasePriceMicros(candidate);
            boolean candidateHasOfferId = candidate.getOfferId() != null && !candidate.getOfferId().isEmpty();
            if (candidatePrice < bestFirstPrice || (candidatePrice == bestFirstPrice && candidateHasOfferId && !bestHasOfferId)) {
                best = candidate;
                bestFirstPrice = candidatePrice;
                bestHasOfferId = candidateHasOfferId;
            }
        }
        return best;
    }

    private static long firstPhasePriceMicros(@NonNull ProductDetails.SubscriptionOfferDetails offer) {
        List<ProductDetails.PricingPhase> phases = offer.getPricingPhases().getPricingPhaseList();
        return phases.isEmpty() ? Long.MAX_VALUE : phases.get(0).getPriceAmountMicros();
    }

    private String inferCachedType(Purchase p) {
        if (!p.getProducts().isEmpty()) {
            String id = p.getProducts().get(0);
            if (productCache.containsKey(cacheKey(BillingClient.ProductType.SUBS, id))) {
                return BillingClient.ProductType.SUBS;
            }
            if (productCache.containsKey(cacheKey(BillingClient.ProductType.INAPP, id))) {
                return BillingClient.ProductType.INAPP;
            }
            if (id.contains("coins")) {
                return BillingClient.ProductType.INAPP;
            }
        }
        return p.isAutoRenewing() ? BillingClient.ProductType.SUBS : BillingClient.ProductType.INAPP;
    }

    private void emitProductsResponse(String requestId, boolean success, JSONArray products, @Nullable String error) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("requestId", requestId);
            obj.put("success", success);
            obj.put("products", products);
            if (error != null) obj.put("error", error);
        } catch (Exception ignored) {}
        jsEmitter.emit("__onAndroidBillingProducts", obj.toString());
    }

    private void emitPurchaseEvent(String status, int responseCode, @Nullable String message, @Nullable JSONArray purchases) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("status", status);
            obj.put("responseCode", responseCode);
            if (message != null) obj.put("message", message);
            if (purchases != null) obj.put("purchases", purchases);
        } catch (Exception ignored) {}
        jsEmitter.emit("__onAndroidBillingUpdate", obj.toString());
    }

    private void emitRestoreResponse(String requestId, boolean success, JSONArray purchases, @Nullable String error) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("requestId", requestId);
            obj.put("success", success);
            obj.put("purchases", purchases);
            if (error != null) obj.put("error", error);
        } catch (Exception ignored) {}
        jsEmitter.emit("__onAndroidBillingPurchases", obj.toString());
    }

    private void emitAckResponse(String requestId, boolean success, @Nullable String error) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("requestId", requestId);
            obj.put("success", success);
            if (error != null) obj.put("error", error);
        } catch (Exception ignored) {}
        jsEmitter.emit("__onAndroidBillingAck", obj.toString());
    }

    private static List<String> parseCsv(@Nullable String csv) {
        List<String> out = new ArrayList<>();
        if (csv == null || csv.trim().isEmpty()) return out;
        for (String part : csv.split(",")) {
            String trimmed = part.trim();
            if (!trimmed.isEmpty() && trimmed.matches("[a-zA-Z0-9._-]{2,100}")) {
                out.add(trimmed);
            }
        }
        return out;
    }

    private static String cacheKey(String type, String id) {
        return type + ":" + id;
    }

    @Nullable
    private static String sha256Hex(@Nullable String raw) {
        if (raw == null || raw.trim().isEmpty()) return null;
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] bytes = md.digest(raw.trim().getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(bytes.length * 2);
            for (byte b : bytes) {
                sb.append(String.format("%02x", b & 0xff));
            }
            return sb.toString();
        } catch (Exception e) {
            return null;
        }
    }
}

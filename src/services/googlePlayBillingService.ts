import { auth, onAuthStateChanged } from '../lib/sanctuaryAuth.ts';
import { getPublicBackendOrigin } from '../config/paymentLinks';
import { NativeAudioBridge } from './nativeAudioService';
import {
  getUserScopedItem,
  removeUserScopedItem,
  resolveStorageUid,
  setUserScopedItem,
} from '../lib/userStorage.ts';

export const PLAY_PACKAGE_NAME = 'com.habibisanctuary.app';

export const PLAY_SUBSCRIPTION_SKUS = {
  standard: 'habibi_standard_monthly',
  vip: 'habibi_vip_yearly',
  weekly: 'habibi_weekly_pass',
} as const;

export const PLAY_COIN_SKUS: Record<string, string> = {
  m1: 'habibi_coins_250',
  m2: 'habibi_coins_875',
  m3: 'habibi_coins_2250',
  m4: 'habibi_coins_6000',
  cb1: 'habibi_coins_250',
  cb2: 'habibi_coins_875',
  cb3: 'habibi_coins_2250',
  cb4: 'habibi_coins_6000',
};

export interface PlayProductInfo {
  productId: string;
  productType: 'subs' | 'inapp';
  title: string;
  description: string;
  formattedPrice?: string;
  priceCurrencyCode?: string;
  priceAmountMicros?: number;
  billingPeriod?: string;
}

export interface NativePlayPurchase {
  productId: string;
  products?: string[];
  productType: 'subs' | 'inapp';
  purchaseToken: string;
  orderId?: string;
  packageName?: string;
  purchaseTime?: number;
  purchaseState?: number;
  acknowledged?: boolean;
  autoRenewing?: boolean;
  accountUid?: string;
}

export interface PlayPurchaseOutcome {
  success: boolean;
  cancelled?: boolean;
  pending?: boolean;
  unavailable?: boolean;
  kind?: 'subscription' | 'coins';
  productId?: string;
  planId?: 'standard' | 'vip';
  tier?: string;
  amountUsd?: number;
  daysGranted?: number;
  hasanatBonus?: number;
  expiresAt?: string;
  activatedAt?: string;
  orderId?: string;
  creditKey?: string;
  coinsGranted?: number;
  alreadyProcessed?: boolean;
  message: string;
}

interface AndroidBillingBridgeApi {
  isAvailable(): boolean;
  isReady(): boolean;
  getPackageName(): string;
  queryProducts(requestId: string, subsCsv: string, inappCsv: string): void;
  launchPurchase(productId: string, productType: string, accountUid: string): void;
  queryPurchases(requestId: string): void;
  acknowledgePurchase(requestId: string, purchaseToken: string): void;
  consumePurchase(requestId: string, purchaseToken: string): void;
}

function getBridge(): AndroidBillingBridgeApi | null {
  if (typeof window === 'undefined') return null;
  const b = (window as any).AndroidBillingBridge as AndroidBillingBridgeApi | undefined;
  try {
    if (b && typeof b.isAvailable === 'function' && b.isAvailable()) {
      return b;
    }
  } catch {
    return null;
  }
  return null;
}

export function isGooglePlayBillingAvailable(): boolean {
  return Boolean(getBridge());
}

/**
 * Returns true on every Android native build (even if Google Play Billing is still
 * connecting or unavailable on a device without Play Services) so digital subscriptions
 * and virtual coins NEVER display or fall back to external PayTrust links on Android.
 */
export function shouldUseGooglePlayBilling(): boolean {
  return NativeAudioBridge.isAndroidNative() || isGooglePlayBillingAvailable();
}

const pendingProductRequests = new Map<string, (products: PlayProductInfo[]) => void>();
const pendingRestoreRequests = new Map<string, (purchases: NativePlayPurchase[], error?: string) => void>();
const pendingAckRequests = new Map<string, (ok: boolean) => void>();
const productInfoCache = new Map<string, PlayProductInfo>();

const CREDITED_COINS_KEY = 'sanctuary_credited_play_coins';
const PENDING_PURCHASES_KEY = 'sanctuary_pending_play_purchases';

let activePurchaseResolver: ((outcome: PlayPurchaseOutcome) => void) | null = null;
let bridgeWired = false;
let lifecycleWired = false;
let isFlushingPending = false;
let isSyncingOwned = false;
let lastPlayBillingUid = '';

function buildCoinCreditKey(productId?: string, orderId?: string, purchaseToken?: string): string {
  const cleanProduct = String(productId || 'coins').trim();
  const cleanOrder = String(orderId || '').trim();
  if (cleanOrder) return `${cleanProduct}:${cleanOrder}`;
  const cleanToken = String(purchaseToken || '').trim();
  if (cleanToken) return `${cleanProduct}:tok_${cleanToken.slice(-24)}`;
  return '';
}

/**
 * Ensures each verified Google Play Noor Coins purchase is credited to the user's
 * balance exactly once across live checkout, app-resume completion, and restores.
 */
export function claimPlayCoinCredit(
  creditKey?: string,
  userOrUid?: string | { uid?: string | null } | null
): boolean {
  if (!creditKey || typeof window === 'undefined') return true;
  const scopedUid = resolveStorageUid(userOrUid || auth.currentUser?.uid);
  try {
    const raw = getUserScopedItem(CREDITED_COINS_KEY, scopedUid);
    const parsed = raw ? JSON.parse(raw) : [];
    const list: string[] = Array.isArray(parsed) ? parsed.filter((v) => typeof v === 'string') : [];
    if (list.includes(creditKey)) return false;
    const next = [...list.slice(-99), creditKey];
    setUserScopedItem(CREDITED_COINS_KEY, JSON.stringify(next), scopedUid);
    return true;
  } catch {
    return true;
  }
}

function loadPendingPlayPurchases(
  userOrUid?: string | { uid?: string | null } | null
): NativePlayPurchase[] {
  if (typeof window === 'undefined') return [];
  const scopedUid = resolveStorageUid(userOrUid || auth.currentUser?.uid);
  try {
    const raw = getUserScopedItem(PENDING_PURCHASES_KEY, scopedUid);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((p) => p && typeof p.purchaseToken === 'string' && typeof p.productId === 'string')
      : [];
  } catch {
    return [];
  }
}

function savePendingPlayPurchases(
  items: NativePlayPurchase[],
  userOrUid?: string | { uid?: string | null } | null
): void {
  if (typeof window === 'undefined') return;
  const scopedUid = resolveStorageUid(userOrUid || auth.currentUser?.uid);
  try {
    if (items.length === 0) {
      removeUserScopedItem(PENDING_PURCHASES_KEY, scopedUid);
    } else {
      setUserScopedItem(PENDING_PURCHASES_KEY, JSON.stringify(items.slice(-20)), scopedUid);
    }
  } catch {
    // ignore storage quota errors
  }
}

function queuePendingPlayPurchase(
  purchase: NativePlayPurchase,
  userOrUid?: string | { uid?: string | null } | null
): void {
  if (!purchase?.purchaseToken || !purchase?.productId) return;
  const targetUid = resolveStorageUid(userOrUid || purchase.accountUid || auth.currentUser?.uid);
  const existing = loadPendingPlayPurchases(targetUid).filter((p) => p.purchaseToken !== purchase.purchaseToken);
  existing.push({
    productId: purchase.productId,
    productType: purchase.productType || 'subs',
    purchaseToken: purchase.purchaseToken,
    orderId: purchase.orderId || '',
    packageName: purchase.packageName || PLAY_PACKAGE_NAME,
    purchaseTime: purchase.purchaseTime,
    purchaseState: purchase.purchaseState,
    acknowledged: purchase.acknowledged,
    autoRenewing: purchase.autoRenewing,
    accountUid: purchase.accountUid || targetUid || undefined,
  });
  savePendingPlayPurchases(existing, targetUid);
}

function removePendingPlayPurchase(
  purchaseToken?: string,
  userOrUid?: string | { uid?: string | null } | null
): void {
  if (!purchaseToken) return;
  const targetUid = resolveStorageUid(userOrUid || auth.currentUser?.uid);
  const existing = loadPendingPlayPurchases(targetUid);
  const next = existing.filter((p) => p.purchaseToken !== purchaseToken);
  if (next.length !== existing.length) {
    savePendingPlayPurchases(next, targetUid);
  }
}

async function getBearerToken(forceRefresh = false): Promise<string> {
  if (!auth.currentUser) return '';
  try {
    return await auth.currentUser.getIdToken(forceRefresh);
  } catch {
    return '';
  }
}

async function postBillingWithRetry(
  endpointPath: string,
  payload: Record<string, unknown>
): Promise<{
  authMissing?: boolean;
  networkError?: boolean;
  status: number;
  ok: boolean;
  data: any;
}> {
  let idToken = await getBearerToken(false);
  if (!idToken) {
    return { authMissing: true, status: 0, ok: false, data: {} };
  }
  const url = `${getPublicBackendOrigin()}${endpointPath}`;
  let refreshedAuth = false;
  let transientRetried = false;

  while (true) {
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await resp.json().catch(() => ({}));

      if (resp.status === 401 && !refreshedAuth) {
        refreshedAuth = true;
        const freshToken = await getBearerToken(true);
        if (freshToken && freshToken !== idToken) {
          idToken = freshToken;
          continue;
        }
      }

      const isTransientStatus = resp.status === 502 || resp.status === 503 || resp.status === 504;
      if (isTransientStatus && data?.code !== 'BILLING_NOT_CONFIGURED' && !transientRetried) {
        transientRetried = true;
        await new Promise((r) => window.setTimeout(r, 800));
        continue;
      }

      return { status: resp.status, ok: resp.ok, data };
    } catch {
      if (!transientRetried) {
        transientRetried = true;
        await new Promise((r) => window.setTimeout(r, 800));
        continue;
      }
      return { networkError: true, status: 0, ok: false, data: {} };
    }
  }
}

function queryNativeOwnedPurchases(): Promise<{ list: NativePlayPurchase[]; error?: string }> {
  const bridge = getBridge();
  if (!bridge) return Promise.resolve({ list: [], error: 'Google Play Billing unavailable.' });
  ensureBridgeCallbacks();
  return new Promise((resolve) => {
    const reqId = `rest_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const timer = window.setTimeout(() => {
      pendingRestoreRequests.delete(reqId);
      resolve({ list: [], error: 'Timed out contacting Google Play.' });
    }, 10000);
    pendingRestoreRequests.set(reqId, (list, error) => {
      window.clearTimeout(timer);
      resolve({ list, error });
    });
    try {
      bridge.queryPurchases(reqId);
    } catch {
      window.clearTimeout(timer);
      pendingRestoreRequests.delete(reqId);
      resolve({ list: [], error: 'Unable to query Google Play purchases.' });
    }
  });
}

function dispatchSubscriptionActivated(sub: any, silent = false): void {
  const txRef = `${sub.orderId || `gplay_${Date.now()}`}_${sub.expiresAt || ''}`;
  window.dispatchEvent(
    new CustomEvent('sanctuary_play_billing_activated', {
      detail: {
        txRef,
        amount: sub.amountUsd ?? (sub.planId === 'vip' ? 21 : sub.tier === 'standard_weekly' ? 1 : 3),
        planId: sub.planId || 'standard',
        tier: sub.tier || 'standard_monthly',
        expiresAt: sub.expiresAt,
        activatedAt: sub.activatedAt,
        hasanatBonus: sub.hasanatBonus || 0,
        silent,
      },
    })
  );
}

function dispatchCoinsCredited(params: {
  creditKey: string;
  coinsGranted: number;
  productId: string;
  orderId?: string;
  silent?: boolean;
}): void {
  if (!params.coinsGranted || params.coinsGranted <= 0) return;
  window.dispatchEvent(
    new CustomEvent('sanctuary_play_coins_credited', {
      detail: params,
    })
  );
}

function acknowledgeOrConsumeNative(purchaseToken: string, mode: 'ack' | 'consume'): Promise<boolean> {
  const bridge = getBridge();
  if (!bridge || !purchaseToken) return Promise.resolve(false);
  ensureBridgeCallbacks();
  return new Promise((resolve) => {
    const reqId = `${mode}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const timer = window.setTimeout(() => {
      pendingAckRequests.delete(reqId);
      resolve(false);
    }, 8000);
    pendingAckRequests.set(reqId, (ok) => {
      window.clearTimeout(timer);
      resolve(ok);
    });
    try {
      if (mode === 'consume') {
        bridge.consumePurchase(reqId, purchaseToken);
      } else {
        bridge.acknowledgePurchase(reqId, purchaseToken);
      }
    } catch {
      window.clearTimeout(timer);
      pendingAckRequests.delete(reqId);
      resolve(false);
    }
  });
}

async function verifyPurchaseOnServer(
  purchase: NativePlayPurchase,
  opts?: { silent?: boolean }
): Promise<PlayPurchaseOutcome> {
  const isSilent = Boolean(opts?.silent);
  const startingUid = auth.currentUser?.uid || '';
  if (purchase.accountUid && startingUid && purchase.accountUid !== startingUid) {
    return {
      success: false,
      message: 'This purchase belongs to a different account.',
    };
  }
  // purchaseState === 2 in Play BillingClient means PENDING (e.g. awaiting Mobile Money confirmation)
  if (purchase.purchaseState === 2) {
    return {
      success: false,
      pending: true,
      productId: purchase.productId,
      message: 'Your Google Play payment is waiting for confirmation. Once approved, access will unlock automatically when you reopen the app.',
    };
  }

  const result = await postBillingWithRetry('/api/payments/google-play/verify', {
    productId: purchase.productId,
    productType: purchase.productType || 'subs',
    purchaseToken: purchase.purchaseToken,
    orderId: purchase.orderId || '',
    packageName: purchase.packageName || PLAY_PACKAGE_NAME,
  });

  if (result.authMissing) {
    queuePendingPlayPurchase(purchase, startingUid);
    return {
      success: false,
      message: 'Please sign in to your Habibi Sanctuary account so we can activate your saved Google Play purchase.',
    };
  }

  if (result.networkError || (result.status >= 500 && result.data?.code !== 'BILLING_NOT_CONFIGURED')) {
    queuePendingPlayPurchase(purchase, startingUid);
    return {
      success: false,
      pending: true,
      productId: purchase.productId,
      message:
        'Your payment was received by Google Play, and we are waiting for a connection to finish activating it. It is saved safely and will retry automatically.',
    };
  }

  const { status, ok, data } = result;

  if (status === 202 || data?.pending) {
    return {
      success: false,
      pending: true,
      productId: purchase.productId,
      message: data?.error || 'Your Google Play payment is pending confirmation.',
    };
  }

  if (!ok || !data?.verified) {
    if (status === 400 || status === 409) {
      removePendingPlayPurchase(purchase.purchaseToken, startingUid);
    } else if (data?.code === 'BILLING_NOT_CONFIGURED' || status === 401) {
      queuePendingPlayPurchase(purchase, startingUid);
    }
    return {
      success: false,
      message: data?.error || 'Could not verify your Google Play purchase yet. Tap Restore Purchases shortly.',
    };
  }

  removePendingPlayPurchase(purchase.purchaseToken, startingUid);

  if ((auth.currentUser?.uid || '') !== startingUid) {
    return {
      success: false,
      message: 'Active account changed while verifying Google Play purchase.',
    };
  }

  if (data.kind === 'subscription') {
    dispatchSubscriptionActivated(data, isSilent);
    if ((data.shouldAcknowledge || !purchase.acknowledged) && purchase.purchaseToken) {
      await acknowledgeOrConsumeNative(purchase.purchaseToken, 'ack');
    }
    return {
      success: true,
      kind: 'subscription',
      productId: data.productId,
      planId: data.planId,
      tier: data.tier,
      amountUsd: data.amountUsd,
      daysGranted: data.daysGranted,
      hasanatBonus: data.hasanatBonus,
      expiresAt: data.expiresAt,
      activatedAt: data.activatedAt,
      orderId: data.orderId,
      alreadyProcessed: Boolean(data.alreadyProcessed),
      message:
        data.planId === 'vip'
          ? 'VIP All-Access Pass verified and activated via Google Play!'
          : data.tier === 'standard_weekly'
            ? 'Weekly Sanctuary Pass verified and activated via Google Play!'
            : 'Standard Sanctuary Pass verified and activated via Google Play!',
    };
  }

  const coins = Number(data.coinsGranted) || 0;
  const resolvedProductId = String(data.productId || purchase.productId || '');
  const resolvedOrderId = String(data.orderId || purchase.orderId || '');
  const creditKey = buildCoinCreditKey(resolvedProductId, resolvedOrderId, purchase.purchaseToken);

  // Dispatch coin credit BEFORE consuming natively so background/resumed orders are never lost.
  if (coins > 0 && !data.alreadyProcessed) {
    dispatchCoinsCredited({
      creditKey,
      coinsGranted: coins,
      productId: resolvedProductId,
      orderId: resolvedOrderId,
      silent: isSilent,
    });
  }

  if (data.shouldConsume && purchase.purchaseToken) {
    await acknowledgeOrConsumeNative(purchase.purchaseToken, 'consume');
  }

  return {
    success: true,
    kind: 'coins',
    productId: resolvedProductId,
    coinsGranted: coins,
    orderId: resolvedOrderId,
    creditKey,
    alreadyProcessed: Boolean(data.alreadyProcessed),
    message:
      coins > 0
        ? `+${coins.toLocaleString()} Noor Coins verified and added to your balance!`
        : 'This Google Play coin purchase was already credited to your account.',
  };
}

export async function flushPendingPlayPurchases(): Promise<void> {
  const activeUid = auth.currentUser?.uid;
  if (isFlushingPending || !activeUid) return;
  const queued = loadPendingPlayPurchases(activeUid);
  if (queued.length === 0) return;
  isFlushingPending = true;
  try {
    for (const purchase of queued) {
      if (auth.currentUser?.uid !== activeUid) break;
      if (purchase.accountUid && purchase.accountUid !== activeUid) continue;
      await verifyPurchaseOnServer(purchase, { silent: true });
    }
  } finally {
    isFlushingPending = false;
  }
}

async function syncOwnedUnfinishedPurchases(): Promise<void> {
  const activeUid = auth.currentUser?.uid;
  if (isSyncingOwned || !activeUid || !isGooglePlayBillingAvailable()) return;
  isSyncingOwned = true;
  try {
    const owned = await queryNativeOwnedPurchases();
    if (auth.currentUser?.uid !== activeUid || owned.error || !owned.list.length) return;
    for (const purchase of owned.list) {
      if (auth.currentUser?.uid !== activeUid) break;
      if (purchase?.purchaseToken && purchase?.productId && purchase.purchaseState === 1 && !purchase.acknowledged) {
        await verifyPurchaseOnServer(purchase, { silent: true });
      }
    }
  } finally {
    isSyncingOwned = false;
  }
}

function ensureBridgeCallbacks() {
  if (bridgeWired || typeof window === 'undefined') return;
  bridgeWired = true;
  const w = window as any;

  w.__onAndroidBillingProducts = (raw: string) => {
    try {
      const payload = JSON.parse(raw || '{}');
      const list: PlayProductInfo[] = Array.isArray(payload.products) ? payload.products : [];
      for (const item of list) {
        if (item?.productId) productInfoCache.set(item.productId, item);
      }
      const cb = pendingProductRequests.get(payload.requestId);
      if (cb) {
        pendingProductRequests.delete(payload.requestId);
        cb(list);
      }
    } catch {
      // ignore malformed payload
    }
  };

  w.__onAndroidBillingPurchases = (raw: string) => {
    try {
      const payload = JSON.parse(raw || '{}');
      const cb = pendingRestoreRequests.get(payload.requestId);
      if (cb) {
        pendingRestoreRequests.delete(payload.requestId);
        cb(Array.isArray(payload.purchases) ? payload.purchases : [], payload.error);
      }
    } catch {
      // ignore malformed payload
    }
  };

  w.__onAndroidBillingAck = (raw: string) => {
    try {
      const payload = JSON.parse(raw || '{}');
      const cb = pendingAckRequests.get(payload.requestId);
      if (cb) {
        pendingAckRequests.delete(payload.requestId);
        cb(Boolean(payload.success));
      }
    } catch {
      // ignore malformed payload
    }
  };

  w.__onAndroidBillingUpdate = async (raw: string) => {
    let payload: any = {};
    try {
      payload = JSON.parse(raw || '{}');
    } catch {
      return;
    }

    const resolveActive = (outcome: PlayPurchaseOutcome) => {
      window.dispatchEvent(new CustomEvent('sanctuary_play_billing_status', { detail: outcome }));
      if (activePurchaseResolver) {
        const fn = activePurchaseResolver;
        activePurchaseResolver = null;
        fn(outcome);
      }
    };

    if (payload.status === 'cancelled') {
      resolveActive({ success: false, cancelled: true, message: 'Purchase cancelled.' });
      return;
    }

    if (payload.status === 'unavailable') {
      resolveActive({
        success: false,
        unavailable: true,
        message: payload.message || 'This plan is not yet active in Google Play Console.',
      });
      return;
    }

    if (payload.status === 'already_owned') {
      const restored = await restorePlayPurchases();
      resolveActive(restored);
      return;
    }

    if ((payload.status === 'purchased' || payload.status === 'pending_sync') && Array.isArray(payload.purchases)) {
      const isSilentSync = payload.status === 'pending_sync';
      let lastOutcome: PlayPurchaseOutcome = { success: false, message: 'No purchase received.' };
      for (const purchase of payload.purchases as NativePlayPurchase[]) {
        if (!purchase?.purchaseToken || !purchase?.productId) continue;
        lastOutcome = await verifyPurchaseOnServer(purchase, { silent: isSilentSync });
      }
      if (!isSilentSync) {
        resolveActive(lastOutcome);
      }
      return;
    }

    resolveActive({
      success: false,
      message: payload.message || 'Google Play could not complete the purchase.',
    });
  };
}

export function initGooglePlayBilling(): void {
  if (!isGooglePlayBillingAvailable()) return;
  ensureBridgeCallbacks();
  if (!lifecycleWired && typeof window !== 'undefined') {
    lifecycleWired = true;
    lastPlayBillingUid = auth.currentUser?.uid || '';
    onAuthStateChanged(auth, (user) => {
      const nextUid = user?.uid || '';
      if (nextUid !== lastPlayBillingUid) {
        lastPlayBillingUid = nextUid;
        isFlushingPending = false;
        isSyncingOwned = false;
      }
      if (user) {
        void flushPendingPlayPurchases();
        void syncOwnedUnfinishedPurchases();
      }
    });
    window.addEventListener('online', () => {
      void flushPendingPlayPurchases();
    });
    NativeAudioBridge.onAppResume(() => {
      void flushPendingPlayPurchases();
    });
  }
  void fetchPlayProducts();
  if (auth.currentUser) {
    void flushPendingPlayPurchases();
  }
}

export function fetchPlayProducts(): Promise<Record<string, PlayProductInfo>> {
  const bridge = getBridge();
  if (!bridge) return Promise.resolve({});
  ensureBridgeCallbacks();
  return new Promise((resolve) => {
    const reqId = `prod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const subsCsv = Array.from(new Set(Object.values(PLAY_SUBSCRIPTION_SKUS))).join(',');
    const inappCsv = Array.from(new Set(Object.values(PLAY_COIN_SKUS))).join(',');
    const timer = window.setTimeout(() => {
      pendingProductRequests.delete(reqId);
      const snapshot: Record<string, PlayProductInfo> = {};
      productInfoCache.forEach((v, k) => {
        snapshot[k] = v;
      });
      resolve(snapshot);
    }, 6000);

    pendingProductRequests.set(reqId, (items) => {
      window.clearTimeout(timer);
      const map: Record<string, PlayProductInfo> = {};
      productInfoCache.forEach((v, k) => {
        map[k] = v;
      });
      for (const item of items) {
        map[item.productId] = item;
      }
      resolve(map);
    });

    try {
      bridge.queryProducts(reqId, subsCsv, inappCsv);
    } catch {
      window.clearTimeout(timer);
      pendingProductRequests.delete(reqId);
      resolve({});
    }
  });
}

function launchNativeProduct(
  productId: string,
  productType: 'subs' | 'inapp',
  accountUid?: string
): Promise<PlayPurchaseOutcome> {
  const bridge = getBridge();
  if (!bridge) {
    return Promise.resolve({
      success: false,
      unavailable: true,
      message: 'Google Play Billing is only available inside the Android app.',
    });
  }
  ensureBridgeCallbacks();
  if (activePurchaseResolver) {
    const previous = activePurchaseResolver;
    activePurchaseResolver = null;
    previous({ success: false, cancelled: true, message: 'Starting a new Google Play checkout.' });
  }
  return new Promise((resolve) => {
    activePurchaseResolver = resolve;
    try {
      bridge.launchPurchase(productId, productType, accountUid || auth.currentUser?.uid || '');
    } catch {
      activePurchaseResolver = null;
      resolve({ success: false, message: 'Unable to open Google Play Billing.' });
    }
  });
}

export async function purchasePlayPlan(
  planId: 'standard' | 'vip' | 'weekly',
  userHint?: { uid?: string } | null
): Promise<PlayPurchaseOutcome> {
  const sku =
    planId === 'vip'
      ? PLAY_SUBSCRIPTION_SKUS.vip
      : planId === 'weekly'
        ? PLAY_SUBSCRIPTION_SKUS.weekly
        : PLAY_SUBSCRIPTION_SKUS.standard;
  return launchNativeProduct(sku, 'subs', userHint?.uid || auth.currentUser?.uid);
}

export async function purchasePlayCoins(
  packId: string,
  userHint?: { uid?: string } | null
): Promise<PlayPurchaseOutcome> {
  const sku = PLAY_COIN_SKUS[packId];
  if (!sku) {
    return { success: false, message: 'Unknown Noor Coins package.' };
  }
  return launchNativeProduct(sku, 'inapp', userHint?.uid || auth.currentUser?.uid);
}

export async function restorePlayPurchases(): Promise<PlayPurchaseOutcome> {
  const bridge = getBridge();
  if (!bridge) {
    return {
      success: false,
      unavailable: true,
      message: 'Purchase restore is available inside the Android app installed from Google Play.',
    };
  }
  ensureBridgeCallbacks();

  const idToken = await getBearerToken();
  if (!idToken) {
    return {
      success: false,
      message: 'Please sign in before restoring your Google Play purchases.',
    };
  }

  const owned = await queryNativeOwnedPurchases();

  if (owned.error) {
    return { success: false, message: owned.error };
  }
  if (owned.list.length === 0) {
    return { success: false, message: 'No active Google Play subscriptions or uncredited purchases were found on this Google account.' };
  }

  const restoreResp = await postBillingWithRetry('/api/payments/google-play/restore', {
    purchases: owned.list,
  });
  if (restoreResp.authMissing) {
    return { success: false, message: 'Please sign in before restoring your Google Play purchases.' };
  }
  if (restoreResp.networkError) {
    return { success: false, message: 'Could not reach the server to restore purchases. Please check your internet connection and try again.' };
  }
  const { ok, data } = restoreResp;
  if (!ok) {
    return { success: false, message: data?.error || 'Could not verify restored purchases right now.' };
  }

  let totalRestoredCoins = 0;
  let lastCoinCreditKey: string | undefined;

  if (Array.isArray(data.results)) {
    for (const r of data.results) {
      if (!r?.verified) continue;
      if (r.purchaseToken) {
        removePendingPlayPurchase(r.purchaseToken);
      }
      if (r.kind === 'coins') {
        const granted = Number(r.coinsGranted) || 0;
        if (granted > 0 && !r.alreadyProcessed) {
          const creditKey = buildCoinCreditKey(r.productId, r.orderId, r.purchaseToken);
          lastCoinCreditKey = creditKey;
          totalRestoredCoins += granted;
          dispatchCoinsCredited({
            creditKey,
            coinsGranted: granted,
            productId: String(r.productId || ''),
            orderId: String(r.orderId || ''),
            silent: false,
          });
        }
        if (r.shouldConsume && r.purchaseToken) {
          await acknowledgeOrConsumeNative(r.purchaseToken, 'consume');
        }
      } else if (r.shouldAcknowledge && r.kind === 'subscription' && r.purchaseToken) {
        await acknowledgeOrConsumeNative(r.purchaseToken, 'ack');
      }
    }
  }

  const reportedCoins = Math.max(totalRestoredCoins, Number(data.coinsGranted) || 0);
  if (totalRestoredCoins === 0 && reportedCoins > 0) {
    const fallbackKey = buildCoinCreditKey('coins_restore', `batch_${Date.now()}`, owned.list[0]?.purchaseToken);
    lastCoinCreditKey = fallbackKey;
    dispatchCoinsCredited({
      creditKey: fallbackKey,
      coinsGranted: reportedCoins,
      productId: 'coins_restore',
      silent: false,
    });
  }

  if (data.activeSubscription) {
    const sub = data.activeSubscription;
    dispatchSubscriptionActivated(sub, false);
    return {
      success: true,
      kind: 'subscription',
      planId: sub.planId,
      tier: sub.tier,
      expiresAt: sub.expiresAt,
      coinsGranted: reportedCoins,
      creditKey: lastCoinCreditKey,
      message:
        reportedCoins > 0
          ? `Your Google Play pass and +${reportedCoins.toLocaleString()} Noor Coins have been restored!`
          : 'Your active Google Play pass has been restored!',
    };
  }

  if (reportedCoins > 0) {
    return {
      success: true,
      kind: 'coins',
      coinsGranted: reportedCoins,
      creditKey: lastCoinCreditKey,
      message: `Restored +${reportedCoins.toLocaleString()} Noor Coins!`,
    };
  }

  return {
    success: false,
    message: 'No active Google Play subscriptions were found for this account.',
  };
}

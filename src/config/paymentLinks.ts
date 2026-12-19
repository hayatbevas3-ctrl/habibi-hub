import { DEFAULT_PRODUCTION_API_URL, getApiBaseUrl, isStaticHostingOrigin } from '../lib/api';
import { NativeAudioBridge } from '../services/nativeAudioService';

/**
 * Aloha Sanctuary Official Payment Links
 *
 * Upper Link ($21 USD): VIP All-Access Pass (365 Days) -> https://paytrust.wrst.app/pay/5YLT0YCVWC
 * Lower Link ($3 USD): Standard Monthly Pass (30 Days) -> https://paytrust.wrst.app/pay/7K07ITTQV3
 */

export interface PaymentLinkConfig {
  id: 'vip' | 'standard';
  tier: 'vip_yearly' | 'standard_monthly';
  title: string;
  shortTitle: string;
  price: string;
  amount: number;
  currency: string;
  period: string;
  daysGranted: number;
  url: string;
  linkCode: string;
  hasanatBonus: number;
  badge: string;
  description: string;
}

export const PAYMENT_LINKS: {
  vip: PaymentLinkConfig;
  standard: PaymentLinkConfig;
} = {
  // Upper Link - $21.00 USD (365 Days)
  vip: {
    id: 'vip',
    tier: 'vip_yearly',
    title: 'VIP All-Access Pass (365 Days)',
    shortTitle: 'VIP Pass',
    price: '$21.00',
    amount: 21.0,
    currency: 'USD',
    period: '/ 365 Days',
    daysGranted: 365,
    url: 'https://paytrust.wrst.app/pay/5YLT0YCVWC',
    linkCode: '5YLT0YCVWC',
    hasanatBonus: 75,
    badge: '365 DAYS VIP',
    description: 'Comprehensive spiritual power suite • AI Tajweed & 4K Streams • 365 Days VIP',
  },
  // Lower Link - $3.00 USD (30 Days)
  standard: {
    id: 'standard',
    tier: 'standard_monthly',
    title: 'Standard Sanctuary Pass (30 Days)',
    shortTitle: 'Standard Pass',
    price: '$3.00',
    amount: 3.0,
    currency: 'USD',
    period: '/ 30 Days',
    daysGranted: 30,
    url: 'https://paytrust.wrst.app/pay/7K07ITTQV3',
    linkCode: '7K07ITTQV3',
    hasanatBonus: 20,
    badge: '30 DAYS PASS',
    description: 'Essential spiritual devotion suite • Ad-free & Audio Library • 30 Days Access',
  },
};

export function resolvePlanConfig(input: {
  amount?: number | string | null;
  plan?: string | null;
  tier?: string | null;
  linkId?: string | null;
  defaultPlan?: 'vip' | 'standard';
}): PaymentLinkConfig {
  // 1. Explicit USD amount always takes top priority ($3 = 30 days, $21 = 365 days)
  if (input.amount !== undefined && input.amount !== null && String(input.amount).trim() !== '') {
    const cleaned = String(input.amount).replace(/[^0-9.]/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed) && parsed > 0) {
      if (parsed === 3 || parsed === 300 || (parsed < 15 && parsed !== 21)) {
        return PAYMENT_LINKS.standard;
      }
      if (parsed === 21 || parsed === 2100 || parsed >= 15) {
        return PAYMENT_LINKS.vip;
      }
    }
  }

  // 2. PayTrust link code match
  const linkVal = String(input.linkId || '').toUpperCase();
  if (linkVal.includes(PAYMENT_LINKS.vip.linkCode)) return PAYMENT_LINKS.vip;
  if (linkVal.includes(PAYMENT_LINKS.standard.linkCode)) return PAYMENT_LINKS.standard;

  // 3. Explicit plan/tier identifier match
  const candidates = [input.plan, input.tier]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());

  for (const c of candidates) {
    if (
      c === 'vip' ||
      c === 'vip_monthly' ||
      c === 'vip_yearly' ||
      c === 'vip_365' ||
      c === 'annual' ||
      c === '21' ||
      c === '21.00' ||
      c.includes('vip')
    ) {
      return PAYMENT_LINKS.vip;
    }
    if (
      c === 'standard' ||
      c === 'standard_monthly' ||
      c === 'standard_annual' ||
      c === 'standard_30' ||
      c === 'standard_3' ||
      c === 'monthly' ||
      c === '3' ||
      c === '3.00' ||
      c.includes('standard')
    ) {
      return PAYMENT_LINKS.standard;
    }
  }

  return input.defaultPlan === 'vip' ? PAYMENT_LINKS.vip : PAYMENT_LINKS.standard;
}

export const getPaymentLinkByPlan = (
  plan:
    | 'monthly'
    | 'vip_monthly'
    | 'annual'
    | 'vip'
    | 'standard'
    | 'standard_monthly'
    | 'standard_annual'
    | 'vip_yearly'
    | string
): PaymentLinkConfig => {
  return resolvePlanConfig({ plan, defaultPlan: 'standard' });
};

export function isVipPlanTier(tier?: string | null, paidAmount?: number | string | null): boolean {
  if (paidAmount !== undefined && paidAmount !== null && String(paidAmount).trim() !== '') {
    const num = Number(paidAmount);
    if (Number.isFinite(num) && num > 0) {
      if (num === 3 || num === 300 || num < 15) return false;
      if (num === 21 || num === 2100 || num >= 15) return true;
    }
  }
  const lower = String(tier || '').toLowerCase();
  return (
    lower.includes('vip') ||
    lower.includes('lifetime') ||
    lower.includes('unlimited') ||
    lower.includes('master')
  );
}

export const PENDING_CHECKOUT_KEY = 'sanctuary_pending_checkout';

export interface PendingCheckoutMetadata {
  planId: 'vip' | 'standard';
  amount: number;
  price: string;
  title: string;
  tier: string;
  hasanatBonus: number;
  daysGranted: number;
  checkoutToken: string;
  uid?: string;
  email?: string;
  platform: 'apk' | 'web';
  initiatedAt: number;
  status: 'pending' | 'paid' | 'cancelled' | 'failed';
}

export function getPublicBackendOrigin(): string {
  if (typeof window === 'undefined') {
    return DEFAULT_PRODUCTION_API_URL;
  }
  const isCapacitor = NativeAudioBridge.isCapacitorEnvironment();
  if (isCapacitor || isStaticHostingOrigin(window.location.hostname)) {
    const apiBase = getApiBaseUrl();
    if (apiBase && apiBase.startsWith('https://')) return apiBase;
    return DEFAULT_PRODUCTION_API_URL;
  }
  const origin = window.location.origin;
  const isLocalCapacitorOrigin =
    origin === 'https://localhost' ||
    origin === 'http://localhost' ||
    origin.startsWith('capacitor://');
  if (!isLocalCapacitorOrigin && (origin.startsWith('https://') || origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:'))) {
    return origin;
  }
  return getApiBaseUrl() || DEFAULT_PRODUCTION_API_URL;
}

export async function checkServerCheckoutStatus(
  checkoutToken: string,
  userHint?: { uid?: string; email?: string }
): Promise<{
  found?: boolean;
  paid?: boolean;
  activated?: boolean;
  uid?: string;
  status: 'pending' | 'paid' | 'cancelled' | 'failed';
  planId?: 'vip' | 'standard';
  tier?: string;
  amount?: number;
  daysGranted?: number;
  hasanatBonus?: number;
  expiresAt?: string;
  activatedAt?: string;
  transactionId?: string;
  submittedTransactionId?: string;
  verifiedBy?: string;
  rejectionReason?: string;
  message?: string;
} | null> {
  if (!checkoutToken && !userHint?.uid && !userHint?.email) return null;
  const baseUrl = getPublicBackendOrigin();
  const params = new URLSearchParams();
  if (checkoutToken) params.set('token', checkoutToken);
  if (userHint?.uid) params.set('uid', userHint.uid);
  if (userHint?.email) params.set('email', userHint.email);
  try {
    const resp = await fetch(
      `${baseUrl}/api/payments/checkout-status?${params.toString()}`,
      { method: 'GET', cache: 'no-store' }
    );
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  }
}

export async function verifyCheckoutWithReference(
  checkoutToken: string,
  transactionRef: string
): Promise<{
  success: boolean;
  paid?: boolean;
  activated?: boolean;
  uid?: string;
  status?: 'pending' | 'paid' | 'cancelled' | 'failed';
  planId?: 'vip' | 'standard';
  tier?: string;
  amount?: number;
  daysGranted?: number;
  hasanatBonus?: number;
  expiresAt?: string;
  activatedAt?: string;
  transactionId?: string;
  submittedTransactionId?: string;
  receiptSubmitted?: boolean;
  rejectionReason?: string;
  message?: string;
} | null> {
  if (!checkoutToken && !transactionRef) return null;
  const baseUrl = getPublicBackendOrigin();
  try {
    const resp = await fetch(`${baseUrl}/api/payments/confirm-checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        checkoutToken,
        transactionId: transactionRef,
      }),
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  }
}

export async function cancelPendingCheckoutSession(
  checkoutToken: string
): Promise<{ success: boolean; status?: string; message?: string } | null> {
  if (!checkoutToken) return null;
  const baseUrl = getPublicBackendOrigin();
  try {
    const resp = await fetch(`${baseUrl}/api/payments/confirm-checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        checkoutToken,
        action: 'cancel',
      }),
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  }
}

/**
 * Initiates verified server-tracked checkout with PayTrust and launches either the
 * external Android browser/Custom Tab (in APK, returning via sanctuary:// deep link)
 * or direct web redirect, guaranteeing accurate verification on return.
 */
export async function redirectToPayTrust(
  plan:
    | 'monthly'
    | 'vip_monthly'
    | 'annual'
    | 'vip'
    | 'standard'
    | 'standard_monthly'
    | 'standard_annual'
    | 'vip_yearly'
    | string,
  userHint?: { uid?: string; email?: string; displayName?: string } | null
): Promise<void> {
  const config = getPaymentLinkByPlan(plan);
  const checkoutToken = `chk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const isNativeApk = NativeAudioBridge.isCapacitorEnvironment();
  const platform: 'apk' | 'web' = isNativeApk ? 'apk' : 'web';

  const uid = userHint?.uid;
  const email = userHint?.email;

  const pendingData: PendingCheckoutMetadata = {
    planId: config.id,
    amount: config.amount,
    price: config.price,
    title: config.title,
    tier: config.tier,
    hasanatBonus: config.hasanatBonus,
    daysGranted: config.daysGranted,
    checkoutToken,
    uid,
    email,
    platform,
    initiatedAt: Date.now(),
    status: 'pending',
  };

  try {
    localStorage.setItem(PENDING_CHECKOUT_KEY, JSON.stringify(pendingData));
    window.dispatchEvent(new CustomEvent('sanctuary_checkout_initiated', { detail: pendingData }));
  } catch (e) {
    console.warn('Could not save pending checkout:', e);
  }

  const backendOrigin = getPublicBackendOrigin();
  const webReturnOrigin =
    !isNativeApk &&
    typeof window !== 'undefined' &&
    (window.location.origin.startsWith('https://') || window.location.origin.startsWith('http://localhost:') || window.location.origin.startsWith('http://127.0.0.1:'))
      ? window.location.origin
      : undefined;

  // Register checkout session on backend BEFORE leaving app so both APK and Web verify payment truth
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4500);
    await fetch(`${backendOrigin}/api/payments/checkout-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        checkoutToken,
        planId: config.id,
        tier: config.tier,
        amount: config.amount,
        daysGranted: config.daysGranted,
        hasanatBonus: config.hasanatBonus,
        uid,
        email,
        platform,
        returnOrigin: webReturnOrigin,
      }),
    });
    clearTimeout(timeoutId);
  } catch (e) {
    console.warn('Checkout session pre-registration warning:', e);
  }

  const returnCallbackSearch = new URLSearchParams({
    checkout_token: checkoutToken,
    plan: config.id,
    tier: config.tier,
    amount: String(config.amount),
    platform,
    callback_stage: 'return',
  });
  if (uid) returnCallbackSearch.set('uid', uid);
  if (email) returnCallbackSearch.set('email', email);
  if (webReturnOrigin) returnCallbackSearch.set('return_origin', webReturnOrigin);
  const returnCallbackParams = returnCallbackSearch.toString();

  const cancelCallbackSearch = new URLSearchParams({
    checkout_token: checkoutToken,
    plan: config.id,
    amount: String(config.amount),
    platform,
    callback_stage: 'cancel',
    status: 'cancelled',
  });
  if (uid) cancelCallbackSearch.set('uid', uid);
  if (email) cancelCallbackSearch.set('email', email);
  if (webReturnOrigin) cancelCallbackSearch.set('return_origin', webReturnOrigin);
  const cancelCallbackParams = cancelCallbackSearch.toString();

  const failureCallbackSearch = new URLSearchParams({
    checkout_token: checkoutToken,
    plan: config.id,
    amount: String(config.amount),
    platform,
    callback_stage: 'failed',
    status: 'failed',
  });
  if (uid) failureCallbackSearch.set('uid', uid);
  if (email) failureCallbackSearch.set('email', email);
  if (webReturnOrigin) failureCallbackSearch.set('return_origin', webReturnOrigin);
  const failureCallbackParams = failureCallbackSearch.toString();

  const returnCallbackUrl = `${backendOrigin}/api/payments/paytrust-callback?${returnCallbackParams}`;
  const cancelCallbackUrl = `${backendOrigin}/api/payments/paytrust-callback?${cancelCallbackParams}`;
  const failureCallbackUrl = `${backendOrigin}/api/payments/paytrust-callback?${failureCallbackParams}`;

  const destination = new URL(config.url);
  if (destination.protocol !== 'https:' || destination.hostname !== 'paytrust.wrst.app') {
    throw new Error('Invalid payment destination');
  }

  destination.searchParams.set('redirect_url', returnCallbackUrl);
  destination.searchParams.set('return_url', returnCallbackUrl);
  destination.searchParams.set('success_url', returnCallbackUrl);
  destination.searchParams.set('callback_url', returnCallbackUrl);
  destination.searchParams.set('cancel_url', cancelCallbackUrl);
  destination.searchParams.set('failure_url', failureCallbackUrl);
  destination.searchParams.set('fail_url', failureCallbackUrl);
  destination.searchParams.set('checkout_token', checkoutToken);
  destination.searchParams.set('reference', checkoutToken);
  destination.searchParams.set('client_reference_id', checkoutToken);
  destination.searchParams.set('amount', String(config.amount));
  destination.searchParams.set('plan', config.id);

  const finalUrl = destination.toString();

  if (NativeAudioBridge.isAndroidNative() && NativeAudioBridge.openExternalUrl(finalUrl)) {
    return;
  }

  if (isNativeApk) {
    const opened = window.open(finalUrl, '_system');
    if (opened) return;
  }

  window.location.href = finalUrl;
}

export const FIRDAUS_CHARITY_PAYMENT_URL = 'https://paytrust.wrst.app/pay/ASL9AOBWVA';

export function buildFirdausDonationUrl(options?: {
  baseUrl?: string;
  amountUsd?: number;
  reference?: string;
}): string {
  const candidate = (options?.baseUrl || '').trim() || FIRDAUS_CHARITY_PAYMENT_URL;
  let destination: URL;
  try {
    destination = new URL(candidate);
  } catch {
    destination = new URL(FIRDAUS_CHARITY_PAYMENT_URL);
  }
  if (destination.protocol !== 'https:') {
    destination = new URL(FIRDAUS_CHARITY_PAYMENT_URL);
  }
  if (typeof options?.amountUsd === 'number' && Number.isFinite(options.amountUsd) && options.amountUsd >= 1) {
    destination.searchParams.set('amount', options.amountUsd.toFixed(2));
  }
  if (options?.reference && options.reference.trim()) {
    destination.searchParams.set('reference', options.reference.trim().slice(0, 64));
  }
  return destination.toString();
}

export function openFirdausDonationCheckout(options?: {
  baseUrl?: string;
  amountUsd?: number;
  reference?: string;
}): string {
  const finalUrl = buildFirdausDonationUrl(options);
  if (NativeAudioBridge.isAndroidNative() && NativeAudioBridge.openExternalUrl(finalUrl)) {
    return finalUrl;
  }
  try {
    const anchor = document.createElement('a');
    anchor.href = finalUrl;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    return finalUrl;
  } catch {
    window.location.href = finalUrl;
    return finalUrl;
  }
}


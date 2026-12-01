import { apiFetch } from './api.ts';
import { restDbClient } from './restDbClient.ts';

export interface SanctuaryUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL?: string | null;
  role?: string;
  isAnonymous?: boolean;
  emailVerified?: boolean;
  isRest?: boolean;
  providerData?: Array<{ providerId: string; email?: string | null }>;
  getIdToken?: () => Promise<string | null>;
}

export type User = SanctuaryUser;

let cachedUserRef: SanctuaryUser | null = null;
let cachedUserKey = '';

function buildUserIfChanged(next: Omit<SanctuaryUser, 'providerData' | 'getIdToken'>, providerId: string, tokenKey: string): SanctuaryUser {
  const key = JSON.stringify([
    next.uid,
    next.email,
    next.displayName,
    next.photoURL,
    next.role,
    next.isAnonymous,
    next.emailVerified,
    next.isRest,
    providerId,
    tokenKey,
  ]);
  if (cachedUserRef && cachedUserKey === key) {
    return cachedUserRef;
  }
  const stableUser: SanctuaryUser = {
    ...next,
    providerData: [{ providerId, email: next.email }],
    getIdToken: async () => restDbClient.getToken(),
  };
  cachedUserRef = stableUser;
  cachedUserKey = key;
  return stableUser;
}

function readStoredUser(): SanctuaryUser | null {
  try {
    const restUser = restDbClient.getUser();
    const token = restDbClient.getToken();
    if (restUser && token) {
      return buildUserIfChanged(
        {
          uid: restUser.uid,
          email: restUser.email || null,
          displayName: restUser.displayName || 'Sanctuary Pilgrim',
          photoURL: restUser.photoURL || null,
          role: restUser.role || 'user',
          isAnonymous: restUser.uid.startsWith('guest_'),
          emailVerified: true,
          isRest: true,
        },
        'sanctuary-sql',
        token
      );
    }

    const rawLocal = localStorage.getItem('sanctuary_local_user');
    const isSessionActive = localStorage.getItem('local-session-active') === 'true';
    const isAdminSession = localStorage.getItem('sanctuary_admin_logged_in') === 'true';
    if (rawLocal && (isSessionActive || isAdminSession)) {
      const parsed = JSON.parse(rawLocal);
      if (parsed?.uid) {
        return buildUserIfChanged(
          {
            uid: parsed.uid,
            email: parsed.email || null,
            displayName: parsed.displayName || 'Spiritual Pilgrim',
            photoURL: parsed.photoURL || null,
            role: parsed.role || 'user',
            isAnonymous: Boolean(parsed.isAnonymous || String(parsed.uid).startsWith('guest_') || String(parsed.uid).startsWith('local_')),
            emailVerified: !parsed.isAnonymous,
            isRest: Boolean(parsed.isRest),
          },
          'sanctuary-local',
          token || ''
        );
      }
    }
  } catch {}
  cachedUserRef = null;
  cachedUserKey = '';
  return null;
}

class SanctuaryAuthEngine {
  get currentUser(): SanctuaryUser | null {
    return readStoredUser();
  }
}

export const auth = new SanctuaryAuthEngine();

function emitAuthState(user: SanctuaryUser | null) {
  if (!user) {
    cachedUserRef = null;
    cachedUserKey = '';
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sanctuary_auth_state_change', { detail: { user } }));
    window.dispatchEvent(new CustomEvent('rest_auth_updated'));
  }
}

export function onAuthStateChanged(
  _authObj: SanctuaryAuthEngine,
  callback: (user: SanctuaryUser | null) => void
): () => void {
  const invoke = () => {
    callback(readStoredUser());
  };

  // Emit asynchronously on next microtask so caller setup completes cleanly
  Promise.resolve().then(invoke);

  const handler = (ev: Event) => {
    const customEv = ev as CustomEvent;
    if (customEv?.detail && 'user' in customEv.detail) {
      callback(customEv.detail.user || null);
    } else {
      invoke();
    }
  };

  window.addEventListener('sanctuary_auth_state_change', handler);
  window.addEventListener('rest_auth_updated', handler);
  window.addEventListener('storage', handler);

  return () => {
    window.removeEventListener('sanctuary_auth_state_change', handler);
    window.removeEventListener('rest_auth_updated', handler);
    window.removeEventListener('storage', handler);
  };
}

export async function signOut(_authObj?: SanctuaryAuthEngine): Promise<void> {
  restDbClient.logout();
  try {
    localStorage.removeItem('sanctuary_local_user');
    localStorage.removeItem('local-session-active');
    localStorage.removeItem('sanctuary_admin_logged_in');
    localStorage.removeItem('sanctuary_admin_verified_uid');
    localStorage.removeItem('sanctuary_admin_mode');
  } catch {}
  emitAuthState(null);
}

export async function updateProfile(
  user: SanctuaryUser,
  patch: { displayName?: string | null; photoURL?: string | null }
): Promise<void> {
  const nextDisplayName = patch.displayName ?? user.displayName ?? 'Sanctuary Pilgrim';
  const nextPhotoURL = patch.photoURL ?? user.photoURL ?? '';

  try {
    const rawLocal = localStorage.getItem('sanctuary_local_user');
    if (rawLocal) {
      const parsed = JSON.parse(rawLocal);
      localStorage.setItem(
        'sanctuary_local_user',
        JSON.stringify({
          ...parsed,
          displayName: nextDisplayName,
          photoURL: nextPhotoURL,
        })
      );
    }
  } catch {}

  try {
    await restDbClient.sync({
      displayName: nextDisplayName,
      photoURL: nextPhotoURL,
    });
  } catch {}

  emitAuthState(readStoredUser());
}

export async function deleteUser(_user: SanctuaryUser): Promise<void> {
  const token = restDbClient.getToken();
  if (token) {
    const res = await apiFetch('/api/db/auth/account', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to delete account from database.');
    }
  }
  await signOut();
}

export async function signInWithEmail(email: string, pass: string): Promise<SanctuaryUser> {
  const user = await restDbClient.login(email, pass);
  const mapped: SanctuaryUser = {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL || null,
    role: user.role || 'user',
    isAnonymous: false,
    emailVerified: true,
    isRest: true,
    getIdToken: async () => restDbClient.getToken(),
  };
  localStorage.setItem('sanctuary_local_user', JSON.stringify(mapped));
  localStorage.setItem('local-session-active', 'true');
  const stable = readStoredUser() || mapped;
  emitAuthState(stable);
  return stable;
}

export async function signUpWithEmail(email: string, pass: string, displayName?: string): Promise<SanctuaryUser> {
  const name = (displayName || email.split('@')[0] || 'Sanctuary Pilgrim').trim();
  const user = await restDbClient.register(email, pass, name);
  const mapped: SanctuaryUser = {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL || null,
    role: user.role || 'user',
    isAnonymous: false,
    emailVerified: true,
    isRest: true,
    getIdToken: async () => restDbClient.getToken(),
  };
  localStorage.setItem('sanctuary_local_user', JSON.stringify(mapped));
  localStorage.setItem('local-session-active', 'true');
  const stable = readStoredUser() || mapped;
  emitAuthState(stable);
  return stable;
}

export async function signInAnon(): Promise<SanctuaryUser> {
  try {
    const res = await apiFetch('/api/db/auth/guest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'Spiritual Pilgrim' }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.token && data?.user) {
        localStorage.setItem('custom-session-token', data.token);
        localStorage.setItem('custom-user-info', JSON.stringify(data.user));
        localStorage.setItem('local-session-active', 'true');
        const guestUser: SanctuaryUser = {
          uid: data.user.uid,
          email: null,
          displayName: data.user.displayName || 'Spiritual Pilgrim',
          photoURL: data.user.photoURL || null,
          role: 'user',
          isAnonymous: true,
          isRest: true,
          getIdToken: async () => restDbClient.getToken(),
        };
        localStorage.setItem('sanctuary_local_user', JSON.stringify(guestUser));
        const stable = readStoredUser() || guestUser;
        emitAuthState(stable);
        return stable;
      }
    }
  } catch {}

  const fallbackUid = 'guest_' + Math.random().toString(36).substring(2, 11);
  const guestUser: SanctuaryUser = {
    uid: fallbackUid,
    email: null,
    displayName: 'Spiritual Pilgrim',
    photoURL: `https://api.dicebear.com/7.x/avataaars/svg?seed=${fallbackUid}`,
    role: 'user',
    isAnonymous: true,
  };
  localStorage.setItem('sanctuary_local_user', JSON.stringify(guestUser));
  localStorage.setItem('local-session-active', 'true');
  const stable = readStoredUser() || guestUser;
  emitAuthState(stable);
  return stable;
}

const DEFAULT_GOOGLE_OAUTH_CLIENT_ID =
  '202373192560-a4p0pb8l68lnobbqmmudlqkei13e4h97.apps.googleusercontent.com';

export function getGoogleClientId(): string {
  const envId = (import.meta as any).env?.VITE_GOOGLE_OAUTH_CLIENT_ID;
  return (typeof envId === 'string' && envId.trim()) ? envId.trim() : DEFAULT_GOOGLE_OAUTH_CLIENT_ID;
}

let gsiLoadPromise: Promise<void> | null = null;

export function ensureGoogleIdentityLoaded(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Sign-In is only available in browser sessions.'));
  }
  if ((window as any).google?.accounts?.oauth2 || (window as any).google?.accounts?.id) {
    return Promise.resolve();
  }
  if (gsiLoadPromise) return gsiLoadPromise;

  gsiLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector('script[src*="accounts.google.com/gsi/client"]') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => {
        gsiLoadPromise = null;
        reject(new Error('Failed to load Google Sign-In script.'));
      }, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    const timeout = setTimeout(() => {
      gsiLoadPromise = null;
      reject(new Error('Timed out loading Google Sign-In. Please check your internet connection.'));
    }, 12000);
    script.onload = () => {
      clearTimeout(timeout);
      resolve();
    };
    script.onerror = () => {
      clearTimeout(timeout);
      gsiLoadPromise = null;
      reject(new Error('Unable to reach Google Sign-In services.'));
    };
    document.head.appendChild(script);
  });

  return gsiLoadPromise;
}

function finalizeGoogleUser(user: any): SanctuaryUser {
  const mapped: SanctuaryUser = {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL || null,
    role: user.role || 'user',
    isAnonymous: false,
    emailVerified: true,
    isRest: true,
    getIdToken: async () => restDbClient.getToken(),
  };
  localStorage.setItem('sanctuary_local_user', JSON.stringify(mapped));
  localStorage.setItem('local-session-active', 'true');
  localStorage.setItem('sanctuary_auth_provider', 'google');
  const stable = readStoredUser() || mapped;
  emitAuthState(stable);
  return stable;
}

export async function signInWithGoogleIdToken(idToken: string): Promise<SanctuaryUser> {
  const user = await restDbClient.loginWithGoogle({ idToken });
  return finalizeGoogleUser(user);
}

export async function signInWithGoogle(): Promise<SanctuaryUser> {
  if (typeof window === 'undefined') {
    throw new Error('Google Sign-In requires a browser context.');
  }
  const clientId = getGoogleClientId();
  await ensureGoogleIdentityLoaded();

  const googleObj = (window as any).google;
  if (!googleObj?.accounts?.oauth2?.initTokenClient) {
    throw new Error('Google OAuth popup is unavailable in this browser. Please use Email & Password.');
  }

  const accessToken = await new Promise<string>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('Google Sign-In timed out. Please try again.'));
      }
    }, 120000);

    try {
      const tokenClient = googleObj.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: 'openid email profile',
        prompt: 'select_account',
        callback: (resp: any) => {
          if (settled) return;
          clearTimeout(timer);
          settled = true;
          if (resp?.error) {
            reject(new Error(resp.error_description || resp.error || 'Google Sign-In failed.'));
            return;
          }
          if (!resp?.access_token) {
            reject(new Error('No access token returned by Google.'));
            return;
          }
          resolve(resp.access_token);
        },
        error_callback: (err: any) => {
          if (settled) return;
          clearTimeout(timer);
          settled = true;
          if (err?.type === 'popup_closed') {
            reject(new Error('Google Sign-In popup was closed before completing.'));
          } else if (err?.type === 'popup_failed_to_open') {
            reject(new Error('Popup was blocked by your browser. Please allow popups or use Email & Password.'));
          } else {
            reject(new Error('Google Sign-In could not be completed on this origin. Please try Email & Password or contact admin.'));
          }
        },
      });
      tokenClient.requestAccessToken();
    } catch (e: any) {
      if (!settled) {
        clearTimeout(timer);
        settled = true;
        reject(new Error(e?.message || 'Unable to launch Google Sign-In.'));
      }
    }
  });

  const user = await restDbClient.loginWithGoogle({ accessToken });
  return finalizeGoogleUser(user);
}

export async function sendPasswordReset(_email: string): Promise<void> {
  throw new Error(
    'Self-service email reset is not configured for local SQL accounts. Please create a new account or contact an administrator.'
  );
}

export async function testConnection(): Promise<boolean> {
  try {
    if (typeof window !== 'undefined' && !navigator.onLine) return false;
    const res = await apiFetch('/api/health', { method: 'GET' });
    return res.ok;
  } catch {
    return false;
  }
}

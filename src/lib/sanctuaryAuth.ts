import {
  User as FirebaseUser,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  onAuthStateChanged as firebaseOnAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile as firebaseUpdateProfile,
  deleteUser as firebaseDeleteUser,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from 'firebase/firestore';
import {
  FIREBASE_CONFIG,
  firebaseAuth,
  firebaseDb,
  googleAuthProvider,
  ensurePersistentAuthSession,
  testConnection as testFirebaseConnection,
} from './firebase.ts';
import { NativeAudioBridge } from '../services/nativeAudioService.ts';
import { apiFetch } from './api.ts';
import {
  clearCrossAccountSessionKeys,
  getActiveStorageUid,
  setActiveStorageUid,
} from './userStorage.ts';

export type SanctuaryUser = FirebaseUser & {
  bio?: string;
  role?: string;
};

export type User = SanctuaryUser;

export const auth = firebaseAuth;

const BOOTSTRAP_ADMIN_EMAILS = new Set([
  'hayatbevas3@gmail.com',
  'muslimhabibi06@gmail.com',
  'ssalilukia9@gmail.com',
]);

export function normalizeEmailInput(rawEmail: string): string {
  return String(rawEmail || '')
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
    .trim()
    .replace(/^<(.+)>$/, '$1')
    .replace(/\s*@\s*/g, '@')
    .trim();
}

export function isValidEmailAddress(rawEmail: string): boolean {
  const clean = normalizeEmailInput(rawEmail);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) && !clean.includes('..');
}

export function mapFirebaseAuthError(err: any, context: 'auth' | 'reset' = 'auth'): string {
  const code = String(err?.code || '').toLowerCase();
  if (context === 'reset' && code === 'auth/user-not-found') {
    return 'No account is registered with that email address yet. Check the spelling or create a new account first.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Incorrect email or password. Double-check your details or reset your password.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Switch to Sign In instead.';
  }
  if (code === 'auth/weak-password') {
    return 'Password is too weak. Use at least 6 characters with a mix of letters and numbers.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address (for example, name@domain.com).';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Wait a moment before trying again.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network connection error. Check your internet and try again.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Email & Password sign-in needs to be enabled in Firebase Console -> Authentication -> Sign-in method.';
  }
  if (code === 'auth/user-disabled') {
    return 'This account has been disabled. Please contact support.';
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `Sign-in is not yet authorized for ${host}. Add ${host} in Firebase Console -> Authentication -> Settings -> Authorized domains (project gen-lang-client-0898633710).`;
  }
  if (code === 'auth/popup-blocked') {
    return 'Your browser blocked the Google sign-in pop-up. Please allow pop-ups for this site and tap Sign in with Google again.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google sign-in was closed before finishing. Tap the button again to continue.';
  }
  if (code === 'auth/missing-email') {
    return 'Please enter your email address first.';
  }
  if (code === 'auth/invalid-recipient-email') {
    return 'That email address could not be reached. Please check the spelling and try again.';
  }
  if (code === 'auth/quota-exceeded') {
    return 'Email sending limit reached temporarily. Please wait a few minutes and try again.';
  }
  if (code === 'auth/unauthorized-continue-uri' || code === 'auth/invalid-continue-uri' || code === 'auth/missing-continue-uri') {
    return 'Could not validate the redirect link. Please try again.';
  }
  return err?.message || 'Authentication failed. Please try again.';
}

function isFreshFirebaseAccount(fbUser: FirebaseUser | null | undefined): boolean {
  const createdMs = fbUser?.metadata?.creationTime ? new Date(fbUser.metadata.creationTime).getTime() : NaN;
  const lastSignInMs = fbUser?.metadata?.lastSignInTime ? new Date(fbUser.metadata.lastSignInTime).getTime() : NaN;
  if (!Number.isFinite(createdMs)) return false;
  const recentlyCreated = Date.now() - createdMs <= 5 * 60 * 1000;
  const firstSession = !Number.isFinite(lastSignInMs) || Math.abs(lastSignInMs - createdMs) <= 60 * 1000;
  return recentlyCreated && firstSession;
}

function queueNewUserTourIfEligible(uid?: string): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    if (localStorage.getItem(`sanctuary_tour_completed_${uid}`) === 'true') return;
    localStorage.setItem(`sanctuary_is_new_user_${uid}`, 'true');
    localStorage.setItem(`sanctuary_tour_pending_${uid}`, 'true');
    window.dispatchEvent(new CustomEvent('sanctuary_tour_ready', { detail: { uid } }));
  } catch {}
}

export function getAuthProviderKind(user: FirebaseUser | null | undefined): 'google' | 'password' {
  const providers = user?.providerData || [];
  if (providers.some((p) => p?.providerId === 'google.com')) {
    return 'google';
  }
  return 'password';
}

export function onAuthStateChanged(
  authObj: typeof firebaseAuth,
  callback: (user: SanctuaryUser | null) => void
): () => void {
  return firebaseOnAuthStateChanged(authObj, (fbUser) => {
    const prevUid = getActiveStorageUid();
    const nextUid = fbUser?.uid || '';
    if (prevUid !== nextUid) {
      // Only clear cross-account session keys when actively switching from one signed-in user to another.
      // Explicit signOut() and deleteUser() handle full session clearing on logout/deletion.
      if (prevUid && nextUid) {
        clearCrossAccountSessionKeys();
      }
      setActiveStorageUid(nextUid);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('sanctuary_account_switched', { detail: { prevUid, nextUid } }));
      }
    }
    if (!fbUser) {
      callback(null);
      return;
    }
    const emailLower = (fbUser.email || '').trim().toLowerCase();
    const enriched = fbUser as SanctuaryUser;
    if (fbUser.emailVerified && emailLower && BOOTSTRAP_ADMIN_EMAILS.has(emailLower)) {
      enriched.role = 'superadmin';
    }
    callback(enriched);
  });
}

export async function provisionUserInFirestore(fbUser: FirebaseUser): Promise<{ isNewUser: boolean }> {
  const uid = fbUser.uid;
  const userRef = doc(firebaseDb, 'users', uid);
  const privateRef = doc(firebaseDb, 'users', uid, 'private', 'info');

  const existingSnap = await getDoc(userRef);
  const displayName =
    fbUser.displayName?.trim() ||
    (fbUser.email ? fbUser.email.split('@')[0] : 'Sanctuary Pilgrim');
  const photoURL =
    fbUser.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${uid}`;

  let isNewUser = false;
  if (!existingSnap.exists()) {
    isNewUser = true;
    queueNewUserTourIfEligible(uid);
    await setDoc(userRef, {
      uid,
      displayName,
      photoURL,
      bio: '',
      status: 'active',
      hasanat: 0,
      streak: 1,
      versesRead: 0,
      duaCount: 0,
      isPremium: false,
      subscriptionTier: 'free',
      onboardingCompleted: false,
      tourCompleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastSeen: serverTimestamp(),
    });
  } else {
    await updateDoc(userRef, {
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Strictly isolate PII (email) in /users/{uid}/private/info
  await setDoc(
    privateRef,
    {
      uid,
      email: fbUser.email || '',
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  return { isNewUser };
}

async function provisionUserInFirestoreSafe(fbUser: FirebaseUser): Promise<{ isNewUser: boolean }> {
  const timeoutError = new Error('Firestore user provisioning timed out');
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      provisionUserInFirestore(fbUser),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(timeoutError), 4500);
      }),
    ]);
  } catch (err: any) {
    const code = String(err?.code || '').toLowerCase();
    const message = String(err?.message || '').toLowerCase();
    const isTransient =
      err === timeoutError ||
      code === 'unavailable' ||
      code === 'deadline-exceeded' ||
      code === 'aborted' ||
      message.includes('offline') ||
      message.includes('network') ||
      message.includes('timed out');

    if (!isTransient) {
      throw err;
    }

    // Never block an already-authenticated APK/AAB user on spotty mobile data; retry quietly once connected.
    const retryProvision = () => {
      provisionUserInFirestore(fbUser).catch(() => {});
    };
    if (typeof window !== 'undefined') {
      if (navigator.onLine) {
        setTimeout(retryProvision, 5000);
      } else {
        window.addEventListener('online', retryProvision, { once: true });
      }
    }
    const fresh = isFreshFirebaseAccount(fbUser);
    if (fresh) queueNewUserTourIfEligible(fbUser.uid);
    return { isNewUser: fresh };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName?: string
): Promise<{ user: SanctuaryUser; isNewUser: boolean }> {
  const cleanEmail = email.trim();
  const cleanName = (displayName || '').trim() || cleanEmail.split('@')[0] || 'Sanctuary Pilgrim';
  await ensurePersistentAuthSession();
  const userCred = await createUserWithEmailAndPassword(firebaseAuth, cleanEmail, password);
  queueNewUserTourIfEligible(userCred.user.uid);

  try {
    await firebaseUpdateProfile(userCred.user, {
      displayName: cleanName.slice(0, 120),
      photoURL: userCred.user.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${userCred.user.uid}`,
    });
  } catch (e) {
    console.warn('Initial profile name update notice:', e);
  }

  try {
    await sendEmailVerification(userCred.user);
  } catch (e) {
    console.warn('Verification email notice:', e);
  }

  await provisionUserInFirestoreSafe(userCred.user);
  return { user: userCred.user as SanctuaryUser, isNewUser: true };
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<{ user: SanctuaryUser; isNewUser: boolean }> {
  const cleanEmail = email.trim();
  await ensurePersistentAuthSession();
  const userCred = await signInWithEmailAndPassword(firebaseAuth, cleanEmail, password);
  const { isNewUser } = await provisionUserInFirestoreSafe(userCred.user);
  return { user: userCred.user as SanctuaryUser, isNewUser };
}

export async function resetPasswordWithEmail(email: string): Promise<void> {
  const cleanEmail = normalizeEmailInput(email);
  if (!cleanEmail) {
    const missingErr: any = new Error('Please enter your email address.');
    missingErr.code = 'auth/missing-email';
    throw missingErr;
  }
  if (!isValidEmailAddress(cleanEmail)) {
    const invalidErr: any = new Error('Please enter a valid email address.');
    invalidErr.code = 'auth/invalid-email';
    throw invalidErr;
  }

  try {
    firebaseAuth.useDeviceLanguage?.();
  } catch {}

  let continueUrl: string | null = null;
  if (typeof window !== 'undefined') {
    const origin = window.location.origin || '';
    const hostname = (window.location.hostname || '').toLowerCase();
    const isLocalOrNative =
      !origin ||
      origin.startsWith('capacitor://') ||
      origin.startsWith('file://') ||
      hostname === 'localhost' ||
      hostname === '127.0.0.1';
    if (!isLocalOrNative && (origin.startsWith('https://') || origin.startsWith('http://'))) {
      continueUrl = `${origin}/`;
    }
  }

  if (continueUrl) {
    try {
      await sendPasswordResetEmail(firebaseAuth, cleanEmail, {
        url: continueUrl,
        handleCodeInApp: false,
      });
      return;
    } catch (err: any) {
      const code = String(err?.code || '').toLowerCase();
      const nonFallbackErrors = new Set([
        'auth/missing-email',
        'auth/invalid-email',
        'auth/invalid-recipient-email',
        'auth/user-not-found',
        'auth/user-disabled',
        'auth/too-many-requests',
        'auth/network-request-failed',
        'auth/quota-exceeded',
      ]);
      if (!nonFallbackErrors.has(code)) {
        // Fallback immediately to default Firebase hosted action handler (works on any domain/device)
        await sendPasswordResetEmail(firebaseAuth, cleanEmail);
        return;
      }
      throw err;
    }
  }

  await sendPasswordResetEmail(firebaseAuth, cleanEmail);
}

export async function resendVerificationEmail(user?: FirebaseUser | null): Promise<void> {
  const activeUser = user || firebaseAuth.currentUser;
  if (!activeUser) return;
  await sendEmailVerification(activeUser);
}

export async function signInWithGoogle(): Promise<{ user: SanctuaryUser; isNewUser: boolean }> {
  // 1. Inside Android APK/AAB (Capacitor WebView): exclusively use native Google Sign-In
  // (no Chrome browser redirect, zero origin_mismatch errors)
  if (NativeAudioBridge.hasGoogleSignIn()) {
    await ensurePersistentAuthSession();
    const res = await NativeAudioBridge.signInWithGoogleNative(FIREBASE_CONFIG.oAuthClientId);
    if (res.cancelled) {
      const err: any = new Error('Google Sign-In was cancelled.');
      err.cancelled = true;
      throw err;
    }
    if (!res.success || !res.idToken) {
      const err: any = new Error(
        res.errorCode === 10
          ? 'This Android build signing certificate needs to be added in Firebase Console for Google Sign-In.'
          : (res.message || 'Android Google Sign-In failed.')
      );
      err.errorCode = res.errorCode;
      err.sha1 = res.sha1 || NativeAudioBridge.getAppSigningSha1();
      err.sha256 = res.sha256 || NativeAudioBridge.getAppSigningSha256();
      err.packageName = res.packageName || 'com.habibisanctuary.app';
      throw err;
    }

    const credential = GoogleAuthProvider.credential(res.idToken);
    const userCred = await signInWithCredential(firebaseAuth, credential);
    const freshAccount = isFreshFirebaseAccount(userCred.user);
    if (freshAccount) queueNewUserTourIfEligible(userCred.user.uid);
    const { isNewUser } = await provisionUserInFirestoreSafe(userCred.user);
    const resolvedNew = isNewUser || freshAccount;
    if (resolvedNew) queueNewUserTourIfEligible(userCred.user.uid);
    return { user: userCred.user as SanctuaryUser, isNewUser: resolvedNew };
  }

  // 2. Desktop / Web Preview fallback: Firebase signInWithPopup (never signInWithRedirect)
  await ensurePersistentAuthSession();
  const userCred = await signInWithPopup(firebaseAuth, googleAuthProvider);
  const freshAccount = isFreshFirebaseAccount(userCred.user);
  if (freshAccount) queueNewUserTourIfEligible(userCred.user.uid);
  const { isNewUser } = await provisionUserInFirestoreSafe(userCred.user);
  const resolvedNew = isNewUser || freshAccount;
  if (resolvedNew) queueNewUserTourIfEligible(userCred.user.uid);
  return { user: userCred.user as SanctuaryUser, isNewUser: resolvedNew };
}

export async function signOut(_authObj?: typeof firebaseAuth): Promise<void> {
  const prevUid = firebaseAuth.currentUser?.uid || '';
  if (NativeAudioBridge.isAndroidNative()) {
    NativeAudioBridge.clearBackgroundPushSync();
    try {
      const activeUser = firebaseAuth.currentUser;
      const deviceId = localStorage.getItem('sanctuary_android_device_id') || '';
      if (activeUser && deviceId) {
        const idToken = await activeUser.getIdToken().catch(() => null);
        if (idToken) {
          await apiFetch('/api/push/unregister-android-device', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ deviceId }),
          }).catch(() => {});
        }
      }
    } catch {}
  }
  // Disassociate any Web Push subscription on this browser from the outgoing account
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
      const sub = reg?.pushManager ? await reg.pushManager.getSubscription().catch(() => null) : null;
      if (sub?.endpoint || prevUid) {
        await apiFetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub?.endpoint, userId: prevUid }),
        }).catch(() => {});
      }
    }
  } catch {}

  if (NativeAudioBridge.hasGoogleSignIn()) {
    NativeAudioBridge.signOutGoogleNative(FIREBASE_CONFIG.oAuthClientId);
  }
  await firebaseSignOut(firebaseAuth);
  setActiveStorageUid('');
  clearCrossAccountSessionKeys();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sanctuary_account_switched', { detail: { prevUid, nextUid: '' } }));
  }
}

export async function updateProfile(
  user: FirebaseUser,
  patch: { displayName?: string | null; photoURL?: string | null; bio?: string | null }
): Promise<void> {
  const activeUser = firebaseAuth.currentUser || user;
  const authPatch: { displayName?: string; photoURL?: string } = {};
  if (typeof patch.displayName === 'string' && patch.displayName.trim()) {
    authPatch.displayName = patch.displayName.trim().slice(0, 120);
  }
  if (
    typeof patch.photoURL === 'string' &&
    patch.photoURL.startsWith('http') &&
    patch.photoURL.length <= 2000
  ) {
    authPatch.photoURL = patch.photoURL;
  }

  if (activeUser && (authPatch.displayName || authPatch.photoURL)) {
    try {
      await firebaseUpdateProfile(activeUser, authPatch);
    } catch (e) {
      console.warn('Firebase Auth updateProfile notice:', e);
    }
  }

  if (activeUser?.uid) {
    const docPatch: Record<string, any> = {
      updatedAt: serverTimestamp(),
      lastSeen: serverTimestamp(),
    };
    if (typeof patch.displayName === 'string' && patch.displayName.trim()) {
      docPatch.displayName = patch.displayName.trim().slice(0, 120);
    }
    if (typeof patch.photoURL === 'string') {
      docPatch.photoURL = patch.photoURL.slice(0, 290000);
    }
    if (typeof patch.bio === 'string') {
      docPatch.bio = patch.bio.slice(0, 600);
    }
    await updateDoc(doc(firebaseDb, 'users', activeUser.uid), docPatch);
  }
}

export async function deleteUser(user: FirebaseUser): Promise<void> {
  const activeUser = firebaseAuth.currentUser || user;
  if (!activeUser?.uid) return;
  const uid = activeUser.uid;

  // Unregister Android closed-app push & Web Push before erasing auth token
  if (NativeAudioBridge.isAndroidNative()) {
    NativeAudioBridge.clearBackgroundPushSync();
    try {
      const deviceId = localStorage.getItem('sanctuary_android_device_id') || '';
      const idToken = await activeUser.getIdToken().catch(() => null);
      if (idToken) {
        await apiFetch('/api/push/unregister-android-device', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ deviceId }),
        }).catch(() => {});
      }
    } catch {}
  }
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
      const sub = reg?.pushManager ? await reg.pushManager.getSubscription().catch(() => null) : null;
      await apiFetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: sub?.endpoint, userId: uid }),
      }).catch(() => {});
    }
  } catch {}

  try {
    await deleteDoc(doc(firebaseDb, 'users', uid, 'private', 'info'));
  } catch {}
  try {
    await deleteDoc(doc(firebaseDb, 'users', uid));
  } catch {}
  await firebaseDeleteUser(activeUser);
  if (NativeAudioBridge.hasGoogleSignIn()) {
    NativeAudioBridge.signOutGoogleNative(FIREBASE_CONFIG.oAuthClientId);
  }
  setActiveStorageUid('');
  clearCrossAccountSessionKeys();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sanctuary_account_switched', { detail: { prevUid: uid, nextUid: '' } }));
  }
}

export async function completeAuthWithSessionToken(_token: string): Promise<SanctuaryUser | null> {
  return (firebaseAuth.currentUser as SanctuaryUser) || null;
}

export async function testConnection(): Promise<boolean> {
  return testFirebaseConnection();
}

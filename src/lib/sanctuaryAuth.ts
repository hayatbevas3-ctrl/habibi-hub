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
  testConnection as testFirebaseConnection,
} from './firebase.ts';
import { NativeAudioBridge } from '../services/nativeAudioService.ts';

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

export function mapFirebaseAuthError(err: any): string {
  const code = String(err?.code || '').toLowerCase();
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
    return 'Please enter a valid email address.';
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
  return err?.message || 'Authentication failed. Please try again.';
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
    return { isNewUser: false };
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
  const userCred = await createUserWithEmailAndPassword(firebaseAuth, cleanEmail, password);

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
  const userCred = await signInWithEmailAndPassword(firebaseAuth, cleanEmail, password);
  const { isNewUser } = await provisionUserInFirestoreSafe(userCred.user);
  return { user: userCred.user as SanctuaryUser, isNewUser };
}

export async function resetPasswordWithEmail(email: string): Promise<void> {
  await sendPasswordResetEmail(firebaseAuth, email.trim());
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
      err.packageName = res.packageName || 'com.base6972dcae305936a313eddb67.app';
      throw err;
    }

    const credential = GoogleAuthProvider.credential(res.idToken);
    const userCred = await signInWithCredential(firebaseAuth, credential);
    const { isNewUser } = await provisionUserInFirestoreSafe(userCred.user);
    return { user: userCred.user as SanctuaryUser, isNewUser };
  }

  // 2. Desktop / Web Preview fallback: Firebase signInWithPopup (never signInWithRedirect)
  const userCred = await signInWithPopup(firebaseAuth, googleAuthProvider);
  const { isNewUser } = await provisionUserInFirestoreSafe(userCred.user);
  return { user: userCred.user as SanctuaryUser, isNewUser };
}

export async function signOut(_authObj?: typeof firebaseAuth): Promise<void> {
  if (NativeAudioBridge.hasGoogleSignIn()) {
    NativeAudioBridge.signOutGoogleNative(FIREBASE_CONFIG.oAuthClientId);
  }
  await firebaseSignOut(firebaseAuth);
  try {
    localStorage.removeItem('sanctuary_local_user');
    localStorage.removeItem('local-session-active');
    localStorage.removeItem('sanctuary_admin_logged_in');
    localStorage.removeItem('sanctuary_admin_verified_uid');
    localStorage.removeItem('sanctuary_admin_mode');
  } catch {}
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
  try {
    await deleteDoc(doc(firebaseDb, 'users', activeUser.uid, 'private', 'info'));
  } catch {}
  try {
    await deleteDoc(doc(firebaseDb, 'users', activeUser.uid));
  } catch {}
  await firebaseDeleteUser(activeUser);
  await signOut();
}

export async function completeAuthWithSessionToken(_token: string): Promise<SanctuaryUser | null> {
  return (firebaseAuth.currentUser as SanctuaryUser) || null;
}

export async function testConnection(): Promise<boolean> {
  return testFirebaseConnection();
}

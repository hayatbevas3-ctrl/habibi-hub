import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  setPersistence,
  GoogleAuthProvider,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const FIREBASE_CONFIG = firebaseConfig;

export const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const firebaseDb = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);
export const firebaseAuth = getAuth(firebaseApp);

export async function ensurePersistentAuthSession(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await setPersistence(firebaseAuth, indexedDBLocalPersistence);
  } catch {
    try {
      await setPersistence(firebaseAuth, browserLocalPersistence);
    } catch {}
  }
}

export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

let connectionChecked = false;

export async function testConnection(): Promise<boolean> {
  if (typeof window !== 'undefined' && !navigator.onLine) {
    return false;
  }
  try {
    await getDocFromServer(doc(firebaseDb, 'test', 'connection'));
    connectionChecked = true;
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return connectionChecked;
  }
}

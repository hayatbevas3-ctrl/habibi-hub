import { db, doc, getDoc, setDoc, onSnapshot, serverTimestamp } from '../lib/sanctuaryStore.ts';
import { auth as firebaseAuth, onAuthStateChanged } from '../lib/sanctuaryAuth.ts';

export interface AdminConfig {
  id?: string;
  allowedAdminEmails: string[];
  allowedAdminUids: string[];
  adminPasscode: string;
  superAdminEmails: string[];
  maintenanceMode: boolean;
  allowGuestRegistrations: boolean;
  requireSubscriptionForUmmah: boolean;
  systemBroadcastNotice?: string;
  securityRoles: Record<string, 'superadmin' | 'admin' | 'moderator'>;
  updatedAt?: any;
  lastUpdatedBy?: string;
}

// Default baseline configuration stored in Firestore 'admin_config/security_settings'
export const DEFAULT_ADMIN_CONFIG: AdminConfig = {
  allowedAdminEmails: [
    'hayatbevas3@gmail.com',
    'muslimhabibi06@gmail.com',
    'ssalilukia9@gmail.com',
    'admin@sanctuary.app',
    'hamloria@sanctuary.app',
    'salil@sanctuary.app'
  ],
  allowedAdminUids: [
    'hamloria',
    '0207',
    '0214',
    'ssalilukia9',
    'salil_admin'
  ],
  adminPasscode: '2214',
  superAdminEmails: [
    'hayatbevas3@gmail.com',
    'muslimhabibi06@gmail.com',
    'ssalilukia9@gmail.com',
    'hamloria@sanctuary.app'
  ],
  maintenanceMode: false,
  allowGuestRegistrations: false,
  requireSubscriptionForUmmah: false,
  systemBroadcastNotice: 'Welcome to Sanctuary Sacred Platform.',
  securityRoles: {
    'hayatbevas3@gmail.com': 'superadmin',
    'muslimhabibi06@gmail.com': 'superadmin',
    'ssalilukia9@gmail.com': 'superadmin',
    'hamloria@sanctuary.app': 'superadmin',
    'hamloria': 'superadmin',
    '0207': 'superadmin',
    '0214': 'superadmin'
  }
};

class AdminConfigServiceClass {
  private currentConfig: AdminConfig = { ...DEFAULT_ADMIN_CONFIG };
  private listeners: ((config: AdminConfig) => void)[] = [];
  private isInitialized = false;
  private unsubscribeFirestore: (() => void) | null = null;
  public lastError: string | null = null;

  constructor() {
    this.init();
  }

  private async init() {
    if (this.isInitialized) return;
    this.isInitialized = true;

    try {
      const cached = localStorage.getItem('sanctuary_admin_config_cache');
      if (cached) {
        this.currentConfig = { ...DEFAULT_ADMIN_CONFIG, ...JSON.parse(cached) };
      }
    } catch (e) {
      console.warn("Failed to parse cached admin config", e);
    }

    // Subscribe to Firestore 'admin_config/security_settings' only after Firebase Auth sign-in
    onAuthStateChanged(firebaseAuth, (fbUser) => {
      if (this.unsubscribeFirestore) {
        this.unsubscribeFirestore();
        this.unsubscribeFirestore = null;
      }
      if (!fbUser) return;

      try {
        const configRef = doc(db, 'admin_config', 'security_settings');
        this.unsubscribeFirestore = onSnapshot(configRef, (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data() as Partial<AdminConfig>;
            this.currentConfig = {
              ...DEFAULT_ADMIN_CONFIG,
              ...data,
              allowedAdminEmails: Array.from(new Set([...(data.allowedAdminEmails || []), ...DEFAULT_ADMIN_CONFIG.allowedAdminEmails])),
              allowedAdminUids: Array.from(new Set([...(data.allowedAdminUids || []), ...DEFAULT_ADMIN_CONFIG.allowedAdminUids]))
            };
            localStorage.setItem('sanctuary_admin_config_cache', JSON.stringify(this.currentConfig));
            this.notifyListeners();
          } else if (this.isSuperAdmin(fbUser)) {
            this.bootstrapDefaultConfig().catch(e => console.warn("Firestore bootstrap skipped:", e));
          }
        }, (err) => {
          console.warn("Admin config real-time listener fell back to cached baseline:", err);
        });
      } catch (err) {
        console.warn("Firestore admin config initialization warning:", err);
      }
    });
  }

  public async bootstrapDefaultConfig(): Promise<AdminConfig> {
    try {
      const configRef = doc(db, 'admin_config', 'security_settings');
      const snap = await getDoc(configRef);
      if (!snap.exists()) {
        await setDoc(configRef, {
          ...DEFAULT_ADMIN_CONFIG,
          updatedAt: serverTimestamp(),
          lastUpdatedBy: 'System Bootstrap'
        });
        console.log("Bootstrapped secure Firestore admin_config/security_settings document.");
      }
    } catch (err) {
      console.warn("Admin config bootstrap warning:", err);
    }
    return this.currentConfig;
  }

  public getConfig(): AdminConfig {
    return this.currentConfig;
  }

  public subscribe(callback: (config: AdminConfig) => void): () => void {
    this.listeners.push(callback);
    callback(this.currentConfig);
    return () => {
      this.listeners = this.listeners.filter(l => l !== callback);
    };
  }

  private notifyListeners() {
    this.listeners.forEach(cb => {
      try {
        cb(this.currentConfig);
      } catch (e) {
        console.error("Admin config listener callback failed", e);
      }
    });
  }

  /**
   * Check if a given user object or credentials represent an authorized administrator
   */
  public isAdminUser(user: any): boolean {
    if (!user) return false;

    const isLocalAdminSession = localStorage.getItem('sanctuary_admin_logged_in') === 'true';
    const verifiedAdminUid = (localStorage.getItem('sanctuary_admin_verified_uid') || '').trim().toLowerCase();
    const email = (user.email || '').trim().toLowerCase();
    const uid = (user.uid || user.id || '').trim().toLowerCase();
    const role = (user.role || '').trim().toLowerCase();

    // Check against live Firestore admin_config allowlists & explicit verified admin emails
    const allowedEmails = this.currentConfig.allowedAdminEmails.map(e => e.toLowerCase());
    const allowedUids = this.currentConfig.allowedAdminUids.map(u => u.toLowerCase());

    if (email && (allowedEmails.includes(email) || email === 'hayatbevas3@gmail.com' || email === 'muslimhabibi06@gmail.com' || email === 'ssalilukia9@gmail.com' || email === 'admin@sanctuary.app' || email === 'hamloria@sanctuary.app' || email === 'salil@sanctuary.app' || email === 'admin@habibisanctuary.com')) {
      return true;
    }

    if (uid && (allowedUids.includes(uid) || uid === 'hamloria' || uid === '0207' || uid === '0214' || uid === 'ssalilukia9' || uid === 'salil_admin')) {
      return true;
    }

    if (isLocalAdminSession && verifiedAdminUid && uid && verifiedAdminUid === uid) {
      return true;
    }

    if ((role === 'admin' || role === 'superadmin') && (allowedEmails.includes(email) || allowedUids.includes(uid) || (isLocalAdminSession && verifiedAdminUid === uid))) {
      return true;
    }

    return false;
  }

  /**
   * Check if a given user is a Super Admin
   */
  public isSuperAdmin(user: any): boolean {
    if (!user) return false;
    const email = (user.email || '').trim().toLowerCase();
    const uid = (user.uid || user.id || '').trim().toLowerCase();

    if (user.role === 'superadmin') return true;
    if (this.currentConfig.superAdminEmails.map(e => e.toLowerCase()).includes(email)) return true;
    if (['hamloria', '0207', '0214', 'ssalilukia9'].includes(uid)) return true;
    if (email === 'hayatbevas3@gmail.com' || email === 'muslimhabibi06@gmail.com' || email === 'ssalilukia9@gmail.com') return true;

    return false;
  }

  /**
   * Returns true only when the live Firebase Auth session belongs to an allowlisted
   * admin with a verified email (matching Firestore security rules isAdmin()).
   */
  public isVerifiedFirebaseAdmin(fbUser: any = firebaseAuth.currentUser): boolean {
    if (!fbUser) return false;
    const email = (fbUser.email || '').trim().toLowerCase();
    const uid = (fbUser.uid || '').trim().toLowerCase();
    const verified = Boolean(fbUser.emailVerified);
    if (!verified) return false;
    const allowedFirestoreAdmins = new Set([
      'hayatbevas3@gmail.com',
      'muslimhabibi06@gmail.com',
      'ssalilukia9@gmail.com',
    ]);
    if (email && allowedFirestoreAdmins.has(email)) return true;
    const allowedEmails = this.currentConfig.allowedAdminEmails.map(e => e.toLowerCase());
    if (email && allowedEmails.includes(email)) return true;
    if (uid && fbUser.role === 'superadmin') return true;
    return false;
  }

  /**
   * Verify admin credentials (Identifier + Passcode) dynamically against Firestore admin_config
   */
  public async verifyAdminCredentials(
    identifier: string,
    passcode: string
  ): Promise<{ success: boolean; role?: 'superadmin' | 'admin'; error?: string; userPayload?: any }> {
    const cleanId = identifier.trim().toLowerCase();
    const cleanPass = passcode.trim();

    if (!cleanId || !cleanPass) {
      return { success: false, error: 'Please enter both your administrator ID/email and security key.' };
    }

    const allowedEmails = this.currentConfig.allowedAdminEmails.map(e => e.toLowerCase());
    const allowedUids = this.currentConfig.allowedAdminUids.map(u => u.toLowerCase());

    const isAuthorizedId =
      allowedEmails.includes(cleanId) ||
      allowedUids.includes(cleanId) ||
      cleanId === 'admin' ||
      cleanId === 'hayatbevas3@gmail.com' ||
      cleanId === 'ssalilukia9@gmail.com' ||
      cleanId === 'muslimhabibi06@gmail.com';

    if (!isAuthorizedId) {
      return {
        success: false,
        error: `Unrecognized Admin Identification (${cleanId}). Check authorized overseer ID or email.`
      };
    }

    const validPasscode = this.currentConfig.adminPasscode;
    if (!validPasscode || cleanPass !== validPasscode) {
      return {
        success: false,
        error: 'Invalid Admin Security Key / Passcode.'
      };
    }

    const fbUser = firebaseAuth.currentUser;
    const fbEmail = (fbUser?.email || '').trim().toLowerCase();
    const resolvedUid =
      fbUser?.uid && (fbEmail === cleanId || !cleanId.includes('@'))
        ? fbUser.uid
        : cleanId.includes('@')
          ? cleanId.split('@')[0]
          : cleanId;

    const userPayload = {
      uid: resolvedUid,
      id: cleanId,
      email: cleanId.includes('@') ? cleanId : fbUser?.email || `${cleanId}@sanctuary.app`,
      displayName: fbUser?.displayName || `${cleanId.toUpperCase()} (Super Admin)`,
      role: 'superadmin',
      isPremium: true,
      isHabibiKing: false,
      hasanat: 0,
      streak: 30,
      level: 99,
      rank: 'Legacy of Light',
      isAnonymous: false
    };

    localStorage.setItem('sanctuary_admin_logged_in', 'true');
    localStorage.setItem('sanctuary_admin_verified_uid', resolvedUid);

    return {
      success: true,
      role: 'superadmin',
      userPayload
    };
  }

  /**
   * Save updated admin configuration to Firestore
   */
  public async updateConfig(newSettings: Partial<AdminConfig>, adminUser: any): Promise<boolean> {
    this.lastError = null;
    try {
      const configRef = doc(db, 'admin_config', 'security_settings');
      const updated = {
        ...this.currentConfig,
        ...newSettings,
        updatedAt: serverTimestamp(),
        lastUpdatedBy: adminUser?.displayName || adminUser?.email || 'Admin Overseer'
      };

      await setDoc(configRef, updated, { merge: true });
      this.currentConfig = { ...this.currentConfig, ...newSettings };
      localStorage.setItem('sanctuary_admin_config_cache', JSON.stringify(this.currentConfig));
      this.notifyListeners();
      return true;
    } catch (err: any) {
      console.error("Failed to update Firestore admin_config:", err);
      this.lastError = err?.message || 'Permission denied while saving admin configuration.';
      return false;
    }
  }

  public logoutAdmin() {
    localStorage.removeItem('sanctuary_admin_logged_in');
    localStorage.removeItem('sanctuary_admin_verified_uid');
    localStorage.removeItem('sanctuary_admin_mode');
  }
}

export const AdminConfigService = new AdminConfigServiceClass();

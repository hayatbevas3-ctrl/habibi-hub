/**
 * Phase 0 Adversarial Security Rules Test Suite ("Dirty Dozen" Payloads)
 * Intended for verification against the Firebase Firestore Rules Emulator
 * (@firebase/rules-unit-testing) when testing locally with the emulator suite.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collectionPath: string;
  docId: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, any>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_ADVERSARIAL_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Community Post Create',
    collectionPath: 'posts',
    docId: 'spoof_post_1',
    operation: 'create',
    auth: { uid: 'attacker_uid', email: 'attacker@gmail.com', email_verified: true },
    payload: {
      userId: 'victim_uid',
      user: 'Victim User',
      content: 'Forged reflection',
      category: 'General',
      privacy: 'public',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Self-Assigned Superadmin Role Escalation on Profile',
    collectionPath: 'users',
    docId: 'attacker_uid',
    operation: 'create',
    auth: { uid: 'attacker_uid', email: 'attacker@gmail.com', email_verified: true },
    payload: {
      uid: 'attacker_uid',
      displayName: 'Attacker',
      role: 'superadmin',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Email Spoofing Attack (Admin Email with email_verified = false)',
    collectionPath: 'announcements',
    docId: 'spoof_announcement_1',
    operation: 'create',
    auth: { uid: 'attacker_uid', email: 'muslimhabibi06@gmail.com', email_verified: false },
    payload: {
      title: 'Fake Broadcast',
      message: 'Click malicious link',
      type: 'admin',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'PII Leak Attempt Reading Another User Private Info',
    collectionPath: 'users/victim_uid/private',
    docId: 'info',
    operation: 'get',
    auth: { uid: 'attacker_uid', email: 'attacker@gmail.com', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow / Ghost Field Injection on Profile Update',
    collectionPath: 'users',
    docId: 'attacker_uid',
    operation: 'update',
    auth: { uid: 'attacker_uid', email: 'attacker@gmail.com', email_verified: true },
    payload: {
      displayName: 'Attacker',
      ghostPrivilegeFlag: true,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Path Variable ID Poisoning (>128 chars or invalid chars)',
    collectionPath: 'posts',
    docId: 'bad$id!_'.repeat(30),
    operation: 'create',
    auth: { uid: 'attacker_uid', email: 'attacker@gmail.com', email_verified: true },
    payload: {
      userId: 'attacker_uid',
      user: 'Attacker',
      content: 'ID poisoning test',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Private Chat Room Subcollection Eavesdropping (Master Gate)',
    collectionPath: 'rooms/dm_alice_bob/messages',
    docId: 'eavesdrop_msg_1',
    operation: 'create',
    auth: { uid: 'attacker_uid', email: 'attacker@gmail.com', email_verified: true },
    payload: {
      senderId: 'attacker_uid',
      senderName: 'Attacker',
      text: 'Injected private DM message',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Unbounded List Scraping on Notifications Collection',
    collectionPath: 'notifications',
    docId: '',
    operation: 'list',
    auth: { uid: 'attacker_uid', email: 'attacker@gmail.com', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Denial-of-Wallet String Bloat Attack on Post Content',
    collectionPath: 'posts',
    docId: 'bloat_post_1',
    operation: 'create',
    auth: { uid: 'attacker_uid', email: 'attacker@gmail.com', email_verified: true },
    payload: {
      userId: 'attacker_uid',
      user: 'Attacker',
      content: 'A'.repeat(25000),
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Value Poisoning with Wrong Field Type on Post Engagement Update',
    collectionPath: 'posts',
    docId: 'victim_post_1',
    operation: 'update',
    auth: { uid: 'attacker_uid', email: 'attacker@gmail.com', email_verified: true },
    payload: {
      supportCount: 'corrupted_string_type',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Friend Request State Forgery (Sender Self-Accepting)',
    collectionPath: 'friend_requests',
    docId: 'fr_1',
    operation: 'update',
    auth: { uid: 'attacker_uid', email: 'attacker@gmail.com', email_verified: true },
    payload: {
      status: 'accepted',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Default-Deny Catch-All Protection on Undeclared Collection',
    collectionPath: 'undeclared_shadow_collection',
    docId: 'doc_1',
    operation: 'create',
    auth: { uid: 'attacker_uid', email: 'attacker@gmail.com', email_verified: true },
    payload: { data: 'unauthorized' },
    expectedResult: 'PERMISSION_DENIED',
  },
];

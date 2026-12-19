export type AdminTabId =
  | 'analytics'
  | 'users'
  | 'paytrust_payments'
  | 'database'
  | 'khatam_videos'
  | 'haramain_videos'
  | 'market_moderation'
  | 'market_and_wisdom'
  | 'post_reports'
  | 'islamic_wisdom'
  | 'firdaus_charity'
  | 'broadcast'
  | 'audit'
  | 'security';

export interface SanctuaryUser {
  uid: string;
  id?: string;
  displayName?: string;
  name?: string;
  email?: string;
  photoURL?: string;
  hasanat?: number;
  streak?: number;
  versesRead?: number;
  duaCount?: number;
  rank?: string;
  level?: number;
  role?: 'admin' | 'user' | 'moderator' | 'superadmin' | string;
  status?: 'active' | 'suspended' | 'banned' | string;
  isBanned?: boolean;
  banReason?: string;
  bannedAt?: any;
  bannedBy?: string;
  suspendedUntil?: string;
  isPremium?: boolean;
  isHabibiKing?: boolean;
  subscriptionTier?: string;
  premiumExpiresAt?: string;
  lastActive?: any;
  createdAt?: any;
  updatedAt?: any;
  location?: string;
  adminNotes?: string;
  directAlert?: string;
}

export interface BanActionPayload {
  user: SanctuaryUser;
  action: 'ban' | 'suspend' | 'unban';
  reason: string;
  durationDays?: number;
  directMessage?: string;
  autoFlagContent?: boolean;
}

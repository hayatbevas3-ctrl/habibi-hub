const GUEST_UID = 'guest';

let activeSessionUid = '';

export function setActiveStorageUid(uid: string | null | undefined): void {
  activeSessionUid = typeof uid === 'string' ? uid.trim() : '';
}

export function getActiveStorageUid(): string {
  return activeSessionUid;
}

export function resolveStorageUid(userOrUid?: string | { uid?: string | null } | null): string {
  if (typeof userOrUid === 'string') {
    const clean = userOrUid.trim();
    if (clean) return clean;
  } else if (userOrUid && typeof userOrUid === 'object' && typeof userOrUid.uid === 'string') {
    const clean = userOrUid.uid.trim();
    if (clean) return clean;
  }
  return activeSessionUid;
}

export function userScopedKey(
  baseKey: string,
  userOrUid?: string | { uid?: string | null } | null
): string {
  const uid = resolveStorageUid(userOrUid);
  return `${baseKey}__uid_${uid || GUEST_UID}`;
}

export function getUserScopedItem(
  baseKey: string,
  userOrUid?: string | { uid?: string | null } | null
): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(userScopedKey(baseKey, userOrUid));
  } catch {
    return null;
  }
}

export function setUserScopedItem(
  baseKey: string,
  value: string,
  userOrUid?: string | { uid?: string | null } | null
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(userScopedKey(baseKey, userOrUid), value);
  } catch {
    // ignore storage quota errors
  }
}

export function removeUserScopedItem(
  baseKey: string,
  userOrUid?: string | { uid?: string | null } | null
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(userScopedKey(baseKey, userOrUid));
  } catch {
    // ignore storage errors
  }
}

export function getUserScopedJson<T>(
  baseKey: string,
  fallback: T,
  userOrUid?: string | { uid?: string | null } | null
): T {
  const raw = getUserScopedItem(baseKey, userOrUid);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function setUserScopedJson(
  baseKey: string,
  value: unknown,
  userOrUid?: string | { uid?: string | null } | null
): void {
  try {
    setUserScopedItem(baseKey, JSON.stringify(value), userOrUid);
  } catch {
    // ignore storage quota errors
  }
}

const SHARED_SESSION_KEYS_TO_CLEAR = [
  'sanctuary_confirmed_payment_sync',
  'sanctuary_pending_checkout',
  'sanctuary_processed_payment_refs',
  'sanctuary_is_premium',
  'sanctuary_premium_uid',
  'sanctuary_premium_tier',
  'sanctuary_premium_expires_at',
  'sanctuary_premium_started_at',
  'sanctuary_premium_activated_at',
  'sanctuary_paid_amount',
  'sanctuary_subscription_expired',
  'sanctuary_trial_start_timestamp',
  'sanctuary_promo_redeemed',
  'sanctuary_redeemed_gate_passes',
  'sanctuary_payment_transactions',
  'sanctuary_coins',
  'sanctuary_hasanat',
  'sanctuary_unlocked_shop_items',
  'sanctuary_equipped_title',
  'sanctuary_coin_shop_ledger',
  'sanctuary_coin_shop_daily_claim',
  'sanctuary_2x_boost_expires_at',
  'app_notifications',
  'sanctuary_follow_summary',
  'sanctuary_premium_status',
  'sanctuary_notified_khatam_videos',
  'sanctuary_khatam_baseline_ready',
  'sanctuary_local_user',
  'local-session-active',
  'saved-auth-email',
  'auth_token',
  'guest_user_id',
  'sanctuary_admin_logged_in',
  'sanctuary_admin_verified_uid',
  'sanctuary_admin_mode',
  'sanctuary_admin_auth_time',
  'sanctuary_redirect_processed',
  'last_daily_hadith_notification',
  'last_system_update_notification',
  'last_jummah_reminder_date',
  'sanctuary_followed_creators',
  'sanctuary_seen_stories',
  'sanctuary_khatam_completed_juz',
  'sanctuary_khatam_target_days',
  'sanctuary_khatam_watched_videos',
  'sanctuary_khatam_video_reactions',
  'sanctuary_khatam_liked_videos',
  'aliyah_memorise_last_page',
  'sanctuary_fav_baby_names',
  'sanctuary_learned_names',
  'sanctuary_read_teachings',
  'sanctuary_liked_teachings',
  'sanctuary_hope_bookmarks',
  'sanctuary_qadha_state',
  'sanctuary_shawwal_six_days',
  'sanctuary_read_later_queue',
  'sanctuary_custom_supplications',
  'sanctuary_haramain_watched_videos',
  'sanctuary_creator_duas_sent',
  'sanctuary_sent_feedback',
  'last-read-quran',
  'tasbih-count',
  'guest-adhkar-progress',
  'ramadan_30day_fast_status',
  'ramadan_completed_juz',
  'ramadan_tasbih_count',
  'ramadan-current-day',
  'ramadan_khatam_speed',
  'ramadan_taraweeh_target',
  'ramadan_family_members',
  'ramadan_fitr_rate',
  'ramadan_zakat_fitr_paid',
  'ramadan_continuous_reminders',
  'ramadan_reminder_interval',
  'ramadan_chime_sound',
  'ramadan_alarms_enabled',
  'ramadan_suhoor_alert',
  'ramadan_iftar_dua_alert',
  'ramadan_taraweeh_alert',
  'ramadan_selfcare_alert',
  'force-ramadan-mode',
  'sanctuary_ramadan_exited_year',
  'sanctuary_user_exited_ramadan',
  'bookmarked-hadiths',
  'white-days-intentions',
  'sanctuary_madinah_visited_sites',
  'tasbih-target',
  'tasbih-selected-dhikr',
  'sanctuary_system_activity_logs',
  'firdaus_charity_donations_v1',
  'aliyah_response_length_v2',
  'aliyah_web_search',
  'last-hadith-streak-update',
  'sanctuary_credited_play_coins',
  'sanctuary_pending_play_purchases',
];

const SHARED_SESSION_PREFIXES_TO_CLEAR = [
  'sanctuary_sub_notice_',
  'sanctuary_athan_fired_',
  'sanctuary_next_15_',
  'sanctuary_ramadan_log_day_',
  'ramadan_prayer_pages_day_',
  'ramadan_laylatul_checks_day_',
  'ramadan_hydration_day_',
  'ramadan_dates_day_',
  'ramadan_taraweeh_rakats_day_',
  'ramadan_witr_day_',
  'daily_vigor_prayers_',
  'daily_vigor_hadith_',
  'daily_vigor_quran_',
  'daily_vigor_dhikr_',
  'viewed-hadith-',
  'sanctuary_ai_meta_',
];

/**
 * Clears unscoped/legacy global session keys whenever the user logs out or switches
 * to a different account UID so no account can inherit balances, passes, or progress.
 */
export function clearCrossAccountSessionKeys(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    for (const key of SHARED_SESSION_KEYS_TO_CLEAR) {
      localStorage.removeItem(key);
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (k.includes('__uid_')) continue;
      if (SHARED_SESSION_PREFIXES_TO_CLEAR.some((prefix) => k.startsWith(prefix))) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem('sanctuary_viewed_khatam_videos');
      sessionStorage.removeItem('sanctuary_viewed_posts');
      sessionStorage.removeItem('sanctuary_viewed_haramain_videos');
      sessionStorage.removeItem('sanctuary_viewed_wisdom');
      sessionStorage.removeItem('sanctuary_viewed_story_keys');
      sessionStorage.removeItem('sanctuary_viewed_listings');
    } catch {}
  }
}

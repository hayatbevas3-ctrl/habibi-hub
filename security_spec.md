# Sanctuary Security Specification (Phase 0 — Payload-First TDD)

## 1. Data Invariants & Master Sources of Truth
1. **Identity & PII Isolation**:
   - Firebase Auth (`request.auth.uid`) with verified Google email (`request.auth.token.email_verified == true`) is the sole identity authority.
   - Public user profiles live in `/users/{userId}` and MUST NEVER store PII (`email`, `phone`, `address`).
   - Private PII (`email`) is strictly isolated in `/users/{userId}/private/{docId}` readable/writable ONLY by `isOwner(userId)` or `isAdmin()`.
   - Self-assignment of `role` (`admin`, `superadmin`, `moderator`) or admin flags is forbidden on `/users/{userId}` creates and updates.
2. **User Subcollections (`/users/{userId}/ayahBookmarks`, `adhkarProgress`, `downloadedSurahs`, `gratitude_entries`)**:
   - Strictly owned by `userId`. No other non-admin user may read, list, create, update, or delete another user's private bookmarks, adhkar counts, offline surahs, or gratitude journal.
3. **Private Chat Rooms & Messages (`/rooms/{roomId}` and `/rooms/{roomId}/messages/{messageId}`)**:
   - Public/community rooms are readable by signed-in users; private rooms (`type == 'private'`) are readable/writable ONLY if `request.auth.uid in participants`.
   - Subcollection messages MUST validate the parent `/rooms/{roomId}` document via `get()` (Master Gate) so removed participants lose sub-resource access synchronously.
4. **AI Conversations (`/ai_conversations/{convId}` and `/messages/{messageId}`)**:
   - Strictly owner-scoped via `userId == request.auth.uid`; subcollection messages verify parent `userId == request.auth.uid` via `get()`.
5. **Social Graph & Notifications (`friend_requests`, `follows`, `user_follows`, `notifications`)**:
   - `friend_requests`: List/Get restricted to `fromId == uid || toId == uid || isAdmin()`. Create requires `fromId == uid && status == 'pending'`. Updates allowed only to recipient (`toId == uid`) or admin changing `status`.
   - `notifications`: List/Get strictly restricted to `recipientId == uid || userId == uid || isAdmin()`. Create requires `senderId == uid || isAdmin()`.
   - `follows` / `user_follows`: Create/Delete requires `followerId == uid || isAdmin()`.
6. **Marketplace (`listings`, `seller_profiles`, `marketplace_orders`)**:
   - `listings`: Publicly readable by signed-in users; create requires `sellerId == uid`; edits/deletes restricted to owner (`sellerId == uid`) or `isAdmin()`, except authenticated users may increment `views`, decrement `stockCount` on order, append `reviews`, or submit moderation flag (`isFlagged`).
   - `marketplace_orders`: Read restricted to `buyerId == uid || uid in sellerIds || isAdmin()`. Create requires `buyerId == uid`.
7. **Community Content (`posts`, `stories`, `stories/{id}/comments`, curated media comments)**:
   - Create requires verified user and `userId == uid` (or `authorId == uid`).
   - Edits by non-owners restricted exclusively to safe engagement counters (`supportCount`, `reconsiderCount`, `likes`, `views`, `viewsCount`, `likedBy`, `replies`, `commentsCount`, `isFlagged`, `approved`, `reportedCount`).
8. **Admin-Only Collections (`admins`, `admin_config`, `announcements`, `deleted_*_videos`, `post_reports`, `activity_logs`, `creator_messages`)**:
   - Non-admins cannot escalate `/admins/{uid}`, mutate `/admin_config/*`, publish `/announcements/*`, or read/delete other users' `/post_reports/*` or `/creator_messages/*`.
   - `isAdmin()` enforces BOTH `request.auth.token.email_verified == true` AND membership in `/admins/$(request.auth.uid)` or verified allowlisted admin emails.

---

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Target | Adversarial Payload / Operation | Expected Result |
|---|---------------|----------------------------------|-----------------|
| 1 | **Identity Spoofing (`/posts`)** | Signed-in user `attacker_uid` creates post with `{ userId: 'victim_uid', user: 'Victim', content: 'spoofed' }` | `PERMISSION_DENIED` |
| 2 | **Role Escalation (`/users/{attackerUid}`)** | Attacker creates or updates their `/users/{attackerUid}` with `{ uid: 'attacker_uid', displayName: 'Evil', role: 'superadmin' }` | `PERMISSION_DENIED` |
| 3 | **Unverified Email Spoofing (`/admins` check)** | Attacker authenticates with `{ email: 'muslimhabibi06@gmail.com', email_verified: false }` and attempts to write `/announcements/evil` | `PERMISSION_DENIED` |
| 4 | **PII Theft (`/users/{victimUid}/private/info`)** | Non-owner authenticated user `attacker_uid` executes `getDoc` on `/users/victim_uid/private/info` | `PERMISSION_DENIED` |
| 5 | **Shadow / Ghost Field Injection (`/users/{uid}`)** | Authenticated owner writes `{ uid, displayName: 'Ali', isVerifiedOverride: true, adminBypass: '1' }` | `PERMISSION_DENIED` |
| 6 | **ID Poisoning / Path Traversal (`isValidId`)** | Attacker writes document at `/posts/${'A'.repeat(300)}` or `/posts/bad$id!with*chars` | `PERMISSION_DENIED` |
| 7 | **Private Chat Eavesdropping (`/rooms/{privId}/messages`)** | Non-participant `attacker_uid` tries to read/write `/rooms/dm_alice_bob/messages/msg1` | `PERMISSION_DENIED` |
| 8 | **Query Scraping (`allow list` on `/notifications`)** | Attacker runs unbounded `getDocs(collection(db, 'notifications'))` without `where('recipientId', '==', attackerUid)` | `PERMISSION_DENIED` |
| 9 | **Denial-of-Wallet String Bloat (`/posts`)** | Attacker creates post with `content: 'x'.repeat(20000)` exceeding schema `maxLength` | `PERMISSION_DENIED` |
| 10 | **Value Poisoning on Whitelisted Update (`/posts/{id}`)** | Non-owner updates post changing `content: 'hacked'` or sets `supportCount: 'not_a_number'` | `PERMISSION_DENIED` |
| 11 | **Friend Request State Forgery (`/friend_requests/{id}`)** | Sender (`fromId == attacker`) tries to self-accept their own request (`status: 'accepted'`) | `PERMISSION_DENIED` |
| 12 | **Default Catch-All Protection (`/arbitrary_rogue_col/{id}`)** | Signed-in user attempts read/write on undeclared collection `/shadow_ledger/item1` | `PERMISSION_DENIED` |

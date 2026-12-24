# Vesper Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Default Deny**: Any unmatched path defaults to `allow read, write: if false;`.
2. **Owner Sovereignty & Verified Identity**: Only an authenticated user with `request.auth.token.email_verified == true` may create or update documents inside their own `/users/{userId}` namespace where `request.auth.uid == userId`.
3. **PII Isolation**: User email is stored strictly in `/users/{userId}/private/account`, separated from `/users/{userId}`, with zero `list` access on either collection.
4. **Master Gate**: Subcollections (`private`, `library`, `playlists`, `tracks`) require the parent `/users/{userId}` document to exist with `data.uid == request.auth.uid`.
5. **Temporal Integrity & Immutability**: `createdAt` must equal `request.time` on `create` and remain immutable on `update`; `updatedAt` must equal `request.time` on `update`; `uid`/`ownerId`/`playlistId`/`trackId` remain immutable after creation.
6. **Strict Bounds & Anti-Shadow Keys**: Every string enforces `.size()` limits verbatim from `firebase-blueprint.json`, every array enforces `.size()` caps and first-element type validation, and every document checks `.keys().hasAll(...) && .keys().hasOnly(...)` + update `affectedKeys().hasOnly(...)`.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated read/write**: Signed-out request reading `/users/alice/library/state` -> DENIED.
2. **Unverified email write**: Signed-in user with `email_verified: false` creating `/users/alice` -> DENIED.
3. **Cross-user profile get**: Authenticated `bob` reading `/users/alice` -> DENIED.
4. **User enumeration list**: Authenticated `alice` running collection list on `/users` -> DENIED (`list` forbidden).
5. **PII cross-read**: Authenticated `bob` reading `/users/alice/private/account` -> DENIED.
6. **Identity spoofing**: `alice` creating `/users/alice/playlists/pl-1` with `ownerId: "bob"` -> DENIED.
7. **Shadow ghost field**: `alice` creating `/users/alice/playlists/pl-1` with extra field `isAdmin: true` -> DENIED.
8. **Missing parent Master Gate**: `alice` creating `/users/alice/playlists/pl-1` before `/users/alice` exists -> DENIED.
9. **Path ID poisoning**: `alice` creating `/users/alice/tracks/bad$id/../../../etc` or 200-char ID -> DENIED (`isValidId` fails).
10. **Denial-of-Wallet oversized payload**: `alice` setting `playlist.name` to 5000 chars or `trackIds` with 1001 entries -> DENIED.
11. **Backdated/forged timestamp**: `alice` creating `/users/alice/tracks/t1` with `createdAt: Timestamp(2020-01-01)` instead of `request.time` -> DENIED.
12. **Immortal field tamper on update**: `alice` updating `/users/alice/playlists/pl-1` to mutate `createdAt` or `ownerId` -> DENIED.

## 3. Mini Community Public Playlists (`/publicPlaylists/{publicId}`)
1. **Zero PII**: Public playlist docs store only display name, optional username, avatar URL, artwork, genre, track count, and metadata — never `email`.
2. **Scoped Public Read**: `get` and `list` only expose documents where `isPublic == true` (owners may also `get` their own document).
3. **Owner-Only Verified Writes**: Only an authenticated user with `email_verified == true` may create/update/delete their own `/publicPlaylists/{publicId}` and `/tracks/{trackId}` subcollection documents (`ownerId == request.auth.uid`, immutable after create).
4. **Strict Bounds & URL Safety**: `trackCount` is capped at `100`, `coverUrls` at `4` HTTPS URLs, `artworkImageUrl` is empty or `https://`, and `streamUrl` rejects `blob:`/`data:`/`javascript:`.
5. **Adversarial Checks**:
   - `bob` updating or deleting `alice`'s `/publicPlaylists/pub_alice_1` -> DENIED.
   - `alice` setting `isPublic: false` on a `list` query to bypass filter -> DENIED (`resource.data.isPublic == true`).
   - `alice` adding an extra field `featured: true` or `email: "a@b.com"` -> DENIED (`hasOnly`).
   - `alice` publishing `trackCount: 500` or `artworkImageUrl: "javascript:alert(1)"` -> DENIED.


# Security Specification — The World Archives

## 1. Data Invariants
1. **Verified Multi-Account Isolation**: Only authenticated users with a verified email (`email_verified == true`) may access their own records, and every account is strictly isolated by `request.auth.uid`.
2. **Owner Binding**: Every record in `userSettings`, `characters`, `lore`, `storylines`, `conversations`, and `conversations/{cid}/messages` must carry `ownerId == request.auth.uid`, which is immutable after creation.
3. **Subcollection Master Gate**: Messages under `/conversations/{conversationId}/messages/{messageId}` require the parent conversation document to exist and belong to `request.auth.uid`.
4. **Temporal & Structural Integrity**: `createdAt` must equal `request.time` on creation and remain immutable; `updatedAt` must equal `request.time` on update. Every string has an explicit `.size()` bound and every list has a bounded `.size()` and first-element type check.
5. **Canon & Secret Isolation**: Non-canon conversations never mutate `lore` or `storylines` directly on the backend, and API keys are never persisted in Firestore or returned to the browser.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read on `/characters/char_1` -> `PERMISSION_DENIED`
2. Authenticated non-owner (`other@example.com`, `email_verified: true`) list on `/characters` -> `PERMISSION_DENIED`
3. Email spoofing (`bubblebunxvx@gmail.com`, `email_verified: false`) read on `/lore/lore_1` -> `PERMISSION_DENIED`
4. Identity spoofing on create (`/characters/char_1` with `ownerId: "victim_uid"`) -> `PERMISSION_DENIED`
5. Shadow ghost field on create (`/lore/lore_1` with `isAdmin: true`) -> `PERMISSION_DENIED`
6. Shadow ghost field on update (`/characters/char_1` adding `secretOverride: "x"`) -> `PERMISSION_DENIED`
7. Immutable `ownerId` mutation on update (`/storylines/s1` changing `ownerId`) -> `PERMISSION_DENIED`
8. Spoofed timestamp on create (`/characters/char_1` with client `createdAt` instead of `request.time`) -> `PERMISSION_DENIED`
9. Oversized path ID poisoning (`/characters/${"a".repeat(200)}`) -> `PERMISSION_DENIED`
10. Unbounded array poisoning (`/lore/lore_1` with `tags` of 50 items) -> `PERMISSION_DENIED`
11. Orphaned message creation (`/conversations/nonexistent/messages/m1`) -> `PERMISSION_DENIED`
12. Value type poisoning (`/userSettings/uid` setting `creativity: "high"` instead of number) -> `PERMISSION_DENIED`

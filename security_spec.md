# Firestore Security Specification

## 1. Data Invariants
1. Public link visitors (without signing in or entering a phone number) have read-only single-document `get` access ONLY to non-PII mission workspace documents (`/workspace/tasks`, `/workspace/socioEconomic`, `/workspace/nq57`, `/workspace/partyDevelopment`, `/workspace/publicInvestment`, `/workspace/drive`, `/workspace/partyDrive`) and `/taskFiles/{fileId}` (with `isValidId(fileId)`). Zero PII or RBAC data is stored in these documents.
2. No unauthenticated or unverified-email user can read or write `/users`, `/accountInvites`, `/workspace/roster`, `/workspace/viewerConfig`, or `/workspace/editorConfig`.
3. Only the bootstrapped owner (`hoanganhtuan.xc10@gmail.com` with `email_verified == true`) or an active user in `/users/{uid}` with `role == 'admin'` and `active == true` can perform admin operations (`write` to `/accountInvites/*`, `/workspace/roster`, `/workspace/drive`, `/workspace/partyDrive`, `/workspace/viewerConfig`, `/workspace/editorConfig`, `/phoneAccess/*`, or promote/demote/lock `/users/*`).
4. Only verified Gmail users with active `role in ['admin', 'editor']` in `/users/{uid}` (or bootstrapped owner, or authorized phone-editor capability batches) can create or update `/workspace/tasks`, `/workspace/socioEconomic`, `/workspace/nq57`, `/workspace/partyDevelopment`, `/workspace/publicInvestment`, `/taskFiles/{fileId}`, or `/taskFiles/{fileId}/chunks/{chunkId}`.
5. A non-admin user can ONLY create their own `/users/{uid}` profile when a matching active `/accountInvites/{inviteId}` exists for their verified `request.auth.token.email`, and the created `role` MUST match the invite's `role`.
6. Non-admin users can never escalate `role`, toggle `active`, mutate `uid`/`email`/`createdAt`, or read `/workspace/roster` or other users' `/users/{otherUid}` / `/accountInvites/{otherId}`.
7. Every document write enforces `request.time` for `createdAt` / `updatedAt`, strict `hasAll` / `hasOnly` key allowlists, string `.size()` bounds (each chunk <= 800 KB base64 so files of arbitrary size fit cleanly inside Firestore's 1 MiB/doc rule), and `^[a-zA-Z0-9_\-]+$` ID regex checks.
8. Large files stored in `/taskFiles/{fileId}/chunks/{chunkId}` enforce parent existence and creator integrity via `existsAfter` / `getAfter` on `/taskFiles/{fileId}` and remain immutable once written.
9. Zero `allow list` rules are exposed across the entire database to prevent scraping or O(n) rule evaluations.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated write on `/workspace/tasks`, `/workspace/socioEconomic`, `/workspace/nq57`, `/workspace/partyDevelopment`, `/workspace/publicInvestment`, `/taskFiles/{fileId}`, or `/taskFiles/{fileId}/chunks/{chunkId}`.
2. Unverified email (`email_verified: false`) attempting read on `/users/{uid}` or write on `/workspace/tasks`.
3. Self-privilege escalation on create: non-admin creating `/users/{uid}` with `role: 'admin'` when invite specifies `role: 'editor'` or `'viewer'`.
4. Self-privilege escalation on update: viewer/editor updating `/users/{uid}` with `role: 'admin'`.
5. Shadow field injection: creating `/users/{uid}` or `/taskFiles/{fileId}/chunks/{chunkId}` with extra field `{ isSuperAdmin: true }`.
6. Timestamp spoofing: creating `/workspace/tasks` or `/workspace/publicInvestment` or `/taskFiles/{fileId}/chunks/{chunkId}` with backdated `updatedAt` instead of `request.time`.
7. Identity spoofing: creating `/users/{otherUid}` while signed in as `uid`, or creating an orphaned chunk whose `createdByUid` differs from the parent `/taskFiles/{fileId}`.
8. PII leak attempt: unauthenticated visitor or viewer/editor reading `/workspace/roster`, `/users/{otherUid}`, or `/accountInvites/{otherEmailHash}`.
9. Viewer write attempt: active `viewer` writing `/workspace/tasks`, `/workspace/socioEconomic`, `/workspace/nq57`, `/workspace/partyDevelopment`, `/workspace/publicInvestment`, `/taskFiles/{fileId}`, or `/taskFiles/{fileId}/chunks/{chunkId}`.
10. Locked user write attempt: user with `active: false` in `/users/{uid}` attempting to write `/workspace/tasks` or read `/users/{otherUid}`.
11. Resource poisoning: creating `/users/{150-char-invalid-id!@#}` violating `isValidId` or oversized chunk exceeding `dataBase64.size() <= 800000`.
12. Collection list scraping: running a `list` query on `/users`, `/accountInvites`, `/taskFiles`, `/taskFiles/{fileId}/chunks`, or `/workspace`.


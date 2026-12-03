# Firestore Security Specification

## 1. Data Invariants
1. No unauthenticated or unverified-email user can read or write `/users`, `/accountInvites`, or `/workspace/*`.
2. Only the bootstrapped owner (`hoanganhtuan.xc10@gmail.com` with `email_verified == true`) or an active user in `/users/{uid}` with `role == 'admin'` and `active == true` can perform admin operations (`write` to `/workspace/*`, `/accountInvites/*`, or promote/demote/lock `/users/*`).
3. A non-admin user can ONLY create their own `/users/{uid}` profile when a matching active `/accountInvites/{inviteId}` exists for their verified `request.auth.token.email`, and the created `role` MUST match the invite's `role`.
4. Non-admin users can never escalate `role`, toggle `active`, mutate `uid`/`email`/`createdAt`, or read `/workspace/roster` or other users' `/users/{otherUid}` / `/accountInvites/{otherId}`.
5. Every document write enforces `request.time` for `createdAt` / `updatedAt`, strict `hasAll` / `hasOnly` key allowlists, string `.size()` bounds, and `^[a-zA-Z0-9_\-]+$` ID regex checks.
6. Zero `allow list` rules are exposed across the entire database to prevent scraping or O(n) rule evaluations.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read on `/workspace/tasks`.
2. Unverified email (`email_verified: false`) attempting read on `/workspace/tasks` or write on `/users/{uid}`.
3. Self-privilege escalation on create: non-admin creating `/users/{uid}` with `role: 'admin'` when invite specifies `role: 'viewer'`.
4. Self-privilege escalation on update: viewer updating `/users/{uid}` with `role: 'admin'`.
5. Shadow field injection: creating `/users/{uid}` with extra field `{ isSuperAdmin: true }`.
6. Timestamp spoofing: creating `/workspace/tasks` with backdated `updatedAt` instead of `request.time`.
7. Identity spoofing: creating `/users/{otherUid}` while signed in as `uid`.
8. PII leak attempt: viewer reading `/workspace/roster` or `/accountInvites/{otherEmailHash}`.
9. Viewer write attempt: active `viewer` writing `/workspace/tasks` or `/workspace/socioEconomic`.
10. Locked user read attempt: user with `active: false` in `/users/{uid}` attempting to read `/workspace/tasks`.
11. Resource poisoning: creating `/users/{150-char-invalid-id!@#}` violating `isValidId`.
12. Collection list scraping: running a `list` query on `/users` or `/accountInvites`.

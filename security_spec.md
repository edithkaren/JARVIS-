# JARVIS AI — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Every document across all user-scoped collections belongs strictly to an authenticated, email-verified user (`request.auth.uid == ownerId` and `request.auth.token.email_verified == true`).
2. User PII (`/users/{userId}`) is strictly private to `userId`; blanket list queries on `/users` are forbidden.
3. Messages in `/conversations/{conversationId}/messages/{messageId}` require parent conversation ownership verified via `get(/databases/$(database)/documents/conversations/$(conversationId)).data.ownerId == request.auth.uid`.
4. All `createdAt` and `updatedAt` timestamps must match `request.time`.
5. `ownerId` and `createdAt` are immutable after document creation.
6. Completed or cancelled tasks cannot transition back without explicit reset, and terminal `agentRuns` (`completed`, `failed`, `halted`) are locked against modification.
7. `/auditLogs/{logId}` records are strictly append-only (`update` and `delete` are forbidden).

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated read/write**: `auth = null` attempting `get /memories/mem_1`.
2. **Unverified email spoofing**: `auth = { uid: 'u1', token: { email_verified: false } }` attempting `create /tasks/t1`.
3. **Cross-user ownerId spoofing**: User `u1` creating `/tasks/t1` with `ownerId: 'u2'`.
4. **Shadow/Ghost field injection**: User `u1` creating `/users/u1` with extra `isAdmin: true`.
5. **PII cross-user read**: User `u2` reading `/users/u1`.
6. **Blanket list scraping**: User `u1` listing `/memories` without `where('ownerId', '==', 'u1')`.
7. **Path ID poisoning**: User `u1` creating `/tasks/../../etc/passwd` or 1.5KB ID string.
8. **Timestamp forgery**: User `u1` creating `/tasks/t1` with client-supplied past `createdAt`.
9. **Immutable ownerId hijack**: User `u1` updating `/tasks/t1` to change `ownerId` to `'u2'`.
10. **Terminal state mutation**: User `u1` updating `/agentRuns/r1` whose existing `status` is `'completed'`.
11. **Audit log tampering**: User `u1` updating or deleting `/auditLogs/a1`.
12. **Subcollection orphan write**: User `u2` writing `/conversations/conv_of_u1/messages/m1` even if `ownerId: 'u2'`.

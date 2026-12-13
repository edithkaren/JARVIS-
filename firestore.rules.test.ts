/**
 * Firestore Security Rules Verification Specification (Dirty Dozen Payloads)
 * Maps each adversarial payload from security_spec.md to the rule gate that denies it.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expectedResult: 'PERMISSION_DENIED';
  enforcedByGate: string;
}

export const DIRTY_DOZEN_TEST_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read on /memories',
    collection: '/memories/{memoryId}',
    operation: 'get',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'isSignedIn() && isVerified()',
  },
  {
    id: 2,
    name: 'Unverified email spoofing on /tasks create',
    collection: '/tasks/{taskId}',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'request.auth.token.email_verified == true',
  },
  {
    id: 3,
    name: 'Cross-user ownerId spoofing on /tasks create',
    collection: '/tasks/{taskId}',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'incoming().ownerId == request.auth.uid',
  },
  {
    id: 4,
    name: 'Shadow field injection (isAdmin: true) on /users',
    collection: '/users/{userId}',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'data.keys().hasOnly([...])',
  },
  {
    id: 5,
    name: 'Cross-user PII read on /users/u1',
    collection: '/users/{userId}',
    operation: 'get',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'request.auth.uid == userId',
  },
  {
    id: 6,
    name: 'Blanket list query on /memories without owner filter',
    collection: '/memories',
    operation: 'list',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'resource.data.ownerId == request.auth.uid',
  },
  {
    id: 7,
    name: 'Path ID poisoning with invalid characters or >128 chars',
    collection: '/tasks/{taskId}',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: "isValidId(taskId) -> id.size() <= 128 && id.matches('^[a-zA-Z0-9_\\\\-]+$')",
  },
  {
    id: 8,
    name: 'Client-forged createdAt timestamp on /tasks create',
    collection: '/tasks/{taskId}',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'incoming().createdAt == request.time',
  },
  {
    id: 9,
    name: 'Immutable ownerId mutation on /tasks update',
    collection: '/tasks/{taskId}',
    operation: 'update',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'incoming().ownerId == existing().ownerId && affectedKeys().hasOnly(...)',
  },
  {
    id: 10,
    name: 'Terminal state mutation on completed /agentRuns',
    collection: '/agentRuns/{runId}',
    operation: 'update',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: "existing().status in ['running', 'awaiting_confirmation']",
  },
  {
    id: 11,
    name: 'Audit log tampering via update or delete',
    collection: '/auditLogs/{logId}',
    operation: 'delete',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'allow update, delete: if false;',
  },
  {
    id: 12,
    name: 'Subcollection write to another user conversation',
    collection: '/conversations/{conversationId}/messages/{messageId}',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'get(parentConversation).data.ownerId == request.auth.uid',
  },
];

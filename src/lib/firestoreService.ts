import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { auth, db } from './firebase';
import { sanitizeSubtasks } from './taskTree';
import type {
  AgentRunRecord,
  AgentSequenceRecord,
  AgentSequenceStep,
  AuditLogRecord,
  AutomationRecord,
  ChatMessageRecord,
  ConversationRecord,
  CryptoPortfolioHolding,
  KnowledgeDocRecord,
  MemoryLayer,
  MemoryRecord,
  TaskRecurrence,
  TaskRecord,
  TaskSubtask,
  UserProfileRecord,
} from '../types/jarvis';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function getUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('User must be signed in.');
  return uid;
}

export async function ensureUserProfile(user: User): Promise<UserProfileRecord> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfileRecord;
    }
    const profilePayload = {
      uid: user.uid,
      email: (user.email || '').slice(0, 254),
      displayName: (user.displayName || 'Operator').slice(0, 120),
      voiceEnabled: true,
      preferredVoice: 'Kore' as const,
      voicePitch: 0,
      voiceSpeed: 1.0,
      wakePhrases: ['Wake up JARVIS'],
      emergencyStop: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profilePayload);
    const created = await getDoc(ref);
    return (created.data() || profilePayload) as UserProfileRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserPreferences(
  uid: string,
  updates: Partial<
    Pick<
      UserProfileRecord,
      | 'displayName'
      | 'voiceEnabled'
      | 'preferredVoice'
      | 'voicePitch'
      | 'voiceSpeed'
      | 'wakePhrases'
      | 'savedWatchlist'
      | 'radarRules'
      | 'agentPromptPresets'
      | 'cryptoPortfolio'
      | 'emergencyStop'
    >
  >,
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const nextUpdates: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (updates.displayName !== undefined) {
      nextUpdates.displayName = updates.displayName.slice(0, 120);
    }
    if (updates.voiceEnabled !== undefined) {
      nextUpdates.voiceEnabled = Boolean(updates.voiceEnabled);
    }
    if (updates.preferredVoice !== undefined) {
      nextUpdates.preferredVoice = updates.preferredVoice;
    }
    if (typeof updates.voicePitch === 'number' && Number.isFinite(updates.voicePitch)) {
      nextUpdates.voicePitch = Math.max(-6, Math.min(6, updates.voicePitch));
    }
    if (typeof updates.voiceSpeed === 'number' && Number.isFinite(updates.voiceSpeed)) {
      nextUpdates.voiceSpeed = Math.max(0.75, Math.min(1.5, updates.voiceSpeed));
    }
    if (updates.wakePhrases !== undefined) {
      nextUpdates.wakePhrases = updates.wakePhrases
        .map((p) => p.trim())
        .filter((p) => p.length >= 2 && p.length <= 64)
        .slice(0, 8);
    }
    if (updates.savedWatchlist !== undefined) {
      nextUpdates.savedWatchlist = updates.savedWatchlist.slice(0, 20).map((item) => ({
        id: String(item.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || `city_${Date.now()}`,
        label: String(item.label || 'Sector').trim().slice(0, 100) || 'Sector',
        lat: Math.max(-90, Math.min(90, Number(item.lat) || 0)),
        lon: Math.max(-180, Math.min(180, Number(item.lon) || 0)),
        addedAt: Math.max(0, Math.round(Number(item.addedAt) || Date.now())),
      }));
    }
    if (updates.radarRules !== undefined) {
      nextUpdates.radarRules = updates.radarRules.slice(0, 25).map((r) => {
        const cleanRule: Record<string, unknown> = {
          id: String(r.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || `rr_${Date.now()}`,
          name: String(r.name || 'Radar Alert').trim().slice(0, 120) || 'Radar Alert',
          region: String(r.region || 'Global').trim().slice(0, 100) || 'Global',
          metric: r.metric,
          operator: r.operator === 'lte' ? 'lte' : 'gte',
          threshold: Number.isFinite(Number(r.threshold)) ? Number(r.threshold) : 0,
          severity: r.severity,
          enabled: Boolean(r.enabled),
          autoRunAgent: Boolean(r.autoRunAgent),
          targetAgent: String(r.targetAgent || 'personal_assistant').slice(0, 64),
          actionPrompt: String(r.actionPrompt || 'Summarize alert impact.').trim().slice(0, 2000) || 'Summarize alert impact.',
          cooldownMinutes: Math.max(1, Math.min(1440, Math.round(Number(r.cooldownMinutes) || 30))),
          triggerCount: Math.max(0, Math.round(Number(r.triggerCount) || 0)),
          createdAt: Math.max(0, Math.round(Number(r.createdAt) || Date.now())),
        };
        if (typeof r.lastTriggeredAt === 'number' && Number.isFinite(r.lastTriggeredAt) && r.lastTriggeredAt >= 0) {
          cleanRule.lastTriggeredAt = Math.round(r.lastTriggeredAt);
        }
        return cleanRule;
      });
    }
    if (updates.agentPromptPresets !== undefined) {
      nextUpdates.agentPromptPresets = updates.agentPromptPresets.slice(0, 25).map((p) => ({
        id: String(p.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || `ap_${Date.now()}`,
        name: String(p.name || 'Preset').trim().slice(0, 100) || 'Preset',
        agentId: String(p.agentId || 'personal_assistant').slice(0, 64),
        prompt: String(p.prompt || '').trim().slice(0, 4000) || 'Run analysis.',
        createdAt: Math.max(0, Math.round(Number(p.createdAt) || Date.now())),
      }));
    }
    if (updates.cryptoPortfolio !== undefined) {
      nextUpdates.cryptoPortfolio = updates.cryptoPortfolio.slice(0, 30).map((h: CryptoPortfolioHolding) => {
        const rawSymbol = String(h.symbol || 'ASSET').trim().toUpperCase().slice(0, 16) || 'ASSET';
        const rawName = String(h.name || rawSymbol).trim().slice(0, 80) || rawSymbol;
        const cleanQty = Number(h.quantity);
        const cleanAvg = Number(h.avgBuyPriceUsd);
        const cleanHolding: Record<string, unknown> = {
          id: String(h.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || `cp_${Date.now()}`,
          symbol: rawSymbol,
          name: rawName,
          quantity: Number.isFinite(cleanQty) ? Math.max(0, Math.min(1_000_000_000_000, cleanQty)) : 0,
          avgBuyPriceUsd: Number.isFinite(cleanAvg) ? Math.max(0, Math.min(1_000_000_000, cleanAvg)) : 0,
          updatedAt: Math.max(0, Math.round(Number(h.updatedAt) || Date.now())),
        };
        if (typeof h.assetId === 'string' && h.assetId.trim().length > 0) {
          cleanHolding.assetId = h.assetId.trim().slice(0, 64);
        }
        if (typeof h.note === 'string' && h.note.trim().length > 0) {
          cleanHolding.note = h.note.trim().slice(0, 160);
        }
        return cleanHolding;
      });
    }
    if (updates.emergencyStop !== undefined) {
      nextUpdates.emergencyStop = Boolean(updates.emergencyStop);
    }
    await updateDoc(doc(db, 'users', uid), nextUpdates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Conversations & Messages
export function subscribeConversations(
  uid: string,
  onData: (items: ConversationRecord[]) => void,
): Unsubscribe {
  const path = 'conversations';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('updatedAt', 'desc'),
    limit(25),
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ConversationRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export async function createConversation(
  title: string,
  activeAgentId = 'auto',
): Promise<string> {
  const uid = getUid();
  const path = 'conversations';
  try {
    const docRef = await addDoc(collection(db, path), {
      ownerId: uid,
      title: title.slice(0, 160) || 'New Session',
      activeAgentId: activeAgentId.slice(0, 64),
      lastMessagePreview: 'Session initialized',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateConversationMeta(
  conversationId: string,
  updates: { title?: string; activeAgentId?: string; lastMessagePreview?: string },
): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    const nextUpdates: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (typeof updates.title === 'string') {
      const cleanTitle = updates.title.trim().slice(0, 160);
      if (cleanTitle.length > 0) {
        nextUpdates.title = cleanTitle;
      }
    }
    if (typeof updates.activeAgentId === 'string') {
      nextUpdates.activeAgentId = updates.activeAgentId.slice(0, 64);
    }
    if (typeof updates.lastMessagePreview === 'string') {
      nextUpdates.lastMessagePreview = updates.lastMessagePreview.slice(0, 300);
    }
    await updateDoc(doc(db, 'conversations', conversationId), nextUpdates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeMessages(
  conversationId: string,
  onData: (items: ChatMessageRecord[]) => void,
): Unsubscribe {
  const path = `conversations/${conversationId}/messages`;
  const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessageRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export async function addConversationMessage(
  conversationId: string,
  msg: {
    role: 'user' | 'assistant' | 'system';
    content: string;
    agentId: string;
    epistemicLabel: 'verified' | 'retrieved' | 'inferred' | 'mixed';
  },
): Promise<string> {
  const uid = getUid();
  const path = `conversations/${conversationId}/messages`;
  try {
    const docRef = await addDoc(collection(db, path), {
      ownerId: uid,
      role: msg.role,
      content: msg.content.slice(0, 32000),
      agentId: msg.agentId.slice(0, 64),
      epistemicLabel: msg.epistemicLabel,
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// Memories
export function subscribeMemories(
  uid: string,
  onData: (items: MemoryRecord[]) => void,
): Unsubscribe {
  const path = 'memories';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('updatedAt', 'desc'),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MemoryRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export async function createMemoryRecord(input: {
  layer: MemoryLayer;
  title: string;
  content: string;
  sourceType: 'verified' | 'retrieved' | 'inferred';
  tags: string[];
  embedding: number[];
}): Promise<string> {
  const uid = getUid();
  const path = 'memories';
  try {
    const ref = await addDoc(collection(db, path), {
      ownerId: uid,
      layer: input.layer,
      title: input.title.slice(0, 160),
      content: input.content.slice(0, 16000),
      sourceType: input.sourceType,
      tags: input.tags.slice(0, 10).map((t) => String(t).slice(0, 40)),
      embedding: input.embedding.slice(0, 3072),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMemoryRecord(
  id: string,
  updates: Partial<
    Pick<MemoryRecord, 'layer' | 'title' | 'content' | 'sourceType' | 'tags' | 'embedding' | 'pinned'>
  >,
): Promise<void> {
  const path = `memories/${id}`;
  try {
    const nextUpdates: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (updates.layer !== undefined) {
      nextUpdates.layer = updates.layer;
    }
    if (updates.title !== undefined) {
      nextUpdates.title = updates.title.trim().slice(0, 160) || 'Untitled Memory';
    }
    if (updates.content !== undefined) {
      nextUpdates.content = updates.content.trim().slice(0, 16000) || '—';
    }
    if (updates.sourceType !== undefined) {
      nextUpdates.sourceType = updates.sourceType;
    }
    if (updates.tags !== undefined) {
      nextUpdates.tags = updates.tags
        .map((t) => String(t).trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 10);
    }
    if (updates.embedding !== undefined) {
      nextUpdates.embedding = updates.embedding.slice(0, 3072);
    }
    if (updates.pinned !== undefined) {
      nextUpdates.pinned = Boolean(updates.pinned);
    }
    await updateDoc(doc(db, 'memories', id), nextUpdates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMemoryRecord(id: string): Promise<void> {
  const path = `memories/${id}`;
  try {
    await deleteDoc(doc(db, 'memories', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Tasks
export function subscribeTasks(
  uid: string,
  onData: (items: TaskRecord[]) => void,
): Unsubscribe {
  const path = 'tasks';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('updatedAt', 'desc'),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TaskRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export async function createTaskRecord(input: {
  title: string;
  description: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  dueAt: string;
  agentId: string;
  subtasks?: TaskSubtask[];
  recurrence?: TaskRecurrence;
  order?: number;
}): Promise<string> {
  const uid = getUid();
  const path = 'tasks';
  try {
    const sanitizedSubtasks = Array.isArray(input.subtasks)
      ? sanitizeSubtasks(input.subtasks)
      : [];
    const payload: Record<string, unknown> = {
      ownerId: uid,
      title: input.title.trim().slice(0, 200) || 'Untitled Task',
      description: input.description.slice(0, 2000),
      status: 'todo',
      priority: input.priority,
      dueAt: input.dueAt.slice(0, 64),
      agentId: input.agentId.slice(0, 64),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (sanitizedSubtasks.length > 0) {
      payload.subtasks = sanitizedSubtasks;
    }
    if (input.recurrence && input.recurrence !== 'none') {
      payload.recurrence = input.recurrence;
    }
    if (typeof input.order === 'number' && Number.isFinite(input.order) && input.order >= 0) {
      payload.order = Math.min(1_000_000, Math.round(input.order));
    }
    const ref = await addDoc(collection(db, path), payload);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTaskRecord(
  id: string,
  updates: Partial<Pick<TaskRecord, 'title' | 'description' | 'status' | 'priority' | 'dueAt' | 'agentId' | 'subtasks' | 'recurrence' | 'order'>>,
): Promise<void> {
  const path = `tasks/${id}`;
  try {
    const nextUpdates: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (updates.title !== undefined) {
      nextUpdates.title = updates.title.trim().slice(0, 200) || 'Untitled Task';
    }
    if (updates.description !== undefined) {
      nextUpdates.description = updates.description.slice(0, 2000);
    }
    if (updates.status !== undefined) {
      nextUpdates.status = updates.status;
    }
    if (updates.priority !== undefined) {
      nextUpdates.priority = updates.priority;
    }
    if (updates.dueAt !== undefined) {
      nextUpdates.dueAt = updates.dueAt.slice(0, 64);
    }
    if (updates.agentId !== undefined) {
      nextUpdates.agentId = updates.agentId.slice(0, 64);
    }
    if (updates.subtasks !== undefined) {
      nextUpdates.subtasks = sanitizeSubtasks(updates.subtasks);
    }
    if (updates.recurrence !== undefined) {
      nextUpdates.recurrence = updates.recurrence;
    }
    if (typeof updates.order === 'number' && Number.isFinite(updates.order)) {
      nextUpdates.order = Math.max(0, Math.min(1_000_000, Math.round(updates.order)));
    }
    await updateDoc(doc(db, 'tasks', id), nextUpdates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTaskRecord(id: string): Promise<void> {
  const path = `tasks/${id}`;
  try {
    await deleteDoc(doc(db, 'tasks', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Automations
export function subscribeAutomations(
  uid: string,
  onData: (items: AutomationRecord[]) => void,
): Unsubscribe {
  const path = 'automations';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('updatedAt', 'desc'),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AutomationRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export function generateWebhookSecret(): string {
  const partA = Date.now().toString(36);
  const partB = Math.random().toString(36).slice(2, 10);
  const partC = Math.random().toString(36).slice(2, 10);
  return `whsec_${partA}_${partB}${partC}`;
}

export async function createAutomationRecord(input: {
  name: string;
  triggerType: 'schedule' | 'webhook' | 'manual';
  scheduleExpr: string;
  targetAgent: string;
  actionPrompt: string;
  enabled?: boolean;
}): Promise<string> {
  const uid = getUid();
  const path = 'automations';
  try {
    const ref = await addDoc(collection(db, path), {
      ownerId: uid,
      name: input.name.slice(0, 120),
      triggerType: input.triggerType,
      scheduleExpr: input.scheduleExpr.slice(0, 64),
      targetAgent: input.targetAgent.slice(0, 64),
      actionPrompt: input.actionPrompt.slice(0, 4000),
      enabled: input.enabled !== false,
      lastOutput: 'Awaiting first execution',
      status: 'idle',
      webhookSecret: generateWebhookSecret(),
      runCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAutomationRecord(
  id: string,
  updates: Partial<
    Pick<
      AutomationRecord,
      | 'enabled'
      | 'lastOutput'
      | 'status'
      | 'name'
      | 'actionPrompt'
      | 'scheduleExpr'
      | 'webhookSecret'
      | 'lastRunAt'
      | 'runCount'
    >
  >,
): Promise<void> {
  const path = `automations/${id}`;
  try {
    const nextUpdates: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (updates.enabled !== undefined) nextUpdates.enabled = Boolean(updates.enabled);
    if (updates.lastOutput !== undefined) nextUpdates.lastOutput = updates.lastOutput.slice(0, 8000);
    if (updates.status !== undefined) nextUpdates.status = updates.status;
    if (updates.name !== undefined) nextUpdates.name = updates.name.slice(0, 120);
    if (updates.actionPrompt !== undefined) nextUpdates.actionPrompt = updates.actionPrompt.slice(0, 4000);
    if (updates.scheduleExpr !== undefined) nextUpdates.scheduleExpr = updates.scheduleExpr.slice(0, 64);
    if (updates.webhookSecret !== undefined) nextUpdates.webhookSecret = updates.webhookSecret.slice(0, 128);
    if (updates.lastRunAt !== undefined) nextUpdates.lastRunAt = updates.lastRunAt.slice(0, 64);
    if (typeof updates.runCount === 'number' && Number.isFinite(updates.runCount)) {
      nextUpdates.runCount = Math.max(0, Math.round(updates.runCount));
    }
    await updateDoc(doc(db, 'automations', id), nextUpdates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAutomationRecord(id: string): Promise<void> {
  const path = `automations/${id}`;
  try {
    await deleteDoc(doc(db, 'automations', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Agent Runs
export function subscribeAgentRuns(
  uid: string,
  onData: (items: AgentRunRecord[]) => void,
): Unsubscribe {
  const path = 'agentRuns';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(120),
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AgentRunRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export async function logAgentRun(input: {
  agentId: string;
  agentName: string;
  intent: string;
  status: 'running' | 'awaiting_confirmation' | 'completed' | 'failed' | 'halted';
  inputSummary: string;
  outputSummary: string;
  durationMs: number;
}): Promise<string> {
  const uid = getUid();
  const path = 'agentRuns';
  try {
    const ref = await addDoc(collection(db, path), {
      ownerId: uid,
      agentId: input.agentId.slice(0, 64),
      agentName: input.agentName.slice(0, 80),
      intent: input.intent.slice(0, 200),
      status: input.status,
      inputSummary: input.inputSummary.slice(0, 2000),
      outputSummary: input.outputSummary.slice(0, 16000),
      durationMs: Math.max(0, input.durationMs),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// Knowledge Base Docs
export function subscribeKnowledgeDocs(
  uid: string,
  onData: (items: KnowledgeDocRecord[]) => void,
): Unsubscribe {
  const path = 'knowledgeDocs';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('updatedAt', 'desc'),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<KnowledgeDocRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export async function createKnowledgeDoc(input: {
  title: string;
  docType: 'document' | 'research_report' | 'dataset' | 'note';
  content: string;
  summary: string;
  mimeType: string;
}): Promise<string> {
  const uid = getUid();
  const path = 'knowledgeDocs';
  try {
    const ref = await addDoc(collection(db, path), {
      ownerId: uid,
      title: input.title.slice(0, 200),
      docType: input.docType,
      content: input.content.slice(0, 48000),
      summary: input.summary.slice(0, 2000),
      mimeType: input.mimeType.slice(0, 80),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteKnowledgeDoc(id: string): Promise<void> {
  const path = `knowledgeDocs/${id}`;
  try {
    await deleteDoc(doc(db, 'knowledgeDocs', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Immutable Audit Logs
export async function fetchAuditLogs(uid: string): Promise<AuditLogRecord[]> {
  const path = 'auditLogs';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogRecord, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createAuditLog(input: {
  action: string;
  resource: string;
  riskLevel: 'low' | 'medium' | 'high';
  approved: boolean;
  details: string;
}): Promise<string> {
  const uid = getUid();
  const path = 'auditLogs';
  try {
    const ref = await addDoc(collection(db, path), {
      ownerId: uid,
      action: input.action.slice(0, 120),
      resource: input.resource.slice(0, 160),
      riskLevel: input.riskLevel,
      approved: input.approved,
      details: input.details.slice(0, 2000),
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// Custom Multi-Agent Quick-Launch Sequences
function timestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    const fn = (val as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') return fn();
  }
  if (typeof val === 'number') return val;
  return 0;
}

export function subscribeAgentSequences(
  uid: string,
  onData: (items: AgentSequenceRecord[]) => void,
): Unsubscribe {
  const path = 'agentSequences';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<AgentSequenceRecord, 'id'>) }))
        .sort((a, b) => timestampMs(b.updatedAt) - timestampMs(a.updatedAt));
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

function sanitizeSequenceSteps(steps: AgentSequenceStep[]): AgentSequenceStep[] {
  return steps
    .slice(0, 6)
    .map((step) => ({
      agentId: step.agentId,
      prompt: step.prompt.trim().slice(0, 2000),
    }))
    .filter((step) => step.prompt.length > 0);
}

export async function createAgentSequence(input: {
  name: string;
  description: string;
  steps: AgentSequenceStep[];
}): Promise<string> {
  const uid = getUid();
  const path = 'agentSequences';
  const cleanSteps = sanitizeSequenceSteps(input.steps);
  if (cleanSteps.length === 0) {
    throw new Error('At least one step with a prompt is required.');
  }
  try {
    const ref = await addDoc(collection(db, path), {
      ownerId: uid,
      name: input.name.trim().slice(0, 100) || 'Custom Sequence',
      description: input.description.trim().slice(0, 240),
      steps: cleanSteps,
      lastRunStatus: 'idle',
      lastRunSummary: '',
      runCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAgentSequence(
  id: string,
  updates: Partial<
    Pick<
      AgentSequenceRecord,
      'name' | 'description' | 'steps' | 'lastRunStatus' | 'lastRunSummary' | 'runCount'
    >
  >,
): Promise<void> {
  const path = `agentSequences/${id}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.name !== undefined) payload.name = updates.name.trim().slice(0, 100) || 'Custom Sequence';
  if (updates.description !== undefined) payload.description = updates.description.trim().slice(0, 240);
  if (updates.steps !== undefined) {
    const cleanSteps = sanitizeSequenceSteps(updates.steps);
    if (cleanSteps.length === 0) {
      throw new Error('At least one step with a prompt is required.');
    }
    payload.steps = cleanSteps;
  }
  if (updates.lastRunStatus !== undefined) payload.lastRunStatus = updates.lastRunStatus;
  if (updates.lastRunSummary !== undefined) payload.lastRunSummary = updates.lastRunSummary.slice(0, 4000);
  if (updates.runCount !== undefined) payload.runCount = Math.max(0, updates.runCount);

  try {
    await updateDoc(doc(db, 'agentSequences', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAgentSequence(id: string): Promise<void> {
  const path = `agentSequences/${id}`;
  try {
    await deleteDoc(doc(db, 'agentSequences', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

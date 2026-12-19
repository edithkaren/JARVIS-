import { timingSafeEqual } from 'node:crypto';
import type { AgentId } from '../types/jarvis.ts';
import { getAgentById } from './agents.ts';
import { parseGeminiError } from './gemini.ts';
import { orchestrateJarvisTurn } from './intelligence.ts';

export interface SyncedAutomation {
  id: string;
  ownerId: string;
  name: string;
  triggerType: 'schedule' | 'webhook' | 'manual';
  scheduleExpr: string;
  targetAgent: string;
  actionPrompt: string;
  enabled: boolean;
  webhookSecret?: string;
  runCount?: number;
}

export interface ServerAutomationRunEvent {
  runId: string;
  automationId: string;
  ownerId: string;
  automationName: string;
  agentId: string;
  agentName: string;
  triggerSource: 'cron' | 'webhook' | 'manual';
  status: 'succeeded' | 'failed';
  output: string;
  durationMs: number;
  executedAt: string;
  syncedToFirestore: boolean;
}

const PRESET_CRON: Record<string, string> = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
};

function expandCronField(
  fieldRaw: string,
  value: number,
  minVal: number,
  maxVal: number,
  allowSevenAsZero = false,
): boolean {
  const field = fieldRaw.trim();
  if (!field) return false;
  if (field === '*') return true;

  const parts = field.split(',');
  for (const part of parts) {
    const [rangePart, stepPart] = part.trim().split('/');
    const step = stepPart ? Number(stepPart) : 1;
    if (!Number.isFinite(step) || step < 1) continue;

    if (rangePart === '*') {
      if ((value - minVal) % step === 0) return true;
      continue;
    }

    if (rangePart.includes('-')) {
      const [startStr, endStr] = rangePart.split('-');
      let start = Number(startStr);
      let end = Number(endStr);
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
      if (allowSevenAsZero && start === 7) start = 0;
      if (allowSevenAsZero && end === 7) end = 0;
      if (start <= end) {
        if (value >= start && value <= end && (value - start) % step === 0) return true;
      } else {
        // Wrap-around range like Fri-Mon (5-1)
        if (value >= start || value <= end) return true;
      }
      continue;
    }

    let exact = Number(rangePart);
    if (!Number.isFinite(exact)) continue;
    if (allowSevenAsZero && exact === 7) exact = 0;
    if (exact >= minVal && exact <= maxVal && value === exact) {
      return true;
    }
  }
  return false;
}

export function matchesCronExpression(exprRaw: string, date: Date): boolean {
  const trimmed = exprRaw.trim().toLowerCase();
  if (!trimmed || trimmed === 'manual' || trimmed === 'webhook') return false;

  // Support friendly interval shortcuts like "every 15m", "15m", "every 2h", "1h"
  const minInterval = trimmed.match(/^(?:every\s+)?(\d+)\s*m(?:in(?:utes?)?)?$/);
  if (minInterval) {
    const n = Math.max(1, Math.min(59, Number(minInterval[1])));
    return date.getMinutes() % n === 0;
  }
  const hrInterval = trimmed.match(/^(?:every\s+)?(\d+)\s*h(?:ours?)?$/);
  if (hrInterval) {
    const n = Math.max(1, Math.min(23, Number(hrInterval[1])));
    return date.getMinutes() === 0 && date.getHours() % n === 0;
  }

  const normalized = PRESET_CRON[trimmed] ?? trimmed;
  const fields = normalized.split(/\s+/);
  if (fields.length !== 5) return false;

  const [minF, hourF, domF, monF, dowF] = fields;
  const minute = date.getMinutes();
  const hour = date.getHours();
  const dom = date.getDate();
  const month = date.getMonth() + 1;
  const dow = date.getDay();

  return (
    expandCronField(minF, minute, 0, 59) &&
    expandCronField(hourF, hour, 0, 23) &&
    expandCronField(domF, dom, 1, 31) &&
    expandCronField(monF, month, 1, 12) &&
    expandCronField(dowF, dow, 0, 6, true)
  );
}

export function getNextCronRunIso(exprRaw: string, fromDate = new Date()): string | null {
  const start = new Date(fromDate.getTime());
  start.setSeconds(0, 0);
  // Start checking from the next minute
  for (let i = 1; i <= 10_080; i++) {
    const candidate = new Date(start.getTime() + i * 60_000);
    if (matchesCronExpression(exprRaw, candidate)) {
      return candidate.toISOString();
    }
  }
  return null;
}

const userAutomationsMap = new Map<string, Map<string, SyncedAutomation>>();
const automationIndexMap = new Map<string, { ownerId: string; automation: SyncedAutomation }>();
const lastFiredMinuteByAutomation = new Map<string, string>();
const runningAutomationIds = new Set<string>();
const userRunLogsMap = new Map<string, ServerAutomationRunEvent[]>();

export function syncUserAutomations(uid: string, list: SyncedAutomation[]): void {
  // Remove stale entries for this user
  const prev = userAutomationsMap.get(uid);
  if (prev) {
    for (const id of prev.keys()) {
      automationIndexMap.delete(id);
    }
  }

  const nextMap = new Map<string, SyncedAutomation>();
  for (const raw of list) {
    if (!raw?.id || typeof raw.id !== 'string') continue;
    const item: SyncedAutomation = {
      id: raw.id,
      ownerId: uid,
      name: String(raw.name || 'Untitled Workflow').slice(0, 120),
      triggerType:
        raw.triggerType === 'schedule' || raw.triggerType === 'webhook'
          ? raw.triggerType
          : 'manual',
      scheduleExpr: String(raw.scheduleExpr || '').slice(0, 64),
      targetAgent: String(raw.targetAgent || 'personal_assistant').slice(0, 64),
      actionPrompt: String(raw.actionPrompt || '').slice(0, 4000),
      enabled: Boolean(raw.enabled),
      webhookSecret: raw.webhookSecret ? String(raw.webhookSecret).slice(0, 128) : undefined,
      runCount: typeof raw.runCount === 'number' ? raw.runCount : 0,
    };
    nextMap.set(item.id, item);
    automationIndexMap.set(item.id, { ownerId: uid, automation: item });
  }
  userAutomationsMap.set(uid, nextMap);
}

export function getAutomationById(
  automationId: string,
): { ownerId: string; automation: SyncedAutomation } | null {
  return automationIndexMap.get(automationId) ?? null;
}

export function verifyWebhookToken(expected: string | undefined, provided: string | undefined): boolean {
  if (!expected || !provided) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function getUserAutomationRuns(uid: string): ServerAutomationRunEvent[] {
  return userRunLogsMap.get(uid) ?? [];
}

export function acknowledgeAutomationRuns(uid: string, runIds: string[]): void {
  const idSet = new Set(runIds);
  const list = userRunLogsMap.get(uid);
  if (!list) return;
  for (const item of list) {
    if (idSet.has(item.runId)) {
      item.syncedToFirestore = true;
    }
  }
}

export async function executeSyncedWorkflow(options: {
  automation: SyncedAutomation;
  triggerSource: 'cron' | 'webhook' | 'manual';
  webhookPayload?: unknown;
  isUserHalted: (uid: string) => boolean;
  onBroadcast: (uid: string, event: Record<string, unknown>) => void;
}): Promise<ServerAutomationRunEvent> {
  const { automation, triggerSource, webhookPayload, isUserHalted, onBroadcast } = options;
  const uid = automation.ownerId;

  if (isUserHalted(uid)) {
    throw new Error('Emergency stop is active for this user.');
  }
  if (runningAutomationIds.has(automation.id)) {
    throw new Error('Workflow is already executing.');
  }

  runningAutomationIds.add(automation.id);
  const agent = getAgentById(automation.targetAgent as AgentId);
  const startedAt = Date.now();
  const executedAt = new Date().toISOString();
  const runId = `run_${startedAt}_${Math.random().toString(36).slice(2, 7)}`;

  onBroadcast(uid, {
    type: 'AGENT_STARTED',
    agentId: agent.id,
    agentName: agent.name,
    intent: `${triggerSource.toUpperCase()}: ${automation.name}`,
  });

  const payloadContext =
    webhookPayload !== undefined &&
    webhookPayload !== null &&
    Object.keys(typeof webhookPayload === 'object' ? (webhookPayload as Record<string, unknown>) : { raw: webhookPayload }).length > 0
      ? `\n\nIncoming Webhook Payload:\n${JSON.stringify(webhookPayload).slice(0, 2000)}`
      : '';

  let event: ServerAutomationRunEvent;
  try {
    const result = await orchestrateJarvisTurn({
      userMessage: `${automation.actionPrompt}${payloadContext}`,
      preferredAgentId: agent.id,
      history: [],
      memories: [],
      currentTimeIso: executedAt,
    });

    event = {
      runId,
      automationId: automation.id,
      ownerId: uid,
      automationName: automation.name,
      agentId: result.agentId,
      agentName: result.agentName,
      triggerSource,
      status: 'succeeded',
      output: result.reply.slice(0, 7500),
      durationMs: result.durationMs,
      executedAt,
      syncedToFirestore: false,
    };
  } catch (err) {
    const parsed = parseGeminiError(err);
    event = {
      runId,
      automationId: automation.id,
      ownerId: uid,
      automationName: automation.name,
      agentId: agent.id,
      agentName: agent.name,
      triggerSource,
      status: 'failed',
      output: parsed.message.slice(0, 1000),
      durationMs: Date.now() - startedAt,
      executedAt,
      syncedToFirestore: false,
    };
  } finally {
    runningAutomationIds.delete(automation.id);
  }

  const prevLogs = userRunLogsMap.get(uid) ?? [];
  userRunLogsMap.set(uid, [event, ...prevLogs].slice(0, 40));

  onBroadcast(uid, {
    type: 'AUTOMATION_EXECUTED',
    ...event,
  });

  return event;
}

export function startAutomationScheduler(options: {
  isUserHalted: (uid: string) => boolean;
  onBroadcast: (uid: string, event: Record<string, unknown>) => void;
}): () => void {
  const tick = () => {
    const now = new Date();
    const minuteKey = now.toISOString().slice(0, 16); // YYYY-MM-DDTHH:MM UTC/local consistent per tick

    for (const [uid, map] of userAutomationsMap.entries()) {
      if (options.isUserHalted(uid)) continue;
      for (const wf of map.values()) {
        if (!wf.enabled || wf.triggerType !== 'schedule') continue;
        if (lastFiredMinuteByAutomation.get(wf.id) === minuteKey) continue;
        if (!matchesCronExpression(wf.scheduleExpr, now)) continue;

        lastFiredMinuteByAutomation.set(wf.id, minuteKey);
        void executeSyncedWorkflow({
          automation: wf,
          triggerSource: 'cron',
          isUserHalted: options.isUserHalted,
          onBroadcast: options.onBroadcast,
        }).catch((err) => {
          console.warn(`Scheduled workflow "${wf.name}" skipped:`, err instanceof Error ? err.message : err);
        });
      }
    }
  };

  const intervalId = setInterval(tick, 15_000);
  return () => clearInterval(intervalId);
}

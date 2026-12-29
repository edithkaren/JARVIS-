import { authedFetch } from './apiClient';
import {
  formatRuleCondition,
  isRuleTriggered,
  RADAR_METRIC_META,
  readMetricValue,
  type RadarAlertHistoryItem,
  type RadarAlertRule,
  type RadarTelemetrySnapshot,
} from './radarAlerts';
import { useJarvisStore } from '../store/useJarvisStore';

/**
 * Triggers a single radar alert rule: pushes an in-app toast notification,
 * records history, updates trigger count/cooldown, and optionally executes
 * the linked AI agent via /api/agents/execute.
 */
export async function executeRadarAlertTrigger(
  rule: RadarAlertRule,
  observedValue: number,
  observedRegion: string,
  options?: { isTest?: boolean },
): Promise<RadarAlertHistoryItem> {
  const store = useJarvisStore.getState();
  const meta = RADAR_METRIC_META[rule.metric];
  const now = Date.now();
  const isTest = Boolean(options?.isTest);

  const summary = `${observedRegion}: ${observedValue} ${meta.unit} (${formatRuleCondition(rule)})`;
  const historyItem: RadarAlertHistoryItem = {
    id: `rah_${now}_${Math.random().toString(36).slice(2, 6)}`,
    ruleId: rule.id,
    ruleName: rule.name,
    region: observedRegion,
    metric: rule.metric,
    observedValue,
    threshold: rule.threshold,
    operator: rule.operator,
    severity: rule.severity,
    summary,
    triggeredAt: now,
    acknowledged: false,
    agentId: rule.autoRunAgent ? rule.targetAgent : undefined,
    agentStatus: rule.autoRunAgent && !store.emergencyStop ? 'running' : 'idle',
    isTest,
  };

  store.markRadarRuleTriggered(rule.id, now);
  store.recordRadarAlertHistory(historyItem);

  store.pushNotification({
    title: `${isTest ? 'TEST · ' : ''}Radar Alert: ${rule.name}`,
    message: summary,
    level:
      rule.severity === 'critical' || rule.severity === 'warning'
        ? 'error'
        : rule.severity === 'watch'
          ? 'info'
          : 'info',
  });

  if (rule.autoRunAgent && !store.emergencyStop) {
    try {
      const prompt = [
        `RADAR ALERT TRIGGERED${isTest ? ' (TEST DRILL)' : ''}: ${rule.name}`,
        `Observed: ${observedValue} ${meta.unit} in ${observedRegion}`,
        `Condition: ${formatRuleCondition(rule)}`,
        `Severity: ${rule.severity.toUpperCase()}`,
        '',
        rule.actionPrompt,
      ].join('\n');

      const res = await authedFetch<{ reply?: string; output?: string }>('/api/agents/execute', {
        method: 'POST',
        body: JSON.stringify({
          agentId: rule.targetAgent,
          prompt,
        }),
      });

      const output =
        (res.reply || res.output || '').trim() ||
        'Agent completed alert analysis with no text output.';
      store.updateRadarAlertHistory(historyItem.id, {
        agentStatus: 'succeeded',
        agentOutput: output,
      });
    } catch (err) {
      store.updateRadarAlertHistory(historyItem.id, {
        agentStatus: 'failed',
        agentOutput: err instanceof Error ? err.message : 'Unable to execute linked AI agent',
      });
    }
  }

  return historyItem;
}

/**
 * Evaluates all armed radar alert rules against the latest telemetry snapshot.
 * Safe to invoke whenever live weather, synoptic, or AQI data refreshes.
 */
export function evaluateRadarSnapshotAgainstRules(snapshot: RadarTelemetrySnapshot): number {
  const store = useJarvisStore.getState();
  const now = Date.now();
  let triggeredCount = 0;

  for (const rule of store.radarRules) {
    const reading = readMetricValue(rule, snapshot);
    if (!reading) continue;
    if (isRuleTriggered(rule, reading.value, now)) {
      triggeredCount += 1;
      void executeRadarAlertTrigger(rule, reading.value, reading.observedRegion);
    }
  }

  return triggeredCount;
}

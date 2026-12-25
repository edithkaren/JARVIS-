import { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Bot,
  CheckCheck,
  Play,
  Plus,
  ShieldAlert,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  formatRuleCondition,
  RADAR_METRIC_META,
  RADAR_RULE_PRESETS,
  readMetricValue,
  type RadarAlertRule,
  type RadarRuleMetric,
  type RadarRuleSeverity,
} from '../lib/radarAlerts';
import { executeRadarAlertTrigger } from '../lib/radarAlertRunner';
import { playStarkCue } from '../lib/starkSound';
import { AGENT_CATALOG } from '../server/agents';
import { useJarvisStore } from '../store/useJarvisStore';
import type { AgentId } from '../types/jarvis';

interface RadarAlertsPanelProps {
  defaultRegion?: string;
  compact?: boolean;
}

function severityClass(severity: RadarRuleSeverity): string {
  switch (severity) {
    case 'critical':
      return 'border-rose-400/55 bg-rose-500/18 text-rose-200';
    case 'warning':
      return 'border-amber-400/50 bg-amber-500/16 text-amber-200';
    case 'watch':
      return 'border-yellow-400/45 bg-yellow-500/15 text-yellow-200';
    default:
      return 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200';
  }
}

export function RadarAlertsPanel({ defaultRegion = 'Global', compact = false }: RadarAlertsPanelProps) {
  const radarRules = useJarvisStore((s) => s.radarRules);
  const radarAlertHistory = useJarvisStore((s) => s.radarAlertHistory);
  const latestRadarSnapshot = useJarvisStore((s) => s.latestRadarSnapshot);
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const addRadarRule = useJarvisStore((s) => s.addRadarRule);
  const toggleRadarRule = useJarvisStore((s) => s.toggleRadarRule);
  const deleteRadarRule = useJarvisStore((s) => s.deleteRadarRule);
  const ackAllRadarAlerts = useJarvisStore((s) => s.ackAllRadarAlerts);
  const clearRadarHistory = useJarvisStore((s) => s.clearRadarHistory);
  const pushNotification = useJarvisStore((s) => s.pushNotification);

  const [name, setName] = useState('');
  const [region, setRegion] = useState(defaultRegion);
  const [metric, setMetric] = useState<RadarRuleMetric>('aqi');
  const [operator, setOperator] = useState<'gte' | 'lte'>('gte');
  const [threshold, setThreshold] = useState<number>(150);
  const [severity, setSeverity] = useState<RadarRuleSeverity>('warning');
  const [autoRunAgent, setAutoRunAgent] = useState(true);
  const [targetAgent, setTargetAgent] = useState<AgentId>('personal_assistant');
  const [cooldownMinutes, setCooldownMinutes] = useState<number>(30);
  const [actionPrompt, setActionPrompt] = useState(
    'Provide a concise 3-bullet operational safety and schedule impact brief.',
  );
  const [testingRuleId, setTestingRuleId] = useState<string | null>(null);

  const unreadCount = radarAlertHistory.filter((h) => !h.acknowledged).length;

  const handleMetricChange = (nextMetric: RadarRuleMetric) => {
    setMetric(nextMetric);
    const meta = RADAR_METRIC_META[nextMetric];
    setOperator(meta.defaultOp);
    setThreshold(meta.defaultThreshold);
  };

  const handleCreateRule = (e: React.FormEvent) => {
    e.preventDefault();
    const label = name.trim() || `${RADAR_METRIC_META[metric].label} Alert`;
    playStarkCue('confirm');
    addRadarRule({
      name: label,
      region: region.trim() || 'Global',
      metric,
      operator,
      threshold,
      severity,
      enabled: true,
      autoRunAgent,
      targetAgent,
      actionPrompt:
        actionPrompt.trim() || 'Summarize the threshold breach and recommend next actions.',
      cooldownMinutes: Math.max(1, Math.min(240, cooldownMinutes)),
    });
    setName('');
    pushNotification({
      title: 'Radar alert rule armed',
      message: `${label} (${region.trim() || 'Global'})`,
      level: 'success',
    });
  };

  const handleAddPreset = (presetIdx: number) => {
    const preset = RADAR_RULE_PRESETS[presetIdx];
    if (!preset) return;
    playStarkCue('confirm');
    addRadarRule({
      ...preset,
      region: preset.region === 'Target Sector' ? defaultRegion : preset.region,
    });
    pushNotification({
      title: 'Preset radar rule armed',
      message: preset.name,
      level: 'success',
    });
  };

  const handleTestRule = async (rule: RadarAlertRule) => {
    setTestingRuleId(rule.id);
    playStarkCue('pulse');
    try {
      const liveReading = latestRadarSnapshot ? readMetricValue(rule, latestRadarSnapshot) : null;
      const sampleVal =
        liveReading?.value ??
        (rule.operator === 'gte' ? rule.threshold + 1 : Math.max(0, rule.threshold - 1));
      await executeRadarAlertTrigger(
        rule,
        sampleVal,
        liveReading?.observedRegion || rule.region || 'Global',
        { isTest: true },
      );
    } finally {
      setTestingRuleId(null);
    }
  };

  return (
    <div className={`grid grid-cols-1 ${compact ? 'xl:grid-cols-12' : 'lg:grid-cols-12'} gap-5`}>
      {/* Rule Builder */}
      <form
        onSubmit={handleCreateRule}
        className={`${compact ? 'xl:col-span-5' : 'lg:col-span-5'} hud-panel rounded-xl p-4 sm:p-5 space-y-3.5 h-fit`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-300" />
            <h3 className="text-sm font-display font-semibold tracking-wide uppercase text-cyan-100">
              Radar Threshold Rule
            </h3>
          </div>
          <span className="text-[10px] font-mono text-slate-400">
            {radarRules.filter((r) => r.enabled).length} armed
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {RADAR_RULE_PRESETS.map((preset, idx) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => handleAddPreset(idx)}
              className="text-[10px] font-mono px-2 py-1 rounded-md border border-cyan-500/20 bg-[#02060D] text-slate-300 hover:border-amber-400/50 hover:text-amber-200 transition-colors"
            >
              + {preset.name}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Rule name (e.g. Delhi AQI Guard)"
            className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
          />
          <input
            type="text"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            placeholder="Global or city name"
            className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
          />
        </div>

        <div className="grid grid-cols-12 gap-2">
          <select
            value={metric}
            onChange={(e) => handleMetricChange(e.target.value as RadarRuleMetric)}
            aria-label="Radar alert metric"
            className="col-span-6 bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          >
            {(Object.keys(RADAR_METRIC_META) as RadarRuleMetric[]).map((m) => (
              <option key={m} value={m}>
                {RADAR_METRIC_META[m].label}
              </option>
            ))}
          </select>
          <select
            value={operator}
            onChange={(e) => setOperator(e.target.value as 'gte' | 'lte')}
            aria-label="Threshold comparison operator"
            className="col-span-2 bg-[#02060D] border border-cyan-500/25 rounded-lg px-2 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:border-cyan-400"
          >
            <option value="gte">≥</option>
            <option value="lte">≤</option>
          </select>
          <input
            type="number"
            step={RADAR_METRIC_META[metric].step}
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
            aria-label="Threshold value"
            className="col-span-4 bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <select
            value={severity}
            onChange={(e) => setSeverity(e.target.value as RadarRuleSeverity)}
            aria-label="Alert severity"
            className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          >
            <option value="advisory">Advisory</option>
            <option value="watch">Watch</option>
            <option value="warning">Warning</option>
            <option value="critical">Critical</option>
          </select>
          <div className="flex items-center gap-1.5 bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-1.5 text-xs text-slate-300">
            <span className="text-[10px] text-slate-500 whitespace-nowrap">Cooldown</span>
            <input
              type="number"
              min={1}
              max={240}
              value={cooldownMinutes}
              onChange={(e) => setCooldownMinutes(Number(e.target.value))}
              aria-label="Cooldown minutes"
              className="w-full bg-transparent font-mono text-xs text-slate-100 focus:outline-none text-right"
            />
            <span className="text-[10px] text-slate-500">m</span>
          </div>
        </div>

        <label className="flex items-center justify-between gap-2 rounded-lg border border-cyan-500/20 bg-[#02060D] px-3 py-2 text-xs cursor-pointer">
          <span className="inline-flex items-center gap-1.5 text-slate-200">
            <Bot className="w-3.5 h-3.5 text-cyan-400" />
            Auto-run linked AI agent when triggered
          </span>
          <input
            type="checkbox"
            checked={autoRunAgent}
            onChange={(e) => setAutoRunAgent(e.target.checked)}
            className="accent-cyan-400"
          />
        </label>

        {autoRunAgent && (
          <div className="space-y-2">
            <select
              value={targetAgent}
              onChange={(e) => setTargetAgent(e.target.value as AgentId)}
              aria-label="Linked AI agent"
              className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
            >
              {AGENT_CATALOG.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
            <textarea
              rows={2}
              value={actionPrompt}
              onChange={(e) => setActionPrompt(e.target.value)}
              placeholder="Agent response instructions..."
              className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg p-2.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
            />
          </div>
        )}

        <button
          type="submit"
          className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-amber-400 text-slate-950 text-xs font-semibold hover:bg-amber-300 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          Arm Radar Alert Rule
        </button>
      </form>

      {/* Armed Rules + Live Trigger History */}
      <div className={`${compact ? 'xl:col-span-7' : 'lg:col-span-7'} space-y-4`}>
        {/* Armed Rules List */}
        <div className="hud-panel rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
              Armed Radar Threshold Rules ({radarRules.length})
            </h3>
            {latestRadarSnapshot && (
              <span className="text-[10px] font-mono text-slate-400 truncate max-w-[200px]">
                Live: {latestRadarSnapshot.locationLabel}
                {typeof latestRadarSnapshot.usAqi === 'number'
                  ? ` · AQI ${latestRadarSnapshot.usAqi}`
                  : ''}
              </span>
            )}
          </div>

          {radarRules.length === 0 ? (
            <p className="text-xs text-slate-400 py-5 text-center border border-dashed border-cyan-500/20 rounded-lg">
              No radar alert rules yet. Pick a quick preset or create a custom threshold rule.
            </p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {radarRules.map((rule) => (
                <div
                  key={rule.id}
                  className="rounded-lg border border-cyan-500/20 bg-[#02060D] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {rule.name}
                      </span>
                      <span
                        className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border ${severityClass(rule.severity)}`}
                      >
                        {rule.severity}
                      </span>
                      {rule.autoRunAgent && (
                        <span className="inline-flex items-center gap-0.5 text-[9px] font-mono text-cyan-300">
                          <Zap className="w-2.5 h-2.5" />
                          {rule.targetAgent.replace('_', ' ')}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">
                      {rule.region} · {formatRuleCondition(rule)} · Fired {rule.triggerCount}x
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={testingRuleId === rule.id || emergencyStop}
                      onClick={() => void handleTestRule(rule)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-400/35 bg-amber-500/12 text-[10px] font-mono text-amber-200 hover:bg-amber-500/22 disabled:opacity-45"
                    >
                      <Play className="w-2.5 h-2.5" />
                      {testingRuleId === rule.id ? 'Testing...' : 'Test'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        playStarkCue('nav');
                        toggleRadarRule(rule.id);
                      }}
                      className="p-1.5 rounded border border-cyan-500/20 text-slate-300 hover:text-cyan-200"
                      title={rule.enabled ? 'Pause rule' : 'Enable rule'}
                    >
                      {rule.enabled ? (
                        <Bell className="w-3.5 h-3.5 text-emerald-300" />
                      ) : (
                        <BellOff className="w-3.5 h-3.5 text-slate-500" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteRadarRule(rule.id)}
                      className="p-1.5 rounded border border-transparent text-slate-400 hover:text-rose-300"
                      aria-label={`Delete ${rule.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Trigger History Feed */}
        <div className="hud-panel rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
              <h3 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
                Alert Trigger History ({radarAlertHistory.length})
              </h3>
              {unreadCount > 0 && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-400/45 text-rose-200">
                  {unreadCount} new
                </span>
              )}
            </div>
            {radarAlertHistory.length > 0 && (
              <div className="flex items-center gap-2 text-[10px] font-mono">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => ackAllRadarAlerts()}
                    className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200"
                  >
                    <CheckCheck className="w-3 h-3" />
                    Ack All
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => clearRadarHistory()}
                  className="text-slate-400 hover:text-rose-300"
                >
                  Clear
                </button>
              </div>
            )}
          </div>

          {radarAlertHistory.length === 0 ? (
            <p className="text-xs text-slate-400 py-5 text-center border border-dashed border-cyan-500/20 rounded-lg">
              Triggered weather, storm, and AQI events will appear here with linked agent briefs.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {radarAlertHistory.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-lg border px-3 py-2.5 space-y-1.5 ${
                    item.acknowledged
                      ? 'border-cyan-500/15 bg-[#02060D]/70'
                      : 'border-amber-400/40 bg-[#050C1C]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-100">
                      <span>{item.ruleName}</span>
                      <span
                        className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border ${severityClass(item.severity)}`}
                      >
                        {item.severity}
                      </span>
                      {item.isTest && (
                        <span className="text-[9px] font-mono uppercase px-1 py-0.5 rounded border border-cyan-400/35 bg-cyan-500/12 text-cyan-200">
                          TEST
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                      {new Date(item.triggeredAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-cyan-200/90">{item.summary}</div>
                  {item.agentStatus === 'running' && (
                    <div className="text-[10px] font-mono text-amber-200">
                      Running linked agent ({item.agentId?.replace('_', ' ')})...
                    </div>
                  )}
                  {item.agentOutput && (
                    <div className="rounded border border-cyan-500/15 bg-[#02060D] p-2.5 text-[11px] text-slate-300 whitespace-pre-wrap max-h-36 overflow-y-auto">
                      <div className="text-[9px] font-mono uppercase text-cyan-400 mb-1">
                        {item.agentId?.replace('_', ' ') || 'Agent'} Brief ·{' '}
                        {item.agentStatus || 'completed'}
                      </div>
                      {item.agentOutput}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

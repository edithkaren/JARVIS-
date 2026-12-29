import { useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Clock,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Globe,
  Search,
  Trash2,
} from 'lucide-react';
import { authedFetch } from '../../lib/apiClient';
import { copyTextToClipboard, downloadTextFile, slugifyFilename } from '../../lib/exportUtils';
import { createKnowledgeDoc, logAgentRun } from '../../lib/firestoreService';
import { playStarkCue } from '../../lib/starkSound';
import { useJarvisStore } from '../../store/useJarvisStore';
import type { GroundingSource } from '../../types/jarvis';
import { SafeMarkdown } from '../SafeMarkdown';

interface ResearchHistoryEntry {
  id: string;
  topic: string;
  depth: 'brief' | 'comprehensive';
  report: string;
  sources: GroundingSource[];
  createdAt: number;
}

const RESEARCH_HISTORY_KEY = 'jarvis_research_history_v1';

function loadResearchHistory(): ResearchHistoryEntry[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(RESEARCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ResearchHistoryEntry[]).slice(0, 12) : [];
  } catch {
    return [];
  }
}

function saveResearchHistory(entries: ResearchHistoryEntry[]): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(RESEARCH_HISTORY_KEY, JSON.stringify(entries.slice(0, 12)));
    }
  } catch {
    // Ignore storage errors
  }
}

function buildExportMarkdown(
  topic: string,
  depth: 'brief' | 'comprehensive',
  report: string,
  sources: GroundingSource[],
): string {
  const header = [
    `# ${topic || 'Research Synthesis'}`,
    '',
    `> Generated: ${new Date().toLocaleString()} · Depth: ${depth}`,
    '',
    report,
  ];
  if (sources.length > 0) {
    header.push('', '## Sources', '');
    for (const s of sources) {
      header.push(`- [${s.title}](${s.uri})`);
    }
  }
  return header.join('\n');
}

export function ResearchView() {
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const setCoreState = useJarvisStore((s) => s.setCoreState);
  const pushNotification = useJarvisStore((s) => s.pushNotification);

  const [topic, setTopic] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [depth, setDepth] = useState<'brief' | 'comprehensive'>('comprehensive');
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState('');
  const [activeTopic, setActiveTopic] = useState('');
  const [activeDepth, setActiveDepth] = useState<'brief' | 'comprehensive'>('comprehensive');
  const [sources, setSources] = useState<GroundingSource[]>([]);
  const [saving, setSaving] = useState(false);
  const [viewMode, setViewMode] = useState<'rendered' | 'raw'>('rendered');
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<ResearchHistoryEntry[]>(() => loadResearchHistory());

  const handleResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || loading || emergencyStop) return;
    playStarkCue('activate');
    setLoading(true);
    setCoreState('thinking');
    setReport('');
    setSources([]);

    try {
      const cleanTopic = topic.trim();
      const urls = urlInput
        .split('\n')
        .map((u) => u.trim())
        .filter(Boolean);

      const data = await authedFetch<{
        reportMarkdown: string;
        sources: GroundingSource[];
        durationMs: number;
      }>('/api/research', {
        method: 'POST',
        body: JSON.stringify({ topic: cleanTopic, urls, depth }),
      });

      setReport(data.reportMarkdown);
      setActiveTopic(cleanTopic);
      setActiveDepth(depth);
      setSources(data.sources);
      setViewMode('rendered');

      const entry: ResearchHistoryEntry = {
        id: `res_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        topic: cleanTopic,
        depth,
        report: data.reportMarkdown,
        sources: data.sources,
        createdAt: Date.now(),
      };
      setHistory((prev) => {
        const next = [entry, ...prev].slice(0, 12);
        saveResearchHistory(next);
        return next;
      });

      await logAgentRun({
        agentId: 'research',
        agentName: 'Research Agent',
        intent: `Research: ${cleanTopic.slice(0, 120)}`,
        status: 'completed',
        inputSummary: cleanTopic,
        outputSummary: data.reportMarkdown,
        durationMs: data.durationMs,
      });
    } catch (err) {
      pushNotification({
        title: 'Research query failed',
        message: err instanceof Error ? err.message : 'Unable to complete research',
        level: 'error',
      });
    } finally {
      setLoading(false);
      setCoreState(emergencyStop ? 'halted' : 'idle');
    }
  };

  const handleSaveReport = async () => {
    const label = activeTopic || topic.trim() || 'Research Report';
    if (!report || saving) return;
    setSaving(true);
    try {
      await createKnowledgeDoc({
        title: `Research: ${label.slice(0, 140)}`,
        docType: 'research_report',
        content: buildExportMarkdown(label, activeDepth, report, sources),
        summary: report.slice(0, 300),
        mimeType: 'text/markdown',
      });
      pushNotification({
        title: 'Report archived',
        message: 'Research report saved to your Knowledge Base.',
        level: 'success',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCopyMarkdown = async () => {
    if (!report) return;
    const label = activeTopic || topic.trim() || 'Research Synthesis';
    const ok = await copyTextToClipboard(buildExportMarkdown(label, activeDepth, report, sources));
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      pushNotification({
        title: 'Copied to clipboard',
        message: 'Markdown report and citations copied.',
        level: 'info',
      });
    }
  };

  const handleExportFile = (ext: 'md' | 'txt') => {
    if (!report) return;
    const label = activeTopic || topic.trim() || 'research-report';
    const payload = buildExportMarkdown(label, activeDepth, report, sources);
    downloadTextFile(
      `${slugifyFilename(label, 'research-report')}.${ext}`,
      payload,
      ext === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8',
    );
    pushNotification({
      title: `Exported .${ext}`,
      message: `Downloaded "${label.slice(0, 48)}.${ext}".`,
      level: 'success',
    });
  };

  const handleLoadHistory = (entry: ResearchHistoryEntry) => {
    playStarkCue('nav');
    setTopic(entry.topic);
    setActiveTopic(entry.topic);
    setActiveDepth(entry.depth);
    setReport(entry.report);
    setSources(entry.sources);
    setViewMode('rendered');
  };

  const handleDeleteHistory = (id: string) => {
    setHistory((prev) => {
      const next = prev.filter((item) => item.id !== id);
      saveResearchHistory(next);
      return next;
    });
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleResearch} className="hud-panel rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Globe className="w-4 h-4 text-cyan-400" />
              Live Grounded Research Engine
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Combines Google Search grounding and public URL analysis to generate cited Markdown
              briefs.
            </p>
          </div>
          <select
            value={depth}
            onChange={(e) => setDepth(e.target.value as 'brief' | 'comprehensive')}
            className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
          >
            <option value="comprehensive">Comprehensive Report</option>
            <option value="brief">Executive Brief</option>
          </select>
        </div>

        <input
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          disabled={emergencyStop || loading}
          placeholder="Enter research topic, market question, or competitor query..."
          className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
        />

        <textarea
          rows={2}
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          disabled={emergencyStop || loading}
          placeholder="Optional public URLs to analyze (one per line, https://...)"
          className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg p-3 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
        />

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={emergencyStop || loading || !topic.trim()}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50 transition-colors"
          >
            <Search className="w-4 h-4" />
            {loading ? 'Researching Live Sources...' : 'Run Research'}
          </button>
        </div>
      </form>

      {report && (
        <div className="hud-panel rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-cyan-500/15 pb-3">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-slate-100 truncate">
                {activeTopic || 'Research Synthesis'}
              </h3>
              <p className="text-[11px] font-mono text-slate-400">
                {activeDepth === 'comprehensive' ? 'Comprehensive Report' : 'Executive Brief'} ·{' '}
                {sources.length} cited source{sources.length === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-lg border border-cyan-500/25 bg-[#02060D] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setViewMode('rendered')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors ${
                    viewMode === 'rendered'
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  Rendered
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('raw')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors ${
                    viewMode === 'raw'
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Code2 className="w-3 h-3" />
                  Raw
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyMarkdown()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-cyan-500/25 text-slate-200 rounded-lg hover:bg-cyan-500/10"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => handleExportFile('md')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-amber-400/35 text-amber-200 rounded-lg hover:bg-amber-500/10"
              >
                <Download className="w-3.5 h-3.5" />
                .md
              </button>
              <button
                type="button"
                onClick={() => handleExportFile('txt')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-cyan-500/25 text-slate-300 rounded-lg hover:bg-cyan-500/10"
              >
                .txt
              </button>
              <button
                type="button"
                onClick={() => void handleSaveReport()}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold border border-cyan-400/45 bg-cyan-500/12 text-cyan-200 rounded-lg hover:bg-cyan-500/20 disabled:opacity-50"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Save to Knowledge'}
              </button>
            </div>
          </div>

          {viewMode === 'rendered' ? (
            <div className="text-slate-200">
              <SafeMarkdown content={report} />
            </div>
          ) : (
            <pre className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-4 text-xs font-mono text-slate-300 whitespace-pre-wrap overflow-x-auto leading-relaxed">
              {report}
            </pre>
          )}

          {sources.length > 0 && (
            <div className="pt-4 border-t border-cyan-500/15 space-y-2">
              <div className="text-xs font-semibold text-slate-400">
                Grounded Web Citations ({sources.length})
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {sources.map((src) => (
                  <a
                    key={src.uri}
                    href={src.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-cyan-500/20 bg-[#02060D] text-xs text-cyan-300 hover:border-cyan-400/50"
                  >
                    <span className="truncate">{src.title}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {history.length > 0 && (
        <div className="hud-panel rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-300" />
              Recent Research Sessions ({history.length})
            </h3>
            <button
              type="button"
              onClick={() => {
                saveResearchHistory([]);
                setHistory([]);
              }}
              className="text-xs text-slate-400 hover:text-rose-300"
            >
              Clear history
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {history.map((entry) => (
              <div
                key={entry.id}
                className="flex items-start justify-between gap-2 p-3 rounded-lg border border-cyan-500/20 bg-[#02060D]/90 hover:border-cyan-400/40 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => handleLoadHistory(entry)}
                  className="text-left min-w-0 flex-1"
                >
                  <div className="text-xs font-semibold text-slate-100 truncate">
                    {entry.topic}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                    {entry.depth} · {entry.sources.length} sources ·{' '}
                    {new Date(entry.createdAt).toLocaleDateString()}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteHistory(entry.id)}
                  aria-label={`Remove ${entry.topic}`}
                  className="p-1 text-slate-500 hover:text-rose-400 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

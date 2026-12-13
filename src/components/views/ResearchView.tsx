import { useState } from 'react';
import { BookmarkPlus, ExternalLink, Globe, Search } from 'lucide-react';
import { authedFetch } from '../../lib/apiClient';
import { createKnowledgeDoc, logAgentRun } from '../../lib/firestoreService';
import { playStarkCue } from '../../lib/starkSound';
import { useJarvisStore } from '../../store/useJarvisStore';
import type { GroundingSource } from '../../types/jarvis';

export function ResearchView() {
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const setCoreState = useJarvisStore((s) => s.setCoreState);
  const pushNotification = useJarvisStore((s) => s.pushNotification);

  const [topic, setTopic] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [depth, setDepth] = useState<'brief' | 'comprehensive'>('comprehensive');
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState('');
  const [sources, setSources] = useState<GroundingSource[]>([]);
  const [saving, setSaving] = useState(false);

  const handleResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || loading || emergencyStop) return;
    playStarkCue('activate');
    setLoading(true);
    setCoreState('thinking');
    setReport('');
    setSources([]);

    try {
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
        body: JSON.stringify({ topic: topic.trim(), urls, depth }),
      });

      setReport(data.reportMarkdown);
      setSources(data.sources);
      await logAgentRun({
        agentId: 'research',
        agentName: 'Research Agent',
        intent: `Research: ${topic.trim().slice(0, 120)}`,
        status: 'completed',
        inputSummary: topic.trim(),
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
    if (!report || saving) return;
    setSaving(true);
    try {
      await createKnowledgeDoc({
        title: `Research: ${topic.trim().slice(0, 140)}`,
        docType: 'research_report',
        content: report,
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

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleResearch}
        className="hud-panel rounded-xl p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Globe className="w-4 h-4 text-cyan-400" />
              Live Grounded Research Engine
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Combines Google Search grounding and public URL analysis to generate cited briefs.
            </p>
          </div>
          <select
            value={depth}
            onChange={(e) => setDepth(e.target.value as 'brief' | 'comprehensive')}
            className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-1.5 text-xs text-slate-200"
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
        <div className="hud-panel rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4 border-b border-cyan-500/15 pb-3">
            <h3 className="text-base font-semibold text-slate-100">Research Synthesis</h3>
            <button
              type="button"
              onClick={handleSaveReport}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold border border-cyan-500/40 text-cyan-300 rounded-lg hover:bg-cyan-500/10"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save to Knowledge Base'}
            </button>
          </div>

          <div className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">
            {report}
          </div>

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
    </div>
  );
}

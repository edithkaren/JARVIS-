import { useRef, useState } from 'react';
import { Database, FileText, Play, Trash2, Upload } from 'lucide-react';
import { authedFetch } from '../../lib/apiClient';
import { createKnowledgeDoc, createMemoryRecord, deleteKnowledgeDoc } from '../../lib/firestoreService';
import { playStarkCue } from '../../lib/starkSound';
import { useJarvisStore } from '../../store/useJarvisStore';
import type { KnowledgeDocRecord } from '../../types/jarvis';

interface KnowledgeViewProps {
  docs: KnowledgeDocRecord[];
}

export function KnowledgeView({ docs }: KnowledgeViewProps) {
  const pushNotification = useJarvisStore((s) => s.pushNotification);
  const setPendingAction = useJarvisStore((s) => s.setPendingAction);

  const [title, setTitle] = useState('');
  const [docType, setDocType] = useState<'document' | 'research_report' | 'dataset' | 'note'>('note');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<KnowledgeDocRecord | null>(null);
  const [analysisOutput, setAnalysisOutput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      pushNotification({
        title: 'File too large',
        message: 'Text/CSV/JSON uploads are limited to 1 MB.',
        level: 'warning',
      });
      return;
    }
    const text = await file.text();
    setTitle(file.name);
    setContent(text.slice(0, 45000));
    if (file.name.endsWith('.csv') || file.name.endsWith('.json')) {
      setDocType('dataset');
    } else {
      setDocType('document');
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim() || saving) return;
    setSaving(true);
    try {
      const cleanTitle = title.trim();
      const cleanContent = content.trim();
      await createKnowledgeDoc({
        title: cleanTitle,
        docType,
        content: cleanContent,
        summary: cleanContent.slice(0, 320),
        mimeType: docType === 'dataset' ? 'text/csv' : 'text/plain',
      });

      const embedRes = await authedFetch<{ embedding: number[] }>('/api/memory/embed', {
        method: 'POST',
        body: JSON.stringify({ text: `${cleanTitle}\n${cleanContent.slice(0, 2000)}` }),
      });

      await createMemoryRecord({
        layer: 'knowledge',
        title: cleanTitle,
        content: cleanContent.slice(0, 8000),
        sourceType: 'verified',
        tags: ['knowledge_base', docType],
        embedding: embedRes.embedding,
      });

      setTitle('');
      setContent('');
      pushNotification({
        title: 'Document indexed',
        message: 'Document persisted and indexed into semantic Knowledge Memory.',
        level: 'success',
      });
    } catch (err) {
      pushNotification({
        title: 'Save failed',
        message: err instanceof Error ? err.message : 'Could not save document',
        level: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAnalyzeDoc = async (docItem: KnowledgeDocRecord) => {
    playStarkCue('activate');
    setAnalyzing(true);
    setAnalysisOutput('');
    try {
      const res = await authedFetch<{ reply: string }>('/api/agents/execute', {
        method: 'POST',
        body: JSON.stringify({
          agentId: docItem.docType === 'dataset' ? 'data_analyst' : 'research',
          prompt: `Analyze the following ${docItem.docType} titled "${docItem.title}" and extract key findings, anomalies, and actionable takeaways:\n\n${docItem.content.slice(0, 12000)}`,
        }),
      });
      setAnalysisOutput(res.reply);
    } catch (err) {
      pushNotification({
        title: 'Analysis failed',
        message: err instanceof Error ? err.message : 'Unable to analyze document',
        level: 'error',
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSandboxInspect = (docItem: KnowledgeDocRecord) => {
    setPendingAction({
      id: `sandbox_${Date.now()}`,
      actionType: 'run_sandbox_script',
      title: `Analyze "${docItem.title}" in Restricted Sandbox`,
      description: 'Computes line count, character count, and token statistics inside an isolated VM.',
      riskLevel: 'low',
      payload: {
        code: `const text = DATA || ""; const lines = text.split(/\\r?\\n/); const words = text.trim().split(/\\s+/).filter(Boolean); return { lineCount: lines.length, wordCount: words.length, charCount: text.length };`,
        inputData: docItem.content,
      },
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <form
        onSubmit={handleCreate}
        className="lg:col-span-4 hud-panel rounded-xl p-5 space-y-4 h-fit"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Database className="w-4 h-4 text-cyan-400" />
            Add Knowledge Asset
          </h2>
          <input
            ref={fileRef}
            type="file"
            accept=".txt,.md,.csv,.json"
            onChange={handleFileUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 text-xs text-cyan-400 hover:text-cyan-300"
          >
            <Upload className="w-3.5 h-3.5" />
            Load File
          </button>
        </div>

        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Document or dataset title"
          className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
        />

        <select
          value={docType}
          onChange={(e) =>
            setDocType(e.target.value as 'document' | 'research_report' | 'dataset' | 'note')
          }
          className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs text-slate-200"
        >
          <option value="note">Note</option>
          <option value="document">Document</option>
          <option value="dataset">Dataset (CSV / JSON)</option>
          <option value="research_report">Research Report</option>
        </select>

        <textarea
          rows={6}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Paste document text, CSV rows, JSON, or technical notes..."
          className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg p-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-400"
        />

        <button
          type="submit"
          disabled={saving || !title.trim() || !content.trim()}
          className="w-full py-2.5 text-sm font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50"
        >
          {saving ? 'Indexing...' : 'Save & Index Knowledge'}
        </button>
      </form>

      <div className="lg:col-span-8 space-y-4">
        <h2 className="text-base font-semibold text-slate-100">
          Knowledge Repository ({docs.length})
        </h2>

        {docs.length === 0 ? (
          <div className="hud-panel rounded-xl p-8 text-center text-sm text-slate-400">
            Your Knowledge Base is empty. Upload a file or save a research report to index it.
          </div>
        ) : (
          <div className="space-y-3">
            {docs.map((d) => (
              <div
                key={d.id}
                className="hud-panel rounded-xl p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedDoc(selectedDoc?.id === d.id ? null : d)}
                    className="flex items-center gap-2 text-left min-w-0"
                  >
                    <FileText className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span className="text-sm font-semibold text-slate-100 truncate">
                      {d.title}
                    </span>
                  </button>
                  <div className="flex items-center gap-2 shrink-0 text-xs">
                    <span className="text-slate-400">{d.docType.replace('_', ' ')}</span>
                    <button
                      type="button"
                      onClick={() => handleAnalyzeDoc(d)}
                      disabled={analyzing}
                      className="px-2.5 py-1 rounded border border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/10"
                    >
                      {analyzing ? 'Analyzing...' : 'AI Analyze'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSandboxInspect(d)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-cyan-500/25 text-slate-300 hover:bg-cyan-500/10"
                    >
                      <Play className="w-3 h-3" />
                      Stats
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteKnowledgeDoc(d.id)}
                      className="p-1 text-slate-400 hover:text-red-400"
                      aria-label={`Delete ${d.title}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {selectedDoc?.id === d.id && (
                  <pre className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3 text-xs font-mono text-slate-300 whitespace-pre-wrap max-h-60 overflow-y-auto">
                    {d.content}
                  </pre>
                )}
              </div>
            ))}
          </div>
        )}

        {analysisOutput && (
          <div className="hud-panel rounded-xl p-5 space-y-2">
            <div className="text-xs font-semibold text-cyan-400">AI Document Analysis</div>
            <div className="text-sm text-slate-200 whitespace-pre-wrap">{analysisOutput}</div>
          </div>
        )}
      </div>
    </div>
  );
}

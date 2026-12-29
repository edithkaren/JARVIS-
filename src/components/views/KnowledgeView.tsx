import { useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Database,
  Download,
  Eye,
  FileText,
  Play,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { authedFetch } from '../../lib/apiClient';
import { copyTextToClipboard, downloadTextFile, slugifyFilename } from '../../lib/exportUtils';
import {
  createKnowledgeDoc,
  createMemoryRecord,
  deleteKnowledgeDoc,
} from '../../lib/firestoreService';
import { playStarkCue } from '../../lib/starkSound';
import { useJarvisStore } from '../../store/useJarvisStore';
import type { KnowledgeDocRecord } from '../../types/jarvis';
import { SafeMarkdown } from '../SafeMarkdown';

interface KnowledgeViewProps {
  docs: KnowledgeDocRecord[];
}

type DocTypeFilter = 'all' | 'note' | 'document' | 'dataset' | 'research_report';

export function KnowledgeView({ docs }: KnowledgeViewProps) {
  const pushNotification = useJarvisStore((s) => s.pushNotification);
  const setPendingAction = useJarvisStore((s) => s.setPendingAction);

  const [title, setTitle] = useState('');
  const [docType, setDocType] = useState<'document' | 'research_report' | 'dataset' | 'note'>(
    'note',
  );
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<DocTypeFilter>('all');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [docViewMode, setDocViewMode] = useState<'rendered' | 'raw'>('rendered');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [analysisOutput, setAnalysisOutput] = useState('');
  const [analysisTitle, setAnalysisTitle] = useState('');
  const [analyzingDocId, setAnalyzingDocId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return docs.filter((d) => {
      if (typeFilter !== 'all' && d.docType !== typeFilter) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.summary.toLowerCase().includes(q) ||
        d.content.toLowerCase().includes(q)
      );
    });
  }, [docs, searchQuery, typeFilter]);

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
        mimeType: docType === 'dataset' ? 'text/csv' : 'text/markdown',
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
    setAnalyzingDocId(docItem.id);
    setAnalysisOutput('');
    setAnalysisTitle(docItem.title);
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
      setAnalyzingDocId(null);
    }
  };

  const handleSandboxInspect = (docItem: KnowledgeDocRecord) => {
    setPendingAction({
      id: `sandbox_${Date.now()}`,
      actionType: 'run_sandbox_script',
      title: `Analyze "${docItem.title}" in Restricted Sandbox`,
      description:
        'Computes line count, character count, and token statistics inside an isolated VM.',
      riskLevel: 'low',
      payload: {
        code: `const text = DATA || ""; const lines = text.split(/\\r?\\n/); const words = text.trim().split(/\\s+/).filter(Boolean); return { lineCount: lines.length, wordCount: words.length, charCount: text.length };`,
        inputData: docItem.content,
      },
    });
  };

  const handleCopyText = async (id: string, text: string, label: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
      pushNotification({ title: 'Copied', message: `${label} copied to clipboard.`, level: 'info' });
    }
  };

  const handleExportDoc = (docItem: KnowledgeDocRecord, ext: 'md' | 'txt') => {
    downloadTextFile(
      `${slugifyFilename(docItem.title, 'knowledge-doc')}.${ext}`,
      docItem.content,
      ext === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8',
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <form onSubmit={handleCreate} className="lg:col-span-4 hud-panel rounded-xl p-5 space-y-4 h-fit">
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
          className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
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
          placeholder="Paste Markdown, notes, CSV rows, or JSON..."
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-100">
            Knowledge Repository ({filteredDocs.length}
            {filteredDocs.length !== docs.length ? ` / ${docs.length}` : ''})
          </h2>

          <div className="flex items-center gap-1 p-1 bg-[#040A16] border border-cyan-500/20 rounded-lg overflow-x-auto max-w-full">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'research_report', label: 'Reports' },
                { id: 'document', label: 'Docs' },
                { id: 'note', label: 'Notes' },
                { id: 'dataset', label: 'Datasets' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTypeFilter(t.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                  typeFilter === t.id
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search knowledge base titles and content..."
            className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg pl-9 pr-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
          />
        </div>

        {filteredDocs.length === 0 ? (
          <div className="hud-panel rounded-xl p-8 text-center text-sm text-slate-400">
            {docs.length === 0
              ? 'Your Knowledge Base is empty. Upload a file or save a research report to index it.'
              : 'No documents match your current search or filter.'}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredDocs.map((d) => {
              const expanded = selectedDocId === d.id;
              const isDataset = d.docType === 'dataset';
              return (
                <div key={d.id} className="hud-panel rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDocId(expanded ? null : d.id);
                        setDocViewMode(isDataset ? 'raw' : 'rendered');
                      }}
                      className="flex items-center gap-2 text-left min-w-0 flex-1"
                    >
                      <FileText className="w-4 h-4 text-cyan-400 shrink-0" />
                      <span className="text-sm font-semibold text-slate-100 truncate">
                        {d.title}
                      </span>
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-cyan-500/12 border border-cyan-500/20 text-cyan-300 shrink-0">
                        {d.docType.replace('_', ' ')}
                      </span>
                    </button>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0 text-xs">
                      <button
                        type="button"
                        onClick={() => void handleAnalyzeDoc(d)}
                        disabled={analyzingDocId !== null}
                        className="px-2.5 py-1 rounded border border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/10 disabled:opacity-50"
                      >
                        {analyzingDocId === d.id ? 'Analyzing...' : 'AI Analyze'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSandboxInspect(d)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-cyan-500/25 text-slate-300 hover:bg-cyan-500/10"
                      >
                        <Play className="w-3 h-3" />
                        Stats
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(d.id, d.content, d.title)}
                        className="p-1.5 rounded border border-cyan-500/20 text-slate-300 hover:text-cyan-200 hover:bg-cyan-500/10"
                        aria-label={`Copy ${d.title}`}
                        title="Copy content"
                      >
                        {copiedId === d.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-300" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportDoc(d, isDataset ? 'txt' : 'md')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-400/30 text-amber-200 hover:bg-amber-500/10"
                        title="Download document"
                      >
                        <Download className="w-3 h-3" />
                        {isDataset ? '.txt' : '.md'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteKnowledgeDoc(d.id)}
                        className="p-1 text-slate-400 hover:text-red-400"
                        aria-label={`Delete ${d.title}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="space-y-2 pt-2 border-t border-cyan-500/15">
                      <div className="flex items-center justify-end gap-1">
                        <div className="inline-flex items-center rounded-md border border-cyan-500/20 bg-[#02060D] p-0.5 text-[10px]">
                          <button
                            type="button"
                            onClick={() => setDocViewMode('rendered')}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${
                              docViewMode === 'rendered'
                                ? 'bg-cyan-500/20 text-cyan-200'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <Eye className="w-3 h-3" />
                            Rendered
                          </button>
                          <button
                            type="button"
                            onClick={() => setDocViewMode('raw')}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${
                              docViewMode === 'raw'
                                ? 'bg-cyan-500/20 text-cyan-200'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <Code2 className="w-3 h-3" />
                            Raw
                          </button>
                        </div>
                      </div>
                      <div className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-4 max-h-96 overflow-y-auto">
                        {docViewMode === 'rendered' && !isDataset ? (
                          <div className="text-slate-200">
                            <SafeMarkdown content={d.content} />
                          </div>
                        ) : (
                          <pre className="text-xs font-mono text-slate-300 whitespace-pre-wrap leading-relaxed">
                            {d.content}
                          </pre>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {analysisOutput && (
          <div className="hud-panel rounded-xl p-5 space-y-3 border border-cyan-400/35">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cyan-500/15 pb-2">
              <div className="text-xs font-semibold text-cyan-300">
                AI Document Analysis{analysisTitle ? ` · ${analysisTitle}` : ''}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopyText('analysis', analysisOutput, 'Analysis')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border border-cyan-500/25 text-slate-200 hover:bg-cyan-500/10"
                >
                  {copiedId === 'analysis' ? (
                    <Check className="w-3 h-3 text-emerald-300" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  Copy
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      `${slugifyFilename(analysisTitle || 'doc-analysis', 'doc-analysis')}-analysis.md`,
                      analysisOutput,
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border border-amber-400/35 text-amber-200 hover:bg-amber-500/10"
                >
                  <Download className="w-3 h-3" />
                  Export .md
                </button>
              </div>
            </div>
            <div className="text-slate-200">
              <SafeMarkdown content={analysisOutput} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

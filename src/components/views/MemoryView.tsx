import { useMemo, useState } from 'react';
import {
  Brain,
  Check,
  Copy,
  Download,
  Edit3,
  Pin,
  PinOff,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { authedFetch } from '../../lib/apiClient';
import { copyTextToClipboard, downloadTextFile } from '../../lib/exportUtils';
import {
  createMemoryRecord,
  deleteMemoryRecord,
  updateMemoryRecord,
} from '../../lib/firestoreService';
import { playStarkCue } from '../../lib/starkSound';
import { useJarvisStore } from '../../store/useJarvisStore';
import type { MemoryLayer, MemoryRecord } from '../../types/jarvis';

interface MemoryViewProps {
  memories: MemoryRecord[];
}

export function MemoryView({ memories }: MemoryViewProps) {
  const pushNotification = useJarvisStore((s) => s.pushNotification);

  const [layerFilter, setLayerFilter] = useState<'all' | MemoryLayer>('all');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [semanticResults, setSemanticResults] = useState<MemoryRecord[] | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Create form state
  const [title, setTitle] = useState('');
  const [layer, setLayer] = useState<MemoryLayer>('long_term');
  const [sourceType, setSourceType] = useState<'verified' | 'retrieved' | 'inferred'>('verified');
  const [content, setContent] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [saving, setSaving] = useState(false);

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editLayer, setEditLayer] = useState<MemoryLayer>('long_term');
  const [editSourceType, setEditSourceType] = useState<'verified' | 'retrieved' | 'inferred'>(
    'verified',
  );
  const [editContent, setEditContent] = useState('');
  const [editTagsInput, setEditTagsInput] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of memories) {
      for (const t of m.tags || []) {
        const clean = t.trim();
        if (!clean) continue;
        counts.set(clean, (counts.get(clean) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 18);
  }, [memories]);

  const displayed = useMemo(() => {
    const base = semanticResults ?? memories;
    const filtered = base.filter((m) => {
      if (layerFilter !== 'all' && m.layer !== layerFilter) return false;
      if (pinnedOnly && !m.pinned) return false;
      if (selectedTag !== 'all' && !(m.tags || []).includes(selectedTag)) return false;
      return true;
    });
    // Surface pinned memories first unless user is viewing semantic similarity ranking
    if (!semanticResults) {
      return [...filtered].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
    }
    return filtered;
  }, [semanticResults, memories, layerFilter, pinnedOnly, selectedTag]);

  const pinnedCount = useMemo(() => memories.filter((m) => m.pinned).length, [memories]);

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) {
      setSemanticResults(null);
      return;
    }
    playStarkCue('activate');
    setSearching(true);
    try {
      const res = await authedFetch<{ results: MemoryRecord[] }>('/api/memory/search', {
        method: 'POST',
        body: JSON.stringify({
          query: searchQuery.trim(),
          memories: memories.map((m) => ({
            id: m.id,
            ownerId: m.ownerId,
            layer: m.layer,
            title: m.title,
            content: m.content,
            sourceType: m.sourceType,
            tags: m.tags,
            pinned: Boolean(m.pinned),
            embedding: m.embedding,
          })),
        }),
      });
      setSemanticResults(res.results);
    } catch (err) {
      pushNotification({
        title: 'Semantic search failed',
        message: err instanceof Error ? err.message : 'Unable to compute similarity',
        level: 'error',
      });
    } finally {
      setSearching(false);
    }
  };

  const handleSaveMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim() || saving) return;
    playStarkCue('confirm');
    setSaving(true);
    try {
      const embed = await authedFetch<{ embedding: number[] }>('/api/memory/embed', {
        method: 'POST',
        body: JSON.stringify({ text: `${title.trim()}\n${content.trim()}` }),
      });

      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 10);

      await createMemoryRecord({
        layer,
        title: title.trim(),
        content: content.trim(),
        sourceType,
        tags,
        embedding: embed.embedding,
      });

      setTitle('');
      setContent('');
      setTagsInput('');
      setSemanticResults(null);
      pushNotification({
        title: 'Memory stored',
        message: 'Embedded with gemini-embedding-2 and saved to Firestore.',
        level: 'success',
      });
    } catch (err) {
      pushNotification({
        title: 'Save failed',
        message: err instanceof Error ? err.message : 'Unable to save memory',
        level: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (m: MemoryRecord) => {
    playStarkCue('nav');
    setEditingId(m.id);
    setEditTitle(m.title);
    setEditLayer(m.layer);
    setEditSourceType(m.sourceType);
    setEditContent(m.content);
    setEditTagsInput((m.tags || []).join(', '));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditSaving(false);
  };

  const handleSaveEdit = async (original: MemoryRecord) => {
    if (!editTitle.trim() || !editContent.trim() || editSaving) return;
    setEditSaving(true);
    try {
      const cleanTitle = editTitle.trim();
      const cleanContent = editContent.trim();
      const tags = editTagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 10);

      const textChanged = cleanTitle !== original.title || cleanContent !== original.content;
      let embedding: number[] | undefined;
      if (textChanged) {
        const embedRes = await authedFetch<{ embedding: number[] }>('/api/memory/embed', {
          method: 'POST',
          body: JSON.stringify({ text: `${cleanTitle}\n${cleanContent}` }),
        });
        embedding = embedRes.embedding;
      }

      await updateMemoryRecord(original.id, {
        title: cleanTitle,
        content: cleanContent,
        layer: editLayer,
        sourceType: editSourceType,
        tags,
        ...(embedding ? { embedding } : {}),
      });

      setSemanticResults(null);
      setEditingId(null);
      playStarkCue('confirm');
      pushNotification({
        title: 'Memory updated',
        message: textChanged ? 'Changes saved and re-embedded.' : 'Memory metadata updated.',
        level: 'success',
      });
    } catch (err) {
      pushNotification({
        title: 'Update failed',
        message: err instanceof Error ? err.message : 'Unable to update memory',
        level: 'error',
      });
    } finally {
      setEditSaving(false);
    }
  };

  const handleTogglePin = async (m: MemoryRecord) => {
    const nextPinned = !m.pinned;
    playStarkCue('nav');
    try {
      await updateMemoryRecord(m.id, { pinned: nextPinned });
      if (semanticResults) {
        setSemanticResults((prev) =>
          prev ? prev.map((item) => (item.id === m.id ? { ...item, pinned: nextPinned } : item)) : prev,
        );
      }
      pushNotification({
        title: nextPinned ? 'Memory pinned' : 'Memory unpinned',
        message: m.title,
        level: 'info',
      });
    } catch (err) {
      pushNotification({
        title: 'Pin toggle failed',
        message: err instanceof Error ? err.message : 'Unable to update pin state',
        level: 'error',
      });
    }
  };

  const handleCopyMemory = async (m: MemoryRecord) => {
    const ok = await copyTextToClipboard(`${m.title}\n\n${m.content}`);
    if (ok) {
      setCopiedId(m.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === m.id ? null : prev)), 1500);
    }
  };

  const handleExportMemories = (format: 'md' | 'json') => {
    if (displayed.length === 0) return;
    if (format === 'json') {
      const clean = displayed.map(({ id, layer: l, title: t, content: c, sourceType: s, tags, pinned }) => ({
        id,
        layer: l,
        title: t,
        content: c,
        sourceType: s,
        tags,
        pinned: Boolean(pinned),
      }));
      downloadTextFile(
        'jarvis-memories.json',
        JSON.stringify(clean, null, 2),
        'application/json;charset=utf-8',
      );
    } else {
      const md = [
        `# JARVIS Memory Export (${displayed.length})`,
        '',
        ...displayed.map((m) =>
          [
            `## ${m.pinned ? '📌 ' : ''}${m.title}`,
            `> Layer: ${m.layer.replace('_', '-')} · Source: ${m.sourceType}${m.tags.length > 0 ? ` · Tags: ${m.tags.join(', ')}` : ''}`,
            '',
            m.content,
            '',
          ].join('\n'),
        ),
      ].join('\n');
      downloadTextFile('jarvis-memories.md', md);
    }
    pushNotification({
      title: `Exported ${displayed.length} memories`,
      message: `Saved as jarvis-memories.${format}.`,
      level: 'success',
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <form
        onSubmit={handleSaveMemory}
        className="lg:col-span-4 hud-panel rounded-xl p-5 space-y-4 h-fit"
      >
        <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
          <Plus className="w-4 h-4 text-cyan-400" />
          Store Semantic Memory
        </h2>

        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Memory title (e.g., Preferred Briefing Format)"
          className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
        />

        <div className="grid grid-cols-2 gap-3">
          <select
            value={layer}
            onChange={(e) => setLayer(e.target.value as MemoryLayer)}
            className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-2 text-xs text-slate-200"
          >
            <option value="long_term">Long-Term</option>
            <option value="short_term">Short-Term</option>
            <option value="knowledge">Knowledge</option>
          </select>

          <select
            value={sourceType}
            onChange={(e) =>
              setSourceType(e.target.value as 'verified' | 'retrieved' | 'inferred')
            }
            className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-2 text-xs text-slate-200"
          >
            <option value="verified">Verified Fact</option>
            <option value="retrieved">Retrieved Data</option>
            <option value="inferred">Inferred Assumption</option>
          </select>
        </div>

        <textarea
          rows={4}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Content to remember and vector-embed..."
          className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg p-3 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
        />

        <input
          type="text"
          value={tagsInput}
          onChange={(e) => setTagsInput(e.target.value)}
          placeholder="Comma-separated tags (optional)"
          className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs text-slate-100"
        />

        <button
          type="submit"
          disabled={saving || !title.trim() || !content.trim()}
          className="w-full py-2.5 text-sm font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50"
        >
          {saving ? 'Embedding & Storing...' : 'Save Memory'}
        </button>
      </form>

      <div className="lg:col-span-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Brain className="w-4 h-4 text-cyan-400" />
            Three-Layer Memory Store ({displayed.length})
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-[#040A16] border border-cyan-500/20 rounded-lg overflow-x-auto">
              {(['all', 'short_term', 'long_term', 'knowledge'] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLayerFilter(l)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                    layerFilter === l
                      ? 'bg-cyan-500/20 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {l === 'all' ? 'All' : l.replace('_', '-')}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setPinnedOnly((p) => !p)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                pinnedOnly
                  ? 'border-amber-400/55 bg-amber-500/18 text-amber-200'
                  : 'border-cyan-500/20 bg-[#040A16] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Pin className="w-3 h-3" />
              Pinned ({pinnedCount})
            </button>

            <button
              type="button"
              onClick={() => handleExportMemories('md')}
              disabled={displayed.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-amber-400/30 text-amber-200 hover:bg-amber-500/10 disabled:opacity-40"
              title="Export visible memories as Markdown"
            >
              <Download className="w-3 h-3" />
              .md
            </button>
            <button
              type="button"
              onClick={() => handleExportMemories('json')}
              disabled={displayed.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-cyan-500/25 text-slate-300 hover:bg-cyan-500/10 disabled:opacity-40"
              title="Export visible memories as JSON"
            >
              .json
            </button>
          </div>
        </div>

        <form onSubmit={handleSemanticSearch} className="flex gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (!e.target.value.trim()) setSemanticResults(null);
            }}
            placeholder="Semantic vector search across all memories..."
            className="flex-1 bg-[#02060D] border border-cyan-500/25 rounded-lg px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
          />
          <button
            type="submit"
            disabled={searching}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-cyan-500/25 text-slate-200 rounded-lg hover:bg-cyan-500/10 shrink-0"
          >
            <Search className="w-3.5 h-3.5" />
            {searching ? 'Ranking...' : 'Vector Search'}
          </button>
        </form>

        {/* Auto-collected tag filter chips */}
        {allTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 mr-1">
              <Tag className="w-3 h-3" />
              Tags:
            </span>
            <button
              type="button"
              onClick={() => setSelectedTag('all')}
              className={`px-2 py-0.5 rounded-full text-[11px] border transition-colors ${
                selectedTag === 'all'
                  ? 'border-cyan-400/50 bg-cyan-500/18 text-cyan-200'
                  : 'border-cyan-500/15 bg-[#02060D] text-slate-400 hover:text-slate-200'
              }`}
            >
              All
            </button>
            {allTags.map(([tag, count]) => (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTag(selectedTag === tag ? 'all' : tag)}
                className={`px-2 py-0.5 rounded-full text-[11px] border transition-colors ${
                  selectedTag === tag
                    ? 'border-amber-400/55 bg-amber-500/18 text-amber-200'
                    : 'border-cyan-500/15 bg-[#02060D] text-slate-400 hover:text-cyan-200'
                }`}
              >
                #{tag} <span className="text-slate-500">{count}</span>
              </button>
            ))}
          </div>
        )}

        {displayed.length === 0 ? (
          <div className="hud-panel rounded-xl p-8 text-center text-sm text-slate-400">
            No memories match the active filters.
          </div>
        ) : (
          <div className="space-y-3">
            {displayed.map((m) => {
              const isEditing = editingId === m.id;
              return (
                <div
                  key={m.id}
                  className={`hud-panel rounded-xl p-4 space-y-2.5 ${
                    m.pinned ? 'border-amber-400/45 shadow-[0_0_20px_rgba(251,191,36,0.08)]' : ''
                  }`}
                >
                  {isEditing ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-amber-200">Edit Memory</span>
                        <button
                          type="button"
                          onClick={cancelEdit}
                          className="p-1 text-slate-400 hover:text-slate-200"
                          aria-label="Cancel editing"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full bg-[#02060D] border border-cyan-500/30 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
                      />
                      <div className="grid grid-cols-2 gap-3">
                        <select
                          value={editLayer}
                          onChange={(e) => setEditLayer(e.target.value as MemoryLayer)}
                          className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
                        >
                          <option value="long_term">Long-Term</option>
                          <option value="short_term">Short-Term</option>
                          <option value="knowledge">Knowledge</option>
                        </select>
                        <select
                          value={editSourceType}
                          onChange={(e) =>
                            setEditSourceType(
                              e.target.value as 'verified' | 'retrieved' | 'inferred',
                            )
                          }
                          className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
                        >
                          <option value="verified">Verified Fact</option>
                          <option value="retrieved">Retrieved Data</option>
                          <option value="inferred">Inferred Assumption</option>
                        </select>
                      </div>
                      <textarea
                        rows={4}
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        className="w-full bg-[#02060D] border border-cyan-500/30 rounded-lg p-3 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
                      />
                      <input
                        type="text"
                        value={editTagsInput}
                        onChange={(e) => setEditTagsInput(e.target.value)}
                        placeholder="Comma-separated tags"
                        className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={cancelEdit}
                          className="px-3 py-1.5 text-xs rounded-lg border border-cyan-500/25 text-slate-300 hover:bg-cyan-500/10"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveEdit(m)}
                          disabled={editSaving || !editTitle.trim() || !editContent.trim()}
                          className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                        >
                          {editSaving ? 'Saving...' : 'Save Changes'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-100 flex items-center gap-1.5 flex-wrap">
                            {m.pinned && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200">
                                <Pin className="w-2.5 h-2.5" />
                                Pinned
                              </span>
                            )}
                            <span>{m.title}</span>
                          </div>
                          <div className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span>{m.layer.replace('_', '-')}</span>
                            <span>·</span>
                            <span>{m.sourceType}</span>
                            {typeof m.similarity === 'number' && (
                              <>
                                <span>·</span>
                                <span className="text-cyan-300 font-mono">
                                  {(m.similarity * 100).toFixed(1)}% match
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleTogglePin(m)}
                            className={`p-1 rounded transition-colors ${
                              m.pinned
                                ? 'text-amber-300 hover:text-amber-200'
                                : 'text-slate-500 hover:text-amber-300'
                            }`}
                            aria-label={m.pinned ? `Unpin ${m.title}` : `Pin ${m.title}`}
                            title={m.pinned ? 'Unpin memory' : 'Pin to top'}
                          >
                            {m.pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => startEdit(m)}
                            className="p-1 text-slate-500 hover:text-cyan-300"
                            aria-label={`Edit ${m.title}`}
                            title="Edit memory"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyMemory(m)}
                            className="p-1 text-slate-500 hover:text-cyan-300"
                            aria-label={`Copy ${m.title}`}
                            title="Copy memory"
                          >
                            {copiedId === m.id ? (
                              <Check className="w-4 h-4 text-emerald-300" />
                            ) : (
                              <Copy className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteMemoryRecord(m.id)}
                            className="p-1 text-slate-500 hover:text-red-400"
                            aria-label={`Delete ${m.title}`}
                            title="Delete memory"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                        {m.content}
                      </p>
                      {(m.tags || []).length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {m.tags.map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => setSelectedTag(selectedTag === tag ? 'all' : tag)}
                              className="px-2 py-0.5 rounded-full text-[10px] font-mono border border-cyan-500/20 bg-[#02060D] text-cyan-300/90 hover:border-cyan-400/45"
                            >
                              #{tag}
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

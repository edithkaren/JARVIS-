import { useState } from 'react';
import { Brain, Plus, Search, Trash2 } from 'lucide-react';
import { authedFetch } from '../../lib/apiClient';
import { createMemoryRecord, deleteMemoryRecord } from '../../lib/firestoreService';
import { playStarkCue } from '../../lib/starkSound';
import { useJarvisStore } from '../../store/useJarvisStore';
import type { MemoryLayer, MemoryRecord } from '../../types/jarvis';

interface MemoryViewProps {
  memories: MemoryRecord[];
}

export function MemoryView({ memories }: MemoryViewProps) {
  const pushNotification = useJarvisStore((s) => s.pushNotification);

  const [layerFilter, setLayerFilter] = useState<'all' | MemoryLayer>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [semanticResults, setSemanticResults] = useState<MemoryRecord[] | null>(null);

  const [title, setTitle] = useState('');
  const [layer, setLayer] = useState<MemoryLayer>('long_term');
  const [sourceType, setSourceType] = useState<'verified' | 'retrieved' | 'inferred'>('verified');
  const [content, setContent] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [saving, setSaving] = useState(false);

  const displayed = (semanticResults ?? memories).filter(
    (m) => layerFilter === 'all' || m.layer === layerFilter,
  );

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

          <div className="flex items-center gap-1 p-1 bg-[#040A16] border border-cyan-500/20 rounded-lg">
            {(['all', 'short_term', 'long_term', 'knowledge'] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLayerFilter(l)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md ${
                  layerFilter === l
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {l === 'all' ? 'All' : l.replace('_', '-')}
              </button>
            ))}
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
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-cyan-500/25 text-slate-200 rounded-lg hover:bg-cyan-500/10"
          >
            <Search className="w-3.5 h-3.5" />
            {searching ? 'Ranking...' : 'Vector Search'}
          </button>
        </form>

        {displayed.length === 0 ? (
          <div className="hud-panel rounded-xl p-8 text-center text-sm text-slate-400">
            No memories found in this layer.
          </div>
        ) : (
          <div className="space-y-3">
            {displayed.map((m) => (
              <div
                key={m.id}
                className="hud-panel rounded-xl p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-100">{m.title}</div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {m.layer.replace('_', '-')} · {m.sourceType}
                      {typeof m.similarity === 'number'
                        ? ` · similarity ${(m.similarity * 100).toFixed(1)}%`
                        : ''}
                      {m.tags.length > 0 ? ` · ${m.tags.join(', ')}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteMemoryRecord(m.id)}
                    className="p-1 text-slate-500 hover:text-red-400"
                    aria-label={`Delete ${m.title}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                  {m.content}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

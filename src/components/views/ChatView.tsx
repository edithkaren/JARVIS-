import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Search,
  Send,
  Volume2,
  X,
} from 'lucide-react';
import { SafeMarkdown } from '../SafeMarkdown';
import { authedFetch } from '../../lib/apiClient';
import { playStarkCue } from '../../lib/starkSound';
import {
  createTtsPlaybackController,
  type TtsApiResponse,
  type VoiceAudioController,
} from '../../lib/voiceAudio';
import { AGENT_CATALOG } from '../../server/agents';
import { useJarvisStore } from '../../store/useJarvisStore';
import type {
  AgentId,
  ChatAttachment,
  ChatMessageRecord,
  ConversationRecord,
  GroundingSource,
  PendingConfirmationAction,
} from '../../types/jarvis';

interface ChatViewProps {
  conversations: ConversationRecord[];
  messages: ChatMessageRecord[];
  onCreateConversation: () => Promise<string>;
  onSendMessage: (
    text: string,
    attachments: ChatAttachment[],
    preferredAgentId: AgentId | 'auto',
  ) => Promise<{
    sources: GroundingSource[];
    pendingAction: PendingConfirmationAction | null;
  }>;
  preferredVoice: string;
  voicePitch: number;
  voiceSpeed: number;
}

const PRESET_PROTOCOLS: Array<{
  label: string;
  prompt: string;
  agentId: AgentId | 'auto';
}> = [
  {
    label: 'System Brief',
    prompt: 'Give me a concise tactical briefing across my open tasks, priorities, and schedule.',
    agentId: 'personal_assistant',
  },
  {
    label: 'Inbox Triage',
    prompt: 'Summarize my recent important emails and flag anything urgent or needing a reply.',
    agentId: 'email',
  },
  {
    label: 'Day Schedule',
    prompt: 'Check my Google Calendar for today and summarize upcoming meetings and open slots.',
    agentId: 'personal_assistant',
  },
  {
    label: 'Tech Intel',
    prompt: 'Research the latest AI systems, robotics, and engineering developments from this week.',
    agentId: 'research',
  },
  {
    label: 'Code Audit',
    prompt: 'Analyze my architecture and propose concrete reliability and performance optimizations.',
    agentId: 'coding',
  },
  {
    label: 'Action Plan',
    prompt: 'Convert my current objectives into a structured step-by-step execution plan.',
    agentId: 'business',
  },
];

export function ChatView({
  conversations,
  messages,
  onCreateConversation,
  onSendMessage,
  preferredVoice,
  voicePitch,
  voiceSpeed,
}: ChatViewProps) {
  const activeConversationId = useJarvisStore((s) => s.activeConversationId);
  const setActiveConversationId = useJarvisStore((s) => s.setActiveConversationId);
  const selectedAgentId = useJarvisStore((s) => s.selectedAgentId);
  const setSelectedAgentId = useJarvisStore((s) => s.setSelectedAgentId);
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const pushNotification = useJarvisStore((s) => s.pushNotification);

  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [dictating, setDictating] = useState(false);
  const [sourcesByMsg, setSourcesByMsg] = useState<Record<string, GroundingSource[]>>({});
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioControllerRef = useRef<VoiceAudioController | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    return () => {
      audioControllerRef.current?.stop();
      audioControllerRef.current = null;
      recognitionRef.current?.stop();
      recognitionRef.current = null;
    };
  }, []);

  const handleCopyMessage = async (msg: ChatMessageRecord) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedMsgId(msg.id);
      playStarkCue('nav');
      window.setTimeout(() => setCopiedMsgId((prev) => (prev === msg.id ? null : prev)), 1500);
    } catch {
      pushNotification({
        title: 'Copy unavailable',
        message: 'Clipboard access was blocked by the browser.',
        level: 'warning',
      });
    }
  };

  const handleToggleDictation = () => {
    if (dictating) {
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      setDictating(false);
      return;
    }

    const SpeechRec =
      typeof window !== 'undefined'
        ? (window as unknown as {
            SpeechRecognition?: new () => {
              continuous: boolean;
              interimResults: boolean;
              lang: string;
              onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
              onerror: (() => void) | null;
              onend: (() => void) | null;
              start: () => void;
              stop: () => void;
            };
            webkitSpeechRecognition?: new () => {
              continuous: boolean;
              interimResults: boolean;
              lang: string;
              onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
              onerror: (() => void) | null;
              onend: (() => void) | null;
              start: () => void;
              stop: () => void;
            };
          }).SpeechRecognition ||
          (window as unknown as {
            webkitSpeechRecognition?: new () => {
              continuous: boolean;
              interimResults: boolean;
              lang: string;
              onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
              onerror: (() => void) | null;
              onend: (() => void) | null;
              start: () => void;
              stop: () => void;
            };
          }).webkitSpeechRecognition
        : undefined;

    if (!SpeechRec) {
      pushNotification({
        title: 'Voice dictation unavailable',
        message: 'This browser does not expose SpeechRecognition. Use the Voice Studio screen instead.',
        level: 'warning',
      });
      return;
    }

    const rec = new SpeechRec();
    rec.continuous = false;
    rec.interimResults = false;
    rec.lang = 'en-US';
    rec.onresult = (ev) => {
      const last = ev.results[ev.results.length - 1];
      const text = last?.[0]?.transcript?.trim();
      if (text) {
        setInput((prev) => (prev ? `${prev} ${text}` : text));
      }
    };
    rec.onerror = () => {
      setDictating(false);
      recognitionRef.current = null;
    };
    rec.onend = () => {
      setDictating(false);
      recognitionRef.current = null;
    };
    recognitionRef.current = rec;
    setDictating(true);
    playStarkCue('activate');
    rec.start();
  };

  const filteredMessages = searchQuery.trim()
    ? messages.filter((m) =>
        m.content.toLowerCase().includes(searchQuery.trim().toLowerCase()),
      )
    : messages;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 3);
    const loaded: ChatAttachment[] = [];
    for (const file of files) {
      if (file.size > 4 * 1024 * 1024) {
        pushNotification({
          title: 'Attachment skipped',
          message: `${file.name} exceeds the 4 MB limit.`,
          level: 'warning',
        });
        continue;
      }
      const buffer = await file.arrayBuffer();
      let binary = '';
      const bytes = new Uint8Array(buffer);
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      loaded.push({
        name: file.name,
        mimeType: file.type || 'text/plain',
        base64Data: btoa(binary),
      });
    }
    setAttachments((prev) => [...prev, ...loaded].slice(0, 3));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const executePrompt = async (
    rawText: string,
    files: ChatAttachment[],
    agentOverride?: AgentId | 'auto',
  ) => {
    if ((!rawText.trim() && files.length === 0) || sending || emergencyStop) return;
    playStarkCue('activate');
    setSending(true);
    try {
      const res = await onSendMessage(rawText.trim(), files, agentOverride ?? selectedAgentId);
      if (res.sources.length > 0) {
        setSourcesByMsg((prev) => ({ ...prev, latest: res.sources }));
      }
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!input.trim() && attachments.length === 0) || sending || emergencyStop) return;
    const text = input.trim();
    const files = [...attachments];
    setInput('');
    setAttachments([]);
    await executePrompt(text, files);
  };

  const handleSpeak = async (msg: ChatMessageRecord) => {
    if (speakingMsgId === msg.id) {
      audioControllerRef.current?.stop();
      audioControllerRef.current = null;
      setSpeakingMsgId(null);
      return;
    }
    audioControllerRef.current?.stop();
    audioControllerRef.current = null;
    setSpeakingMsgId(msg.id);
    try {
      const speakText = msg.content.slice(0, 1800);
      const data = await authedFetch<TtsApiResponse>('/api/voice/tts', {
        method: 'POST',
        body: JSON.stringify({
          text: speakText,
          voiceName: preferredVoice,
          voicePitch,
          voiceSpeed,
        }),
      });
      const controller = createTtsPlaybackController(
        data,
        speakText,
        voiceSpeed,
        voicePitch,
        {
          onEnded: () => {
            audioControllerRef.current = null;
            setSpeakingMsgId(null);
          },
          onError: () => {
            audioControllerRef.current = null;
            setSpeakingMsgId(null);
          },
        },
      );
      audioControllerRef.current = controller;
      await controller.play();
    } catch (err) {
      audioControllerRef.current = null;
      setSpeakingMsgId(null);
      pushNotification({
        title: 'Speech playback error',
        message: err instanceof Error ? err.message : 'Unable to synthesize speech.',
        level: 'error',
      });
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 h-[calc(100vh-11.5rem)] min-h-[520px]">
      {/* Thread Sidebar (compact horizontal rail on mobile) */}
      <div className="lg:col-span-3 hud-panel rounded-xl p-3 lg:p-4 flex flex-col gap-2.5 lg:gap-3 overflow-hidden max-h-40 lg:max-h-none">
        <button
          type="button"
          onClick={() => {
            playStarkCue('nav');
            void onCreateConversation();
          }}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 transition-colors"
        >
          <Plus className="w-4 h-4" />
          New Conversation
        </button>

        <div className="text-xs font-medium text-slate-400 pt-1">Recent Threads</div>
        <div className="flex-1 overflow-y-auto space-y-1">
          {conversations.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">No conversations yet.</p>
          ) : (
            conversations.map((conv) => {
              const active = conv.id === activeConversationId;
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setActiveConversationId(conv.id);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors ${
                    active
                      ? 'bg-cyan-500/10 border-cyan-500/35 text-slate-100'
                      : 'border-transparent hover:bg-cyan-500/5 text-slate-300'
                  }`}
                >
                  <div className="text-xs font-medium truncate">{conv.title}</div>
                  <div className="text-[11px] text-slate-500 truncate mt-0.5">
                    {conv.lastMessagePreview}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Main Conversation Stream */}
      <div className="lg:col-span-9 hud-panel rounded-xl flex flex-col overflow-hidden min-h-0">
        <div className="px-4 py-3 border-b border-cyan-500/15 flex flex-wrap items-center justify-between gap-2.5">
          <div className="text-sm font-semibold text-slate-100">Intelligence Stream</div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search chat..."
                aria-label="Search messages in conversation"
                className="w-36 sm:w-44 bg-[#02060D] border border-cyan-500/20 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>
            <label htmlFor="agent-router" className="hidden sm:inline text-xs text-slate-400">
              Agent:
            </label>
            <select
              id="agent-router"
              value={selectedAgentId}
              onChange={(e) => setSelectedAgentId(e.target.value as AgentId | 'auto')}
              className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
            >
              <option value="auto">Auto Orchestrator</option>
              {AGENT_CATALOG.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div ref={scrollRef} className="flex-1 overflow-y-auto p-5 space-y-5">
          {filteredMessages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-2">
              <h3 className="text-base font-semibold text-slate-200">
                {searchQuery.trim() ? 'No matching messages' : 'Start a Multimodal Session'}
              </h3>
              <p className="text-sm text-slate-400">
                {searchQuery.trim()
                  ? `No messages matched "${searchQuery.trim()}". Clear the filter to view the full thread.`
                  : 'Ask JARVIS to plan tasks, research live topics, review screenshots or CSV files, or draft emails and calendar events with confirmation gates.'}
              </p>
            </div>
          ) : (
            filteredMessages.map((msg, idx) => {
              const isUser = msg.role === 'user';
              const isLatestAssistant = !isUser && idx === filteredMessages.length - 1 && !searchQuery.trim();
              const sources = isLatestAssistant ? sourcesByMsg.latest || [] : [];
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-3xl w-fit rounded-xl px-4 py-3 text-sm leading-relaxed ${
                      isUser
                        ? 'bg-cyan-500/15 border border-cyan-400/35 text-slate-100 whitespace-pre-wrap'
                        : 'bg-[#02060D] border border-cyan-500/20 text-slate-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-1.5 text-xs text-slate-400">
                      <span>
                        {isUser ? 'You' : msg.agentId.replace('_', ' ')} · {msg.epistemicLabel}
                      </span>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => void handleCopyMessage(msg)}
                          className="inline-flex items-center gap-1 text-slate-400 hover:text-cyan-200"
                          title="Copy message"
                        >
                          {copiedMsgId === msg.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span className="hidden sm:inline">
                            {copiedMsgId === msg.id ? 'Copied' : 'Copy'}
                          </span>
                        </button>
                        {!isUser && (
                          <button
                            type="button"
                            onClick={() => handleSpeak(msg)}
                            className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">
                              {speakingMsgId === msg.id ? 'Speaking...' : 'Read Aloud'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                    {isUser ? <div>{msg.content}</div> : <SafeMarkdown content={msg.content} />}

                    {sources.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-slate-800 space-y-1">
                        <div className="text-xs font-medium text-slate-400">Verified Sources</div>
                        <div className="flex flex-wrap gap-3">
                          {sources.map((src) => (
                            <a
                              key={src.uri}
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:underline"
                            >
                              {src.title}
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          {sending && (
            <div className="text-xs font-mono text-cyan-300">
              Orchestrating specialized agent and retrieving memory context...
            </div>
          )}
        </div>

        {/* Composer */}
        <form onSubmit={handleSubmit} className="p-4 border-t border-cyan-500/15 space-y-2.5">
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {attachments.map((att, i) => (
                <div
                  key={`${att.name}_${i}`}
                  className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border border-cyan-500/25 bg-[#02060D] text-xs text-slate-300"
                >
                  <span className="truncate max-w-44">{att.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((_, idx) => idx !== i))}
                    className="text-slate-400 hover:text-slate-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,audio/*,.txt,.csv,.json,.md"
              multiple
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={emergencyStop || sending}
              title="Attach image, audio, CSV, JSON, or document"
              className="p-2.5 rounded-lg border border-cyan-500/25 text-slate-300 hover:bg-cyan-500/10 transition-colors shrink-0"
            >
              <Paperclip className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleToggleDictation}
              disabled={emergencyStop || sending}
              title={dictating ? 'Stop voice dictation' : 'Dictate message with microphone'}
              aria-label={dictating ? 'Stop voice dictation' : 'Dictate message'}
              className={`p-2.5 rounded-lg border transition-colors shrink-0 ${
                dictating
                  ? 'border-rose-400/60 bg-rose-500/20 text-rose-200 animate-pulse'
                  : 'border-cyan-500/25 text-slate-300 hover:bg-cyan-500/10'
              }`}
            >
              {dictating ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={emergencyStop || sending}
              placeholder={
                emergencyStop
                  ? 'Emergency stop active — resume operations to chat'
                  : dictating
                    ? 'Listening for dictation...'
                    : 'Message JARVIS or drop a file...'
              }
              className="flex-1 min-w-0 bg-[#02060D] border border-cyan-500/25 rounded-lg px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={emergencyStop || sending || (!input.trim() && attachments.length === 0)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50 transition-colors shrink-0"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          </div>

          {/* Quick Preset Protocol Chips */}
          <div
            role="group"
            aria-label="Quick preset JARVIS protocols"
            className="flex flex-wrap items-center gap-2 pt-0.5"
          >
            <span className="text-[11px] font-mono text-slate-500 mr-0.5 whitespace-nowrap">
              Protocols:
            </span>
            {PRESET_PROTOCOLS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={emergencyStop || sending}
                onClick={() => void executePrompt(preset.prompt, [], preset.agentId)}
                className="px-2.5 py-1 text-xs font-medium rounded-md border border-cyan-500/20 bg-[#02060D] text-slate-300 hover:border-cyan-400/55 hover:text-cyan-200 hover:bg-cyan-500/10 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </form>
      </div>
    </div>
  );
}

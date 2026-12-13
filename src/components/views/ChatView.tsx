import { useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Paperclip,
  Plus,
  Send,
  Volume2,
  X,
} from 'lucide-react';
import { authedFetch } from '../../lib/apiClient';
import { playStarkCue } from '../../lib/starkSound';
import { createVoiceAudioController, type VoiceAudioController } from '../../lib/voiceAudio';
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
  const [sourcesByMsg, setSourcesByMsg] = useState<Record<string, GroundingSource[]>>({});
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioControllerRef = useRef<VoiceAudioController | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    return () => {
      audioControllerRef.current?.stop();
      audioControllerRef.current = null;
    };
  }, []);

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
      const data = await authedFetch<{ audioBase64: string }>('/api/voice/tts', {
        method: 'POST',
        body: JSON.stringify({
          text: msg.content.slice(0, 1800),
          voiceName: preferredVoice,
          voicePitch,
          voiceSpeed,
        }),
      });
      const controller = createVoiceAudioController(data.audioBase64, voiceSpeed, {
        onEnded: () => {
          audioControllerRef.current = null;
          setSpeakingMsgId(null);
        },
        onError: () => {
          audioControllerRef.current = null;
          setSpeakingMsgId(null);
        },
      });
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
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-[calc(100vh-10.5rem)] min-h-[520px]">
      {/* Thread Sidebar */}
      <div className="lg:col-span-3 hud-panel rounded-xl p-4 flex flex-col gap-3 overflow-hidden">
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
      <div className="lg:col-span-9 hud-panel rounded-xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-cyan-500/15 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-semibold text-slate-100">Intelligence Stream</div>
          <div className="flex items-center gap-2">
            <label htmlFor="agent-router" className="text-xs text-slate-400">
              Agent Route:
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
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-2">
              <h3 className="text-base font-semibold text-slate-200">
                Start a Multimodal Session
              </h3>
              <p className="text-sm text-slate-400">
                Ask JARVIS to plan tasks, research live topics, review screenshots or CSV files, or
                draft emails and calendar events with confirmation gates.
              </p>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const isUser = msg.role === 'user';
              const isLatestAssistant = !isUser && idx === messages.length - 1;
              const sources = isLatestAssistant ? sourcesByMsg.latest || [] : [];
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-3xl rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                      isUser
                        ? 'bg-cyan-500/15 border border-cyan-400/35 text-slate-100'
                        : 'bg-[#02060D] border border-cyan-500/20 text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4 mb-1.5 text-xs text-slate-400">
                      <span>
                        {isUser ? 'You' : msg.agentId.replace('_', ' ')} · {msg.epistemicLabel}
                      </span>
                      {!isUser && (
                        <button
                          type="button"
                          onClick={() => handleSpeak(msg)}
                          className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          {speakingMsgId === msg.id ? 'Speaking...' : 'Read Aloud'}
                        </button>
                      )}
                    </div>
                    <div>{msg.content}</div>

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
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={emergencyStop || sending}
              placeholder={
                emergencyStop
                  ? 'Emergency stop active — resume operations to chat'
                  : 'Message JARVIS or drop a file...'
              }
              className="flex-1 bg-[#02060D] border border-cyan-500/25 rounded-lg px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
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

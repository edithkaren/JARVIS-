import { useState } from 'react';
import {
  Calendar,
  CheckSquare,
  FolderOpen,
  Mail,
  MessageSquare,
  RefreshCw,
  Reply,
  Send,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { authedFetch } from '../../lib/apiClient';
import { playStarkCue } from '../../lib/starkSound';
import { useJarvisStore } from '../../store/useJarvisStore';

interface GmailMessage {
  id: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
}

interface CalendarEvent {
  id: string;
  summary?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  htmlLink?: string;
}

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

interface IntegrationsViewProps {
  onConnectWorkspace: () => Promise<void>;
  onResetGoogleSignIn: () => Promise<void>;
  onSendToChat?: (prompt: string) => void;
  onCreateTask?: (title: string, description: string) => Promise<void>;
}

const EXTERNAL_CATALOG = [
  { name: 'Microsoft 365 (Outlook, OneDrive, Calendar)', category: 'Productivity', requirement: 'Requires Microsoft Entra ID OAuth credentials' },
  { name: 'Notion Workspace', category: 'Knowledge', requirement: 'Requires Notion Integration Token / OAuth' },
  { name: 'Slack & Discord', category: 'Messaging', requirement: 'Requires Bot OAuth Token' },
  { name: 'GitHub Repositories', category: 'Developer Tools', requirement: 'Requires GitHub OAuth App credentials' },
  { name: 'Trello Boards', category: 'Project Tracking', requirement: 'Requires Trello API Key & Token' },
  { name: 'n8n Workflow Engine', category: 'Automation', requirement: 'Requires n8n Instance URL & Webhook Key' },
  { name: 'Telegram & WhatsApp Business Cloud', category: 'Communication', requirement: 'Requires Meta / Telegram Bot Token' },
];

export function IntegrationsView({
  onConnectWorkspace,
  onResetGoogleSignIn,
  onSendToChat,
  onCreateTask,
}: IntegrationsViewProps) {
  const workspaceAuthorized = useJarvisStore((s) => s.workspaceAuthorized);
  const setPendingAction = useJarvisStore((s) => s.setPendingAction);
  const pushNotification = useJarvisStore((s) => s.pushNotification);

  const [tab, setTab] = useState<'gmail' | 'calendar' | 'drive' | 'external'>('gmail');
  const [loading, setLoading] = useState(false);
  const [emails, setEmails] = useState<GmailMessage[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [files, setFiles] = useState<DriveFile[]>([]);
  const [previewTitle, setPreviewTitle] = useState('');
  const [previewBody, setPreviewBody] = useState('');

  // Compose Email draft
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  // Create Calendar Event draft
  const [eventSummary, setEventSummary] = useState('');
  const [eventStart, setEventStart] = useState('');
  const [eventEnd, setEventEnd] = useState('');

  const loadGmail = async () => {
    setLoading(true);
    try {
      const data = await authedFetch<{ messages: GmailMessage[] }>('/api/workspace/gmail/messages');
      setEmails(data.messages);
    } catch (err) {
      pushNotification({
        title: 'Gmail fetch error',
        message: err instanceof Error ? err.message : 'Unable to load Gmail',
        level: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  const loadCalendar = async () => {
    setLoading(true);
    try {
      const data = await authedFetch<{ events: CalendarEvent[] }>('/api/workspace/calendar/events');
      setEvents(data.events);
    } catch (err) {
      pushNotification({
        title: 'Calendar fetch error',
        message: err instanceof Error ? err.message : 'Unable to load Calendar',
        level: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  const loadDrive = async () => {
    setLoading(true);
    try {
      const data = await authedFetch<{ files: DriveFile[] }>('/api/workspace/drive/files');
      setFiles(data.files);
    } catch (err) {
      pushNotification({
        title: 'Drive fetch error',
        message: err instanceof Error ? err.message : 'Unable to load Drive files',
        level: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleOpenDriveFile = async (file: DriveFile) => {
    setPreviewTitle(file.name);
    setPreviewBody('Loading file content...');
    try {
      if (file.mimeType === 'application/vnd.google-apps.document') {
        const doc = await authedFetch<{
          body?: { content?: Array<{ paragraph?: { elements?: Array<{ textRun?: { content?: string } }> } }> };
        }>(`/api/workspace/docs/read?documentId=${encodeURIComponent(file.id)}`);
        const text =
          doc.body?.content
            ?.map((c) => c.paragraph?.elements?.map((el) => el.textRun?.content || '').join('') || '')
            .join('') || 'Empty document';
        setPreviewBody(text.slice(0, 8000));
      } else if (file.mimeType === 'application/vnd.google-apps.spreadsheet') {
        const sheet = await authedFetch<{ sheetName: string; values: unknown[][] }>(
          `/api/workspace/sheets/read?spreadsheetId=${encodeURIComponent(file.id)}`,
        );
        setPreviewBody(
          `Sheet: ${sheet.sheetName}\n` +
            sheet.values.map((row) => row.join(' | ')).join('\n'),
        );
      } else {
        setPreviewBody(`MIME Type: ${file.mimeType}\nModified: ${file.modifiedTime || 'Unknown'}`);
      }
    } catch (err) {
      setPreviewBody(err instanceof Error ? err.message : 'Unable to read file');
    }
  };

  const handleRequestSendEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!to.trim() || !subject.trim() || !body.trim()) return;
    setPendingAction({
      id: `email_${Date.now()}`,
      actionType: 'send_email',
      title: 'Send Email via Gmail',
      description: `JARVIS will send an email from your connected Gmail account to ${to.trim()}.`,
      riskLevel: 'high',
      payload: { to: to.trim(), subject: subject.trim(), body: body.trim() },
    });
  };

  const handleRequestCreateEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventSummary.trim() || !eventStart.trim()) return;
    setPendingAction({
      id: `cal_${Date.now()}`,
      actionType: 'create_calendar_event',
      title: 'Create Google Calendar Event',
      description: `JARVIS will schedule "${eventSummary.trim()}" on your primary Google Calendar.`,
      riskLevel: 'medium',
      payload: {
        summary: eventSummary.trim(),
        startIso: new Date(eventStart).toISOString(),
        endIso: eventEnd ? new Date(eventEnd).toISOString() : new Date(new Date(eventStart).getTime() + 3600000).toISOString(),
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* Authorization Banner */}
      <div className="hud-panel rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            Google Workspace (Gmail · Calendar · Drive · Docs · Sheets)
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {workspaceAuthorized
              ? 'Authorized via in-memory OAuth session token. External writes require explicit confirmation.'
              : 'Authorize Google Workspace to read real emails, calendar events, Drive files, Docs, and Sheets.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              playStarkCue('activate');
              void onConnectWorkspace();
            }}
            className="px-4 py-2 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 transition-colors whitespace-nowrap"
          >
            {workspaceAuthorized ? 'Refresh Workspace Token' : 'Authorize Google Workspace'}
          </button>
          <button
            type="button"
            onClick={() => {
              void onResetGoogleSignIn();
            }}
            className="px-3.5 py-2 text-xs font-medium border border-cyan-500/30 text-slate-200 rounded-lg hover:bg-cyan-500/10 transition-colors whitespace-nowrap"
          >
            Reset Google Sign-In
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 p-1 bg-[#040A16] border border-cyan-500/20 rounded-lg w-fit">
        {(
          [
            { id: 'gmail', label: 'Gmail', icon: Mail },
            { id: 'calendar', label: 'Google Calendar', icon: Calendar },
            { id: 'drive', label: 'Drive · Docs · Sheets', icon: FolderOpen },
            { id: 'external', label: 'External Services', icon: ShieldAlert },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                playStarkCue('nav');
                setTab(item.id);
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md transition-colors ${
                active
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'gmail' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 hud-panel rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">Inbox Messages</h3>
              <div className="flex items-center gap-2">
                {onSendToChat && emails.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      playStarkCue('activate');
                      const digest = emails
                        .slice(0, 8)
                        .map((m) => `- From ${m.from} | Subject: ${m.subject} | ${m.snippet}`)
                        .join('\n');
                      onSendToChat(
                        `Triage these recent Gmail messages by urgency, list action items, and draft short reply ideas:\n\n${digest}`,
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-amber-400/40 bg-amber-500/12 rounded-lg text-amber-200 hover:bg-amber-500/20"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Triage All
                  </button>
                )}
                <button
                  type="button"
                  disabled={!workspaceAuthorized || loading}
                  onClick={() => {
                    playStarkCue('activate');
                    void loadGmail();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-cyan-500/25 rounded-lg text-slate-200 hover:bg-cyan-500/10 disabled:opacity-40"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {loading ? 'Loading...' : 'Sync Gmail'}
                </button>
              </div>
            </div>
            {emails.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">
                {workspaceAuthorized
                  ? 'Click Sync Gmail to fetch your latest messages.'
                  : 'Authorize Google Workspace above to load Gmail messages.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {emails.map((m) => {
                  const emailMatch = m.from.match(/<([^>]+)>/);
                  const replyAddr = emailMatch ? emailMatch[1] : m.from;
                  return (
                    <div key={m.id} className="py-3 space-y-2">
                      <div className="space-y-0.5">
                        <div className="text-sm font-medium text-slate-100">{m.subject}</div>
                        <div className="text-xs text-slate-400">
                          {m.from} · {m.date}
                        </div>
                        <p className="text-xs text-slate-400 line-clamp-2">{m.snippet}</p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            playStarkCue('nav');
                            setTo(replyAddr);
                            setSubject(m.subject.startsWith('Re:') ? m.subject : `Re: ${m.subject}`);
                            setBody(`Hi,\n\nRegarding "${m.subject}" — `);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-cyan-500/25 bg-[#02060D] text-cyan-200 hover:bg-cyan-500/10"
                        >
                          <Reply className="w-3 h-3" />
                          Draft Reply
                        </button>
                        {onSendToChat && (
                          <button
                            type="button"
                            onClick={() => {
                              playStarkCue('activate');
                              onSendToChat(
                                `Summarize this email and suggest a concise professional reply:\nFrom: ${m.from}\nSubject: ${m.subject}\nSnippet: ${m.snippet}`,
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-cyan-500/20 bg-[#02060D] text-slate-300 hover:border-cyan-400/45 hover:text-cyan-200"
                          >
                            <MessageSquare className="w-3 h-3" />
                            Summarize
                          </button>
                        )}
                        {onCreateTask && (
                          <button
                            type="button"
                            onClick={() => {
                              playStarkCue('confirm');
                              void onCreateTask(
                                `Reply: ${m.subject}`,
                                `From ${m.from} (${m.date}) — ${m.snippet}`,
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-emerald-500/25 bg-[#02060D] text-emerald-200 hover:bg-emerald-500/10"
                          >
                            <CheckSquare className="w-3 h-3" />
                            Add Task
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <form
            onSubmit={handleRequestSendEmail}
            className="lg:col-span-5 hud-panel rounded-xl p-5 space-y-3 h-fit"
          >
            <h3 className="text-sm font-semibold text-slate-100">
              Compose Email (Confirmation Gated)
            </h3>
            <input
              type="email"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="Recipient email"
              className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
            />
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject"
              className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
            />
            <textarea
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Message body..."
              className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg p-3 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={!workspaceAuthorized || !to.trim() || !subject.trim() || !body.trim()}
              className="w-full inline-flex items-center justify-center gap-2 py-2 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-40"
            >
              <Send className="w-3.5 h-3.5" />
              Review & Confirm Send
            </button>
          </form>
        </div>
      )}

      {tab === 'calendar' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 hud-panel rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">Upcoming Calendar Events</h3>
              <button
                type="button"
                disabled={!workspaceAuthorized || loading}
                onClick={() => {
                  playStarkCue('activate');
                  void loadCalendar();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-cyan-500/25 rounded-lg text-slate-200 hover:bg-cyan-500/10 disabled:opacity-40"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {loading ? 'Loading...' : 'Sync Calendar'}
              </button>
            </div>
            {events.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">
                {workspaceAuthorized
                  ? 'Click Sync Calendar to fetch upcoming events.'
                  : 'Authorize Google Workspace above to load Calendar events.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {events.map((ev) => {
                  const title = ev.summary || '(Untitled Event)';
                  const when = ev.start?.dateTime || ev.start?.date || 'Unscheduled';
                  return (
                    <div key={ev.id} className="py-3 space-y-2">
                      <div className="space-y-0.5">
                        <div className="text-sm font-medium text-slate-100">{title}</div>
                        <div className="text-xs font-mono text-slate-400">{when}</div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {onSendToChat && (
                          <button
                            type="button"
                            onClick={() => {
                              playStarkCue('activate');
                              onSendToChat(
                                `Prepare a sharp meeting prep brief, key talking points, and checklist for "${title}" scheduled at ${when}.`,
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-cyan-500/20 bg-[#02060D] text-cyan-200 hover:bg-cyan-500/10"
                          >
                            <Sparkles className="w-3 h-3" />
                            Prep Brief
                          </button>
                        )}
                        {onCreateTask && (
                          <button
                            type="button"
                            onClick={() => {
                              playStarkCue('confirm');
                              void onCreateTask(`Prep: ${title}`, `Scheduled for ${when}`);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-emerald-500/25 bg-[#02060D] text-emerald-200 hover:bg-emerald-500/10"
                          >
                            <CheckSquare className="w-3 h-3" />
                            Add Task
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <form
            onSubmit={handleRequestCreateEvent}
            className="lg:col-span-5 hud-panel rounded-xl p-5 space-y-3 h-fit"
          >
            <h3 className="text-sm font-semibold text-slate-100">
              Schedule Event (Confirmation Gated)
            </h3>
            <input
              type="text"
              value={eventSummary}
              onChange={(e) => setEventSummary(e.target.value)}
              placeholder="Event title"
              className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
            />
            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Start Time</label>
              <input
                type="datetime-local"
                value={eventStart}
                onChange={(e) => setEventStart(e.target.value)}
                className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">End Time</label>
              <input
                type="datetime-local"
                value={eventEnd}
                onChange={(e) => setEventEnd(e.target.value)}
                className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
              />
            </div>
            <button
              type="submit"
              disabled={!workspaceAuthorized || !eventSummary.trim() || !eventStart.trim()}
              className="w-full py-2 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-40"
            >
              Review & Confirm Event
            </button>
          </form>
        </div>
      )}

      {tab === 'drive' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 hud-panel rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">Recent Drive Files</h3>
              <button
                type="button"
                disabled={!workspaceAuthorized || loading}
                onClick={() => {
                  playStarkCue('activate');
                  void loadDrive();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-cyan-500/25 rounded-lg text-slate-200 hover:bg-cyan-500/10 disabled:opacity-40"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {loading ? 'Loading...' : 'Sync Drive'}
              </button>
            </div>
            {files.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">
                {workspaceAuthorized
                  ? 'Click Sync Drive to list recent files, Docs, and Sheets.'
                  : 'Authorize Google Workspace above to browse Drive.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {files.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => handleOpenDriveFile(f)}
                    className="w-full text-left py-2.5 hover:bg-cyan-500/5 px-2 rounded transition-colors"
                  >
                    <div className="text-sm font-medium text-slate-100 truncate">{f.name}</div>
                    <div className="text-xs text-slate-500 truncate">{f.mimeType}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-6 hud-panel rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-100">
              {previewTitle || 'Docs / Sheets Content Preview'}
            </h3>
            <pre className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-4 text-xs font-mono text-slate-300 whitespace-pre-wrap max-h-96 overflow-y-auto">
              {previewBody || 'Select a Google Doc or Sheet from the list to inspect its live contents.'}
            </pre>
          </div>
        </div>
      )}

      {tab === 'external' && (
        <div className="hud-panel rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Additional Service Connectors
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              These integrations are never simulated. Connect them by configuring their respective
              provider OAuth applications or API credentials in your environment.
            </p>
          </div>

          <div className="divide-y divide-slate-800/80">
            {EXTERNAL_CATALOG.map((svc) => (
              <div key={svc.name} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-medium text-slate-200">{svc.name}</div>
                  <div className="text-slate-500">{svc.category}</div>
                </div>
                <span className="text-amber-400 font-medium">{svc.requirement}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

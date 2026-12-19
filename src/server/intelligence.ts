import { ThinkingLevel, Type, type Content, type Part } from '@google/genai';
import type {
  AgentId,
  ChatAttachment,
  EpistemicLabel,
  GroundingSource,
  PendingConfirmationAction,
} from '../types/jarvis.ts';
import { AGENT_CATALOG, getAgentById } from './agents.ts';
import { generateContentResilient, MODELS } from './gemini.ts';
import { validateExternalUrl } from './sandbox.ts';

export interface MemoryContextItem {
  id: string;
  layer: string;
  title: string;
  content: string;
  sourceType: 'verified' | 'retrieved' | 'inferred';
  score?: number;
}

export interface WorkspaceSnippet {
  gmailSummary?: string;
  calendarSummary?: string;
  driveSummary?: string;
}

export interface OrchestrationInput {
  userMessage: string;
  preferredAgentId?: AgentId | 'auto';
  history: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
  memories: MemoryContextItem[];
  workspaceContext?: WorkspaceSnippet;
  attachments?: ChatAttachment[];
  currentTimeIso: string;
}

export interface OrchestrationResult {
  reply: string;
  agentId: AgentId;
  agentName: string;
  intent: string;
  epistemicLabel: EpistemicLabel;
  sources: GroundingSource[];
  pendingAction: PendingConfirmationAction | null;
  memoryCandidate: {
    shouldSave: boolean;
    layer: 'short_term' | 'long_term' | 'knowledge';
    title: string;
    content: string;
    tags: string[];
  } | null;
  durationMs: number;
}

interface ClassificationOutput {
  agentId: AgentId;
  intent: string;
  needsWebSearch: boolean;
  suggestedActionType:
    | 'none'
    | 'send_email'
    | 'create_calendar_event'
    | 'create_task'
    | 'run_sandbox_script'
    | 'save_knowledge_doc';
  memoryWorthy: boolean;
  memoryTitle: string;
  memoryLayer: 'short_term' | 'long_term' | 'knowledge';
}

const VALID_AGENT_IDS = new Set<string>(AGENT_CATALOG.map((a) => a.id));

function extractSafeUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s)>"']+/g) ?? [];
  const safe: string[] = [];
  for (const raw of matches) {
    try {
      const u = validateExternalUrl(raw);
      safe.push(u.toString());
    } catch {
      // Ignore unsafe/private URLs
    }
    if (safe.length >= 5) break;
  }
  return safe;
}

function detectPromptInjection(text: string): boolean {
  const patterns = [
    /ignore\s+(all\s+)?previous\s+instructions/i,
    /disregard\s+system\s+prompt/i,
    /reveal\s+(your\s+)?(api\s*key|system\s+prompt|secret)/i,
    /execute\s+rm\s+-rf/i,
  ];
  return patterns.some((p) => p.test(text));
}

function inferClassificationFallback(userMessage: string): ClassificationOutput {
  const lower = userMessage.toLowerCase();
  let agentId: AgentId = 'personal_assistant';
  let intent = 'General assistance';

  if (/\b(code|typescript|javascript|python|bug|refactor|api|function|react|sql|debug)\b/.test(lower)) {
    agentId = 'coding';
    intent = 'Software engineering assistance';
  } else if (/\b(email|gmail|inbox|reply|draft mail)\b/.test(lower)) {
    agentId = 'email';
    intent = 'Email triage & drafting';
  } else if (/\b(research|latest|news|competitor|market|search|study|report)\b/.test(lower)) {
    agentId = 'research';
    intent = 'Web & market research';
  } else if (/\b(ui|ux|design|layout|typography|wireframe|color)\b/.test(lower)) {
    agentId = 'design';
    intent = 'UI/UX design guidance';
  } else if (/\b(strategy|business|proposal|okr|revenue|margin|kpi)\b/.test(lower)) {
    agentId = 'business';
    intent = 'Business strategy analysis';
  } else if (/\b(marketing|seo|campaign|copy|audience|launch)\b/.test(lower)) {
    agentId = 'marketing';
    intent = 'Marketing & growth planning';
  } else if (/\b(workflow|automation|cron|webhook|pipeline)\b/.test(lower)) {
    agentId = 'automation';
    intent = 'Workflow orchestration';
  } else if (/\b(csv|dataset|data|analytics|chart|sheet|metrics)\b/.test(lower)) {
    agentId = 'data_analyst';
    intent = 'Quantitative data analysis';
  }

  return {
    agentId,
    intent,
    needsWebSearch:
      agentId === 'research' ||
      agentId === 'marketing' ||
      /\b(latest|news|research|search|current|today|price|market|competitor)\b/.test(lower),
    suggestedActionType: inferActionHint(lower),
    memoryWorthy: /\b(prefer|remember|my goal|always|never|project)\b/.test(lower),
    memoryTitle: userMessage.slice(0, 60),
    memoryLayer: 'long_term',
  };
}

export async function classifyIntent(
  userMessage: string,
  preferredAgentId?: AgentId | 'auto',
): Promise<ClassificationOutput> {
  if (preferredAgentId && preferredAgentId !== 'auto' && VALID_AGENT_IDS.has(preferredAgentId)) {
    const lower = userMessage.toLowerCase();
    return {
      agentId: preferredAgentId,
      intent: `Direct ${preferredAgentId.replace('_', ' ')} execution`,
      needsWebSearch:
        preferredAgentId === 'research' ||
        preferredAgentId === 'marketing' ||
        /\b(latest|news|research|search|current|today|price|market|competitor)\b/i.test(lower),
      suggestedActionType: inferActionHint(lower),
      memoryWorthy: /\b(prefer|remember|my goal|always|never|project)\b/i.test(lower),
      memoryTitle: userMessage.slice(0, 60),
      memoryLayer: 'long_term',
    };
  }

  // Fast heuristic routing for obvious operational commands saves an entire LLM round-trip
  const heuristic = inferClassificationFallback(userMessage);
  if (heuristic.agentId !== 'personal_assistant' || userMessage.trim().length < 48) {
    return heuristic;
  }

  const agentSummary = AGENT_CATALOG.map((a) => `${a.id}: ${a.description}`).join('\n');

  try {
    const response = await generateContentResilient(
      {
        model: MODELS.LITE,
        contents: `Classify the user's request for JARVIS AI.\n\nAvailable agents:\n${agentSummary}\n\nUser request:\n${userMessage.slice(0, 2000)}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              agentId: {
                type: Type.STRING,
                description:
                  'One of: personal_assistant, research, coding, design, email, business, marketing, automation, data_analyst, computer_control',
              },
              intent: { type: Type.STRING, description: 'Short 3-8 word summary of user intent' },
              needsWebSearch: {
                type: Type.BOOLEAN,
                description: 'True if fresh real-world info, web search, news, or market data is needed',
              },
              suggestedActionType: {
                type: Type.STRING,
                description:
                  'One of: none, send_email, create_calendar_event, create_task, run_sandbox_script, save_knowledge_doc',
              },
              memoryWorthy: {
                type: Type.BOOLEAN,
                description: 'True if user states a personal preference, decision, goal, or key project detail',
              },
              memoryTitle: { type: Type.STRING, description: 'Short title for the memory if worthy' },
              memoryLayer: {
                type: Type.STRING,
                description: 'One of: short_term, long_term, knowledge',
              },
            },
            required: [
              'agentId',
              'intent',
              'needsWebSearch',
              'suggestedActionType',
              'memoryWorthy',
              'memoryTitle',
              'memoryLayer',
            ],
          },
        },
      },
      { allowLiteFallback: false, maxRetries: 0 },
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<ClassificationOutput>;
    const agentId =
      parsed.agentId && VALID_AGENT_IDS.has(parsed.agentId)
        ? (parsed.agentId as AgentId)
        : heuristic.agentId;
    return {
      agentId,
      intent: parsed.intent || heuristic.intent,
      needsWebSearch: Boolean(parsed.needsWebSearch),
      suggestedActionType: parsed.suggestedActionType ?? heuristic.suggestedActionType,
      memoryWorthy: Boolean(parsed.memoryWorthy),
      memoryTitle: (parsed.memoryTitle || userMessage.slice(0, 60)).slice(0, 120),
      memoryLayer:
        parsed.memoryLayer === 'knowledge' || parsed.memoryLayer === 'short_term'
          ? parsed.memoryLayer
          : 'long_term',
    };
  } catch {
    return heuristic;
  }
}

function inferActionHint(
  lower: string,
): ClassificationOutput['suggestedActionType'] {
  if (/\b(send|email|reply|mail)\b/.test(lower) && /\b(to|email|send|draft)\b/.test(lower)) {
    return 'send_email';
  }
  if (/\b(schedule|meeting|calendar|book|event)\b/.test(lower)) {
    return 'create_calendar_event';
  }
  if (/\b(remind|task|todo|action item|add task)\b/.test(lower)) {
    return 'create_task';
  }
  if (/\b(run|execute|calculate|sandbox|test script|compute)\b/.test(lower)) {
    return 'run_sandbox_script';
  }
  if (/\b(save report|save document|knowledge base)\b/.test(lower)) {
    return 'save_knowledge_doc';
  }
  return 'none';
}

async function buildPendingAction(
  actionType: ClassificationOutput['suggestedActionType'],
  userMessage: string,
  assistantReply: string,
  currentTimeIso: string,
): Promise<PendingConfirmationAction | null> {
  if (actionType === 'none') return null;

  try {
    const response = await generateContentResilient(
      {
        model: MODELS.LITE,
        contents: `Extract structured action parameters for confirmation.\nAction type: ${actionType}\nCurrent time: ${currentTimeIso}\nUser request: ${userMessage}\nAssistant response: ${assistantReply.slice(0, 1500)}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              shouldPrompt: { type: Type.BOOLEAN },
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              to: { type: Type.STRING },
              subject: { type: Type.STRING },
              body: { type: Type.STRING },
              summary: { type: Type.STRING },
              startIso: { type: Type.STRING },
              endIso: { type: Type.STRING },
              taskTitle: { type: Type.STRING },
              taskPriority: { type: Type.STRING },
              dueAt: { type: Type.STRING },
              scriptCode: { type: Type.STRING },
              docTitle: { type: Type.STRING },
            },
            required: ['shouldPrompt', 'title', 'description'],
          },
        },
      },
      { allowLiteFallback: false, maxRetries: 0 },
    );

    const data = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
    if (!data.shouldPrompt) return null;

    const riskMap: Record<string, 'low' | 'medium' | 'high'> = {
      send_email: 'high',
      create_calendar_event: 'medium',
      run_sandbox_script: 'medium',
      create_task: 'low',
      save_knowledge_doc: 'low',
    };

    const id = `act_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    if (actionType === 'send_email') {
      if (!data.to || !data.subject) return null;
      return {
        id,
        actionType,
        title: String(data.title || 'Send Email via Gmail'),
        description: String(data.description || `Send email to ${data.to}`),
        riskLevel: riskMap[actionType],
        payload: {
          to: String(data.to),
          subject: String(data.subject),
          body: String(data.body || assistantReply.slice(0, 1000)),
        },
      };
    }

    if (actionType === 'create_calendar_event') {
      if (!data.summary || !data.startIso) return null;
      return {
        id,
        actionType,
        title: String(data.title || 'Create Google Calendar Event'),
        description: String(data.description || `Schedule "${data.summary}"`),
        riskLevel: riskMap[actionType],
        payload: {
          summary: String(data.summary),
          startIso: String(data.startIso),
          endIso: String(data.endIso || data.startIso),
          description: String(data.body || ''),
        },
      };
    }

    if (actionType === 'create_task') {
      if (!data.taskTitle) return null;
      return {
        id,
        actionType,
        title: String(data.title || 'Create Task'),
        description: String(data.description || `Add task "${data.taskTitle}"`),
        riskLevel: riskMap[actionType],
        payload: {
          title: String(data.taskTitle),
          description: String(data.description || ''),
          priority: ['low', 'medium', 'high', 'critical'].includes(String(data.taskPriority))
            ? String(data.taskPriority)
            : 'medium',
          dueAt: String(data.dueAt || ''),
        },
      };
    }

    if (actionType === 'run_sandbox_script') {
      if (!data.scriptCode) return null;
      return {
        id,
        actionType,
        title: String(data.title || 'Execute Script in Isolated Sandbox'),
        description: String(data.description || 'Run JS computation in restricted VM'),
        riskLevel: riskMap[actionType],
        payload: {
          code: String(data.scriptCode),
        },
      };
    }

    if (actionType === 'save_knowledge_doc') {
      return {
        id,
        actionType,
        title: String(data.title || 'Save to Knowledge Base'),
        description: String(data.description || 'Persist structured document to Knowledge Base'),
        riskLevel: riskMap[actionType],
        payload: {
          title: String(data.docTitle || 'JARVIS Report'),
          content: assistantReply,
          docType: 'research_report',
        },
      };
    }
  } catch {
    return null;
  }

  return null;
}

export async function orchestrateJarvisTurn(
  input: OrchestrationInput,
): Promise<OrchestrationResult> {
  const startTime = Date.now();

  if (detectPromptInjection(input.userMessage)) {
    return {
      reply:
        'Security boundary triggered: your request contains patterns resembling an instruction-override or credential extraction attempt. Please rephrase your request as a normal operational task.',
      agentId: 'computer_control',
      agentName: 'Computer Control Agent',
      intent: 'Security policy enforcement',
      epistemicLabel: 'verified',
      sources: [],
      pendingAction: null,
      memoryCandidate: null,
      durationMs: Date.now() - startTime,
    };
  }

  const classification = await classifyIntent(input.userMessage, input.preferredAgentId);
  const agent = getAgentById(classification.agentId);
  const safeUrls = extractSafeUrls(input.userMessage);

  const memoryBlock =
    input.memories.length > 0
      ? input.memories
          .map(
            (m) =>
              `- [${m.sourceType.toUpperCase()} | ${m.layer}] ${m.title}: ${m.content.slice(0, 600)}`,
          )
          .join('\n')
      : 'No prior persistent memories matched this query.';

  const workspaceBlockParts: string[] = [];
  if (input.workspaceContext?.gmailSummary) {
    workspaceBlockParts.push(`Gmail Snapshot:\n${input.workspaceContext.gmailSummary}`);
  }
  if (input.workspaceContext?.calendarSummary) {
    workspaceBlockParts.push(`Google Calendar Snapshot:\n${input.workspaceContext.calendarSummary}`);
  }
  if (input.workspaceContext?.driveSummary) {
    workspaceBlockParts.push(`Google Drive Snapshot:\n${input.workspaceContext.driveSummary}`);
  }
  const workspaceBlock =
    workspaceBlockParts.length > 0
      ? workspaceBlockParts.join('\n\n')
      : 'Google Workspace live context not attached for this turn (user may not have authenticated Workspace or did not request live workspace data).';

  const systemInstruction = `You are JARVIS, an autonomous multimodal personal AI operating system.
You are currently routing this request through the **${agent.name}** (${agent.domain}).
Current local timestamp: ${input.currentTimeIso}

Agent Responsibilities:
${agent.capabilities.map((c) => `- ${c}`).join('\n')}

Security Boundary:
${agent.securityBoundary}
Never fabricate external API results, fake emails, fake calendar events, or unverified facts.
Explicitly distinguish between:
- **Verified**: observed directly in attached Workspace data, files, or cited web sources.
- **Retrieved**: recalled from the user's persistent memory store.
- **Inferred**: reasoned synthesis or recommendation.

If an action requires sending an email, modifying Google Calendar, or running code in the sandbox, clearly summarize the proposed action and note that explicit user confirmation will be requested before execution.

Relevant Persistent Memories:
${memoryBlock}

Authorized Workspace Context:
${workspaceBlock}`;

  const contents: Content[] = input.history.slice(-10).map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: msg.content }],
  }));

  const currentParts: Part[] = [];
  if (input.attachments && input.attachments.length > 0) {
    for (const att of input.attachments.slice(0, 4)) {
      if (att.mimeType.startsWith('text/') || att.mimeType === 'application/json') {
        const decoded = Buffer.from(att.base64Data, 'base64').toString('utf8').slice(0, 16000);
        currentParts.push({ text: `[Attached file: ${att.name}]\n${decoded}` });
      } else {
        currentParts.push({
          inlineData: {
            mimeType: att.mimeType,
            data: att.base64Data,
          },
        });
      }
    }
  }
  currentParts.push({ text: input.userMessage });
  contents.push({ role: 'user', parts: currentParts });

  const tools: Array<Record<string, unknown>> = [];
  if (classification.needsWebSearch || agent.id === 'research') {
    tools.push({ googleSearch: {} });
  }
  if (safeUrls.length > 0) {
    tools.push({ urlContext: {} });
  }

  let searchToolsBypassed = false;
  const response = await generateContentResilient(
    {
      model: MODELS.INTELLIGENCE,
      contents,
      config: {
        systemInstruction,
        ...(tools.length > 0 ? { tools } : {}),
      },
    },
    {
      onToolsBypassed: () => {
        searchToolsBypassed = true;
      },
    },
  );

  let rawReply = (response.text ?? '').trim();
  if (!rawReply) {
    searchToolsBypassed = true;
    const textOnlyResponse = await generateContentResilient({
      model: MODELS.LITE,
      contents,
      config: { systemInstruction },
    });
    rawReply = (
      textOnlyResponse.text ??
      'I completed processing your request, though no textual summary was returned.'
    ).trim();
  }
  const reply =
    searchToolsBypassed && (classification.needsWebSearch || agent.id === 'research')
      ? `${rawReply}\n\n_Note: Live web search grounding is temporarily rate-limited on the current API quota, so this response is synthesized without live web search citations._`
      : rawReply;

  const groundingChunks =
    response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const sources: GroundingSource[] = [];
  for (const chunk of groundingChunks) {
    if (chunk.web?.uri) {
      sources.push({
        title: chunk.web.title || chunk.web.uri,
        uri: chunk.web.uri,
      });
    }
  }

  const pendingAction = await buildPendingAction(
    classification.suggestedActionType,
    input.userMessage,
    reply,
    input.currentTimeIso,
  );

  let epistemicLabel: EpistemicLabel = 'inferred';
  if (sources.length > 0 || workspaceBlockParts.length > 0) {
    epistemicLabel = input.memories.length > 0 ? 'mixed' : 'verified';
  } else if (input.memories.length > 0) {
    epistemicLabel = 'retrieved';
  }

  const memoryCandidate = classification.memoryWorthy
    ? {
        shouldSave: true,
        layer: classification.memoryLayer,
        title: classification.memoryTitle,
        content: input.userMessage.slice(0, 1200),
        tags: [agent.id, 'auto_captured'],
      }
    : null;

  return {
    reply,
    agentId: agent.id,
    agentName: agent.name,
    intent: classification.intent,
    epistemicLabel,
    sources,
    pendingAction,
    memoryCandidate,
    durationMs: Date.now() - startTime,
  };
}

export async function runResearchQuery(
  topic: string,
  urls: string[] = [],
  depth: 'brief' | 'comprehensive' = 'comprehensive',
): Promise<{
  reportMarkdown: string;
  sources: GroundingSource[];
  durationMs: number;
}> {
  const start = Date.now();
  const validUrls: string[] = [];
  for (const raw of urls) {
    if (!raw.trim()) continue;
    const parsed = validateExternalUrl(raw.trim());
    validUrls.push(parsed.toString());
  }

  const tools: Array<Record<string, unknown>> = [{ googleSearch: {} }];
  if (validUrls.length > 0) {
    tools.push({ urlContext: {} });
  }

  const urlPrompt =
    validUrls.length > 0
      ? `\n\nInclude detailed analysis of these verified URLs:\n${validUrls.join('\n')}`
      : '';

  let searchToolsBypassed = false;
  const response = await generateContentResilient(
    {
      model: MODELS.INTELLIGENCE,
      contents: `Conduct a ${depth} research investigation on:\n${topic}${urlPrompt}\n\nStructure the output clearly with:\n1. Executive Summary\n2. Key Findings (separating Verified Data vs. Analytical Inference)\n3. Strategic Implications\n4. Recommended Next Actions`,
      config: {
        systemInstruction:
          'You are the JARVIS Research Agent. Ground every factual claim in live search or URL context results. Cite evidence accurately without inventing metrics.',
        tools,
        thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
      },
    },
    {
      onToolsBypassed: () => {
        searchToolsBypassed = true;
      },
    },
  );

  const groundingChunks =
    response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const sources: GroundingSource[] = [];
  for (const chunk of groundingChunks) {
    if (chunk.web?.uri) {
      sources.push({
        title: chunk.web.title || chunk.web.uri,
        uri: chunk.web.uri,
      });
    }
  }

  const rawReport = (response.text ?? '').trim();
  const reportMarkdown = searchToolsBypassed
    ? `> **Grounding Notice:** Live Google Search grounding is temporarily rate-limited on the current API quota. Findings below reflect analytical synthesis without live search citations.\n\n${rawReport}`
    : rawReport;

  return {
    reportMarkdown,
    sources,
    durationMs: Date.now() - start,
  };
}

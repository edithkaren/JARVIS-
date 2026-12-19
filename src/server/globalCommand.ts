import { Type } from '@google/genai';
import type { AgentId, GlobalCommandResult, NavScreen, TaskRecord } from '../types/jarvis.ts';
import { AGENT_CATALOG } from './agents.ts';
import { generateContentResilient, MODELS } from './gemini.ts';

const SCREEN_MATCHES: Array<{ screen: NavScreen; patterns: RegExp[]; label: string }> = [
  { screen: 'dashboard', patterns: [/\b(dashboard|command center|home)\b/], label: 'Command Center' },
  { screen: 'world_monitor', patterns: [/\b(world monitor|radar|globe|global map|world map|sector scan)\b/], label: 'World Monitor & Radar' },
  { screen: 'live_feed', patterns: [/\b(live feed|news|trending)\b/], label: 'Live Feed' },
  { screen: 'voice', patterns: [/\b(voice|ai voice|microphone|audio|waveform)\b/], label: 'AI Voice Studio' },
  { screen: 'tasks', patterns: [/\b(tasks?|kanban|checklist|todo)\b/], label: 'Tasks' },
  { screen: 'agents', patterns: [/\b(agents?|directory|multi.?agent)\b/], label: 'Agents' },
  { screen: 'automation', patterns: [/\b(automations?|workflows?|cron|webhooks?)\b/], label: 'Workflows' },
  { screen: 'research', patterns: [/\b(research|web search)\b/], label: 'Research' },
  { screen: 'memory', patterns: [/\b(memory|memories|constellation)\b/], label: 'Memory' },
  { screen: 'chat', patterns: [/\b(chat|conversations?|messages?)\b/], label: 'Conversations' },
  { screen: 'knowledge', patterns: [/\b(knowledge|documents?|docs)\b/], label: 'Knowledge Base' },
  { screen: 'integrations', patterns: [/\b(integrations?|workspace|gmail|calendar|drive)\b/], label: 'Workspace & Integrations' },
  { screen: 'settings', patterns: [/\b(settings?|preferences|wake calibration)\b/], label: 'Settings' },
];

const VALID_SCREENS = new Set<NavScreen>(SCREEN_MATCHES.map((m) => m.screen));
const VALID_AGENTS = new Set<AgentId>(AGENT_CATALOG.map((a) => a.id));

function tryDeterministicGlobalCommand(
  raw: string,
  workflows: Array<{ id: string; name: string }>,
): GlobalCommandResult | null {
  const clean = raw.trim();
  const lower = clean.toLowerCase().replace(/[?!.]+$/, '').trim();
  if (!lower) return null;

  // Theme / HUD / Wake toggles
  if (/\b(wireframe|holographic|hud mode|toggle mode|switch mode)\b/.test(lower)) {
    return {
      action: 'toggle_theme',
      summary: 'Toggled HUD display mode.',
    };
  }
  if (/\b(arm wake|disarm wake|toggle wake|clap wake)\b/.test(lower)) {
    return {
      action: 'toggle_wake',
      summary: 'Toggled 2-clap wake-word listener.',
    };
  }

  // Screen navigation
  const navPrefix = lower.match(/^(?:open|go to|switch to|show|navigate to|view)\s+(.+)$/);
  if (navPrefix) {
    const target = navPrefix[1].trim();
    for (const entry of SCREEN_MATCHES) {
      if (entry.patterns.some((p) => p.test(target))) {
        return {
          action: 'navigate',
          screen: entry.screen,
          summary: `Navigated to ${entry.label}.`,
        };
      }
    }
  }
  for (const entry of SCREEN_MATCHES) {
    if (entry.patterns.some((p) => p.test(lower)) && lower.split(/\s+/).length <= 3) {
      return {
        action: 'navigate',
        screen: entry.screen,
        summary: `Opened ${entry.label}.`,
      };
    }
  }

  // Run named workflow
  const wfMatch = clean.match(/^(?:run|trigger|execute|start)\s+(?:workflow|automation)\s+(.+)$/i);
  if (wfMatch && workflows.length > 0) {
    const q = wfMatch[1].trim().toLowerCase();
    const hit = workflows.find((w) => w.name.toLowerCase().includes(q) || q.includes(w.name.toLowerCase()));
    if (hit) {
      return {
        action: 'run_workflow',
        workflowId: hit.id,
        summary: `Executing workflow "${hit.name}".`,
      };
    }
  }

  // Quick create task
  const taskMatch = clean.match(
    /^(?:create|add|new)\s+(?:a\s+)?(?:task|reminder|todo)\s*(?:called|named|:)?\s+(.+)$/i,
  );
  if (taskMatch) {
    const body = taskMatch[1].trim();
    const priority: TaskRecord['priority'] = /\bcritical|urgent\b/i.test(body)
      ? 'critical'
      : /\bhigh\b/i.test(body)
        ? 'high'
        : /\blow\b/i.test(body)
          ? 'low'
          : 'medium';
    const title = body
      .replace(/\b(critical|high|medium|low)\s+priority\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200);
    if (title) {
      return {
        action: 'create_task',
        taskTitle: title,
        taskPriority: priority,
        summary: `Created task "${title}".`,
      };
    }
  }

  // Quick research topic
  const researchMatch = clean.match(/^(?:research|search web for|look up|investigate)\s+(.+)$/i);
  if (researchMatch) {
    const prompt = researchMatch[1].trim();
    return {
      action: 'research',
      prompt,
      summary: `Running Research Agent on "${prompt}".`,
    };
  }

  return null;
}

export async function routeGlobalCommand(input: {
  command: string;
  workflows: Array<{ id: string; name: string }>;
}): Promise<GlobalCommandResult> {
  const command = input.command.trim().slice(0, 1200);
  if (!command) {
    return { action: 'unknown', summary: 'No command entered.' };
  }

  const deterministic = tryDeterministicGlobalCommand(command, input.workflows);
  if (deterministic) return deterministic;

  const screensList = SCREEN_MATCHES.map((m) => `${m.screen} (${m.label})`).join(', ');
  const agentList = AGENT_CATALOG.map((a) => `${a.id}: ${a.name}`).join(', ');
  const wfList = input.workflows.slice(0, 15).map((w) => `${w.id}: ${w.name}`).join(', ') || 'none';

  try {
    const response = await generateContentResilient(
      {
        model: MODELS.LITE,
        contents: `Route this global JARVIS AI command to one action.\nScreens: ${screensList}\nAgents: ${agentList}\nWorkflows: ${wfList}\nUser command: "${command}"`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              action: {
                type: Type.STRING,
                description:
                  'One of: navigate, create_task, run_workflow, run_agent, research, toggle_theme, toggle_wake',
              },
              summary: { type: Type.STRING },
              screen: { type: Type.STRING },
              agentId: { type: Type.STRING },
              prompt: { type: Type.STRING },
              workflowId: { type: Type.STRING },
              taskTitle: { type: Type.STRING },
              taskPriority: { type: Type.STRING },
            },
            required: ['action', 'summary'],
          },
        },
      },
      { allowLiteFallback: false, maxRetries: 1 },
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as GlobalCommandResult;
    return {
      action: parsed.action || 'run_agent',
      summary: parsed.summary || 'Executing command...',
      screen: parsed.screen && VALID_SCREENS.has(parsed.screen) ? parsed.screen : undefined,
      agentId: parsed.agentId && VALID_AGENTS.has(parsed.agentId) ? parsed.agentId : 'personal_assistant',
      prompt: parsed.prompt || command,
      workflowId: parsed.workflowId,
      taskTitle: parsed.taskTitle,
      taskPriority: parsed.taskPriority,
    };
  } catch {
    return {
      action: 'run_agent',
      agentId: 'personal_assistant',
      prompt: command,
      summary: 'Routing command to Personal Assistant.',
    };
  }
}

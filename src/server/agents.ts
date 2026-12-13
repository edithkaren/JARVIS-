import type { AgentDefinition, AgentId } from '../types/jarvis.ts';
import { MODELS } from './gemini.ts';

export const AGENT_CATALOG: AgentDefinition[] = [
  {
    id: 'personal_assistant',
    name: 'Personal Assistant Agent',
    domain: 'Productivity & Scheduling',
    description:
      'Coordinates daily priorities, personal reminders, task breakdowns, and Google Calendar agenda management.',
    capabilities: [
      'Daily schedule synthesis',
      'Task prioritization and reminders',
      'Calendar event drafting',
      'Preference-aware personal planning',
    ],
    permissions: ['tasks:read_write', 'calendar:read_draft', 'memory:read_write'],
    securityBoundary:
      'Cannot modify or delete external Google Calendar events without explicit user confirmation.',
    requiresConfirmationFor: ['Creating or modifying calendar events', 'Deleting tasks'],
    defaultModel: MODELS.INTELLIGENCE,
  },
  {
    id: 'research',
    name: 'Research Agent',
    domain: 'Web & Market Intelligence',
    description:
      'Conducts live internet research with Google Search and URL Context grounding, synthesizing cited reports.',
    capabilities: [
      'Real-time web search grounding',
      'Competitor & market analysis',
      'Academic & news synthesis',
      'Citation-backed research reports',
    ],
    permissions: ['web:search_grounding', 'url:read_public', 'knowledge:save_draft'],
    securityBoundary:
      'Blocked from accessing internal/private IP addresses or local network endpoints.',
    requiresConfirmationFor: ['Persisting long-form reports into Knowledge Base'],
    defaultModel: MODELS.INTELLIGENCE,
  },
  {
    id: 'coding',
    name: 'Coding Agent',
    domain: 'Software Engineering',
    description:
      'Writes TypeScript/Python/SQL code, diagnoses bugs, reviews architecture, and verifies logic in an isolated VM sandbox.',
    capabilities: [
      'Full-stack code generation',
      'Root-cause debugging & refactoring',
      'Architecture & API design',
      'Sandboxed JS expression verification',
    ],
    permissions: ['sandbox:vm_eval', 'knowledge:read'],
    securityBoundary:
      'Code evaluation runs strictly inside a 1000ms isolated Node VM without filesystem, process, or network access.',
    requiresConfirmationFor: ['Executing any snippet inside the verification sandbox'],
    defaultModel: MODELS.INTELLIGENCE,
  },
  {
    id: 'design',
    name: 'Design Agent',
    domain: 'UI/UX & Visual Systems',
    description:
      'Analyzes uploaded UI screenshots, generates design specifications, typography systems, and presentation outlines.',
    capabilities: [
      'Multimodal screenshot critique',
      'Design system & token specs',
      'Wireframe & component layout plans',
      'Brand & presentation structuring',
    ],
    permissions: ['multimodal:analyze_image', 'knowledge:read'],
    securityBoundary: 'Operates strictly on user-supplied design inputs and images.',
    requiresConfirmationFor: ['Saving design spec documents'],
    defaultModel: MODELS.INTELLIGENCE,
  },
  {
    id: 'email',
    name: 'Email Agent',
    domain: 'Gmail Communications',
    description:
      'Reads authorized Gmail messages, categorizes priority threads, summarizes discussions, and drafts replies.',
    capabilities: [
      'Inbox triage & priority detection',
      'Thread summarization',
      'Tone-calibrated reply drafting',
      'Confirmation-gated email dispatch',
    ],
    permissions: ['gmail:readonly', 'gmail:send_with_confirmation'],
    securityBoundary:
      'Strictly requires explicit user confirmation dialog before dispatching any email via Gmail API.',
    requiresConfirmationFor: ['Sending any email via Gmail'],
    defaultModel: MODELS.INTELLIGENCE,
  },
  {
    id: 'business',
    name: 'Business Agent',
    domain: 'Strategy & Operations',
    description:
      'Evaluates business opportunities, drafts executive proposals, models unit economics, and tracks operational KPIs.',
    capabilities: [
      'Strategic opportunity analysis',
      'Proposal & memo drafting',
      'Financial & margin modeling',
      'OKR and risk assessment',
    ],
    permissions: ['memory:read', 'knowledge:read', 'sheets:readonly'],
    securityBoundary:
      'Never executes financial transactions or external legal commitments.',
    requiresConfirmationFor: ['Saving executive proposals', 'External communications'],
    defaultModel: MODELS.INTELLIGENCE,
  },
  {
    id: 'marketing',
    name: 'Marketing Agent',
    domain: 'Growth & Content',
    description:
      'Plans content calendars, performs SEO topic research using live Search grounding, and drafts campaign copy.',
    capabilities: [
      'Multi-channel campaign planning',
      'SEO keyword & trend research',
      'Launch copy & positioning',
      'Audience messaging frameworks',
    ],
    permissions: ['web:search_grounding', 'knowledge:read'],
    securityBoundary: 'Drafts content only; cannot publish directly to external social platforms.',
    requiresConfirmationFor: ['Saving campaign briefs'],
    defaultModel: MODELS.INTELLIGENCE,
  },
  {
    id: 'automation',
    name: 'Automation Agent',
    domain: 'Workflows & Orchestration',
    description:
      'Designs repeatable workflows, validates webhook triggers, and coordinates scheduled multi-agent jobs.',
    capabilities: [
      'Workflow pipeline design',
      'Cron & trigger configuration',
      'Multi-agent chaining',
      'Execution failure diagnostics',
    ],
    permissions: ['automations:read_write', 'agents:dispatch'],
    securityBoundary:
      'External webhooks reject private/loopback URLs and never execute arbitrary shell commands.',
    requiresConfirmationFor: ['Activating external webhook dispatches'],
    defaultModel: MODELS.INTELLIGENCE,
  },
  {
    id: 'data_analyst',
    name: 'Data Analyst Agent',
    domain: 'Datasets & Quantitative Analysis',
    description:
      'Parses uploaded CSV/JSON datasets or Google Sheets, computes summary statistics, and surfaces trends.',
    capabilities: [
      'CSV/JSON & Sheet inspection',
      'Statistical trend & anomaly detection',
      'Structured analytical summaries',
      'Sandboxed numeric computation',
    ],
    permissions: ['sheets:readonly', 'sandbox:vm_eval', 'knowledge:read'],
    securityBoundary:
      'Analytical computations execute in memory-bounded VM with zero filesystem writes.',
    requiresConfirmationFor: ['Running custom analytical scripts in sandbox'],
    defaultModel: MODELS.INTELLIGENCE,
  },
  {
    id: 'computer_control',
    name: 'Computer Control Agent',
    domain: 'Restricted Workspace Control',
    description:
      'Prepares and previews structured workspace actions, safe URL inspections, and file organization plans inside strict boundaries.',
    capabilities: [
      'Action preview & risk scoring',
      'Authorized Google Drive inspection',
      'Safe URL content extraction',
      'Restricted sandbox script execution',
    ],
    permissions: ['drive:readonly', 'url:read_public', 'sandbox:vm_eval'],
    securityBoundary:
      'Never executes arbitrary host OS commands, shell scripts, or untrusted instructions embedded in web pages/documents.',
    requiresConfirmationFor: ['Every sandbox execution or workspace mutation'],
    defaultModel: MODELS.INTELLIGENCE,
  },
];

export function getAgentById(id: AgentId | string): AgentDefinition {
  return AGENT_CATALOG.find((a) => a.id === id) ?? AGENT_CATALOG[0];
}

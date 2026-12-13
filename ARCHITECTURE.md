# JARVIS AI — System Architecture & Engineering Specification

## 1. Complete System Architecture

JARVIS AI is a full-stack autonomous multimodal personal AI operating system built on a modular client-server architecture:

- **Presentation & Spatial Layer (React 19 + TypeScript + Tailwind CSS v4 + Three.js + Zustand + Motion)**:
  - Real-time Three.js 3D holographic core (`src/components/JarvisCore3D.tsx`) with reactive state kinematics (`idle`, `listening`, `thinking`, `speaking`, `alert`, `halted`).
  - Multi-screen OS shell: Command Dashboard, AI Chat, Voice Assistant, Agent Center (10 specialized agents), Automation Studio, Research Center, Knowledge Base, Integrations Hub, Task Manager, Memory Manager, and System Settings.
  - Real-time WebSocket client subscribing to live agent execution events, automation runs, and emergency-stop broadcasts.
- **API & Intelligence Gateway (Node.js + Express + WebSocket Server in `server.ts`)**:
  - Verifies Firebase ID tokens cryptographically on every protected `/api/*` endpoint (`firebase-admin/auth` `verifyIdToken`).
  - Central Intelligence Engine (`src/server/intelligence.ts`): intent classification, model routing, 3-layer memory context injection, multi-agent orchestration, Google Search & URL Context grounding, tool-call planning, confirmation gates for sensitive actions, and structured output validation.
  - Voice & Multimodal Engine (`src/server/voice.ts`): audio transcription (`gemini-3.5-transcribe`) and natural speech synthesis (`gemini-3.8-flash-lite-tts` via `v1beta`).
  - Semantic Memory Engine (`src/server/embeddings.ts`): vector embedding generation (`gemini-embedding-2`) and cosine similarity ranking across Short-Term, Long-Term, and Knowledge memories.
  - Workspace Proxy & Safe Execution Engine (`src/server/workspace.ts` & `src/server/sandbox.ts`): Bearer-token-authenticated Gmail, Calendar, Drive, Docs, and Sheets integration routes, plus an isolated VM sandbox for safe data analysis / code verification with strict timeout and zero filesystem/network escape.
- **Persistence & Identity Layer (Firebase Authentication + Cloud Firestore)**:
  - Zero-trust 8-Pillar Firestore Security Rules (`firestore.rules`) enforcing verified identity (`email_verified == true`), owner-only list queries, strict payload schemas, immutable audit logs, and server timestamp integrity.

---

## 2. Architecture Diagram

```
+-------------------------------------------------------------------------+
|                        CLIENT (React + Three.js + Zustand)              |
|  [3D Core]  [Chat & Voice]  [10-Agent Monitor]  [Workspace & Memory]    |
|      |             |                |                     |             |
|      +-------------+----------------+---------------------+             |
|                    | HTTPS REST + Bearer ID Token         | WebSocket   |
|                    | (+ In-Memory Google OAuth Token)     | (/ws)       |
+--------------------|--------------------------------------|-------------+
                     v                                      v
+-------------------------------------------------------------------------+
|                  EXPRESS + WS GATEWAY (server.ts)                       |
|  [Firebase Auth Verify Middleware]  [Rate Limiter]  [Input Validator]    |
|  [Central Intelligence Engine]  [10 Specialized Agents]  [VM Sandbox]   |
+---------|---------------------------|--------------------------|--------+
          |                           |                          |
          v                           v                          v
+--------------------+   +-------------------------+   +------------------+
|  @google/genai     |   | Google Workspace APIs   |   | Cloud Firestore  |
|  - gemini-4-       |   | - Gmail API v1          |   | - users          |
|    hydrogen        |   | - Calendar API v3       |   | - conversations  |
|  - gemini-3.8-     |   | - Drive API v3          |   | - memories       |
|    flash-lite-tts  |   | - Docs / Sheets APIs    |   | - tasks          |
|  - gemini-3.5-     |   +-------------------------+   | - automations    |
|    transcribe      |                                 | - agentRuns      |
|  - gemini-         |                                 | - knowledgeDocs  |
|    embedding-2     |                                 | - auditLogs      |
+--------------------+                                 +------------------+
```

---

## 3. Database Schema (`firebase-blueprint.json`)

| Collection | Primary Fields | Security Boundary |
| --- | --- | --- |
| `/users/{userId}` | `uid`, `email`, `displayName`, `preferences`, `emergencyStop`, `createdAt`, `updatedAt` | Owner-only get/create/update; no list |
| `/conversations/{conversationId}` | `ownerId`, `title`, `activeAgentId`, `lastMessagePreview`, `createdAt`, `updatedAt` | Owner-only CRUD + `resource.data.ownerId` list |
| `/conversations/{conversationId}/messages/{messageId}` | `ownerId`, `role`, `content`, `agentId`, `verifiedClaims`, `sources`, `pendingAction`, `createdAt` | Master Gate `get()` on parent conversation |
| `/memories/{memoryId}` | `ownerId`, `layer` (`short_term` \| `long_term` \| `knowledge`), `title`, `content`, `sourceType`, `tags`, `embedding`, `createdAt`, `updatedAt` | Owner-only CRUD + bounded vector/tag validation |
| `/tasks/{taskId}` | `ownerId`, `title`, `description`, `status`, `priority`, `dueAt`, `agentId`, `createdAt`, `updatedAt` | Owner-only CRUD + state machine validation |
| `/automations/{automationId}` | `ownerId`, `name`, `triggerType`, `scheduleExpr`, `targetAgent`, `actionPrompt`, `enabled`, `lastRunAt`, `status`, `createdAt`, `updatedAt` | Owner-only CRUD |
| `/agentRuns/{runId}` | `ownerId`, `agentId`, `agentName`, `intent`, `status`, `inputSummary`, `outputSummary`, `durationMs`, `createdAt`, `updatedAt` | Owner-only CRUD |
| `/knowledgeDocs/{docId}` | `ownerId`, `title`, `docType`, `content`, `summary`, `mimeType`, `createdAt`, `updatedAt` | Owner-only CRUD |
| `/auditLogs/{logId}` | `ownerId`, `action`, `resource`, `riskLevel`, `approved`, `details`, `createdAt` | Append-only (create + read only; immutable) |

---

## 4. API Specification (`/api/*`)

All `/api/*` routes (except `/api/health`) require `Authorization: Bearer <Firebase_ID_Token>`.

- `GET /api/health` — Server readiness & capability diagnostics (no secrets exposed).
- `POST /api/chat` — Central Intelligence Engine: intent classification, semantic memory retrieval, specialized agent routing, Google Search / URL Context grounding, and confirmation gate detection.
- `POST /api/voice/transcribe` — Audio base64 transcription via `gemini-3.5-transcribe`.
- `POST /api/voice/tts` — Natural speech synthesis via `gemini-3.8-flash-lite-tts` (`audio/wav`).
- `POST /api/memory/embed` — Generates semantic vectors via `gemini-embedding-2`.
- `POST /api/memory/search` — Computes cosine similarity across user's stored memories.
- `GET /api/agents` — Lists all 10 specialized agents, permissions, and schemas.
- `POST /api/agents/execute` — Executes a specific specialized agent directly with prompt-injection guards & emergency-stop checks.
- `POST /api/research` — Deep multi-source research report generation using Google Search & URL Context grounding.
- `POST /api/sandbox/execute` — Executes restricted JavaScript/JSON data-analysis snippets inside an isolated Node `vm` context (no `fs`, `process`, `net`, 1000ms timeout).
- `POST /api/workspace/gmail/messages` — Lists/reads Gmail messages using client-forwarded Google OAuth Bearer token.
- `POST /api/workspace/gmail/send` — Sends an email strictly when `confirmed === true` (enforces explicit user confirmation).
- `POST /api/workspace/calendar/events` — Lists or creates (when `confirmed === true`) Google Calendar events.
- `POST /api/workspace/drive/files` — Lists Drive files and reads Google Docs / Google Sheets contents.
- `POST /api/system/emergency-stop` — Broadcasts emergency halt over WebSocket to stop active agent runs.
- `GET /api/system/status` — Returns active WebSocket clients, agent registry status, and connected service metadata.

---

## 5. Multi-Agent Architecture (10 Specialized Agents)

1. **Personal Assistant Agent (`personal_assistant`)** — Daily planning, tasks, reminders, calendar scheduling.
2. **Research Agent (`research`)** — Live web search grounding, market/competitor analysis, structured reports.
3. **Coding Agent (`coding`)** — Code synthesis, debugging, technical architecture, restricted VM sandbox verification.
4. **Design Agent (`design`)** — UI/UX specs, visual system architecture, screenshot/image analysis.
5. **Email Agent (`email`)** — Gmail triage, summarization, reply drafting, confirmation-gated sending.
6. **Business Agent (`business`)** — Strategy, opportunity modeling, proposals, financial dataset interpretation.
7. **Marketing Agent (`marketing`)** — Content calendars, SEO analysis, campaign copy, channel planning.
8. **Automation Agent (`automation`)** — Multi-step workflows, webhook payloads, scheduled job orchestration.
9. **Data Analyst Agent (`data_analyst`)** — CSV/JSON/Sheet trend analysis, statistical summaries, chart specs.
10. **Computer Control Agent (`computer_control`)** — Restricted sandboxed workspace actions, URL inspection, file organization previews, strict confirmation before any action.

---

## 6. Folder Structure

```
/
├── server.ts                          # Express + WebSocket + Vite middleware server
├── firebase-applet-config.json        # Provisioned Firebase client config
├── firebase-blueprint.json            # Data entity & Firestore collection blueprint
├── firestore.rules                    # 8-pillar hardened Firestore security rules
├── security_spec.md                   # Threat invariants & Dirty Dozen TDD spec
├── firestore.rules.test.ts            # Security rules payload verification suite
├── ARCHITECTURE.md                    # System architecture & specification
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── index.css
    ├── types/jarvis.ts                # Shared TypeScript interfaces & agent catalog
    ├── lib/
    │   ├── firebase.ts                # Firebase Auth + Firestore + Workspace OAuth token in memory
    │   ├── firestoreService.ts        # Typed Firestore CRUD + handleFirestoreError
    │   └── apiClient.ts               # Authenticated fetch wrapper + WebSocket hook
    ├── store/useJarvisStore.ts        # Zustand OS state (navigation, voice, emergency stop, active agent)
    ├── server/
    │   ├── gemini.ts                  # Shared ai & ttsAi clients (@google/genai)
    │   ├── agents.ts                  # 10-agent registry, permissions & prompts
    │   ├── intelligence.ts            # Central intent classifier, router & orchestrator
    │   ├── embeddings.ts              # gemini-embedding-2 + cosine similarity
    │   └── sandbox.ts                 # Restricted VM sandbox & SSRF-safe URL validation
    └── components/
        ├── JarvisCore3D.tsx           # Three.js holographic 6-part core
        ├── Sidebar.tsx                # 11-screen OS navigation
        ├── TopBar.tsx                 # 3-zone top bar + Emergency Stop + Auth
        ├── ConfirmationModal.tsx      # Mandatory confirmation gate for mutating/external actions
        └── views/
            ├── DashboardView.tsx
            ├── ChatView.tsx
            ├── VoiceView.tsx
            ├── AgentsView.tsx
            ├── AutomationView.tsx
            ├── ResearchView.tsx
            ├── KnowledgeView.tsx
            ├── IntegrationsView.tsx
            ├── TasksView.tsx
            ├── MemoryView.tsx
            └── SettingsView.tsx
```

---

## 7. Security Architecture

- **Zero-Trust Identity**: Firebase Auth (`signInWithPopup`) with `email_verified == true` enforcement in Firestore rules and server-side `adminAuth.verifyIdToken()` on every `/api/*` route.
- **In-Memory OAuth Token Handling**: Google Workspace OAuth access tokens live exclusively in JS memory (`cachedAccessToken`) and are cleared on sign-out; never persisted to `localStorage` or `sessionStorage`.
- **Confirmation Gates**: Emails, calendar writes, external actions, and deletions require explicit UI confirmation modals with action previews.
- **Emergency Stop**: Global halt switch immediately aborts active requests via `AbortController` and broadcasts `EMERGENCY_STOP` across WebSockets.
- **Prompt Injection & SSRF Guards**: External URLs block private/loopback IPs; sandboxed evaluation runs inside an isolated `vm` context without `require`, `process`, or network access.
- **Immutable Audit Trail**: Every privileged action, confirmation, and emergency stop is logged to `/auditLogs` (append-only).

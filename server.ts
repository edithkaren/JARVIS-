import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { WebSocketServer, type WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { AGENT_CATALOG, getAgentById } from './src/server/agents.ts';
import { cosineSimilarity, generateEmbedding } from './src/server/embeddings.ts';
import { generateContentResilient, MODELS, parseGeminiError, ttsAi } from './src/server/gemini.ts';
import { orchestrateJarvisTurn, runResearchQuery } from './src/server/intelligence.ts';
import { fetchLiveTrendingNews } from './src/server/liveFeed.ts';
import { fetchIndiaRadarTrends } from './src/server/indiaTrends.ts';
import {
  fetchGlobalAerosolData,
  fetchGlobalCitiesAqi,
  fetchGlobalSynopticData,
  fetchSatelliteRadarManifest,
  fetchWeatherForecast,
} from './src/server/weatherForecast.ts';
import { fetchWorldRadarTrends } from './src/server/worldTrends.ts';
import {
  fetchMarketsOverview,
  fetchStockQuote,
  generateMarketAssetAnalysis,
} from './src/server/markets.ts';
import { fetchAiProductLaunches } from './src/server/aiLaunches.ts';
import { executeInSandbox, validateExternalUrl } from './src/server/sandbox.ts';
import {
  acknowledgeAutomationRuns,
  executeSyncedWorkflow,
  getAutomationById,
  getNextCronRunIso,
  getUserAutomationRuns,
  startAutomationScheduler,
  syncUserAutomations,
  verifyWebhookToken,
  type SyncedAutomation,
} from './src/server/automationScheduler.ts';
import { routeGlobalCommand } from './src/server/globalCommand.ts';
import {
  generateTaskBreakdown,
  parseTaskVoiceCommand,
  type CompactTaskSnapshot,
} from './src/server/taskVoice.ts';
import type {
  AgentId,
  ChatAttachment,
  LiveFeedCategory,
  IndiaZone,
  WorldTrendCategory,
  WorldTrendRegion,
} from './src/types/jarvis.ts';

function handleAiError(res: Response, contextLabel: string, error: unknown): void {
  const parsed = parseGeminiError(error);
  if (parsed.isQuotaError) {
    console.warn(`${contextLabel}: Gemini API rate/quota limit reached`);
    res.status(429).json({ error: parsed.message, code: 'RATE_LIMIT_EXCEEDED' });
    return;
  }
  console.error(`${contextLabel}:`, parsed.message);
  res.status(parsed.status).json({ error: parsed.message });
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

const emergencyHaltedUsers = new Set<string>();
const activeUserControllers = new Map<string, Set<AbortController>>();
const wsClientsByUid = new Map<string, Set<WebSocket>>();
const rateWindowMap = new Map<string, { count: number; resetAt: number }>();

let lastCpuUsage = process.cpuUsage();
let lastCpuHrTime = process.hrtime.bigint();
let lastCpuPercent = 0;

function sampleSystemTelemetry(uid: string) {
  const nowHr = process.hrtime.bigint();
  const elapsedUs = Number(nowHr - lastCpuHrTime) / 1000;
  const cpuDelta = process.cpuUsage(lastCpuUsage);
  const coreCount = Math.max(1, os.cpus().length);

  if (elapsedUs > 50_000) {
    const usedUs = cpuDelta.user + cpuDelta.system;
    const rawPct = (usedUs / (elapsedUs * coreCount)) * 100;
    lastCpuPercent = Math.max(1.5, Math.min(100, Number(rawPct.toFixed(1))));
    lastCpuUsage = process.cpuUsage();
    lastCpuHrTime = nowHr;
  }

  const totalMem = Math.max(1, os.totalmem());
  const freeMem = Math.max(0, os.freemem());
  const memPct = Math.max(1, Math.min(100, Number((((totalMem - freeMem) / totalMem) * 100).toFixed(1))));
  const memUsage = process.memoryUsage();
  const heapUsedMb = Math.round(memUsage.heapUsed / (1024 * 1024));
  const heapTotalMb = Math.round(memUsage.heapTotal / (1024 * 1024));
  const rssMb = Math.round(memUsage.rss / (1024 * 1024));
  const externalMb = Math.round(memUsage.external / (1024 * 1024));
  const totalMemMb = Math.round(totalMem / (1024 * 1024));
  const usedMemMb = Math.round((totalMem - freeMem) / (1024 * 1024));
  const loadAvg1m = Number((os.loadavg()[0] ?? 0).toFixed(2));
  const activeExecutions = activeUserControllers.get(uid)?.size ?? 0;
  const wsConnections = wsClientsByUid.get(uid)?.size ?? 0;
  const halted = emergencyHaltedUsers.has(uid);

  const loadNormalized = Math.min(60, (loadAvg1m / coreCount) * 45);
  const executionSpike = Math.min(55, activeExecutions * 26);
  const baseNeural = halted ? 0 : Math.min(100, Number((lastCpuPercent * 0.55 + loadNormalized * 0.45 + executionSpike + (wsConnections > 0 ? 6 : 2)).toFixed(1)));

  return {
    timestamp: Date.now(),
    cpuPercent: Number(Math.max(lastCpuPercent, Math.min(98, (loadAvg1m / coreCount) * 55 + 4)).toFixed(1)),
    neuralPercent: baseNeural,
    memoryPercent: memPct,
    heapUsedMb,
    heapTotalMb,
    rssMb,
    externalMb,
    totalMemMb,
    usedMemMb,
    activeExecutions,
    wsConnections,
    loadAvg1m,
    uptimeSec: Math.round(process.uptime()),
    halted,
  };
}

function rateLimit(req: AuthRequest, res: Response, next: NextFunction): void {
  const key = req.user?.uid || req.ip || 'anonymous';
  const now = Date.now();
  const entry = rateWindowMap.get(key);
  if (!entry || now > entry.resetAt) {
    rateWindowMap.set(key, { count: 1, resetAt: now + 60_000 });
    next();
    return;
  }
  if (entry.count >= 120) {
    res.status(429).json({ error: 'Rate limit exceeded. Please wait before sending more requests.' });
    return;
  }
  entry.count += 1;
  next();
}

async function requireAuth(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing Bearer ID token' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty Bearer token' });
    return;
  }
  try {
    req.user = await adminAuth.verifyIdToken(token);
    next();
  } catch (err) {
    console.error('Token verification failed:', err);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }
}

function broadcastToUser(uid: string, event: Record<string, unknown>): void {
  const sockets = wsClientsByUid.get(uid);
  if (!sockets) return;
  const payload = JSON.stringify({ ...event, timestamp: Date.now() });
  for (const ws of sockets) {
    if (ws.readyState === ws.OPEN) {
      ws.send(payload);
    }
  }
}

function registerController(uid: string): AbortController {
  const controller = new AbortController();
  if (!activeUserControllers.has(uid)) {
    activeUserControllers.set(uid, new Set());
  }
  activeUserControllers.get(uid)!.add(controller);
  return controller;
}

function releaseController(uid: string, controller: AbortController): void {
  activeUserControllers.get(uid)?.delete(controller);
}

function getWorkspaceToken(req: Request): string | null {
  const raw = req.headers['x-workspace-token'];
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim();
  }
  return null;
}

function formatGoogleError(errPayload: unknown, fallback: string): string {
  if (typeof errPayload === 'object' && errPayload !== null && 'error' in errPayload) {
    const inner = (errPayload as { error?: { message?: string } }).error;
    if (inner?.message) return inner.message;
  }
  return fallback;
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', async (ws, req) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const token = url.searchParams.get('token');
      if (!token) {
        ws.close(4001, 'Missing auth token');
        return;
      }
      const decoded = await adminAuth.verifyIdToken(token);
      const uid = decoded.uid;
      if (!wsClientsByUid.has(uid)) {
        wsClientsByUid.set(uid, new Set());
      }
      wsClientsByUid.get(uid)!.add(ws);
      ws.send(
        JSON.stringify({
          type: 'CONNECTED',
          uid,
          emergencyStop: emergencyHaltedUsers.has(uid),
          timestamp: Date.now(),
        }),
      );
      ws.on('close', () => {
        wsClientsByUid.get(uid)?.delete(ws);
      });
    } catch {
      ws.close(4003, 'Invalid auth token');
    }
  });

  // Public health check
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      agentCount: AGENT_CATALOG.length,
      timestamp: new Date().toISOString(),
    });
  });

  // External Workflow Webhook Endpoint (authenticated via per-workflow webhookSecret)
  app.post('/api/webhooks/:automationId', rateLimit, async (req, res) => {
    const automationId = String(req.params.automationId || '').trim();
    const record = getAutomationById(automationId);
    if (!record) {
      res.status(404).json({ error: 'Webhook workflow not found or not currently active.' });
      return;
    }

    const headerToken =
      typeof req.headers['x-webhook-token'] === 'string'
        ? req.headers['x-webhook-token'].trim()
        : typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
          ? req.headers.authorization.slice('Bearer '.length).trim()
          : '';
    const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const providedToken = headerToken || queryToken;

    if (!verifyWebhookToken(record.automation.webhookSecret, providedToken)) {
      res.status(401).json({ error: 'Invalid webhook secret token.' });
      return;
    }

    if (!record.automation.enabled) {
      res.status(409).json({ error: 'Workflow is currently paused.' });
      return;
    }

    try {
      const event = await executeSyncedWorkflow({
        automation: record.automation,
        triggerSource: 'webhook',
        webhookPayload: req.body,
        isUserHalted: (uid) => emergencyHaltedUsers.has(uid),
        onBroadcast: broadcastToUser,
      });
      res.json(event);
    } catch (error) {
      handleAiError(res, 'Webhook workflow execution error', error);
    }
  });

  // Protected API routes
  app.use('/api', requireAuth, rateLimit);

  // System status
  app.get('/api/system/status', (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    res.json({
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      emergencyStop: emergencyHaltedUsers.has(uid),
      wsConnections: wsClientsByUid.get(uid)?.size ?? 0,
      activeExecutions: activeUserControllers.get(uid)?.size ?? 0,
      agentsOnline: AGENT_CATALOG.length,
      models: MODELS,
    });
  });

  // Real-time system & neural telemetry snapshot
  app.get('/api/system/telemetry', (req: AuthRequest, res) => {
    res.json(sampleSystemTelemetry(req.user!.uid));
  });

  // Emergency stop toggle
  app.post('/api/system/emergency-stop', (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    const halted = Boolean(req.body?.halted);
    if (halted) {
      emergencyHaltedUsers.add(uid);
      const controllers = activeUserControllers.get(uid);
      if (controllers) {
        for (const c of controllers) c.abort();
        controllers.clear();
      }
    } else {
      emergencyHaltedUsers.delete(uid);
    }
    broadcastToUser(uid, { type: 'EMERGENCY_STOP', halted });
    res.json({ halted });
  });

  // Agents registry
  app.get('/api/agents', (_req, res) => {
    res.json({ agents: AGENT_CATALOG });
  });

  // Direct agent execution
  app.post('/api/agents/execute', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active. Resume system operations before executing agents.' });
      return;
    }

    const agentId = String(req.body?.agentId || 'personal_assistant') as AgentId;
    const prompt = String(req.body?.prompt || '').trim();
    const memories = Array.isArray(req.body?.memories) ? req.body.memories : [];
    const attachments = Array.isArray(req.body?.attachments) ? (req.body.attachments as ChatAttachment[]) : [];

    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }

    const agent = getAgentById(agentId);
    const controller = registerController(uid);
    broadcastToUser(uid, { type: 'AGENT_STARTED', agentId: agent.id, agentName: agent.name, intent: prompt.slice(0, 80) });

    try {
      const result = await orchestrateJarvisTurn({
        userMessage: prompt,
        preferredAgentId: agent.id,
        history: [],
        memories,
        attachments,
        currentTimeIso: new Date().toISOString(),
      });

      if (controller.signal.aborted) {
        broadcastToUser(uid, { type: 'AGENT_HALTED', agentId: agent.id });
        res.status(499).json({ error: 'Execution aborted by emergency stop.' });
        return;
      }

      broadcastToUser(uid, {
        type: 'AGENT_COMPLETED',
        agentId: result.agentId,
        agentName: result.agentName,
        durationMs: result.durationMs,
      });
      res.json(result);
    } catch (error) {
      const parsed = parseGeminiError(error);
      broadcastToUser(uid, {
        type: 'AGENT_FAILED',
        agentId: agent.id,
        error: parsed.message,
      });
      handleAiError(res, 'Agent execution error', error);
    } finally {
      releaseController(uid, controller);
    }
  });

  // Central Intelligence Chat
  app.post('/api/chat', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active. Resume system operations in the header to continue.' });
      return;
    }

    const message = String(req.body?.message || '').trim();
    if (!message && (!Array.isArray(req.body?.attachments) || req.body.attachments.length === 0)) {
      res.status(400).json({ error: 'Message or attachment is required.' });
      return;
    }

    const preferredAgentId = (req.body?.preferredAgentId || 'auto') as AgentId | 'auto';
    const history = Array.isArray(req.body?.history) ? req.body.history : [];
    const memories = Array.isArray(req.body?.memories) ? req.body.memories : [];
    const workspaceContext = req.body?.workspaceContext;
    const attachments = Array.isArray(req.body?.attachments) ? req.body.attachments : [];

    const controller = registerController(uid);
    broadcastToUser(uid, { type: 'INTELLIGENCE_THINKING', messagePreview: message.slice(0, 60) });

    try {
      const result = await orchestrateJarvisTurn({
        userMessage: message || 'Analyze the attached file(s).',
        preferredAgentId,
        history,
        memories,
        workspaceContext,
        attachments,
        currentTimeIso: new Date().toISOString(),
      });

      if (controller.signal.aborted) {
        res.status(499).json({ error: 'Request halted by emergency stop.' });
        return;
      }

      broadcastToUser(uid, {
        type: 'AGENT_COMPLETED',
        agentId: result.agentId,
        agentName: result.agentName,
        intent: result.intent,
        durationMs: result.durationMs,
      });

      res.json(result);
    } catch (error) {
      handleAiError(res, 'Chat orchestration error', error);
    } finally {
      releaseController(uid, controller);
    }
  });

  // Voice: Speech-to-Text (gemini-3.5-transcribe via v1beta with multimodal fallback)
  app.post('/api/voice/transcribe', async (req: AuthRequest, res) => {
    try {
      const base64Audio = String(req.body?.audioBase64 || '');
      const rawMimeType = String(req.body?.mimeType || 'audio/webm');
      const mimeType = rawMimeType.split(';')[0].trim() || 'audio/webm';
      if (!base64Audio) {
        res.status(400).json({ error: 'audioBase64 is required.' });
        return;
      }

      const response = await generateContentResilient(
        {
          model: MODELS.TRANSCRIBE,
          contents: {
            parts: [
              { inlineData: { mimeType, data: base64Audio } },
              { text: 'Transcribe this spoken audio accurately. Return only the spoken words.' },
            ],
          },
        },
        {
          client: ttsAi,
          allowLiteFallback: true,
          fallbackModel: MODELS.INTELLIGENCE,
          maxRetries: 1,
        },
      );

      res.json({ transcript: (response.text ?? '').trim() });
    } catch (error) {
      handleAiError(res, 'Transcription error', error);
    }
  });

  // Voice: Text-to-Speech (gemini-3.8-flash-lite-tts via v1beta) with cache & quota cooldown fallback
  const TTS_CACHE_MAX = 40;
  const TTS_QUOTA_COOLDOWN_MS = 90_000;
  const ttsAudioCache = new Map<string, string>();
  let ttsCooldownUntil = 0;

  app.post('/api/voice/tts', async (req: AuthRequest, res) => {
    try {
      const text = String(req.body?.text || '').trim().slice(0, 2500);
      const voiceName = String(req.body?.voiceName || 'Kore');
      const allowedVoices = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);
      const selectedVoice = allowedVoices.has(voiceName) ? voiceName : 'Kore';

      const rawPitch = Number(req.body?.voicePitch);
      const voicePitch = Number.isFinite(rawPitch)
        ? Math.max(-6, Math.min(6, Math.round(rawPitch)))
        : 0;

      const rawSpeed = Number(req.body?.voiceSpeed);
      const voiceSpeed = Number.isFinite(rawSpeed)
        ? Math.max(0.75, Math.min(1.5, Number(rawSpeed.toFixed(2))))
        : 1.0;

      if (!text) {
        res.status(400).json({ error: 'Text is required for speech synthesis.' });
        return;
      }

      const appliedProfile = {
        voiceName: selectedVoice,
        voicePitch,
        voiceSpeed,
      };

      const cacheKey = `${selectedVoice}|${voicePitch}|${voiceSpeed}|${text}`;
      const cachedAudio = ttsAudioCache.get(cacheKey);
      if (cachedAudio) {
        // Refresh LRU position
        ttsAudioCache.delete(cacheKey);
        ttsAudioCache.set(cacheKey, cachedAudio);
        res.json({
          audioBase64: cachedAudio,
          mimeType: 'audio/wav',
          cached: true,
          appliedProfile,
        });
        return;
      }

      if (Date.now() < ttsCooldownUntil) {
        res.json({
          audioBase64: '',
          fallback: 'browser_tts',
          reason: 'quota_cooldown',
          appliedProfile,
        });
        return;
      }

      const pitchStyle =
        voicePitch <= -4
          ? 'deep, resonant, authoritative lower vocal register'
          : voicePitch <= -1
            ? 'slightly deeper, warm vocal register'
            : voicePitch === 0
              ? 'balanced, natural vocal pitch'
              : voicePitch <= 3
                ? 'slightly brighter, crisp vocal register'
                : 'elevated, bright, energetic higher vocal register';

      const speedStyle =
        voiceSpeed <= 0.85
          ? 'slow, deliberate, unhurried pacing'
          : voiceSpeed < 0.95
            ? 'measured, relaxed pacing'
            : voiceSpeed <= 1.05
              ? 'natural conversational pacing'
              : voiceSpeed <= 1.25
                ? 'brisk, focused pacing'
                : 'fast, crisp, high-tempo pacing';

      const response = await ttsAi.models.generateContent({
        model: MODELS.TTS,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text,
                speechMetadata: {
                  style: `Calm, intelligent, articulate personal AI assistant with ${pitchStyle} and ${speedStyle}`,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: selectedVoice },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.json({
          audioBase64: '',
          fallback: 'browser_tts',
          reason: 'empty_payload',
          appliedProfile,
        });
        return;
      }

      ttsAudioCache.set(cacheKey, base64Audio);
      if (ttsAudioCache.size > TTS_CACHE_MAX) {
        const oldestKey = ttsAudioCache.keys().next().value;
        if (oldestKey) ttsAudioCache.delete(oldestKey);
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: 'audio/wav',
        appliedProfile,
      });
    } catch (error) {
      const parsed = parseGeminiError(error);
      if (parsed.isQuotaError || parsed.status === 503) {
        ttsCooldownUntil = Date.now() + TTS_QUOTA_COOLDOWN_MS;
        res.json({
          audioBase64: '',
          fallback: 'browser_tts',
          reason: parsed.isQuotaError ? 'quota_cooldown' : 'service_unavailable',
        });
        return;
      }
      handleAiError(res, 'TTS error', error);
    }
  });

  // Semantic Memory Embedding & Search
  app.post('/api/memory/embed', async (req: AuthRequest, res) => {
    try {
      const text = String(req.body?.text || '').trim();
      if (!text) {
        res.status(400).json({ error: 'Text is required.' });
        return;
      }
      const embedding = await generateEmbedding(text);
      res.json({ embedding });
    } catch (error) {
      handleAiError(res, 'Embedding error', error);
    }
  });

  app.post('/api/memory/search', async (req: AuthRequest, res) => {
    try {
      const queryText = String(req.body?.query || '').trim();
      const candidates = Array.isArray(req.body?.memories) ? req.body.memories : [];
      if (!queryText) {
        res.status(400).json({ error: 'Query text is required.' });
        return;
      }

      try {
        const queryEmbedding = await generateEmbedding(queryText);
        const ranked = candidates
          .map((item: { id: string; title: string; content: string; layer: string; sourceType: string; embedding?: number[] }) => {
            const vec = Array.isArray(item.embedding) ? item.embedding : [];
            const score = vec.length > 0 ? cosineSimilarity(queryEmbedding, vec) : 0;
            return { ...item, similarity: Number(score.toFixed(4)) };
          })
          .sort((a: { similarity: number }, b: { similarity: number }) => b.similarity - a.similarity)
          .slice(0, 8);

        res.json({ results: ranked });
      } catch {
        // Fallback to local token overlap ranking when embedding quota is saturated
        const queryTerms = new Set(queryText.toLowerCase().split(/\W+/).filter((t) => t.length > 2));
        const ranked = candidates
          .map((item: { id: string; title: string; content: string; layer: string; sourceType: string }) => {
            const hay = `${item.title || ''} ${item.content || ''}`.toLowerCase();
            let hits = 0;
            for (const term of queryTerms) {
              if (hay.includes(term)) hits += 1;
            }
            const score = queryTerms.size > 0 ? hits / queryTerms.size : 0;
            return { ...item, similarity: Number(score.toFixed(4)) };
          })
          .sort((a: { similarity: number }, b: { similarity: number }) => b.similarity - a.similarity)
          .slice(0, 8);
        res.json({ results: ranked });
      }
    } catch (error) {
      handleAiError(res, 'Semantic search error', error);
    }
  });

  // Research Center (Live Google Search + URL Context)
  app.post('/api/research', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active.' });
      return;
    }

    try {
      const topic = String(req.body?.topic || '').trim();
      const urls = Array.isArray(req.body?.urls) ? req.body.urls.map(String) : [];
      const depth = req.body?.depth === 'brief' ? 'brief' : 'comprehensive';

      if (!topic) {
        res.status(400).json({ error: 'Research topic is required.' });
        return;
      }

      broadcastToUser(uid, { type: 'AGENT_STARTED', agentId: 'research', agentName: 'Research Agent', intent: topic.slice(0, 80) });
      const report = await runResearchQuery(topic, urls, depth);
      broadcastToUser(uid, { type: 'AGENT_COMPLETED', agentId: 'research', agentName: 'Research Agent', durationMs: report.durationMs });

      res.json(report);
    } catch (error) {
      handleAiError(res, 'Research error', error);
    }
  });

  // Live Feed: Global Tech, Business, Startups & AI Tools Trending News (Google Search Grounded)
  app.get('/api/live-feed/news', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active.' });
      return;
    }

    const rawCategory = String(req.query.category || 'all').trim();
    const validCategories = new Set<LiveFeedCategory>([
      'all',
      'world_tech',
      'business',
      'startups',
      'ai_tools',
    ]);
    const category: LiveFeedCategory = validCategories.has(rawCategory as LiveFeedCategory)
      ? (rawCategory as LiveFeedCategory)
      : 'all';
    const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';

    try {
      const feed = await fetchLiveTrendingNews(category, forceRefresh);
      res.json(feed);
    } catch (error) {
      handleAiError(res, 'Live feed news error', error);
    }
  });

  // World Radar: Live Global Trending Tech, Business Summits, Competitions, Startups & Tech Fests
  app.get('/api/world-radar/trends', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active.' });
      return;
    }

    const rawCategory = String(req.query.category || 'all').trim();
    const validCategories = new Set<WorldTrendCategory>([
      'all',
      'trending_tech',
      'business_summit',
      'competition',
      'startup',
      'tech_fest',
    ]);
    const category: WorldTrendCategory = validCategories.has(rawCategory as WorldTrendCategory)
      ? (rawCategory as WorldTrendCategory)
      : 'all';

    const rawRegion = String(req.query.region || 'global').trim();
    const validRegions = new Set<WorldTrendRegion>(['global', 'americas', 'emea', 'apac']);
    const region: WorldTrendRegion = validRegions.has(rawRegion as WorldTrendRegion)
      ? (rawRegion as WorldTrendRegion)
      : 'global';

    const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';

    try {
      const data = await fetchWorldRadarTrends(category, region, forceRefresh);
      res.json(data);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to load live global trends.';
      console.error('World radar trends error:', msg);
      res.status(502).json({ error: msg });
    }
  });

  // World Radar: Live India City-by-City Trending Map & Data (20 major cities + live weather)
  app.get('/api/world-radar/india-trends', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active.' });
      return;
    }

    const rawZone = String(req.query.zone || 'all').trim();
    const validZones = new Set<IndiaZone>([
      'all',
      'north',
      'south',
      'west',
      'east',
      'central',
      'northeast',
    ]);
    const zone: IndiaZone = validZones.has(rawZone as IndiaZone) ? (rawZone as IndiaZone) : 'all';
    const cityId = String(req.query.city || '').trim().toLowerCase() || undefined;
    const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';

    try {
      const data = await fetchIndiaRadarTrends({ zone, cityId, forceRefresh });
      res.json(data);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to load live India city trends.';
      console.error('India radar trends error:', msg);
      res.status(502).json({ error: msg });
    }
  });

  // World Radar: Real-Time Weather Forecast, Air Quality & Atmospheric Risk Predictor
  app.get('/api/world-radar/weather', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active.' });
      return;
    }

    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      res.status(400).json({ error: 'Valid numeric lat (-90..90) and lon (-180..180) are required.' });
      return;
    }

    const label = String(req.query.label || '').trim().slice(0, 80);
    const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';

    try {
      const data = await fetchWeatherForecast(lat, lon, label, forceRefresh);
      res.json(data);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to fetch live weather forecast.';
      console.error('Weather forecast error:', msg);
      res.status(502).json({ error: msg });
    }
  });

  // World Radar: Live RainViewer Satellite & Precipitation Radar Frames Manifest
  app.get('/api/world-radar/radar-frames', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active.' });
      return;
    }

    const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';
    try {
      const data = await fetchSatelliteRadarManifest(forceRefresh);
      res.json(data);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to load live satellite radar frames.';
      console.error('Satellite radar frames error:', msg);
      res.status(502).json({ error: msg });
    }
  });

  // World Radar: Global Cities Live Air Quality Index (AQI) & Pollutant Telemetry
  app.get('/api/world-radar/global-aqi', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active.' });
      return;
    }

    const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';
    try {
      const data = await fetchGlobalCitiesAqi(forceRefresh);
      res.json(data);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to load global AQI telemetry.';
      console.error('Global AQI error:', msg);
      res.status(502).json({ error: msg });
    }
  });

  // World Radar: Global Synoptic Wind Vectors, MSL Pressure Isobars, Severity Warnings & Storm Tracks
  app.get('/api/world-radar/synoptic', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active.' });
      return;
    }

    const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';
    try {
      const data = await fetchGlobalSynopticData(forceRefresh);
      res.json(data);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to load global synoptic weather grid.';
      console.error('Global synoptic error:', msg);
      res.status(502).json({ error: msg });
    }
  });

  // World Radar: 3D Atmospheric Aerosol Optical Depth (AOD), Mineral Dust & Particulate Grid
  app.get('/api/world-radar/aerosols', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active.' });
      return;
    }

    const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';
    try {
      const data = await fetchGlobalAerosolData(forceRefresh);
      res.json(data);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to load global aerosol telemetry.';
      console.error('Global aerosol error:', msg);
      res.status(502).json({ error: msg });
    }
  });

  // Live Markets: Trending Stocks, Cryptocurrency & Technical Signals
  app.get('/api/markets', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active.' });
      return;
    }

    const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';
    try {
      const data = await fetchMarketsOverview(forceRefresh);
      res.json(data);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to load live market data.';
      console.error('Markets overview error:', msg);
      res.status(502).json({ error: msg });
    }
  });

  app.get('/api/markets/quote', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active.' });
      return;
    }

    const symbol = String(req.query.symbol || '').trim().toUpperCase();
    if (!/^[A-Z0-9.\-^]{1,12}$/.test(symbol)) {
      res.status(400).json({ error: 'Provide a valid ticker symbol (1-12 alphanumeric chars).' });
      return;
    }

    try {
      const quote = await fetchStockQuote(symbol);
      res.json(quote);
    } catch (error) {
      const msg = error instanceof Error ? error.message : `Unable to fetch quote for ${symbol}.`;
      res.status(404).json({ error: msg });
    }
  });

  app.post('/api/markets/analyze', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active.' });
      return;
    }

    const symbol = String(req.body?.symbol || '').trim().toUpperCase();
    const name = String(req.body?.name || symbol).trim();
    const kind = req.body?.kind === 'crypto' ? 'crypto' : 'stock';
    const price = Number(req.body?.price);
    if (!symbol || !Number.isFinite(price)) {
      res.status(400).json({ error: 'Valid symbol and live price are required for analysis.' });
      return;
    }

    try {
      const analysis = await generateMarketAssetAnalysis({
        symbol,
        name,
        kind,
        price,
        currency: String(req.body?.currency || 'USD').slice(0, 8),
        change24hPct: Number.isFinite(Number(req.body?.change24hPct)) ? Number(req.body.change24hPct) : 0,
        change7dPct: Number.isFinite(Number(req.body?.change7dPct)) ? Number(req.body.change7dPct) : 0,
        high24h: Number.isFinite(Number(req.body?.high24h)) ? Number(req.body.high24h) : price,
        low24h: Number.isFinite(Number(req.body?.low24h)) ? Number(req.body.low24h) : price,
        marketCap: req.body?.marketCap === null || !Number.isFinite(Number(req.body?.marketCap)) ? null : Number(req.body.marketCap),
        volume24h: req.body?.volume24h === null || !Number.isFinite(Number(req.body?.volume24h)) ? null : Number(req.body.volume24h),
        rsi14: req.body?.rsi14 === null || !Number.isFinite(Number(req.body?.rsi14)) ? null : Number(req.body.rsi14),
        smaShort: req.body?.smaShort === null || !Number.isFinite(Number(req.body?.smaShort)) ? null : Number(req.body.smaShort),
        volatilityPct: Number.isFinite(Number(req.body?.volatilityPct)) ? Number(req.body.volatilityPct) : 0,
        signal: req.body?.signal === 'bullish' || req.body?.signal === 'bearish' ? req.body.signal : 'neutral',
      });
      res.json(analysis);
    } catch (error) {
      handleAiError(res, 'Market analysis error', error);
    }
  });

  // Live AI Product Launches & Trending Open Models Feed
  app.get('/api/ai-launches', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active.' });
      return;
    }

    const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';
    try {
      const data = await fetchAiProductLaunches(forceRefresh);
      res.json(data);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to load AI product launches.';
      console.error('AI launches error:', msg);
      res.status(502).json({ error: msg });
    }
  });

  // Tasks: Natural-language Voice Command Interpreter & AI Breakdown
  app.post('/api/tasks/voice-command', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active.' });
      return;
    }

    const transcript = String(req.body?.transcript || '').trim();
    if (!transcript) {
      res.status(400).json({ error: 'Voice transcript is required.' });
      return;
    }

    const tasks = Array.isArray(req.body?.tasks)
      ? (req.body.tasks as CompactTaskSnapshot[])
      : [];
    const selectedTaskId =
      typeof req.body?.selectedTaskId === 'string' ? req.body.selectedTaskId : null;

    try {
      const command = await parseTaskVoiceCommand({
        transcript,
        tasks,
        selectedTaskId,
        currentTimeIso: new Date().toISOString(),
      });
      res.json(command);
    } catch (error) {
      handleAiError(res, 'Task voice command error', error);
    }
  });

  app.post('/api/tasks/breakdown', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active.' });
      return;
    }

    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    if (!title) {
      res.status(400).json({ error: 'Task title is required for breakdown.' });
      return;
    }

    try {
      const items = await generateTaskBreakdown({ title, description });
      res.json({ items });
    } catch (error) {
      handleAiError(res, 'Task breakdown error', error);
    }
  });

  // Automations: Cron Schedule Registry & Execution Logs
  app.post('/api/automations/sync', (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    const rawList = Array.isArray(req.body?.automations)
      ? (req.body.automations as SyncedAutomation[])
      : [];
    syncUserAutomations(uid, rawList);

    const nextSchedules: Record<string, string | null> = {};
    for (const item of rawList) {
      if (item?.id && item.triggerType === 'schedule' && item.scheduleExpr) {
        nextSchedules[item.id] = getNextCronRunIso(item.scheduleExpr);
      }
    }
    res.json({ synced: rawList.length, nextSchedules });
  });

  app.get('/api/automations/runs', (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    const runs = getUserAutomationRuns(uid);
    res.json({
      runs,
      pendingSync: runs.filter((r) => !r.syncedToFirestore),
    });
  });

  app.post('/api/automations/runs/ack', (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    const runIds = Array.isArray(req.body?.runIds) ? req.body.runIds.map(String) : [];
    acknowledgeAutomationRuns(uid, runIds);
    res.json({ ok: true });
  });

  app.post('/api/automations/:automationId/trigger', async (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    const automationId = String(req.params.automationId || '').trim();
    const record = getAutomationById(automationId);
    if (!record || record.ownerId !== uid) {
      res.status(404).json({ error: 'Workflow not found.' });
      return;
    }

    const triggerSource = req.body?.triggerSource === 'webhook' ? 'webhook' : 'manual';
    try {
      const event = await executeSyncedWorkflow({
        automation: record.automation,
        triggerSource,
        webhookPayload: req.body?.payload,
        isUserHalted: (id) => emergencyHaltedUsers.has(id),
        onBroadcast: broadcastToUser,
      });
      res.json(event);
    } catch (error) {
      handleAiError(res, 'Workflow trigger error', error);
    }
  });

  // Global Cross-App Command & Voice Router
  app.post('/api/command/route', async (req: AuthRequest, res) => {
    const command = String(req.body?.command || '').trim();
    if (!command) {
      res.status(400).json({ error: 'Command text is required.' });
      return;
    }
    const workflows = Array.isArray(req.body?.workflows)
      ? (req.body.workflows as Array<{ id: string; name: string }>)
      : [];
    try {
      const result = await routeGlobalCommand({ command, workflows });
      res.json(result);
    } catch (error) {
      handleAiError(res, 'Global command routing error', error);
    }
  });

  // Restricted VM Sandbox Execution (requires explicit confirmation flag)
  app.post('/api/sandbox/execute', (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    if (emergencyHaltedUsers.has(uid)) {
      res.status(423).json({ error: 'Emergency stop is active.' });
      return;
    }
    if (req.body?.confirmed !== true) {
      res.status(403).json({ error: 'Explicit user confirmation is required before executing scripts in the sandbox.' });
      return;
    }

    const code = String(req.body?.code || '');
    const inputData = req.body?.inputData;
    const output = executeInSandbox(code, inputData);
    broadcastToUser(uid, {
      type: 'SANDBOX_EXECUTED',
      success: output.success,
      durationMs: output.durationMs,
    });
    res.json(output);
  });

  // Safe URL Metadata Extraction (SSRF-hardened)
  app.post('/api/tools/url-inspect', async (req: AuthRequest, res) => {
    try {
      const rawUrl = String(req.body?.url || '').trim();
      const validated = validateExternalUrl(rawUrl);
      const response = await generateContentResilient({
        model: MODELS.INTELLIGENCE,
        contents: `Inspect and summarize the key structured facts from ${validated.toString()}.`,
        config: {
          tools: [{ urlContext: {} }],
        },
      });
      res.json({ url: validated.toString(), summary: (response.text ?? '').trim() });
    } catch (error) {
      handleAiError(res, 'URL inspection error', error);
    }
  });

  // Google Workspace Proxy Routes (Token forwarded from client in-memory OAuth session)
  app.get('/api/workspace/gmail/messages', async (req: AuthRequest, res) => {
    const token = getWorkspaceToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Workspace authorization required.', code: 'WORKSPACE_AUTH_REQUIRED' });
      return;
    }
    try {
      const listRes = await fetch(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=10',
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const listJson = (await listRes.json()) as { messages?: Array<{ id: string }>; error?: unknown };
      if (!listRes.ok) {
        res.status(listRes.status).json({ error: formatGoogleError(listJson, 'Failed to list Gmail messages') });
        return;
      }

      const ids = (listJson.messages ?? []).slice(0, 8);
      const details = await Promise.all(
        ids.map(async (m) => {
          const msgRes = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
            { headers: { Authorization: `Bearer ${token}` } },
          );
          if (!msgRes.ok) return null;
          const msgData = (await msgRes.json()) as {
            id: string;
            snippet?: string;
            payload?: { headers?: Array<{ name: string; value: string }> };
          };
          const headers = msgData.payload?.headers ?? [];
          const find = (name: string) =>
            headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
          return {
            id: msgData.id,
            subject: find('Subject') || '(No Subject)',
            from: find('From') || 'Unknown sender',
            date: find('Date'),
            snippet: msgData.snippet || '',
          };
        }),
      );

      res.json({ messages: details.filter(Boolean) });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Gmail request failed' });
    }
  });

  app.post('/api/workspace/gmail/send', async (req: AuthRequest, res) => {
    const token = getWorkspaceToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Workspace authorization required.', code: 'WORKSPACE_AUTH_REQUIRED' });
      return;
    }
    if (req.body?.confirmed !== true) {
      res.status(403).json({ error: 'Explicit confirmation is required before sending an email.' });
      return;
    }
    const to = String(req.body?.to || '').trim();
    const subject = String(req.body?.subject || '').trim();
    const body = String(req.body?.body || '').trim();
    if (!to || !subject || !body) {
      res.status(400).json({ error: 'Recipient (to), subject, and body are required.' });
      return;
    }

    try {
      const mime = [
        `To: ${to}`,
        `Subject: ${subject}`,
        'Content-Type: text/plain; charset=utf-8',
        '',
        body,
      ].join('\r\n');
      const raw = Buffer.from(mime)
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');

      const sendRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ raw }),
      });
      const sendJson = await sendRes.json();
      if (!sendRes.ok) {
        res.status(sendRes.status).json({ error: formatGoogleError(sendJson, 'Failed to send email') });
        return;
      }
      res.json({ sent: true, result: sendJson });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to send email' });
    }
  });

  app.get('/api/workspace/calendar/events', async (req: AuthRequest, res) => {
    const token = getWorkspaceToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Workspace authorization required.', code: 'WORKSPACE_AUTH_REQUIRED' });
      return;
    }
    try {
      const timeMin = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const calRes = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(timeMin)}&maxResults=15&singleEvents=true&orderBy=startTime`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const calJson = (await calRes.json()) as { items?: unknown[]; error?: unknown };
      if (!calRes.ok) {
        res.status(calRes.status).json({ error: formatGoogleError(calJson, 'Failed to list calendar events') });
        return;
      }
      res.json({ events: calJson.items ?? [] });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Calendar request failed' });
    }
  });

  app.post('/api/workspace/calendar/events', async (req: AuthRequest, res) => {
    const token = getWorkspaceToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Workspace authorization required.', code: 'WORKSPACE_AUTH_REQUIRED' });
      return;
    }
    if (req.body?.confirmed !== true) {
      res.status(403).json({ error: 'Explicit confirmation is required before creating calendar events.' });
      return;
    }
    const summary = String(req.body?.summary || '').trim();
    const startIso = String(req.body?.startIso || '').trim();
    const endIso = String(req.body?.endIso || '').trim();
    const description = String(req.body?.description || '');
    if (!summary || !startIso) {
      res.status(400).json({ error: 'Event summary and startIso are required.' });
      return;
    }

    try {
      const startDate = new Date(startIso);
      const endDate = endIso ? new Date(endIso) : new Date(startDate.getTime() + 60 * 60 * 1000);
      const calRes = await fetch(
        'https://www.googleapis.com/calendar/v3/calendars/primary/events',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            summary,
            description,
            start: { dateTime: startDate.toISOString() },
            end: { dateTime: endDate.toISOString() },
          }),
        },
      );
      const calJson = await calRes.json();
      if (!calRes.ok) {
        res.status(calRes.status).json({ error: formatGoogleError(calJson, 'Failed to create event') });
        return;
      }
      res.json({ created: true, event: calJson });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Calendar creation failed' });
    }
  });

  app.get('/api/workspace/drive/files', async (req: AuthRequest, res) => {
    const token = getWorkspaceToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Workspace authorization required.', code: 'WORKSPACE_AUTH_REQUIRED' });
      return;
    }
    try {
      const driveRes = await fetch(
        'https://www.googleapis.com/drive/v3/files?pageSize=15&fields=files(id,name,mimeType,modifiedTime,webViewLink)&orderBy=modifiedTime%20desc',
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const driveJson = (await driveRes.json()) as { files?: unknown[]; error?: unknown };
      if (!driveRes.ok) {
        res.status(driveRes.status).json({ error: formatGoogleError(driveJson, 'Failed to list Drive files') });
        return;
      }
      res.json({ files: driveJson.files ?? [] });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Drive request failed' });
    }
  });

  app.get('/api/workspace/docs/read', async (req: AuthRequest, res) => {
    const token = getWorkspaceToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Workspace authorization required.' });
      return;
    }
    const documentId = String(req.query.documentId || '').trim();
    if (!documentId) {
      res.status(400).json({ error: 'documentId is required.' });
      return;
    }
    try {
      const docRes = await fetch(
        `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const docJson = await docRes.json();
      if (!docRes.ok) {
        res.status(docRes.status).json({ error: formatGoogleError(docJson, 'Failed to read Google Doc') });
        return;
      }
      res.json(docJson);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Docs request failed' });
    }
  });

  app.get('/api/workspace/sheets/read', async (req: AuthRequest, res) => {
    const token = getWorkspaceToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Workspace authorization required.' });
      return;
    }
    const spreadsheetId = String(req.query.spreadsheetId || '').trim();
    if (!spreadsheetId) {
      res.status(400).json({ error: 'spreadsheetId is required.' });
      return;
    }
    try {
      const metaRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties.title`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const metaJson = (await metaRes.json()) as {
        properties?: { title?: string };
        sheets?: Array<{ properties?: { title?: string } }>;
        error?: unknown;
      };
      if (!metaRes.ok) {
        res.status(metaRes.status).json({ error: formatGoogleError(metaJson, 'Failed to read Sheet metadata') });
        return;
      }
      const firstSheet = metaJson.sheets?.[0]?.properties?.title;
      if (!firstSheet) {
        res.json({ title: metaJson.properties?.title || 'Spreadsheet', sheetName: '', values: [] });
        return;
      }
      const range = `${firstSheet}!A1:Z50`;
      const valuesRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const valuesJson = (await valuesRes.json()) as { values?: unknown[][] };
      res.json({
        title: metaJson.properties?.title || 'Spreadsheet',
        sheetName: firstSheet,
        values: valuesJson.values ?? [],
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Sheets request failed' });
    }
  });

  // Mount Vite middleware in dev, or static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(3000, '0.0.0.0', () => {
    console.log('JARVIS AI server listening on http://0.0.0.0:3000');
  });

  startAutomationScheduler({
    isUserHalted: (uid) => emergencyHaltedUsers.has(uid),
    onBroadcast: broadcastToUser,
  });
}

startServer().catch((err) => {
  console.error('Failed to start JARVIS server:', err);
  process.exit(1);
});

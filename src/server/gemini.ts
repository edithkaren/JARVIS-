import { GoogleGenAI, type GenerateContentResponse } from '@google/genai';

if (!process.env.GEMINI_API_KEY) {
  console.warn('GEMINI_API_KEY is not set in environment variables.');
}

export const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || '',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || '',
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export const MODELS = {
  INTELLIGENCE: 'gemini-4-hydrogen',
  LITE: 'gemini-3.5-flash-lite',
  TRANSCRIBE: 'gemini-3.5-transcribe',
  TTS: 'gemini-3.8-flash-lite-tts',
  EMBEDDING: 'gemini-embedding-2',
} as const;

export interface ParsedGeminiError {
  status: number;
  isQuotaError: boolean;
  message: string;
}

export function parseGeminiError(err: unknown): ParsedGeminiError {
  const rawMessage = err instanceof Error ? err.message : String(err || 'Unknown AI error');
  const statusProp =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : NaN;

  const isQuotaError =
    statusProp === 429 ||
    /\b429\b|RESOURCE_EXHAUSTED|quota|rate[- ]limit/i.test(rawMessage);

  if (isQuotaError) {
    return {
      status: 429,
      isQuotaError: true,
      message:
        'Gemini API rate limit or quota reached. Please wait a few seconds and try again, or verify your Gemini API plan quota.',
    };
  }

  // Extract clean inner message if SDK wrapped JSON
  const jsonStart = rawMessage.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: { code?: number; message?: string };
      };
      if (parsed?.error?.message) {
        return {
          status: Number(parsed.error.code) || (Number.isFinite(statusProp) ? statusProp : 500),
          isQuotaError: parsed.error.code === 429,
          message: parsed.error.message,
        };
      }
    } catch {
      // Fall through to raw message
    }
  }

  return {
    status: Number.isFinite(statusProp) && statusProp >= 400 ? statusProp : 500,
    isQuotaError: false,
    message: rawMessage,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type GenerateContentParams = Parameters<typeof ai.models.generateContent>[0];

// Short-lived circuit-breaker timestamps so transient demand spikes or Search Grounding
// quota exhaustion do not stall every subsequent chat turn.
let intelligenceCooldownUntil = 0;
let searchGroundingCooldownUntil = 0;

function hasSearchOrUrlTools(config: unknown): boolean {
  if (!config || typeof config !== 'object') return false;
  const tools = (config as { tools?: unknown }).tools;
  return Array.isArray(tools) && tools.length > 0;
}

function cloneConfigForModel(
  config: GenerateContentParams['config'],
  targetModel: string,
  stripTools: boolean,
): GenerateContentParams['config'] {
  if (!config || typeof config !== 'object') return config;
  const next = { ...(config as Record<string, unknown>) };
  if (targetModel === MODELS.LITE && 'thinkingConfig' in next) {
    delete next.thinkingConfig;
  }
  if (stripTools && 'tools' in next) {
    delete next.tools;
  }
  return next as GenerateContentParams['config'];
}

export async function generateContentResilient(
  params: GenerateContentParams,
  options?: {
    allowLiteFallback?: boolean;
    fallbackModel?: string;
    client?: GoogleGenAI;
    maxRetries?: number;
    onToolsBypassed?: () => void;
  },
): Promise<GenerateContentResponse> {
  const client = options?.client ?? ai;
  const allowLiteFallback = options?.allowLiteFallback !== false;
  const maxRetries = options?.maxRetries ?? 1;
  const primaryFallback = options?.fallbackModel ?? (allowLiteFallback ? MODELS.LITE : undefined);
  const hadTools = hasSearchOrUrlTools(params.config);

  const now = Date.now();
  const skipPrimaryDueToCooldown =
    params.model === MODELS.INTELLIGENCE &&
    Boolean(primaryFallback) &&
    now < intelligenceCooldownUntil;

  const initialStripTools = hadTools && now < searchGroundingCooldownUntil;
  if (initialStripTools) {
    options?.onToolsBypassed?.();
  }

  let lastError: unknown;

  if (!skipPrimaryDueToCooldown) {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const effectiveConfig = cloneConfigForModel(params.config, params.model, initialStripTools);
        return await client.models.generateContent({
          ...params,
          ...(effectiveConfig ? { config: effectiveConfig } : {}),
        });
      } catch (err) {
        lastError = err;
        const parsed = parseGeminiError(err);
        const isTransient = parsed.isQuotaError || parsed.status === 503;
        const isModelNotFound =
          parsed.status === 404 || /NOT_FOUND|is not found|not supported/i.test(parsed.message);

        if (params.model === MODELS.INTELLIGENCE && isTransient) {
          intelligenceCooldownUntil = Date.now() + 45_000;
        }
        if (hadTools && !initialStripTools && parsed.isQuotaError) {
          searchGroundingCooldownUntil = Date.now() + 120_000;
        }

        if (!isTransient && !isModelNotFound) {
          throw err;
        }

        // If tools (e.g., googleSearch grounding) triggered a quota error on the primary model,
        // retry the same model once without tools before stepping down, unless it's 503/404.
        if (hadTools && !initialStripTools && parsed.isQuotaError && params.model !== MODELS.LITE) {
          try {
            options?.onToolsBypassed?.();
            const noToolConfig = cloneConfigForModel(params.config, params.model, true);
            return await client.models.generateContent({
              ...params,
              ...(noToolConfig ? { config: noToolConfig } : {}),
            });
          } catch (noToolErr) {
            lastError = noToolErr;
          }
        }

        if (isModelNotFound || (params.model === MODELS.INTELLIGENCE && parsed.status === 503)) {
          break;
        }

        if (attempt < maxRetries) {
          await sleep(1000 * (attempt + 1));
        }
      }
    }
  }

  // Fallback model cascade (e.g., gemini-4-hydrogen -> gemini-3.5-flash-lite)
  if (primaryFallback && params.model !== primaryFallback) {
    const fallbackCandidates =
      allowLiteFallback && primaryFallback !== MODELS.LITE
        ? [primaryFallback, MODELS.LITE]
        : [primaryFallback];

    for (const candidateModel of fallbackCandidates) {
      for (let fbAttempt = 0; fbAttempt <= 1; fbAttempt++) {
        const shouldStripInitially = hadTools && Date.now() < searchGroundingCooldownUntil;
        if (shouldStripInitially) {
          options?.onToolsBypassed?.();
        }
        try {
          const candidateConfig = cloneConfigForModel(
            params.config,
            candidateModel,
            shouldStripInitially,
          );
          return await client.models.generateContent({
            ...params,
            model: candidateModel,
            ...(candidateConfig ? { config: candidateConfig } : {}),
          });
        } catch (fallbackErr) {
          lastError = fallbackErr;
          const parsedFallback = parseGeminiError(fallbackErr);

          // If fallback failed because of attached grounding tools (429 quota or unsupported),
          // retry the fallback model without grounding tools so core intelligence still responds.
          if (
            hadTools &&
            !shouldStripInitially &&
            (parsedFallback.isQuotaError ||
              parsedFallback.status === 400 ||
              parsedFallback.status === 503)
          ) {
            if (parsedFallback.isQuotaError) {
              searchGroundingCooldownUntil = Date.now() + 120_000;
            }
            try {
              options?.onToolsBypassed?.();
              const strippedConfig = cloneConfigForModel(params.config, candidateModel, true);
              return await client.models.generateContent({
                ...params,
                model: candidateModel,
                ...(strippedConfig ? { config: strippedConfig } : {}),
              });
            } catch (strippedErr) {
              lastError = strippedErr;
            }
          }

          if (fbAttempt === 0 && parsedFallback.status === 503) {
            await sleep(900);
            continue;
          }
          break;
        }
      }
    }
  }

  throw lastError;
}

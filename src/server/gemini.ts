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

export async function generateContentResilient(
  params: GenerateContentParams,
  options?: {
    allowLiteFallback?: boolean;
    fallbackModel?: string;
    client?: GoogleGenAI;
    maxRetries?: number;
  },
): Promise<GenerateContentResponse> {
  const client = options?.client ?? ai;
  const allowLiteFallback = options?.allowLiteFallback !== false;
  const maxRetries = options?.maxRetries ?? 1;
  const primaryFallback = options?.fallbackModel ?? (allowLiteFallback ? MODELS.LITE : undefined);

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await client.models.generateContent(params);
    } catch (err) {
      lastError = err;
      const parsed = parseGeminiError(err);
      const isTransient = parsed.isQuotaError || parsed.status === 503;
      const isModelNotFound =
        parsed.status === 404 || /NOT_FOUND|is not found|not supported/i.test(parsed.message);

      if (!isTransient && !isModelNotFound) {
        throw err;
      }

      if (primaryFallback && params.model !== primaryFallback) {
        const fallbackCandidates =
          allowLiteFallback && primaryFallback !== MODELS.LITE
            ? [primaryFallback, MODELS.LITE]
            : [primaryFallback];

        for (const candidateModel of fallbackCandidates) {
          try {
            const candidateConfig = params.config ? { ...params.config } : undefined;
            if (candidateModel === MODELS.LITE && candidateConfig && 'thinkingConfig' in candidateConfig) {
              delete (candidateConfig as Record<string, unknown>).thinkingConfig;
            }
            return await ai.models.generateContent({
              ...params,
              model: candidateModel,
              ...(candidateConfig ? { config: candidateConfig } : {}),
            });
          } catch (fallbackErr) {
            lastError = fallbackErr;
          }
        }
      }

      if (isModelNotFound) {
        throw lastError;
      }

      if (attempt < maxRetries) {
        await sleep(1400 * (attempt + 1));
      }
    }
  }

  throw lastError;
}

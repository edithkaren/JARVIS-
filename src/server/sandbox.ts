import vm from 'node:vm';
import net from 'node:net';

export interface SandboxExecutionResult {
  success: boolean;
  result: string;
  logs: string[];
  durationMs: number;
  error?: string;
}

const BLOCKED_PATTERNS = [
  /\bprocess\b/,
  /\brequire\b/,
  /\bimport\b/,
  /\bglobalThis\b/,
  /\bFunction\b/,
  /\beval\b/,
  /\bchild_process\b/,
  /\bfs\b/,
  /\bfetch\b/,
];

export function executeInSandbox(
  code: string,
  inputData?: unknown,
): SandboxExecutionResult {
  const start = Date.now();
  const trimmed = code.trim();
  if (!trimmed || trimmed.length > 8000) {
    return {
      success: false,
      result: '',
      logs: [],
      durationMs: Date.now() - start,
      error: 'Script must be between 1 and 8000 characters.',
    };
  }

  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        success: false,
        result: '',
        logs: [],
        durationMs: Date.now() - start,
        error: `Blocked restricted identifier matching ${pattern.source} inside sandbox.`,
      };
    }
  }

  const logs: string[] = [];
  const safeConsole = Object.freeze({
    log: (...args: unknown[]) => {
      if (logs.length < 50) {
        logs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
      }
    },
    warn: (...args: unknown[]) => {
      if (logs.length < 50) {
        logs.push('[warn] ' + args.map(String).join(' '));
      }
    },
  });

  const sandboxContext = vm.createContext(
    Object.freeze({
      console: safeConsole,
      Math,
      JSON,
      Date,
      Array,
      Object,
      Number,
      String,
      Boolean,
      DATA: inputData !== undefined ? structuredClone(inputData) : null,
    }),
    {
      codeGeneration: { strings: false, wasm: false },
    },
  );

  try {
    const wrapped = `"use strict"; (() => { ${trimmed} })()`;
    const script = new vm.Script(wrapped, { filename: 'jarvis-sandbox.js' });
    const output = script.runInContext(sandboxContext, { timeout: 1000 });
    return {
      success: true,
      result: output === undefined ? 'undefined' : JSON.stringify(output, null, 2),
      logs,
      durationMs: Date.now() - start,
    };
  } catch (err) {
    return {
      success: false,
      result: '',
      logs,
      durationMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Sandbox execution failed',
    };
  }
}

export function validateExternalUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are permitted.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '169.254.169.254' ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Access to local, loopback, or metadata hosts is forbidden.');
  }

  if (net.isIP(host)) {
    const parts = host.split('.').map(Number);
    if (
      parts[0] === 10 ||
      parts[0] === 127 ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168) ||
      (parts[0] === 169 && parts[1] === 254)
    ) {
      throw new Error('Access to private IPv4 ranges is forbidden.');
    }
  }

  return parsed;
}

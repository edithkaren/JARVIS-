import { auth, getWorkspaceAccessToken } from './firebase';

export async function authedFetch<T = unknown>(
  url: string,
  init: RequestInit = {},
): Promise<T> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required. Please sign in with Google.');
  }

  const idToken = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${idToken}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const workspaceToken = getWorkspaceAccessToken();
  if (workspaceToken) {
    headers.set('X-Workspace-Token', workspaceToken);
  }

  const response = await fetch(url, { ...init, headers });
  const text = await response.text();
  let data: { error?: string; code?: string } = {};

  if (text) {
    try {
      data = JSON.parse(text) as { error?: string; code?: string };
    } catch {
      if (response.ok) {
        throw new Error(`Invalid JSON response from ${url}`);
      }
    }
  }

  if (!response.ok) {
    const err = new Error(data.error || `Request failed with status ${response.status}`);
    (err as Error & { status?: number; code?: string }).status = response.status;
    (err as Error & { status?: number; code?: string }).code = data.code;
    throw err;
  }

  return data as T;
}

export async function connectJarvisWebSocket(
  onEvent: (event: { type: string; [key: string]: unknown }) => void,
): Promise<WebSocket | null> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return null;

  const idToken = await user.getIdToken();
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(idToken)}`;
  const ws = new WebSocket(wsUrl);

  ws.onmessage = (msg) => {
    try {
      const parsed = JSON.parse(String(msg.data)) as { type: string; [key: string]: unknown };
      onEvent(parsed);
    } catch {
      // ignore non-JSON frames
    }
  };

  return ws;
}

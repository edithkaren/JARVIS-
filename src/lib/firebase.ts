import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/documents.readonly',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
] as const;

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

function buildGoogleProvider(
  includeWorkspaceScopes: boolean,
  forceConsent = false,
): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  if (includeWorkspaceScopes) {
    for (const scope of WORKSPACE_SCOPES) {
      provider.addScope(scope);
    }
  }
  provider.setCustomParameters({
    prompt: forceConsent ? 'consent select_account' : 'select_account',
    ...(includeWorkspaceScopes ? { include_granted_scopes: 'true' } : {}),
  });
  return provider;
}

// Workspace OAuth access token is kept strictly in memory (never localStorage/sessionStorage).
let cachedWorkspaceToken: string | null = null;
let isSigningIn = false;

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceToken;
}

export async function signInWithGoogle(
  includeWorkspaceScopes = true,
  options?: { forceConsent?: boolean },
): Promise<{
  user: User;
  workspaceToken: string | null;
}> {
  isSigningIn = true;
  try {
    const provider = buildGoogleProvider(
      includeWorkspaceScopes,
      Boolean(options?.forceConsent),
    );
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (includeWorkspaceScopes && credential?.accessToken) {
      cachedWorkspaceToken = credential.accessToken;
    } else if (!includeWorkspaceScopes) {
      cachedWorkspaceToken = null;
    }
    return {
      user: result.user,
      workspaceToken: cachedWorkspaceToken,
    };
  } finally {
    isSigningIn = false;
  }
}

export async function authorizeWorkspaceScopes(forceConsent = false): Promise<string> {
  isSigningIn = true;
  try {
    const provider = buildGoogleProvider(true, forceConsent);
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google did not return a Workspace access token.');
    }
    cachedWorkspaceToken = credential.accessToken;
    return cachedWorkspaceToken;
  } finally {
    isSigningIn = false;
  }
}

export async function resetGoogleSignIn(options?: {
  reauthenticate?: boolean;
  includeWorkspaceScopes?: boolean;
}): Promise<{
  user: User | null;
  workspaceToken: string | null;
}> {
  cachedWorkspaceToken = null;
  isSigningIn = false;
  await signOut(auth);

  // Clear any stale Firebase Auth local/session persistence keys
  try {
    if (typeof window !== 'undefined') {
      for (const store of [window.localStorage, window.sessionStorage]) {
        const keysToRemove: string[] = [];
        for (let i = 0; i < store.length; i++) {
          const key = store.key(i);
          if (key && key.startsWith('firebase:')) {
            keysToRemove.push(key);
          }
        }
        keysToRemove.forEach((k) => store.removeItem(k));
      }
    }
  } catch {
    // Ignore storage restrictions
  }

  if (options?.reauthenticate) {
    const res = await signInWithGoogle(options.includeWorkspaceScopes ?? true, {
      forceConsent: true,
    });
    return res;
  }

  return { user: null, workspaceToken: null };
}

export async function logout(): Promise<void> {
  cachedWorkspaceToken = null;
  await signOut(auth);
}

export function subscribeAuth(
  onUser: (user: User | null, hasWorkspaceToken: boolean) => void,
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedWorkspaceToken = null;
      onUser(null, false);
      return;
    }
    if (!isSigningIn) {
      onUser(user, Boolean(cachedWorkspaceToken));
    }
  });
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firestore client is offline. Please verify Firebase configuration.');
    }
  }
}

void testConnection();

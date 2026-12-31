import { createClient, type Session, type User } from '@supabase/supabase-js';

export type { User };

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/calendar.events',
];

const WANTS_WORKSPACE = 'hk_connect_workspace';
// Kept in memory only, so it is gone after a page reload.
let cachedAccessToken: string | null = null;

// Both values are public by design. Never put the secret key here.
const supabase = createClient(
  'https://tyjrksucwqesadsaigql.supabase.co',
  'sb_publishable_tCnABZiyNz7znYc11fRztw_ld8oeqmy',
  {
    auth: {
      flowType: 'pkce',
      storage: {
        getItem: (key) => localStorage.getItem(key),
        removeItem: (key) => localStorage.removeItem(key),
        // Do not persist Google's Gmail/Calendar tokens in the browser.
        setItem: (key, value) =>
          localStorage.setItem(
            key,
            value.replace(/"provider_(refresh_)?token":"(\\.|[^"\\])*",?/g, '').replace(/,}/g, '}')
          ),
      },
    },
  }
);

const listeners = new Set<(session: Session | null) => void>();
let current: Session | null | undefined;
supabase.auth.onAuthStateChange((_event, session) => {
  if (session?.provider_token && sessionStorage.getItem(WANTS_WORKSPACE)) {
    cachedAccessToken = session.provider_token;
    sessionStorage.removeItem(WANTS_WORKSPACE);
  }
  if (!session) cachedAccessToken = null;
  current = session;
  // Deferred: calling Supabase from inside this callback can deadlock.
  setTimeout(() => listeners.forEach((listener) => listener(session)), 0);
});

function subscribe(listener: (session: Session | null) => void) {
  listeners.add(listener);
  if (current !== undefined) listener(current);
  return () => void listeners.delete(listener);
}

// Attach the Supabase access token to every call to our own API.
const nativeFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  if (typeof input !== 'string' || !input.startsWith('/api/')) return nativeFetch(input, init);
  const { data } = await supabase.auth.getSession();
  if (!data.session) return nativeFetch(input, init);
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${data.session.access_token}`);
  return nativeFetch(input, { ...init, headers });
};

async function redirectToGoogle(scopes?: string) {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin + window.location.pathname + window.location.search,
      scopes,
      queryParams: { prompt: 'select_account consent' },
    },
  });
  if (error) throw error;
}

/** Signs in to the app only; Gmail and Calendar access is requested separately in Connectors. */
export async function signInWithGoogle(): Promise<void> {
  sessionStorage.removeItem(WANTS_WORKSPACE);
  await redirectToGoogle();
}

let redeeming = false;

/** Signs in without Google, using a single-use code from the admin. */
export async function signInWithCode(code: string): Promise<void> {
  redeeming = true;
  try {
    if (!current) {
      const { error } = await supabase.auth.signInAnonymously();
      if (error) throw error;
    }
    const res = await fetch('/api/auth/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      await supabase.auth.signOut();
      throw new Error(data.error ?? `Could not use that code (${res.status}).`);
    }
    window.location.reload();
  } finally {
    redeeming = false;
  }
}

export async function signInWithGoogleWorkspace(): Promise<void> {
  if (current?.user.is_anonymous) {
    throw new Error('Linking Google to a code sign-in is not available yet.');
  }
  sessionStorage.setItem(WANTS_WORKSPACE, '1');
  await redirectToGoogle(WORKSPACE_SCOPES.join(' '));
}

export function startSession(onReady: () => void, onSignedOut: (error?: string) => void) {
  const redirectError = new URLSearchParams(window.location.search).get('error_description');
  return subscribe(async (session) => {
    if (redeeming) return;
    if (!session) return onSignedOut(redirectError ?? undefined);
    const res = await fetch('/api/session', { method: 'POST' });
    if (res.ok) return onReady();
    const data = await res.json().catch(() => ({}));
    onSignedOut(data.error ?? `Sign-in check failed (${res.status}).`);
  });
}

export function initWorkspaceAuth(
  onSignedIn: (user: User, accessToken: string | null) => void,
  onSignedOut: () => void
) {
  return subscribe((session) =>
    session && !session.user.is_anonymous ? onSignedIn(session.user, cachedAccessToken) : onSignedOut()
  );
}

export function getWorkspaceAccessToken(): string | null {
  return cachedAccessToken;
}

export async function signOutWorkspace(): Promise<void> {
  cachedAccessToken = null;
  await supabase.auth.signOut();
}

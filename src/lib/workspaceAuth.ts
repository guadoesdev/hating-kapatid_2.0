import { createContext } from 'react';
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

/** Lets the poller ignore replies that raced with a save. */
export const writes = { pending: 0, count: 0 };
let expired = false;

// Attach the Supabase access token to every call to our own API.
const nativeFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  if (typeof input !== 'string' || !input.startsWith('/api/')) return nativeFetch(input, init);
  const send = (token?: string) => {
    const headers = new Headers(init?.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return nativeFetch(input, { ...init, headers });
  };
  const saving = (init?.method ?? 'GET') !== 'GET' && input !== '/api/session';
  if (saving) {
    writes.pending++;
    writes.count++;
  }
  try {
    const { data } = await supabase.auth.getSession();
    const res = await send(data.session?.access_token);
    if (res.status !== 401 || !data.session) return res;
    // Rejected token: renew once. Sign out only if Supabase says the session is gone.
    const { data: renewed, error } = await supabase.auth.refreshSession();
    const retry = renewed.session ? await send(renewed.session.access_token) : res;
    const gone = error ? (error.status ?? 400) < 500 && error.status !== 429 : retry.status === 401;
    if (gone) {
      expired = true;
      await supabase.auth.signOut({ scope: 'local' });
    }
    return retry;
  } finally {
    if (saving) writes.pending--;
  }
};

const returnParams = () =>
  new URLSearchParams(`${window.location.search.slice(1)}&${window.location.hash.slice(1)}`);

// Read before Supabase rewrites the URL after returning from Google.
export const linkError = (() => {
  const params = returnParams();
  if (params.get('error_code') === 'identity_already_exists') {
    return 'That Google account is already used by another sign-in. Ask your admin for help.';
  }
  return params.get('error_description') ?? '';
})();

const redirectTo = () => window.location.origin + window.location.pathname;

const googleIdentity = (user: User) => user.identities?.find((i) => i.provider === 'google');
const hasGoogle = (user?: User) =>
  Boolean(user && (googleIdentity(user) || user.app_metadata.providers?.includes('google')));
const passwordAddress = (memberId: string) =>
  `${memberId.trim().toLowerCase()}@users.hatingkapatid.invalid`;

export async function signInWithPassword(memberId: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email: passwordAddress(memberId), password });
  if (error) {
    throw new Error(error.status === 429 ? 'Too many attempts. Try again later.' : 'Wrong member ID or password.');
  }
}

export async function createPassword(memberId: string, password: string): Promise<void> {
  const res = await fetch('/api/account/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error ?? `Could not set the password (${res.status}).`);
  }
  await signInWithPassword(memberId, password);
}

export interface Account {
  googleLinked: boolean;
  email: string;
  codeOnly: boolean;
}

export async function getAccount(): Promise<Account | null> {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user) return null;
  const google = googleIdentity(user);
  return {
    googleLinked: hasGoogle(user),
    email: String(google?.identity_data?.email ?? user.email ?? ''),
    codeOnly: Boolean(user.is_anonymous),
  };
}

/** Attaches Google to the current account, keeping the same user ID. Asks for no Gmail access. */
export async function linkGoogle(): Promise<void> {
  sessionStorage.removeItem(WANTS_WORKSPACE);
  const { error } = await supabase.auth.linkIdentity({
    provider: 'google',
    options: { redirectTo: redirectTo(), queryParams: { prompt: 'select_account' } },
  });
  if (error) throw error;
}

async function redirectToGoogle(scopes?: string) {
  const account = await getAccount();
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: redirectTo() + window.location.search,
      scopes,
      queryParams: {
        prompt: 'select_account consent',
        // Preselect the account already in use, so connecting Gmail does not switch users.
        ...(account?.email ? { login_hint: account.email } : {}),
      },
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
  if (!hasGoogle(current?.user)) {
    throw new Error('Link your Google account first, then connect Gmail.');
  }
  sessionStorage.setItem(WANTS_WORKSPACE, '1');
  await redirectToGoogle(WORKSPACE_SCOPES.join(' '));
}

export function startSession(
  onReady: (member: { memberId: string; role: string }) => void,
  onSignedOut: (error?: string) => void,
  onNeedsPassword: (memberId: string) => void,
  onUnreachable: () => void
) {
  const redirectError = new URLSearchParams(window.location.search).get('error_description');
  let checked = '';
  return subscribe(async (session) => {
    if (redeeming) return;
    if (!session) {
      checked = '';
      // Supabase keeps the stored session when it merely could not reach the server.
      if (localStorage.getItem('sb-tyjrksucwqesadsaigql-auth-token')) return onUnreachable();
      return onSignedOut(expired ? 'Your session expired. Sign in again.' : (redirectError ?? undefined));
    }
    const token = session.access_token;
    if (token === checked) return;
    checked = token;
    for (const wait of [0, 1500, 4000]) {
      await new Promise((resolve) => setTimeout(resolve, wait));
      const res = await fetch('/api/session', { method: 'POST' }).catch(() => null);
      if (!res || res.status >= 500 || res.status === 429) continue;
      if (res.status === 401) return; // Handled by the fetch wrapper above.
      const data = await res.json().catch(() => ({}));
      if (res.ok) return session.user.is_anonymous ? onNeedsPassword(data.memberId) : onReady(data);
      return onSignedOut(data.error ?? `Sign-in check failed (${res.status}).`);
    }
    checked = '';
    onUnreachable();
  });
}

export function initWorkspaceAuth(
  onSignedIn: (user: User, accessToken: string | null) => void,
  onSignedOut: () => void
) {
  return subscribe((session) =>
    session && hasGoogle(session.user)
      ? onSignedIn(
          { ...session.user, email: googleIdentity(session.user)?.identity_data?.email ?? session.user.email },
          cachedAccessToken
        )
      : onSignedOut()
  );
}

export function getWorkspaceAccessToken(): string | null {
  return cachedAccessToken;
}

/** Removes Gmail and Calendar access but keeps you signed in to the app. */
export async function disconnectGmail(): Promise<void> {
  const token = cachedAccessToken;
  cachedAccessToken = null;
  if (!token) return;
  await fetch('https://oauth2.googleapis.com/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }),
    mode: 'no-cors',
  }).catch(() => {});
}

/** Ends the session on this device: server cookie first, then the Supabase session. */
export async function signOutWorkspace(): Promise<void> {
  document.cookie = 'hk_view=; path=/api; Max-Age=0';
  const res = await nativeFetch('/api/logout', { method: 'POST' });
  if (!res.ok) throw new Error('Could not clear the session.');
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) throw error;
  cachedAccessToken = null;
  sessionStorage.removeItem(WANTS_WORKSPACE);
}

export interface Profile {
  canSwitch?: boolean;
  viewingAs?: boolean;
  memberId: string;
  role: string;
  name: string;
  email: string | null;
  avatar?: string;
}

export const ProfileContext = createContext<Profile | null>(null);

/** Built from the signed-in session. The hidden password address is never shown. */
export async function getProfile(member: { memberId: string; role: string }): Promise<Profile> {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  const google = user ? googleIdentity(user)?.identity_data : undefined;
  const address = String(google?.email ?? user?.email ?? '');
  return {
    ...member,
    name: String(google?.full_name ?? user?.user_metadata.full_name ?? member.memberId),
    email: address && !address.endsWith('.invalid') ? address : null,
    avatar: google?.avatar_url ?? user?.user_metadata.avatar_url,
  };
}

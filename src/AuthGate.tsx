import { ViewAsBar } from './components/Household';
import React, { useEffect, useState } from 'react';
import { createPassword, signInWithPassword, getProfile, ProfileContext, type Profile, startSession, signInWithCode, signInWithGoogle, signOutWorkspace } from './lib/workspaceAuth';

// An example split, to show what the app does before anyone signs in.
const SHARES = [
  { name: 'Ate', status: 'Paid', tone: 'bg-teal-100 text-teal-900' },
  { name: 'Kuya', status: 'For approval', tone: 'bg-amber-100 text-amber-900' },
  { name: 'Bunso', status: 'Not yet paid', tone: 'bg-slate-100 text-slate-700' },
];

const GoogleMark = () => (
  <svg className="gsi-material-button-icon" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

const field =
  'mt-1 h-13 w-full rounded-xl border border-slate-300 px-4 text-base font-normal read-only:bg-slate-100 focus:outline-2 focus:outline-teal-700';

export const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<'loading' | 'out' | 'setup' | 'in' | 'offline'>('loading');
  const [error, setError] = useState('');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [busy, setBusy] = useState(false);
  const [useCode, setUseCode] = useState(false);
  const [code, setCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);

  const [memberId, setMemberId] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [password, setPassword] = useState('');

  const submitPassword = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setRedeeming(true);
    const action = state === 'setup' ? createPassword : signInWithPassword;
    action(memberId, password)
      .catch((err: Error) => setError(err.message))
      .finally(() => setRedeeming(false));
  };

  const submitCode = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setRedeeming(true);
    signInWithCode(code).catch((err: Error) => {
      setError(err.message);
      setRedeeming(false);
    });
  };

  useEffect(
    () =>
      startSession(
        (member) =>
          void getProfile(member).then((next) => {
            // Keep the same object when nothing changed, so open forms are not reset.
            setProfile((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
            setState('in');
          }),
        (message) => {
          setState('out');
          setBusy(false);
          if (message) setError(message);
        },
        (id) => {
          setMemberId(id);
          setState('setup');
        },
        // A hiccup while already signed in must not throw you out.
        () => setState((s) => (s === 'in' ? s : 'offline'))
      ),
    [attempt]
  );

  if (state === 'in') return <ProfileContext.Provider value={profile}>
      <ViewAsBar />
      {children}
    </ProfileContext.Provider>;

  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] bg-white lg:grid-cols-[1.1fr_1fr] lg:grid-rows-1">
      <aside className="flex flex-col justify-between gap-6 bg-teal-950 px-6 pb-6 pt-[max(1.5rem,env(safe-area-inset-top))] text-white lg:order-first lg:p-14">
        <p className="font-display text-lg font-bold tracking-tight">HatingKapatid</p>
        <div className="max-w-md">
          <h1 className="text-balance text-3xl font-bold leading-[1.1] tracking-tight sm:text-4xl lg:text-5xl">
            Walang tampuhan sa bayarin.
          </h1>
          <p className="mt-3 text-base leading-relaxed text-teal-100/80">
            Split house bills with your siblings and see who has paid.
          </p>
        </div>
        <figure className="hidden w-full max-w-sm lg:block">
          <div className="rounded-t-2xl bg-white p-6 text-slate-900">
            <div className="flex items-baseline justify-between">
              <span className="font-display font-semibold">Meralco</span>
              <span className="font-display text-2xl font-bold tabular-nums">₱6,300</span>
            </div>
            <ul className="mt-4 divide-y divide-dashed divide-slate-200 border-t border-dashed border-slate-300">
              {SHARES.map((s) => (
                <li key={s.name} className="flex items-center gap-3 py-3 text-sm">
                  <span className="w-14 font-medium">{s.name}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${s.tone}`}>{s.status}</span>
                  <span className="ml-auto tabular-nums">₱2,100</span>
                </li>
              ))}
            </ul>
          </div>
          {/* Torn receipt edge */}
          <div aria-hidden="true" className="h-3 bg-[linear-gradient(135deg,white_50%,transparent_50%),linear-gradient(225deg,white_50%,transparent_50%)] bg-[length:16px_16px] bg-repeat-x" />
          <figcaption className="mt-3 text-xs text-teal-100/70">Example of a three-way split</figcaption>
        </figure>
      </aside>

      <main className="flex items-center justify-center px-6 py-10 pb-[max(2.5rem,env(safe-area-inset-bottom))]">
        <div className="w-full max-w-sm">
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">{state === 'setup' ? 'Set your password' : 'Sign in to your household'}</h2>
          <p className="mt-2 text-base leading-relaxed text-slate-600">
            {state === 'setup'
              ? 'Next time, sign in with your member ID and this password.'
              : 'Use your member ID, Google account or an invite code.'}
          </p>

          {error && (
            <div role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm leading-relaxed text-red-800">
              <p>{error}</p>
              <button className="mt-2 min-h-11 font-semibold underline underline-offset-4" onClick={() => signOutWorkspace().catch(() => setError('Could not sign out. Try again.'))}>
                Use another account
              </button>
            </div>
          )}

          {(state === 'out' || state === 'setup') && (
            <form onSubmit={submitPassword} className="mt-6 space-y-3">
              <label className="block text-sm font-semibold text-slate-900">
                Member ID
                <input required autoComplete="username" autoCapitalize="none" spellCheck={false}
                  readOnly={state === 'setup'} value={memberId}
                  onChange={(e) => setMemberId(e.target.value)} className={field} />
              </label>
              <label className="block text-sm font-semibold text-slate-900">
                {state === 'setup' ? 'New password (at least 10 characters)' : 'Password'}
                <input required type="password" value={password}
                  minLength={state === 'setup' ? 10 : undefined} maxLength={72}
                  autoComplete={state === 'setup' ? 'new-password' : 'current-password'}
                  onChange={(e) => setPassword(e.target.value)} className={field} />
              </label>
              <button type="submit" disabled={redeeming}
                className="h-13 w-full rounded-xl bg-teal-800 text-base font-semibold text-white hover:bg-teal-900 disabled:cursor-wait disabled:opacity-60">
                {redeeming ? 'Please wait…' : state === 'setup' ? 'Save password' : 'Sign in'}
              </button>
            </form>
          )}

          {state === 'offline' ? (
            <div role="alert" className="mt-8 text-sm text-slate-700">
              <p>You’re still signed in, but the server can’t be reached.</p>
              <button type="button" className="mt-3 h-13 w-full rounded-xl bg-teal-800 text-base font-semibold text-white"
                onClick={() => { setState('loading'); setAttempt((n) => n + 1); }}>
                Try again
              </button>
            </div>
          ) : state === 'setup' ? null : state === 'loading' ? (
            <p role="status" className="mt-8 flex h-13 items-center justify-center gap-3 text-sm text-slate-600">
              <span className="size-4 animate-spin rounded-full border-2 border-slate-300 border-t-teal-700 motion-reduce:animate-none" />
              Checking your sign-in…
            </p>
          ) : (
            <button
              type="button"
              className="gsi-material-button mt-8 w-full !h-13 !rounded-xl !text-base shadow-sm disabled:cursor-wait disabled:opacity-60"
              disabled={busy}
              onClick={() => {
                setError('');
                setBusy(true);
                signInWithGoogle().catch((e: Error) => {
                  setError(e.message);
                  setBusy(false);
                });
              }}
            >
              <span className="gsi-material-button-content-wrapper">
                <GoogleMark />
                {busy ? 'Opening Google…' : 'Sign in with Google'}
              </span>
            </button>
          )}

          {state === 'out' &&
            (useCode ? (
              <form onSubmit={submitCode} className="mt-6 border-t border-slate-200 pt-6">
                <label htmlFor="invite-code" className="text-sm font-semibold text-slate-900">
                  Invite code
                </label>
                <input
                  id="invite-code"
                  autoFocus
                  required
                  autoComplete="one-time-code"
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="XXXX-XXXX-XXXX"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  className="mt-2 h-13 w-full rounded-xl border border-slate-300 px-4 text-center font-mono text-lg tracking-widest focus:border-teal-700 focus:outline-2 focus:outline-teal-700"
                />
                <button
                  type="submit"
                  disabled={redeeming}
                  className="mt-3 h-13 w-full rounded-xl bg-teal-800 text-base font-semibold text-white hover:bg-teal-900 disabled:cursor-wait disabled:opacity-60"
                >
                  {redeeming ? 'Checking code…' : 'Sign in with code'}
                </button>
              </form>
            ) : (
              <button
                type="button"
                className="mt-3 min-h-11 w-full text-sm font-semibold text-teal-800 underline underline-offset-4"
                onClick={() => setUseCode(true)}
              >
                I have an invite code
              </button>
            ))}

          <p className="mt-6 text-sm leading-relaxed text-slate-500">
            Signing in shares your name and email. Gmail and Calendar access is asked for only if you connect them later.
          </p>
        </div>
      </main>
    </div>
  );
};
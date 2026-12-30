import React, { useEffect, useState } from 'react';
import { startSession, signInWithGoogle, signOutWorkspace } from './lib/workspaceAuth';

export const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<'loading' | 'out' | 'in'>('loading');
  const [error, setError] = useState('');

  useEffect(
    () =>
      startSession(
        () => setState('in'),
        (message) => {
          setState('out');
          if (message) setError(message);
        }
      ),
    []
  );

  if (state === 'in') return <>{children}</>;
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="font-display text-2xl font-bold text-slate-900">HatingKapatid</h1>
      {state === 'loading' ? (
        <p className="text-slate-600">Checking your sign-in…</p>
      ) : (
        <button
          className="rounded-lg bg-slate-900 px-5 py-3 text-sm font-semibold text-white"
          onClick={() => {
            setError('');
            signInWithGoogle().catch((e: Error) => setError(e.message));
          }}
        >
          Sign in with Google
        </button>
      )}
      {error && (
        <p role="alert" className="max-w-sm text-sm text-red-700">
          {error}{' '}
          <button className="underline" onClick={() => void signOutWorkspace()}>
            Use another account
          </button>
        </p>
      )}
    </main>
  );
};

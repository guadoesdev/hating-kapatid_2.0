import React, { useEffect, useState } from 'react';
import { getAccount, linkError, linkGoogle, signOutWorkspace, type Account } from '../lib/workspaceAuth';

const button = 'min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50';

export const GoogleLink: React.FC = () => {
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState(linkError);
  const [busy, setBusy] = useState(false);
  useEffect(() => void getAccount().then(setAccount), []);
  if (!account) return null;

  const signOut = () => {
    const warning = 'You have not linked Google, so you will need a new invite code to get back in. Sign out?';
    if (account.codeOnly && !window.confirm(warning)) return;
    void signOutWorkspace();
  };

  return (
    <section className="mt-6 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="mr-auto max-w-md">
        <h2 className="font-display text-base font-bold text-slate-900">Your account</h2>
        <p className="mt-1 text-sm text-slate-600">
          {account.codeOnly
            ? 'You signed in with an invite code. Link Google to sign in on any device and to connect Gmail.'
            : `Google linked: ${account.email}`}
        </p>
        {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      </div>
      {account.codeOnly && (
        <button type="button" className={button} disabled={busy}
          onClick={() => {
            setBusy(true);
            setError('');
            linkGoogle().catch((e: Error) => {
              setError(e.message);
              setBusy(false);
            });
          }}>
          {busy ? 'Opening Google…' : 'Link Google account'}
        </button>
      )}
      <button type="button" className={button} onClick={signOut}>Sign out</button>
    </section>
  );
};

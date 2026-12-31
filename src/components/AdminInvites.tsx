import React, { useCallback, useEffect, useState } from 'react';

interface Row {
  memberId: string;
  name: string;
  revoked: boolean;
  signedIn: boolean;
  codeExpiresAt: string | null;
}

const button = 'min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50';

/** Renders nothing unless the server says the signed-in person is the admin. */
export const AdminInvites: React.FC = () => {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [fresh, setFresh] = useState<{ memberId: string; code: string } | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/invites');
    if (res.ok) setRows(await res.json());
    else if (res.status !== 403) setMessage('Could not load invites.');
  }, []);
  useEffect(() => void load(), [load]);

  const send = async (path: string, body: object) => {
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch(`/api/admin/invites${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status}).`);
      await load();
      return data;
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!rows) return message ? <p role="alert" className="mt-5 text-sm text-red-700">{message}</p> : null;

  return (
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="font-display text-base font-bold text-slate-900">Invite codes</h2>
      <p className="mt-1 text-sm text-slate-600">
        Each code works once and expires in 7 days. A new code replaces the unused one.
      </p>
      {message && <p role="alert" className="mt-2 text-sm text-red-700">{message}</p>}
      <ul className="mt-3 divide-y divide-slate-100">
        {rows.map((row) => (
          <li key={row.memberId} className="py-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="mr-auto">
                <p className="text-sm font-semibold text-slate-900">{row.name}</p>
                <p className="text-xs text-slate-500">
                  {row.revoked
                    ? 'Access removed'
                    : row.codeExpiresAt
                      ? `Code waiting, expires ${new Date(row.codeExpiresAt).toLocaleDateString()}`
                      : row.signedIn ? 'Has signed in' : 'Not signed in yet'}
                </p>
              </div>
              <button type="button" className={button} disabled={busy}
                onClick={async () => {
                  const data = await send('', { memberId: row.memberId });
                  if (data) setFresh({ memberId: row.memberId, code: data.code });
                }}>
                Create code
              </button>
              {row.codeExpiresAt && (
                <button type="button" className={button} disabled={busy}
                  onClick={async () => {
                    if (await send('/revoke', { memberId: row.memberId })) setFresh(null);
                  }}>
                  Revoke code
                </button>
              )}
              {row.signedIn && !row.revoked && (
                <button type="button" className={`${button} !text-red-700`} disabled={busy}
                  onClick={async () => {
                    if (window.confirm(`Remove ${row.name}'s access?`)) {
                      await send('/revoke', { memberId: row.memberId, removeAccess: true });
                    }
                  }}>
                  Remove access
                </button>
              )}
            </div>
            {fresh?.memberId === row.memberId && (
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-teal-50 p-3">
                <code className="mr-auto select-all font-mono text-lg tracking-widest text-teal-950">{fresh.code}</code>
                <button type="button" className={button}
                  onClick={() => navigator.clipboard.writeText(fresh.code)
                    .then(() => setMessage(''), () => setMessage('Copy failed. Select the code and copy it.'))}>
                  Copy
                </button>
                <p className="w-full text-xs text-teal-900">Shown only now. Send it privately.</p>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

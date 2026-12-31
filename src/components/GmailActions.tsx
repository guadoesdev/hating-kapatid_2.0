import React, { useEffect, useState } from 'react';
import { getWorkspaceAccessToken } from '../lib/workspaceAuth';

export const NudgePreview: React.FC<{ portfolioId: string; withEmail: boolean }> = ({ portfolioId, withEmail }) => {
  const [rows, setRows] = useState<{ name: string; email: string | null; subject: string; body: string }[] | null>(null);
  useEffect(() => {
    void fetch(`/api/portfolios/${encodeURIComponent(portfolioId)}/nudge-preview`)
      .then(async (res) => setRows(res.ok ? await res.json() : []));
  }, [portfolioId]);
  if (!rows) return <p className="text-sm text-slate-500">Loading preview…</p>;
  return (
    <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-left text-xs text-slate-700">
      {rows.map((r) => (
        <details key={r.name} className="py-1">
          <summary className="cursor-pointer font-semibold">
            {r.name}: {withEmail && r.email ? `email to ${r.email}` : 'in-app reminder only'}
          </summary>
          {withEmail && r.email && (
            <p className="mt-1 whitespace-pre-wrap">{`Subject: ${r.subject}\n\n${r.body}`}</p>
          )}
        </details>
      ))}
    </div>
  );
};

export const OwnInboxCheck: React.FC<{ submissionId: string }> = ({ submissionId }) => {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const check = async () => {
    const token = getWorkspaceAccessToken();
    if (!token) return setNote('Connect Gmail in Connectors first.');
    setBusy(true);
    const res = await fetch(`/api/submissions/${encodeURIComponent(submissionId)}/cross-check`, {
      method: 'POST',
      headers: { 'X-Google-Access-Token': token },
    });
    const data = await res.json().catch(() => ({}));
    setNote(data.note ?? data.error ?? 'The check failed. Try again.');
    setBusy(false);
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
      <button type="button" disabled={busy} onClick={() => void check()}
        className="min-h-11 rounded-lg border border-slate-300 px-3 font-semibold text-slate-800 disabled:opacity-50">
        {busy ? 'Checking…' : 'Check my Gmail'}
      </button>
      {note && <span role="status">{note}</span>}
    </div>
  );
};

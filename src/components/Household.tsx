import React, { useContext, useEffect, useState } from 'react';
import { ProfileContext } from '../lib/workspaceAuth';

export type Person = { id: string; name: string };

export function useDirectory() {
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    void fetch('/api/directory').then(async (r) => r.ok && setPeople(await r.json()));
  }, []);
  return people;
}

const switchTo = (id: string) => {
  document.cookie = `hk_view=${encodeURIComponent(id)}; path=/api; SameSite=Strict${id ? '' : '; Max-Age=0'}`;
  window.location.reload();
};

/** Admin only, and only while the server allows switching. */
export const ViewAsBar: React.FC = () => {
  const profile = useContext(ProfileContext);
  const people = useDirectory();
  if (!profile?.canSwitch) return null;
  const viewing = people.find((p) => p.id === profile.memberId);
  const other = Boolean(profile.viewingAs);
  return (
    <div className={`flex flex-wrap items-center justify-center gap-3 px-4 py-2 text-sm ${other ? 'bg-amber-100 text-amber-950' : 'bg-slate-100 text-slate-700'}`}>
      <label className="flex items-center gap-2 font-medium">
        {other ? `Viewing as ${viewing?.name ?? profile.memberId}` : 'View as'}
        <select value={profile.memberId} onChange={(e) => switchTo(e.target.value)}
          className="min-h-11 rounded-lg border border-slate-300 bg-white px-2">
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      {other && <button type="button" onClick={() => switchTo('')} className="min-h-11 font-semibold underline">Return to me</button>}
    </div>
  );
};

/** The bill lead picks who takes part; everyone else sees the list. */
export const Participants: React.FC<{
  members: Person[];
  leadId: string;
  canEdit: boolean;
  onSave: (ids: Person[]) => Promise<void>;
}> = ({ members, leadId, canEdit, onSave }) => {
  const people = useDirectory();
  const [picked, setPicked] = useState(() => new Set(members.map((m) => m.id)));
  const [note, setNote] = useState('');
  const all = [...members, ...people.filter((p) => !members.some((m) => m.id === p.id))];
  return (
    <details className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
      <summary className="cursor-pointer font-semibold text-slate-900">Participants ({members.length})</summary>
      {all.map((p) => (
        <label key={p.id} className="flex min-h-9 items-center gap-2">
          <input type="checkbox" checked={picked.has(p.id)} disabled={!canEdit || p.id === leadId}
            onChange={() => setPicked((prev) => {
              const next = new Set(prev);
              if (!next.delete(p.id)) next.add(p.id);
              return next;
            })} />
          {p.name}{p.id === leadId && ' (lead)'}
        </label>
      ))}
      {canEdit && (
        <button type="button" className="mt-2 min-h-11 w-full rounded-lg bg-teal-800 font-semibold text-white"
          onClick={() => onSave(all.filter((p) => picked.has(p.id))).then(() => setNote('Saved.'), (e: Error) => setNote(e.message))}>
          Save participants
        </button>
      )}
      {note && <p role="status" className="mt-2 text-slate-600">{note}</p>}
    </details>
  );
};

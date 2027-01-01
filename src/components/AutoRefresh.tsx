import React, { useEffect, useRef, useState } from 'react';
import { writes } from '../lib/workspaceAuth';
import { fetchWorkspaceState } from '../lib/api';
import type { AppDatabase } from '../../shared/types';

const EVERY_MS = 15_000;

/** Polls while the tab is visible. One request at a time; re-renders only when data changed. */
export const AutoRefresh: React.FC<{ current: AppDatabase | null; onData: (db: AppDatabase) => void }> = ({ current, onData }) => {
  const latest = useRef({ current, onData });
  latest.current = { current, onData };
  const [failures, setFailures] = useState(0);

  useEffect(() => {
    let stopped = false;
    let busy = false;
    let timer: number | undefined;
    const tick = async () => {
      window.clearTimeout(timer);
      if (stopped || busy || document.hidden) return;
      busy = true;
      const before = writes.count;
      try {
        const next = await fetchWorkspaceState();
        // Drop a reply that may be older than something saved while it was in flight.
        const stale = writes.pending > 0 || writes.count !== before;
        if (!stopped && !stale && JSON.stringify(next) !== JSON.stringify(latest.current.current)) {
          latest.current.onData(next);
        }
        if (!stopped) setFailures(0);
      } catch {
        if (!stopped) setFailures((n) => n + 1);
      }
      busy = false;
      if (!stopped) timer = window.setTimeout(tick, EVERY_MS);
    };
    timer = window.setTimeout(tick, EVERY_MS);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('online', tick);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('online', tick);
    };
  }, []);

  return failures < 2 ? null : (
    <p role="status" className="fixed bottom-3 left-1/2 z-40 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-xs text-white">
      Can’t refresh right now. Retrying…
    </p>
  );
};

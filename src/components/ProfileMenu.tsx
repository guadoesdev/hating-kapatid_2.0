import React, { useContext, useEffect, useRef, useState } from 'react';
import { linkError, ProfileContext, signOutWorkspace } from '../lib/workspaceAuth';
import { Avatar } from './Avatar';
import { GoogleLink } from './GoogleLink';

const item = 'flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-60';

export const ProfileMenu: React.FC = () => {
  const profile = useContext(ProfileContext);
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const settings = useRef<HTMLDialogElement>(null);

  const items = () => Array.from(root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  // Show a failed Google link as soon as the person returns from Google.
  useEffect(() => {
    if (linkError && !settings.current?.open) settings.current?.showModal();
  }, []);

  useEffect(() => {
    if (!open) return;
    // Wait for the menu to become visible before moving focus into it.
    const timer = setTimeout(() => items()[0]?.focus(), 50);
    const outside = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', outside);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerdown', outside);
    };
  }, [open]);

  if (!profile) return null;
  const email = profile.email ?? 'No email linked';

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Escape') return close();
    if (e.key === 'Tab') return setOpen(false);
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    list[(next + list.length) % list.length]?.focus();
  };

  const logOut = async () => {
    setLeaving(true);
    setError('');
    try {
      await signOutWorkspace();
      window.location.assign('/');
    } catch {
      setError('Could not log out. Check your connection and try again.');
      setLeaving(false);
    }
  };

  return (
    <div ref={root} onKeyDown={onKeyDown} className="relative ml-1 sm:ml-3">
      <button ref={trigger} type="button" aria-haspopup="menu" aria-expanded={open}
        aria-label={`Account menu for ${profile.name}`} onClick={() => setOpen((v) => !v)}
        className={`grid size-11 place-items-center rounded-full ring-offset-2 transition-shadow hover:ring-2 hover:ring-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 ${open ? 'ring-2 ring-teal-700' : ''}`}>
        <Avatar name={profile.name} src={profile.avatar} />
      </button>

      <div aria-hidden="true" onClick={close}
        className={`fixed inset-0 z-40 bg-slate-900/30 transition-opacity duration-200 sm:hidden ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`} />

      <div
        className={`fixed inset-x-0 bottom-0 z-50 origin-top-right rounded-t-2xl bg-white p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_24px_48px_-12px_rgb(4_47_46/0.25)] ring-1 ring-slate-900/5 transition-all duration-200 ease-out motion-reduce:transition-none sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-2 sm:w-72 sm:rounded-2xl sm:pb-2 ${
          open ? 'visible translate-y-0 opacity-100 sm:scale-100' : 'invisible translate-y-6 opacity-0 sm:-translate-y-1 sm:scale-95'
        }`}>
        <div className="flex items-center gap-3 px-3 py-3">
          <Avatar name={profile.name} src={profile.avatar} className="size-11 text-base" />
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-semibold text-slate-900">{profile.name}</p>
            <p className="truncate text-sm text-slate-500">{email}</p>
          </div>
        </div>
        <div role="menu" aria-label="Account">
          <button role="menuitem" tabIndex={-1} type="button" className={`${item} text-slate-700 hover:bg-slate-100 focus:bg-slate-100`}
            onClick={() => { close(); settings.current?.showModal(); }}>
            Account settings
          </button>
          <div role="separator" className="mx-3 my-1 h-px bg-slate-200" />
          <button role="menuitem" tabIndex={-1} type="button" disabled={leaving} onClick={() => void logOut()}
            className={`${item} text-red-700 hover:bg-red-50 focus:bg-red-50`}>
            {leaving ? 'Logging out…' : 'Log out'}
          </button>
        </div>
        {error && <p role="alert" className="px-3 py-2 text-sm text-red-700">{error}</p>}
      </div>

      <dialog ref={settings} aria-labelledby="account-title"
        className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-2xl p-6 text-slate-900 shadow-2xl backdrop:bg-slate-900/40">
        <h2 id="account-title" className="font-display text-xl font-bold tracking-tight">Account settings</h2>
        <dl className="mt-5 divide-y divide-slate-100 text-sm">
          {[['Name', profile.name], ['Email', email], ['Member ID', profile.memberId],
            ['Role', profile.role === 'admin' ? 'Household admin' : 'Member']].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 py-3">
              <dt className="text-slate-500">{label}</dt>
              <dd className="min-w-0 break-words text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        <GoogleLink />
        <form method="dialog" className="mt-5 flex justify-end">
          <button className="min-h-11 rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-700">Done</button>
        </form>
      </dialog>
    </div>
  );
};

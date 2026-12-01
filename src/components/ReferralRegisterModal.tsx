import React, { useEffect, useState } from 'react';
import type { AppDatabase } from '../../shared/types';
import { lookupReferralInvite, registerWithReferralCode } from '../lib/api';

interface ReferralRegisterModalProps {
  open: boolean;
  initialCode?: string;
  initialEmail?: string;
  onClose: () => void;
  onRegistered: (db: AppDatabase, message: string) => void;
}

export const ReferralRegisterModal: React.FC<ReferralRegisterModalProps> = ({
  open,
  initialCode = '',
  initialEmail = '',
  onClose,
  onRegistered,
}) => {
  const [code, setCode] = useState(initialCode);
  const [email, setEmail] = useState(initialEmail);
  const [name, setName] = useState('');
  const [nickname, setNickname] = useState('');
  const [inviteMeta, setInviteMeta] = useState<{
    invitedByName: string;
    portfolioTitle: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const cleanCode = initialCode.trim().toUpperCase();
    setCode(cleanCode);
    setEmail(initialEmail.trim().toLowerCase());
    setName('');
    setNickname('');
    setError(null);
    setInviteMeta(null);

    if (cleanCode) {
      let active = true;
      lookupReferralInvite(cleanCode)
        .then((res) => {
          if (!active) return;
          setEmail((prev) => prev || res.invite.email);
          if (res.invite.recipientName) {
            setName((prev) => prev || res.invite.recipientName);
          }
          setInviteMeta({
            invitedByName: res.invite.invitedByName,
            portfolioTitle: res.invite.portfolioTitle,
          });
        })
        .catch((err) => {
          if (!active) return;
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to validate referral code.'
          );
        });
      return () => {
        active = false;
      };
    }
  }, [open, initialCode, initialEmail]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const handleLookupCode = async () => {
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode) return;
    setError(null);
    try {
      const res = await lookupReferralInvite(cleanCode);
      setEmail(res.invite.email);
      if (res.invite.recipientName && !name.trim()) {
        setName(res.invite.recipientName);
      }
      setInviteMeta({
        invitedByName: res.invite.invitedByName,
        portfolioTitle: res.invite.portfolioTitle,
      });
    } catch (err) {
      setInviteMeta(null);
      setError(
        err instanceof Error ? err.message : 'Invalid referral code.'
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanCode = code.trim().toUpperCase();
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();
    const cleanNick = nickname.trim() || cleanName;

    if (!cleanCode) {
      setError('Referral code is required.');
      return;
    }
    if (!cleanEmail) {
      setError('Email address is required.');
      return;
    }
    if (!cleanName) {
      setError('Full name is required.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await registerWithReferralCode({
        code: cleanCode,
        email: cleanEmail,
        name: cleanName,
        nickname: cleanNick,
      });
      onRegistered(
        res.db,
        `Registered ${res.account.email} (${res.account.nickname}) with referral code ${res.account.referralCodeUsed}.`
      );
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to complete registration.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="referral-register-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div>
            <h2
              id="referral-register-title"
              className="font-display text-lg font-bold text-slate-900"
            >
              Register with Referral Code
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Activate your email address in HatingKapatid using your household invite code.
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
          >
            Close
          </button>
        </div>

        {inviteMeta && (
          <div className="mt-4 rounded-lg border border-teal-200 bg-teal-50/70 px-3.5 py-2.5 text-xs text-teal-900">
            Invited by <span className="font-semibold">{inviteMeta.invitedByName}</span>{' '}
            for <span className="font-semibold">{inviteMeta.portfolioTitle}</span>.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-800"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="register-referral-code"
              className="block text-xs font-medium text-slate-700"
            >
              Referral Code
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="register-referral-code"
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g. HK-8A4B2C"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm uppercase tabular-nums"
              />
              <button
                type="button"
                onClick={() => void handleLookupCode()}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Verify
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="register-email-input"
              className="block text-xs font-medium text-slate-700"
            >
              Invited Email Address
            </label>
            <input
              id="register-email-input"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="sibling@example.com"
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="register-name-input"
                className="block text-xs font-medium text-slate-700"
              >
                Full Name
              </label>
              <input
                id="register-name-input"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Paolo Santos"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="register-nickname-input"
                className="block text-xs font-medium text-slate-700"
              >
                Nickname
              </label>
              <input
                id="register-nickname-input"
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="e.g. Kuya Paolo"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-5 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {submitting ? 'Registering...' : 'Complete Registration'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

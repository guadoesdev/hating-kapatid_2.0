import React, { useState } from 'react';
import { getEmailRegistrationStatus } from '../../shared/ledger';
import type {
  AppDatabase,
  ReferralInvite,
  RegisteredAccount,
} from '../../shared/types';
import { sendReferralInvite } from '../lib/api';

interface EmailRegistrationControlProps {
  email: string;
  recipientName?: string;
  portfolioId: string;
  actingSiblingId: string;
  isCreator: boolean;
  isRetired?: boolean;
  registeredAccounts: RegisteredAccount[];
  referralInvites: ReferralInvite[];
  workspaceConnected: boolean;
  onDbUpdate: (db: AppDatabase) => void;
  onOpenRegisterModal: (prefill: { code?: string; email?: string }) => void;
  testIdPrefix?: string;
}

export const EmailRegistrationControl: React.FC<EmailRegistrationControlProps> = ({
  email,
  recipientName,
  portfolioId,
  actingSiblingId,
  isCreator,
  isRetired = false,
  registeredAccounts,
  referralInvites,
  workspaceConnected,
  onDbUpdate,
  onOpenRegisterModal,
  testIdPrefix = 'email-reg',
}) => {
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const status = getEmailRegistrationStatus(
    email,
    registeredAccounts,
    referralInvites
  );

  if (status.state === 'empty') {
    return null;
  }

  if (status.state === 'invalid') {
    return (
      <div
        data-testid={`${testIdPrefix}-status`}
        data-status="invalid"
        className="mt-1 flex items-center gap-2 text-xs text-slate-500"
      >
        <span>Enter a valid email to check registration or send a referral invite.</span>
      </div>
    );
  }

  if (status.state === 'registered' && status.registeredAccount) {
    return (
      <div
        data-testid={`${testIdPrefix}-status`}
        data-status="registered"
        className="mt-1.5 flex flex-wrap items-center gap-2 text-xs font-medium text-green-700"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="20 6 9 17 4 12" />
        </svg>
        <span>Registered to HatingKapatid</span>
        <span className="text-slate-400" aria-hidden="true">
          ·
        </span>
        <span className="font-normal text-slate-600">
          {status.registeredAccount.nickname} ({status.registeredAccount.email})
        </span>
      </div>
    );
  }

  const buildShareUrl = (inv: ReferralInvite): string => {
    const path = `/?invite=${encodeURIComponent(inv.code)}&email=${encodeURIComponent(inv.email)}`;
    if (typeof window !== 'undefined' && window.location?.origin) {
      return `${window.location.origin}${path}`;
    }
    return path;
  };

  const handleSendInvite = async () => {
    setError(null);
    setFeedback(null);
    setSending(true);
    try {
      const res = await sendReferralInvite({
        actingSiblingId,
        portfolioId,
        email: status.normalizedEmail,
        recipientName: recipientName?.trim() || undefined,
        sendEmail: workspaceConnected,
      });
      onDbUpdate(res.db);
      if (res.emailSentViaGmail) {
        setFeedback(
          `Invite sent via Gmail with referral code ${res.invite.code}.`
        );
      } else if (res.gmailError) {
        setFeedback(
          `Referral code ${res.invite.code} ready to share (Gmail send skipped: check Connectors).`
        );
      } else {
        setFeedback(
          `Referral code ${res.invite.code} generated — copy the link to share, or connect Gmail in Connectors to email directly.`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to send referral invite.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleCopyInvite = async (inv: ReferralInvite) => {
    const shareUrl = buildShareUrl(inv);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setFeedback(`Share link: ${shareUrl}`);
    }
  };

  const pendingInvite = status.pendingInvite;

  return (
    <div
      data-testid={`${testIdPrefix}-status`}
      data-status={status.state}
      className="mt-1.5 space-y-1.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-slate-700">
          <span className="font-medium text-amber-800">
            {pendingInvite ? 'Invite Pending' : 'Not registered'}
          </span>
          {pendingInvite && (
            <>
              <span className="text-slate-400" aria-hidden="true">
                ·
              </span>
              <span>
                Code{' '}
                <code
                  data-testid={`${testIdPrefix}-code`}
                  className="font-mono font-semibold text-slate-900 tabular-nums"
                >
                  {pendingInvite.code}
                </code>
              </span>
              {pendingInvite.emailSentViaGmail && (
                <>
                  <span className="text-slate-400" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-green-700">Emailed via Gmail</span>
                </>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pendingInvite && (
            <>
              <button
                type="button"
                onClick={() => void handleCopyInvite(pendingInvite)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                {copied ? 'Copied!' : 'Copy Invite Link'}
              </button>
              <button
                type="button"
                onClick={() =>
                  onOpenRegisterModal({
                    code: pendingInvite.code,
                    email: pendingInvite.email,
                  })
                }
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-teal-800 transition-colors hover:bg-teal-50 whitespace-nowrap shrink-0"
              >
                Register with Code
              </button>
            </>
          )}

          <button
            type="button"
            disabled={sending || !isCreator || isRetired}
            onClick={() => void handleSendInvite()}
            title={
              !isCreator
                ? 'Only the Portfolio Creator can send registration invites'
                : isRetired
                ? 'Retired portfolios cannot send invites'
                : workspaceConnected
                ? 'Generate referral code and email invite via Gmail'
                : 'Generate referral code and registration link'
            }
            className="rounded-md border border-teal-700/30 bg-teal-700 px-3 py-1 text-xs font-medium text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0"
          >
            {sending
              ? 'Sending...'
              : pendingInvite
              ? 'Resend Invite'
              : 'Send Invite'}
          </button>
        </div>
      </div>

      {feedback && (
        <p role="status" className="text-xs text-teal-800">
          {feedback}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
};

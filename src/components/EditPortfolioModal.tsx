import React, { useEffect, useState } from 'react';
import { getDefaultNextCycleDate } from '../../shared/ledger';
import type {
  AppDatabase,
  Portfolio,
  PortfolioFrequency,
  ReferralInvite,
  RegisteredAccount,
  SiblingMember,
} from '../../shared/types';
import { EmailRegistrationControl } from './EmailRegistrationControl';

export interface EditPortfolioPayload {
  title: string;
  billingCycle: string;
  currency: string;
  frequency: PortfolioFrequency;
  nextCycleAt?: string;
  members: SiblingMember[];
}

interface EditPortfolioModalProps {
  open: boolean;
  portfolio: Portfolio | null;
  actingSiblingId: string;
  registeredAccounts: RegisteredAccount[];
  referralInvites: ReferralInvite[];
  workspaceConnected: boolean;
  onDbUpdate: (db: AppDatabase) => void;
  onOpenRegisterModal: (prefill: { code?: string; email?: string }) => void;
  onClose: () => void;
  onSave: (portfolioId: string, payload: EditPortfolioPayload) => Promise<void>;
}

export const EditPortfolioModal: React.FC<EditPortfolioModalProps> = ({
  open,
  portfolio,
  actingSiblingId,
  registeredAccounts,
  referralInvites,
  workspaceConnected,
  onDbUpdate,
  onOpenRegisterModal,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [billingCycle, setBillingCycle] = useState('');
  const [currency, setCurrency] = useState('PHP');
  const [frequency, setFrequency] = useState<PortfolioFrequency>('one-time');
  const [nextCycleAt, setNextCycleAt] = useState('');
  const [members, setMembers] = useState<SiblingMember[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !portfolio) return;
    const freq: PortfolioFrequency = portfolio.frequency ?? 'one-time';
    setTitle(portfolio.title);
    setBillingCycle(portfolio.billingCycle);
    setCurrency(portfolio.currency);
    setFrequency(freq);
    setNextCycleAt(
      freq === 'one-time'
        ? ''
        : portfolio.nextCycleAt || getDefaultNextCycleDate(freq)
    );
    setMembers(portfolio.members.map((m) => ({ ...m })));
    setError(null);
  }, [open, portfolio]);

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

  if (!open || !portfolio) return null;

  const existingMemberIds = new Set(portfolio.members.map((m) => m.id));

  const handleFrequencyChange = (nextFreq: PortfolioFrequency) => {
    setFrequency(nextFreq);
    if (nextFreq === 'one-time') {
      setNextCycleAt('');
    } else {
      setNextCycleAt((prev) => prev || getDefaultNextCycleDate(nextFreq));
    }
  };

  const handleMemberChange = (
    idx: number,
    field: keyof SiblingMember,
    value: string
  ) => {
    setMembers((prev) =>
      prev.map((m, i) => (i !== idx ? m : { ...m, [field]: value }))
    );
  };

  const handleRemoveNewMember = (memberId: string) => {
    setMembers((prev) => prev.filter((m) => m.id !== memberId));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Portfolio title is required.');
      return;
    }

    const cleanCurrency = currency.trim().toUpperCase();
    if (!cleanCurrency || cleanCurrency.length > 3) {
      setError('Valid 3-letter currency code is required.');
      return;
    }

    if (frequency !== 'one-time' && !/^\d{4}-\d{2}-\d{2}$/.test(nextCycleAt)) {
      setError('Please pick a valid Next Cycle Date.');
      return;
    }

    setSubmitting(true);
    try {
      await onSave(portfolio.id, {
        title: trimmedTitle,
        billingCycle: billingCycle.trim() || 'Current Cycle',
        currency: cleanCurrency,
        frequency,
        nextCycleAt: frequency !== 'one-time' ? nextCycleAt : undefined,
        members,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to update portfolio.'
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
      aria-labelledby="edit-portfolio-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div>
            <h2
              id="edit-portfolio-title"
              className="font-display text-lg font-bold text-slate-900"
            >
              Edit Portfolio
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Update portfolio name, billing cycle, recurring schedule, or sibling roster.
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

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-medium text-red-800"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="edit-portfolio-title-input"
              className="block text-xs font-medium text-slate-700"
            >
              Portfolio Name
            </label>
            <input
              id="edit-portfolio-title-input"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. December 2026 House Bills"
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="edit-portfolio-cycle-input"
                className="block text-xs font-medium text-slate-700"
              >
                Billing Cycle / Group Note
              </label>
              <input
                id="edit-portfolio-cycle-input"
                type="text"
                value={billingCycle}
                onChange={(e) => setBillingCycle(e.target.value)}
                placeholder="e.g. Dec 2026"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="edit-portfolio-currency-input"
                className="block text-xs font-medium text-slate-700"
              >
                Currency
              </label>
              <input
                id="edit-portfolio-currency-input"
                type="text"
                maxLength={3}
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="edit-portfolio-frequency-select"
                className="block text-xs font-medium text-slate-700"
              >
                Frequency
              </label>
              <select
                id="edit-portfolio-frequency-select"
                value={frequency}
                onChange={(e) =>
                  handleFrequencyChange(e.target.value as PortfolioFrequency)
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="one-time">One-time</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>

            {frequency !== 'one-time' && (
              <div>
                <label
                  htmlFor="edit-portfolio-next-cycle-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  Next Cycle Date
                </label>
                <input
                  id="edit-portfolio-next-cycle-input"
                  type="date"
                  required
                  value={nextCycleAt}
                  onChange={(e) => setNextCycleAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums"
                />
              </div>
            )}
          </div>

          {/* Sibling Roster */}
          <div className="border-t border-slate-200 pt-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900">
                Sibling Roster ({members.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setMembers((prev) => [
                    ...prev,
                    {
                      id: `sib-${Date.now()}-${prev.length}`,
                      name: '',
                      nickname: '',
                      email: '',
                      role: 'member',
                    },
                  ])
                }
                className="text-xs font-medium text-teal-800 hover:underline"
              >
                + Add Sibling
              </button>
            </div>

            <div className="space-y-3">
              {members.map((m, idx) => {
                const isNewUnsaved = !existingMemberIds.has(m.id);
                return (
                  <div key={m.id} className="space-y-1">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                      <input
                        type="text"
                        placeholder="Full name"
                        aria-label={`Sibling ${idx + 1} full name`}
                        value={m.name}
                        onChange={(e) =>
                          handleMemberChange(idx, 'name', e.target.value)
                        }
                        className="sm:col-span-4 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                        required
                      />
                      <input
                        type="text"
                        placeholder="Nickname"
                        aria-label={`Sibling ${idx + 1} nickname`}
                        value={m.nickname}
                        onChange={(e) =>
                          handleMemberChange(idx, 'nickname', e.target.value)
                        }
                        className="sm:col-span-3 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                        required
                      />
                      <input
                        type="email"
                        placeholder="Email (optional)"
                        aria-label={`Sibling ${idx + 1} email`}
                        value={m.email}
                        onChange={(e) =>
                          handleMemberChange(idx, 'email', e.target.value)
                        }
                        className="sm:col-span-3 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                      <div className="sm:col-span-2 flex items-center justify-between text-xs text-slate-500">
                        <span>{m.id === portfolio.creatorId ? 'Creator' : 'Sibling'}</span>
                        {isNewUnsaved && (
                          <button
                            type="button"
                            onClick={() => handleRemoveNewMember(m.id)}
                            aria-label={`Remove ${m.nickname || `sibling ${idx + 1}`}`}
                            className="text-red-700 hover:underline"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                    <EmailRegistrationControl
                      email={m.email}
                      recipientName={m.nickname || m.name}
                      portfolioId={portfolio.id}
                      actingSiblingId={actingSiblingId}
                      isCreator={actingSiblingId === portfolio.creatorId}
                      isRetired={Boolean(portfolio.retired)}
                      registeredAccounts={registeredAccounts}
                      referralInvites={referralInvites}
                      workspaceConnected={workspaceConnected}
                      onDbUpdate={onDbUpdate}
                      onOpenRegisterModal={onOpenRegisterModal}
                      testIdPrefix={`edit-member-email-${m.id}`}
                    />
                  </div>
                );
              })}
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
              className="rounded-lg bg-teal-700 px-5 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

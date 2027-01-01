import React, { useEffect, useState } from 'react';
import { getDefaultNextCycleDate } from '../../shared/ledger';
import type {
  AppDatabase,
  Portfolio,
  PortfolioFrequency,
  ReferralInvite,
  RegisteredAccount,
} from '../../shared/types';

export interface EditPortfolioPayload {
  title: string;
  billingCycle: string;
  currency: string;
  frequency: PortfolioFrequency;
  nextCycleAt?: string;
}

interface EditPortfolioModalProps {
  open: boolean;
  portfolio: Portfolio | null;
  actingSiblingId: string;
  registeredAccounts: RegisteredAccount[];
  referralInvites: ReferralInvite[];
  workspaceConnected: boolean;
  onDbUpdate: (db: AppDatabase) => void;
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
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [billingCycle, setBillingCycle] = useState('');
  const [currency, setCurrency] = useState('PHP');
  const [frequency, setFrequency] = useState<PortfolioFrequency>('one-time');
  const [nextCycleAt, setNextCycleAt] = useState('');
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
    setError(null);
    // Keyed by id: a background refresh must not wipe what is being typed.
  }, [open, portfolio?.id]);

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


  const handleFrequencyChange = (nextFreq: PortfolioFrequency) => {
    setFrequency(nextFreq);
    if (nextFreq === 'one-time') {
      setNextCycleAt('');
    } else {
      setNextCycleAt((prev) => prev || getDefaultNextCycleDate(nextFreq));
    }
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
              Update portfolio name, billing cycle, or recurring schedule.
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

          {/* Read-only: this window never sends roster data when saving. */}
          <div className="border-t border-slate-200 pt-4">
            <h3 className="text-sm font-semibold text-slate-900">Sibling Roster ({portfolio.members.length})</h3>
            <table className="mt-2 w-full table-fixed text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th scope="col" className="w-2/5 py-2 pr-2 font-medium">Name</th>
                  <th scope="col" className="w-2/5 py-2 pr-2 font-medium">Member ID</th>
                  <th scope="col" className="w-1/5 py-2 font-medium">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 align-top">
                {portfolio.members.map((m) => (
                  <tr key={m.id}>
                    <td className="break-words py-2 pr-2 text-slate-900">{m.name}</td>
                    <td className="break-all py-2 pr-2 font-mono text-xs text-slate-600">{m.id}</td>
                    <td className="py-2 text-slate-600">{m.id === portfolio.creatorId ? 'Bill lead' : 'Sibling'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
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

import React, { useState, useContext, useEffect } from 'react';
import { ProfileContext } from '../lib/workspaceAuth';
import { getDefaultNextCycleDate } from '../../shared/ledger';
import type { PortfolioFrequency, SiblingMember } from '../../shared/types';

interface CreatePortfolioModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (payload: {
    title: string;
    billingCycle: string;
    currency: string;
    frequency: PortfolioFrequency;
    nextCycleAt?: string;
    members: SiblingMember[];
  }) => Promise<void>;
}

const DEFAULT_MEMBERS: SiblingMember[] = [
  {
    id: 'sib-mara',
    name: 'Mara Santos',
    nickname: 'Ate Mara',
    email: 'mara.santos@household.local',
    role: 'creator',
  },
  {
    id: 'sib-paolo',
    name: 'Paolo Santos',
    nickname: 'Kuya Paolo',
    email: 'paolo.santos@household.local',
    role: 'member',
  },
  {
    id: 'sib-bea',
    name: 'Bea Santos',
    nickname: 'Bunso Bea',
    email: 'bea.santos@household.local',
    role: 'member',
  },
];

export const CreatePortfolioModal: React.FC<CreatePortfolioModalProps> = ({
  open,
  onClose,
  onCreate,
}) => {
  const [title, setTitle] = useState('');
  const [billingCycle, setBillingCycle] = useState('Dec 2026');
  const [currency, setCurrency] = useState('PHP');
  const [frequency, setFrequency] = useState<PortfolioFrequency>('one-time');
  const [nextCycleAt, setNextCycleAt] = useState('');
  const [members, setMembers] = useState<SiblingMember[]>(DEFAULT_MEMBERS);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const profile = useContext(ProfileContext);

  // List yourself first: whoever creates the portfolio is its bill lead.
  useEffect(() => {
    if (!open || !profile) return;
    const self = DEFAULT_MEMBERS.find((m) => m.id === profile.memberId) ?? {
      id: profile.memberId,
      name: profile.name,
      nickname: profile.name,
      email: profile.email ?? '',
      role: 'member' as const,
    };
    setMembers([
      { ...self, role: 'creator' },
      ...DEFAULT_MEMBERS.filter((m) => m.id !== self.id).map((m) => ({ ...m, role: 'member' as const })),
    ]);
  }, [open, profile]);

  if (!open) return null;

  const handleFrequencyChange = (nextFreq: PortfolioFrequency) => {
    setFrequency(nextFreq);
    if (nextFreq === 'one-time') {
      setNextCycleAt('');
    } else {
      setNextCycleAt(getDefaultNextCycleDate(nextFreq));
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('Portfolio title is required.');
      return;
    }
    if (frequency !== 'one-time' && !/^\d{4}-\d{2}-\d{2}$/.test(nextCycleAt)) {
      setError('Please pick a valid Next Cycle Date.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreate({
        title: title.trim(),
        billingCycle: billingCycle.trim() || 'Current Cycle',
        currency: currency.trim().toUpperCase() || 'PHP',
        frequency,
        nextCycleAt: frequency !== 'one-time' ? nextCycleAt : undefined,
        members,
      });
      setTitle('');
      setFrequency('one-time');
      setNextCycleAt('');
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to create portfolio.'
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
      aria-labelledby="create-portfolio-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div>
            <h2
              id="create-portfolio-title"
              className="font-display text-lg font-bold text-slate-900"
            >
              Create New Portfolio
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Group household bills under one shared sibling chat, ledger, and document set.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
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
              htmlFor="portfolio-title-input"
              className="block text-xs font-medium text-slate-700"
            >
              Portfolio Name
            </label>
            <input
              id="portfolio-title-input"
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
                htmlFor="portfolio-cycle-input"
                className="block text-xs font-medium text-slate-700"
              >
                Billing Cycle / Group Note
              </label>
              <input
                id="portfolio-cycle-input"
                type="text"
                value={billingCycle}
                onChange={(e) => setBillingCycle(e.target.value)}
                placeholder="e.g. Dec 2026"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="portfolio-currency-input"
                className="block text-xs font-medium text-slate-700"
              >
                Currency
              </label>
              <input
                id="portfolio-currency-input"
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
                htmlFor="portfolio-frequency-select"
                className="block text-xs font-medium text-slate-700"
              >
                Frequency
              </label>
              <select
                id="portfolio-frequency-select"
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
                  htmlFor="portfolio-next-cycle-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  Next Cycle Date
                </label>
                <input
                  id="portfolio-next-cycle-input"
                  type="date"
                  required
                  value={nextCycleAt}
                  onChange={(e) => setNextCycleAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums"
                />
              </div>
            )}
          </div>

          {frequency !== 'one-time' && (
            <p className="text-xs text-slate-500">
              On {nextCycleAt || 'the scheduled date'} (or when you click Start Next Cycle), a new independent portfolio is created with the same listed bills. Prior cycles stay active only while unpaid balances remain.
            </p>
          )}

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
                      id: `sib-${Date.now()}`,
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

            <div className="space-y-2">
              {members.map((m, idx) => (
                <div
                  key={m.id}
                  className="grid grid-cols-1 gap-2 sm:grid-cols-12"
                >
                  <input
                    type="text"
                    placeholder="Full name"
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
                    value={m.email}
                    onChange={(e) =>
                      handleMemberChange(idx, 'email', e.target.value)
                    }
                    className="sm:col-span-3 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                  <span className="sm:col-span-2 flex items-center text-xs text-slate-500">
                    {idx === 0 ? 'Bill lead (you)' : 'Sibling'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-5 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting ? 'Creating...' : 'Create Portfolio'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import type {
  ExpenseCategory,
  Portfolio,
  SplitMode,
} from '../../shared/types';

interface CreateBillModalProps {
  open: boolean;
  portfolio: Portfolio | null;
  onClose: () => void;
  onCreate: (payload: {
    title: string;
    category: ExpenseCategory;
    dueDate: string;
    splitMode: SplitMode;
    totalExpectedAmount: number;
    customShares?: Record<string, number>;
    paymentInstructions: string;
    dailyRemindersEnabled: boolean;
  }) => Promise<unknown>;
}

export const CreateBillModal: React.FC<CreateBillModalProps> = ({
  open,
  portfolio,
  onClose,
  onCreate,
}) => {
  const defaultDueDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('electricity');
  const [dueDate, setDueDate] = useState(defaultDueDate);
  const [splitMode, setSplitMode] = useState<SplitMode>('fixed');
  const [totalExpectedAmount, setTotalExpectedAmount] = useState('3000');
  const [customShares, setCustomShares] = useState<Record<string, number>>({});
  const [paymentInstructions, setPaymentInstructions] = useState(
    'GCash 0917-555-0192 (Ate Mara) — drop screenshot or ref # in portfolio chat.'
  );
  const [dailyRemindersEnabled, setDailyRemindersEnabled] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!portfolio || !open) return;
    const initial: Record<string, number> = {};
    for (const m of portfolio.members) {
      initial[m.id] = 1000;
    }
    setCustomShares(initial);
    setError(null);
  }, [portfolio?.id, open]);

  if (!open || !portfolio) return null;

  const customSum = portfolio.members.reduce(
    (sum, m) => sum + (customShares[m.id] ?? 0),
    0
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('Bill title is required.');
      return;
    }
    const total =
      splitMode === 'custom' ? customSum : Number(totalExpectedAmount);

    if (!Number.isFinite(total) || total < 0) {
      setError('Enter a valid expected amount.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreate({
        title: title.trim(),
        category,
        dueDate,
        splitMode,
        totalExpectedAmount: total,
        customShares: splitMode === 'custom' ? customShares : undefined,
        paymentInstructions: paymentInstructions.trim(),
        dailyRemindersEnabled,
      });
      setTitle('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create bill.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-bill-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div>
            <h2
              id="create-bill-title"
              className="font-display text-lg font-bold text-slate-900"
            >
              New Bill in {portfolio.title}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Bills are grouped inside this portfolio and share its sibling chat and ledger.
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="bill-title-input"
                className="block text-xs font-medium text-slate-700"
              >
                Bill Title
              </label>
              <input
                id="bill-title-input"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Converge Fiber 1500"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="bill-category-select"
                className="block text-xs font-medium text-slate-700"
              >
                Category
              </label>
              <select
                id="bill-category-select"
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="electricity">Electricity</option>
                <option value="water">Water</option>
                <option value="internet">Internet</option>
                <option value="mortgage">Mortgage</option>
                <option value="groceries">Groceries</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="bill-duedate-input"
                className="block text-xs font-medium text-slate-700"
              >
                Due Date
              </label>
              <input
                id="bill-duedate-input"
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="bill-split-select"
                className="block text-xs font-medium text-slate-700"
              >
                Split Mode
              </label>
              <select
                id="bill-split-select"
                value={splitMode}
                onChange={(e) => setSplitMode(e.target.value as SplitMode)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="fixed">Fixed Equal Split</option>
                <option value="custom">Custom Per-Sibling Shares</option>
                <option value="open">Open Contribution</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="bill-amount-input"
              className="block text-xs font-medium text-slate-700"
            >
              Expected Total ({portfolio.currency})
            </label>
            <input
              id="bill-amount-input"
              type="number"
              step="0.01"
              min="0"
              disabled={splitMode === 'custom'}
              value={splitMode === 'custom' ? String(customSum) : totalExpectedAmount}
              onChange={(e) => setTotalExpectedAmount(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm disabled:bg-slate-50"
            />
          </div>

          {splitMode === 'custom' && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div className="mb-2 text-xs font-semibold text-slate-800">
                Per-Sibling Share ({portfolio.currency})
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {portfolio.members.map((m) => (
                  <div key={m.id}>
                    <label
                      htmlFor={`custom-share-${m.id}`}
                      className="block text-xs text-slate-600"
                    >
                      {m.nickname}
                    </label>
                    <input
                      id={`custom-share-${m.id}`}
                      type="number"
                      min="0"
                      step="0.01"
                      value={customShares[m.id] ?? 0}
                      onChange={(e) =>
                        setCustomShares((prev) => ({
                          ...prev,
                          [m.id]: Number(e.target.value) || 0,
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="bill-instructions-input"
              className="block text-xs font-medium text-slate-700"
            >
              Payment Instructions
            </label>
            <textarea
              id="bill-instructions-input"
              rows={2}
              value={paymentInstructions}
              onChange={(e) => setPaymentInstructions(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={dailyRemindersEnabled}
              onChange={(e) => setDailyRemindersEnabled(e.target.checked)}
              className="h-4 w-4 accent-teal-700"
            />
            <span>Enable automated daily 9:00 AM reminders when due within 48 hours</span>
          </label>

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
              {submitting ? 'Adding Bill...' : 'Add Bill'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

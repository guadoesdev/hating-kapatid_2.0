import { NudgePreview, OwnInboxCheck } from './GmailActions';
import React, { useEffect, useState } from 'react';
import {
  calculatePortfolioLedger,
  filterSubmissionsByTab,
  formatCurrency,
  isSubmissionOverdue,
  type SubmissionFilterTab,
} from '../../shared/ledger';
import type {
  AgentActionLog,
  AppDatabase,
  Bill,
  ExpenseCategory,
  Portfolio,
  ReferralInvite,
  RegisteredAccount,
  SiblingMember,
  SplitMode,
  Submission,
  SubmissionStatus,
} from '../../shared/types';
import { ConfirmDialog } from './ConfirmDialog';
import { CreateBillModal } from './CreateBillModal';
import { EmailRegistrationControl } from './EmailRegistrationControl';

interface LedgerPanelProps {
  portfolio: Portfolio;
  submissions: Submission[];
  actionLogs: AgentActionLog[];
  registeredAccounts: RegisteredAccount[];
  referralInvites: ReferralInvite[];
  actingSibling: SiblingMember;
  workspaceConnected: boolean;
  onDbUpdate: (db: AppDatabase) => void;
  onOpenRegisterModal: (prefill: { code?: string; email?: string }) => void;
  onReviewSubmission: (
    submissionId: string,
    payload: {
      action: 'approve' | 'edit_approve' | 'reject';
      approvedAmount?: number;
      referenceNumber?: string;
      billId?: string;
      rejectionReason?: string;
    }
  ) => Promise<void>;
  onManualNudge: (sendEmails: boolean) => Promise<void>;
  onToggleDailyReminders: (enabled: boolean) => Promise<void>;
  onAddSibling: (member: {
    name: string;
    nickname: string;
    email: string;
    customShareAmount?: number;
  }) => Promise<void>;
  onCreateBill: (payload: {
    title: string;
    category: ExpenseCategory;
    dueDate: string;
    splitMode: SplitMode;
    totalExpectedAmount: number;
    customShares?: Record<string, number>;
    paymentInstructions: string;
    dailyRemindersEnabled: boolean;
  }) => Promise<Bill | undefined>;
}

export const LedgerPanel: React.FC<LedgerPanelProps> = ({
  portfolio,
  submissions,
  actionLogs,
  registeredAccounts,
  referralInvites,
  actingSibling,
  workspaceConnected,
  onDbUpdate,
  onOpenRegisterModal,
  onReviewSubmission,
  onManualNudge,
  onToggleDailyReminders,
  onAddSibling,
  onCreateBill,
}) => {
  const [filter, setFilter] = useState<SubmissionFilterTab>('all');
  const [selectedBillId, setSelectedBillId] = useState<string>('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Edit & Approve modal state
  const [editTarget, setEditTarget] = useState<Submission | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editRef, setEditRef] = useState('');
  const [editBillId, setEditBillId] = useState('');
  const [createBillOpen, setCreateBillOpen] = useState(false);

  // Reject modal state
  const [rejectTarget, setRejectTarget] = useState<Submission | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Nudge confirmation modal state
  const [nudgeModalOpen, setNudgeModalOpen] = useState(false);
  const [nudgeWithEmail, setNudgeWithEmail] = useState(workspaceConnected);
  const [nudging, setNudging] = useState(false);

  // Add sibling inline form
  const [showAddSibling, setShowAddSibling] = useState(false);
  const [newSibName, setNewSibName] = useState('');
  const [newSibNick, setNewSibNick] = useState('');
  const [newSibEmail, setNewSibEmail] = useState('');
  const [newSibShare, setNewSibShare] = useState('');

  useEffect(() => {
    setSelectedBillId('');
  }, [portfolio.id]);

  const isCreator = actingSibling.id === portfolio.creatorId;
  const isRetired = Boolean(portfolio.retired);
  const effectiveBillFilter =
    selectedBillId && portfolio.bills.some((b) => b.id === selectedBillId)
      ? selectedBillId
      : undefined;

  const ledger = calculatePortfolioLedger(
    portfolio,
    submissions,
    actionLogs,
    Date.now(),
    effectiveBillFilter
  );
  const fullPortfolioLedger = effectiveBillFilter
    ? calculatePortfolioLedger(portfolio, submissions, actionLogs)
    : ledger;

  const portfolioSubs = submissions.filter(
    (s) =>
      s.portfolioId === portfolio.id &&
      (!effectiveBillFilter || s.billId === effectiveBillFilter)
  );

  const nowMs = Date.now();
  const filteredSubs = filterSubmissionsByTab(
    portfolioSubs,
    portfolio.bills,
    filter,
    nowMs
  );

  const anyBillRemindersEnabled = portfolio.bills.some(
    (b) => b.dailyRemindersEnabled
  );
  const hasCustomSplitBill = portfolio.bills.some((b) => b.splitMode === 'custom');

  const handleQuickApprove = async (sub: Submission) => {
    setActionError(null);
    setActionSuccess(null);
    setBusyId(sub.id);
    try {
      await onReviewSubmission(sub.id, { action: 'approve' });
      setActionSuccess(`Approved ${sub.siblingName}'s submission.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleEditApproveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setActionError(null);
    const parsedAmount = Number(editAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setActionError('Enter a valid amount greater than 0.');
      return;
    }
    setBusyId(editTarget.id);
    try {
      await onReviewSubmission(editTarget.id, {
        action: 'edit_approve',
        approvedAmount: parsedAmount,
        referenceNumber: editRef,
        billId: editBillId || undefined,
      });
      setActionSuccess(`Edited and approved ${editTarget.siblingName}'s submission.`);
      setEditTarget(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setActionError(null);
    if (!rejectReason.trim()) {
      setActionError('Please enter a mandatory rejection reason.');
      return;
    }
    setBusyId(rejectTarget.id);
    try {
      await onReviewSubmission(rejectTarget.id, {
        action: 'reject',
        rejectionReason: rejectReason.trim(),
      });
      setActionSuccess(`Rejected ${rejectTarget.siblingName}'s submission.`);
      setRejectTarget(null);
      setRejectReason('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Rejection failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmNudge = async () => {
    setActionError(null);
    setActionSuccess(null);
    setNudging(true);
    try {
      await onManualNudge(workspaceConnected && nudgeWithEmail);
      setNudgeModalOpen(false);
      setActionSuccess(
        `Sent neutral reminder to ${fullPortfolioLedger.eligibleUnpaidSiblings.length} eligible sibling(s).`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to send nudge.');
    } finally {
      setNudging(false);
    }
  };

  const handleAddSiblingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!newSibName.trim()) {
      setActionError('Sibling name is required.');
      return;
    }
    try {
      await onAddSibling({
        name: newSibName.trim(),
        nickname: newSibNick.trim() || newSibName.trim(),
        email: newSibEmail.trim(),
        customShareAmount:
          hasCustomSplitBill && newSibShare ? Number(newSibShare) : undefined,
      });
      setNewSibName('');
      setNewSibNick('');
      setNewSibEmail('');
      setNewSibShare('');
      setShowAddSibling(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not add sibling.');
    }
  };

  const statusText = (status: SubmissionStatus) => {
    switch (status) {
      case 'APPROVED':
        return { label: 'Approved', cls: 'text-green-700' };
      case 'PENDING_APPROVAL':
        return { label: 'Pending Approval', cls: 'text-amber-700' };
      case 'FLAGGED':
        return { label: 'Flagged for Review', cls: 'text-red-700' };
      case 'REJECTED':
        return { label: 'Rejected', cls: 'text-red-700' };
    }
  };

  return (
    <div className="h-full overflow-y-auto px-5 py-6 lg:px-8">
      {/* Header & Creator Controls */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Ledger &amp; Approvals — {portfolio.title}
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Only the Portfolio Creator (
            {portfolio.members.find((m) => m.id === portfolio.creatorId)?.nickname}) can
            approve, assign bills, or reject submissions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label htmlFor="ledger-bill-filter" className="sr-only">
              Filter by bill
            </label>
            <select
              id="ledger-bill-filter"
              value={selectedBillId}
              onChange={(e) => setSelectedBillId(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
            >
              <option value="">All Grouped Bills ({portfolio.bills.length})</option>
              {portfolio.bills.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={anyBillRemindersEnabled}
              disabled={!isCreator || isRetired || portfolio.bills.length === 0}
              onChange={(e) => void onToggleDailyReminders(e.target.checked)}
              className="h-4 w-4 accent-teal-700"
            />
            <span>{isRetired ? 'Reminders Paused' : 'Daily 9 AM Reminders'}</span>
          </label>

          <button
            type="button"
            disabled={
              !isCreator ||
              isRetired ||
              fullPortfolioLedger.eligibleUnpaidSiblings.length === 0
            }
            onClick={() => {
              setNudgeWithEmail(workspaceConnected);
              setNudgeModalOpen(true);
            }}
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0"
          >
            Nudge Unpaid ({fullPortfolioLedger.eligibleUnpaidSiblings.length})
          </button>
        </div>
      </div>

      {isRetired && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700"
        >
          This portfolio is retired and archived as read-only. Reminders are paused and submission reviews are locked.
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800"
        >
          {actionError}
        </div>
      )}
      {actionSuccess && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-green-200 bg-green-50 px-4 py-2.5 text-sm text-green-800"
        >
          {actionSuccess}
        </div>
      )}

      {/* Portfolio / Bill Totals Strip */}
      <div className="mt-5 grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-4">
        <div>
          <div className="text-xs text-slate-500">Total Expected</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
            {formatCurrency(ledger.totalExpected, portfolio.currency)}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Approved Paid</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-green-700 tabular-nums">
            {formatCurrency(ledger.totalApproved, portfolio.currency)}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Pending Review</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-amber-700 tabular-nums">
            {formatCurrency(ledger.totalPending, portfolio.currency)}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Remaining</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
            {formatCurrency(ledger.totalRemaining, portfolio.currency)}
          </div>
        </div>
      </div>

      {/* Per-Sibling Breakdown Table */}
      <section className="mt-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Sibling Share Breakdown
            {effectiveBillFilter
              ? ` — ${portfolio.bills.find((b) => b.id === effectiveBillFilter)?.title}`
              : ' (Portfolio Total)'}
          </h2>
          {isCreator && !isRetired && (
            <button
              type="button"
              onClick={() => setShowAddSibling((v) => !v)}
              className="text-xs font-medium text-teal-800 hover:underline whitespace-nowrap shrink-0"
            >
              {showAddSibling ? 'Cancel' : '+ Add Sibling'}
            </button>
          )}
        </div>

        {showAddSibling && isCreator && !isRetired && (
          <form
            onSubmit={handleAddSiblingSubmit}
            className="mb-4 space-y-2 rounded-xl border border-slate-200 bg-white p-4"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
              <input
                type="text"
                placeholder="Full name"
                value={newSibName}
                onChange={(e) => setNewSibName(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
                required
              />
              <input
                type="text"
                placeholder="Nickname (e.g. Ate)"
                value={newSibNick}
                onChange={(e) => setNewSibNick(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                type="email"
                placeholder="Email (optional)"
                aria-label="New sibling email"
                value={newSibEmail}
                onChange={(e) => setNewSibEmail(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
              {hasCustomSplitBill && (
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Custom share"
                  value={newSibShare}
                  onChange={(e) => setNewSibShare(e.target.value)}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              )}
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
              >
                Add to Roster
              </button>
            </div>
            <EmailRegistrationControl
              email={newSibEmail}
              recipientName={newSibNick || newSibName}
              portfolioId={portfolio.id}
              actingSiblingId={actingSibling.id}
              isCreator={isCreator}
              isRetired={isRetired}
              registeredAccounts={registeredAccounts}
              referralInvites={referralInvites}
              workspaceConnected={workspaceConnected}
              onDbUpdate={onDbUpdate}
              onOpenRegisterModal={onOpenRegisterModal}
              testIdPrefix="add-sibling-email"
            />
          </form>
        )}

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="px-4 py-3">Sibling</th>
                <th className="px-4 py-3 text-right">Expected Share</th>
                <th className="px-4 py-3 text-right">Approved Paid</th>
                <th className="px-4 py-3 text-right">Pending Review</th>
                <th className="px-4 py-3 text-right">Remaining</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ledger.siblings.map((sib) => (
                <tr key={sib.siblingId} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">
                      {sib.nickname}
                    </div>
                    <div className="text-xs text-slate-500">
                      {sib.name} · {sib.role === 'creator' ? 'Creator' : 'Member'}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">
                    {formatCurrency(sib.expectedShare, portfolio.currency)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-green-700">
                    {formatCurrency(sib.approvedPaid, portfolio.currency)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-700">
                    {formatCurrency(sib.pendingApproval, portfolio.currency)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                    {formatCurrency(sib.remainingAfterApproved, portfolio.currency)}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {sib.isSettled ? (
                      <span className="font-medium text-green-700">Settled</span>
                    ) : sib.hasCoveringPending ? (
                      <span className="font-medium text-amber-700">
                        Pending review (nudge paused)
                      </span>
                    ) : sib.nudgeOnCooldown ? (
                      <span className="text-slate-500">
                        Unpaid · Nudged within 24h
                      </span>
                    ) : sib.expectedShare === 0 ? (
                      <span className="text-slate-500">No balance due</span>
                    ) : (
                      <span className="font-medium text-red-700">
                        Unpaid · Nudge eligible
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Submission Approval Queue */}
      <section className="mt-8">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Payment Submissions ({filteredSubs.length})
          </h2>

          <div
            role="tablist"
            aria-label="Filter submissions"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 self-start"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'pending', label: 'Pending' },
                { id: 'overdue', label: 'Overdue' },
                { id: 'paid', label: 'Paid' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                onClick={() => setFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs transition-colors whitespace-nowrap shrink-0 ${
                  filter === tab.id
                    ? 'bg-white font-semibold text-teal-800 shadow-xs'
                    : 'font-medium text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredSubs.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
            <p className="text-sm font-medium text-slate-900">
              {filter === 'pending'
                ? 'No pending submissions'
                : filter === 'overdue'
                ? 'No overdue submissions'
                : filter === 'paid'
                ? 'No paid submissions yet'
                : 'No submissions yet'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              When siblings drop payment screenshots or confirmations in chat, they appear here for Creator review.
            </p>
            {filter !== 'all' && portfolioSubs.length > 0 && (
              <button
                type="button"
                onClick={() => setFilter('all')}
                className="mt-4 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Show all submissions
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredSubs.map((sub) => {
              const st = statusText(sub.status);
              const overdue = isSubmissionOverdue(sub, portfolio.bills, nowMs);
              const canReview =
                isCreator &&
                !isRetired &&
                (sub.status === 'PENDING_APPROVAL' || sub.status === 'FLAGGED');

              return (
                <article
                  key={sub.id}
                  data-testid={`submission-${sub.id}`}
                  className="rounded-xl border border-slate-200 bg-white p-5"
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="flex flex-1 gap-4">
                      {sub.proofImageUrl?.endsWith('.pdf') && (
                        <a href={sub.proofImageUrl} target="_blank" rel="noreferrer" className="shrink-0 text-xs underline">
                          Open PDF proof
                        </a>
                      )}
                      {sub.proofImageUrl && !sub.proofImageUrl.endsWith('.pdf') && (
                        <img
                          src={sub.proofImageUrl}
                          alt={`Proof from ${sub.siblingName}`}
                          referrerPolicy="no-referrer"
                          className="h-24 w-24 shrink-0 rounded-lg border border-slate-200 object-cover"
                        />
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className={`font-semibold ${st.cls}`}>
                            {st.label}
                          </span>
                          {overdue && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-red-700">
                                Overdue
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-slate-900">
                            {sub.siblingName}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-teal-800">
                            {sub.billTitle || 'Unassigned Bill'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {new Date(sub.createdAt).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-baseline gap-3">
                          <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                            {sub.status === 'APPROVED' && sub.approvedAmount !== undefined
                              ? formatCurrency(sub.approvedAmount, portfolio.currency)
                              : sub.extracted.amount !== null
                              ? formatCurrency(
                                  sub.extracted.amount,
                                  sub.extracted.currency ?? portfolio.currency
                                )
                              : 'Unreadable Amount'}
                          </span>
                          <span className="text-xs text-slate-600">
                            {sub.extracted.paymentChannel ?? 'Payment'}
                            {sub.extracted.referenceNumber
                              ? ` · Ref #${sub.extracted.referenceNumber}`
                              : ' · No Ref #'}
                            {sub.extracted.paidAt ? ` · Paid ${sub.extracted.paidAt}` : ''}
                          </span>
                        </div>

                        <p className="mt-1.5 text-sm text-slate-700">
                          “{sub.proofText}”
                        </p>

                        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                          <span className="font-mono tabular-nums">
                            Confidence {Math.round(sub.extracted.confidenceScore * 100)}%
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              sub.emailCheck.matched
                                ? 'font-medium text-teal-800'
                                : 'text-slate-500'
                            }
                          >
                            {sub.emailCheck.matched
                              ? 'Email Matched'
                              : sub.emailCheck.summaryNote}
                          </span>
                        </div>

                        {canReview && <OwnInboxCheck submissionId={sub.id} />}

                        {sub.flagReasons.length > 0 && (
                          <div className="mt-2.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                            <span className="font-semibold">Flag reason:</span>{' '}
                            {sub.flagReasons.join(' ')}
                          </div>
                        )}

                        {sub.status === 'REJECTED' && sub.rejectionReason && (
                          <div className="mt-2.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                            <span className="font-semibold">Rejection reason:</span>{' '}
                            {sub.rejectionReason}
                          </div>
                        )}
                      </div>
                    </div>

                    {canReview && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busyId === sub.id}
                          onClick={() => void handleQuickApprove(sub)}
                          className="rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyId === sub.id}
                          onClick={() => {
                            setEditTarget(sub);
                            setEditAmount(
                              sub.extracted.amount !== null
                                ? String(sub.extracted.amount)
                                : ''
                            );
                            setEditRef(sub.extracted.referenceNumber ?? '');
                            setEditBillId(sub.billId ?? portfolio.bills[0]?.id ?? '');
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          Edit &amp; Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyId === sub.id}
                          onClick={() => {
                            setRejectTarget(sub);
                            setRejectReason('');
                          }}
                          className="rounded-lg border border-red-200 bg-white px-3.5 py-2 text-xs font-medium text-red-700 transition-colors hover:bg-red-50 whitespace-nowrap shrink-0"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Edit & Approve Modal */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-approve-title"
        >
          <form
            onSubmit={handleEditApproveSubmit}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-lg"
          >
            <h3
              id="edit-approve-title"
              className="text-lg font-semibold text-slate-900"
            >
              Edit &amp; Approve — {editTarget.siblingName}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Verify the target bill, amount, and reference number before approving.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="edit-bill-select"
                  className="block text-xs font-medium text-slate-700"
                >
                  Assigned Bill
                </label>
                <select
                  id="edit-bill-select"
                  value={editBillId}
                  onChange={(e) => {
                    if (e.target.value === '__add_new_bill__') {
                      setCreateBillOpen(true);
                      return;
                    }
                    setEditBillId(e.target.value);
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Unassigned</option>
                  {portfolio.bills.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                  <option value="__add_new_bill__">+ Add new bill...</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="edit-amount-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  Approved Amount ({portfolio.currency})
                </label>
                <input
                  id="edit-amount-input"
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-ref-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  Reference Number
                </label>
                <input
                  id="edit-ref-input"
                  type="text"
                  value={editRef}
                  onChange={(e) => setEditRef(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
                />
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === editTarget.id}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
              >
                Save &amp; Approve
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reject Modal */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reject-modal-title"
        >
          <form
            onSubmit={handleRejectSubmit}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-lg"
          >
            <h3
              id="reject-modal-title"
              className="text-lg font-semibold text-slate-900"
            >
              Reject Submission — {rejectTarget.siblingName}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              A clear reason helps avoid tampuhan and lets your sibling re-submit cleanly.
            </p>
            <div className="mt-4">
              <label
                htmlFor="reject-reason-input"
                className="block text-xs font-medium text-slate-700"
              >
                Mandatory Rejection Reason
              </label>
              <textarea
                id="reject-reason-input"
                rows={3}
                required
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g. Reference number belongs to last month's water bill."
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === rejectTarget.id}
                className="rounded-lg bg-red-700 px-4 py-2 text-xs font-medium text-white hover:bg-red-800"
              >
                Reject Submission
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Nudge Confirmation Modal */}
      <ConfirmDialog
        open={nudgeModalOpen}
        title="Send Neutral Household Nudge?"
        description="This posts a matter-of-fact reminder card in the portfolio chat and enforces the 24-hour cooldown so no sibling gets spammed."
        details={[
          ...fullPortfolioLedger.eligibleUnpaidSiblings.map(
            (s) =>
              `${s.nickname}: ${formatCurrency(s.remainingIncludingPending, portfolio.currency)} remaining`
          ),
          workspaceConnected
            ? 'Gmail connected: emails go from your Gmail when you confirm.'
            : 'Gmail not connected: Reminder will be posted to the portfolio chat.',
        ]}
        confirmLabel={
          workspaceConnected && nudgeWithEmail
            ? 'Post Chat & Send Emails'
            : 'Post Chat Reminder'
        }
        busy={nudging}
        onConfirm={() => void handleConfirmNudge()}
        onCancel={() => setNudgeModalOpen(false)}
      >
        {nudgeModalOpen && (
          <NudgePreview portfolioId={portfolio.id} withEmail={workspaceConnected && nudgeWithEmail} />
        )}
      </ConfirmDialog>

      <CreateBillModal
        open={createBillOpen}
        portfolio={portfolio}
        onClose={() => setCreateBillOpen(false)}
        onCreate={async (payload) => {
          const created = await onCreateBill(payload);
          if (created) {
            setEditBillId(created.id);
          }
        }}
      />
    </div>
  );
};

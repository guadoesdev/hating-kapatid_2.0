import React, { useState } from 'react';
import {
  advanceBillingCycleLabel,
  advanceDateByFrequency,
  buildNextCycleTitle,
  calculatePortfolioLedger,
  formatCurrency,
  formatPortfolioFrequency,
  getDefaultNearingDeadlinePortfolio,
  getPortfolioEarliestDueDate,
  getPortfolioEarliestUpcomingDueDate,
  shouldAutoRetirePreviousCycle,
  sortPortfoliosByNearingDeadline,
} from '../../shared/ledger';
import type {
  AgentActionLog,
  ExpenseCategory,
  Portfolio,
  SiblingMember,
  Submission,
} from '../../shared/types';
import { ConfirmDialog } from './ConfirmDialog';

interface PortfoliosPanelProps {
  portfolios: Portfolio[];
  activePortfolio: Portfolio;
  submissions: Submission[];
  actionLogs: AgentActionLog[];
  actingSibling: SiblingMember;
  onSelectPortfolio: (id: string) => void;
  onOpenNewBillModal: () => void;
  onToggleBillReminders: (billId: string, enabled: boolean) => Promise<void>;
  onRetirePortfolio: (portfolioId: string) => Promise<void>;
  onGenerateNextCycle: (portfolioId: string) => Promise<{
    portfolio: Portfolio;
    autoRetiredPrevious: boolean;
  }>;
  onNavigateToChat: () => void;
  onNavigateToLedger: () => void;
}

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  electricity: 'Electricity',
  water: 'Water',
  internet: 'Internet',
  mortgage: 'Mortgage',
  groceries: 'Groceries',
  other: 'Household',
};

export const PortfoliosPanel: React.FC<PortfoliosPanelProps> = ({
  portfolios,
  activePortfolio,
  submissions,
  actionLogs,
  actingSibling,
  onSelectPortfolio,
  onOpenNewBillModal,
  onToggleBillReminders,
  onRetirePortfolio,
  onGenerateNextCycle,
  onNavigateToChat,
  onNavigateToLedger,
}) => {
  const [retireDialogOpen, setRetireDialogOpen] = useState(false);
  const [retiring, setRetiring] = useState(false);
  const [nextCycleDialogOpen, setNextCycleDialogOpen] = useState(false);
  const [generatingCycle, setGeneratingCycle] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const isCreator = actingSibling.id === activePortfolio.creatorId;
  const isRetired = Boolean(activePortfolio.retired);
  const isRecurring =
    Boolean(activePortfolio.frequency) && activePortfolio.frequency !== 'one-time';
  const canStartNextCycle =
    !isRetired && isRecurring && !activePortfolio.nextCycleGeneratedAt;

  const activePortfolios = sortPortfoliosByNearingDeadline(
    portfolios.filter((p) => !p.retired)
  );
  const retiredPortfolios = portfolios.filter((p) => Boolean(p.retired));
  const defaultNearingPortfolio = getDefaultNearingDeadlinePortfolio(portfolios);
  const isNearingDefault = defaultNearingPortfolio?.id === activePortfolio.id;

  const activeUpcomingDue = getPortfolioEarliestUpcomingDueDate(activePortfolio);
  const activeAnyDue = getPortfolioEarliestDueDate(activePortfolio);

  const activeLedger = calculatePortfolioLedger(
    activePortfolio,
    submissions,
    actionLogs
  );

  const willAutoRetirePrevious = shouldAutoRetirePreviousCycle(
    activePortfolio,
    submissions,
    actionLogs
  );

  const nextCyclePreviewTitle = (() => {
    if (!isRecurring || !activePortfolio.frequency) return '';
    const todayStr = new Date().toISOString().slice(0, 10);
    const scheduleBase =
      activePortfolio.nextCycleAt && activePortfolio.nextCycleAt >= todayStr
        ? activePortfolio.nextCycleAt
        : todayStr;
    const nextLabel = advanceBillingCycleLabel(
      activePortfolio.billingCycle,
      activePortfolio.frequency,
      scheduleBase
    );
    return buildNextCycleTitle(
      activePortfolio.title,
      activePortfolio.frequency,
      activePortfolio.billingCycle,
      nextLabel
    );
  })();

  const handleConfirmRetire = async () => {
    setActionError(null);
    setActionNotice(null);
    setRetiring(true);
    try {
      const retiredTitle = activePortfolio.title;
      await onRetirePortfolio(activePortfolio.id);
      setRetireDialogOpen(false);
      setActionNotice(
        `Retired "${retiredTitle}" as read-only and paused all reminders.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to retire portfolio.'
      );
    } finally {
      setRetiring(false);
    }
  };

  const handleConfirmNextCycle = async () => {
    setActionError(null);
    setActionNotice(null);
    setGeneratingCycle(true);
    try {
      const previousTitle = activePortfolio.title;
      const result = await onGenerateNextCycle(activePortfolio.id);
      setNextCycleDialogOpen(false);
      setActionNotice(
        result.autoRetiredPrevious
          ? `Created independent next cycle "${result.portfolio.title}". "${previousTitle}" had zero remaining balance and was automatically retired.`
          : `Created independent next cycle "${result.portfolio.title}". "${previousTitle}" stays active because unpaid balances remain (or no bills are listed yet).`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to generate next cycle.'
      );
    } finally {
      setGeneratingCycle(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-5 py-6 lg:px-8">
      {/* Portfolios Hub Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Household Portfolios
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Grouped household bills share one sibling chat, ledger, and document set. Defaults to the active portfolio nearing its next deadline.
          </p>
        </div>

        <button
          type="button"
          disabled={isRetired}
          onClick={onOpenNewBillModal}
          title={
            isRetired
              ? 'Cannot add bills to a retired portfolio'
              : 'Add a new bill on the active Portfolio page'
          }
          className="self-start rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0 sm:text-sm"
        >
          New Bill
        </button>
      </div>

      {/* Single Portfolio Dropdown Filter */}
      <section
        aria-label="Filter displayed portfolio"
        className="mt-5 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
          <label
            htmlFor="portfolio-filter-select"
            className="text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0"
          >
            Display Portfolio
          </label>
          <select
            id="portfolio-filter-select"
            value={activePortfolio.id}
            onChange={(e) => {
              setActionError(null);
              setActionNotice(null);
              onSelectPortfolio(e.target.value);
            }}
            className="w-full min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none sm:w-auto sm:min-w-[280px]"
          >
            {activePortfolios.length > 0 && (
              <optgroup label="Active Portfolios">
                {activePortfolios.map((port) => {
                  const upcoming = getPortfolioEarliestUpcomingDueDate(port);
                  const earliest = upcoming ?? getPortfolioEarliestDueDate(port);
                  const isDefault = defaultNearingPortfolio?.id === port.id;
                  const dueLabel = upcoming
                    ? `Due ${upcoming}`
                    : earliest
                    ? `Due ${earliest}`
                    : 'No bills yet';
                  const freqTag =
                    port.frequency && port.frequency !== 'one-time'
                      ? ` · ${formatPortfolioFrequency(port.frequency)}`
                      : '';
                  return (
                    <option key={port.id} value={port.id}>
                      {port.title} ({port.billingCycle}
                      {freqTag} · {dueLabel}
                      {isDefault && upcoming ? ' · Nearing Deadline' : ''})
                    </option>
                  );
                })}
              </optgroup>
            )}
            {retiredPortfolios.length > 0 && (
              <optgroup label="Retired (Read-Only)">
                {retiredPortfolios.map((port) => (
                  <option key={port.id} value={port.id}>
                    {port.title} ({port.billingCycle}
                    {port.frequency && port.frequency !== 'one-time'
                      ? ` · ${formatPortfolioFrequency(port.frequency)}`
                      : ''}{' '}
                    · Retired)
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>

        <div className="text-xs text-slate-500">
          {activePortfolios.length} active
          {retiredPortfolios.length > 0
            ? ` · ${retiredPortfolios.length} retired`
            : ''}
        </div>
      </section>

      {actionError && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800"
        >
          {actionError}
        </div>
      )}
      {actionNotice && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-green-200 bg-green-50 px-4 py-2.5 text-sm text-green-800"
        >
          {actionNotice}
        </div>
      )}

      {/* Selected Portfolio Page */}
      <section
        className="mt-5 rounded-xl border border-slate-200 bg-white p-6"
        aria-label={`Portfolio page for ${activePortfolio.title}`}
        data-testid={`active-portfolio-${activePortfolio.id}`}
      >
        <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0 flex-1">
            <p className="text-xs leading-relaxed text-slate-600">
              {isRetired ? (
                <span className="font-semibold text-slate-700">
                  Retired Portfolio · Archived Read-Only
                </span>
              ) : isNearingDefault ? (
                <span className="font-semibold text-teal-800">
                  Nearing Deadline
                  {activeUpcomingDue
                    ? ` · Next due ${activeUpcomingDue}`
                    : activeAnyDue
                    ? ` · Due ${activeAnyDue}`
                    : ''}
                </span>
              ) : (
                <span className="font-medium text-teal-800">
                  Active Portfolio
                </span>
              )}
              {` · ${activePortfolio.billingCycle} · ${activePortfolio.currency}`}
              {isRecurring &&
                ` · ${formatPortfolioFrequency(activePortfolio.frequency)}`}
              {isRecurring &&
                activePortfolio.nextCycleAt &&
                !activePortfolio.nextCycleGeneratedAt &&
                !isRetired && (
                  <span className="font-mono tabular-nums whitespace-nowrap">
                    {` · Next cycle ${activePortfolio.nextCycleAt}`}
                  </span>
                )}
              {isRecurring && activePortfolio.nextCycleGeneratedAt && (
                <span className="whitespace-nowrap"> · Next cycle created</span>
              )}
            </p>

            <h2 className="mt-1 font-display text-xl font-bold text-slate-900">
              {activePortfolio.title}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Siblings:{' '}
              {activePortfolio.members
                .map((m) =>
                  m.role === 'creator' ? `${m.nickname} (Creator)` : m.nickname
                )
                .join(', ')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onNavigateToChat}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Open Portfolio Chat
            </button>
            <button
              type="button"
              onClick={onNavigateToLedger}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Open Ledger
            </button>
            {canStartNextCycle && (
              <button
                type="button"
                disabled={!isCreator}
                onClick={() => {
                  setActionError(null);
                  setNextCycleDialogOpen(true);
                }}
                title={
                  isCreator
                    ? 'Create the next independent cycle portfolio with these grouped bills'
                    : 'Only the Portfolio Creator can start the next cycle'
                }
                className="rounded-lg border border-teal-700/30 bg-teal-50/70 px-3.5 py-2 text-xs font-medium text-teal-800 transition-colors hover:bg-teal-100/70 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400 whitespace-nowrap shrink-0"
              >
                Start Next Cycle
              </button>
            )}
            {!isRetired && (
              <>
                <button
                  type="button"
                  disabled={!isCreator}
                  onClick={onOpenNewBillModal}
                  title={
                    isCreator
                      ? 'Add a new bill inside this portfolio'
                      : 'Only the Portfolio Creator can add bills'
                  }
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0"
                >
                  Add Bill to Portfolio
                </button>
                <button
                  type="button"
                  disabled={!isCreator}
                  onClick={() => {
                    setActionError(null);
                    setRetireDialogOpen(true);
                  }}
                  title={
                    isCreator
                      ? 'Archive this portfolio as read-only and pause reminders'
                      : 'Only the Portfolio Creator can retire this portfolio'
                  }
                  className="rounded-lg border border-red-200 bg-white px-3.5 py-2 text-xs font-medium text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400 whitespace-nowrap shrink-0"
                >
                  Retire Portfolio
                </button>
              </>
            )}
          </div>
        </div>

        {isRetired && (
          <div
            role="status"
            className="mt-5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700"
          >
            This portfolio is retired and archived as read-only
            {activePortfolio.retiredAt
              ? ` (${new Date(activePortfolio.retiredAt).toLocaleDateString()})`
              : ''}
            . All daily 9 AM and manual reminders are paused, and new bills, payments, or edits are disabled.
          </div>
        )}

        {/* Portfolio Rollup KPIs */}
        <div className="mt-5 grid grid-cols-2 gap-4 border-b border-slate-100 pb-5 sm:grid-cols-4">
          <div>
            <div className="text-xs text-slate-500">Portfolio Expected</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
              {formatCurrency(activeLedger.totalExpected, activePortfolio.currency)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Approved Paid</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-green-700 tabular-nums">
              {formatCurrency(activeLedger.totalApproved, activePortfolio.currency)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Awaiting Approval</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-amber-700 tabular-nums">
              {formatCurrency(activeLedger.totalPending, activePortfolio.currency)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Remaining Balance</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
              {formatCurrency(activeLedger.totalRemaining, activePortfolio.currency)}
            </div>
          </div>
        </div>

        {/* Grouped Bills List */}
        <div className="mt-6">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">
              Grouped Bills ({activePortfolio.bills.length})
            </h3>
            {!isRetired && !isCreator && (
              <span className="text-xs text-slate-500">
                Viewing as {actingSibling.nickname} · Switch to Creator to add bills or retire
              </span>
            )}
          </div>

          {activePortfolio.bills.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center">
              <p className="text-sm font-semibold text-slate-900">
                No bills in {activePortfolio.title}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {isRetired
                  ? 'This retired portfolio has no grouped bills.'
                  : 'Add your first electricity, water, internet, mortgage, or grocery bill to this portfolio.'}
              </p>
              {!isRetired && (
                <button
                  type="button"
                  disabled={!isCreator}
                  onClick={onOpenNewBillModal}
                  className="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500"
                >
                  Add First Bill
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {activePortfolio.bills.map((bill) => {
                const summary = activeLedger.billSummaries.find(
                  (bs) => bs.billId === bill.id
                );
                return (
                  <article
                    key={bill.id}
                    data-testid={`bill-row-${bill.id}`}
                    className="rounded-xl border border-slate-200 bg-slate-50/40 p-4"
                  >
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-semibold text-slate-900">
                            {bill.title}
                          </h4>
                          <span className="text-xs text-slate-500">
                            · {CATEGORY_LABELS[bill.category]}
                          </span>
                          <span className="font-mono text-xs text-slate-500 tabular-nums">
                            · Due {bill.dueDate}
                          </span>
                          <span className="text-xs text-slate-500">
                            ·{' '}
                            {bill.splitMode === 'fixed'
                              ? 'Equal Split'
                              : bill.splitMode === 'custom'
                              ? 'Custom Split'
                              : 'Open'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600">
                          {bill.paymentInstructions}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-5 shrink-0">
                        <div className="text-right">
                          <div className="text-[11px] text-slate-500">Expected</div>
                          <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                            {formatCurrency(
                              summary?.totalExpected ?? bill.totalExpectedAmount,
                              activePortfolio.currency
                            )}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[11px] text-slate-500">Approved</div>
                          <div className="font-mono text-sm font-semibold text-green-700 tabular-nums">
                            {formatCurrency(
                              summary?.totalApproved ?? 0,
                              activePortfolio.currency
                            )}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[11px] text-slate-500">Remaining</div>
                          <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                            {formatCurrency(
                              summary?.totalRemaining ?? bill.totalExpectedAmount,
                              activePortfolio.currency
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 pt-3 text-xs">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
                        <input
                          type="checkbox"
                          checked={bill.dailyRemindersEnabled}
                          disabled={!isCreator || isRetired}
                          onChange={(e) =>
                            void onToggleBillReminders(bill.id, e.target.checked)
                          }
                          className="h-3.5 w-3.5 accent-teal-700"
                        />
                        <span>
                          {isRetired ? 'Reminders Paused' : 'Daily 9 AM Reminder'}
                        </span>
                      </label>

                      <a
                        href={`/api/bills/${encodeURIComponent(bill.id)}/calendar.ics`}
                        download
                        className="font-medium text-teal-800 hover:underline whitespace-nowrap shrink-0"
                      >
                        Download .ICS
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={retireDialogOpen}
        title={`Retire "${activePortfolio.title}"?`}
        description="Retiring archives this portfolio as read-only, hides it from active portfolio lists, and pauses all automated daily 9 AM and manual reminders."
        details={[
          `Grouped bills: ${activePortfolio.bills.length}`,
          `Remaining balance: ${formatCurrency(
            activeLedger.totalRemaining,
            activePortfolio.currency
          )}`,
          ...(activeLedger.totalPending > 0
            ? [
                `Awaiting creator approval: ${formatCurrency(
                  activeLedger.totalPending,
                  activePortfolio.currency
                )}`,
              ]
            : []),
          'You can still view historical bills, chat, and receipts under Retired (Read-Only) in the portfolio dropdown.',
        ]}
        confirmLabel="Retire Portfolio"
        variant="danger"
        error={actionError}
        busy={retiring}
        onConfirm={() => void handleConfirmRetire()}
        onCancel={() => {
          setActionError(null);
          setRetireDialogOpen(false);
        }}
      />

      <ConfirmDialog
        open={nextCycleDialogOpen}
        title={`Start Next Cycle for "${activePortfolio.title}"?`}
        description="Creates a brand-new independent portfolio copying the sibling roster and all grouped bills with shifted due dates and fresh chat and payment tracking."
        details={[
          `New portfolio: ${nextCyclePreviewTitle || 'Next Cycle'} (${formatPortfolioFrequency(
            activePortfolio.frequency
          )})`,
          `Bills copied: ${activePortfolio.bills.length}${
            activePortfolio.bills.length > 0 && activePortfolio.frequency
              ? ` (first shifted due ${advanceDateByFrequency(
                  activePortfolio.bills[0].dueDate,
                  activePortfolio.frequency
                )})`
              : ''
          }`,
          willAutoRetirePrevious
            ? `Previous cycle disposition: Remaining balance is ${formatCurrency(
                0,
                activePortfolio.currency
              )} — "${activePortfolio.title}" will be automatically retired as read-only.`
            : activePortfolio.bills.length === 0
            ? `Previous cycle disposition: No bills listed yet — "${activePortfolio.title}" will remain active.`
            : `Previous cycle disposition: Remaining balance is ${formatCurrency(
                activeLedger.totalRemaining,
                activePortfolio.currency
              )} — "${activePortfolio.title}" will remain active alongside the new cycle.`,
        ]}
        confirmLabel="Create Next Cycle"
        error={actionError}
        busy={generatingCycle}
        onConfirm={() => void handleConfirmNextCycle()}
        onCancel={() => {
          setActionError(null);
          setNextCycleDialogOpen(false);
        }}
      />
    </div>
  );
};

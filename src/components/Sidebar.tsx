import React, { useState } from 'react';
import {
  calculatePortfolioLedger,
  formatCurrency,
  formatPortfolioFrequency,
  sortPortfoliosByNearingDeadline,
} from '../../shared/ledger';
import type {
  AgentActionLog,
  Portfolio,
  SiblingMember,
  Submission,
} from '../../shared/types';

interface SidebarProps {
  portfolios: Portfolio[];
  submissions: Submission[];
  actionLogs: AgentActionLog[];
  activePortfolioId: string;
  actingSiblingId: string;
  canSwitchMember: boolean;
  actingName: string;
  actingRole: string;
  participants?: React.ReactNode;
  onSelectPortfolio: (id: string) => void;
  onSelectActingSibling: (siblingId: string) => void;
  onOpenRegisterModal: (prefill?: { code?: string; email?: string }) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  portfolios,
  submissions,
  actionLogs,
  activePortfolioId,
  actingSiblingId,
  canSwitchMember,
  actingName,
  actingRole,
  participants,
  onSelectPortfolio,
  onSelectActingSibling,
  onOpenRegisterModal,
  mobileOpen,
  onCloseMobile,
}) => {
  const [search, setSearch] = useState('');
  const activePortfolio =
    portfolios.find((p) => p.id === activePortfolioId) ?? portfolios[0];

  const activePortfolios = sortPortfoliosByNearingDeadline(
    portfolios.filter((p) => !p.retired)
  );

  const filteredPortfolios = activePortfolios.filter((p) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      p.title.toLowerCase().includes(q) ||
      p.billingCycle.toLowerCase().includes(q) ||
      p.bills.some(
        (b) =>
          b.title.toLowerCase().includes(q) ||
          b.category.toLowerCase().includes(q)
      )
    );
  });

  const members: SiblingMember[] = activePortfolio?.members ?? [];

  const sidebarBody = (
    <div className="flex h-full flex-col bg-white">
      <div className="border-b border-slate-200 px-4 py-4">
        <p className="text-xs font-medium text-slate-500">
          Walang tampuhan sa bayarin
        </p>
        <div className="mt-3">
          <label htmlFor="portfolio-search" className="sr-only">
            Filter household portfolios
          </label>
          <input
            id="portfolio-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search portfolios or bills..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        <div className="px-2 pb-2 text-xs font-medium text-slate-500">
          Active Portfolios ({filteredPortfolios.length})
        </div>
        {filteredPortfolios.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-3 py-4 text-xs text-slate-500">
            {activePortfolios.length === 0
              ? 'No active portfolios. Create a new portfolio or view retired cycles from the Portfolios dropdown.'
              : 'No active portfolios match your search.'}
          </div>
        ) : (
        <ul className="space-y-1">
          {filteredPortfolios.map((portfolio) => {
            const isSelected = portfolio.id === activePortfolioId;
            const ledger = calculatePortfolioLedger(
              portfolio,
              submissions,
              actionLogs
            );
            const pendingOrFlagged = submissions.filter(
              (s) =>
                s.portfolioId === portfolio.id &&
                (s.status === 'PENDING_APPROVAL' || s.status === 'FLAGGED')
            ).length;

            const nextDue = portfolio.bills
              .map((b) => b.dueDate)
              .sort()[0];

            return (
              <li key={portfolio.id}>
                <button
                  type="button"
                  onClick={() => {
                    onSelectPortfolio(portfolio.id);
                    onCloseMobile();
                  }}
                  className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                    isSelected
                      ? 'border-teal-700/30 bg-teal-50/70 text-slate-900'
                      : 'border-transparent bg-transparent text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-medium leading-snug text-slate-900">
                      {portfolio.title}
                    </span>
                    {pendingOrFlagged > 0 && (
                      <span className="font-mono text-xs font-medium text-amber-700 tabular-nums shrink-0">
                        {pendingOrFlagged} review
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                    <span>
                      {portfolio.bills.length}{' '}
                      {portfolio.bills.length === 1 ? 'bill' : 'bills'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(ledger.totalRemaining, portfolio.currency)} left
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
                    <span>{portfolio.billingCycle}</span>
                    {portfolio.frequency && portfolio.frequency !== 'one-time' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{formatPortfolioFrequency(portfolio.frequency)}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="whitespace-nowrap">
                      {nextDue ? `Next due ${nextDue}` : 'No bills yet'}
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
        )}
      </div>

      {/* Sibling Role / Perspective Switcher */}
      <div className="border-t border-slate-200 bg-slate-50/70 p-4">
        {participants}
        {canSwitchMember ? (
          <>
            <label
              htmlFor="acting-sibling-select"
              className="block text-xs font-medium text-slate-600"
            >
              Acting As Household Member
            </label>
            <select
              id="acting-sibling-select"
              value={actingSiblingId}
              onChange={(e) => onSelectActingSibling(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nickname} ({m.role === 'creator' ? 'Bill Lead / Creator' : 'Sibling'})
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-xs text-slate-500">
              Switch profiles to test sibling submissions, Q&amp;A, and creator approvals.
            </p>
          </>
        ) : (
          <p className="text-xs text-slate-600">
            Signed in as <span className="font-semibold text-slate-900">{actingName}</span>
            <span className="mt-1 block font-medium text-teal-800">{actingRole}</span>
          </p>
        )}
        <button
          type="button"
          onClick={() => {
            onCloseMobile();
            onOpenRegisterModal();
          }}
          className="mt-3 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-teal-800 transition-colors hover:bg-teal-50 whitespace-nowrap"
        >
          Redeem Referral Code
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        aria-label="Portfolios sidebar"
        className="hidden w-[268px] shrink-0 border-r border-slate-200 lg:block"
      >
        {sidebarBody}
      </aside>

      {/* Mobile slide-over */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-72 max-w-[85vw] border-r border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <span className="font-display text-base font-bold text-slate-900">
                Portfolios
              </span>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close portfolios menu"
                className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                Close
              </button>
            </div>
            <div className="h-[calc(100%-49px)]">{sidebarBody}</div>
          </aside>
        </div>
      )}
    </>
  );
};

import React from 'react';

export type ActiveTab =
  | 'portfolios'
  | 'chat'
  | 'ledger'
  | 'documents'
  | 'connectors';

interface TopBarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onOpenNewBill: () => void;
  onOpenMobileSidebar: () => void;
  pendingCount: number;
  newBillDisabled?: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  onOpenNewBill,
  onOpenMobileSidebar,
  pendingCount,
  newBillDisabled = false,
}) => {
  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'portfolios', label: 'Portfolios' },
    { id: 'chat', label: 'Chat' },
    {
      id: 'ledger',
      label: pendingCount > 0 ? `Ledger (${pendingCount})` : 'Ledger',
    },
    { id: 'documents', label: 'Documents' },
    { id: 'connectors', label: 'Connectors' },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
      <div className="flex h-14 items-center justify-between gap-4 px-4 lg:gap-8 lg:px-6">
        {/* Zone 1: Single text element wordmark */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            aria-label="Open portfolios menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              onSelectTab('portfolios');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            HatingKapatid
          </a>
        </div>

        {/* Zone 2: Clean single-line navigation links (desktop) */}
        <nav
          aria-label="Workspace sections"
          className="hidden md:flex items-center gap-5 lg:gap-6"
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                  isActive
                    ? 'text-teal-800'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-teal-700"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action ("New Bill" -> routes to active Portfolio page) */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            disabled={newBillDisabled}
            onClick={onOpenNewBill}
            title={
              newBillDisabled
                ? 'Cannot add bills to a retired portfolio'
                : 'Add a new bill on the active Portfolio page'
            }
            className="rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 whitespace-nowrap shrink-0 sm:px-4 sm:text-sm"
          >
            New Bill
          </button>
        </div>
      </div>

      {/* Compact mobile section tabs */}
      <nav
        aria-label="Mobile workspace sections"
        className="flex h-10 items-center justify-between border-t border-slate-100 px-2 md:hidden"
      >
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative px-1.5 py-2 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                isActive ? 'text-teal-800' : 'text-slate-600'
              }`}
            >
              {item.label}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-1 bottom-0 h-0.5 bg-teal-700"
                />
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
};

import { GoogleLink } from './GoogleLink';
import { AdminInvites } from './AdminInvites';
import React, { useEffect, useState } from 'react';
import type { User } from '../lib/workspaceAuth';
import { getBillExpectedTotal } from '../../shared/ledger';
import type { AgentActionLog, Portfolio } from '../../shared/types';
import { ConfirmDialog } from './ConfirmDialog';

interface ConnectorsPanelProps {
  portfolio: Portfolio;
  actionLogs: AgentActionLog[];
  lastCronRunAt: string | null;
  googleUser: User | null;
  workspaceConnected: boolean;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onSyncGoogleCalendar: (billId: string) => Promise<string | undefined>;
  onRunDailyCron: () => Promise<{
    portfoliosChecked: number;
    nudgesSent: number;
    emailsSent: number;
    skippedDueToCooldownOrPending: number;
    cyclesGenerated: number;
  }>;
}

export const ConnectorsPanel: React.FC<ConnectorsPanelProps> = ({
  portfolio,
  actionLogs,
  lastCronRunAt,
  googleUser,
  workspaceConnected,
  onGoogleSignIn,
  onGoogleSignOut,
  onSyncGoogleCalendar,
  onRunDailyCron,
}) => {
  const [selectedBillId, setSelectedBillId] = useState(
    portfolio.bills[0]?.id ?? ''
  );
  const [signingIn, setSigningIn] = useState(false);
  const [calendarConfirmOpen, setCalendarConfirmOpen] = useState(false);
  const [syncingCalendar, setSyncingCalendar] = useState(false);
  const [runningCron, setRunningCron] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [calendarLink, setCalendarLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedBillId(portfolio.bills[0]?.id ?? '');
  }, [portfolio.id, portfolio.bills]);

  const selectedBill =
    portfolio.bills.find((b) => b.id === selectedBillId) ?? portfolio.bills[0] ?? null;

  const handleSignInClick = async () => {
    setError(null);
    setStatusMessage(null);
    setSigningIn(true);
    try {
      await onGoogleSignIn();
      setStatusMessage('Redirecting to Google…');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleConfirmCalendarSync = async () => {
    if (!selectedBill) return;
    setError(null);
    setStatusMessage(null);
    setSyncingCalendar(true);
    try {
      const link = await onSyncGoogleCalendar(selectedBill.id);
      setCalendarConfirmOpen(false);
      setCalendarLink(link ?? null);
      setStatusMessage(
        `Synced "${selectedBill.title}" due date (${selectedBill.dueDate}) to Google Calendar.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Google Calendar sync failed.'
      );
    } finally {
      setSyncingCalendar(false);
    }
  };

  const handleRunCronNow = async () => {
    setError(null);
    setStatusMessage(null);
    setRunningCron(true);
    try {
      const summary = await onRunDailyCron();
      const cycleText =
        summary.cyclesGenerated > 0
          ? `, ${summary.cyclesGenerated} recurring cycle(s) created`
          : '';
      setStatusMessage(
        `Daily reminder check completed: ${summary.portfoliosChecked} portfolio(s) due within 48h, ${summary.nudgesSent} reminder(s) sent, ${summary.skippedDueToCooldownOrPending} skipped (cooldown or pending cover)${cycleText}.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to run daily reminder check.'
      );
    } finally {
      setRunningCron(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-5 py-6 lg:px-8">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="font-display text-xl font-bold text-slate-900">
          Opt-In Connectors &amp; Reminder Guardrails
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Connect your Google account to cross-check payment receipt emails across all submissions, send creator nudges, and sync household bill due dates.
        </p>
      </div>

      <GoogleLink />
      <AdminInvites />

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800"
        >
          {error}
        </div>
      )}
      {statusMessage && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-green-200 bg-green-50 px-4 py-2.5 text-sm text-green-800"
        >
          {statusMessage}{' '}
          {calendarLink && (
            <a
              href={calendarLink}
              target="_blank"
              rel="noreferrer"
              className="font-medium underline"
            >
              View event in Google Calendar
            </a>
          )}
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Google Workspace Auth & Email Cross-Check */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Gmail Cross-Check &amp; Nudge Delivery
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Read-only payment-scoped search confirms bank/e-wallet receipts without ever exposing raw personal emails in sibling chat.
              </p>
            </div>
            <span
              className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                workspaceConnected ? 'text-green-700' : 'text-slate-500'
              }`}
            >
              {workspaceConnected ? 'Connected' : 'Not Connected'}
            </span>
          </div>

          <div className="mt-5 border-t border-slate-100 pt-4">
            {workspaceConnected && googleUser ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-700">
                  Signed in as{' '}
                  <span className="font-semibold text-slate-900">
                    {googleUser.email}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void onGoogleSignOut()}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Disconnect Gmail
                </button>
              </div>
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => void handleSignInClick()}
                  disabled={signingIn}
                  className="gsi-material-button"
                >
                  <div className="gsi-material-button-state" />
                  <div className="gsi-material-button-content-wrapper">
                    <div className="gsi-material-button-icon">
                      <svg
                        version="1.1"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 48 48"
                        style={{ display: 'block' }}
                        aria-hidden="true"
                      >
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                      </svg>
                    </div>
                    <span className="gsi-material-button-contents">
                      {signingIn ? 'Connecting...' : 'Sign in with Google'}
                    </span>
                  </div>
                </button>
                <p className="mt-2.5 text-xs text-slate-500">
                  Offline cash and grocery handoffs still validate normally even without connecting an inbox.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Calendar Sync & .ICS Export */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">
            Due-Date Calendar Sync
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            Choose a bill inside <span className="font-medium text-slate-800">{portfolio.title}</span> to add its due date to Google Calendar or export a universal .ICS file.
          </p>

          {portfolio.bills.length === 0 ? (
            <p className="mt-4 border-t border-slate-100 pt-4 text-xs text-slate-500">
              No bills in this portfolio yet. Add a bill on the Portfolios page to sync its due date.
            </p>
          ) : (
            <>
              <div className="mt-4">
                <label
                  htmlFor="calendar-bill-select"
                  className="block text-xs font-medium text-slate-700"
                >
                  Select Bill
                </label>
                <select
                  id="calendar-bill-select"
                  value={selectedBill?.id ?? ''}
                  onChange={(e) => setSelectedBillId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  {portfolio.bills.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} (Due {b.dueDate})
                    </option>
                  ))}
                </select>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  disabled={!workspaceConnected || !selectedBill}
                  onClick={() => setCalendarConfirmOpen(true)}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0"
                >
                  Sync to Google Calendar
                </button>
                {selectedBill && (
                  <a
                    href={`/api/bills/${encodeURIComponent(selectedBill.id)}/calendar.ics`}
                    download
                    className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    Download .ICS File
                  </a>
                )}
              </div>
              {selectedBill?.calendarSyncedAt && (
                <p className="mt-2.5 text-xs text-green-700">
                  Last synced to Google Calendar on{' '}
                  {new Date(selectedBill.calendarSyncedAt).toLocaleString()}.
                </p>
              )}
            </>
          )}
        </section>
      </div>

      {/* Deterministic Daily Reminder Cron & Rate Limit Log */}
      <section className="mt-8 rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Daily 9:00 AM Reminder Cron &amp; 24-Hour Cooldown Log
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Automatically checks due recurring portfolio schedules, reminders for bills due within 48 hours (or overdue), skips siblings with covering pending approvals, and caps nudges at 1 per sibling per portfolio every 24 hours.
            </p>
          </div>
          <button
            type="button"
            disabled={runningCron}
            onClick={() => void handleRunCronNow()}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            {runningCron ? 'Checking...' : 'Run Daily Check Now'}
          </button>
        </div>

        <div className="mt-3 text-xs text-slate-500">
          Last cron run:{' '}
          <span className="font-mono tabular-nums text-slate-700">
            {lastCronRunAt ? new Date(lastCronRunAt).toLocaleString() : 'Never'}
          </span>
        </div>

        <div className="mt-4 overflow-x-auto border-t border-slate-100 pt-4">
          {actionLogs.length === 0 ? (
            <p className="text-xs text-slate-500">
              No reminders logged yet. Trigger a manual nudge in the Ledger or run the daily check above.
            </p>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-4 font-medium">Timestamp</th>
                  <th className="py-2 pr-4 font-medium">Sibling</th>
                  <th className="py-2 pr-4 font-medium">Source</th>
                  <th className="py-2 pr-4 font-medium">Channel</th>
                  <th className="py-2 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {actionLogs
                  .slice()
                  .reverse()
                  .map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-600">
                        {new Date(log.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">
                        {log.siblingName}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-600">
                        {log.source === 'daily_cron' ? 'Daily Cron' : 'Manual Nudge'}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-600">{log.channel}</td>
                      <td className="py-2.5 text-slate-600">{log.note}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {selectedBill && (
        <ConfirmDialog
          open={calendarConfirmOpen}
          title="Add Due Date to Google Calendar?"
          description="HatingKapatid will create an all-day reminder event on your primary Google Calendar."
          details={[
            `Event: HatingKapatid Due: ${selectedBill.title}`,
            `Portfolio: ${portfolio.title}`,
            `Date: ${selectedBill.dueDate}`,
            `Amount: ${portfolio.currency} ${getBillExpectedTotal(
              selectedBill,
              portfolio.members
            ).toFixed(2)}`,
          ]}
          confirmLabel="Create Calendar Event"
          busy={syncingCalendar}
          onConfirm={() => void handleConfirmCalendarSync()}
          onCancel={() => setCalendarConfirmOpen(false)}
        />
      )}
    </div>
  );
};

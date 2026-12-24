import React, { useEffect, useRef, useState } from 'react';
import { calculatePortfolioLedger, formatCurrency } from '../../shared/ledger';
import type {
  AgentActionLog,
  ChatMessage,
  Portfolio,
  SiblingMember,
  Submission,
} from '../../shared/types';

interface ChatPanelProps {
  portfolio: Portfolio;
  messages: ChatMessage[];
  submissions: Submission[];
  actionLogs: AgentActionLog[];
  actingSibling: SiblingMember;
  sending: boolean;
  onSendMessage: (payload: { text: string; imageBase64?: string }) => Promise<void>;
  onNavigateToLedger: () => void;
  onNavigateToPortfolios: () => void;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  portfolio,
  messages,
  submissions,
  actionLogs,
  actingSibling,
  sending,
  onSendMessage,
  onNavigateToLedger,
  onNavigateToPortfolios,
}) => {
  const [text, setText] = useState('');
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string>('');
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const ledger = calculatePortfolioLedger(portfolio, submissions, actionLogs);
  const portfolioMessages = messages.filter((m) => m.portfolioId === portfolio.id);
  const submissionMap = new Map(submissions.map((s) => [s.id, s]));
  const primaryBill = portfolio.bills[0];

  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [portfolio.id, portfolioMessages.length]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLocalError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/') && file.type !== 'application/pdf') {
      setLocalError('Please select a PNG, JPEG, WebP receipt screenshot or a PDF.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setLocalError('File must be under 6 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImageBase64(reader.result);
        setImageName(file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const trimmed = text.trim();
    if (!trimmed && !imageBase64) {
      setLocalError('Enter a message or attach a payment screenshot.');
      return;
    }
    try {
      await onSendMessage({
        text: trimmed,
        imageBase64: imageBase64 ?? undefined,
      });
      setText('');
      setImageBase64(null);
      setImageName('');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Unable to send message.'
      );
    }
  };

  return (
    <div className="flex h-full flex-col">
      {/* Portfolio Summary Header */}
      <section className="border-b border-slate-200 bg-white px-5 py-4 lg:px-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              {portfolio.title}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>{portfolio.billingCycle}</span>
              <span aria-hidden="true">·</span>
              <span>
                {portfolio.bills.length}{' '}
                {portfolio.bills.length === 1 ? 'bill' : 'bills'} grouped
              </span>
              <span aria-hidden="true">·</span>
              <span>{portfolio.members.length} siblings</span>
              {portfolio.retired && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-slate-700">
                    Retired (Read-Only)
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start">
            <button
              type="button"
              onClick={onNavigateToPortfolios}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Manage Bills
            </button>
            <button
              type="button"
              onClick={onNavigateToLedger}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Open Approval Ledger
            </button>
          </div>
        </div>

        {/* 4-column KPI strip */}
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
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
            <div className="text-xs text-slate-500">Awaiting Approval</div>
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

        {/* Grouped Bills Strip */}
        <div className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
          {ledger.billSummaries.length === 0 ? (
            <span>
              No bills added yet. Open the{' '}
              <button
                type="button"
                onClick={onNavigateToPortfolios}
                className="font-medium text-teal-800 hover:underline"
              >
                Portfolio Page
              </button>{' '}
              to add the first bill.
            </span>
          ) : (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-medium text-slate-800">Bills in chat:</span>
              {ledger.billSummaries.map((b) => (
                <span key={b.billId} className="inline-flex items-center gap-1.5">
                  <span className="font-medium text-slate-800">{b.title}</span>
                  <span className="font-mono text-slate-500 tabular-nums">
                    ({formatCurrency(b.totalRemaining, portfolio.currency)} left · due{' '}
                    {b.dueDate})
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Group Chat Thread */}
      <div
        ref={chatScrollRef}
        data-testid="chat-message-list"
        className="flex-1 space-y-4 overflow-y-auto px-5 py-5 lg:px-8"
      >
        {portfolioMessages.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
            <h2 className="text-base font-semibold text-slate-900">
              No messages in this portfolio yet
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Drop a payment screenshot, text confirmation, or ask what your remaining share is.
            </p>
          </div>
        ) : (
          portfolioMessages.map((msg) => {
            const linkedSubmission = msg.submissionId
              ? submissionMap.get(msg.submissionId)
              : undefined;
            const isAgent = msg.senderRole === 'agent';
            const isSystem = msg.senderRole === 'system';
            const isSelf = msg.senderId === actingSibling.id;

            if (isAgent || isSystem) {
              const isFlagged = linkedSubmission?.status === 'FLAGGED';
              const isRejected = linkedSubmission?.status === 'REJECTED';
              const isApproved = linkedSubmission?.status === 'APPROVED';

              return (
                <div
                  key={msg.id}
                  className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-900">
                        {msg.senderName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {msg.cardType === 'qa_reply'
                          ? 'Balance & Info Help'
                          : msg.cardType === 'nudge'
                          ? 'Automated Reminder'
                          : msg.cardType === 'verification'
                          ? 'Payment Verification'
                          : 'Household Update'}
                      </span>
                    </div>
                    <time className="font-mono text-xs text-slate-400 tabular-nums">
                      {new Date(msg.createdAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </time>
                  </div>

                  <p className="mt-2 text-sm leading-relaxed text-slate-800">
                    {msg.text}
                  </p>

                  {linkedSubmission && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs">
                      <div className="flex flex-wrap items-center gap-3 text-slate-600">
                        <span
                          className={`font-semibold ${
                            isApproved
                              ? 'text-green-700'
                              : isFlagged || isRejected
                              ? 'text-red-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {isApproved
                            ? 'Approved by Creator'
                            : isRejected
                            ? 'Rejected by Creator'
                            : isFlagged
                            ? 'Flagged for Review'
                            : 'Pending Creator Approval'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-800">
                          {linkedSubmission.billTitle || 'Unassigned Bill'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {linkedSubmission.extracted.amount !== null
                            ? formatCurrency(
                                linkedSubmission.extracted.amount,
                                linkedSubmission.extracted.currency ?? portfolio.currency
                              )
                            : 'Amount unreadable'}
                        </span>
                        {linkedSubmission.extracted.referenceNumber && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">
                              Ref {linkedSubmission.extracted.referenceNumber}
                            </span>
                          </>
                        )}
                        {linkedSubmission.emailCheck.matched && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-teal-800">
                              Email Match Verified
                            </span>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={onNavigateToLedger}
                        className="font-medium text-teal-800 hover:underline whitespace-nowrap shrink-0"
                      >
                        View in Ledger
                      </button>
                    </div>
                  )}
                </div>
              );
            }

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  isSelf ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-xl rounded-xl border px-4 py-3 ${
                    isSelf
                      ? 'border-teal-700/25 bg-teal-50/70 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-900'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-slate-900">
                      {msg.senderName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {msg.senderRole === 'creator' ? 'Creator' : 'Sibling'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <time className="font-mono tabular-nums">
                      {new Date(msg.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </time>
                  </div>

                  {msg.text && (
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-800">
                      {msg.text}
                    </p>
                  )}

                  {msg.imageUrl?.endsWith('.pdf') && (
                    <a
                      href={msg.imageUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2.5 block text-xs underline"
                    >
                      Open PDF receipt
                    </a>
                  )}

                  {msg.imageUrl && !msg.imageUrl.endsWith('.pdf') && (
                    <div className="mt-2.5">
                      <button
                        type="button"
                        onClick={() => setPreviewImageUrl(msg.imageUrl!)}
                        className="group overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-left"
                      >
                        <img
                          src={msg.imageUrl}
                          alt={`Payment screenshot from ${msg.senderName}`}
                          referrerPolicy="no-referrer"
                          className="max-h-56 w-auto object-contain transition-transform duration-150 group-hover:scale-[1.01]"
                        />
                        <span className="block border-t border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600">
                          Click to enlarge receipt
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Composer */}
      {portfolio.retired ? (
        <div className="border-t border-slate-200 bg-slate-50 px-5 py-4 text-xs text-slate-600 lg:px-8">
          This portfolio is retired and archived as read-only. New messages, payment proofs, and reminders are paused.
        </div>
      ) : (
        <div className="border-t border-slate-200 bg-white px-5 py-4 lg:px-8">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500">Quick fill:</span>
            <button
              type="button"
              onClick={() => setText('Magkano pa balance ko sa lahat ng bills dito?')}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              Ask remaining balance
            </button>
            <button
              type="button"
              onClick={() =>
                setText(
                  `Sent ${formatCurrency(
                    ledger.siblings.find((s) => s.siblingId === actingSibling.id)
                      ?.remainingAfterApproved || 1500,
                    portfolio.currency
                  )} for ${primaryBill?.title ?? 'bill'} via GCash! Ref #GC-${Math.floor(
                    100000 + Math.random() * 899999
                  )}`
                )
              }
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              GCash confirmation
            </button>
            <button
              type="button"
              onClick={() =>
                setText(
                  `Handed ${formatCurrency(1200, portfolio.currency)} cash to Ate Mara for ${
                    primaryBill?.title ?? 'this bill'
                  }`
                )
              }
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              Cash handoff note
            </button>
            <button
              type="button"
              onClick={() => setText('Sige noted! Salamat!')}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              Casual chatter
            </button>
          </div>

          {localError && (
            <p role="alert" className="mb-2 text-xs font-medium text-red-700">
              {localError}
            </p>
          )}

          {imageBase64 && (
            <div className="mb-3 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="flex items-center gap-3">
                {!imageBase64.startsWith('data:application/pdf') && (
                  <img
                    src={imageBase64}
                    alt="Selected receipt preview"
                    className="h-10 w-10 rounded border border-slate-200 object-cover"
                  />
                )}
                <span className="text-xs font-medium text-slate-700">
                  {imageName || 'Receipt screenshot attached'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setImageBase64(null);
                  setImageName('');
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
                className="text-xs font-medium text-red-700 hover:underline"
              >
                Remove
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex items-end gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf"
              onChange={handleFileChange}
              className="hidden"
              id="proof-screenshot-input"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach receipt screenshot"
              className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Attach Proof
            </button>

            <div className="flex-1">
              <label htmlFor="chat-message-input" className="sr-only">
                Message as {actingSibling.nickname}
              </label>
              <input
                id="chat-message-input"
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                disabled={sending}
                placeholder={`Message as ${actingSibling.nickname} — drop payment proof, cash note, or ask your balance...`}
                className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={sending}
              className="h-10 rounded-lg bg-teal-700 px-5 text-sm font-medium text-white transition-colors hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {sending ? 'Verifying...' : 'Send'}
            </button>
          </form>
        </div>
      )}

      {/* Receipt Image Preview Modal */}
      {previewImageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Receipt image preview"
          onClick={() => setPreviewImageUrl(null)}
        >
          <div
            className="max-h-[90vh] max-w-2xl overflow-auto rounded-xl bg-white p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">
                Payment Proof Preview
              </span>
              <button
                type="button"
                onClick={() => setPreviewImageUrl(null)}
                className="rounded-lg px-3 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                Close
              </button>
            </div>
            <img
              src={previewImageUrl}
              alt="Enlarged payment proof"
              referrerPolicy="no-referrer"
              className="max-h-[75vh] w-auto rounded-lg object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useState } from 'react';
import type { KnowledgeDoc, Portfolio, SiblingMember } from '../../shared/types';
import { fetchRecentGmailReceipts } from '../lib/api';

interface DocumentsPanelProps {
  portfolio: Portfolio;
  documents: KnowledgeDoc[];
  actingSibling: SiblingMember;
  workspaceConnected: boolean;
  onAddDocument: (payload: {
    title: string;
    docType: KnowledgeDoc['docType'];
    billId?: string;
    content: string;
    fileName?: string;
  }) => Promise<void>;
}

const DOC_TYPE_LABELS: Record<KnowledgeDoc['docType'], string> = {
  utility_bill: 'Utility Bill / Statement',
  receipt: 'Grocery / Expense Receipt',
  forwarded_email: 'Forwarded Receipt Email',
  split_sheet: 'Split Sheet / Notes',
};

export const DocumentsPanel: React.FC<DocumentsPanelProps> = ({
  portfolio,
  documents,
  actingSibling,
  workspaceConnected,
  onAddDocument,
}) => {
  const [title, setTitle] = useState('');
  const [docType, setDocType] = useState<KnowledgeDoc['docType']>('utility_bill');
  const [billId, setBillId] = useState('');
  const [content, setContent] = useState('');
  const [fileName, setFileName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [gmailReceipts, setGmailReceipts] = useState<
    Array<{ id: string; subject: string; from: string; date: string; snippet: string }>
  >([]);
  const [loadingGmail, setLoadingGmail] = useState(false);

  const isRetired = Boolean(portfolio.retired);
  const portfolioDocs = documents.filter((d) => d.portfolioId === portfolio.id);
  const billMap = new Map(portfolio.bills.map((b) => [b.id, b.title]));

  const handleTextFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^.]+$/, ''));
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setContent(reader.result.slice(0, 12000));
      }
    };
    reader.readAsText(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (!title.trim() || !content.trim()) {
      setError('Please enter a document title and bill/receipt details.');
      return;
    }
    setSaving(true);
    try {
      await onAddDocument({
        title: title.trim(),
        docType,
        billId: billId || undefined,
        content: content.trim(),
        fileName: fileName || undefined,
      });
      setTitle('');
      setContent('');
      setFileName('');
      setSuccess('Document indexed into portfolio knowledge base for AI Q&A.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save document.');
    } finally {
      setSaving(false);
    }
  };

  const handleScanGmail = async () => {
    setError(null);
    setLoadingGmail(true);
    try {
      const res = await fetchRecentGmailReceipts();
      setGmailReceipts(res.items);
      if (res.items.length === 0) {
        setSuccess('No recent utility or payment emails found in the last 30 days.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan Gmail.');
    } finally {
      setLoadingGmail(false);
    }
  };

  const handleImportGmailItem = async (item: {
    subject: string;
    from: string;
    date: string;
    snippet: string;
  }) => {
    setSaving(true);
    setError(null);
    try {
      await onAddDocument({
        title: item.subject,
        docType: 'forwarded_email',
        billId: billId || undefined,
        content: `From: ${item.from}\nDate: ${item.date}\nSummary: ${item.snippet}`,
      });
      setSuccess(`Imported "${item.subject}" into ${portfolio.title}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-5 py-6 lg:px-8">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="font-display text-xl font-bold text-slate-900">
          Bills &amp; Knowledge Base — {portfolio.title}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Upload utility statements, grocery tallies, or forwarded payment receipts. The Verification &amp; Help Agent reads these strictly for this portfolio.
        </p>
      </div>

      {isRetired && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700"
        >
          This portfolio is retired and archived as read-only. Uploading new statements or importing receipts is disabled.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800"
        >
          {error}
        </div>
      )}
      {success && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-green-200 bg-green-50 px-4 py-2.5 text-sm text-green-800"
        >
          {success}
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Upload / Forward Form */}
        <section className="lg:col-span-5">
          <form
            onSubmit={handleSubmit}
            className="rounded-xl border border-slate-200 bg-white p-5"
          >
            <h2 className="text-base font-semibold text-slate-900">
              Add Bill Statement or Receipt
            </h2>

            <div className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="doc-title-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  Document Title
                </label>
                <input
                  id="doc-title-input"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Meralco Statement Nov 2026"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  required
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="doc-type-select"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Document Type
                  </label>
                  <select
                    id="doc-type-select"
                    value={docType}
                    onChange={(e) =>
                      setDocType(e.target.value as KnowledgeDoc['docType'])
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="utility_bill">Utility Bill / Statement</option>
                    <option value="receipt">Grocery / Expense Receipt</option>
                    <option value="forwarded_email">Forwarded Receipt Email</option>
                    <option value="split_sheet">Split Sheet / Notes</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="doc-bill-select"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Tag Bill (Optional)
                  </label>
                  <select
                    id="doc-bill-select"
                    value={billId}
                    onChange={(e) => setBillId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Portfolio-wide</option>
                    {portfolio.bills.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="doc-file-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  Import Text / CSV / EML File (Optional)
                </label>
                <input
                  id="doc-file-input"
                  type="file"
                  accept=".txt,.csv,.md,.eml,.json"
                  onChange={handleTextFileUpload}
                  className="mt-1 block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-200 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="doc-content-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  Statement / Receipt Details
                </label>
                <textarea
                  id="doc-content-input"
                  rows={5}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Paste account number, amount due, billing breakdown, or forwarded receipt text..."
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={saving || isRetired}
                className="w-full rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
              >
                {isRetired
                  ? 'Archived Read-Only'
                  : saving
                  ? 'Saving...'
                  : `Save to ${portfolio.title} (as ${actingSibling.nickname})`}
              </button>
            </div>
          </form>

          {workspaceConnected && (
            <div className="mt-5 rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  Import from Connected Gmail
                </h3>
                <button
                  type="button"
                  onClick={() => void handleScanGmail()}
                  disabled={loadingGmail || isRetired}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400 whitespace-nowrap shrink-0"
                >
                  {loadingGmail ? 'Scanning...' : 'Scan Recent Bills'}
                </button>
              </div>
              {gmailReceipts.length > 0 && (
                <ul className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                  {gmailReceipts.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-start justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-900">
                          {item.subject}
                        </div>
                        <div className="truncate text-slate-500">{item.from}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleImportGmailItem(item)}
                        className="font-medium text-teal-800 hover:underline whitespace-nowrap shrink-0"
                      >
                        Import
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        {/* Indexed Documents List */}
        <section className="lg:col-span-7">
          <h2 className="text-base font-semibold text-slate-900">
            Indexed Household Files ({portfolioDocs.length})
          </h2>

          {portfolioDocs.length === 0 ? (
            <div className="mt-3 rounded-xl border border-slate-200 bg-white p-8 text-center">
              <p className="text-sm font-medium text-slate-900">
                No documents uploaded for this portfolio yet
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Add a utility statement or receipt on the left so siblings can ask detailed questions in chat.
              </p>
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              {portfolioDocs.map((doc) => {
                const billName = doc.billId ? billMap.get(doc.billId) : null;
                return (
                  <article
                    key={doc.id}
                    className="rounded-xl border border-slate-200 bg-white p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">
                        {doc.title}
                      </h3>
                      <span className="font-mono text-xs text-slate-500 tabular-nums">
                        {new Date(doc.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>{DOC_TYPE_LABELS[doc.docType]}</span>
                      {billName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-teal-800">{billName}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>Uploaded by {doc.uploadedBy}</span>
                    </div>
                    <p className="mt-3 whitespace-pre-wrap rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
                      {doc.content}
                    </p>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

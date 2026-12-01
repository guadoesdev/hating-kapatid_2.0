import type {
  AppDatabase,
  Bill,
  ChatMessage,
  ExpenseCategory,
  KnowledgeDoc,
  MessageIntent,
  Portfolio,
  PortfolioFrequency,
  ReferralInvite,
  RegisteredAccount,
  SiblingMember,
  SplitMode,
  Submission,
} from '../../shared/types';
import { getWorkspaceAccessToken } from './workspaceAuth';

function buildHeaders(includeJson = true): HeadersInit {
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  const token = getWorkspaceAccessToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export async function fetchWorkspaceState(): Promise<AppDatabase> {
  const res = await fetch('/api/state');
  return parseJsonOrThrow<AppDatabase>(res);
}

export async function createPortfolio(payload: {
  title: string;
  billingCycle: string;
  currency: string;
  frequency?: PortfolioFrequency;
  nextCycleAt?: string;
  members: SiblingMember[];
}): Promise<{ portfolio: Portfolio; db: AppDatabase }> {
  const res = await fetch('/api/portfolios', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<{ portfolio: Portfolio; db: AppDatabase }>(res);
}

export async function generateNextPortfolioCycle(
  portfolioId: string,
  actingSiblingId: string
): Promise<{
  portfolio: Portfolio;
  previousPortfolio: Portfolio;
  autoRetiredPrevious: boolean;
  db: AppDatabase;
}> {
  const res = await fetch(
    `/api/portfolios/${encodeURIComponent(portfolioId)}/next-cycle`,
    {
      method: 'POST',
      headers: buildHeaders(),
      body: JSON.stringify({ actingSiblingId }),
    }
  );
  return parseJsonOrThrow(res);
}

export async function createBillInPortfolio(
  portfolioId: string,
  payload: {
    actingSiblingId: string;
    title: string;
    category: ExpenseCategory;
    dueDate: string;
    splitMode: SplitMode;
    totalExpectedAmount: number;
    customShares?: Record<string, number>;
    paymentInstructions: string;
    dailyRemindersEnabled: boolean;
  }
): Promise<{ bill: Bill; portfolio: Portfolio; db: AppDatabase }> {
  const res = await fetch(
    `/api/portfolios/${encodeURIComponent(portfolioId)}/bills`,
    {
      method: 'POST',
      headers: buildHeaders(),
      body: JSON.stringify(payload),
    }
  );
  return parseJsonOrThrow<{ bill: Bill; portfolio: Portfolio; db: AppDatabase }>(res);
}

export async function updatePortfolioSettings(
  portfolioId: string,
  payload: {
    actingSiblingId: string;
    title?: string;
    billingCycle?: string;
    currency?: string;
    frequency?: PortfolioFrequency;
    nextCycleAt?: string;
    members?: SiblingMember[];
    dailyRemindersEnabled?: boolean;
    retired?: boolean;
    addMember?: {
      name: string;
      nickname?: string;
      email?: string;
      customShareAmount?: number;
    };
  }
): Promise<{ portfolio: Portfolio; db: AppDatabase }> {
  const res = await fetch(`/api/portfolios/${encodeURIComponent(portfolioId)}`, {
    method: 'PATCH',
    headers: buildHeaders(),
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<{ portfolio: Portfolio; db: AppDatabase }>(res);
}

export async function updateBillSettings(
  billId: string,
  payload: {
    actingSiblingId: string;
    dailyRemindersEnabled?: boolean;
    paymentInstructions?: string;
    dueDate?: string;
  }
): Promise<{ bill: Bill; portfolio: Portfolio; db: AppDatabase }> {
  const res = await fetch(`/api/bills/${encodeURIComponent(billId)}`, {
    method: 'PATCH',
    headers: buildHeaders(),
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<{ bill: Bill; portfolio: Portfolio; db: AppDatabase }>(res);
}

export async function sendPortfolioMessage(
  portfolioId: string,
  payload: {
    senderId: string;
    text: string;
    imageBase64?: string;
  }
): Promise<{
  intent: MessageIntent;
  userMessage: ChatMessage;
  submission: Submission | null;
  agentReply: ChatMessage | null;
  db: AppDatabase;
}> {
  const res = await fetch(
    `/api/portfolios/${encodeURIComponent(portfolioId)}/messages`,
    {
      method: 'POST',
      headers: buildHeaders(),
      body: JSON.stringify(payload),
    }
  );
  return parseJsonOrThrow(res);
}

export async function reviewSubmission(
  submissionId: string,
  payload: {
    actingSiblingId: string;
    action: 'approve' | 'edit_approve' | 'reject';
    approvedAmount?: number;
    referenceNumber?: string;
    billId?: string;
    rejectionReason?: string;
  }
): Promise<{ submission: Submission; db: AppDatabase }> {
  const res = await fetch(
    `/api/submissions/${encodeURIComponent(submissionId)}/review`,
    {
      method: 'POST',
      headers: buildHeaders(),
      body: JSON.stringify(payload),
    }
  );
  return parseJsonOrThrow(res);
}

export async function addKnowledgeDocument(
  portfolioId: string,
  payload: {
    title: string;
    docType: KnowledgeDoc['docType'];
    billId?: string;
    content: string;
    fileName?: string;
    uploadedBy?: string;
  }
): Promise<{ doc: KnowledgeDoc; db: AppDatabase }> {
  const res = await fetch(
    `/api/portfolios/${encodeURIComponent(portfolioId)}/documents`,
    {
      method: 'POST',
      headers: buildHeaders(),
      body: JSON.stringify(payload),
    }
  );
  return parseJsonOrThrow(res);
}

export async function triggerManualNudge(
  portfolioId: string,
  payload: { actingSiblingId: string; sendEmails: boolean }
): Promise<{ nudgesSent: number; emailsSent: number; db: AppDatabase }> {
  const res = await fetch(
    `/api/portfolios/${encodeURIComponent(portfolioId)}/nudge`,
    {
      method: 'POST',
      headers: buildHeaders(),
      body: JSON.stringify(payload),
    }
  );
  return parseJsonOrThrow(res);
}

export async function triggerDailyCron(sendEmails = false): Promise<{
  summary: {
    portfoliosChecked: number;
    nudgesSent: number;
    emailsSent: number;
    skippedDueToCooldownOrPending: number;
    cyclesGenerated: number;
  };
  db: AppDatabase;
}> {
  const res = await fetch('/api/cron/daily-reminders', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify({ sendEmails }),
  });
  return parseJsonOrThrow(res);
}

export async function syncBillToGoogleCalendar(billId: string): Promise<{
  ok: boolean;
  htmlLink?: string;
  bill: Bill;
  portfolio: Portfolio;
  db: AppDatabase;
}> {
  const res = await fetch(
    `/api/bills/${encodeURIComponent(billId)}/calendar-sync`,
    {
      method: 'POST',
      headers: buildHeaders(),
    }
  );
  return parseJsonOrThrow(res);
}

export async function fetchRecentGmailReceipts(): Promise<{
  items: Array<{
    id: string;
    subject: string;
    from: string;
    date: string;
    snippet: string;
  }>;
}> {
  const res = await fetch('/api/gmail/recent-receipts', {
    headers: buildHeaders(false),
  });
  return parseJsonOrThrow(res);
}

export async function sendReferralInvite(payload: {
  actingSiblingId: string;
  portfolioId: string;
  email: string;
  recipientName?: string;
  sendEmail?: boolean;
}): Promise<{
  invite: ReferralInvite;
  invitePath: string;
  inviteUrl: string;
  emailSentViaGmail: boolean;
  gmailError?: string;
  db: AppDatabase;
}> {
  const res = await fetch('/api/invites', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function lookupReferralInvite(code: string): Promise<{
  invite: ReferralInvite & { portfolioTitle: string };
}> {
  const res = await fetch(`/api/invites/${encodeURIComponent(code)}`);
  return parseJsonOrThrow(res);
}

export async function registerWithReferralCode(payload: {
  code: string;
  email: string;
  name: string;
  nickname?: string;
}): Promise<{
  account: RegisteredAccount;
  invite: ReferralInvite;
  db: AppDatabase;
}> {
  const res = await fetch('/api/register', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export type ExpenseCategory =
  | 'electricity'
  | 'water'
  | 'internet'
  | 'mortgage'
  | 'groceries'
  | 'other';

export type SplitMode = 'fixed' | 'custom' | 'open';

export type PortfolioFrequency = 'one-time' | 'weekly' | 'monthly' | 'yearly';

export type SubmissionStatus =
  | 'PENDING_APPROVAL'
  | 'FLAGGED'
  | 'APPROVED'
  | 'REJECTED';

export type MessageIntent = 'payment_proof' | 'question' | 'chatter';

export interface SiblingMember {
  id: string;
  name: string;
  nickname: string;
  email: string;
  role: 'creator' | 'member';
}

export interface Bill {
  id: string;
  portfolioId: string;
  title: string;
  category: ExpenseCategory;
  dueDate: string; // YYYY-MM-DD
  splitMode: SplitMode;
  totalExpectedAmount: number;
  customShares?: Record<string, number>;
  paymentInstructions: string;
  dailyRemindersEnabled: boolean;
  calendarSyncedAt?: string;
  createdAt: string;
}

export interface Portfolio {
  id: string;
  title: string;
  billingCycle: string;
  currency: string;
  frequency?: PortfolioFrequency;
  nextCycleAt?: string; // YYYY-MM-DD
  nextCycleGeneratedAt?: string;
  parentPortfolioId?: string;
  creatorId: string;
  members: SiblingMember[];
  bills: Bill[];
  retired?: boolean;
  retiredAt?: string;
  createdAt: string;
}

export interface ExtractedProof {
  amount: number | null;
  currency: string | null;
  payerName: string | null;
  paidAt: string | null;
  referenceNumber: string | null;
  paymentChannel: string | null;
  matchedBillId?: string | null;
  confidenceScore: number; // 0 to 1
  clarityNotes: string;
}

export interface EmailCrossCheckResult {
  emailConnected: boolean;
  checked: boolean;
  matched: boolean;
  checkedAt: string;
  matchedSubject?: string;
  matchedSender?: string;
  matchedDate?: string;
  matchedAmount?: number | null;
  matchedReference?: string | null;
  summaryNote: string;
}

export interface Submission {
  id: string;
  portfolioId: string;
  billId?: string;
  billTitle?: string;
  siblingId: string;
  siblingName: string;
  messageId: string;
  status: SubmissionStatus;
  proofImageUrl?: string;
  proofText: string;
  extracted: ExtractedProof;
  emailCheck: EmailCrossCheckResult;
  flagReasons: string[];
  approvedAmount?: number;
  rejectionReason?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  portfolioId: string;
  senderId: string;
  senderName: string;
  senderRole: 'creator' | 'member' | 'agent' | 'system';
  text: string;
  imageUrl?: string;
  intent?: MessageIntent;
  submissionId?: string;
  billId?: string;
  cardType?: 'verification' | 'qa_reply' | 'nudge';
  createdAt: string;
}

export interface KnowledgeDoc {
  id: string;
  portfolioId: string;
  billId?: string;
  title: string;
  docType: 'utility_bill' | 'receipt' | 'forwarded_email' | 'split_sheet';
  content: string;
  fileName?: string;
  uploadedBy: string;
  createdAt: string;
}

export interface AgentActionLog {
  id: string;
  portfolioId: string;
  billId?: string;
  siblingId: string;
  siblingName: string;
  actionType: 'nudge';
  source: 'manual' | 'daily_cron';
  channel: 'chat' | 'chat+email';
  note: string;
  createdAt: string;
}

export interface SiblingBalanceSummary {
  siblingId: string;
  name: string;
  nickname: string;
  email: string;
  role: 'creator' | 'member';
  expectedShare: number;
  approvedPaid: number;
  pendingApproval: number;
  remainingAfterApproved: number;
  remainingIncludingPending: number;
  isSettled: boolean;
  hasCoveringPending: boolean;
  lastNudgeAt: string | null;
  nudgeOnCooldown: boolean;
}

export interface BillSummary {
  billId: string;
  title: string;
  category: ExpenseCategory;
  dueDate: string;
  splitMode: SplitMode;
  totalExpected: number;
  totalApproved: number;
  totalPending: number;
  totalRemaining: number;
}

export interface PortfolioLedgerSummary {
  totalExpected: number;
  totalApproved: number;
  totalPending: number;
  totalRemaining: number;
  billSummaries: BillSummary[];
  siblings: SiblingBalanceSummary[];
  eligibleUnpaidSiblings: SiblingBalanceSummary[];
}

export interface RegisteredAccount {
  id: string;
  email: string; // normalized lowercase
  name: string;
  nickname: string;
  referralCodeUsed: string;
  registeredAt: string;
}

export type ReferralInviteStatus = 'pending' | 'accepted';

export interface ReferralInvite {
  id: string;
  code: string;
  email: string; // normalized lowercase
  recipientName: string;
  portfolioId: string;
  invitedBySiblingId: string;
  invitedByName: string;
  status: ReferralInviteStatus;
  emailSentViaGmail: boolean;
  createdAt: string;
  acceptedAt?: string;
}

export interface AppDatabase {
  portfolios: Portfolio[];
  messages: ChatMessage[];
  submissions: Submission[];
  knowledgeDocs: KnowledgeDoc[];
  actionLogs: AgentActionLog[];
  registeredAccounts: RegisteredAccount[];
  referralInvites: ReferralInvite[];
  lastCronRunAt: string | null;
}

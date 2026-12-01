import type {
  AgentActionLog,
  Bill,
  BillSummary,
  ChatMessage,
  EmailCrossCheckResult,
  ExtractedProof,
  Portfolio,
  PortfolioFrequency,
  PortfolioLedgerSummary,
  ReferralInvite,
  RegisteredAccount,
  SiblingBalanceSummary,
  SiblingMember,
  Submission,
} from './types';

export const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
export const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;

export function toCents(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

export function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

export function formatCurrency(amount: number, currency = 'PHP'): string {
  const safeCurrency = currency || 'PHP';
  try {
    return new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: safeCurrency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${safeCurrency} ${amount.toFixed(2)}`;
  }
}

export function getBillSiblingExpectedShare(
  bill: Bill,
  member: SiblingMember,
  members: SiblingMember[]
): number {
  const count = Math.max(members.length, 1);
  if (bill.splitMode === 'custom') {
    return Math.max(0, bill.customShares?.[member.id] ?? 0);
  }
  if (bill.splitMode === 'fixed') {
    const totalCents = toCents(Math.max(0, bill.totalExpectedAmount));
    const baseCents = Math.floor(totalCents / count);
    const remainder = totalCents % count;
    const index = members.findIndex((m) => m.id === member.id);
    const shareCents = baseCents + (index >= 0 && index < remainder ? 1 : 0);
    return fromCents(shareCents);
  }
  if (bill.totalExpectedAmount > 0) {
    return fromCents(Math.round(toCents(bill.totalExpectedAmount) / count));
  }
  return 0;
}

export function getBillExpectedTotal(bill: Bill, members: SiblingMember[]): number {
  if (bill.splitMode === 'custom') {
    const sumCents = members.reduce(
      (sum, m) => sum + toCents(Math.max(0, bill.customShares?.[m.id] ?? 0)),
      0
    );
    return fromCents(sumCents);
  }
  return Math.max(0, bill.totalExpectedAmount);
}

export function isNudgeOnCooldown(
  portfolioId: string,
  siblingId: string,
  actionLogs: AgentActionLog[],
  nowMs: number = Date.now()
): { onCooldown: boolean; lastNudgeAt: string | null } {
  const matching = actionLogs
    .filter(
      (log) =>
        log.actionType === 'nudge' &&
        log.portfolioId === portfolioId &&
        log.siblingId === siblingId
    )
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  if (matching.length === 0) {
    return { onCooldown: false, lastNudgeAt: null };
  }

  const latest = matching[0];
  const latestMs = Date.parse(latest.createdAt);
  const onCooldown =
    Number.isFinite(latestMs) && nowMs - latestMs < TWENTY_FOUR_HOURS_MS;
  return { onCooldown, lastNudgeAt: latest.createdAt };
}

export function calculatePortfolioLedger(
  portfolio: Portfolio,
  submissions: Submission[],
  actionLogs: AgentActionLog[],
  nowMs: number = Date.now(),
  filterBillId?: string
): PortfolioLedgerSummary {
  const targetBills = filterBillId
    ? portfolio.bills.filter((b) => b.id === filterBillId)
    : portfolio.bills;

  const allPortfolioSubs = submissions.filter(
    (s) => s.portfolioId === portfolio.id
  );
  const portfolioSubs = filterBillId
    ? allPortfolioSubs.filter((s) => s.billId === filterBillId)
    : allPortfolioSubs;

  const billSummaries: BillSummary[] = portfolio.bills.map((bill) => {
    const billSubs = allPortfolioSubs.filter((s) => s.billId === bill.id);
    const expectedCents = toCents(getBillExpectedTotal(bill, portfolio.members));
    const approvedCents = billSubs
      .filter((s) => s.status === 'APPROVED')
      .reduce(
        (sum, s) => sum + toCents(s.approvedAmount ?? s.extracted.amount ?? 0),
        0
      );
    const pendingCents = billSubs
      .filter((s) => s.status === 'PENDING_APPROVAL' || s.status === 'FLAGGED')
      .reduce((sum, s) => sum + toCents(s.extracted.amount ?? 0), 0);
    return {
      billId: bill.id,
      title: bill.title,
      category: bill.category,
      dueDate: bill.dueDate,
      splitMode: bill.splitMode,
      totalExpected: fromCents(expectedCents),
      totalApproved: fromCents(approvedCents),
      totalPending: fromCents(pendingCents),
      totalRemaining: fromCents(Math.max(0, expectedCents - approvedCents)),
    };
  });

  const siblings: SiblingBalanceSummary[] = portfolio.members.map((member) => {
    const expectedCents = targetBills.reduce(
      (sum, bill) =>
        sum + toCents(getBillSiblingExpectedShare(bill, member, portfolio.members)),
      0
    );
    const expectedShare = fromCents(expectedCents);

    const memberSubs = portfolioSubs.filter((s) => s.siblingId === member.id);

    const approvedCents = memberSubs
      .filter((s) => s.status === 'APPROVED')
      .reduce(
        (sum, s) => sum + toCents(s.approvedAmount ?? s.extracted.amount ?? 0),
        0
      );

    const pendingCents = memberSubs
      .filter((s) => s.status === 'PENDING_APPROVAL' || s.status === 'FLAGGED')
      .reduce((sum, s) => sum + toCents(s.extracted.amount ?? 0), 0);

    const remainingAfterApprovedCents = Math.max(0, expectedCents - approvedCents);
    const remainingIncludingPendingCents = Math.max(
      0,
      expectedCents - approvedCents - pendingCents
    );

    const hasCoveringPending =
      expectedCents > 0
        ? approvedCents + pendingCents >= expectedCents && approvedCents < expectedCents
        : pendingCents > 0;

    const isSettled =
      expectedCents > 0 ? approvedCents >= expectedCents : approvedCents > 0;

    const { onCooldown, lastNudgeAt } = isNudgeOnCooldown(
      portfolio.id,
      member.id,
      actionLogs,
      nowMs
    );

    return {
      siblingId: member.id,
      name: member.name,
      nickname: member.nickname,
      email: member.email,
      role: member.role,
      expectedShare,
      approvedPaid: fromCents(approvedCents),
      pendingApproval: fromCents(pendingCents),
      remainingAfterApproved: fromCents(remainingAfterApprovedCents),
      remainingIncludingPending: fromCents(remainingIncludingPendingCents),
      isSettled,
      hasCoveringPending,
      lastNudgeAt,
      nudgeOnCooldown: onCooldown,
    };
  });

  const totalExpectedCents = targetBills.reduce(
    (sum, bill) => sum + toCents(getBillExpectedTotal(bill, portfolio.members)),
    0
  );

  const totalApprovedCents = portfolioSubs
    .filter((s) => s.status === 'APPROVED')
    .reduce(
      (sum, s) => sum + toCents(s.approvedAmount ?? s.extracted.amount ?? 0),
      0
    );

  const totalPendingCents = portfolioSubs
    .filter((s) => s.status === 'PENDING_APPROVAL' || s.status === 'FLAGGED')
    .reduce((sum, s) => sum + toCents(s.extracted.amount ?? 0), 0);

  const totalRemainingCents = Math.max(0, totalExpectedCents - totalApprovedCents);

  const eligibleUnpaidSiblings = siblings.filter((s) => {
    const expectedCents = toCents(s.expectedShare);
    if (expectedCents <= 0) return false;
    const subs = portfolioSubs.filter((sub) => sub.siblingId === s.siblingId);
    const pendingApprovalCents = subs
      .filter((sub) => sub.status === 'PENDING_APPROVAL')
      .reduce((acc, sub) => acc + toCents(sub.extracted.amount ?? 0), 0);
    const approvedCents = toCents(s.approvedPaid);

    const coveredByPendingOrApproved =
      approvedCents + pendingApprovalCents >= expectedCents;

    return !coveredByPendingOrApproved && !s.nudgeOnCooldown;
  });

  return {
    totalExpected: fromCents(totalExpectedCents),
    totalApproved: fromCents(totalApprovedCents),
    totalPending: fromCents(totalPendingCents),
    totalRemaining: fromCents(totalRemainingCents),
    billSummaries,
    siblings,
    eligibleUnpaidSiblings,
  };
}

export function normalizeReferenceNumber(ref: string | null | undefined): string {
  if (!ref) return '';
  return ref.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function findDuplicateReferenceSubmission(
  referenceNumber: string | null | undefined,
  submissions: Submission[],
  portfolioId?: string,
  excludeSubmissionId?: string
): Submission | null {
  const normalized = normalizeReferenceNumber(referenceNumber);
  if (!normalized || normalized.length < 4) return null;

  return (
    submissions.find((s) => {
      if (excludeSubmissionId && s.id === excludeSubmissionId) return false;
      if (portfolioId && s.portfolioId !== portfolioId) return false;
      if (s.status === 'REJECTED') return false;
      return normalizeReferenceNumber(s.extracted.referenceNumber) === normalized;
    }) ?? null
  );
}

export function validateExtractedSubmission(params: {
  extracted: ExtractedProof;
  emailCheck: EmailCrossCheckResult;
  portfolio: Portfolio;
  bill?: Bill | null;
  sibling: SiblingMember;
  existingSubmissions: Submission[];
}): { status: 'PENDING_APPROVAL' | 'FLAGGED'; flagReasons: string[] } {
  const { extracted, emailCheck, portfolio, bill, sibling, existingSubmissions } =
    params;
  const flagReasons: string[] = [];

  if (!bill) {
    flagReasons.push(
      'Could not match this payment to a specific bill in the portfolio. Creator can assign the bill during review.'
    );
  }

  if (
    extracted.amount === null ||
    !Number.isFinite(extracted.amount) ||
    extracted.amount <= 0
  ) {
    flagReasons.push('Missing or unreadable payment amount.');
  }

  if (
    extracted.currency &&
    extracted.currency.toUpperCase() !== portfolio.currency.toUpperCase()
  ) {
    flagReasons.push(
      `Currency mismatch: proof shows ${extracted.currency.toUpperCase()} but portfolio uses ${portfolio.currency.toUpperCase()}.`
    );
  }

  const channelLower = (extracted.paymentChannel ?? '').toLowerCase();
  const isOfflineCashOrGrocery =
    channelLower.includes('cash') ||
    channelLower.includes('abot') ||
    channelLower.includes('grocer') ||
    channelLower.includes('hand');

  if (!extracted.referenceNumber && !isOfflineCashOrGrocery) {
    flagReasons.push('No reference number detected on digital payment proof.');
  }

  const dup = findDuplicateReferenceSubmission(
    extracted.referenceNumber,
    existingSubmissions,
    portfolio.id
  );
  if (dup) {
    flagReasons.push(
      `Duplicate reference ID (${extracted.referenceNumber}) already logged by ${dup.siblingName}.`
    );
  }

  const effectiveConfidence = emailCheck.matched
    ? Math.min(1, extracted.confidenceScore + 0.2)
    : extracted.confidenceScore;

  if (effectiveConfidence < 0.65) {
    flagReasons.push(
      extracted.clarityNotes ||
        'Low extraction confidence; please verify proof details manually.'
    );
  }

  if (
    bill &&
    extracted.amount !== null &&
    extracted.amount > 0 &&
    bill.splitMode !== 'open'
  ) {
    const expected = getBillSiblingExpectedShare(
      bill,
      sibling,
      portfolio.members
    );
    if (expected > 0 && extracted.amount > expected * 1.5) {
      flagReasons.push(
        `Submitted amount (${formatCurrency(extracted.amount, portfolio.currency)}) is significantly higher than ${sibling.nickname}'s expected share for ${bill.title} (${formatCurrency(expected, portfolio.currency)}).`
      );
    }
  }

  return {
    status: flagReasons.length > 0 ? 'FLAGGED' : 'PENDING_APPROVAL',
    flagReasons,
  };
}

export function isBillDueForDailyReminder(
  bill: Bill,
  nowMs: number = Date.now()
): boolean {
  if (!bill.dailyRemindersEnabled || !bill.dueDate) return false;
  const dueMs = Date.parse(`${bill.dueDate}T23:59:59`);
  if (!Number.isFinite(dueMs)) return false;
  return dueMs - nowMs <= FORTY_EIGHT_HOURS_MS;
}

export function isPortfolioDueForDailyReminder(
  portfolio: Portfolio,
  nowMs: number = Date.now()
): boolean {
  if (portfolio.retired) return false;
  return portfolio.bills.some((b) => isBillDueForDailyReminder(b, nowMs));
}

export function generateIcsEvent(bill: Bill, portfolio: Portfolio): string {
  const cleanDate = bill.dueDate.replace(/-/g, '');
  const uid = `${bill.id}@hatingkapatid.app`;
  const nowStamp =
    new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const expected = getBillExpectedTotal(bill, portfolio.members);
  const summary = `HatingKapatid Due: ${bill.title} (${formatCurrency(
    expected,
    portfolio.currency
  )})`;
  const description = `Portfolio: ${portfolio.title}\\nCategory: ${bill.category}\\nCycle: ${portfolio.billingCycle}\\nInstructions: ${bill.paymentInstructions.replace(/\n/g, '\\n')}`;

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//HatingKapatid//Household Bills//EN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${nowStamp}`,
    `DTSTART;VALUE=DATE:${cleanDate}`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${description}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

export type SubmissionFilterTab = 'all' | 'pending' | 'overdue' | 'paid';

export type BillDueStatus = 'paid' | 'upcoming' | 'overdue';

export function isBillOverdue(bill: Bill, nowMs: number = Date.now()): boolean {
  if (!bill.dueDate) return false;
  const dueMs = Date.parse(`${bill.dueDate}T23:59:59`);
  return Number.isFinite(dueMs) && dueMs < nowMs;
}

export function getBillDueStatus(
  bill: Bill,
  summary?: Pick<BillSummary, 'totalExpected' | 'totalApproved' | 'totalRemaining'>,
  nowMs: number = Date.now()
): BillDueStatus {
  const expectedCents = toCents(summary?.totalExpected ?? bill.totalExpectedAmount);
  const approvedCents = toCents(summary?.totalApproved ?? 0);
  const remainingCents = toCents(summary?.totalRemaining ?? bill.totalExpectedAmount);

  const isPaid =
    expectedCents > 0 ? remainingCents <= 0 : approvedCents > 0;

  if (isPaid) return 'paid';
  if (isBillOverdue(bill, nowMs)) return 'overdue';
  return 'upcoming';
}

export function isSubmissionOverdue(
  submission: Submission,
  bills: Bill[],
  nowMs: number = Date.now()
): boolean {
  if (submission.status === 'APPROVED') return false;
  if (!submission.billId) return false;
  const bill = bills.find((b) => b.id === submission.billId);
  if (!bill) return false;
  return isBillOverdue(bill, nowMs);
}

export function filterSubmissionsByTab(
  submissions: Submission[],
  bills: Bill[],
  tab: SubmissionFilterTab,
  nowMs: number = Date.now()
): Submission[] {
  return submissions.filter((sub) => {
    if (tab === 'pending') {
      return sub.status === 'PENDING_APPROVAL' || sub.status === 'FLAGGED';
    }
    if (tab === 'overdue') {
      return isSubmissionOverdue(sub, bills, nowMs);
    }
    if (tab === 'paid') {
      return sub.status === 'APPROVED';
    }
    return true;
  });
}

export function getPortfolioEarliestUpcomingDueDate(
  portfolio: Portfolio,
  nowMs: number = Date.now()
): string | null {
  const upcomingDates = portfolio.bills
    .map((b) => b.dueDate)
    .filter((dueDate) => {
      if (!dueDate) return false;
      const dueMs = Date.parse(`${dueDate}T23:59:59`);
      return Number.isFinite(dueMs) && dueMs >= nowMs;
    })
    .sort();
  return upcomingDates[0] ?? null;
}

export function getPortfolioEarliestDueDate(portfolio: Portfolio): string | null {
  const dates = portfolio.bills
    .map((b) => b.dueDate)
    .filter(Boolean)
    .sort();
  return dates[0] ?? null;
}

export function sortPortfoliosByNearingDeadline(
  portfolios: Portfolio[],
  nowMs: number = Date.now()
): Portfolio[] {
  return [...portfolios].sort((a, b) => {
    const aRetired = Boolean(a.retired);
    const bRetired = Boolean(b.retired);
    if (aRetired !== bRetired) return aRetired ? 1 : -1;

    const aUpcoming = getPortfolioEarliestUpcomingDueDate(a, nowMs);
    const bUpcoming = getPortfolioEarliestUpcomingDueDate(b, nowMs);
    if (aUpcoming && bUpcoming) {
      const cmp = aUpcoming.localeCompare(bUpcoming);
      if (cmp !== 0) return cmp;
    } else if (aUpcoming || bUpcoming) {
      return aUpcoming ? -1 : 1;
    }

    const aAny = getPortfolioEarliestDueDate(a);
    const bAny = getPortfolioEarliestDueDate(b);
    if (aAny && bAny) {
      const cmp = aAny.localeCompare(bAny);
      if (cmp !== 0) return cmp;
    } else if (aAny || bAny) {
      return aAny ? -1 : 1;
    }

    return a.title.localeCompare(b.title);
  });
}

export function getDefaultNearingDeadlinePortfolio(
  portfolios: Portfolio[],
  nowMs: number = Date.now()
): Portfolio | null {
  const active = portfolios.filter((p) => !p.retired);
  if (active.length === 0) return null;
  return sortPortfoliosByNearingDeadline(active, nowMs)[0] ?? null;
}

export const PORTFOLIO_FREQUENCY_LABELS: Record<PortfolioFrequency, string> = {
  'one-time': 'One-time',
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
};

export function formatPortfolioFrequency(frequency?: PortfolioFrequency): string {
  return PORTFOLIO_FREQUENCY_LABELS[frequency ?? 'one-time'] ?? 'One-time';
}

function formatUtcDate(date: Date): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function daysInUtcMonth(year: number, monthZeroBased: number): number {
  return new Date(Date.UTC(year, monthZeroBased + 1, 0)).getUTCDate();
}

export function advanceDateByFrequency(
  dateStr: string,
  frequency: PortfolioFrequency,
  fallbackNowMs: number = Date.now()
): string {
  const trimmed = (dateStr || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  let year: number;
  let month: number; // 0-based
  let day: number;

  if (match) {
    year = Number(match[1]);
    month = Number(match[2]) - 1;
    day = Number(match[3]);
  } else {
    const fallback = new Date(fallbackNowMs);
    year = fallback.getUTCFullYear();
    month = fallback.getUTCMonth();
    day = fallback.getUTCDate();
  }

  if (frequency === 'one-time') {
    return formatUtcDate(new Date(Date.UTC(year, month, day)));
  }

  if (frequency === 'weekly') {
    const next = new Date(Date.UTC(year, month, day + 7));
    return formatUtcDate(next);
  }

  if (frequency === 'monthly') {
    const targetMonthTotal = year * 12 + month + 1;
    const targetYear = Math.floor(targetMonthTotal / 12);
    const targetMonth = targetMonthTotal % 12;
    const clampedDay = Math.min(day, daysInUtcMonth(targetYear, targetMonth));
    return formatUtcDate(new Date(Date.UTC(targetYear, targetMonth, clampedDay)));
  }

  // yearly
  const targetYear = year + 1;
  const clampedDay = Math.min(day, daysInUtcMonth(targetYear, month));
  return formatUtcDate(new Date(Date.UTC(targetYear, month, clampedDay)));
}

export function getDefaultNextCycleDate(
  frequency: PortfolioFrequency,
  nowMs: number = Date.now()
): string {
  const todayStr = new Date(nowMs).toISOString().slice(0, 10);
  return advanceDateByFrequency(todayStr, frequency, nowMs);
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const MONTH_NAME_REGEX =
  /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\s+(\d{4})\b/i;

function findMonthIndex(monthToken: string): { index: number; isFull: boolean } {
  const lower = monthToken.toLowerCase();
  const fullIdx = FULL_MONTHS.findIndex((m) => m.toLowerCase() === lower);
  if (fullIdx >= 0) return { index: fullIdx, isFull: true };
  if (lower === 'sept') return { index: 8, isFull: false };
  const shortIdx = SHORT_MONTHS.findIndex((m) => m.toLowerCase() === lower);
  return { index: shortIdx, isFull: false };
}

export function advanceMonthYearText(text: string): string | null {
  const match = MONTH_NAME_REGEX.exec(text);
  if (!match) return null;
  const { index, isFull } = findMonthIndex(match[1]);
  if (index < 0) return null;
  const year = Number(match[2]);
  const nextTotal = year * 12 + index + 1;
  const nextYear = Math.floor(nextTotal / 12);
  const nextMonthIdx = nextTotal % 12;
  const nextMonthName = isFull
    ? FULL_MONTHS[nextMonthIdx]
    : SHORT_MONTHS[nextMonthIdx];
  return (
    text.slice(0, match.index) +
    `${nextMonthName} ${nextYear}` +
    text.slice(match.index + match[0].length)
  );
}

export function advanceBillingCycleLabel(
  label: string,
  frequency: PortfolioFrequency,
  targetDateStr?: string
): string {
  const trimmed = (label || '').trim();

  if (frequency === 'monthly') {
    const advancedMonth = advanceMonthYearText(trimmed);
    if (advancedMonth) return advancedMonth;
  }

  if (frequency === 'yearly') {
    const yearMatch = /\b(20\d{2})\b/.exec(trimmed);
    if (yearMatch) {
      const nextYear = String(Number(yearMatch[1]) + 1);
      return trimmed.replace(yearMatch[1], nextYear);
    }
  }

  if (frequency === 'weekly' && targetDateStr) {
    if (/^Week of \d{4}-\d{2}-\d{2}$/i.test(trimmed)) {
      return `Week of ${targetDateStr}`;
    }
    return `Week of ${targetDateStr}`;
  }

  const cycleMatch = /^(.*)\bCycle\s*#?(\d+)\s*$/i.exec(trimmed);
  if (cycleMatch) {
    const prefix = cycleMatch[1].trim();
    const nextNum = Number(cycleMatch[2]) + 1;
    return prefix ? `${prefix} Cycle ${nextNum}` : `Cycle ${nextNum}`;
  }

  return trimmed ? `${trimmed} Cycle 2` : 'Cycle 2';
}

export function buildNextCycleTitle(
  currentTitle: string,
  frequency: PortfolioFrequency,
  previousCycleLabel: string,
  nextCycleLabel: string
): string {
  const trimmed = currentTitle.trim();

  if (frequency === 'monthly') {
    const advancedMonth = advanceMonthYearText(trimmed);
    if (advancedMonth) return advancedMonth;
  }

  if (frequency === 'yearly') {
    const yearMatch = /\b(20\d{2})\b/.exec(trimmed);
    if (yearMatch) {
      return trimmed.replace(yearMatch[1], String(Number(yearMatch[1]) + 1));
    }
  }

  const cycleParenMatch = /^(.*?)\s*\(Cycle\s*(\d+)\)\s*$/i.exec(trimmed);
  if (cycleParenMatch) {
    const base = cycleParenMatch[1].trim();
    const nextNum = Number(cycleParenMatch[2]) + 1;
    return `${base} (Cycle ${nextNum})`;
  }

  const prevEscaped = previousCycleLabel.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (prevEscaped) {
    const trailingLabelRegex = new RegExp(`\\s*\\(${prevEscaped}\\)\\s*$`, 'i');
    if (trailingLabelRegex.test(trimmed)) {
      return trimmed.replace(trailingLabelRegex, ` (${nextCycleLabel})`);
    }
  }

  if (frequency === 'weekly') {
    return `${trimmed} (${nextCycleLabel})`;
  }

  return `${trimmed} (Cycle 2)`;
}

export function isPortfolioDueForNextCycle(
  portfolio: Portfolio,
  nowMs: number = Date.now()
): boolean {
  if (portfolio.retired) return false;
  if (!portfolio.frequency || portfolio.frequency === 'one-time') return false;
  if (portfolio.nextCycleGeneratedAt) return false;
  if (!portfolio.nextCycleAt || !/^\d{4}-\d{2}-\d{2}$/.test(portfolio.nextCycleAt)) {
    return false;
  }
  const todayStr = new Date(nowMs).toISOString().slice(0, 10);
  return portfolio.nextCycleAt <= todayStr;
}

export function shouldAutoRetirePreviousCycle(
  portfolio: Portfolio,
  submissions: Submission[],
  actionLogs: AgentActionLog[],
  nowMs: number = Date.now()
): boolean {
  if (portfolio.retired) return false;
  if (portfolio.bills.length === 0) return false;
  const ledger = calculatePortfolioLedger(portfolio, submissions, actionLogs, nowMs);
  return toCents(ledger.totalRemaining) <= 0;
}

export function createNextCyclePortfolio(params: {
  portfolio: Portfolio;
  submissions: Submission[];
  actionLogs: AgentActionLog[];
  nowMs?: number;
  idSuffix?: string;
}): {
  nextPortfolio: Portfolio;
  autoRetirePrevious: boolean;
  welcomeMessage: ChatMessage;
} {
  const {
    portfolio,
    submissions,
    actionLogs,
    nowMs = Date.now(),
    idSuffix = Math.random().toString(36).slice(2, 6),
  } = params;

  const frequency: PortfolioFrequency =
    portfolio.frequency && portfolio.frequency !== 'one-time'
      ? portfolio.frequency
      : 'monthly';
  const nowIso = new Date(nowMs).toISOString();
  const todayStr = nowIso.slice(0, 10);

  const nextPortfolioId = `port-${nowMs}-${idSuffix}`;
  const scheduleBase =
    portfolio.nextCycleAt && portfolio.nextCycleAt >= todayStr
      ? portfolio.nextCycleAt
      : todayStr;
  const followingCycleAt = advanceDateByFrequency(scheduleBase, frequency, nowMs);

  const nextCycleLabel = advanceBillingCycleLabel(
    portfolio.billingCycle,
    frequency,
    scheduleBase
  );
  const nextTitle = buildNextCycleTitle(
    portfolio.title,
    frequency,
    portfolio.billingCycle,
    nextCycleLabel
  );

  const clonedMembers: SiblingMember[] = portfolio.members.map((m) => ({ ...m }));

  const clonedBills: Bill[] = portfolio.bills.map((bill, idx) => ({
    id: `bill-${nowMs}-${idx}-${idSuffix}`,
    portfolioId: nextPortfolioId,
    title: bill.title,
    category: bill.category,
    dueDate: advanceDateByFrequency(bill.dueDate, frequency, nowMs),
    splitMode: bill.splitMode,
    totalExpectedAmount: bill.totalExpectedAmount,
    customShares: bill.customShares ? { ...bill.customShares } : undefined,
    paymentInstructions: bill.paymentInstructions,
    dailyRemindersEnabled: bill.dailyRemindersEnabled,
    calendarSyncedAt: undefined,
    createdAt: nowIso,
  }));

  const nextPortfolio: Portfolio = {
    id: nextPortfolioId,
    title: nextTitle,
    billingCycle: nextCycleLabel,
    currency: portfolio.currency,
    frequency,
    nextCycleAt: followingCycleAt,
    parentPortfolioId: portfolio.id,
    creatorId: portfolio.creatorId,
    members: clonedMembers,
    bills: clonedBills,
    retired: false,
    createdAt: nowIso,
  };

  const autoRetirePrevious = shouldAutoRetirePreviousCycle(
    portfolio,
    submissions,
    actionLogs,
    nowMs
  );

  const billsSummary =
    clonedBills.length > 0
      ? `Copied ${clonedBills.length} bill(s): ${clonedBills
          .map((b) => `${b.title} (due ${b.dueDate})`)
          .join(', ')}.`
      : 'No bills were listed in the prior cycle yet.';

  const previousNote = autoRetirePrevious
    ? `Previous cycle "${portfolio.title}" had zero unpaid balance and was archived as read-only.`
    : `Previous cycle "${portfolio.title}" remains active because unpaid balances remain (or no bills were listed).`;

  const welcomeMessage: ChatMessage = {
    id: `msg-${nowMs}-cycle-${idSuffix}`,
    portfolioId: nextPortfolioId,
    senderId: 'system',
    senderName: 'HatingKapatid',
    senderRole: 'system',
    text: `New ${formatPortfolioFrequency(
      frequency
    ).toLowerCase()} cycle created: ${nextPortfolio.title} (${nextPortfolio.billingCycle}). ${billsSummary} ${previousNote} Next cycle scheduled for ${followingCycleAt}.`,
    createdAt: nowIso,
  };

  return {
    nextPortfolio,
    autoRetirePrevious,
    welcomeMessage,
  };
}

export interface CyclePeriodSummary {
  monthKey: string; // YYYY-MM
  label: string; // e.g. Dec 2026
  totalExpected: number;
  totalApproved: number;
  totalRemaining: number;
  billCount: number;
  portfolioCount: number;
}

export interface CycleOverviewSummary {
  currency: string;
  activePortfolioCount: number;
  currentMonth: CyclePeriodSummary;
  previousCycle: CyclePeriodSummary;
  deltaAmount: number;
  deltaPercent: number | null;
}

function formatMonthKeyLabel(year: number, monthZeroBased: number): string {
  return `${SHORT_MONTHS[monthZeroBased]} ${year}`;
}

function summarizeMonthAcrossPortfolios(
  activePortfolios: Portfolio[],
  submissions: Submission[],
  monthKey: string,
  label: string
): CyclePeriodSummary {
  let expectedCents = 0;
  let approvedCents = 0;
  let billCount = 0;
  const portfolioIdsWithBills = new Set<string>();

  for (const portfolio of activePortfolios) {
    const portfolioApprovedSubs = submissions.filter(
      (s) => s.portfolioId === portfolio.id && s.status === 'APPROVED'
    );

    for (const bill of portfolio.bills) {
      if (!bill.dueDate || !bill.dueDate.startsWith(monthKey)) {
        continue;
      }
      billCount += 1;
      portfolioIdsWithBills.add(portfolio.id);
      expectedCents += toCents(getBillExpectedTotal(bill, portfolio.members));
      approvedCents += portfolioApprovedSubs
        .filter((s) => s.billId === bill.id)
        .reduce(
          (sum, s) => sum + toCents(s.approvedAmount ?? s.extracted.amount ?? 0),
          0
        );
    }
  }

  return {
    monthKey,
    label,
    totalExpected: fromCents(expectedCents),
    totalApproved: fromCents(approvedCents),
    totalRemaining: fromCents(Math.max(0, expectedCents - approvedCents)),
    billCount,
    portfolioCount: portfolioIdsWithBills.size,
  };
}

export function calculateCycleOverview(
  portfolios: Portfolio[],
  submissions: Submission[],
  nowMs: number = Date.now()
): CycleOverviewSummary {
  const activePortfolios = portfolios.filter((p) => !p.retired);
  const currency = activePortfolios[0]?.currency || portfolios[0]?.currency || 'PHP';

  const nowDate = new Date(nowMs);
  const currYear = nowDate.getUTCFullYear();
  const currMonth = nowDate.getUTCMonth(); // 0-based
  const currentMonthKey = `${currYear}-${String(currMonth + 1).padStart(2, '0')}`;
  const currentLabel = formatMonthKeyLabel(currYear, currMonth);

  const prevMonthTotal = currYear * 12 + currMonth - 1;
  const prevYear = Math.floor(prevMonthTotal / 12);
  const prevMonth = prevMonthTotal % 12;
  const prevMonthKey = `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}`;
  const prevLabel = formatMonthKeyLabel(prevYear, prevMonth);

  const currentMonth = summarizeMonthAcrossPortfolios(
    activePortfolios,
    submissions,
    currentMonthKey,
    currentLabel
  );
  const previousCycle = summarizeMonthAcrossPortfolios(
    activePortfolios,
    submissions,
    prevMonthKey,
    prevLabel
  );

  const deltaCents =
    toCents(currentMonth.totalExpected) - toCents(previousCycle.totalExpected);
  const prevCents = toCents(previousCycle.totalExpected);
  const deltaPercent =
    prevCents > 0 ? Math.round((deltaCents / prevCents) * 1000) / 10 : null;

  return {
    currency,
    activePortfolioCount: activePortfolios.length,
    currentMonth,
    previousCycle,
    deltaAmount: fromCents(deltaCents),
    deltaPercent,
  };
}

export type EmailRegistrationState =
  | 'empty'
  | 'invalid'
  | 'registered'
  | 'invited'
  | 'unregistered';

export interface EmailRegistrationStatus {
  state: EmailRegistrationState;
  normalizedEmail: string;
  registeredAccount: RegisteredAccount | null;
  pendingInvite: ReferralInvite | null;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmailAddress(email: string): boolean {
  const normalized = normalizeEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
}

export function getEmailRegistrationStatus(
  email: string,
  registeredAccounts: RegisteredAccount[] = [],
  referralInvites: ReferralInvite[] = []
): EmailRegistrationStatus {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) {
    return {
      state: 'empty',
      normalizedEmail,
      registeredAccount: null,
      pendingInvite: null,
    };
  }

  if (!isValidEmailAddress(normalizedEmail)) {
    return {
      state: 'invalid',
      normalizedEmail,
      registeredAccount: null,
      pendingInvite: null,
    };
  }

  const registeredAccount =
    registeredAccounts.find(
      (acct) => normalizeEmail(acct.email) === normalizedEmail
    ) ?? null;

  if (registeredAccount) {
    return {
      state: 'registered',
      normalizedEmail,
      registeredAccount,
      pendingInvite: null,
    };
  }

  const pendingInvite =
    referralInvites.find(
      (inv) =>
        inv.status === 'pending' && normalizeEmail(inv.email) === normalizedEmail
    ) ?? null;

  return {
    state: pendingInvite ? 'invited' : 'unregistered',
    normalizedEmail,
    registeredAccount: null,
    pendingInvite,
  };
}




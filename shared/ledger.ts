import type {
  AgentActionLog,
  Bill,
  BillSummary,
  EmailCrossCheckResult,
  ExtractedProof,
  Portfolio,
  PortfolioLedgerSummary,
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

export function isBillOverdue(bill: Bill, nowMs: number = Date.now()): boolean {
  if (!bill.dueDate) return false;
  const dueMs = Date.parse(`${bill.dueDate}T23:59:59`);
  return Number.isFinite(dueMs) && dueMs < nowMs;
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


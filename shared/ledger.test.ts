import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePortfolioLedger,
  filterSubmissionsByTab,
  findDuplicateReferenceSubmission,
  generateIcsEvent,
  getBillSiblingExpectedShare,
  getDefaultNearingDeadlinePortfolio,
  isBillDueForDailyReminder,
  isPortfolioDueForDailyReminder,
  sortPortfoliosByNearingDeadline,
  TWENTY_FOUR_HOURS_MS,
  validateExtractedSubmission,
} from './ledger';
import type { AgentActionLog, Portfolio, Submission } from './types';

const basePortfolio: Portfolio = {
  id: 'port-nov',
  title: 'November 2026 Household Bills',
  billingCycle: 'November 2026',
  currency: 'PHP',
  creatorId: 'sib-mara',
  createdAt: '2026-11-15T08:00:00.000Z',
  members: [
    {
      id: 'sib-mara',
      name: 'Mara Santos',
      nickname: 'Ate Mara',
      email: 'mara@example.com',
      role: 'creator',
    },
    {
      id: 'sib-paolo',
      name: 'Paolo Santos',
      nickname: 'Kuya Paolo',
      email: 'paolo@example.com',
      role: 'member',
    },
    {
      id: 'sib-bea',
      name: 'Bea Santos',
      nickname: 'Bunso Bea',
      email: 'bea@example.com',
      role: 'member',
    },
  ],
  bills: [
    {
      id: 'bill-meralco',
      portfolioId: 'port-nov',
      title: 'Meralco Electricity',
      category: 'electricity',
      dueDate: '2026-12-01',
      splitMode: 'fixed',
      totalExpectedAmount: 4500,
      paymentInstructions: 'GCash 0917-555-0192 (Ate Mara)',
      dailyRemindersEnabled: true,
      createdAt: '2026-11-15T08:00:00.000Z',
    },
    {
      id: 'bill-pldt',
      portfolioId: 'port-nov',
      title: 'PLDT Home Fiber',
      category: 'internet',
      dueDate: '2026-12-05',
      splitMode: 'custom',
      totalExpectedAmount: 2700,
      customShares: {
        'sib-mara': 900,
        'sib-paolo': 1000,
        'sib-bea': 800,
      },
      paymentInstructions: 'Maya 0917-555-0192',
      dailyRemindersEnabled: true,
      createdAt: '2026-11-15T09:00:00.000Z',
    },
  ],
};

test('fixed split distributes exact centavos without rounding drift', () => {
  const oddBill = { ...basePortfolio.bills[0], totalExpectedAmount: 1000 };
  const shares = basePortfolio.members.map((m) =>
    getBillSiblingExpectedShare(oddBill, m, basePortfolio.members)
  );
  assert.deepEqual(shares, [333.34, 333.33, 333.33]);
});

test('custom split uses per-sibling amounts and portfolio rolls up grouped bills', () => {
  const pldtBill = basePortfolio.bills[1];
  assert.equal(
    getBillSiblingExpectedShare(pldtBill, basePortfolio.members[0], basePortfolio.members),
    900
  );
  assert.equal(
    getBillSiblingExpectedShare(pldtBill, basePortfolio.members[1], basePortfolio.members),
    1000
  );

  const ledger = calculatePortfolioLedger(basePortfolio, [], []);
  assert.equal(ledger.totalExpected, 7200);
  assert.equal(ledger.billSummaries.length, 2);
  // Ate Mara: 1500 + 900 = 2400
  assert.equal(ledger.siblings[0].expectedShare, 2400);
  // Kuya Paolo: 1500 + 1000 = 2500
  assert.equal(ledger.siblings[1].expectedShare, 2500);
});

test('ledger filterBillId and 24h cooldown work accurately', () => {
  const nowMs = Date.parse('2026-11-30T09:00:00.000Z');
  const submissions: Submission[] = [
    {
      id: 'sub-1',
      portfolioId: 'port-nov',
      billId: 'bill-meralco',
      billTitle: 'Meralco Electricity',
      siblingId: 'sib-mara',
      siblingName: 'Ate Mara',
      messageId: 'msg-1',
      status: 'APPROVED',
      proofText: 'Paid Meralco share',
      approvedAmount: 1500,
      extracted: {
        amount: 1500,
        currency: 'PHP',
        payerName: 'Mara Santos',
        paidAt: '2026-11-28',
        referenceNumber: 'GC1001',
        paymentChannel: 'GCash',
        confidenceScore: 0.98,
        clarityNotes: 'Clear',
      },
      emailCheck: {
        emailConnected: false,
        checked: false,
        matched: false,
        checkedAt: '2026-11-28T10:00:00.000Z',
        summaryNote: 'Not connected',
      },
      flagReasons: [],
      createdAt: '2026-11-28T10:00:00.000Z',
    },
    {
      id: 'sub-2',
      portfolioId: 'port-nov',
      billId: 'bill-meralco',
      billTitle: 'Meralco Electricity',
      siblingId: 'sib-paolo',
      siblingName: 'Kuya Paolo',
      messageId: 'msg-2',
      status: 'PENDING_APPROVAL',
      proofText: 'Sent 1500 via Maya',
      extracted: {
        amount: 1500,
        currency: 'PHP',
        payerName: 'Paolo Santos',
        paidAt: '2026-11-29',
        referenceNumber: 'MY2002',
        paymentChannel: 'Maya',
        confidenceScore: 0.92,
        clarityNotes: 'Clear',
      },
      emailCheck: {
        emailConnected: false,
        checked: false,
        matched: false,
        checkedAt: '2026-11-29T10:00:00.000Z',
        summaryNote: 'Not connected',
      },
      flagReasons: [],
      createdAt: '2026-11-29T10:00:00.000Z',
    },
  ];

  // Filtered to Meralco only: Mara paid, Paolo has covering pending, Bea is eligible
  const meralcoLedger = calculatePortfolioLedger(
    basePortfolio,
    submissions,
    [],
    nowMs,
    'bill-meralco'
  );
  assert.equal(meralcoLedger.totalApproved, 1500);
  assert.equal(meralcoLedger.totalPending, 1500);
  assert.equal(meralcoLedger.totalRemaining, 3000);
  assert.deepEqual(
    meralcoLedger.eligibleUnpaidSiblings.map((s) => s.siblingId),
    ['sib-bea']
  );

  // Cooldown log blocks Bea for 24h
  const recentLog: AgentActionLog[] = [
    {
      id: 'log-1',
      portfolioId: 'port-nov',
      siblingId: 'sib-bea',
      siblingName: 'Bunso Bea',
      actionType: 'nudge',
      source: 'daily_cron',
      channel: 'chat',
      note: 'Due soon',
      createdAt: new Date(nowMs - 12 * 60 * 60 * 1000).toISOString(),
    },
  ];
  const ledgerBlocked = calculatePortfolioLedger(
    basePortfolio,
    submissions,
    recentLog,
    nowMs,
    'bill-meralco'
  );
  assert.equal(ledgerBlocked.eligibleUnpaidSiblings.length, 0);

  const ledgerExpired = calculatePortfolioLedger(
    basePortfolio,
    submissions,
    recentLog,
    nowMs + TWENTY_FOUR_HOURS_MS,
    'bill-meralco'
  );
  assert.deepEqual(
    ledgerExpired.eligibleUnpaidSiblings.map((s) => s.siblingId),
    ['sib-bea']
  );
});

test('validation handles offline cash and flags duplicate reference IDs', () => {
  const meralco = basePortfolio.bills[0];
  const cashResult = validateExtractedSubmission({
    extracted: {
      amount: 1500,
      currency: 'PHP',
      payerName: 'Bea Santos',
      paidAt: '2026-11-29',
      referenceNumber: null,
      paymentChannel: 'Cash handoff',
      confidenceScore: 0.9,
      clarityNotes: 'Clear cash confirmation',
    },
    emailCheck: {
      emailConnected: false,
      checked: false,
      matched: false,
      checkedAt: '2026-11-29T10:00:00.000Z',
      summaryNote: 'No email connected',
    },
    portfolio: basePortfolio,
    bill: meralco,
    sibling: basePortfolio.members[2],
    existingSubmissions: [],
  });
  assert.equal(cashResult.status, 'PENDING_APPROVAL');

  const existingSub: Submission = {
    id: 'sub-existing',
    portfolioId: 'port-nov',
    billId: 'bill-meralco',
    siblingId: 'sib-paolo',
    siblingName: 'Kuya Paolo',
    messageId: 'msg-1',
    status: 'APPROVED',
    proofText: 'Ref GC-998877',
    approvedAmount: 1500,
    extracted: {
      amount: 1500,
      currency: 'PHP',
      payerName: 'Paolo',
      paidAt: '2026-11-29',
      referenceNumber: 'GC-998877',
      paymentChannel: 'GCash',
      confidenceScore: 0.95,
      clarityNotes: 'Clear',
    },
    emailCheck: {
      emailConnected: false,
      checked: false,
      matched: false,
      checkedAt: '2026-11-29T10:00:00.000Z',
      summaryNote: 'None',
    },
    flagReasons: [],
    createdAt: '2026-11-29T09:00:00.000Z',
  };

  assert.ok(
    findDuplicateReferenceSubmission('gc998877', [existingSub], 'port-nov')
  );

  const dupResult = validateExtractedSubmission({
    extracted: {
      amount: 1500,
      currency: 'PHP',
      payerName: 'Bea',
      paidAt: '2026-11-29',
      referenceNumber: 'gc 998877',
      paymentChannel: 'GCash',
      confidenceScore: 0.95,
      clarityNotes: 'Clear',
    },
    emailCheck: {
      emailConnected: false,
      checked: false,
      matched: false,
      checkedAt: '2026-11-29T10:00:00.000Z',
      summaryNote: 'None',
    },
    portfolio: basePortfolio,
    bill: meralco,
    sibling: basePortfolio.members[2],
    existingSubmissions: [existingSub],
  });
  assert.equal(dupResult.status, 'FLAGGED');
  assert.ok(dupResult.flagReasons.some((r) => r.includes('Duplicate reference ID')));
});

test('daily reminder window triggers for bill due within 48h and generates valid ICS', () => {
  const meralco = basePortfolio.bills[0];
  const within48h = Date.parse('2026-11-30T10:00:00.000Z');
  const tooEarly = Date.parse('2026-11-25T10:00:00.000Z');
  assert.equal(isBillDueForDailyReminder(meralco, within48h), true);
  assert.equal(isBillDueForDailyReminder(meralco, tooEarly), false);

  const ics = generateIcsEvent(meralco, basePortfolio);
  assert.ok(ics.includes('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20261201'));
  assert.ok(ics.includes('Meralco Electricity'));
});

test('filterSubmissionsByTab supports All, Pending, Overdue, and Paid filters', () => {
  // Now is 2026-12-03: bill-meralco (due 2026-12-01) is overdue, bill-pldt (due 2026-12-05) is not
  const nowMs = Date.parse('2026-12-03T12:00:00.000Z');
  const makeSub = (
    id: string,
    billId: string,
    status: Submission['status']
  ): Submission => ({
    id,
    portfolioId: 'port-nov',
    billId,
    siblingId: 'sib-paolo',
    siblingName: 'Kuya Paolo',
    messageId: `msg-${id}`,
    status,
    proofText: 'Payment proof',
    approvedAmount: status === 'APPROVED' ? 1500 : undefined,
    extracted: {
      amount: 1500,
      currency: 'PHP',
      payerName: 'Paolo Santos',
      paidAt: '2026-12-02',
      referenceNumber: `REF-${id}`,
      paymentChannel: 'GCash',
      confidenceScore: 0.9,
      clarityNotes: 'Clear',
    },
    emailCheck: {
      emailConnected: false,
      checked: false,
      matched: false,
      checkedAt: '2026-12-02T10:00:00.000Z',
      summaryNote: 'Not connected',
    },
    flagReasons: [],
    createdAt: '2026-12-02T10:00:00.000Z',
  });

  const subs = [
    makeSub('paid-overdue-bill', 'bill-meralco', 'APPROVED'),
    makeSub('pending-overdue-bill', 'bill-meralco', 'PENDING_APPROVAL'),
    makeSub('flagged-upcoming-bill', 'bill-pldt', 'FLAGGED'),
  ];

  assert.equal(filterSubmissionsByTab(subs, basePortfolio.bills, 'all', nowMs).length, 3);
  assert.deepEqual(
    filterSubmissionsByTab(subs, basePortfolio.bills, 'pending', nowMs).map((s) => s.id),
    ['pending-overdue-bill', 'flagged-upcoming-bill']
  );
  assert.deepEqual(
    filterSubmissionsByTab(subs, basePortfolio.bills, 'overdue', nowMs).map((s) => s.id),
    ['pending-overdue-bill']
  );
  assert.deepEqual(
    filterSubmissionsByTab(subs, basePortfolio.bills, 'paid', nowMs).map((s) => s.id),
    ['paid-overdue-bill']
  );
});

test('getDefaultNearingDeadlinePortfolio picks active portfolio with earliest upcoming due date and skips retired', () => {
  // Now is 2026-11-30T10:00:00Z
  const nowMs = Date.parse('2026-11-30T10:00:00.000Z');
  const portLater: Portfolio = {
    ...basePortfolio,
    id: 'port-later',
    title: 'December Bills',
    bills: [
      {
        ...basePortfolio.bills[0],
        id: 'bill-later',
        portfolioId: 'port-later',
        dueDate: '2026-12-10',
      },
    ],
  };
  const portSoonest: Portfolio = {
    ...basePortfolio,
    id: 'port-soonest',
    title: 'Water & Internet',
    bills: [
      {
        ...basePortfolio.bills[0],
        id: 'bill-past',
        portfolioId: 'port-soonest',
        dueDate: '2026-11-28',
      },
      {
        ...basePortfolio.bills[1],
        id: 'bill-soon',
        portfolioId: 'port-soonest',
        dueDate: '2026-12-02',
      },
    ],
  };
  const portRetired: Portfolio = {
    ...basePortfolio,
    id: 'port-retired',
    title: 'October Bills',
    retired: true,
    retiredAt: '2026-11-25T00:00:00.000Z',
    bills: [
      {
        ...basePortfolio.bills[0],
        id: 'bill-retired-soon',
        portfolioId: 'port-retired',
        dueDate: '2026-12-01',
        dailyRemindersEnabled: true,
      },
    ],
  };

  assert.equal(isPortfolioDueForDailyReminder(portRetired, nowMs), false);

  const sorted = sortPortfoliosByNearingDeadline(
    [portLater, portRetired, portSoonest],
    nowMs
  );
  assert.deepEqual(
    sorted.map((p) => p.id),
    ['port-soonest', 'port-later', 'port-retired']
  );

  const defaultPort = getDefaultNearingDeadlinePortfolio(
    [portLater, portRetired, portSoonest],
    nowMs
  );
  assert.equal(defaultPort?.id, 'port-soonest');

  // If all portfolios are retired, default returns null
  assert.equal(getDefaultNearingDeadlinePortfolio([portRetired], nowMs), null);
});


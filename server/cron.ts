import {
  calculatePortfolioLedger,
  createNextCyclePortfolio,
  formatCurrency,
  isBillDueForDailyReminder,
  isPortfolioDueForDailyReminder,
  isPortfolioDueForNextCycle,
} from '../shared/ledger';
import type {
  AgentActionLog,
  AppDatabase,
  ChatMessage,
  Portfolio,
} from '../shared/types';
import { buildNudgeEmail, sendGmailNudgeEmail } from './gmailTool';
import { loadDb, saveDb } from './store';

export interface NudgeExecutionSummary {
  portfoliosChecked: number;
  nudgesSent: number;
  emailsSent: number;
  skippedDueToCooldownOrPending: number;
  cyclesGenerated: number;
  logs: AgentActionLog[];
}

export function generateNextCycleInDb(params: {
  db: AppDatabase;
  portfolio: Portfolio;
  source: 'manual' | 'scheduled';
  nowMs?: number;
}): {
  nextPortfolio: Portfolio;
  autoRetiredPrevious: boolean;
} {
  const { db, portfolio, source, nowMs = Date.now() } = params;
  const nowIso = new Date(nowMs).toISOString();
  const suffix = `${db.portfolios.length}${Math.random().toString(36).slice(2, 5)}`;

  const { nextPortfolio, autoRetirePrevious, welcomeMessage } =
    createNextCyclePortfolio({
      portfolio,
      submissions: db.submissions,
      actionLogs: db.actionLogs,
      nowMs,
      idSuffix: suffix,
    });

  portfolio.nextCycleGeneratedAt = nowIso;

  const sourceLabel =
    source === 'scheduled' ? 'scheduled frequency rollout' : 'manual Creator trigger';

  if (autoRetirePrevious) {
    portfolio.retired = true;
    portfolio.retiredAt = nowIso;
    for (const bill of portfolio.bills) {
      bill.dailyRemindersEnabled = false;
    }
    db.messages.push({
      id: `msg-${nowMs}-autoreti-${suffix}`,
      portfolioId: portfolio.id,
      senderId: 'system',
      senderName: 'HatingKapatid',
      senderRole: 'system',
      text: `Next cycle "${nextPortfolio.title}" was created (${sourceLabel}). Because all bills in this portfolio are settled, "${portfolio.title}" was automatically retired as read-only.`,
      createdAt: nowIso,
    });
  } else {
    db.messages.push({
      id: `msg-${nowMs}-keepact-${suffix}`,
      portfolioId: portfolio.id,
      senderId: 'system',
      senderName: 'HatingKapatid',
      senderRole: 'system',
      text: `Next cycle "${nextPortfolio.title}" was created (${sourceLabel}). "${portfolio.title}" stays active because unpaid balances remain (or no bills are listed yet).`,
      createdAt: nowIso,
    });
  }

  db.portfolios.unshift(nextPortfolio);
  db.messages.push(welcomeMessage);

  return {
    nextPortfolio,
    autoRetiredPrevious: autoRetirePrevious,
  };
}

export function processDueRecurringPortfolios(
  db: AppDatabase,
  nowMs: number = Date.now()
): { cyclesGenerated: number; createdPortfolioIds: string[] } {
  const duePortfolios = db.portfolios.filter((p) =>
    isPortfolioDueForNextCycle(p, nowMs)
  );
  const createdPortfolioIds: string[] = [];

  for (let i = 0; i < duePortfolios.length; i += 1) {
    const portfolio = duePortfolios[i];
    const { nextPortfolio } = generateNextCycleInDb({
      db,
      portfolio,
      source: 'scheduled',
      nowMs: nowMs + i,
    });
    createdPortfolioIds.push(nextPortfolio.id);
  }

  return {
    cyclesGenerated: createdPortfolioIds.length,
    createdPortfolioIds,
  };
}

export async function runNudgeForPortfolio(params: {
  db: AppDatabase;
  portfolioId: string;
  source: 'manual' | 'daily_cron';
  workspaceAccessToken?: string | null;
  sendEmails?: boolean;
  emails?: Map<string, string>;
  preview?: { name: string; email: string | null; subject: string; body: string }[];
}): Promise<{
  nudgesSent: number;
  emailsSent: number;
  logs: AgentActionLog[];
  chatMessage?: ChatMessage;
}> {
  const { db, portfolioId, source, workspaceAccessToken, sendEmails } = params;
  const portfolio = db.portfolios.find((p) => p.id === portfolioId);
  if (!portfolio || portfolio.retired || portfolio.bills.length === 0) {
    return { nudgesSent: 0, emailsSent: 0, logs: [] };
  }

  const nowMs = Date.now();
  const ledger = calculatePortfolioLedger(portfolio, db.submissions, db.actionLogs, nowMs);
  const eligible = ledger.eligibleUnpaidSiblings;

  if (eligible.length === 0) {
    return { nudgesSent: 0, emailsSent: 0, logs: [] };
  }

  const dueBills = portfolio.bills.filter((b) => isBillDueForDailyReminder(b, nowMs));
  const focusBills = dueBills.length > 0 ? dueBills : portfolio.bills;
  const primaryBill = focusBills[0];
  const dueBillsLabel = focusBills.map((b) => `${b.title} (${b.dueDate})`).join(', ');
  const combinedInstructions = focusBills
    .map((b) => `${b.title}: ${b.paymentInstructions}`)
    .join(' | ');

  const createdLogs: AgentActionLog[] = [];
  let emailsSent = 0;

  for (const sib of eligible) {
    let channel: 'chat' | 'chat+email' = 'chat';
    const remainingText = formatCurrency(sib.remainingIncludingPending, portfolio.currency);

    const known = params.emails?.get(sib.siblingId) ?? sib.email;
    const email = known && !known.endsWith('.local') ? known : null;
    if (params.preview) {
      params.preview.push({
        name: sib.nickname,
        email,
        ...buildNudgeEmail({ toName: sib.nickname, portfolioTitle: portfolio.title, amountFormatted: remainingText, dueDate: dueBillsLabel, paymentInstructions: combinedInstructions }),
      });
      continue;
    }

    if (sendEmails && workspaceAccessToken && email) {
      const emailRes = await sendGmailNudgeEmail({
        accessToken: workspaceAccessToken,
        toEmail: email,
        toName: sib.nickname,
        portfolioTitle: portfolio.title,
        amountFormatted: remainingText,
        dueDate: dueBillsLabel,
        paymentInstructions: combinedInstructions,
      });
      if (emailRes.ok) {
        channel = 'chat+email';
        emailsSent += 1;
      }
    }

    const log: AgentActionLog = {
      id: `log-${Date.now()}-${sib.siblingId}`,
      portfolioId: portfolio.id,
      billId: primaryBill?.id,
      siblingId: sib.siblingId,
      siblingName: sib.nickname,
      actionType: 'nudge',
      source,
      channel,
      note: `Remaining ${remainingText} · Bills: ${dueBillsLabel}`,
      createdAt: new Date(nowMs).toISOString(),
    };
    db.actionLogs.push(log);
    createdLogs.push(log);
  }

  if (params.preview) return { nudgesSent: 0, emailsSent: 0, logs: [] };

  const namesList = eligible
    .map(
      (s) =>
        `${s.nickname} (${formatCurrency(s.remainingIncludingPending, portfolio.currency)})`
    )
    .join(', ');

  const prefix =
    source === 'daily_cron'
      ? 'Daily 9:00 AM Reminder'
      : 'Friendly Household Nudge';

  const chatMessage: ChatMessage = {
    id: `msg-${Date.now()}-nudge-${portfolio.id}`,
    portfolioId: portfolio.id,
    billId: primaryBill?.id,
    senderId: 'system',
    senderName: 'HatingKapatid Reminders',
    senderRole: 'system',
    cardType: 'nudge',
    text: `${prefix}: ${portfolio.title} (${dueBillsLabel}). Gentle reminder for: ${namesList}. Drop your receipt or payment note here once settled.`,
    createdAt: new Date(nowMs).toISOString(),
  };

  db.messages.push(chatMessage);

  return {
    nudgesSent: createdLogs.length,
    emailsSent,
    logs: createdLogs,
    chatMessage,
  };
}

export async function runDailyReminderCron(
  workspaceAccessToken?: string | null,
  sendEmails = false
): Promise<NudgeExecutionSummary> {
  const db = await loadDb();
  const nowMs = Date.now();
  const { cyclesGenerated } = processDueRecurringPortfolios(db, nowMs);

  let portfoliosChecked = 0;
  let nudgesSent = 0;
  let emailsSent = 0;
  let skippedDueToCooldownOrPending = 0;
  const allLogs: AgentActionLog[] = [];

  for (const portfolio of db.portfolios) {
    if (!isPortfolioDueForDailyReminder(portfolio, nowMs)) {
      continue;
    }
    portfoliosChecked += 1;

    const ledger = calculatePortfolioLedger(portfolio, db.submissions, db.actionLogs, nowMs);
    const unpaidSiblings = ledger.siblings.filter((s) => !s.isSettled);
    const eligibleCount = ledger.eligibleUnpaidSiblings.length;
    skippedDueToCooldownOrPending += Math.max(0, unpaidSiblings.length - eligibleCount);

    if (eligibleCount > 0) {
      const res = await runNudgeForPortfolio({
        db,
        portfolioId: portfolio.id,
        source: 'daily_cron',
        workspaceAccessToken,
        sendEmails,
      });
      nudgesSent += res.nudgesSent;
      emailsSent += res.emailsSent;
      allLogs.push(...res.logs);
    }
  }

  db.lastCronRunAt = new Date(nowMs).toISOString();
  await saveDb(db);

  return {
    portfoliosChecked,
    nudgesSent,
    emailsSent,
    skippedDueToCooldownOrPending,
    cyclesGenerated,
    logs: allLogs,
  };
}

export function startDailyReminderScheduler(): NodeJS.Timeout {
  // Run immediate catch-up for any recurring portfolios whose scheduled cycle date arrived
  void (async () => {
  try {
    const startupDb = await loadDb();
    const { cyclesGenerated } = processDueRecurringPortfolios(startupDb);
    if (cyclesGenerated > 0) {
      await saveDb(startupDb);
    }
  } catch (err) {
    console.error('Startup recurring cycle check error:', err);
  }
  })();

  // Check once per hour for due recurring cycles, and at local 9 AM for daily reminders
  return setInterval(async () => {
    const now = new Date();
    const db = await loadDb();
    const { cyclesGenerated } = processDueRecurringPortfolios(db, now.getTime());
    if (cyclesGenerated > 0) {
      await saveDb(db);
    }

    if (now.getHours() !== 9) return;
    const todayPrefix = now.toISOString().slice(0, 10);
    if (db.lastCronRunAt && db.lastCronRunAt.startsWith(todayPrefix)) {
      return;
    }
    void runDailyReminderCron(null, false).catch((err) => {
      console.error('Daily reminder cron error:', err);
    });
  }, 60 * 60 * 1000);
}


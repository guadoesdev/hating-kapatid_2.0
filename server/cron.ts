import {
  calculatePortfolioLedger,
  formatCurrency,
  isBillDueForDailyReminder,
  isPortfolioDueForDailyReminder,
} from '../shared/ledger';
import type { AgentActionLog, AppDatabase, ChatMessage } from '../shared/types';
import { sendGmailNudgeEmail } from './gmailTool';
import { loadDb, saveDb } from './store';

export interface NudgeExecutionSummary {
  portfoliosChecked: number;
  nudgesSent: number;
  emailsSent: number;
  skippedDueToCooldownOrPending: number;
  logs: AgentActionLog[];
}

export async function runNudgeForPortfolio(params: {
  db: AppDatabase;
  portfolioId: string;
  source: 'manual' | 'daily_cron';
  workspaceAccessToken?: string | null;
  sendEmails?: boolean;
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

    if (sendEmails && workspaceAccessToken && sib.email && !sib.email.endsWith('.local')) {
      const emailRes = await sendGmailNudgeEmail({
        accessToken: workspaceAccessToken,
        toEmail: sib.email,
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
  const db = loadDb();
  const nowMs = Date.now();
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
  saveDb(db);

  return {
    portfoliosChecked,
    nudgesSent,
    emailsSent,
    skippedDueToCooldownOrPending,
    logs: allLogs,
  };
}

export function startDailyReminderScheduler(): NodeJS.Timeout {
  // Check once per hour if local hour is 9 AM and hasn't run today
  return setInterval(() => {
    const now = new Date();
    if (now.getHours() !== 9) return;
    const db = loadDb();
    const todayPrefix = now.toISOString().slice(0, 10);
    if (db.lastCronRunAt && db.lastCronRunAt.startsWith(todayPrefix)) {
      return;
    }
    void runDailyReminderCron(null, false).catch((err) => {
      console.error('Daily reminder cron error:', err);
    });
  }, 60 * 60 * 1000);
}

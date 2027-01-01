import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  formatCurrency,
  formatPortfolioFrequency,
  generateIcsEvent,
  getDefaultNextCycleDate,
  isValidEmailAddress,
  normalizeEmail,
} from './shared/ledger';
import type {
  Bill,
  ChatMessage,
  ExpenseCategory,
  KnowledgeDoc,
  Portfolio,
  PortfolioFrequency,
  ReferralInvite,
  RegisteredAccount,
  SiblingMember,
  SplitMode,
} from './shared/types';
import { adminOnly, createInvite, listInvites, revokeInvite } from './server/invites';
import { directory, guardPortfolios } from './server/visibility';
import { setPassword } from './server/password';
import { redeemInvite } from './server/redeem';
import { runScopedGmailCrossCheck } from './server/gmailTool';
import { memberEmails, requireMember, securityHeaders } from './server/auth';
import { processPortfolioChatMessage } from './server/agent';
import {
  generateNextCycleInDb,
  processDueRecurringPortfolios,
  runDailyReminderCron,
  runNudgeForPortfolio,
  startDailyReminderScheduler,
} from './server/cron';
import {
  createGoogleCalendarDueEvent,
  sendGmailReferralInviteEmail,
} from './server/gmailTool';
import { downloadUpload, loadDb, saveDb, saveUploadedImage, UPLOADS_DIR } from './server/store';

function getGoogleAccessToken(req: express.Request): string | null {
  const token = req.get('x-google-access-token')?.trim();
  return token || null;
}

const VALID_CATEGORIES = new Set<ExpenseCategory>([
  'electricity',
  'water',
  'internet',
  'mortgage',
  'groceries',
  'other',
]);

const VALID_SPLIT_MODES = new Set<SplitMode>(['fixed', 'custom', 'open']);

const VALID_FREQUENCIES = new Set<PortfolioFrequency>([
  'one-time',
  'weekly',
  'monthly',
  'yearly',
]);

function findBillInDb(
  portfolios: Portfolio[],
  billId: string
): { portfolio: Portfolio; bill: Bill } | null {
  for (const portfolio of portfolios) {
    const bill = portfolio.bills.find((b) => b.id === billId);
    if (bill) return { portfolio, bill };
  }
  return null;
}

const REFERRAL_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateReferralCode(existingCodes: Set<string>): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    const bytes = crypto.randomBytes(6);
    let suffix = '';
    for (let i = 0; i < 6; i++) {
      suffix += REFERRAL_ALPHABET[bytes[i] % REFERRAL_ALPHABET.length];
    }
    const candidate = `HK-${suffix}`;
    if (!existingCodes.has(candidate)) {
      return candidate;
    }
  }
  return `HK-${crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6)}`;
}

function getSafeOrigin(req: express.Request): string {
  const rawOrigin = req.headers.origin;
  if (typeof rawOrigin === 'string') {
    try {
      const parsed = new URL(rawOrigin);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // ignore invalid origin
    }
  }
  const host = req.get('host');
  if (host && /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(host)) {
    const proto = req.protocol === 'https' ? 'https' : 'http';
    return `${proto}://${host}`;
  }
  return 'http://localhost:3000';
}

async function bootstrap() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Express 4 does not catch rejected promises from async handlers.
  for (const method of ['get', 'post', 'patch'] as const) {
    const original = (app[method] as any).bind(app);
    (app as any)[method] = (route: string, ...handlers: any[]) =>
      handlers.length
        ? original(route, ...handlers.map((h) => (req: any, res: any, next: any) =>
          Promise.resolve(h(req, res, next)).catch(next)))
        : original(route);
  }

  app.use(securityHeaders);
  app.use(express.json({ limit: '12mb' }));
  // Before the member check: the caller is not a member until the code is accepted.
  app.post('/api/auth/redeem', redeemInvite);
  // Before the member check, so removed members can still clear their cookie.
  app.post('/api/logout', (_req, res) => void res.clearCookie('hk_session', { path: '/api' }).status(204).end());
  app.use('/api', requireMember);
  app.post('/api/account/password', setPassword);
  app.use('/api', guardPortfolios);
  app.get('/api/directory', async (_req, res) => void res.json(await directory()));
  app.get('/api/admin/invites', adminOnly, listInvites);
  app.post('/api/admin/invites', adminOnly, createInvite);
  app.post('/api/admin/invites/revoke', adminOnly, revokeInvite);

  // Serve uploaded proof screenshots safely
  app.get('/api/uploads/:filename', async (req, res) => {
    const filename = path.basename(req.params.filename || '');
    if (!filename || filename.includes('..')) {
      return res.status(400).json({ error: 'Invalid filename' });
    }
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
      return res.status(404).json({ error: 'Image not found' });
    }
    if (fs.existsSync(resolved)) return res.sendFile(resolved);
    const file = await downloadUpload(filename);
    if (!file) return res.status(404).json({ error: 'Image not found' });
    return res.type(path.extname(filename)).send(file);
  });

  // Load entire workspace state (and auto-materialize any due recurring cycles)
  app.get('/api/state', async (_req, res) => {
    const db = await loadDb();
    const { cyclesGenerated } = processDueRecurringPortfolios(db);
    if (cyclesGenerated > 0) {
      await saveDb(db);
    }
    res.json(db);
  });

  // Create a new Portfolio (grouped-bills container)
  app.post('/api/portfolios', async (req, res) => {
    try {
      const body = req.body as {
        title?: string;
        billingCycle?: string;
        currency?: string;
        frequency?: PortfolioFrequency;
        nextCycleAt?: string;
        members?: SiblingMember[];
      };

      const title = (body.title ?? '').trim();
      if (!title) {
        return res.status(400).json({ error: 'Portfolio title is required.' });
      }

      const frequency: PortfolioFrequency = body.frequency ?? 'one-time';
      if (!VALID_FREQUENCIES.has(frequency)) {
        return res.status(400).json({ error: 'Invalid portfolio frequency.' });
      }

      let nextCycleAt: string | undefined;
      if (frequency !== 'one-time') {
        const rawNext = (body.nextCycleAt ?? '').trim();
        if (rawNext) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(rawNext)) {
            return res.status(400).json({
              error: 'Valid Next Cycle Date (YYYY-MM-DD) is required for recurring portfolios.',
            });
          }
          nextCycleAt = rawNext;
        } else {
          nextCycleAt = getDefaultNextCycleDate(frequency);
        }
      }

      const db = await loadDb();
      // Whoever creates a portfolio is its bill lead, listed first.
      const leadId = String((req.body as { actingSiblingId?: string }).actingSiblingId);
      const roster = Array.isArray(body.members) ? body.members : [];
      const known = db.portfolios.flatMap((p) => p.members).find((m) => m.id === leadId);
      const lead = roster.find((m) => m.id === leadId) ?? known ?? { id: leadId, name: leadId, nickname: leadId, email: '', role: 'creator' as const };
      body.members = [lead, ...roster.filter((m) => m.id !== leadId)];

      const members: SiblingMember[] =
        Array.isArray(body.members) && body.members.length > 0
          ? body.members.map((m, idx) => ({
            id: m.id || `sib-${Date.now()}-${idx}`,
            name: (m.name || '').trim() || `Sibling ${idx + 1}`,
            nickname: (m.nickname || m.name || '').trim() || `Sibling ${idx + 1}`,
            email: (m.email || '').trim(),
            role:
              idx === 0
                ? ('creator' as const)
                : ('member' as const),
          }))
          : [];

      if (members.length === 0) {
        return res
          .status(400)
          .json({ error: 'At least one household member is required.' });
      }

      const creator = members.find((m) => m.role === 'creator') ?? members[0];
      const portfolio: Portfolio = {
        id: `port-${Date.now()}`,
        title,
        billingCycle: (body.billingCycle ?? '').trim() || 'Current Cycle',
        currency: (body.currency ?? 'PHP').trim().toUpperCase() || 'PHP',
        frequency,
        nextCycleAt,
        creatorId: creator.id,
        members,
        bills: [],
        createdAt: new Date().toISOString(),
      };

      db.portfolios.unshift(portfolio);

      const frequencyNote =
        frequency === 'one-time'
          ? ''
          : ` Recurring ${formatPortfolioFrequency(
            frequency
          ).toLowerCase()} — next independent cycle scheduled for ${nextCycleAt}.`;

      const welcomeMsg: ChatMessage = {
        id: `msg-${Date.now()}-init`,
        portfolioId: portfolio.id,
        senderId: 'system',
        senderName: 'HatingKapatid',
        senderRole: 'system',
        text: `Portfolio created: ${portfolio.title} (${portfolio.billingCycle}).${frequencyNote} Add bills on the Portfolio page, then drop payment screenshots, confirmations, or balance questions here.`,
        createdAt: new Date().toISOString(),
      };
      db.messages.push(welcomeMsg);

      await saveDb(db);
      return res.status(201).json({ portfolio, db });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to create portfolio.',
      });
    }
  });

  // Manually generate the next independent cycle for a recurring Portfolio (Creator-only)
  app.post('/api/portfolios/:id/next-cycle', async (req, res) => {
    try {
      const db = await loadDb();
      const portfolio = db.portfolios.find((p) => p.id === req.params.id);
      if (!portfolio) {
        return res.status(404).json({ error: 'Portfolio not found.' });
      }

      const body = (req.body ?? {}) as { actingSiblingId?: string };
      if (!body.actingSiblingId || body.actingSiblingId !== portfolio.creatorId) {
        return res.status(403).json({
          error: 'Only the Portfolio Creator can start the next cycle.',
        });
      }

      if (portfolio.retired) {
        return res.status(409).json({
          error: 'Retired portfolios cannot spawn a new cycle.',
        });
      }

      if (!portfolio.frequency || portfolio.frequency === 'one-time') {
        return res.status(400).json({
          error: 'Only recurring (Weekly, Monthly, or Yearly) portfolios can start a next cycle.',
        });
      }

      if (portfolio.nextCycleGeneratedAt) {
        return res.status(409).json({
          error: 'Next cycle has already been generated for this portfolio.',
        });
      }

      const { nextPortfolio, autoRetiredPrevious } = generateNextCycleInDb({
        db,
        portfolio,
        source: 'manual',
      });

      await saveDb(db);
      return res.status(201).json({
        portfolio: nextPortfolio,
        previousPortfolio: portfolio,
        autoRetiredPrevious,
        db,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to generate next cycle.',
      });
    }
  });

  // Add a new Bill strictly inside an existing Portfolio
  app.post('/api/portfolios/:id/bills', async (req, res) => {
    try {
      const db = await loadDb();
      const portfolio = db.portfolios.find((p) => p.id === req.params.id);
      if (!portfolio) {
        return res.status(404).json({ error: 'Portfolio not found.' });
      }
      if (portfolio.retired) {
        return res.status(409).json({
          error: 'This portfolio is retired and archived as read-only.',
        });
      }

      const body = req.body as {
        actingSiblingId?: string;
        title?: string;
        category?: ExpenseCategory;
        dueDate?: string;
        splitMode?: SplitMode;
        totalExpectedAmount?: number;
        customShares?: Record<string, number>;
        paymentInstructions?: string;
        dailyRemindersEnabled?: boolean;
      };

      if (body.actingSiblingId && body.actingSiblingId !== portfolio.creatorId) {
        return res.status(403).json({
          error: 'Only the Portfolio Creator can add bills to this portfolio.',
        });
      }

      const title = (body.title ?? '').trim();
      if (!title) {
        return res.status(400).json({ error: 'Bill title is required.' });
      }
      const category = body.category ?? 'other';
      if (!VALID_CATEGORIES.has(category)) {
        return res.status(400).json({ error: 'Invalid expense category.' });
      }
      const splitMode = body.splitMode ?? 'fixed';
      if (!VALID_SPLIT_MODES.has(splitMode)) {
        return res.status(400).json({ error: 'Invalid split mode.' });
      }
      const dueDate = (body.dueDate ?? '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
        return res
          .status(400)
          .json({ error: 'Valid due date (YYYY-MM-DD) is required.' });
      }

      let sanitizedCustomShares: Record<string, number> | undefined;
      let totalExpectedAmount = Number(body.totalExpectedAmount ?? 0);

      if (splitMode === 'custom') {
        sanitizedCustomShares = {};
        let sum = 0;
        for (const m of portfolio.members) {
          const val = Number(body.customShares?.[m.id] ?? 0);
          const safeVal = Number.isFinite(val) && val >= 0 ? val : 0;
          sanitizedCustomShares[m.id] = safeVal;
          sum += safeVal;
        }
        totalExpectedAmount = Math.round(sum * 100) / 100;
      }

      if (!Number.isFinite(totalExpectedAmount) || totalExpectedAmount < 0) {
        return res
          .status(400)
          .json({ error: 'Expected amount must be zero or positive.' });
      }

      const bill: Bill = {
        id: `bill-${Date.now()}`,
        portfolioId: portfolio.id,
        title,
        category,
        dueDate,
        splitMode,
        totalExpectedAmount,
        customShares: sanitizedCustomShares,
        paymentInstructions:
          (body.paymentInstructions ?? '').trim() ||
          'Send payment proof or reference number in this portfolio chat.',
        dailyRemindersEnabled:
          typeof body.dailyRemindersEnabled === 'boolean'
            ? body.dailyRemindersEnabled
            : true,
        createdAt: new Date().toISOString(),
      };

      portfolio.bills.push(bill);

      db.messages.push({
        id: `msg-${Date.now()}-bill`,
        portfolioId: portfolio.id,
        billId: bill.id,
        senderId: 'system',
        senderName: 'HatingKapatid',
        senderRole: 'system',
        text: `Added bill "${bill.title}" (${formatCurrency(
          bill.totalExpectedAmount,
          portfolio.currency
        )}, due ${bill.dueDate}) to ${portfolio.title}.`,
        createdAt: new Date().toISOString(),
      });

      await saveDb(db);
      return res.status(201).json({ bill, portfolio, db });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to create bill.',
      });
    }
  });

  // Update portfolio details/settings, add a sibling to roster, or retire portfolio
  app.patch('/api/portfolios/:id', async (req, res) => {
    const db = await loadDb();
    const portfolio = db.portfolios.find((p) => p.id === req.params.id);
    if (!portfolio) {
      return res.status(404).json({ error: 'Portfolio not found.' });
    }

    const body = req.body as {
      actingSiblingId?: string;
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
    };

    if (!body.actingSiblingId || body.actingSiblingId !== portfolio.creatorId) {
      return res.status(403).json({
        error: 'Only the Portfolio Creator can update portfolio settings.',
      });
    }

    if (body.retired === true) {
      if (!portfolio.retired) {
        portfolio.retired = true;
        portfolio.retiredAt = new Date().toISOString();
        for (const bill of portfolio.bills) {
          bill.dailyRemindersEnabled = false;
        }
        const creator =
          portfolio.members.find((m) => m.id === portfolio.creatorId)?.nickname ??
          'Creator';
        db.messages.push({
          id: `msg-${Date.now()}-retire`,
          portfolioId: portfolio.id,
          senderId: 'system',
          senderName: 'HatingKapatid',
          senderRole: 'system',
          text: `Creator ${creator} retired "${portfolio.title}". It is now archived as read-only and all reminders are paused.`,
          createdAt: new Date().toISOString(),
        });
      }
      await saveDb(db);
      return res.json({ portfolio, db });
    }

    if (portfolio.retired) {
      return res.status(409).json({
        error: 'This portfolio is retired and archived as read-only.',
      });
    }

    let detailsEdited = false;

    if (typeof body.title === 'string') {
      const nextTitle = body.title.trim();
      if (!nextTitle) {
        return res.status(400).json({ error: 'Portfolio title is required.' });
      }
      if (nextTitle !== portfolio.title) {
        portfolio.title = nextTitle;
        detailsEdited = true;
      }
    }

    if (typeof body.billingCycle === 'string') {
      const nextCycle = body.billingCycle.trim() || 'Current Cycle';
      if (nextCycle !== portfolio.billingCycle) {
        portfolio.billingCycle = nextCycle;
        detailsEdited = true;
      }
    }

    if (typeof body.currency === 'string') {
      const nextCurrency = body.currency.trim().toUpperCase();
      if (!nextCurrency || nextCurrency.length > 3) {
        return res.status(400).json({ error: 'Valid 3-letter currency code is required.' });
      }
      if (nextCurrency !== portfolio.currency) {
        portfolio.currency = nextCurrency;
        detailsEdited = true;
      }
    }

    if (body.frequency !== undefined) {
      if (!VALID_FREQUENCIES.has(body.frequency)) {
        return res.status(400).json({ error: 'Invalid portfolio frequency.' });
      }
      if (body.frequency === 'one-time') {
        if (portfolio.frequency !== 'one-time' || portfolio.nextCycleAt) {
          detailsEdited = true;
        }
        portfolio.frequency = 'one-time';
        portfolio.nextCycleAt = undefined;
        portfolio.nextCycleGeneratedAt = undefined;
      } else {
        const rawNext = (body.nextCycleAt ?? portfolio.nextCycleAt ?? '').trim();
        let nextCycleAt: string;
        if (rawNext) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(rawNext)) {
            return res.status(400).json({
              error: 'Valid Next Cycle Date (YYYY-MM-DD) is required for recurring portfolios.',
            });
          }
          nextCycleAt = rawNext;
        } else {
          nextCycleAt = getDefaultNextCycleDate(body.frequency);
        }
        if (
          portfolio.frequency !== body.frequency ||
          portfolio.nextCycleAt !== nextCycleAt
        ) {
          detailsEdited = true;
        }
        portfolio.frequency = body.frequency;
        portfolio.nextCycleAt = nextCycleAt;
      }
    } else if (
      typeof body.nextCycleAt === 'string' &&
      portfolio.frequency &&
      portfolio.frequency !== 'one-time'
    ) {
      const rawNext = body.nextCycleAt.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rawNext)) {
        return res.status(400).json({
          error: 'Valid Next Cycle Date (YYYY-MM-DD) is required.',
        });
      }
      if (portfolio.nextCycleAt !== rawNext) {
        portfolio.nextCycleAt = rawNext;
        detailsEdited = true;
      }
    }

    if (Array.isArray(body.members)) {
      if (body.members.length === 0) {
        return res
          .status(400)
          .json({ error: 'At least one household member is required.' });
      }
      const existingIds = new Set(portfolio.members.map((m) => m.id));
      const sanitizedMembers: SiblingMember[] = body.members.map((m, idx) => {
        const id = (m.id || '').trim() || `sib-${Date.now()}-${idx}`;
        const name = (m.name || '').trim() || `Sibling ${idx + 1}`;
        const nickname = (m.nickname || m.name || '').trim() || name;
        const email = (m.email || '').trim();
        const role =
          id === portfolio.creatorId ? ('creator' as const) : ('member' as const);
        return { id, name, nickname, email, role };
      });

      if (!sanitizedMembers.some((m) => m.id === portfolio.creatorId)) {
        return res.status(400).json({
          error: 'Portfolio Creator cannot be removed from the sibling roster.',
        });
      }

      const newlyAdded = sanitizedMembers.filter((m) => !existingIds.has(m.id));
      portfolio.members = sanitizedMembers;

      if (newlyAdded.length > 0) {
        for (const bill of portfolio.bills) {
          if (bill.splitMode === 'custom') {
            bill.customShares = bill.customShares ?? {};
            for (const added of newlyAdded) {
              if (bill.customShares[added.id] === undefined) {
                bill.customShares[added.id] = 0;
              }
            }
          }
        }
      }
      detailsEdited = true;
    }

    if (typeof body.dailyRemindersEnabled === 'boolean') {
      for (const bill of portfolio.bills) {
        bill.dailyRemindersEnabled = body.dailyRemindersEnabled;
      }
    }

    if (body.addMember && body.addMember.name?.trim()) {
      const newMember: SiblingMember = {
        id: `sib-${Date.now()}`,
        name: body.addMember.name.trim(),
        nickname: (body.addMember.nickname ?? body.addMember.name).trim(),
        email: (body.addMember.email ?? '').trim(),
        role: 'member',
      };
      portfolio.members.push(newMember);
      for (const bill of portfolio.bills) {
        if (bill.splitMode === 'custom') {
          bill.customShares = bill.customShares ?? {};
          bill.customShares[newMember.id] =
            typeof body.addMember.customShareAmount === 'number'
              ? Math.max(0, body.addMember.customShareAmount)
              : 0;
          bill.totalExpectedAmount = Object.values(bill.customShares).reduce(
            (sum, v) => sum + v,
            0
          );
        }
      }
    }

    if (detailsEdited) {
      const creator =
        portfolio.members.find((m) => m.id === portfolio.creatorId)?.nickname ??
        'Creator';
      db.messages.push({
        id: `msg-${Date.now()}-edit`,
        portfolioId: portfolio.id,
        senderId: 'system',
        senderName: 'HatingKapatid',
        senderRole: 'system',
        text: `Creator ${creator} updated portfolio settings for "${portfolio.title}" (${portfolio.billingCycle}).`,
        createdAt: new Date().toISOString(),
      });
    }

    await saveDb(db);
    return res.json({ portfolio, db });
  });

  // Update individual bill settings (e.g., daily reminders toggle, instructions, dueDate)
  app.patch('/api/bills/:billId', async (req, res) => {
    const db = await loadDb();
    const found = findBillInDb(db.portfolios, req.params.billId);
    if (!found) {
      return res.status(404).json({ error: 'Bill not found.' });
    }
    const { portfolio, bill } = found;
    if (portfolio.retired) {
      return res.status(409).json({
        error: 'This portfolio is retired and archived as read-only.',
      });
    }
    const body = req.body as {
      actingSiblingId?: string;
      dailyRemindersEnabled?: boolean;
      paymentInstructions?: string;
      dueDate?: string;
    };

    if (body.actingSiblingId && body.actingSiblingId !== portfolio.creatorId) {
      return res.status(403).json({
        error: 'Only the Portfolio Creator can update bill settings.',
      });
    }

    if (typeof body.dailyRemindersEnabled === 'boolean') {
      bill.dailyRemindersEnabled = body.dailyRemindersEnabled;
    }
    if (typeof body.paymentInstructions === 'string' && body.paymentInstructions.trim()) {
      bill.paymentInstructions = body.paymentInstructions.trim();
    }
    if (typeof body.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate)) {
      bill.dueDate = body.dueDate;
    }

    await saveDb(db);
    return res.json({ bill, portfolio, db });
  });

  // Post a message to portfolio chat & invoke Payment Verification & Reactive Help Agent
  app.post('/api/portfolios/:id/messages', async (req, res) => {
    try {
      const db = await loadDb();
      const portfolio = db.portfolios.find((p) => p.id === req.params.id);
      if (!portfolio) {
        return res.status(404).json({ error: 'Portfolio not found.' });
      }
      if (portfolio.retired) {
        return res.status(409).json({
          error: 'This portfolio is retired and archived as read-only.',
        });
      }

      const body = req.body as {
        senderId?: string;
        text?: string;
        imageBase64?: string;
      };

      const text = (body.text ?? '').trim();
      const imageBase64 = body.imageBase64?.trim();

      if (!text && !imageBase64) {
        return res
          .status(400)
          .json({ error: 'Message text or receipt image is required.' });
      }

      const sender =
        portfolio.members.find((m) => m.id === body.senderId) ?? portfolio.members[0];

      let imageUrl: string | undefined;
      if (imageBase64) {
        imageUrl = await saveUploadedImage(imageBase64, 'proof');
      }

      const userMessage: ChatMessage = {
        id: `msg-${Date.now()}`,
        portfolioId: portfolio.id,
        senderId: sender.id,
        senderName: sender.nickname,
        senderRole: sender.role,
        text,
        imageUrl,
        createdAt: new Date().toISOString(),
      };

      db.messages.push(userMessage);

      const workspaceAccessToken = getGoogleAccessToken(req);

      const agentResult = await processPortfolioChatMessage({
        db,
        portfolio,
        sender,
        userMessage,
        workspaceAccessToken,
      });

      if (agentResult.submission) {
        db.submissions.unshift(agentResult.submission);
      }
      if (agentResult.agentReply) {
        db.messages.push(agentResult.agentReply);
      }

      await saveDb(db);

      return res.status(201).json({
        intent: agentResult.intent,
        userMessage,
        submission: agentResult.submission ?? null,
        agentReply: agentResult.agentReply ?? null,
        db,
      });
    } catch (err) {
      console.error('Chat processing error:', err);
      return res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Payment Verification Agent failed to process message.',
      });
    }
  });

  // Creator approves, edits & approves (including bill assignment), or rejects a submission
  app.post('/api/submissions/:id/review', async (req, res) => {
    const db = await loadDb();
    const submission = db.submissions.find((s) => s.id === req.params.id);
    if (!submission) {
      return res.status(404).json({ error: 'Submission not found.' });
    }
    const portfolio = db.portfolios.find((p) => p.id === submission.portfolioId);
    if (!portfolio) {
      return res.status(404).json({ error: 'Portfolio not found.' });
    }
    if (portfolio.retired) {
      return res.status(409).json({
        error: 'This portfolio is retired and archived as read-only.',
      });
    }

    const body = req.body as {
      actingSiblingId?: string;
      action?: 'approve' | 'edit_approve' | 'reject';
      approvedAmount?: number;
      referenceNumber?: string;
      billId?: string;
      rejectionReason?: string;
    };

    const acting = portfolio.members.find((m) => m.id === body.actingSiblingId);
    if (!acting || acting.id !== portfolio.creatorId) {
      return res.status(403).json({
        error: 'Only the Portfolio Creator can approve or reject submissions.',
      });
    }

    if (body.action === 'reject') {
      const reason = (body.rejectionReason ?? '').trim();
      if (!reason) {
        return res.status(400).json({
          error: 'A rejection reason is required when rejecting a submission.',
        });
      }
      submission.status = 'REJECTED';
      submission.rejectionReason = reason;
      submission.reviewedBy = acting.nickname;
      submission.reviewedAt = new Date().toISOString();

      db.messages.push({
        id: `msg-${Date.now()}-reject`,
        portfolioId: portfolio.id,
        billId: submission.billId,
        senderId: 'system',
        senderName: acting.nickname,
        senderRole: 'system',
        submissionId: submission.id,
        text: `Creator ${acting.nickname} rejected ${submission.siblingName}'s submission (${formatCurrency(
          submission.extracted.amount ?? 0,
          portfolio.currency
        )}): ${reason}`,
        createdAt: new Date().toISOString(),
      });
    } else if (body.action === 'approve' || body.action === 'edit_approve') {
      const finalAmount =
        body.action === 'edit_approve' && typeof body.approvedAmount === 'number'
          ? body.approvedAmount
          : submission.extracted.amount ?? 0;

      if (!Number.isFinite(finalAmount) || finalAmount <= 0) {
        return res.status(400).json({
          error: 'Approved amount must be greater than zero.',
        });
      }

      if (body.action === 'edit_approve') {
        if (typeof body.referenceNumber === 'string') {
          submission.extracted.referenceNumber = body.referenceNumber.trim() || null;
        }
        if (typeof body.billId === 'string' && body.billId.trim()) {
          const targetBill = portfolio.bills.find((b) => b.id === body.billId);
          if (!targetBill) {
            return res.status(400).json({
              error: 'Selected bill does not belong to this portfolio.',
            });
          }
          submission.billId = targetBill.id;
          submission.billTitle = targetBill.title;
          submission.extracted.matchedBillId = targetBill.id;
        }
      }

      submission.status = 'APPROVED';
      submission.approvedAmount = finalAmount;
      submission.reviewedBy = acting.nickname;
      submission.reviewedAt = new Date().toISOString();

      const billLabel = submission.billTitle ? ` for ${submission.billTitle}` : '';
      db.messages.push({
        id: `msg-${Date.now()}-approve`,
        portfolioId: portfolio.id,
        billId: submission.billId,
        senderId: 'system',
        senderName: acting.nickname,
        senderRole: 'system',
        submissionId: submission.id,
        text: `Creator ${acting.nickname} approved ${submission.siblingName}'s payment of ${formatCurrency(
          finalAmount,
          portfolio.currency
        )}${billLabel}.`,
        createdAt: new Date().toISOString(),
      });
    } else {
      return res.status(400).json({ error: 'Invalid review action.' });
    }

    await saveDb(db);
    return res.json({ submission, db });
  });

  // Upload bill statement, receipt, or forwarded email text to portfolio knowledge base
  app.post('/api/portfolios/:id/documents', async (req, res) => {
    const db = await loadDb();
    const portfolio = db.portfolios.find((p) => p.id === req.params.id);
    if (!portfolio) {
      return res.status(404).json({ error: 'Portfolio not found.' });
    }
    if (portfolio.retired) {
      return res.status(409).json({
        error: 'This portfolio is retired and archived as read-only.',
      });
    }

    const body = req.body as {
      title?: string;
      docType?: KnowledgeDoc['docType'];
      billId?: string;
      content?: string;
      fileName?: string;
      uploadedBy?: string;
    };

    const title = (body.title ?? '').trim();
    const content = (body.content ?? '').trim();
    if (!title || !content) {
      return res.status(400).json({
        error: 'Document title and content are required.',
      });
    }

    const validBillId =
      body.billId && portfolio.bills.some((b) => b.id === body.billId)
        ? body.billId
        : undefined;

    const doc: KnowledgeDoc = {
      id: `doc-${Date.now()}`,
      portfolioId: portfolio.id,
      billId: validBillId,
      title,
      docType: body.docType ?? 'utility_bill',
      content: content.slice(0, 12000),
      fileName: body.fileName?.trim(),
      uploadedBy: body.uploadedBy?.trim() || 'Ate Mara',
      createdAt: new Date().toISOString(),
    };

    db.knowledgeDocs.unshift(doc);
    await saveDb(db);
    return res.status(201).json({ doc, db });
  });

  // What tapping Send would do. Changes nothing.
  app.get('/api/portfolios/:id/nudge-preview', async (req, res) => {
    const db = await loadDb();
    const portfolio = db.portfolios.find((p) => p.id === req.params.id);
    if (!portfolio || res.locals.member.memberId !== portfolio.creatorId) {
      return res.status(403).json({ error: 'Only the Portfolio Creator can nudge.' });
    }
    const preview: { name: string; email: string | null; subject: string; body: string }[] = [];
    await runNudgeForPortfolio({ db, portfolioId: portfolio.id, source: 'manual', emails: await memberEmails(), preview });
    res.json(preview);
  });

  // The creator searches their own inbox for an incoming payment. Nothing is stored.
  app.post('/api/submissions/:id/cross-check', async (req, res) => {
    const db = await loadDb();
    const submission = db.submissions.find((s) => s.id === req.params.id);
    const portfolio = db.portfolios.find((p) => p.id === submission?.portfolioId);
    if (!submission || !portfolio || res.locals.member.memberId !== portfolio.creatorId) {
      return res.status(403).json({ error: 'Only the Portfolio Creator can check this.' });
    }
    const accessToken = getGoogleAccessToken(req);
    if (!accessToken) return res.status(400).json({ error: 'Connect Gmail in Connectors first.' });
    const result = await runScopedGmailCrossCheck({
      accessToken,
      portfolio,
      extracted: { ...submission.extracted },
      bill: portfolio.bills.find((b) => b.id === submission.billId),
      payerName: submission.siblingName,
    });
    res.json({ matched: result.matched, note: result.summaryNote });
  });

  // Manual Creator "Nudge Unpaid" button
  app.post('/api/portfolios/:id/nudge', async (req, res) => {
    const db = await loadDb();
    const portfolio = db.portfolios.find((p) => p.id === req.params.id);
    if (!portfolio) {
      return res.status(404).json({ error: 'Portfolio not found.' });
    }
    if (portfolio.retired) {
      return res.status(409).json({
        error: 'Reminders are paused because this portfolio is retired.',
      });
    }

    const body = req.body as {
      actingSiblingId?: string;
      sendEmails?: boolean;
    };

    if (body.actingSiblingId && body.actingSiblingId !== portfolio.creatorId) {
      return res.status(403).json({
        error: 'Only the Portfolio Creator can nudge unpaid siblings.',
      });
    }

    const token = getGoogleAccessToken(req);
    const emails = await memberEmails();
    const result = await runNudgeForPortfolio({
      emails,
      db,
      portfolioId: portfolio.id,
      source: 'manual',
      workspaceAccessToken: token,
      sendEmails: Boolean(body.sendEmails),
    });

    if (result.nudgesSent === 0) {
      return res.status(400).json({
        error:
          'No eligible unpaid siblings right now (all balances are covered or within the 24-hour reminder cooldown).',
      });
    }

    await saveDb(db);
    return res.json({ ...result, db });
  });

  // Trigger Daily 9:00 AM Reminder Cron manually or for verification
  app.post('/api/cron/daily-reminders', async (req, res) => {
    const token = getGoogleAccessToken(req);
    const summary = await runDailyReminderCron(token, false) // Emails go out only from the previewed Send.;
    const db = await loadDb();
    return res.json({ summary, db });
  });

  // Sync a specific bill's due date to Google Calendar
  app.post('/api/bills/:billId/calendar-sync', async (req, res) => {
    const token = getGoogleAccessToken(req);
    if (!token) {
      return res.status(401).json({
        error: 'Please sign in with Google first to sync due dates to Google Calendar.',
      });
    }

    const db = await loadDb();
    const found = findBillInDb(db.portfolios, req.params.billId);
    if (!found) {
      return res.status(404).json({ error: 'Bill not found.' });
    }

    const result = await createGoogleCalendarDueEvent({
      accessToken: token,
      bill: found.bill,
      portfolio: found.portfolio,
    });

    if (!result.ok) {
      return res.status(502).json({ error: result.error });
    }

    found.bill.calendarSyncedAt = new Date().toISOString();
    await saveDb(db);
    return res.json({
      ok: true,
      htmlLink: result.htmlLink,
      bill: found.bill,
      portfolio: found.portfolio,
      db,
    });
  });

  // Download universal .ics calendar file for a specific bill due date
  app.get('/api/bills/:billId/calendar.ics', async (req, res) => {
    const db = await loadDb();
    const found = findBillInDb(db.portfolios, req.params.billId);
    if (!found) {
      return res.status(404).json({ error: 'Bill not found.' });
    }
    const ics = generateIcsEvent(found.bill, found.portfolio);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${found.bill.id}-due-date.ics"`
    );
    return res.send(ics);
  });

  // Fetch recent payment/bill emails from connected Gmail to import into Knowledge Base
  app.get('/api/gmail/recent-receipts', async (req, res) => {
    const token = getGoogleAccessToken(req);
    if (!token) {
      return res.status(401).json({
        error: 'Connect Google Workspace (Gmail) first to scan recent payment receipts.',
      });
    }

    try {
      const q =
        '(Meralco OR PLDT OR Maynilad OR Converge OR GCash OR Maya OR BPI OR receipt OR bill OR statement) newer_than:30d';
      const listUrl = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
      listUrl.searchParams.set('q', q);
      listUrl.searchParams.set('maxResults', '6');

      const listRes = await fetch(listUrl.toString(), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!listRes.ok) {
        return res
          .status(listRes.status)
          .json({ error: 'Unable to list Gmail messages.' });
      }
      const listData = (await listRes.json()) as {
        messages?: Array<{ id: string }>;
      };

      const items = await Promise.all(
        (listData.messages ?? []).slice(0, 6).map(async (m) => {
          const msgUrl = new URL(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}`
          );
          msgUrl.searchParams.set('format', 'metadata');
          msgUrl.searchParams.append('metadataHeaders', 'Subject');
          msgUrl.searchParams.append('metadataHeaders', 'From');
          msgUrl.searchParams.append('metadataHeaders', 'Date');

          const msgRes = await fetch(msgUrl.toString(), {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (!msgRes.ok) return null;
          const detail = (await msgRes.json()) as {
            id: string;
            snippet?: string;
            payload?: { headers?: Array<{ name: string; value: string }> };
          };
          const headers = detail.payload?.headers ?? [];
          return {
            id: detail.id,
            subject:
              headers.find((h) => h.name.toLowerCase() === 'subject')?.value ??
              'Payment / Bill Email',
            from:
              headers.find((h) => h.name.toLowerCase() === 'from')?.value ?? '',
            date:
              headers.find((h) => h.name.toLowerCase() === 'date')?.value ?? '',
            snippet: detail.snippet ?? '',
          };
        })
      );

      return res.json({ items: items.filter(Boolean) });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to fetch Gmail receipts.',
      });
    }
  });

  // Create or resend a referral code invite for an unregistered email (Creator-only)
  app.post('/api/invites', async (req, res) => {
    try {
      const db = await loadDb();
      const body = (req.body ?? {}) as {
        actingSiblingId?: string;
        portfolioId?: string;
        email?: string;
        recipientName?: string;
        sendEmail?: boolean;
      };

      const portfolio = db.portfolios.find((p) => p.id === body.portfolioId);
      if (!portfolio) {
        return res.status(404).json({ error: 'Portfolio not found.' });
      }
      if (portfolio.retired) {
        return res.status(409).json({
          error: 'Cannot send invites from a retired portfolio.',
        });
      }
      if (!body.actingSiblingId || body.actingSiblingId !== portfolio.creatorId) {
        return res.status(403).json({
          error: 'Only the Portfolio Creator can send registration invites.',
        });
      }

      const rawEmail = body.email ?? '';
      const email = normalizeEmail(rawEmail);
      if (!isValidEmailAddress(email)) {
        return res.status(400).json({ error: 'Please provide a valid email address.' });
      }

      const alreadyRegistered = db.registeredAccounts.some(
        (acct) => normalizeEmail(acct.email) === email
      );
      if (alreadyRegistered) {
        return res.status(409).json({
          error: 'This email is already registered to HatingKapatid.',
        });
      }

      const creator =
        portfolio.members.find((m) => m.id === portfolio.creatorId) ??
        portfolio.members[0];
      const recipientName = (body.recipientName ?? '').trim();

      let invite = db.referralInvites.find(
        (inv) => inv.status === 'pending' && normalizeEmail(inv.email) === email
      );

      if (invite) {
        if (recipientName) {
          invite.recipientName = recipientName;
        }
        invite.portfolioId = portfolio.id;
        invite.invitedBySiblingId = creator.id;
        invite.invitedByName = creator.nickname || creator.name;
      } else {
        const existingCodes = new Set(db.referralInvites.map((inv) => inv.code));
        invite = {
          id: `inv-${Date.now()}`,
          code: generateReferralCode(existingCodes),
          email,
          recipientName,
          portfolioId: portfolio.id,
          invitedBySiblingId: creator.id,
          invitedByName: creator.nickname || creator.name,
          status: 'pending',
          emailSentViaGmail: false,
          createdAt: new Date().toISOString(),
        };
        db.referralInvites.unshift(invite);
      }

      const invitePath = `/?invite=${encodeURIComponent(invite.code)}&email=${encodeURIComponent(invite.email)}`;
      const inviteUrl = `${getSafeOrigin(req)}${invitePath}`;

      const token = getGoogleAccessToken(req);
      let emailSentViaGmail = false;
      let gmailError: string | undefined;

      if (token && body.sendEmail !== false) {
        const sendRes = await sendGmailReferralInviteEmail({
          accessToken: token,
          toEmail: invite.email,
          toName: invite.recipientName,
          inviterName: invite.invitedByName,
          portfolioTitle: portfolio.title,
          referralCode: invite.code,
          inviteUrl,
        });
        emailSentViaGmail = sendRes.ok;
        if (sendRes.ok) {
          invite.emailSentViaGmail = true;
        } else {
          gmailError = sendRes.error;
        }
      }

      await saveDb(db);
      return res.status(201).json({
        invite,
        invitePath,
        inviteUrl,
        emailSentViaGmail,
        gmailError,
        db,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to create invite.',
      });
    }
  });

  // Lookup referral invite metadata by code
  app.get('/api/invites/:code', async (req, res) => {
    const db = await loadDb();
    const code = (req.params.code ?? '').trim().toUpperCase();
    if (!code) {
      return res.status(400).json({ error: 'Referral code is required.' });
    }
    const invite = db.referralInvites.find((inv) => inv.code.toUpperCase() === code);
    if (!invite) {
      return res.status(404).json({ error: 'Invalid or unknown referral code.' });
    }
    if (invite.status === 'accepted') {
      return res.status(409).json({
        error: 'This referral code has already been used to register.',
      });
    }
    const portfolio = db.portfolios.find((p) => p.id === invite.portfolioId);
    return res.json({
      invite: {
        ...invite,
        portfolioTitle: portfolio?.title ?? 'Household Portfolio',
      },
    });
  });

  // Complete registration using a single-use referral code
  app.post('/api/register', async (req, res) => {
    try {
      const db = await loadDb();
      const body = (req.body ?? {}) as {
        code?: string;
        email?: string;
        name?: string;
        nickname?: string;
      };

      const code = (body.code ?? '').trim().toUpperCase();
      const email = normalizeEmail(body.email ?? '');
      const name = (body.name ?? '').trim();
      const nickname = (body.nickname ?? '').trim() || name;

      if (!code) {
        return res.status(400).json({ error: 'Referral code is required.' });
      }
      if (!isValidEmailAddress(email)) {
        return res.status(400).json({ error: 'A valid email address is required.' });
      }
      if (!name) {
        return res.status(400).json({ error: 'Full name is required to register.' });
      }

      const invite = db.referralInvites.find((inv) => inv.code.toUpperCase() === code);
      if (!invite) {
        return res.status(404).json({ error: 'Invalid referral code.' });
      }
      if (invite.status !== 'pending') {
        return res.status(409).json({
          error: 'This referral code has already been redeemed.',
        });
      }
      if (normalizeEmail(invite.email) !== email) {
        return res.status(400).json({
          error: `Email must match the invited address (${invite.email}).`,
        });
      }

      const alreadyRegistered = db.registeredAccounts.some(
        (acct) => normalizeEmail(acct.email) === email
      );
      if (alreadyRegistered) {
        return res.status(409).json({
          error: 'This email is already registered to HatingKapatid.',
        });
      }

      const nowIso = new Date().toISOString();
      const account: RegisteredAccount = {
        id: `acct-${Date.now()}`,
        email,
        name,
        nickname,
        referralCodeUsed: invite.code,
        registeredAt: nowIso,
      };

      invite.status = 'accepted';
      invite.acceptedAt = nowIso;
      db.registeredAccounts.unshift(account);

      await saveDb(db);
      return res.status(201).json({ account, invite, db });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to complete registration.',
      });
    }
  });

  // Mount Vite dev middleware or serve static build
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    // Vercel gives built files a fixed modification time, so ETags can match across
    // deployments. Never revalidate index.html; hashed assets can be cached forever.
    app.use('/assets', express.static(path.join(distDir, 'assets'), { immutable: true, maxAge: '1y' }));
    app.use('/assets', (_req, res) => void res.status(404).end());
    app.use(express.static(distDir, { index: false, etag: false, lastModified: false }));
    app.get('*', async (_req, res) => {
      res.set('Cache-Control', 'no-store').sendFile(path.resolve(distDir, 'index.html'), { etag: false, lastModified: false });
    });
  }

  startDailyReminderScheduler();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HatingKapatid server listening on http://localhost:${PORT}`);
  });
}

void bootstrap();
import fs from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AppDatabase,
  Portfolio,
  SiblingMember,
} from '../shared/types';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

function isoHoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
}

function dateDaysFromNow(days: number): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export function createSeedDatabase(): AppDatabase {
  const members: SiblingMember[] = [
    {
      id: 'sib-mara',
      name: 'Mara Santos',
      nickname: 'Ate Mara',
      email: 'mara.santos@household.local',
      role: 'creator',
    },
    {
      id: 'sib-paolo',
      name: 'Paolo Santos',
      nickname: 'Kuya Paolo',
      email: 'paolo.santos@household.local',
      role: 'member',
    },
    {
      id: 'sib-bea',
      name: 'Bea Santos',
      nickname: 'Bunso Bea',
      email: 'bea.santos@household.local',
      role: 'member',
    },
  ];

  const portfolios: Portfolio[] = [
    {
      id: 'port-nov-household',
      title: 'November 2026 House Bills',
      billingCycle: 'Nov 2026',
      currency: 'PHP',
      creatorId: 'sib-mara',
      members,
      createdAt: isoHoursAgo(240),
      bills: [
        {
          id: 'bill-meralco',
          portfolioId: 'port-nov-household',
          title: 'Meralco Electricity',
          category: 'electricity',
          dueDate: dateDaysFromNow(1),
          splitMode: 'fixed',
          totalExpectedAmount: 6300,
          paymentInstructions:
            'GCash 0917-555-0192 (Mara S.) or BPI #3091-4412-08. Drop screenshot or ref # in chat.',
          dailyRemindersEnabled: true,
          createdAt: isoHoursAgo(168),
        },
        {
          id: 'bill-pldt',
          portfolioId: 'port-nov-household',
          title: 'PLDT Home Fiber 2699',
          category: 'internet',
          dueDate: dateDaysFromNow(6),
          splitMode: 'custom',
          totalExpectedAmount: 2699,
          customShares: {
            'sib-mara': 850,
            'sib-paolo': 1049,
            'sib-bea': 800,
          },
          paymentInstructions:
            'Maya 0917-555-0192 (Mara S.). Kuya Paolo pays extra ₱200 for home office static IP.',
          dailyRemindersEnabled: true,
          createdAt: isoHoursAgo(140),
        },
        {
          id: 'bill-water',
          portfolioId: 'port-nov-household',
          title: 'Maynilad Water',
          category: 'water',
          dueDate: dateDaysFromNow(-1),
          splitMode: 'fixed',
          totalExpectedAmount: 900,
          paymentInstructions: 'GCash 0917-555-0192 (Mara S.)',
          dailyRemindersEnabled: true,
          createdAt: isoHoursAgo(240),
        },
      ],
    },
    {
      id: 'port-groceries',
      title: 'Weekend Groceries & Misc',
      billingCycle: 'Week 4 Nov',
      currency: 'PHP',
      creatorId: 'sib-mara',
      members,
      createdAt: isoHoursAgo(72),
      bills: [
        {
          id: 'bill-groceries',
          portfolioId: 'port-groceries',
          title: 'S&R & Palengke Groceries',
          category: 'groceries',
          dueDate: dateDaysFromNow(4),
          splitMode: 'fixed',
          totalExpectedAmount: 3600,
          paymentInstructions:
            'Cash handoff at home or GCash 0917-555-0192. Cash notes are fine for palengke runs.',
          dailyRemindersEnabled: false,
          createdAt: isoHoursAgo(72),
        },
      ],
    },
  ];

  return {
    lastCronRunAt: isoHoursAgo(14),
    portfolios,
    submissions: [
      {
        id: 'sub-meralco-mara',
        portfolioId: 'port-nov-household',
        billId: 'bill-meralco',
        billTitle: 'Meralco Electricity',
        siblingId: 'sib-mara',
        siblingName: 'Ate Mara',
        messageId: 'msg-101',
        status: 'APPROVED',
        proofText: 'Covered my ₱2,100 share for Meralco directly on Meralco Online.',
        approvedAmount: 2100,
        reviewedBy: 'Ate Mara',
        reviewedAt: isoHoursAgo(46),
        extracted: {
          amount: 2100,
          currency: 'PHP',
          payerName: 'Mara Santos',
          paidAt: dateDaysFromNow(-2),
          referenceNumber: 'MRL-884120',
          paymentChannel: 'Meralco Online / BPI',
          matchedBillId: 'bill-meralco',
          confidenceScore: 0.98,
          clarityNotes: 'Clear biller reference and exact share for Meralco Electricity.',
        },
        emailCheck: {
          emailConnected: false,
          checked: false,
          matched: false,
          checkedAt: isoHoursAgo(48),
          summaryNote: 'Inbox cross-check not connected during submission.',
        },
        flagReasons: [],
        createdAt: isoHoursAgo(48),
      },
      {
        id: 'sub-meralco-paolo',
        portfolioId: 'port-nov-household',
        billId: 'bill-meralco',
        billTitle: 'Meralco Electricity',
        siblingId: 'sib-paolo',
        siblingName: 'Kuya Paolo',
        messageId: 'msg-103',
        status: 'PENDING_APPROVAL',
        proofText: 'Sent ₱2,100 for Meralco via GCash just now! Ref #9024188123',
        extracted: {
          amount: 2100,
          currency: 'PHP',
          payerName: 'Paolo Santos',
          paidAt: dateDaysFromNow(0),
          referenceNumber: '9024188123',
          paymentChannel: 'GCash',
          matchedBillId: 'bill-meralco',
          confidenceScore: 0.94,
          clarityNotes: 'Clear amount, channel, and GCash reference number for Meralco Electricity.',
        },
        emailCheck: {
          emailConnected: false,
          checked: false,
          matched: false,
          checkedAt: isoHoursAgo(3),
          summaryNote: 'Connect Gmail in Connectors to cross-check future digital proofs.',
        },
        flagReasons: [],
        createdAt: isoHoursAgo(3),
      },
      {
        id: 'sub-pldt-bea-flagged',
        portfolioId: 'port-nov-household',
        billId: 'bill-pldt',
        billTitle: 'PLDT Home Fiber 2699',
        siblingId: 'sib-bea',
        siblingName: 'Bunso Bea',
        messageId: 'msg-202',
        status: 'FLAGGED',
        proofText: 'Transferred 800 earlier for PLDT wifi, di ko mahanap ref number',
        extracted: {
          amount: 800,
          currency: 'PHP',
          payerName: 'Bea Santos',
          paidAt: dateDaysFromNow(0),
          referenceNumber: null,
          paymentChannel: 'Bank transfer',
          matchedBillId: 'bill-pldt',
          confidenceScore: 0.72,
          clarityNotes: 'Digital transfer claimed for PLDT Home Fiber without reference number.',
        },
        emailCheck: {
          emailConnected: false,
          checked: false,
          matched: false,
          checkedAt: isoHoursAgo(6),
          summaryNote: 'Inbox cross-check not connected.',
        },
        flagReasons: ['No reference number detected on digital payment proof.'],
        createdAt: isoHoursAgo(6),
      },
      {
        id: 'sub-water-mara',
        portfolioId: 'port-nov-household',
        billId: 'bill-water',
        billTitle: 'Maynilad Water',
        siblingId: 'sib-mara',
        siblingName: 'Ate Mara',
        messageId: 'msg-301',
        status: 'APPROVED',
        proofText: 'Paid ₱300 share for Maynilad Water',
        approvedAmount: 300,
        reviewedBy: 'Ate Mara',
        reviewedAt: isoHoursAgo(70),
        extracted: {
          amount: 300,
          currency: 'PHP',
          payerName: 'Mara Santos',
          paidAt: dateDaysFromNow(-3),
          referenceNumber: 'MYN-1102',
          paymentChannel: 'GCash',
          matchedBillId: 'bill-water',
          confidenceScore: 0.97,
          clarityNotes: 'Clear',
        },
        emailCheck: {
          emailConnected: false,
          checked: false,
          matched: false,
          checkedAt: isoHoursAgo(72),
          summaryNote: 'Not connected',
        },
        flagReasons: [],
        createdAt: isoHoursAgo(72),
      },
      {
        id: 'sub-water-paolo',
        portfolioId: 'port-nov-household',
        billId: 'bill-water',
        billTitle: 'Maynilad Water',
        siblingId: 'sib-paolo',
        siblingName: 'Kuya Paolo',
        messageId: 'msg-301',
        status: 'APPROVED',
        proofText: 'Paid ₱300 GCash for Maynilad ref 445190',
        approvedAmount: 300,
        reviewedBy: 'Ate Mara',
        reviewedAt: isoHoursAgo(60),
        extracted: {
          amount: 300,
          currency: 'PHP',
          payerName: 'Paolo Santos',
          paidAt: dateDaysFromNow(-3),
          referenceNumber: '445190',
          paymentChannel: 'GCash',
          matchedBillId: 'bill-water',
          confidenceScore: 0.96,
          clarityNotes: 'Clear',
        },
        emailCheck: {
          emailConnected: false,
          checked: false,
          matched: false,
          checkedAt: isoHoursAgo(62),
          summaryNote: 'Not connected',
        },
        flagReasons: [],
        createdAt: isoHoursAgo(62),
      },
      {
        id: 'sub-water-bea',
        portfolioId: 'port-nov-household',
        billId: 'bill-water',
        billTitle: 'Maynilad Water',
        siblingId: 'sib-bea',
        siblingName: 'Bunso Bea',
        messageId: 'msg-301',
        status: 'APPROVED',
        proofText: 'Handed ₱300 cash to Ate Mara for Maynilad',
        approvedAmount: 300,
        reviewedBy: 'Ate Mara',
        reviewedAt: isoHoursAgo(50),
        extracted: {
          amount: 300,
          currency: 'PHP',
          payerName: 'Bea Santos',
          paidAt: dateDaysFromNow(-2),
          referenceNumber: null,
          paymentChannel: 'Cash handoff',
          matchedBillId: 'bill-water',
          confidenceScore: 0.91,
          clarityNotes: 'Offline cash payment verified by creator.',
        },
        emailCheck: {
          emailConnected: false,
          checked: false,
          matched: false,
          checkedAt: isoHoursAgo(52),
          summaryNote: 'Offline cash payment',
        },
        flagReasons: [],
        createdAt: isoHoursAgo(52),
      },
    ],
    messages: [
      {
        id: 'msg-301',
        portfolioId: 'port-nov-household',
        billId: 'bill-water',
        senderId: 'sib-mara',
        senderName: 'Ate Mara',
        senderRole: 'creator',
        text: 'Maynilad Water (₱900 total, ₱300 each) is already settled and approved for all three of us!',
        intent: 'chatter',
        createdAt: isoHoursAgo(49),
      },
      {
        id: 'msg-101',
        portfolioId: 'port-nov-household',
        billId: 'bill-meralco',
        senderId: 'sib-mara',
        senderName: 'Ate Mara',
        senderRole: 'creator',
        text: 'Meralco bill arrived! Total is ₱6,300 (₱2,100 each). I already covered my ₱2,100 share (Ref #MRL-884120). Also added PLDT Home Fiber 2699 (Mara ₱850, Paolo ₱1,049, Bea ₱800) to this portfolio.',
        intent: 'payment_proof',
        submissionId: 'sub-meralco-mara',
        createdAt: isoHoursAgo(48),
      },
      {
        id: 'msg-102',
        portfolioId: 'port-nov-household',
        senderId: 'sib-bea',
        senderName: 'Bunso Bea',
        senderRole: 'member',
        text: 'Noted Ate! Ang taas ng kuryente ngayong buwan haha',
        intent: 'chatter',
        createdAt: isoHoursAgo(36),
      },
      {
        id: 'msg-202',
        portfolioId: 'port-nov-household',
        billId: 'bill-pldt',
        senderId: 'sib-bea',
        senderName: 'Bunso Bea',
        senderRole: 'member',
        text: 'Transferred 800 earlier for PLDT wifi, di ko mahanap ref number',
        intent: 'payment_proof',
        submissionId: 'sub-pldt-bea-flagged',
        createdAt: isoHoursAgo(6),
      },
      {
        id: 'msg-203',
        portfolioId: 'port-nov-household',
        billId: 'bill-pldt',
        senderId: 'agent',
        senderName: 'HatingKapatid Agent',
        senderRole: 'agent',
        cardType: 'verification',
        submissionId: 'sub-pldt-bea-flagged',
        text: 'Flagged for Review (PLDT Home Fiber 2699): ₱800.00 from Bunso Bea (Bank transfer). Reason: No reference number detected on digital payment proof.',
        createdAt: isoHoursAgo(6),
      },
      {
        id: 'msg-103',
        portfolioId: 'port-nov-household',
        billId: 'bill-meralco',
        senderId: 'sib-paolo',
        senderName: 'Kuya Paolo',
        senderRole: 'member',
        text: 'Sent ₱2,100 for Meralco via GCash just now! Ref #9024188123',
        intent: 'payment_proof',
        submissionId: 'sub-meralco-paolo',
        createdAt: isoHoursAgo(3),
      },
      {
        id: 'msg-104',
        portfolioId: 'port-nov-household',
        billId: 'bill-meralco',
        senderId: 'agent',
        senderName: 'HatingKapatid Agent',
        senderRole: 'agent',
        cardType: 'verification',
        submissionId: 'sub-meralco-paolo',
        text: 'Logged — Awaiting Creator Approval (Meralco Electricity): ₱2,100.00 from Kuya Paolo via GCash (Ref: 9024188123). Email cross-check skipped (Gmail not connected).',
        createdAt: isoHoursAgo(3),
      },
      {
        id: 'msg-401',
        portfolioId: 'port-groceries',
        billId: 'bill-groceries',
        senderId: 'sib-mara',
        senderName: 'Ate Mara',
        senderRole: 'creator',
        text: 'Added S&R & Palengke Groceries (₱3,600 total, ₱1,200 each). Drop your GCash proof or cash handoff note here.',
        intent: 'chatter',
        createdAt: isoHoursAgo(24),
      },
    ],
    knowledgeDocs: [
      {
        id: 'doc-meralco-nov',
        portfolioId: 'port-nov-household',
        billId: 'bill-meralco',
        title: 'Meralco Statement — Nov 2026 (CAN 1049-8821-02)',
        docType: 'utility_bill',
        fileName: 'meralco-nov-2026.txt',
        content:
          'Meralco Customer Account Number: 1049-8821-02. Billing Period: Oct 18 - Nov 17, 2026. Consumption: 518 kWh. Total Amount Due: PHP 6,300.00. Due Date: ' +
          dateDaysFromNow(1) +
          '. Late payment fee applies 5 days after due date.',
        uploadedBy: 'Ate Mara',
        createdAt: isoHoursAgo(160),
      },
      {
        id: 'doc-pldt-nov',
        portfolioId: 'port-nov-household',
        billId: 'bill-pldt',
        title: 'PLDT Home Fiber Plan 2699 Statement',
        docType: 'utility_bill',
        fileName: 'pldt-fiber-nov-2026.txt',
        content:
          'PLDT Account #0288-1149-50. Plan Fiber Unli 2699 (base PHP 2,499 + PHP 200 static IP add-on for Kuya Paolo home office). Total Amount Due: PHP 2,699.00. Due Date: ' +
          dateDaysFromNow(6) +
          '.',
        uploadedBy: 'Ate Mara',
        createdAt: isoHoursAgo(135),
      },
      {
        id: 'doc-groceries-nov',
        portfolioId: 'port-groceries',
        billId: 'bill-groceries',
        title: 'S&R + Palengke Shared Groceries Tally',
        docType: 'receipt',
        fileName: 'groceries-tally.txt',
        content:
          'S&R Warehouse receipt: PHP 2,450.00 (rice, cooking oil, laundry detergent, coffee). Weekend Palengke meat & vegetables: PHP 1,150.00. Combined household total: PHP 3,600.00 (PHP 1,200.00 each).',
        uploadedBy: 'Ate Mara',
        createdAt: isoHoursAgo(70),
      },
    ],
    actionLogs: [],
    registeredAccounts: [],
    referralInvites: [],
  };
}

// [key in AppDatabase, table name, newest first]
const COLLECTIONS = [
  ['portfolios', 'portfolios', true],
  ['submissions', 'submissions', true],
  ['messages', 'messages', false],
  ['knowledgeDocs', 'knowledge_docs', true],
  ['actionLogs', 'action_logs', false],
  ['registeredAccounts', 'registered_accounts', true],
  ['referralInvites', 'referral_invites', true],
] as const;

const BUCKET = 'uploads';
let client: SupabaseClient | null = null;

function supabase(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY must be set.');
  client ??= createClient(url, key, { auth: { persistSession: false } });
  return client;
}

// What each loaded database looked like, so saveDb writes only the rows that changed.
const snapshots = new WeakMap<AppDatabase, Map<string, string>>();

type Row = { id: string; data: any };

async function readTable(table: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase().from(table).select('id, data').order('id').range(from, from + 999);
    if (error) throw new Error(`Supabase read failed (${table}): ${error.message}`);
    rows.push(...(data as Row[]));
    if (data.length < 1000) return rows;
  }
}

async function upsert(table: string, rows: Row[], ignoreDuplicates = false) {
  if (!rows.length) return;
  const { error } = await supabase().from(table).upsert(rows, { ignoreDuplicates });
  if (error) throw new Error(`Supabase write failed (${table}): ${error.message}`);
}

export async function loadDb(): Promise<AppDatabase> {
  let meta = await readTable('meta');
  if (!meta.length) {
    // First run: insert the demo data without overwriting anything.
    const seed = createSeedDatabase();
    for (const [key, table] of COLLECTIONS) {
      await upsert(table, (seed[key] as { id: string }[]).map((r) => ({ id: r.id, data: r })), true);
    }
    meta = [{ id: 'cron', data: { lastCronRunAt: seed.lastCronRunAt } }];
    await upsert('meta', meta, true);
  }
  const db = { lastCronRunAt: meta[0].data.lastCronRunAt } as any;
  const snapshot = new Map<string, string>([['meta', JSON.stringify(db.lastCronRunAt)]]);
  await Promise.all(
    COLLECTIONS.map(async ([key, table, newestFirst]) => {
      const rows = await readTable(table);
      for (const r of rows) snapshot.set(`${table}:${r.id}`, JSON.stringify(r.data));
      const at = (r: any) => String(r.createdAt ?? r.registeredAt ?? r.sentAt ?? '');
      db[key] = rows
        .map((r) => r.data)
        .sort((x, y) => (newestFirst ? at(y).localeCompare(at(x)) : at(x).localeCompare(at(y))));
    })
  );
  snapshots.set(db, snapshot);
  return db as AppDatabase;
}

export async function saveDb(db: AppDatabase): Promise<void> {
  const snapshot = snapshots.get(db);
  if (!snapshot) throw new Error('saveDb needs a database returned by loadDb.');
  for (const [key, table] of COLLECTIONS) {
    const changed = (db[key] as { id: string }[]).filter(
      (r) => snapshot.get(`${table}:${r.id}`) !== JSON.stringify(r)
    );
    await upsert(table, changed.map((r) => ({ id: r.id, data: r })));
    for (const r of changed) snapshot.set(`${table}:${r.id}`, JSON.stringify(r));
  }
  if (snapshot.get('meta') !== JSON.stringify(db.lastCronRunAt)) {
    await upsert('meta', [{ id: 'cron', data: { lastCronRunAt: db.lastCronRunAt } }]);
    snapshot.set('meta', JSON.stringify(db.lastCronRunAt));
  }
}

export async function downloadUpload(filename: string): Promise<Buffer | null> {
  const { data, error } = await supabase().storage.from(BUCKET).download(filename);
  return error ? null : Buffer.from(await data.arrayBuffer());
}

export async function saveUploadedImage(base64DataUrl: string, prefix = 'proof'): Promise<string> {
  ensureDirs();
  const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(
    base64DataUrl.trim()
  );
  if (!match) {
    throw new Error('Invalid file format. Please upload a PNG, JPEG, WebP image or a PDF.');
  }
  const mime = match[1];
  const ext =
    mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength > 8 * 1024 * 1024) {
    throw new Error('File exceeds the 8MB upload limit.');
  }
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '');
  const filename = `${safePrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, filename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid upload path.');
  }
  // Local copy is a temporary cache for OCR and Gemini during this request.
  fs.writeFileSync(targetPath, buffer);
  const { error } = await supabase().storage.from(BUCKET).upload(filename, buffer, { contentType: mime });
  if (error) throw new Error(`Receipt upload failed: ${error.message}`);
  return `/api/uploads/${filename}`;
}

export function readUploadedImageAsBase64(imageUrl: string): {
  mimeType: string;
  data: string;
} | null {
  if (!imageUrl.startsWith('/api/uploads/')) return null;
  const filename = path.basename(imageUrl);
  const targetPath = path.resolve(UPLOADS_DIR, filename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) return null;
  if (!fs.existsSync(targetPath)) return null;
  const ext = path.extname(filename).toLowerCase();
  const mimeType =
    ext === '.pdf'
      ? 'application/pdf'
      : ext === '.png'
      ? 'image/png'
      : ext === '.webp'
      ? 'image/webp'
      : 'image/jpeg';
  const data = fs.readFileSync(targetPath).toString('base64');
  return { mimeType, data };
}

import { getBillExpectedTotal } from '../shared/ledger';
import type {
  Bill,
  EmailCrossCheckResult,
  ExtractedProof,
  Portfolio,
} from '../shared/types';

function redactSensitiveDigits(text: string): string {
  // Redact long account/card numbers (>= 11 digits) while keeping shorter reference IDs when needed
  return text.replace(/\b\d{11,19}\b/g, '[REDACTED-ACCT]');
}

export interface GmailSearchParams {
  accessToken: string;
  extracted: ExtractedProof;
  portfolio: Portfolio;
  bill?: Bill | null;
  payerName: string;
}

export async function runScopedGmailCrossCheck(
  params: GmailSearchParams
): Promise<EmailCrossCheckResult> {
  const { accessToken, extracted, bill, payerName } = params;
  const checkedAt = new Date().toISOString();

  // Build narrow, payment-scoped Gmail query
  const terms: string[] = [];
  if (extracted.referenceNumber && extracted.referenceNumber.length >= 4) {
    terms.push(`"${extracted.referenceNumber.replace(/"/g, '')}"`);
  }
  if (extracted.amount !== null && extracted.amount > 0) {
    const rounded = Math.round(extracted.amount);
    terms.push(`${rounded}`);
    terms.push(`"${extracted.amount.toFixed(2)}"`);
  }
  if (extracted.paymentChannel) {
    const cleanChannel = extracted.paymentChannel.replace(/[^a-zA-Z0-9\s]/g, '').trim();
    if (cleanChannel) terms.push(`"${cleanChannel}"`);
  }
  const payerFirst = payerName.split(/\s+/)[0]?.replace(/[^a-zA-Z]/g, '');
  if (payerFirst && payerFirst.length >= 2) {
    terms.push(payerFirst);
  }
  if (bill?.title) {
    const firstWord = bill.title.split(/\s+/)[0]?.replace(/[^a-zA-Z0-9]/g, '');
    if (firstWord && firstWord.length >= 3) {
      terms.push(firstWord);
    }
  }

  const paymentKeywords =
    '(GCash OR Maya OR BPI OR BDO OR UnionBank OR Instapay OR PESONet OR payment OR transfer OR receipt OR confirmation)';
  const scopeFilter = terms.length > 0 ? `(${terms.join(' OR ')})` : '';
  const q = `${paymentKeywords} ${scopeFilter} newer_than:21d`.trim();

  try {
    const listUrl = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
    listUrl.searchParams.set('q', q);
    listUrl.searchParams.set('maxResults', '5');

    const listRes = await fetch(listUrl.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!listRes.ok) {
      await listRes.text();
      return {
        emailConnected: true,
        checked: false,
        matched: false,
        checkedAt,
        summaryNote: `Gmail check skipped (${listRes.status}). Verify Google Workspace session if needed.`,
      };
    }

    const listData = (await listRes.json()) as {
      messages?: Array<{ id: string }>;
    };

    const messageIds = listData.messages ?? [];
    if (messageIds.length === 0) {
      return {
        emailConnected: true,
        checked: true,
        matched: false,
        checkedAt,
        summaryNote:
          'Checked connected Gmail with payment-scoped filters; no matching confirmation email found.',
      };
    }

    // Fetch metadata + snippet ONLY (never full raw bodies for group chat)
    const candidates = await Promise.all(
      messageIds.slice(0, 5).map(async (m) => {
        const msgUrl = new URL(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}`
        );
        msgUrl.searchParams.set('format', 'metadata');
        msgUrl.searchParams.append('metadataHeaders', 'Subject');
        msgUrl.searchParams.append('metadataHeaders', 'From');
        msgUrl.searchParams.append('metadataHeaders', 'Date');

        const msgRes = await fetch(msgUrl.toString(), {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!msgRes.ok) return null;
        return (await msgRes.json()) as {
          id: string;
          snippet?: string;
          payload?: { headers?: Array<{ name: string; value: string }> };
        };
      })
    );

    const amountStr =
      extracted.amount !== null ? String(Math.round(extracted.amount)) : null;
    const refNorm = extracted.referenceNumber
      ?.toUpperCase()
      .replace(/[^A-Z0-9]/g, '');

    for (const msg of candidates) {
      if (!msg) continue;
      const headers = msg.payload?.headers ?? [];
      const subject =
        headers.find((h) => h.name.toLowerCase() === 'subject')?.value ?? '';
      const from =
        headers.find((h) => h.name.toLowerCase() === 'from')?.value ?? '';
      const date =
        headers.find((h) => h.name.toLowerCase() === 'date')?.value ?? '';
      const snippet = msg.snippet ?? '';
      const combined = `${subject} ${snippet}`;
      const combinedUpper = combined.toUpperCase().replace(/[^A-Z0-9]/g, '');

      const refMatches = Boolean(
        refNorm && refNorm.length >= 4 && combinedUpper.includes(refNorm)
      );
      const amountMatches = Boolean(amountStr && combined.includes(amountStr));

      if (refMatches || amountMatches) {
        let matchedRef: string | null = extracted.referenceNumber;
        if (!matchedRef) {
          const refRegex =
            /\b(?:ref(?:erence)?(?:\s*(?:no|id|#))?[:\s#-]*)([A-Z0-9-]{5,18})\b/i;
          const m = refRegex.exec(combined);
          if (m?.[1]) {
            matchedRef = m[1];
          }
        }

        const safeSubject = redactSensitiveDigits(subject).slice(0, 90);
        const safeSender =
          from.replace(/<[^>]+>/g, '').trim().slice(0, 60) || 'Verified sender';

        return {
          emailConnected: true,
          checked: true,
          matched: true,
          checkedAt,
          matchedAmount: extracted.amount ?? bill?.totalExpectedAmount ?? null,
          matchedReference: matchedRef,
          summaryNote: 'A matching payment confirmation was found.',
        };
      }
    }

    return {
      emailConnected: true,
      checked: true,
      matched: false,
      checkedAt,
      summaryNote:
        'Checked recent payment emails; no exact amount or reference match found.',
    };
  } catch (err) {
    return {
      emailConnected: true,
      checked: false,
      matched: false,
      checkedAt,
      summaryNote: `Email cross-check encountered an error: ${err instanceof Error ? err.message : 'Unknown error'}`,
    };
  }
}

type NudgeText = Record<'toName' | 'portfolioTitle' | 'amountFormatted' | 'dueDate' | 'paymentInstructions', string>;

export function buildNudgeEmail({ toName, portfolioTitle, amountFormatted, dueDate, paymentInstructions }: NudgeText) {
  const subject = `[HatingKapatid] Gentle reminder: ${portfolioTitle} (${amountFormatted})`;
  const body = [
    `Hi ${toName},`,
    '',
    `Just a quick, friendly household reminder for "${portfolioTitle}".`,
    `Remaining share: ${amountFormatted}`,
    `Due focus: ${dueDate}`,
    '',
    `Payment instructions: ${paymentInstructions}`,
    '',
    'Once paid, just drop your screenshot or text confirmation in the HatingKapatid portfolio chat.',
    '',
    '— HatingKapatid ("Walang tampuhan sa bayarin")',
  ].join('\r\n');
  return { subject, body };
}

export async function sendGmailNudgeEmail(params: {
  accessToken: string;
  toEmail: string;
  toName: string;
  portfolioTitle: string;
  amountFormatted: string;
  dueDate: string;
  paymentInstructions: string;
}): Promise<{ ok: boolean; error?: string }> {
  const {
    accessToken,
    toEmail,
    toName,
    portfolioTitle,
    amountFormatted,
    dueDate,
    paymentInstructions,
  } = params;

  const { subject, body } = buildNudgeEmail(params);

  const rawMessage = [
    `To: ${toEmail}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    body,
  ].join('\r\n');

  const encoded = Buffer.from(rawMessage)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const res = await fetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw: encoded }),
    }
  );

  if (!res.ok) {
    const text = await res.text();
    return { ok: false, error: `Gmail send failed (${res.status}): ${text}` };
  }
  return { ok: true };
}

export async function createGoogleCalendarDueEvent(params: {
  accessToken: string;
  bill: Bill;
  portfolio: Portfolio;
}): Promise<{ ok: boolean; htmlLink?: string; error?: string }> {
  const { accessToken, bill, portfolio } = params;
  const expected = getBillExpectedTotal(bill, portfolio.members);
  const event = {
    summary: `HatingKapatid Due: ${bill.title}`,
    description: `Portfolio: ${portfolio.title}\nBill: ${bill.title} (${portfolio.currency} ${expected.toFixed(2)})\nPayment instructions: ${bill.paymentInstructions}`,
    start: { date: bill.dueDate },
    end: { date: bill.dueDate },
    reminders: {
      useDefault: false,
      overrides: [
        { method: 'popup', minutes: 1440 },
        { method: 'email', minutes: 2880 },
      ],
    },
  };

  const res = await fetch(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(event),
    }
  );

  if (!res.ok) {
    const text = await res.text();
    return { ok: false, error: `Google Calendar sync failed (${res.status}): ${text}` };
  }
  const data = (await res.json()) as { htmlLink?: string };
  return { ok: true, htmlLink: data.htmlLink };
}

export async function sendGmailReferralInviteEmail(params: {
  accessToken: string;
  toEmail: string;
  toName: string;
  inviterName: string;
  portfolioTitle: string;
  referralCode: string;
  inviteUrl: string;
}): Promise<{ ok: boolean; error?: string }> {
  const {
    accessToken,
    toEmail,
    toName,
    inviterName,
    portfolioTitle,
    referralCode,
    inviteUrl,
  } = params;

  const subject = `[HatingKapatid] You're invited to join "${portfolioTitle}"`;
  const body = [
    `Hi ${toName || 'there'},`,
    '',
    `${inviterName} invited you to register on HatingKapatid for "${portfolioTitle}".`,
    '',
    `Your referral code: ${referralCode}`,
    `Register directly here: ${inviteUrl}`,
    '',
    'Open the link above (or choose "Redeem Referral Code" inside HatingKapatid) to finish registering your email.',
    '',
    '— HatingKapatid ("Walang tampuhan sa bayarin")',
  ].join('\r\n');

  const rawMessage = [
    `To: ${toEmail}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    body,
  ].join('\r\n');

  const encoded = Buffer.from(rawMessage)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const res = await fetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw: encoded }),
    }
  );

  if (!res.ok) {
    const text = await res.text();
    return { ok: false, error: `Gmail invite send failed (${res.status}): ${text}` };
  }
  return { ok: true };
}

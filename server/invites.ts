import { createHash, randomInt } from 'node:crypto';
import type express from 'express';
import { supabase } from './auth';
import { loadDb } from './store';

const ADMIN_MEMBER_ID = 'sib-mara';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function check<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data;
}

export const adminOnly: express.RequestHandler = (_req, res, next) => {
  if (res.locals.member?.role === 'admin') return next();
  res.status(403).json({ error: 'Only the household admin can manage invites.' });
};

export const listInvites: express.RequestHandler = async (_req, res) => {
  const db = await loadDb();
  const rows = check(await supabase().from('household_members').select('member_id, status, user_id')) ?? [];
  const open = check(
    await supabase().from('invites').select('member_id, expires_at')
      .is('used_at', null).is('revoked_at', null).gt('expires_at', new Date().toISOString())
  ) ?? [];
  const names = new Map(db.portfolios.flatMap((p) => p.members).map((m) => [m.id, m.name]));
  rows.forEach((r) => names.has(r.member_id) || names.set(r.member_id, r.member_id));
  names.delete(ADMIN_MEMBER_ID);
  res.json(
    [...names].map(([memberId, name]) => {
      const row = rows.find((r) => r.member_id === memberId);
      return {
        memberId,
        name,
        revoked: row?.status === 'revoked',
        signedIn: Boolean(row?.user_id),
        codeExpiresAt: open.find((i) => i.member_id === memberId)?.expires_at ?? null,
      };
    })
  );
};

async function cancelCodes(memberId: string) {
  check(
    await supabase().from('invites').update({ revoked_at: new Date().toISOString() })
      .eq('member_id', memberId).is('used_at', null).is('revoked_at', null)
  );
}

export const createInvite: express.RequestHandler = async (req, res) => {
  const memberId = String(req.body?.memberId ?? '');
  const db = await loadDb();
  // A code for the admin's own member would hand out approval rights.
  if (memberId === ADMIN_MEMBER_ID || !db.portfolios.some((p) => p.members.some((m) => m.id === memberId))) {
    return res.status(400).json({ error: 'Unknown member.' });
  }
  check(await supabase().from('household_members').upsert({ member_id: memberId, status: 'active' }, { onConflict: 'member_id' }));
  await cancelCodes(memberId);
  const code = Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  check(await supabase().from('invites').insert({ member_id: memberId, code_hash: createHash('sha256').update(code).digest('hex') }));
  res.json({ code: code.match(/.{4}/g)!.join('-') });
};

/** Cancels unused codes. With removeAccess, also blocks the member until a new code is made. */
export const revokeInvite: express.RequestHandler = async (req, res) => {
  const memberId = String(req.body?.memberId ?? '');
  await cancelCodes(memberId);
  if (req.body?.removeAccess && memberId !== ADMIN_MEMBER_ID) {
    check(await supabase().from('household_members').update({ status: 'revoked', user_id: null }).eq('member_id', memberId));
  }
  res.json({ ok: true });
};

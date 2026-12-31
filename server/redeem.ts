import { createHash } from 'node:crypto';
import type express from 'express';
import { supabase } from './auth';

// Per-instance brake only; the real protection is the code being long and random.
const attempts = new Map<string, { count: number; reset: number }>();
function limited(key: string): boolean {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.reset < now) {
    attempts.set(key, { count: 1, reset: now + 15 * 60_000 });
    return false;
  }
  return ++entry.count > 8;
}

export const redeemInvite: express.RequestHandler = async (req, res) => {
  const ip = String(req.headers['x-forwarded-for'] ?? req.ip).split(',')[0];
  if (limited(ip)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  const token = req.headers.authorization?.replace(/^Bearer /, '');
  const { data: auth } = token ? await supabase().auth.getUser(token) : { data: { user: null } };
  if (!auth.user) return res.status(401).json({ error: 'Your session expired. Try the code again.' });

  const code = String(req.body?.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const now = new Date().toISOString();
  // One statement, so two people cannot both use the same code.
  const { data: invite, error } = await supabase()
    .from('invites')
    .update({ used_at: now, used_by: auth.user.id })
    .eq('code_hash', createHash('sha256').update(code).digest('hex'))
    .is('used_at', null)
    .is('revoked_at', null)
    .gt('expires_at', now)
    .select('member_id')
    .maybeSingle();
  if (error) throw new Error(error.message);
  const refused = { error: 'That code is invalid, expired or already used. Ask your admin for a new one.' };
  if (!invite) return res.status(400).json(refused);

  const { data: member, error: bindError } = await supabase()
    .from('household_members')
    .update({ user_id: auth.user.id })
    .eq('member_id', invite.member_id)
    .eq('status', 'active')
    .select('member_id')
    .maybeSingle();
  if (bindError) throw new Error(bindError.message);
  if (!member) return res.status(400).json(refused);
  res.json({ memberId: member.member_id });
};

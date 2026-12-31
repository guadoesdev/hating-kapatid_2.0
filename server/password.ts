import type express from 'express';
import { supabase } from './auth';

export const passwordAddress = (memberId: string) => `${memberId}@users.hatingkapatid.invalid`;

/** Turns a code-only sign-in into a member ID and password account. */
export const setPassword: express.RequestHandler = async (req, res) => {
  const { memberId, role } = res.locals.member;
  const password = String(req.body?.password ?? '');
  if (role === 'admin' || !res.locals.anonymous) {
    return res.status(403).json({ error: 'A password can only be set after signing in with an invite code.' });
  }
  if (password.length < 10 || password.length > 72) {
    return res.status(400).json({ error: 'Use 10 to 72 characters.' });
  }
  const admin = supabase().auth.admin;
  const email = passwordAddress(memberId);

  // A password reset: replace the member's earlier account.
  const { data: list, error: listError } = await admin.listUsers({ perPage: 1000 });
  if (listError) throw new Error(listError.message);
  const old = list.users.find((u) => u.email === email);
  if (old) {
    const { error } = await admin.deleteUser(old.id);
    if (error) throw new Error(error.message);
  }

  const { data, error } = await admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) return res.status(400).json({ error: error?.message ?? 'Could not set the password.' });
  const { error: bindError } = await supabase()
    .from('household_members').update({ user_id: data.user.id }).eq('member_id', memberId);
  if (bindError) throw new Error(bindError.message);
  await admin.deleteUser(res.locals.userId);
  res.json({ memberId });
};

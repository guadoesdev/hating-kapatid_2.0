import type express from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  client ??= createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false },
  });
  return client;
}

// The creator in the seed data. ADMIN_EMAIL always signs in as this member.
const ADMIN_MEMBER_ID = 'sib-mara';

export interface Member {
  memberId: string;
  role: 'admin' | 'member';
}

/**
 * Members are identified by Supabase user ID. A verified Google email is used only
 * to attach a user ID to the row the admin created for that address.
 */
async function findMember(userId: string, googleEmail?: string): Promise<Member | undefined> {
  const email = googleEmail?.toLowerCase();
  if (email && email === process.env.ADMIN_EMAIL?.trim().toLowerCase()) {
    return { memberId: ADMIN_MEMBER_ID, role: 'admin' };
  }
  const table = () => supabase().from('household_members');
  const columns = 'id, member_id, role, status, user_id';
  let { data, error } = await table().select(columns).eq('user_id', userId).maybeSingle();
  if (!data && !error && email) {
    ({ data, error } = await table().select(columns).eq('email', email).maybeSingle());
    if (data?.status === 'active' && data.user_id !== userId) {
      ({ error } = await table().update({ user_id: userId }).eq('id', data.id));
    }
  }
  if (error) throw new Error(error.message);
  if (data?.status === 'active') return { memberId: data.member_id, role: data.role };
}

function cookieToken(req: express.Request): string | undefined {
  return /(?:^|;\s*)hk_session=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
}

export const requireMember: express.RequestHandler = async (req, res, next) => {
  const header = req.headers.authorization;
  // The cookie is only for reads (receipt images, .ics downloads), never for changes.
  const token = header?.startsWith('Bearer ')
    ? header.slice(7)
    : req.method === 'GET' ? cookieToken(req) : undefined;
  if (!token) return res.status(401).json({ error: 'Please sign in with Google.' });
  let userId: string;
  let anonymous = false;
  let googleEmail: string | undefined;
  try {
    // Supabase checks the signature, expiry and that the user still exists.
    const { data, error } = await supabase().auth.getUser(token);
    const user = data.user;
    if (error && (error.status ?? 500) >= 500) {
      return res.status(503).json({ error: 'Sign-in service is unavailable. Try again.' });
    }
    if (error || !user) throw new Error('rejected');
    userId = user.id;
    anonymous = Boolean(user.is_anonymous);
    if (user.email && user.email_confirmed_at && user.app_metadata.providers?.includes('google')) {
      googleEmail = user.email;
    }
  } catch {
    return res.status(401).json({ error: 'Your session is invalid or expired. Sign in again.' });
  }
  let member: Member | undefined;
  try {
    member = await findMember(userId, googleEmail);
  } catch (err) {
    console.error('[auth] member lookup failed:', err);
    return res.status(503).json({ error: 'Could not check your membership. Try again.' });
  }
  if (!member) {
    return res.status(403).json({ error: `${googleEmail ?? 'This account'} is not a member of this household.` });
  }
  res.locals.member = member;
  res.locals.userId = userId;
  res.locals.anonymous = anonymous;
  const id = member.memberId;
  // Never trust the identity the browser sends. While switching is enabled, the
  // admin (only) sees and acts as the member named in the hk_view cookie.
  const canSwitch = member.role === 'admin' && process.env.ENABLE_MEMBER_SWITCHER === 'true';
  const view = canSwitch ? /(?:^|;\s*)hk_view=([a-z0-9._-]+)/i.exec(req.headers.cookie ?? '')?.[1] : undefined;
  const viewer = view ?? id;
  res.locals.member = { ...member, memberId: viewer };
  if (req.method !== 'GET') req.body = { ...req.body, actingSiblingId: viewer, senderId: viewer };
  if (req.path === '/session') {
    res.cookie('hk_session', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/api',
      maxAge: 60 * 60 * 1000,
    });
    return res.json({ ...res.locals.member, canSwitch, viewingAs: viewer !== id });
  }
  next();
};

export const securityHeaders: express.RequestHandler = (_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Strict-Transport-Security': 'max-age=31536000',
  });
  next();
};

/** Email addresses of members who signed in or were added by Google address. */
export async function memberEmails(): Promise<Map<string, string>> {
  const { data } = await supabase().from('household_members').select('member_id, email, user_id').eq('status', 'active');
  const emails = new Map<string, string>();
  await Promise.all(
    (data ?? []).map(async (row) => {
      let email: string | undefined = row.email ?? undefined;
      if (!email && row.user_id) {
        const { data: found } = await supabase().auth.admin.getUserById(row.user_id);
        email = found.user?.identities?.find((i) => i.provider === 'google')?.identity_data?.email;
      }
      if (email) emails.set(row.member_id, email);
    })
  );
  return emails;
}

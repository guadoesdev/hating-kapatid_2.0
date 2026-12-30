import type express from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;
function supabase(): SupabaseClient {
  client ??= createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false },
  });
  return client;
}

// The creator in the seed data. ADMIN_EMAIL always signs in as this member.
const ADMIN_MEMBER_ID = 'sib-mara';

/** Everyone else needs a row in the household_members table. */
async function memberId(email: string): Promise<string | undefined> {
  const address = email.toLowerCase();
  if (address === process.env.ADMIN_EMAIL?.trim().toLowerCase()) return ADMIN_MEMBER_ID;
  const { data, error } = await supabase()
    .from('household_members')
    .select('member_id')
    .eq('email', address)
    .maybeSingle();
  if (error) console.error('[auth] member lookup failed:', error.message);
  return data?.member_id;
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
  let email: string;
  try {
    // Supabase checks the signature, expiry and that the user still exists.
    const { data, error } = await supabase().auth.getUser(token);
    const user = data.user;
    if (error || !user?.email || !user.email_confirmed_at || !user.app_metadata.providers?.includes('google')) {
      throw new Error('rejected');
    }
    email = user.email;
  } catch {
    return res.status(401).json({ error: 'Your session is invalid or expired. Sign in again.' });
  }
  const id = await memberId(email);
  if (!id) return res.status(403).json({ error: `${email} is not a member of this household.` });
  // Never trust the identity the browser sends.
  if (req.method !== 'GET') req.body = { ...req.body, actingSiblingId: id, senderId: id };
  if (req.path === '/session') {
    res.cookie('hk_session', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/api',
      maxAge: 60 * 60 * 1000,
    });
    return res.json({ memberId: id });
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

import type express from 'express';
import { supabase } from './auth';
import { loadDb } from './store';

const SCOPED = ['submissions', 'messages', 'knowledgeDocs', 'actionLogs', 'registeredAccounts', 'referralInvites'] as const;

/** Household members who can be picked as participants. */
export async function directory(): Promise<{ id: string; name: string }[]> {
  const { data, error } = await supabase()
    .from('household_members').select('member_id, display_name').eq('status', 'active');
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({ id: r.member_id, name: r.display_name || r.member_id }));
}

/** A copy of the database holding only what this member participates in. */
export function visibleTo(db: any, viewer: string) {
  const portfolios = db.portfolios.filter((p: any) => p.members.some((m: any) => m.id === viewer));
  const ids = new Set(portfolios.map((p: any) => p.id));
  const out = { ...db, portfolios };
  for (const key of SCOPED) out[key] = (db[key] ?? []).filter((r: any) => ids.has(r.portfolioId));
  return out;
}

export const guardPortfolios: express.RequestHandler = async (req, res, next) => {
  const viewer: string = res.locals.member.memberId;
  try {
    // Filter every reply that carries the database.
    const send = res.json.bind(res);
    res.json = (body: any) => {
      if (body?.portfolios) return send(visibleTo(body, viewer));
      if (!body?.db) return send(body);
      const summary = body.summary && Object.fromEntries(
        Object.entries(body.summary).map(([k, v]) => [k, Array.isArray(v) ? [] : v])
      );
      return send({ ...body, ...(summary && { summary }), db: visibleTo(body.db, viewer) });
    };

    const [, area, key] = req.path.split('/');
    if (req.method === 'POST' && area === 'portfolios' && !key && Array.isArray(req.body?.members)) {
      const names = new Map((await directory()).map((m) => [m.id, m.name]));
      if (req.body.members.some((m: any) => !names.has(m.id))) {
        return res.status(400).json({ error: 'Participants must be household members.' });
      }
      req.body.members = req.body.members.map((m: any) => ({ ...m, name: names.get(m.id), nickname: names.get(m.id) }));
    }
    const scoped = ['portfolios', 'submissions', 'bills', 'uploads'].includes(area!) && key;
    const referral = area === 'invites' && req.method === 'POST';
    if (!scoped && !referral) return next();

    const db = await loadDb();
    const mine = visibleTo(db, viewer);
    const found =
      referral ? mine.portfolios.some((p: any) => p.id === req.body?.portfolioId)
      : area === 'portfolios' ? mine.portfolios.some((p: any) => p.id === key)
      : area === 'submissions' ? mine.submissions.some((s: any) => s.id === key)
      : area === 'bills' ? mine.portfolios.some((p: any) => p.bills.some((b: any) => b.id === key))
      : SCOPED.some((c) => JSON.stringify(mine[c]).includes(`/api/uploads/${key}"`));
    if (!found) return res.status(404).json({ error: 'Not found.' });

    // Changing participants: only known members, the lead stays, and nobody leaves with a payment waiting.
    if (req.method === 'PATCH' && area === 'portfolios') {
      if (req.body?.addMember) return res.status(400).json({ error: 'Choose participants from the household list.' });
      if (req.body?.members) {
        const portfolio = mine.portfolios.find((p: any) => p.id === key);
        const next_ = new Set<string>(req.body.members.map((m: any) => m.id));
        const known = new Set([...(await directory()).map((m) => m.id), ...portfolio.members.map((m: any) => m.id)]);
        if (!next_.has(portfolio.creatorId) || [...next_].some((id) => !known.has(id))) {
          return res.status(400).json({ error: 'The bill lead stays, and participants must be household members.' });
        }
        const waiting = mine.submissions.some((s: any) =>
          s.portfolioId === key && !next_.has(s.siblingId) && /PENDING|FLAGGED|REVIEW/i.test(s.status));
        if (waiting) return res.status(409).json({ error: 'Review their waiting payment before removing them.' });
      }
    }
    next();
  } catch (err) {
    next(err);
  }
};

import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool.js';
import { conflict, notFound } from '../../lib/errors.js';
import { currentUserId } from '../../middlewares/auth.js';
import { computeBalances, simplifyDebts } from '../../domain/balances.js';
import { assertMember, listMembers } from './groups.service.js';

const createGroupSchema = z.object({ name: z.string().trim().min(1).max(80) });
const addMemberSchema = z.object({ email: z.email().transform((e) => e.toLowerCase()) });
const groupParams = z.object({ groupId: z.uuid() });

export const groupRoutes = Router();

groupRoutes.post('/', async (req, res) => {
  const { name } = createGroupSchema.parse(req.body);
  const userId = currentUserId(req);

  const group = await withTransaction(async (client) => {
    const { rows } = await client.query<{ id: string; name: string; created_at: string }>(
      'INSERT INTO groups (name, created_by) VALUES ($1, $2) RETURNING id, name, created_at',
      [name, userId],
    );
    await client.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [rows[0].id, userId]);
    return rows[0];
  });

  res.status(201).json(group);
});

groupRoutes.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT g.id, g.name, g.created_at,
            (SELECT COUNT(*)::int FROM group_members m WHERE m.group_id = g.id) AS member_count
       FROM groups g JOIN group_members gm ON gm.group_id = g.id
      WHERE gm.user_id = $1
      ORDER BY g.created_at DESC`,
    [currentUserId(req)],
  );
  res.json(rows);
});

groupRoutes.get('/:groupId', async (req, res) => {
  const { groupId } = groupParams.parse(req.params);
  await assertMember(groupId, currentUserId(req));

  const { rows } = await pool.query('SELECT id, name, created_by, created_at FROM groups WHERE id = $1', [groupId]);
  res.json({ ...rows[0], members: await listMembers(groupId) });
});

groupRoutes.post('/:groupId/members', async (req, res) => {
  const { groupId } = groupParams.parse(req.params);
  const { email } = addMemberSchema.parse(req.body);
  await assertMember(groupId, currentUserId(req));

  const { rows } = await pool.query<{ id: string; name: string; email: string }>(
    'SELECT id, name, email FROM users WHERE email = $1',
    [email],
  );
  const user = rows[0];
  if (!user) throw notFound('Nenhum usuário com esse e-mail');

  const result = await pool.query(
    'INSERT INTO group_members (group_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [groupId, user.id],
  );
  if (result.rowCount === 0) throw conflict('Usuário já faz parte do grupo');

  res.status(201).json(user);
});

/** Saldo de cada membro e a lista de pagamentos que zera o grupo. */
groupRoutes.get('/:groupId/balances', async (req, res) => {
  const { groupId } = groupParams.parse(req.params);
  await assertMember(groupId, currentUserId(req));

  const members = await listMembers(groupId);

  const { rows: expenseRows } = await pool.query<{
    id: string;
    payer_id: string;
    amount_cents: number;
    shares: { userId: string; amountCents: number }[];
  }>(
    `SELECT e.id, e.payer_id, e.amount_cents,
            json_agg(json_build_object('userId', s.user_id, 'amountCents', s.amount_cents)) AS shares
       FROM expenses e JOIN expense_shares s ON s.expense_id = e.id
      WHERE e.group_id = $1
      GROUP BY e.id`,
    [groupId],
  );

  const { rows: settlementRows } = await pool.query<{
    from_user_id: string;
    to_user_id: string;
    amount_cents: number;
  }>('SELECT from_user_id, to_user_id, amount_cents FROM settlements WHERE group_id = $1', [groupId]);

  const balances = computeBalances(
    members.map((m) => m.id),
    expenseRows.map((e) => ({ payerId: e.payer_id, amountCents: e.amount_cents, shares: e.shares })),
    settlementRows.map((s) => ({ fromUserId: s.from_user_id, toUserId: s.to_user_id, amountCents: s.amount_cents })),
  );

  res.json({
    balances: members.map((m) => ({ userId: m.id, name: m.name, balanceCents: balances.get(m.id) ?? 0 })),
    suggestedPayments: simplifyDebts(balances),
  });
});

import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool.js';
import { badRequest } from '../../lib/errors.js';
import { publisher } from '../../lib/queue.js';
import { currentUserId } from '../../middlewares/auth.js';
import { idempotency, sendAndRemember } from '../../middlewares/idempotency.js';
import { splitEqually, validateExactSplit, type Share } from '../../domain/split.js';
import { assertMember, listMembers } from '../groups/groups.service.js';

const params = z.object({ groupId: z.uuid() });

const createExpenseSchema = z.discriminatedUnion('splitType', [
  z.object({
    splitType: z.literal('EQUAL'),
    description: z.string().trim().min(1).max(140),
    amountCents: z.number().int().positive(),
    payerId: z.uuid().optional(),
    // Se não vier, divide entre todos os membros do grupo.
    participantIds: z.array(z.uuid()).min(1).optional(),
  }),
  z.object({
    splitType: z.literal('EXACT'),
    description: z.string().trim().min(1).max(140),
    amountCents: z.number().int().positive(),
    payerId: z.uuid().optional(),
    shares: z.array(z.object({ userId: z.uuid(), amountCents: z.number().int().nonnegative() })).min(1),
  }),
]);

export const expenseRoutes = Router({ mergeParams: true });

expenseRoutes.post('/', idempotency, async (req, res) => {
  const { groupId } = params.parse(req.params);
  const userId = currentUserId(req);
  const data = createExpenseSchema.parse(req.body);
  await assertMember(groupId, userId);

  const memberIds = new Set((await listMembers(groupId)).map((m) => m.id));
  const payerId = data.payerId ?? userId;
  if (!memberIds.has(payerId)) throw badRequest('Quem pagou precisa ser membro do grupo');

  let shares: Share[];
  try {
    shares =
      data.splitType === 'EQUAL'
        ? splitEqually(data.amountCents, data.participantIds ?? [...memberIds])
        : validateExactSplit(data.amountCents, data.shares);
  } catch (error) {
    throw badRequest((error as Error).message);
  }
  if (shares.some((s) => !memberIds.has(s.userId))) {
    throw badRequest('Todos os participantes precisam ser membros do grupo');
  }

  const expense = await withTransaction(async (client) => {
    const { rows } = await client.query<{ id: string; created_at: string }>(
      `INSERT INTO expenses (group_id, payer_id, description, amount_cents, split_type)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, created_at`,
      [groupId, payerId, data.description, data.amountCents, data.splitType],
    );
    const expenseId = rows[0].id;
    for (const share of shares) {
      await client.query('INSERT INTO expense_shares (expense_id, user_id, amount_cents) VALUES ($1, $2, $3)', [
        expenseId,
        share.userId,
        share.amountCents,
      ]);
    }
    return {
      id: expenseId,
      groupId,
      payerId,
      description: data.description,
      amountCents: data.amountCents,
      splitType: data.splitType,
      shares,
      createdAt: rows[0].created_at,
    };
  });

  await publisher.publish({
    type: 'expense.created',
    groupId,
    expenseId: expense.id,
    payerId,
    amountCents: expense.amountCents,
  });

  await sendAndRemember(req, res, 201, expense);
});

expenseRoutes.get('/', async (req, res) => {
  const { groupId } = params.parse(req.params);
  await assertMember(groupId, currentUserId(req));

  const { rows } = await pool.query(
    `SELECT e.id, e.description, e.amount_cents AS "amountCents", e.split_type AS "splitType",
            e.payer_id AS "payerId", p.name AS "payerName", e.created_at AS "createdAt",
            json_agg(json_build_object('userId', s.user_id, 'amountCents', s.amount_cents)) AS shares
       FROM expenses e
       JOIN users p ON p.id = e.payer_id
       JOIN expense_shares s ON s.expense_id = e.id
      WHERE e.group_id = $1
      GROUP BY e.id, p.name
      ORDER BY e.created_at DESC`,
    [groupId],
  );
  res.json(rows);
});

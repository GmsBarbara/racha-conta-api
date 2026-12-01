import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { badRequest } from '../../lib/errors.js';
import { publisher } from '../../lib/queue.js';
import { currentUserId } from '../../middlewares/auth.js';
import { idempotency, sendAndRemember } from '../../middlewares/idempotency.js';
import { assertMember, listMembers } from '../groups/groups.service.js';

const params = z.object({ groupId: z.uuid() });

const createSettlementSchema = z.object({
  toUserId: z.uuid(),
  amountCents: z.number().int().positive(),
});

export const settlementRoutes = Router({ mergeParams: true });

/** Registra que o usuário autenticado pagou parte da dívida para outro membro. */
settlementRoutes.post('/', idempotency, async (req, res) => {
  const { groupId } = params.parse(req.params);
  const fromUserId = currentUserId(req);
  const data = createSettlementSchema.parse(req.body);
  await assertMember(groupId, fromUserId);

  if (data.toUserId === fromUserId) throw badRequest('Não é possível pagar para si mesma(o)');
  const memberIds = new Set((await listMembers(groupId)).map((m) => m.id));
  if (!memberIds.has(data.toUserId)) throw badRequest('Quem recebe precisa ser membro do grupo');

  const { rows } = await pool.query<{ id: string; created_at: string }>(
    `INSERT INTO settlements (group_id, from_user_id, to_user_id, amount_cents)
     VALUES ($1, $2, $3, $4) RETURNING id, created_at`,
    [groupId, fromUserId, data.toUserId, data.amountCents],
  );

  const settlement = {
    id: rows[0].id,
    groupId,
    fromUserId,
    toUserId: data.toUserId,
    amountCents: data.amountCents,
    createdAt: rows[0].created_at,
  };

  await publisher.publish({
    type: 'settlement.created',
    groupId,
    settlementId: settlement.id,
    fromUserId,
    toUserId: data.toUserId,
    amountCents: data.amountCents,
  });

  await sendAndRemember(req, res, 201, settlement);
});

settlementRoutes.get('/', async (req, res) => {
  const { groupId } = params.parse(req.params);
  await assertMember(groupId, currentUserId(req));

  const { rows } = await pool.query(
    `SELECT id, from_user_id AS "fromUserId", to_user_id AS "toUserId",
            amount_cents AS "amountCents", created_at AS "createdAt"
       FROM settlements WHERE group_id = $1 ORDER BY created_at DESC`,
    [groupId],
  );
  res.json(rows);
});

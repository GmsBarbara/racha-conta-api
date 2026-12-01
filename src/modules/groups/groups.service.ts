import { pool, type DbClient } from '../../db/pool.js';
import { forbidden, notFound } from '../../lib/errors.js';

export type Member = { id: string; name: string; email: string };

/** Garante que o grupo existe e que o usuário faz parte dele. */
export async function assertMember(groupId: string, userId: string, db: DbClient = pool): Promise<void> {
  const { rows } = await db.query<{ is_member: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2
     ) AS is_member,
     EXISTS (SELECT 1 FROM groups WHERE id = $1) AS group_exists`,
    [groupId, userId],
  );
  const row = rows[0] as { is_member: boolean; group_exists: boolean };
  if (!row.group_exists) throw notFound('Grupo não encontrado');
  if (!row.is_member) throw forbidden('Você não faz parte deste grupo');
}

export async function listMembers(groupId: string, db: DbClient = pool): Promise<Member[]> {
  const { rows } = await db.query<Member>(
    `SELECT u.id, u.name, u.email
       FROM group_members gm JOIN users u ON u.id = gm.user_id
      WHERE gm.group_id = $1
      ORDER BY gm.joined_at, u.name`,
    [groupId],
  );
  return rows;
}

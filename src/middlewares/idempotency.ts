import type { NextFunction, Request, Response } from 'express';
import { pool } from '../db/pool.js';
import { currentUserId } from './auth.js';

/**
 * Se o cliente enviar o cabeçalho Idempotency-Key, a primeira resposta
 * bem-sucedida fica guardada. Repetir a mesma requisição (ex.: retry após
 * queda de rede) devolve a mesma resposta, sem gravar de novo.
 */
export async function idempotency(req: Request, res: Response, next: NextFunction): Promise<void> {
  const key = req.header('Idempotency-Key');
  if (!key) return next();

  const { rows } = await pool.query<{ status_code: number; response: unknown }>(
    'SELECT status_code, response FROM idempotency_keys WHERE key = $1 AND user_id = $2',
    [key, currentUserId(req)],
  );

  if (rows[0]) {
    res.setHeader('Idempotent-Replayed', 'true');
    res.status(rows[0].status_code).json(rows[0].response);
    return;
  }

  res.locals.idempotencyKey = key;
  next();
}

/** Envia a resposta e, se houver Idempotency-Key, guarda para futuras repetições. */
export async function sendAndRemember(req: Request, res: Response, statusCode: number, body: unknown): Promise<void> {
  const key = res.locals.idempotencyKey as string | undefined;
  if (key) {
    await pool.query(
      `INSERT INTO idempotency_keys (key, user_id, status_code, response)
       VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [key, currentUserId(req), statusCode, JSON.stringify(body)],
    );
  }
  res.status(statusCode).json(body);
}

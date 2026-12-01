import { Worker } from 'bullmq';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { NOTIFICATIONS_QUEUE, type NotificationEvent } from '../lib/queue.js';
import { pool } from '../db/pool.js';

if (!env.REDIS_URL) {
  logger.error('REDIS_URL não definida: o worker precisa do Redis');
  process.exit(1);
}

/**
 * Consome os eventos da fila e avisa os membros do grupo.
 * Aqui o envio é simulado com log; num cenário real seria e-mail ou push.
 */
const worker = new Worker<NotificationEvent>(
  NOTIFICATIONS_QUEUE,
  async (job) => {
    const event = job.data;
    const { rows } = await pool.query<{ email: string }>(
      `SELECT u.email FROM group_members gm JOIN users u ON u.id = gm.user_id WHERE gm.group_id = $1`,
      [event.groupId],
    );
    logger.info({ type: event.type, recipients: rows.map((r) => r.email) }, 'notificação enviada');
  },
  { connection: { url: env.REDIS_URL } },
);

worker.on('failed', (job, error) => logger.error({ jobId: job?.id, error }, 'falha ao processar notificação'));

const shutdown = async () => {
  await worker.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

logger.info('worker de notificações rodando');

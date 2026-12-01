import { Queue } from 'bullmq';
import { env } from '../config/env.js';
import { logger } from './logger.js';

export const NOTIFICATIONS_QUEUE = 'notifications';

export type NotificationEvent =
  | { type: 'expense.created'; groupId: string; expenseId: string; payerId: string; amountCents: number }
  | { type: 'settlement.created'; groupId: string; settlementId: string; fromUserId: string; toUserId: string; amountCents: number };

export interface EventPublisher {
  publish(event: NotificationEvent): Promise<void>;
}

/** Publica eventos numa fila do Redis (BullMQ), processada pelo worker. */
class BullPublisher implements EventPublisher {
  private queue: Queue;

  constructor(redisUrl: string) {
    this.queue = new Queue(NOTIFICATIONS_QUEUE, { connection: { url: redisUrl } });
  }

  async publish(event: NotificationEvent): Promise<void> {
    await this.queue.add(event.type, event, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: true,
    });
  }
}

/** Usado sem Redis (testes e desenvolvimento rápido): apenas registra o evento. */
class LogPublisher implements EventPublisher {
  public readonly published: NotificationEvent[] = [];

  async publish(event: NotificationEvent): Promise<void> {
    this.published.push(event);
    logger.debug({ event }, 'evento publicado (sem fila)');
  }
}

export const publisher: EventPublisher = env.REDIS_URL ? new BullPublisher(env.REDIS_URL) : new LogPublisher();

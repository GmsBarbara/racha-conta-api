import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { logger } from './lib/logger.js';
import { pool } from './db/pool.js';
import { requireAuth } from './middlewares/auth.js';
import { errorHandler } from './middlewares/error-handler.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { groupRoutes } from './modules/groups/groups.routes.js';
import { expenseRoutes } from './modules/expenses/expenses.routes.js';
import { settlementRoutes } from './modules/settlements/settlements.routes.js';
import { openapi } from './docs/openapi.js';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json());
  app.use(pinoHttp({ logger }));

  app.get('/health', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  });

  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi));

  app.use('/auth', authRoutes);
  app.use('/groups', requireAuth, groupRoutes);
  app.use('/groups/:groupId/expenses', requireAuth, expenseRoutes);
  app.use('/groups/:groupId/settlements', requireAuth, settlementRoutes);

  app.use(errorHandler);
  return app;
}

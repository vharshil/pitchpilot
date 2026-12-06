import path from 'node:path';
import express from 'express';
import { errorHandler } from './middleware/http';
import { callsRouter } from './routes/calls';
import { searchRouter } from './routes/search';
import type { Deps } from './types';

/**
 * Builds the Express app from injected dependencies (dependency injection).
 * Production passes Mongo/Redis/Elasticsearch/S3 implementations; tests pass in-memory fakes.
 */
export function createApp(deps: Deps) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/calls', callsRouter(deps));
  app.use('/api', searchRouter(deps));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use(errorHandler);
  return app;
}

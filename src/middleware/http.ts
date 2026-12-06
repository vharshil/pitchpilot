import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import type { CounterStore } from '../types';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Fixed-window rate limiter: N requests per IP per minute, counters kept in Redis. */
export function rateLimit(counters: CounterStore, limitPerMinute: number, name: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const window = Math.floor(Date.now() / 60_000);
    const key = `rl:${name}:${req.ip}:${window}`;
    const count = await counters.incr(key, 60);
    res.setHeader('X-RateLimit-Limit', String(limitPerMinute));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, limitPerMinute - count)));
    if (count > limitPerMinute) return next(new HttpError(429, 'Too many uploads, try again in a minute'));
    next();
  };
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: 'Validation failed', details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if ((err as { code?: string })?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File too large (max 1 MB)' });
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
}

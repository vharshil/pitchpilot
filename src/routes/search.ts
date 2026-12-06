import { Router } from 'express';
import { z } from 'zod';
import { OBJECTION_CATEGORIES } from '../scoring/schema';
import type { Deps } from '../types';

const SearchQuery = z.object({
  q: z.string().trim().max(200).optional(),
  rep: z.string().optional(),
  objection: z.enum(OBJECTION_CATEGORIES).optional(),
  minScore: z.coerce.number().min(0).max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(50).default(10),
});

export function searchRouter(deps: Deps) {
  const router = Router();

  router.get('/search', async (req, res) => {
    const p = SearchQuery.parse(req.query);
    res.json(await deps.search.search({ q: p.q || undefined, repName: p.rep, objection: p.objection, minScore: p.minScore, page: p.page, size: p.size }));
  });

  router.get('/analytics', async (_req, res) => {
    res.json(await deps.search.analytics());
  });

  return router;
}

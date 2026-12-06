import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { computeMetrics, parseTranscript } from '../lib/transcript';
import { HttpError, rateLimit } from '../middleware/http';
import type { Deps } from '../types';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024 } });

const CreateCallBody = z.object({
  title: z.string().trim().min(1).max(200),
  repName: z.string().trim().min(1).max(100),
  customer: z.string().trim().max(200).optional().default(''),
  transcript: z.string().min(20, 'Transcript is too short').max(200_000).optional(),
});

const ListQuery = z.object({
  rep: z.string().optional(),
  status: z.enum(['queued', 'processing', 'scored', 'failed']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export function callsRouter(deps: Deps) {
  const router = Router();

  // Upload a transcript as JSON { transcript } or as multipart file field "transcript".
  router.post('/', rateLimit(deps.counters, deps.uploadRateLimitPerMinute, 'upload'), upload.single('transcript'), async (req, res) => {
    const body = CreateCallBody.parse(req.body ?? {});
    const raw = req.file ? req.file.buffer.toString('utf8') : body.transcript;
    if (!raw) throw new HttpError(400, 'Provide a transcript as text or a .txt file');

    const segments = parseTranscript(raw, body.repName);
    if (segments.length < 2) throw new HttpError(400, 'Could not find speaker turns. Use lines like "Rep: ..." and "Customer: ...".');
    if (!segments.some((s) => s.speaker === 'rep')) {
      throw new HttpError(400, `No rep lines found. Label the rep's lines "Rep:" or "${body.repName}:".`);
    }

    const key = `transcripts/${new Date().toISOString().slice(0, 10)}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.txt`;
    const rawKey = await deps.storage.put(key, raw, 'text/plain');

    const call = await deps.repo.create({
      title: body.title,
      repName: body.repName,
      customer: body.customer,
      status: 'queued',
      rawKey,
      segments,
      metrics: computeMetrics(segments),
    });
    await deps.queue.enqueue(call.id);
    res.status(202).location(`/api/calls/${call.id}`).json({ id: call.id, status: call.status });
  });

  router.get('/', async (req, res) => {
    const q = ListQuery.parse(req.query);
    const calls = await deps.repo.list({ repName: q.rep, status: q.status, limit: q.limit });
    res.json(calls.map(({ segments: _s, ...rest }) => rest));
  });

  router.get('/:id', async (req, res) => {
    const call = await deps.repo.findById(req.params.id);
    if (!call) throw new HttpError(404, 'Call not found');
    res.json(call);
  });

  router.post('/:id/rescore', async (req, res) => {
    const call = await deps.repo.update(req.params.id, { status: 'queued', error: undefined });
    if (!call) throw new HttpError(404, 'Call not found');
    await deps.queue.enqueue(call.id);
    res.status(202).json({ id: call.id, status: 'queued' });
  });

  return router;
}

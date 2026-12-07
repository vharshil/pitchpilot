import request from 'supertest';
import { createApp } from '../src/app';
import { processCall } from '../src/jobs/processCall';
import { MemoryCallRepo, MemoryCounters, MemoryStorage } from '../src/repo/memory';
import { MockLlmClient, type LlmClient } from '../src/scoring/llm';
import { CachedSearchService, type KeyValueStore } from '../src/services/cachedSearch';
import type { Analytics, Call, Deps, SearchService } from '../src/types';

const TRANSCRIPT = [
  'Rep: Thanks for joining. How do you onboard new reps today?',
  'Customer: Mostly shadowing. Honestly the price feels expensive for us.',
  'Rep: I understand, that is a fair point. Many teams see ROI within a quarter.',
  'Rep: Can we book a demo on Thursday? I will send you the calendar invite.',
  'Customer: Sounds good.',
].join('\n');

class FakeSearch implements SearchService {
  indexed: Call[] = [];
  searches = 0;
  async ensureIndex() {}
  async indexCall(call: Call) {
    this.indexed.push(call);
  }
  async search() {
    this.searches++;
    return { total: this.indexed.length, hits: [] };
  }
  async analytics(): Promise<Analytics> {
    return { objections: [], reps: [] };
  }
}

class FakeKv implements KeyValueStore {
  data = new Map<string, string>();
  async get(k: string) {
    return this.data.get(k) ?? null;
  }
  async set(k: string, v: string) {
    this.data.set(k, v);
  }
  async incr(k: string) {
    const n = Number(this.data.get(k) ?? 0) + 1;
    this.data.set(k, String(n));
    return n;
  }
}

function setup(limit = 100) {
  const enqueued: string[] = [];
  const search = new FakeSearch();
  const deps: Deps = {
    repo: new MemoryCallRepo(),
    queue: { enqueue: async (id) => void enqueued.push(id) },
    search,
    storage: new MemoryStorage(),
    counters: new MemoryCounters(),
    uploadRateLimitPerMinute: limit,
  };
  return { app: createApp(deps), deps, enqueued, search };
}

describe('POST /api/calls', () => {
  it('accepts a JSON transcript, stores it and enqueues scoring', async () => {
    const { app, enqueued, deps } = setup();
    const res = await request(app).post('/api/calls').send({ title: 'Acme intro', repName: 'Priya', transcript: TRANSCRIPT });
    expect(res.status).toBe(202);
    expect(res.headers.location).toBe(`/api/calls/${res.body.id}`);
    expect(enqueued).toEqual([res.body.id]);
    const stored = await deps.repo.findById(res.body.id);
    expect(stored?.status).toBe('queued');
    expect(stored?.segments).toHaveLength(5);
    expect(stored?.metrics.repQuestions).toBe(2);
    expect((deps.storage as MemoryStorage).objects.size).toBe(1);
  });

  it('accepts a .txt file upload', async () => {
    const { app } = setup();
    const res = await request(app)
      .post('/api/calls')
      .field('title', 'File call')
      .field('repName', 'Priya')
      .attach('transcript', Buffer.from(TRANSCRIPT), 'call.txt');
    expect(res.status).toBe(202);
  });

  it('returns 400 with details when fields are missing', async () => {
    const { app } = setup();
    const res = await request(app).post('/api/calls').send({ transcript: TRANSCRIPT });
    expect(res.status).toBe(400);
    expect(res.body.details.map((d: { path: string }) => d.path)).toEqual(expect.arrayContaining(['title', 'repName']));
  });

  it('returns 400 when no speaker turns are found', async () => {
    const { app } = setup();
    const res = await request(app).post('/api/calls').send({ title: 't', repName: 'P', transcript: 'just some text without any speaker labels at all' });
    expect(res.status).toBe(400);
  });

  it('rate-limits uploads per IP', async () => {
    const { app } = setup(2);
    const send = () => request(app).post('/api/calls').send({ title: 't', repName: 'Priya', transcript: TRANSCRIPT });
    expect((await send()).status).toBe(202);
    expect((await send()).status).toBe(202);
    const third = await send();
    expect(third.status).toBe(429);
    expect(third.headers['x-ratelimit-remaining']).toBe('0');
  });
});

describe('GET /api/calls', () => {
  it('returns 404 for an unknown call', async () => {
    const { app } = setup();
    expect((await request(app).get('/api/calls/nope')).status).toBe(404);
  });

  it('lists calls without transcript segments and filters by rep', async () => {
    const { app } = setup();
    await request(app).post('/api/calls').send({ title: 'a', repName: 'Priya', transcript: TRANSCRIPT });
    await request(app).post('/api/calls').send({ title: 'b', repName: 'Arjun', transcript: TRANSCRIPT.replaceAll('Rep:', 'Arjun:') });
    const res = await request(app).get('/api/calls?rep=Priya');
    expect(res.body).toHaveLength(1);
    expect(res.body[0].segments).toBeUndefined();
  });

  it('validates search query params', async () => {
    const { app } = setup();
    expect((await request(app).get('/api/search?objection=weather')).status).toBe(400);
    expect((await request(app).get('/api/search?q=price&objection=pricing')).status).toBe(200);
  });
});

describe('processCall job', () => {
  it('scores, stores and indexes the call', async () => {
    const { app, deps, search } = setup();
    const { body } = await request(app).post('/api/calls').send({ title: 'Acme', repName: 'Priya', transcript: TRANSCRIPT });
    const scored = await processCall(body.id, { repo: deps.repo, llm: new MockLlmClient(), search });
    expect(scored.status).toBe('scored');
    expect(scored.scorecard?.objections.map((o) => o.category)).toEqual(['pricing']);
    expect(scored.overallScore).toBeGreaterThan(0);
    expect(search.indexed).toHaveLength(1);

    const res = await request(app).get(`/api/calls/${body.id}`);
    expect(res.body.status).toBe('scored');
  });

  it('marks the call failed only on the final attempt', async () => {
    const { app, deps, search } = setup();
    const { body } = await request(app).post('/api/calls').send({ title: 'Acme', repName: 'Priya', transcript: TRANSCRIPT });
    const broken: LlmClient = { name: 'broken', scoreCall: async () => ({ nonsense: true }) };

    await expect(processCall(body.id, { repo: deps.repo, llm: broken, search }, { finalAttempt: false })).rejects.toThrow();
    expect((await deps.repo.findById(body.id))?.status).toBe('queued');

    await expect(processCall(body.id, { repo: deps.repo, llm: broken, search }, { finalAttempt: true })).rejects.toThrow();
    const failed = await deps.repo.findById(body.id);
    expect(failed?.status).toBe('failed');
    expect(failed?.error).toMatch(/schema validation/);
    expect(search.indexed).toHaveLength(0);
  });
});

describe('CachedSearchService', () => {
  it('serves repeat queries from cache and invalidates when a call is indexed', async () => {
    const inner = new FakeSearch();
    const cached = new CachedSearchService(inner, new FakeKv(), 60);
    const params = { q: 'price', page: 1, size: 10 };

    expect((await cached.search(params)).cached).toBe(false);
    expect((await cached.search(params)).cached).toBe(true);
    expect(inner.searches).toBe(1);

    await cached.indexCall({ id: 'x' } as Call); // bumps the version
    expect((await cached.search(params)).cached).toBe(false);
    expect(inner.searches).toBe(2);
  });
});

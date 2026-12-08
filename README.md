# 🎯 PitchPilot: AI Sales Call Coach

PitchPilot scores sales-call transcripts against a coaching rubric using an LLM. It then **checks every quote the model cites against the transcript** and drops any it can't find. Managers can run full-text search across all calls and see which objections come up most and how well each rep handles them.

**Stack:** Node.js · TypeScript · Express · MongoDB · Redis (BullMQ queue, cache, rate limiting) · Elasticsearch · Claude API (tool calling) · AWS S3 / EC2 · Docker · Jest · GitHub Actions

---

## Features

- **Upload** a transcript as JSON or a `.txt` file (`Rep: …` / `Customer: …` lines). The API answers `202 Accepted` right away, and scoring runs in the background.
- **LLM scorecard** with six criteria (discovery, active listening, value articulation, objection handling, next steps, professionalism), each scored 1–5 with coaching notes and quoted evidence. Objections are detected and classified (pricing, timing, competitor, authority, need).
- **Structured output via tool calling.** The model has to answer by calling a `submit_scorecard` tool whose input is a JSON Schema. The response is then validated with Zod before it is stored.
- **Hallucination guard.** Every evidence quote and every objection is matched against the transcript: exact match first, then a fuzzy match based on in-order word overlap (LCS). Invented quotes are dropped. A criterion whose evidence was all invented is flagged `unsupported`.
- **Deterministic metrics in code:** talk-to-listen ratio, question counts, longest monologue. The overall score is also computed in code. LLMs are bad at arithmetic, so the model is never asked to do it.
- **Elasticsearch search:** full-text search over transcripts with highlighted snippets, filters by rep, objection and minimum score, and aggregations for objection frequency, handled rate and per-rep averages.
- **Redis:** a BullMQ job queue (3 retries, exponential backoff), a cache-aside layer for search with version-based invalidation, and a fixed-window rate limiter on uploads.
- **Storage:** raw transcripts go to S3 when `S3_BUCKET` is set, otherwise to local disk.
- **Offline evaluation:** `npm run eval` reports the model's agreement with human labels (MAE, exact match, within ±1), objection-detection precision/recall, and the grounding rejection rate.
- **Mock mode:** `LLM_PROVIDER=mock` runs a rule-based scorer, so the whole app and all tests work without an API key.

## Architecture

```mermaid
flowchart LR
  UI[Web UI] -->|POST /api/calls| API[Express API]
  API -->|raw transcript| S3[(S3 / disk)]
  API -->|call doc, status=queued| M[(MongoDB)]
  API -->|enqueue job| Q[[Redis + BullMQ]]
  Q --> W[Worker]
  W -->|prompt + tool schema| LLM[Claude API]
  LLM -->|scorecard JSON| W
  W -->|Zod validate → grounding check → score| W
  W -->|status=scored| M
  W -->|index| ES[(Elasticsearch)]
  UI -->|GET /api/search, /api/analytics| API
  API -->|cache-aside| R[(Redis cache)]
  R -.miss.-> ES
```

**Why a queue?** LLM calls take seconds and sometimes fail. Putting them behind a queue keeps uploads fast, lets failed jobs retry with backoff, and lets you add more workers when load grows. The API and the workers scale separately.

**Why both MongoDB and Elasticsearch?** MongoDB is the source of truth: each call is one document with nested segments and a scorecard. Elasticsearch is a derived index built for full-text search and aggregations. If it is lost, it can be rebuilt from MongoDB.

## Project layout

```
src/
  app.ts               Express app built from injected dependencies
  bootstrap.ts         wires real Mongo / Redis / ES / S3 / LLM
  server.ts, worker.ts entry points (API and background worker)
  types.ts             domain types + interfaces (ports)
  lib/transcript.ts    transcript parser + conversation metrics
  scoring/
    schema.ts          rubric, Zod schemas, JSON Schema for the tool
    llm.ts             Anthropic client (tool calling) + mock client
    scorer.ts          prompt → validate → ground → score
    grounding.ts       hallucination guard (exact + LCS fuzzy match)
  jobs/processCall.ts  the background job
  routes/              /api/calls, /api/search, /api/analytics
  services/            ES search, Redis cache, BullMQ queue, S3 storage
  repo/                MongoDB repository + in-memory versions for tests
public/index.html      single-page UI (upload, calls, search, analytics)
scripts/               seed data, eval-set generator, evaluation
tests/                 Jest + Supertest (37 tests)
```

## Run locally

Requirements: Node 22 and Docker.

```bash
cp .env.example .env              # LLM_PROVIDER=mock works with no key
docker compose up -d mongo redis elasticsearch
npm install
npm run dev                       # API + UI on http://localhost:3000
npm run dev:worker                # in a second terminal
npm run seed -- 50                # upload 50 sample calls
```

To run everything in containers: `docker compose up --build`.

To use the real LLM, set `LLM_PROVIDER=anthropic` and `ANTHROPIC_API_KEY=...` in `.env`.

## Tests

```bash
npm test               # 37 unit + API tests, no external services needed
npm run test:coverage
```

Tests use in-memory fakes for MongoDB, Elasticsearch, S3 and the queue. This works because every route depends on an interface, not a concrete client (dependency injection).

## Evaluation

```bash
npm run eval:make                                   # starter set: 50 synthetic labeled calls
npm run eval                                        # mock baseline
LLM_PROVIDER=anthropic ANTHROPIC_API_KEY=... npm run eval
```

The synthetic set exists so the pipeline can run end to end. **For real numbers, hand-label 30–50 realistic calls** in the same JSON format (`data/eval/labeled.json`) and evaluate the real model on those.

## Deploy to AWS (simple path)

1. **S3:** create a private bucket, for example `pitchpilot-transcripts-<you>`.
2. **IAM role:** create one for EC2 that grants only `s3:PutObject` on that bucket (least privilege). The app picks it up automatically, so no access keys go in `.env`.
3. **EC2:** launch a t3.medium running Amazon Linux or Ubuntu, attach the role, and in the security group open port 22 to your IP only and port 3000 (or 80 behind Nginx).
4. Install Docker, clone the repo, create `.env` with `S3_BUCKET` and `AWS_REGION`, then run `docker compose up -d --build`.
5. Optional upgrades: Amazon OpenSearch instead of self-hosted Elasticsearch, ElastiCache for Redis, MongoDB Atlas, and ECS instead of a bare EC2 box.

## API

| Method | Path | Notes |
|---|---|---|
| POST | `/api/calls` | JSON `{title, repName, customer?, transcript}` or multipart with file field `transcript`. Returns `202 {id, status}`. Rate-limited per IP. |
| GET | `/api/calls?rep=&status=&limit=` | List of calls (segments omitted) |
| GET | `/api/calls/:id` | Full call with scorecard, grounding report and segments |
| POST | `/api/calls/:id/rescore` | Re-queue scoring |
| GET | `/api/search?q=&rep=&objection=&minScore=&page=&size=` | Full-text search with highlights. Cached in Redis. |
| GET | `/api/analytics` | Objection frequency and handled rate; per-rep average score and talk ratio |
| GET | `/health` | Liveness check |

## How I used AI coding tools

> Fill this section in with your own experience. Interviewers at AI-native companies ask about it.

- Which tool you used (Claude Code, Cursor or Copilot) and for which parts: scaffolding, tests, the Elasticsearch query DSL, and so on.
- How you gave it context: the rubric, the interfaces in `types.ts`, the constraints.
- What it got wrong and how you caught it, with real examples. Possible ones: an outdated SDK parameter, a fuzzy-match threshold that failed a test, a missing `maxRetriesPerRequest: null` for BullMQ.
- Your rule: no generated code is merged until it passes typecheck and tests and you can explain every line of it.

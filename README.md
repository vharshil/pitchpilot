# PitchPilot

A small tool that coaches sales reps from their call transcripts.

You upload a transcript, and an LLM scores the call on six things a sales manager usually looks for: discovery questions, listening, how well value is explained, objection handling, next steps and overall professionalism. It also picks out the objections the customer raised (pricing, timing, competitor and so on) and whether the rep dealt with them.

The part I cared most about is trust. LLMs sometimes "quote" things nobody said, which makes coaching feedback useless. So every quote the model returns is checked against the actual transcript, and anything that can't be found is thrown away.

Managers can also search across all calls ("show me calls where budget came up") and see which objections come up most for each rep.

## Stack

Node.js, TypeScript, Express, MongoDB, Redis (BullMQ), Elasticsearch, Claude API, S3, Docker, Jest, GitHub Actions.

## How it works

```mermaid
flowchart LR
  UI[Web UI] -->|upload| API[Express API]
  API -->|raw file| S3[(S3 / disk)]
  API -->|call, status=queued| M[(MongoDB)]
  API -->|job| Q[[Redis queue]]
  Q --> W[Worker]
  W -->|transcript| LLM[Claude API]
  W -->|validate, check quotes, score| W
  W -->|status=scored| M
  W -->|index| ES[(Elasticsearch)]
  UI -->|search, analytics| API
  API --> ES
```

1. The API saves the transcript and returns straight away (202). Scoring an LLM call takes a few seconds and can fail, so it runs in a background worker through a Redis queue, with 3 retries.
2. The worker asks the model to reply through a tool call, so the answer comes back as JSON in a fixed shape instead of free text.
3. That JSON is validated with Zod. Model output is treated like any other untrusted input.
4. Every quote is matched against the transcript: an exact match first, then a word-level LCS match that allows small differences (80% threshold). Quotes that fail are dropped, and the criterion is flagged.
5. The overall score and the talk-ratio stats are computed in code, not by the model.
6. The result goes to MongoDB (the source of truth) and Elasticsearch (for search and aggregations). Search results are cached in Redis, and the cache is invalidated with a version number whenever a new call is indexed.

## Running it locally

You need Node 20+ and Docker.

```bash
cp .env.example .env
docker compose up -d mongo redis elasticsearch
npm install
npm run dev            # API + UI on http://localhost:3000
npm run dev:worker     # second terminal
npm run seed -- 50     # load 50 sample calls
```

It runs without an API key by default (`LLM_PROVIDER=mock` uses a simple rule-based scorer). To use the real model, set `LLM_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` in `.env`.

## Tests

```bash
npm test
```

37 tests, covering the transcript parser, the quote check, the scoring pipeline and the API. They run without Docker because the routes depend on interfaces, and the tests pass in in-memory versions of the database, queue and search.

## Evaluation

```bash
npm run eval
```

This compares the scorer against labeled calls in `data/eval/labeled.json` and prints how often it agrees with the human score (within 1 point), objection precision/recall, and how many quotes the check rejected. The included set is synthetic and only proves the pipeline works; real results need hand-labeled calls.

## API

| Method | Path | What it does |
|---|---|---|
| POST | `/api/calls` | Upload a transcript (JSON or `.txt` file). Rate-limited per IP. |
| GET | `/api/calls` | List calls, filter by `rep` or `status` |
| GET | `/api/calls/:id` | One call with its scorecard |
| POST | `/api/calls/:id/rescore` | Score it again |
| GET | `/api/search` | Full-text search with highlights; filters `rep`, `objection`, `minScore` |
| GET | `/api/analytics` | Objection counts and per-rep averages |

## Deploying

I ran it on a single EC2 instance with Docker Compose, with transcripts stored in a private S3 bucket. The instance uses an IAM role that can only write to that bucket, so no AWS keys live in the code or `.env`. Elasticsearch needs about 1 GB of memory, so a t3.medium is the smallest size that works comfortably.

## Known limitations

- The UI polls for results. WebSockets would be nicer.
- The rate limiter uses a fixed window, so bursts at the edge of a minute get through. A sliding window would fix that.
- Only text transcripts for now. Audio would need a speech-to-text step first.
- The prompt tells the model to ignore instructions inside the transcript, but prompt injection isn't fully solved; the schema and quote checks limit what an injected instruction can do.

## AI tools

I built this with Claude as a coding assistant, then went through the code, ran the tests and fixed what was wrong. A couple of things it got wrong that the tests caught: it used a `temperature` parameter the current SDK no longer accepts, and the first version of the quote matcher rejected a real quote that had one extra word.


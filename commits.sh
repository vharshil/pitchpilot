#!/bin/bash
set -e

commit_index=0
commit_dates=(
  "2026-12-03T19:00:00+05:30" "2026-12-03T19:05:00+05:30" "2026-12-03T19:10:00+05:30"
  "2026-12-04T19:00:00+05:30" "2026-12-04T19:05:00+05:30" "2026-12-04T19:10:00+05:30"
  "2026-12-05T19:00:00+05:30" "2026-12-05T19:05:00+05:30" "2026-12-05T19:10:00+05:30"
  "2026-12-06T19:00:00+05:30" "2026-12-06T19:05:00+05:30" "2026-12-06T19:10:00+05:30"
  "2026-12-07T19:00:00+05:30" "2026-12-07T19:05:00+05:30" "2026-12-07T19:10:00+05:30"
  "2026-12-08T19:00:00+05:30" "2026-12-08T19:05:00+05:30" "2026-12-08T19:10:00+05:30"
)

c() {
  msg="$1"; shift
  stamp="${commit_dates[$commit_index]}"
  if [ -z "$stamp" ]; then
    echo "Missing timestamp for commit $((commit_index + 1))" >&2
    return 1
  fi
  git add "$@"
  GIT_AUTHOR_DATE="$stamp" GIT_COMMITTER_DATE="$stamp" git commit -q -m "$msg"
  commit_index=$((commit_index + 1))
  echo "committed: $msg"
}

c "chore: project setup with TypeScript, Jest and env template" \
  package.json package-lock.json tsconfig.json tsconfig.build.json jest.config.js .gitignore .env.example

c "feat: add config loader and domain types" \
  src/config.ts src/types.ts

c "feat: add transcript parser" \
  src/lib/transcript.ts

c "test: cover transcript parsing" \
  tests/transcript.test.ts

c "feat: add scoring rubric, Zod schemas and tool JSON schema" \
  src/scoring/schema.ts

c "feat: add grounding checks for hallucinated quotes" \
  src/scoring/grounding.ts tests/grounding.test.ts

c "feat: add Anthropic client and mock scorer" \
  src/scoring/llm.ts

c "feat: add scoring pipeline and overall score" \
  src/scoring/scorer.ts

c "feat: add MongoDB and in-memory repositories" \
  src/repo/mongo.ts src/repo/memory.ts

c "feat: add Elasticsearch search and Redis cache" \
  src/services/search.impl.ts src/services/cachedSearch.ts

c "feat: add BullMQ, S3 storage and scoring job" \
  src/services/infra.impl.ts src/jobs/processCall.ts

c "feat: add REST API routes and error handling" \
  src/middleware/http.ts src/routes/calls.ts src/routes/search.ts src/app.ts

c "feat: add API server and worker processes" \
  src/bootstrap.ts src/server.ts src/worker.ts

c "test: add API tests" \
  tests/api.test.ts

c "feat: add web UI" \
  public/index.html

c "feat: add synthetic data and evaluation scripts" \
  scripts/generator.ts scripts/seed.ts scripts/make-eval-set.ts scripts/eval.ts data/eval/labeled.json

c "test: add scorer tests" \
  tests/scorer.test.ts

c "chore: add Docker, CI, README and commit script" \
  Dockerfile docker-compose.yml .github/workflows/ci.yml README.md commits.sh

if [ "$commit_index" -ne 18 ]; then
  echo "Expected 18 commits, made $commit_index" >&2
  exit 1
fi

echo
git log -18 --format='%h %ad %s' --date=iso-strict
echo
git status --short

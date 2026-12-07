import { Worker } from 'bullmq';
import type IORedis from 'ioredis';
import { bootstrap } from './bootstrap';
import { config } from './config';
import { processCall } from './jobs/processCall';
import type { LlmClient } from './scoring/llm';
import { SCORING_QUEUE } from './services/infra.impl';
import type { Deps } from './types';

export function startWorker(deps: Deps, llm: LlmClient, connection: IORedis) {
  const worker = new Worker(
    SCORING_QUEUE,
    async (job) => {
      const finalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
      await processCall(job.data.callId, { repo: deps.repo, llm, search: deps.search }, { finalAttempt });
    },
    { connection, concurrency: config.workerConcurrency },
  );
  worker.on('completed', (job) => console.log(`scored call ${job.data.callId}`));
  worker.on('failed', (job, err) => console.warn(`call ${job?.data.callId} failed (attempt ${job?.attemptsMade}): ${err.message}`));
  console.log(`worker listening on "${SCORING_QUEUE}" with ${llm.name}, concurrency ${config.workerConcurrency}`);
  return worker;
}

if (require.main === module) {
  bootstrap()
    .then(({ deps, llm, redis }) => {
      const worker = startWorker(deps, llm, redis);
      const shutdown = async () => {
        await worker.close(); // finish in-flight jobs before exiting
        process.exit(0);
      };
      process.on('SIGTERM', shutdown);
      process.on('SIGINT', shutdown);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

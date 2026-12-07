import { Client } from '@elastic/elasticsearch';
import IORedis from 'ioredis';
import { config } from './config';
import { MongoCallRepo, connectMongo } from './repo/mongo';
import { AnthropicLlmClient, MockLlmClient, type LlmClient } from './scoring/llm';
import { SCORECARD_TOOL_SCHEMA } from './scoring/schema';
import { CachedSearchService } from './services/cachedSearch';
import { BullScoringQueue, LocalStorage, RedisCounters, S3Storage } from './services/infra.impl';
import { ElasticSearchService } from './services/search.impl';
import type { Deps } from './types';

/** Wires real infrastructure. Shared by the API server and the worker. */
export async function bootstrap() {
  await connectMongo(config.mongoUrl);

  // BullMQ requires maxRetriesPerRequest: null on its Redis connection.
  const redis = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });

  const es = new Client({ node: config.esUrl });
  const search = new CachedSearchService(new ElasticSearchService(es, config.esIndex), redis, config.searchCacheTtlSeconds);
  await search.ensureIndex();

  const llm: LlmClient =
    config.llmProvider === 'anthropic'
      ? new AnthropicLlmClient(config.anthropicApiKey, config.llmModel, SCORECARD_TOOL_SCHEMA)
      : new MockLlmClient();

  const deps: Deps = {
    repo: new MongoCallRepo(),
    queue: new BullScoringQueue(redis),
    search,
    storage: config.s3Bucket ? new S3Storage(config.s3Bucket, config.awsRegion) : new LocalStorage(config.localStorageDir),
    counters: new RedisCounters(redis),
    uploadRateLimitPerMinute: config.uploadRateLimitPerMinute,
  };

  return { deps, llm, redis };
}

import 'dotenv/config';

const num = (value: string | undefined, fallback: number) => (value ? Number(value) : fallback);

export const config = {
  port: num(process.env.PORT, 3000),
  mongoUrl: process.env.MONGO_URL ?? 'mongodb://localhost:27017/pitchpilot',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  esUrl: process.env.ELASTICSEARCH_URL ?? 'http://localhost:9200',
  esIndex: process.env.ES_INDEX ?? 'calls',

  // "mock" runs a rule-based scorer so the whole app works without an API key.
  llmProvider: (process.env.LLM_PROVIDER ?? 'mock') as 'anthropic' | 'mock',
  anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? '',
  llmModel: process.env.LLM_MODEL ?? 'claude-haiku-5-5',

  // If S3_BUCKET is empty, raw transcripts are saved to a local folder instead.
  s3Bucket: process.env.S3_BUCKET ?? '',
  awsRegion: process.env.AWS_REGION ?? 'ap-south-1',
  localStorageDir: process.env.LOCAL_STORAGE_DIR ?? './uploads',

  uploadRateLimitPerMinute: num(process.env.UPLOAD_RATE_LIMIT, 20),
  searchCacheTtlSeconds: num(process.env.SEARCH_CACHE_TTL, 60),
  workerConcurrency: num(process.env.WORKER_CONCURRENCY, 4),
  runWorkerInline: process.env.RUN_WORKER_INLINE === 'true',
};

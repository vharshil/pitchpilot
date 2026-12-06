import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Queue } from 'bullmq';
import type IORedis from 'ioredis';
import type { CounterStore, ObjectStorage, ScoringQueue } from '../types';

export const SCORING_QUEUE = 'score-call';

/** BullMQ queue backed by Redis: retries failed jobs 3 times with exponential backoff. */
export class BullScoringQueue implements ScoringQueue {
  private queue: Queue;
  constructor(connection: IORedis) {
    this.queue = new Queue(SCORING_QUEUE, { connection });
  }
  async enqueue(callId: string) {
    await this.queue.add(
      'score',
      { callId },
      { jobId: `${callId}-${Date.now()}`, attempts: 3, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: 1000, removeOnFail: 5000 },
    );
  }
}

export class RedisCounters implements CounterStore {
  constructor(private redis: IORedis) {}
  async incr(key: string, ttlSeconds: number) {
    const [[, count]] = (await this.redis.multi().incr(key).expire(key, ttlSeconds, 'NX').exec()) as [[null, number]];
    return count;
  }
}

export class S3Storage implements ObjectStorage {
  private s3: S3Client;
  constructor(private bucket: string, region: string) {
    this.s3 = new S3Client({ region }); // credentials come from the EC2 IAM role or env vars
  }
  async put(key: string, body: string, contentType: string) {
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }));
    return `s3://${this.bucket}/${key}`;
  }
}

export class LocalStorage implements ObjectStorage {
  constructor(private dir: string) {}
  async put(key: string, body: string) {
    const file = path.join(this.dir, key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body, 'utf8');
    return `file://${path.resolve(file)}`;
  }
}

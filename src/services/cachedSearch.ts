import { createHash } from 'node:crypto';
import type { Analytics, Call, SearchParams, SearchResult, SearchService } from '../types';

/** Minimal slice of a Redis client this cache needs (ioredis satisfies it). */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: 'EX', seconds: number): Promise<unknown>;
  incr(key: string): Promise<number>;
}

const VERSION_KEY = 'search:version';

/**
 * Cache-aside wrapper around a SearchService.
 * Invalidation uses a version counter: indexing a new call bumps the version,
 * so every older cached key simply stops being read and expires via TTL.
 */
export class CachedSearchService implements SearchService {
  hits = 0;
  misses = 0;

  constructor(private inner: SearchService, private kv: KeyValueStore, private ttlSeconds: number) {}

  ensureIndex() {
    return this.inner.ensureIndex();
  }

  async indexCall(call: Call) {
    await this.inner.indexCall(call);
    await this.kv.incr(VERSION_KEY);
  }

  private async cached<T>(name: string, params: unknown, load: () => Promise<T>): Promise<T & { cached?: boolean }> {
    const version = (await this.kv.get(VERSION_KEY)) ?? '0';
    const key = `search:${name}:v${version}:${createHash('sha1').update(JSON.stringify(params)).digest('hex')}`;
    const hit = await this.kv.get(key);
    if (hit) {
      this.hits++;
      return { ...JSON.parse(hit), cached: true };
    }
    this.misses++;
    const value = await load();
    await this.kv.set(key, JSON.stringify(value), 'EX', this.ttlSeconds);
    return { ...value, cached: false };
  }

  search(params: SearchParams): Promise<SearchResult> {
    return this.cached('q', params, () => this.inner.search(params));
  }

  analytics(): Promise<Analytics> {
    return this.cached('analytics', {}, () => this.inner.analytics());
  }
}

import type { CallMetrics, Segment } from './lib/transcript';
import type { GroundingReport, ObjectionCategory, Scorecard } from './scoring/schema';

export type CallStatus = 'queued' | 'processing' | 'scored' | 'failed';

export interface Call {
  id: string;
  title: string;
  repName: string;
  customer: string;
  status: CallStatus;
  rawKey: string; // where the original transcript is stored (S3 key or local path)
  segments: Segment[];
  metrics: CallMetrics;
  scorecard?: Scorecard;
  grounding?: GroundingReport;
  overallScore?: number;
  model?: string;
  error?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type NewCall = Omit<Call, 'id' | 'createdAt' | 'updatedAt'>;

// ---- Ports (interfaces). Real implementations live in services/*.impl.ts and repo/mongo.ts;
// ---- in-memory ones in repo/memory.ts and tests. Routes only depend on these.

export interface CallRepo {
  create(data: NewCall): Promise<Call>;
  findById(id: string): Promise<Call | null>;
  list(filter: { repName?: string; status?: CallStatus; limit: number }): Promise<Call[]>;
  update(id: string, patch: Partial<NewCall>): Promise<Call | null>;
}

export interface ScoringQueue {
  enqueue(callId: string): Promise<void>;
}

export interface SearchParams {
  q?: string;
  repName?: string;
  objection?: ObjectionCategory;
  minScore?: number;
  page: number;
  size: number;
}

export interface SearchHit {
  id: string;
  title: string;
  repName: string;
  customer: string;
  overallScore?: number;
  objectionCategories: string[];
  highlights: string[];
  createdAt: string;
}

export interface SearchResult {
  total: number;
  hits: SearchHit[];
  cached?: boolean;
}

export interface Analytics {
  objections: { category: string; count: number; handledRate: number }[];
  reps: { repName: string; calls: number; avgScore: number | null; avgTalkRatio: number | null }[];
}

export interface SearchService {
  ensureIndex(): Promise<void>;
  indexCall(call: Call): Promise<void>;
  search(params: SearchParams): Promise<SearchResult>;
  analytics(): Promise<Analytics>;
}

export interface ObjectStorage {
  put(key: string, body: string, contentType: string): Promise<string>;
}

export interface CounterStore {
  /** Increment a counter that expires after ttlSeconds; returns the new value. */
  incr(key: string, ttlSeconds: number): Promise<number>;
}

export interface Deps {
  repo: CallRepo;
  queue: ScoringQueue;
  search: SearchService;
  storage: ObjectStorage;
  counters: CounterStore;
  uploadRateLimitPerMinute: number;
}

import { randomUUID } from 'node:crypto';
import type { Call, CallRepo, CounterStore, NewCall, ObjectStorage } from '../types';

/** In-memory implementations used by tests (and handy for local experiments). */

export class MemoryCallRepo implements CallRepo {
  calls = new Map<string, Call>();

  async create(data: NewCall): Promise<Call> {
    const now = new Date();
    const call: Call = { ...structuredClone(data), id: randomUUID(), createdAt: now, updatedAt: now };
    this.calls.set(call.id, call);
    return structuredClone(call);
  }

  async findById(id: string) {
    const c = this.calls.get(id);
    return c ? structuredClone(c) : null;
  }

  async list({ repName, status, limit }: { repName?: string; status?: Call['status']; limit: number }) {
    return [...this.calls.values()]
      .filter((c) => (!repName || c.repName === repName) && (!status || c.status === status))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map((c) => structuredClone(c));
  }

  async update(id: string, patch: Partial<NewCall>) {
    const c = this.calls.get(id);
    if (!c) return null;
    const updated = { ...c, ...structuredClone(patch), updatedAt: new Date() };
    this.calls.set(id, updated);
    return structuredClone(updated);
  }
}

export class MemoryStorage implements ObjectStorage {
  objects = new Map<string, string>();
  async put(key: string, body: string) {
    this.objects.set(key, body);
    return `memory://${key}`;
  }
}

export class MemoryCounters implements CounterStore {
  private counts = new Map<string, number>();
  async incr(key: string) {
    const next = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, next);
    return next;
  }
}

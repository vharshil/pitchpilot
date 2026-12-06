import { Client } from '@elastic/elasticsearch';
import type { Analytics, Call, SearchParams, SearchResult, SearchService } from '../types';

/** Elasticsearch-backed full-text search and aggregations over scored calls. */
export class ElasticSearchService implements SearchService {
  constructor(private client: Client, private index: string) {}

  async ensureIndex() {
    if (await this.client.indices.exists({ index: this.index })) return;
    await this.client.indices.create({
      index: this.index,
      mappings: {
        properties: {
          title: { type: 'text' },
          repName: { type: 'keyword' },
          customer: { type: 'keyword' },
          transcript: { type: 'text', analyzer: 'english' },
          summary: { type: 'text' },
          overallScore: { type: 'float' },
          repTalkRatio: { type: 'float' },
          objectionCategories: { type: 'keyword' },
          objections: {
            type: 'nested',
            properties: { category: { type: 'keyword' }, handled: { type: 'byte' }, quote: { type: 'text' } },
          },
          createdAt: { type: 'date' },
        },
      },
    });
  }

  async indexCall(call: Call) {
    const objections = call.scorecard?.objections ?? [];
    await this.client.index({
      index: this.index,
      id: call.id,
      document: {
        title: call.title,
        repName: call.repName,
        customer: call.customer,
        transcript: call.segments.map((s) => `${s.label}: ${s.text}`).join('\n'),
        summary: call.scorecard?.summary ?? '',
        overallScore: call.overallScore,
        repTalkRatio: call.metrics.repTalkRatio,
        objectionCategories: [...new Set(objections.map((o) => o.category))],
        objections: objections.map((o) => ({ category: o.category, handled: o.handled ? 1 : 0, quote: o.quote })),
        createdAt: call.createdAt,
      },
      refresh: 'wait_for',
    });
  }

  async search({ q, repName, objection, minScore, page, size }: SearchParams): Promise<SearchResult> {
    const filter: object[] = [];
    if (repName) filter.push({ term: { repName } });
    if (objection) filter.push({ term: { objectionCategories: objection } });
    if (minScore !== undefined) filter.push({ range: { overallScore: { gte: minScore } } });

    const res = await this.client.search<Record<string, any>>({
      index: this.index,
      from: (page - 1) * size,
      size,
      query: {
        bool: {
          must: q ? [{ multi_match: { query: q, fields: ['title^2', 'transcript', 'summary', 'objections.quote'] } }] : [{ match_all: {} }],
          filter,
        },
      },
      sort: q ? ['_score'] : [{ createdAt: 'desc' }],
      highlight: {
        fields: { transcript: { fragment_size: 160, number_of_fragments: 3 } },
        pre_tags: ['<mark>'],
        post_tags: ['</mark>'],
      },
      _source: ['title', 'repName', 'customer', 'overallScore', 'objectionCategories', 'createdAt'],
    });

    const total = typeof res.hits.total === 'number' ? res.hits.total : res.hits.total?.value ?? 0;
    return {
      total,
      hits: res.hits.hits.map((h) => ({
        id: h._id!,
        title: h._source!.title,
        repName: h._source!.repName,
        customer: h._source!.customer,
        overallScore: h._source!.overallScore,
        objectionCategories: h._source!.objectionCategories ?? [],
        highlights: h.highlight?.transcript ?? [],
        createdAt: h._source!.createdAt,
      })),
    };
  }

  async analytics(): Promise<Analytics> {
    const res = await this.client.search({
      index: this.index,
      size: 0,
      aggs: {
        objections: {
          nested: { path: 'objections' },
          aggs: { byCategory: { terms: { field: 'objections.category', size: 10 }, aggs: { handledRate: { avg: { field: 'objections.handled' } } } } },
        },
        reps: {
          terms: { field: 'repName', size: 50 },
          aggs: { avgScore: { avg: { field: 'overallScore' } }, avgTalkRatio: { avg: { field: 'repTalkRatio' } } },
        },
      },
    });
    const aggs = res.aggregations as any;
    return {
      objections: aggs.objections.byCategory.buckets.map((b: any) => ({
        category: b.key,
        count: b.doc_count,
        handledRate: Math.round((b.handledRate.value ?? 0) * 100) / 100,
      })),
      reps: aggs.reps.buckets.map((b: any) => ({
        repName: b.key,
        calls: b.doc_count,
        avgScore: b.avgScore.value === null ? null : Math.round(b.avgScore.value),
        avgTalkRatio: b.avgTalkRatio.value === null ? null : Math.round(b.avgTalkRatio.value * 100) / 100,
      })),
    };
  }
}

/**
 * Offline evaluation: how well does the scorer agree with human labels?
 * Usage: LLM_PROVIDER=anthropic ANTHROPIC_API_KEY=... npm run eval
 *        npm run eval                (mock rule-based scorer, the baseline)
 *
 * Reports, per criterion: mean absolute error, exact match and "within 1 point" agreement;
 * objection-detection precision / recall; and how many quotes the grounding check rejected.
 */
import { readFileSync } from 'node:fs';
import { config } from '../src/config';
import { parseTranscript } from '../src/lib/transcript';
import { AnthropicLlmClient, MockLlmClient, type LlmClient } from '../src/scoring/llm';
import { SCORECARD_TOOL_SCHEMA } from '../src/scoring/schema';
import { scoreTranscript } from '../src/scoring/scorer';
import type { GeneratedCall } from './generator';

const file = process.argv[2] ?? 'data/eval/labeled.json';
const set: GeneratedCall[] = JSON.parse(readFileSync(file, 'utf8'));

const llm: LlmClient =
  config.llmProvider === 'anthropic' ? new AnthropicLlmClient(config.anthropicApiKey, config.llmModel, SCORECARD_TOOL_SCHEMA) : new MockLlmClient();

type Stat = { n: number; absErr: number; exact: number; within1: number };
const stats: Record<string, Stat> = {};
let tp = 0, fp = 0, fn = 0, evidenceTotal = 0, evidenceRejected = 0, objectionsRejected = 0, failures = 0;
const started = Date.now();

async function main() {
  for (const item of set) {
    const segments = parseTranscript(item.transcript, item.repName);
    let result;
    try {
      result = await scoreTranscript(segments, llm);
    } catch (e) {
      failures++;
      console.warn(`failed: ${item.title}: ${(e as Error).message}`);
      continue;
    }
    for (const [criterion, human] of Object.entries(item.labels)) {
      if (criterion === 'objections' || human === null) continue;
      const model = result.scorecard.criteria.find((c) => c.criterion === criterion)!.score;
      const s = (stats[criterion] ??= { n: 0, absErr: 0, exact: 0, within1: 0 });
      const diff = Math.abs(model - (human as number));
      s.n++;
      s.absErr += diff;
      if (diff === 0) s.exact++;
      if (diff <= 1) s.within1++;
    }
    const predicted = new Set<string>(result.scorecard.objections.map((o) => o.category));
    const actual = new Set(item.labels.objections);
    for (const p of predicted) actual.has(p) ? tp++ : fp++;
    for (const a of actual) if (!predicted.has(a)) fn++;
    evidenceTotal += result.grounding.evidenceTotal;
    evidenceRejected += result.grounding.evidenceRejected;
    objectionsRejected += result.grounding.objectionsRejected;
  }

  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  console.log(`\nScorer: ${llm.name}   calls: ${set.length}   failed: ${failures}   time: ${((Date.now() - started) / 1000).toFixed(1)}s\n`);
  console.table(
    Object.fromEntries(
      Object.entries(stats).map(([k, s]) => [k, { n: s.n, MAE: (s.absErr / s.n).toFixed(2), exact: pct(s.exact / s.n), 'within ±1': pct(s.within1 / s.n) }]),
    ),
  );
  const precision = tp + fp ? tp / (tp + fp) : 1;
  const recall = tp + fn ? tp / (tp + fn) : 1;
  console.log(`Objection detection: precision ${pct(precision)}, recall ${pct(recall)}`);
  console.log(`Grounding: ${evidenceRejected}/${evidenceTotal} evidence quotes rejected (${pct(evidenceTotal ? evidenceRejected / evidenceTotal : 0)}), ${objectionsRejected} objections rejected`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

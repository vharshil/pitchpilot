import type { Segment } from '../lib/transcript';
import type { GroundingReport, LlmScorecard, Scorecard } from './schema';

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}'\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Fraction of the quote's words that appear in the same order in the text
 * (longest common subsequence over words, a classic dynamic-programming problem).
 * Tolerates small differences (an added or dropped filler word) but not invented sentences.
 * O(n*m) time and O(m) memory; transcript lines are short, so this is cheap.
 */
export function inOrderMatchRatio(quoteTokens: string[], textTokens: string[]): number {
  if (!quoteTokens.length) return 0;
  const row = new Array(textTokens.length + 1).fill(0);
  for (let i = 1; i <= quoteTokens.length; i++) {
    let diagonal = 0; // value of row[j-1] from the previous i
    for (let j = 1; j <= textTokens.length; j++) {
      const above = row[j];
      row[j] = quoteTokens[i - 1] === textTokens[j - 1] ? diagonal + 1 : Math.max(row[j], row[j - 1]);
      diagonal = above;
    }
  }
  return row[textTokens.length] / quoteTokens.length;
}

export const FUZZY_THRESHOLD = 0.8;

/**
 * A quote is grounded if it appears in the cited segment (or, if the model got the
 * index wrong, anywhere in the transcript). Returns the segment where it was found, or -1.
 */
export function findQuote(quote: string, segments: Segment[], citedSegment: number): number {
  const q = normalize(quote);
  if (q.length < 3) return -1;
  const qTokens = q.split(' ');

  const cited = segments[citedSegment];
  const ordered = cited ? [cited, ...segments.filter((s) => s.index !== citedSegment)] : segments;

  for (const seg of ordered) {
    const t = normalize(seg.text);
    if (t.includes(q)) return seg.index;
    if (qTokens.length >= 4 && inOrderMatchRatio(qTokens, t.split(' ')) >= FUZZY_THRESHOLD) {
      return seg.index;
    }
  }
  return -1;
}

/**
 * Hallucination guard: drop any evidence or objection whose quote is not in the transcript.
 * A criterion whose evidence was all rejected is kept but flagged `unsupported` so the UI can warn.
 */
export function applyGrounding(card: LlmScorecard, segments: Segment[]): { scorecard: Scorecard; report: GroundingReport } {
  const report: GroundingReport = {
    evidenceTotal: 0,
    evidenceGrounded: 0,
    evidenceRejected: 0,
    objectionsRejected: 0,
    rejected: [],
  };

  const criteria = card.criteria.map((c) => {
    const kept = [];
    for (const ev of c.evidence) {
      report.evidenceTotal++;
      const found = findQuote(ev.quote, segments, ev.segment);
      if (found >= 0) {
        report.evidenceGrounded++;
        kept.push({ quote: ev.quote, segment: found });
      } else {
        report.evidenceRejected++;
        report.rejected.push({ kind: 'evidence', quote: ev.quote, segment: ev.segment, reason: 'quote not found in transcript' });
      }
    }
    return { ...c, evidence: kept, unsupported: c.evidence.length > 0 && kept.length === 0 };
  });

  const objections = [];
  for (const o of card.objections) {
    const found = findQuote(o.quote, segments, o.segment);
    const seg = segments[found];
    if (found >= 0 && seg.speaker === 'customer') {
      objections.push({ ...o, segment: found });
    } else {
      report.objectionsRejected++;
      report.rejected.push({
        kind: 'objection',
        quote: o.quote,
        segment: o.segment,
        reason: found < 0 ? 'quote not found in transcript' : 'objection attributed to the rep, not the customer',
      });
    }
  }

  return { scorecard: { summary: card.summary, criteria, objections }, report };
}

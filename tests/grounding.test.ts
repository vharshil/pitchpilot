import { parseTranscript } from '../src/lib/transcript';
import { applyGrounding, findQuote, normalize } from '../src/scoring/grounding';
import type { LlmScorecard } from '../src/scoring/schema';

const segments = parseTranscript(
  [
    'Rep: How does your team onboard new reps today?',
    'Customer: Honestly, the price feels expensive for a team our size.',
    "Rep: I understand, that's a fair point. Many teams see ROI within one quarter.",
  ].join('\n'),
);

describe('normalize', () => {
  it('lowercases and strips punctuation', () => {
    expect(normalize('  Hello,   WORLD!! ')).toBe('hello world');
  });
});

describe('findQuote', () => {
  it('finds exact quotes in the cited segment', () => {
    expect(findQuote('the price feels expensive', segments, 1)).toBe(1);
  });

  it('ignores punctuation and case differences', () => {
    expect(findQuote('HONESTLY the price, feels expensive', segments, 1)).toBe(1);
  });

  it('recovers when the model cites the wrong segment index', () => {
    expect(findQuote('How does your team onboard new reps', segments, 2)).toBe(0);
  });

  it('tolerates a small difference in a long quote', () => {
    expect(findQuote('Many teams see ROI within one single quarter', segments, 2)).toBe(2);
  });

  it('rejects invented quotes', () => {
    expect(findQuote('We will sign the contract tomorrow', segments, 1)).toBe(-1);
  });

  it('rejects quotes that are too short to be meaningful', () => {
    expect(findQuote('a', segments, 0)).toBe(-1);
  });
});

describe('applyGrounding', () => {
  const card: LlmScorecard = {
    summary: 'test',
    criteria: [
      { criterion: 'discovery', score: 4, feedback: 'ok', evidence: [{ quote: 'How does your team onboard new reps today?', segment: 0 }] },
      { criterion: 'next_steps', score: 5, feedback: 'great close', evidence: [{ quote: 'Let us meet on Friday at noon', segment: 2 }] },
      { criterion: 'professionalism', score: 4, feedback: 'fine', evidence: [] },
    ],
    objections: [
      { category: 'pricing', quote: 'the price feels expensive', segment: 1, handled: true },
      { category: 'timing', quote: 'we will revisit next quarter', segment: 1, handled: false },
      { category: 'need', quote: 'Many teams see ROI within one quarter', segment: 2, handled: false },
    ],
  };

  const { scorecard, report } = applyGrounding(card, segments);

  it('keeps grounded evidence and drops invented evidence', () => {
    expect(scorecard.criteria[0].evidence).toHaveLength(1);
    expect(scorecard.criteria[1].evidence).toHaveLength(0);
  });

  it('flags criteria whose evidence was all invented', () => {
    expect(scorecard.criteria[0].unsupported).toBe(false);
    expect(scorecard.criteria[1].unsupported).toBe(true);
    expect(scorecard.criteria[2].unsupported).toBe(false); // no evidence claimed, nothing to reject
  });

  it('drops invented objections and objections spoken by the rep', () => {
    expect(scorecard.objections.map((o) => o.category)).toEqual(['pricing']);
    expect(report.objectionsRejected).toBe(2);
    expect(report.rejected.find((r) => r.quote.startsWith('Many'))?.reason).toMatch(/rep/);
  });

  it('counts evidence in the report', () => {
    expect(report).toMatchObject({ evidenceTotal: 2, evidenceGrounded: 1, evidenceRejected: 1 });
  });
});

describe('inOrderMatchRatio', () => {
  it('scores word overlap in order', () => {
    const { inOrderMatchRatio } = jest.requireActual('../src/scoring/grounding');
    expect(inOrderMatchRatio(['a', 'b', 'c', 'd'], ['a', 'x', 'b', 'c', 'd'])).toBe(1);
    expect(inOrderMatchRatio(['d', 'c', 'b', 'a'], ['a', 'b', 'c', 'd'])).toBe(0.25);
    expect(inOrderMatchRatio([], ['a'])).toBe(0);
  });

  it('rejects a made-up sentence built from common words', () => {
    expect(findQuote('the team feels the price is fine for us', segments, 1)).toBe(-1);
  });
});

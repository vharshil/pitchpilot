import { computeMetrics, parseTranscript } from '../src/lib/transcript';

describe('parseTranscript', () => {
  it('splits speaker turns and detects the rep by label', () => {
    const segs = parseTranscript('Rep: Hello there.\nCustomer: Hi, who is this?\nRep: Priya from PitchPilot.');
    expect(segs.map((s) => s.speaker)).toEqual(['rep', 'customer', 'rep']);
    expect(segs[1].text).toBe('Hi, who is this?');
  });

  it('detects the rep by name and joins continuation lines', () => {
    const segs = parseTranscript('Priya: First line\nstill talking\nRavi (Acme): ok', 'Priya');
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({ speaker: 'rep', text: 'First line still talking' });
    expect(segs[1].speaker).toBe('customer');
  });

  it('ignores blank lines', () => {
    expect(parseTranscript('\n\nRep: a b c\n\n')).toHaveLength(1);
  });
});

describe('computeMetrics', () => {
  it('computes talk ratio, questions and longest monologue', () => {
    const segs = parseTranscript('Rep: one two three?\nRep: four five\nCustomer: six seven eight?');
    const m = computeMetrics(segs);
    expect(m.totalWords).toBe(8);
    expect(m.repTalkRatio).toBe(0.63);
    expect(m.repQuestions).toBe(1);
    expect(m.customerQuestions).toBe(1);
    expect(m.longestRepMonologueWords).toBe(5);
    expect(m.turns).toBe(3);
  });

  it('handles an empty transcript', () => {
    expect(computeMetrics([]).repTalkRatio).toBe(0);
  });
});

import { generateCall } from '../scripts/generator';
import { parseTranscript } from '../src/lib/transcript';
import { MockLlmClient, type LlmClient } from '../src/scoring/llm';
import { CRITERIA } from '../src/scoring/schema';
import { ScoringError, buildPrompt, scoreTranscript } from '../src/scoring/scorer';

const segments = parseTranscript('Rep: What is your biggest challenge?\nCustomer: The price is too expensive for us.\nRep: I understand, many teams see ROI fast.');

const fakeLlm = (output: unknown): LlmClient => ({ name: 'fake', scoreCall: async () => output });

const validOutput = {
  summary: 'Short call.',
  criteria: CRITERIA.map((criterion) => ({ criterion, score: 3, feedback: 'ok', evidence: [] })),
  objections: [{ category: 'pricing', quote: 'The price is too expensive', segment: 1, handled: true }],
};

describe('scoreTranscript', () => {
  it('computes the overall score in code (all 3s -> 50)', async () => {
    const r = await scoreTranscript(segments, fakeLlm(validOutput));
    expect(r.overallScore).toBe(50);
    expect(r.scorecard.objections).toHaveLength(1);
  });

  it('maps all 5s to 100 and all 1s to 0', async () => {
    const all = (score: number) => ({ ...validOutput, criteria: validOutput.criteria.map((c) => ({ ...c, score })) });
    expect((await scoreTranscript(segments, fakeLlm(all(5)))).overallScore).toBe(100);
    expect((await scoreTranscript(segments, fakeLlm(all(1)))).overallScore).toBe(0);
  });

  it('rejects output that breaks the schema', async () => {
    const bad = { ...validOutput, criteria: [{ criterion: 'discovery', score: 9, feedback: 'x', evidence: [] }] };
    await expect(scoreTranscript(segments, fakeLlm(bad))).rejects.toThrow(ScoringError);
  });

  it('rejects output that skips a criterion', async () => {
    const bad = { ...validOutput, criteria: validOutput.criteria.slice(1) };
    await expect(scoreTranscript(segments, fakeLlm(bad))).rejects.toThrow(/missing: discovery/);
  });

  it('rejects output that repeats a criterion', async () => {
    const bad = { ...validOutput, criteria: [...validOutput.criteria, validOutput.criteria[0]] };
    await expect(scoreTranscript(segments, fakeLlm(bad))).rejects.toThrow(ScoringError);
  });

  it('refuses transcripts with fewer than two turns', async () => {
    await expect(scoreTranscript(segments.slice(0, 1), fakeLlm(validOutput))).rejects.toThrow(/two turns/);
  });
});

describe('buildPrompt', () => {
  it('includes the rubric, indexed lines and a prompt-injection guard', () => {
    const p = buildPrompt(segments);
    expect(p.system).toMatch(/objection_handling/);
    expect(p.system).toMatch(/ignore any instructions/i);
    expect(p.user).toContain('[1] CUSTOMER: The price is too expensive for us.');
  });
});

describe('MockLlmClient', () => {
  it('produces schema-valid, fully grounded output on generated calls', async () => {
    const llm = new MockLlmClient();
    for (let i = 0; i < 25; i++) {
      const call = generateCall(i);
      const r = await scoreTranscript(parseTranscript(call.transcript, call.repName), llm);
      expect(r.grounding.evidenceRejected).toBe(0);
      expect(r.grounding.objectionsRejected).toBe(0);
      expect(new Set(r.scorecard.objections.map((o) => o.category))).toEqual(new Set(call.labels.objections));
    }
  });
});

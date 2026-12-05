import type { Segment } from '../lib/transcript';
import { CRITERIA, type Criterion, type LlmScorecard, type ObjectionCategory } from './schema';

export interface ScoringPrompt {
  system: string;
  user: string;
  segments: Segment[];
}

/** Anything that can turn a prompt into (untrusted) scorecard JSON. */
export interface LlmClient {
  readonly name: string;
  scoreCall(prompt: ScoringPrompt): Promise<unknown>;
}

// ---------------------------------------------------------------------------
// Mock client: rule-based, deterministic. Lets the app, tests and seed data run
// with no API key, and acts as a baseline to compare the real model against.
// ---------------------------------------------------------------------------

const OBJECTION_PATTERNS: [ObjectionCategory, RegExp][] = [
  ['pricing', /\b(price|pricing|cost|costs|expensive|budget|afford|cheaper|discount)\b/i],
  ['timing', /\b(next quarter|not now|later this year|bad time|too busy|timeline|wait until)\b/i],
  ['competitor', /\b(already use|currently use|competitor|other vendor|switch from|we have a tool)\b/i],
  ['authority', /\b(my boss|my manager|need approval|decision maker|check with|leadership|cfo)\b/i],
  ['need', /\b(don't need|do not need|not a priority|not sure we need|works fine)\b/i],
];

const HANDLING = /\b(understand|fair point|good question|that makes sense|many teams|for example|case study|roi|let me show|what if)\b/i;
const NEXT_STEP = /\b(next (week|monday|tuesday|wednesday|thursday|friday)|calendar invite|book a|schedule|follow[- ]up on|send (you|over) the|demo on)\b/i;
const VALUE = /\b(you mentioned|you said|based on what you|for your team|save you|reduce your|help you)\b/i;
const LISTENING = /\b(so what i'm hearing|if i understand|to summarise|to summarize|you mentioned|you said|just to confirm)\b/i;

const firstSentence = (text: string) => (text.match(/^[^.?!]+[.?!]?/)?.[0] ?? text).trim();
const clamp = (n: number) => Math.max(1, Math.min(5, Math.round(n)));

export class MockLlmClient implements LlmClient {
  readonly name = 'mock-rules';

  async scoreCall({ segments }: ScoringPrompt): Promise<LlmScorecard> {
    const rep = segments.filter((s) => s.speaker === 'rep');
    const customer = segments.filter((s) => s.speaker === 'customer');
    const repQuestions = rep.filter((s) => s.text.includes('?'));

    const objections = [];
    for (const seg of customer) {
      for (const [category, pattern] of OBJECTION_PATTERNS) {
        if (!pattern.test(seg.text)) continue;
        const reply = segments[seg.index + 1];
        const handled = !!reply && reply.speaker === 'rep' && HANDLING.test(reply.text);
        objections.push({ category, quote: firstSentence(seg.text), segment: seg.index, handled });
        break;
      }
    }

    const evidenceFor = (matches: Segment[]) => matches.slice(0, 2).map((s) => ({ quote: firstSentence(s.text), segment: s.index }));
    const handledRatio = objections.length ? objections.filter((o) => o.handled).length / objections.length : 1;
    const nextStep = rep.filter((s) => NEXT_STEP.test(s.text));
    const value = rep.filter((s) => VALUE.test(s.text));
    const listening = rep.filter((s) => LISTENING.test(s.text));

    const scores: Record<Criterion, { score: number; feedback: string; evidence: { quote: string; segment: number }[] }> = {
      discovery: {
        score: clamp(1 + repQuestions.length),
        feedback: repQuestions.length >= 3 ? 'Good range of discovery questions.' : 'Ask more open questions about the customer’s goals before pitching.',
        evidence: evidenceFor(repQuestions),
      },
      active_listening: {
        score: clamp(2 + listening.length * 1.5),
        feedback: listening.length ? 'You reflected the customer’s words back to them.' : 'Summarise what the customer said before moving on.',
        evidence: evidenceFor(listening),
      },
      value_articulation: {
        score: clamp(2 + value.length * 1.5),
        feedback: value.length ? 'Value was tied to the customer’s own needs.' : 'Connect features to the specific problem the customer described.',
        evidence: evidenceFor(value),
      },
      objection_handling: {
        score: objections.length ? clamp(1 + handledRatio * 4) : 3,
        feedback: handledRatio === 1 ? 'Objections were acknowledged and answered.' : 'Acknowledge each objection and answer it with evidence before moving on.',
        evidence: evidenceFor(objections.filter((o) => o.handled).map((o) => segments[o.segment + 1])),
      },
      next_steps: {
        score: nextStep.length ? 5 : 2,
        feedback: nextStep.length ? 'Clear next step agreed.' : 'Close with a specific, dated next step.',
        evidence: evidenceFor(nextStep),
      },
      professionalism: { score: 4, feedback: 'Professional tone throughout.', evidence: [] },
    };

    return {
      summary: `Call with ${customer.length} customer turns and ${objections.length} objection(s) raised.`,
      criteria: CRITERIA.map((criterion) => ({ criterion, ...scores[criterion] })),
      objections,
    };
  }
}

// ---------------------------------------------------------------------------
// Anthropic client: forces the model to answer through a tool whose input
// schema is the scorecard, so the response is structured JSON, not prose.
// ---------------------------------------------------------------------------

export class AnthropicLlmClient implements LlmClient {
  readonly name: string;
  private client: import('@anthropic-ai/sdk').default;

  constructor(apiKey: string, private model: string, private toolSchema: object) {
    if (!apiKey) throw new Error('ANTHROPIC_API_KEY is required when LLM_PROVIDER=anthropic');
    // Imported lazily so tests and mock mode never load the SDK.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Anthropic = require('@anthropic-ai/sdk').default;
    this.client = new Anthropic({ apiKey });
    this.name = `anthropic:${model}`;
  }

  async scoreCall({ system, user }: ScoringPrompt): Promise<unknown> {
    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 2000,
      system,
      tools: [
        {
          name: 'submit_scorecard',
          description: 'Submit the scored rubric for this sales call.',
          input_schema: this.toolSchema as { type: 'object'; [k: string]: unknown },
        },
      ],
      tool_choice: { type: 'tool', name: 'submit_scorecard' },
      messages: [{ role: 'user', content: user }],
    });
    const block = response.content.find((b: { type: string }) => b.type === 'tool_use') as { input: unknown } | undefined;
    if (!block) throw new Error('Model did not call submit_scorecard');
    return block.input;
  }
}

import { z } from 'zod';

export const CRITERIA = [
  'discovery',
  'active_listening',
  'value_articulation',
  'objection_handling',
  'next_steps',
  'professionalism',
] as const;
export type Criterion = (typeof CRITERIA)[number];

export const CRITERIA_DESCRIPTIONS: Record<Criterion, string> = {
  discovery: 'Rep asks open questions to understand the customer’s situation, pain and goals.',
  active_listening: 'Rep builds on what the customer said, summarises, and does not talk over them.',
  value_articulation: 'Rep ties the product to the customer’s stated needs, not generic features.',
  objection_handling: 'Rep acknowledges objections, asks clarifying questions, and responds with relevant evidence.',
  next_steps: 'Call ends with a concrete, dated next step agreed by both sides.',
  professionalism: 'Clear, polite, structured; respects the customer’s time.',
};

export const OBJECTION_CATEGORIES = ['pricing', 'timing', 'competitor', 'authority', 'need', 'other'] as const;
export type ObjectionCategory = (typeof OBJECTION_CATEGORIES)[number];

export const EvidenceSchema = z.object({
  quote: z.string().min(3),
  segment: z.number().int().nonnegative(),
});

export const CriterionScoreSchema = z.object({
  criterion: z.enum(CRITERIA),
  score: z.number().int().min(1).max(5),
  feedback: z.string().min(1),
  evidence: z.array(EvidenceSchema).max(3),
});

export const ObjectionSchema = z.object({
  category: z.enum(OBJECTION_CATEGORIES),
  quote: z.string().min(3),
  segment: z.number().int().nonnegative(),
  handled: z.boolean(),
});

/** Shape the LLM must return. Anything else is rejected before it reaches the database. */
export const LlmScorecardSchema = z.object({
  summary: z.string().min(1),
  criteria: z.array(CriterionScoreSchema).min(1),
  objections: z.array(ObjectionSchema),
});

export type Evidence = z.infer<typeof EvidenceSchema>;
export type CriterionScore = z.infer<typeof CriterionScoreSchema>;
export type Objection = z.infer<typeof ObjectionSchema>;
export type LlmScorecard = z.infer<typeof LlmScorecardSchema>;

export interface GradedCriterion extends CriterionScore {
  /** true when the model cited evidence but none of it was found in the transcript */
  unsupported: boolean;
}

export interface Scorecard {
  summary: string;
  criteria: GradedCriterion[];
  objections: Objection[];
}

export interface GroundingReport {
  evidenceTotal: number;
  evidenceGrounded: number;
  evidenceRejected: number;
  objectionsRejected: number;
  rejected: { kind: 'evidence' | 'objection'; quote: string; segment: number; reason: string }[];
}

/** JSON Schema handed to the LLM as a tool definition (tool calling / structured output). */
export const SCORECARD_TOOL_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'Two-sentence summary of the call.' },
    criteria: {
      type: 'array',
      description: 'Exactly one entry per rubric criterion.',
      items: {
        type: 'object',
        properties: {
          criterion: { type: 'string', enum: [...CRITERIA] },
          score: { type: 'integer', minimum: 1, maximum: 5 },
          feedback: { type: 'string', description: 'One or two sentences of actionable coaching.' },
          evidence: {
            type: 'array',
            maxItems: 3,
            items: {
              type: 'object',
              properties: {
                quote: { type: 'string', description: 'Exact words copied from the transcript.' },
                segment: { type: 'integer', description: 'The [n] index of the line quoted.' },
              },
              required: ['quote', 'segment'],
            },
          },
        },
        required: ['criterion', 'score', 'feedback', 'evidence'],
      },
    },
    objections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          category: { type: 'string', enum: [...OBJECTION_CATEGORIES] },
          quote: { type: 'string', description: 'Exact customer words raising the objection.' },
          segment: { type: 'integer' },
          handled: { type: 'boolean', description: 'Did the rep address it convincingly?' },
        },
        required: ['category', 'quote', 'segment', 'handled'],
      },
    },
  },
  required: ['summary', 'criteria', 'objections'],
} as const;

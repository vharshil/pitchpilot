/**
 * Synthetic sales-call generator for seeding the app and building a starter eval set.
 * Each call is assembled from parts whose "quality" is known, so it comes with labels.
 * For real evaluation numbers, replace these with 30-50 calls you label yourself.
 */

export interface GeneratedCall {
  title: string;
  repName: string;
  customer: string;
  transcript: string;
  labels: {
    discovery: number;
    objection_handling: number | null;
    next_steps: number;
    objections: string[];
  };
}

// Small deterministic PRNG (mulberry32) so runs are reproducible.
export function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const REPS = ['Priya', 'Arjun', 'Meera', 'Rohan', 'Kavya'];
const COMPANIES = ['Acme Retail', 'Zenith Pharma', 'BlueOak Logistics', 'Nimbus Fintech', 'Lotus Foods', 'Vertex Telecom'];
const PRODUCTS = ['onboarding platform', 'sales coaching suite', 'training analytics tool'];

const DISCOVERY = [
  'How does your team onboard new sales reps today?',
  'What is the biggest challenge your managers face with coaching?',
  'How do you measure whether training is actually working?',
  'What would success look like for you six months from now?',
];

const OBJECTIONS: Record<string, { customer: string; good: string; bad: string }> = {
  pricing: {
    customer: 'Honestly the price feels expensive for a team our size.',
    good: 'I understand, that is a fair point. Many teams your size see the ROI within one quarter because ramp time drops.',
    bad: 'Well, that is our standard price.',
  },
  timing: {
    customer: 'We are too busy right now, maybe next quarter.',
    good: 'That makes sense. What if we start with a two-week pilot for one team so it does not disrupt the quarter?',
    bad: 'Okay, I will call you later then.',
  },
  competitor: {
    customer: 'We already use another vendor for training.',
    good: 'Good question to raise. For example, one customer kept their existing tool and used us only for call coaching.',
    bad: 'Our product is better than theirs.',
  },
  authority: {
    customer: 'I would need approval from my manager before anything.',
    good: 'That makes sense. What if I prepare a one-page summary you can share with your manager?',
    bad: 'Sure, let me know what they say.',
  },
};

export function generateCall(i: number, random = rng(i + 1)): GeneratedCall {
  const pick = <T>(arr: T[]) => arr[Math.floor(random() * arr.length)];
  const repName = pick(REPS);
  const customer = pick(COMPANIES);
  const product = pick(PRODUCTS);

  const lines: string[] = [];
  lines.push(`Rep: Hi, thanks for taking the time today. I am ${repName} from PitchPilot.`);
  lines.push('Customer: Thanks, happy to chat. We have about fifteen minutes.');

  const nQuestions = Math.floor(random() * 5); // 0..4
  for (const q of DISCOVERY.slice(0, nQuestions)) {
    lines.push(`Rep: ${q}`);
    lines.push(`Customer: ${pick(['It is mostly manual and slow.', 'We use spreadsheets and shadowing.', 'Hard to say, we do not track it well.', 'Ramp takes around four months.'])}`);
  }
  if (nQuestions >= 2 && random() > 0.4) lines.push('Rep: So what I am hearing is that ramp time is the main pain for your team.');
  lines.push(`Rep: Our ${product} ${nQuestions >= 2 ? 'can help you cut ramp time, based on what you shared' : 'has many features and dashboards'}.`);

  const objectionKeys = Object.keys(OBJECTIONS).filter(() => random() > 0.55);
  let handled = 0;
  for (const key of objectionKeys) {
    const o = OBJECTIONS[key];
    const good = random() > 0.4;
    if (good) handled++;
    lines.push(`Customer: ${o.customer}`);
    lines.push(`Rep: ${good ? o.good : o.bad}`);
  }

  const nextStep = random() > 0.4;
  lines.push(
    nextStep
      ? 'Rep: Can we book a demo on Thursday at 3 pm with your team? I will send you the calendar invite today.'
      : 'Rep: Okay, thanks for your time, talk soon.',
  );
  lines.push('Customer: Sounds good, thank you.');

  const objectionScore = objectionKeys.length ? Math.max(1, Math.min(5, Math.round(1 + (handled / objectionKeys.length) * 4))) : null;

  return {
    title: `${customer} intro call #${i + 1}`,
    repName,
    customer,
    transcript: lines.join('\n'),
    labels: {
      discovery: Math.min(5, 1 + nQuestions),
      objection_handling: objectionScore,
      next_steps: nextStep ? 5 : 2,
      objections: objectionKeys,
    },
  };
}

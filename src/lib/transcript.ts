export type Speaker = 'rep' | 'customer';

export interface Segment {
  index: number;
  speaker: Speaker;
  label: string;
  text: string;
}

export interface CallMetrics {
  repTalkRatio: number; // share of words spoken by the rep, 0..1
  repQuestions: number;
  customerQuestions: number;
  longestRepMonologueWords: number;
  totalWords: number;
  turns: number;
}

const REP_LABEL = /^(rep|sales|seller|agent|ae|sdr|bdr)\b/i;
const LINE = /^\s*([^:]{1,40}):\s*(.+)$/;

/**
 * Parses a transcript written as "Speaker: text" lines.
 * Lines without a speaker label are treated as a continuation of the previous turn.
 * A speaker is the rep if the label starts with Rep/Sales/AE/... or equals repName.
 */
export function parseTranscript(raw: string, repName?: string): Segment[] {
  const segments: Segment[] = [];
  const rep = repName?.trim().toLowerCase();

  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(LINE);
    if (!match) {
      const extra = line.trim();
      if (extra && segments.length) segments[segments.length - 1].text += ' ' + extra;
      continue;
    }
    const label = match[1].trim();
    const isRep = REP_LABEL.test(label) || (!!rep && label.toLowerCase().includes(rep));
    segments.push({ index: segments.length, speaker: isRep ? 'rep' : 'customer', label, text: match[2].trim() });
  }
  return segments;
}

const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Deterministic conversation metrics: computed in code, never asked of the LLM. */
export function computeMetrics(segments: Segment[]): CallMetrics {
  let repWords = 0;
  let total = 0;
  let repQuestions = 0;
  let customerQuestions = 0;
  let longest = 0;
  let run = 0;

  for (const s of segments) {
    const words = wordCount(s.text);
    const questions = (s.text.match(/\?/g) ?? []).length;
    total += words;
    if (s.speaker === 'rep') {
      repWords += words;
      repQuestions += questions;
      run += words;
      longest = Math.max(longest, run);
    } else {
      customerQuestions += questions;
      run = 0;
    }
  }

  return {
    repTalkRatio: total ? Math.round((repWords / total) * 100) / 100 : 0,
    repQuestions,
    customerQuestions,
    longestRepMonologueWords: longest,
    totalWords: total,
    turns: segments.length,
  };
}

export function formatForPrompt(segments: Segment[]): string {
  return segments.map((s) => `[${s.index}] ${s.speaker.toUpperCase()}: ${s.text}`).join('\n');
}

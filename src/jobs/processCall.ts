import { scoreTranscript } from '../scoring/scorer';
import type { LlmClient } from '../scoring/llm';
import type { CallRepo, SearchService } from '../types';

export interface ProcessDeps {
  repo: CallRepo;
  llm: LlmClient;
  search: SearchService;
}

/**
 * The background job: score a call with the LLM, store the result, index it for search.
 * Pure function of its dependencies, so it is unit-tested without Redis or a real model.
 * Throwing makes BullMQ retry; on the final attempt the call is marked failed.
 */
export async function processCall(callId: string, deps: ProcessDeps, opts: { finalAttempt: boolean } = { finalAttempt: true }) {
  const call = await deps.repo.findById(callId);
  if (!call) throw new Error(`Call ${callId} not found`);

  await deps.repo.update(callId, { status: 'processing', error: undefined });
  try {
    const result = await scoreTranscript(call.segments, deps.llm);
    const updated = await deps.repo.update(callId, {
      status: 'scored',
      scorecard: result.scorecard,
      grounding: result.grounding,
      overallScore: result.overallScore,
      model: result.model,
    });
    await deps.search.indexCall(updated!);
    return updated!;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await deps.repo.update(callId, { status: opts.finalAttempt ? 'failed' : 'queued', error: message });
    throw err;
  }
}

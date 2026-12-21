import type { CriterionEntry } from '../compile/types.ts';
import type { CriterionResult, CriterionState } from '../model/evidence.ts';

type Verdict = Pick<CriterionResult, 'status' | 'reason' | 'cases'>;

/** Results from a Markdown spec carry planned, unproven or proven (ADR-030). */
export function withState(
  entry: CriterionEntry,
  verdict: Verdict,
): Verdict & { state?: CriterionState } {
  if (!entry.source.endsWith('.md')) {
    return verdict;
  }
  const state: CriterionState =
    verdict.status === 'passed' ? 'proven' : verdict.status === 'draft' ? 'planned' : 'unproven';
  return { ...verdict, state };
}

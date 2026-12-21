import type { Contract } from '../compile/types.ts';
import { warning, type Problem } from '../model/problem.ts';

/** What a label gate judges: the IDs of the criteria with one of the labels, and unknown labels. */
export interface LabelSelection {
  /** Undefined when no label was asked for: every criterion is judged. */
  ids: ReadonlySet<string> | undefined;
  problems: Problem[];
}

/**
 * The criteria a `--label` gate judges. A label that no criterion carries is reported with the
 * code `label-unknown`, so a typo cannot pass a gate that judged nothing.
 */
export function selectByLabels(contract: Contract, labels: readonly string[] = []): LabelSelection {
  if (labels.length === 0) {
    return { ids: undefined, problems: [] };
  }
  const carried = new Set(contract.criteria.flatMap((entry) => entry.labels));
  const known = Array.from(carried).toSorted().join(', ') || 'none';
  const problems = labels
    .filter((label) => !carried.has(label))
    .map((label) =>
      warning('label-unknown', `No criterion carries the label "${label}". Labels: ${known}.`),
    );
  const ids = contract.criteria
    .filter((entry) => entry.labels.some((label) => labels.includes(label)))
    .map((entry) => entry.id);
  return { ids: new Set(ids), problems };
}

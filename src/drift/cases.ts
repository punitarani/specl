import type { ContractIndex } from '../compile/render-index.ts';
import type { CriterionEntry } from '../compile/types.ts';
import type { DriftFinding } from '../model/evidence.ts';
import type { DriftInputs } from './drift.ts';
import { finding } from './finding.ts';

const caseSetOf = (entry: CriterionEntry): string | undefined =>
  'caseSet' in entry.criterion.verify ? entry.criterion.verify.caseSet : undefined;

/** For each case set, the cases it lost that active criteria of the base required, and those criteria. */
function droppedBySet(index: ContractIndex, inputs: DriftInputs) {
  const current = new Map(inputs.contract.criteria.map((entry) => [entry.id, entry]));
  const dropped = new Map<string, { cases: Set<string>; criteria: string[] }>();
  for (const before of index.specs.flatMap((spec) => spec.criteria)) {
    const now = current.get(before.id);
    if (
      before.status !== 'active' ||
      !before.caseSet ||
      !now ||
      caseSetOf(now) !== before.caseSet
    ) {
      continue;
    }
    const lost = (before.cases ?? []).filter((name) => !(now.cases ?? []).includes(name));
    if (lost.length > 0) {
      const set = dropped.get(before.caseSet) ?? { cases: new Set<string>(), criteria: [] };
      for (const name of lost) {
        set.cases.add(name);
      }
      set.criteria.push(before.id);
      dropped.set(before.caseSet, set);
    }
  }
  return dropped;
}

/**
 * A case that a set held at the base and holds no more is a weaker promise for every criterion
 * that uses the set. It is excused only by a changeReason on the set that is new in this diff.
 */
export function droppedCaseDrift(index: ContractIndex, inputs: DriftInputs): DriftFinding[] {
  return Array.from(droppedBySet(index, inputs)).flatMap(([name, { cases, criteria }]) => {
    const reason = inputs.contract.caseSets.get(name)?.changeReason;
    if (reason !== undefined && reason !== index.caseSets?.[name]?.changeReason) {
      return [];
    }
    const named = criteria.length === 1 ? { criterion: criteria[0] } : { criteria };
    return finding('amended', inputs.rules.amended, {
      ...named,
      message: `Case set ${name} no longer holds ${Array.from(cases).join(', ')}, which ${criteria.join(', ')} required. Say why in the set's changeReason.`,
      files: [],
    });
  });
}

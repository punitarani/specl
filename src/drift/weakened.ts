import type { ContractIndex } from '../compile/render-index.ts';
import type { CriterionEntry } from '../compile/types.ts';
import type { DriftSeverity } from '../model/config.ts';
import type { DriftFinding } from '../model/evidence.ts';
import { finding } from './finding.ts';

type BaseCriterion = ContractIndex['specs'][number]['criteria'][number];

/** What drift compares for a rule of a Markdown spec, as the index records it. */
export interface Plan {
  statement: string;
  proofs: string[];
  breaks: number;
  risk?: 'low' | 'medium' | 'high';
  examples: number;
  planned: boolean;
}

const RISK = { low: 1, medium: 2, high: 3 } as const;

/** A rule's Proofs as its spec writes them: named tests, and commands in backticks. */
function proofsOf(verify: CriterionEntry['criterion']['verify']): string[] {
  if (verify.kind === 'recipe') {
    return verify.steps.map((step) => `\`${step.run}\``);
  }
  return 'proof' in verify ? (verify.proof ?? []) : [];
}

/** The same fields for a rule as it is now. */
export function planOf(entry: CriterionEntry): Plan {
  const { criterion } = entry;
  return {
    statement: '',
    proofs: proofsOf(criterion.verify),
    breaks: criterion.breaks?.length ?? 0,
    ...(criterion.risk ? { risk: criterion.risk } : {}),
    examples: criterion.examples?.rows.length ?? 0,
    planned: criterion.planned !== undefined,
  };
}

const lostProofs = (before: Plan, now: Plan): string[] =>
  before.proofs
    .filter((proof) => !now.proofs.includes(proof))
    .map((proof) => `lost Proof "${proof}"`);

/** Each way a rule asks less of the code than it did at the base, in words (ADR-035). */
export function weakenings(before: Plan, now: Plan): string[] {
  const riskBefore = before.risk ? RISK[before.risk] : 0;
  const riskNow = now.risk ? RISK[now.risk] : 0;
  return [
    ...(now.breaks < before.breaks ? [`lost ${before.breaks - now.breaks} of its Breaks`] : []),
    ...(riskNow < riskBefore ? [`Risk lowered from ${before.risk} to ${now.risk ?? 'none'}`] : []),
    ...lostProofs(before, now),
    ...(now.examples < before.examples
      ? [`lost ${before.examples - now.examples} example rows`]
      : []),
    ...(now.planned && !before.planned ? ['made planned again'] : []),
  ];
}

/**
 * A `weakened` warning for each rule of a Markdown spec that was removed or asks less than it did
 * at the base. A reason never silences it: it is shown as the record, and the spec's owners review
 * the change (ADR-035).
 */
export function weakenedPlans(
  before: readonly BaseCriterion[],
  current: ReadonlyMap<string, CriterionEntry>,
  { severity, source }: { severity: DriftSeverity; source: string },
): DriftFinding[] {
  return before.flatMap((base) => {
    if (!base.plan || base.status === 'deprecated') {
      return [];
    }
    const now = current.get(base.id);
    const changes = now ? weakenings(base.plan, planOf(now)) : ['was removed'];
    if (changes.length === 0) {
      return [];
    }
    const reason = now?.criterion.changeReason;
    const record = reason ? ` Reason given: ${reason}` : '';
    return finding('weakened', severity, {
      criterion: base.id,
      message: `${base.id} ${changes.join(', ')}. The spec's owners review this change.${record}`,
      files: [now?.source ?? source],
    });
  });
}

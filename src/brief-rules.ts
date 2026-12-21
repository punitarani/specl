import type { ContractIndex } from './compile/render-index.ts';
import type { Contract } from './compile/types.ts';
import { planOf, weakenings } from './drift/weakened.ts';
import { statementLines } from './model/statement.ts';

/** A rule of a Markdown spec that this diff changed, with its wording before and after. */
export interface ChangedRule {
  id: string;
  /** The statement at the base, or `undefined` for a new rule. */
  before?: string;
  /** The statement now, or `undefined` for a removed rule. */
  now?: string;
  /** Each way it asks less than it did: a removed Break, Proof or example row, a lowered Risk. */
  weakened: string[];
  reason?: string;
}

/**
 * Every rule of a Markdown spec whose wording changed, that was added or removed, or that asks less
 * than it did at the base (ADR-035). Rules of other formats are left out: their index has no wording.
 */
export function changedRules(base: ContractIndex | undefined, contract: Contract): ChangedRule[] {
  const before = new Map(
    (base?.specs ?? []).flatMap((spec) =>
      spec.criteria.flatMap((rule) => (rule.plan ? [[rule.id, rule.plan] as const] : [])),
    ),
  );
  const current = contract.criteria.filter((entry) => entry.source.endsWith('.md'));
  const changed = current.flatMap((entry): ChangedRule[] => {
    const was = before.get(entry.id);
    const now = statementLines(entry.criterion).join(' ');
    const weakened = was ? weakenings(was, planOf(entry)) : [];
    if (was && was.statement === now && weakened.length === 0) {
      return [];
    }
    const { changeReason } = entry.criterion;
    return [
      {
        id: entry.id,
        ...(was ? { before: was.statement } : {}),
        now,
        weakened,
        ...(changeReason ? { reason: changeReason } : {}),
      },
    ];
  });
  const kept = new Set(current.map((entry) => entry.id));
  const removed = Array.from(before)
    .filter(([id]) => !kept.has(id))
    .map(([id, plan]) => ({ id, before: plan.statement, weakened: ['was removed'] }));
  return [...changed, ...removed];
}

/** One changed rule as Markdown: its old and new wording, and every weakening. */
function ruleBlock(rule: ChangedRule): string {
  return [
    `### ${rule.id}`,
    `- Before: ${rule.before ?? '(new rule)'}`,
    `- Now: ${rule.now ?? '(removed)'}`,
    ...(rule.weakened.length > 0 ? [`- Weakened: ${rule.weakened.join('; ')}`] : []),
    ...(rule.reason ? [`- Reason given: ${rule.reason}`] : []),
  ].join('\n');
}

/**
 * Each changed rule as a Markdown block, the weakened ones first, so a brief cut to its size limit
 * keeps what the owner most needs to see.
 */
export function changedRuleBlocks(rules: readonly ChangedRule[]): { id: string; text: string }[] {
  const weakened = rules.filter((rule) => rule.weakened.length > 0);
  const others = rules.filter((rule) => rule.weakened.length === 0);
  return [...weakened, ...others].map((rule) => ({ id: rule.id, text: ruleBlock(rule) }));
}

/**
 * The changed rules section for the owner, with the blocks shown and the sentence that names the
 * rules left out. No section when no rule changed.
 */
export function changedRulesMarkdown(
  total: number,
  blocks: readonly string[],
  omitted: readonly string[],
): string[] {
  if (total === 0) {
    return [];
  }
  return [
    ["## Changed rules\n\nThe spec's owners review these.", ...blocks, ...omitted].join('\n\n'),
  ];
}

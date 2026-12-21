import type { DriftSeverity } from '../model/config.ts';
import type { DriftFinding } from '../model/evidence.ts';

type Rule = DriftFinding['rule'];

/** One finding at the rule's severity, or none when the rule is off. */
export function finding(
  rule: Rule,
  severity: DriftSeverity,
  details: Omit<DriftFinding, 'rule' | 'severity'>,
): DriftFinding[] {
  return severity === 'off' ? [] : [{ rule, severity, ...details }];
}

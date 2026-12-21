import type { CriterionEntry } from '../compile/types.ts';
import type { CriterionResult, TestCase } from '../model/evidence.ts';

type CaseResult = NonNullable<CriterionResult['cases']>[number];

interface Verdict {
  status: CriterionResult['status'];
  reason: string;
  cases?: CaseResult[];
}

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

const escapeRegExp = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A case name as a separate word, in any case: `sqlite` in `test_x[sqlite]` or `TestX/sqlite`. The
 * criterion ID is taken out first, so a case such as `web` is not covered by the ID `WEB-001`.
 */
function namesCase(test: TestCase, name: string, id: string): boolean {
  const ownId = new RegExp(id.split('-').map(escapeRegExp).join('[-_]'), 'gi');
  const text = `${test.suite ?? ''} ${test.name}`.replace(ownId, ' ');
  return new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(name)}(?![A-Za-z0-9])`, 'i').test(text);
}

function judgeCase(name: string, id: string, tests: readonly TestCase[]): CaseResult {
  const statuses = new Set(tests.filter((test) => namesCase(test, name, id)).map((t) => t.status));
  const status = (['failed', 'passed', 'skipped'] as const).find((s) => statuses.has(s));
  return { case: name, status: status ?? 'missing' };
}

const CASE_VERDICT = { failed: 'failed', missing: 'linked', skipped: 'skipped' } as const;

/** Every listed case needs a passing result of its own. Undefined when no case is listed. */
export function judgeCases(entry: CriterionEntry, tests: readonly TestCase[]): Verdict | undefined {
  const names = entry.cases;
  if (!names) {
    return undefined;
  }
  const cases = names.map((name) => judgeCase(name, entry.id, tests));
  // A skipped case fails the gate even without --strict, so it outranks a missing one.
  for (const outcome of ['failed', 'skipped', 'missing'] as const) {
    const open = cases.filter((result) => result.status === outcome).map((result) => result.case);
    if (open.length > 0) {
      const reason = `${plural(open.length, 'case')} ${outcome === 'missing' ? 'with no result' : outcome}: ${open.join(', ')}`;
      return { status: CASE_VERDICT[outcome], reason, cases };
    }
  }
  return { status: 'passed', reason: `${plural(cases.length, 'case')} passed.`, cases };
}

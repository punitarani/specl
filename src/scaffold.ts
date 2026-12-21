import type { CriterionEntry } from './compile/types.ts';
import type { Criterion } from './model/spec.ts';
import { statementLines } from './model/statement.ts';

export const FRAMEWORKS = ['vitest', 'jest', 'playwright', 'pytest'] as const;
export type Framework = (typeof FRAMEWORKS)[number];

function hint(criterion: Criterion): string[] {
  const { verify } = criterion;
  if (verify.kind === 'property') {
    return [`Property test${verify.invariant ? `: ${verify.invariant}` : ''}`];
  }
  if (verify.kind === 'model') {
    const steps = verify.transitions.map(({ from, event }) => `${from} on ${event}`).join(', ');
    return [`Drive machine ${verify.machine}: ${steps}`];
  }
  return [];
}

function javascriptTest(entry: CriterionEntry): string {
  const comments = [...statementLines(entry.criterion), ...hint(entry.criterion)]
    .map((line) => `  // ${line}`)
    .join('\n');
  return `${comments}\n  it.todo(${JSON.stringify(`${entry.id}: ${entry.criterion.title}`)});`;
}

function pythonTest(entry: CriterionEntry): string {
  // A rule ID such as `invoices#round-at-total` holds `#`, which would end the Python line there.
  const name = `test_${entry.id.toLowerCase().replaceAll(/[^a-z0-9]+/g, '_')}`;
  const doc = [`${entry.id}: ${entry.criterion.title}`, ...statementLines(entry.criterion)].join(
    '\n    ',
  );
  return `@pytest.mark.skip(reason="not implemented")\ndef ${name}():\n    """${doc}"""\n`;
}

const HEADERS: Record<Framework, string> = {
  vitest: "import { describe, it } from 'vitest';\n",
  jest: '',
  playwright: "import { test } from '@playwright/test';\n",
  pytest: 'import pytest\n',
};

function specBlock(
  specId: string,
  entries: readonly CriterionEntry[],
  framework: Framework,
): string {
  if (framework === 'pytest') {
    return entries.map(pythonTest).join('\n\n');
  }
  const body = entries.map(javascriptTest).join('\n\n');
  const block = `describe(${JSON.stringify(specId)}, () => {\n${body}\n});\n`;
  return framework === 'playwright'
    ? block.replace('describe(', 'test.describe(').replaceAll('it.todo(', 'test.fixme(')
    : block;
}

/**
 * Test skeletons for the given criteria, one pending test per criterion, named by its ID. Pending
 * tests do not satisfy the gate: they mark where the real test goes. Empty when nothing matches.
 */
export function scaffoldTests(entries: readonly CriterionEntry[], framework: Framework): string {
  const automated = entries.filter(({ criterion }) =>
    ['test', 'property', 'model'].includes(criterion.verify.kind),
  );
  if (automated.length === 0) {
    return '';
  }
  const bySpec = Map.groupBy(automated, (entry) => entry.specId);
  const blocks = Array.from(bySpec, ([specId, group]) => specBlock(specId, group, framework));
  return [HEADERS[framework], ...blocks].filter(Boolean).join('\n');
}

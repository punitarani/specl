import { describe, expect, it } from 'vitest';
import type { Evidence } from '../src/model/evidence.ts';
import type { Spec } from '../src/model/spec.ts';
import { createProject, junitReport } from './helpers/project.ts';

const INVOICES = `---
spec: invoices
owners: [alice]
code: [src/billing/**]
---
# Invoices

Turns metered usage into one invoice per account per month.
Out of scope: payment collection and tax filing.

## Decisions

- **Round once, at the total.** Line items keep full precision.
- [ ] **Credit notes.** Not decided yet.

## Rules

### round-at-total: Only the total is rounded
The invoice SHALL round its total to cents once.
| lines | total |
| --- | --- |
| 0.004, 0.004 | 0.01 |
Proof: test/totals.test.ts > rounds once at the total
Break: src/billing/totals.ts \`round(sum(lines))\` -> \`sum(lines.map(round))\`
Risk: high
Rests on: Round once, at the total

### one-per-month: An account gets at most one invoice per month
An account SHALL get at most one invoice per month.
Proof: planned (step 2)

## Build order

1. [x] Totals: round-at-total
2. [ ] Monthly run: one-per-month

## Open questions

- [ ] Credit notes: separate document? Blocking.
`;

const files = (spec: string) => ({
  'specl.config.json': '{}',
  'specs/invoices.specl.md': spec,
  'src/billing/totals.ts': 'export const total = (lines: number[]) => round(sum(lines));\n',
});

async function compiled(spec: string) {
  const project = await createProject(files(spec));
  const result = await project.specl('compile');
  const json = result.code === 0 ? await project.read('specs/generated/invoices.json') : '{}';
  return { result, spec: JSON.parse(json) as Spec };
}

describe('Markdown specs', () => {
  it('compiles a Markdown spec into the same contract as other formats', async () => {
    const { result, spec } = await compiled(INVOICES);
    expect(result.code).toBe(0);
    expect(spec).toMatchObject({
      id: 'invoices',
      title: 'Invoices',
      summary: 'Turns metered usage into one invoice per account per month.',
      outOfScope: ['payment collection and tax filing.'],
      scope: ['src/billing/**'],
      owners: ['alice'],
      decisions: [
        { id: 'round-once-at-the-total', decided: true },
        { id: 'credit-notes', decided: false },
      ],
      buildOrder: [
        { step: 1, done: true, rules: ['invoices#round-at-total'] },
        { step: 2, done: false, rules: ['invoices#one-per-month'] },
      ],
      questions: [{ resolved: false, blocking: true }],
    });
    expect(spec.criteria[0]).toMatchObject({
      id: 'invoices#round-at-total',
      status: 'active',
      text: 'The invoice SHALL round its total to cents once.',
      verify: { kind: 'test', proof: ['test/totals.test.ts > rounds once at the total'] },
      risk: 'high',
      breaks: [
        { file: 'src/billing/totals.ts', from: 'round(sum(lines))', to: 'sum(lines.map(round))' },
      ],
      examples: { columns: ['lines', 'total'], rows: [['0.004, 0.004', '0.01']] },
      restsOn: ['round-once-at-the-total'],
      labels: ['step-1'],
    });
    expect(spec.criteria[1]).toMatchObject({
      status: 'draft',
      planned: { step: 2 },
      labels: ['step-2'],
    });
  });

  it('a command Proof becomes a recipe step', async () => {
    const { spec } = await compiled(
      INVOICES.replace('Proof: planned (step 2)', 'Proof: `node -e 0`'),
    );
    expect(spec.criteria[1]?.verify).toEqual({
      kind: 'recipe',
      steps: [{ run: 'node -e 0', timeoutMs: 60_000, expect: { exitCode: 0 } }],
    });
  });

  it.each([
    ['proof: test/totals.test.ts > x', 'looks like "Proof:"'],
    ['Proofs: test/totals.test.ts > x', 'looks like "Proof:"'],
    ['Brake: a.ts `x` -> `y`', 'looks like "Break:"'],
    ['Proof: test/totals.test.ts', 'Write "Proof: <file> > <test name>"'],
    ['Break: a.ts x -> y', 'Write "Break:'],
  ])('a near miss of a field fails the compile', async (line, message) => {
    const { result } = await compiled(INVOICES.replace('Risk: high', line));
    expect(result.code).not.toBe(0);
    expect(result.stdout + result.stderr).toContain(message);
  });

  it('a near miss of a section name fails the compile', async () => {
    const { result } = await compiled(INVOICES.replace('## Rules', '## Rule'));
    expect(result.code).not.toBe(0);
    expect(result.stdout + result.stderr).toContain('looks like "## Rules"');
  });

  it('a Word: line that is not near a field stays in the statement', async () => {
    const { spec } = await compiled(INVOICES.replace('Risk: high', 'Note: amounts are in cents.'));
    expect(spec.criteria[0]?.text).toContain('Note: amounts are in cents.');
  });

  it('a rule heading needs a lowercase slug', async () => {
    const { result } = await compiled(
      INVOICES.replace('### round-at-total:', '### Round At Total:'),
    );
    expect(result.stdout + result.stderr).toContain('lowercase slug');
  });

  it('a slug shaped like a 0.x ID keeps that ID, so a test that carries it stays linked', async () => {
    const spec = INVOICES.replace('### round-at-total:', '### cart-001:')
      .replace('1. [x] Totals: round-at-total', '1. [x] Totals: cart-001')
      .replace(/Proof: test\/totals.*\n/, '')
      .replace(/Break: .*\n/, '');
    const project = await createProject({
      ...files(spec),
      'specl.config.json': JSON.stringify({ junit: ['junit.xml'] }),
      'test/totals.test.ts': "it('CART-001 rounds once');\n",
      'junit.xml': junitReport({ 'CART-001 rounds once': 'passed' }),
    });
    await project.specl('compile');
    const evidence = await project.json<Evidence>('gate');
    expect(evidence.results.map((result) => [result.criterion, result.status])).toEqual([
      ['CART-001', 'passed'],
      ['invoices#one-per-month', 'draft'],
    ]);
  });
});

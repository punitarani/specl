import { describe, expect, it } from 'vitest';
import { createProject } from './helpers/project.ts';

const READY = `---
spec: invoices
code: [src/**]
---
# Invoices

Turns metered usage into invoices.

## Decisions

- **Round once.** At the total.

## Rules

### round-at-total: Only the total is rounded
The invoice SHALL round its total to cents once.
Proof: test/totals.test.ts > rounds once
Break: src/totals.ts \`round(sum(lines))\` -> \`sum(lines)\`
Risk: high
Rests on: Round once

### one-per-month: One invoice per month
An account SHALL get at most one invoice per month.
Proof: planned (step 1)

## Build order

1. [ ] Monthly run: one-per-month

## Open questions

- [ ] Credit notes? Not blocking.
`;

async function ready(spec: string) {
  const project = await createProject({
    'specl.config.json': '{}',
    'specs/invoices.specl.md': spec,
    'src/totals.ts': 'export const total = (lines: number[]) => round(sum(lines));\n',
  });
  const result = await project.specl('ready');
  return { code: result.code, output: `${result.stdout}\n${result.stderr}` };
}

describe('specl ready', () => {
  it('passes a spec that is ready to build, without running any test', async () => {
    expect(await ready(READY)).toMatchObject({
      code: 0,
      output: expect.stringContaining('1 Markdown spec ready'),
    });
  });

  it.each([
    [
      'a rule without a statement',
      ['The invoice SHALL round its total to cents once.\n', ''],
      'spec-invalid',
    ],
    [
      'a rule without a Proof',
      ['Proof: test/totals.test.ts > rounds once\n', ''],
      'ready-no-proof',
    ],
    ['a high-risk rule without a Break', [/Break: .*\n/, ''], 'ready-no-break'],
    [
      'a rule resting on an open decision',
      ['- **Round once.**', '- [ ] **Round once.**'],
      'ready-decision-open',
    ],
    [
      'a blocking open question',
      ['Credit notes? Not blocking.', 'Credit notes? Blocking.'],
      'ready-question-blocking',
    ],
    [
      'a blocking open question in a numbered list',
      ['- [ ] Credit notes? Not blocking.', '1. [ ] Credit notes? Blocking.'],
      'ready-question-blocking',
    ],
    [
      'a rule resting on an open decision in a "+" list',
      ['- **Round once.**', '+ [ ] **Round once.**'],
      'ready-decision-open',
    ],
    [
      'a planned rule in no step',
      ['1. [ ] Monthly run: one-per-month', '1. [ ] Monthly run'],
      'ready-not-in-build-order',
    ],
    [
      'a step that names an unknown rule',
      ['Monthly run: one-per-month', 'Monthly run: one-per-month, two-per-month'],
      'ready-step-unknown-rule',
    ],
    [
      'a rule resting on an unknown decision',
      ['Rests on: Round once', 'Rests on: Round twice'],
      'ready-decision-unknown',
    ],
  ] as const)('fails on %s', async (_, [from, to], code) => {
    const result = await ready(READY.replace(from, to));
    expect(result.code).toBe(1);
    expect(result.output).toContain(`[${code}]`);
  });

  it('fails on a spec over 30 rules, which should be split', async () => {
    const rules = Array.from(
      { length: 31 },
      (_, index) => `### rule-${index}: Rule ${index}\nIt SHALL hold.\nProof: \`true\`\n`,
    ).join('\n');
    const result = await ready(READY.replace('## Build order', `${rules}\n## Build order`));
    expect(result.output).toContain('[ready-too-large]');
    expect(result.code).toBe(1);
  });

  it('only warns on vague words, which are often wrong', async () => {
    const result = await ready(
      READY.replace('to cents once.', 'to cents once, fast and gracefully.'),
    );
    expect(result).toMatchObject({ code: 0, output: expect.stringContaining('[ready-vague]') });
  });

  it('the gate fails on a step that names an unknown rule, as the compile does', async () => {
    const project = await createProject({
      'specl.config.json': '{}',
      'specs/invoices.specl.md': READY.replace(
        'Monthly run: one-per-month',
        'Monthly run: one-per-month, ghost',
      ),
      'src/totals.ts': 'export const total = 1;\n',
    });
    const result = await project.specl('compile');
    expect(result.code).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toContain('invoices#ghost');
  });
});

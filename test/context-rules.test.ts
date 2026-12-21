import { describe, expect, it } from 'vitest';
import { createProject } from './helpers/project.ts';

const SPEC = [
  '---',
  'spec: invoices',
  'code: [src/**]',
  '---',
  '# Invoices',
  '',
  '## Decisions',
  '',
  '- **Round once.** Rounding each line loses cents.',
  '',
  '## Rules',
  '',
  '### add-tax: Tax is added',
  'The invoice SHALL add tax.',
  'Proof: test/tax.test.ts > adds tax',
  '',
  '### round-at-total: Rounds at the total',
  'The invoice SHALL round once, after summing.',
  'Proof: test/totals.test.ts > rounds once',
  'Break: src/totals.ts `a + b` -> `a - b`',
  'Rests on: Round once',
  '',
  '## Open questions',
  '',
  '- [ ] Credit notes in the same month? Not blocking.',
  '',
].join('\n');

async function invoices() {
  return createProject({
    'specs/invoices.specl.md': SPEC,
    'src/totals.ts': 'export const add = (a: number, b: number) => a + b;\n',
  });
}

describe('context for a file', () => {
  it('gives each rule with its Proof, Break, decisions and the open questions, Break first', async () => {
    const project = await invoices();
    const { stdout } = await project.specl('context', 'src/totals.ts');
    expect(stdout).toBe(
      [
        'specs/invoices.specl.md',
        '    Open: Credit notes in the same month? Not blocking.',
        '',
        'invoices#round-at-total  Rounds at the total (test)',
        '    The invoice SHALL round once, after summing.',
        '    Proof: test/totals.test.ts > rounds once',
        '    Break: src/totals.ts `a + b` -> `a - b`',
        '    Rests on: Round once',
        '',
        'invoices#add-tax  Tax is added (test)',
        '    The invoice SHALL add tax.',
        '    Proof: test/tax.test.ts > adds tax',
      ].join('\n'),
    );
  });

  it('--all lists every rule on one line with its status', async () => {
    const project = await invoices();
    const { stdout } = await project.specl('context', '--all');
    expect(stdout).toBe(
      'invoices#add-tax  active  Tax is added\ninvoices#round-at-total  active  Rounds at the total',
    );
  });
});

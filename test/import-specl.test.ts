import { describe, expect, it } from 'vitest';
import type { Evidence } from '../src/model/evidence.ts';
import { CART_001, CART_002, cartSpec, createProject, junitReport } from './helpers/project.ts';

const CART_003 = `
  - id: CART-003
    title: The total is shown with tax
    shall: The cart shall show the total with tax.
    verify: test`;

async function shop() {
  const project = await createProject({
    'specl.config.json': JSON.stringify({ junit: ['junit.xml'] }),
    'specs/cart.specl.yaml': cartSpec([CART_001, CART_003]).replace(
      'scope:',
      'intent: ../docs/cart.md\nscope:',
    ),
    'docs/cart.md': '# Why the cart exists\n',
    'specs/totals.specl.yaml': cartSpec([CART_002]).replace('id: cart', 'id: totals'),
    'src/cart/add.ts': 'export const add = 1;\n',
    'test/cart.test.ts':
      "it('CART-001 adds'); it('CART-003 shows tax'); it('CART-002 never negative');\n",
    'junit.xml': junitReport({
      'CART-001 adds': 'passed',
      'CART-003 shows tax': 'passed',
      'CART-002 never negative': 'passed',
    }),
  });
  await project.commitAll();
  return project;
}

const verdicts = (evidence: Evidence) =>
  evidence.results.map((result) => [result.criterion, result.status]).toSorted();

describe('import from 0.x', () => {
  it('converts a spec to Markdown with the same IDs and verdicts, and no amended drift', async () => {
    const project = await shop();
    const before = await project.json<Evidence>('gate', '--strict');
    const done = await project.json<{ converted: unknown[]; kept: unknown[] }>('import', 'specl');
    expect(done.converted).toEqual([{ from: 'specs/cart.specl.yaml', to: 'specs/cart.specl.md' }]);
    expect(done.kept).toEqual([
      { source: 'specs/totals.specl.yaml', reason: 'CART-002 is verified by property' },
    ]);
    expect(await project.exists('specs/cart.specl.yaml')).toBe(false);
    expect(await project.read('specs/cart.specl.md')).toContain(
      '### cart-001: Adding an item shows it in the cart\n\nWhen the shopper adds an item, then the cart shows one item.',
    );
    expect(await project.read('specs/cart.specl.md')).toContain('intent: ../docs/cart.md');
    const after = await project.json<Evidence>('gate', '--strict');
    expect(verdicts(after)).toEqual(verdicts(before));
    expect(after.ok).toBe(true);
    expect(after.drift.filter((finding) => finding.rule === 'amended')).toEqual([]);
  });

  it('converts a spec named with ./, and keeps a named file that is no spec, with the reason', async () => {
    const project = await shop();
    const done = await project.json<{ converted: unknown[]; kept: unknown[] }>(
      'import',
      'specl',
      './specs/cart.specl.yaml',
      'specs/nope.specl.yaml',
    );
    expect(done.converted).toEqual([{ from: 'specs/cart.specl.yaml', to: 'specs/cart.specl.md' }]);
    expect(done.kept).toEqual([
      {
        source: 'specs/nope.specl.yaml',
        reason: 'not a TypeScript, YAML or JSON spec this project reads',
      },
    ]);
  });
});

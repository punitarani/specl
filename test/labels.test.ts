import { describe, expect, it } from 'vitest';
import type { Evidence } from '../src/model/evidence.ts';
import { createProject, junitReport, packageIn } from './helpers/project.ts';

function criterion(id: string, labels?: string): string[] {
  return [
    `  - id: ${id}`,
    `    title: Handles ${id}`,
    '    when: it is asked',
    '    then: it answers',
    '    verify: test',
    ...(labels ? [`    labels: ${labels}`] : []),
  ];
}

const cart = (fastLabel = '[fast]') =>
  [
    'id: cart',
    'title: Cart',
    'scope: [src/cart/**]',
    'labels: [checkout]',
    'criteria:',
    ...criterion('CART-001', fastLabel),
    ...criterion('CART-002'),
  ].join('\n');

const order = ['id: order', 'title: Order', 'scope: [src/order/**]', 'criteria:']
  .concat(criterion('ORD-001'))
  .join('\n');

async function labeledProject() {
  const p = await createProject({
    'specl.config.json': JSON.stringify({ junit: ['reports/junit.xml'] }),
    'specs/cart.specl.yaml': cart(),
    'specs/order.specl.yaml': order,
    'src/cart/cart.ts': 'export const cart = 1;\n',
    'src/order/order.ts': 'export const order = 1;\n',
    'test/all.test.ts': ["it('CART-001')", "it('CART-002')", "it('ORD-001')"].join('\n'),
    'reports/junit.xml': junitReport({
      'CART-001': 'passed',
      'CART-002': 'passed',
      'ORD-001': 'failed',
    }),
  });
  expect((await p.specl('compile')).code).toBe(0);
  return p;
}

describe('labels', () => {
  it('SPEC-020: a criterion carries its own labels and its spec labels everywhere', async () => {
    const p = await labeledProject();
    const index = JSON.parse(await p.read('specs/generated/index.json')) as {
      specs: { criteria: { id: string; labels?: string[] }[] }[];
    };
    const labels = index.specs.flatMap((spec) => spec.criteria.map((c) => [c.id, c.labels]));
    expect(labels).toEqual([
      ['CART-001', ['checkout', 'fast']],
      ['CART-002', ['checkout']],
      ['ORD-001', undefined],
    ]);
    expect(await p.read('specs/generated/cart.md')).toContain('Labels: `checkout`, `fast`');
  });

  it('PROOF-006: a label gate judges only labeled criteria', async () => {
    const p = await labeledProject();
    const full = await p.json<Evidence>('gate', '--strict');
    expect(full.exitCode).toBe(1);

    const fast = await p.json<Evidence>('gate', '--strict', '--label', 'fast');
    expect(fast.exitCode).toBe(0);
    expect(fast.labels).toEqual(['fast']);
    expect(fast.results.map((r) => r.criterion)).toEqual(['CART-001']);

    const both = await p.json<Evidence>('gate', '--label', 'checkout', '--label', 'fast');
    expect(both.results.map((r) => r.criterion)).toEqual(['CART-001', 'CART-002']);
  });

  it('PROOF-006: a label gate still fails on stale generated files and drift errors', async () => {
    const p = await labeledProject();
    await p.commitAll();
    await p.write({ 'specs/order.specl.yaml': order.replace('it answers', 'it answers twice') });
    const stale = await p.json<Evidence>('gate', '--label', 'fast');
    expect(stale.exitCode).toBe(1);
    expect(stale.problems.map((x) => x.code)).toContain('generated-stale');

    await p.specl('compile');
    const drifted = await p.json<Evidence>('gate', '--label', 'fast', '--base', 'main');
    expect(drifted.drift).toContainEqual(
      expect.objectContaining({ rule: 'amended', criterion: 'ORD-001', severity: 'error' }),
    );
    expect(drifted.exitCode).toBe(1);
  });

  it('PROOF-006: a label no criterion carries is a usage error', async () => {
    const p = await labeledProject();
    const typo = await p.specl('gate', '--label', 'fats');
    expect(typo.code).toBe(2);
    expect(typo.stderr).toContain('No criterion carries the label "fats"');
  });

  it('PROOF-006: a label gate on a spec that does not compile reports the compile error', async () => {
    const p = await labeledProject();
    await p.write({ 'specs/cart.specl.yaml': cart().replace('verify: test', 'verify: nope') });
    const broken = await p.json<Evidence>('gate', '--label', 'fast');
    expect(broken.exitCode).toBe(1);
    expect(broken.problems.map((x) => x.code)).toContain('spec-invalid');
    expect(broken.problems.map((x) => x.code)).not.toContain('label-unknown');
  });

  it('DRIFT-014: removing a label from an active criterion is an amendment', async () => {
    const p = await labeledProject();
    await p.commitAll();
    await p.write({ 'specs/cart.specl.yaml': cart('') });
    await p.specl('compile');
    const stripped = await p.json<Evidence>('gate', '--base', 'main');
    const amended = stripped.drift.filter((d) => d.rule === 'amended');
    expect(amended).toEqual([
      expect.objectContaining({ criterion: 'CART-001', severity: 'error' }),
    ]);
    expect(amended[0]?.message).toContain('stripped of label fast');

    const reason = cart('').replace(
      '    then: it answers\n    verify: test\n',
      '    then: it answers\n    verify: test\n    changeReason: No longer part of the fast suite.\n',
    );
    await p.write({ 'specs/cart.specl.yaml': reason });
    await p.specl('compile');
    const excused = await p.json<Evidence>('gate', '--base', 'main');
    expect(excused.drift.filter((d) => d.rule === 'amended')).toEqual([]);
  });
});

describe('labels in a workspace', () => {
  it('PROOF-006: a label one project carries is judged there, a label none carries is refused', async () => {
    const repo = await createProject({
      'specl.workspace.json': JSON.stringify({ projects: ['cart', 'order'] }),
    });
    const config = JSON.stringify({ junit: ['reports/junit.xml'] });
    await packageIn(repo, 'cart').write({
      'specl.config.json': config,
      'specs/cart.specl.yaml': cart(),
      'src/cart/cart.ts': 'export const cart = 1;\n',
      'test/cart.test.ts': "it('CART-001')\nit('CART-002')\n",
      'reports/junit.xml': junitReport({ 'CART-001': 'passed', 'CART-002': 'passed' }),
    });
    await packageIn(repo, 'order').write({
      'specl.config.json': config,
      'specs/order.specl.yaml': order,
      'src/order/order.ts': 'export const order = 1;\n',
      'test/order.test.ts': "it('ORD-001')\n",
      'reports/junit.xml': junitReport({ 'ORD-001': 'failed' }),
    });
    expect((await repo.specl('compile')).code).toBe(0);

    const fast = await repo.specl('gate', '--strict', '--label', 'fast');
    expect(fast.code).toBe(0);
    const typo = await repo.specl('gate', '--label', 'fats');
    expect(typo.code).toBe(2);
  });
});

import { describe, expect, it } from 'vitest';
import type { DriftFinding, Evidence } from '../src/model/evidence.ts';
import {
  CART_001,
  cartSpec,
  createProject,
  packageIn,
  type TempProject,
} from './helpers/project.ts';

const CART_TEST = `it('CART-001: adding an item shows it in the cart', () => {});\n`;
const REWORDED = cartSpec([CART_001.replace('one item', 'the item and its price')]);

/** Leaves the 0.1.0 rules on their own, for tests that check one of them. */
const ONLY_0_1_RULES = { drift: { amended: 'off', retitled: 'off' } };

interface DriftReport {
  ok: boolean;
  drift: DriftFinding[];
  problems: { code: string }[];
}

/** A second cart criterion, in the status a test needs it in. */
const asStatus = (status: string): string => `
  - id: CART-005
    title: Removing an item takes it out of the cart
    status: ${status}
    when: the shopper removes an item
    then: the cart no longer shows it
    verify: test`;

const BILLING = `id: billing
title: Billing
scope: [src/billing/**]
criteria:
  - id: BILL-001
    title: Tax is added
    text: Tax is added to the total.
    verify: test`;

/** A committed repository on `main` with one spec, its code and the test that names it. */
async function committedProject(
  config: Record<string, unknown> = {},
  spec = cartSpec(),
  { compile = true } = {},
): Promise<TempProject> {
  const project = await createProject({
    'specl.config.json': JSON.stringify(config),
    'specs/cart.specl.yaml': spec,
    'src/cart/add.ts': 'export const add = (count: number) => count + 1;\n',
    'src/billing/tax.ts': 'export const tax = 0.2;\n',
    'test/cart.test.ts': CART_TEST,
  });
  if (compile) {
    await project.specl('compile');
  }
  await project.commitAll();
  return project;
}

async function drift(project: TempProject, ...flags: string[]) {
  const report = await project.json<DriftReport>('drift', ...flags);
  return { ...report, rules: report.drift.map((finding) => finding.rule) };
}

describe('drift', () => {
  it('DRIFT-001: code that changes under a criterion without its tests is flagged', async () => {
    const project = await committedProject();
    expect((await drift(project)).drift).toEqual([]);

    await project.write({
      'src/cart/add.ts': 'export const add = (count: number) => count + 2;\n',
      'src/billing/tax.ts': 'export const tax = 0.3;\n',
    });
    const report = await drift(project);

    expect(report.drift).toMatchObject([
      { rule: 'scope', severity: 'warn', criterion: 'CART-001', files: ['src/cart/add.ts'] },
    ]);
    expect(report.exitCode).toBe(0);
  });

  it('DRIFT-001: one edit under several criteria gives one finding that names them all', async () => {
    const shared = Array.from({ length: 3 }, (_, index) =>
      CART_001.replaceAll('CART-001', `CART-00${index + 1}`),
    );
    const project = await committedProject({}, cartSpec(shared));
    await project.write({
      'src/cart/add.ts': 'export const add = (count: number) => count + 2;\n',
    });
    const report = await drift(project);

    expect(report.drift).toEqual([
      expect.objectContaining({
        rule: 'scope',
        criteria: ['CART-001', 'CART-002', 'CART-003'],
        files: ['src/cart/add.ts'],
      }),
    ]);
  });

  it('DRIFT-002: changing the code together with its tests is not drift', async () => {
    const project = await committedProject();
    await project.write({
      'src/cart/add.ts': 'export const add = (count: number) => count + 2;\n',
      'test/cart.test.ts': `${CART_TEST}// now also checks adding twice\n`,
    });

    expect((await drift(project)).drift).toEqual([]);
  });

  it('DRIFT-003: a criterion that changes without its tests is flagged', async () => {
    const project = await committedProject(ONLY_0_1_RULES);
    await project.write({ 'specs/cart.specl.yaml': REWORDED });
    await project.specl('compile');
    const report = await drift(project);

    expect(report.drift).toMatchObject([{ rule: 'criterion', criterion: 'CART-001' }]);

    await project.write({ 'test/cart.test.ts': `${CART_TEST}// asserts the price too\n` });
    expect((await drift(project)).drift).toEqual([]);
  });

  it('DRIFT-004: an active criterion that changes together with its code is flagged', async () => {
    const project = await committedProject(ONLY_0_1_RULES);
    await project.write({
      'specs/cart.specl.yaml': REWORDED,
      'src/cart/add.ts': 'export const add = (count: number) => count + 2;\n',
      'test/cart.test.ts': `${CART_TEST}// asserts the price too\n`,
    });
    await project.specl('compile');
    const report = await drift(project);

    expect(report.rules).toEqual(['spec-with-code']);
    expect(report.drift[0]?.message).toContain('CART-001 changed in specs/cart.specl.yaml');
    expect(report.drift[0]?.files).toEqual(['specs/cart.specl.yaml', 'src/cart/add.ts']);
    expect((await drift(project, '--allow-spec-change')).drift).toEqual([]);
  });

  it('DRIFT-015: a new changeReason excuses a criterion that changes with its code', async () => {
    const project = await committedProject(ONLY_0_1_RULES);
    const change = {
      'src/cart/add.ts': 'export const add = (count: number) => count + 2;\n',
      'test/cart.test.ts': `${CART_TEST}// asserts the price too\n`,
    };
    await project.write({
      ...change,
      'specs/cart.specl.yaml': `${REWORDED}\n    changeReason: The cart shows prices now.`,
    });
    await project.specl('compile');
    expect((await drift(project)).drift).toEqual([]);

    await project.write({
      'specs/cart.specl.yaml': `${cartSpec()}\n    changeReason: The cart shows prices now.`,
    });
    await project.specl('compile');
    await project.commitAll();
    // The same reason as at the base is not new, so it excuses nothing.
    await project.write({
      'src/cart/add.ts': 'export const add = (count: number) => count + 3;\n',
      'test/cart.test.ts': `${CART_TEST}// asserts the price and the count\n`,
      'specs/cart.specl.yaml': `${REWORDED}\n    changeReason: The cart shows prices now.`,
    });
    await project.specl('compile');
    expect((await drift(project, '--base', 'HEAD')).rules).toEqual(['spec-with-code']);
  });

  it('DRIFT-016: --allow-spec-change leaves a waiver-used warning in the evidence and report', async () => {
    const project = await committedProject(ONLY_0_1_RULES);
    await project.write({
      'specs/cart.specl.yaml': REWORDED,
      'src/cart/add.ts': 'export const add = (count: number) => count + 2;\n',
      'test/cart.test.ts': `${CART_TEST}// asserts the price too\n`,
    });
    await project.specl('compile');
    const evidence = await project.json<Evidence>('gate', '--allow-spec-change');
    expect(evidence.drift).toEqual([]);
    expect(evidence.problems).toContainEqual(
      expect.objectContaining({ code: 'waiver-used', severity: 'warning' }),
    );
    expect(await project.read('.specl/report.md')).toContain('--allow-spec-change turned off');
    expect((await drift(project, '--allow-spec-change')).problems.map((p) => p.code)).toEqual([
      'waiver-used',
    ]);
  });

  it('DRIFT-004: removing or deactivating a criterion with its code is flagged too', async () => {
    for (const after of [cartSpec([CART_001]), cartSpec([CART_001, asStatus('deprecated')])]) {
      const project = await committedProject(
        ONLY_0_1_RULES,
        cartSpec([CART_001, asStatus('active')]),
      );
      await project.write({
        'specs/cart.specl.yaml': after,
        'src/cart/add.ts': 'export const add = (count: number) => count + 2;\n',
        'test/cart.test.ts': `${CART_TEST}// no longer checks removal\n`,
      });
      await project.specl('compile');
      const report = await drift(project);

      expect(report.rules).toEqual(['spec-with-code']);
      expect(report.drift[0]?.message).toContain('CART-005 changed');
    }
  });

  it('DRIFT-004: adding a criterion or activating a draft with its code is not flagged', async () => {
    const added = await committedProject();
    const drafted = await committedProject({}, cartSpec([CART_001, asStatus('draft')]));
    for (const project of [added, drafted]) {
      await project.write({
        'specs/cart.specl.yaml': cartSpec([CART_001, asStatus('active')]),
        'src/cart/add.ts': 'export const add = (count: number) => count + 2;\n',
        'test/cart.test.ts': `${CART_TEST}it('CART-005: removing an item', () => {});\n`,
      });
      await project.specl('compile');

      expect((await drift(project)).drift).toEqual([]);
    }
  });

  it('DRIFT-009: without a base index the base specs are compiled, so a draft made active is no amendment', async () => {
    const project = await committedProject({}, cartSpec(), { compile: false });
    await project.write({
      'specs/cart.specl.yaml': cartSpec([CART_001, asStatus('active')]),
      'src/cart/add.ts': 'export const add = (count: number) => count + 2;\n',
      'test/cart.test.ts': `${CART_TEST}it('CART-005', () => {});\n`,
    });
    expect((await drift(project)).rules).toEqual([]);
  });

  it('DRIFT-009: when the base specs do not compile, a changed spec is flagged as a whole', async () => {
    const project = await committedProject({}, `${cartSpec()}\nunknownField: 1\n`, {
      compile: false,
    });
    await project.write({
      'specs/cart.specl.yaml': cartSpec([CART_001, asStatus('active')]),
      'specs/billing.specl.yaml': BILLING,
      'src/cart/add.ts': 'export const add = (count: number) => count + 2;\n',
      'src/billing/tax.ts': 'export const tax = 0.3;\n',
      'test/cart.test.ts': `${CART_TEST}it('CART-005 and BILL-001', () => {});\n`,
    });
    const report = await drift(project);

    expect(report.rules).toEqual(['spec-with-code']);
    expect(report.drift[0]?.files).toEqual(['specs/cart.specl.yaml', 'src/cart/add.ts']);
  });

  it('DRIFT-005: each rule can be made an error that fails the gate, or turned off', async () => {
    const strict = await committedProject({ drift: { scope: 'error' } });
    await strict.write({ 'src/cart/add.ts': 'export const add = (count: number) => count + 2;\n' });
    const failing = await strict.json<Evidence>('gate');

    expect(failing.exitCode).toBe(1);
    expect(failing.drift).toMatchObject([{ rule: 'scope', severity: 'error' }]);
    expect((await drift(strict)).exitCode).toBe(1);

    const silent = await committedProject({ drift: { scope: 'off' } });
    await silent.write({ 'src/cart/add.ts': 'export const add = (count: number) => count + 2;\n' });
    expect((await drift(silent)).drift).toEqual([]);
  });

  it('DRIFT-006: drift compares against where the branch left the base', async () => {
    const project = await committedProject();
    await project.write({
      'src/cart/add.ts': 'export const add = (count: number) => count + 2;\n',
    });
    await project.commitAll('change code');
    expect((await drift(project)).drift).toEqual([]);

    const report = await drift(project, '--base', 'HEAD~1');
    expect(report.rules).toEqual(['scope']);
  });

  it('DRIFT-008: a project inside a larger repository sees only its own changes', async () => {
    const repository = await createProject({
      'services/api/specl.config.json': '{}',
      'services/api/specs/cart.specl.yaml': cartSpec(),
      'services/api/src/cart/add.py': 'def add(count): return count + 1\n',
      'services/api/tests/test_cart.py': 'def test_CART_001_adding():\n    pass\n',
      'packages/web/src/cart/add.ts': 'export const one = 1;\n',
    });
    const service = packageIn(repository, 'services/api');
    await service.specl('compile');
    await repository.commitAll();
    expect((await drift(service)).drift).toEqual([]);

    await repository.write({ 'packages/web/src/cart/add.ts': 'export const one = 2;\n' });
    expect((await drift(service)).drift).toEqual([]);

    await repository.write({
      'services/api/src/cart/add.py': 'def add(count): return count + 2\n',
    });
    const report = await drift(service);
    expect(report.drift).toMatchObject([{ rule: 'scope', files: ['src/cart/add.py'] }]);
  });

  it('DRIFT-007: without a base commit drift is skipped with a warning, not a failure', async () => {
    const project = await committedProject();
    const report = await drift(project, '--base', 'no-such-branch');

    expect(report.exitCode).toBe(0);
    expect(report.drift).toEqual([]);
    expect(report.problems).toMatchObject([{ code: 'drift-skipped' }]);
  });
});

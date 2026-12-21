import { describe, expect, it } from 'vitest';
import type { Evidence } from '../src/model/evidence.ts';
import { cartSpec, createProject, junitReport } from './helpers/project.ts';

const WITH_CASES = `
  - id: CART-001
    title: The cart is saved in every database
    when: the shopper adds an item
    then: the cart is saved
    verify: { kind: test, cases: [sqlite, postgres] }`;

async function casesProject(results: Record<string, 'passed' | 'failed' | 'skipped'>) {
  const project = await createProject({
    'specl.config.json': JSON.stringify({ junit: ['reports/*.xml'] }),
    'specs/cart.specl.yaml': cartSpec([WITH_CASES]),
    'src/cart/save.py': 'def save(cart): ...\n',
    'tests/test_cart.py':
      '@pytest.mark.parametrize("db", ["sqlite", "postgres"])\ndef test_CART_001_saves(db): ...\n',
    'reports/junit.xml': junitReport(results),
  });
  await project.specl('compile');
  const evidence = await project.json<Evidence>('gate', '--strict');
  return { evidence, result: evidence.results[0] };
}

describe('required cases', () => {
  it('PROOF-001: one passing case does not prove a criterion that lists several', async () => {
    const { evidence, result } = await casesProject({ 'test_CART_001_saves[sqlite]': 'passed' });

    expect(evidence.exitCode).toBe(1);
    expect(result?.status).toBe('linked');
    expect(result?.reason).toBe('1 case with no result: postgres');
    expect(result?.cases).toEqual([
      { case: 'sqlite', status: 'passed' },
      { case: 'postgres', status: 'missing' },
    ]);
  });

  it('PROOF-001: every case passing proves it, whatever the runner calls the case', async () => {
    const { evidence, result } = await casesProject({
      'test_CART_001_saves[sqlite]': 'passed',
      'TestCART_001_Saves/Postgres': 'passed',
    });

    expect(result?.status).toBe('passed');
    expect(result?.reason).toBe('2 cases passed.');
    expect(evidence.exitCode).toBe(0);
  });

  it('PROOF-001: a failed case fails the criterion, and a case name must be a whole word', async () => {
    const failing = await casesProject({
      'test_CART_001_saves[sqlite]': 'passed',
      'test_CART_001_saves[postgres]': 'failed',
    });
    expect(failing.result?.status).toBe('failed');
    expect(failing.result?.reason).toContain('test_CART_001_saves[postgres]');

    const partial = await casesProject({
      'test_CART_001_saves[sqlite]': 'passed',
      'test_CART_001_saves[postgresql16]': 'passed',
    });
    expect(partial.result?.cases?.[1]).toEqual({ case: 'postgres', status: 'missing' });
  });

  it('PROOF-001: listing cases never turns skipped tests into a passing gate', async () => {
    const skipped = await casesProject({ 'test_CART_001_saves[sqlite]': 'skipped' });
    expect(skipped.result?.status).toBe('skipped');
    expect(skipped.result?.cases).toEqual([
      { case: 'sqlite', status: 'skipped' },
      { case: 'postgres', status: 'missing' },
    ]);

    const project = await createProject({
      'specs/cart.specl.yaml': cartSpec([WITH_CASES]),
      'src/cart/save.ts': 'export const save = 1;\n',
      'test/cart.test.ts': "it.skip('CART-001: saves on sqlite', () => {});\n",
    });
    await project.specl('compile');
    const evidence = await project.json<Evidence>('gate');
    expect(evidence.results[0]?.status).toBe('skipped');
    expect(evidence.exitCode).toBe(1);
  });

  it('PROOF-001: a case named like a part of the ID is not covered by the ID alone', async () => {
    const project = await createProject({
      'specl.config.json': JSON.stringify({ junit: ['reports/*.xml'] }),
      'specs/cart.specl.yaml': cartSpec([WITH_CASES.replace('[sqlite, postgres]', '[cart, web]')]),
      'src/cart/save.ts': 'export const save = 1;\n',
      'test/cart.test.ts': "it.each(['cart', 'web'])('CART-001: saves on %s', () => {});\n",
      'reports/junit.xml': junitReport({ 'CART-001: saves on web': 'passed' }),
    });
    await project.specl('compile');
    const evidence = await project.json<Evidence>('gate', '--strict');

    expect(evidence.results[0]?.cases).toEqual([
      { case: 'cart', status: 'missing' },
      { case: 'web', status: 'passed' },
    ]);
    expect(evidence.exitCode).toBe(1);
  });
});

const NIGHTLY = `
  - id: CART-002
    title: Payment works against the real provider
    when: the shopper pays
    then: the provider confirms the charge
    verify: { kind: test, tier: nightly }`;

async function tieredProject(files: Record<string, string> = {}) {
  const project = await createProject({
    'specl.config.json': JSON.stringify({
      junit: ['reports/*.xml'],
      tiers: ['nightly', 'release'],
    }),
    'specs/cart.specl.yaml': cartSpec([
      WITH_CASES.replace(', cases: [sqlite, postgres]', ''),
      NIGHTLY,
    ]),
    'src/cart/pay.ts': 'export const pay = () => true;\n',
    'test/cart.test.ts': `it('CART-001: saves', () => {\n  expect(saved).toBe(true);\n});\n`,
    'e2e/pay.test.ts': `it('CART-002: charges the real provider', () => {\n  expect(charged).toBe(true);\n});\n`,
    'reports/junit.xml': junitReport({ 'CART-001: saves': 'passed' }),
    ...files,
  });
  await project.specl('compile');
  return project;
}

const statusOf = (evidence: Evidence, id: string) =>
  evidence.results.find((result) => result.criterion === id)?.status;

describe('tiers', () => {
  it('PROOF-002: a nightly criterion is deferred on a pull request, so strict passes', async () => {
    const project = await tieredProject();
    const evidence = await project.json<Evidence>('gate', '--strict');

    expect(statusOf(evidence, 'CART-002')).toBe('deferred');
    expect(evidence.results[1]?.tier).toBe('nightly');
    expect(evidence.exitCode).toBe(0);
  });

  it('PROOF-002: the nightly run judges it like any other criterion', async () => {
    const project = await tieredProject();
    const nightly = await project.json<Evidence>('gate', '--strict', '--tier', 'nightly');
    expect(statusOf(nightly, 'CART-002')).toBe('linked');
    expect(nightly.exitCode).toBe(1);

    const release = await project.json<Evidence>('gate', '--strict', '--tier', 'release');
    expect(statusOf(release, 'CART-002')).toBe('linked');
  });

  it('PROOF-002: a snake_case tier the spec accepts can be listed in the config', async () => {
    const project = await tieredProject({
      'specl.config.json': JSON.stringify({ junit: ['reports/*.xml'], tiers: ['real_provider'] }),
    });
    await project.write({
      'specs/cart.specl.yaml': (await project.read('specs/cart.specl.yaml')).replace(
        'tier: nightly',
        'tier: real_provider',
      ),
    });
    expect((await project.specl('compile')).code).toBe(0);
    const evidence = await project.json<Evidence>('gate', '--strict');
    expect(statusOf(evidence, 'CART-002')).toBe('deferred');
    expect(evidence.exitCode).toBe(0);
  });

  it('PROOF-002: trace checks a criterion in a slower tier for a link like any other', async () => {
    const project = await tieredProject();
    const trace = await project.specl('trace');

    expect(trace.stdout).toContain('✓ CART-002  e2e/pay.test.ts:1');
    expect(trace.code).toBe(0);
  });

  it('PROOF-002: a tier the config does not list is an error', async () => {
    const project = await tieredProject({
      'specl.config.json': JSON.stringify({ junit: ['reports/*.xml'], tiers: ['release'] }),
    });
    const evidence = await project.json<Evidence>('gate');
    expect(evidence.problems).toMatchObject([{ code: 'tier-unknown', criterion: 'CART-002' }]);
    expect(evidence.exitCode).toBe(1);

    const typo = await project.specl('gate', '--tier', 'nighty');
    expect(typo.code).toBe(2);
    expect(typo.stderr).toContain('Unknown tier "nighty"');
  });
});

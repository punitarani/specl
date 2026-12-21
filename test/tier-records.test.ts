import { describe, expect, it } from 'vitest';
import type { Evidence } from '../src/model/evidence.ts';
import { createProject, junitReport } from './helpers/project.ts';

function spec(nightlyThen = 'it is kept'): string {
  return [
    'id: cart',
    'title: Cart',
    'scope: [src/**]',
    'criteria:',
    '  - id: CART-001',
    '    title: Adds',
    '    when: an item is added',
    '    then: it is in the cart',
    '    verify: test',
    '  - id: CART-002',
    '    title: Survives a restart',
    '    when: the service restarts',
    `    then: ${nightlyThen}`,
    '    verify: { kind: test, tier: nightly }',
  ].join('\n');
}

const config = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ junit: ['reports/junit.xml'], tiers: ['nightly'], ...extra });

async function tiered(extra: Record<string, unknown> = {}) {
  const p = await createProject({
    'specl.config.json': config(extra),
    'specs/cart.specl.yaml': spec(),
    'src/cart.ts': 'export const cart = 1;\n',
    'test/cart.test.ts': "it('CART-001')\nit('CART-002')\n",
    'reports/junit.xml': junitReport({ 'CART-001': 'passed', 'CART-002': 'passed' }),
  });
  expect((await p.specl('compile')).code).toBe(0);
  return p;
}

const drivers = (cases: string[]) => ({ caseSets: { drivers: cases } });

const codesOf = (evidence: Evidence) => evidence.problems.map((problem) => problem.code);

describe('tier records', () => {
  it('PROOF-007: a deferred criterion no tier run proved is reported until one does', async () => {
    const p = await tiered();
    const before = await p.json<Evidence>('gate', '--strict');
    expect(before.exitCode).toBe(0);
    expect(before.results[1]).toMatchObject({ criterion: 'CART-002', status: 'deferred' });
    expect(codesOf(before)).toContain('tier-unproven');

    expect((await p.specl('gate', '--strict', '--tier', 'nightly')).code).toBe(0);
    const record = JSON.parse(await p.read('.specl/tiers/nightly.json')) as {
      tier: string;
      results: { criterion: string; status: string }[];
    };
    expect(record.tier).toBe('nightly');
    expect(record.results).toContainEqual(
      expect.objectContaining({ criterion: 'CART-002', status: 'passed' }),
    );

    const after = await p.json<Evidence>('gate', '--strict');
    expect(codesOf(after)).not.toContain('tier-unproven');
    expect(after.results[1]?.status).toBe('deferred');
  });

  it('PROOF-007: a tier run with --label never replaces the record of the whole tier', async () => {
    const p = await tiered();
    await p.write({
      'specs/cart.specl.yaml': spec().replace(
        '    title: Adds\n',
        '    title: Adds\n    labels: [checkout]\n',
      ),
    });
    await p.specl('compile');
    expect((await p.specl('gate', '--strict', '--tier', 'nightly')).code).toBe(0);
    const whole = await p.read('.specl/tiers/nightly.json');
    await p.specl('gate', '--strict', '--tier', 'nightly', '--label', 'checkout');
    expect(await p.read('.specl/tiers/nightly.json')).toBe(whole);
    expect(await p.exists('.specl/tiers/nightly+checkout.json')).toBe(true);
    expect(codesOf(await p.json<Evidence>('gate', '--strict'))).not.toContain('tier-unproven');
  });

  it('PROOF-007: rewording a deferred criterion needs a new tier run', async () => {
    const p = await tiered();
    await p.specl('gate', '--strict', '--tier', 'nightly');
    await p.write({ 'specs/cart.specl.yaml': spec('it is kept with its quantity') });
    await p.specl('compile');
    expect(codesOf(await p.json<Evidence>('gate', '--strict'))).toContain('tier-unproven');
  });

  it('PROOF-007: a case added to its case set needs a new tier run', async () => {
    const p = await createProject({
      'specl.config.json': config(drivers(['pg'])),
      'specs/cart.specl.yaml': spec().replace(
        '{ kind: test, tier: nightly }',
        '{ kind: test, tier: nightly, caseSet: drivers }',
      ),
      'src/cart.ts': 'export const cart = 1;\n',
      'test/cart.test.ts': "it('CART-001')\nit('CART-002 pg')\nit('CART-002 sqlite')\n",
      'reports/junit.xml': junitReport({ 'CART-001': 'passed', 'CART-002 pg': 'passed' }),
    });
    await p.specl('compile');
    expect((await p.specl('gate', '--strict', '--tier', 'nightly')).code).toBe(0);
    expect(codesOf(await p.json<Evidence>('gate', '--strict'))).not.toContain('tier-unproven');

    await p.write({ 'specl.config.json': config(drivers(['pg', 'sqlite'])) });
    await p.specl('compile');
    const grown = await p.json<Evidence>('gate', '--strict');
    expect(grown.problems).toContainEqual(
      expect.objectContaining({ code: 'tier-unproven', criterion: 'CART-002' }),
    );
  });

  it('PROOF-007: an old tier record is overdue, and deferredProof error fails the gate', async () => {
    const p = await tiered({ tierMaxAgeDays: { nightly: 3 } });
    await p.specl('gate', '--strict', '--tier', 'nightly');
    const file = '.specl/tiers/nightly.json';
    const record = JSON.parse(await p.read(file)) as { at: string };
    record.at = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
    await p.write({ [file]: JSON.stringify(record) });
    const overdue = await p.json<Evidence>('gate', '--strict');
    expect(overdue.exitCode).toBe(0);
    expect(overdue.problems).toContainEqual(
      expect.objectContaining({ code: 'tier-overdue', severity: 'warning', criterion: 'CART-002' }),
    );

    await p.write({ 'specl.config.json': config({ deferredProof: 'error' }) });
    await p.write({ [file]: '{"not": "a record"}' });
    const strict = await p.json<Evidence>('gate', '--strict');
    expect(codesOf(strict)).toEqual(
      expect.arrayContaining(['tier-record-invalid', 'tier-unproven']),
    );
    expect(strict.exitCode).toBe(1);
  });

  it('PROOF-007: records are read from the tierRecords globs, such as a downloaded artifact', async () => {
    const p = await tiered({ tierRecords: ['artifacts/**/*.json'] });
    await p.specl('gate', '--strict', '--tier', 'nightly');
    await p.write({ 'artifacts/nightly/nightly.json': await p.read('.specl/tiers/nightly.json') });
    await p.write({ '.specl/tiers/nightly.json': '{}' });
    const evidence = await p.json<Evidence>('gate', '--strict');
    expect(codesOf(evidence)).not.toContain('tier-unproven');
    expect(codesOf(evidence)).not.toContain('tier-record-invalid');
  });
});

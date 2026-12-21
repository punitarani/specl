import { describe, expect, it } from 'vitest';
import type { Evidence } from '../src/model/evidence.ts';
import { createProject, junitReport } from './helpers/project.ts';

function spec(verify: string, ids = ['CART-001', 'CART-002']): string {
  return [
    'id: cart',
    'title: Cart',
    'scope: [src/**]',
    'criteria:',
    ...ids.flatMap((id) => [
      `  - id: ${id}`,
      `    title: Stores ${id}`,
      '    when: an item is stored',
      '    then: it is kept',
      `    verify: ${verify}`,
    ]),
  ].join('\n');
}

const TESTS = `it('CART-001 sqlite', () => expect(1).toBe(1));\nit('CART-002 sqlite', () => expect(1).toBe(1));\n`;

function config(caseSets: unknown): string {
  return JSON.stringify({ junit: ['reports/junit.xml'], caseSets });
}

async function project(caseSets: unknown, verify = '{ kind: test, caseSet: drivers }') {
  const created = await createProject({
    'specl.config.json': config(caseSets),
    'specs/cart.specl.yaml': spec(verify),
    'src/cart.ts': 'export const store = 1;\n',
    'test/cart.test.ts': TESTS,
  });
  return created;
}

const passing = (...names: string[]) =>
  junitReport(Object.fromEntries(names.map((name) => [name, 'passed' as const])));

describe('case sets', () => {
  it('PROOF-008: every case of a named set needs a result, and a new case reopens it', async () => {
    const p = await project({ drivers: ['sqlite', 'postgres'] });
    expect((await p.specl('compile')).code).toBe(0);
    await p.write({
      'reports/junit.xml': passing('CART-001 sqlite', 'CART-001 postgres', 'CART-002 sqlite'),
    });
    const first = await p.json<Evidence>('gate', '--strict');
    expect(first.results.map((r) => [r.criterion, r.status])).toEqual([
      ['CART-001', 'passed'],
      ['CART-002', 'linked'],
    ]);
    expect(first.results[1]?.reason).toBe('1 case with no result: postgres');

    await p.write({ 'specl.config.json': config({ drivers: ['sqlite', 'postgres', 'mysql'] }) });
    expect((await p.json<Evidence>('gate', '--strict')).problems.map((x) => x.code)).toContain(
      'generated-stale',
    );
    await p.specl('compile');
    const reopened = await p.json<Evidence>('gate', '--strict');
    expect(reopened.results[0]).toMatchObject({
      status: 'linked',
      reason: '1 case with no result: mysql',
    });
    expect(await p.read('specs/generated/cart.md')).toContain(
      'Each case needs its own passing result (case set `drivers`): `sqlite`, `postgres`, `mysql`.',
    );
  });

  it('SPEC-018: a case set is read from a file the repository already keeps', async () => {
    const workflow = [
      'jobs:',
      '  test:',
      '    strategy:',
      '      matrix:',
      '        python: [3.9, 3.10, "3.12"]',
    ].join('\n');
    const p = await project({
      pythons: { file: '.github/workflows/ci.yml', key: 'jobs.test.strategy.matrix.python' },
      drivers: { file: 'drivers.txt' },
      clients: { file: 'versions.json', key: 'supported' },
    });
    await p.write({
      '.github/workflows/ci.yml': workflow,
      'drivers.txt': '# one per line\nsqlite\n\npostgres\n',
      'versions.json': JSON.stringify({ supported: ['0.26.0', '1.0.0'] }),
      'specs/cart.specl.yaml': [
        spec('{ kind: test, caseSet: pythons }', ['CART-001']),
        ...spec('{ kind: test, caseSet: drivers }', ['CART-002']).split('\n').slice(4),
        ...spec('{ kind: test, caseSet: clients }', ['CART-003']).split('\n').slice(4),
      ].join('\n'),
    });
    expect((await p.specl('compile')).code).toBe(0);
    const index = JSON.parse(await p.read('specs/generated/index.json'));
    const cases = index.specs[0].criteria.map((c: { cases: string[] }) => c.cases);
    expect(cases).toEqual([
      ['3.9', '3.10', '3.12'],
      ['sqlite', 'postgres'],
      ['0.26.0', '1.0.0'],
    ]);
  });

  it('SPEC-019: an unknown set, both forms, or a broken file is a compile error', async () => {
    const unknown = await project({ drivers: ['sqlite'] }, '{ kind: test, caseSet: engines }');
    const one = await unknown.json<{ problems: { code: string; message: string }[] }>('compile');
    expect(one.exitCode).toBe(1);
    expect(one.problems[0]).toMatchObject({ code: 'case-set-unknown' });
    expect(one.problems[0]?.message).toContain('CART-001 names case set "engines"');

    // A name every object inherits is still not a declared set.
    const inherited = await project(
      { drivers: ['sqlite'] },
      '{ kind: test, caseSet: constructor }',
    );
    const named = await inherited.json<{ problems: { code: string }[] }>('compile');
    expect(named.exitCode).toBe(1);
    expect(named.problems.map((x) => x.code)).toContain('case-set-unknown');

    const both = await project(
      { drivers: ['sqlite'] },
      '{ kind: test, cases: [a], caseSet: drivers }',
    );
    expect((await both.specl('compile')).stdout).toContain(
      'List "cases" or name a "caseSet", not both.',
    );

    for (const broken of [
      { file: 'missing.json' },
      { file: 'list.json', key: 'nope' },
      { file: 'list.json', key: 'bad' },
    ]) {
      const p = await project({ drivers: broken });
      await p.write({ 'list.json': JSON.stringify({ bad: [{ name: 'x' }] }) });
      const result = await p.json<{ problems: { code: string }[] }>('compile');
      expect(result.exitCode).toBe(1);
      expect(result.problems.map((x) => x.code)).toContain('case-set-invalid');
    }
  });
});

async function committed(caseSets: unknown) {
  const p = await project(caseSets);
  await p.specl('compile');
  await p.commitAll();
  return p;
}

describe('removing a case', () => {
  it('DRIFT-013: dropping a case from a set is one amendment naming every criterion', async () => {
    const p = await committed({ drivers: ['sqlite', 'postgres'] });
    await p.write({ 'specl.config.json': config({ drivers: ['sqlite'] }) });
    await p.specl('compile');
    const evidence = await p.json<Evidence>('gate', '--base', 'main');
    const amended = evidence.drift.filter((d) => d.rule === 'amended');
    expect(amended).toHaveLength(1);
    expect(amended[0]).toMatchObject({ severity: 'error', criteria: ['CART-001', 'CART-002'] });
    expect(amended[0]?.message).toContain('Case set drivers no longer holds postgres');
    expect(evidence.exitCode).toBe(1);
  });

  it('DRIFT-013: a new changeReason on the set excuses it, an old one does not', async () => {
    const p = await committed({
      drivers: { cases: ['sqlite', 'postgres'], changeReason: 'first' },
    });
    await p.write({
      'specl.config.json': config({ drivers: { cases: ['sqlite'], changeReason: 'first' } }),
    });
    await p.specl('compile');
    expect((await p.json<Evidence>('gate', '--base', 'main')).drift.map((d) => d.rule)).toContain(
      'amended',
    );

    await p.write({
      'specl.config.json': config({
        drivers: { cases: ['sqlite'], changeReason: 'Postgres support ended' },
      }),
    });
    await p.specl('compile');
    expect(
      (await p.json<Evidence>('gate', '--base', 'main')).drift.map((d) => d.rule),
    ).not.toContain('amended');
  });
});

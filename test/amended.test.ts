import { describe, expect, it } from 'vitest';
import type { Evidence } from '../src/model/evidence.ts';
import {
  CART_001,
  CART_002,
  cartSpec,
  createProject,
  junitReport,
  type TempProject,
} from './helpers/project.ts';

const CART_TESTS = [
  `it('CART-001: adds an item', () => {});`,
  `it('CART-002: totals never go negative', () => {});`,
].join('\n');

const PASSING = {
  'CART-001: adds an item': 'passed',
  'CART-002: totals never go negative': 'passed',
} as const;

/** A committed base where CART-001 and CART-002 are active and proven by a passing report. */
async function provenBase(spec = cartSpec([CART_001, CART_002])): Promise<TempProject> {
  const project = await createProject({
    'specl.config.json': JSON.stringify({ junit: ['reports/*.xml'] }),
    'specs/cart.specl.yaml': spec,
    'src/cart/add.ts': 'export const add = (count: number) => count + 1;\n',
    'test/cart.test.ts': CART_TESTS,
    'reports/junit.xml': junitReport(PASSING),
  });
  await project.specl('compile');
  await project.commitAll();
  return project;
}

/** Changes the spec, keeps only CART-001's test and result, and runs the strict gate. */
async function amend(project: TempProject, spec: string, ...flags: string[]) {
  await project.write({
    'specs/cart.specl.yaml': spec,
    'test/cart.test.ts': `it('CART-001: adds an item', () => {});\n`,
    'reports/junit.xml': junitReport({ 'CART-001: adds an item': 'passed' }),
  });
  await project.specl('compile');
  return project.json<Evidence>('gate', '--strict', ...flags);
}

const draft = CART_002.replace('verify:', 'status: draft\n    verify:');
const deprecated = CART_002.replace('verify:', 'status: deprecated\n    verify:');
const withReason = (criterion: string, reason: string): string =>
  criterion.replace('verify:', `changeReason: ${reason}\n    verify:`);

describe('amending an active criterion', () => {
  it('DRIFT-010: demoting a proven criterion to draft fails the gate with no code change', async () => {
    const project = await provenBase();
    const evidence = await amend(project, cartSpec([CART_001, draft]));

    expect(evidence.exitCode).toBe(1);
    expect(evidence.drift).toMatchObject([
      { rule: 'amended', severity: 'error', criterion: 'CART-002' },
    ]);
    expect(evidence.drift[0]?.message).toContain('made draft');
  });

  it('DRIFT-010: deleting a criterion fails, even with --allow-spec-change', async () => {
    const project = await provenBase();
    const evidence = await amend(project, cartSpec([CART_001]), '--allow-spec-change');

    expect(evidence.exitCode).toBe(1);
    expect(evidence.drift[0]?.message).toContain('CART-002 was active and is gone');
  });

  it('DRIFT-010: rewording or rescoping a criterion fails the gate', async () => {
    const reworded = cartSpec([CART_001, CART_002.replace('below zero', 'below -10')]);
    const rescoped = cartSpec([CART_001, CART_002]).replace('src/cart/**', 'src/nowhere/**');
    for (const spec of [reworded, rescoped]) {
      const project = await provenBase();
      const evidence = await amend(project, spec);

      expect(evidence.exitCode).toBe(1);
      expect(evidence.drift.map((finding) => finding.rule)).toContain('amended');
    }
    const project = await provenBase();
    const evidence = await amend(project, rescoped);
    expect(evidence.drift[0]?.message).toContain('rescoped from src/cart/** to src/nowhere/**');
  });

  it('DRIFT-010: removing a criterion deprecated at the base is not flagged', async () => {
    const project = await provenBase(cartSpec([CART_001, deprecated]));
    const evidence = await amend(project, cartSpec([CART_001]));

    expect(evidence.drift).toEqual([]);
    expect(evidence.exitCode).toBe(0);
  });

  it('DRIFT-011: a new changeReason excuses the amendment, an old one does not', async () => {
    const project = await provenBase();
    const reason = 'Moved to the pricing spec as PRICE-001';
    const excused = await amend(project, cartSpec([CART_001, withReason(deprecated, reason)]));

    expect(excused.drift).toEqual([]);
    expect(excused.exitCode).toBe(0);

    const earlier = await provenBase(cartSpec([CART_001, withReason(CART_002, reason)]));
    const reused = await amend(earlier, cartSpec([CART_001, withReason(draft, reason)]));
    expect(reused.exitCode).toBe(1);
    expect(reused.drift).toMatchObject([{ rule: 'amended', criterion: 'CART-002' }]);
  });

  it('DRIFT-012: a new title is a warning and the evidence stays fresh', async () => {
    const project = await provenBase();
    await project.write({
      'specs/cart.specl.yaml': cartSpec([CART_001, CART_002.replace('never go', 'rarely go')]),
      'reports/junit.xml': junitReport(PASSING),
    });
    await project.specl('compile');
    const evidence = await project.json<Evidence>('gate', '--strict');

    expect(evidence.exitCode).toBe(0);
    expect(evidence.drift).toMatchObject([{ rule: 'retitled', severity: 'warn' }]);
    expect(evidence.drift[0]?.message).toContain(
      'from "Totals never go negative" to "Totals rarely go negative"',
    );
    expect(evidence.results.every((result) => result.status === 'passed')).toBe(true);
  });

  it('DRIFT-010: the rule can be turned down to a warning in the config', async () => {
    const project = await provenBase();
    await project.write({
      'specl.config.json': JSON.stringify({ junit: ['reports/*.xml'], drift: { amended: 'warn' } }),
    });
    const evidence = await amend(project, cartSpec([CART_001, draft]));

    expect(evidence.exitCode).toBe(0);
    expect(evidence.drift).toMatchObject([{ rule: 'amended', severity: 'warn' }]);
  });
});

describe('scopes', () => {
  it('SPEC-016: a scope that matches no file is reported when compiling', async () => {
    const project = await createProject({
      'specs/cart.specl.yaml': cartSpec([CART_001, draft]).replace('src/cart/**', 'src/nowhere/**'),
    });
    const compiled = await project.json<{ problems: { code: string; criterion?: string }[] }>(
      'compile',
    );

    expect(compiled.problems).toEqual([
      expect.objectContaining({ code: 'scope-unmatched', criterion: 'CART-001' }),
    ]);
    expect(compiled.exitCode).toBe(0);
  });
});

const plan = (code: string) =>
  `---\nspec: cart\ncode: [${code}]\n---\n# Cart\n\n## Rules\n\n### adds: Adding shows the item\nThe cart SHALL show an added item.\nProof: test/cart.test.ts > adds\n`;

describe('Markdown plans grow their code', () => {
  it('a widened code list is not amended, a narrowed one is', async () => {
    const project = await createProject({
      'specl.config.json': '{}',
      'specs/cart.specl.md': plan('src/cart/**'),
      'src/cart/add.ts': 'export const add = 1;\n',
      'src/shop/a.ts': 'export const a = 1;\n',
      'test/cart.test.ts': "it('adds');\n",
    });
    await project.specl('compile');
    await project.commitAll();
    const amended = async (code: string) => {
      await project.write({ 'specs/cart.specl.md': plan(code) });
      await project.specl('compile');
      const evidence = await project.json<Evidence>('gate');
      return evidence.drift.filter((finding) => finding.rule === 'amended').length;
    };
    expect(await amended('src/cart/**, src/shop/**')).toBe(0);
    expect(await amended('src/shop/**')).toBe(1);
  });
});

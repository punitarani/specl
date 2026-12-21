import { utimes } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { parseJUnit } from '../src/evidence/junit.ts';
import type { Evidence } from '../src/model/evidence.ts';
import {
  CART_001,
  CART_002,
  cartSpec,
  createProject,
  junitReport,
  type TempProject,
} from './helpers/project.ts';

const CONFIG = JSON.stringify({ junit: ['reports/junit.xml'] });
const CART_TEST = `it('CART-001: adding an item shows it in the cart', () => expect(add(1)).toBe(2));\n`;

const RECIPE = `
  - id: CART-010
    title: The price list can be printed
    text: The price list command prints the prices.
    verify:
      kind: recipe
      steps:
        - run: cat prices.txt
          expect: { stdoutIncludes: apple, stdoutMatches: '\\d+' }`;

const MANUAL = `
  - id: CART-020
    title: The cart page looks right
    text: The cart page is aligned on a phone.
    verify:
      kind: manual
      steps: [Open the cart on a phone]
      expected: Nothing overlaps.`;

/** A compiled project with one spec, the given criteria, and whatever else the test needs. */
async function cartProject(
  criteria: string[],
  files: Record<string, string> = {},
): Promise<TempProject> {
  const project = await createProject({
    'specl.config.json': CONFIG,
    'specs/cart.specl.yaml': cartSpec(criteria),
    ...files,
  });
  await project.specl('compile');
  return project;
}

/** Sets when files were last modified, as seconds from now. Negative is in the past. */
async function modify(project: TempProject, files: string[], secondsFromNow: number) {
  const at = new Date(Date.now() + secondsFromNow * 1000);
  await Promise.all(files.map((file) => utimes(path.join(project.root, file), at, at)));
}

/** Runs the gate and returns the status of each criterion, with the exit code. */
async function gate(project: TempProject, ...flags: string[]) {
  const evidence = await project.json<Evidence>('gate', ...flags);
  const statuses = Object.fromEntries(
    evidence.results.map((result) => [result.criterion, result.status]),
  );
  return { evidence, statuses, exitCode: evidence.exitCode };
}

describe('linking tests to criteria', () => {
  it('GATE-001: an active criterion that no test names fails the gate', async () => {
    const project = await cartProject([CART_001]);
    const { statuses, exitCode, evidence } = await gate(project);

    expect(statuses).toEqual({ 'CART-001': 'unlinked' });
    expect(exitCode).toBe(1);
    expect(evidence.results[0]?.reason).toContain('Put the ID in a test name');

    await project.write({ 'test/cart.test.ts': CART_TEST });
    expect((await gate(project)).exitCode).toBe(0);
  });

  it('GATE-002: a test that names a criterion no spec has is reported', async () => {
    const project = await cartProject([CART_001], {
      'test/cart.test.ts': `${CART_TEST}it('CART-099: removed long ago', () => {});\nconst encoding = 'UTF-8';\n`,
    });
    const { evidence, exitCode } = await gate(project);

    expect(exitCode).toBe(1);
    expect(evidence.problems.filter((problem) => problem.severity === 'error')).toMatchObject([
      { code: 'unknown-criterion', file: 'test/cart.test.ts', line: 2 },
    ]);
  });

  it('GATE-003: an ID written with underscores links like one written with hyphens', async () => {
    const project = await cartProject([CART_001], {
      'tests/test_cart.py': 'def test_CART_001_adding_an_item():\n    assert True\n',
      'reports/junit.xml': junitReport({ test_CART_001_adding_an_item: 'passed' }),
    });
    const { statuses, exitCode } = await gate(project, '--strict');

    expect(statuses).toEqual({ 'CART-001': 'passed' });
    expect(exitCode).toBe(0);
  });

  it('GATE-024: a lowercase ID links, as pep8-naming requires in Python', async () => {
    const lowercase = {
      'tests/test_cart.py': 'def test_cart_001_adds_an_item():\n    assert add(1) == 2\n',
      'reports/junit.xml': junitReport({ 'tests.test_cart.test_cart_001_adds_an_item': 'passed' }),
    };
    const before = await cartProject([CART_001], {
      ...lowercase,
      'reports/junit.xml': junitReport({}),
    });
    expect((await gate(before, '--strict')).statuses).toEqual({ 'CART-001': 'linked' });

    const project = await cartProject([CART_001], lowercase);
    const { statuses, exitCode } = await gate(project, '--strict');
    expect(statuses).toEqual({ 'CART-001': 'passed' });
    expect(exitCode).toBe(0);
  });

  it('GATE-024: a lowercase name that holds two IDs links to both', async () => {
    const project = await cartProject([CART_001, CART_002], {
      'tests/test_cart.py': 'def test_cart_001_and_cart_002_hold():\n    assert add(1) == 2\n',
      'reports/junit.xml': junitReport({ test_cart_001_and_cart_002_hold: 'passed' }),
    });
    const { statuses } = await gate(project, '--strict');

    expect(statuses).toEqual({ 'CART-001': 'passed', 'CART-002': 'passed' });
  });

  it('SPEC-017: a criterion declared in lowercase links to tests in any spelling', async () => {
    const project = await cartProject([CART_001.replace('CART-001', 'cart_001')], {
      'tests/test_cart.py': 'def test_cart_001_adds_an_item():\n    assert add(1) == 2\n',
      'tests/cart.test.ts': "it('CART-001: adds an item', () => {});\n",
      'reports/junit.xml': junitReport({ test_cart_001_adds_an_item: 'passed' }),
    });
    const { statuses, evidence } = await gate(project, '--strict');

    expect(statuses).toEqual({ 'CART-001': 'passed' });
    expect(evidence.results[0]?.links).toHaveLength(2);
  });

  it('GATE-024: lowercase tokens that name no criterion are never reported', async () => {
    const project = await cartProject([CART_001], {
      'tests/test_cart.py': [
        'def test_cart_001_adds():\n    assert add(1) == 2',
        'def test_cart_099_is_a_typo():\n    assert "utf_8" and "sha_256"',
      ].join('\n'),
    });
    const { evidence } = await gate(project);
    expect(evidence.problems.filter((problem) => problem.code === 'unknown-criterion')).toEqual([]);
    expect(evidence.results[0]?.links).toHaveLength(1);
  });

  it('GATE-023: a test name that goes on after the ID still links', async () => {
    const project = await cartProject([CART_001, CART_002], {
      'tests/test_cart.py': 'def test_CART_001_12_items_fit():\n    assert True\n',
      'cart/cart_test.go': 'func TestCART_002_TotalsStayPositive(t *testing.T) {}\n',
      'reports/junit.xml': junitReport({
        test_CART_001_12_items_fit: 'passed',
        TestCART_002_TotalsStayPositive: 'passed',
      }),
    });
    const { statuses, exitCode } = await gate(project, '--strict');

    expect(statuses).toEqual({ 'CART-001': 'passed', 'CART-002': 'passed' });
    expect(exitCode).toBe(0);

    await project.write({
      'tests/test_old.py':
        'def test_CART_099_2_items():\n    # runs on macOS-14 and iOS-17\n    pass\n',
      'specs/os.specl.yaml': cartSpec([CART_001.replace('CART-001', 'OS-001')]).replace(
        'cart',
        'os',
      ),
      'tests/test_os.py': 'def test_OS_001():\n    pass\n',
    });
    await project.specl('compile');
    const { evidence } = await gate(project);
    expect(evidence.problems.filter((problem) => problem.severity === 'error')).toMatchObject([
      { code: 'unknown-criterion', file: 'tests/test_old.py', message: /^CART-099 is not/ },
    ]);
  });

  it('GATE-004: a test marked todo or skip is not proof', async () => {
    const project = await cartProject([CART_001, CART_002], {
      'test/cart.test.ts': `it.todo('CART-001: adding an item');\nit.skip('CART-002: totals', () => {});\n`,
    });
    const { statuses, exitCode } = await gate(project);

    expect(statuses).toEqual({ 'CART-001': 'skipped', 'CART-002': 'skipped' });
    expect(exitCode).toBe(1);
  });

  it('GATE-004: a test the runner skipped is not proof either', async () => {
    const project = await cartProject([CART_001], {
      'test/cart.test.ts': CART_TEST,
      'reports/junit.xml': junitReport({ 'CART-001: adding an item': 'skipped' }),
    });

    expect((await gate(project)).statuses).toEqual({ 'CART-001': 'skipped' });
  });
});

describe('test results', () => {
  it('GATE-020: a test result older than the code or the test is stale', async () => {
    const files = {
      'src/cart/add.ts': 'export const add = 1;\n',
      'test/cart.test.ts': CART_TEST,
      'reports/junit.xml': junitReport({ 'CART-001: adding an item': 'passed' }),
    };
    const project = await cartProject([CART_001], files);
    await modify(project, ['src/cart/add.ts', 'test/cart.test.ts'], -60);
    expect((await gate(project, '--strict')).statuses).toEqual({ 'CART-001': 'passed' });

    await modify(project, ['src/cart/add.ts'], 60);
    const code = await gate(project, '--strict');
    expect(code.statuses).toEqual({ 'CART-001': 'stale' });
    expect(code.exitCode).toBe(1);
    expect(code.evidence.results[0]?.reason).toContain(
      'src/cart/add.ts changed after the test report was written',
    );

    await modify(project, ['reports/junit.xml'], 120);
    expect((await gate(project, '--strict')).statuses).toEqual({ 'CART-001': 'passed' });

    await modify(project, ['test/cart.test.ts'], 180);
    const test = await gate(project, '--strict');
    expect(test.evidence.results[0]?.reason).toContain('test/cart.test.ts changed after');

    await project.write({
      'specl.config.json': JSON.stringify({ junit: ['reports/junit.xml'], checkFreshness: false }),
    });
    expect((await gate(project, '--strict')).statuses).toEqual({ 'CART-001': 'passed' });
  });

  it('GATE-020: a cache that git ignores does not make a result stale', async () => {
    const project = await cartProject([CART_001], {
      '.gitignore': '.cache/\n*.log\n',
      'src/cart/add.ts': 'export const add = 1;\n',
      'src/cart/.cache/ids': 'cached\n',
      'src/cart/run.log': 'ran\n',
      'test/cart.test.ts': CART_TEST,
      'reports/junit.xml': junitReport({ 'CART-001: adding an item': 'passed' }),
    });
    await project.commitAll();
    await modify(project, ['src/cart/add.ts', 'test/cart.test.ts'], -60);
    await modify(project, ['src/cart/.cache/ids', 'src/cart/run.log'], 60);

    expect((await gate(project, '--strict')).statuses).toEqual({ 'CART-001': 'passed' });
  });

  it('GATE-005: a failing test fails its criterion, and only its criterion', async () => {
    const project = await cartProject([CART_001, CART_002], {
      'test/cart.test.ts': `${CART_TEST}it('CART-002: totals never go negative', () => {});\n`,
      'reports/junit.xml': junitReport({
        'cart > CART-001: adding an item shows it': 'passed',
        'cart > CART-001: adding twice shows two': 'failed',
        'cart > CART-002: totals never go negative': 'passed',
      }),
    });
    const { statuses, evidence, exitCode } = await gate(project, '--strict');

    expect(statuses).toEqual({ 'CART-001': 'failed', 'CART-002': 'passed' });
    expect(evidence.results[0]?.reason).toContain('adding twice shows two');
    expect(exitCode).toBe(1);
  });

  it('GATE-005: JUnit reports from different runners are read the same way', () => {
    const report = `<?xml version="1.0" encoding="UTF-8"?>
<!-- <testcase name="commented out"/> -->
<testsuites>
  <testsuite name="cart.test.ts" file="test/cart.test.ts" tests="4">
    <testcase classname="cart" name="CART-001: adds &amp; shows &quot;one&quot;" time="0.25"/>
    <testcase classname="cart" name="CART-002: fails">
      <failure message="expected 1 to be 2"><![CDATA[ <testcase name="not a case"> ]]></failure>
    </testcase>
    <testcase name="CART-003: errors"><error>boom</error></testcase>
    <testcase name="CART-004: skipped"><skipped/></testcase>
  </testsuite>
</testsuites>`;

    expect(parseJUnit(report)).toEqual([
      {
        name: 'CART-001: adds & shows "one"',
        status: 'passed',
        suite: 'cart',
        file: 'test/cart.test.ts',
        durationMs: 250,
      },
      {
        name: 'CART-002: fails',
        status: 'failed',
        suite: 'cart',
        file: 'test/cart.test.ts',
        message: 'expected 1 to be 2',
        crash: false,
      },
      {
        name: 'CART-003: errors',
        status: 'failed',
        suite: 'cart.test.ts',
        file: 'test/cart.test.ts',
        message: 'error',
        crash: true,
      },
      {
        name: 'CART-004: skipped',
        status: 'skipped',
        suite: 'cart.test.ts',
        file: 'test/cart.test.ts',
      },
    ]);
  });

  it('GATE-006: strict mode needs a passing result, the default accepts a link', async () => {
    const project = await cartProject([CART_001], {
      'test/cart.test.ts': CART_TEST,
      'src/cart/add.ts': 'export const add = 1;\n',
    });

    const lenient = await gate(project);
    expect(lenient.statuses).toEqual({ 'CART-001': 'linked' });
    expect(lenient.exitCode).toBe(0);

    const strict = await gate(project, '--strict');
    expect(strict.exitCode).toBe(1);
    expect(strict.evidence.problems).toMatchObject([{ code: 'junit-missing' }]);

    await project.write({ 'out/results.xml': junitReport({ 'CART-001: adding': 'passed' }) });
    const proven = await gate(project, '--strict', '--junit', 'out/*.xml');
    expect(proven.statuses).toEqual({ 'CART-001': 'passed' });
    expect(proven.exitCode).toBe(0);
  });

  it('GATE-007: a draft is listed but not gated, a deprecated criterion is left out', async () => {
    const draft = CART_001.replace('verify: test', 'status: draft\n    verify: test');
    const retired = CART_002.replace(
      'verify: property',
      'status: deprecated\n    verify: property',
    );
    const project = await cartProject([draft, retired]);
    const { statuses, exitCode, evidence } = await gate(project, '--strict');

    expect(statuses).toEqual({ 'CART-001': 'draft' });
    expect(evidence.summary).toEqual({ draft: 1 });
    expect(exitCode).toBe(0);
  });

  it('GATE-008: generated files that do not match the sources fail the gate', async () => {
    const project = await cartProject([CART_001], { 'test/cart.test.ts': CART_TEST });
    await project.write({
      'specs/cart.specl.yaml': cartSpec([CART_001.replace('one item', 'two items')]),
    });
    const { evidence, exitCode } = await gate(project);

    expect(exitCode).toBe(1);
    expect(evidence.problems.map((problem) => problem.code)).toContain('generated-stale');
  });
});

describe('recipes', () => {
  it('GATE-009: a recipe passes only when every step meets its expectations', async () => {
    const project = await cartProject([RECIPE]);
    expect((await gate(project, '--strict')).statuses).toEqual({ 'CART-010': 'unverified' });

    const failed = await gate(project, '--strict', '--run');
    expect(failed.statuses).toEqual({ 'CART-010': 'failed' });
    expect(failed.evidence.results[0]?.reason).toContain('exit code 1, expected 0');

    await project.write({ 'prices.txt': 'apple: free\n' });
    const noMatch = await project.specl('run', 'CART-010');
    expect(noMatch.code).toBe(1);
    expect(noMatch.stdout).toContain('output does not match /\\d+/');

    await project.write({ 'prices.txt': 'apple: 3\n' });
    expect((await project.specl('run')).stdout).toContain('1 of 1 recipes passed.');
    const passed = await gate(project, '--strict');
    expect(passed.statuses).toEqual({ 'CART-010': 'passed' });
    expect(passed.exitCode).toBe(0);
  });

  it('GATE-019: an anchored output pattern matches one whole line', async () => {
    const anchored = RECIPE.replace("'\\d+'", () => "'^apple: \\d+$'");
    expect(anchored).not.toBe(RECIPE);
    const project = await cartProject([anchored], { 'prices.txt': 'pear: 2\napple: 3\n' });
    expect((await project.specl('run', 'CART-010')).stdout).toContain('1 of 1 recipes passed.');

    await project.write({ 'prices.txt': 'apple: 3 each\n' });
    const partial = await project.specl('run', 'CART-010');
    expect(partial.code).toBe(1);
    expect(partial.stdout).toContain('output does not match /^apple: \\d+$/');
  });

  it('GATE-021: a step that outlives its timeout is stopped with what it started', async () => {
    const hanging = RECIPE.replace(
      'cat prices.txt',
      'sleep 30 && echo late\n          timeoutMs: 200',
    );
    const project = await cartProject([hanging]);
    const started = performance.now();
    const { statuses, evidence } = await gate(project, '--strict', '--run');

    expect(performance.now() - started).toBeLessThan(5000);
    expect(statuses).toEqual({ 'CART-010': 'failed' });
    expect(evidence.results[0]?.reason).toContain('timed out after 200 ms');
  });

  it('GATE-022: expectations are checked against all the output, not its end', async () => {
    const project = await cartProject([RECIPE.replace('cat prices.txt', 'node print.mjs')], {
      'print.mjs': `console.log('apple: 3');\nconsole.log('x'.repeat(20000));\n`,
    });
    const { statuses, evidence } = await gate(project, '--strict', '--run');

    expect(statuses).toEqual({ 'CART-010': 'passed' });
    expect(evidence.results[0]?.recipe?.steps[0]?.stdout.length).toBe(4000);
  });

  it('GATE-020: a recipe result older than the code in its scope is stale', async () => {
    const project = await cartProject([RECIPE], {
      'prices.txt': 'apple: 3\n',
      'src/cart/add.ts': 'export const add = 1;\n',
    });
    await modify(project, ['src/cart/add.ts'], -60);
    expect((await gate(project, '--strict', '--run')).statuses).toEqual({ 'CART-010': 'passed' });

    await project.write({ 'src/cart/add.ts': 'export const add = 2;\n' });
    await modify(project, ['src/cart/add.ts'], 0.05);
    const changed = await gate(project, '--strict');
    expect(changed.statuses).toEqual({ 'CART-010': 'stale' });
    expect(changed.evidence.results[0]?.reason).toContain(
      'src/cart/add.ts changed after the recipe ran',
    );

    await sleep(100);
    expect((await gate(project, '--strict', '--run')).statuses).toEqual({ 'CART-010': 'passed' });
  });

  it('GATE-010: a recipe result is stale once its criterion changes', async () => {
    const project = await cartProject([RECIPE], { 'prices.txt': 'apple: 3\n' });
    await project.specl('run');
    await project.write({
      'specs/cart.specl.yaml': cartSpec([RECIPE.replace('apple,', 'pear,')]),
    });
    await project.specl('compile');
    const { statuses, exitCode } = await gate(project, '--strict');

    expect(statuses).toEqual({ 'CART-010': 'stale' });
    expect(exitCode).toBe(1);
  });
});

describe('manual checks', () => {
  it('GATE-011: a manual check counts only once a person attests it', async () => {
    const project = await cartProject([MANUAL]);
    expect((await gate(project, '--strict')).statuses).toEqual({ 'CART-020': 'unverified' });

    const anonymous = await project.specl('attest', 'CART-020', '--pass');
    expect(anonymous.code).toBe(2);
    const wrongKind = await project.specl('attest', 'CART-404', '--pass', '--by', 'Ada');
    expect(wrongKind.stderr).toContain('not a criterion verified by a manual check');

    const attested = await project.specl('attest', 'CART-020', '--pass', '--by', 'Ada');
    expect(attested.stdout).toContain('specs/attestations/CART-020.json');
    const { statuses, evidence, exitCode } = await gate(project, '--strict');
    expect(statuses).toEqual({ 'CART-020': 'passed' });
    expect(evidence.results[0]?.reason).toContain('Attested by Ada');
    expect(exitCode).toBe(0);

    await project.specl('attest', 'CART-020', '--fail', '--by', 'Ada', '--note', 'overlaps');
    expect((await gate(project, '--strict')).statuses).toEqual({ 'CART-020': 'failed' });
  });

  it('SPEC-017: attest accepts a criterion ID in lowercase or with underscores', async () => {
    const project = await cartProject([MANUAL]);
    const attested = await project.specl('attest', 'cart_020', '--pass', '--by', 'Ada');

    expect(attested.stdout).toContain('specs/attestations/CART-020.json');
    expect((await gate(project, '--strict')).statuses).toEqual({ 'CART-020': 'passed' });
  });

  it('GATE-012: an attestation is stale once the criterion or its code changes', async () => {
    const project = await cartProject([MANUAL], { 'src/cart/page.ts': 'export const gap = 4;\n' });
    await project.commitAll();
    await project.specl('attest', 'CART-020', '--pass', '--by', 'Ada');
    await project.commitAll('attest');
    expect((await gate(project, '--strict')).statuses).toEqual({ 'CART-020': 'passed' });

    await project.write({ 'src/cart/page.ts': 'export const gap = 8;\n' });
    const afterCode = await gate(project, '--strict');
    expect(afterCode.statuses).toEqual({ 'CART-020': 'stale' });
    expect(afterCode.evidence.results[0]?.reason).toContain('Code in its scope changed');

    await project.write({
      'src/cart/page.ts': 'export const gap = 4;\n',
      'specs/cart.specl.yaml': cartSpec([MANUAL.replace('Nothing overlaps', 'Nothing is cut off')]),
    });
    await project.specl('compile');
    const afterWording = await gate(project, '--strict');
    expect(afterWording.evidence.results[0]?.reason).toContain('The criterion changed');
  });
});

describe('evidence', () => {
  it('GATE-013: the gate writes an evidence record and a readable report', async () => {
    const project = await cartProject([CART_001, MANUAL], {
      'test/cart.test.ts': CART_TEST,
      'reports/junit.xml': junitReport({ 'CART-001: adding an item': 'passed' }),
    });
    const result = await project.specl('gate', '--strict');
    const evidence = JSON.parse(await project.read('.specl/evidence.json')) as Evidence;
    const report = await project.read('.specl/report.md');

    expect(result.code).toBe(1);
    expect(result.stdout).toContain('2 criteria: 1 passed, 1 unverified');
    expect(result.stdout).toContain('Gate failed.');
    expect(evidence).toMatchObject({
      evidenceVersion: 1,
      tool: { name: 'specl' },
      strict: true,
      ok: false,
      summary: { passed: 1, unverified: 1 },
    });
    expect(evidence.results[0]).toMatchObject({
      criterion: 'CART-001',
      spec: 'cart',
      kind: 'test',
      links: [{ file: 'test/cart.test.ts', line: 1, pending: false }],
      tests: [{ name: 'CART-001: adding an item', status: 'passed' }],
    });
    expect(report).toContain('# specl gate: failed');
    expect(report).toContain('| CART-020 | The cart page looks right | manual check |');
  });

  it('GATE-014: the verdict is recomputed from the sources, not read from earlier evidence', async () => {
    const project = await cartProject([CART_001]);
    await gate(project);
    const forged = JSON.parse(await project.read('.specl/evidence.json')) as Evidence;
    forged.ok = true;
    forged.results = forged.results.map((result) => ({ ...result, status: 'passed' as const }));
    await project.write({
      '.specl/evidence.json': JSON.stringify(forged),
      'specs/generated/cart.json': (await project.read('specs/generated/cart.json')).replace(
        '"active"',
        '"draft"',
      ),
    });
    const { statuses, exitCode, evidence } = await gate(project);

    expect(statuses).toEqual({ 'CART-001': 'unlinked' });
    expect(evidence.problems.map((problem) => problem.code)).toContain('generated-stale');
    expect(exitCode).toBe(1);
  });

  it('GATE-015: status reports the same verdicts without failing or writing evidence', async () => {
    const project = await cartProject([CART_001]);
    const result = await project.specl('status');

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('unlinked');
    expect(result.stdout).toContain('1 criterion: 1 unlinked');
    expect(await project.exists('.specl/evidence.json')).toBe(false);
  });
});

describe('repositories with several packages and languages', () => {
  it('GATE-018: one gate covers a TypeScript package and a Python service', async () => {
    const project = await createProject({
      'specl.config.json': JSON.stringify({
        specs: ['packages/*/specs/*.specl.ts', 'services/*/specs/*.specl.yaml'],
        junit: ['packages/*/reports/junit.xml', 'services/*/reports/junit.xml'],
      }),
      'packages/web/specs/cart.specl.ts': `import { defineSpec } from 'specl';
export default defineSpec({
  id: 'web-cart',
  title: 'Cart page',
  scope: ['packages/web/src/**'],
  criteria: [{ id: 'WEB-001', title: 'Shows the count', text: 'It shows the count.', verify: 'test' }],
});
`,
      'packages/web/src/cart.ts': 'export const count = 1;\n',
      'packages/web/test/cart.test.ts': `it('WEB-001: shows the count', () => {\n  expect(count).toBe(1);\n});\n`,
      'packages/web/reports/junit.xml': junitReport({ 'WEB-001: shows the count': 'passed' }),
      'packages/web/node_modules/lib/test/lib.test.js': `it('WEB-404: vendored', () => {});\n`,
      'services/api/specs/orders.specl.yaml': [
        'id: api-orders',
        'title: Orders API',
        'scope: [services/api/app/**]',
        'criteria:',
        '  - id: API-001',
        '    title: An order total is never negative',
        '    shall: The API shall reject an order whose total is below zero.',
        '    verify: property',
      ].join('\n'),
      'services/api/app/orders.py': 'def total(order): return order.total\n',
      'services/api/tests/test_orders.py':
        '@given(orders())\ndef test_API_001_total_never_negative(order):\n    assert total(order) >= 0\n',
      'services/api/reports/junit.xml': junitReport({
        test_API_001_total_never_negative: 'passed',
      }),
      'services/api/.venv/lib/python3.13/site-packages/lib/tests/test_lib.py':
        'def test_API_404_vendored():\n    pass\n',
    });
    await project.specl('compile');
    const { statuses, evidence, exitCode } = await gate(project, '--strict');

    expect(statuses).toEqual({ 'WEB-001': 'passed', 'API-001': 'passed' });
    expect(evidence.problems).toEqual([]);
    expect(exitCode).toBe(0);
    const context = await project.specl('context', 'services/api/app/orders.py');
    expect(context.stdout).toContain('API-001');
    expect(context.stdout).not.toContain('WEB-001');
  });
});

describe('the life of a criterion', () => {
  it('GATE-016: a criterion moves from unlinked to linked to failed to passed', async () => {
    const project = await cartProject([CART_001]);
    const status = async () => (await gate(project)).statuses['CART-001'];
    expect(await status()).toBe('unlinked');

    // TEST_NAMED
    await project.write({ 'test/cart.test.ts': CART_TEST });
    expect(await status()).toBe('linked');

    // TEST_FAILED
    await project.write({ 'reports/junit.xml': junitReport({ 'CART-001: adding': 'failed' }) });
    expect(await status()).toBe('failed');

    // TEST_PASSED, from failed
    await project.write({ 'reports/junit.xml': junitReport({ 'CART-001: adding': 'passed' }) });
    expect(await status()).toBe('passed');

    // TEST_REMOVED
    await project.write({ 'test/cart.test.ts': '' });
    expect(await status()).toBe('unlinked');

    // TEST_NAMED, then TEST_PASSED straight from linked
    await project.write({ 'test/cart.test.ts': CART_TEST, 'reports/junit.xml': '' });
    expect(await status()).toBe('linked');
    await project.write({ 'reports/junit.xml': junitReport({ 'CART-001: adding': 'passed' }) });
    expect(await status()).toBe('passed');
  });
});

import { describe, expect, it } from 'vitest';
import type { Evidence } from '../src/model/evidence.ts';
import { createProject } from './helpers/project.ts';

/** JUnit as each runner wrote it for the same tests (pytest 9.1, Vitest 4, Bun 1.4). */
const REPORTS = {
  pytest: `<testsuites><testsuite name="pytest">
<testcase classname="tests.test_calc.TestCalc" name="test_add" time="0.001"/>
<testcase classname="tests.test_calc" name="test_p[1-2]" time="0"/>
<testcase classname="tests.test_calc" name="test_p[5-9]" time="0"><failure message="assert 9 &lt; 5">tests/test_calc.py:6: AssertionError</failure></testcase>
</testsuite></testsuites>`,
  vitest: `<testsuites><testsuite name="test/calc.test.ts">
<testcase classname="test/calc.test.ts" name="calc &gt; adds" time="0.006"/>
</testsuite></testsuites>`,
  bun: `<testsuites><testsuite name="test/calc.test.ts" file="test/calc.test.ts">
<testsuite name="calc" file="test/calc.test.ts"><testcase name="adds" classname="calc" file="test/calc.test.ts" time="0.004"/></testsuite>
</testsuite></testsuites>`,
};

const SOURCES = {
  'tests/test_calc.py':
    'class TestCalc:\n    def test_add(self): assert 1 + 1 == 2\n\ndef test_p(a, b): assert a < b\n',
  'test/calc.test.ts': "describe('calc', () => { it('adds', () => {}); });\n",
};

function spec(proofs: string[], step = '1. [x] Calc: adds') {
  return [
    '---',
    'spec: calc',
    'code: [src/**]',
    '---',
    '# Calc',
    '',
    '## Rules',
    '',
    '### adds: It adds',
    'The calculator SHALL add two numbers.',
    ...proofs.map((proof) => `Proof: ${proof}`),
    '',
    '## Build order',
    '',
    step,
  ].join('\n');
}

async function gate(proofs: string[], report: string, step?: string) {
  const project = await createProject({
    'specl.config.json': JSON.stringify({ junit: ['junit.xml'], tests: ['test/**', 'tests/**'] }),
    'specs/calc.specl.md': spec(proofs, step),
    'src/calc.ts': 'export const add = (a: number, b: number) => a + b;\n',
    ...SOURCES,
    'junit.xml': report,
  });
  await project.specl('compile');
  const evidence = await project.json<Evidence>('gate', '--strict');
  const [result] = evidence.results;
  return { ok: evidence.ok, status: result?.status, state: result?.state, reason: result?.reason };
}

describe('Proof links', () => {
  it.each([
    ['pytest, a class method', 'tests/test_calc.py > TestCalc::test_add', REPORTS.pytest],
    ['pytest, the method name alone', 'tests/test_calc.py > test_add', REPORTS.pytest],
    ['Vitest, a describe path', 'test/calc.test.ts > calc > adds', REPORTS.vitest],
    ['Vitest, the test name alone', 'test/calc.test.ts > adds', REPORTS.vitest],
    ['Bun, a describe path', 'test/calc.test.ts > calc > adds', REPORTS.bun],
  ])('a Proof proves its rule from the JUnit each runner writes', async (_, proof, report) => {
    expect(await gate([proof], report)).toMatchObject({
      ok: true,
      status: 'passed',
      state: 'proven',
    });
  });

  it('a parametrized test counts every case, so one failing case fails the rule', async () => {
    const result = await gate(['tests/test_calc.py > test_p'], REPORTS.pytest);
    expect(result).toMatchObject({ ok: false, status: 'failed', state: 'unproven' });
  });

  it('a Proof naming one parameter case proves the rule from that case alone', async () => {
    const result = await gate(['tests/test_calc.py > test_p[1-2]'], REPORTS.pytest);
    expect(result).toMatchObject({ ok: true, status: 'passed' });
  });

  it('a test of the same name in another file does not count', async () => {
    const result = await gate(['tests/test_other.py > test_add'], REPORTS.pytest);
    expect(result).toMatchObject({ ok: false, state: 'unproven' });
  });

  it('a Proof that matches no test names the closest test in its file', async () => {
    const result = await gate(['tests/test_calc.py > test_addition'], REPORTS.pytest);
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('The closest test is "test_add"');
  });

  it('a Proof whose test is in the source but not in the report is linked, naming the closest', async () => {
    const result = await gate(['test/calc.test.ts > calc > adds'], REPORTS.pytest);
    expect(result).toMatchObject({ ok: false, status: 'linked' });
    expect(result.reason).toContain('No test matches Proof');
  });

  it('a planned rule whose step is open is planned and not gated', async () => {
    const result = await gate(['planned (step 1)'], REPORTS.pytest, '1. [ ] Calc: adds');
    expect(result).toMatchObject({ ok: true, status: 'draft', state: 'planned' });
  });

  it('a ticked step whose rule is still planned is unproven', async () => {
    const result = await gate(['planned (step 1)'], REPORTS.pytest, '1. [x] Calc: adds');
    expect(result).toMatchObject({ ok: false, state: 'unproven' });
    expect(result.reason).toContain('Step 1 is ticked');
  });
});

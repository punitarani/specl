import { describe, expect, it } from 'vitest';
import { testCommand } from '../src/breaks/run.ts';
import { parseJUnit } from '../src/evidence/junit.ts';
import type { Evidence } from '../src/model/evidence.ts';
import { createProject } from './helpers/project.ts';

/** A test runner in a few lines: runs the named files, writes JUnit with each error's type. */
const RUNNER = `import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const files = process.argv.length > 2 ? process.argv.slice(2) : ['test/totals.test.mjs'];
let cases = '';
for (const file of files) {
  const { tests } = await import(pathToFileURL(path.resolve(file)).href);
  for (const [name, fn] of Object.entries(tests)) {
    try {
      fn();
      cases += '<testcase classname="' + file + '" name="' + name + '"/>';
    } catch (cause) {
      const message = String(cause.message).replace(/[<>&"]/g, '');
      cases += '<testcase classname="' + file + '" name="' + name + '"><failure type="' + cause.name + '" message="' + message + '"/></testcase>';
    }
  }
}
writeFileSync('junit.xml', '<testsuites><testsuite name="t">' + cases + '</testsuite></testsuites>');
`;

const SUM = 'Math.round(lines.reduce((a, b) => a + b, 0) * 100) / 100';
const CODE = `export const total = (lines) => ${SUM};\n`;
const ROUNDED_EACH = 'lines.reduce((a, b) => a + Math.round(b * 100) / 100, 0)';

const TEST = `import assert from 'node:assert/strict';
import { total } from '../src/totals.mjs';
export const tests = {
  'rounds at the total': () => assert.equal(total([0.004, 0.004, 0.004]), 0.01),
};
`;

function spec(breakLine: string) {
  return [
    '---',
    'spec: invoices',
    'code: [src/**]',
    '---',
    '# Invoices',
    '',
    '## Rules',
    '',
    '### round-at-total: Rounds at the total',
    'The invoice total SHALL be rounded once, after the lines are summed.',
    'Proof: test/totals.test.mjs > rounds at the total',
    breakLine,
  ].join('\n');
}

const BREAK = `Break: src/totals.mjs \`${SUM}\` -> \`${ROUNDED_EACH}\``;

async function invoices({ test = TEST, breakLine = BREAK } = {}) {
  const project = await createProject({
    'specl.config.json': JSON.stringify({
      junit: ['junit.xml'],
      tests: ['test/**'],
      test: 'node run.mjs {files}',
    }),
    'run.mjs': RUNNER,
    'specs/invoices.specl.md': spec(breakLine),
    'src/totals.mjs': CODE,
    'test/totals.test.mjs': test,
  });
  await project.specl('compile');
  return project;
}

async function gate(project: Awaited<ReturnType<typeof invoices>>, ...args: string[]) {
  const evidence = await project.json<Evidence>('gate', '--strict', ...args);
  const [result] = evidence.results;
  const stale = evidence.problems.filter((problem) => problem.code === 'break-stale');
  return { ok: evidence.ok, status: result?.status, reason: result?.reason ?? '', stale };
}

describe('Breaks in the gate', () => {
  it('a Break the linked test catches passes, and every byte is restored', async () => {
    const project = await invoices();
    expect(await gate(project, '--run')).toMatchObject({ ok: true, status: 'passed' });
    expect(await project.read('src/totals.mjs')).toBe(CODE);
    expect(await project.read('junit.xml')).toContain('rounds at the total"/>');
  });

  it('a test that still passes with the bug planted fails its rule', async () => {
    const weak = TEST.replace('total([0.004, 0.004, 0.004]), 0.01', 'total([1, 2]), 3');
    const result = await gate(await invoices({ test: weak }), '--run');
    expect(result).toMatchObject({ ok: false, status: 'failed' });
    expect(result.reason).toContain('Break 1 (src/totals.mjs) was not caught');
  });

  it('a bug that hangs the tests is stopped, not caught, and the code is restored', async () => {
    process.env['SPECL_BREAK_TIMEOUT_MS'] = '1500';
    try {
      const hang = `Break: src/totals.mjs \`${SUM}\` -> \`(() => { for (;;) {} })()\``;
      const project = await invoices({ breakLine: hang });
      const result = await gate(project, '--run');
      expect(result.status).toBe('failed');
      expect(result.reason).toContain('did not finish');
      expect(await project.read('src/totals.mjs')).toBe(CODE);
    } finally {
      delete process.env['SPECL_BREAK_TIMEOUT_MS'];
    }
  });

  it('a test command that fails fails the gate even when no rule names the failing test', async () => {
    const project = await invoices();
    await project.write({
      'specl.config.json': JSON.stringify({
        junit: ['junit.xml'],
        tests: ['test/**'],
        test: 'node run.mjs {files} && node -e "process.exit(3)"',
      }),
    });
    const evidence = await project.json<Evidence>('gate', '--run');
    expect(evidence.ok).toBe(false);
    expect(evidence.problems.map((problem) => problem.code)).toContain('tests-failed');
  });

  it('a bug that only crashes the tests is not caught', async () => {
    const crash = `Break: src/totals.mjs \`${SUM}\` -> \`lines.nope.length\``;
    const result = await gate(await invoices({ breakLine: crash }), '--run');
    expect(result).toMatchObject({ ok: false, status: 'failed' });
    expect(result.reason).toContain('crashed the tests');
    expect(result.reason).toContain('not an assertion');
  });

  it('a Break whose text is gone fails as break-stale without running', async () => {
    const gone = `Break: src/totals.mjs \`no such code\` -> \`x\``;
    const result = await gate(await invoices({ breakLine: gone }));
    expect(result.ok).toBe(false);
    expect(result.stale[0]?.message).toContain('occurs 0 times in src/totals.mjs');
  });

  it('a Break that plants its bug in a test file is refused', async () => {
    const inTest = 'Break: test/totals.test.mjs `0.01` -> `0`';
    const result = await gate(await invoices({ breakLine: inTest }));
    expect(result.stale[0]?.message).toContain('never in a test or a spec');
  });

  it('a result is reused while its inputs hold, and a changed test needs a run', async () => {
    const project = await invoices();
    expect(await gate(project, '--run')).toMatchObject({ ok: true });
    expect(await gate(project)).toMatchObject({ ok: true, status: 'passed' });
    await project.write({ 'test/totals.test.mjs': `${TEST}// reworded\n` });
    await project.specl('record', '--', 'node', 'run.mjs');
    const changed = await gate(project);
    expect(changed).toMatchObject({ ok: false, status: 'unverified' });
    expect(changed.reason).toContain('was not run on this content. Run: npx specl gate --run');
  });

  it('a rule unchanged since the base keeps its verdict without running', async () => {
    const project = await invoices();
    await project.specl('gate', '--run');
    await project.commitAll();
    await project.write({ '.specl/breaks.json': '{"breaks":[]}' });
    expect(await gate(project)).toMatchObject({ ok: true, status: 'passed' });
    await project.write({ 'test/totals.test.mjs': `${TEST}// reworded\n` });
    await project.specl('record', '--', 'node', 'run.mjs');
    expect(await gate(project)).toMatchObject({ status: 'unverified' });
  });

  it('with --label, only the Breaks of the selected rules are checked and run', async () => {
    const other = [
      '',
      '### also-rounds: Also rounds',
      'The invoice total SHALL be rounded.',
      'Proof: test/totals.test.mjs > rounds at the total',
      'Break: src/totals.mjs `no such code` -> `x`',
      '',
      '## Build order',
      '',
      '1. [x] Totals: round-at-total',
      '2. [x] Again: also-rounds',
    ].join('\n');
    const project = await invoices({ breakLine: `${BREAK}\n${other}` });
    const all = await gate(project, '--run');
    expect(all.stale).toHaveLength(1);
    const one = await gate(project, '--run', '--label', 'step-1');
    expect(one).toMatchObject({ ok: true, status: 'passed', stale: [] });
  });

  it('a Break run reads and restores the reports the --junit globs name', async () => {
    const project = await invoices();
    const config = { junit: ['reports/*.xml'], tests: ['test/**'], test: 'node run.mjs {files}' };
    await project.write({ 'specl.config.json': JSON.stringify(config) });
    const result = await gate(project, '--run', '--junit', 'junit.xml');
    expect(result).toMatchObject({ ok: true, status: 'passed' });
    expect(await project.read('junit.xml')).toContain('rounds at the total"/>');
  });

  it('--breaks all runs a Break whose stored result still holds', async () => {
    const project = await invoices();
    await project.specl('gate', '--run');
    const forged = (await project.read('.specl/breaks.json')).replace('"caught"', '"missed"');
    await project.write({ '.specl/breaks.json': forged });
    expect(await gate(project, '--run')).toMatchObject({ status: 'failed' });
    expect(await gate(project, '--run', '--breaks', 'all')).toMatchObject({ status: 'passed' });
  });
});

describe('the test command of a Break run', () => {
  it('puts each test file in {files} as it is named, a "$" included', () => {
    expect(testCommand('run {files}', ['test/a$&b.test.ts', "test/$'c.test.ts"], 'linux')).toBe(
      "run 'test/a$&b.test.ts' 'test/$'\\''c.test.ts'",
    );
  });
});

describe('crashes in JUnit reports', () => {
  it.each([
    [
      'pytest, a failed assert',
      '<failure message="assert 0 == 1">t.py:3: AssertionError</failure>',
      false,
    ],
    ['pytest, a TypeError', '<failure message="TypeError: boom">t.py:3: TypeError</failure>', true],
    ['an error element', '<error message="failed on setup">fixture</error>', true],
    ['Vitest, an AssertionError type', '<failure type="AssertionError" message="x"/>', false],
    ['Vitest, a TypeError type', '<failure type="TypeError" message="x"/>', true],
    ['Go, a panic', '<failure message="Failed">panic: runtime error</failure>', true],
    [
      'Go, a failed check',
      '<failure message="Failed">calc_test.go:9: got 1, want 2</failure>',
      false,
    ],
    [
      'RSpec, an expectation',
      '<failure type="RSpec::Expectations::ExpectationNotMetError" message="x"/>',
      false,
    ],
    ['PHPUnit, an expectation', '<failure type="PHPUnit\\ExpectationFailedException"/>', false],
    ['xUnit, an assert', '<failure type="Xunit.Sdk.EqualException" message="x"/>', false],
    [
      'Playwright, a failed expect under its FAILURE type',
      '<failure type="FAILURE" message="a.spec.ts:3:5 adds">Error: expect(received).toBe(expected)</failure>',
      false,
    ],
    [
      'node:test, a failed assert under its testCodeFailure type',
      '<failure type="testCodeFailure" message="x">AssertionError [ERR_ASSERTION]: x</failure>',
      false,
    ],
    [
      'node:test, a TypeError under its testCodeFailure type',
      '<failure type="testCodeFailure" message="x">TypeError: x is undefined</failure>',
      true,
    ],
    [
      'Jest, a TypeError without type',
      '<failure>TypeError: x is undefined\n at a.js:1</failure>',
      true,
    ],
  ])('%s', (_, body, crash) => {
    const [test] = parseJUnit(`<testsuite><testcase name="t">${body}</testcase></testsuite>`);
    expect(test?.crash === true).toBe(crash);
  });

  it('a "<!--" that a test printed inside CDATA hides no later test case', () => {
    const xml = [
      '<testsuite>',
      '<testcase name="a"><system-out><![CDATA[<!-- partial html ]]></system-out></testcase>',
      '<testcase name="b"><failure type="AssertionError" message="x"/></testcase>',
      '<!-- written by the runner -->',
      '</testsuite>',
    ].join('');
    expect(parseJUnit(xml).map((test) => [test.name, test.status])).toEqual([
      ['a', 'passed'],
      ['b', 'failed'],
    ]);
  });
});

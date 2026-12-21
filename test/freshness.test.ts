import { readFile, rm, utimes } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Evidence } from '../src/model/evidence.ts';
import { createProject, junitReport, type TempProject } from './helpers/project.ts';

const CONFIG = JSON.stringify({ junit: ['reports/junit.xml'] });

const SPEC = [
  'id: cart',
  'title: Cart',
  'scope: [src/**]',
  'criteria:',
  '  - id: CART-001',
  '    title: Adds',
  '    when: an item is added',
  '    then: the cart holds it',
  '    verify: test',
].join('\n');

/** A test command that writes the JUnit report, as a real runner would. */
const RUNNER = `import { writeFileSync, mkdirSync } from 'node:fs';
mkdirSync('reports', { recursive: true });
writeFileSync('reports/junit.xml', ${JSON.stringify(junitReport({ 'CART-001: adds': 'passed' }))});
process.exit(Number(process.argv[2] ?? 0));
`;

async function setTime(project: TempProject, files: string[], secondsFromNow: number) {
  const at = new Date(Date.now() + secondsFromNow * 1000);
  await Promise.all(files.map((file) => utimes(path.join(project.root, file), at, at)));
}

async function recorded(files: Record<string, string> = {}) {
  const project = await createProject({
    'specl.config.json': CONFIG,
    'specs/cart.specl.yaml': SPEC,
    'src/cart.ts': 'export const add = (n: number) => n + 1;\n',
    'test/cart.test.ts': "it('CART-001: adds', () => expect(add(1)).toBe(2));\n",
    'run-tests.mjs': RUNNER,
    ...files,
  });
  await project.specl('compile');
  await setTime(project, ['src/cart.ts', 'test/cart.test.ts'], -120);
  const run = await project.specl('record', '--', 'node', 'run-tests.mjs');
  expect(run.code).toBe(0);
  return project;
}

async function statuses(project: TempProject) {
  const evidence = await project.json<Evidence>('gate', '--strict');
  return {
    status: evidence.results[0]?.status,
    reason: evidence.results[0]?.reason,
    exitCode: evidence.exitCode,
  };
}

describe('results bound to content', () => {
  it('FRESH-001: a checkout that rewrites the same bytes keeps the verdict', async () => {
    const project = await recorded();
    await setTime(project, ['src/cart.ts', 'test/cart.test.ts'], 30);
    expect(await statuses(project)).toMatchObject({ status: 'passed', exitCode: 0 });
  });

  it('FRESH-002: changed, added or removed inputs are stale even under a newer report', async () => {
    const project = await recorded();
    await project.write({ 'src/cart.ts': 'export const add = (n: number) => n + 2;\n' });
    await setTime(project, ['src/cart.ts'], -60);
    await setTime(project, ['reports/junit.xml'], 0); // a cache restore gives the report a new time
    expect(await statuses(project)).toMatchObject({
      status: 'stale',
      reason: 'src/cart.ts changed after the tests ran. Run the tests again.',
    });

    const added = await recorded();
    await added.write({ 'src/discount.ts': 'export const off = 0;\n' });
    expect((await statuses(added)).reason).toContain('src/discount.ts changed');

    const removed = await recorded({ 'src/old.ts': 'export {};\n' });
    await rm(path.join(removed.root, 'src/old.ts'));
    expect((await statuses(removed)).reason).toContain('src/old.ts changed');
  });

  it('FRESH-002: a report with no record, or another report’s record, is judged by file times', async () => {
    const project = await recorded();
    // The record belongs to the old report, so the hand-written one falls back to file times.
    await project.write({ 'reports/junit.xml': junitReport({ 'CART-001: adds': 'passed' }) + ' ' });
    await setTime(project, ['reports/junit.xml'], -200);
    expect((await statuses(project)).status).toBe('stale');
    await setTime(project, ['reports/junit.xml'], 0);
    expect((await statuses(project)).status).toBe('passed');
  });

  it('FRESH-003: specl record passes the exit code through and records each input', async () => {
    const project = await recorded();
    const record = JSON.parse(
      await readFile(path.join(project.root, 'reports/junit.xml.specl.json'), 'utf8'),
    );
    expect(Object.keys(record.inputs).toSorted()).toEqual(['src/cart.ts', 'test/cart.test.ts']);
    expect(record.exitCode).toBe(0);

    const failing = await project.specl('record', '--', 'node', 'run-tests.mjs', '3');
    expect(failing.code).toBe(3);
  });

  it('FRESH-003: a file that changes while the tests run is left out of the record', async () => {
    const project = await recorded({
      'run-tests.mjs': `${RUNNER.replace('process.exit', "writeFileSync('src/cart.ts', 'changed');\nprocess.exit")}`,
    });
    const record = JSON.parse(
      await readFile(path.join(project.root, 'reports/junit.xml.specl.json'), 'utf8'),
    );
    expect(Object.keys(record.inputs)).toEqual(['test/cart.test.ts']);
    expect((await statuses(project)).status).toBe('stale');
  });
});

describe('recipes bound to content', () => {
  const RECIPE_SPEC = SPEC.replace(
    'verify: test',
    'verify:\n      kind: recipe\n      steps:\n        - run: node -e "console.log(1)"',
  );

  it('FRESH-004: a recipe result follows the content of its scope, not its file times', async () => {
    const project = await createProject({
      'specs/cart.specl.yaml': RECIPE_SPEC,
      'src/cart.ts': 'export const add = 1;\n',
    });
    await project.specl('compile');
    await setTime(project, ['src/cart.ts'], -60);
    expect((await project.json<Evidence>('gate', '--strict', '--run')).exitCode).toBe(0);

    await setTime(project, ['src/cart.ts'], 30);
    expect((await statuses(project)).status).toBe('passed');

    await project.write({ 'src/cart.ts': 'export const add = 2;\n' });
    expect(await statuses(project)).toMatchObject({ status: 'stale' });
    expect((await statuses(project)).reason).toContain('src/cart.ts changed after the recipe ran');
  });
});

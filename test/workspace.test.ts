import { describe, expect, it } from 'vitest';
import type { Evidence } from '../src/model/evidence.ts';
import { createProject, junitReport, packageIn, type TempProject } from './helpers/project.ts';

const CONFIG = JSON.stringify({ junit: ['reports/junit.xml'] });

function spec(specId: string, criterion: string): string {
  return [
    `id: ${specId}`,
    `title: ${specId}`,
    'scope: [src/**]',
    'criteria:',
    `  - id: ${criterion}`,
    '    title: It works',
    '    when: it runs',
    '    then: it works',
    '    verify: test',
  ].join('\n');
}

/** A Python package and a TypeScript package, each with a passing test for its criterion. */
async function monorepo(pyCriterion = 'API-001', tsCriterion = 'WEB-001') {
  const repo = await createProject({
    'specl.workspace.json': JSON.stringify({ projects: ['services/*', 'packages/*'] }),
    'packages/docs-only/README.md': '# not a specl project\n',
  });
  const python = packageIn(repo, 'services/api');
  await python.write({
    'specl.config.json': CONFIG,
    'specs/api.specl.yaml': spec('api', pyCriterion),
    'src/api.py': 'def api(): return 1\n',
    'tests/test_api.py': `def test_${pyCriterion.toLowerCase().replace('-', '_')}_works():\n    assert api() == 1\n`,
    'reports/junit.xml': junitReport({
      [`test_${pyCriterion.toLowerCase().replace('-', '_')}_works`]: 'passed',
    }),
  });
  const web = packageIn(repo, 'packages/web');
  await web.write({
    'specl.config.json': CONFIG,
    'specs/web.specl.yaml': spec('web', tsCriterion),
    'src/web.ts': 'export const web = () => 1;\n',
    'test/web.test.ts': `it('${tsCriterion}: works', () => expect(web()).toBe(1));\n`,
    'reports/junit.xml': junitReport({ [`${tsCriterion}: works`]: 'passed' }),
  });
  return { repo, python, web };
}

const codes = (evidence: { problems: { code: string }[] }) => evidence.problems.map((p) => p.code);

describe('workspace IDs', () => {
  it('WORK-001: the same criterion ID in two projects fails each project on its own', async () => {
    const { repo, python, web } = await monorepo('IDS-001', 'IDS-001');
    expect((await repo.specl('compile')).code).toBe(1);

    for (const pkg of [python, web] as TempProject[]) {
      const evidence = await pkg.json<Evidence>('gate', '--strict');
      expect(evidence.exitCode).toBe(1);
      const duplicate = evidence.problems.find((p) => p.code === 'workspace-duplicate-id');
      expect(duplicate?.message).toMatch(
        /Criterion IDS-001 is also declared in (services\/api|packages\/web)/,
      );
    }
    expect((await web.specl('compile')).code).toBe(1);
  });

  it('WORK-001: the same spec ID in two projects is an error too', async () => {
    const { repo, web } = await monorepo();
    await web.write({ 'specs/web.specl.yaml': spec('api', 'WEB-001') });
    const compiled = await repo.json<{ problems: { message: string }[] }>('compile');
    expect(compiled.exitCode).toBe(1);
    expect(compiled.problems.map((p) => p.message).join('\n')).toContain(
      'Spec api is also declared',
    );
  });

  it('WORK-001: distinct IDs compile and gate cleanly', async () => {
    const { repo, python } = await monorepo();
    expect((await repo.specl('compile')).code).toBe(0);
    const evidence = await python.json<Evidence>('gate', '--strict');
    expect(codes(evidence)).not.toContain('workspace-duplicate-id');
    expect(evidence.exitCode).toBe(0);
  });
});

describe('workspace compile', () => {
  it('WORK-002: compiling at the root compiles each project and writes the root index', async () => {
    const { repo, python, web } = await monorepo();
    const result = await repo.specl('compile');
    expect(result.code).toBe(0);
    expect(result.stderr).toContain(
      'packages/docs-only is listed in the workspace but holds no specl',
    );
    expect(await python.exists('specs/generated/index.json')).toBe(true);
    expect(await web.exists('specs/generated/INDEX.md')).toBe(true);

    const index = await repo.read('specs/workspace/INDEX.md');
    expect(index).toContain('## `services/api`');
    expect(index).toContain('[Project index](../../services/api/specs/generated/INDEX.md)');
    expect(index).toContain('| WEB-001 | It works');
    const json = JSON.parse(await repo.read('specs/workspace/index.json'));
    expect(json.projects.map((p: { dir: string }) => p.dir)).toEqual([
      'packages/web',
      'services/api',
    ]);

    expect((await repo.specl('compile', '--check')).code).toBe(0);
    await web.write({ 'specs/web.specl.yaml': spec('web', 'WEB-002') });
    expect((await repo.specl('compile', '--check')).code).toBe(1);
  });
});

import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import type { DriftFinding } from '../src/model/evidence.ts';
import { createProject } from './helpers/project.ts';

const BREAK = 'Break: src/totals.ts `a + b` -> `a - b`';

interface Rule {
  slug: string;
  statement?: string;
  lines?: string[];
}

const ROUND: Rule = {
  slug: 'round-at-total',
  lines: ['Proof: test/totals.test.ts > rounds once', BREAK, 'Risk: high'],
};
const TAX: Rule = { slug: 'add-tax', lines: ['Proof: test/totals.test.ts > adds tax'] };

function spec(rules: Rule[]) {
  return [
    '---',
    'spec: invoices',
    'code: [src/**]',
    '---',
    '# Invoices',
    '',
    '## Rules',
    '',
    ...rules.flatMap((rule) => [
      `### ${rule.slug}: ${rule.slug}`,
      rule.statement ?? `The invoice SHALL ${rule.slug.replaceAll('-', ' ')}.`,
      ...(rule.lines ?? []),
      '',
    ]),
  ].join('\n');
}

async function invoices() {
  const project = await createProject({
    'specs/invoices.specl.md': spec([ROUND, TAX]),
    'src/totals.ts': 'export const add = (a: number, b: number) => a + b;\n',
    'test/totals.test.ts': "it('rounds once'); it('adds tax');\n",
  });
  await project.commitAll();
  return project;
}

async function weakened(project: Awaited<ReturnType<typeof invoices>>) {
  const report = await project.json<{ drift: DriftFinding[] }>('drift');
  return report.drift.filter((finding) => finding.rule !== 'scope');
}

describe('weakening goes to a person', () => {
  it('a removed Break, a lowered Risk and a removed rule are weakened warnings', async () => {
    const project = await invoices();
    const lighter = { ...ROUND, lines: ['Proof: test/totals.test.ts > rounds once', 'Risk: low'] };
    await project.write({ 'specs/invoices.specl.md': spec([lighter]) });
    const found = await weakened(project);
    expect(found.map((finding) => [finding.rule, finding.severity, finding.criterion])).toEqual([
      ['weakened', 'warn', 'invoices#round-at-total'],
      ['weakened', 'warn', 'invoices#add-tax'],
    ]);
    expect(found[0]?.message).toContain('lost 1 of its Breaks, Risk lowered from high to low');
    expect(found[1]?.message).toContain('was removed');
  });

  it('a reason is shown with the weakening and does not silence it', async () => {
    const project = await invoices();
    const reasoned = {
      ...ROUND,
      lines: [
        ...(ROUND.lines ?? []).filter((line) => line !== BREAK),
        'Reason: the Break was flaky',
      ],
    };
    await project.write({ 'specs/invoices.specl.md': spec([reasoned, TAX]) });
    const [finding] = await weakened(project);
    expect(finding?.message).toContain('lost 1 of its Breaks');
    expect(finding?.message).toContain('Reason given: the Break was flaky');
  });

  it('brief shows the old and new wording of a reworded rule', async () => {
    const project = await invoices();
    const reworded = { ...ROUND, statement: 'The invoice SHALL round each line.' };
    await project.write({ 'specs/invoices.specl.md': spec([reworded, TAX]) });
    const brief = await project.specl('brief');
    expect(brief.stdout).toContain('## Changed rules');
    expect(brief.stdout).toContain('- Before: The invoice SHALL round at total.');
    expect(brief.stdout).toContain('- Now: The invoice SHALL round each line.');
  });

  it('without node_modules, the base is compiled in a private directory removed after', async () => {
    const project = await invoices();
    const scratch = await mkdtemp(path.join(tmpdir(), 'specl-tmp-'));
    const before = process.env['TMPDIR'];
    process.env['TMPDIR'] = scratch;
    onTestFinished(async () => {
      process.env['TMPDIR'] = before;
      await rm(scratch, { recursive: true, force: true });
    });
    await project.write({ 'specs/invoices.specl.md': spec([ROUND]) });
    const found = await weakened(project);
    expect(found.map((finding) => finding.criterion)).toEqual(['invoices#add-tax']);
    expect(await readdir(scratch)).toEqual([]);
  });

  it('init --owner makes the team a code owner of the specs', async () => {
    const project = await createProject({ '.github/CODEOWNERS': '* @all' });
    await project.specl('init', '--owner', '@billing', '--skip-skills');
    await project.specl('init', '--owner', 'billing', '--skip-skills');
    expect(await project.read('.github/CODEOWNERS')).toBe('* @all\n/specs/ @billing\n');
  });
});

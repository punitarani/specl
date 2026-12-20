import { describe, expect, it } from 'vitest';
import type { Brief } from '../src/brief.ts';
import { CART_001, CART_002, cartSpec, createProject, junitReport } from './helpers/project.ts';

const WHY = CART_001.replace(
  'verify: test',
  'verify: test\n    rationale: Shoppers abandon a cart that hides what they added.\n    links: { adr: [ADR-009] }',
);

const ADR = (status: string) =>
  `---\nid: ADR-009\nstatus: ${status}\n---\n# Keep the cart visible\n`;

async function compiled(status: string) {
  const project = await createProject({
    'specs/cart.specl.yaml': cartSpec([WHY]).replace(
      'scope: [src/cart/**]',
      'scope: [src/cart/**]\noutOfScope: [Saved carts across devices, Prices in other currencies]',
    ),
    'src/cart/add.ts': 'export const add = 1;\n',
    'docs/adr/0009-cart.md': ADR(status),
  });
  const result = await project.json<{ problems: { code: string; criterion?: string }[] }>(
    'compile',
  );
  return {
    project,
    problems: result.problems,
    view: await project.read('specs/generated/cart.md'),
  };
}

describe('the readable view', () => {
  it('AGENT-015: the view shows the rationale, what is out of scope and a decision not yet accepted', async () => {
    const { view } = await compiled('proposed');

    expect(view).toContain('**Why:** Shoppers abandon a cart that hides what they added.');
    expect(view).toContain(
      '| Out of scope | Saved carts across devices; Prices in other currencies |',
    );
    expect(view).toContain('ADR: [ADR-009](../../docs/adr/0009-cart.md) (proposed)');
  });

  it('AGENT-015: an active criterion resting only on a proposed decision is a warning', async () => {
    const proposed = await compiled('proposed');
    expect(proposed.problems).toEqual([
      expect.objectContaining({ code: 'decision-not-accepted', criterion: 'CART-001' }),
    ]);

    const accepted = await compiled('accepted');
    expect(accepted.problems).toEqual([]);
    expect(accepted.view).toContain('ADR: [ADR-009](../../docs/adr/0009-cart.md)\n');
  });
});

async function briefProject() {
  const project = await createProject({
    'specl.config.json': JSON.stringify({ junit: ['reports/*.xml'] }),
    'specs/cart.specl.yaml': cartSpec([WHY, CART_002]),
    'docs/adr/0009-cart.md': ADR('proposed'),
    'src/cart/add.ts': 'export const add = (n: number) => n + 1;\n',
    'test/cart.test.ts': [
      "it('CART-001: adds an item', () => expect(add(1)).toBe(2));",
      "it('CART-002: totals never go negative', () => expect(total()).toBe(0));",
    ].join('\n'),
    'reports/junit.xml': junitReport({ 'CART-001: adds an item': 'passed' }),
  });
  await project.specl('compile');
  await project.commitAll();
  await project.write({
    'src/cart/add.ts': 'export const add = (n: number) => n + 2;\n',
    'scripts/ship.sh': 'echo ship\n',
    'README.md': '# shop\n',
    'test/helpers.ts': 'export const cart = () => [];\n',
    'reports/junit.xml': junitReport({ 'CART-001: adds an item': 'passed' }),
  });
  return project;
}

describe('the review brief', () => {
  it('AGENT-014: the brief holds what a reviewer needs for the diff', async () => {
    const project = await briefProject();
    const brief = await project.json<Brief>('brief');
    const cart = brief.criteria.find((criterion) => criterion.id === 'CART-001');

    expect(brief.criteria.map((criterion) => criterion.id)).toEqual(['CART-001', 'CART-002']);
    expect(cart).toMatchObject({
      rationale: 'Shoppers abandon a cart that hides what they added.',
      verdict: { status: 'passed' },
      tests: [{ file: 'test/cart.test.ts', line: 1 }],
      docs: [{ id: 'ADR-009', status: 'proposed', file: 'docs/adr/0009-cart.md' }],
      changedFiles: ['src/cart/add.ts'],
    });
    expect(brief.criteria[1]?.verdict?.status).toBe('linked');
    expect(brief.drift.map((finding) => finding.rule)).toContain('scope');
    expect(brief.ungoverned).toEqual(['scripts/ship.sh']);
    expect(brief.problems.map((problem) => problem.code)).toContain('decision-not-accepted');

    const text = await project.specl('brief');
    expect(text.stdout).toContain('- Why: Shoppers abandon a cart that hides what they added.');
    expect(text.stdout).toContain('- Documents: ADR-009 (proposed) docs/adr/0009-cart.md');
    expect(text.stdout).toContain('- Tests: test/cart.test.ts:1');
    expect(text.stdout).toContain('[decision-not-accepted]');
  });

  it('AGENT-014: the Markdown stays under its size limit and names what it left out', async () => {
    const project = await briefProject();
    const text = await project.specl('brief', '--max-bytes', '1000');

    expect(Buffer.byteLength(text.stdout)).toBeLessThanOrEqual(1000);
    expect(text.stdout).toContain('Left out to stay under 1000 bytes: CART-002');
    expect(text.stdout).toContain('- scripts/ship.sh');
  });

  it('AGENT-014: a criterion with no links of its own shows the documents of its spec', async () => {
    const project = await briefProject();
    const brief = await project.json<Brief>('brief');
    const totals = brief.criteria.find((criterion) => criterion.id === 'CART-002');
    expect(totals?.docs).toEqual([]);

    await project.write({
      'specs/cart.specl.yaml': cartSpec([WHY, CART_002]).replace(
        'scope: [src/cart/**]',
        'scope: [src/cart/**]\nlinks: { adr: [ADR-009] }',
      ),
    });
    await project.specl('compile');
    const linked = await project.json<Brief>('brief');
    expect(linked.criteria.find((criterion) => criterion.id === 'CART-002')?.docs).toEqual([
      { id: 'ADR-009', status: 'proposed', file: 'docs/adr/0009-cart.md' },
    ]);
  });

  it('AGENT-014: the limit holds however many criteria and files are left out', async () => {
    const project = await briefProject();
    const files = Object.fromEntries(
      Array.from({ length: 80 }, (_, index) => [`scripts/tool-${index}.sh`, 'echo\n']),
    );
    await project.write(files);
    const text = await project.specl('brief', '--max-bytes', '1000');

    expect(Buffer.byteLength(text.stdout)).toBeLessThanOrEqual(1000);
    expect(text.stdout).toContain('Run with --json for all.');
  });
});

import { describe, expect, it } from 'vitest';
import type { Spec } from '../src/model/spec.ts';
import type { Evidence } from '../src/model/evidence.ts';
import { createProject } from './helpers/project.ts';

const plan = (rules: string, rest = '') => `---
spec: shop
code: [src/shop/**]
---
# Shop

## Rules

${rules}
${rest}`;

async function compile(spec: string) {
  const project = await createProject({
    'specl.config.json': '{}',
    'specs/shop.specl.md': spec,
    'src/shop/a.ts': 'export const a = 1;\n',
  });
  const result = await project.specl('compile');
  const output = result.stdout + result.stderr;
  const json = result.code === 0 ? await project.read('specs/generated/shop.json') : '{}';
  return { code: result.code, output, spec: JSON.parse(json) as Spec };
}

describe('Markdown edge cases', () => {
  it('a heading inside a fenced block does not end the rules', async () => {
    const { spec } = await compile(
      plan(
        '### shows: Output is shown\nIt SHALL print:\n```md\n## Lines\nProof: not a field\n```\nProof: test/a.test.ts > shows\n\n### later: A later rule\nIt SHALL work.\nProof: test/a.test.ts > later',
      ),
    );
    expect(spec.criteria.map((rule) => rule.id)).toEqual(['shop#shows', 'shop#later']);
    expect(spec.criteria[0]?.verify).toMatchObject({ proof: ['test/a.test.ts > shows'] });
  });

  it('a field line that a formatter put in a table row is an error', async () => {
    const { code, output } = await compile(
      plan('### t: Table\nIt SHALL hold.\n| a |\n| - |\n| 1 |\n| Proof: test/a.test.ts > t |'),
    );
    expect(code).not.toBe(0);
    expect(output).toContain('Proof');
  });

  it('a field line written as a list item or indented is an error, not statement text', async () => {
    const { code, output } = await compile(
      plan(
        '### listed: Listed fields\nIt SHALL hold.\nProof: test/a.test.ts > listed\n- Break: src/shop/a.ts `1` -> `2`\n  Risk: high',
      ),
    );
    expect(code).not.toBe(0);
    expect(output).toContain('"Break:" is indented or a list item');
    expect(output).toContain('"Risk:" is indented or a list item');
  });

  it('a test Proof and a command Proof on one rule is an error', async () => {
    const { code } = await compile(
      plan(
        '### both: Both kinds\nIt SHALL hold.\nProof: test/a.test.ts > both\nProof: `node -e 0`',
      ),
    );
    expect(code).not.toBe(0);
  });

  it('Then: in prose is not taken for Tier:', async () => {
    const { code, spec } = await compile(
      plan('### gwt: Given when then\nGiven: a cart\nThen: it shows\nProof: test/a.test.ts > gwt'),
    );
    expect(code).toBe(0);
    expect(spec.criteria[0]?.text).toContain('Then: it shows');
  });

  it('a rule with no Proof is told to name a test in a Proof, not to put its ID in a test name', async () => {
    const project = await createProject({
      'specl.config.json': '{}',
      'specs/shop.specl.md': plan('### bare: No Proof\nIt SHALL hold.'),
      'src/shop/a.ts': 'export const a = 1;\n',
    });
    const evidence = await project.json<Evidence>('gate');
    expect(evidence.results[0]).toMatchObject({ criterion: 'shop#bare', status: 'unlinked' });
    expect(evidence.results[0]?.reason).toContain('Add "Proof: <file> > <test name>"');
  });

  it('a non-blocking question is not blocking, and build steps match 0.x-like slugs', async () => {
    const { spec } = await compile(
      plan(
        '### cart-002: Totals\nIt SHALL total.\nProof: test/a.test.ts > totals',
        '\n## Build order\n\n1. [ ] Totals: cart-002\n\n## Open questions\n\n- [ ] Non-blocking: pick a colour\n',
      ),
    );
    expect(spec.questions?.[0]).toMatchObject({ blocking: false });
    expect(spec.buildOrder?.[0]?.rules).toEqual([spec.criteria[0]?.id]);
  });

  it('a Rules section written twice keeps the rules of both', async () => {
    const { code, spec } = await compile(
      plan(
        '### first: First\nIt SHALL hold.\nProof: test/a.test.ts > first',
        '\n## Notes\n\nProse.\n\n## Rules\n\n### second: Second\nIt SHALL hold.\nProof: test/a.test.ts > second\n',
      ),
    );
    expect(code).toBe(0);
    expect(spec.criteria.map((rule) => rule.id)).toEqual(['shop#first', 'shop#second']);
  });

  it.each([
    [
      'a rule heading written with ##',
      '## lost: Lost\nIt SHALL hold.',
      'looks like a rule heading',
    ],
    [
      'a rule under another section',
      '## Notes\n\n### lost: Lost\nIt SHALL hold.',
      'is under "## Notes"',
    ],
    ['a field before the first rule', '', 'is outside a rule'],
  ])('%s is an error, not a lost rule', async (_, rest, message) => {
    const rules = '### kept: Kept\nIt SHALL hold.\nProof: test/a.test.ts > kept';
    const spec = rest
      ? plan(rules, `\n${rest}\n`)
      : plan(`Proof: test/a.test.ts > kept\n\n${rules}`);
    const { code, output } = await compile(spec);
    expect(code).not.toBe(0);
    expect(output).toContain(message);
  });

  it('scaffold gives a rule ID a pytest name that Python can parse', async () => {
    const project = await createProject({
      'specl.config.json': '{}',
      'specs/shop.specl.md': plan(
        '### round-at-total: Rounds\nIt SHALL round.\nProof: planned (step 1)\n\n## Build order\n\n1. [ ] Round: round-at-total',
      ),
    });
    const pytest = await project.specl('scaffold', '--framework', 'pytest');
    expect(pytest.stdout).toContain('def test_shop_round_at_total():');
  });

  it('a decision whose title starts with a digit compiles', async () => {
    const { code, spec } = await compile(
      plan(
        '### admin: Admins\nIt SHALL ask for a code.\nProof: test/a.test.ts > admin\nRests on: 2FA for admins',
        '',
      ).replace('## Rules', '## Decisions\n\n- **2FA for admins.** Always.\n\n## Rules'),
    );
    expect(code).toBe(0);
    expect(spec.criteria[0]?.restsOn).toEqual([spec.decisions?.[0]?.id]);
  });
});

describe('import edge cases', () => {
  it('owners and code that need quoting survive import', async () => {
    const project = await createProject({
      'specl.config.json': '{}',
      'specs/cart.specl.yaml': [
        'id: cart',
        'title: Cart',
        'owners: ["@acme/payments"]',
        'scope: ["src/{cart,shop}/**"]',
        'criteria:',
        '  - id: CART-001',
        '    title: Adds',
        '    shall: The cart shall add an item.',
        '    verify: test',
      ].join('\n'),
      'src/cart/a.ts': 'export const a = 1;\n',
    });
    expect((await project.specl('import', 'specl')).code).toBe(0);
    const compiled = await project.specl('compile');
    expect(compiled.code).toBe(0);
    const spec = JSON.parse(await project.read('specs/generated/cart.json')) as Spec;
    expect(spec).toMatchObject({ owners: ['@acme/payments'], scope: ['src/{cart,shop}/**'] });
  });

  it('a spec is kept when the config would not read the Markdown file', async () => {
    const project = await createProject({
      'specl.config.json': JSON.stringify({ specs: ['specs/**/*.specl.yaml'] }),
      'specs/cart.specl.yaml':
        'id: cart\ntitle: Cart\nscope: [src/cart/**]\ncriteria:\n  - id: CART-001\n    title: Adds\n    shall: The cart shall add.\n    verify: test\n',
      'src/cart/a.ts': 'export const a = 1;\n',
    });
    const done = await project.json<{ kept: unknown[] }>('import', 'specl');
    expect(done.kept).toHaveLength(1);
    expect(await project.exists('specs/cart.specl.yaml')).toBe(true);
  });
});

describe('Proofs and ready', () => {
  it('a rule stays unproven while one of its Proofs matches no test', async () => {
    const project = await createProject({
      'specl.config.json': JSON.stringify({ junit: ['junit.xml'] }),
      'specs/shop.specl.md': plan(
        '### two: Two proofs\nIt SHALL add and remove.\nProof: test/a.test.ts > adds\nProof: test/a.test.ts > removes',
      ),
      'src/shop/a.ts': 'export const a = 1;\n',
      'test/a.test.ts': "it('adds'); it('removes');\n",
      'junit.xml':
        '<testsuites><testsuite name="test/a.test.ts"><testcase classname="test/a.test.ts" name="adds"/></testsuite></testsuites>',
    });
    const evidence = await project.json<Evidence>('gate');
    expect(evidence.results[0]).toMatchObject({ state: 'unproven' });
    expect(evidence.results[0]?.reason).toContain('removes');
  });

  it('a failing test fails its rule even while another Proof matches no test', async () => {
    const project = await createProject({
      'specl.config.json': JSON.stringify({ junit: ['junit.xml'] }),
      'specs/shop.specl.md': plan(
        '### two: Two proofs\nIt SHALL add and remove.\nProof: test/a.test.ts > adds\nProof: test/a.test.ts > removes',
      ),
      'src/shop/a.ts': 'export const a = 1;\n',
      'test/a.test.ts': "it('adds'); it('removes');\n",
      'junit.xml':
        '<testsuites><testsuite name="test/a.test.ts"><testcase classname="test/a.test.ts" name="adds"><failure type="AssertionError" message="no"/></testcase></testsuite></testsuites>',
    });
    const evidence = await project.json<Evidence>('gate');
    expect(evidence.ok).toBe(false);
    expect(evidence.results[0]).toMatchObject({ status: 'failed', state: 'unproven' });
  });

  it('ready on one spec does not report the problems of another', async () => {
    const project = await createProject({
      'specl.config.json': '{}',
      'specs/shop.specl.md': plan(
        '### a: A\nIt SHALL hold.\nProof: planned (step 1)',
        '\n## Build order\n\n1. [ ] A: a\n',
      ),
      'specs/broken.specl.md':
        '# Broken\n\n## Rules\n\n### b: B\nIt SHALL hold.\nProofs: test/a.test.ts > b\n',
      'src/shop/a.ts': 'export const a = 1;\n',
    });
    expect((await project.specl('ready', 'specs/shop.specl.md')).code).toBe(0);
    expect((await project.specl('ready', 'specs/broken.specl.md')).code).not.toBe(0);
  });

  it('ready on a file that is not a Markdown spec is an error', async () => {
    const project = await createProject({
      'specl.config.json': '{}',
      'specs/shop.specl.md': plan('### a: A\nIt SHALL hold.\nProof: planned (step 1)'),
      'src/shop/a.ts': 'export const a = 1;\n',
    });
    const result = await project.specl('ready', 'specs/billing.md');
    expect(result.code).not.toBe(0);
    expect(result.stdout + result.stderr).toContain('specs/billing.md');
  });
});

import { describe, expect, it } from 'vitest';
import type { Evidence } from '../src/model/evidence.ts';
import type { Problem } from '../src/model/problem.ts';
import { CART_001, CART_002, cartSpec, createProject } from './helpers/project.ts';

const MODEL = `
  - id: CART-003
    title: Checking out moves to payment
    when: the shopper checks out
    then: the order waits for payment
    verify: { kind: model, machine: checkout, transitions: [{ from: cart, event: CHECKOUT }] }`;

const MACHINE = `machines:
  checkout:
    initial: cart
    states:
      cart: { on: { CHECKOUT: payment } }
      payment: {}
`;

async function weakProof(files: Record<string, string>, config: Record<string, unknown> = {}) {
  const spec = cartSpec([CART_001, CART_002, MODEL]).replace('criteria:', `${MACHINE}criteria:`);
  const project = await createProject({
    'specl.config.json': JSON.stringify(config),
    'specs/cart.specl.yaml': spec,
    'src/cart/add.py': 'def add(n): return n + 1\n',
    ...files,
  });
  await project.specl('compile');
  const evidence = await project.json<Evidence>('gate');
  const found = evidence.problems.filter((problem: Problem) => problem.code === 'weak-proof');
  return { evidence, found };
}

const STRONG = [
  'def test_CART_001_adds():\n    assert add(1) == 2\n',
  '@given(st.integers())\ndef test_CART_002_never_negative(n):\n    assert total(n) >= 0\n',
  'def test_CART_003_checkout():\n    assert machine.send("CHECKOUT") == "payment"\n',
].join('\n');

describe('weak proof', () => {
  it('PROOF-003: tests that prove what their criteria say give no warning', async () => {
    const { found } = await weakProof({ 'tests/test_cart.py': STRONG });
    expect(found).toEqual([]);
  });

  it('PROOF-003: an assertion that cannot fail, an example for a property, a model test with no event', async () => {
    const weak = STRONG.replace('assert add(1) == 2', 'assert True')
      .replace('@given(st.integers())\n', '')
      .replace('machine.send("CHECKOUT")', 'machine.state');
    const { found, evidence } = await weakProof({ 'tests/test_cart.py': weak });

    expect(found.map((problem) => [problem.criterion, problem.message])).toEqual([
      ['CART-001', 'The test that names CART-001 has no assertion that can fail.'],
      [
        'CART-002',
        'The tests that name CART-002 have no property-based test marker, such as @given or fc.assert.',
      ],
      ['CART-003', 'The tests that name CART-003 have no event of machine "checkout" (CHECKOUT).'],
    ]);
    expect(found[0]).toMatchObject({ severity: 'warning', file: 'tests/test_cart.py', line: 1 });
    expect(evidence.exitCode).toBe(0);
  });

  it('PROOF-003: as an error, a test that asserts nothing fails the gate', async () => {
    const { evidence } = await weakProof(
      { 'tests/test_cart.py': STRONG.replace('assert add(1) == 2', 'assert True') },
      { weakProof: 'error' },
    );
    expect(evidence.exitCode).toBe(1);
  });

  it('PROOF-003: a file in a language with no markers is never reported', async () => {
    const { found, evidence } = await weakProof({
      'tests/cart_spec.rb':
        'it "CART-001 adds" do\nend\nit "CART-002 sums" do\nend\nit "CART-003" do\nend\n',
    });
    expect(found).toEqual([]);
    expect(evidence.results.every((result) => result.links.length === 1)).toBe(true);
  });
});

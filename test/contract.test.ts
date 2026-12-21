import { execFile } from 'node:child_process';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { defineMachine, defineSpec } from '../src/api.ts';
import { fingerprintOf } from '../src/compile/fingerprint.ts';
import { shortestPaths, transitionPaths, transitionsOf } from '../src/model/machine.ts';
import { specSchema, type Criterion } from '../src/model/spec.ts';
import { CART_001, CART_002, cartSpec, createProject } from './helpers/project.ts';

const run = promisify(execFile);
const REPOSITORY = path.join(import.meta.dirname, '..');

const TS_SPEC = `
import { defineMachine, defineSpec } from 'specl';

const order = defineMachine({
  initial: 'cart',
  states: {
    cart: { on: { CHECKOUT: 'payment' } },
    payment: { on: { PAY_OK: 'paid', PAY_FAILED: 'cart' } },
    paid: { type: 'final' },
  },
});

export default defineSpec({
  id: 'order',
  title: 'Order',
  scope: ['src/order/**'],
  machines: { order },
  criteria: [
    {
      id: 'ORD-001',
      title: 'A successful payment completes the order',
      given: 'a cart with one item',
      when: 'the payment succeeds',
      then: ['the order is marked paid', 'a receipt is sent'],
      verify: { kind: 'model', machine: 'order', transitions: [{ from: 'payment', event: 'PAY_OK' }] },
    },
  ],
});
`;

const YAML_SPEC = `
id: order
title: Order
scope: [src/order/**]
machines:
  order:
    initial: cart
    states:
      cart: { on: { CHECKOUT: payment } }
      payment: { on: { PAY_OK: paid, PAY_FAILED: cart } }
      paid: { type: final }
criteria:
  - id: ORD-001
    title: A successful payment completes the order
    given: a cart with one item
    when: the payment succeeds
    then: [the order is marked paid, a receipt is sent]
    verify:
      kind: model
      machine: order
      transitions: [{ from: payment, event: PAY_OK }]
`;

/** Compiles one spec file in a fresh project and returns the contract JSON without its source path. */
async function compiledOrder(file: string, text: string): Promise<unknown> {
  const project = await createProject({ [file]: text });
  const result = await project.specl('compile');
  expect(result.code, result.stdout + result.stderr).toBe(0);
  const { source: _source, ...contract } = JSON.parse(
    await project.read('specs/generated/order.json'),
  );
  return contract;
}

async function compileProblems(files: Record<string, string>): Promise<string> {
  const project = await createProject(files);
  const result = await project.specl('compile');
  expect(result.code).toBe(1);
  return result.stdout;
}

describe('compiling specs', () => {
  it('SPEC-001: TypeScript, YAML and JSON sources compile to the same contract', async () => {
    const fromTypeScript = await compiledOrder('specs/order.specl.ts', TS_SPEC);
    const fromYaml = await compiledOrder('specs/order.specl.yaml', YAML_SPEC);
    const asJson = JSON.stringify({ $schema: '../schema.json', ...(fromYaml as object) });
    const fromJson = await compiledOrder('specs/order.specl.json', asJson);

    expect(fromYaml).toEqual(fromTypeScript);
    expect(fromJson).toEqual(fromTypeScript);
    expect(fromTypeScript).toMatchObject({
      specVersion: 1,
      criteria: [{ id: 'ORD-001', status: 'active', given: ['a cart with one item'] }],
    });
  });

  it('SPEC-002: an invalid spec is reported with the path of the wrong field', async () => {
    const broken = cartSpec([
      CART_001.replace('verify: test', 'verify: { kind: recipe, steps: [] }'),
      CART_002.replace('CART-002', 'cart.2'),
    ]);
    const output = await compileProblems({ 'specs/cart.specl.yaml': broken });

    expect(output).toContain('specs/cart.specl.yaml');
    expect(output).toContain('criteria[0].verify.steps');
    expect(output).toContain('criteria[1].id');
    expect(output).toContain('such as CART-001');
  });

  it('SPEC-003: a criterion with no statement, or with two, is rejected', async () => {
    const none = CART_001.replace(/\n {4}when:.*\n {4}then:.*/, '');
    const two = CART_001.replace('verify: test', 'text: The cart shows it.\n    verify: test');
    const thenOnly = CART_001.replace(/\n {4}when:.*/, '');

    for (const criterion of [none, two]) {
      const output = await compileProblems({ 'specs/cart.specl.yaml': cartSpec([criterion]) });
      expect(output).toContain('A criterion needs one statement');
    }
    const output = await compileProblems({ 'specs/cart.specl.yaml': cartSpec([thenOnly]) });
    expect(output).toContain('also needs "when"');
  });

  it('SPEC-004: a criterion ID or spec ID used twice fails the compile', async () => {
    const output = await compileProblems({
      'specs/cart.specl.yaml': cartSpec([CART_001, CART_002]),
      'specs/basket.specl.yaml': cartSpec([CART_001]).replace('id: cart', 'id: basket'),
      'specs/copy.specl.yaml': cartSpec([CART_002.replace('CART-002', 'CART-003')]),
    });

    expect(output).toContain('duplicate-criterion');
    expect(output).toContain('CART-001');
    expect(output).toContain('duplicate-spec');
    expect(output).toContain('"cart"');
  });

  it('SPEC-017: a criterion ID in lowercase or with underscores compiles to the canonical form', async () => {
    const project = await createProject({
      'specs/user_auth.specl.yaml': cartSpec([
        CART_001.replace('CART-001', 'cart_001'),
        CART_002.replace('CART-002', 'cart-002'),
      ]).replace('id: cart', 'id: user_auth'),
    });
    const result = await project.specl('compile');
    const compiled = JSON.parse(await project.read('specs/generated/user_auth.json')) as {
      id: string;
      criteria: { id: string }[];
    };

    expect(result.code).toBe(0);
    expect(compiled.id).toBe('user_auth');
    expect(compiled.criteria.map((criterion) => criterion.id)).toEqual(['CART-001', 'CART-002']);
  });

  it('SPEC-017: two spellings of one criterion ID are a duplicate', async () => {
    const output = await compileProblems({
      'specs/cart.specl.yaml': cartSpec([CART_001, CART_002.replace('CART-002', 'Cart_001')]),
    });

    expect(output).toContain('duplicate-criterion');
    expect(output).toContain('CART-001');
  });

  it('SPEC-005: a model criterion that names a missing transition is rejected', async () => {
    const wrongEvent = YAML_SPEC.replace('event: PAY_OK }]', 'event: REFUND }]');
    const wrongMachine = YAML_SPEC.replace('machine: order', 'machine: shipping');

    expect(await compileProblems({ 'specs/order.specl.yaml': wrongEvent })).toMatch(
      /ORD-001.*REFUND.*verify-invalid/,
    );
    expect(await compileProblems({ 'specs/order.specl.yaml': wrongMachine })).toMatch(
      /ORD-001.*shipping.*verify-invalid/,
    );
  });

  it('SPEC-005: in TypeScript a missing transition is a type error', () => {
    const order = defineMachine({
      initial: 'cart',
      states: { cart: { on: { CHECKOUT: 'paid' } }, paid: { type: 'final' } },
    });
    const spec = defineSpec({
      id: 'order',
      title: 'Order',
      machines: { order },
      criteria: [
        {
          id: 'ORD-001',
          title: 'Checking out pays',
          text: 'Checking out pays.',
          verify: {
            kind: 'model',
            machine: 'order',
            // @ts-expect-error REFUND is not an event of the order machine.
            transitions: [{ from: 'cart', event: 'REFUND' }],
          },
        },
      ],
    });
    // @ts-expect-error A state can only target a state the machine declares.
    defineMachine({ initial: 'cart', states: { cart: { on: { CHECKOUT: 'nowhere' } } } });

    expect(spec.id).toBe('order');
  });

  it('SPEC-006: a spec file that imports a module outside the allowlist is not run', async () => {
    const project = await createProject({
      'specs/cart.specl.ts': `import { writeFileSync } from 'node:fs';
import { defineSpec } from 'specl';
writeFileSync('pwned.txt', 'ran');
export default defineSpec({ id: 'cart', title: 'Cart', criteria: [] });
`,
    });
    const result = await project.specl('compile');

    expect(result.code).toBe(1);
    expect(result.stdout).toContain('import-not-allowed');
    expect(result.stdout).toContain('node:fs');
    expect(await project.exists('pwned.txt')).toBe(false);
  });

  it('SPEC-007: links resolve to documents, and a broken link fails the compile', async () => {
    const linked = `${cartSpec()}\nlinks:\n  prd: [PRD-007]\n  adr: [docs/adr/0001.md]\n  other: ['https://example.com/issue/1']\n`;
    const files = {
      'specs/cart.specl.yaml': linked,
      'docs/prd/cart.md': '---\nid: PRD-007\ntitle: Cart\n---\n# Cart\n',
      'docs/adr/0001.md': '# Decision\n',
    };
    const project = await createProject(files);
    expect((await project.specl('compile')).code).toBe(0);
    expect(await project.read('specs/generated/cart.md')).toContain(
      '[PRD-007](../../docs/prd/cart.md)',
    );

    const output = await compileProblems({
      ...files,
      'specs/cart.specl.yaml': linked.replace('PRD-007', 'PRD-404'),
    });
    expect(output).toContain('link-unresolved');
    expect(output).toContain('PRD-404');
  });

  it('SPEC-008: compile --check fails when generated files are stale, missing or left over', async () => {
    const project = await createProject({ 'specs/cart.specl.yaml': cartSpec() });
    // A project that keeps no generated directory has nothing that can be stale.
    expect((await project.specl('compile', '--check')).code).toBe(0);
    await project.specl('compile');
    expect((await project.specl('compile', '--check')).code).toBe(0);
    await rm(path.join(project.root, 'specs/generated/cart.md'));
    const missing = await project.specl('compile', '--check');
    expect(missing.code).toBe(1);
    expect(missing.stdout).toContain('missing specs/generated/cart.md');

    await project.write({ 'specs/cart.specl.yaml': cartSpec([CART_001, CART_002]) });
    const changed = await project.specl('compile', '--check');
    expect(changed.code).toBe(1);
    expect(changed.stdout).toContain('changed specs/generated/cart.json');

    await project.specl('compile');
    await project.write({ 'specs/generated/old.md': 'left over' });
    const extra = await project.specl('compile', '--check');
    expect(extra.code).toBe(1);
    expect(extra.stdout).toContain('extra specs/generated/old.md');
    await project.specl('compile');
    expect(await project.exists('specs/generated/old.md')).toBe(false);
  });

  it('SPEC-009: a model from a schema library is compiled to JSON Schema', async () => {
    const project = await createProject({
      'src/cart/item.ts': `import { z } from 'zod';
export const Item = z.object({ sku: z.string(), quantity: z.number().int().min(1) });
`,
      'specs/cart.specl.ts': `import { defineSpec } from 'specl';
import { Item } from '../src/cart/item.ts';
export default defineSpec({
  id: 'cart',
  title: 'Cart',
  scope: ['src/cart/**'],
  models: { Item, Coupon: { type: 'object', properties: { code: { type: 'string' } } } },
  criteria: [{ id: 'CART-001', title: 'Adds an item', text: 'Adding works.', verify: 'test' }],
});
`,
    });
    await project.linkDependencies();
    const result = await project.specl('compile');
    expect(result.code, result.stdout).toBe(0);

    const { models } = JSON.parse(await project.read('specs/generated/cart.json'));
    expect(models.Item).toMatchObject({
      type: 'object',
      properties: { sku: { type: 'string' }, quantity: { type: 'integer', minimum: 1 } },
      required: ['sku', 'quantity'],
    });
    expect(models.Coupon.properties.code).toEqual({ type: 'string' });
  });

  it('SPEC-010: the readable spec shows each machine as a diagram generated from it', async () => {
    const project = await createProject({ 'specs/order.specl.yaml': YAML_SPEC });
    await project.specl('compile');
    const readable = await project.read('specs/generated/order.md');

    expect(readable).toContain('```mermaid\nstateDiagram-v2');
    expect(readable).toContain('[*] --> cart');
    expect(readable).toContain('payment --> paid: PAY_OK');
    expect(readable).toContain('paid --> [*]');
    expect(readable).toContain('Criteria cover 1 of 3 transitions.');
    expect(readable).toContain('- **Given** a cart with one item');
    expect(readable).toContain('- **And** a receipt is sent');
  });

  it('SPEC-011: compiling the same sources twice writes identical files', async () => {
    const files = {
      'specs/order.specl.yaml': YAML_SPEC,
      'specs/cart.specl.yaml': cartSpec([CART_001, CART_002]),
    };
    const first = await createProject(files);
    const second = await createProject(files);
    await first.specl('compile');
    await second.specl('compile');

    for (const file of ['index.json', 'INDEX.md', 'order.json', 'order.md', 'cart.md']) {
      expect(await first.read(`specs/generated/${file}`)).toBe(
        await second.read(`specs/generated/${file}`),
      );
    }
    const again = await first.specl('compile');
    expect(again.stdout).toContain('0 files changed');
  });

  it('SPEC-015: a project without specs fails compile and the gate', async () => {
    const project = await createProject({ 'specl.config.json': '{"specs": ["features/*.yaml"]}' });
    const compiled = await project.specl('compile');
    const gate = await project.specl('gate');

    expect(compiled.code).toBe(1);
    expect(compiled.stdout).toContain(`No spec files match features/*.yaml in ${project.root}`);
    expect(gate.code).toBe(2);
    expect(gate.stderr).toContain('No spec files match features/*.yaml');
    expect(await project.exists('specs/generated/index.json')).toBe(false);
    expect(await project.exists('.specl/evidence.json')).toBe(false);
  });

  it('SPEC-014: the published JSON Schemas match the models they are generated from', async () => {
    const script = path.join(REPOSITORY, 'scripts', 'generate-schema.ts');
    const { stdout } = await run(process.execPath, [script, '--check'], { cwd: REPOSITORY });
    expect(stdout).toContain('Schemas are current.');
  });
});

const statement = fc.record({
  title: fc.string({ minLength: 1 }),
  when: fc.string({ minLength: 1 }),
  then: fc.array(fc.string({ minLength: 1 }), { minLength: 1, maxLength: 3 }),
  notes: fc.string(),
});

function criterionFrom(fields: { title: string; when: string; then: string[]; notes: string }) {
  const spec = specSchema.parse({
    id: 'cart',
    title: 'Cart',
    criteria: [{ id: 'CART-001', verify: 'test', ...fields }],
  });
  return spec.criteria[0] as Criterion;
}

describe('fingerprints', () => {
  it('SPEC-012: a fingerprint depends on the statement and the proof, and on nothing else', () => {
    fc.assert(
      fc.property(statement, fc.string({ minLength: 1 }), fc.string(), (fields, title, notes) => {
        const original = criterionFrom(fields);
        const retitled = { ...original, title, notes, status: 'draft' as const, scope: ['src/**'] };
        const reordered = Object.fromEntries(Object.entries(original).toReversed()) as Criterion;

        expect(fingerprintOf(retitled)).toBe(fingerprintOf(original));
        expect(fingerprintOf(reordered)).toBe(fingerprintOf(original));
      }),
    );
  });

  it('SPEC-012: changing what a criterion demands changes its fingerprint', () => {
    fc.assert(
      fc.property(statement, fc.string({ minLength: 1 }), (fields, extra) => {
        const original = criterionFrom(fields);
        const stricter = { ...original, then: [...(original.then ?? []), extra] };
        const otherProof = { ...original, verify: { kind: 'property' as const } };

        expect(fingerprintOf(stricter)).not.toBe(fingerprintOf(original));
        expect(fingerprintOf(otherProof)).not.toBe(fingerprintOf(original));
      }),
    );
  });
});

const machines = fc
  .uniqueArray(fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f'), { minLength: 1 })
  .chain((names) =>
    fc.record({
      initial: fc.constantFrom(...names),
      states: fc.record(
        Object.fromEntries(
          names.map((name) => [
            name,
            fc.record({
              on: fc.dictionary(fc.constantFrom('GO', 'BACK', 'STOP'), fc.constantFrom(...names)),
            }),
          ]),
        ),
      ),
    }),
  );

describe('machine paths', () => {
  it('SPEC-013: every reachable state and transition gets a path that really leads there', () => {
    fc.assert(
      fc.property(machines, (machine) => {
        const walk = (events: string[]): string =>
          events.reduce(
            (state, event) => machine.states[state]?.on[event] ?? 'lost',
            machine.initial,
          );
        const states = shortestPaths(machine);
        const reachable = new Set(states.map((route) => route.target));

        for (const route of states) {
          expect(walk(route.steps.map((step) => step.event))).toBe(route.target);
        }
        const expected = transitionsOf(machine).filter(({ from }) => reachable.has(from));
        expect(transitionPaths(machine)).toHaveLength(expected.length);
        for (const route of transitionPaths(machine)) {
          expect(walk(route.steps.map((step) => step.event))).toBe(route.target);
        }
      }),
    );
  });

  it('SPEC-013: specl paths lists the paths of a machine', async () => {
    const project = await createProject({ 'specs/order.specl.yaml': YAML_SPEC });
    const result = await project.specl('paths', 'order');

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('cart --CHECKOUT--> payment --PAY_OK--> paid');
    expect(result.stdout).toContain('cart --CHECKOUT--> payment --PAY_FAILED--> cart');
  });
});

import { describe, expect, it } from 'vitest';
import { CART_001, cartSpec, createProject } from './helpers/project.ts';

const MODEL = `
  - id: CART-003
    title: Checking out moves to payment
    when: the shopper checks out
    then: the order waits for payment
    verify: { kind: model, machine: checkout, transitions: [{ from: cart, event: CHECKOUT }] }`;

const MACHINES = `machines:
  checkout:
    initial: cart
    states:
      cart: { on: { CHECKOUT: payment } }
      payment: { on: { PAY: paid, CANCEL: cart } }
      paid: { type: final }
  refund:
    initial: asked
    states:
      asked: { on: { APPROVE: refunded } }
      refunded: { type: final }
`;

type Node = Record<string, unknown>;

/** Every object in the schema that has `key` among its properties. */
function withProperty(node: unknown, key: string): Node[] {
  if (Array.isArray(node)) {
    return node.flatMap((item) => withProperty(item, key));
  }
  if (node === null || typeof node !== 'object') {
    return [];
  }
  const own = (node as Node).properties as Node | undefined;
  const here = own && key in own ? [own] : [];
  return [...here, ...Object.values(node).flatMap((value) => withProperty(value, key))];
}

describe('per-spec schemas', () => {
  it('SPEC-021: a spec with machines gets a schema limited to its own names', async () => {
    const spec = cartSpec([CART_001, MODEL]).replace('criteria:', `${MACHINES}criteria:`);
    const p = await createProject({
      'specs/cart.specl.yaml': `# yaml-language-server: $schema=generated/schema/cart.schema.json\n${spec}`,
      'specs/order.specl.yaml': cartSpec([CART_001.replace('CART-001', 'ORD-001')]).replace(
        'id: cart',
        'id: order',
      ),
    });
    expect((await p.specl('compile')).code).toBe(0);
    expect(await p.exists('specs/generated/schema/order.schema.json')).toBe(false);
    const schema = JSON.parse(await p.read('specs/generated/schema/cart.schema.json')) as Node;
    expect(schema.title).toBe('specl spec cart');

    const verify = withProperty(schema, 'transitions')[0] ?? {};
    expect((verify.machine as Node).enum).toEqual(['checkout', 'refund']);
    const transition = ((verify.transitions as Node).items as Node).properties as Node;
    expect((transition.from as Node).enum).toEqual([
      'asked',
      'cart',
      'paid',
      'payment',
      'refunded',
    ]);
    expect((transition.event as Node).enum).toEqual(['APPROVE', 'CANCEL', 'CHECKOUT', 'PAY']);

    const machines = ((schema.properties as Node).machines as Node).properties as Node;
    const checkout = (machines.checkout as Node).properties as Node;
    expect((checkout.initial as Node).enum).toEqual(['cart', 'paid', 'payment']);
    const on = (
      (((checkout.states as Node).additionalProperties as Node).properties as Node).on as Node
    ).additionalProperties as Node;
    expect(on.enum).toEqual(['cart', 'paid', 'payment']);
    const refund = (machines.refund as Node).properties as Node;
    expect((refund.initial as Node).enum).toEqual(['asked', 'refunded']);

    await p.write({ 'specs/generated/schema/old.schema.json': '{}' });
    expect((await p.specl('compile', '--check')).code).toBe(1);
  });

  it('SPEC-021: the starter YAML spec points at the schema compile writes for it', async () => {
    const p = await createProject();
    expect((await p.specl('init')).code).toBe(0);
    const first = (await p.read('specs/example.specl.yaml')).split('\n')[0] ?? '';
    const target = /\$schema=(\S+)/.exec(first)?.[1] ?? '';
    expect(target).toBe('generated/schema/example.schema.json');
    await p.specl('compile');
    expect(await p.exists(`specs/${target}`)).toBe(true);
  });
});

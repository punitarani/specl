import { describe, expect, it } from 'vitest';
import { CART_001, cartSpec, createProject } from './helpers/project.ts';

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

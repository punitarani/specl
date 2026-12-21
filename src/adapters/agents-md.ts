import type { Config } from '../model/config.ts';

const START = '<!-- specl:start -->';
const END = '<!-- specl:end -->';

/** The instructions specl keeps in AGENTS.md, so that every coding agent finds the same rules. */
export function agentsBlock(config: Config): string {
  return `${START}

## Specs and verification (specl)

This repository states what it must do as specs whose rules have stable IDs, and proves each one.

- Before editing code, run \`${config.command} context <files>\` to see the rules that govern it.
- A test proves a rule when the rule's \`Proof:\` line names it, such as \`Proof: test/cart.test.ts > adds an item\`, or when the test name carries the rule's ID.
- Run \`${config.command} gate --run\` before you finish, and fix the code or the tests until it passes.
- Never edit \`${config.outDir}/\` or \`${config.attestationsDir}/\`, and never weaken or delete a rule, Proof or Break to make a check pass. If a rule is wrong, say so and propose the spec change on its own.
- New behavior starts in a spec: add a rule with \`Proof: planned (step <n>)\` to a \`specs/*.specl.md\` plan, run \`${config.command} ready\`, then implement it.

The \`specl-*\` skills hold the full workflows for setup, writing specs, implementing and verifying.

${END}`;
}

/** Inserts the block into a Markdown file, or replaces the block that is already there. */
export function upsertBlock(existing: string | undefined, block: string): string {
  if (!existing?.trim()) {
    return `${block}\n`;
  }
  const start = existing.indexOf(START);
  const end = existing.indexOf(END);
  if (start !== -1 && end > start) {
    return `${existing.slice(0, start)}${block}${existing.slice(end + END.length)}`;
  }
  return `${existing.trimEnd()}\n\n${block}\n`;
}

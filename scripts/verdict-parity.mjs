// Judges specl's own specs under Node and under Bun, on the same test report, and fails when any
// criterion's status differs. RUNTIME-001 runs it from a recipe in the `bun` tier.
import { execFileSync } from 'node:child_process';

/** Each criterion's status from `specl status --strict --json` under one runtime. */
function verdicts(runtime) {
  const output = execFileSync(runtime, ['dist/cli.mjs', 'status', '--strict', '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const { results } = JSON.parse(output);
  return new Map(results.map((result) => [result.criterion, result.status]));
}

const node = verdicts('node');
const bun = verdicts('bun');
const ids = new Set([...node.keys(), ...bun.keys()]);
const differ = [...ids].filter((id) => node.get(id) !== bun.get(id));
for (const id of differ) {
  console.log(`${id}: node ${node.get(id) ?? 'missing'}, bun ${bun.get(id) ?? 'missing'}`);
}
if (differ.length > 0) {
  process.exitCode = 1;
} else {
  console.log(`${ids.size} criteria: same verdicts under node and bun`);
}

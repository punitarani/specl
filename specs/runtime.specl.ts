import { defineSpec } from 'specl';

export default defineSpec({
  id: 'runtime',
  title: 'Runtimes',
  summary:
    'The same verdicts under Node and Bun, and a standalone executable for other repositories.',
  intent: './runtime.md',
  links: { adr: ['ADR-024'] },
  scope: ['src/module-loader.ts', 'scripts/verdict-parity.mjs'],
  criteria: [
    {
      id: 'RUNTIME-001',
      title: 'Bun gives the same verdicts as Node',
      when: "specl's own specs are judged under Bun and under Node, on the same test report",
      then: 'every criterion has the same status under both',
      verify: {
        kind: 'recipe',
        tier: 'bun',
        steps: [
          {
            name: 'compare the verdicts',
            run: 'node scripts/verdict-parity.mjs',
            expect: { stdoutIncludes: 'same verdicts under node and bun' },
          },
        ],
      },
    },
    {
      id: 'RUNTIME-002',
      title: 'The standalone executable gates a YAML project',
      changeReason:
        'init now writes a Markdown starter, so the YAML starter project is kept as a fixture.',
      when: 'specl is built with bun build --compile and run in a project with YAML specs and a JSON config',
      then: ['it prints its version', 'it compiles the specs and the gate passes'],
      verify: {
        kind: 'recipe',
        tier: 'bun',
        steps: [
          {
            name: 'build the executable',
            run: 'bun build --compile dist/cli.mjs --outfile .specl/specl-standalone',
            timeoutMs: 300_000,
          },
          {
            name: 'print the version',
            run: '.specl/specl-standalone --version',
            expect: { stdoutMatches: '^\\d+\\.\\d+\\.\\d+' },
          },
          {
            name: 'gate the starter YAML project',
            run: 'bin="$PWD/.specl/specl-standalone" && dir=$(mktemp -d) && cp -R test/fixtures/yaml-starter/. "$dir/" && cd "$dir" && "$bin" compile && "$bin" gate',
            expect: { stdoutIncludes: 'Gate passed.' },
          },
        ],
      },
    },
  ],
});

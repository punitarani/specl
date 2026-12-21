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
      title: 'The standalone executable reads YAML and refuses TypeScript plainly',
      when: 'specl is built with bun build --compile and run in a project',
      then: [
        'it prints its version',
        'a TypeScript config or spec is refused with a message that names Node or Bun',
      ],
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
            name: "refuse specl's own TypeScript config",
            run: '.specl/specl-standalone status 2>&1; true',
            expect: { stdoutIncludes: 'run it with Node or Bun' },
          },
        ],
      },
    },
  ],
});

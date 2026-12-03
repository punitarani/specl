import { z } from 'zod';

const severity = z.enum(['off', 'warn', 'error']);

const DEFAULT_TESTS = [
  '**/*.{test,spec}.{ts,tsx,mts,cts,js,jsx,mjs,cjs}',
  '**/{test,tests,__tests__,e2e}/**',
  '**/*_test.{go,py,rb}',
  '**/test_*.py',
  '**/*{Test,Tests,IT}.{java,kt,cs}',
  '**/*.{feature,hurl,bats}',
];

/** Dependencies, virtual environments, build output and caches, in the languages specl meets most. */
const DEFAULT_IGNORE = [
  '**/node_modules/**',
  '**/.venv/**',
  '**/venv/**',
  '**/site-packages/**',
  '**/__pycache__/**',
  '**/.tox/**',
  '**/vendor/**',
  '**/target/**',
  '**/dist/**',
  '**/build/**',
  '**/coverage/**',
  '**/.git/**',
  '**/fixtures/**',
];

const driftSchema = z.strictObject({
  base: z
    .string()
    .optional()
    .describe('Git ref to compare against. Defaults to the main branch of the remote.'),
  scope: severity
    .default('warn')
    .describe('Code changed inside a criterion scope while its criterion and tests did not.'),
  criterion: severity
    .default('warn')
    .describe('A criterion changed while none of its linked tests did.'),
  specWithCode: severity
    .default('warn')
    .describe(
      'An active criterion was changed, removed or made inactive in the same diff as code it governs.',
    ),
});

export const configSchema = z.strictObject({
  specs: z
    .array(z.string())
    .default(['specs/**/*.specl.{ts,mts,js,mjs,json,yaml,yml}'])
    .describe('Globs of spec source files.'),
  tests: z
    .array(z.string())
    .default(DEFAULT_TESTS)
    .describe('Globs of files scanned for criterion IDs.'),
  ignore: z.array(z.string()).default(DEFAULT_IGNORE).describe('Globs never read by specl.'),
  docs: z
    .array(z.string())
    .default(['docs/**/*.md'])
    .describe('Globs of Markdown whose front matter `id` can be linked from a spec.'),
  outDir: z
    .string()
    .default('specs/generated')
    .describe('Where the compiled contract is written. Commit this directory.'),
  evidenceDir: z
    .string()
    .default('.specl')
    .describe('Where evidence for the current commit is written. Do not commit it.'),
  attestationsDir: z
    .string()
    .default('specs/attestations')
    .describe('Where manual attestations are kept. Commit this directory.'),
  junit: z
    .array(z.string())
    .default([])
    .describe('Globs of JUnit XML reports that carry test results.'),
  allowImports: z
    .array(z.string())
    .default(['zod', 'valibot', 'arktype', 'typebox', '@sinclair/typebox', 'xstate'])
    .describe('Packages a spec file may import, besides specl and relative files.'),
  checkFreshness: z
    .boolean()
    .default(true)
    .describe(
      'Report a passing test or recipe result as stale when code in the criterion scope, or a test that names it, changed after the result was recorded.',
    ),
  guardSpecs: z
    .boolean()
    .default(false)
    .describe('Whether the agent hook also blocks edits to spec source files.'),
  drift: driftSchema.prefault({}),
});

export type Config = z.output<typeof configSchema>;
export type ConfigInput = z.input<typeof configSchema>;
export type DriftSeverity = z.output<typeof severity>;

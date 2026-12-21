import { z } from 'zod';
import { SPEC_ID } from './ids.ts';
import { CASE_NAME, LABEL } from './spec.ts';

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
  amended: severity
    .default('error')
    .describe(
      'An active criterion of the base was removed, made inactive, reworded or rescoped without a new changeReason.',
    ),
  retitled: severity
    .default('warn')
    .describe('The title of an active criterion changed. Evidence stays valid.'),
  weakened: severity
    .default('warn')
    .describe(
      'A rule of a Markdown spec was removed, lost a Break, Proof or example row, had its Risk lowered, or was made planned again. No changeReason silences it.',
    ),
});

const changeReason = z
  .string()
  .min(1)
  .optional()
  .describe('Why a case was last removed from this set. Removing one needs a new reason.');

const caseList = z.array(z.string().regex(CASE_NAME)).min(1);

/** A case set: a list, a list with the reason it last shrank, or a list read from a file. */
const caseSetSchema = z.union([
  caseList,
  z.strictObject({ cases: caseList, changeReason }),
  z.strictObject({
    file: z.string().min(1).describe('A JSON, YAML or text file that holds the list.'),
    key: z
      .string()
      .min(1)
      .optional()
      .describe(
        'Dotted path to the list inside a JSON or YAML file, such as jobs.test.strategy.matrix.python.',
      ),
    changeReason,
  }),
]);

const maxAgeDays = z.number().positive();

export const configSchema = z.strictObject({
  specs: z
    .array(z.string())
    .default(['specs/**/*.specl.{ts,mts,js,mjs,json,yaml,yml,md}'])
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
  test: z
    .string()
    .min(1)
    .optional()
    .describe(
      'The command that runs the tests and writes the JUnit reports, such as "pytest --junitxml=.specl/junit.xml {files}". gate --run runs it, then once per Break with {files} replaced by the linked test files.',
    ),
  checkFreshness: z
    .boolean()
    .default(true)
    .describe(
      'Report a passing test or recipe result as stale when code in the criterion scope, or a test that names it, changed after the result was recorded.',
    ),
  command: z
    .string()
    .min(1)
    .default('npx specl')
    .describe(
      'How this repository runs specl, such as "pnpm exec specl" or "bunx specl". Used wherever specl prints or installs a command.',
    ),
  tiers: z
    // The same names a criterion's `verify.tier` accepts: kebab-case or snake_case.
    .array(z.string().regex(SPEC_ID))
    .default([])
    .describe(
      'Slower test tiers, fastest first, such as ["nightly", "release"]. A criterion in a tier is deferred until the gate runs with --tier at or above it.',
    ),
  caseSets: z
    .record(z.string().regex(LABEL), caseSetSchema)
    .default({})
    .describe(
      'Named case lists that criteria reference with verify.caseSet, declared here or read from a file the repository already keeps.',
    ),
  tierRecords: z
    .array(z.string())
    .optional()
    .describe(
      'Globs of tier records written by gate --tier, such as a nightly run downloaded as an artifact. Defaults to the tiers directory in evidenceDir.',
    ),
  tierMaxAgeDays: z
    .union([maxAgeDays, z.record(z.string(), maxAgeDays)])
    .default(7)
    .describe(
      'How old the newest record of a tier may be before its deferred criteria are reported as overdue: days, or days per tier.',
    ),
  deferredProof: severity
    .default('warn')
    .describe(
      'A deferred criterion whose tier never passed it with its current wording, or whose newest tier record is overdue.',
    ),
  weakProof: severity
    .default('warn')
    .describe(
      'A linked test that looks weaker than its criterion demands: a property criterion with no property test, a model criterion whose test names none of its events, or a test with no assertion.',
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

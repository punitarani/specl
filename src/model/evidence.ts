import { z } from 'zod';

/**
 * What the gate concluded about one criterion.
 *
 * - `passed`: proven by a passing test, recipe or attestation.
 * - `failed`: a linked test, recipe step or attestation failed.
 * - `skipped`: every linked test was skipped.
 * - `linked`: a test names the criterion, but no result for it was supplied.
 * - `unlinked`: no test names the criterion.
 * - `unverified`: a recipe has not been run, or a manual check has not been attested.
 * - `stale`: evidence exists but the criterion, the code in its scope or its tests changed since.
 * - `deferred`: the criterion is proven in a slower tier than the one being gated.
 * - `draft`: the criterion is a draft and is not gated.
 */
export const CRITERION_STATUSES = [
  'passed',
  'failed',
  'skipped',
  'linked',
  'unlinked',
  'unverified',
  'stale',
  'deferred',
  'draft',
] as const;

export type CriterionStatus = (typeof CRITERION_STATUSES)[number];

/** The three states a Markdown spec shows (ADR-030): the nine statuses, folded. */
const CRITERION_STATES = ['planned', 'unproven', 'proven'] as const;

export type CriterionState = (typeof CRITERION_STATES)[number];

const problemSchema = z.strictObject({
  severity: z.enum(['error', 'warning']),
  code: z.string(),
  message: z.string(),
  file: z.string().optional(),
  line: z.number().int().optional(),
  criterion: z.string().optional(),
});

const linkSchema = z.strictObject({
  file: z.string(),
  line: z.number().int(),
  pending: z.boolean().describe('True when the test is marked todo or skipped in the source.'),
});

const testCaseSchema = z.strictObject({
  name: z.string(),
  suite: z.string().optional(),
  file: z.string().optional(),
  status: z.enum(['passed', 'failed', 'skipped']),
  durationMs: z.number().optional(),
  message: z.string().optional(),
  crash: z
    .boolean()
    .optional()
    .describe('True when the failure is an error or a crash, not a failed assertion.'),
  report: z.string().optional().describe('The JUnit report this result was read from.'),
});

const stepResultSchema = z.strictObject({
  name: z.string().optional(),
  run: z.string(),
  ok: z.boolean(),
  exitCode: z.number().int().nullable(),
  timedOut: z.boolean(),
  durationMs: z.number(),
  failure: z.string().optional().describe('Why the step failed, when it did.'),
  stdout: z.string().describe('The end of standard output.'),
  stderr: z.string().describe('The end of standard error.'),
});

/** File digests by root-relative path. */
const digestsSchema = z.record(z.string(), z.string());

export const recipeResultSchema = z.strictObject({
  criterion: z.string(),
  fingerprint: z.string(),
  ok: z.boolean(),
  commit: z.string().nullable(),
  ranAt: z.string(),
  steps: z.array(stepResultSchema),
  inputs: digestsSchema
    .optional()
    .describe('The digest of each file in the criterion scope when the recipe ran.'),
});

export const attestationSchema = z.strictObject({
  criterion: z.string(),
  fingerprint: z.string().describe('Fingerprint of the criterion when it was checked.'),
  status: z.enum(['passed', 'failed']),
  by: z.string().describe('Who performed the check.'),
  at: z.string(),
  commit: z.string().nullable().describe('The commit the check was performed on.'),
  note: z.string().optional(),
});

const criterionResultSchema = z.strictObject({
  criterion: z.string(),
  spec: z.string(),
  title: z.string(),
  kind: z.enum(['test', 'property', 'model', 'recipe', 'manual']),
  status: z.enum(CRITERION_STATUSES),
  state: z
    .enum(CRITERION_STATES)
    .optional()
    .describe('Planned, unproven or proven: set for criteria from Markdown specs.'),
  reason: z.string(),
  fingerprint: z.string(),
  links: z.array(linkSchema),
  tests: z.array(testCaseSchema),
  recipe: recipeResultSchema.optional(),
  attestation: attestationSchema.optional(),
  tier: z.string().optional().describe('The tier that proves this criterion, when it has one.'),
  cases: z
    .array(
      z.strictObject({
        case: z.string(),
        status: z.enum(['passed', 'failed', 'skipped', 'missing']),
      }),
    )
    .optional()
    .describe('The verdict for each required case, when the criterion lists cases.'),
});

const driftFindingSchema = z.strictObject({
  rule: z.enum(['scope', 'criterion', 'spec-with-code', 'amended', 'retitled', 'weakened']),
  severity: z.enum(['warn', 'error']),
  message: z.string(),
  criterion: z.string().optional(),
  criteria: z
    .array(z.string())
    .optional()
    .describe('Every criterion the finding concerns, when there is more than one.'),
  files: z.array(z.string()),
});

/** One record per commit: the verdict for every criterion, plus what the gate found around it. */
export const evidenceSchema = z.strictObject({
  evidenceVersion: z.literal(1),
  tool: z.strictObject({ name: z.literal('specl'), version: z.string() }),
  commit: z.string().nullable(),
  dirty: z.boolean().describe('True when the working tree had uncommitted changes.'),
  createdAt: z.string(),
  strict: z.boolean(),
  labels: z
    .array(z.string())
    .optional()
    .describe('Set when the gate judged only the criteria with these labels.'),
  ok: z.boolean(),
  summary: z.record(z.string(), z.number().int()),
  results: z.array(criterionResultSchema),
  problems: z.array(problemSchema),
  drift: z.array(driftFindingSchema),
});

export type Link = z.output<typeof linkSchema>;
export type TestCase = z.output<typeof testCaseSchema>;
export type StepResult = z.output<typeof stepResultSchema>;
export type RecipeResult = z.output<typeof recipeResultSchema>;
export type Attestation = z.output<typeof attestationSchema>;
export type CriterionResult = z.output<typeof criterionResultSchema>;
export type DriftFinding = z.output<typeof driftFindingSchema>;
export type Evidence = z.output<typeof evidenceSchema>;

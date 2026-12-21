import { z } from 'zod';
import { canonicalId, DECLARED_CRITERION_ID, RULE_ID, SPEC_ID } from './ids.ts';
import { machineSchema } from './machine.ts';

/** Accepts one string or a list when authoring. The compiled contract always holds a list. */
const stringList = z
  .union([z.string(), z.array(z.string())], 'Expected a string or a list of strings.')
  .transform((value) => (typeof value === 'string' ? [value] : value))
  .pipe(z.array(z.string().min(1)).min(1));

const linksSchema = z
  .strictObject({
    prd: z.array(z.string()).optional().describe('Product requirement documents: IDs or paths.'),
    adr: z.array(z.string()).optional().describe('Architecture decision records: IDs or paths.'),
    other: z.array(z.string()).optional().describe('Anything else: issue URLs, IDs or paths.'),
  })
  .describe('Links up to the documents that explain why this exists.');

const recipeStepSchema = z.strictObject({
  name: z.string().optional(),
  run: z.string().min(1).describe('A shell command, run from the repository root.'),
  timeoutMs: z.number().int().positive().default(60_000),
  expect: z
    .strictObject({
      exitCode: z.number().int().default(0),
      stdoutIncludes: stringList.optional().describe('Text that must appear in standard output.'),
      stdoutMatches: z
        .string()
        .optional()
        .describe(
          'A regular expression standard output must match. ^ and $ match at the start and end of each line.',
        ),
    })
    .prefault({}),
});

/** A tier name, such as `nightly` or `release`. Tiers are listed in order in the config. */
const tierSchema = z
  .string()
  .regex(SPEC_ID, 'Use lowercase kebab-case or snake_case, such as nightly or release.')
  .optional()
  .describe(
    'The slower tier whose run proves this criterion, such as nightly. Left out: every gate run proves it.',
  );

/** A case name, such as `sqlite`, `0.26.0` or `linux-arm64`. */
export const CASE_NAME = /^[A-Za-z0-9][\w.:-]*$/;

/** A case set or label name, such as `adapters`, `release-1.2` or `step_3`. */
export const LABEL = /^[a-z0-9][a-z0-9._-]*$/;

/** Variants that each need their own passing result, such as drivers, adapters or platforms. */
const casesSchema = z
  .array(z.string().regex(CASE_NAME, 'Use letters, digits, ".", ":", "_" or "-".'))
  .min(1)
  .refine((cases) => new Set(cases).size === cases.length, 'Each case is listed once.')
  .optional()
  .describe(
    'Variants that each need a passing test whose name holds both the criterion ID and the case.',
  );

/** A case list declared once in the config and named here, instead of listed in `cases`. */
const caseSetSchema = z
  .string()
  .regex(LABEL, 'Use lowercase letters, digits, ".", "_" or "-".')
  .optional()
  .describe('The name of a case set in the config. Every case of the set needs a passing result.');

/** Names that group criteria, such as a milestone. Gated alone with `specl gate --label`. */
const labelsSchema = z
  .array(z.string().regex(LABEL, 'Use lowercase letters, digits, ".", "_" or "-".'))
  .min(1)
  .refine((labels) => new Set(labels).size === labels.length, 'Each label is listed once.')
  .optional();

/** A test named by file and name, such as `tests/test_totals.py > test_rounds_once`. */
export const PROOF_REF = /^\S.*?\s>\s\S/;

/** Tests named by the spec. A test linked this way needs no criterion ID in its name. */
const proofSchema = z
  .array(z.string().regex(PROOF_REF, 'Name a test as "<file> > <test name>".'))
  .min(1)
  .optional()
  .describe('Tests that prove this criterion, each as "<file> > <test name>".');

const testVerify = z.strictObject({
  kind: z.literal('test'),
  proof: proofSchema,
  level: z.enum(['unit', 'integration', 'e2e']).optional(),
  cases: casesSchema,
  caseSet: caseSetSchema,
  tier: tierSchema,
});

const propertyVerify = z.strictObject({
  kind: z.literal('property'),
  invariant: z.string().optional().describe('The property that must hold for all inputs.'),
  proof: proofSchema,
  cases: casesSchema,
  caseSet: caseSetSchema,
  tier: tierSchema,
});

const modelVerify = z.strictObject({
  kind: z.literal('model'),
  machine: z.string().describe('Name of a machine declared in this spec.'),
  transitions: z
    .array(z.strictObject({ from: z.string(), event: z.string() }))
    .min(1)
    .describe('The transitions a test tagged with this criterion must drive.'),
  cases: casesSchema,
  caseSet: caseSetSchema,
  tier: tierSchema,
});

const recipeVerify = z.strictObject({
  kind: z.literal('recipe'),
  steps: z.array(recipeStepSchema).min(1),
  tier: tierSchema,
});

const manualVerify = z.strictObject({
  kind: z.literal('manual'),
  steps: z.array(z.string().min(1)).min(1).describe('What a person does, in order.'),
  expected: z.string().min(1).describe('What the person must observe to pass the check.'),
});

const verifyObject = z.discriminatedUnion('kind', [
  testVerify,
  propertyVerify,
  modelVerify,
  recipeVerify,
  manualVerify,
]);

/** Kinds that can be written as a bare string: `verify: 'test'` means `verify: { kind: 'test' }`. */
export const VERIFY_SHORTHANDS = ['test', 'property'] as const;

export const verifySchema = z
  .preprocess((value) => (typeof value === 'string' ? { kind: value } : value), verifyObject)
  .describe('How this criterion is proven.');

const STATEMENT_HELP =
  'write exactly one of: when + then (optionally given), shall (EARS), or text (free form)';

function statementProblem(criterion: {
  given?: unknown;
  when?: unknown;
  then?: unknown;
  shall?: unknown;
  text?: unknown;
}): string | undefined {
  const forms = [criterion.then, criterion.shall, criterion.text].filter(
    (form) => form !== undefined,
  );
  if (forms.length !== 1) {
    return `A criterion needs one statement: ${STATEMENT_HELP}.`;
  }
  if (criterion.then !== undefined && criterion.when === undefined) {
    return 'A criterion with "then" also needs "when".';
  }
  if (criterion.then === undefined && criterion.given !== undefined) {
    return '"given" only belongs with "when" and "then".';
  }
  if (criterion.text !== undefined && criterion.when !== undefined) {
    return '"text" cannot be combined with "when".';
  }
  return undefined;
}

/** A criterion names its cases one way: listed in `cases`, or by a set in `caseSet`. */
function casesProblem(verify: unknown): string | undefined {
  const both =
    typeof verify === 'object' && verify !== null && 'cases' in verify && 'caseSet' in verify;
  return both && verify.cases !== undefined && verify.caseSet !== undefined
    ? 'List "cases" or name a "caseSet", not both.'
    : undefined;
}

/** A planted bug: replace `from` with `to` in one code file, or apply a patch file. */
const breakSchema = z.union([
  z.strictObject({
    file: z.string().min(1),
    from: z.string().min(1).describe('Text that occurs exactly once in the file.'),
    to: z.string().describe('What replaces it: the bug.'),
  }),
  z.strictObject({ patch: z.string().min(1).describe('A patch file, applied with git apply.') }),
]);

/** Values a rule states once, as a table that tests may load. */
const examplesSchema = z.strictObject({
  columns: z.array(z.string()).min(1),
  rows: z.array(z.array(z.string())).min(1),
});

/**
 * A criterion ID in any case, with hyphens or underscores. The compiled contract holds its
 * canonical form, so `cart_001` and `CART-001` are the same criterion everywhere after compiling.
 */
const DECLARED_ID = new RegExp(`${DECLARED_CRITERION_ID.source}|${RULE_ID.source}`);

const criterionIdSchema = z
  .string()
  .regex(
    DECLARED_ID,
    'Use a prefix and a number joined by "-" or "_", such as CART-001, cart-001 or cart_001, or a rule ID such as invoices#round-at-total.',
  )
  .transform(canonicalId)
  .pipe(z.string());

const criterionSchema = z
  .strictObject({
    id: criterionIdSchema,
    title: z.string().min(1).describe('One line a person can scan.'),
    status: z
      .enum(['draft', 'active', 'deprecated'])
      .default('active')
      .describe('Draft criteria are listed but do not fail the gate.'),
    given: stringList.optional(),
    when: stringList.optional(),
    then: stringList.optional(),
    where: z.string().optional().describe('EARS: the feature this applies to.'),
    while: z.string().optional().describe('EARS: the state this applies in.'),
    if: z.string().optional().describe('EARS: the unwanted condition this handles.'),
    shall: z.string().optional().describe('EARS: what the system shall do.'),
    text: z.string().optional().describe('A free-form statement, when no pattern fits.'),
    verify: verifySchema,
    scope: z
      .array(z.string())
      .optional()
      .describe('Globs of the code this criterion governs. Defaults to the spec scope.'),
    links: linksSchema.optional(),
    labels: labelsSchema.describe('Names that group this criterion, such as a milestone.'),
    rationale: z
      .string()
      .optional()
      .describe(
        'Why this must hold: the risk or the decision behind it, for people and reviewers.',
      ),
    changeReason: z
      .string()
      .min(1)
      .optional()
      .describe(
        'Why this active criterion was last reworded, rescoped or made inactive. A change to it must come with a new reason.',
      ),
    notes: z.string().optional(),
    risk: z.enum(['low', 'medium', 'high']).optional().describe('High-risk rules need a Break.'),
    breaks: z
      .array(breakSchema)
      .min(1)
      .optional()
      .describe('Planted bugs a linked test must catch with a failing assertion.'),
    examples: examplesSchema.optional(),
    restsOn: z
      .array(z.string().min(1))
      .min(1)
      .optional()
      .describe('IDs of the decisions in this spec that the rule depends on.'),
    planned: z
      .strictObject({ step: z.number().int().positive() })
      .optional()
      .describe('Not built yet: the build order step that will prove it.'),
  })
  .superRefine((criterion, context) => {
    const message = statementProblem(criterion);
    if (message) {
      context.addIssue({ code: 'custom', message });
    }
    const cases = casesProblem(criterion.verify);
    if (cases) {
      context.addIssue({ code: 'custom', message: cases, path: ['verify'] });
    }
  });

/** A decision the rules rest on, such as "Round once, at the total". */
const decisionSchema = z.strictObject({
  id: z.string().regex(SPEC_ID),
  title: z.string().min(1),
  text: z.string().optional(),
  decided: z.boolean().describe('False while the decision is still open.'),
});

/** One build order step: the rules it proves and whether it is done. */
const stepSchema = z.strictObject({
  step: z.number().int().positive(),
  title: z.string().min(1),
  done: z.boolean(),
  rules: z.array(z.string()),
});

/** An open question; a blocking one fails the ready check. */
const questionSchema = z.strictObject({
  text: z.string().min(1),
  resolved: z.boolean(),
  blocking: z.boolean(),
});

/**
 * The spec contract. Its input type is what people author in TypeScript, YAML or JSON. Its output
 * type is the normalized form the compiler writes and every other tool reads.
 */
export const specSchema = z.strictObject({
  specVersion: z.literal(1).default(1),
  id: z
    .string()
    .regex(
      SPEC_ID,
      'Use lowercase kebab-case or snake_case, such as checkout, user-auth or user_auth.',
    ),
  title: z.string().min(1),
  summary: z.string().optional(),
  intent: z.string().optional().describe('Path to the Markdown that explains why this exists.'),
  source: z.string().optional().describe('Set by the compiler: the file this spec came from.'),
  links: linksSchema.optional(),
  labels: labelsSchema.describe('Labels every criterion of this spec carries.'),
  scope: z.array(z.string()).default([]).describe('Globs of the code this spec governs.'),
  outOfScope: stringList
    .optional()
    .describe('What this spec deliberately does not cover, so reviewers do not ask for it.'),
  models: z
    .record(z.string(), z.record(z.string(), z.unknown()))
    .default({})
    .describe('Named data shapes, as JSON Schema.'),
  machines: z.record(z.string(), machineSchema).default({}),
  owners: z.array(z.string().min(1)).optional().describe('Who must approve a change to it.'),
  decisions: z.array(decisionSchema).optional(),
  interfaces: z.string().optional().describe('The interfaces the rules are built against.'),
  buildOrder: z.array(stepSchema).optional().describe('The steps that build it, in order.'),
  questions: z.array(questionSchema).optional().describe('What is still open.'),
  criteria: z.array(criterionSchema).min(1),
});

export type Spec = z.output<typeof specSchema>;
export type Criterion = Spec['criteria'][number];
export type Verify = Criterion['verify'];
export type VerifyKind = Verify['kind'];
export type RecipeStep = Extract<Verify, { kind: 'recipe' }>['steps'][number];
export type Links = NonNullable<Spec['links']>;

import { z } from 'zod';
import { CRITERION_ID, SPEC_ID } from './ids.ts';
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

const testVerify = z.strictObject({
  kind: z.literal('test'),
  level: z.enum(['unit', 'integration', 'e2e']).optional(),
});

const propertyVerify = z.strictObject({
  kind: z.literal('property'),
  invariant: z.string().optional().describe('The property that must hold for all inputs.'),
});

const modelVerify = z.strictObject({
  kind: z.literal('model'),
  machine: z.string().describe('Name of a machine declared in this spec.'),
  transitions: z
    .array(z.strictObject({ from: z.string(), event: z.string() }))
    .min(1)
    .describe('The transitions a test tagged with this criterion must drive.'),
});

const recipeVerify = z.strictObject({
  kind: z.literal('recipe'),
  steps: z.array(recipeStepSchema).min(1),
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

const criterionSchema = z
  .strictObject({
    id: z.string().regex(CRITERION_ID, 'Use an uppercase prefix and a number, such as CART-001.'),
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
    notes: z.string().optional(),
  })
  .superRefine((criterion, context) => {
    const message = statementProblem(criterion);
    if (message) {
      context.addIssue({ code: 'custom', message });
    }
  });

/**
 * The spec contract. Its input type is what people author in TypeScript, YAML or JSON. Its output
 * type is the normalized form the compiler writes and every other tool reads.
 */
export const specSchema = z.strictObject({
  specVersion: z.literal(1).default(1),
  id: z.string().regex(SPEC_ID, 'Use kebab-case, such as checkout or user-auth.'),
  title: z.string().min(1),
  summary: z.string().optional(),
  intent: z.string().optional().describe('Path to the Markdown that explains why this exists.'),
  source: z.string().optional().describe('Set by the compiler: the file this spec came from.'),
  links: linksSchema.optional(),
  scope: z.array(z.string()).default([]).describe('Globs of the code this spec governs.'),
  models: z
    .record(z.string(), z.record(z.string(), z.unknown()))
    .default({})
    .describe('Named data shapes, as JSON Schema.'),
  machines: z.record(z.string(), machineSchema).default({}),
  criteria: z.array(criterionSchema).min(1),
});

export type Spec = z.output<typeof specSchema>;
export type Criterion = Spec['criteria'][number];
export type Verify = Criterion['verify'];
export type VerifyKind = Verify['kind'];
export type RecipeStep = Extract<Verify, { kind: 'recipe' }>['steps'][number];
export type Links = NonNullable<Spec['links']>;

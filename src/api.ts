/**
 * The authoring API: what a `*.specl.ts` file and `specl.config.ts` import from `specl`.
 *
 * Every function here returns its argument unchanged. They exist for the types: a spec that names
 * a state, an event or a machine that does not exist fails the type check before anything runs.
 */
import type { ConfigInput } from './model/config.ts';

type OneOrMany = string | string[];

interface StateInput<State extends string> {
  /** Marks a state the machine ends in. */
  type?: 'final';
  description?: string;
  /** Maps each event this state accepts to the state it leads to. */
  on?: Record<string, State>;
}

/** A state machine as accepted by `defineSpec`. Use `defineMachine` to get checked literals. */
export interface MachineInput {
  id?: string;
  description?: string;
  initial: string;
  states: Record<string, StateInput<string>>;
}

/** What `defineMachine` returns: the machine itself, with its state and event names as types. */
export interface DefinedMachine<States> {
  id?: string;
  description?: string;
  initial: keyof States & string;
  states: States;
}

/**
 * Declares a flat state machine. Targets and the initial state are checked against the state names.
 * The object is also a valid XState v5 machine config.
 */
export function defineMachine<
  const States extends Record<string, StateInput<keyof States & string>>,
>(machine: DefinedMachine<States>): DefinedMachine<States> {
  return machine;
}

/** A `{ from, event }` pair that exists in machine `M`. Loosely typed machines accept any pair. */
type TransitionRef<M> = M extends { states: infer States }
  ? string extends keyof States
    ? { from: string; event: string }
    : {
        [State in keyof States & string]: States[State] extends { on: infer On }
          ? { from: State; event: keyof On & string }
          : never;
      }[keyof States & string]
  : never;

type ModelVerify<Machines> = {
  [Name in keyof Machines & string]: {
    kind: 'model';
    machine: Name;
    transitions: TransitionRef<Machines[Name]>[];
  };
}[keyof Machines & string];

export interface RecipeStepInput {
  name?: string;
  /** A shell command, run from the repository root. */
  run: string;
  /** Defaults to 60 seconds. */
  timeoutMs?: number;
  expect?: {
    /** Defaults to 0. */
    exitCode?: number;
    stdoutIncludes?: OneOrMany;
    /** A regular expression, as a string. `^` and `$` match at the start and end of each line. */
    stdoutMatches?: string;
  };
}

/** Cases listed on the criterion, or named as a set from the config `caseSets`, not both. */
type CasesInput =
  | {
      /** Variants that each need a passing test whose name holds the ID and the case. */
      cases?: string[];
      caseSet?: never;
    }
  | {
      cases?: never;
      /** A case set from the config `caseSets`. Each of its cases needs a passing test. */
      caseSet: string;
    };

/** Options shared by the automated kinds. */
type ProofOptions = CasesInput & {
  /** The slower tier that proves this criterion, as listed in the config `tiers`. */
  tier?: string;
};

export type VerifyInput<Machines = Record<string, MachineInput>> =
  | 'test'
  | 'property'
  | ({ kind: 'test'; level?: 'unit' | 'integration' | 'e2e' } & ProofOptions)
  | ({ kind: 'property'; invariant?: string } & ProofOptions)
  | (ModelVerify<Machines> & ProofOptions)
  | { kind: 'recipe'; steps: RecipeStepInput[]; tier?: string }
  | { kind: 'manual'; steps: string[]; expected: string };

export interface LinksInput {
  prd?: string[];
  adr?: string[];
  other?: string[];
}

type StatementInput =
  | { given?: OneOrMany; when: OneOrMany; then: OneOrMany }
  | { where?: string; while?: string; when?: OneOrMany; if?: string; shall: string }
  | { text: string };

export type CriterionInput<Machines = Record<string, MachineInput>> = StatementInput & {
  /** Stable and unique across the repository, such as `CART-001`. Never reuse an ID. */
  id: string;
  /** One line a person can scan. */
  title: string;
  /** Draft criteria are listed but do not fail the gate. Defaults to `active`. */
  status?: 'draft' | 'active' | 'deprecated';
  /** How this criterion is proven. */
  verify: VerifyInput<Machines>;
  /** Globs of the code this criterion governs. Defaults to the spec scope. */
  scope?: string[];
  /** Names that group this criterion, such as a milestone. Lowercase, each listed once. */
  labels?: string[];
  links?: LinksInput;
  /** Why this must hold: the risk or decision behind it. */
  rationale?: string;
  /** Why this active criterion was last reworded, rescoped or made inactive. Change it with it. */
  changeReason?: string;
  notes?: string;
};

/** Any schema that implements Standard JSON Schema: Zod 4, Valibot, ArkType and others. */
interface StandardJsonSchema {
  readonly '~standard': {
    readonly jsonSchema: {
      readonly output: (options: { target: string }) => Record<string, unknown>;
    };
  };
}

/** A data shape: a Standard JSON Schema library schema, or a plain JSON Schema object. */
export type ModelInput = StandardJsonSchema | Record<string, unknown>;

export interface SpecInput<Machines extends Record<string, MachineInput>> {
  /** Kebab-case and unique, such as `checkout`. */
  id: string;
  title: string;
  summary?: string;
  /** Path to the Markdown that explains why this exists, relative to the spec file. */
  intent?: string;
  links?: LinksInput;
  /** Globs of the code this spec governs. Criteria inherit it. */
  scope?: string[];
  /** Labels every criterion of this spec carries. */
  labels?: string[];
  /** What this spec deliberately does not cover. */
  outOfScope?: OneOrMany;
  models?: Record<string, ModelInput>;
  machines?: Machines;
  criteria: CriterionInput<Machines>[];
}

/** Declares a spec. Export the result as the default export of a `*.specl.ts` file. */
export function defineSpec<const Machines extends Record<string, MachineInput> = {}>(
  spec: SpecInput<Machines>,
): SpecInput<Machines> {
  return spec;
}

/** Declares the specl configuration. Export the result as the default export of `specl.config.ts`. */
export function defineConfig(config: ConfigInput): ConfigInput {
  return config;
}

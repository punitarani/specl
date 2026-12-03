/**
 * specl: typed specs with stable criterion IDs, compiled to a JSON contract, and a deterministic
 * gate that proves every criterion.
 *
 * A spec file needs only the first group of exports. The rest is the programmatic API behind the
 * CLI, for tools that want the contract or the verdict without spawning a process.
 */

// Authoring
export { defineConfig, defineMachine, defineSpec } from './api.ts';
export type {
  CriterionInput,
  DefinedMachine,
  LinksInput,
  MachineInput,
  ModelInput,
  RecipeStepInput,
  SpecInput,
  VerifyInput,
} from './api.ts';
export { fromXState } from './adapters/xstate.ts';

// The contract
export { configSchema, type Config, type ConfigInput } from './model/config.ts';
export {
  CRITERION_STATUSES,
  evidenceSchema,
  type CriterionResult,
  type CriterionStatus,
  type Evidence,
} from './model/evidence.ts';
export {
  machineSchema,
  shortestPaths,
  transitionPaths,
  transitionsOf,
  type Machine,
  type MachinePath,
  type Transition,
} from './model/machine.ts';
export type { Problem } from './model/problem.ts';
export { specSchema, type Criterion, type Spec, type Verify } from './model/spec.ts';

// Programmatic use
export { compileContract } from './compile/contract.ts';
export type { CompileResult, Contract, CriterionEntry } from './compile/types.ts';
export { contextFor, type CodeContext } from './context.ts';
export { parseJUnit } from './evidence/junit.ts';
export { runGate, type GateOptions } from './gate.ts';
export { loadProject, type Project } from './project.ts';

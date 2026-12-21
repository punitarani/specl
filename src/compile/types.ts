import type { Problem } from '../model/problem.ts';
import type { CaseSet } from './case-sets.ts';
import type { Criterion, Spec } from '../model/spec.ts';

/** One criterion together with what the rest of specl needs to know about it. */
export interface CriterionEntry {
  id: string;
  specId: string;
  /** Root-relative path of the spec source file that declares it. */
  source: string;
  criterion: Criterion;
  /** Globs of the code it governs, after inheriting the spec scope. */
  scope: string[];
  fingerprint: string;
  /** Its own labels and its spec's, sorted, each once. */
  labels: string[];
  /** The cases it requires, listed in `cases` or resolved from its `caseSet`. */
  cases?: string[];
}

/** Every spec in the project, compiled and validated, with a flat list of its criteria. */
export interface Contract {
  specs: Spec[];
  criteria: CriterionEntry[];
  /** Linkable document IDs and the root-relative file each one lives in. */
  docs: Map<string, string>;
  /** The front matter `status` of each linkable document that declares one. */
  docStatus: Map<string, string>;
  /** The config's case sets, resolved. */
  caseSets: Map<string, CaseSet>;
}

export interface CompileResult {
  contract: Contract;
  problems: Problem[];
  ok: boolean;
}

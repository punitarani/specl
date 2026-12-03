import type { Contract, CriterionEntry } from './compile/types.ts';
import { globMatcher } from './fs.ts';

interface FileContext {
  file: string;
  /** IDs of the criteria whose scope covers this file. */
  criteria: string[];
}

export interface CodeContext {
  files: FileContext[];
  /** Every criterion that covers at least one of the files, in contract order. */
  criteria: CriterionEntry[];
  /** Files no criterion covers. Changing them is not governed by any spec. */
  uncovered: string[];
}

/** Answers the question an agent asks before editing: which criteria govern these files? */
export function contextFor(files: readonly string[], contract: Contract): CodeContext {
  const live = contract.criteria.filter((entry) => entry.criterion.status !== 'deprecated');
  const matchers = live.map((entry) => ({ entry, matches: globMatcher(entry.scope) }));
  const perFile = files.map((file) => ({
    file,
    criteria: matchers.filter(({ matches }) => matches(file)).map(({ entry }) => entry.id),
  }));
  const covering = new Set(perFile.flatMap((context) => context.criteria));
  return {
    files: perFile,
    criteria: live.filter((entry) => covering.has(entry.id)),
    uncovered: perFile.filter((context) => context.criteria.length === 0).map(({ file }) => file),
  };
}

import path from 'node:path';
import YAML from 'yaml';
import { readTextIfExists } from '../fs.ts';
import { error, type Problem } from '../model/problem.ts';
import { CASE_NAME } from '../model/spec.ts';
import type { Project } from '../project.ts';

/** A case set with every case resolved, and the reason it last shrank. */
export interface CaseSet {
  cases: string[];
  changeReason?: string;
}

type Declared = Project['config']['caseSets'][string];

/** The value at a dotted key, such as `jobs.test.strategy.matrix.python`. */
function valueAt(document: unknown, key: string | undefined): unknown {
  let value = document;
  for (const part of key ? key.split('.') : []) {
    value =
      value !== null && typeof value === 'object'
        ? (value as Record<string, unknown>)[part]
        : undefined;
  }
  return value;
}

/** Parses a case file. YAML scalars stay text, so `3.10` is not read as the number 3.1. */
function parseCaseFile(file: string, text: string): unknown {
  if (/\.ya?ml$/i.test(file)) {
    return YAML.parse(text, { schema: 'failsafe' });
  }
  if (/\.json$/i.test(file)) {
    return JSON.parse(text);
  }
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
}

/** The cases in a parsed value, or why it is not a list of case names. */
function casesIn(value: unknown): string[] | string {
  if (!Array.isArray(value) || value.length === 0) {
    return 'is not a non-empty list';
  }
  const cases = value.map((item) =>
    typeof item === 'string' || typeof item === 'number' ? String(item) : undefined,
  );
  const wrong = cases.find((item) => item === undefined || !CASE_NAME.test(item));
  if (cases.includes(undefined) || wrong !== undefined) {
    return `holds ${JSON.stringify(wrong ?? null)}, which is not a case name`;
  }
  return Array.from(new Set(cases as string[]));
}

async function readCaseSet(
  project: Project,
  name: string,
  declared: Extract<Declared, { file: string }>,
): Promise<CaseSet | Problem> {
  const where = `Case set ${name} (${declared.file}${declared.key ? ` at ${declared.key}` : ''})`;
  const text = await readTextIfExists(path.join(project.root, declared.file));
  if (text === undefined) {
    return error('case-set-invalid', `${where}: the file does not exist.`);
  }
  let parsed: unknown;
  try {
    parsed = valueAt(parseCaseFile(declared.file, text), declared.key);
  } catch {
    return error('case-set-invalid', `${where}: the file does not parse.`);
  }
  const cases = casesIn(parsed);
  if (typeof cases === 'string') {
    return error('case-set-invalid', `${where} ${cases}.`, { file: declared.file });
  }
  return { cases, ...(declared.changeReason ? { changeReason: declared.changeReason } : {}) };
}

/** Every case set in the config with its cases resolved, reading files where a set names one. */
export async function resolveCaseSets(
  project: Project,
): Promise<{ sets: Map<string, CaseSet>; problems: Problem[] }> {
  const sets = new Map<string, CaseSet>();
  const problems: Problem[] = [];
  for (const [name, declared] of Object.entries(project.config.caseSets)) {
    if (Array.isArray(declared)) {
      sets.set(name, { cases: declared });
    } else if ('cases' in declared) {
      sets.set(name, declared);
    } else {
      const resolved = await readCaseSet(project, name, declared);
      if ('cases' in resolved) {
        sets.set(name, resolved);
      } else {
        problems.push(resolved);
      }
    }
  }
  return { sets, problems };
}

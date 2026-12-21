import path from 'node:path';
import type { CriterionEntry } from '../compile/types.ts';
import { editDistance } from '../markdown/fields.ts';
import type { TestCase } from '../model/evidence.ts';

/** A Proof line split into its file and test name: `tests/x.py > TestA::test_b`. */
export interface ProofRef {
  file: string;
  name: string;
}

/** The Proof references of a criterion, when the spec names its tests (ADR-029). */
export function proofRefs(entry: CriterionEntry): ProofRef[] {
  const { verify } = entry.criterion;
  const refs = 'proof' in verify ? (verify.proof ?? []) : [];
  return refs.map((ref) => {
    const at = ref.indexOf(' > ');
    return { file: ref.slice(0, at).trim(), name: ref.slice(at + 3).trim() };
  });
}

/** Names compared in one shape: `A::b`, `A > b` and `A  >  b` are all `A > b`. */
const normalized = (name: string): string =>
  name
    .split(/\s+>\s+|::/)
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' > ');

const withoutParameters = (name: string): string => name.replace(/\[[^\]]*\]$/, '');

const sameFile = (reported: string, file: string): boolean =>
  reported === file || reported.endsWith(`/${file}`) || file.endsWith(`/${reported}`);

/** `tests/test_totals.py` as pytest writes it in `classname`: `tests.test_totals`. */
const dottedModule = (file: string): string =>
  file.replace(/\.[^./]+$/, '').replaceAll(/[\\/]/g, '.');

/**
 * Whether a JUnit case comes from the Proof's file, and what its suite adds to the name: a pytest
 * class (`TestCalc`) or a Bun describe block. Undefined when the case is from another file.
 */
function fileMatch(test: TestCase, file: string): { prefix?: string } | undefined {
  return pathMatch(test, file) ?? goMatch(test.suite ?? '', file);
}

/** Go: the suite is the package import path, which ends with the test file's directory. */
function goMatch(suite: string, file: string): { prefix?: string } | undefined {
  const directory = path.posix.dirname(file);
  return file.endsWith('_test.go') && (suite === directory || suite.endsWith(`/${directory}`))
    ? {}
    : undefined;
}

/**
 * A dotted suite that names the file: the module itself (`tests.test_totals`), or the class a
 * Java or Kotlin file holds, whose package is the end of its path: `com.acme.CartTest` for
 * `src/test/java/com/acme/CartTest.java`.
 */
const namesModule = (suite: string, module: string): boolean =>
  suite === module || (suite.includes('.') && module.endsWith(`.${suite}`));

/** The file as a path (Vitest, Bun) or a dotted module (pytest), or a class name (Surefire). */
function pathMatch(test: TestCase, file: string): { prefix?: string } | undefined {
  const suite = test.suite ?? '';
  const module = dottedModule(file);
  if (suite === file || namesModule(suite, module) || suite.endsWith(`.${file}`)) {
    return {};
  }
  if (suite.startsWith(`${module}.`)) {
    return { prefix: suite.slice(module.length + 1) };
  }
  if (test.file !== undefined && sameFile(test.file, file)) {
    return suite && !sameFile(suite, file) ? { prefix: suite } : {};
  }
  return sameFile(suite, file) ? {} : undefined;
}

/** The names a case may be given by: its own, and with its suite in front. */
function namesOf(test: TestCase, prefix: string | undefined): string[] {
  const names = [test.name, ...(prefix ? [`${prefix} > ${test.name}`] : [])].map(normalized);
  return [...names, ...names.map(withoutParameters)];
}

/** Whether a JUnit case is the test a Proof names. */
function matchesProof(test: TestCase, ref: ProofRef): boolean {
  const file = fileMatch(test, ref.file);
  if (!file) {
    return false;
  }
  const wanted = normalized(ref.name);
  return namesOf(test, file.prefix).some(
    (name) => name === wanted || name.endsWith(` > ${wanted}`),
  );
}

/** The results of every test the criterion's Proof lines name. */
export function testsForProof(entry: CriterionEntry, tests: readonly TestCase[]): TestCase[] {
  const refs = proofRefs(entry);
  return refs.length === 0
    ? []
    : tests.filter((test) => refs.some((ref) => matchesProof(test, ref)));
}

/** The test name nearest to what a Proof asks for, preferring tests from the same file. */
function closestTest(ref: ProofRef, tests: readonly TestCase[]): string | undefined {
  const local = tests.filter((test) => fileMatch(test, ref.file));
  const pool = local.length > 0 ? local : tests;
  const wanted = normalized(ref.name);
  let best: { name: string; distance: number } | undefined;
  for (const test of pool) {
    const distance = editDistance(wanted, normalized(test.name));
    if (!best || distance < best.distance) {
      best = { name: test.name, distance };
    }
  }
  return best?.name;
}

/** The text a test's source must contain for a Proof to find it: the last part of its name. */
export const sourceName = (ref: ProofRef): string =>
  withoutParameters(normalized(ref.name).split(' > ').at(-1) ?? ref.name);

/** The first Proof that no result in `all` matches, or `undefined` when each one has a result. */
const firstMissed = (entry: CriterionEntry, all: readonly TestCase[]): ProofRef | undefined =>
  proofRefs(entry).find((ref) => !all.some((test) => matchesProof(test, ref)));

/** Why a Proof found no test: the first Proof that matches nothing, and the nearest test name. */
export function proofMiss(entry: CriterionEntry, all: readonly TestCase[]): string | undefined {
  const ref = firstMissed(entry, all);
  if (!ref) {
    return undefined;
  }
  const closest = closestTest(ref, all);
  const hint = closest === undefined ? '' : ` The closest test is "${closest}".`;
  return `No test matches Proof "${ref.file} > ${ref.name}".${hint}`;
}

/**
 * A Proof that has no result among the reports leaves its rule unproven, even when another Proof
 * of the rule passed: each named test must have run. Names the closest test.
 */
export function unmatchedProof(
  entry: CriterionEntry,
  all: readonly TestCase[],
): { status: 'linked'; reason: string } | undefined {
  if (all.length === 0) {
    return undefined;
  }
  const reason = proofMiss(entry, all);
  return reason === undefined ? undefined : { status: 'linked', reason };
}

import type { Contract } from '../compile/types.ts';
import path from 'node:path';
import { proofRefs, sourceName } from '../evidence/proof-links.ts';
import { findFiles, readFiles, readTextIfExists } from '../fs.ts';
import type { Link } from '../model/evidence.ts';
import {
  criterionPrefix,
  findIdTokens,
  findKnownIds,
  idCandidates,
  isNumberedId,
  resolveId,
} from '../model/ids.ts';
import { error, type Problem } from '../model/problem.ts';
import type { Project } from '../project.ts';

/** Which test files name which criteria, and which names point at nothing. */
export interface Trace {
  /** Criterion ID to the places that name it. Criteria nobody names have no entry. */
  links: Map<string, Link[]>;
  problems: Problem[];
}

/** Source markers of a test that exists but does not run: `it.todo(`, `test.skip(`, `xit(`... */
const PENDING =
  /\.(?:todo|skip|fixme)\s*\(|\bx(?:it|test|describe)\s*\(|@(?:Disabled|Ignore)\b|@pytest\.mark\.skip|\bt\.Skip\(/;

interface SourceFile {
  file: string;
  text: string;
}

/**
 * Links tests to criteria. A test claims a criterion by carrying its ID anywhere in a test file,
 * normally in the test name. A token that uses a known prefix but matches no criterion is reported,
 * which catches typos and links left behind after a criterion was removed.
 */
function traceFiles(files: readonly SourceFile[], contract: Contract): Trace {
  const known = new Set(contract.criteria.map((entry) => entry.id));
  const prefixes = new Set(
    contract.criteria
      .filter((entry) => isNumberedId(entry.id))
      .map((entry) => criterionPrefix(entry.id)),
  );
  const links = new Map<string, Link[]>();
  const problems: Problem[] = [];
  const readLine = (file: string, content: string, line: number): void => {
    const named = new Set(findKnownIds(content, known));
    for (const token of new Set(findIdTokens(content))) {
      const stray = idCandidates(token).find((candidate) =>
        prefixes.has(criterionPrefix(candidate)),
      );
      if (!resolveId(token, known) && stray) {
        problems.push(
          error('unknown-criterion', `${stray} is not a criterion in any spec.`, { file, line }),
        );
      }
    }
    for (const id of named) {
      links.set(id, [...(links.get(id) ?? []), { file, line, pending: PENDING.test(content) }]);
    }
  };
  for (const { file, text } of files) {
    for (const [index, content] of text.split('\n').entries()) {
      readLine(file, content, index + 1);
    }
  }
  return { links, problems };
}

/** The files specl scans for criterion IDs: the test globs, minus specs and generated output. */
export async function findTestFiles(project: Project): Promise<string[]> {
  const { root, config } = project;
  const ignore = [
    ...config.ignore,
    ...config.specs,
    `${config.outDir}/**`,
    `${config.attestationsDir}/**`,
    `${config.evidenceDir}/**`,
  ];
  return findFiles(root, config.tests, ignore);
}

/**
 * Links the tests a spec names in its Proof lines (ADR-029): the line of the Proof's file that
 * holds the test's name. A Proof whose file or name is missing links nothing, so the criterion is
 * unlinked and the verdict names the closest test.
 */
async function proofLinks(project: Project, contract: Contract, links: Map<string, Link[]>) {
  const texts = new Map<string, Promise<string | undefined>>();
  for (const entry of contract.criteria) {
    for (const ref of proofRefs(entry)) {
      const text = texts.get(ref.file) ?? readTextIfExists(path.join(project.root, ref.file));
      texts.set(ref.file, text);
      const lines = ((await text) ?? '').split('\n');
      const index = lines.findIndex((line) => line.includes(sourceName(ref)));
      if (index >= 0) {
        // A decorator such as @pytest.mark.skip sits on the line above the test.
        const source = `${lines[index - 1] ?? ''}\n${lines[index] ?? ''}`;
        const link = { file: ref.file, line: index + 1, pending: PENDING.test(source) };
        links.set(entry.id, [...(links.get(entry.id) ?? []), link]);
      }
    }
  }
}

export async function traceProject(project: Project, contract: Contract): Promise<Trace> {
  const files = await findTestFiles(project);
  const trace = traceFiles(await readFiles(project.root, files), contract);
  await proofLinks(project, contract, trace.links);
  return trace;
}

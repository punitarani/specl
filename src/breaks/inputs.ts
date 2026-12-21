import type { CriterionEntry } from '../compile/types.ts';
import { digestFile } from '../evidence/digest.ts';
import { readTextIfExists, globMatcher } from '../fs.ts';
import type { Link } from '../model/evidence.ts';
import { error, type Problem } from '../model/problem.ts';
import type { Project } from '../project.ts';
import { checkPatch, filesOfPatch } from '../planted/patch.ts';
import path from 'node:path';

/** One planted bug of a rule (ADR-031): replace text in one file, or apply a patch. */
type Break = NonNullable<CriterionEntry['criterion']['breaks']>[number];

/** A rule's Break with where it sits: its index among the rule's Breaks, and the key it is stored by. */
export interface PlacedBreak {
  entry: CriterionEntry;
  index: number;
  plant: Break;
  key: string;
}

/** Every Break of the active rules, in spec order. */
export function breaksOf(entries: readonly CriterionEntry[]): PlacedBreak[] {
  return entries
    .filter((entry) => entry.criterion.status === 'active')
    .flatMap((entry) =>
      (entry.criterion.breaks ?? []).map((plant, index) => ({
        entry,
        index,
        plant,
        key: `${entry.id}#${index + 1}`,
      })),
    );
}

/** How a Break is named in messages: its file, or its patch. */
export const breakName = ({ plant, index }: PlacedBreak): string =>
  `Break ${index + 1} (${'patch' in plant ? plant.patch : plant.file})`;

/** The test files a rule's tests live in: every file that links its ID or its Proof. */
export const testFilesOf = (links: ReadonlyMap<string, Link[]>, id: string): string[] =>
  Array.from(new Set((links.get(id) ?? []).map((link) => link.file))).toSorted();

/** The files a Break changes when it is planted. */
async function plantedFiles(project: Project, plant: Break): Promise<string[]> {
  return 'patch' in plant ? filesOfPatch(project.root, plant.patch) : [plant.file];
}

/** The files a Break's result depends on: the spec, the Break's own files and the linked tests. */
async function breakInputFiles(
  project: Project,
  placed: PlacedBreak,
  links: ReadonlyMap<string, Link[]>,
): Promise<string[]> {
  const planted = await plantedFiles(project, placed.plant).catch(() => []);
  const own = 'patch' in placed.plant ? [placed.plant.patch] : [];
  const files = [placed.entry.source, ...own, ...planted, ...testFilesOf(links, placed.entry.id)];
  return Array.from(new Set(files)).toSorted();
}

/** The digest of each input file of a Break now. */
export async function breakInputs(
  project: Project,
  placed: PlacedBreak,
  links: ReadonlyMap<string, Link[]>,
): Promise<Record<string, string>> {
  const inputs: Record<string, string> = {};
  for (const file of await breakInputFiles(project, placed, links)) {
    inputs[file] = (await digestFile(project.root, file)) ?? 'missing';
  }
  return inputs;
}

const reasonOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

/** Why a Break cannot be planted as written, or `undefined` when it can. */
async function breakProblem(project: Project, placed: PlacedBreak): Promise<string | undefined> {
  const { plant } = placed;
  let files: string[];
  try {
    files = await plantedFiles(project, plant);
  } catch (cause) {
    return reasonOf(cause);
  }
  const guarded = globMatcher([...project.config.tests, ...project.config.specs]);
  const touched = files.filter(guarded);
  if (touched.length > 0) {
    return `It changes ${touched.join(', ')}. A Break plants a bug in the code, never in a test or a spec.`;
  }
  if ('patch' in plant) {
    // A patch that parses may still not apply to the code as it is now; running it would stop
    // the whole gate, so it is stale here instead.
    return checkPatch(project.root, plant.patch).then(() => undefined, reasonOf);
  }
  const text = await readTextIfExists(path.join(project.root, plant.file));
  const count = text === undefined ? 0 : text.split(plant.from).length - 1;
  return count === 1
    ? undefined
    : `Its text occurs ${count} times in ${plant.file}, not once. Update the Break to the current code.`;
}

/** A `break-stale` error for every Break that cannot be planted as written. Nothing runs. */
export async function staleBreakProblems(
  project: Project,
  placed: readonly PlacedBreak[],
): Promise<Problem[]> {
  const problems: Problem[] = [];
  for (const item of placed) {
    const reason = await breakProblem(project, item);
    if (reason) {
      problems.push(
        error(
          'break-stale',
          `${breakName(item)} of ${item.entry.id} cannot be planted. ${reason}`,
          {
            file: item.entry.source,
            criterion: item.entry.id,
          },
        ),
      );
    }
  }
  return problems;
}

import path from 'node:path';
import { glob, isDynamicPattern } from 'tinyglobby';
import { z } from 'zod';
import { SpeclError } from '../errors.ts';
import { findFiles, readTextIfExists, toPosix } from '../fs.ts';
import { workspaceSchema, type Workspace } from '../model/workspace.ts';
import { loadProject, type Project } from '../project.ts';

/** The file at a repository root that lists its specl projects. */
const WORKSPACE_FILE = 'specl.workspace.json';

/** One project of a workspace: its directory from the workspace root, and the project itself. */
export interface Member {
  dir: string;
  project: Project;
}

/** A workspace with its projects loaded. */
export interface LoadedWorkspace {
  root: string;
  outDir: string;
  members: Member[];
  /** Listed directories that hold no specl project. */
  skipped: string[];
}

async function readWorkspace(root: string): Promise<Workspace | undefined> {
  const text = await readTextIfExists(path.join(root, WORKSPACE_FILE));
  if (text === undefined) {
    return undefined;
  }
  let raw: unknown;
  try {
    const { $schema: _pointer, ...rest } = JSON.parse(text) as Record<string, unknown>;
    raw = rest;
  } catch (cause) {
    throw new SpeclError(`${WORKSPACE_FILE} is not valid JSON.`, { cause });
  }
  const parsed = workspaceSchema.safeParse(raw);
  if (!parsed.success) {
    throw new SpeclError(`Invalid ${WORKSPACE_FILE}:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

const isRoot = (pattern: string): boolean => pattern === '.' || pattern === './';

/** The directories the workspace lists, from its root, with `.` for the root itself. */
async function listedDirs(root: string, patterns: readonly string[]): Promise<string[]> {
  const literal = patterns.filter(isRoot);
  const globbed = patterns.filter((pattern) => !isRoot(pattern));
  const found = await glob(globbed, {
    cwd: root,
    onlyDirectories: true,
    // A literal directory, such as `services/api`, names that directory, not every one below it.
    expandDirectories: false,
    ignore: ['**/node_modules/**', '**/.git/**'],
  });
  const dirs = found.map((dir) => toPosix(dir).replace(/\/$/, ''));
  return Array.from(new Set([...(literal.length > 0 ? ['.'] : []), ...dirs])).toSorted();
}

/**
 * Directories the workspace names without a glob, such as `services/api`, that are not there. A
 * glob finds nothing for them, so without this a moved or misspelled project would drop out.
 */
function missingDirs(patterns: readonly string[], found: readonly string[]): string[] {
  return patterns
    .filter((pattern) => !isRoot(pattern) && !pattern.startsWith('!'))
    .filter((pattern) => !isDynamicPattern(pattern))
    .map((pattern) => path.posix.normalize(toPosix(pattern)).replace(/\/$/, ''))
    .filter((dir) => !found.includes(dir));
}

/** A project lives in a directory with a specl config, or with files its spec globs match. */
async function projectIn(root: string, dir: string): Promise<Project | undefined> {
  const project = await loadProject(path.join(root, dir));
  if (project.configFile) {
    return project;
  }
  const specs = await findFiles(project.root, project.config.specs, project.config.ignore);
  return specs.length > 0 ? project : undefined;
}

/**
 * A project at the root that the workspace does not list is never compiled or gated by a command
 * at the root, so a root gate would pass without judging it. That is refused.
 */
async function refuseUnlistedRoot(root: string, dirs: readonly string[]): Promise<void> {
  if (dirs.includes('.') || !(await projectIn(root, '.'))) {
    return;
  }
  throw new SpeclError(
    `The root of this workspace holds a specl project that ${WORKSPACE_FILE} does not list, so no command at the root would compile or gate it. Add "." to "projects".`,
  );
}

/** Loads the workspace whose file is in `root`. `undefined` when there is none. */
export async function loadWorkspace(root: string): Promise<LoadedWorkspace | undefined> {
  const workspace = await readWorkspace(root);
  if (!workspace) {
    return undefined;
  }
  const dirs = await listedDirs(root, workspace.projects);
  await refuseUnlistedRoot(root, dirs);
  const members: Member[] = [];
  const skipped = missingDirs(workspace.projects, dirs);
  for (const dir of dirs) {
    const project = await projectIn(root, dir);
    if (project) {
      members.push({ dir, project });
    } else {
      skipped.push(dir);
    }
  }
  return { root, outDir: workspace.outDir, members, skipped: skipped.toSorted() };
}

/**
 * The workspace that lists the project at `projectRoot`, found in it or above it, and the
 * project's directory in it. `undefined` when no workspace lists it.
 */
export async function enclosingWorkspace(
  projectRoot: string,
): Promise<{ workspace: LoadedWorkspace; dir: string } | undefined> {
  let current = path.resolve(projectRoot);
  for (;;) {
    if ((await readTextIfExists(path.join(current, WORKSPACE_FILE))) !== undefined) {
      const workspace = await loadWorkspace(current);
      const dir = toPosix(path.relative(current, projectRoot)) || '.';
      if (workspace?.members.some((member) => member.dir === dir)) {
        return { workspace, dir };
      }
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
}

/** The project that holds a path from the workspace root: the deepest listed directory above it. */
export function memberOf(workspace: LoadedWorkspace, file: string): Member | undefined {
  const holds = (dir: string): boolean => dir === '.' || file === dir || file.startsWith(`${dir}/`);
  return workspace.members
    .filter((member) => holds(member.dir))
    .toSorted((left, right) => right.dir.length - left.dir.length)[0];
}

/** A path from the workspace root, made relative to the project that holds it. */
export function withinMember(member: Member, file: string): string {
  return member.dir === '.' ? file : file.slice(member.dir.length + 1);
}

/** A path inside a project, made relative to the workspace root. */
export function fromMember(member: Member, file: string): string {
  return member.dir === '.' ? file : `${member.dir}/${file}`;
}

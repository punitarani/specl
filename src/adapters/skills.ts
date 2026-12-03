import { cp, readdir } from 'node:fs/promises';
import path from 'node:path';
import { packageRoot } from '../package-root.ts';

/** Where agents look for skills: Claude Code reads `.claude/skills`, most others `.agents/skills`. */
export const DEFAULT_SKILL_DIRS = ['.claude/skills', '.agents/skills'];

/** Copies the bundled skills into the project. Returns the root-relative paths it wrote. */
export async function installSkills(
  root: string,
  directories: readonly string[],
): Promise<string[]> {
  const source = path.join(packageRoot(), 'skills');
  const skills = (await readdir(source, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const targets = directories.flatMap((directory) =>
    skills.map((skill) => ({ skill, target: `${directory}/${skill}` })),
  );
  await Promise.all(
    targets.map(({ skill, target }) =>
      cp(path.join(source, skill), path.join(root, target), { recursive: true }),
    ),
  );
  return targets.map(({ target }) => target);
}

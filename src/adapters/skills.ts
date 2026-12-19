import { cp, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { packageRoot } from '../package-root.ts';
import { withCommand } from './command.ts';

/** Where agents look for skills: Claude Code reads `.claude/skills`, most others `.agents/skills`. */
export const DEFAULT_SKILL_DIRS = ['.claude/skills', '.agents/skills'];

/** Rewrites every Markdown file of an installed skill to use the repository's command. */
async function rewriteCommand(directory: string, command: string): Promise<void> {
  const files = (await readdir(directory)).filter((file) => file.endsWith('.md'));
  for (const file of files) {
    const target = path.join(directory, file);
    await writeFile(target, withCommand(await readFile(target, 'utf8'), command));
  }
}

/**
 * Copies the bundled skills into the project, with `command` wherever they say `npx specl`.
 * Returns the root-relative paths it wrote.
 */
export async function installSkills(
  root: string,
  directories: readonly string[],
  command: string,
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
  await Promise.all(targets.map(({ target }) => rewriteCommand(path.join(root, target), command)));
  return targets.map(({ target }) => target);
}

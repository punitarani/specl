import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { error, type Problem } from '../model/problem.ts';
import type { Project } from '../project.ts';
import { AUTHORING_MODULES } from '../version.ts';

const IMPORT_PATTERNS = [
  /\b(?:import|export)\s+(?:type\s+)?[^'";]*?\bfrom\s*['"]([^'"]+)['"]/g,
  /\bimport\s*['"]([^'"]+)['"]/g,
  /\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
];

/** The module specifiers a source file imports, in the order they appear, without duplicates. */
function importedModules(source: string): string[] {
  const found = IMPORT_PATTERNS.flatMap((pattern) =>
    Array.from(source.matchAll(pattern), (match) => ({ at: match.index, name: match[1] ?? '' })),
  );
  const ordered = found.toSorted((left, right) => left.at - right.at).map(({ name }) => name);
  return Array.from(new Set(ordered));
}

function isAllowed(name: string, allowed: readonly string[]): boolean {
  if (name.startsWith('./') || name.startsWith('../') || AUTHORING_MODULES.includes(name)) {
    return true;
  }
  return allowed.some((entry) => name === entry || name.startsWith(`${entry}/`));
}

/**
 * Spec files hold declarations, not logic. This check keeps them that way: a spec may import specl,
 * relative files (schemas, machines, types) and the packages listed in `allowImports`. Node
 * built-ins and everything else are refused before the file is run.
 */
export async function importProblems(project: Project, file: string): Promise<Problem[]> {
  const source = await readFile(path.join(project.root, file), 'utf8');
  return importedModules(source)
    .filter((name) => !isAllowed(name, project.config.allowImports))
    .map((name) =>
      error(
        'import-not-allowed',
        `A spec file may not import "${name}". Allowed: specl, relative files, and the packages in ` +
          `allowImports (${project.config.allowImports.join(', ')}).`,
        { file },
      ),
    );
}

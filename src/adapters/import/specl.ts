import { rm } from 'node:fs/promises';
import path from 'node:path';
import { compileContract } from '../../compile/contract.ts';
import { SpeclError } from '../../errors.ts';
import { globMatcher, readTextIfExists, writeText } from '../../fs.ts';
import type { Project } from '../../project.ts';
import { specToMarkdown } from './from-specl.ts';

/** What converting the 0.x specs did: each file written, and each spec kept with the reason. */
export interface SpeclImport {
  converted: { from: string; to: string }[];
  kept: { source: string; reason: string }[];
}

/** `specs/cart.specl.ts` becomes `specs/cart.specl.md`. */
const markdownPath = (source: string): string => source.replace(/\.specl\.[a-z]+$/, '.specl.md');

/** A named file as the contract names its source: from the project root, with `/`. */
const fromRoot = (root: string, file: string): string =>
  path.relative(root, path.resolve(root, file)).split(path.sep).join('/');

/**
 * Rewrites each TypeScript, YAML or JSON spec (or only those named) as a Markdown spec with the
 * same criterion IDs, and removes the old file, so tests and evidence stay linked. A spec that
 * Markdown cannot hold whole is kept, with the reason.
 */
export async function importSpecl(project: Project, only: readonly string[]): Promise<SpeclImport> {
  const compiled = await compileContract(project);
  if (!compiled.ok) {
    throw new SpeclError('The specs have errors. Fix them first: specl compile');
  }
  const result: SpeclImport = { converted: [], kept: [] };
  const isSpec = globMatcher(project.config.specs);
  const isIgnored = globMatcher([...project.config.ignore, `${project.config.outDir}/**`]);
  // `./specs/cart.specl.ts` names the same spec as `specs/cart.specl.ts`.
  const wanted = new Set(only.map((file) => fromRoot(project.root, file)));
  const seen = new Set<string>();
  for (const spec of compiled.contract.specs) {
    const source = spec.source ?? '';
    if (source.endsWith('.md') || (wanted.size > 0 && !wanted.has(source))) {
      continue;
    }
    seen.add(source);
    const target = markdownPath(source);
    const converted = specToMarkdown(spec, source);
    if ('reason' in converted) {
      result.kept.push({ source, reason: converted.reason });
    } else if (!isSpec(target) || isIgnored(target)) {
      const reason = `${target} would not be read: add .md to the "specs" globs in the config`;
      result.kept.push({ source, reason });
    } else if ((await readTextIfExists(path.join(project.root, target))) !== undefined) {
      result.kept.push({ source, reason: `${target} already exists` });
    } else {
      await writeText(path.join(project.root, target), converted.markdown);
      await rm(path.join(project.root, source));
      result.converted.push({ from: source, to: target });
    }
  }
  // A named file that is no TypeScript, YAML or JSON spec would otherwise pass unseen.
  for (const file of Array.from(wanted).filter((name) => !seen.has(name))) {
    result.kept.push({
      source: file,
      reason: 'not a TypeScript, YAML or JSON spec this project reads',
    });
  }
  return result;
}

import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { SpeclError } from '../../errors.ts';
import { findFiles, readTextIfExists, writeText } from '../../fs.ts';
import type { Project } from '../../project.ts';
import { mergeImport, renderImport } from './merge.ts';
import { parseOpenSpec } from './openspec.ts';
import { parseSpecKit } from './speckit.ts';
import type { ImportedSpec } from './types.ts';

interface Format {
  /** Where the tool keeps its specs, relative to the repository root. */
  directory: string;
  parse: (markdown: string, id: string) => ImportedSpec;
}

export const IMPORT_FORMATS: Record<string, Format> = {
  openspec: { directory: 'openspec/specs', parse: parseOpenSpec },
  speckit: { directory: 'specs', parse: parseSpecKit },
};

export interface ImportOptions {
  format: string;
  /** Overrides where to look for the source specs. */
  directory?: string;
  /** Where to write the specl specs. */
  out: string;
  status: 'draft' | 'active';
}

/** `001-user-auth` and `User Auth` both become `user-auth`. */
function specIdFor(directoryName: string): string {
  const slug = directoryName
    .toLowerCase()
    .replace(/^\d+[-_]/, '')
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '');
  return /^[a-z]/.test(slug) ? slug : `spec-${slug}`;
}

/**
 * Converts every spec of another tool into a `*.specl.yaml` file. Running it again refreshes the
 * statements and keeps every ID, so tests that name a criterion stay linked.
 */
export async function importSpecs(project: Project, options: ImportOptions): Promise<string[]> {
  const format = IMPORT_FORMATS[options.format];
  if (!format) {
    const known = Object.keys(IMPORT_FORMATS).join(', ');
    throw new SpeclError(`Unknown format "${options.format}". Known formats: ${known}.`);
  }
  const directory = options.directory ?? format.directory;
  const sources = await findFiles(project.root, [`${directory}/*/spec.md`]);
  if (sources.length === 0) {
    throw new SpeclError(`No specs found at ${directory}/*/spec.md.`);
  }
  const written: string[] = [];
  for (const source of sources) {
    const id = specIdFor(path.posix.basename(path.posix.dirname(source)));
    const markdown = (await readTextIfExists(path.join(project.root, source))) ?? '';
    const target = `${options.out}/${id}.specl.yaml`;
    const existing = await readTextIfExists(path.join(project.root, target));
    const merged = mergeImport(
      format.parse(markdown, id),
      existing === undefined ? undefined : parseYaml(existing),
      options.status,
    );
    await writeText(path.join(project.root, target), renderImport(merged, options.format, source));
    written.push(target);
  }
  return written;
}

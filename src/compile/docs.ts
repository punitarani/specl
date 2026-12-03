import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { findFiles } from '../fs.ts';
import type { Project } from '../project.ts';

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/** The `id` in a Markdown file's YAML front matter, when it has one. */
function frontMatterId(markdown: string): string | undefined {
  const block = FRONT_MATTER.exec(markdown)?.[1];
  if (block === undefined) {
    return undefined;
  }
  try {
    const data: unknown = parseYaml(block);
    const id = typeof data === 'object' && data !== null ? Reflect.get(data, 'id') : undefined;
    return typeof id === 'string' || typeof id === 'number' ? String(id) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Maps each document ID to its file. A PRD or ADR becomes linkable from a spec by carrying
 * `id: PRD-007` in its front matter.
 */
export async function loadDocIds(project: Project): Promise<Map<string, string>> {
  const { root, config } = project;
  const files = await findFiles(root, config.docs, [...config.ignore, `${config.outDir}/**`]);
  const ids = new Map<string, string>();
  await Promise.all(
    files.map(async (file) => {
      const id = frontMatterId(await readFile(path.join(root, file), 'utf8'));
      if (id !== undefined) {
        ids.set(id, file);
      }
    }),
  );
  return ids;
}

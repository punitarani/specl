import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { findFiles } from '../fs.ts';
import type { Project } from '../project.ts';

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

interface FrontMatter {
  id?: string;
  status?: string;
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;

/** The `id` and `status` in a Markdown file's YAML front matter, when it has them. */
function frontMatter(markdown: string): FrontMatter {
  const block = FRONT_MATTER.exec(markdown)?.[1];
  if (block === undefined) {
    return {};
  }
  try {
    const data: unknown = parseYaml(block);
    const field = (name: string) =>
      typeof data === 'object' && data !== null ? text(Reflect.get(data, name)) : undefined;
    const [id, status] = [field('id'), field('status')];
    return { ...(id ? { id } : {}), ...(status ? { status } : {}) };
  } catch {
    return {};
  }
}

/** Linkable documents: each ID's file, and the status its front matter declares, if any. */
export interface Docs {
  files: Map<string, string>;
  statuses: Map<string, string>;
}

/** Statuses that mean a decision or requirement was agreed. */
const AGREED = new Set(['accepted', 'approved', 'final']);

/** Whether a document status means it was agreed, such as `accepted`. */
export function isAgreed(status: string): boolean {
  return AGREED.has(status.toLowerCase());
}

/**
 * Maps each document ID to its file and status. A PRD or ADR becomes linkable from a spec by
 * carrying `id: PRD-007` in its front matter, and its `status`, such as `proposed`, is shown.
 */
export async function loadDocs(project: Project): Promise<Docs> {
  const { root, config } = project;
  const found = await findFiles(root, config.docs, [...config.ignore, `${config.outDir}/**`]);
  const docs: Docs = { files: new Map(), statuses: new Map() };
  await Promise.all(
    found.map(async (file) => {
      const { id, status } = frontMatter(await readFile(path.join(root, file), 'utf8'));
      if (id !== undefined) {
        docs.files.set(id, file);
      }
      if (id !== undefined && status !== undefined) {
        docs.statuses.set(id, status);
      }
    }),
  );
  return docs;
}

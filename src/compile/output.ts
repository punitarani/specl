import { rm } from 'node:fs/promises';
import path from 'node:path';
import { findFiles, readTextIfExists, toJsonText, writeText } from '../fs.ts';
import type { Project } from '../project.ts';
import { buildIndex, renderIndex } from './render-index.ts';
import { renderSpec } from './render-spec.ts';
import { specSchemaFor } from './spec-schema.ts';
import type { Contract } from './types.ts';

/** A generated file that does not match what the sources produce. */
export interface StaleOutput {
  file: string;
  state: 'missing' | 'changed' | 'extra';
}

/** Everything `specl compile` writes, as root-relative path to file text. */
export function buildOutputs(contract: Contract, outDir: string): Map<string, string> {
  const context = {
    outDir,
    docs: contract.docs,
    docStatus: contract.docStatus,
    caseSets: contract.caseSets,
  };
  const outputs = new Map<string, string>();
  for (const spec of contract.specs) {
    outputs.set(`${outDir}/${spec.id}.json`, toJsonText(spec));
    outputs.set(`${outDir}/${spec.id}.md`, renderSpec(spec, context));
    const schema = specSchemaFor(spec);
    if (schema) {
      outputs.set(`${outDir}/schema/${spec.id}.schema.json`, toJsonText(schema));
    }
  }
  outputs.set(`${outDir}/index.json`, toJsonText(buildIndex(contract)));
  outputs.set(`${outDir}/INDEX.md`, renderIndex(contract));
  return outputs;
}

/**
 * Compares the generated directory on disk with what the sources produce. A project that keeps no
 * generated directory has nothing to compare, so nothing is stale (ADR-034).
 */
export async function staleOutputs(
  project: Project,
  outputs: ReadonlyMap<string, string>,
  writing = false,
): Promise<StaleOutput[]> {
  const { root, config } = project;
  const onDisk = await findFiles(root, [
    `${config.outDir}/*.{json,md}`,
    `${config.outDir}/schema/*.schema.json`,
  ]);
  if (onDisk.length === 0 && !writing) {
    return [];
  }
  const stale: StaleOutput[] = [];
  for (const [file, expected] of outputs) {
    const actual = await readTextIfExists(path.join(root, file));
    if (actual !== expected) {
      stale.push({ file, state: actual === undefined ? 'missing' : 'changed' });
    }
  }
  const extra = onDisk.filter((file) => !outputs.has(file));
  return [...stale, ...extra.map((file) => ({ file, state: 'extra' as const }))];
}

/** Brings the generated directory in line with the sources. Returns what it had to change. */
export async function writeOutputs(
  project: Project,
  outputs: ReadonlyMap<string, string>,
): Promise<StaleOutput[]> {
  const stale = await staleOutputs(project, outputs, true);
  await Promise.all(
    stale.map(({ file, state }) => {
      const target = path.join(project.root, file);
      return state === 'extra' ? rm(target) : writeText(target, outputs.get(file) ?? '');
    }),
  );
  return stale;
}

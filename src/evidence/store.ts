import path from 'node:path';
import { z } from 'zod';
import { findFiles, readFiles, readTextIfExists, toJsonText, writeText } from '../fs.ts';
import {
  attestationSchema,
  recipeResultSchema,
  type Attestation,
  type Evidence,
  type RecipeResult,
} from '../model/evidence.ts';
import { warning, type Problem } from '../model/problem.ts';
import type { Project } from '../project.ts';

const recipeFileSchema = z.strictObject({ results: z.array(recipeResultSchema) });

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function recipeFile(project: Project): string {
  return path.join(project.root, project.config.evidenceDir, 'recipes.json');
}

/** Recipe results recorded by `specl run`, by criterion ID. */
export async function readRecipeResults(project: Project): Promise<Map<string, RecipeResult>> {
  const text = await readTextIfExists(recipeFile(project));
  const parsed = recipeFileSchema.safeParse(parseJson(text ?? ''));
  const results = parsed.success ? parsed.data.results : [];
  return new Map(results.map((result) => [result.criterion, result]));
}

/** Records recipe results, replacing earlier results for the same criteria. */
export async function saveRecipeResults(
  project: Project,
  results: readonly RecipeResult[],
): Promise<void> {
  const merged = await readRecipeResults(project);
  for (const result of results) {
    merged.set(result.criterion, result);
  }
  await writeText(recipeFile(project), toJsonText({ results: Array.from(merged.values()) }));
}

function attestationFile(project: Project, criterion: string): string {
  return `${project.config.attestationsDir}/${criterion}.json`;
}

/** Manual attestations committed to the repository, by criterion ID. */
export async function readAttestations(
  project: Project,
): Promise<{ attestations: Map<string, Attestation>; problems: Problem[] }> {
  const files = await findFiles(project.root, [`${project.config.attestationsDir}/*.json`]);
  const attestations = new Map<string, Attestation>();
  const problems: Problem[] = [];
  for (const { file, text } of await readFiles(project.root, files)) {
    const parsed = attestationSchema.safeParse(parseJson(text));
    if (parsed.success) {
      attestations.set(parsed.data.criterion, parsed.data);
    } else {
      problems.push(warning('attestation-invalid', 'Not a valid attestation. Ignored.', { file }));
    }
  }
  return { attestations, problems };
}

export async function saveAttestation(project: Project, attestation: Attestation): Promise<string> {
  const file = attestationFile(project, attestation.criterion);
  await writeText(path.join(project.root, file), toJsonText(attestation));
  return file;
}

/** Writes the evidence record and its readable report. Returns their root-relative paths. */
export async function saveEvidence(
  project: Project,
  evidence: Evidence,
  report: string,
): Promise<{ evidenceFile: string; reportFile: string }> {
  const evidenceFile = `${project.config.evidenceDir}/evidence.json`;
  const reportFile = `${project.config.evidenceDir}/report.md`;
  await writeText(path.join(project.root, evidenceFile), toJsonText(evidence));
  await writeText(path.join(project.root, reportFile), report);
  return { evidenceFile, reportFile };
}

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { messageOf } from '../errors.ts';
import { error, hasErrors, type Problem } from '../model/problem.ts';
import { specSchema, type Spec } from '../model/spec.ts';
import { parseMarkdownSpec } from '../markdown/parse.ts';
import { importDefault } from '../module-loader.ts';
import type { Project } from '../project.ts';
import { importProblems } from './imports.ts';

type Dictionary = Record<string, unknown>;

interface LoadedSpec {
  spec?: Spec;
  problems: Problem[];
}

const isCode = (file: string): boolean => /\.[cm]?[jt]s$/.test(file);

function isDictionary(value: unknown): value is Dictionary {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readSource(project: Project, file: string): Promise<unknown> {
  if (isCode(file)) {
    return importDefault(project.root, file);
  }
  const text = await readFile(path.join(project.root, file), 'utf8');
  return withoutSchemaPointer(file.endsWith('.json') ? JSON.parse(text) : parseYaml(text));
}

/** A YAML or JSON source may name its JSON Schema for editors. It is not part of the spec. */
function withoutSchemaPointer(source: unknown): unknown {
  if (!isDictionary(source)) {
    return source;
  }
  const { $schema: _pointer, ...spec } = source;
  return spec;
}

/** Turns a Standard JSON Schema library schema into plain JSON Schema. Plain objects pass through. */
function toJsonSchema(model: unknown): unknown {
  const standard =
    isDictionary(model) || typeof model === 'function'
      ? Reflect.get(model, '~standard')
      : undefined;
  if (!isDictionary(standard)) {
    return model;
  }
  const converter = standard.jsonSchema;
  if (!isDictionary(converter) || typeof converter.output !== 'function') {
    throw new TypeError('its schema library does not implement Standard JSON Schema');
  }
  const { $schema: _dialect, ...schema } = converter.output({
    target: 'draft-2020-12',
  }) as Dictionary;
  return schema;
}

/** Replaces every model in a raw spec with JSON Schema, reporting the ones that cannot convert. */
function resolveModels(raw: Dictionary, file: string): { raw: Dictionary; problems: Problem[] } {
  if (!isDictionary(raw.models)) {
    return { raw, problems: [] };
  }
  const problems: Problem[] = [];
  const models: Dictionary = {};
  for (const [name, model] of Object.entries(raw.models)) {
    try {
      models[name] = toJsonSchema(model);
    } catch (cause) {
      problems.push(
        error(
          'model-not-convertible',
          `Model "${name}" cannot become JSON Schema: ${messageOf(cause)}.`,
          { file },
        ),
      );
    }
  }
  return { raw: { ...raw, models }, problems };
}

function issuePath(segments: readonly PropertyKey[]): string {
  return segments
    .map((segment) => (typeof segment === 'number' ? `[${segment}]` : `.${String(segment)}`))
    .join('')
    .replace(/^\./, '');
}

/** Points a criterion's own files at the repository root and fills in inherited scope. */
function finalize(spec: Spec, file: string): Spec {
  const directory = path.posix.dirname(file);
  return {
    ...spec,
    source: file,
    ...(spec.intent
      ? { intent: path.posix.normalize(path.posix.join(directory, spec.intent)) }
      : {}),
    criteria: spec.criteria.map((criterion) => ({
      ...criterion,
      scope: criterion.scope ?? spec.scope,
    })),
  };
}

/** Validates a raw spec read from any format, giving each issue its path in the spec. */
function validate(raw: Dictionary, file: string, earlier: readonly Problem[]): LoadedSpec {
  const parsed = specSchema.safeParse(raw);
  if (!parsed.success) {
    const invalid = parsed.error.issues.map((issue) =>
      error('spec-invalid', `${issuePath(issue.path) || 'spec'}: ${issue.message}`, { file }),
    );
    return { problems: [...earlier, ...invalid] };
  }
  return hasErrors(earlier)
    ? { problems: [...earlier] }
    : { spec: finalize(parsed.data, file), problems: [...earlier] };
}

/** Reads a Markdown spec (ADR-027). */
async function loadMarkdown(project: Project, file: string): Promise<LoadedSpec> {
  let text: string;
  try {
    text = await readFile(path.join(project.root, file), 'utf8');
  } catch (cause) {
    return {
      problems: [
        error('spec-load-failed', `Could not load the spec: ${messageOf(cause)}`, { file }),
      ],
    };
  }
  const { raw = {}, problems } = parseMarkdownSpec(text, file);
  return validate(raw, file, problems);
}

/** Loads and validates one spec source file. Never throws: every failure becomes a problem. */
export async function loadSpec(project: Project, file: string): Promise<LoadedSpec> {
  if (file.endsWith('.md')) {
    return loadMarkdown(project, file);
  }
  const problems = isCode(file) ? await importProblems(project, file) : [];
  if (problems.length > 0) {
    return { problems };
  }
  let source: unknown;
  try {
    source = await readSource(project, file);
  } catch (cause) {
    return {
      problems: [
        error('spec-load-failed', `Could not load the spec: ${messageOf(cause)}`, { file }),
      ],
    };
  }
  if (!isDictionary(source)) {
    const hint = isCode(file)
      ? 'Export it with `export default defineSpec({ ... })`.'
      : 'The file must hold one object.';
    return { problems: [error('spec-missing', `No spec found. ${hint}`, { file })] };
  }
  const resolved = resolveModels(source, file);
  return validate(resolved.raw, file, resolved.problems);
}

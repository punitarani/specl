import path from 'node:path';
import { machineProblems, transitionsOf } from '../model/machine.ts';
import { error, warning, type Problem } from '../model/problem.ts';
import type { Criterion, Links, Spec } from '../model/spec.ts';
import { isAgreed } from './docs.ts';
import type { Contract } from './types.ts';

type FileExists = (rootRelativePath: string) => boolean;

interface LinkContext {
  docs: ReadonlyMap<string, string>;
  fileExists: FileExists;
}

const URL = /^[a-z][a-z0-9+.-]*:\/\//i;

function duplicates(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const id of ids) {
    (seen.has(id) ? repeated : seen).add(id);
  }
  return Array.from(repeated);
}

function duplicateProblems(contract: Contract): Problem[] {
  const specs = duplicates(contract.specs.map((spec) => spec.id)).map((id) =>
    error('duplicate-spec', `Spec ID "${id}" is declared more than once.`),
  );
  const criteria = duplicates(contract.criteria.map((entry) => entry.id)).map((id) =>
    error('duplicate-criterion', `Criterion ID ${id} is declared more than once.`, {
      criterion: id,
    }),
  );
  return [...specs, ...criteria];
}

/** A link resolves when it is a URL, a known document ID, or a file that exists. */
function linkResolves(link: string, spec: Spec, context: LinkContext): boolean {
  if (URL.test(link) || context.docs.has(link)) {
    return true;
  }
  const besideSpec = path.posix.join(path.posix.dirname(spec.source ?? ''), link);
  return context.fileExists(besideSpec) || context.fileExists(link);
}

function linkProblems(links: Links | undefined, spec: Spec, context: LinkContext): Problem[] {
  const all = [...(links?.prd ?? []), ...(links?.adr ?? []), ...(links?.other ?? [])];
  return all
    .filter((link) => !linkResolves(link, spec, context))
    .map((link) =>
      error(
        'link-unresolved',
        `Link "${link}" is not a URL, an existing file, or the front matter id of a document.`,
        { file: spec.source },
      ),
    );
}

function modelVerifyProblems(criterion: Criterion, spec: Spec): string[] {
  if (criterion.verify.kind !== 'model') {
    return [];
  }
  const { machine: name, transitions } = criterion.verify;
  const machine = spec.machines[name];
  if (!machine) {
    return [`refers to machine "${name}", which this spec does not declare`];
  }
  const known = transitionsOf(machine);
  return transitions
    .filter(({ from, event }) => !known.some((t) => t.from === from && t.event === event))
    .map(({ from, event }) => `machine "${name}" has no transition from "${from}" on "${event}"`);
}

function recipeProblems(criterion: Criterion): string[] {
  if (criterion.verify.kind !== 'recipe') {
    return [];
  }
  return criterion.verify.steps.flatMap((step) => {
    const pattern = step.expect.stdoutMatches;
    try {
      void (pattern === undefined ? undefined : new RegExp(pattern));
      return [];
    } catch {
      return [`recipe step "${step.run}" has an invalid stdoutMatches pattern: ${pattern}`];
    }
  });
}

function criterionProblems(criterion: Criterion, spec: Spec, context: LinkContext): Problem[] {
  const where = { file: spec.source, criterion: criterion.id };
  const invalid = [...modelVerifyProblems(criterion, spec), ...recipeProblems(criterion)].map(
    (message) => error('verify-invalid', `${criterion.id} ${message}.`, where),
  );
  return [...invalid, ...linkProblems(criterion.links, spec, context)];
}

function scopeProblems(spec: Spec): Problem[] {
  const unscoped = spec.criteria.filter(
    (criterion) => criterion.status === 'active' && (criterion.scope ?? spec.scope).length === 0,
  );
  if (unscoped.length === 0) {
    return [];
  }
  const ids = unscoped.map((criterion) => criterion.id).join(', ');
  return [
    warning('scope-missing', `No scope for ${ids}. Without one, drift cannot watch the code.`, {
      file: spec.source,
    }),
  ];
}

function specProblems(spec: Spec, context: LinkContext): Problem[] {
  const where = { file: spec.source };
  const intent =
    spec.intent && !context.fileExists(spec.intent)
      ? [error('intent-missing', `Intent file ${spec.intent} does not exist.`, where)]
      : [];
  const machines = Object.entries(spec.machines).flatMap(([name, machine]) =>
    machineProblems(machine).map((message) =>
      error('machine-invalid', `Machine "${name}": ${message}.`, where),
    ),
  );
  return [
    ...intent,
    ...machines,
    ...linkProblems(spec.links, spec, context),
    ...spec.criteria.flatMap((criterion) => criterionProblems(criterion, spec, context)),
    ...scopeProblems(spec),
  ];
}

const allLinks = (links: Links | undefined): string[] => [
  ...(links?.prd ?? []),
  ...(links?.adr ?? []),
  ...(links?.other ?? []),
];

/**
 * Active criteria that rest only on documents not yet agreed, such as a `proposed` ADR. A
 * criterion without links of its own rests on its spec's links. Documents without a status do not
 * count either way.
 */
function decisionProblems(contract: Contract): Problem[] {
  return contract.specs.flatMap((spec) =>
    spec.criteria.flatMap((criterion) => {
      const own = allLinks(criterion.links);
      const statuses = (own.length > 0 ? own : allLinks(spec.links)).flatMap(
        (link) => contract.docStatus.get(link) ?? [],
      );
      if (criterion.status !== 'active' || statuses.length === 0 || statuses.some(isAgreed)) {
        return [];
      }
      return [
        warning(
          'decision-not-accepted',
          `${criterion.id} rests only on documents that are not accepted (${statuses.join(', ')}).`,
          { file: spec.source, criterion: criterion.id },
        ),
      ];
    }),
  );
}

/** Checks that span more than one field or more than one spec, which the schema cannot express. */
export function validateContract(contract: Contract, fileExists: FileExists): Problem[] {
  const context = { docs: contract.docs, fileExists };
  return [
    ...duplicateProblems(contract),
    ...contract.specs.flatMap((spec) => specProblems(spec, context)),
    ...decisionProblems(contract),
  ];
}

import { stringify } from 'yaml';
import { prefixFor, type ImportedCriterion, type ImportedSpec } from './types.ts';

type Dictionary = Record<string, unknown>;

function isDictionary(value: unknown): value is Dictionary {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function previousCriteria(existing: unknown): Dictionary[] {
  const criteria = isDictionary(existing) ? existing.criteria : undefined;
  return Array.isArray(criteria) ? criteria.filter(isDictionary) : [];
}

function highestNumber(criteria: readonly Dictionary[]): number {
  const numbers = criteria.map((criterion) =>
    Number(/-(\d+)$/.exec(String(criterion.id))?.[1] ?? 0),
  );
  return Math.max(0, ...numbers);
}

/** Drops keys whose value is `undefined`, so they do not show up in the written YAML. */
function compact(record: Dictionary): Dictionary {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
}

/** Fields a person may set on an imported criterion, which a later import keeps as they are. */
const PERSON_FIELDS = ['scope', 'links', 'rationale', 'changeReason'] as const;

/** One imported criterion, carrying over what a person set on its earlier version. */
function mergeCriterion(
  criterion: ImportedCriterion,
  before: Dictionary | undefined,
  fallback: { id: string; status: string },
): Dictionary {
  const { id, title, notes, ...statement } = criterion;
  return compact({
    id: id ?? before?.id ?? fallback.id,
    title,
    status: before?.status ?? fallback.status,
    ...statement,
    verify: before?.verify ?? 'test',
    ...Object.fromEntries(PERSON_FIELDS.map((field) => [field, before?.[field]])),
    notes: notes ?? before?.notes,
  });
}

/**
 * Combines a fresh import with the spec file written by an earlier import. Statements follow the
 * source. Everything a person may have set afterwards is kept: status, verify, scope, links,
 * rationale, changeReason and the spec's outOfScope.
 * IDs never change: a criterion is matched by its ID, or by its title when the source has no IDs,
 * and one that vanished from the source is kept as `deprecated` so its ID is never reused.
 */
export function mergeImport(
  imported: ImportedSpec,
  existing: unknown,
  defaultStatus: 'draft' | 'active',
): Dictionary {
  const previous = previousCriteria(existing);
  const prefix = prefixFor(imported.id);
  let next = highestNumber(previous);
  const matched = new Set<Dictionary>();
  const criteria = imported.criteria.map((criterion) => {
    const before = previous.find((candidate) =>
      criterion.id ? candidate.id === criterion.id : candidate.title === criterion.title,
    );
    if (before) {
      matched.add(before);
    } else if (!criterion.id) {
      next += 1;
    }
    const id = `${prefix}-${String(next).padStart(3, '0')}`;
    return mergeCriterion(criterion, before, { id, status: defaultStatus });
  });
  const retired = previous
    .filter((criterion) => !matched.has(criterion))
    .map((criterion) => ({ ...criterion, status: 'deprecated' }));
  const kept = isDictionary(existing) ? existing : {};
  return compact({
    id: imported.id,
    title: imported.title,
    summary: imported.summary ?? kept.summary,
    intent: kept.intent,
    links: kept.links,
    scope: kept.scope,
    outOfScope: kept.outOfScope,
    models: kept.models,
    machines: kept.machines,
    criteria: [...criteria, ...retired],
  });
}

/** The YAML text of an imported spec, with a header that says where it came from. */
export function renderImport(spec: Dictionary, format: string, from: string): string {
  const header = [
    `# Imported from ${from} by \`specl import ${format}\`.`,
    '# Re-run the import to refresh statements. IDs, status, verify, scope and links are kept.',
  ].join('\n');
  return `${header}\n${stringify(spec, { lineWidth: 100 })}`;
}

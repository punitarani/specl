import { createHash } from 'node:crypto';
import type { Criterion } from '../model/spec.ts';

/** Serializes a value with object keys sorted, so equal values always give equal text. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .toSorted(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * A short hash of what a criterion demands: its statement and how it is verified. Titles, notes,
 * links, scope and status are left out, so editing them does not invalidate evidence.
 */
export function fingerprintOf(criterion: Criterion): string {
  const { given, when, then, where, while: whilst, if: unless, shall, text, verify } = criterion;
  const meaning = { given, when, then, where, while: whilst, if: unless, shall, text, verify };
  return createHash('sha256').update(stableJson(meaning)).digest('hex').slice(0, 12);
}

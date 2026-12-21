/** The `Field: value` lines a rule may hold. */
export const RULE_FIELDS = [
  'Proof',
  'Break',
  'Risk',
  'Tier',
  'Labels',
  'Rests on',
  'Reason',
] as const;

/** The sections a Markdown spec may hold, besides free prose under any other heading. */
export const SECTIONS = [
  'Decisions',
  'Interfaces',
  'Rules',
  'Build order',
  'Open questions',
] as const;

export type RuleField = (typeof RULE_FIELDS)[number];
export type Section = (typeof SECTIONS)[number];

/** The number of single-character edits that turn one word into another. */
export function editDistance(left: string, right: string): number {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (const [row, leftChar] of Array.from(left).entries()) {
    const current = [row + 1];
    for (const [column, rightChar] of Array.from(right).entries()) {
      const substitution = (previous[column] ?? 0) + (leftChar === rightChar ? 0 : 1);
      current.push(
        Math.min((previous[column + 1] ?? 0) + 1, (current[column] ?? 0) + 1, substitution),
      );
    }
    previous = current;
  }
  return previous[right.length] ?? 0;
}

/** The known word that `word` is a near miss of: another case, a plural, or a typo or two. */
export function nearMiss<T extends string>(word: string, known: readonly T[]): T | undefined {
  const lower = word.trim().toLowerCase();
  return known.find((candidate) => {
    const target = candidate.toLowerCase();
    return lower === target || (target.length > 3 && editDistance(lower, target) <= 2);
  });
}

/** A heading or title as a slug: `Round once, at the total` is `round-once-at-the-total`. */
export function slugOf(text: string): string {
  return text
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '');
}

/** A field line, such as `Proof: tests/x.py > test_y`, split into its name and value. */
export function fieldOf(line: string): { name: string; value: string } | undefined {
  const match = /^([A-Za-z][A-Za-z ]{0,15}?)\s*:\s*(.*)$/.exec(line);
  return match ? { name: match[1] ?? '', value: (match[2] ?? '').trim() } : undefined;
}

/** The cells of a pipe table row, or `undefined` for a line that is not one. */
export function tableCells(line: string): string[] | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|')) {
    return undefined;
  }
  return trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/** Whether a table row is the `| --- | :---: |` line under the header. */
export const isDividerRow = (cells: readonly string[]): boolean =>
  cells.every((cell) => /^:?-{3,}:?$/.test(cell));

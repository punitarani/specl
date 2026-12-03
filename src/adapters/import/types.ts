/** A criterion read from another tool's spec format, before it is given a specl ID. */
export interface ImportedCriterion {
  /** Set when the source numbers its own requirements. Otherwise specl assigns the next ID. */
  id?: string;
  title: string;
  given?: string[];
  when?: string[];
  then?: string[];
  text?: string;
  notes?: string;
}

export interface ImportedSpec {
  id: string;
  title: string;
  summary?: string;
  criteria: ImportedCriterion[];
}

/** The ID prefix an imported spec gets: `user-auth` becomes `USERAUTH`. */
export function prefixFor(specId: string): string {
  return specId.replaceAll('-', '').toUpperCase().slice(0, 12);
}

/** A heading and the lines under it, up to the next heading that matches the same pattern. */
export interface Block {
  match: RegExpExecArray;
  lines: string[];
}

/** Splits lines into blocks, each starting at a line that matches `heading`. */
export function blocksBy(lines: readonly string[], heading: RegExp): Block[] {
  const blocks: Block[] = [];
  for (const line of lines) {
    const match = heading.exec(line);
    if (match) {
      blocks.push({ match, lines: [] });
    } else {
      blocks.at(-1)?.lines.push(line);
    }
  }
  return blocks;
}

/** The first paragraph of prose in `lines`, as one line. Headings end it. */
export function firstParagraph(lines: readonly string[]): string {
  const start = lines.findIndex((line) => line.trim() !== '');
  if (start === -1) {
    return '';
  }
  const rest = lines.slice(start);
  const end = rest.findIndex((line) => line.trim() === '' || line.startsWith('#'));
  return (end === -1 ? rest : rest.slice(0, end)).map((line) => line.trim()).join(' ');
}

import { blocksBy, prefixFor, type ImportedCriterion, type ImportedSpec } from './types.ts';

const STORY = /^###\s+User Story\s+(\d+)\s*[-–:]\s*(.+?)(?:\s*\(Priority:[^)]*\))?\s*$/i;
const SCENARIO =
  /^\s*(\d+)\.\s*\*\*Given\*\*\s*(.+?),?\s*\*\*When\*\*\s*(.+?),?\s*\*\*Then\*\*\s*(.+?)\s*$/i;
const REQUIREMENT = /^\s*[-*]\s*\*\*(FR-\d+)\*\*:?\s*(.+?)\s*$/;
const TITLE_LENGTH = 80;

function shorten(text: string): string {
  return text.length > TITLE_LENGTH ? `${text.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : text;
}

function storyCriteria(
  prefix: string,
  story: RegExpExecArray,
  lines: string[],
): ImportedCriterion[] {
  const [, storyNumber, storyTitle = ''] = story;
  return lines.flatMap((line) => {
    const [, number, given, when, then] = SCENARIO.exec(line) ?? [];
    if (!number || !given || !when || !then) {
      return [];
    }
    return [
      {
        id: `${prefix}-US${storyNumber}-${number}`,
        title: `${storyTitle}: scenario ${number}`,
        given: [given],
        when: [when],
        then: [then],
      },
    ];
  });
}

function requirementCriteria(prefix: string, lines: readonly string[]): ImportedCriterion[] {
  return lines.flatMap((line) => {
    const [, number, text] = REQUIREMENT.exec(line) ?? [];
    return number && text ? [{ id: `${prefix}-${number}`, title: shorten(text), text }] : [];
  });
}

/**
 * Reads a Spec Kit feature spec (`specs/<feature>/spec.md`). Acceptance scenarios and functional
 * requirements become criteria that keep Spec Kit's own numbering: `FR-001` in feature `user-auth`
 * is `USERAUTH-FR-001`. Success criteria are skipped, because they are outcomes, not checks.
 */
export function parseSpecKit(markdown: string, id: string): ImportedSpec {
  const lines = markdown.split(/\r?\n/);
  const prefix = prefixFor(id);
  const title = /^#\s+(?:Feature Specification:\s*)?(.+?)\s*$/im.exec(markdown)?.[1] ?? id;
  const stories = blocksBy(lines, STORY).flatMap((block) =>
    storyCriteria(prefix, block.match, block.lines),
  );
  return { id, title, criteria: [...stories, ...requirementCriteria(prefix, lines)] };
}

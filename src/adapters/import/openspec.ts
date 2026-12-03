import { blocksBy, firstParagraph, type ImportedCriterion, type ImportedSpec } from './types.ts';

const REQUIREMENT = /^###\s+Requirement:\s*(.+?)\s*$/;
const SCENARIO = /^####\s+Scenario:\s*(.+?)\s*$/;
const STEP = /^\s*[-*]\s*(?:\*\*)?(GIVEN|WHEN|THEN|AND)(?:\*\*)?:?\s+(.+?)\s*$/i;
const SECTION = /^##\s+(.+?)\s*$/;

type Keyword = 'given' | 'when' | 'then';

/** Sorts a scenario's bullets into given, when and then. `AND` continues the keyword before it. */
function readSteps(lines: readonly string[]): Record<Keyword, string[]> {
  const steps: Record<Keyword, string[]> = { given: [], when: [], then: [] };
  let current: Keyword = 'given';
  for (const line of lines) {
    const [, keyword, text] = STEP.exec(line) ?? [];
    if (keyword && text) {
      current = keyword.toLowerCase() === 'and' ? current : (keyword.toLowerCase() as Keyword);
      steps[current].push(text);
    }
  }
  return steps;
}

function scenarioCriterion(requirement: string, name: string, lines: string[]): ImportedCriterion {
  const { given, when, then } = readSteps(lines);
  const title = `${requirement}: ${name}`;
  if (when.length === 0 || then.length === 0) {
    const text =
      lines
        .map((line) => line.trim())
        .filter(Boolean)
        .join(' ') || name;
    return { title, text };
  }
  return { title, ...(given.length > 0 ? { given } : {}), when, then };
}

function requirementCriteria(name: string, lines: string[]): ImportedCriterion[] {
  const firstScenario = lines.findIndex((line) => SCENARIO.test(line));
  const description = firstParagraph(firstScenario === -1 ? lines : lines.slice(0, firstScenario));
  const scenarios = blocksBy(lines, SCENARIO);
  if (scenarios.length === 0) {
    return [{ title: name, text: description || name }];
  }
  return scenarios.map((scenario) => ({
    ...scenarioCriterion(name, scenario.match[1] ?? '', scenario.lines),
    ...(description ? { notes: description } : {}),
  }));
}

/**
 * Reads an OpenSpec capability spec (`openspec/specs/<capability>/spec.md`). Each
 * `#### Scenario:` becomes one criterion, titled by its requirement and scenario names.
 */
export function parseOpenSpec(markdown: string, id: string): ImportedSpec {
  const lines = markdown.split(/\r?\n/);
  const title = /^#\s+(.+?)(?:\s+Specification)?\s*$/im.exec(markdown)?.[1] ?? id;
  const purpose = blocksBy(lines, SECTION).find((block) => /^purpose$/i.test(block.match[1] ?? ''));
  const summary = purpose ? firstParagraph(purpose.lines) : '';
  const criteria = blocksBy(lines, REQUIREMENT).flatMap((block) =>
    requirementCriteria(block.match[1] ?? '', block.lines),
  );
  return { id, title, ...(summary ? { summary } : {}), criteria };
}

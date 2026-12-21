import { DECLARED_CRITERION_ID } from '../model/ids.ts';
import { error, type Problem } from '../model/problem.ts';
import { PROOF_REF } from '../model/spec.ts';
import {
  fieldOf,
  isDividerRow,
  nearMiss,
  RULE_FIELDS,
  slugOf,
  tableCells,
  type RuleField,
} from './fields.ts';

/** A source line and its number in the file. */
export interface Line {
  text: string;
  number: number;
}

type Dictionary = Record<string, unknown>;

/** What a rule's lines say, before it becomes a criterion. */
interface RuleParts {
  statement: string[];
  table: string[][];
  tests: string[];
  commands: string[];
  breaks: Dictionary[];
  planned?: number;
  fields: Partial<Record<RuleField, string>>;
}

const BREAK = /^(\S+)\s+`([^`]+)`\s*(?:->|→)\s*`([^`]*)`$/;
const PLANNED = /^planned\s*\(\s*step\s+(\d+)\s*\)$/i;
const COMMAND = /^`([^`]+)`$/;

/** Reads one `Proof:` value into the rule. Returns why it cannot be read, if it cannot. */
function readProof(parts: RuleParts, value: string): string | undefined {
  const planned = PLANNED.exec(value);
  const command = COMMAND.exec(value);
  if (planned) {
    parts.planned = Number(planned[1]);
  } else if (command) {
    parts.commands.push(command[1] ?? '');
  } else if (PROOF_REF.test(value)) {
    parts.tests.push(value);
  } else {
    return 'Write "Proof: <file> > <test name>", "Proof: `<command>`" or "Proof: planned (step <n>)".';
  }
  return undefined;
}

/** Reads one `Break:` value: an inline replacement or a patch file. */
function readBreak(parts: RuleParts, value: string): string | undefined {
  const inline = BREAK.exec(value);
  if (inline) {
    parts.breaks.push({ file: inline[1], from: inline[2], to: inline[3] });
  } else if (/^\S+\.(?:patch|diff)$/.test(value)) {
    parts.breaks.push({ patch: value });
  } else {
    return 'Write "Break: <file> `<old text>` -> `<new text>`" or "Break: <file>.patch".';
  }
  return undefined;
}

/** Reads one field line. Returns why it cannot be read, if it cannot. */
function readField(parts: RuleParts, name: RuleField, value: string): string | undefined {
  if (name === 'Proof') {
    return readProof(parts, value);
  }
  if (name === 'Break') {
    return readBreak(parts, value);
  }
  if (parts.fields[name] !== undefined) {
    return `"${name}:" is given twice.`;
  }
  parts.fields[name] = value;
  return undefined;
}

/** Reads one line of a rule body into the parts. Returns a problem message, if any. */
function readLine(parts: RuleParts, text: string): string | undefined {
  const cells = tableCells(text);
  if (cells) {
    if (!isDividerRow(cells)) {
      parts.table.push(cells);
    }
    return undefined;
  }
  const field = fieldOf(text);
  const known = field ? nearMiss(field.name, RULE_FIELDS) : undefined;
  if (field && known) {
    return field.name === known
      ? readField(parts, known, field.value)
      : `"${field.name}:" looks like "${known}:". Write it exactly, or the line is lost.`;
  }
  parts.statement.push(text.trim());
  return undefined;
}

/** The rule's table as examples: the first row names the columns. */
function examplesOf(table: readonly string[][]): Dictionary | undefined {
  const [columns, ...rows] = table;
  return columns && rows.length > 0 ? { columns, rows } : undefined;
}

/** How the rule is proven: by commands, by named tests, or not yet. */
function verifyOf(parts: RuleParts): Dictionary {
  const tier = parts.fields.Tier ? { tier: parts.fields.Tier } : {};
  if (parts.commands.length > 0) {
    return { kind: 'recipe', steps: parts.commands.map((run) => ({ run })), ...tier };
  }
  return { kind: 'test', ...(parts.tests.length > 0 ? { proof: parts.tests } : {}), ...tier };
}

const list = (value: string | undefined, separator = ','): string[] | undefined =>
  value === undefined
    ? undefined
    : value
        .split(separator)
        .map((item) => item.trim())
        .filter(Boolean);

/** The criterion ID a rule heading declares: a 0.x ID as written, or `<spec>#<slug>`. */
export function ruleIdOf(specId: string, slug: string): string {
  return DECLARED_CRITERION_ID.test(slug) ? slug : `${specId}#${slug}`;
}

/** Turns the parts into the raw criterion the spec schema validates. */
function criterionOf(id: string, title: string, parts: RuleParts): Dictionary {
  const examples = examplesOf(parts.table);
  const statement = parts.statement.filter(Boolean).join(' ');
  return {
    id,
    title,
    // An empty statement is reported by the parser, with its line, instead of by the schema.
    text: statement,
    verify: verifyOf(parts),
    ...(parts.fields.Risk ? { risk: parts.fields.Risk.toLowerCase() } : {}),
    ...(parts.breaks.length > 0 ? { breaks: parts.breaks } : {}),
    ...(examples ? { examples } : {}),
    ...(parts.fields.Labels ? { labels: list(parts.fields.Labels) } : {}),
    ...(parts.fields['Rests on']
      ? { restsOn: list(parts.fields['Rests on'], ';')?.map(slugOf) }
      : {}),
    ...(parts.planned === undefined ? {} : { planned: { step: parts.planned } }),
    ...(parts.fields.Reason ? { changeReason: parts.fields.Reason } : {}),
  };
}

/** A parsed rule: the raw criterion, and its problems with their lines. */
export interface ParsedRule {
  criterion: Dictionary;
  problems: Problem[];
}

/** Reads a `### slug: Title` heading and the lines under it. */
export function parseRule(
  specId: string,
  heading: Line,
  body: readonly Line[],
  file: string,
): ParsedRule | Problem {
  const match = /^###\s+([^:\s]+)\s*:\s*(.+)$/.exec(heading.text);
  const slug = match?.[1] ?? '';
  if (!match || !(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(slug) || DECLARED_CRITERION_ID.test(slug))) {
    const message =
      'A rule heading is "### <slug>: <title>", with a lowercase slug such as round-at-total.';
    return error('spec-invalid', message, { file, line: heading.number });
  }
  const parts: RuleParts = {
    statement: [],
    table: [],
    tests: [],
    commands: [],
    breaks: [],
    fields: {},
  };
  const problems: Problem[] = [];
  for (const line of body) {
    const message = readLine(parts, line.text);
    if (message) {
      problems.push(error('spec-invalid', message, { file, line: line.number }));
    }
  }
  if (parts.statement.every((line) => !line)) {
    problems.push(
      error('spec-invalid', `Rule ${slug} needs a statement under its heading.`, {
        file,
        line: heading.number,
      }),
    );
  }
  const id = ruleIdOf(specId, slug);
  return { criterion: criterionOf(id, (match[2] ?? '').trim(), parts), problems };
}

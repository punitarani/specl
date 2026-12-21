import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { messageOf } from '../errors.ts';
import { canonicalId } from '../model/ids.ts';
import { error, type Problem } from '../model/problem.ts';
import {
  decisionIdOf,
  fieldOf,
  markCode,
  nearMiss,
  RULE_FIELDS,
  SECTIONS,
  type Section,
} from './fields.ts';
import { parseRule, ruleIdOf, type Line } from './rules.ts';

type Dictionary = Record<string, unknown>;

/** A raw spec read from Markdown, for the spec schema to validate, and what was wrong on the way. */
export interface ParsedMarkdown {
  raw?: Dictionary;
  problems: Problem[];
}

const FRONT_MATTER_KEYS = new Set(['spec', 'title', 'owners', 'code', 'labels', 'links', 'intent']);

interface Reader {
  file: string;
  problems: Problem[];
}

const fail = (reader: Reader, message: string, line?: number): void => {
  reader.problems.push(
    error('spec-invalid', message, { file: reader.file, ...(line ? { line } : {}) }),
  );
};

/** Splits off the `---` front matter. Returns its values and the remaining lines. */
function frontMatter(reader: Reader, text: string): { meta: Dictionary; lines: Line[] } {
  const all = text.split(/\r?\n/).map((line, index) => ({ text: line, number: index + 1 }));
  if (all[0]?.text.trim() !== '---') {
    return { meta: {}, lines: all };
  }
  const end = all.findIndex((line, index) => index > 0 && line.text.trim() === '---');
  if (end < 0) {
    fail(reader, 'The front matter starts with --- but never ends with ---.', 1);
    return { meta: {}, lines: [] };
  }
  let meta: unknown;
  try {
    meta =
      parseYaml(
        all
          .slice(1, end)
          .map((line) => line.text)
          .join('\n'),
      ) ?? {};
  } catch (cause) {
    fail(reader, `The front matter is not YAML: ${messageOf(cause)}`, 1);
    return { meta: {}, lines: all.slice(end + 1) };
  }
  const values = typeof meta === 'object' && meta !== null ? (meta as Dictionary) : {};
  for (const key of Object.keys(values).filter((name) => !FRONT_MATTER_KEYS.has(name))) {
    fail(
      reader,
      `Unknown front matter key "${key}". Use spec, title, owners, code, labels, links or intent.`,
      1,
    );
  }
  return { meta: values, lines: all.slice(end + 1) };
}

/** A rule heading's slug and colon, as `parseRule` accepts them: `round-at-total:` or `CART-001:`. */
const RULE_START =
  /^(?:[a-z0-9]+(?:[-_][a-z0-9]+)*|[A-Za-z][A-Za-z0-9]*(?:[-_][A-Za-z0-9]+)*[-_]\d+)\s*:\s*\S/;

/** Opens the section a `## ` heading names: the lines of a known one, or `undefined`. */
function enterSection(reader: Reader, found: Map<Section, Line[]>, name: string, line: Line) {
  const known = nearMiss(name, SECTIONS);
  const exact = known !== undefined && known.toLowerCase() === name.toLowerCase();
  if (known && !exact) {
    fail(
      reader,
      `"## ${name}" looks like "## ${known}". Write it exactly, or the section is lost.`,
      line.number,
    );
  } else if (!known && RULE_START.test(name)) {
    const message = `"## ${name}" looks like a rule heading. A rule is "### <slug>: <title>" under "## Rules", or it is lost.`;
    fail(reader, message, line.number);
  }
  if (!exact) {
    return { current: undefined, name: known ?? name };
  }
  // A section written twice is read as one, so the rules under the first one are kept.
  const current = found.get(known) ?? [];
  found.set(known, current);
  return { current, name: known };
}

/** A `### slug: Title` line outside `## Rules` is a rule nobody reads, so it is an error. */
function strayRule(reader: Reader, line: Line, section: string): void {
  if (!line.code && section !== 'Rules' && RULE_START.test(line.text.replace(/^###\s+/, ''))) {
    const under = section ? `under "## ${section}"` : 'before the first section';
    const message = `"${line.text.trim()}" is ${under}, not under "## Rules", so the rule is lost.`;
    fail(reader, message, line.number);
  }
}

/** The lines under each `## ` heading, and the lines before the first one. */
function sections(reader: Reader, lines: readonly Line[]) {
  const intro: Line[] = [];
  const found = new Map<Section, Line[]>();
  let current: Line[] | undefined = intro;
  let section = '';
  for (const line of lines) {
    const heading = line.code ? null : /^##\s+(.+?)\s*$/.exec(line.text);
    if (heading) {
      ({ current, name: section } = enterSection(reader, found, heading[1] ?? '', line));
      continue;
    }
    if (/^###\s/.test(line.text)) {
      strayRule(reader, line, section);
    }
    current?.push(line);
  }
  return { intro, found };
}

/** The title, summary and out-of-scope line between the `# ` heading and the first section. */
function introOf(reader: Reader, intro: readonly Line[]) {
  const heading = intro.find((line) => !line.code && /^#\s+\S/.test(line.text));
  if (!heading) {
    fail(reader, 'A Markdown spec starts with a "# Title" heading.');
  }
  const after = intro.filter((line) => heading && line.number > heading.number);
  const outOfScope = after.flatMap((line) => /^Out of scope:\s*(.+)$/i.exec(line.text)?.[1] ?? []);
  const summary = after
    .filter((line) => !/^Out of scope:/i.test(line.text))
    .map((line) => line.text.trim())
    .filter(Boolean)
    .join(' ');
  return {
    title: heading?.text.replace(/^#\s+/, '').trim(),
    ...(summary ? { summary } : {}),
    ...(outOfScope.length > 0 ? { outOfScope } : {}),
  };
}

/** List items, each with its indented continuation lines. */
function listItems(lines: readonly Line[], marker: RegExp): Line[] {
  const items: Line[] = [];
  for (const line of lines.filter((candidate) => !candidate.code)) {
    if (marker.test(line.text)) {
      items.push({ ...line });
    } else if (/^\s+\S/.test(line.text) && items.length > 0) {
      const last = items.at(-1);
      if (last) {
        last.text = `${last.text} ${line.text.trim()}`;
      }
    }
  }
  return items;
}

/** A list item's marker: `-`, `*`, `+`, `1.` or `1)`, as Markdown allows, so no item is lost. */
const ITEM = /^(?:[-*+]|\d+[.)])\s+/;

const CHECKBOX = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+/;

/** `- **Title.** text`, decided unless it is an unticked checkbox. */
function decisionsOf(lines: readonly Line[]): Dictionary[] {
  return listItems(lines, ITEM).map((item) => {
    const box = CHECKBOX.exec(item.text);
    const rest = item.text.replace(CHECKBOX, '').replace(ITEM, '');
    const bold = /^\*\*(.+?)\*\*\s*(.*)$/.exec(rest);
    const title = (bold?.[1] ?? rest).replace(/[.:]\s*$/, '').trim();
    const text = (bold?.[2] ?? '').trim();
    return { id: decisionIdOf(title), title, ...(text ? { text } : {}), decided: box?.[1] !== ' ' };
  });
}

/** `1. [x] Title: rule-a, rule-b`. */
function buildOrderOf(reader: Reader, specId: string, lines: readonly Line[]): Dictionary[] {
  return listItems(lines, /^\d+\.\s+/).map((item) => {
    const match = /^(\d+)\.\s+\[([ xX])\]\s+(.+)$/.exec(item.text);
    if (!match) {
      fail(reader, 'A build order step is "1. [ ] Title: rule-a, rule-b".', item.number);
    }
    const [, step = '0', box = ' ', body = item.text] = match ?? [];
    const colon = body.lastIndexOf(':');
    const rules =
      colon < 0
        ? []
        : body
            .slice(colon + 1)
            .split(',')
            .map((rule) => rule.trim())
            .filter(Boolean);
    return {
      step: Number(step),
      title: (colon < 0 ? body : body.slice(0, colon)).trim(),
      done: box !== ' ',
      // As the criterion schema writes them, so `cart-001` here is the rule `### cart-001`.
      rules: rules.map((rule) => canonicalId(ruleIdOf(specId, rule))),
    };
  });
}

/** `- [ ] Question? Blocking.` A question is blocking when it says so, and not "not blocking". */
function questionsOf(lines: readonly Line[]): Dictionary[] {
  return listItems(lines, ITEM).map((item) => {
    const box = CHECKBOX.exec(item.text);
    const text = item.text.replace(CHECKBOX, '').replace(ITEM, '').trim();
    const blocking = /\bblocking\b/i.test(text) && !/\b(?:not\s+|non-?)blocking\b/i.test(text);
    return { text, resolved: box?.[1] !== undefined && box[1] !== ' ', blocking };
  });
}

/** A field line under `## Rules` before the first rule belongs to no rule, so it is an error. */
function outsideRules(reader: Reader, lines: readonly Line[], firstRule: number): void {
  for (const line of lines.filter((candidate) => !candidate.code && candidate.number < firstRule)) {
    const field = fieldOf(line.text);
    if (field && nearMiss(field.name, RULE_FIELDS)) {
      const message = `"${field.name}:" is outside a rule, so the line is lost. Put it under its "### <slug>: <title>" heading.`;
      fail(reader, message, line.number);
    }
  }
}

/** Every `### ` rule and its body. */
function rulesOf(reader: Reader, specId: string, lines: readonly Line[]): Dictionary[] {
  const criteria: Dictionary[] = [];
  const headings = lines.filter((line) => !line.code && /^###\s/.test(line.text));
  outsideRules(reader, lines, headings[0]?.number ?? Number.POSITIVE_INFINITY);
  for (const [index, heading] of headings.entries()) {
    const next = headings[index + 1]?.number ?? Number.POSITIVE_INFINITY;
    const body = lines.filter((line) => line.number > heading.number && line.number < next);
    const parsed = parseRule(specId, heading, body, reader.file);
    if ('problems' in parsed) {
      criteria.push(parsed.criterion);
      reader.problems.push(...parsed.problems);
    } else {
      reader.problems.push(parsed);
    }
  }
  return criteria;
}

/** Gives each rule its build step: the `step-n` label, and draft while a planned step is open. */
function placeInSteps(criteria: Dictionary[], steps: readonly Dictionary[]): Dictionary[] {
  return criteria.map((criterion) => {
    const id = canonicalId(String(criterion.id));
    const mine = steps.filter((step) => (step.rules as string[]).includes(id));
    const labels = [
      ...((criterion.labels as string[] | undefined) ?? []),
      ...mine.map((step) => `step-${step.step}`),
    ];
    const planned = criterion.planned as { step: number } | undefined;
    const open = planned && !steps.some((step) => step.step === planned.step && step.done);
    return {
      ...criterion,
      ...(labels.length > 0 ? { labels } : {}),
      ...(open ? { status: 'draft' } : {}),
    };
  });
}

/** The spec fields that come from the front matter. */
function metaFields(meta: Dictionary): Dictionary {
  const listed = (key: string, target: string): Dictionary =>
    meta[key] === undefined ? {} : { [target]: [meta[key]].flat() };
  return {
    ...listed('code', 'scope'),
    ...listed('labels', 'labels'),
    ...listed('owners', 'owners'),
    // The same shape as in YAML: { adr: [ADR-007], prd: [...], other: [...] }.
    ...(meta.links === undefined ? {} : { links: meta.links }),
    ...(meta.intent === undefined ? {} : { intent: meta.intent }),
  };
}

/** The spec fields that come from the planning sections. */
function sectionFields(
  found: ReadonlyMap<Section, Line[]>,
  steps: readonly Dictionary[],
): Dictionary {
  const interfaces = (found.get('Interfaces') ?? [])
    .map((line) => line.text)
    .join('\n')
    .trim();
  const decisions = found.get('Decisions');
  const questions = found.get('Open questions');
  return {
    ...(decisions ? { decisions: decisionsOf(decisions) } : {}),
    ...(interfaces ? { interfaces } : {}),
    ...(steps.length > 0 ? { buildOrder: steps } : {}),
    ...(questions ? { questions: questionsOf(questions) } : {}),
  };
}

/** Reads a Markdown spec into the raw object the spec schema validates. */
export function parseMarkdownSpec(text: string, file: string): ParsedMarkdown {
  const reader: Reader = { file, problems: [] };
  const { meta, lines } = frontMatter(reader, text);
  const { intro, found } = sections(reader, markCode(lines));
  const specId =
    typeof meta.spec === 'string'
      ? meta.spec
      : path.posix.basename(file).replace(/\.specl\.md$/, '');
  const steps = buildOrderOf(reader, specId, found.get('Build order') ?? []);
  const { title, ...introRest } = introOf(reader, intro);
  const raw: Dictionary = {
    id: specId,
    title: typeof meta.title === 'string' ? meta.title : title,
    ...introRest,
    ...metaFields(meta),
    ...sectionFields(found, steps),
    criteria: placeInSteps(rulesOf(reader, specId, found.get('Rules') ?? []), steps),
  };
  return { raw, problems: reader.problems };
}

import path from 'node:path';
import { transitionsOf } from '../model/machine.ts';
import type { Criterion, Links, Spec, VerifyKind } from '../model/spec.ts';
import { isAgreed } from './docs.ts';
import { machineDiagram } from './mermaid.ts';
import { code, fenced, table } from './markdown.ts';

export interface RenderContext {
  /** Root-relative directory the Markdown is written to. Links are made relative to it. */
  outDir: string;
  /** Linkable document IDs and the root-relative file each one lives in. */
  docs: ReadonlyMap<string, string>;
  /** Document statuses from front matter. Any that is not agreed is shown beside the link. */
  docStatus?: ReadonlyMap<string, string>;
  /** The config's case sets, resolved, for criteria that name one. */
  caseSets?: ReadonlyMap<string, { cases: string[] }>;
}

const KIND_LABELS: Record<VerifyKind, string> = {
  test: 'test',
  property: 'property test',
  model: 'model test',
  recipe: 'recipe',
  manual: 'manual check',
};

export function kindLabel(kind: VerifyKind): string {
  return KIND_LABELS[kind];
}

function fileLink(file: string, context: RenderContext): string {
  return `[${file}](${path.posix.relative(context.outDir, file)})`;
}

function linkText(link: string, context: RenderContext): string {
  const file = context.docs.get(link);
  const status = context.docStatus?.get(link);
  const shown = status && !isAgreed(status) ? ` (${status})` : '';
  if (file) {
    return `[${link}](${path.posix.relative(context.outDir, file)})${shown}`;
  }
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(link) ? `<${link}>` : code(link);
}

function linkRows(links: Links | undefined, context: RenderContext): string[][] {
  const row = (label: string, values: string[] | undefined): string[][] =>
    values?.length ? [[label, values.map((value) => linkText(value, context)).join(', ')]] : [];
  return [...row('PRD', links?.prd), ...row('ADR', links?.adr), ...row('Related', links?.other)];
}

function clauses(keyword: string, lines: string[] | undefined): string[] {
  return (lines ?? []).map((line, index) => `- **${index === 0 ? keyword : 'And'}** ${line}`);
}

function statement(criterion: Criterion): string {
  if (criterion.then) {
    return [
      ...clauses('Given', criterion.given),
      ...clauses('When', criterion.when),
      ...clauses('Then', criterion.then),
    ].join('\n');
  }
  if (criterion.shall) {
    const conditions = [
      criterion.where && `**Where** ${criterion.where}`,
      criterion.while && `**While** ${criterion.while}`,
      criterion.when && `**When** ${criterion.when.join(' and ')}`,
      criterion.if && `**If** ${criterion.if}`,
    ].filter(Boolean);
    const sentence = [...conditions, criterion.shall].join(', ');
    return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
  }
  return criterion.text ?? '';
}

function recipeSteps(criterion: Extract<Criterion['verify'], { kind: 'recipe' }>): string {
  return criterion.steps
    .map((step, index) => {
      const expectations = [
        `exit code ${step.expect.exitCode}`,
        ...(step.expect.stdoutIncludes ?? []).map((text) => `output includes ${code(text)}`),
        ...(step.expect.stdoutMatches ? [`output matches ${code(step.expect.stdoutMatches)}`] : []),
      ];
      const name = step.name ? `${step.name}: ` : '';
      return `${index + 1}. ${name}${code(step.run)} (expects ${expectations.join(', ')})`;
    })
    .join('\n');
}

/** The cases a criterion needs, as a sentence, or nothing when it lists none. */
function casesLine(verify: Criterion['verify'], context: RenderContext): string {
  const set = 'caseSet' in verify ? verify.caseSet : undefined;
  const cases =
    'cases' in verify && verify.cases
      ? verify.cases
      : set === undefined
        ? undefined
        : (context.caseSets?.get(set)?.cases ?? []);
  const from = set === undefined ? '' : ` (case set ${code(set)})`;
  return cases
    ? `\n\nEach case needs its own passing result${from}: ${cases.map(code).join(', ')}.`
    : '';
}

function verification(criterion: Criterion, spec: Spec, context: RenderContext): string {
  return `${verifyText(criterion, spec)}${casesLine(criterion.verify, context)}`;
}

function verifyText(criterion: Criterion, spec: Spec): string {
  const { verify, id } = criterion;
  switch (verify.kind) {
    case 'test':
      return `Verified by ${verify.level ? `${verify.level} ` : 'a '}test whose name contains ${code(id)}.`;
    case 'property': {
      const invariant = verify.invariant ? ` Invariant: ${verify.invariant}` : '';
      return `Verified by a property-based test whose name contains ${code(id)}.${invariant}`;
    }
    case 'model': {
      const all = transitionsOf(spec.machines[verify.machine] ?? { initial: '', states: {} });
      const driven = verify.transitions.map(({ from, event }) => {
        const to = all.find((t) => t.from === from && t.event === event)?.to ?? '?';
        return `${code(from)} on ${code(event)} to ${code(to)}`;
      });
      return `Verified by a test whose name contains ${code(id)}. The test must drive machine ${code(verify.machine)}: ${driven.join('; ')}.`;
    }
    case 'recipe':
      return `Verified by a recipe. Run it with ${code(`specl run ${id}`)}:\n\n${recipeSteps(verify)}`;
    case 'manual': {
      const steps = verify.steps.map((step, index) => `${index + 1}. ${step}`).join('\n');
      return `Verified by a person. Record the result with ${code(`specl attest ${id} --pass --by <name>`)}:\n\n${steps}\n\nExpected: ${verify.expected}`;
    }
  }
}

/** The labels a criterion carries, its own and its spec's, as a line, or nothing. */
function labelsLine(criterion: Criterion, spec: Spec): string[] {
  const labels = Array.from(new Set([...(spec.labels ?? []), ...(criterion.labels ?? [])]));
  return labels.length > 0 ? [`Labels: ${labels.toSorted().map(code).join(', ')}`] : [];
}

function criterionSection(criterion: Criterion, spec: Spec, context: RenderContext): string {
  const badge = criterion.status === 'active' ? '' : ` (${criterion.status})`;
  const links = linkRows(criterion.links, context).map(([label, value]) => `${label}: ${value}`);
  return [
    `### ${criterion.id} · ${criterion.title}${badge}`,
    statement(criterion),
    verification(criterion, spec, context),
    ...labelsLine(criterion, spec),
    ...(criterion.rationale ? [`**Why:** ${criterion.rationale}`] : []),
    ...(links.length > 0 ? [links.join(' · ')] : []),
    ...(criterion.notes ? [`> ${criterion.notes}`] : []),
  ].join('\n\n');
}

function describeType(schema: unknown): string {
  if (typeof schema !== 'object' || schema === null) {
    return 'any';
  }
  const { type, enum: values, items, $ref, const: constant } = schema as Record<string, unknown>;
  if (Array.isArray(values)) {
    return values.map((value) => JSON.stringify(value)).join(' or ');
  }
  if (constant !== undefined) {
    return JSON.stringify(constant);
  }
  if (typeof $ref === 'string') {
    return $ref.slice($ref.lastIndexOf('/') + 1);
  }
  if (type === 'array') {
    return `list of ${describeType(items)}`;
  }
  return Array.isArray(type) ? type.join(' or ') : typeof type === 'string' ? type : 'any';
}

function modelSection(name: string, schema: Record<string, unknown>): string {
  const properties = schema.properties as Record<string, Record<string, unknown>> | undefined;
  const required = new Set(Array.isArray(schema.required) ? schema.required : []);
  const fields = properties
    ? table(
        ['Field', 'Type', 'Required', 'Description'],
        Object.entries(properties).map(([field, property]) => [
          code(field),
          describeType(property),
          required.has(field) ? 'yes' : 'no',
          typeof property.description === 'string' ? property.description : '',
        ]),
      )
    : undefined;
  const json = `<details>\n<summary>JSON Schema</summary>\n\n${fenced('json', JSON.stringify(schema, null, 2))}\n\n</details>`;
  return [`### ${name}`, ...(fields ? [fields] : []), json].join('\n\n');
}

function machineSection(name: string, spec: Spec): string {
  const machine = spec.machines[name];
  if (!machine) {
    return '';
  }
  const covered = new Set(
    spec.criteria.flatMap(({ verify }) =>
      verify.kind === 'model' && verify.machine === name
        ? verify.transitions.map(({ from, event }) => `${from} ${event}`)
        : [],
    ),
  );
  const transitions = transitionsOf(machine);
  const count = transitions.filter(({ from, event }) => covered.has(`${from} ${event}`)).length;
  return [
    `### ${name}`,
    ...(machine.description ? [machine.description] : []),
    fenced('mermaid', machineDiagram(machine)),
    `Criteria cover ${count} of ${transitions.length} transitions.`,
  ].join('\n\n');
}

function overview(spec: Spec, context: RenderContext): string {
  const rows = [
    ['Spec', code(spec.id)],
    ...(spec.source ? [['Source', fileLink(spec.source, context)]] : []),
    ...(spec.intent ? [['Intent', fileLink(spec.intent, context)]] : []),
    ...linkRows(spec.links, context),
    ...(spec.scope.length > 0 ? [['Scope', spec.scope.map(code).join(', ')]] : []),
    ...(spec.outOfScope ? [['Out of scope', spec.outOfScope.join('; ')]] : []),
  ];
  return table(['', ''], rows);
}

function section(title: string, parts: string[]): string[] {
  return parts.length > 0 ? [`## ${title}`, ...parts] : [];
}

/** The readable view of one spec: what a reviewer reads instead of the TypeScript or the JSON. */
export function renderSpec(spec: Spec, context: RenderContext): string {
  const summary = table(
    ['ID', 'Criterion', 'Verified by', 'Status'],
    spec.criteria.map((criterion) => [
      criterion.id,
      criterion.title,
      kindLabel(criterion.verify.kind),
      criterion.status,
    ]),
  );
  const parts = [
    `<!-- Generated by specl from ${spec.source}. Do not edit: change the source and run \`specl compile\`. -->`,
    `# ${spec.title}`,
    ...(spec.summary ? [spec.summary] : []),
    overview(spec, context),
    '## Criteria',
    summary,
    ...spec.criteria.map((criterion) => criterionSection(criterion, spec, context)),
    ...section(
      'State machines',
      Object.keys(spec.machines).map((name) => machineSection(name, spec)),
    ),
    ...section(
      'Models',
      Object.entries(spec.models).map(([name, schema]) => modelSection(name, schema)),
    ),
  ];
  return `${parts.join('\n\n')}\n`;
}
